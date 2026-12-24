import { fontFor, titleFamily } from './fonts'
import {
  type AssetMap,
  type Clip,
  type Grade,
  type Item,
  type Project,
  type Title,
  type Track,
  activeAt,
  clamp,
  endOf,
  envelope,
  isTitle,
  lengthOf,
  trackId,
  tracksOf,
  transformAt,
} from './model'

export const looks: { name: string; grade: Grade }[] = [
  { name: 'Original', grade: {} },
  { name: 'Cinematic', grade: { contrast: 1.18, saturation: 0.8, sepia: 0.12, vignette: 0.3 } },
  { name: 'Sunrise', grade: { brightness: 1.09, contrast: 1.04, saturation: 1.42, sepia: 0.28 } },
  { name: 'Arctic', grade: { brightness: 1.04, contrast: 1.12, saturation: 0.8, hue: 14 } },
  { name: 'Noir', grade: { saturation: 0, contrast: 1.34, vignette: 0.45 } },
  { name: 'Faded film', grade: { contrast: 0.78, brightness: 1.13, saturation: 0.78, sepia: 0.22 } },
  { name: 'Vivid', grade: { saturation: 1.55, contrast: 1.09, brightness: 1.03 } },
  { name: 'Vintage', grade: { saturation: 0.9, contrast: 1.14, sepia: 0.68, vignette: 0.4 } },
  { name: 'Dusk', grade: { brightness: 0.84, contrast: 1.08, hue: -21, saturation: 1.15, vignette: 0.5 } },
  { name: 'Dream', grade: { brightness: 1.16, contrast: 0.84, blur: 0.002, sepia: 0.18 } },
  { name: 'Ink', grade: { saturation: 0, contrast: 1.85, brightness: 0.9 } },
  { name: 'Neon', grade: { hue: 140, contrast: 1.24, saturation: 1.6 } },
]
export const gradeDefaults = {
  brightness: 1,
  contrast: 1,
  saturation: 1,
  hue: 0,
  sepia: 0,
  blur: 0,
  vignette: 0,
}
export function gradeFilter(grade: Grade, h: number) {
  const filters: string[] = []
  if (grade.brightness != null && grade.brightness !== 1)
    filters.push('brightness(' + grade.brightness + ')')
  if (grade.contrast != null && grade.contrast !== 1) filters.push('contrast(' + grade.contrast + ')')
  if (grade.saturation != null && grade.saturation !== 1) filters.push('saturate(' + grade.saturation + ')')
  if (grade.sepia) filters.push('sepia(' + grade.sepia + ')')
  if (grade.hue) filters.push('hue-rotate(' + grade.hue + 'deg)')
  if (grade.blur) filters.push('blur(' + (grade.blur * h).toFixed(2) + 'px)')
  return filters.join(' ') || 'none'
}

export type Picture = {
  clip: Clip
  track: Track
  time: number
  alpha: number
  dx: number
  zoom: number
  wipe?: number
  iris?: number
  flash?: number
}
export type Scene = {
  p: Project
  assets: AssetMap
  tracks: Map<string, Track>
  visual: { clip: Clip; track: Track }[]
  titles: Title[]
  sound: { clip: Clip; track: Track }[]
}

export function scene(p: Project, assets: AssetMap): Scene {
  const order = tracksOf(p)
  const solo = order.some(t => t.solo && !t.hidden && !t.muted && t.group !== 'titles')
  const tracks = new Map(order.map(t => [t.id, t]))
  const visual: Scene['visual'] = []
  const sound: Scene['sound'] = []
  const titles: Title[] = []
  // Stack from the primary track up. Within a lane, the latest item is on top.
  for (const track of [...order].reverse()) {
    const items = ((p[track.group] ?? []) as Item[])
      .filter(i => trackId(i, track.group) === track.id)
      .sort((a, b) => a.start - b.start)
    if (track.hidden) continue
    for (const clip of items) {
      if (clip.disabled) continue
      if (isTitle(clip)) titles.push(clip)
      else {
        if (track.group !== 'audio') visual.push({ clip, track })
        if (assets[clip.mediaId]?.hasAudio && (!solo || track.solo)) sound.push({ clip, track })
      }
    }
  }
  return { p, assets, tracks, visual, titles, sound }
}

function picture(layer: Scene['visual'][number], time: number): Picture {
  return { ...layer, time, alpha: 1, dx: 0, zoom: 1 }
}

