import { type AssetMap, type Clip, type Project, clamp, endOf, frame, lengthOf, rate } from './model'

const still = (c: Clip, sources: AssetMap) => c.freeze != null || sources[c.mediaId]?.type === 'image'
export type Roll = { left: string; right: string; min: number; max: number; cut: number }
// A rolling edit exchanges time between adjacent shots. Both limits come from
// the source handles, with at least one project frame left in each shot.
export function rollBounds(
  p: Project,
  sources: AssetMap,
  id: string,
  edge: 'left' | 'right',
): Roll | undefined {
  const sorted = [...p.clips].sort((a, b) => a.start - b.start)
  const idx = sorted.findIndex(c => c.id === id)
  if (idx < 0) return
  const at = idx + (edge === 'left' ? 0 : 1)
  const left = sorted[at - 1],
    right = sorted[at]
  if (
    !left ||
    !right ||
    Math.abs(endOf(left) - right.start) > 0.00001 ||
    !sources[left.mediaId] ||
    !sources[right.mediaId]
  )
    return
  const cut = right.start
  const head = still(right, sources) ? Infinity : right.in / rate(right)
  const tail = still(left, sources)
    ? Infinity
    : Math.max(0, sources[left.mediaId].duration! - left.out) / rate(left)
  return {
    left: left.id,
    right: right.id,
    cut,
    min: Math.max(left.start + Math.min(1 / p.fps, lengthOf(left)), cut - head),
    max: Math.min(endOf(right) - Math.min(1 / p.fps, lengthOf(right)), cut + tail),
  }
}
export function slipWindow(c: Clip, duration: number, delta: number, fps: number) {
  const span = c.out - c.in
  const offset = clamp(frame(-delta * rate(c), fps), -c.in, Math.max(0, duration - c.out))
  const start = c.in + offset
  return { in: start, out: Math.min(duration, start + span) }
}
