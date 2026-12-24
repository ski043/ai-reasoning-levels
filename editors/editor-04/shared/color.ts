import { clamp, lerp } from './time.ts'
import type { CurvePoint, Grade, Look } from './types.ts'

/** A colour cube: RGB in, RGB out, red changes fastest. */
export interface Cube { size: number; data: Float32Array }

type RGB = [number, number, number]
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const smooth = (a: number, b: number, x: number) => { const p = clamp((x - a) / (b - a), 0, 1); return p * p * (3 - 2 * p) }

/** Smooth curve through the points that never overshoots them. */
export function curveFn(points: CurvePoint[] | undefined): ((x: number) => number) | null {
  if (!points || points.length < 2) return null
  const p = [...points].sort((a, b) => a.x - b.x)
  if (p.length === 2 && p[0].x === 0 && p[0].y === 0 && p[1].x === 1 && p[1].y === 1) return null
  const n = p.length
  const d: number[] = [], m: number[] = []
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1].y - p[i].y) / Math.max(1e-6, p[i + 1].x - p[i].x))
  m.push(d[0])
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]))
  m.push(d[n - 2])
  return (x) => {
    if (x <= p[0].x) return p[0].y
    if (x >= p[n - 1].x) return p[n - 1].y
    let i = 0
    while (x > p[i + 1].x) i++
    const h = p[i + 1].x - p[i].x, t = (x - p[i].x) / h
    const t2 = t * t, t3 = t2 * t
    return clamp((2 * t3 - 3 * t2 + 1) * p[i].y + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1].y + (t3 - t2) * h * m[i + 1], 0, 1)
  }
}

interface LookDef { id: string; name: string; group: string; grade: Grade; sh?: RGB; hi?: RGB; bw?: number }

export const LOOKS: LookDef[] = [
  { id: 'clean', name: 'Clean', group: 'Everyday', grade: { contrast: 12, vibrance: 22, shadows: 10, highlights: -8 } },
  { id: 'daylight', name: 'Daylight', group: 'Everyday', grade: { exposure: 8, temperature: 10, vibrance: 18, shadows: 18, contrast: 6 } },
  { id: 'crisp', name: 'Crisp', group: 'Everyday', grade: { contrast: 30, whites: 14, blacks: -14, saturation: 6 } },
  { id: 'soft', name: 'Soft', group: 'Everyday', grade: { contrast: -18, fade: 22, highlights: -16, shadows: 16, temperature: 6 } },
  { id: 'food', name: 'Appetite', group: 'Everyday', grade: { temperature: 16, saturation: 18, contrast: 10, exposure: 6 }, hi: [0.03, 0.015, -0.02] },
  { id: 'tealorange', name: 'Harbour', group: 'Cinema', grade: { contrast: 22, saturation: 8 }, sh: [-0.05, 0.015, 0.06], hi: [0.055, 0.015, -0.05] },
  { id: 'blockbuster', name: 'Third act', group: 'Cinema', grade: { contrast: 34, saturation: -8, blacks: -12 }, sh: [-0.07, 0.01, 0.05], hi: [0.07, 0.03, -0.05] },
  { id: 'noirblue', name: 'Night shift', group: 'Cinema', grade: { exposure: -14, contrast: 18, saturation: -22, temperature: -26 }, sh: [-0.03, 0, 0.07] },
  { id: 'bleach', name: 'Bleach', group: 'Cinema', grade: { contrast: 42, saturation: -48, highlights: 12 } },
  { id: 'desert', name: 'Dust road', group: 'Cinema', grade: { temperature: 28, contrast: 16, saturation: -10, fade: 8 }, hi: [0.05, 0.02, -0.06], sh: [0.02, 0, -0.02] },
  { id: 'forest', name: 'Understory', group: 'Cinema', grade: { tint: -16, contrast: 12, saturation: -8, shadows: 8 }, sh: [-0.03, 0.025, 0] },
  { id: 'fadefilm', name: 'Faded print', group: 'Film', grade: { fade: 48, contrast: -6, saturation: -14, temperature: 8 }, sh: [0.02, 0.01, 0.045] },
  { id: 'gold', name: 'Gold 200', group: 'Film', grade: { temperature: 20, contrast: 12, saturation: 10, fade: 12 }, hi: [0.035, 0.02, -0.045], sh: [0.01, 0.01, -0.005] },
  { id: 'cool400', name: 'Cool 400', group: 'Film', grade: { temperature: -14, tint: -8, contrast: 12, fade: 12, saturation: -4 }, sh: [-0.02, 0.012, 0.03] },
  { id: 'slide', name: 'Slide film', group: 'Film', grade: { contrast: 36, saturation: 30, blacks: -10 } },
  { id: 'cross', name: 'Cross process', group: 'Film', grade: { contrast: 28, saturation: 16 }, sh: [-0.05, 0, 0.09], hi: [0.05, 0.06, -0.09] },
  { id: 'sepia', name: 'Sepia', group: 'Film', grade: { contrast: 8, fade: 14 }, bw: 1, sh: [0.045, 0.012, -0.04], hi: [0.06, 0.02, -0.09] },
  { id: 'mono', name: 'Mono', group: 'Black & white', grade: { contrast: 12 }, bw: 1 },
  { id: 'noir', name: 'Noir', group: 'Black & white', grade: { contrast: 58, blacks: -18, exposure: -6 }, bw: 1 },
  { id: 'silver', name: 'Silver', group: 'Black & white', grade: { contrast: -10, fade: 20, highlights: 10 }, bw: 1, sh: [-0.005, 0, 0.02] },
  { id: 'neon', name: 'Neon', group: 'Bold', grade: { contrast: 26, saturation: 42, hue: 8 }, sh: [0.05, -0.04, 0.12], hi: [-0.01, 0.02, 0.03] },
  { id: 'candy', name: 'Candy', group: 'Bold', grade: { exposure: 10, saturation: 26, contrast: -8, fade: 16 }, sh: [0.05, 0, 0.05], hi: [0.03, -0.01, 0.02] },
  { id: 'toxic', name: 'Toxic', group: 'Bold', grade: { contrast: 24, tint: -42, saturation: 12 }, sh: [-0.04, 0.05, -0.02] },
  { id: 'infra', name: 'Infrared', group: 'Bold', grade: { hue: 150, saturation: 20, contrast: 14 } },
]

