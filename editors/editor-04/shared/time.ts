import type { Clip, Ease, Keyframe, Project, SpeedPoint, Timed } from './types.ts'

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
export const lerp = (a: number, b: number, p: number) => a + (b - a) * p
/** Two times closer than this are the same time. */
export const EPS = 1e-4

export function ease(p: number, e: Ease | undefined): number {
  p = clamp(p, 0, 1)
  switch (e) {
    case 'in': return p * p * p
    case 'out': return 1 - (1 - p) ** 3
    case 'inOut': return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2
    case 'hold': return p >= 1 ? 1 : 0
    default: return p
  }
}
export function backOut(p: number, s = 1.70158): number {
  p = clamp(p, 0, 1) - 1
  return p * p * ((s + 1) * p + s) + 1
}

export function keyValue(keys: Keyframe[] | undefined, t: number, fallback: number): number {
  if (!keys || keys.length === 0) return fallback
  if (t <= keys[0].t) return keys[0].v
  const last = keys[keys.length - 1]
  if (t >= last.t) return last.v
  let i = 1
  while (keys[i].t < t) i++
  const a = keys[i - 1], b = keys[i]
  const span = b.t - a.t
  return lerp(a.v, b.v, ease(span > 0 ? (t - a.t) / span : 1, a.e))
}

type Src = Timed & { in: number; out: number }

export const speedOf = (c: Timed) => (c.speed && c.speed > 0 ? c.speed : 1)

function curveOf(c: Timed): SpeedPoint[] | null {
  return c.speedCurve && c.speedCurve.length >= 2 ? c.speedCurve : null
}

/** Seconds it takes to pass from x0 to x1 (a part of length `len`) while the speed goes s0 → s1. */
function passTime(len: number, dx: number, s0: number, s1: number) {
  if (dx <= 0) return 0
  return Math.abs(s1 - s0) < 1e-6 ? (len * dx) / s0 : ((len * dx) / (s1 - s0)) * Math.log(s1 / s0)
}

/** How long the item lasts on the timeline. */
export function durationOf(c: Src): number {
  const len = c.out - c.in
  const curve = curveOf(c)
  if (!curve) return len / speedOf(c)
  let t = 0
  for (let i = 1; i < curve.length; i++) t += passTime(len, curve[i].x - curve[i - 1].x, curve[i - 1].s, curve[i].s)
  return t
}

/** Source position (0-based from `in`, playing forward) after `t` seconds on the timeline. */
function travelled(c: Src, t: number): number {
  const len = c.out - c.in
  const curve = curveOf(c)
  if (!curve) return t * speedOf(c)
  if (t <= 0) return t * curve[0].s
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1], b = curve[i]
    const dt = passTime(len, b.x - a.x, a.s, b.s)
    if (t <= dt) {
      const k = (b.s - a.s) / (len * (b.x - a.x))
      const d = Math.abs(b.s - a.s) < 1e-6 ? t * a.s : (a.s * (Math.exp(k * t) - 1)) / k
      return a.x * len + d
    }
    t -= dt
  }
  return len + t * curve[curve.length - 1].s
}

/** Time in the source file shown at `t` seconds after the start of the item. */
export function sourceTime(c: Src, t: number): number {
  const d = travelled(c, t)
  return c.reverse ? c.out - d : c.in + d
}

/** Speed of the source at `t` seconds after the start of the item. */
export function speedAt(c: Src, t: number): number {
  if (!curveOf(c)) return speedOf(c)
  const h = 0.002
  return Math.max(0.01, (travelled(c, t + h) - travelled(c, t - h)) / (2 * h))
}

/** The part [a, b] (0..1) of a speed curve as a curve of its own. */
export function sliceCurve(curve: SpeedPoint[], a: number, b: number): SpeedPoint[] {
  const at = (x: number) => {
    for (let i = 1; i < curve.length; i++) {
      if (x <= curve[i].x) {
        const p = curve[i - 1], q = curve[i]
        return q.x === p.x ? q.s : lerp(p.s, q.s, (x - p.x) / (q.x - p.x))
      }
    }
    return curve[curve.length - 1].s
  }
  const out: SpeedPoint[] = [{ x: 0, s: at(a) }]
  for (const p of curve) if (p.x > a + 1e-6 && p.x < b - 1e-6) out.push({ x: (p.x - a) / (b - a), s: p.s })
  out.push({ x: 1, s: at(b) })
  return out
}

export const endOf = (c: Clip | (Src & { start: number })) => c.start + durationOf(c)

export function projectDuration(p: Project): number {
  let d = 0
  for (const c of p.clips) d = Math.max(d, endOf(c))
  for (const c of p.overlays ?? []) d = Math.max(d, endOf(c))
  for (const c of p.audio) d = Math.max(d, endOf(c))
  for (const c of p.titles) d = Math.max(d, c.end)
  for (const c of p.shapes ?? []) d = Math.max(d, c.end)
  // Captions belong to what is said: they do not make a video longer, unless there is nothing else.
  if (!d && !p.captions?.hidden) for (const c of p.captions?.items ?? []) d = Math.max(d, c.end)
  return d
}

/** The exact fraction behind rates like 29.97. */
export function fpsFraction(fps: number): [number, number] {
  if (Math.abs(fps - Math.round(fps)) < 1e-6) return [Math.round(fps), 1]
  const n = Math.ceil(fps)
  if (Math.abs(fps - (n * 1000) / 1001) < 0.006) return [n * 1000, 1001]
  return [Math.round(fps * 1000), 1000]
}
export const exactFps = (fps: number) => { const [n, d] = fpsFraction(fps); return n / d }

/** Ticks in a second of the video track, so that every frame starts on a whole tick. */
export const timescale = (fps: number) => { const [n, d] = fpsFraction(fps); return d === 1 ? n * 512 : n }

export const frameCount = (duration: number, fps: number) => Math.max(0, Math.ceil(duration * exactFps(fps) - 0.01))

export interface TransitionWindow { from: number; to: number; at: number; prev: Clip | null; next: Clip; type: string; half: boolean }

/**
 * Where the transition into `clips[i]` happens. It is centred on the cut, so both clips
 * show a little more of their file than their in and out points. With nothing before the
 * clip, it starts at the clip and comes out of black.
 */
export function transitionWindow(clips: Clip[], i: number): TransitionWindow | null {
  const next = clips[i]
  if (!next?.transition || !(next.transition.duration > 0)) return null
  const prev = i > 0 && !clips[i - 1].off && Math.abs(endOf(clips[i - 1]) - next.start) < 0.005 ? clips[i - 1] : null
  const dn = durationOf(next)
  if (!prev) {
    const d = Math.min(next.transition.duration, dn)
    return { from: next.start, to: next.start + d, at: next.start, prev: null, next, type: next.transition.type, half: true }
  }
  const d = Math.min(next.transition.duration, dn, durationOf(prev))
  return { from: next.start - d / 2, to: next.start + d / 2, at: next.start, prev, next, type: next.transition.type, half: false }
}

export const sortedClips = <T extends { start: number }>(list: T[]): T[] => {
  for (let i = 1; i < list.length; i++) if (list[i].start < list[i - 1].start) return [...list].sort((a, b) => a.start - b.start)
  return list
}

export function timecode(t: number, fps: number): string {
  const f = Math.round(exactFps(fps))
  const total = Math.max(0, Math.round(t * exactFps(fps)))
  const s = Math.floor(total / f)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(total % f)}`
}
