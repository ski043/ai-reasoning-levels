import { type Clip, clamp, endOf, frameCeil, rate, round } from './model'

export type AudioStats = { lufs: number | null; peakDb: number | null }
export type Shot = { time: number; score: number }
export function normalization(stats: AudioStats, target: number, peakOnly = false) {
  if (stats.peakDb == null || (!peakOnly && stats.lufs == null)) return
  const headroom = -1 - stats.peakDb
  const requested = peakOnly ? target - stats.peakDb : target - stats.lufs!
  const trimDb = round(clamp(Math.min(requested, headroom), -36, 36), 2)
  return {
    trimDb,
    limited: trimDb < requested - 0.01,
    peak: round(stats.peakDb + trimDb, 1),
    lufs: stats.lufs == null ? null : round(stats.lufs + trimDb, 1),
  }
}

// The scan is in source seconds. Round up to the first project frame showing
// the new shot, preserving the editor's frame grid even at fractional speeds.
export function cutPoints(clip: Clip, shots: Shot[], fps: number, threshold: number, minLength: number) {
  const points: number[] = []
  let last = clip.start
  for (const shot of shots) {
    if (shot.score < threshold) continue
    const t = frameCeil(clip.start + shot.time / rate(clip), fps) / fps
    if (t - last < minLength - 1e-6 || endOf(clip) - t < minLength - 1e-6) continue
    last = t
    points.push(t)
  }
  return points
}