function makeGrade(g: Grade): (c: RGB) => void {
  const k = (v: number | undefined) => (v ?? 0) / 100
  const ev = 2 ** (k(g.exposure) * 2)
  const temp = k(g.temperature), tint = k(g.tint)
  let gr = 1 + 0.34 * temp + 0.1 * tint, gg = 1 - 0.22 * tint + 0.02 * temp, gb = 1 - 0.34 * temp + 0.1 * tint
  const norm = luma(gr, gg, gb); gr /= norm; gg /= norm; gb /= norm
  const con = k(g.contrast), hl = k(g.highlights), sh = k(g.shadows), wh = k(g.whites), bl = k(g.blacks), fade = k(g.fade)
  const sat = 1 + k(g.saturation), vib = k(g.vibrance)
  const hue = ((g.hue ?? 0) * Math.PI) / 180
  const ch = Math.cos(hue), shu = Math.sin(hue)
  const all = curveFn(g.curve), cr = curveFn(g.curveR), cg = curveFn(g.curveG), cb = curveFn(g.curveB)
  const useLinear = ev !== 1 || temp !== 0 || tint !== 0
  const shoulder = (x: number) => (x <= 0.8 ? x : 0.8 + 0.2 * (1 - Math.exp(-(x - 0.8) / 0.2)))
  return (c) => {
    let [r, gn, b] = c
    if (useLinear) {
      r = (r ** 2.2 * ev * gr) ** (1 / 2.2); gn = (gn ** 2.2 * ev * gg) ** (1 / 2.2); b = (b ** 2.2 * ev * gb) ** (1 / 2.2)
      if (Math.max(r, gn, b) > 1) { r = shoulder(r); gn = shoulder(gn); b = shoulder(b) }
    }
    if (hl || sh || wh || bl) {
      const l = clamp(luma(r, gn, b), 0, 1)
      let nl = l
      nl += sh * 0.32 * l * (1 - smooth(0, 0.62, l)) * 1.6 + sh * 0.05 * (1 - smooth(0, 0.35, l))
      nl += hl * 0.26 * smooth(0.38, 1, l)
      nl += bl * 0.14 * (1 - smooth(0, 0.45, l))
      nl += wh * 0.18 * smooth(0.55, 1, l)
      nl = Math.max(0, nl)
      if (l > 0.004) { const q = nl / l; const add = (nl - l) * 0.35; r = lerp(r * q, r + (nl - l), 0.35) + add * 0; gn = lerp(gn * q, gn + (nl - l), 0.35); b = lerp(b * q, b + (nl - l), 0.35) } else { r += nl - l; gn += nl - l; b += nl - l }
    }
    if (con) {
      const f = (x: number) => {
        x = clamp(x, 0, 1)
        if (con < 0) return lerp(x, 0.5, -con * 0.6)
        const s = x < 0.5 ? 0.5 * (2 * x) ** (1 + 1.6 * con) : 1 - 0.5 * (2 - 2 * x) ** (1 + 1.6 * con)
        return s
      }
      r = f(r); gn = f(gn); b = f(b)
    }
    if (hue) {
      const l = luma(r, gn, b)
      const u = r - l, v = b - l
      const u2 = u * ch - v * shu * 0.9, v2 = u * shu * 0.9 + v * ch
      r = l + u2; b = l + v2; gn = (l - 0.2126 * r - 0.0722 * b) / 0.7152
    }
    if (sat !== 1 || vib) {
      const l = luma(r, gn, b)
      const mx = Math.max(r, gn, b), mn = Math.min(r, gn, b)
      const s = sat * (1 + vib * (1 - clamp((mx - mn) * 1.4, 0, 1)))
      r = l + (r - l) * s; gn = l + (gn - l) * s; b = l + (b - l) * s
    }
    if (fade) { const lo = fade * 0.2, hi = 1 - fade * 0.06; r = lo + r * (hi - lo); gn = lo + gn * (hi - lo); b = lo + b * (hi - lo) }
    if (all) { r = all(clamp(r, 0, 1)); gn = all(clamp(gn, 0, 1)); b = all(clamp(b, 0, 1)) }
    if (cr) r = cr(clamp(r, 0, 1))
    if (cg) gn = cg(clamp(gn, 0, 1))
    if (cb) b = cb(clamp(b, 0, 1))
    c[0] = r; c[1] = gn; c[2] = b
  }
}

