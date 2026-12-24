import type { Clip, AudioClip, ProjectBody } from './types.ts';
import { arr, clamp, clipDur, num, sampleKeys, speedOf, trackState, transitions, fadeAt } from './timeline.ts';

/** The one and only sound mixer. The preview runs it in a worker, the export runs
 *  it in Node, both on the same 48 kHz PCM, so what you hear is what you export. */
export const SR = 48000;
export type ReadPcm = (mediaId: string, denoise: boolean, start: number, count: number, L: Float32Array, R: Float32Array) => void;
export interface PcmNeed { mediaId: string; denoise: boolean; start: number; count: number }

interface Voice {
  key: string; item: Clip | AudioClip; kind: 'main' | 'overlay' | 'audio';
  s0: number; s1: number; dur: number; duck: number; trackGain: number;
  inA: number; inB: number; outA: number; outB: number;
}

function buildVoices(p: ProjectBody): Voice[] {
  const out: Voice[] = [], trs = transitions(p);
  const add = (item: Clip | AudioClip, kind: Voice['kind'], track: string) => {
    const ts = trackState(p, track);
    if (item.muted || ts.muted) return;
    const dur = clipDur(item);
    const v: Voice = { key: kind + ':' + item.id, item, kind, dur, duck: kind === 'audio' ? clamp(num(item.duck, 0), 0, 1) : 0, trackGain: num(ts.volume, 1), s0: 0, s1: 0, inA: 0, inB: 0, outA: 0, outB: 0 };
    let a = item.start, b = item.start + dur;
    if (kind === 'main') for (const w of trs) {
      if (w.to === item) { v.inA = w.start; v.inB = w.end; a = Math.min(a, w.start); }
      if (w.from === item) { v.outA = w.start; v.outB = w.end; b = Math.max(b, w.end); }
    }
    v.s0 = Math.round(a * SR); v.s1 = Math.round(b * SR);
    out.push(v);
  };
  for (const c of arr(p.clips)) add(c, 'main', 'main');
  for (const c of arr(p.overlays)) add(c, 'overlay', 'v' + num(c.track, 1));
  for (const c of arr(p.audio)) add(c, 'audio', 'a' + num(c.track, 0));
  return out;
}

class Biquad {
  z = [0, 0, 0, 0]; k: number[];
  constructor(k: number[]) { this.k = k; }
  run(L: Float32Array, R: Float32Array, n: number) {
    const [b0, b1, b2, a1, a2] = this.k; let [l1, l2, r1, r2] = this.z;
    for (let i = 0; i < n; i++) {
      const x = L[i], y = b0 * x + l1; l1 = b1 * x - a1 * y + l2; l2 = b2 * x - a2 * y; L[i] = y;
      const u = R[i], w = b0 * u + r1; r1 = b1 * u - a1 * w + r2; r2 = b2 * u - a2 * w; R[i] = w;
    }
    this.z = [l1, l2, r1, r2];
  }
}
function biquad(type: 'hp' | 'peak' | 'low' | 'high', f: number, q: number, db: number) {
  const A = Math.pow(10, db / 40), w = (2 * Math.PI * f) / SR, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q), sq = 2 * Math.sqrt(A) * al;
  let b0, b1, b2, a0, a1, a2;
  if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
  else if (type === 'low') { b0 = A * (A + 1 - (A - 1) * cs + sq); b1 = 2 * A * (A - 1 - (A + 1) * cs); b2 = A * (A + 1 - (A - 1) * cs - sq); a0 = A + 1 + (A - 1) * cs + sq; a1 = -2 * (A - 1 + (A + 1) * cs); a2 = A + 1 + (A - 1) * cs - sq; }
  else { b0 = A * (A + 1 + (A - 1) * cs + sq); b1 = -2 * A * (A - 1 + (A + 1) * cs); b2 = A * (A + 1 + (A - 1) * cs - sq); a0 = A + 1 - (A - 1) * cs + sq; a1 = 2 * (A - 1 - (A + 1) * cs); a2 = A + 1 - (A - 1) * cs - sq; }
  return new Biquad([b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]);
}

const N = 2048, HOP = 1024, SEEK = 480;
const WIN = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / N));

