import type { Cube } from './color.ts'
import { hash } from './anim.ts'
import { clamp, lerp } from './time.ts'

type C2 = { canvas: any; ctx: any }
/** A cleared canvas that is used again under the same name. */
export type Scratch = (name: string, w: number, h: number, keep?: boolean) => C2

/** Changes that look at every single pixel. The browser does them on the GPU, the server in WebAssembly. */
export interface PixelSpec {
  cube?: Cube | null
  key?: { u: number; v: number; similarity: number; smoothness: number; spill: number; channel: number } | null
  sharpen?: number                 // 0..1
  sharpenStep?: number             // pixels
  split?: number                   // pixels between the red and the blue picture
}
export type Pixels = (canvas: any, w: number, h: number, spec: PixelSpec) => any

export interface FxDef { id: string; name: string; group: string; start: number }
export const FX: FxDef[] = [
  { id: 'blur', name: 'Blur', group: 'Focus', start: 0.3 }, { id: 'sharpen', name: 'Sharpen', group: 'Focus', start: 0.4 },
  { id: 'glow', name: 'Glow', group: 'Focus', start: 0.5 }, { id: 'tilt', name: 'Tilt shift', group: 'Focus', start: 0.5 },
  { id: 'vignette', name: 'Vignette', group: 'Film', start: 0.5 }, { id: 'grain', name: 'Grain', group: 'Film', start: 0.4 },
  { id: 'oldfilm', name: 'Old film', group: 'Film', start: 0.6 }, { id: 'leak', name: 'Light leak', group: 'Film', start: 0.6 },
  { id: 'bars', name: 'Wide bars', group: 'Film', start: 0.5 }, { id: 'flicker', name: 'Flicker', group: 'Film', start: 0.4 },
  { id: 'vhs', name: 'Tape', group: 'Digital', start: 0.6 }, { id: 'glitch', name: 'Glitch', group: 'Digital', start: 0.5 },
  { id: 'rgb', name: 'Colour split', group: 'Digital', start: 0.4 }, { id: 'scan', name: 'Scan lines', group: 'Digital', start: 0.5 },
  { id: 'pixelate', name: 'Pixelate', group: 'Digital', start: 0.4 },
  { id: 'mirror', name: 'Mirror', group: 'Motion', start: 1 }, { id: 'kaleido', name: 'Four-way mirror', group: 'Motion', start: 1 },
  { id: 'shake', name: 'Camera shake', group: 'Motion', start: 0.4 }, { id: 'pulse', name: 'Zoom pulse', group: 'Motion', start: 0.4 },
]

/** Draws `src` (w × h) smaller at x, y. Halves it step by step, so every pixel counts in every renderer. */
export function shrinkTo(ctx: any, src: any, w: number, h: number, x: number, y: number, dw: number, dh: number, tmp: Scratch, name: string) {
  let n = 0
  while (w >= dw * 2 && h >= dh * 2 && n < 8) {
    const hw = Math.max(1, Math.round(w / 2)), hh = Math.max(1, Math.round(h / 2)), c = tmp(`${name}${n++}`, hw, hh)
    c.ctx.imageSmoothingEnabled = true; c.ctx.imageSmoothingQuality = 'low'
    c.ctx.drawImage(src, 0, 0, w, h, 0, 0, hw, hh)
    src = c.canvas; w = hw; h = hh
  }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low'
  ctx.drawImage(src, 0, 0, w, h, x, y, dw, dh)
}

