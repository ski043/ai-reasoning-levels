/** Plays the timeline's sound: the shared mixer feeding Web Audio. */
import { audioSegments, duckCurve, mixBlock, PEAKS_PER_SECOND, SAMPLE_RATE, variantKey, type AudioSegment } from '../../../shared/audiomix.ts';
import type { MediaLookup } from '../../../shared/scene.ts';
import type { Project } from '../../../shared/types.ts';
import { peaksById } from './assets.ts';

const CHUNK = SAMPLE_RATE; // one second of stereo 16-bit
const BLOCK = 2400;

function urlFor(seg: AudioSegment): string {
  const v = seg.variant;
  return variantKey(v) === 'base'
    ? `/api/media/${seg.mediaId}/pcm`
    : `/api/media/${seg.mediaId}/pcm?speed=${v.speed}&reverse=${v.reverse ? 1 : 0}&denoise=${v.denoise ? 1 : 0}&fx=${v.fx}`;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  analyser: AnalyserNode | null = null;
  private chunks = new Map<string, Int16Array | 'loading' | 'failed'>();
  private sources = new Set<AudioBufferSourceNode>();
  private project: Project | null = null;
  private segments: AudioSegment[] = [];
  private duck: Float32Array | null = null;
  private duckPending = false;
  private startTime = 0; // timeline time at ctxStart
  private ctxStart = 0;
  private next = 0; // next sample to schedule
  private wallStart = 0;
  playing = false;

  private context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.master.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  setProject(project: Project, lookup: MediaLookup): void {
    if (project === this.project) return;
    this.project = project;
    this.segments = audioSegments(project, lookup);
    this.duckPending = this.segments.some((s) => s.duck);
    this.duck = null;
    if (this.playing) this.reschedule();
  }

  private updateDuck(): void {
    if (!this.duckPending || !this.project) return;
    let missing = false;
    for (const s of this.segments) if (!s.duck && !peaksById(s.mediaId)) missing = true;
    this.duck = duckCurve(this.project, this.segments, (id, t) => (peaksById(id)?.[Math.floor(t * PEAKS_PER_SECOND)] ?? 0) / 255);
    this.duckPending = missing;
  }

  private chunk(seg: AudioSegment, index: number): Int16Array | null {
    const url = urlFor(seg);
    const key = `${url}#${index}`;
    const have = this.chunks.get(key);
    if (have instanceof Int16Array) {
      // Keep the most recently used at the end.
      this.chunks.delete(key);
      this.chunks.set(key, have);
      return have;
    }
    if (have) return null;
    this.chunks.set(key, 'loading');
    const from = index * CHUNK * 4;
    fetch(url, { headers: { range: `bytes=${from}-${from + CHUNK * 4 - 1}` } }).then(async (res) => {
      if (res.status === 416) this.chunks.set(key, new Int16Array(0));
      else if (!res.ok) throw new Error(String(res.status));
      else {
        const buf = await res.arrayBuffer();
        this.chunks.set(key, new Int16Array(buf, 0, Math.floor(buf.byteLength / 4) * 2));
      }
      if (this.chunks.size > 300) for (const k of this.chunks.keys()) { this.chunks.delete(k); if (this.chunks.size <= 240) break; }
    }).catch(() => {
      this.chunks.set(key, 'failed');
      setTimeout(() => this.chunks.delete(key), 2000);
    });
    return null;
  }

  /** Samples of a segment's file, or null while they are still loading. */
  private read = (seg: AudioSegment, first: number, count: number): Int16Array | null => {
    const out = new Int16Array(count * 2);
    let complete = true;
    for (let i = Math.floor(Math.max(0, first) / CHUNK); i * CHUNK < first + count; i++) {
      const data = this.chunk(seg, i);
      if (!data) { complete = false; continue; }
      const at = i * CHUNK;
      const a = Math.max(first, at);
      const b = Math.min(first + count, at + data.length / 2);
      if (b > a) out.set(data.subarray((a - at) * 2, (b - at) * 2), (a - first) * 2);
    }
    return complete ? out : null;
  };

  /** Ask for the sound between two times ahead of need; true when it is all there. */
  prefetch(from: number, to: number): boolean {
    let all = true;
    for (const s of this.segments) {
      const a = Math.max(from, s.from);
      const b = Math.min(to, s.to);
      if (b <= a) continue;
      const first = Math.max(0, Math.floor((s.offset + a - s.from) * SAMPLE_RATE / CHUNK));
      const last = Math.floor((s.offset + b - s.from) * SAMPLE_RATE / CHUNK);
      for (let i = first; i <= last; i++) if (!this.chunk(s, i)) all = false;
    }
    return all;
  }

  async unlock(): Promise<void> {
    const ctx = this.context();
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]);
  }

  start(time: number): void {
    const ctx = this.context();
    this.stop();
    this.playing = true;
    this.startTime = time;
    this.ctxStart = ctx.currentTime + 0.06;
    this.wallStart = performance.now() + 60;
    this.next = Math.round(time * SAMPLE_RATE);
    this.tick();
  }

  /** Timeline time now, following the sound card. */
  time(): number {
    const ctx = this.context();
    if (ctx.state !== 'running') return this.startTime + Math.max(0, (performance.now() - this.wallStart) / 1000);
    const latency = Math.min(0.2, ctx.outputLatency || ctx.baseLatency || 0);
    return this.startTime + Math.max(0, ctx.currentTime - this.ctxStart - latency);
  }

  tick(): void {
    if (!this.playing) return;
    const ctx = this.context();
    this.updateDuck();
    const now = this.time();
    this.prefetch(now, now + 4);
    const horizon = now + 0.45;
    while (this.next / SAMPLE_RATE < horizon) {
      const t = this.next / SAMPLE_RATE;
      const when = this.ctxStart + (t - this.startTime);
      // Wait a moment for data that is still loading, unless its time has come.
      if (when - ctx.currentTime > 0.12 && !this.prefetch(t, t + BLOCK / SAMPLE_RATE)) break;
      const mix = mixBlock(this.segments, this.next, BLOCK, this.read, this.duck);
      this.next += BLOCK;
      if (when + BLOCK / SAMPLE_RATE <= ctx.currentTime) continue;
      const buffer = ctx.createBuffer(2, BLOCK, SAMPLE_RATE);
      const l = buffer.getChannelData(0);
      const r = buffer.getChannelData(1);
      for (let i = 0; i < BLOCK; i++) { l[i] = mix[i * 2]!; r[i] = mix[i * 2 + 1]!; }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.master!);
      const late = Math.max(0, ctx.currentTime - when);
      source.start(Math.max(when, ctx.currentTime), late);
      this.sources.add(source);
      source.onended = () => this.sources.delete(source);
    }
  }

  /** The project changed while playing: mix the near future again. */
  private reschedule(): void {
    const ctx = this.context();
    const from = this.time() + 0.08;
    const cut = this.ctxStart + (from - this.startTime);
    for (const s of this.sources) { try { s.stop(Math.max(cut, ctx.currentTime)); } catch { /* already ended */ } }
    this.next = Math.round(from * SAMPLE_RATE);
  }

  stop(): void {
    this.playing = false;
    for (const s of this.sources) { try { s.stop(); } catch { /* already ended */ } }
    this.sources.clear();
  }
}
