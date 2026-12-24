import { type Span, trimCurve } from './audio'
import {
  type AssetMap,
  type Project,
  type Item,
  type Clip,
  type Title,
  type Marker,
  clamp,
  duration,
  endOf,
  frameCeil,
  groups,
  isTitle,
  lengthOf,
  rate,
  trackId,
  uid,
} from './model'
import { sliceEnvelope, sliceMotion } from './slice'

// Use the exact output frame boundaries of a range export. Adjacent or
// overlapping cues must only remove their shared time once.
export function cutRanges(spans: Span[], fps: number, total: number): Span[] {
  const merged: Span[] = []
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    if (span.end <= span.start || span.end <= 0 || span.start >= total) continue
    const first = clamp(frameCeil(span.start, fps), 0, frameCeil(total, fps) - 1)
    const start = first / fps
    const end = Math.min(total, Math.max(first + 1, frameCeil(span.end, fps)) / fps)
    const prev = merged.at(-1)
    if (prev && prev.end >= start - 1e-7) prev.end = Math.max(prev.end, end)
    else if (end > start) merged.push({ start, end })
  }
  return merged
}

function piece(src: Item, assets: AssetMap, start: number, end: number, offset: number): Item {
  const left = Math.max(0, start - src.start)
  const right = Math.min(lengthOf(src), end - src.start)
  const whole = left < 1e-7 && end >= endOf(src) - 1e-7
  const item = { ...src, start: Math.max(0, start - offset) }
  if (isTitle(item)) item.end = end - offset
  if (whole) return item
  Object.assign(item, sliceEnvelope(src, left, right))
  if (src.motion?.length) item.motion = sliceMotion(src, left, right)
  if (!isTitle(item) && !isTitle(src)) {
    if (src.levels?.length) item.levels = trimCurve(src.levels, left, right)
    if (item.freeze != null || assets[item.mediaId]?.type === 'image') {
      item.in = 0
      item.out = (right - left) * rate(item)
    } else {
      item.in = src.in + left * rate(item)
      item.out = Math.min(src.out, src.in + right * rate(item))
    }
    if (left > 1e-7) delete item.transition
  }
  return item
}

// Lift leaves the original timecodes in place. Extract shifts every unlocked
// lane by the same cumulative duration, including clips spanning several cuts.
// Compute against the immutable old edit so cue order and rounding cannot
// affect subsequent cut positions. Keep the entire operation in one undo step.
export function removeRanges(p: Project, assets: AssetMap, spans: Span[], ripple: boolean) {
  const cuts = cutRanges(spans, p.fps, duration(p))
  if (!cuts.length) return {}
  const prefix = [0]
  for (const cut of cuts) prefix.push(prefix.at(-1)! + cut.end - cut.start)
  const locked = new Set(p.tracks?.filter(t => t.locked).map(t => t.id))
  const fixedGroups = new Set<string>()
  const links = new Map<string, Map<number, Item[]>>()
  const touched = new Set<string>()
  const result: Partial<Project> = {}
  // Find the first possible intersection in logarithmic time, even for
  // thousands of transcript passages on a long timeline.
  const region = (t: number) => {
    let a = 0,
      b = cuts.length
    while (a < b) {
      const mid = (a + b) >>> 1
      if (cuts[mid].end <= t + 1e-7) a = mid + 1
      else b = mid
    }
    return a
  }
  for (const g of groups) {
    const items = p[g]
    if (!items?.length) continue
    const next: Item[] = []
    let changed = false
    for (const src of items) {
      if (locked.has(trackId(src, g))) {
        if (src.groupId) fixedGroups.add(src.groupId)
        next.push(src)
        continue
      }
      let at = src.start,
        n = region(at),
        used = false
      const stop = endOf(src)
      const hit = cuts[n] && cuts[n].start < stop - 1e-7
      const newCut = n > 0 && Math.abs(cuts[n - 1].end - at) < 1e-7
      const removeTransition = !isTitle(src) && !!src.transition && newCut
      const affected = hit || (ripple && n > 0) || removeTransition
      if (affected) {
        changed = true
        if (src.groupId) touched.add(src.groupId)
      }
      while (at < stop - 1e-7) {
        const cut = cuts[n]
        const to = cut ? Math.min(stop, cut.start) : stop
        // A fractional cue can begin just before its first visible frame.
        // Never leave an invisible caption fragment in the transcript.
        if (
          to > at + 1e-7 &&
          !(hit && isTitle(src) && src.caption && frameCeil(at, p.fps) >= frameCeil(to, p.fps))
        ) {
          const item = affected ? piece(src, assets, at, to, ripple ? prefix[n] : 0) : src
          if (used) item.id = uid()
          if (removeTransition && !isTitle(item)) delete item.transition
          used = true
          if (item.groupId) {
            const parts = links.get(item.groupId) ?? new Map<number, Item[]>()
            if (!parts.has(n)) parts.set(n, [])
            parts.get(n)!.push(item)
            links.set(item.groupId, parts)
          }
          next.push(item)
        }
        if (!cut || cut.start >= stop - 1e-7) break
        at = cut.end
        n++
      }
    }
    if (changed) {
      if (g === 'titles') result.titles = next as Title[]
      else result[g] = next as Clip[]
    }
  }
  const replacements = new Map<Item, string | undefined>()
  for (const id of touched) {
    if (fixedGroups.has(id)) throw new Error('Unlock the other tracks in this group before cutting.')
    const parts = links.get(id)
    let kept = false
    if (parts)
      for (const items of parts.values()) {
        const link = items.length < 2 ? undefined : kept ? uid() : id
        if (link) kept = true
        for (const item of items) if (link !== id) replacements.set(item, link)
      }
  }
  // Never mutate an unchanged item in the old history snapshot.
  if (replacements.size)
    for (const g of groups) {
      const items = result[g] ?? p[g]
      if (!items?.some(i => replacements.has(i))) continue
      const next = items.map(i => {
        if (!replacements.has(i)) return i
        const copy = { ...i, groupId: replacements.get(i) }
        if (!copy.groupId) delete copy.groupId
        return copy
      })
      if (g === 'titles') result.titles = next as Title[]
      else result[g] = next as Clip[]
    }
  if (p.markers?.length) {
    const markers: Marker[] = []
    for (const m of p.markers) {
      const n = region(m.time)
      if (cuts[n] && cuts[n].start <= m.time + 1e-7) continue
      markers.push(ripple && n ? { ...m, time: Math.max(0, m.time - prefix[n]) } : m)
    }
    if (markers.length !== p.markers.length || markers.some((m, i) => m !== p.markers![i]))
      result.markers = markers
  }
  return result
}
