import { clamp, durationOf, keyValue, sourceTime, transitionWindow } from './time.ts'
import type { AudioClip, Project, Sound, Timed, Keys } from './types.ts'

// One mixer for the preview and the export. It works on blocks of 10 ms, so a
// change is heard soon, and both sides run exactly the same code.

export const RATE = 48000
export const BLOCK = 480

export interface Pcm {
  hasAudio(mediaId: string): boolean
  /** Fills l and r with n samples from sample `from`. Silence where the file has none. */
  read(mediaId: string, from: number, n: number, l: Float32Array, r: Float32Array): void
}

type Item = Sound & Timed & { id: string; mediaId: string; start: number; in: number; out: number; keys?: Keys }

interface Source {
  key: string
  item: Item
  from: number; to: number                // samples on the timeline, with the handles of transitions
  start: number                           // sample where the item itself starts
  dur: number
  xIn: [number, number] | null            // crossfades, seconds on the timeline
  xOut: [number, number] | null
  soft: [boolean, boolean]                // take the click out of a hard start / end
  duck: number
}

function collect(p: Project, pcm: Pcm): Source[] {
  const list: Source[] = []
  const tr = p.tracks ?? {}
  const solo = Object.entries(tr).filter(([, m]) => m.solo).map(([k]) => k)
  const heard = (k: string) => !tr[k]?.muted && (!solo.length || solo.includes(k))
  const add = (item: Item, xIn: Source['xIn'], xOut: Source['xOut'], soft: Source['soft'], kind: string) => {
    if (item.muted || !pcm.hasAudio(item.mediaId)) return
    const dur = durationOf(item)
    const s = xIn && xIn[0] < item.start ? xIn[0] : item.start, e = xOut ? xOut[1] : item.start + dur
    list.push({ key: kind + item.id, item, from: Math.round(s * RATE), to: Math.round(e * RATE), start: Math.round(item.start * RATE), dur, xIn, xOut, soft, duck: item.duck ?? 0 })
  }
  const joined = (a: Item | undefined, b: Item | undefined) => !!a && !!b && a.mediaId === b.mediaId && Math.abs(a.start + durationOf(a) - b.start) < 0.002 && Math.abs(a.out - b.in) < 0.002 && !a.reverse && !b.reverse
  if (heard('main')) {
    p.clips.forEach((c, i) => {
      if (c.off) return
      const w = transitionWindow(p.clips, i), nx = p.clips[i + 1]
      const w2 = nx && !nx.off ? transitionWindow(p.clips, i + 1) : null
      add(c, w ? [w.from, w.to] : null, w2?.prev ? [w2.from, w2.to] : null, [!joined(p.clips[i - 1], c), !joined(c, nx)], 'c')
    })
  }
  for (const o of p.overlays ?? []) if (!o.off && heard(`v${o.track}`)) add(o, null, null, [true, true], 'o')
  const lanes = new Map<number, AudioClip[]>()
  for (const a of p.audio) { const k = a.track ?? 0; const l = lanes.get(k); if (l) l.push(a); else lanes.set(k, [a]) }
  for (const [k, l] of lanes) {
    if (!heard(`a${k}`)) continue
    l.forEach((a) => { if (!a.off) add(a, null, null, [!l.some((b) => joined(b, a)), !l.some((b) => joined(a, b))], 'a') })
  }
  return list
}

// ---------------------------------------------------------------- filters

class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0
  private z = new Float64Array(4)
  set(type: 'low' | 'high' | 'peak' | 'highpass', freq: number, db: number, q = 0.707) {
    const A = 10 ** (db / 40), w = (2 * Math.PI * freq) / RATE, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q)
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0
    if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A } else if (type === 'highpass') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al } else {
      const k = 2 * Math.sqrt(A) * al, d = type === 'low' ? 1 : -1
      b0 = A * (A + 1 - d * (A - 1) * c + k); b1 = d * 2 * A * (A - 1 - d * (A + 1) * c); b2 = A * (A + 1 - d * (A - 1) * c - k)
      a0 = A + 1 + d * (A - 1) * c + k; a1 = -d * 2 * (A - 1 + d * (A + 1) * c); a2 = A + 1 + d * (A - 1) * c - k
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0
    return this
  }
  run(l: Float32Array, r: Float32Array) {
    const z = this.z, { b0, b1, b2, a1, a2 } = this
    for (let i = 0; i < l.length; i++) {
      const x = l[i], y = b0 * x + z[0]; z[0] = b1 * x - a1 * y + z[1]; z[1] = b2 * x - a2 * y; l[i] = y
      const u = r[i], v = b0 * u + z[2]; z[2] = b1 * u - a1 * v + z[3]; z[3] = b2 * u - a2 * v; r[i] = v
    }
  }
}