/** Pitch-preserving time stretch (WSOLA). */
class Stretch {
  g = -2; prev = 0; tL = new Float32Array(HOP); tR = new Float32Array(HOP); oL = new Float32Array(HOP); oR = new Float32Array(HOP);
  bL = new Float32Array(N + 2 * SEEK); bR = new Float32Array(N + 2 * SEEK); pL = new Float32Array(HOP); pR = new Float32Array(HOP);
  read: (start: number, count: number, L: Float32Array, R: Float32Array) => void; base: number; speed: number;
  constructor(read: Stretch['read'], base: number, speed: number) { this.read = read; this.base = base; this.speed = speed; }
  private tail(src: number) {
    const L = new Float32Array(HOP), R = new Float32Array(HOP);
    this.read(src + HOP, HOP, L, R);
    for (let i = 0; i < HOP; i++) { this.tL[i] = L[i] * WIN[i + HOP]; this.tR[i] = R[i] * WIN[i + HOP]; }
    this.prev = src;
  }
  private block(g: number) {
    if (this.g === g) return;
    const nominal = Math.round(this.base + g * HOP * this.speed);
    if (this.g !== g - 1) this.tail(Math.round(this.base + (g - 1) * HOP * this.speed));
    this.read(this.prev + HOP, HOP, this.pL, this.pR);
    this.read(nominal - SEEK, N + 2 * SEEK, this.bL, this.bR);
    const score = (d: number) => {
      let s = 0, e = 1e-6; const o = SEEK + d;
      for (let i = 0; i < HOP; i += 4) { const x = this.bL[o + i] + this.bR[o + i]; s += x * (this.pL[i] + this.pR[i]); e += x * x; }
      return s / Math.sqrt(e);
    };
    let best = 0, bs = score(0) * 1.0001;
    for (let d = -SEEK; d <= SEEK; d += 8) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    const c = best;
    for (let d = Math.max(-SEEK, c - 7); d <= Math.min(SEEK, c + 7); d++) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    const o = SEEK + best;
    for (let i = 0; i < HOP; i++) {
      this.oL[i] = this.tL[i] + this.bL[o + i] * WIN[i]; this.oR[i] = this.tR[i] + this.bR[o + i] * WIN[i];
      this.tL[i] = this.bL[o + HOP + i] * WIN[i + HOP]; this.tR[i] = this.bR[o + HOP + i] * WIN[i + HOP];
    }
    this.prev = nominal + best; this.g = g;
  }
  render(from: number, n: number, L: Float32Array, R: Float32Array, at: number) {
    for (let i = 0; i < n;) {
      const p = from + i, g = Math.floor(p / HOP), o = p - g * HOP, m = Math.min(n - i, HOP - o);
      this.block(g);
      L.set(this.oL.subarray(o, o + m), at + i); R.set(this.oR.subarray(o, o + m), at + i);
      i += m;
    }
  }
}

interface VoiceState { sig: string; stretch?: Stretch; filters: Biquad[]; env: number; comp: boolean }

export class Mixer {
  pos = 0;
  private p!: ProjectBody; private voices: Voice[] = []; private st = new Map<string, VoiceState>();
  private read: ReadPcm; private duckEnv = 0; private lim = 1;
  constructor(p: ProjectBody, read: ReadPcm) { this.read = read; this.setProject(p); }
  setProject(p: ProjectBody) { this.p = p; this.voices = buildVoices(p); }
  seek(sample: number) { this.pos = sample; this.st.clear(); this.duckEnv = 0; this.lim = 1; }

  needs(from: number, n: number): PcmNeed[] {
    const out: PcmNeed[] = [];
    for (const v of this.voices) {
      const a = Math.max(from, v.s0), b = Math.min(from + n, v.s1);
      if (a >= b) continue;
      const sp = speedOf(v.item), at = (s: number) => (v.item.in + (s / SR - v.item.start) * sp) * SR;
      const pad = sp === 1 ? 8 : 4 * N;
      const s = Math.max(0, Math.floor(at(a)) - pad), e = Math.ceil(at(b)) + pad;
      if (e > s) out.push({ mediaId: v.item.mediaId, denoise: !!v.item.denoise, start: s, count: e - s });
    }
    return out;
  }

  private state(v: Voice): VoiceState {
    const it = v.item, sp = speedOf(it);
    const sig = [it.mediaId, !!it.denoise, sp, it.keepPitch !== false, it.in, v.s0, !!it.enhance, num(it.bass, 0), num(it.treble, 0)].join();
    let s = this.st.get(v.key);
    if (s && s.sig === sig) return s;
    s = { sig, filters: [], env: 0, comp: !!it.enhance };
    if (it.enhance) s.filters.push(biquad('hp', 85, 0.707, 0), biquad('peak', 300, 1, -2.5), biquad('peak', 3500, 0.8, 3));
    if (num(it.bass, 0)) s.filters.push(biquad('low', 140, 0.707, clamp(num(it.bass, 0), -18, 18)));
    if (num(it.treble, 0)) s.filters.push(biquad('high', 5000, 0.707, clamp(num(it.treble, 0), -18, 18)));
    if (sp !== 1 && it.keepPitch !== false) {
      const base = (it.in + (v.s0 / SR - it.start) * sp) * SR;
      s.stretch = new Stretch((a, c, L, R) => this.read(it.mediaId, !!it.denoise, a, c, L, R), base, sp);
    }
    this.st.set(v.key, s);
    return s;
  }

