export const lanes = ['clips', 'overlays', 'audio', 'titles']
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
export const speed = (c) => c.speed ?? 1
export const length = (c) => (c.end != null ? c.end - c.start : (c.out - c.in) / speed(c))
export const end = (c) => c.end ?? c.start + length(c)
export const items = (p) => lanes.flatMap((k) => p[k] || [])
export const duration = (p) => items(p).reduce((d, c) => Math.max(d, end(c)), 0)
export const byTime = (a, b) => a.start - b.start
export const active = (c, t) => c.start <= t + 1e-8 && end(c) > t + 1e-8
export const audioGain = (c, t) => gain(c.soundOut ? { ...c, fadeOut: c.soundOut } : c, t)
export const track = (k, c) => k + (c.track || 0)
export const flags = (p, k, c) => p.tracks?.[track(k, c)] || {}
export const gain = (c, t) =>
  Math.max(
    0,
    (c.fadeIn ? Math.min(1, (t - c.start) / c.fadeIn) : 1) *
      (c.fadeOut ? Math.min(1, (end(c) - t) / c.fadeOut) : 1),
  )
export const blank = (name = 'Untitled project') => ({
  name,
  width: 1920,
  height: 1080,
  fps: 30,
  clips: [],
  titles: [],
  audio: [],
  overlays: [],
})
export const fonts = {
  Modern: ['inter', 700],
  Regular: ['inter', 400],
  Heavy: ['montserrat', 900],
  Display: ['anton', 400],
  Serif: ['lora', 600],
  Mono: ['roboto-mono', 500],
  Script: ['caveat', 700],
}
export const fontFile = ([family, weight]) =>
  family + '/files/' + family + '-latin-' + weight + '-normal.woff2'
export function dimensions(p, m, c) {
  const scale = Math.min(p.width / m.width, p.height / m.height) * (c.scale ?? 1)
  return [Math.max(1, Math.round(m.width * scale)), Math.max(1, Math.round(m.height * scale))]
}
export function drawText(ctx, c, p) {
  const size = p.height * c.size,
    line = size * 1.17,
    spacing = (c.spacing || 0) * size
  ctx.save()
  ctx.translate((c.x - 0.5) * p.width, (c.y - 0.5) * p.height)
  if (c.rotation) ctx.rotate((c.rotation * Math.PI) / 180)
  ctx.font = size + 'px Rivet' + (c.font || 'Modern') + ', sans-serif'
  ctx.textBaseline = 'alphabetic'
  const measure = (s) =>
    spacing
      ? [...s].reduce((n, x) => n + ctx.measureText(x).width + spacing, 0) - spacing
      : ctx.measureText(s).width
  const lines = c.text.split('\n'),
    widths = lines.map(measure),
    w = Math.max(...widths, 1),
    h = line * lines.length
  if (c.background) {
    ctx.fillStyle = c.background
    ctx.beginPath()
    ctx.roundRect(
      -w / 2 - size * 0.26,
      -h / 2 - size * 0.06,
      w + size * 0.52,
      h + size * 0.12,
      size * 0.12,
    )
    ctx.fill()
  }
  ctx.fillStyle = c.color
  ctx.strokeStyle = c.stroke || '#000000'
  ctx.lineJoin = 'round'
  ctx.lineWidth = (c.outline || 0) * size
  if (c.shadow) {
    ctx.shadowColor = '#00000099'
    ctx.shadowBlur = size * 0.12
    ctx.shadowOffsetY = size * 0.04
  }
  lines.forEach((s, i) => {
    let x = c.align === 'left' ? -w / 2 : c.align === 'right' ? w / 2 - widths[i] : -widths[i] / 2
    let y = -h / 2 + line * (i + 0.5) + size * 0.355
    for (const part of spacing ? [...s] : [s]) {
      if (c.outline) ctx.strokeText(part, x, y)
      ctx.fillText(part, x, y)
      x += ctx.measureText(part).width + spacing
    }
  })
  ctx.restore()
  return { w: w + size * 0.52, h: h + size * 0.12 }
}

// Position keys use normalized local time so retiming a shot preserves the move.
export function position(c, t) {
  const keys = c.motion
  if (!keys?.length) return { x: c.x ?? 0.5, y: c.y ?? 0.5 }
  const u = clamp((t - c.start) / length(c), 0, 1)
  const i = keys.findIndex((key) => key.at >= u)
  if (i < 1) {
    const { x, y } = keys[i === 0 ? 0 : keys.length - 1]
    return { x, y }
  }
  const a = keys[i - 1],
    b = keys[i],
    d = (u - a.at) / (b.at - a.at)
  return { x: a.x + (b.x - a.x) * d, y: a.y + (b.y - a.y) * d }
}
export function keyAt(c, t) {
  return (c.motion || []).find((key) => Math.abs(c.start + key.at * length(c) - t) < 0.0005)
}
export function setPosition(c, t, coordinates, animate = false) {
  if (!animate && !c.motion?.length) return coordinates
  const at = clamp((t - c.start) / length(c), 0, 1)
  const key = { ...position(c, t), ...coordinates, at }
  return {
    motion: [...(c.motion || []).filter((v) => Math.abs(v.at - at) * length(c) >= 0.0005), key].sort(
      (a, b) => a.at - b.at,
    ),
  }
}
export function sliceMotion(c, start, stop) {
  if (!c.motion?.length) return {}
  const keys = c.motion.map((key) => ({ ...key, time: c.start + key.at * length(c) }))
  return {
    motion: [
      { ...position(c, start), at: 0 },
      ...keys
        .filter((k) => k.time > start && k.time < stop)
        .map(({ x, y, time }) => ({ x, y, at: (time - start) / (stop - start) })),
      { ...position(c, stop), at: 1 },
    ],
  }
}