let canFilter: boolean | null = null
/** Blurs `src` (w × h) into `ctx` at 0, 0. Large blurs are done on a small copy. */
export function blurTo(ctx: any, src: any, w: number, h: number, sigma: number, opaque: boolean, tmp: Scratch, name = 'blur') {
  if (sigma < 0.3) { ctx.drawImage(src, 0, 0, w, h); return }
  const k = Math.min(1, 5 / sigma)
  const s = sigma * k
  const sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k))
  const m = Math.ceil(s * 3)
  const a = tmp(name + 'A', sw + m * 2, sh + m * 2), b = tmp(name + 'B', sw + m * 2, sh + m * 2)
  shrinkTo(a.ctx, src, w, h, m, m, sw, sh, tmp, name + 'S')
  if (opaque && m) {
    // Repeat the border outwards, or the edges would turn dark.
    a.ctx.globalCompositeOperation = 'destination-over'
    b.ctx.drawImage(a.canvas, 0, 0)
    a.ctx.drawImage(b.canvas, m, m, sw, sh, 0, 0, sw + m * 2, sh + m * 2)
    a.ctx.globalCompositeOperation = 'source-over'
    b.ctx.clearRect(0, 0, sw + m * 2, sh + m * 2)
  }
  if (canFilter ??= typeof b.ctx.filter === 'string') {
    b.ctx.filter = `blur(${s}px)`
    b.ctx.drawImage(a.canvas, 0, 0)
    b.ctx.filter = 'none'
  } else {
    // Without filters: add up moved copies, first sideways, then up and down.
    const c = tmp(name + 'C', sw + m * 2, sh + m * 2), g: number[] = []
    for (let i = -m; i <= m; i++) g.push(Math.exp(-(i * i) / (2 * s * s)))
    const sum = g.reduce((x, y) => x + y, 0)
    for (const [to, from, x, y] of [[c, a, 1, 0], [b, c, 0, 1]] as const) {
      to.ctx.globalCompositeOperation = 'lighter'
      g.forEach((v, i) => { to.ctx.globalAlpha = v / sum; to.ctx.drawImage(from.canvas, x * (i - m), y * (i - m)) })
      to.ctx.globalAlpha = 1; to.ctx.globalCompositeOperation = 'source-over'
    }
  }
  ctx.drawImage(b.canvas, m, m, sw, sh, 0, 0, w, h)
}

let noise: { make: any; tile: any } | null = null
/** Black and white specks on nothing, the same in every renderer. */
function noiseTile(tmp: Scratch) {
  if (noise && noise.make === tmp) return noise.tile
  const n = 256, c = tmp('noiseTile', n, n, true)
  const img = c.ctx.createImageData(n, n)
  let s = 1234567
  for (let i = 0; i < n * n; i++) {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff
    const v = ((s >> 8) & 1023) / 1023 * 2 - 1
    const o = i * 4
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v > 0 ? 255 : 0
    img.data[o + 3] = Math.abs(v) ** 1.6 * 255
  }
  c.ctx.putImageData(img, 0, 0)
  noise = { make: tmp, tile: c.canvas }
  return c.canvas
}
function specks(ctx: any, w: number, h: number, u: number, strength: number, frame: number, tmp: Scratch) {
  const tile = noiseTile(tmp), size = 256 * Math.max(0.75, u * 1.4)
  const ox = -Math.abs(hash(frame * 3 + 1)) * size, oy = -Math.abs(hash(frame * 5 + 2)) * size
  ctx.save()
  ctx.globalAlpha = strength
  ctx.globalCompositeOperation = 'source-atop'
  for (let y = oy; y < h; y += size) for (let x = ox; x < w; x += size) ctx.drawImage(tile, x, y, size, size)
  ctx.restore()
}
function shade(ctx: any, w: number, h: number, a: number) {
  const g = ctx.createRadialGradient(0, 0, 0.35, 0, 0, 1.12)
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.55, `rgba(0,0,0,${a * 0.35})`); g.addColorStop(1, `rgba(0,0,0,${a})`)
  ctx.save(); ctx.globalCompositeOperation = 'source-atop'
  ctx.translate(w / 2, h / 2); ctx.scale(w / 2, h / 2); ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore()
}

