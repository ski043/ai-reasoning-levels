// The browser's sound engine. A worker renders the mix in small chunks with the same mixer
// the export uses; this class schedules them back to back on an AudioContext, swaps in a
// new version when the project changes, and tells the player what time is being heard.
import { speedOf } from '../../../../shared/timeline.ts';
import type { Clip, MediaItem, ProjectData, TimedSound } from '../../../../shared/types.ts';
import { SAMPLE_RATE } from '../../../../shared/types.ts';
import { soundMedia } from './protocol.ts';
import type { FromWorker, SoundMedia, ToWorker } from './protocol.ts';

/** first chunk of a stream: short, so that sound starts quickly */
const FIRST = 4800;
const CHUNK = 9600;
/** seconds of sound kept scheduled ahead (more when the page is hidden) */
const AHEAD = 0.6;
const AHEAD_HIDDEN = 1.6;
/** an edit becomes audible this long after it is made, at the earliest */
const RESYNC_LEAD = 0.09;
const XFADE = 0.025;
const BLIP = 2880; // 60 ms scrub sound

/**
 * One version of the mix on its way to the speakers. Each gain node is automated at most
 * once, so no ramp ever has to be cancelled: `fadeIn` brings the version in, `fadeOut`
 * takes it away when a newer one replaces it.
 */
interface Run {
  fadeIn: GainNode;
  fadeOut: GainNode;
  sources: Set<AudioBufferSourceNode>;
}

interface Session {
  stream: number;
  origin: number; // timeline seconds
  rate: number;
  /** context time of output sample 0; null until the first chunk arrives */
  base: number | null;
  /** next output sample to ask for */
  next: number;
  inflight: number;
  /** wall time of the last request or answer; 0 before the first request */
  heardFrom: number;
  /** everything of this session goes through here; faded once, when it stops */
  gain: GainNode | null;
  run: Run | null;
  /** all runs that may still be sounding */
  runs: Set<Run>;
  /** a newer version of the mix that has been asked for */
  pending: { stream: number; since: number } | null;
  dirty: boolean;
  /** when the audio clock is not running, time is taken from here instead */
  wallStart: number | null;
  position: number;
  started: (() => void) | null;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private worker: Worker | null = null;
  private bus: GainNode | null = null;
  private out: GainNode | null = null;
  private meters: AnalyserNode[] = [];
  private meterData = new Float32Array(2048);
  private session: Session | null = null;
  private streams = 0;
  private volume = 1;
  private position_ = 0;

  private project: ProjectData | null = null;
  private media: Record<string, SoundMedia> = {};
  private signature = '';

  private scrubStream = 0;
  private scrubBusy = false;
  private scrubNext: number | null = null;
  private blip: { source: AudioBufferSourceNode; kill: GainNode } | null = null;
  private blipUntil = 0;
  private disposed = false;

