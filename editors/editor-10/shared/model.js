export const arrays = ['clips', 'overlays', 'audio', 'titles']
export const duration = (c) => (c.end != null ? c.end - c.start : (c.out - c.in) / (c.speed ?? 1))
export const end = (c) => c.start + duration(c)
export const all = (p) => arrays.flatMap((k) => p[k] || [])
export const length = (p) => all(p).reduce((t, c) => Math.max(t, end(c)), 0)
export const active = (c, t) => c.start <= t + 1e-7 && t < end(c) - 1e-7
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n))
export const round = (n) => Math.round(n * 1e7) / 1e7
export const fade = (c, t) =>
  (c.fadeIn ? clamp((t - c.start) / c.fadeIn, 0, 1) : 1) *
  (c.fadeOut ? clamp((end(c) - t) / c.fadeOut, 0, 1) : 1)
export const track = (k, c) => k + (c.lane || 0)
export const trackState = (p, k, c) => p.tracks?.[track(k, c)] || {}
export const cropRect = (c, m) => {
  const x = Math.round((c.left ?? 0) * m.width),
    y = Math.round((c.top ?? 0) * m.height)
  return {
    x,
    y,
    w: Math.max(1, m.width - x - Math.round((c.right ?? 0) * m.width)),
    h: Math.max(1, m.height - y - Math.round((c.bottom ?? 0) * m.height)),
  }
}
export const position = (c, t) => {
  const x = c.x ?? 0.5,
    y = c.y ?? 0.5
  const f = c.pan && t != null ? clamp((t - c.start) / duration(c), 0, 1) : 0
  return { x: x + ((c.endX ?? x) - x) * f, y: y + ((c.endY ?? y) - y) * f }
}
export const rect = (c, m, w, h, t) => {
  const src = cropRect(c, m)
  const scale = (c.fill ? Math.max : Math.min)(w / src.w, h / src.h) * (c.scale ?? 1)
  const { x, y } = position(c, t)
  return {
    x: x * w,
    y: y * h,
    w: Math.max(1, Math.round(src.w * scale)),
    h: Math.max(1, Math.round(src.h * scale)),
    src,
  }
}
export const fonts = {
  Modern: 'montserrat/montserrat-latin-700-normal',
  Cinema: 'barlow-condensed/barlow-condensed-latin-700-normal',
  Editorial: 'dm-serif-display/dm-serif-display-latin-400-normal',
  Light: 'montserrat/montserrat-latin-400-normal',
  Heavy: 'montserrat/montserrat-latin-900-normal',
}
export const byLayer = (a, b) => (a.lane || 0) - (b.lane || 0)
export function drawTitle(ctx, c, w, h, time) {
  ctx.save()
  const size = c.size * h,
    spacing = (c.spacing || 0) * size
  ctx.font = size + 'px ' + (fonts[c.font] ? c.font : 'Modern') + ', sans-serif'
  const lines = c.text.split('\n')
  const widths = lines.map((l) => ctx.measureText(l).width + Math.max(0, [...l].length - 1) * spacing)
  const width = Math.max(...widths, 1)
  const lineHeight = size * 1.16
  const height = lineHeight * lines.length
  const x = c.x * w,
    y = c.y * h + (time != null && c.slide ? Math.max(0, 1 - (time - c.start) / 0.4) * 0.06 * h : 0)
  ctx.translate(x, y)
  ctx.globalAlpha = (c.opacity ?? 1) * (time == null ? 1 : fade(c, time))
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  if (c.background) {
    ctx.fillStyle = c.background
    ctx.beginPath()
    ctx.roundRect(
      -width / 2 - size * 0.26,
      -height / 2 - size * 0.06,
      width + size * 0.52,
      height + size * 0.12,
      size * 0.12,
    )
    ctx.fill()
  }
  ctx.fillStyle = c.color
  ctx.lineJoin = 'round'
  ctx.strokeStyle = c.outline || 'transparent'
  ctx.lineWidth = size * 0.085
  if (c.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,.75)'
    ctx.shadowBlur = size * 0.13
    ctx.shadowOffsetY = size * 0.04
  }
  const paint = (text, left, top) => {
    if (c.outline) ctx.strokeText(text, left, top)
    ctx.fillText(text, left, top)
  }
  lines.forEach((line, i) => {
    let left =
      c.align === 'left' ? -width / 2 : c.align === 'right' ? width / 2 - widths[i] : -widths[i] / 2
    const top = (i - (lines.length - 1) / 2) * lineHeight + size * 0.35
    if (spacing) {
      for (const char of line) {
        paint(char, left, top)
        left += ctx.measureText(char).width + spacing
      }
    } else paint(line, left, top)
  })
  ctx.restore()
  return { x, y, w: width + size * 0.44, h: height + size * 0.12 }
}