// A transition shares the frames on both sides of a cut. Traversing the two
// handles at half speed keeps all sampling inside the selected source ranges.
export function picturesAt(s: Scene, t: number) {
  const pictures: Picture[] = []
  let transitioning = false
  for (let j = 0; j < s.visual.length; j++) {
    const layer = s.visual[j],
      c = layer.clip
    if (layer.track.group !== 'clips') {
      if (activeAt(c, t)) pictures.push(picture(layer, t))
      continue
    }
    if (transitioning) continue
    if (c.transition && j > 0) {
      const prev = s.visual[j - 1]
      const half = Math.min(c.transition.duration, lengthOf(c), lengthOf(prev.clip)) / 2
      if (
        half > 0 &&
        Math.abs(c.start - endOf(prev.clip)) < 1e-5 &&
        t >= c.start - half &&
        t < c.start + half
      ) {
        const k = clamp((t - c.start + half) / (2 * half))
        const a = picture(prev, c.start - half + half * k),
          b = picture(layer, c.start + half * k)
        const ease = k * k * (3 - 2 * k)
        switch (c.transition.type) {
          case 'wipe':
            b.wipe = ease
            break
          case 'slide':
            a.dx = -ease
            b.dx = 1 - ease
            break
          case 'zoom':
            a.zoom = 1 + ease * 0.42
            b.zoom = 1.4 - 0.4 * ease
            b.alpha = ease
            break
          case 'dip':
            a.alpha = clamp(1 - 2 * k)
            b.alpha = clamp(2 * k - 1)
            break
          case 'flash':
            a.alpha = Number(k < 0.5)
            b.alpha = Number(k >= 0.5)
            b.flash = 1 - Math.abs(2 * k - 1)
            break
          case 'iris':
            b.iris = ease
            break
          default:
            b.alpha = k
        }
        pictures.length = 0
        pictures.push(a, b)
        transitioning = true
        continue
      }
    }
    if (activeAt(c, t)) pictures.push(picture(layer, t))
  }
  return pictures
}

export type Box = { x: number; y: number; w: number; h: number; rotation: number }
export type Bounds = Box & { id: string }
type Ctx = CanvasRenderingContext2D

function rounded(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  if (r > 0) ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2))
  else ctx.rect(x, y, w, h)
}

export function pictureBox(c: Clip, sw: number, sh: number, w: number, h: number, time: number): Box {
  const m = transformAt(c, time - c.start)
  const crop = c.crop
  const cw = sw * (1 - (crop?.left || 0) - (crop?.right || 0)),
    ch = sh * (1 - (crop?.top || 0) - (crop?.bottom || 0))
  const factor = c.fit === 'cover' ? Math.max(w / cw, h / ch) : Math.min(w / cw, h / ch)
  return {
    x: w * m.x,
    y: h * m.y,
    w: (c.fit === 'stretch' ? w : cw * factor) * m.scale,
    h: (c.fit === 'stretch' ? h : ch * factor) * m.scale,
    rotation: m.rotation,
  }
}

