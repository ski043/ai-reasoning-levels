import { RATE } from '../../../shared/audio/dsp.ts';
import { wallNow, type FromSound, type ToSound } from './protocol.ts';

/** Plays the mixed sound. Its clock is the one the picture follows. */

type Block = Extract<FromSound, { type: 'block' }>;

interface Run {
  id: number;
  rate: number;
  /** Time of the audio clock at which the run begins, or null while it waits. */
  t0: number | null;
  gain: GainNode;
  nodes: Set<AudioBufferSourceNode>;
  early: Block[];
  got: number;
  ended: boolean;
  first: () => void;
}

/** Seconds of sound that are kept ready. */
const LEAD = 0.7;
const FADE = 0.006;

export interface Levels { l: number; r: number; rmsL: number; rmsR: number }

export class Speaker {
  private worker: Worker;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private meters: AnalyserNode[] = [];
  private samples = new Float32Array(2048);
  private runs = new Map<number, Run>();
  private serial = 0;
  private timer = 0;
  private volume = 1;
  private peekNode: AudioBufferSourceNode | null = null;
  private peekId = 0;
  private peekBusy = false;
  /** The sound device failed. The context does not come back from that, only a new one helps. */
  private broken = false;
  /** Is told when that happens. */
  trouble: () => void = () => undefined;

  constructor(worker: Worker) {
    this.worker = worker;
    worker.onmessage = (event: MessageEvent<FromSound>) => this.receive(event.data);
  }

  private send(message: ToSound): void {
    this.worker.postMessage(message);
  }