class Compressor {
  private env = 0
  run(l: Float32Array, r: Float32Array, amount: number) {
    const thr = 0.09, make = 1 + 0.75 * amount
    for (let i = 0; i < l.length; i++) {
      const x = Math.max(Math.abs(l[i]), Math.abs(r[i]))
      this.env += (x - this.env) * (x > this.env ? 0.004 : 0.00016)
      const over = this.env > thr ? (this.env / thr) ** (-0.62 * amount) : 1
      l[i] *= over * make; r[i] *= over * make
    }
  }
}

class Reverb {
  private combs = [1557, 1617, 1491, 1422, 1277, 1356].map((n) => ({ b: new Float32Array(n), i: 0, lp: 0 }))
  private passes = [225, 556, 441, 341].map((n) => ({ b: new Float32Array(n), i: 0 }))
  run(l: Float32Array, r: Float32Array, wet: number) {
    for (let i = 0; i < l.length; i++) {
      const x = (l[i] + r[i]) * 0.5 * 0.05
      let a = 0, b = 0
      for (let c = 0; c < 6; c++) {
        const k = this.combs[c], y = k.b[k.i]
        k.lp = y * 0.72 + k.lp * 0.28
        k.b[k.i] = x + k.lp * 0.86
        k.i = k.i + 1 === k.b.length ? 0 : k.i + 1
        if (c & 1) a += y; else b += y
      }
      for (let c = 0; c < 4; c++) {
        const k = this.passes[c], y = k.b[k.i], v = c & 1 ? a : b
        k.b[k.i] = v + y * 0.5
        k.i = k.i + 1 === k.b.length ? 0 : k.i + 1
        if (c & 1) a = y - v * 0.5; else b = y - v * 0.5
      }
      l[i] = l[i] * (1 - wet * 0.35) + a * wet * 5; r[i] = r[i] * (1 - wet * 0.35) + b * wet * 5
    }
  }
}

const FFT_N = 1024, HOP = 256
const cosT = new Float64Array(FFT_N / 2), sinT = new Float64Array(FFT_N / 2), hann = new Float64Array(FFT_N), rev = new Uint16Array(FFT_N)
for (let i = 0; i < FFT_N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / FFT_N); sinT[i] = Math.sin((2 * Math.PI * i) / FFT_N) }
for (let i = 0; i < FFT_N; i++) { hann[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_N)); let x = i, y = 0; for (let b = 0; b < 10; b++) { y = (y << 1) | (x & 1); x >>= 1 } rev[i] = y }

