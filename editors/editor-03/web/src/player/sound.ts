import type { MediaInfo, Project } from '../../../shared/model.ts';
import { Mixer, SR, type PcmSource } from '../../../shared/mixer.ts';

const BLOCK = 1 << 17, LIMIT = 600;

/** Sound of the media, loaded in blocks of a few seconds. */
export class NetPcm implements PcmSource {
  private map = new Map<string, Int16Array | null>(); private wait = new Map<string, Promise<void>>(); onLoad: () => void = () => {};
  private key(id: string, clean: boolean, b: number) { return `${id}${clean ? ':c' : ''}:${b}`; }
  load(id: string, clean: boolean, b: number): Promise<void> | null {
    const k = this.key(id, clean, b); if (this.map.has(k)) return null; let p = this.wait.get(k);
    if (!p) {
      p = fetch(`/api/media/${id}/pcm${clean ? '?v=clean' : ''}`, { headers: { range: `bytes=${b * BLOCK * 4}-${(b + 1) * BLOCK * 4 - 1}` } })
        .then(async (r) => { if (r.status === 416) return this.map.set(k, null); if (!r.ok) throw new Error(String(r.status)); const a = await r.arrayBuffer(); this.map.set(k, new Int16Array(a, 0, a.byteLength >> 1)); })
        .then(() => { while (this.map.size > LIMIT) this.map.delete(this.map.keys().next().value!); this.wait.delete(k); this.onLoad(); }, () => { setTimeout(() => this.wait.delete(k), 1500); });
      this.wait.set(k, p);
    }
    return p;
  }
  fetchRange(id: string, clean: boolean, a: number, b: number): Promise<void>[] { const out = []; for (let i = Math.floor(Math.max(0, a) / BLOCK); i <= Math.floor(b / BLOCK); i++) { const p = this.load(id, clean, i); if (p) out.push(p); } return out; }
  read(id: string, clean: boolean, from: number, n: number, L: Float32Array, R: Float32Array): boolean {
    let ok = true; const end = from + n; let s = Math.max(0, from);
    while (s < end) {
      const b = Math.floor(s / BLOCK), e = Math.min(end, (b + 1) * BLOCK), k = this.key(id, clean, b), d = this.map.get(k);
      if (d) { const m = Math.min(e, b * BLOCK + (d.length >> 1)); for (let i = s, o = (s - b * BLOCK) * 2; i < m; i++, o += 2) { L[i - from] = d[o] / 32768; R[i - from] = d[o + 1] / 32768; } }
      else if (d === undefined) { ok = false; this.load(id, clean, b)?.catch(() => {}); }
      s = e;
    }
    return ok;
  }
}

const CHUNK = 4096, AHEAD = 0.36;

export class SoundOut {
  ctx: AudioContext | null = null; pcm = new NetPcm(); private mixer = new Mixer(this.pcm); private gain!: GainNode; volume = 1; level: [number, number] = [0, 0];
  private nodes: { n: AudioBufferSourceNode; at: number; s: number; peak: [number, number] }[] = []; private next = 0; private t0 = 0; private s0 = 0; private rate = 0; private timer = 0; private end = Infinity;

  load(p: Project, media: (id: string) => MediaInfo | undefined) { this.mixer.load(p, media); if (this.rate) this.refill(); }
  open() { if (!this.ctx) { this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: SR }); this.gain = this.ctx.createGain(); this.gain.connect(this.ctx.destination); } this.gain.gain.value = this.volume; if (this.ctx.state === 'suspended') void this.ctx.resume(); }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01); }
  prefetch(from: number, to: number) { const ps: Promise<void>[] = []; for (const r of this.mixer.needs(Math.round(from * SR), Math.round(to * SR))) ps.push(...this.pcm.fetchRange(r.mediaId, r.clean, r.a, r.b)); return Promise.all(ps); }

  start(t: number, rate: number, end: number) {
    this.open(); this.halt(); const c = this.ctx!; this.rate = rate; this.end = end; this.t0 = c.currentTime + 0.05; this.s0 = this.next = Math.round(t * SR);
    this.fill(); this.timer = window.setInterval(() => this.fill(), 40);
  }
  /** Timeline time that is being heard right now. */
  now(): number { const c = this.ctx!; const lat = Math.min(0.5, c.outputLatency || c.baseLatency || 0); return this.s0 / SR + Math.max(0, c.currentTime - lat - this.t0) * this.rate; }
  private fill() {
    const c = this.ctx!, r = this.rate; if (r <= 0) return; this.pick();
    if (c.state !== 'running') return;
    while (this.next < this.end * SR) {
      const at = this.t0 + (this.next - this.s0) / SR / r; if (at > c.currentTime + AHEAD) break;
      const [L, R] = this.mixer.render(this.next, CHUNK), b = c.createBuffer(2, CHUNK, SR); b.copyToChannel(L as any, 0); b.copyToChannel(R as any, 1);
      const n = c.createBufferSource(); n.buffer = b; n.playbackRate.value = r; n.connect(this.gain);
      if (at < c.currentTime) { const late = (c.currentTime - at) * r; if (late < CHUNK / SR) n.start(0, late); } else n.start(at);
      let pl = 0, pr = 0; for (let i = 0; i < CHUNK; i += 4) { pl = Math.max(pl, Math.abs(L[i])); pr = Math.max(pr, Math.abs(R[i])); }
      this.nodes.push({ n, at, s: this.next, peak: [pl, pr] }); this.next += CHUNK;
    }
    const s = this.next / SR; void this.prefetch(s, s + 8 * Math.max(1, r));
  }
  private pick() { const t = this.ctx!.currentTime; while (this.nodes.length > 1 && this.nodes[1].at <= t) this.nodes.shift(); this.level = this.nodes[0] && this.nodes[0].at <= t ? this.nodes[0].peak : [0, 0]; }
  meter(): [number, number] { if (!this.rate || !this.ctx) return [0, 0]; this.pick(); return this.level; }
  /** After an edit: throw away what is scheduled but not heard yet, and mix it again. */
  private refill() { const c = this.ctx; if (!c) return; const cut = c.currentTime + 0.06; const i = this.nodes.findIndex((x) => x.at > cut); if (i >= 0) { this.next = this.nodes[i].s; for (const x of this.nodes.splice(i)) { try { x.n.stop(); } catch { /* not started */ } } } this.fill(); }
  halt() { clearInterval(this.timer); this.rate = 0; for (const x of this.nodes) { try { x.n.stop(); } catch { /* already over */ } } this.nodes = []; this.level = [0, 0]; }
}