  /** Has to be called from a click or key press the first time. */
  async wake(): Promise<boolean> {
    if (this.ctx && (this.broken || this.ctx.state === 'closed')) {
      this.stop();
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    if (!this.ctx) {
      this.broken = false;
      const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Context) return false;
      try { this.ctx = new Context({ sampleRate: RATE, latencyHint: 'interactive' }); } catch { this.ctx = new Context(); }
      const { ctx } = this;
      ctx.addEventListener('error', () => { if (this.ctx === ctx && !this.broken) { this.broken = true; this.trouble(); } });
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      const splitter = this.ctx.createChannelSplitter(2);
      this.master.connect(splitter);
      this.meters = [0, 1].map((channel) => {
        const meter = this.ctx!.createAnalyser();
        meter.fftSize = 2048;
        splitter.connect(meter, channel);
        return meter;
      });
    }
    if (this.ctx.state !== 'running') await Promise.race([this.ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 400))]);
    return this.ctx.state === 'running';
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.015);
  }

  /** Lets the mixer prepare sound from a project sample on. Resolves once the first part is there. */
  prepare(from: number, rate: number): { id: number; first: Promise<void> } {
    const id = ++this.serial;
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.connect(this.master!);
    let first = (): void => undefined;
    const promise = new Promise<void>((resolve) => { first = resolve; });
    this.runs.set(id, { id, rate, t0: null, gain, nodes: new Set(), early: [], got: 0, ended: false, first });
    this.send({ type: 'play', run: id, from: Math.max(0, Math.round(from)), rate, until: Math.round(LEAD * RATE) });
    return { id, first: promise };
  }

  /** Starts a prepared run after `delay` seconds and returns when that will be heard. */
  begin(id: number, delay: number): number {
    const run = this.runs.get(id)!;
    const t0 = this.ctx!.currentTime + delay;
    this.schedule(run, t0);
    return this.wallOf(t0);
  }

  private schedule(run: Run, t0: number): void {
    run.t0 = t0;
    for (const block of run.early.splice(0)) this.place(run, block);
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.keepGoing(), 100);
  }

  /** Replaces what is playing by a new mix, at the same place, without a click. */
  swap(id: number, old: number, at: number): boolean {
    const run = this.runs.get(id);
    const before = this.runs.get(old);
    const ctx = this.ctx!;
    if (!run || !before || at < ctx.currentTime + 0.004) return false;
    run.gain.gain.setValueAtTime(0, ctx.currentTime);
    run.gain.gain.setValueAtTime(0, at);
    run.gain.gain.linearRampToValueAtTime(1, at + FADE);
    before.gain.gain.setValueAtTime(1, at);
    before.gain.gain.linearRampToValueAtTime(0, at + FADE);
    this.schedule(run, at);
    setTimeout(() => this.drop(before), (at - ctx.currentTime + 0.1) * 1000);
    return true;
  }

  /** Audio clock time at which a run reaches one of its samples. */
  timeOf(id: number, offset: number): number | null {
    const run = this.runs.get(id);
    return run?.t0 == null ? null : run.t0 + offset / RATE;
  }

  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** The moment something scheduled for `time` leaves the loudspeaker. */
  wallOf(time: number): number {
    const ctx = this.ctx!;
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp && stamp.contextTime && stamp.performanceTime && Math.abs(ctx.currentTime - stamp.contextTime) < 0.6) {
      return performance.timeOrigin + stamp.performanceTime + (time - stamp.contextTime) * 1000;
    }
    return wallNow() + (time - ctx.currentTime + (ctx.outputLatency || ctx.baseLatency || 0)) * 1000;
  }

  stop(): void {
    this.send({ type: 'stop' });
    clearInterval(this.timer);
    const { ctx } = this;
    for (const run of this.runs.values()) {
      if (ctx && run.t0 !== null) {
        run.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.004);
        setTimeout(() => this.drop(run), 60);
      } else this.drop(run);
    }
    this.runs.clear();
  }

  cancel(id: number): void {
    const run = this.runs.get(id);
    if (run) this.drop(run);
  }

  private drop(run: Run): void {
    this.runs.delete(run.id);
    for (const node of run.nodes) { try { node.stop(); } catch { /* not started */ } node.disconnect(); }
    run.nodes.clear();
    run.gain.disconnect();
    run.first();
  }

  private receive(message: FromSound): void {
    if (message.type === 'peek') { this.playPeek(message); return; }
    const run = this.runs.get(message.run);
    if (!run) return;
    run.got = message.offset + message.l.length;
    if (message.last) run.ended = true;
    if (run.t0 === null) run.early.push(message);
    else this.place(run, message);
    if (run.got >= RATE * 0.15 || run.ended) run.first();
  }

  private place(run: Run, block: Block): void {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(2, block.l.length, RATE);
    buffer.copyToChannel(block.l, 0);
    buffer.copyToChannel(block.r, 1);
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(run.gain);
    node.onended = () => { run.nodes.delete(node); node.disconnect(); };
    run.nodes.add(node);
    const at = run.t0! + block.offset / RATE;
    const late = ctx.currentTime - at;
    if (late <= 0) node.start(at);
    else if (late < buffer.duration) node.start(ctx.currentTime, late);
  }

  private keepGoing(): void {
    const { ctx } = this;
    if (!ctx) return;
    for (const run of this.runs.values()) {
      if (run.t0 === null || run.ended) continue;
      this.send({ type: 'more', run: run.id, until: Math.round((ctx.currentTime - run.t0 + LEAD) * RATE) });
    }
  }

  // ---- a glimpse of sound while moving the playhead -----------------------------------

  peek(from: number): void {
    if (!this.running || this.peekBusy) return;
    this.peekBusy = true;
    this.peekId++;
    this.send({ type: 'peek', id: this.peekId, from: Math.max(0, Math.round(from)), count: Math.round(RATE * 0.075) });
    setTimeout(() => { this.peekBusy = false; }, 70);
  }

  private playPeek(message: Extract<FromSound, { type: 'peek' }>): void {
    const { ctx } = this;
    if (!ctx || message.id !== this.peekId || this.runs.size > 0) return;
    const n = message.l.length;
    const edge = Math.min(384, n >> 2);
    for (const data of [message.l, message.r]) for (let i = 0; i < edge; i++) { data[i] *= i / edge; data[n - 1 - i] *= i / edge; }
    const buffer = ctx.createBuffer(2, n, RATE);
    buffer.copyToChannel(message.l, 0);
    buffer.copyToChannel(message.r, 1);
    this.peekNode?.disconnect();
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.master!);
    node.start();
    this.peekNode = node;
  }

  near(from: number): void {
    this.send({ type: 'near', from: Math.max(0, Math.round(from)) });
  }

  /** Loudness of what is heard right now, 0..1 and more when it is too loud. */
  levels(): Levels {
    const read = (meter: AnalyserNode | undefined): [number, number] => {
      if (!meter) return [0, 0];
      meter.getFloatTimeDomainData(this.samples);
      let top = 0;
      let sum = 0;
      for (const v of this.samples) { const a = Math.abs(v); if (a > top) top = a; sum += v * v; }
      return [top, Math.sqrt(sum / this.samples.length)];
    };
    const [l, rmsL] = read(this.meters[0]);
    const [r, rmsR] = read(this.meters[1]);
    return { l, r, rmsL, rmsR };
  }
}