export function fft(re: Float64Array, im: Float64Array, inverse: boolean) {
  for (let i = 0; i < FFT_N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
  for (let size = 2; size <= FFT_N; size <<= 1) {
    const half = size >> 1, step = FFT_N / size
    for (let i = 0; i < FFT_N; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
      const c = cosT[k], s = inverse ? sinT[k] : -sinT[k], a = i + j, b = a + half
      const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi
    }
  }
  if (inverse) for (let i = 0; i < FFT_N; i++) { re[i] /= FFT_N; im[i] /= FFT_N }
}

/** Lowers every frequency that is not clearly above its own noise floor. Delays the sound by FFT_N samples. */
class Denoiser {
  private inL = new Float64Array(FFT_N); private inR = new Float64Array(FFT_N)
  private outL = new Float64Array(FFT_N); private outR = new Float64Array(FFT_N)
  private pos = 0
  private floor = new Float64Array(FFT_N / 2 + 1).fill(-1); private pow = new Float64Array(FFT_N / 2 + 1); private g = new Float64Array(FFT_N / 2 + 1).fill(1)
  private re = new Float64Array(FFT_N); private im = new Float64Array(FFT_N)
  run(l: Float32Array, r: Float32Array, amount: number) {
    for (let i = 0; i < l.length; i++) {
      const p = this.pos + FFT_N - HOP
      this.inL[p] = l[i]; this.inR[p] = r[i]
      l[i] = this.outL[this.pos]; r[i] = this.outR[this.pos]
      if (++this.pos === HOP) { this.pos = 0; this.frame(amount) }
    }
  }
  private frame(amount: number) {
    const { re, im, inL, inR, outL, outR, floor, pow, g } = this
    for (let i = 0; i < FFT_N; i++) { re[i] = inL[i] * hann[i]; im[i] = inR[i] * hann[i] }
    fft(re, im, false)
    const least = 10 ** ((-30 * amount) / 20)
    for (let k = 0; k <= FFT_N / 2; k++) {
      const m = (FFT_N - k) & (FFT_N - 1)
      const e = re[k] ** 2 + im[k] ** 2 + re[m] ** 2 + im[m] ** 2
      pow[k] = pow[k] * 0.72 + e * 0.28
      if (floor[k] < 0) floor[k] = pow[k] = e
      floor[k] = pow[k] < floor[k] ? floor[k] * 0.7 + pow[k] * 0.3 : floor[k] * 1.0025 + 1e-12
      const snr = pow[k] / (floor[k] * (2.5 + 5 * amount) + 1e-12)
      const want = clamp(snr > 1 ? 1 - 0.6 / (snr * snr) : snr * 0.4, least, 1)
      g[k] = want > g[k] ? g[k] * 0.35 + want * 0.65 : g[k] * 0.82 + want * 0.18
    }
    for (let k = 0; k <= FFT_N / 2; k++) { const m = (FFT_N - k) & (FFT_N - 1); re[k] *= g[k]; im[k] *= g[k]; if (m !== k) { re[m] *= g[k]; im[m] *= g[k] } }
    fft(re, im, true)
    outL.copyWithin(0, HOP); outR.copyWithin(0, HOP); outL.fill(0, FFT_N - HOP); outR.fill(0, FFT_N - HOP)
    for (let i = 0; i < FFT_N; i++) { outL[i] += re[i] * hann[i] * 0.5; outR[i] += im[i] * hann[i] * 0.5 }
    inL.copyWithin(0, HOP); inR.copyWithin(0, HOP)
  }
}
const DENOISE_DELAY = FFT_N

// ---------------------------------------------------------------- speed

const WIN = 1920, HALF = WIN / 2, SEARCH = 640, STEP = 4
const fadeWin = new Float32Array(HALF)
for (let i = 0; i < HALF; i++) fadeWin[i] = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / HALF)

/** Plays a source faster, slower or backwards. With `keep` the pitch stays the same (WSOLA). */
class Stretcher {
  private pcm: Pcm; private item: Item; private keep: boolean
  private at = Number.NaN                 // next output sample
  private frame = 0                       // index of the next frame, each gives HALF samples
  private last = Number.NaN               // where the last frame was taken from
  private tailL = new Float32Array(HALF); private tailR = new Float32Array(HALF)
  private bufL = new Float32Array(HALF); private bufR = new Float32Array(HALF); private have = 0
  private wl = new Float32Array(WIN + SEARCH * 2 + 8); private wr = new Float32Array(WIN + SEARCH * 2 + 8)
  private tl = new Float32Array(HALF); private tr = new Float32Array(HALF)
  constructor(pcm: Pcm, item: Item, keep: boolean) { this.pcm = pcm; this.item = item; this.keep = keep }

  /** The sound as it is played, before any stretching: x counts samples from where the item starts. */
  private read(x: number, n: number, l: Float32Array, r: Float32Array) {
    const { item, pcm } = this
    if (!item.reverse) { pcm.read(item.mediaId, Math.round(item.in * RATE) + x, n, l, r); return }
    pcm.read(item.mediaId, Math.round(item.out * RATE) - x - n, n, l, r)
    l.subarray(0, n).reverse(); r.subarray(0, n).reverse()
  }
  private travelled(o: number) { const s = sourceTime(this.item, o / RATE); return (this.item.reverse ? this.item.out - s : s - this.item.in) * RATE }

