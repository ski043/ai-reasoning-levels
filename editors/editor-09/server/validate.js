import { lanes, byTime, end, duration, fonts, length } from '../shared/model.js'
export class Problem extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function requireValid(condition, msg) {
  if (!condition) throw new Problem(msg)
}
const string = (v) => typeof v === 'string' && v.trim().length
const num = (v, min = 0, max = Infinity) => Number.isFinite(v) && v >= min && v <= max
const color = (v) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v)
const ranges = {
  soundOut: [0, Infinity],
  scale: [0.01, 10],
  opacity: [0, 1],
  speed: [0.25, 4],
  rotation: [-360, 360],
  brightness: [0, 3],
  contrast: [0, 3],
  saturation: [0, 3],
  spacing: [0, 1],
  outline: [0, 0.4],
  track: [0, 1000],
}
export function validate(p, media) {
  requireValid(p && string(p.name), 'Give the project a name.')
  requireValid(
    [p.width, p.height].every((n) => Number.isInteger(n) && num(n, 1, 8192)) && num(p.fps, 1, 240),
    'Check the project dimensions and frame rate.',
  )
  const ids = new Set()
  for (const lane of lanes) {
    if (lane === 'overlays' && p.overlays === undefined) continue
    requireValid(Array.isArray(p[lane]), 'The project needs a ' + lane + ' list.')
    for (const c of p[lane]) {
      requireValid(c && string(c.id) && !ids.has(c.id), 'Each clip and title needs a unique ID.')
      ids.add(c.id)
      requireValid(num(c.start), 'Start times must be zero or later.')
      for (const [key, bounds] of Object.entries(ranges))
        if (c[key] !== undefined) requireValid(num(c[key], ...bounds), 'Invalid ' + key + '.')
      for (const key of ['fadeIn', 'fadeOut'])
        requireValid(
          (lane === 'titles' && c[key] === undefined) || num(c[key]),
          'Fades must have a positive length or be zero.',
        )
      if (c.motion !== undefined)
        requireValid(
          Array.isArray(c.motion) &&
            c.motion.every(
              (v, i) =>
                v &&
                num(v.x, -2, 3) &&
                num(v.y, -2, 3) &&
                num(v.at, 0, 1) &&
                (!i || v.at > c.motion[i - 1].at),
            ),
          'Invalid motion keyframes.',
        )
      if (lane === 'titles') {
        requireValid(
          string(c.text) &&
            num(c.end) &&
            c.end > c.start &&
            num(c.x, 0, 1) &&
            num(c.y, 0, 1) &&
            num(c.size, 0.00001, 1) &&
            color(c.color),
          'Check title text, position, size, color and duration.',
        )
        requireValid(
          (!c.font || Object.hasOwn(fonts, c.font)) &&
            (!c.background || color(c.background)) &&
            (!c.stroke || color(c.stroke)),
          'Check the title style.',
        )
        continue
      }
      const m = media(c.mediaId)
      requireValid(m, 'This project refers to a missing media file.')
      requireValid(
        lane === 'audio' ? m.hasAudio : m.type !== 'audio',
        'The file cannot be used on this track.',
      )
      requireValid(
        c.end === undefined &&
          num(c.in) &&
          num(c.out) &&
          c.out > c.in &&
          (m.type === 'image' ? c.in === 0 : c.out <= m.duration + 1e-7),
        'The trim must be inside the source file.',
      )
      requireValid(num(c.volume, 0, 2), 'Volume must be between 0 and 2.')
      for (const key of ['x', 'y'])
        if (c[key] !== undefined) requireValid(num(c[key], -2, 3), 'Invalid position.')
      requireValid(length(c) > 0, 'Clips must have a duration.')
    }
  }
  const sorted = [...p.clips].sort(byTime)
  requireValid(
    sorted.every((c, i) => !i || c.start >= end(sorted[i - 1]) - 1e-7),
    'Main video clips cannot overlap.',
  )
  requireValid(Number.isFinite(duration(p)), 'Invalid timeline length.')
}