function drawPicture(
  ctx: Ctx,
  src: CanvasImageSource,
  layer: Picture,
  w: number,
  h: number,
  sw: number,
  sh: number,
): Bounds {
  const { clip: c, time } = layer
  const box = pictureBox(c, sw, sh, w, h, time)
  const { x, y, rotation } = box
  const bw = box.w * layer.zoom,
    bh = box.h * layer.zoom
  const m = transformAt(c, time - c.start)
  const opacity = clamp(m.opacity * envelope(c, time - c.start) * layer.alpha)
  ctx.save()
  if (layer.wipe != null) {
    ctx.beginPath()
    ctx.rect(0, 0, w * layer.wipe, h)
    ctx.clip()
  }
  if (layer.iris != null) {
    ctx.beginPath()
    ctx.arc(w / 2, h / 2, Math.hypot(w, h) * 0.5 * layer.iris, 0, 2 * Math.PI)
    ctx.clip()
  }
  if (c.backdrop && layer.track.group === 'clips') {
    // Overscan the backdrop so the blur never samples a hard canvas edge.
    const radius = c.backdrop * Math.min(w, h)
    const scale = Math.max((w + radius * 5) / sw, (h + radius * 5) / sh)
    ctx.save()
    ctx.globalAlpha = opacity
    ctx.filter = 'blur(' + radius.toFixed(2) + 'px) brightness(0.72)'
    ctx.drawImage(src, (w - scale * sw) / 2 + layer.dx * w, (h - scale * sh) / 2, scale * sw, scale * sh)
    ctx.restore()
  }
  ctx.translate(x + layer.dx * w, y)
  if (rotation) ctx.rotate((Math.PI * rotation) / 180)
  if (c.flipX || c.flipY) ctx.scale(c.flipX ? -1 : 1, c.flipY ? -1 : 1)
  ctx.globalAlpha = opacity
  if (c.mix && c.mix !== 'source-over') ctx.globalCompositeOperation = c.mix
  if (c.radius || c.blur) {
    rounded(ctx, -bw / 2, -bh / 2, bw, bh, (c.radius ?? 0) * Math.min(bw, bh))
    ctx.clip()
  }
  if (c.mask) {
    ctx.beginPath()
    if (c.mask === 'diamond') {
      ctx.moveTo(0, -bh / 2)
      ctx.lineTo(bw / 2, 0)
      ctx.lineTo(0, bh / 2)
      ctx.lineTo(-bw / 2, 0)
      ctx.closePath()
    } else {
      const radius = Math.min(bw, bh) / 2
      ctx.ellipse(
        0,
        0,
        c.mask === 'circle' ? radius : bw / 2,
        c.mask === 'circle' ? radius : bh / 2,
        0,
        0,
        2 * Math.PI,
      )
    }
    ctx.clip()
  }
  const filter = gradeFilter(c, h)
  if (filter !== 'none') ctx.filter = filter
  if (c.crop) {
    const dim = src as HTMLVideoElement & HTMLImageElement
    const sourceW = dim.videoWidth || dim.naturalWidth || dim.width
    const sourceH = dim.videoHeight || dim.naturalHeight || dim.height
    const { left, top, right, bottom } = c.crop
    ctx.drawImage(
      src,
      left * sourceW,
      top * sourceH,
      sourceW * (1 - left - right),
      sourceH * (1 - top - bottom),
      -bw / 2,
      -bh / 2,
      bw,
      bh,
    )
  } else ctx.drawImage(src, -bw / 2, -bh / 2, bw, bh)
  if (c.vignette) {
    ctx.filter = 'none'
    const v = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.hypot(bw, bh) / 2)
    v.addColorStop(0, 'rgba(0,0,0,0)')
    v.addColorStop(0.3, 'rgba(0,0,0,0)')
    v.addColorStop(1, 'rgba(0,0,0,' + c.vignette + ')')
    ctx.fillStyle = v
    ctx.fillRect(-bw / 2, -bh / 2, bw, bh)
  }
  ctx.restore()
  if (layer.flash) {
    ctx.save()
    ctx.globalAlpha = layer.flash
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.restore()
  }
  return {
    ...box,
    id: c.id,
    ...(c.mask === 'circle' ? { w: Math.min(box.w, box.h), h: Math.min(box.w, box.h) } : {}),
  }
}