  private unlock = () => {
    // made on the first gesture, so that the first press of play does not wait for the sound device
    if (!this.ctx && this.project) this.ensureContext();
    if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {});
  };

  constructor() {
    if (typeof window === 'undefined') return;
    for (const type of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(type, this.unlock, true);
  }

  // ---------------------------------------------------------------- project

  setProject(project: ProjectData | null, media: Record<string, MediaItem>): void {
    if (this.disposed) return;
    const signature = soundSignature(project, media);
    if (signature === this.signature) return;
    this.signature = signature;
    this.project = project;
    this.media = soundMedia(project, media);
    if (!this.ensureWorker()) return;
    this.send({ type: 'project', project: this.project, media: this.media });
    if (this.session) this.resync();
    else if (project) this.send({ type: 'prefetch', from: this.position_, seconds: 4 });
  }

  // ---------------------------------------------------------------- transport

  async play(time: number, rate: number): Promise<void> {
    if (this.disposed) return;
    this.endSession();
    const session: Session = {
      stream: ++this.streams,
      origin: Math.max(0, time),
      rate: Number.isFinite(rate) && rate > 0 ? Math.min(16, Math.max(0.1, rate)) : 1,
      base: null,
      next: 0,
      inflight: 0,
      heardFrom: 0,
      gain: null,
      run: null,
      runs: new Set(),
      pending: null,
      dirty: false,
      wallStart: null,
      position: Math.max(0, time),
      started: null,
    };
    this.session = session;
    this.position_ = session.position;
    const ctx = this.ensureContext();
    if (!ctx || !this.ensureWorker()) {
      session.wallStart = performance.now();
      return;
    }
    if (ctx.state !== 'running') {
      // without a user gesture the browser keeps the context suspended; do not wait forever
      await Promise.race([ctx.resume().catch(() => {}), new Promise((done) => setTimeout(done, 300))]);
      if (this.session !== session) return;
      if ((ctx.state as AudioContextState) !== 'running') {
        session.wallStart = performance.now();
        return;
      }
    }
    this.send({ type: 'clock', running: true });
    const audible = new Promise<void>((resolve) => {
      session.started = resolve;
      // never leave the caller hanging, even if the sound cannot be loaded
      setTimeout(resolve, 2500);
    });
    this.request(session, session.stream, 0, FIRST);
    session.next = FIRST;
    return audible;
  }

  stop(): void {
    this.endSession();
  }

  position(): number {
    const s = this.session;
    if (!s) return this.position_;
    let now = s.position;
    if (s.wallStart !== null) now = s.origin + ((performance.now() - s.wallStart) / 1000) * s.rate;
    else if (s.base !== null) now = s.origin + Math.max(0, this.heardTime() - s.base) * s.rate;
    s.position = Math.max(s.position, now);
    this.position_ = s.position;
    return s.position;
  }

  /** the context time of the sample coming out of the speakers right now */
  private heardTime(): number {
    const ctx = this.ctx!;
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp?.contextTime && stamp.performanceTime) {
      return Math.min(ctx.currentTime, stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000);
    }
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  private endSession(): void {
    const s = this.session;
    if (!s) return;
    this.position();
    this.session = null;
    this.send({ type: 'clock', running: false });
    if (s.gain) this.silence(s);
    s.started?.();
    if (this.project) this.send({ type: 'prefetch', from: this.position_, seconds: 4 });
  }

  // ---------------------------------------------------------------- scheduling

  private request(s: Session, stream: number, offset: number, count: number): void {
    s.inflight++;
    s.heardFrom = performance.now();
    this.send({ type: 'render', purpose: 'play', stream, origin: s.origin, rate: s.rate, offset, count });
  }

  /** keep enough sound scheduled */
  private pump(): void {
    const s = this.session;
    const ctx = this.ctx;
    if (!s || !ctx || s.wallStart !== null || !s.heardFrom) return;
    // an answer that never comes must not stop the sound or block later edits
    const silentFor = performance.now() - s.heardFrom;
    if (s.pending && performance.now() - s.pending.since > 3000) {
      s.pending = null;
      this.resync();
      return;
    }
    if (s.base === null) {
      if (silentFor > 4000) this.resync();
      return;
    }
    if (s.pending) return;
    if (silentFor > 4000) s.inflight = 0;
    const elapsed = ctx.currentTime - s.base;
    // after a stall, skip what can no longer be played on time
    if (s.next / SAMPLE_RATE < elapsed) s.next = Math.round((elapsed + 0.05) * SAMPLE_RATE);
    const ahead = typeof document !== 'undefined' && document.hidden ? AHEAD_HIDDEN : AHEAD;
    while (s.inflight < 3 && s.next / SAMPLE_RATE - elapsed < ahead) {
      this.request(s, s.stream, s.next, CHUNK);
      s.next += CHUNK;
    }
  }

  /** a new version of the mix, silent until `at` when it fades in */
  private newRun(s: Session, at: number | null): Run {
    const ctx = this.ctx!;
    if (!s.gain) {
      s.gain = ctx.createGain();
      s.gain.connect(this.bus!);
    }
    const run: Run = { fadeIn: ctx.createGain(), fadeOut: ctx.createGain(), sources: new Set() };
    if (at !== null) {
      run.fadeIn.gain.value = 0;
      run.fadeIn.gain.setValueAtTime(0, at);
      run.fadeIn.gain.linearRampToValueAtTime(1, at + XFADE);
    }
    run.fadeIn.connect(run.fadeOut).connect(s.gain);
    s.runs.add(run);
    return run;
  }

  /** fade a replaced version away, starting at `at` */
  private retire(s: Session, run: Run, at: number): void {
    run.fadeOut.gain.setValueAtTime(1, at);
    run.fadeOut.gain.linearRampToValueAtTime(0, at + XFADE);
    for (const source of run.sources) stopAt(source, at + XFADE + 0.005);
    setTimeout(() => {
      s.runs.delete(run);
      run.fadeOut.disconnect();
    }, (at - this.ctx!.currentTime + XFADE) * 1000 + 100);
  }

  /** stop a session's sound quickly but without a click */
  private silence(s: Session): void {
    const now = this.ctx!.currentTime;
    const gain = s.gain!;
    gain.gain.setValueAtTime(1, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.012);
    for (const run of s.runs) for (const source of run.sources) stopAt(source, now + 0.017);
    setTimeout(() => gain.disconnect(), 120);
  }

  private buffer(l: Float32Array, r: Float32Array): AudioBuffer {
    const buffer = this.ctx!.createBuffer(2, l.length, SAMPLE_RATE);
    buffer.getChannelData(0).set(l);
    buffer.getChannelData(1).set(r);
    return buffer;
  }

  private schedule(run: Run, when: number, l: Float32Array, r: Float32Array): void {
    const ctx = this.ctx!;
    const buffer = this.buffer(l, r);
    const soonest = ctx.currentTime + 0.003;
    const skip = Math.max(0, soonest - when);
    if (skip >= buffer.duration) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(run.fadeIn);
    source.start(when + skip, skip);
    run.sources.add(source);
    source.onended = () => {
      run.sources.delete(source);
      source.disconnect();
      this.pump();
    };
  }

  private onChunk(m: Extract<FromWorker, { type: 'chunk' }>): void {
    if (m.purpose === 'scrub') {
      this.onScrub(m);
      return;
    }
    const s = this.session;
    const ctx = this.ctx;
    if (!s || !ctx) return;
    if (s.pending && m.stream === s.pending.stream) {
      // the edited mix: crossfade from the old version to the new one
      const at = Math.max(s.base! + m.offset / SAMPLE_RATE, ctx.currentTime + 0.006);
      const fresh = this.newRun(s, at);
      if (s.run) this.retire(s, s.run, at);
      s.run = fresh;
      s.stream = m.stream;
      s.pending = null;
      s.next = m.offset + m.l.length;
      s.inflight = 0;
      this.schedule(fresh, s.base! + m.offset / SAMPLE_RATE, m.l, m.r);
      if (s.dirty) {
        s.dirty = false;
        this.resync();
      }
      this.pump();
      return;
    }
    if (m.stream !== s.stream) return;
    s.heardFrom = performance.now();
    s.inflight = Math.max(0, s.inflight - 1);
    const first = s.base === null;
    if (first) {
      // a whole number of samples, so that the buffers meet exactly
      s.base = Math.ceil((ctx.currentTime + 0.025) * SAMPLE_RATE) / SAMPLE_RATE - m.offset / SAMPLE_RATE;
      s.run = this.newRun(s, null);
    }
    this.schedule(s.run!, s.base! + m.offset / SAMPLE_RATE, m.l, m.r);
    if (first) {
      const wait = s.base! - ctx.currentTime + (ctx.outputLatency || ctx.baseLatency || 0);
      const started = s.started;
      s.started = null;
      if (started) setTimeout(started, Math.max(0, wait * 1000));
    }
    this.pump();
  }

  /** the mix changed: get the new version from a little ahead of now */
  private resync(): void {
    const s = this.session;
    const ctx = this.ctx;
    // before the first request there is nothing to redo: the worker already has the edit
    if (!s || !ctx || s.wallStart !== null || !s.heardFrom) return;
    if (s.base === null) {
      s.stream = ++this.streams;
      s.inflight = 0;
      this.request(s, s.stream, 0, FIRST);
      s.next = FIRST;
      return;
    }
    if (s.pending) {
      s.dirty = true;
      return;
    }
    const offset = Math.max(0, Math.round((ctx.currentTime + RESYNC_LEAD - s.base) * SAMPLE_RATE));
    s.pending = { stream: ++this.streams, since: performance.now() };
    this.request(s, s.pending.stream, offset, FIRST);
  }

  // ---------------------------------------------------------------- scrubbing

  scrub(time: number): void {
    if (this.disposed || this.session) return;
    this.position_ = Math.max(0, time);
    const ctx = this.ensureContext();
    if (!ctx || !this.ensureWorker()) return;
    this.unlock();
    this.scrubNext = this.position_;
    this.nextScrub();
  }

  /** one request at a time: while dragging, only the newest position matters */
  private nextScrub(): void {
    if (this.scrubBusy || this.scrubNext === null) return;
    const origin = this.scrubNext;
    this.scrubNext = null;
    this.scrubBusy = true;
    const stream = ++this.scrubStream;
    this.send({ type: 'render', purpose: 'scrub', stream, origin, rate: 1, offset: 0, count: BLIP });
    setTimeout(() => {
      if (this.scrubStream === stream && this.scrubBusy) {
        this.scrubBusy = false;
        this.nextScrub();
      }
    }, 500);
  }

  private onScrub(m: Extract<FromWorker, { type: 'chunk' }>): void {
    if (m.stream !== this.scrubStream) return;
    this.scrubBusy = false;
    const ctx = this.ctx;
    if (!ctx || this.session || ctx.state !== 'running') {
      this.nextScrub();
      return;
    }
    const at = ctx.currentTime + 0.005;
    if (this.blip) {
      this.blip.kill.gain.setValueAtTime(1, at);
      this.blip.kill.gain.linearRampToValueAtTime(0, at + 0.006);
      stopAt(this.blip.source, at + 0.01);
    }
    const source = ctx.createBufferSource();
    source.buffer = this.buffer(m.l, m.r);
    const shape = ctx.createGain();
    const length = m.l.length / SAMPLE_RATE;
    shape.gain.value = 0;
    shape.gain.setValueAtTime(0, at);
    shape.gain.linearRampToValueAtTime(1, at + 0.006);
    shape.gain.setValueAtTime(1, at + length - 0.015);
    shape.gain.linearRampToValueAtTime(0, at + length);
    const kill = ctx.createGain();
    source.connect(shape).connect(kill).connect(this.bus!);
    source.start(at);
    const blip = { source, kill };
    this.blip = blip;
    this.blipUntil = performance.now() + length * 1000 + 100;
    source.onended = () => {
      kill.disconnect();
      if (this.blip === blip) this.blip = null;
    };
    // leave a moment between blips so that dragging does not turn into a buzz
    setTimeout(() => this.nextScrub(), 35);
  }

  // ---------------------------------------------------------------- output

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 1));
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.012);
  }

  /** peak of what is playing, before the monitoring volume */
  getLevels(): { l: number; r: number } {
    if (!this.ctx || (!this.session && performance.now() > this.blipUntil)) return { l: 0, r: 0 };
    const [l, r] = this.meters.map((meter) => {
      meter.getFloatTimeDomainData(this.meterData);
      let peak = 0;
      for (const v of this.meterData) peak = Math.max(peak, v < 0 ? -v : v);
      return Math.min(1, peak);
    });
    return { l, r };
  }

  dispose(): void {
    this.endSession();
    this.disposed = true;
    if (typeof window !== 'undefined') {
      for (const type of ['pointerdown', 'keydown', 'touchstart']) window.removeEventListener(type, this.unlock, true);
    }
    this.worker?.terminate();
    this.worker = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  // ---------------------------------------------------------------- set-up

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof AudioContext === 'undefined') return null;
    try {
      this.ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
    } catch {
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
    }
    const ctx = this.ctx;
    this.bus = ctx.createGain();
    this.out = ctx.createGain();
    this.out.gain.value = this.volume;
    this.bus.connect(this.out);
    this.out.connect(ctx.destination);
    const split = ctx.createChannelSplitter(2);
    this.bus.connect(split);
    this.meters = [0, 1].map((channel) => {
      const meter = ctx.createAnalyser();
      meter.fftSize = this.meterData.length;
      split.connect(meter, channel);
      return meter;
    });
    ctx.onstatechange = () => {
      // the clock started late (first click on the page): carry on with sound
      const s = this.session;
      if (ctx.state === 'running' && s && s.wallStart !== null) void this.play(this.position(), s.rate);
    };
    return ctx;
  }

  private ensureWorker(): boolean {
    if (this.worker) return true;
    if (typeof Worker === 'undefined') return false;
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<FromWorker>) => {
      const m = event.data;
      if (m.type === 'chunk') this.onChunk(m);
      else if (m.type === 'tick') this.pump();
      else if (m.type === 'changed') this.resync();
      else if (m.type === 'error') console.error('Sound engine:', m.message);
    };
    this.worker.onerror = (e) => console.error('Sound engine could not start:', e.message);
    if (this.project) this.send({ type: 'project', project: this.project, media: this.media });
    return true;
  }

  private send(message: ToWorker): void {
    this.worker?.postMessage(message);
  }
}

