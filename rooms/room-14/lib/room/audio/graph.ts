/*
 * The signal graph: three buses (effects, ambience, music), two shared
 * convolution reverbs, and a master chain that cannot clip.
 *
 *   voice -> bus.dry -------------------\
 *         -> bus.room  -> cabin reverb --+-> mix -> high-pass -> compressor
 *         -> bus.ocean -> ocean reverb -/       -> trim -> soft clip -> mute
 *
 * Every sound lives in a Voice. A voice disconnects itself on the audio clock
 * when it is over, so nothing piles up and no timers are needed. Voices of one
 * cue are capped, so mashing a button cannot overload the audio thread.
 */
import { impulseResponse, noiseBuffer, toBuffer, type Builder, type ImpulseOptions } from "./buffers";

export type BusName = "sfx" | "ambience" | "music";

interface Bus {
  dry: GainNode;
  room: GainNode;
  ocean: GainNode;
}

export interface VoiceOptions {
  bus?: BusName;
  gain?: number;
  pan?: number;
  /** Send level into the small, warm cabin reverb. */
  room?: number;
  /** Send level into the long, dark ocean reverb. */
  ocean?: number;
}

/** Overall level going into the limiter. */
const MASTER_LEVEL = 1.6;
/** Compensates the automatic make-up gain of DynamicsCompressorNode. */
const COMPRESSOR_TRIM = 0.775;

export class Graph {
  readonly ctx: BaseAudioContext;
  readonly buses: Record<BusName, Bus>;
  readonly white: AudioBuffer;
  readonly pink: AudioBuffer;
  readonly brown: AudioBuffer;
  private readonly cache = new Map<string, AudioBuffer>();
  private readonly voices = new Set<Voice>();
  private readonly nodes: AudioNode[] = [];
  private readonly muteGain: GainNode;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private tag: string | undefined;

  constructor(ctx: BaseAudioContext, muted: boolean) {
    this.ctx = ctx;
    const keep = <T extends AudioNode>(node: T): T => {
      this.nodes.push(node);
      return node;
    };
    const gain = (value: number) => {
      const node = keep(ctx.createGain());
      node.gain.value = value;
      return node;
    };

    const mix = gain(MASTER_LEVEL);
    const highpass = keep(ctx.createBiquadFilter());
    highpass.type = "highpass";
    highpass.frequency.value = 24;
    highpass.Q.value = 0.6;

    const compressor = keep(ctx.createDynamicsCompressor());
    compressor.threshold.value = -6;
    compressor.knee.value = 6;
    compressor.ratio.value = 14;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.28;
    const trim = gain(COMPRESSOR_TRIM);

    // Transparent up to 0.7, then rounds off and never exceeds 0.95.
    const clip = keep(ctx.createWaveShaper());
    const shape = new Float32Array(4097);
    for (let i = 0; i < shape.length; i++) {
      const x = ((i / (shape.length - 1)) * 2 - 1) * 2;
      const a = Math.abs(x);
      shape[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.25 * Math.tanh((a - 0.7) / 0.25));
    }
    clip.curve = shape;
    const clipInput = gain(0.5);
    this.muteGain = gain(muted ? 0 : 1);

    mix.connect(highpass);
    highpass.connect(compressor);
    compressor.connect(trim);
    trim.connect(clipInput);
    clipInput.connect(clip);
    clip.connect(this.muteGain);
    this.muteGain.connect(ctx.destination);

    const reverb = (options: ImpulseOptions, later: boolean) => {
      const input = gain(1);
      const convolver = keep(ctx.createConvolver());
      const load = () => {
        convolver.buffer = impulseResponse(ctx, options);
      };
      if (later) this.pending = setTimeout(load, 30);
      else load();
      input.connect(convolver);
      convolver.connect(mix);
      return input;
    };
    const cabin = reverb(
      { seconds: 1.3, rt60: 0.95, preDelay: 0.006, bright: 7000, dark: 2200, attack: 0.004, seed: 1401 },
      false,
    );
    // The long one takes a moment to build: not inside the guest's first click.
    const live = typeof OfflineAudioContext === "undefined" || !(ctx instanceof OfflineAudioContext);
    const ocean = reverb(
      { seconds: 5.5, rt60: 5.6, preDelay: 0.045, bright: 4200, dark: 750, attack: 0.12, seed: 3812 },
      live,
    );

    const bus = (): Bus => {
      const dry = gain(1);
      const room = gain(1);
      const sea = gain(1);
      dry.connect(mix);
      room.connect(cabin);
      sea.connect(ocean);
      return { dry, room, ocean: sea };
    };
    this.buses = { sfx: bus(), ambience: bus(), music: bus() };

    this.white = noiseBuffer(ctx, 2.7, "white");
    this.pink = noiseBuffer(ctx, 4.3, "pink");
    this.brown = noiseBuffer(ctx, 5.9, "brown");
  }

