import { type Title, uid } from '../shared/model'
import { newTrack } from './actions'
import { download } from './api'
import { edit, notify, pause, seekStart, select, state } from './store'

function parseTimestamp(s: string) {
  const parts = s.trim().replace(',', '.').split(':').map(Number)
  return parts.reduce((n, v) => n * 60 + v, 0)
}
export const baseCaption = {
  x: 0.5,
  y: 0.84,
  size: 0.046,
  color: '#ffffff',
  font: 'inter',
  bold: true,
  shadow: 0.25,
  caption: true,
  background: '#08090c',
  bgOpacity: 0.76,
}
export function parseCaptions(source: string) {
  const blocks = source
    .trim()
    .replace(/^\uFEFF/, '')
    .replace(/\r/g, '')
    .split(/\n[\t ]*\n/g)
  const captions: Title[] = []
  for (const block of blocks) {
    const lines = block.split('\n'),
      index = lines.findIndex(l => l.includes('-->'))
    if (index < 0) continue
    const [a, b] = lines[index].split('-->')
    const start = parseTimestamp(a),
      end = parseTimestamp(b.trim().split(/\s/)[0])
    const text = lines
      .slice(index + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&')
      .trim()
    if (
      !text ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start ||
      end > 604800
    )
      continue
    captions.push({ ...baseCaption, id: uid(), text, start, end })
  }
  return captions.sort((a, b) => a.start - b.start)
}
export async function importCaptions(file: File) {
  const captions = parseCaptions(await file.text())
  if (!captions.length) {
    notify('No timed captions found. Choose an SRT or WebVTT file.', true)
    return
  }
  pause()
  edit('Import captions', p => {
    const { id } = newTrack(p, 'titles', 'Captions')
    for (const i of captions) p.titles.push({ ...i, track: id })
  })
  select(captions[0].id)
  seekStart(captions[0].start)
  notify('Added ' + captions.length + ' captions')
}
function stamp(t: number) {
  const ms = Math.round(t * 1000)
  const two = (n: number) => String(n).padStart(2, '0')
  return (
    two(Math.floor(ms / 3600000)) +
    ':' +
    two(Math.floor(ms / 60000) % 60) +
    ':' +
    two(Math.floor(ms / 1000) % 60) +
    ',' +
    String(ms % 1000).padStart(3, '0')
  )
}
export function srt(items: Title[]) {
  return (
    [...items]
      .sort((a, b) => a.start - b.start)
      .map((i, n) => [n + 1, stamp(i.start) + ' --> ' + stamp(i.end), i.text].join('\n'))
      .join('\n\n') + '\n'
  )
}
export function saveCaptions(captions: Title[]) {
  download(
    new Blob([srt(captions)], { type: 'application/x-subrip;charset=utf-8' }),
    state().p.name + '.srt',
  )
}
