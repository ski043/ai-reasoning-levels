// Sound on the page's side: the audio context, the monitoring volume, the meters, and the clock that pictures follow.
import type { SoundProject } from './sound-project';
import { RATE, SoundQueue, type Delivery, type News, type Order } from './sound-queue';
import type { SoundCommand } from './sound-worker';
import type { Bounds, RunOrder } from './sound-mix';
import { whenQuiet } from './quiet';

export interface Levels { peakL: number; peakR: number; rmsL: number; rmsR: number }
const SILENCE: Levels = { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0 };
/** Without playback for this long, the audio device is let go. */
const REST = 60_000;

interface Output { ctx: AudioContext; gain: GainNode; meters: AnalyserNode[]; order(o: Order): void }

export class Sound {
  /** Sound can be heard: the browser allows it and there is a device. */
  usable = false;
  /** Stopped because the mixer did not keep up. It goes on with go(), once `ready` is true. */
  starved = false;
  #worker: Worker | null = null;
  /** Leads from the mixer to the output. What is sent before there is an output waits in it. */
  readonly #channel = new MessageChannel();
  #output: Output | null = null;
  #opening: Promise<void> | null = null;
  #prepared = false;
  #run = 0;
  #ready = false;
  /** Sample `played` of the run is heard at `time`. */
  #anchor: { played: number; time: number } | null = null;
  /** Seconds of the run already heard when it was stopped. */
  #held = 0;
  /** Audio time minus page time, without the jitter of single readings. */
  #offset = NaN;
  #volume = 1;
  #rest: ReturnType<typeof setTimeout> | undefined;
  readonly #samples = new Float32Array(2048);
  #levels = { at: -1, value: SILENCE };

  /** `news`: a run became ready or ran dry, or sound became possible or impossible. */
  constructor(private readonly news: () => void) {}

  // -------------------------------------------------------------- what is heard