  /** A rendered sound, built on first use. */
  sample(key: string, build: Builder): AudioBuffer {
    let buffer = this.cache.get(key);
    if (!buffer) {
      buffer = toBuffer(this.ctx, build(this.ctx.sampleRate));
      this.cache.set(key, buffer);
    }
    return buffer;
  }

  voice(options: VoiceOptions = {}): Voice {
    const voice = new Voice(this, options, () => this.voices.delete(voice));
    voice.tag = this.tag;
    this.voices.add(voice);
    return voice;
  }

  /** Runs `play` and fades out the oldest voices of this cue beyond `max`. */
  capped(tag: string, max: number, play: () => void): void {
    this.tag = tag;
    try {
      play();
    } finally {
      this.tag = undefined;
    }
    const alive = [...this.voices].filter((voice) => voice.tag === tag && !voice.releasing);
    for (const old of alive.slice(0, -max)) old.release(0.15);
  }

  setMuted(muted: boolean): void {
    const gain = this.muteGain.gain;
    const now = this.ctx.currentTime;
    const target = muted ? 0 : 1;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(target, now, 0.04);
    gain.setValueAtTime(target, now + 0.4); // the curve alone never quite arrives
  }

  /** 1 = ambience and music almost silent. */
  duck(amount: number): void {
    const now = this.ctx.currentTime;
    const set = (bus: Bus, value: number) => {
      for (const node of [bus.dry, bus.room, bus.ocean]) node.gain.setTargetAtTime(value, now, 0.45);
    };
    set(this.buses.ambience, 1 - 0.96 * amount);
    set(this.buses.music, 1 - 0.95 * amount);
  }

  /** Number of voices that are still alive (used by tests). */
  get voiceCount(): number {
    return this.voices.size;
  }

  dispose(): void {
    if (this.pending !== null) clearTimeout(this.pending);
    for (const voice of [...this.voices]) voice.dispose();
    for (const node of this.nodes) node.disconnect();
    this.nodes.length = 0;
    this.cache.clear();
  }
}

export interface PlayOptions {
  gain?: number;
  rate?: number;
  pan?: number;
  to?: AudioNode;
}

export class Voice {
  readonly graph: Graph;
  readonly ctx: BaseAudioContext;
  /** Connect the sound of this voice here. */
  readonly input: GainNode;
  private readonly nodes = new Set<AudioNode>();
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private keeper: ConstantSourceNode | null = null;
  private disposed = false;
  /** Gains that lead to the buses; release() turns these down. */
  private readonly outlets: GainNode[] = [];
  /** Which cue made this voice, for the cap. */
  tag: string | undefined;
  releasing = false;

  constructor(
    graph: Graph,
    o: VoiceOptions,
    private readonly onDispose: () => void,
  ) {
    this.graph = graph;
    this.ctx = graph.ctx;
    const bus = graph.buses[o.bus ?? "sfx"];
    this.input = this.gain(o.gain ?? 1);
    this.outlets.push(this.input);
    let tail: AudioNode = this.input;
    if (o.pan) tail = this.chain(this.input, this.panner(o.pan));
    tail.connect(bus.dry);
    if (o.room) this.chain(tail, this.gain(o.room), bus.room);
    if (o.ocean) this.chain(tail, this.gain(o.ocean), bus.ocean);
  }

  /** For side paths that bypass `input`, such as echoes. */
  outlet(node: GainNode): void {
    this.outlets.push(node);
  }

  private add<T extends AudioNode>(node: T): T {
    this.nodes.add(node);
    return node;
  }

  /** Releases nodes early, for voices that live long (the gramophone). */
  free(nodes: AudioNode[]): void {
    for (const node of nodes) {
      node.disconnect();
      this.nodes.delete(node);
    }
  }

