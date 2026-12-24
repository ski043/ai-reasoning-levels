// Preview sound. The server's 48 kHz PCM is fetched in one-second blocks, mixed by the same code
// the export uses, and played in short buffers. The audio clock drives the picture.

import { type AudioPlan, type AudioSegment, type AudioVariant, mixAudio, planAudio, speechCurve } from '../../../shared/audio.ts';
import type { MediaMap } from '../../../shared/evaluate.ts';
import { AUDIO_RATE, type Project } from '../../../shared/model.ts';

const SECOND = AUDIO_RATE;
const CHUNK = 2400;
const LEAD = 0.25;
const MAX_BLOCKS = 240;

function address(v: AudioVariant): string {
  const q = new URLSearchParams();
  if (v.stretch !== 1) q.set('stretch', String(v.stretch));
  if (v.fx?.denoise) q.set('denoise', String(v.fx.denoise));
  if (v.fx?.voice) q.set('voice', '1');
  if (v.fx?.preset) q.set('preset', v.fx.preset);
  const query = q.toString();
  return `/api/media/${v.mediaId}/audio${query ? `?${query}` : ''}`;
}

class Store {
  private blocks = new Map<string, Int16Array>();
  private pending = new Map<string, Promise<void>>();
  private peaks = new Map<string, Uint8Array | null>();
  private peakFetch = new Map<string, Promise<void>>();

  block(segment: AudioSegment, n: number): Int16Array | undefined {
    return this.blocks.get(`${segment.key}:${n}`);
  }

  load(segment: AudioSegment, n: number): Promise<void> {
    const id = `${segment.key}:${n}`;
    if (this.blocks.has(id) || n < 0) return Promise.resolve();
    let p = this.pending.get(id);
    if (!p) {
      p = (async () => {
        try {
          const res = await fetch(address(segment.variant), { headers: { range: `bytes=${n * SECOND * 4}-${(n + 1) * SECOND * 4 - 1}` } });
          const complete = res.headers.get('x-complete') === '1';
          if (res.status === 206 || res.status === 200) {
            const data = await res.arrayBuffer();
            // A short block of a file still being written must be fetched again later.
            if (data.byteLength === SECOND * 4 || complete) this.put(id, new Int16Array(data, 0, data.byteLength >> 1));
          }
          if (res.status === 204 && complete) this.put(id, new Int16Array(0));
        } catch {
          // Tried again when needed.
        }
        this.pending.delete(id);
      })();
      this.pending.set(id, p);
    }
    return p;
  }

  private put(id: string, data: Int16Array): void {
    this.blocks.set(id, data);
    while (this.blocks.size > MAX_BLOCKS) this.blocks.delete(this.blocks.keys().next().value!);
  }

  peaksOf(mediaId: string): Uint8Array | null {
    return this.peaks.get(mediaId) ?? null;
  }

  loadPeaks(mediaId: string): Promise<void> {
    if (this.peaks.has(mediaId)) return Promise.resolve();
    let p = this.peakFetch.get(mediaId);
    if (!p) {
      p = fetch(`/api/media/${mediaId}/peaks`)
        .then(async (res) => {
          if (res.ok && res.headers.get('x-complete') === '1') this.peaks.set(mediaId, new Uint8Array(await res.arrayBuffer()));
        })
        .catch(() => {})
        .finally(() => this.peakFetch.delete(mediaId));
      this.peakFetch.set(mediaId, p);
    }
    return p;
  }

  /** Request the blocks a stretch of the timeline needs. Resolves when they are here. */
  need(plan: AudioPlan, from: number, to: number): Promise<unknown> | null {
    const wanted: Promise<void>[] = [];
    for (const s of plan.segments) {
      const a = Math.max(from, s.from);
      const b = Math.min(to, s.to);
      if (b <= a) continue;
      const p0 = s.src0 + (a - s.base) * s.rate;
      const p1 = s.src0 + (b - s.base) * s.rate;
      for (let n = Math.max(0, Math.floor(Math.min(p0, p1) / SECOND)); n <= Math.floor(Math.max(p0, p1) / SECOND); n++) {
        if (!this.block(s, n)) wanted.push(this.load(s, n));
      }
    }
    if (plan.segments.some((s) => s.duck > 0)) {
      for (const s of plan.segments) if (s.speech && !this.peaks.has(s.variant.mediaId)) wanted.push(this.loadPeaks(s.variant.mediaId));
    }
    return wanted.length ? Promise.all(wanted) : null;
  }

  read = (segment: AudioSegment, start: number, count: number, out: Int16Array): void => {
    for (let at = start; at < start + count; ) {
      const n = Math.floor(at / SECOND);
      const offset = at - n * SECOND;
      const run = Math.min(SECOND - offset, start + count - at);
      const block = at >= 0 ? this.block(segment, n) : undefined;
      if (block) out.set(block.subarray(offset * 2, (offset + run) * 2), (at - start) * 2);
      at += run;
    }
  };
}

export class AudioEngine {
  private context: AudioContext | null = null;
  private store = new Store();
  private plan: AudioPlan = { segments: [], master: 1, length: 0 };
  private curve: Float32Array | null = null;
  private project: Project | null = null;
  private media: MediaMap = new Map();
  private sources = new Set<AudioBufferSourceNode>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private position = 0;
  private scheduled = 0;
  private anchor: { context: number; time: number } | null = null;
  private rate = 1;
  private session = 0;
  /** Loudest sample of the last buffers, per channel. */
  levels: [number, number] = [0, 0];
  volume = 1;
  private output: GainNode | null = null;
  private loop: [number, number] | null = null;

