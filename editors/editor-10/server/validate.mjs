import { arrays, end, duration, fonts } from '../shared/model.js'

export function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}
export const isNum = (n, lo = 0, hi = Infinity) => Number.isFinite(n) && n >= lo && n <= hi
const string = (s) => typeof s === 'string' && s.trim().length > 0
const color = (s) => typeof s === 'string' && /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(s)
export function validate(p, media) {
  if (!p || !string(p.name) || p.name.length > 500) fail('Give the project a name.')
  if (
    ![p.width, p.height].every((n) => Number.isInteger(n) && isNum(n, 1, 8192)) ||
    !isNum(p.fps, 1, 240)
  )
    fail('Check the project dimensions and frame rate.')
  const ids = new Set(),
    used = new Set()
  for (const k of arrays) {
    if (k === 'overlays' && p[k] === undefined) continue
    if (!Array.isArray(p[k])) fail('The ' + k + ' list is missing.')
    let prev = 0
    for (const c of [...p[k]].sort((a, b) => a?.start - b?.start)) {
      if (!c || !string(c.id) || ids.has(c.id)) fail('Each item needs a unique ID.')
      ids.add(c.id)
      if (!isNum(c.start) || !isNum(c.lane ?? 0, 0, 1024) || !Number.isInteger(c.lane ?? 0))
        fail('Check the start time and track.')
      if (k === 'titles') {
        if (
          typeof c.text !== 'string' ||
          c.text.length > 20000 ||
          !isNum(c.end) ||
          c.end <= c.start ||
          !isNum(c.x, 0, 1) ||
          !isNum(c.y, 0, 1) ||
          !isNum(c.size, 0.00001, 2) ||
          !color(c.color)
        )
          fail('Check the title text, times, size, position and color.')
        if (
          (c.font && !Object.hasOwn(fonts, c.font)) ||
          (c.background && !color(c.background)) ||
          (c.outline && !color(c.outline)) ||
          !isNum(c.spacing ?? 0, -0.2, 2)
        )
          fail('Invalid title style.')
      } else {
        const m = string(c.mediaId) && media(c.mediaId)
        if (!m) fail('One of the media files does not exist.')
        if (k === 'audio' ? !m.hasAudio : m.type === 'audio')
          fail('This media cannot be used on that track.')
        if (
          !isNum(c.in) ||
          !isNum(c.out) ||
          c.out <= c.in ||
          (m.type === 'image' ? c.in !== 0 : c.out > m.duration + 1e-6) ||
          c.end != null
        )
          fail('The trim points are outside the source file.')
        if (!isNum(c.volume, 0, 2) || !isNum(c.speed ?? 1, 0.125, 8))
          fail('Check the clip volume and playback speed.')
        if (
          !isNum(c.scale ?? 1, 0.01, 10) ||
          !isNum(c.x ?? 0.5, -2, 3) ||
          !isNum(c.y ?? 0.5, -2, 3) ||
          !isNum(c.rotation ?? 0, -3600, 3600)
        )
          fail('Invalid transform.')
        if (
          ['left', 'right', 'top', 'bottom'].some((key) => !isNum(c[key] ?? 0, 0, 0.95)) ||
          (c.left || 0) + (c.right || 0) > 0.951 ||
          (c.top || 0) + (c.bottom || 0) > 0.951
        )
          fail('Keep part of the picture in the crop.')
        if (!isNum(c.endX ?? 0.5, -2, 3) || !isNum(c.endY ?? 0.5, -2, 3)) fail('Check the end position.')
        for (const key of ['brightness', 'contrast', 'saturation'])
          if (!isNum(c[key] ?? 1, 0, 4)) fail('Invalid color adjustment.')
        if (k === 'clips' && c.start < prev - 1e-6) fail('Clips on the main track cannot overlap.')
        used.add(m.id)
      }
      if (c.audioFadeOut != null && !isNum(c.audioFadeOut, 0, duration(c) + 1e-6))
        fail('Audio fade must fit within the clip.')
      for (const key of ['fadeIn', 'fadeOut'])
        if (!isNum(k === 'titles' ? (c[key] ?? 0) : c[key], 0, duration(c) + 1e-6))
          fail('Fades must fit within the clip.')
      if (!isNum(c.opacity ?? 1, 0, 1) || !Number.isFinite(end(c))) fail('Invalid opacity or duration.')
      prev = end(c)
    }
  }
  if (p.tracks != null && (typeof p.tracks !== 'object' || Array.isArray(p.tracks)))
    fail('Invalid track data.')
  if (
    p.markers != null &&
    (!Array.isArray(p.markers) || p.markers.some((m) => !isNum(m?.time) || typeof m.name !== 'string'))
  )
    fail('Invalid markers.')
  return used
}