  /** Connects the nodes in a row and returns the last one. */
  chain<T extends AudioNode>(from: AudioNode, ...rest: [...AudioNode[], T]): T {
    let previous = from;
    for (const node of rest) {
      previous.connect(node);
      previous = node;
    }
    return previous as T;
  }

  gain(value = 1): GainNode {
    const node = this.add(this.ctx.createGain());
    node.gain.value = value;
    return node;
  }

  filter(type: BiquadFilterType, frequency: number, q = 0.707, gain = 0): BiquadFilterNode {
    const node = this.add(this.ctx.createBiquadFilter());
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    node.gain.value = gain;
    return node;
  }

  panner(pan: number): StereoPannerNode {
    const node = this.add(this.ctx.createStereoPanner());
    node.pan.value = pan;
    return node;
  }

  delay(seconds: number, max = 2): DelayNode {
    const node = this.add(this.ctx.createDelay(max));
    node.delayTime.value = seconds;
    return node;
  }

  shaper(curve: Float32Array<ArrayBuffer>): WaveShaperNode {
    const node = this.add(this.ctx.createWaveShaper());
    node.curve = curve;
    return node;
  }

  private source<T extends AudioScheduledSourceNode>(node: T): T {
    this.sources.add(node);
    node.onended = () => {
      node.disconnect();
      this.sources.delete(node);
    };
    return node;
  }

  osc(type: OscillatorType | PeriodicWave, frequency: number, start: number, stop?: number): OscillatorNode {
    const node = this.source(this.ctx.createOscillator());
    if (typeof type === "string") node.type = type as OscillatorType; // PeriodicWave is an empty interface
    else node.setPeriodicWave(type);
    node.frequency.value = frequency;
    node.start(start);
    if (stop !== undefined) node.stop(stop);
    return node;
  }

  /** Looping noise, started at a random place in the buffer. */
  noise(buffer: AudioBuffer, start: number, stop?: number, rate = 1): AudioBufferSourceNode {
    const node = this.source(this.ctx.createBufferSource());
    node.buffer = buffer;
    node.loop = true;
    node.playbackRate.value = rate;
    node.start(start, Math.random() * buffer.duration * 0.9);
    if (stop !== undefined) node.stop(stop);
    return node;
  }

  /** A slow oscillation added to an AudioParam. */
  lfo(frequency: number, depth: number, param: AudioParam, start: number, stop?: number): void {
    const amount = this.gain(depth);
    this.osc("sine", frequency, start, stop).connect(amount);
    amount.connect(param);
  }

  /** Plays a rendered buffer once. */
  play(buffer: AudioBuffer, when: number, o: PlayOptions = {}): AudioBufferSourceNode {
    const node = this.source(this.ctx.createBufferSource());
    node.buffer = buffer;
    node.playbackRate.value = o.rate ?? 1;
    // Released as soon as the source ends, or with the voice if that comes first.
    const extra: AudioNode[] = [];
    let out: AudioNode = node;
    if (o.gain !== undefined) {
      const g = this.gain(o.gain);
      extra.push(g);
      out.connect(g);
      out = g;
    }
    if (o.pan) {
      const p = this.panner(o.pan);
      extra.push(p);
      out.connect(p);
      out = p;
    }
    out.connect(o.to ?? this.input);
    node.onended = () => {
      node.disconnect();
      this.free(extra);
      this.sources.delete(node);
    };
    node.start(when);
    return node;
  }

  /** The voice (including filter and echo tails) is over at `time`. */
  end(time: number): this {
    if (this.disposed) return this;
    if (!this.keeper) {
      this.keeper = this.ctx.createConstantSource();
      this.keeper.offset.value = 0;
      this.keeper.connect(this.input);
      this.keeper.onended = () => this.dispose();
      this.keeper.start();
    }
    this.keeper.stop(time);
    return this;
  }

  /** Fades the voice out now and releases it. */
  release(fade: number): void {
    if (this.disposed) return;
    this.releasing = true;
    const now = this.ctx.currentTime;
    for (const outlet of this.outlets) {
      outlet.gain.cancelScheduledValues(now);
      outlet.gain.setTargetAtTime(0, now, fade / 5);
    }
    for (const source of this.sources) source.stop(now + fade);
    this.end(now + fade);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
    if (this.keeper) {
      this.keeper.onended = null;
      this.keeper.stop();
      this.keeper.disconnect();
      this.keeper = null;
    }
    for (const node of this.nodes) node.disconnect();
    this.nodes.clear();
    this.onDispose();
  }
}
