import { type Clip, clamp, endOf, lengthOf, rate } from './model'

export type GainPoint = { at: number; value: number }
export type WaveData = { step: number; peaks: number[] }
export type Span = { start: number; end: number }

// Automation is a multiplier, separate from trim gain and the track fader.
// Interpolate in linear amplitude for both the preview and PCM mixer.
export function levelAt(curve: GainPoint[] | undefined, t: number) {
  if (!curve?.length) return 1
  if (t <= curve[0].at) return curve[0].value
  if (t >= curve[curve.length - 1].at) return curve[curve.length - 1].value
  let left = 0,
    right = curve.length - 1
  while (right - left > 1) {
    const mid = (right + left) >> 1
    if (t < curve[mid].at) right = mid
    else left = mid
  }
  const a = curve[left],
    b = curve[right]
  return a.value + (b.value - a.value) * clamp((t - a.at) / (b.at - a.at))
}
export function trimCurve(points: GainPoint[], start: number, end: number) {
  return [
    { at: 0, value: levelAt(points, start) },
    ...points
      .filter(k => k.at > start + 0.00001 && k.at < end - 0.00001)
      .map(k => ({ ...k, at: k.at - start })),
    { at: end - start, value: levelAt(points, end) },
  ]
}
export function setLevel(c: Clip, t: number, value: number, epsilon = 0.0001) {
  const length = lengthOf(c)
  const at = clamp(t, 0, length)
  if (!c.levels?.length)
    c.levels = [
      { at: 0, value: 1 },
      { at: length, value: 1 },
    ]
  const curve = c.levels
  const near = curve.find(k => Math.abs(k.at - at) < epsilon)
  if (near) near.value = clamp(value)
  else {
    curve.push({ at, value: clamp(value) })
    curve.sort((a, b) => a.at - b.at)
  }
}
export function duckCurve(c: Clip, speech: Span[], level: number, ramp: number): GainPoint[] {
  const length = lengthOf(c)
  const spans = speech
    .filter(s => s.start < endOf(c) && s.end > c.start)
    .map(s => ({ start: clamp(s.start - c.start, 0, length), end: clamp(s.end - c.start, 0, length) }))
    .sort((a, b) => a.start - b.start)
  const merged: Span[] = []
  for (const s of spans) {
    const prev = merged.at(-1)
    if (prev && s.start - prev.end < 2 * ramp) prev.end = Math.max(prev.end, s.end)
    else merged.push({ ...s })
  }
  const points: GainPoint[] = []
  const add = (at: number, value: number) => {
    const last = points.at(-1)
    if (last && at <= last.at + 0.00001) last.value = value
    else points.push({ at, value })
  }
  for (const s of merged) {
    if (s.start > 0) add(Math.max(0, s.start - ramp), 1)
    add(s.start, level)
    add(s.end, level)
    if (s.end < length) add(Math.min(s.end + ramp, length), 1)
  }
  return points
}

// Returns source-time regions containing sound. A soft margin protects
// consonants at speech boundaries. Short pauses inside a phrase are retained.
export function audibleSpans(
  c: Clip,
  wave: WaveData,
  thresholdDb: number,
  minQuiet: number,
  padding: number,
): Span[] {
  const cutoff = Math.max(0.5, 256 * 10 ** (thresholdDb / 20))
  const from = Math.floor(c.in / wave.step),
    to = Math.min(wave.peaks.length, Math.ceil(c.out / wave.step))
  const spans: Span[] = []
  let start = -1,
    last = -1
  const flush = () => {
    if (start < 0) return
    const a = Math.max(c.in, start * wave.step - padding),
      b = Math.min(c.out, (last + 1) * wave.step + padding)
    const prev = spans.at(-1)
    if (prev && a - prev.end < 0.02) prev.end = Math.max(prev.end, b)
    else if (b > a) spans.push({ start: a, end: b })
  }
  for (let n = from; n < to; n++) {
    if (wave.peaks[n] < cutoff) continue
    if (start < 0) start = n
    if (last >= 0 && (n - last - 1) * wave.step >= minQuiet) {
      flush()
      start = n
    }
    last = n
  }
  flush()
  if (spans.length) {
    if (spans[0].start - c.in < minQuiet - padding) spans[0].start = c.in
    if (c.out - spans.at(-1)!.end < minQuiet - padding) spans.at(-1)!.end = c.out
  }
  return spans
}
export function timelineSpans(c: Clip, spans: Span[]) {
  return spans.map(s => ({
    start: c.start + (s.start - c.in) / rate(c),
    end: c.start + (s.end - c.in) / rate(c),
  }))
}