  run(o: number, l: Float32Array, r: Float32Array) {
    if (!this.keep) { this.resample(o, l, r); return }
    if (o !== this.at) {                  // start again somewhere else
      this.frame = Math.floor(o / HALF)
      const x = Math.round(this.travelled(this.frame * HALF))
      this.read(x - HALF, HALF, this.tailL, this.tailR)
      for (let i = 0; i < HALF; i++) { this.tailL[i] *= 1 - fadeWin[i]; this.tailR[i] *= 1 - fadeWin[i] }
      this.last = x - HALF
      // the tail above belongs to the frame before, which started HALF earlier
      this.read(x, HALF, this.tl, this.tr)
      for (let i = 0; i < HALF; i++) { this.tailL[i] = this.tl[i] * (1 - fadeWin[i]); this.tailR[i] = this.tr[i] * (1 - fadeWin[i]) }
      this.next()
      this.have = HALF - (o - (this.frame - 1) * HALF)
      this.at = o
    }
    let done = 0
    while (done < l.length) {
      if (this.have === 0) { this.next(); this.have = HALF }
      const n = Math.min(this.have, l.length - done), from = HALF - this.have
      l.set(this.bufL.subarray(from, from + n), done); r.set(this.bufR.subarray(from, from + n), done)
      done += n; this.have -= n
    }
    this.at = o + l.length
  }

  private next() {
    const ideal = Math.round(this.travelled(this.frame * HALF)), natural = this.last + HALF
    let pick = natural
    if (Math.abs(natural - ideal) > 24) {
      const { wl, wr, tl, tr } = this
      const base = ideal - SEARCH
      this.read(base, WIN + SEARCH * 2, wl, wr)
      this.read(natural, HALF, tl, tr)
      let best = -Infinity
      pick = ideal
      for (let s = 0; s <= SEARCH * 2; s += STEP) {
        let dot = 0, e = 1e-6
        for (let i = 0; i < HALF; i += 8) { const a = wl[s + i] + wr[s + i], b = tl[i] + tr[i]; dot += a * b; e += a * a }
        const c = dot / Math.sqrt(e) - Math.abs(s - SEARCH) * 1e-7
        if (c > best) { best = c; pick = base + s }
      }
    }
    const { tl, tr } = this
    this.read(pick, HALF, tl, tr)
    for (let i = 0; i < HALF; i++) { this.bufL[i] = this.tailL[i] + tl[i] * fadeWin[i]; this.bufR[i] = this.tailR[i] + tr[i] * fadeWin[i] }
    this.read(pick + HALF, HALF, tl, tr)
    for (let i = 0; i < HALF; i++) { this.tailL[i] = tl[i] * (1 - fadeWin[i]); this.tailR[i] = tr[i] * (1 - fadeWin[i]) }
    this.last = pick
    this.frame++
  }

  private resample(o: number, l: Float32Array, r: Float32Array) {
    const n = l.length, a = this.travelled(o), b = this.travelled(o + n)
    const base = Math.floor(a) - 2, count = Math.max(8, Math.ceil(b) - base + 4)
    if (this.wl.length < count) { this.wl = new Float32Array(count); this.wr = new Float32Array(count) }
    this.read(base, count, this.wl, this.wr)
    const span = Math.max(1, Math.round((b - a) / n))
    for (let i = 0; i < n; i++) {
      const x = a + ((b - a) * i) / n - base, k = Math.floor(x), f = x - k
      if (span <= 1) { l[i] = this.wl[k] * (1 - f) + this.wl[k + 1] * f; r[i] = this.wr[k] * (1 - f) + this.wr[k + 1] * f } else {
        let sl = 0, sr = 0
        for (let j = 0; j < span; j++) { sl += this.wl[k + j] ?? 0; sr += this.wr[k + j] ?? 0 }
        l[i] = sl / span; r[i] = sr / span
      }
    }
  }
}

// ---------------------------------------------------------------- mixer

const WARM = 9600                         // samples a filter hears before its first block counts

