// Sound of the preview. Uses the same mixer and the same processed files as the export.
import { mix, RATE, type Compiled, type Sound } from '../../../shared/timing.ts';
import { url } from '../api.ts';

const BLOCK = RATE * 2; // samples per piece
const blocks = new Map<string, Int16Array | 'loading'>(); let failedAt = new Map<string, number>();
const listeners = new Set<() => void>(); export const onSound = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export let loading = 0;
function block(id: string, key: string, n: number): Int16Array | null {
  const k = `${id}|${key}|${n}`, b = blocks.get(k);
  if (b === 'loading') return null; if (b) { blocks.delete(k); blocks.set(k, b); return b; }
  if (performance.now() - (failedAt.get(k) ?? -1e9) < 2000) return null;
  blocks.set(k, 'loading'); loading++;
  fetch(url.sound(id, key), { headers: { range: `bytes=${n * BLOCK * 4}-${(n + 1) * BLOCK * 4 - 1}` } }).then(async (r) => {
    if (r.status === 416) return new Int16Array(0); if (!r.ok) throw new Error(String(r.status)); const a = await r.arrayBuffer(); return new Int16Array(a, 0, a.byteLength >> 1);
  }).then((a) => { blocks.set(k, a); if (blocks.size > 260) for (const [q, v] of blocks) { if (v !== 'loading') { blocks.delete(q); break; } } }, () => { blocks.delete(k); failedAt.set(k, performance.now()); })
    .finally(() => { loading--; listeners.forEach((f) => f()); });
  return null;
}
export function readPcm(s: Sound, from: number, count: number): Int16Array | null {
  const out = new Int16Array(count * 2); let ok = true;
  for (let n = Math.floor(from / BLOCK); n * BLOCK < from + count; n++) {
    const b = block(s.media.id, s.key, n); if (!b) { ok = false; continue; }
    const a = Math.max(from, n * BLOCK), z = Math.min(from + count, (n + 1) * BLOCK); out.set(b.subarray((a - n * BLOCK) * 2, (z - n * BLOCK) * 2), (a - from) * 2);
  }
  return ok ? out : null;
}
/** Asks for everything that is heard in the given stretch; true once it is all there. */
export function prepare(c: Compiled, from: number, to: number): boolean {
  let ok = true; for (const s of c.sounds) {
    const a = Math.max(s.a, from), b = Math.min(s.b, to); if (b <= a) continue; const sp = s.item.speed ?? 1, off = s.item.in / sp - s.start;
    for (let n = Math.floor(Math.max(0, a + off) * RATE / BLOCK); n * BLOCK < (b + off) * RATE; n++) if (!block(s.media.id, s.key, n)) ok = false;
  } return ok;
}

let ctx: AudioContext | null = null;
export function context() { ctx ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }); return ctx; }

/** Plays a compiled timeline from a moment on. Its clock is the sound card's. */
export class Speaker {
  private nodes: { n: AudioBufferSourceNode; at: number; from: number }[] = []; private next = 0; private c0 = 0; private t0 = 0; rate = 1; levels: { t: number; l: number; r: number }[] = [];
  private CH = Math.round(RATE * 0.1); private out: GainNode;
  constructor(t: number, rate: number, volume: number) { const c = context(); void c.resume(); this.rate = rate; this.t0 = t; this.next = Math.round(t * RATE); this.c0 = c.currentTime + 0.06; this.out = c.createGain(); this.out.gain.value = volume; this.out.connect(c.destination); }
  get time() { const c = context(); return this.t0 + Math.max(0, c.currentTime - this.c0) * this.rate; }
  /** what comes out of the loudspeaker right now */ get heard() { const c = context(); return Math.max(this.t0, this.time - Math.min(0.3, (c.outputLatency || c.baseLatency || 0)) * this.rate); }
  volume(v: number) { this.out.gain.value = v; }
  /** Schedules what comes next. Returns false when sound is missing and playing would leave a hole. */
  pump(c: Compiled): boolean {
    const x = context(), lead = 0.5 * this.rate;
    while (this.next / RATE < this.time + lead) {
      const n = this.CH, data = new Float32Array(n * 2), ok = mix(c, this.next, n, readPcm, data);
      if (!ok && this.next / RATE - this.time < 0.12 * this.rate) return false; if (!ok) return true;
      const b = x.createBuffer(2, n, RATE), L = b.getChannelData(0), R = b.getChannelData(1); let l = 0, r = 0;
      for (let i = 0; i < n; i++) { L[i] = data[i * 2]; R[i] = data[i * 2 + 1]; l = Math.max(l, Math.abs(L[i])); r = Math.max(r, Math.abs(R[i])); }
      const s = x.createBufferSource(); s.buffer = b; s.playbackRate.value = this.rate; s.connect(this.out); const at = this.c0 + (this.next / RATE - this.t0) / this.rate; s.start(Math.max(at, x.currentTime)); this.nodes.push({ n: s, at, from: this.next });
      this.levels.push({ t: this.next / RATE, l, r }); if (this.levels.length > 40) this.levels.shift(); this.next += n;
      while (this.nodes.length && this.nodes[0].at + 0.5 < x.currentTime) this.nodes.shift();
    }
    prepare(c, this.next / RATE, this.next / RATE + 4 * this.rate); return true;
  }
  /** Throws away sound that was scheduled before an edit. */
  refresh() { const x = context(), keep = this.nodes.filter((n) => n.at < x.currentTime + 0.05); for (const n of this.nodes) if (!keep.includes(n)) { n.n.stop(); this.next = Math.min(this.next, n.from); } this.nodes = keep; }
  level() { const t = this.heard; let r = { l: 0, r: 0 }; for (const v of this.levels) if (v.t <= t && t < v.t + 0.12) r = v; return r; }
  stop() { for (const n of this.nodes) try { n.n.stop(); } catch { /* not started */ } this.nodes = []; setTimeout(() => this.out.disconnect(), 50); }
}