export function sampleCube(cube: Cube, r: number, g: number, b: number): RGB {
  const n = cube.size, d = cube.data
  const x = clamp(r, 0, 1) * (n - 1), y = clamp(g, 0, 1) * (n - 1), z = clamp(b, 0, 1) * (n - 1)
  const x0 = Math.min(n - 2, Math.floor(x)), y0 = Math.min(n - 2, Math.floor(y)), z0 = Math.min(n - 2, Math.floor(z))
  const fx = x - x0, fy = y - y0, fz = z - z0
  const out: RGB = [0, 0, 0]
  for (let i = 0; i < 8; i++) {
    const w = (i & 1 ? fx : 1 - fx) * (i & 2 ? fy : 1 - fy) * (i & 4 ? fz : 1 - fz)
    if (w === 0) continue
    const o = (x0 + (i & 1) + (y0 + ((i >> 1) & 1)) * n + (z0 + (i >> 2)) * n * n) * 3
    out[0] += d[o] * w; out[1] += d[o + 1] * w; out[2] += d[o + 2] * w
  }
  return out
}

/** Reads a .cube file. Throws with a message for people if it is not one. */
export function parseCube(text: string): Cube {
  let size = 0, size1d = 0
  let lo = [0, 0, 0], hi = [1, 1, 1]
  const values: number[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (/^[A-Z_]/i.test(line)) {
      const [k, ...v] = line.split(/\s+/)
      if (k === 'LUT_3D_SIZE') size = Number(v[0])
      else if (k === 'LUT_1D_SIZE') size1d = Number(v[0])
      else if (k === 'DOMAIN_MIN') lo = v.map(Number)
      else if (k === 'DOMAIN_MAX') hi = v.map(Number)
      continue
    }
    const v = line.split(/\s+/).map(Number)
    if (v.length < 3 || v.some((x) => !Number.isFinite(x))) throw new Error('This .cube file has a line that is not a colour.')
    values.push(v[0], v[1], v[2])
  }
  if (size1d && !size) throw new Error('This is a 1D LUT. Only 3D LUTs can be used.')
  if (!(size >= 2 && size <= 65)) throw new Error('This is not a 3D .cube file.')
  if (values.length !== size ** 3 * 3) throw new Error('This .cube file is not complete.')
  if (lo.some((x) => x !== 0) || hi.some((x) => x !== 1)) throw new Error('This .cube file uses a colour range that is not supported.')
  return { size, data: Float32Array.from(values) }
}

