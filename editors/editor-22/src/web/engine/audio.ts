// Sound playback for the preview: the same mixer as the export, fed with the
// same decoded samples, scheduled a little ahead on the audio clock.
import { buildVoices, duckingCurve, mix, SAMPLE_RATE, type MediaAudioInfo, type Voice } from '../../shared/audio.ts';
import { activeRanges, parsePeaks } from '../../shared/peaks.ts';
import { urls } from '../api.ts';
import { get } from '../store.ts';
import type { ProjectData } from '../../shared/model.ts';

const CHUNK = SAMPLE_RATE * 2; // frames per fetched piece (2 s)
const BLOCK = 2400; // 50 ms
const AHEAD = 0.3; // seconds scheduled in advance
const MAX_BYTES = 192 * 1024 * 1024;

/** Cached pieces of decoded sound (48 kHz stereo 16 bit). */
class PcmStore {
  private chunks = new Map<string, Int16Array>();
  private pending = new Map<string, Promise<void>>();
  private bytes = 0;
  private failed = new Map<string, number>();

  private load(mediaId: string, variant: string, index: number): Promise<void> {
    const key = `${mediaId}|${variant}|${index}`;
    if (this.chunks.has(key)) return Promise.resolve();
    let p = this.pending.get(key);
    if (p) return p;
    // After a failure, wait a little before asking again.
    const failedAt = this.failed.get(key);
    if (failedAt !== undefined && performance.now() - failedAt < 3000) return Promise.resolve();
    const from = index * CHUNK * 4;
    p = fetch(urls.pcm(mediaId, variant), { headers: { Range: `bytes=${from}-${from + CHUNK * 4 - 1}` } })
      .then(async (res) => {
        if (res.status === 416) {
          this.store(key, new Int16Array(0));
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const buf = await res.arrayBuffer();
        this.store(key, new Int16Array(buf, 0, Math.floor(buf.byteLength / 4) * 2));
      })
      .catch(() => {
        this.failed.set(key, performance.now());
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, p);
    return p;
  }

  private store(key: string, data: Int16Array): void {
    this.chunks.set(key, data);
    this.bytes += data.byteLength;
    for (const [k, v] of this.chunks) {
      if (this.bytes <= MAX_BYTES) break;
      this.chunks.delete(k);
      this.bytes -= v.byteLength;
    }
  }

  private indexes(start: number, count: number): number[] {
    const out: number[] = [];
    for (let i = Math.max(0, Math.floor(start / CHUNK)); i <= Math.floor(Math.max(0, start + count - 1) / CHUNK); i++) out.push(i);
    return out;
  }

  prefetch(mediaId: string, variant: string, start: number, count: number): Promise<unknown> {
    return Promise.all(this.indexes(start, count).map((i) => this.load(mediaId, variant, i)));
  }

  read = (mediaId: string, variant: string, start: number, count: number): Int16Array | null => {
    const out = new Int16Array(count * 2);
    let complete = true;
    for (const i of this.indexes(start, count)) {
      const key = `${mediaId}|${variant}|${i}`;
      const chunk = this.chunks.get(key);
      if (!chunk) {
        void this.load(mediaId, variant, i);
        complete = false;
        continue;
      }
      const chunkStart = i * CHUNK;
      const from = Math.max(start, chunkStart);
      const to = Math.min(start + count, chunkStart + chunk.length / 2);
      if (to > from) out.set(chunk.subarray((from - chunkStart) * 2, (to - chunkStart) * 2), (from - start) * 2);
    }
    return complete ? out : null;
  };

  drop(mediaId: string): void {
    for (const [k, v] of this.chunks) {
      if (k.startsWith(`${mediaId}|`)) {
        this.chunks.delete(k);
        this.bytes -= v.byteLength;
      }
    }
  }
}

const activity = new Map<string, [number, number][]>();
const activityPending = new Set<string>();

function loadActivity(id: string): void {
  if (activity.has(id) || activityPending.has(id)) return;
  activityPending.add(id);
  void fetch(urls.peaks(id))
    .then(async (r) => {
      if (r.ok) activity.set(id, activeRanges(parsePeaks(await r.arrayBuffer())));
    })
    .finally(() => activityPending.delete(id));
}

function mediaInfo(id: string): MediaAudioInfo | undefined {
  const m = get().media[id];
  if (!m) return undefined;
  return { hasAudio: m.hasAudio, duration: m.duration, loudness: m.loudness, activity: activity.get(id) };
}

export class AudioEngine {
  context: AudioContext | null = null;
  private output: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  readonly pcm = new PcmStore();
  private data: ProjectData | null = null;
  private voices: Voice[] = [];
  private duck: (t: number) => number = () => 1;
  private voicesKey = '';

  /** Timeline and audio-clock time at which the current run began. */
  private anchorTime = 0;
  private anchorContext = 0;
  private rate = 1;
  /** Next timeline sample to schedule. */
  private cursor = 0;
  private nextAt = 0;
  private timer: number | undefined;
  running = false;
  private muted = false;
  private volume = 1;

  ensureContext(): AudioContext {
    if (!this.context) {
      this.context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
      this.output = this.context.createGain();
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = 1024;
      this.output.connect(this.analyser);
      this.analyser.connect(this.context.destination);
      this.output.gain.value = this.muted ? 0 : this.volume;
    }
    if (this.context.state === 'suspended') void this.context.resume();
    return this.context;
  }

  setMonitor(volume: number, muted: boolean): void {
    this.volume = volume;
    this.muted = muted;
    if (this.output) this.output.gain.value = muted ? 0 : volume;
  }

  /** Called whenever the project or the media list changes. */
  update(data: ProjectData | null): void {
    this.data = data;
    this.voicesKey = '';
  }

  private refreshVoices(): void {
    const data = this.data;
    if (!data) {
      this.voices = [];
      return;
    }
    const ducking = data.audio.some((a) => a.duck);
    const media = get().media;
    const key = `${ducking}|${Object.keys(media).length}|${activity.size}`;
    if (key === this.voicesKey) return;
    this.voicesKey = key;
    if (ducking) {
      for (const c of [...data.clips, ...(data.overlays ?? []), ...data.audio]) if (media[c.mediaId]?.hasAudio) loadActivity(c.mediaId);
    }
    this.voices = buildVoices(data, mediaInfo);
    this.duck = duckingCurve(data, this.voices, mediaInfo);
  }

  private needed(from: number, seconds: number): Promise<unknown> {
    const tasks: Promise<unknown>[] = [];
    for (const v of this.voices) {
      const a = Math.max(from, v.from);
      const b = Math.min(from + seconds, v.to);
      if (b <= a) continue;
      const p1 = v.position + (a - v.origin) * v.rate;
      const p2 = v.position + (b - v.origin) * v.rate;
      const start = Math.floor(Math.min(p1, p2) * SAMPLE_RATE) - 2;
      const count = Math.ceil(Math.abs(p2 - p1) * SAMPLE_RATE) + 4;
      tasks.push(this.pcm.prefetch(v.mediaId, v.variant, start, count));
    }
    return Promise.all(tasks);
  }

  /** Loads the sound around `time` so that playback can start cleanly. */
  async prepare(time: number): Promise<void> {
    this.refreshVoices();
    await Promise.race([this.needed(Math.max(0, time), 1.5), new Promise((r) => setTimeout(r, 600))]);
  }

  start(time: number, rate: number): void {
    const ctx = this.ensureContext();
    this.stop();
    this.refreshVoices();
    this.running = true;
    this.rate = rate;
    this.anchorTime = time;
    this.anchorContext = ctx.currentTime + 0.06;
    this.cursor = Math.round(time * SAMPLE_RATE);
    this.nextAt = this.anchorContext;
    this.pump();
    this.timer = window.setInterval(() => this.pump(), 40);
  }

  stop(): void {
    this.running = false;
    window.clearInterval(this.timer);
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
    this.sources.clear();
  }

  /** Timeline time that is being heard right now. */
  position(): number {
    const ctx = this.context!;
    const latency = Math.min(0.15, (ctx.outputLatency || 0) + (ctx.baseLatency || 0));
    return this.anchorTime + Math.max(0, ctx.currentTime - latency - this.anchorContext) * this.rate;
  }

  private schedule(samples: Float32Array, frames: number, at: number, playbackRate: number): void {
    const ctx = this.context!;
    const buffer = ctx.createBuffer(2, frames, SAMPLE_RATE);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    for (let i = 0; i < frames; i++) {
      left[i] = samples[i * 2];
      right[i] = samples[i * 2 + 1];
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = playbackRate;
    source.connect(this.output!);
    source.start(at);
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
  }

  private pump(): void {
    if (!this.running) return;
    this.refreshVoices();
    const ctx = this.context!;
    const audible = this.rate > 0 && this.rate <= 2.01;
    // Fast shuttle and reverse play silently; the clock still runs.
    if (!audible) return;
    if (this.nextAt < ctx.currentTime) {
      // Fell behind (tab was busy): skip ahead instead of playing late.
      const skip = ctx.currentTime + 0.02 - this.nextAt;
      this.cursor += Math.round(skip * this.rate * SAMPLE_RATE);
      this.nextAt += skip;
    }
    while (this.nextAt < ctx.currentTime + AHEAD) {
      const samples = mix(this.voices, this.duck, this.cursor, BLOCK, this.pcm.read);
      this.schedule(samples, BLOCK, this.nextAt, this.rate);
      this.nextAt += BLOCK / SAMPLE_RATE / this.rate;
      this.cursor += BLOCK;
    }
    void this.needed(this.cursor / SAMPLE_RATE, 3);
  }

  /** A short burst at `time`, heard while dragging the playhead. */
  scrub(time: number): void {
    if (this.running) return;
    this.ensureContext();
    this.refreshVoices();
    const frames = 3600;
    const start = Math.round(time * SAMPLE_RATE);
    const samples = mix(this.voices, this.duck, start, frames, this.pcm.read);
    for (let i = 0; i < 480; i++) {
      const k = i / 480;
      samples[i * 2] *= k;
      samples[i * 2 + 1] *= k;
      samples[(frames - 1 - i) * 2] *= k;
      samples[(frames - 1 - i) * 2 + 1] *= k;
    }
    this.sourcesStopScrub();
    this.schedule(samples, frames, this.context!.currentTime + 0.005, 1);
  }

  private sourcesStopScrub(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
    this.sources.clear();
  }

  /** Peak level of what is playing, 0..1, for the meter. */
  level(): number {
    if (!this.analyser || !this.running) return 0;
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    return Math.min(1, peak);
  }
}

export const audioEngine = new AudioEngine();
