export const lanes = ['clips', 'overlays', 'audio', 'titles']
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
export const duration = (item) =>
  item.end != null ? item.end - item.start : (item.out - item.in) / (item.speed ?? 1)
export const end = (item) => item.start + duration(item)
export const lengthOf = (p) =>
  lanes.reduce((t, lane) => (p[lane] ?? []).reduce((v, item) => Math.max(v, end(item)), t), 0)
export const timeAt = (item, t) => item.in + (t - item.start) * (item.speed ?? 1)
export const contains = (item, t) => t + 1e-8 >= item.start && t < end(item) - 1e-8
export const envelope = (item, t) =>
  (item.fadeIn ? clamp((t - item.start) / item.fadeIn, 0, 1) : 1) *
  (item.fadeOut ? clamp((end(item) - t) / item.fadeOut, 0, 1) : 1)
export const visible = (p, lane, item) => !p.hidden?.includes(lane) && !item.hidden
export const audible = (p, lane, item) =>
  visible(p, lane, item) && !p.muted?.includes(lane) && !item.muted && item.volume > 0
export const fontFiles = {
  Modern: 'space-grotesk/files/space-grotesk-latin-700-normal.woff',
  Condensed: 'barlow-condensed/files/barlow-condensed-latin-700-normal.woff',
  Serif: 'dm-serif-display/files/dm-serif-display-latin-400-normal.woff',
  Marker: 'permanent-marker/files/permanent-marker-latin-400-normal.woff',
  Light: 'space-grotesk/files/space-grotesk-latin-400-normal.woff',
}
export const fonts = Object.keys(fontFiles)
export const shapes = ['rectangle', 'circle', 'diamond', 'line', 'arrow', 'star', 'triangle', 'ring']
export const motions = ['none', 'rise', 'left', 'right', 'drop']
export const offset = (item, w, h) => {
  switch (item.motion) {
    case 'rise':
      return [0, h * 0.16]
    case 'drop':
      return [0, -h * 0.16]
    case 'left':
      return [w * 0.22, 0]
    case 'right':
      return [-w * 0.22, 0]
    default:
      return [0, 0]
  }
}
export function sourceRect(item, m) {
  const x = Math.round(m.width * (item.cropLeft ?? 0)),
    y = Math.round(m.height * (item.cropTop ?? 0))
  return {
    x,
    y,
    width: Math.max(1, m.width - x - Math.round(m.width * (item.cropRight ?? 0))),
    height: Math.max(1, m.height - y - Math.round(m.height * (item.cropBottom ?? 0))),
  }
}
export function geometry(p, item, media) {
  const m = sourceRect(item, media)
  const scale = item.scale ?? 1
  const s = (item.fit === 'cover' ? Math.max : Math.min)(p.width / m.width, p.height / m.height)
  const w = Math.max(2, Math.round(((item.fit === 'stretch' ? p.width : m.width * s) * scale) / 2) * 2)
  const h = Math.max(2, Math.round(((item.fit === 'stretch' ? p.height : m.height * s) * scale) / 2) * 2)
  return { w, h }
}
export function drawLayer(ctx, source, p, item, t, w, h) {
  const [dx, dy] = offset(item, p.width, p.height)
  const u = Math.pow(Math.max(0, 1 - (t - item.start) / 0.55), 3)
  ctx.save()
  ctx.translate(
    (item.x ?? 0.5) * p.width + dx * u + shiftAt(item, t, p.width),
    (item.y ?? 0.5) * p.height + dy * u,
  )
  ctx.rotate(((item.rotation ?? 0) * Math.PI) / 180)
  ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1)
  ctx.globalAlpha = (item.opacity ?? 1) * envelope(item, t)
  if (
    (item.brightness ?? 1) !== 1 ||
    (item.contrast ?? 1) !== 1 ||
    (item.saturation ?? 1) !== 1 ||
    item.sepia
  ) {
    ctx.filter =
      'saturate(' +
      (item.saturation ?? 1) +
      ') sepia(' +
      (item.sepia ?? 0) +
      ') brightness(' +
      (item.brightness ?? 1) +
      ') contrast(' +
      (item.contrast ?? 1) +
      ')'
  }
  if (item.cropTop || item.cropBottom || item.cropLeft || item.cropRight) {
    const rect = sourceRect(item, {
      width: source.videoWidth || source.naturalWidth || source.width,
      height: source.videoHeight || source.naturalHeight || source.height,
    })
    ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height, -w / 2, -h / 2, w, h)
  } else ctx.drawImage(source, -w / 2, -h / 2, w, h)
  ctx.restore()
}