/** Runs one effect on a w × h canvas and leaves the result in it. `u` is one unit (1/1080 of the picture height) in pixels. */
export function applyFx(type: string, amount: number, c: C2, w: number, h: number, u: number, t: number, fps: number, opaque: boolean, tmp: Scratch, pixels: Pixels) {
  if (!(amount > 0)) return
  const { ctx, canvas } = c
  const frame = Math.floor(t * Math.min(fps, 24) + 1e-3)
  const copy = () => { const x = tmp('fxCopy', w, h); x.ctx.drawImage(canvas, 0, 0); return x.canvas }
  const replace = (img: any, dx = 0, dy = 0, dw = w, dh = h) => { ctx.clearRect(0, 0, w, h); ctx.drawImage(img, dx, dy, dw, dh) }
  switch (type) {
    case 'blur': { const s = copy(); ctx.clearRect(0, 0, w, h); blurTo(ctx, s, w, h, amount * amount * 90 * u, opaque, tmp); return }
    case 'sharpen': replace(pixels(canvas, w, h, { sharpen: amount, sharpenStep: Math.max(1, Math.round(u * 1.2)) })); return
    case 'glow': {
      const s = copy()
      ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = amount * 0.8
      blurTo(ctx, s, w, h, 28 * u, opaque, tmp); ctx.restore(); return
    }
    case 'tilt': {
      const s = copy(), l = tmp('fxTilt', w, h)
      blurTo(l.ctx, s, w, h, amount * 34 * u, opaque, tmp)
      const g = l.ctx.createLinearGradient(0, 0, 0, h)
      g.addColorStop(0, '#000'); g.addColorStop(0.2, '#000'); g.addColorStop(0.42, 'rgba(0,0,0,0)'); g.addColorStop(0.62, 'rgba(0,0,0,0)'); g.addColorStop(0.86, '#000'); g.addColorStop(1, '#000')
      l.ctx.save(); l.ctx.globalCompositeOperation = 'destination-in'; l.ctx.fillStyle = g; l.ctx.fillRect(0, 0, w, h); l.ctx.restore()
      ctx.drawImage(l.canvas, 0, 0); return
    }
    case 'vignette': shade(ctx, w, h, amount); return
    case 'grain': specks(ctx, w, h, u, amount * 0.42, frame, tmp); return
    case 'oldfilm': {
      specks(ctx, w, h, u, amount * 0.4, frame, tmp)
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'
      const f = hash(frame + 5) * 0.1 * amount
      ctx.fillStyle = f > 0 ? `rgba(255,244,214,${f})` : `rgba(0,0,0,${-f})`; ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = `rgba(255,250,235,${0.35 * amount})`; ctx.lineWidth = Math.max(0.5, 1.4 * u)
      for (let i = 0; i < 3; i++) if (hash(frame * 7 + i) > 0.1) { const x = (hash(Math.floor(frame / 5) * 3 + i) * 0.5 + 0.5) * w; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + hash(frame + i) * 5 * u, h); ctx.stroke() }
      ctx.fillStyle = `rgba(20,14,8,${0.65 * amount})`
      for (let i = 0; i < 4; i++) if (hash(frame * 11 + i) > 0.35) { ctx.beginPath(); ctx.ellipse((hash(frame * 13 + i) * 0.5 + 0.5) * w, (hash(frame * 17 + i) * 0.5 + 0.5) * h, 4 * u, 2.4 * u, hash(i + frame) * 3, 0, 7); ctx.fill() }
      ctx.restore(); shade(ctx, w, h, 0.7 * amount); return
    }
    case 'leak': {
      ctx.save(); ctx.globalCompositeOperation = 'screen'
      for (let i = 0; i < 3; i++) {
        const x = w * (0.5 + 0.62 * Math.sin(t * (0.5 + i * 0.17) + i * 2.1)), y = h * (0.5 + 0.5 * Math.cos(t * 0.37 + i * 1.7)), r = h * (0.65 + 0.2 * i)
        const g = ctx.createRadialGradient(x, y, 0, x, y, r), a = amount * (0.55 + 0.25 * Math.sin(t * 1.3 + i))
        g.addColorStop(0, `rgba(255,${120 + i * 40},${30 + i * 20},${a})`); g.addColorStop(1, 'rgba(255,60,0,0)')
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h)
      }
      ctx.restore(); return
    }
    case 'bars': { const b = Math.round(h * 0.16 * amount * 1.6 / 1.6); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, b); ctx.fillRect(0, h - b, w, b); return }
    case 'flicker': {
      const f = hash(frame * 3 + 1) * 0.5 + 0.5
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = `rgba(0,0,0,${f * 0.6 * amount})`; ctx.fillRect(0, 0, w, h); ctx.restore(); return
    }
    case 'rgb': replace(pixels(canvas, w, h, { split: Math.max(1, Math.round(amount * 26 * u)) })); return
    case 'scan': {
      const step = Math.max(2, Math.round(4 * u))
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = `rgba(0,0,0,${amount * 0.7})`
      ctx.beginPath(); for (let y = 0; y < h; y += step) ctx.rect(0, y, w, step / 2); ctx.fill(); ctx.restore(); return
    }
    case 'glitch': {
      const f = Math.floor(t * 12)
      if (hash(f * 1.7) < 0.35 - amount * 0.9) return
      const s = pixels(canvas, w, h, { split: Math.max(1, Math.round(Math.abs(hash(f + 3)) * 46 * amount * u)) })
      const keep = tmp('fxGlitch', w, h); keep.ctx.drawImage(s, 0, 0)
      replace(keep.canvas)
      for (let i = 0; i < 7; i++) {
        const y = Math.floor((hash(f * 13 + i) * 0.5 + 0.5) * h), hh = Math.max(2, Math.floor(Math.abs(hash(f * 5 + i)) * 0.09 * h))
        const hc = Math.min(hh, h - y)
        if (hc > 0) ctx.drawImage(keep.canvas, 0, y, w, hc, hash(f * 3 + i) * 0.13 * amount * w, y, w, hc)
      }
      return
    }
    case 'vhs': {
      const s = pixels(canvas, w, h, { split: Math.max(1, Math.round(9 * amount * u)) })
      const keep = tmp('fxGlitch', w, h); keep.ctx.drawImage(s, 0, 0)
      replace(keep.canvas)
      const bandY = ((t * 0.21) % 1.3 - 0.15) * h
      for (let i = 0; i < 6; i++) { const y = Math.floor(bandY + i * 7 * u), hh = Math.ceil(7 * u); if (y >= 0 && y + hh < h) ctx.drawImage(keep.canvas, 0, y, w, hh, Math.sin(i + t * 30) * 16 * amount * u, y, w, hh) }
      specks(ctx, w, h, u * 1.3, amount * 0.28, frame, tmp)
      applyFx('scan', amount * 0.35, c, w, h, u, t, fps, opaque, tmp, pixels); return
    }
    case 'pixelate': {
      const cell = Math.max(2, amount * amount * 110 * u), pw = Math.max(1, Math.round(w / cell)), ph = Math.max(1, Math.round(h / cell))
      const s = tmp('fxPix', pw, ph)
      shrinkTo(s.ctx, canvas, w, h, 0, 0, pw, ph, tmp, 'fxPixS')
      ctx.save(); ctx.imageSmoothingEnabled = false; replace(s.canvas); ctx.restore(); return
    }
    case 'mirror': { const s = copy(); ctx.save(); ctx.translate(w, 0); ctx.scale(-1, 1); ctx.clearRect(0, 0, w / 2, h); ctx.drawImage(s, 0, 0, w / 2, h, 0, 0, w / 2, h); ctx.restore(); return }
    case 'kaleido': {
      const s = copy(); ctx.clearRect(0, 0, w, h)
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(sx, sy); ctx.drawImage(s, 0, 0, w, h, -w / 2, -h / 2, w / 2, h / 2); ctx.restore() }
      return
    }
    case 'shake': {
      const f = t * 9, i = Math.floor(f), q = f - i, n = (k: number) => lerp(hash(i + k), hash(i + 1 + k), q * q * (3 - 2 * q))
      const s = copy(), a = amount * 0.05
      ctx.save(); ctx.clearRect(0, 0, w, h); ctx.translate(w / 2 + n(0) * a * h, h / 2 + n(40) * a * h); ctx.rotate(n(80) * a * 0.5); ctx.scale(1 + a * 2.6, 1 + a * 2.6)
      ctx.drawImage(s, -w / 2, -h / 2); ctx.restore(); return
    }
    case 'pulse': {
      const q = (t * 2) % 1, z = 1 + amount * 0.22 * (1 - clamp(q * 2.4, 0, 1)) ** 2
      const s = copy(); ctx.clearRect(0, 0, w, h); ctx.drawImage(s, (w - w * z) / 2, (h - h * z) / 2, w * z, h * z); return
    }
  }
}
