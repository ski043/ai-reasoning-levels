/*
 * The gramophone. An original slow waltz in D minor, "Lanterns Below":
 * 32 bars of 3/4 (A, A', B, A''), a celesta melody over soft pads and bass,
 * played "from a record" with surface crackle and a gentle wow.
 */
import * as make from "./buffers";
import type { Graph, Voice } from "./graph";
import { midiHz, rand } from "./util";

/** [beat within the bar, MIDI note, length in beats] */
type Note = [number, number, number];

interface Bar {
  bass: number;
  pad: [number, number, number];
  melody: Note[];
}

const bar = (bass: number, pad: [number, number, number], ...melody: Note[]): Bar => ({ bass, pad, melody });

const Dm: [number, number, number] = [57, 62, 65];
const A7: [number, number, number] = [55, 61, 64];
const Gm: [number, number, number] = [55, 58, 62];
const F: [number, number, number] = [57, 60, 65];
const Bb: [number, number, number] = [58, 62, 65];
const C: [number, number, number] = [55, 60, 64];
const Am: [number, number, number] = [57, 60, 64];
const Gm6: [number, number, number] = [58, 62, 64];

export const SCORE: Bar[] = [
  // A: the theme, a climb and a sigh.
  bar(38, Dm, [0, 69, 1], [1, 74, 1], [2, 77, 1]),
  bar(36, Dm, [0, 76, 2], [2, 74, 1]),
  bar(34, Dm, [0, 74, 1], [1, 77, 1], [2, 81, 1]), // Bbmaj7
  bar(33, A7, [0, 79, 1.5], [1.5, 77, 0.5], [2, 76, 1]),
  bar(38, Dm, [0, 77, 2], [2, 69, 1]),
  bar(43, Gm, [0, 70, 1], [1, 74, 1], [2, 79, 1]),
  bar(40, Gm, [0, 77, 1], [1, 76, 1], [2, 74, 1]), // Em7b5
  bar(33, A7, [0, 73, 3]),
  // A': the same climb, carried higher.
  bar(38, Dm, [0, 69, 1], [1, 74, 1], [2, 77, 1]),
  bar(41, F, [0, 81, 2], [2, 79, 1]),
  bar(43, Gm, [0, 82, 1], [1, 81, 1], [2, 79, 1]),
  bar(33, Dm, [0, 77, 2], [2, 74, 1]),
  bar(34, Bb, [0, 74, 1], [1, 77, 1], [2, 82, 1]),
  bar(43, Gm6, [0, 81, 1.5], [1.5, 79, 0.5], [2, 76, 1]),
  bar(33, A7, [0, 77, 1], [1, 76, 1], [2, 73, 1]),
  bar(38, Dm, [0, 74, 3]),
  // B: a window of light in F.
  bar(41, F, [0, 84, 2], [2, 81, 1]),
  bar(40, C, [0, 79, 2], [2, 76, 1]),
  bar(38, Dm, [0, 77, 1], [1, 79, 1], [2, 81, 1]),
  bar(33, Am, [0, 76, 3]),
  bar(34, Bb, [0, 86, 2], [2, 82, 1]),
  bar(33, F, [0, 84, 1], [1, 81, 1], [2, 77, 1]),
  bar(43, Gm, [0, 79, 1], [1, 82, 1], [2, 86, 1]),
  bar(33, A7, [0, 85, 2], [2, 81, 1]),
  // A'': the theme coming home.
  bar(38, Dm, [0, 86, 1], [1, 81, 1], [2, 77, 1]),
  bar(36, Dm, [0, 76, 2], [2, 74, 1]),
  bar(34, Dm, [0, 74, 1], [1, 77, 1], [2, 81, 1]),
  bar(43, Gm, [0, 82, 2], [2, 79, 1]),
  bar(33, Dm, [0, 81, 1], [1, 77, 1], [2, 74, 1]),
  bar(33, A7, [0, 76, 2], [2, 73, 1]),
  bar(38, Dm, [0, 74, 3]),
  bar(38, [57, 64, 65], [1, 76, 1], [2, 69, 1]), // Dm(add9), leading back
];

/** Every celesta note the record plays, so they can be rendered ahead of time. */
export function recordNotes(): number[] {
  const notes = new Set<number>();
  SCORE.forEach(({ pad, melody }, index) => {
    for (const [, note, beats] of melody) {
      notes.add(note);
      if (isBright(index) || beats >= 3) notes.add(note + 12);
    }
    notes.add(pad[1]).add(pad[2]);
  });
  return [...notes];
}

const isBright = (index: number) => index >= 16 && index < 24;
const BEAT = 60 / 69;
const LOOKAHEAD = 2.6;

interface Session {
  voice: Voice;
  /** Everything musical goes here and is then "recorded". */
  record: GainNode;
  padBus: BiquadFilterNode;
  wow: DelayNode;
  next: number;
  bar: number;
  began: number;
}

