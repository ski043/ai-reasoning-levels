import { CATALOGUE, type SoundName } from "./catalogue";
import { clamp, db } from "./dsp";
import { SmoothParam, type Mixer } from "./mixer";
import type { SoundBank } from "./soundBank";

const MAX_VOICES = 56;

export interface PlayOptions {
  /** Linear volume, 1 = normal. */
  gain?: number;
  /** -1 left .. 1 right. */
  pan?: number;
  /** Seconds from now. */
  delay?: number;
  /** Playback speed, 1 = normal. */
  rate?: number;
}

interface OneShotOptions extends PlayOptions {
  /** Dulls the sound: cut-off frequency in Hz, for things that are far away. */
  lowpass?: number;
  /** If the sound is still being rendered, it may start this many seconds late; after that it is dropped. */
  patience?: number;
  /** Exact start in context time; replaces `delay`. */
  when?: number;
  /** Share of echo; replaces the value of the catalogue. */
  echo?: number;
  /** Always the same speed and take. */
  exact?: boolean;
}

/** A sound that is playing. */
export class Voice {
  private stopped = false;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly source: AudioBufferSourceNode,
    private readonly volume: GainNode,
  ) {}

  /** Fades out within `seconds`, then stops. */
  release(seconds: number) {
    if (this.stopped) return;
    this.stopped = true;
    const now = this.context.currentTime;
    this.volume.gain.cancelScheduledValues(now);
    this.volume.gain.setTargetAtTime(0, now, seconds / 5);
    this.source.stop(now + seconds);
  }
}

interface LoopOptions {
  /** Plays a mono loop twice, far apart in time and space, which gives a broad stereo image for free. */
  wide?: boolean;
  /** Seconds in which the volume follows setLevel(). */
  smoothing?: number;
  /** The loop swells up, stays, dies away and stops by itself (seconds). */
  envelope?: { rise: number; hold: number; fall: number };
}

/** A repeating sound. Its volume is either set all the time or follows a fixed envelope. */
export class Loop {
  private readonly level: GainNode;
  private readonly smooth: SmoothParam;
  private readonly scale: number;
  private readonly sources: AudioBufferSourceNode[] = [];

  constructor(
    private readonly context: BaseAudioContext,
    mixer: Mixer,
    name: SoundName,
    buffer: AudioBuffer,
    { wide = false, smoothing = 0.4, envelope }: LoopOptions = {},
  ) {
    const sound = CATALOGUE[name];
    const now = context.currentTime;
    this.scale = db(sound.gain);
    this.level = new GainNode(context, { gain: 0 });
    this.smooth = new SmoothParam(this.level.gain, smoothing);
    const nodes: AudioNode[] = [this.level];
    const inlet = mixer.inlets[sound.place];
    this.level.connect(inlet.dry);
    if (sound.echo) {
      const send = new GainNode(context, { gain: sound.echo });
      this.level.connect(send).connect(inlet.echo);
      nodes.push(send);
    }
    for (const side of wide ? [-0.85, 0.85] : [0]) {
      const source = new AudioBufferSourceNode(context, { buffer, loop: true });
      if (side === 0) source.connect(this.level);
      else {
        const panner = new StereoPannerNode(context, { pan: side });
        source.connect(panner).connect(this.level);
        nodes.push(panner);
      }
      source.start(now, side > 0 ? buffer.duration * 0.43 : 0);
      this.sources.push(source);
    }
    this.sources[0].onended = () => [...this.sources, ...nodes].forEach((node) => node.disconnect());

    if (envelope) {
      const { rise, hold, fall } = envelope;
      this.level.gain.setTargetAtTime(this.scale, now, rise / 3);
      this.level.gain.setTargetAtTime(0, now + hold, fall / 4);
      for (const source of this.sources) source.stop(now + hold + fall * 1.5);
    }
  }

  setLevel(level: number, now: number, seconds?: number) {
    this.smooth.set(level * this.scale, now, seconds);
  }

  /** Fades out within `seconds`, then stops for good. */
  stop(seconds: number) {
    const now = this.context.currentTime;
    this.level.gain.cancelScheduledValues(now);
    this.level.gain.setTargetAtTime(0, now, seconds / 4);
    for (const source of this.sources) source.stop(now + seconds * 1.5);
  }
}

/** Plays single sounds: picks a take, places it in the mix and cleans up after it. */
export class Player {
  private readonly voices = new Set<Voice>();
  private readonly lastTake = new Map<SoundName, number>();

  constructor(
    private readonly context: BaseAudioContext,
    private readonly mixer: Mixer,
    private readonly bank: SoundBank,
  ) {}

  get voiceCount() {
    return this.voices.size;
  }

  play(name: SoundName, options: OneShotOptions = {}) {
    const take = options.exact ? 0 : this.chooseTake(name);
    const buffer = this.bank.get(name, take);
    if (buffer) return this.start(name, buffer, options);
    // Another take is better than a late one.
    const other = this.bank.get(name, 0);
    if (other) return this.start(name, other, options);
    const asked = this.context.currentTime;
    void this.bank.load(name, take, true).then((late) => {
      if (this.context.currentTime - asked <= (options.patience ?? 0.35)) this.start(name, late, options);
    });
    return null;
  }

  private chooseTake(name: SoundName) {
    const takes = CATALOGUE[name].takes ?? 1;
    if (takes === 1) return 0;
    const last = this.lastTake.get(name) ?? -1;
    // Any take except the last one.
    const take = (last + 1 + Math.floor(Math.random() * (last < 0 ? takes : takes - 1))) % takes;
    this.lastTake.set(name, take);
    return take;
  }

  private start(name: SoundName, buffer: AudioBuffer, options: OneShotOptions) {
    const { context } = this;
    const sound = CATALOGUE[name];
    const { gain = 1, pan = 0, delay = 0, rate = 1, lowpass, echo = sound.echo ?? 0, exact = false } = options;
    const vary = exact ? 0 : (sound.vary ?? 0);
    const loudness = gain * db(sound.gain + (vary ? Math.random() * 1.6 - 0.8 : 0));

    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: rate * (1 + vary * (Math.random() * 2 - 1)) });
    const volume = new GainNode(context, { gain: loudness });
    const panner = new StereoPannerNode(context, { pan: clamp(pan, -1, 1) });
    const nodes: AudioNode[] = [volume, panner];
    let head: AudioNode = source;
    if (lowpass !== undefined) {
      const filter = new BiquadFilterNode(context, { type: "lowpass", frequency: lowpass, Q: -3 });
      nodes.push(filter);
      head = head.connect(filter);
    }
    head.connect(volume).connect(panner);
    const inlet = this.mixer.inlets[sound.place];
    panner.connect(inlet.dry);
    if (echo > 0) {
      const send = new GainNode(context, { gain: echo });
      nodes.push(send);
      panner.connect(send).connect(inlet.echo);
    }

    const voice = new Voice(context, source, volume);
    this.makeRoom();
    this.voices.add(voice);
    source.onended = () => {
      this.voices.delete(voice);
      source.disconnect();
      for (const node of nodes) node.disconnect();
    };
    source.start(options.when ?? context.currentTime + delay);
    return voice;
  }

  /** Too many sounds at once: the oldest one has to go. */
  private makeRoom() {
    if (this.voices.size < MAX_VOICES) return;
    const oldest = this.voices.values().next().value;
    if (!oldest) return;
    oldest.release(0.08);
    this.voices.delete(oldest);
  }
}
