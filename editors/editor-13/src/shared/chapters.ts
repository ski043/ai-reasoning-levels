import { duration, frameCeil, secondsLabel, type Project } from './model'

export type Chapter = { start: number; end: number; name: string }
// Markers stay in project time. Ranges start with the chapter that was active
// at the in point. A marker on a cut points at its first visible frame.
export function chaptersFor(p: Project, first = 0, stop = frameCeil(duration(p), p.fps)): Chapter[] {
  if (!p.markers?.length || first >= stop) return []
  const points = new Map<number, string>()
  const total = frameCeil(duration(p), p.fps)
  for (const marker of p.markers.filter(m => m.chapter).sort((a, b) => a.time - b.time)) {
    const n = frameCeil(marker.time, p.fps)
    if (n >= total) continue
    const name =
      Array.from(marker.name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim())
        .slice(0, 200)
        .join('') || 'Chapter'
    points.set(n, name)
  }
  if (!points.size) return []
  const result: Chapter[] = [{ start: 0, end: (stop - first) / p.fps, name: 'Introduction' }]
  for (const [n, name] of points) {
    if (n <= first) {
      result[0].name = name
      continue
    }
    if (n >= stop) break
    const start = (n - first) / p.fps
    result.at(-1)!.end = start
    result.push({ start, end: (stop - first) / p.fps, name })
  }
  return result
}
export function chapterText(chapters: Chapter[]) {
  return chapters.map(c => secondsLabel(c.start) + ' ' + c.name).join('\n')
}
export function chapterMetadata(chapters: Chapter[]) {
  return (
    ';FFMETADATA1\n' +
    chapters
      .map(c =>
        [
          '[CHAPTER]',
          'TIMEBASE=1/1000',
          'START=' + Math.round(c.start * 1000),
          'END=' + Math.round(c.end * 1000),
          'title=' + c.name.replace(/[\\=;#]/g, '\\$&'),
          '',
        ].join('\n'),
      )
      .join('')
  )
}
