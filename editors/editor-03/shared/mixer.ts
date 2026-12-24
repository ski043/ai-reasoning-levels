import type { AudioFx, AudioItem, Clip, MediaInfo, Project } from './model.ts';
import { clamp, durOf, exactFps, speedOf, toFrame, valueAt } from './model.ts';
import { compile, fadeGain } from './scene.ts';

// The audio mixer. The preview plays exactly these samples and the export encodes them.

export const SR = 48000;
export interface PcmSource {
  /** Adds nothing outside the file. Returns false when the samples are not loaded yet (they are then silent). */
  read(mediaId: string, clean: boolean, from: number, n: number, L: Float32Array, R: Float32Array): boolean;
}

const CTRL = 64; // gain is computed every 64 samples and interpolated
const HOP = 960, SEEK = 480;
const HANN = Float32Array.from({ length: HOP * 2 }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / HOP));

interface Voice {
  item: Clip | AudioItem; id: string; mediaId: string; a: number; b: number; s0: number; len: number; dur: number;
  tin: [number, number] | null; tout: [number, number] | null; duck: number;
}
class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0; z = new Float64Array(4);
  set(type: 'low' | 'mid' | 'high', f: number, db: number) {
    const A = 10 ** (db / 40), w = (2 * Math.PI * f) / SR, c = Math.cos(w), s = Math.sin(w);
    let b0, b1, b2, a0, a1, a2;
    if (type === 'mid') { const al = s / (2 * 0.6); b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else {
      const al = (s / 2) * Math.SQRT2, q = 2 * Math.sqrt(A) * al, k = type === 'low' ? 1 : -1;
      b0 = A * (A + 1 - k * (A - 1) * c + q); b1 = 2 * k * A * (A - 1 - k * (A + 1) * c); b2 = A * (A + 1 - k * (A - 1) * c - q);
      a0 = A + 1 + k * (A - 1) * c + q; a1 = -2 * k * (A - 1 + k * (A + 1) * c); a2 = A + 1 + k * (A - 1) * c - q;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  run(x: Float32Array, n: number, ch: 0 | 1) {
    const { b0, b1, b2, a1, a2, z } = this; let z1 = z[ch * 2], z2 = z[ch * 2 + 1];
    for (let i = 0; i < n; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
    z[ch * 2] = Math.abs(z1) < 1e-20 ? 0 : z1; z[ch * 2 + 1] = Math.abs(z2) < 1e-20 ? 0 : z2;
  }
}
interface VState { next: number; eq: Biquad[]; env: number; echoL: Float32Array | null; echoR: Float32Array | null; echoPos: number; hop: number; last: number; tailL: Float32Array; tailR: Float32Array; outL: Float32Array; outR: Float32Array }
const newState = (): VState => ({ next: -1, eq: [new Biquad(), new Biquad(), new Biquad()], env: 0, echoL: null, echoR: null, echoPos: 0, hop: -2, last: 0, tailL: new Float32Array(HOP), tailR: new Float32Array(HOP), outL: new Float32Array(HOP), outR: new Float32Array(HOP) });

export class Mixer {
  private voices: Voice[] = []; private states = new Map<string, VState>(); private pcm: PcmSource; private master = 1;
  private pos = -1; private duckEnv = 0; private lim = 1; complete = true;
  private tL = new Float32Array(0); private tR = new Float32Array(0); private sL = new Float32Array(0); private sR = new Float32Array(0);

  constructor(pcm: PcmSource) { this.pcm = pcm; }

  /** Can be called while playing; filters and echoes carry on without a click. */
  load(p: Project, media: (id: string) => MediaInfo | undefined) {
    this.voices = []; this.master = p.masterVolume ?? 1;
    const fps = exactFps(p.fps), S = (f: number) => Math.round((f / fps) * SR);
    const solo = Object.entries(p.tracks ?? {}).filter(([, t]) => t.solo).map(([k]) => k);
    const on = (track: string) => !p.tracks?.[track]?.muted && (!solo.length || solo.includes(track));
    const add = (item: Clip | AudioItem, key: string, a: number | null, b: number | null, tin: [number, number] | null, tout: [number, number] | null) => {
      if (item.muted || !media(item.mediaId)?.hasAudio) return;
      const dur = durOf(item), s0 = Math.round(item.start * SR), len = Math.round(dur * SR);
      this.voices.push({ item, id: key + item.id, mediaId: item.mediaId, a: a ?? s0, b: b ?? s0 + len, s0, len, dur, tin, tout, duck: (item as AudioItem).duck ?? 0 });
    };
    if (on('v0')) {
      const c = compile({ ...p, tracks: {}, overlays: [], titles: [], graphics: [] }, media);
      c.main.forEach((s, i) => {
        const tin: [number, number] | null = s.tin ? [S(s.a), S(s.a + s.tin)] : null, nx = c.main[i + 1], tout: [number, number] | null = s.tout && nx ? [S(nx.a), S(nx.a + nx.tin)] : null;
        add(s.clip, 'c', tin?.[0] ?? null, tout?.[1] ?? null, tin, tout);
      });
    }
    for (const c of p.overlays ?? []) if (on(`v${c.track ?? 1}`)) add(c, 'o', null, null, null, null);
    for (const c of p.audio) if (on(`a${c.track ?? 0}`)) add(c, 'a', null, null, null, null);
    this.voices.sort((x, y) => (x.duck > 0 ? 1 : 0) - (y.duck > 0 ? 1 : 0)); // speech first, music that ducks after it
    const ids = new Set(this.voices.map((v) => v.id));
    for (const k of this.states.keys()) if (!ids.has(k)) this.states.delete(k);
  }

  /** What has to be loaded to play from sample `from` to `to`, in source samples. */
  needs(from: number, to: number): { mediaId: string; clean: boolean; a: number; b: number }[] {
    const out = [];
    for (const v of this.voices) {
      if (v.b <= from || v.a >= to) continue;
      const sp = speedOf(v.item), i0 = v.item.in * SR, o0 = v.item.out * SR, k0 = (Math.max(from, v.a) - v.s0) * sp, k1 = (Math.min(to, v.b) - v.s0) * sp;
      out.push({ mediaId: v.mediaId, clean: !!v.item.audioFx?.denoise, a: Math.max(0, Math.floor((v.item.reverse ? o0 - k1 : i0 + k0) - 4000)), b: Math.ceil((v.item.reverse ? o0 - k0 : i0 + k1) + 4000) });
    }
    return out;
  }

  render(from: number, n: number): [Float32Array, Float32Array] {
    const L = new Float32Array(n), R = new Float32Array(n);
    if (this.tL.length < n) { this.tL = new Float32Array(n); this.tR = new Float32Array(n); }
    if (this.pos !== from) { for (const s of this.states.values()) s.next = -1; this.duckEnv = 0; this.lim = 1; }
    this.pos = from + n; this.complete = true;
    let duck: Float32Array | null = null;
    for (const v of this.voices) {
      const a = Math.max(from, v.a), b = Math.min(from + n, v.b);
      if (v.duck > 0 && !duck) duck = this.duckCurve(L, R, n);
      if (b <= a) continue;
      let st = this.states.get(v.id); if (!st) this.states.set(v.id, (st = newState()));
      const m = b - a, l = this.tL.subarray(0, m), r = this.tR.subarray(0, m);
      if (st.next !== a) { for (const q of st.eq) q.z.fill(0); st.env = 0; st.echoL?.fill(0); st.echoR?.fill(0); st.hop = -2; }
      st.next = b;
      this.fetch(v, st, a - v.s0, m, l, r);
      this.effects(v.item.audioFx, st, l, r, m);
      const pan = clamp((v.item.audioFx?.pan ?? 0) / 100, -1, 1), pl = Math.min(1, 1 - pan), pr = Math.min(1, 1 + pan), off = a - from;
      let g0 = this.gain(v, a);
      for (let i = 0; i < m; i += CTRL) {
        const e = Math.min(m, i + CTRL), g1 = this.gain(v, a + e), dg = (g1 - g0) / (e - i);
        for (let j = i, g = g0; j < e; j++, g += dg) {
          const d = duck && v.duck > 0 ? g * 10 ** ((-(v.duck / 100) * 26 * duck[(off + j) >> 6]) / 20) : g;
          L[off + j] += l[j] * d * pl; R[off + j] += r[j] * d * pr;
        }
        g0 = g1;
      }
    }
    // Peak limiter: untouched below full scale, fast attack and slow release above it.
    let g = this.lim; const rel = 1 - Math.exp(-1 / (0.15 * SR)), M = this.master;
    for (let i = 0; i < n; i++) {
      const x = L[i] * M, y = R[i] * M, p = Math.max(Math.abs(x), Math.abs(y));
      g += (1 - g) * rel; if (p * g > 1) g = 1 / p; if (g > 0.99999) g = 1;
      L[i] = x * g; R[i] = y * g;
    }
    this.lim = g;
    return [L, R];
  }

  private gain(v: Voice, s: number): number {
    const t = (s - v.s0) / SR, it = v.item;
    let g = valueAt(it, 'volume', clamp(t, 0, v.dur), it.volume) * fadeGain(it, clamp(t, 0, v.dur), v.dur);
    if (v.tin && s < v.tin[1]) g *= Math.sin(clamp((s - v.tin[0]) / (v.tin[1] - v.tin[0]), 0, 1) * Math.PI / 2);
    if (v.tout && s > v.tout[0]) g *= Math.cos(clamp((s - v.tout[0]) / (v.tout[1] - v.tout[0]), 0, 1) * Math.PI / 2);
    return g;
  }

  private duckCurve(L: Float32Array, R: Float32Array, n: number): Float32Array {
    const k = Math.ceil(n / 64), out = new Float32Array(k), dt = 64 / SR, at = 1 - Math.exp(-dt / 0.06), re = 1 - Math.exp(-dt / 0.45);
    let e = this.duckEnv;
    for (let i = 0; i < k; i++) {
      let p = 0; for (let j = i * 64; j < Math.min(n, i * 64 + 64); j++) p = Math.max(p, Math.abs(L[j]), Math.abs(R[j]));
      const tgt = clamp((p - 0.012) / 0.05, 0, 1); e += (tgt - e) * (tgt > e ? at : re); out[i] = e;
    }
    this.duckEnv = e; return out;
  }

  /** u counts source samples from the clip's in point (or backwards from its out point). */
  private src(v: Voice, u: number, n: number, l: Float32Array, r: Float32Array) {
    const it = v.item, clean = !!it.audioFx?.denoise;
    l.fill(0, 0, n); r.fill(0, 0, n);
    if (!it.reverse) { if (!this.pcm.read(v.mediaId, clean, Math.round(it.in * SR) + u, n, l, r)) this.complete = false; return; }
    if (!this.pcm.read(v.mediaId, clean, Math.round(it.out * SR) - u - n, n, l, r)) this.complete = false;
    l.subarray(0, n).reverse(); r.subarray(0, n).reverse();
  }

  private scratch(n: number) { if (this.sL.length < n) { this.sL = new Float32Array(n + 1024); this.sR = new Float32Array(n + 1024); } }

  private fetch(v: Voice, st: VState, k: number, n: number, l: Float32Array, r: Float32Array) {
    const sp = speedOf(v.item);
    if (Math.abs(sp - 1) < 1e-6) return this.src(v, k, n, l, r);
    if (v.item.keepPitch === false || sp > 6) {
      const u0 = Math.floor(k * sp), m = Math.ceil(n * sp) + 3; this.scratch(m); this.src(v, u0, m, this.sL, this.sR);
      for (let i = 0; i < n; i++) { const p = (k + i) * sp - u0, j = Math.floor(p), f = p - j; l[i] = this.sL[j] + (this.sL[j + 1] - this.sL[j]) * f; r[i] = this.sR[j] + (this.sR[j + 1] - this.sR[j]) * f; }
      return;
    }
    for (let i = 0; i < n;) {
      const hop = Math.floor((k + i) / HOP), o = k + i - hop * HOP, c = Math.min(n - i, HOP - o);
      if (hop !== st.hop) this.stretch(v, st, hop, sp);
      l.set(st.outL.subarray(o, o + c), i); r.set(st.outR.subarray(o, o + c), i); i += c;
    }
  }

  /** Time stretching that keeps the pitch (WSOLA): overlapping grains, each placed where it best continues the one before. */
  private stretch(v: Voice, st: VState, hop: number, sp: number) {
    const N = HOP * 2; this.scratch(N + 2 * SEEK);
    if (st.hop !== hop - 1) { const u = Math.round((hop - 1) * HOP * sp); this.src(v, u, N, this.sL, this.sR); for (let i = 0; i < HOP; i++) { st.tailL[i] = this.sL[HOP + i] * HANN[HOP + i]; st.tailR[i] = this.sR[HOP + i] * HANN[HOP + i]; } st.last = u; }
    const want = Math.round(hop * HOP * sp), ref = new Float32Array(HOP), refR = new Float32Array(HOP);
    this.src(v, st.last + HOP, HOP, ref, refR);
    this.src(v, want - SEEK, N + 2 * SEEK, this.sL, this.sR);
    let best = SEEK, bs = -Infinity;
    const score = (o: number, step: number) => { let c = 0, e = 1e-6; for (let i = 0; i < HOP; i += step) { const x = this.sL[o + i] + this.sR[o + i]; c += x * (ref[i] + refR[i]); e += x * x; } return c / Math.sqrt(e); };
    for (let o = 0; o <= 2 * SEEK; o += 6) { const s = score(o, 6); if (s > bs + 1e-9) { bs = s; best = o; } }
    bs = -Infinity; const c0 = best; for (let o = Math.max(0, c0 - 6); o <= Math.min(2 * SEEK, c0 + 6); o++) { const s = score(o, 3); if (s > bs + 1e-9) { bs = s; best = o; } }
    for (let i = 0; i < HOP; i++) {
      st.outL[i] = st.tailL[i] + this.sL[best + i] * HANN[i]; st.outR[i] = st.tailR[i] + this.sR[best + i] * HANN[i];
      st.tailL[i] = this.sL[best + HOP + i] * HANN[HOP + i]; st.tailR[i] = this.sR[best + HOP + i] * HANN[HOP + i];
    }
    st.last = want - SEEK + best; st.hop = hop;
  }

  private effects(fx: AudioFx | undefined, st: VState, l: Float32Array, r: Float32Array, n: number) {
    if (!fx) return;
    ([['low', 160, fx.low], ['mid', 1600, fx.mid], ['high', 6500, fx.high]] as const).forEach(([t, f, db], i) => { if (db) { st.eq[i].set(t, f, db); st.eq[i].run(l, n, 0); st.eq[i].run(r, n, 1); } });
    if (fx.leveler) { // evens out speech: lifts quiet parts, holds back loud ones
      const k = fx.leveler / 100, thr = -20 - 16 * k, ratio = 1 - 1 / (1.5 + 3.5 * k), mk = 10 ** ((k * 11) / 20), at = 1 - Math.exp(-1 / (0.004 * SR)), re = 1 - Math.exp(-1 / (0.16 * SR));
      let e = st.env, g = 1;
      for (let i = 0; i < n; i++) {
        const p = Math.max(Math.abs(l[i]), Math.abs(r[i])); e += (p - e) * (p > e ? at : re);
        if ((i & 15) === 0) { const db = 20 * Math.log10(e + 1e-6); g = (db > thr ? 10 ** ((-(db - thr) * ratio) / 20) : 1) * mk; }
        l[i] *= g; r[i] *= g;
      }
      st.env = e;
    }
    if (fx.echo) {
      const D = Math.round(0.24 * SR); if (!st.echoL) { st.echoL = new Float32Array(D); st.echoR = new Float32Array(D); }
      const k = (fx.echo / 100) * 0.6; let p = st.echoPos; const el = st.echoL!, er = st.echoR!;
      for (let i = 0; i < n; i++) { l[i] += el[p] * k; r[i] += er[p] * k; el[p] = l[i]; er[p] = r[i]; if (++p >= D) p = 0; }
      st.echoPos = p;
    }
  }
}