function stopAt(source: AudioBufferSourceNode, at: number): void {
  try {
    source.stop(at);
  } catch {
    /* already stopped */
  }
}

// ---------------------------------------------------------------- change detection

/** everything that changes what is heard, and nothing else */
function soundSignature(p: ProjectData | null, media: Record<string, MediaItem>): string {
  if (!p) return '';
  const item = (s: TimedSound & { track?: number; role?: string; transition?: unknown }) => [
    s.id, s.mediaId, s.start, s.in, s.out, speedOf(s), s.volume, s.fadeIn, s.fadeOut, !!s.muted,
    s.track ?? 0, s.role ?? '', s.audioFx ?? 0, s.keyframes?.volume ?? 0, s.transition ?? 0,
    s.soundFrom?.mediaId ?? '', s.soundFrom?.offset ?? 0, (s as Clip).extraSound ?? 0,
  ];
  return JSON.stringify([
    p.clips?.map(item), p.overlays?.map(item), p.audio?.map(item),
    Object.entries(p.tracks ?? {}).filter(([, t]) => t.muted).map(([k]) => k).sort(),
    p.masterVolume ?? 1, p.ducking ?? 0, p.loudness?.gain ?? null,
    Object.values(soundMedia(p, media)).map((m) => [m.id, m.status, m.hasAudio, m.duration]),
  ]);
}