// A title's local coordinate system is always in output pixels. The same bitmap
// layout and font files are used by the monitor and the server compositor.
export function titleBitmap(p, item, make) {
  // Size is relative to visible letter height. The grouped display faces have
  // a cap height of roughly 72 percent of their em, including overshoot.
  const px = (item.size * p.height) / (item.shape ? 1 : 0.72)
  const canvas = make(2, 2)
  let ctx = canvas.getContext('2d')
  const font = px + 'px Vela' + (item.font ?? 'Modern')
  ctx.font = font
  const lines = item.text.split('\n')
  const spacing = (item.tracking ?? 0) * px
  const measure = (text) =>
    spacing
      ? [...text].reduce((v, c) => v + ctx.measureText(c).width + spacing, 0) - spacing
      : ctx.measureText(text).width
  const widths = lines.map(measure)
  const tw = item.shape ? px * (item.ratio ?? 1) : Math.max(...widths, 1)
  const th = item.shape ? px : px * (1 + (lines.length - 1) * 1.16)
  const margin = px * (item.shadow ? 0.65 : 0.36)
  const w = Math.ceil(tw + margin * 2),
    h = Math.ceil(th + margin * 2)
  if (w * h > 46000000 || w > 24576 || h > 24576)
    throw Error('This graphic is too large. Reduce the text size or wrap it onto more lines.')
  canvas.width = w
  canvas.height = h
  ctx = canvas.getContext('2d')
  ctx.translate(w / 2, h / 2)
  ctx.fillStyle = item.color
  if (item.shadow) {
    ctx.shadowOffsetY = px * 0.052
    ctx.shadowBlur = px * 0.122
    ctx.shadowColor = 'rgba(0,0,0,.65)'
  }
  if (item.shape) {
    const a = tw / 2,
      b = th / 2
    ctx.beginPath()
    switch (item.shape) {
      case 'ring':
      case 'circle':
        ctx.ellipse(0, 0, a, b, 0, 0, 2 * Math.PI)
        break
      case 'diamond':
        ctx.moveTo(0, -b)
        ctx.lineTo(a, 0)
        ctx.lineTo(0, b)
        ctx.lineTo(-a, 0)
        break
      case 'triangle':
        ctx.moveTo(0, -b)
        ctx.lineTo(a, b)
        ctx.lineTo(-a, b)
        break
      case 'arrow':
        ctx.moveTo(-a, -b * 0.2)
        ctx.lineTo(a * 0.24, -b * 0.2)
        ctx.lineTo(a * 0.24, -b)
        ctx.lineTo(a, 0)
        ctx.lineTo(a * 0.24, b)
        ctx.lineTo(a * 0.24, b * 0.2)
        ctx.lineTo(-a, b * 0.2)
        break
      case 'star':
        for (let i = 0; i < 10; i++) {
          const r = i % 2 ? 0.45 : 1,
            ang = (i * Math.PI) / 5
          ctx.lineTo(a * r * Math.sin(ang), -b * r * Math.cos(ang))
        }
        break
      default:
        ctx.roundRect(-a, -b, tw, th, item.shape === 'line' ? b : (item.radius ?? 0) * Math.min(a, b))
    }
    ctx.closePath()
    if (item.shape === 'ring') {
      ctx.strokeStyle = item.color
      ctx.lineWidth = px * 0.075
      ctx.stroke()
    } else ctx.fill()
  } else {
    ctx.font = font
    ctx.lineJoin = 'round'
    ctx.strokeStyle = item.stroke ?? '#000000'
    ctx.lineWidth = (item.outline ?? 0) * px * 2 || 1
    if (item.background) {
      ctx.fillStyle = item.background
      ctx.beginPath()
      ctx.roundRect(-tw / 2 - px * 0.25, -th / 2 - px * 0.105, tw + px * 0.5, th + px * 0.21, px * 0.104)
      ctx.fill()
      ctx.fillStyle = item.color
    }
    const ascent = ctx.measureText(lines[0] || 'H').actualBoundingBoxAscent
    const descent = ctx.measureText(lines.at(-1) || 'H').actualBoundingBoxDescent
    const base = (ascent || px * 0.72) - (descent || 0)
    for (let i = 0; i < lines.length; i++) {
      let x = item.align === 'left' ? -tw / 2 : item.align === 'right' ? tw / 2 - widths[i] : -widths[i] / 2
      const y = (i - (lines.length - 1) / 2) * px * 1.16 + base / 2
      for (const text of spacing ? [...lines[i]] : [lines[i]]) {
        if (item.outline) ctx.strokeText(text, x, y)
        ctx.fillText(text, x, y)
        x += ctx.measureText(text).width + spacing
      }
    }
  }
  return { canvas, w, h, tw, th }
}

export const transitions = ['cut', 'dissolve', 'push', 'dip']
// Shared edit decisions for the picture and mixer. Only the playback copy of
// the outgoing shot consumes handles. The editable track stays non-overlapping.
export function playbackClips(p) {
  const clips = p.clips.slice().sort((a, b) => a.start - b.start)
  for (let n = 1; n < clips.length; n++) {
    const a = clips[n - 1],
      b = clips[n]
    const mode = b.transition
    if (!mode || mode === 'cut' || Math.abs(end(a) - b.start) > 1e-6 || a.hidden || b.hidden) continue
    const seconds = Math.min(b.transitionTime ?? 0.6, duration(a), duration(b))
    if (mode === 'dip') {
      clips[n - 1] = { ...a, fadeOut: seconds * 0.5 }
      clips[n] = { ...b, fadeIn: seconds * 0.5 }
    } else {
      const push = mode === 'push'
      clips[n - 1] = {
        ...a,
        out: a.out + seconds * (a.speed ?? 1),
        fadeOut: 0,
        mixOut: seconds,
        tail: seconds,
        pushOut: push ? seconds : 0,
      }
      clips[n] = { ...b, fadeIn: push ? 0 : seconds, mixIn: seconds, pushIn: push ? seconds : 0 }
    }
  }
  return clips
}
export const gainAt = (i, t) =>
  envelope({ ...i, fadeIn: i.mixIn ?? i.fadeIn, fadeOut: i.mixOut ?? i.fadeOut }, t)
export function shiftAt(i, t, w) {
  const ease = (u) => u * u * (3 - 2 * u)
  const before = i.pushIn ? 1 - ease(clamp((t - i.start) / i.pushIn, 0, 1)) : 0
  const after = i.pushOut ? 1 - ease(clamp((end(i) - t) / i.pushOut, 0, 1)) : 0
  return (before - after) * w
}
