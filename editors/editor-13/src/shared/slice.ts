import {
  clamp,
  fadeGain,
  isTitle,
  lengthOf,
  transformAt,
  type Item,
  type Keyframe,
  type LevelRange,
} from './model'

// Keep the portion of an envelope covered by a new shot. A blade edit halfway
// through a two-second fade leaves two one-second ramps meeting at 50%.
export function sliceEnvelope(src: Item, start: number, end: number) {
  const len = lengthOf(src)
  const ramp = (
    duration: number,
    phase: LevelRange | undefined,
    offset: number,
  ): [number, LevelRange | undefined] => {
    if (!duration) return [0, undefined]
    // A final boundary calculated as (start + length) - start may differ
    // from length by a few ulps. Preserve an untouched fade exactly.
    if (Math.abs(offset) < 1e-9) offset = 0
    if (Math.abs(offset - duration) < 1e-9) offset = duration
    if (!offset && end - start >= duration - 1e-9) return [duration, phase]
    if (offset >= duration && (!phase || phase[1] === 1)) return [0, undefined]
    const span = Math.min(end - start, duration > offset ? duration - offset : end - start)
    const a = fadeGain(offset, duration, phase)
    const b = fadeGain(offset + span, duration, phase)
    return [span, a === 0 && b === 1 ? undefined : [a, b]]
  }
  const [fadeIn, fadeInRange] = ramp(src.fadeIn || 0, src.fadeInRange, start)
  const [fadeOut, fadeOutRange] = ramp(src.fadeOut || 0, src.fadeOutRange, len - end)
  const result = { fadeIn, fadeInRange, fadeOut, fadeOutRange }
  if (!isTitle(src) || !src.animation || src.animation === 'none') return result
  return {
    ...result,
    animationWindow: {
      offset: (src.animationWindow?.offset ?? 0) + start,
      duration: src.animationWindow?.duration ?? len,
    },
  }
}

// The slope of an eased segment at a cut is generally non-zero. Restrict its
// original easing interval so the split does not introduce an extra pause.
export function sliceMotion(src: Item, start: number, end: number): Keyframe[] | undefined {
  const source = src.motion
  if (!source?.length) return
  const first = transformAt(src, start),
    last = transformAt(src, end)
  const out: Keyframe[] = [{ ...first, at: 0 }]
  let prev = 0
  const append = (stop: number, key: Keyframe | undefined) => {
    const target: Keyframe = { ...(key && stop === key.at ? key : last), at: stop - start }
    delete target.easeRange
    if (src.easing === 'smooth' && key && key.at > prev) {
      const [a, b] = key.easeRange ?? [0, 1]
      const at = (time: number) => a + (b - a) * clamp((time - prev) / (key.at - prev))
      const left = at(out.at(-1)!.at + start),
        right = at(stop)
      if (right > left && (left > 0 || right < 1)) target.easeRange = [left, right]
    }
    out.push(target)
  }
  for (const key of source) {
    if (key.at >= end - 1e-7) {
      append(end, key)
      return out
    }
    if (key.at > start + 1e-7) append(key.at, key)
    prev = key.at
  }
  append(end, undefined)
  return out
}
