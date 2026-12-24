// This module is also imported into the browser preview. All measurements are
// in project pixels, including the origin passed to drawTitle and its result.
export const fonts = ['Inter', 'Barlow Condensed', 'Lora', 'Space Mono']

function layout(ctx, title, width, height) {
  const font = fonts.includes(title.font) ? title.font : 'Inter'
  const size = title.size * height
  const step = size * 1.15
  const lines = title.text.split(/\r\n?|\n/)
  const weight = title.bold === false ? 400 : 700
  ctx.font = `${title.italic ? 'italic' : 'normal'} ${weight} ${size}px "${font}"`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const w =
    lines.reduce((max, line) => Math.max(max, ctx.measureText(line).width), 0) +
    (title.background ? 0.7 * size : 0)
  const h = lines.length * step + (title.background ? 0.3 * size : 0)
  const cx = title.x * width
  const cy = title.y * height
  const bounds = { x: cx - w / 2, y: cy - h / 2, width: w, height: h }
  return { bounds, lines, size, step, cx, cy }
}

export function measureTitle(ctx, title, width, height) {
  ctx.save()
  const { bounds } = layout(ctx, title, width, height)
  ctx.restore()
  return bounds
}

export function drawTitle(ctx, title, width, height) {
  ctx.save()
  const { bounds, lines, size, step, cx, cy } = layout(ctx, title, width, height)
  if (title.background) {
    ctx.fillStyle = title.background
    ctx.beginPath()
    ctx.roundRect(bounds.x, bounds.y, bounds.width, bounds.height, 0.16 * size)
    ctx.fill()
  }
  if (title.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,.85)'
    ctx.shadowOffsetY = 0.07 * size
    ctx.shadowBlur = 0.15 * size
  }
  ctx.fillStyle = title.color
  const first = cy - ((lines.length - 1) * step) / 2 + 0.34 * size
  lines.forEach((line, i) => ctx.fillText(line, cx, first + step * i))
  ctx.restore()
  return bounds
}