function shape(ctx: Ctx, i: Title, w: number, h: number) {
  const x = w / 2,
    y = h / 2
  ctx.beginPath()
  switch (i.shape) {
    case 'circle':
    case 'ring':
      ctx.ellipse(0, 0, x, y, 0, 0, Math.PI * 2)
      break
    case 'triangle':
      ctx.moveTo(0, -y)
      ctx.lineTo(x, y)
      ctx.lineTo(-x, y)
      ctx.closePath()
      break
    case 'star':
      for (let j = 0; j < 10; j++) {
        const a = (Math.PI * j) / 5,
          r = j % 2 ? 0.46 : 1
        ctx.lineTo(Math.sin(a) * x * r, -Math.cos(a) * y * r)
      }
      ctx.closePath()
      break
    case 'heart':
      ctx.moveTo(0, y)
      ctx.bezierCurveTo(-x * 0.3, y * 0.66, -x * 1.55, -y * 0.29, -x * 0.74, -y * 0.89)
      ctx.bezierCurveTo(-x * 0.48, -y * 1.1, -x * 0.17, -y * 0.96, 0, -y * 0.64)
      ctx.bezierCurveTo(x * 0.17, -y * 0.96, x * 0.48, -y * 1.1, x * 0.74, -y * 0.89)
      ctx.bezierCurveTo(x * 1.55, -y * 0.29, x * 0.3, y * 0.66, 0, y)
      ctx.closePath()
      break
    case 'check':
      ctx.moveTo(-x, 0)
      ctx.lineTo(-x * 0.3, y * 0.8)
      ctx.lineTo(x, -y * 0.8)
      break
    case 'arrow':
      ctx.moveTo(-x, -y * 0.24)
      ctx.lineTo(x * 0.25, -y * 0.24)
      ctx.lineTo(x * 0.25, -y)
      ctx.lineTo(x, 0)
      ctx.lineTo(x * 0.25, y)
      ctx.lineTo(x * 0.25, y * 0.24)
      ctx.lineTo(-x, y * 0.24)
      ctx.closePath()
      break
    default:
      rounded(ctx, -x, -y, w, h, (i.radius ?? 0) * Math.min(w, h))
  }
  if (i.shape === 'ring' || i.shape === 'check') {
    ctx.strokeStyle = i.color
    ctx.lineWidth = Math.max(0.01, i.stroke ?? 0.08) * h
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
  } else {
    ctx.fill()
    if (i.stroke) {
      ctx.strokeStyle = i.strokeColor || '#000000'
      ctx.lineWidth = i.stroke * h
      ctx.stroke()
    }
  }
}
export function drawTitle(ctx: Ctx, i: Title, t: number, w: number, h: number): Bounds {
  const local = t - i.start
  const m = transformAt(i, local)
  const windowLength = i.animationWindow?.duration ?? lengthOf(i)
  const animated = local + (i.animationWindow?.offset ?? 0)
  const progress = clamp(animated / windowLength)
  const k = clamp(animated / Math.min(windowLength, i.animationDuration || 0.5))
  const ease = 1 - (1 - k) ** 3
  let x = w * m.x,
    y = h * m.y,
    scale = m.scale,
    alpha = m.opacity * envelope(i, local)
  if (i.animation === 'rise') {
    y += (1 - ease) * h * 0.1
    alpha *= ease
  }
  if (i.animation === 'slide') {
    x -= (1 - ease) * w * 0.18
    alpha *= ease
  }
  if (i.animation === 'pop') {
    scale *= 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2
    alpha *= ease
  }
  if (i.animation === 'drift') scale *= 1 + 0.15 * progress
  const size = i.size * h * scale
  const fontSize = size / fontFor(i.font).cap
  const lines = i.text.split('\n')
  ctx.save()
  ctx.translate(x, y)
  if (m.rotation) ctx.rotate((m.rotation * Math.PI) / 180)
  ctx.fillStyle = i.color
  ctx.globalAlpha = clamp(alpha)
  if (i.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,' + i.shadow + ')'
    ctx.shadowBlur = size * 0.18
    ctx.shadowOffsetY = size * 0.06
  }
  if (i.shape) {
    const width = (i.width ?? i.size) * h * scale
    if (size > 0) shape(ctx, i, width, size)
    ctx.restore()
    return { id: i.id, x, y, w: width, h: size, rotation: m.rotation }
  }
  ctx.font = Math.max(0.01, fontSize) + 'px ' + titleFamily(i.font, i.bold, i.text)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const spacing = (i.tracking ?? 0) * size
  if (spacing) ctx.letterSpacing = spacing + 'px'
  const lineStep = (i.lineHeight ?? 1.45) * size
  const widths = lines.map(l => Math.max(0, ctx.measureText(l).width - spacing))
  const tw = Math.max(size * 0.3, ...widths)
  const th = size + lineStep * (lines.length - 1)
  const padding = (i.background ? (i.padding ?? 0.31) : 0.04) * size
  const fit = i.caption ? Math.min(1, (w * 0.92) / (tw + padding * 2)) : 1
  if (fit < 1) ctx.scale(fit, fit)
  if (i.background) {
    ctx.save()
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = i.background
    ctx.globalAlpha *= i.bgOpacity ?? 0.8
    rounded(
      ctx,
      -tw / 2 - padding,
      -th / 2 - padding,
      tw + padding * 2,
      th + padding * 2,
      (i.radius ?? 0.14) * size,
    )
    ctx.fill()
    ctx.restore()
  }
  if (i.italic) ctx.transform(1, 0, -0.2, 1, 0, 0)
  ctx.lineJoin = 'round'
  ctx.strokeStyle = i.strokeColor ?? '#000000'
  ctx.lineWidth = (i.stroke ?? 0) * size || 1
  let letters = i.animation === 'type' ? Math.ceil(Array.from(i.text).length * k) : Infinity
  for (let j = 0; j < lines.length; j++) {
    const left = i.align === 'left' ? -tw / 2 : i.align === 'right' ? tw / 2 - widths[j] : -widths[j] / 2
    const text = Number.isFinite(letters)
      ? Array.from(lines[j]).slice(0, Math.max(0, letters)).join('')
      : lines[j]
    letters -= Array.from(lines[j]).length + 1
    const baseline = -th / 2 + size + lineStep * j
    if (i.stroke) ctx.strokeText(text, left, baseline)
    ctx.fillText(text, left, baseline)
  }
  ctx.restore()
  return { id: i.id, x, y, w: (tw + padding * 2) * fit, h: (th + padding * 2) * fit, rotation: m.rotation }
}

export function paintScene(
  ctx: Ctx,
  s: Scene,
  t: number,
  pictures: Picture[],
  source: (clip: Clip) => CanvasImageSource | undefined,
) {
  const w = ctx.canvas.width,
    h = ctx.canvas.height
  const bounds: Bounds[] = []
  ctx.fillStyle = s.p.background || '#000000'
  ctx.fillRect(0, 0, w, h)
  for (const pic of pictures) {
    const src = source(pic.clip),
      asset = s.assets[pic.clip.mediaId]
    if (src && asset) bounds.push(drawPicture(ctx, src, pic, w, h, asset.width!, asset.height!))
  }
  for (const title of s.titles) if (activeAt(title, t)) bounds.push(drawTitle(ctx, title, t, w, h))
  return bounds
}