export class Gramophone {
  private session: Session | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly graph: Graph) {}

  get playing(): boolean {
    return this.session !== null;
  }

  start(): void {
    if (this.session) return;
    const graph = this.graph;
    const t = graph.ctx.currentTime + 0.02;
    const voice = graph.voice({ bus: "music", gain: 0.48, room: 0.34, ocean: 0.1 });

    // Horn: band-limited, a little nasal, gently saturated.
    const record = voice.gain(1);
    const wow = voice.delay(0.02, 1);
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / 512) - 1) * 1.4) / 1.4;
    const horn = voice.gain(1.1);
    voice.chain(
      record,
      voice.filter("highpass", 200, 0.7),
      voice.filter("peaking", 1150, 0.9, 3.5),
      voice.filter("lowpass", 4600, 0.6),
      voice.shaper(curve),
      wow,
      horn,
      voice.input,
    );
    // Wow once per turn of the record, plus a trace of flutter.
    voice.lfo(1 / 1.8, 0.0011, wow.delayTime, t);
    voice.lfo(6.4, 0.000022, wow.delayTime, t);

    const padBus = voice.filter("lowpass", 820, 0.5);
    padBus.connect(record);

    const surface = voice.noise(graph.sample("crackle", make.crackle), t + 0.1);
    const surfaceGain = voice.gain(0);
    surfaceGain.gain.setValueAtTime(0, t);
    surfaceGain.gain.linearRampToValueAtTime(0.055, t + 0.35);
    voice.chain(surface, surfaceGain, voice.input);
    voice.play(graph.sample("needle", make.needle), t, { gain: 0.16 });

    this.session = { voice, record, padBus, wow, next: t + 1.1, bar: 0, began: t };
    this.timer = setInterval(() => this.pump(), 250);
    this.pump();
  }

  /** Schedules the bars that are coming up. Safe to call as often as you like. */
  pump(): void {
    const s = this.session;
    if (!s) return;
    const now = this.graph.ctx.currentTime;
    if (s.next < now - 0.1) s.next = now + 0.05; // the page was asleep
    while (s.next < now + LOOKAHEAD) {
      s.next += this.playBar(s, s.bar, s.next);
      s.bar = (s.bar + 1) % SCORE.length;
    }
  }

  private playBar(s: Session, index: number, start: number): number {
    const { graph } = this;
    const { voice } = s;
    const { bass, pad, melody } = SCORE[index];
    // Breathe at the end of each phrase.
    const cadence = index % 8 === 7;
    const lengths = cadence ? [1.04, 1.12, 1.3] : [1.02, 0.99, 0.99];
    const at = (beat: number) => {
      let time = 0;
      for (let i = 0; i < 3; i++) time += Math.min(1, Math.max(0, beat - i)) * lengths[i] * BEAT;
      return start + time;
    };
    const length = at(3) - start;
    const celesta = (note: number) => graph.sample(`celesta${note}`, make.celesta(note));
    const bright = isBright(index);

    for (const [beat, note, beats] of melody) {
      const when = at(beat) + rand(-0.008, 0.012);
      const gain = (beat === 0 ? 0.33 : 0.27) * (beats >= 2 ? 1.08 : 1);
      voice.play(celesta(note), when, { gain, to: s.record, pan: -0.12 });
      // A faint octave above makes the long notes glow.
      if (bright || beats >= 3) voice.play(celesta(note + 12), when + 0.02, { gain: gain * 0.16, to: s.record, pan: 0.2 });
    }

    // Waltz accompaniment on two and three.
    voice.play(celesta(pad[1]), at(1) + rand(0, 0.015), { gain: 0.055, to: s.record, pan: 0.25 });
    voice.play(celesta(pad[2]), at(2) + rand(0, 0.015), { gain: 0.046, to: s.record, pan: 0.3 });

    const end = start + length;
    const swell = (to: AudioNode, peak: number, attack: number, tail: number) => {
      const env = voice.gain(0);
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(peak, start + attack);
      env.gain.linearRampToValueAtTime(peak * 0.65, end);
      env.gain.linearRampToValueAtTime(0, end + tail);
      env.connect(to);
      return env;
    };
    // The nodes of a bar are released as soon as its last oscillator ends.
    const bin: AudioNode[] = [];
    let left = 0;
    const osc = (type: OscillatorType, f: number, cents: number, env: GainNode, stop: number) => {
      const o = voice.osc(type, f, start, stop);
      o.detune.value = cents;
      o.connect(env);
      left++;
      o.addEventListener("ended", () => {
        if (--left === 0) voice.free(bin);
      });
    };

    for (const note of pad) {
      const env = swell(s.padBus, 0.021, 0.55, 0.7);
      bin.push(env);
      osc("sawtooth", midiHz(note), -7, env, end + 0.75);
      osc("triangle", midiHz(note), 7, env, end + 0.75);
    }
    const low = swell(s.record, 0.038, 0.06, 0.25);
    bin.push(low);
    // Bass an octave up, so the little horn can speak it.
    osc("triangle", midiHz(bass + 12), 0, low, end + 0.3);
    osc("sine", midiHz(bass), 0, low, end + 0.3);
    return length;
  }

  /** Lifts the needle: the record slows, sags in pitch and goes quiet. */
  stop(): void {
    const s = this.session;
    if (!s) return;
    this.session = null;
    this.clearTimer();
    const now = this.graph.ctx.currentTime;
    // No note has sounded yet (double click): drop it instead of piling up records.
    if (now < s.began + 0.5) {
      s.voice.release(0.1);
      return;
    }
    s.wow.delayTime.setValueAtTime(0.02, now);
    s.wow.delayTime.linearRampToValueAtTime(0.34, now + 0.8);
    s.record.gain.setValueAtTime(1, now);
    s.record.gain.linearRampToValueAtTime(0, now + 0.8);
    s.voice.play(this.graph.sample("needle", make.needle), now + 0.55, { gain: 0.11, rate: 1.3 });
    s.voice.input.gain.setValueAtTime(s.voice.input.gain.value, now + 0.8);
    s.voice.input.gain.linearRampToValueAtTime(0, now + 1.3);
    s.voice.end(now + 1.35);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  dispose(): void {
    this.clearTimer();
    this.session?.voice.dispose();
    this.session = null;
  }
}
