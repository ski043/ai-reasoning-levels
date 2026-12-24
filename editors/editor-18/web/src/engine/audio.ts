/** Plays the mix made by the shared mixer through Web Audio, a little ahead of time. */
import { SAMPLE_RATE } from '../../../shared/timeline.ts';
import { audioPlan, duckCurve, mix, PEAKS_PER_SECOND, type Segment } from '../../../shared/audio.ts';
import type { ProjectData } from '../../../shared/types.ts';
import { state } from '../store.ts';

const CHUNK = SAMPLE_RATE * 2; // samples per cached chunk
const chunks = new Map<string, Int16Array | 'loading'>();
const peakCache = new Map<string, Uint8Array | 'loading'>();

function loadChunk(mediaId: string, variant: string, n: number): Promise<void> {
  const key = `${mediaId}/${variant}/${n}`;
  if (chunks.has(key)) return Promise.resolve();
  chunks.set(key, 'loading');
  return fetch(`/api/media/${mediaId}/pcm?v=${variant}`, { headers: { range: `bytes=${n * CHUNK * 4}-${(n + 1) * CHUNK * 4 - 1}` } })
    .then(async (r) => {
      if (r.status === 416) return void chunks.set(key, new Int16Array(0));
      if (!r.ok) throw new Error();
      const buf = await r.arrayBuffer();
      chunks.set(key, new Int16Array(buf, 0, (buf.byteLength >> 2) * 2));
      if (chunks.size > 240) {
        for (const k of chunks.keys()) { if (chunks.size <= 200) break; if (chunks.get(k) !== 'loading') chunks.delete(k); }
      }
    })
    .catch(() => { chunks.delete(key); });
}

function loadPeaks(mediaId: string, variant: string): Promise<void> {
  const key = `${mediaId}/${variant}`;
  if (peakCache.has(key)) return Promise.resolve();
  peakCache.set(key, 'loading');
  return fetch(`/api/media/${mediaId}/peaks?v=${variant}`)
    .then(async (r) => { if (!r.ok) throw new Error(); peakCache.set(key, new Uint8Array(await r.arrayBuffer())); })
    .catch(() => { peakCache.delete(key); });
}

const read = (s: Segment, first: number, count: number): Int16Array => {
  const out = new Int16Array(count * 2);
  for (let n = Math.floor(Math.max(0, first) / CHUNK); n * CHUNK < first + count; n++) {
    const c = chunks.get(`${s.mediaId}/${s.variant}/${n}`);
    if (!c) { void loadChunk(s.mediaId, s.variant, n); continue; }
    if (c === 'loading') continue;
    const a = Math.max(first, n * CHUNK), b = Math.min(first + count, n * CHUNK + c.length / 2);
    if (b > a) out.set(c.subarray((a - n * CHUNK) * 2, (b - n * CHUNK) * 2), (a - first) * 2);
  }
  return out;
};

