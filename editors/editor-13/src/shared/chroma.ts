import { type Chroma, clamp, type Clip } from './model'

export const defaultKey: Chroma = { color: '#00ff00', tolerance: 0.25, softness: 0.12, spill: 0.45 }

export function rgb(s: string) {
  const full =
    s.length === 4
      ? s
          .slice(1)
          .split('')
          .map(c => c + c)
          .join('')
      : s.slice(1)
  const color = parseInt(full, 16)
  return [color >> 16, (color >> 8) & 255, color & 255]
}

// Compare normalized chromaticity so shadows on a green screen don't form a
// second matte. For a neutral key, keep the luma term to distinguish gray from
// black and white. The feather is smoothstep in straight-alpha space.
export function keyPixels(data: Uint8ClampedArray, key: Chroma) {
  const [r, g, b] = rgb(key.color)
  const peak = Math.max(r, g, b),
    range = peak - Math.min(r, g, b)
  const k = 1 / (r + g + b + 48)
  const kr = (r + 16) * k,
    kg = (g + 16) * k,
    kb = (b + 16) * k
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722
  const luma = Math.max(0, 1 - range / 180) / 255
  const channel = peak === g ? 1 : peak === r ? 0 : 2
  const low = key.tolerance,
    high = low + Math.max(0.0001, key.softness)
  const lo = low * low,
    hi = high * high
  const despill = key.spill * clamp(range / 96)
  for (let j = 0; j < data.length; j += 4) {
    const red = data[j],
      green = data[j + 1],
      blue = data[j + 2]
    const norm = 1 / (red + green + blue + 48)
    const dr = (red + 16) * norm - kr,
      dg = (green + 16) * norm - kg,
      db = (blue + 16) * norm - kb
    const dy = (red * 0.2126 + green * 0.7152 + blue * 0.0722 - y) * luma
    const dist = dr * dr + dg * dg + db * db + dy * dy
    if (dist <= lo) {
      data[j + 3] = 0
      continue
    }
    if (dist < hi) {
      const x = (Math.sqrt(dist) - low) / (high - low)
      data[j + 3] *= x * x * (3 - 2 * x)
    }
    if (despill && dist < hi + 0.12) {
      const other =
        channel === 1 ? Math.max(red, blue) : channel === 0 ? Math.max(green, blue) : Math.max(red, green)
      const excess = data[j + channel] - other
      if (excess > 0) data[j + channel] -= despill * excess * clamp((hi + 0.12 - dist) / 0.12)
    }
  }
}

type Scratch = { surface: HTMLCanvasElement; source?: CanvasImageSource; key?: Chroma }
export class Mattes {
  buffers = new Map<string, Scratch>()
  constructor(private allocate: (w: number, h: number) => HTMLCanvasElement) {}
  prepare(active: Clip[]) {
    for (const id of this.buffers.keys())
      if (!active.some(c => c.id === id && c.chroma)) this.buffers.delete(id)
  }
  apply(c: Clip, src: CanvasImageSource, still: boolean, maxSide: number): CanvasImageSource {
    if (!c.chroma) return src
    const raw = src as HTMLVideoElement & HTMLImageElement
    const w = raw.videoWidth || raw.naturalWidth || raw.width,
      h = raw.videoHeight || raw.naturalHeight || raw.height
    if (!w || !h) return src
    const scale = Math.min(1, maxSide / Math.max(w, h))
    const width = Math.max(1, Math.round(w * scale)),
      height = Math.max(1, Math.round(h * scale))
    let buffer = this.buffers.get(c.id)
    if (!buffer || buffer.surface.width !== width || buffer.surface.height !== height) {
      buffer = { surface: this.allocate(width, height) }
      this.buffers.set(c.id, buffer)
    }
    const surface = buffer.surface
    if (still && buffer.source === src && buffer.key === c.chroma) return surface
    const ctx = surface.getContext('2d', { willReadFrequently: true })!
    ctx.clearRect(0, 0, width, height)
    ctx.drawImage(src, 0, 0, width, height)
    const pixels = ctx.getImageData(0, 0, width, height)
    keyPixels(pixels.data, c.chroma)
    ctx.putImageData(pixels, 0, 0)
    buffer.source = src
    buffer.key = c.chroma
    return surface
  }
}