class Voice {
  src: Source
  private pcm: Pcm
  private at = Number.NaN
  private stretch: Stretcher | null = null
  private eq: Biquad[] = []
  private comp: Compressor | null = null
  private rev: Reverb | null = null
  private den: Denoiser | null = null
  private sig = ''
  l = new Float32Array(BLOCK); r = new Float32Array(BLOCK)
  constructor(src: Source, pcm: Pcm) { this.src = src; this.pcm = pcm }

  update(src: Source) {
    this.src = src
    const i = src.item
    const sig = JSON.stringify([i.mediaId, i.in, i.out, i.speed, i.reverse, i.speedCurve, i.pitch, src.start, i.eqLow, i.eqMid, i.eqHigh, !!i.enhance, !!i.denoise, !!i.reverb])
    if (sig !== this.sig) { this.sig = sig; this.at = Number.NaN }
  }

  private setup() {
    const i = this.src.item
    this.stretch = (i.speed && i.speed !== 1) || i.reverse || (i.speedCurve?.length ?? 0) >= 2 ? new Stretcher(this.pcm, i, i.pitch !== 'shift') : null
    this.eq = []
    if (i.eqLow) this.eq.push(new Biquad().set('low', 140, i.eqLow))
    if (i.eqMid) this.eq.push(new Biquad().set('peak', 1000, i.eqMid, 0.7))
    if (i.eqHigh) this.eq.push(new Biquad().set('high', 6000, i.eqHigh))
    if (i.enhance) this.eq.push(new Biquad().set('highpass', 85, 0), new Biquad().set('peak', 280, -3 * i.enhance, 1), new Biquad().set('peak', 3600, 4.5 * i.enhance, 0.8), new Biquad().set('high', 9000, 2.5 * i.enhance))
    this.comp = i.enhance ? new Compressor() : null
    this.rev = i.reverb ? new Reverb() : null
    this.den = i.denoise ? new Denoiser() : null
  }

  private raw(n: number) {                // n: sample on the timeline
    const o = n - this.src.start, i = this.src.item
    if (this.stretch) this.stretch.run(o, this.l, this.r)
    else this.pcm.read(i.mediaId, Math.round(i.in * RATE) + o, BLOCK, this.l, this.r)
  }
  private chain(n: number) {
    const i = this.src.item, { l, r } = this
    this.raw(n + (this.den ? DENOISE_DELAY : 0))
    this.den?.run(l, r, i.denoise as number)
    for (const e of this.eq) e.run(l, r)
    this.comp?.run(l, r, i.enhance as number)
    this.rev?.run(l, r, i.reverb as number)
  }

  /** Renders the block at timeline sample n into l and r. */
  block(n: number) {
    if (n !== this.at) {
      this.setup()
      if (this.eq.length || this.den || this.rev) for (let k = Math.max(n - WARM, Math.floor(this.src.from / BLOCK) * BLOCK - (this.den ? 2400 : 0)); k < n; k += BLOCK) this.chain(k)
    }
    this.chain(n)
    this.at = n + BLOCK
    this.level(n)
  }

  private gain(t: number): number {       // t: seconds on the timeline
    const s = this.src, i = s.item, local = t - i.start
    let g = keyValue(i.keys?.volume, local, i.volume)
    if (i.gain) g *= 10 ** (i.gain / 20)
    if (i.fadeIn > 0 && local < i.fadeIn) g *= clamp(local / i.fadeIn, 0, 1)
    if (i.fadeOut > 0 && local > s.dur - i.fadeOut) g *= clamp((s.dur - local) / i.fadeOut, 0, 1)
    if (s.xIn && t < s.xIn[1]) g *= Math.sin((clamp((t - s.xIn[0]) / (s.xIn[1] - s.xIn[0]), 0, 1) * Math.PI) / 2)
    if (s.xOut && t > s.xOut[0]) g *= Math.cos((clamp((t - s.xOut[0]) / (s.xOut[1] - s.xOut[0]), 0, 1) * Math.PI) / 2)
    return g
  }