  private gain(v: Voice, t: number): number {
    const it = v.item, rel = t - it.start;
    const keys = it.keyframes?.volume;
    let g = (Array.isArray(keys) && keys.length ? sampleKeys(keys, rel) : num(it.volume, 1)) * v.trackGain * fadeAt(clamp(rel, 0, v.dur), v.dur, it.fadeIn, it.fadeOut);
    if (v.inB > v.inA && t < v.inB) g *= Math.sin((clamp((t - v.inA) / (v.inB - v.inA), 0, 1) * Math.PI) / 2);
    if (v.outB > v.outA && t > v.outA) g *= Math.cos((clamp((t - v.outA) / (v.outB - v.outA), 0, 1) * Math.PI) / 2);
    return g;
  }

  /** Next n samples of the finished mix. */
  render(n: number): [Float32Array, Float32Array] {
    const from = this.pos, L = new Float32Array(n), R = new Float32Array(n);
    const run = (v: Voice, duck: Float32Array | null) => {
      const a = Math.max(from, v.s0), b = Math.min(from + n, v.s1), m = b - a;
      if (m <= 0) return;
      const it = v.item, sp = speedOf(it), s = this.state(v), off = a - from;
      const x = new Float32Array(m), y = new Float32Array(m);
      if (sp === 1) this.read(it.mediaId, !!it.denoise, a + Math.round((it.in - it.start) * SR), m, x, y);
      else if (s.stretch) s.stretch.render(a - v.s0, m, x, y, 0);
      else {
        const p0 = (it.in + (a / SR - it.start) * sp) * SR, i0 = Math.floor(p0), cnt = Math.ceil(m * sp) + 3;
        const sl = new Float32Array(cnt), sr = new Float32Array(cnt); this.read(it.mediaId, !!it.denoise, i0, cnt, sl, sr);
        for (let i = 0; i < m; i++) { const q = p0 - i0 + i * sp, k = Math.floor(q), f = q - k; x[i] = sl[k] + (sl[k + 1] - sl[k]) * f; y[i] = sr[k] + (sr[k + 1] - sr[k]) * f; }
      }
      for (const f of s.filters) f.run(x, y, m);
      if (s.comp) {
        const at = 1 - Math.exp(-1 / (0.005 * SR)), rl = 1 - Math.exp(-1 / (0.12 * SR)), thr = 0.08, mk = 1.8; let e = s.env;
        for (let i = 0; i < m; i++) { const k = Math.max(Math.abs(x[i]), Math.abs(y[i])); e += (k - e) * (k > e ? at : rl); const g = (e > thr ? Math.pow(thr / e, 0.667) : 1) * mk; x[i] *= g; y[i] *= g; }
        s.env = e;
      }
      const pan = clamp(num(it.pan, 0), -1, 1), pl = Math.min(1, 1 - pan), pr = Math.min(1, 1 + pan);
      for (let i = 0; i < m; i += 32) {
        const e = Math.min(m, i + 32), g0 = this.gain(v, (a + i) / SR), g1 = this.gain(v, (a + e) / SR), dg = (g1 - g0) / (e - i);
        for (let j = i, g = g0; j < e; j++, g += dg) { const k = duck ? g * (1 - v.duck * 0.9 * duck[off + j]) : g; L[off + j] += x[j] * k * pl; R[off + j] += y[j] * k * pr; }
      }
    };
    let ducked = false;
    for (const v of this.voices) if (v.duck > 0) ducked = true; else run(v, null);
    if (ducked) {
      const d = new Float32Array(n), at = 1 - Math.exp(-1 / (0.06 * SR)), rl = 1 - Math.exp(-1 / (0.5 * SR)); let e = this.duckEnv, k = 0;
      for (let i = 0; i < n; i++) { k = Math.max(k * 0.9995, Math.abs(L[i]), Math.abs(R[i])); const target = clamp((k - 0.01) / 0.05, 0, 1); e += (target - e) * (target > e ? at : rl); d[i] = e; }
      this.duckEnv = e;
      for (const v of this.voices) if (v.duck > 0) run(v, d);
    }
    const mv = clamp(num(this.p.masterVolume, 1), 0, 2), rl = 1 - Math.exp(-1 / (0.1 * SR)); let g = this.lim;
    for (let i = 0; i < n; i++) {
      const x = L[i] * mv, y = R[i] * mv, pk = Math.max(Math.abs(x), Math.abs(y)), want = pk > 0.985 ? 0.985 / pk : 1;
      g = want < g ? want : g + (want - g) * rl; if (g > want) g = want;
      L[i] = x * g; R[i] = y * g;
    }
    this.lim = g; this.pos += n;
    return [L, R];
  }
}