  private ensure(): AudioContext {
    if (!this.context) {
      this.context = new AudioContext({ sampleRate: AUDIO_RATE, latencyHint: 'interactive' });
      this.output = this.context.createGain();
      this.output.connect(this.context.destination);
    }
    return this.context;
  }

  setProject(project: Project, media: MediaMap): void {
    if (project === this.project && media === this.media) return;
    this.project = project;
    this.media = media;
    this.plan = planAudio(project, media);
    this.refreshCurve();
  }

  private refreshCurve(): void {
    this.curve = speechCurve(this.plan, (id) => this.store.peaksOf(id));
  }

  /** Get the sound around a position ready, so that play starts at once. */
  prime(time: number): Promise<unknown> {
    const from = Math.round(time * AUDIO_RATE);
    return this.store.need(this.plan, from, from + SECOND) ?? Promise.resolve();
  }

  async start(time: number, rate: number, loop: [number, number] | null): Promise<void> {
    this.stop();
    const session = this.session;
    const context = this.ensure();
    if (context.state !== 'running') await context.resume().catch(() => {});
    this.rate = rate;
    this.loop = loop;
    this.position = Math.round(time * AUDIO_RATE);
    // Wait a moment for the first second, so the start is clean.
    await Promise.race([this.prime(time), new Promise((r) => setTimeout(r, 600))]);
    this.refreshCurve();
    if (session !== this.session) return;
    this.output!.gain.value = this.volume;
    this.scheduled = context.currentTime + 0.03;
    this.anchor = { context: this.scheduled, time };
    const tick = () => this.schedule();
    this.timer = setInterval(tick, 25);
    tick();
  }

  private schedule(): void {
    const context = this.context!;
    if (this.scheduled < context.currentTime) {
      // We fell behind (busy tab): carry on from now.
      const late = context.currentTime + 0.02 - this.scheduled;
      this.scheduled += late;
      this.anchor!.context += late;
    }
    while (this.scheduled < context.currentTime + LEAD) {
      let count = CHUNK;
      if (this.loop) {
        const end = Math.round(this.loop[1] * AUDIO_RATE);
        const start = Math.round(this.loop[0] * AUDIO_RATE);
        if (this.position >= end) this.position = start;
        count = Math.min(count, end - this.position);
      }
      // Keep a few seconds coming.
      void this.store.need(this.plan, this.position, this.position + SECOND * 3);
      const waiting = this.store.need(this.plan, this.position, this.position + count);
      if (waiting && this.scheduled < context.currentTime + 0.06) {
        // Missing data: play silence rather than stop the clock.
      } else if (waiting) return;
      const mixed = mixAudio(this.plan, this.position, count, this.store.read, this.curve);
      const buffer = context.createBuffer(2, count, AUDIO_RATE);
      const left = buffer.getChannelData(0);
      const right = buffer.getChannelData(1);
      let l = 0;
      let r = 0;
      for (let i = 0; i < count; i++) {
        left[i] = mixed[i * 2]!;
        right[i] = mixed[i * 2 + 1]!;
        l = Math.max(l, Math.abs(left[i]!));
        r = Math.max(r, Math.abs(right[i]!));
      }
      this.levels = [l, r];
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = this.rate;
      source.connect(this.output!);
      source.start(this.scheduled);
      this.sources.add(source);
      source.onended = () => this.sources.delete(source);
      this.scheduled += count / AUDIO_RATE / this.rate;
      this.position += count;
    }
  }

  /** The timeline position that is audible now, or null while starting. */
  time(): number | null {
    if (!this.anchor || !this.context) return null;
    const stamp = this.context.getOutputTimestamp?.();
    let now = this.context.currentTime - (this.context.outputLatency || this.context.baseLatency || 0);
    if (stamp?.contextTime !== undefined && stamp.performanceTime !== undefined && stamp.contextTime > 0) {
      now = stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000;
    }
    const elapsed = Math.max(0, Math.min(now, this.scheduled) - this.anchor.context) * this.rate;
    let t = this.anchor.time + elapsed;
    if (this.loop && t >= this.loop[1]) t = this.loop[0] + ((t - this.loop[0]) % Math.max(0.01, this.loop[1] - this.loop[0]));
    return t;
  }

  /** A blip of sound at a position, while the playhead is dragged. */
  async scrub(time: number): Promise<void> {
    const context = this.ensure();
    if (context.state !== 'running') await context.resume().catch(() => {});
    const from = Math.round(time * AUDIO_RATE);
    const count = 3200;
    await this.store.need(this.plan, from, from + count);
    const mixed = mixAudio(this.plan, from, count, this.store.read, this.curve);
    const buffer = context.createBuffer(2, count, AUDIO_RATE);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < count; i++) data[i] = mixed[i * 2 + c]! * Math.min(1, i / 240, (count - i) / 480);
    }
    for (const s of this.sources) s.stop();
    this.sources.clear();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output!);
    this.output!.gain.value = this.volume;
    source.start();
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.output) this.output.gain.value = v;
  }

  stop(): void {
    this.session++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {}
    }
    this.sources.clear();
    this.anchor = null;
    this.levels = [0, 0];
  }
}
