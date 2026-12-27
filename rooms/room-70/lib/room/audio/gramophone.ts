import { CATALOGUE } from "./catalogue";
import { db } from "./dsp";
import { SmoothParam, type Mixer } from "./mixer";
import type { Player } from "./player";
import type { SoundBank } from "./soundBank";

const NEEDLE_TIME = 0.35; // from the needle touching the record to the first note

interface Playing {
  record: AudioBufferSourceNode;
  hiss: AudioBufferSourceNode;
  wobble: OscillatorNode;
  arm: GainNode;
  startedAt: number;
}

/** Plays the waltz from a record. It remembers the position when it is stopped. */
export class Gramophone {
  private wanted = false;
  private interrupted = false;
  private playing: Playing | null = null;
  private position = 0;
  private readonly horn: GainNode;
  private readonly volume: SmoothParam;

  constructor(
    private readonly context: BaseAudioContext,
    mixer: Mixer,
    private readonly bank: SoundBank,
    private readonly player: Player,
  ) {
    this.horn = new GainNode(context);
    this.volume = new SmoothParam(this.horn.gain, 0.6);
    const send = new GainNode(context, { gain: CATALOGUE.waltz.echo });
    this.horn.connect(mixer.inlets.room.dry);
    this.horn.connect(send).connect(mixer.inlets.room.echo);
  }

  set(on: boolean) {
    this.wanted = on;
    void this.update();
  }

  /** The needle jumps out of the groove; it plays on after resume(). */
  interrupt() {
    if (this.interrupted) return;
    this.interrupted = true;
    if (this.playing) {
      this.player.play("needleScratch");
      this.stop(0.45);
    }
  }

  resume() {
    this.interrupted = false;
    void this.update();
  }

  duck(level: number) {
    this.volume.set(level, this.context.currentTime);
  }

  private async update() {
    const shouldPlay = () => this.wanted && !this.interrupted;
    if (!shouldPlay()) {
      if (this.playing) {
        this.player.play("needleDrop", { gain: 0.5 });
        this.stop(0.8);
      }
      return;
    }
    if (this.playing) return;
    const [music, noise] = await Promise.all([this.bank.load("waltz", 0, true), this.bank.load("recordNoise", 0, true)]);
    if (shouldPlay() && !this.playing) this.start(music, noise);
  }

  private start(music: AudioBuffer, noise: AudioBuffer) {
    const { context } = this;
    const now = context.currentTime;
    this.player.play("needleDrop");
    const arm = new GainNode(context, { gain: 1 });
    arm.connect(this.horn);

    const hiss = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
    const hissLevel = new GainNode(context, { gain: db(CATALOGUE.recordNoise.gain) });
    hiss.connect(hissLevel).connect(arm);
    hiss.start(now + 0.05);

    const record = new AudioBufferSourceNode(context, { buffer: music, loop: true });
    const recordLevel = new GainNode(context, { gain: db(CATALOGUE.waltz.gain) });
    record.connect(recordLevel).connect(arm);
    // The spring motor needs a moment to reach its speed; an old record is never quite centred, so it wobbles.
    const begin = now + NEEDLE_TIME;
    record.playbackRate.setValueAtTime(0.82, now);
    record.playbackRate.setTargetAtTime(1, begin, 0.16);
    const wobble = new OscillatorNode(context, { frequency: 78 / 60 });
    const depth = new GainNode(context, { gain: 0.0016 });
    wobble.connect(depth).connect(record.playbackRate);
    wobble.start(now);
    record.start(begin, this.position % music.duration);

    record.onended = () => [record, recordLevel, hiss, hissLevel, wobble, depth, arm].forEach((node) => node.disconnect());
    this.playing = { record, hiss, wobble, arm, startedAt: begin };
  }

  /** The record runs down while the needle leaves it. */
  private stop(seconds: number) {
    if (!this.playing) return;
    const { record, hiss, wobble, arm, startedAt } = this.playing;
    const now = this.context.currentTime;
    this.playing = null;
    this.position += Math.max(0, now - startedAt);
    record.playbackRate.cancelScheduledValues(now);
    record.playbackRate.setTargetAtTime(0.45, now, seconds / 1.6);
    arm.gain.setTargetAtTime(0, now + seconds * 0.15, seconds / 5);
    const end = now + seconds * 1.3;
    for (const source of [record, hiss, wobble]) source.stop(end);
  }
}