  private level(n: number) {
    const { l, r, src } = this, i = src.item
    const pan = clamp(keyValue(i.keys?.pan, (n - src.start) / RATE, i.pan ?? 0), -1, 1)
    const pl = pan > 0 ? 1 - pan : 1, pr = pan < 0 ? 1 + pan : 1
    const SUB = 60
    let g0 = this.gain(n / RATE)
    for (let b = 0; b < BLOCK; b += SUB) {
      const g1 = this.gain((n + b + SUB) / RATE)
      for (let j = 0; j < SUB; j++) { const g = g0 + ((g1 - g0) * j) / SUB; l[b + j] *= g * pl; r[b + j] *= g * pr }
      g0 = g1
    }
    // hard edges, to the sample
    const a = src.from - n, z = src.to - n
    if (a > 0) { l.fill(0, 0, Math.min(BLOCK, a)); r.fill(0, 0, Math.min(BLOCK, a)) }
    if (z < BLOCK) { l.fill(0, Math.max(0, z)); r.fill(0, Math.max(0, z)) }
    const SOFT = 96
    if (src.soft[0] && a + SOFT > 0 && a < BLOCK) for (let j = Math.max(0, a); j < Math.min(BLOCK, a + SOFT); j++) { const q = (j - a) / SOFT; l[j] *= q; r[j] *= q }
    if (src.soft[1] && z - SOFT < BLOCK && z > 0) for (let j = Math.max(0, z - SOFT); j < Math.min(BLOCK, z); j++) { const q = (z - j) / SOFT; l[j] *= q; r[j] *= q }
  }
}

const CEILING = 0.97

export class Mixer {
  private pcm: Pcm
  private sources: Source[] = []
  private voices = new Map<string, Voice>()
  private master = 1
  private at = Number.NaN
  private duckGain = 1; private duckLevel = 0
  // One block is always made ahead, so the limiter can turn down before a peak.
  private nextL = new Float32Array(BLOCK); private nextR = new Float32Array(BLOCK); private nextG = 1
  private edge = 1
  constructor(project: Project, pcm: Pcm) { this.pcm = pcm; this.update(project) }

  update(p: Project) {
    this.sources = collect(p, this.pcm)
    this.master = p.masterVolume ?? 1
    const keep = new Set(this.sources.map((s) => s.key))
    for (const k of this.voices.keys()) if (!keep.has(k)) this.voices.delete(k)
    for (const s of this.sources) this.voices.get(s.key)?.update(s)
  }

  /** The parts of files that are needed to mix n samples from `from`. */
  needs(from: number, n: number): { mediaId: string; from: number; to: number }[] {
    const out: { mediaId: string; from: number; to: number }[] = []
    for (const s of this.sources) {
      const heavy = s.item.denoise || s.item.enhance || s.item.reverb || s.item.eqLow || s.item.eqMid || s.item.eqHigh
      const a = Math.max(from - (heavy ? WARM + 2400 : 0), s.from - 2400), b = Math.min(from + n + BLOCK * 2 + (s.item.denoise ? DENOISE_DELAY : 0), s.to + 2400)
      if (b <= a || s.from >= from + n + BLOCK || s.to <= from) continue
      const t0 = sourceTime(s.item, (a - s.start) / RATE), t1 = sourceTime(s.item, (b - s.start) / RATE)
      const pad = (s.item.speed && s.item.speed !== 1) || s.item.reverse || s.item.speedCurve ? 0.08 : 0
      out.push({ mediaId: s.item.mediaId, from: Math.floor((Math.min(t0, t1) - pad) * RATE), to: Math.ceil((Math.max(t0, t1) + pad) * RATE) })
    }
    return out
  }