function prefetch(plan: Segment[], from: number, seconds: number): Promise<unknown> {
  const jobs: Promise<void>[] = [];
  for (const s of plan) {
    if (s.to <= from || s.from >= from + seconds) continue;
    const length = (state.media.get(s.mediaId)?.duration ?? Infinity) / Number(s.variant.slice(1).split('-')[0]);
    const a = s.offset + (Math.max(from, s.from) - s.start), b = Math.min(length - 0.01, s.offset + (Math.min(from + seconds, s.to) - s.start));
    for (let n = Math.floor((Math.max(0, a) * SAMPLE_RATE) / CHUNK); n * CHUNK <= b * SAMPLE_RATE; n++) jobs.push(loadChunk(s.mediaId, s.variant, n));
  }
  return Promise.all(jobs);
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  analyser: AnalyserNode | null = null;
  private out: GainNode | null = null;
  private plan: Segment[] = [];
  private duck: Float32Array | null = null;
  private master = 1;
  private sources = new Set<AudioBufferSourceNode>();
  private timer: any = null;
  private next = 0; // next timeline sample to schedule
  private anchorTime = 0; // context time at which `anchorPos` is heard
  private anchorPos = 0;
  private rate = 1;
  playing = false;
  private token = 0;

  private ensure(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
      this.out = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.out.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private build(project: ProjectData) {
    this.plan = audioPlan(project, (id) => state.media.get(id));
    this.master = project.masterVolume ?? 1;
  }
  private async buildDuck() {
    if (this.plan.some((s) => s.duck)) {
      await Promise.all(this.plan.map((s) => loadPeaks(s.mediaId, s.variant)));
    }
    this.duck = duckCurve(this.plan, (s, at) => {
      const p = peakCache.get(`${s.mediaId}/${s.variant}`);
      return p && p !== 'loading' ? (p[Math.floor(at * PEAKS_PER_SECOND)] ?? 0) / 255 : 0;
    });
  }

  async start(project: ProjectData, at: number, rate = 1) {
    this.stop();
    const token = this.token;
    const ctx = this.ensure();
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
    this.build(project);
    await Promise.race([Promise.all([prefetch(this.plan, at, 1.5), this.buildDuck()]), new Promise((r) => setTimeout(r, 1500))]);
    if (token !== this.token) return;
    this.rate = rate;
    this.anchorPos = at;
    this.anchorTime = ctx.currentTime + 0.06;
    this.next = Math.round(at * SAMPLE_RATE);
    this.playing = true;
    this.schedule();
    this.timer = setInterval(() => this.schedule(), 25);
  }

  /** The project changed while playing. */
  async update(project: ProjectData) {
    if (!this.playing) return;
    const token = this.token;
    this.build(project);
    await this.buildDuck();
    if (token !== this.token) return;
    const pos = this.position() + 0.08 * this.rate;
    for (const s of this.sources) { try { s.stop(this.ctx!.currentTime + 0.08); } catch {} }
    this.sources.clear();
    this.next = Math.round(pos * SAMPLE_RATE);
    this.schedule();
  }

  private schedule() {
    const ctx = this.ctx!;
    const block = 2400;
    for (let guard = 0; guard < 40; guard++) {
      const when = this.anchorTime + (this.next / SAMPLE_RATE - this.anchorPos) / this.rate;
      if (when > ctx.currentTime + 0.3) break;
      if (when + block / SAMPLE_RATE / this.rate < ctx.currentTime) { this.next += block; continue; }
      const data = new Float32Array(block * 2);
      mix(this.plan, read, this.duck, this.next, block, data, this.master);
      const buffer = ctx.createBuffer(2, block, SAMPLE_RATE);
      const l = buffer.getChannelData(0), r = buffer.getChannelData(1);
      for (let i = 0; i < block; i++) { l[i] = data[i * 2]; r[i] = data[i * 2 + 1]; }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = this.rate;
      src.connect(this.out!);
      const late = Math.max(0, ctx.currentTime - when);
      src.start(Math.max(when, ctx.currentTime), late * this.rate);
      src.onended = () => this.sources.delete(src);
      this.sources.add(src);
      this.next += block;
    }
    void prefetch(this.plan, this.next / SAMPLE_RATE, 6);
  }

  /** Timeline position of what is heard right now. */
  position(): number {
    const ctx = this.ctx!;
    const heard = ctx.currentTime - (ctx.outputLatency || 0);
    return this.anchorPos + Math.max(0, heard - this.anchorTime) * this.rate;
  }

  /** Loads the sound around the playhead so that play starts without a gap. */
  warm(project: ProjectData, at: number) {
    void prefetch(audioPlan(project, (id) => state.media.get(id)), at, 2);
  }

  stop() {
    this.token++;
    this.playing = false;
    clearInterval(this.timer);
    for (const s of this.sources) { try { s.stop(); } catch {} }
    this.sources.clear();
  }

  level(): number {
    if (!this.analyser || !this.playing) return 0;
    const d = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(d);
    let max = 0;
    for (const v of d) max = Math.max(max, Math.abs(v));
    return max;
  }
}