const CUBE = 33
const cache = new Map<string, Cube | null>()

/** One cube for the whole colour treatment of an item, or null if it changes nothing. */
export function colorCube(grade: Grade | undefined, look: Look | undefined, loadLut: (id: string) => Cube | null): Cube | null {
  const g = grade && Object.values(grade).some((v) => (Array.isArray(v) ? v.length : v)) ? grade : undefined
  const lk = look && look.amount > 0 && look.id !== 'none' ? look : undefined
  if (!g && !lk) return null
  const key = JSON.stringify([g, lk])
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  let lookFn: ((c: RGB) => void) | null = null
  if (lk) {
    if (lk.id.startsWith('lut:')) {
      const cube = loadLut(lk.id.slice(4))
      if (!cube) return g ? colorCube(g, undefined, loadLut) : null   // not cached: it may still load
      lookFn = (c) => { const o = sampleCube(cube, c[0], c[1], c[2]); for (let i = 0; i < 3; i++) c[i] = lerp(clamp(c[i], 0, 1), o[i], lk.amount) }
    } else {
      const def = LOOKS.find((x) => x.id === lk.id)
      if (def) {
        const base = makeGrade(def.grade)
        lookFn = (c) => {
          const o: RGB = [c[0], c[1], c[2]]
          if (def.bw) { const l = luma(clamp(o[0], 0, 1), clamp(o[1], 0, 1), clamp(o[2], 0, 1)); o[0] = o[1] = o[2] = l }
          base(o)
          const l = clamp(luma(o[0], o[1], o[2]), 0, 1)
          const ws = (1 - l) ** 1.6 * Math.min(1, l * 6 + 0.35), wh = l ** 1.4 * Math.min(1, (1 - l) * 6 + 0.3)
          for (let i = 0; i < 3; i++) c[i] = lerp(c[i], o[i] + (def.sh ? def.sh[i] * ws * 1.6 : 0) + (def.hi ? def.hi[i] * wh * 1.6 : 0), lk.amount)
        }
      }
    }
  }
  const gradeFn = g ? makeGrade(g) : null
  const n = CUBE, data = new Float32Array(n * n * n * 3)
  let o = 0
  for (let b = 0; b < n; b++) for (let gg = 0; gg < n; gg++) for (let r = 0; r < n; r++) {
    const c: RGB = [r / (n - 1), gg / (n - 1), b / (n - 1)]
    gradeFn?.(c); lookFn?.(c)
    data[o++] = clamp(c[0], 0, 1); data[o++] = clamp(c[1], 0, 1); data[o++] = clamp(c[2], 0, 1)
  }
  const cube = { size: n, data }
  if (cache.size > 200) cache.delete(cache.keys().next().value as string)
  cache.set(key, cube)
  return cube
}

export function hexRgb(hex: string): RGB {
  let h = hex.replace('#', '')
  if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join('')
  const n = parseInt(h.slice(0, 6), 16)
  return Number.isNaN(n) ? [255, 255, 255] : [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexRgb(hex)
  return `rgba(${r},${g},${b},${clamp(a, 0, 1)})`
}
/** Colour difference plane used for keying (0..1 around 0.5). */
export function keyPoint(hex: string): [number, number] {
  const [r, g, b] = hexRgb(hex).map((x) => x / 255)
  return [0.5 - 0.168736 * r - 0.331264 * g + 0.5 * b, 0.5 + 0.5 * r - 0.418688 * g - 0.081312 * b]
}