  private mix(n: number, L: Float32Array, R: Float32Array): number {
    L.fill(0); R.fill(0)
    const ducked: Voice[] = []
    for (const s of this.sources) {
      if (n + BLOCK <= s.from || n >= s.to) continue
      let v = this.voices.get(s.key)
      if (!v) { v = new Voice(s, this.pcm); v.update(s); this.voices.set(s.key, v) }
      v.block(n)
      if (s.duck > 0) { ducked.push(v); continue }
      for (let i = 0; i < BLOCK; i++) { L[i] += v.l[i]; R[i] += v.r[i] }
    }
    let e = 0
    for (let i = 0; i < BLOCK; i++) e += L[i] * L[i] + R[i] * R[i]
    const level = Math.sqrt(e / (BLOCK * 2))
    this.duckLevel = Math.max(level, this.duckLevel * 0.975)
    const want = 1 - clamp((this.duckLevel - 0.004) / 0.02, 0, 1)      // 1 = nobody speaks
    const g0 = this.duckGain
    this.duckGain += (want - this.duckGain) * (want < this.duckGain ? 0.16 : 0.035)
    for (const v of ducked) {
      const d = v.src.duck * 0.88, a = 1 - d * (1 - g0), b = 1 - d * (1 - this.duckGain)
      for (let i = 0; i < BLOCK; i++) { const g = a + ((b - a) * i) / BLOCK; L[i] += v.l[i] * g; R[i] += v.r[i] * g }
    }
    let peak = 0
    if (this.master !== 1) for (let i = 0; i < BLOCK; i++) { L[i] *= this.master; R[i] *= this.master }
    for (let i = 0; i < BLOCK; i++) { const x = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (x > peak) peak = x }
    return peak > CEILING ? CEILING / peak : 1
  }

  /** Mixes from timeline sample `from` (a multiple of BLOCK) into l and r (whole blocks). Returns the peaks. */
  render(from: number, l: Float32Array, r: Float32Array): [number, number] {
    if (from !== this.at) {
      this.duckGain = 1; this.duckLevel = 0
      if (this.sources.some((s) => s.duck > 0)) for (let k = Math.max(0, from - RATE); k < from; k += BLOCK) this.mix(k, this.nextL, this.nextR)
      this.nextG = this.mix(from, this.nextL, this.nextR)
      this.edge = this.nextG
    }
    let pl = 0, pr = 0
    for (let b = 0; b < l.length; b += BLOCK) {
      const L = l.subarray(b, b + BLOCK), R = r.subarray(b, b + BLOCK)
      L.set(this.nextL); R.set(this.nextR)
      const g = this.nextG
      this.nextG = this.mix(from + b + BLOCK, this.nextL, this.nextR)
      const e0 = this.edge, e1 = Math.min(g, this.nextG, e0 + 0.02)
      this.edge = e1
      if (e0 < 1 || e1 < 1) for (let i = 0; i < BLOCK; i++) { const k = e0 + ((e1 - e0) * i) / BLOCK; L[i] *= k; R[i] *= k }
      for (let i = 0; i < BLOCK; i++) { const x = Math.abs(L[i]), y = Math.abs(R[i]); if (x > pl) pl = x; if (y > pr) pr = y }
    }
    this.at = from + l.length
    return [pl, pr]
  }
}

// ---------------------------------------------------------------- loudness (ITU-R BS.1770)

/** Integrated loudness in LUFS. `block` gives 100 ms of 48 kHz stereo at a time, or null at the end. */
export function loudness(next: (l: Float32Array, r: Float32Array) => boolean): number {
  const mk = (b0: number, b1: number, b2: number, a1: number, a2: number) => { const q = new Biquad(); Object.assign(q, { b0, b1, b2, a1, a2 }); return q }
  const shelf = mk(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585)
  const hp = mk(1, -2, 1, -1.99004745483398, 0.99007225036621)
  const n = RATE / 10, l = new Float32Array(n), r = new Float32Array(n), parts: number[] = []
  while (next(l, r)) {
    shelf.run(l, r); hp.run(l, r)
    let e = 0
    for (let i = 0; i < n; i++) e += l[i] * l[i] + r[i] * r[i]
    parts.push(e / n)
  }
  const blocks: number[] = []
  for (let i = 0; i + 4 <= parts.length; i++) blocks.push((parts[i] + parts[i + 1] + parts[i + 2] + parts[i + 3]) / 4)
  if (!blocks.length && parts.length) blocks.push(parts.reduce((a, b) => a + b, 0) / parts.length)
  const lufs = (e: number) => -0.691 + 10 * Math.log10(Math.max(1e-12, e))
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / Math.max(1, x.length)
  const loud = blocks.filter((e) => lufs(e) > -70)
  if (!loud.length) return -70
  const gate = lufs(mean(loud)) - 10
  return lufs(mean(loud.filter((e) => lufs(e) > gate)))
}