  setProject(p: SoundProject): void { this.#send({ type: 'project', ...p }); }
  cue(at: number): void { this.#send({ type: 'cue', at }); }
  scrub(at: number): void {
    void this.open();
    if (this.usable) this.#send({ type: 'scrub', at });
  }

  /** Gets sound from here ready. It begins with go(), once `ready` is true. */
  start(o: Omit<RunOrder, 'run'>): void {
    void this.open();
    this.#ready = this.starved = false;
    this.#anchor = null;
    this.#held = 0;
    this.#order('stop');
    this.#run++;
    this.#send({ type: 'start', run: this.#run, ...o });
  }
  setBounds(b: Bounds): void { this.#send({ type: 'bounds', ...b }); }
  get ready(): boolean { return this.#ready && this.usable; }
  go(): void { this.starved = false; this.#order('go'); }
  hold(): void { this.#held = this.elapsed(performance.now()); this.#anchor = null; this.#order('hold'); }
  stop(): void {
    this.#anchor = null;
    this.#ready = false;
    this.#order('stop');
    this.#worker?.postMessage({ type: 'stop' } satisfies SoundCommand);
    this.#restSoon();
  }

  /** Seconds of this run that have come out of the loudspeaker at a performance.now() time. */
  elapsed(now: number): number {
    const { ctx } = this.#output ?? {};
    if (!this.#anchor || !ctx) return this.#held;
    const measured = audibleAt(ctx, now) - now / 1000;
    this.#offset = Math.abs(measured - this.#offset) < 0.04 ? this.#offset + (measured - this.#offset) * 0.08 : measured;
    return Math.max(this.#held, this.#anchor.played / RATE + this.#offset + now / 1000 - this.#anchor.time);
  }

  setVolume(volume: number): void {
    this.#volume = volume;
    this.#output?.gain.gain.setTargetAtTime(volume, this.#output.ctx.currentTime, 0.012);
  }

  /** Peak and average of the last 43 ms, before the monitoring volume. */
  levels(): Levels {
    const now = performance.now(), { meters } = this.#output ?? {};
    if (!meters || !this.usable) return SILENCE;
    if (now - this.#levels.at > 4) {
      const [l, r] = meters.map((m) => { m.getFloatTimeDomainData(this.#samples); return measure(this.#samples); });
      this.#levels = { at: now, value: { peakL: l.peak, rmsL: l.rms, peakR: r.peak, rmsR: r.rms } };
    }
    return this.#levels.value;
  }

  // -------------------------------------------------------------- the device

  /** Browsers only allow sound after a click or key press, so this is tried again whenever something is played. */
  async open(): Promise<void> {
    clearTimeout(this.#rest);
    await this.#ensure();
    const { ctx } = this.#output ?? {};
    if (ctx && ctx.state !== 'running') await ctx.resume().catch(() => {});
    this.#check();
  }

  /** Reaching the device can stop the page for a third of a second, so it is done early, in a quiet moment. */
  prepare(): void {
    if (this.#prepared) return;
    this.#prepared = true;
    whenQuiet(() => { void this.#ensure().then(() => this.#restSoon()); });
  }

  async #ensure(): Promise<void> {
    try { await (this.#opening ??= this.#open()); } catch (e) {
      console.warn('No sound', e);
      this.#opening = null;
    }
  }

  async #open(): Promise<void> {
    if (typeof AudioContext === 'undefined') throw new Error('This browser cannot play sound');
    const ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
    const { node, order } = ctx.audioWorklet ? await this.#inThread(ctx, this.#channel.port1) : this.#onPage(ctx, this.#channel.port1);
    const gain = ctx.createGain(), split = ctx.createChannelSplitter(2);
    gain.gain.value = this.#volume;
    node.connect(gain).connect(ctx.destination);
    node.connect(split);
    const meters = [0, 1].map((channelNumber) => {
      const meter = ctx.createAnalyser();
      meter.fftSize = this.#samples.length;
      split.connect(meter, channelNumber);
      return meter;
    });
    this.#output = { ctx, gain, meters, order };
    ctx.addEventListener('statechange', () => this.#check());
  }

  async #inThread(ctx: AudioContext, mixer: MessagePort): Promise<{ node: AudioNode; order(o: Order): void }> {
    const { default: url } = await import('./sound-worklet.ts?worker&url');
    await ctx.audioWorklet.addModule(url);
    const node = new AudioWorkletNode(ctx, 'rushes-output', { numberOfInputs: 0, outputChannelCount: [2] });
    node.port.onmessage = (e: MessageEvent<News>) => this.#onNews(e.data);
    node.port.postMessage({ type: 'mixer', port: mixer }, [mixer]);
    return { node, order: (o) => node.port.postMessage(o) };
  }

  /** Addresses without https have no audio thread. The old way does the same work on the page. */
  #onPage(ctx: AudioContext, mixer: MessagePort): { node: AudioNode; order(o: Order): void } {
    const node = ctx.createScriptProcessor(1024, 0, 2), queue = new SoundQueue((n) => this.#onNews(n), (run, played) => mixer.postMessage({ run, played }));
    mixer.onmessage = (e: MessageEvent<Delivery>) => queue.deliver(e.data);
    node.onaudioprocess = (e) => queue.pull(e.outputBuffer.getChannelData(0), e.outputBuffer.getChannelData(1), e.playbackTime);
    return { node, order: (o) => queue.order(o) };
  }

  #check(): void {
    const usable = this.#output?.ctx.state === 'running';
    if (usable === this.usable) return;
    this.usable = usable;
    this.news();
  }

  /** Playback begins faster when the device is already open. To be called on a click or key press. */
  warmUp(): void { void this.open().then(() => this.#restSoon()); }

  #restSoon(): void {
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => { void this.#output?.ctx.suspend(); }, REST);
  }

  #onNews(n: News): void {
    if (n.run !== this.#run) return;
    if (n.type === 'started') this.#anchor = { played: n.played, time: n.time };
    else if (n.type === 'ready') this.#ready = true;
    else { this.#held = this.elapsed(performance.now()); this.#anchor = null; this.#ready = false; this.starved = true; }
    this.news();
  }

  #order(type: Order['type']): void { this.#output?.order({ type, run: this.#run }); }

  #send(c: SoundCommand): void {
    if (!this.#worker) {
      const { port2 } = this.#channel;
      this.#worker = new Worker(new URL('./sound-worker.ts', import.meta.url), { type: 'module', name: 'sound' });
      this.#worker.postMessage({ type: 'output', port: port2 } satisfies SoundCommand, [port2]);
    }
    this.#worker.postMessage(c);
  }
}

/** Audio time that comes out of the loudspeaker at a performance.now() time. */
function audibleAt(ctx: AudioContext, now: number): number {
  const plain = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0), stamp = ctx.getOutputTimestamp?.();
  if (!stamp?.performanceTime || stamp.contextTime == null) return plain + (now - performance.now()) / 1000;
  const exact = stamp.contextTime + (now - stamp.performanceTime) / 1000;
  return Math.abs(exact - plain) < 0.5 ? exact : plain;
}

function measure(samples: Float32Array): { peak: number; rms: number } {
  let peak = 0, sum = 0;
  for (const v of samples) { const a = Math.abs(v); if (a > peak) peak = a; sum += v * v; }
  return { peak, rms: Math.sqrt(sum / samples.length) };
}
