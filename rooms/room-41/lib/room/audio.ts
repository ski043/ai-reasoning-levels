/**
 * The complete sound of the Lantern Room, synthesised in the browser.
 *
 * Signal flow
 *
 *   under (deep sea) ─┐
 *   air (surface) ────┤
 *   rush (the ride) ──┼─ ambience ─┐
 *   dawn (the chord) ─┤            │
 *   hearth, lamp ─────┘            ├─ sum ─ 18 Hz high-pass ─ mute ─ gate ─ limiter ─ soft ceiling ─ out
 *   cues ──────────────────────────┤
 *   gramophone horn ───────────────┤
 *   room + abyss reverb returns ───┘
 *
 * Everything that happens in time (creaks, whales, waves, clock ticks, record passes) is placed by
 * pump(), which looks a little ahead of the audio clock. A timer calls it in the browser; an offline
 * test calls it by hand from OfflineAudioContext.suspend().
 */

export type Cue =
  | "switchOn"
  | "switchOff"
  | "button"
  | "clamp"
  | "lurch"
  | "breach"
  | "submerge"
  | "touchdown"
  | "foghorn"
  | "whale"
  | "blow"
  | "page"
  | "pen"
  | "bell"
  | "stamp"
  | "refuse"
  | "step"
  | "creak"
  | "chair"
  | "wheel"
  | "glass";

export interface SeaState {
  /** 0 still .. 1 racing up or down */
  motion: number;
  /** 0 under water .. 1 at the surface in open air */
  above: number;
  /** 0 dawn not begun .. 1 sunrise */
  light: number;
}

// ---------------------------------------------------------------------------------------------
// Small maths
// ---------------------------------------------------------------------------------------------

type Samples = Float32Array<ArrayBuffer>;

const TAU = Math.PI * 2;
const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
const finite = (v: number | undefined, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;
const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;
const mix = (a: number, b: number, x: number): number => a + (b - a) * x;
const smooth = (x: number): number => {
  const c = clamp(x);
  return c * c * (3 - 2 * c);
};
const cents = (c: number): number => Math.pow(2, c / 1200);

const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "F#4" -> 369.99 */
function hz(name: string): number {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!m) throw new Error(`Not a note: ${name}`);
  const step = (SEMITONE[m[1] as string] as number) + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  return 440 * Math.pow(2, (step + (Number(m[3]) + 1) * 12 - 69) / 12);
}

/** Glides through a list of frequencies, evenly spaced in time and smooth in pitch. x is 0..1. */
function contour(points: readonly number[], x: number): number {
  const p = clamp(x) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(p));
  const a = points[i] as number;
  const b = points[i + 1] as number;
  return a * Math.pow(b / a, smooth(p - i));
}

// ---------------------------------------------------------------------------------------------
// Raw material: noise, impulse responses, tiny pre-made samples.
// Written as generators so that the work can be spread over many short slices.
// ---------------------------------------------------------------------------------------------

type Work<T> = Generator<void, T, void>;

const SLICE = 16384;

/** A fast noise source; good enough for ears and several times cheaper than anything careful. */
function dice(): () => number {
  let s = (Math.random() * 0xffffffff) | 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) | 0;
    return s * 4.656612875e-10;
  };
}

/** Folds the overhang of a too-long take into its beginning, so that it loops without a seam. */
function seamless(take: Samples, length: number): Samples {
  const overlap = take.length - length;
  const out = take.slice(0, length);
  for (let i = 0; i < overlap; i++) {
    const a = (i / overlap) * (Math.PI / 2);
    out[i] = (take[i] as number) * Math.sin(a) + (take[length + i] as number) * Math.cos(a);
  }
  return out;
}

function level(data: Samples, rms: number): void {
  let sum = 0;
  let power = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] as number;
  const mean = sum / data.length;
  for (let i = 0; i < data.length; i++) {
    const v = (data[i] as number) - mean;
    data[i] = v;
    power += v * v;
  }
  const k = rms / Math.sqrt(power / data.length + 1e-20);
  for (let i = 0; i < data.length; i++) data[i] = (data[i] as number) * k;
}

const NOISE_RMS = 0.2;

function* makeNoise(colour: "white" | "pink" | "brown", seconds: number, rate: number): Work<Samples> {
  const length = Math.floor(seconds * rate);
  const take = new Float32Array(length + Math.floor(0.4 * rate));
  const roll = dice();
  let a = 0;
  let b = 0;
  let c = 0;
  const leak = Math.exp((-TAU * 12) / rate);
  for (let i = 0; i < take.length; i++) {
    const w = roll();
    if (colour === "white") take[i] = w;
    else if (colour === "pink") {
      a = 0.99765 * a + w * 0.099046;
      b = 0.963 * b + w * 0.2965164;
      c = 0.57 * c + w * 1.0526913;
      take[i] = a + b + c + w * 0.1848;
    } else {
      a = a * leak + w;
      take[i] = a;
    }
    if (i % SLICE === 0) yield;
  }
  const out = seamless(take, length);
  yield;
  level(out, NOISE_RMS);
  yield;
  return out;
}

interface Space {
  seconds: number;
  /** time for the sound to fall by 60 dB */
  decay: number;
  bloom: number;
  bright: number;
  dark: number;
  /** how fast the treble dies, per second */
  dim: number;
  taps: readonly (readonly [time: number, gain: number])[];
  energy: number;
}

/** Wood, brass and iron plate, small and warm. */
const ROOM: Space = {
  seconds: 1.1,
  decay: 0.85,
  bloom: 0.004,
  bright: 5200,
  dark: 700,
  dim: 5.5,
  taps: [
    [0.0071, 0.55],
    [0.0113, -0.42],
    [0.0167, 0.38],
    [0.0231, 0.3],
    [0.0307, -0.24],
    [0.0419, 0.18],
  ],
  energy: 0.16,
};

/** 3,800 m of black water. */
const ABYSS: Space = {
  seconds: 7.4,
  decay: 7.2,
  bloom: 0.16,
  bright: 1900,
  dark: 210,
  dim: 0.75,
  taps: [
    [0.19, 0.16],
    [0.43, 0.12],
    [0.91, -0.08],
  ],
  energy: 0.05,
};

function* makeImpulse(space: Space, rate: number, side: number): Work<Samples> {
  const n = Math.floor(space.seconds * rate);
  const out = new Float32Array(n);
  const roll = dice();
  const fade = 0.12 * n;
  let one = 0;
  let two = 0;
  let k = 0;
  let env = 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (i % 64 === 0) {
      const t = i / rate;
      const cut = space.dark + (space.bright - space.dark) * Math.exp(-t * space.dim);
      k = 1 - Math.exp((-TAU * cut) / rate);
      env = Math.exp((-6.908 * t) / space.decay) * (1 - Math.exp(-t / space.bloom)) * Math.min(1, (n - i) / fade);
    }
    one += k * (roll() - one);
    two += k * (one - two);
    const v = two * env;
    out[i] = v;
    sum += v;
    if (i % SLICE === 0) yield;
  }
  for (const [time, gain] of space.taps) {
    const at = Math.floor(time * (1 + side * 0.06) * rate);
    const width = Math.max(2, Math.floor(rate / (space.bright * 2)));
    for (let i = 0; i < width; i++) {
      const v = (gain * 0.25 * (1 - Math.cos((TAU * i) / width))) / 2;
      out[at + i] = (out[at + i] as number) + v;
      sum += v;
    }
  }
  const mean = sum / n;
  let power = 0;
  for (let i = 0; i < n; i++) {
    const v = (out[i] as number) - mean * (i < n - fade ? 1 : (n - i) / fade);
    out[i] = v;
    power += v * v;
  }
  yield;
  const scale = Math.sqrt(space.energy / power);
  for (let i = 0; i < n; i++) out[i] = (out[i] as number) * scale;
  yield;
  return out;
}

/** Small samples need no treble above 12 kHz. */
const SMALL_RATE = 24000;
const REVOLUTION = 60 / 78;
const GROOVE_TURNS = 13;

/** The surface of an old shellac: hiss, dust, and a scratch that comes round 78 times a minute. */
function* makeGroove(): Work<Samples> {
  const n = Math.round(REVOLUTION * GROOVE_TURNS * SMALL_RATE);
  const out = new Float32Array(n);
  const roll = dice();
  let low = 0;
  for (let i = 0; i < n; i++) {
    low += 0.35 * (roll() - low);
    out[i] = low * 0.05;
    if (i % SLICE === 0) yield;
  }
  const pop = (at: number, size: number, tau: number): void => {
    const start = Math.floor(at * SMALL_RATE);
    const len = Math.floor(tau * 7 * SMALL_RATE);
    const f = rand(900, 2600);
    for (let i = 0; i < len; i++) {
      const t = i / SMALL_RATE;
      const j = (start + i) % n;
      out[j] = (out[j] as number) + size * Math.exp(-t / tau) * (0.6 * Math.sin(TAU * f * t) + 0.4 * roll());
    }
  };
  for (let turn = 0; turn < GROOVE_TURNS; turn++) {
    const base = turn * REVOLUTION;
    pop(base + 0.241, rand(0.42, 0.62), 0.0016);
    pop(base + 0.259, rand(0.14, 0.3), 0.0011);
    if (Math.random() < 0.6) pop(base + 0.593, rand(0.1, 0.24), 0.001);
    const dust = 7 + Math.floor(Math.random() * 7);
    for (let i = 0; i < dust; i++) pop(base + Math.random() * REVOLUTION, 0.02 + 0.13 * Math.random() ** 3, 0.0007);
    yield;
  }
  return out;
}

/** Eight seconds of burning driftwood, to be dipped into at random places. */
function* makeEmbers(): Work<Samples> {
  const n = SMALL_RATE * 8;
  const out = new Float32Array(n);
  const roll = dice();
  for (let i = 0; i < 90; i++) {
    const start = Math.floor(Math.random() * (n - SMALL_RATE * 0.12));
    const size = 0.08 + 0.75 * Math.random() ** 4;
    const tau = rand(0.0008, 0.0045);
    const f = rand(700, 3400);
    const len = Math.floor(tau * 8 * SMALL_RATE);
    for (let j = 0; j < len; j++) {
      const t = j / SMALL_RATE;
      out[start + j] = (out[start + j] as number) + size * Math.exp(-t / tau) * (0.5 * roll() + 0.5 * Math.sin(TAU * f * t));
    }
    if (i % 30 === 0) yield;
  }
  return out;
}

/** One beat of the clockwork that turns the lens. */
function* makeTick(pitch: number): Work<Samples> {
  const n = Math.floor(SMALL_RATE * 0.14);
  const out = new Float32Array(n);
  const roll = dice();
  for (let i = 0; i < n; i++) {
    const t = i / SMALL_RATE;
    out[i] =
      Math.min(1, i / 6) *
      (0.4 * Math.sin(TAU * 2870 * pitch * t) * Math.exp(-t / 0.006) +
        0.35 * Math.sin(TAU * 1690 * pitch * t) * Math.exp(-t / 0.011) +
        0.5 * Math.sin(TAU * 318 * pitch * t) * Math.exp(-t / 0.017) +
        0.35 * roll() * Math.exp(-t / 0.0022));
  }
  yield;
  return out;
}

const pause = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const clock = (): number => (typeof performance === "undefined" ? Date.now() : performance.now());

/** Runs a piece of work in slices of a few milliseconds and lets the page breathe in between. */
async function gently<T>(work: Work<T>, budget = 4): Promise<T> {
  let since = clock();
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    if (clock() - since > budget) {
      await pause();
      since = clock();
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The waltz: "Still Lit", for violin, piano and harmonium. D major, 3/4, a quarter note = 92.
//
// One line per bar: chord, bass note, melody, counter-melody. A note is name/beats; "-" is a rest;
// "~" holds the note before it. The tune is built on A D E F#, which the horns play again, four
// times slower, when the sun comes up over the tower.
// ---------------------------------------------------------------------------------------------

type Bar = readonly [chord: string, bass: string, melody: string, counter?: string];

interface Part {
  name: string;
  /** loudness of the tune, the piano, and the harmonium underneath */
  tune: number;
  piano: number;
  reed: number;
  bars: readonly Bar[];
}

/** The two "pah"s of the left hand. Each voicing moves as little as possible to the next. */
const VOICING: Record<string, string> = {
  D: "A3 D4 F#4",
  "F#m": "A3 C#4 F#4",
  G: "B3 D4 G4",
  Gm6: "Bb3 D4 E4 G4",
  Bm: "B3 D4 F#4",
  Em7: "B3 D4 G4",
  A7: "A3 C#4 G4",
  "A7/C#": "A3 E4 G4",
  "F#7": "C#4 E4 F#4",
  E7: "B3 D4 E4",
};

const WALTZ: readonly Part[] = [
  {
    name: "Introduction",
    tune: 0.72,
    piano: 0.8,
    reed: 0,
    bars: [
      ["D", "D3", "-/3"],
      ["Gm6", "D3", "-/3"],
      ["D", "D3", "-/3"],
      ["A7/C#", "C#3", "-/2 A4/1"],
    ],
  },
  {
    name: "A: the question, ending open on the dominant",
    tune: 0.82,
    piano: 0.8,
    reed: 0.25,
    bars: [
      ["D", "D3", "D5/2 E5/1"],
      ["F#m", "A2", "F#5/2 A5/1"],
      ["G", "G2", "B5/1.5 A5/0.5 G5/1"],
      ["Gm6", "G2", "Bb5/3"],
      ["D", "A2", "A5/2 F#5/1"],
      ["Bm", "B2", "D5/2 F#5/1"],
      ["Em7", "E2", "E5/1.5 F#5/0.5 G5/1"],
      ["A7/C#", "C#3", "E5/2 A4/1"],
    ],
  },
  {
    name: "A': the answer, a little higher, closing on the tonic",
    tune: 0.9,
    piano: 0.85,
    reed: 0.45,
    bars: [
      ["D", "D3", "D5/2 E5/1"],
      ["F#m", "A2", "F#5/2 A5/1"],
      ["G", "G2", "B5/1.5 C#6/0.5 D6/1"],
      ["Gm6", "G2", "Bb5/3"],
      ["D", "A2", "A5/1.5 G5/0.5 F#5/1"],
      ["Em7", "E2", "G5/2 E5/1"],
      ["A7", "A2", "D5/1 C#5/1 E5/1"],
      ["D", "D3", "D5/2 E5/1"],
    ],
  },
  {
    name: "B: B minor, over a bass that sinks by semitones",
    tune: 0.92,
    piano: 0.9,
    reed: 0.7,
    bars: [
      ["Bm", "B2", "F#5/1.5 G5/0.5 F#5/1"],
      ["F#7", "A#2", "E5/2 C#5/1"],
      ["Bm", "A2", "D5/1.5 E5/0.5 D5/1"],
      ["E7", "G#2", "B4/2 D5/1"],
      ["G", "G2", "D5/1 G5/1 B5/1"],
      ["D", "F#2", "A5/2 F#5/1"],
      ["Em7", "E2", "G5/1.5 F#5/0.5 E5/1"],
      ["A7/C#", "C#3", "A5/2 A4/1"],
    ],
  },
  {
    name: "A'': the tune comes home, with a second voice under it",
    tune: 1,
    piano: 0.95,
    reed: 1,
    bars: [
      ["D", "D3", "D5/2 E5/1", "F#4/1 A4/2"],
      ["F#m", "C#3", "F#5/2 A5/1", "C#5/3"],
      ["G", "B2", "B5/1.5 C#6/0.5 D6/1", "D5/2 G4/1"],
      ["Gm6", "G2", "D6/2 Bb5/1", "Bb4/2 G4/1"],
      ["D", "A2", "A5/2 F#5/1", "F#4/1 D5/1 A4/1"],
      ["Em7", "E2", "G5/1.5 F#5/0.5 E5/1", "B4/2 G4/1"],
      ["A7", "A2", "D5/1 C#5/1 E5/1", "G4/3"],
      ["D", "D3", "D5/2 A4/1", "F#4/3"],
    ],
  },
  {
    name: "Coda: the first notes once more, over the minor subdominant",
    tune: 0.7,
    piano: 0.7,
    reed: 0.8,
    bars: [
      ["Gm6", "D3", "D5/2 E5/1", "Bb4/3"],
      ["D", "D3", "F#5/3", "A4/3"],
      ["D", "D2", "~/3", "~/3"],
    ],
  },
];

const BPM = 92;
/** Bars (counted from 0) that take their time. */
const RUBATO: Record<number, number> = {
  3: 1.05,
  11: 1.05,
  19: 1.04,
  26: 1.05,
  27: 1.2,
  28: 1.04,
  33: 1.05,
  34: 1.12,
  35: 1.1,
  36: 1.14,
  37: 1.22,
  38: 1.3,
};

interface Note {
  t: number;
  d: number;
  f: number;
  v: number;
}
interface Strike {
  t: number;
  d: number;
  f: readonly number[];
  v: number;
}
interface Passage {
  start: number;
  end: number;
  tune: Note[];
  counter: Note[];
  piano: Strike[];
  reed: Strike[];
}

/** Turns the written page into seconds, cut into passages that can be recorded one at a time. */
function readScore(): { passages: Passage[]; seconds: number } {
  const passages: Passage[] = [];
  let time = 0;
  let count = 0;

  const line = (text: string, start: number, beat: number, v: number, into: Note[]): void => {
    let at = 0;
    for (const token of text.split(" ")) {
      const [name, length] = token.split("/") as [string, string];
      const d = Number(length) * beat;
      if (name === "~") {
        const held = into[into.length - 1];
        if (held) held.d += d;
      } else if (name !== "-") {
        // the first beat leads, the last one leans into the next bar
        const accent = at === 0 ? 1 : at >= 2 ? 0.9 : 0.94;
        into.push({ t: start + at * beat, d, f: hz(name), v: v * accent });
      }
      at += Number(length);
    }
  };

  for (const part of WALTZ) {
    const coda = part.name.startsWith("Coda");
    const last = passages[passages.length - 1];
    const passage: Passage =
      coda && last ? last : { start: time, end: time, tune: [], counter: [], piano: [], reed: [] };
    if (passage !== last) passages.push(passage);
    part.bars.forEach(([chord, bass, melody, counter], index) => {
      const beat = (60 / BPM) * (RUBATO[count] ?? 1);
      const voicing = (VOICING[chord] as string).split(" ").map(hz);
      const ending = coda && index === part.bars.length - 1;
      passage.piano.push({ t: time, d: beat * (ending ? 3 : 1.25), f: [hz(bass), hz(bass) * 2], v: part.piano });
      if (ending) {
        // the last chord is rolled, bottom to top
        voicing.concat(hz("D5")).forEach((f, i) => {
          passage.piano.push({ t: time + 0.09 * (i + 1), d: beat * 3, f: [f], v: part.piano * 0.6 });
        });
      } else {
        // a waltz breathes: the second beat comes a hair early, the third is the lightest
        passage.piano.push({ t: time + beat - 0.022, d: beat * 0.62, f: voicing, v: part.piano * 0.62 });
        passage.piano.push({ t: time + beat * 2, d: beat * 0.55, f: voicing, v: part.piano * 0.5 });
      }
      // the harmonium leaves the leading note to the piano, so that the violin's D can lean on it
      const held = chord === "A7" ? VOICING["A7/C#"] : VOICING[chord];
      if (part.reed > 0) passage.reed.push({ t: time, d: beat * 3, f: (held as string).split(" ").map(hz), v: part.reed });
      line(melody, time, beat, part.tune, passage.tune);
      if (counter) line(counter, time, beat, part.tune * 0.62, passage.counter);
      time += beat * 3;
      count += 1;
    });
    passage.end = time;
  }
  return { passages, seconds: time + 2.6 };
}

type OfflineMaker = new (channels: number, length: number, rate: number) => OfflineAudioContext;

/** A bowed voice that keeps sounding from note to note, sliding between them. */
function bow(ctx: OfflineAudioContext, notes: readonly Note[], origin: number, out: AudioNode, singing: boolean): void {
  const first = notes[0];
  const final = notes[notes.length - 1];
  if (!first || !final) return;
  const from = Math.max(0, first.t - origin);
  const until = final.t - origin + final.d + 0.5;

  const voice = ctx.createGain();
  voice.gain.value = 0;
  const strings = ctx.createBiquadFilter();
  strings.type = "lowpass";
  strings.frequency.value = singing ? 2900 : 1500;
  strings.Q.value = 0.4;
  const body = ctx.createBiquadFilter();
  body.type = "peaking";
  body.frequency.value = singing ? 1250 : 620;
  body.Q.value = 1.1;
  body.gain.value = 5;
  strings.connect(body).connect(voice).connect(out);

  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = singing ? 5.4 : 4.7;
  const depth = ctx.createGain();
  depth.gain.value = 0;
  vibrato.connect(depth);
  vibrato.start(from);
  vibrato.stop(until);

  const reeds = (
    singing
      ? [
          ["sawtooth", -4, 0.17, strings],
          ["sawtooth", 5, 0.15, strings],
          ["sine", 0, 0.5, voice],
        ]
      : [
          ["sawtooth", -5, 0.16, strings],
          ["triangle", 4, 0.42, voice],
        ]
  ) as [OscillatorType, number, number, AudioNode][];
  const pitches = reeds.map(([type, detune, amount, into]) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    const gain = ctx.createGain();
    gain.gain.value = amount;
    osc.connect(gain).connect(into);
    depth.connect(osc.detune);
    osc.start(from);
    osc.stop(until);
    return osc.frequency;
  });

  let before: Note | undefined;
  for (const note of notes) {
    const t = note.t - origin;
    const slurred = before !== undefined && Math.abs(before.t + before.d - note.t) < 0.01;
    if (before && slurred) {
      const leap = Math.abs(Math.log2(note.f / before.f)) * 12;
      const slide = clamp(0.035 + leap * 0.011, 0.04, 0.15);
      for (const p of pitches) {
        p.setValueAtTime(before.f, t - slide * 0.55);
        p.exponentialRampToValueAtTime(note.f, t + slide * 0.45);
      }
    } else {
      if (before) voice.gain.linearRampToValueAtTime(0, before.t - origin + before.d + 0.16);
      for (const p of pitches) p.setValueAtTime(note.f, t);
      voice.gain.setValueAtTime(0, t);
    }
    const long = note.d > 0.9;
    const peak = note.v * rand(0.96, 1.04);
    if (slurred) voice.gain.linearRampToValueAtTime(peak * 0.7, t);
    voice.gain.linearRampToValueAtTime(peak * 0.92, t + (slurred ? 0.07 : 0.12));
    if (long) voice.gain.linearRampToValueAtTime(peak, t + note.d * 0.5);
    voice.gain.linearRampToValueAtTime(peak * (note.d > 3 ? 0.18 : 0.74), t + note.d - 0.03);
    // the hand starts to rock only once the note has settled
    depth.gain.setValueAtTime(3, t);
    depth.gain.linearRampToValueAtTime(5, t + Math.min(0.16, note.d * 0.4));
    depth.gain.linearRampToValueAtTime(long ? (singing ? 19 : 11) : 8, t + Math.min(0.62, note.d * 0.85));
    before = note;
  }
  voice.gain.linearRampToValueAtTime(0, final.t - origin + final.d + 0.35);
}

function harmonics(ctx: BaseAudioContext, amounts: readonly number[]): PeriodicWave {
  const imag = new Float32Array(amounts.length + 1);
  amounts.forEach((a, i) => (imag[i + 1] = a));
  return ctx.createPeriodicWave(new Float32Array(imag.length), imag);
}

function strike(ctx: OfflineAudioContext, s: Strike, origin: number, felt: PeriodicWave, wire: PeriodicWave, out: AudioNode): void {
  const t = Math.max(0, s.t - origin + rand(-0.006, 0.006));
  const deep = (s.f[0] as number) < 180;
  const ring = deep ? 0.75 : 0.42;
  const stop = t + s.d + 0.5;
  const share = s.v / Math.sqrt(s.f.length);
  for (const [wave, amount, tau, detune] of [
    [felt, 0.5, ring, -2],
    [wire, 0.3, ring * 0.35, 3],
  ] as const) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(amount * share, t + 0.007);
    gain.gain.setTargetAtTime(0, t + 0.007, tau);
    gain.gain.setTargetAtTime(0, t + s.d, 0.07);
    gain.connect(out);
    for (const f of s.f) {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.frequency.value = f;
      osc.detune.value = detune;
      osc.connect(gain);
      osc.start(t);
      osc.stop(stop);
    }
  }
}

function breathe(ctx: OfflineAudioContext, s: Strike, origin: number, reed: PeriodicWave, out: AudioNode): void {
  const t = Math.max(0, s.t - origin);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.034 * s.v, t + 0.35);
  gain.gain.linearRampToValueAtTime(0.028 * s.v, t + s.d);
  gain.gain.linearRampToValueAtTime(0, t + s.d + 0.3);
  gain.connect(out);
  s.f.forEach((f, i) => {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(reed);
    osc.frequency.value = f;
    osc.detune.value = i % 2 ? 6 : -5;
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + s.d + 0.35);
  });
}

/**
 * Cuts the record: every passage is played once in an OfflineAudioContext (off the main thread) and
 * laid into one long groove. After that the gramophone is a single buffer, so that wow and the
 * dying fall of a stopped platter are simply changes of speed.
 */
async function cutRecord(): Promise<Samples> {
  const scope = globalThis as unknown as { OfflineAudioContext?: OfflineMaker; webkitOfflineAudioContext?: OfflineMaker };
  const Maker = scope.OfflineAudioContext ?? scope.webkitOfflineAudioContext;
  if (!Maker) throw new Error("This browser cannot render audio offline");
  const { passages, seconds } = readScore();
  const disc = new Float32Array(Math.ceil(seconds * SMALL_RATE));
  for (const passage of passages) {
    await pause(12);
    const length = Math.ceil((passage.end - passage.start + 2.6) * SMALL_RATE);
    const ctx = new Maker(1, length, SMALL_RATE);
    const out = ctx.createGain();
    out.gain.value = 0.5;
    out.connect(ctx.destination);
    const felt = harmonics(ctx, [1, 0.5, 0.26, 0.14, 0.07, 0.03]);
    const wire = harmonics(ctx, [0.3, 0.7, 0.6, 0.5, 0.36, 0.26, 0.17, 0.1]);
    const reed = harmonics(ctx, [1, 0.5, 0.62, 0.25, 0.3, 0.12, 0.1]);
    bow(ctx, passage.tune, passage.start, out, true);
    bow(ctx, passage.counter, passage.start, out, false);
    await pause();
    for (const s of passage.piano.slice(0, 18)) strike(ctx, s, passage.start, felt, wire, out);
    await pause();
    for (const s of passage.piano.slice(18)) strike(ctx, s, passage.start, felt, wire, out);
    for (const s of passage.reed) breathe(ctx, s, passage.start, reed, out);
    const take = (await ctx.startRendering()).getChannelData(0);
    const offset = Math.round(passage.start * SMALL_RATE);
    const end = Math.min(take.length, disc.length - offset);
    for (let i = 0; i < end; i++) disc[offset + i] = (disc[offset + i] as number) + (take[i] as number);
  }
  return disc;
}

// ---------------------------------------------------------------------------------------------
// One-shot voices
// ---------------------------------------------------------------------------------------------

interface Kit {
  ctx: BaseAudioContext;
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
  embers: AudioBuffer;
  groove: AudioBuffer;
  tick: AudioBuffer;
  tock: AudioBuffer;
  /** reverb inputs */
  room: AudioNode;
  abyss: AudioNode;
  mellow: PeriodicWave;
  brass: PeriodicWave;
  cry: PeriodicWave;
}

interface Route {
  bus: AudioNode;
  gain?: number;
  pan?: number;
  dry?: number;
  room?: number;
  abyss?: number;
  /** removes everything below this frequency: small things have no bass */
  cut?: number;
}

interface ToneSpec {
  f: number;
  /** glide to this frequency .. */
  to?: number;
  /** .. in this many seconds */
  glide?: number;
  wave?: OscillatorType | PeriodicWave;
  peak: number;
  attack?: number;
  tau: number;
  into?: AudioNode;
}

interface BurstSpec {
  buffer?: AudioBuffer;
  type?: BiquadFilterType;
  f: number;
  to?: number;
  glide?: number;
  q?: number;
  rate?: number;
  peak: number;
  attack?: number;
  tau: number;
  into?: AudioNode;
}

type Target = AudioNode | AudioParam;

function link(node: AudioNode, into: Target): void {
  if ("setTargetAtTime" in into) node.connect(into);
  else node.connect(into);
}

/** A group of nodes that is born, sounds, and is taken apart again in one piece. */
class Shot {
  readonly out: GainNode;
  end: number;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];

  constructor(
    readonly kit: Kit,
    readonly at: number,
    route: Route,
  ) {
    this.end = at + 0.05;
    this.out = kit.ctx.createGain();
    this.out.gain.value = route.gain ?? 1;
    this.nodes.push(this.out);
    let tail: AudioNode = this.out;
    if (route.cut) {
      const cut = kit.ctx.createBiquadFilter();
      cut.type = "highpass";
      cut.frequency.value = route.cut;
      tail.connect(cut);
      this.nodes.push(cut);
      tail = cut;
    }
    if (route.pan) {
      const pan = kit.ctx.createStereoPanner();
      pan.pan.value = clamp(route.pan, -1, 1);
      tail.connect(pan);
      this.nodes.push(pan);
      tail = pan;
    }
    this.send(tail, route.dry ?? 1, route.bus);
    this.send(tail, route.room ?? 0, kit.room);
    this.send(tail, route.abyss ?? 0, kit.abyss);
  }

  private send(from: AudioNode, amount: number, into: AudioNode): void {
    if (amount <= 0) return;
    if (amount === 1) from.connect(into);
    else {
      const gain = this.kit.ctx.createGain();
      gain.gain.value = amount;
      from.connect(gain).connect(into);
      this.nodes.push(gain);
    }
  }

  private keep<T extends AudioNode>(node: T, into?: Target | null): T {
    if (into) link(node, into);
    this.nodes.push(node);
    return node;
  }

  /** null leaves the node unconnected, to be wired by hand. */
  gain(value: number, into: Target | null = this.out): GainNode {
    const node = this.keep(this.kit.ctx.createGain(), into);
    node.gain.value = value;
    return node;
  }

  filter(type: BiquadFilterType, f: number, q: number, into: Target = this.out): BiquadFilterNode {
    const node = this.keep(this.kit.ctx.createBiquadFilter(), into);
    node.type = type;
    node.frequency.value = f;
    node.Q.value = q;
    return node;
  }

  pan(value: number, into: Target = this.out): StereoPannerNode {
    const node = this.keep(this.kit.ctx.createStereoPanner(), into);
    node.pan.value = value;
    return node;
  }

  /** Every source has its end fixed when it starts; Infinity means "until the group is taken apart". */
  private run<T extends AudioScheduledSourceNode>(node: T, from: number, to: number, start: () => void): T {
    this.sources.push(node);
    start();
    if (Number.isFinite(to)) node.stop(Math.max(from, to));
    this.end = Math.max(this.end, to);
    return node;
  }

  osc(wave: OscillatorType | PeriodicWave, f: number, from: number, to: number, into?: Target): OscillatorNode {
    const node = this.keep(this.kit.ctx.createOscillator(), into);
    if (typeof wave === "string") node.type = wave as OscillatorType;
    else node.setPeriodicWave(wave);
    node.frequency.value = f;
    return this.run(node, from, to, () => node.start(from));
  }

  noise(buffer: AudioBuffer, from: number, to: number, into?: Target, rate = 1): AudioBufferSourceNode {
    const node = this.keep(this.kit.ctx.createBufferSource(), into);
    node.buffer = buffer;
    node.loop = true;
    node.playbackRate.value = rate;
    return this.run(node, from, to, () => node.start(from, Math.random() * buffer.duration * 0.98));
  }

  /** Plays a buffer once, from the start or from a given place. */
  sample(buffer: AudioBuffer, from: number, into?: Target, offset = 0, seconds = buffer.duration, rate = 1): AudioBufferSourceNode {
    const node = this.keep(this.kit.ctx.createBufferSource(), into);
    node.buffer = buffer;
    node.playbackRate.value = rate;
    return this.run(node, from, from + seconds, () => node.start(from, offset));
  }

  /** A plucked or struck partial. */
  tone(t: number, spec: ToneSpec): void {
    const attack = spec.attack ?? 0.002;
    const env = this.gain(0, spec.into);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(spec.peak, t + attack);
    env.gain.setTargetAtTime(0, t + attack, spec.tau);
    const osc = this.osc(spec.wave ?? "sine", spec.f, t, t + attack + spec.tau * 8.5, env);
    if (spec.to) {
      osc.frequency.setValueAtTime(spec.f, t);
      osc.frequency.exponentialRampToValueAtTime(spec.to, t + (spec.glide ?? spec.tau));
    }
  }

  /** A puff of filtered noise. */
  burst(t: number, spec: BurstSpec): void {
    const attack = spec.attack ?? 0.0015;
    const env = this.gain(0, spec.into);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(spec.peak, t + attack);
    env.gain.setTargetAtTime(0, t + attack, spec.tau);
    const filter = this.filter(spec.type ?? "bandpass", spec.f, spec.q ?? 0.8, env);
    if (spec.to) {
      filter.frequency.setValueAtTime(spec.f, t);
      filter.frequency.exponentialRampToValueAtTime(spec.to, t + (spec.glide ?? spec.tau));
    }
    this.noise(spec.buffer ?? this.kit.white, t, t + attack + spec.tau * 8.5, filter, spec.rate ?? 1);
  }

  /** A struck body: a list of [frequency, loudness, ring time]. */
  modes(t: number, partials: readonly (readonly [f: number, peak: number, tau: number])[], scale = 1, tune = 1, into?: AudioNode): void {
    for (const [f, peak, tau] of partials) this.tone(t, { f: f * tune, peak: peak * scale, tau, into });
  }

  /** Draws a whole automation from a function of 0..1. */
  curve(param: AudioParam, t: number, seconds: number, shape: (x: number) => number, points = 48): void {
    const values = new Float32Array(points);
    for (let i = 0; i < points; i++) values[i] = shape(i / (points - 1));
    param.setValueCurveAtTime(values, t, seconds);
  }

  /** Fades the group out and lets the pump take it apart. */
  release(t: number, seconds: number): void {
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(0, t, seconds / 6);
    this.end = Math.min(this.end, t + seconds);
  }

  dispose(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
    }
    for (const n of this.nodes) n.disconnect();
    this.sources.length = 0;
    this.nodes.length = 0;
  }
}

// ---------------------------------------------------------------------------------------------
// Building blocks of the foley
// ---------------------------------------------------------------------------------------------

/** Two surfaces that stick and slip: a slow, uneven pulse train ringing in a wooden or iron body. */
function stickSlip(s: Shot, t: number, seconds: number, slow: number, fast: number, body: readonly number[], peak: number, q = 8, into?: AudioNode): void {
  // the slip itself is far below hearing: only the body that rings may be heard
  const env = s.gain(0, s.filter("highpass", (body[0] as number) * 0.75, 0.7, into));
  const phase = Math.random() * TAU;
  s.curve(
    env.gain,
    t,
    seconds,
    (x) => peak * Math.pow(Math.sin(Math.PI * clamp(x)), 0.7) * (0.45 + 0.55 * Math.random()) * (x >= 1 ? 0 : 1),
    Math.max(12, Math.round(seconds * 26)),
  );
  const slip = s.osc("sawtooth", slow, t, t + seconds);
  s.curve(
    slip.frequency,
    t,
    seconds,
    (x) => mix(slow, fast, 0.5 - 0.5 * Math.cos(Math.PI * 1.6 * x + phase * 0.12)) * rand(0.84, 1.16),
    Math.max(10, Math.round(seconds * 15)),
  );
  for (const f of body) slip.connect(s.filter("bandpass", f * rand(0.95, 1.06), q, env));
}

/** Air in water: every bubble is a short sine whose pitch rises as it leaves. */
function bubbles(s: Shot, t: number, count: number, seconds: number, low: number, high: number, peak: number): void {
  let at = t;
  for (let i = 0; i < count; i++) {
    const f = low * Math.pow(high / low, Math.random());
    const tau = clamp(22 / f, 0.012, 0.12);
    s.tone(at, { f, to: f * rand(1.25, 1.7), glide: tau * 4, peak: peak * rand(0.3, 1), attack: tau * 0.4, tau });
    at += (seconds / count) * rand(0.35, 1.65);
  }
}

/** Single drops hitting glass and boards. */
function drops(s: Shot, t: number, count: number, seconds: number, peak: number): void {
  const left = s.pan(-0.55);
  const right = s.pan(0.6);
  for (let i = 0; i < count; i++) {
    const x = Math.pow(Math.random(), 0.7);
    const f = rand(850, 3400);
    s.tone(t + x * seconds, {
      f,
      to: f * rand(1.05, 1.35),
      glide: 0.03,
      peak: peak * rand(0.25, 1) * (1 - 0.6 * x),
      attack: 0.001,
      tau: rand(0.006, 0.02),
      into: i % 2 ? left : right,
    });
  }
}

const IRON: readonly (readonly [number, number, number])[] = [
  [58, 0.9, 0.75],
  [91, 0.8, 0.62],
  [143, 0.62, 0.5],
  [212, 0.5, 0.42],
  [327, 0.36, 0.34],
  [489, 0.24, 0.24],
  [741, 0.15, 0.17],
  [1130, 0.09, 0.1],
];

/** Distant settling iron. */
function ironKnock(s: Shot, t: number, scale: number, tune: number): void {
  s.modes(t, IRON.slice(1, 6), scale, tune);
  s.burst(t, { buffer: s.kit.pink, f: 420 * tune, q: 0.7, peak: scale * 0.8, tau: 0.03 });
}

interface Moan {
  at: number;
  seconds: number;
  path: readonly number[];
  peak: number;
}

const SONGS: readonly (readonly Moan[])[] = [
  [
    { at: 0, seconds: 3.6, path: [147, 220, 208], peak: 0.8 },
    { at: 4.1, seconds: 4.6, path: [294, 330, 220, 165], peak: 1 },
  ],
  [
    { at: 0, seconds: 4.8, path: [110, 131, 98], peak: 1 },
    { at: 4.2, seconds: 3.4, path: [220, 392, 370], peak: 0.6 },
    { at: 8, seconds: 4.2, path: [330, 247, 196], peak: 0.7 },
  ],
  [
    { at: 0, seconds: 4.4, path: [196, 294, 262, 277], peak: 0.9 },
    { at: 5, seconds: 5.2, path: [247, 220, 147, 123], peak: 0.9 },
  ],
];

/** Whale song: slow glides, three partials that open and close at different times, a little breath. */
function whaleSong(s: Shot, t: number, song: readonly Moan[], scale: number): number {
  const key = cents(rand(-160, 160));
  const pace = rand(0.95, 1.2);
  const far = s.filter("lowpass", 1500, 0.5);
  let end = t;
  for (const moan of song) {
    const start = t + moan.at * pace;
    const seconds = moan.seconds * pace;
    end = Math.max(end, start + seconds);
    const wobble = rand(2.6, 3.8);
    const path = (x: number): number =>
      contour(moan.path, x) * key * (1 + 0.007 * smooth((x - 0.35) * 2) * Math.sin(TAU * wobble * x * seconds));
    const partial = (ratio: number, amount: number, lean: number, wave: OscillatorType | PeriodicWave): void => {
      const env = s.gain(0, far);
      s.curve(
        env.gain,
        start,
        seconds,
        (x) => (x >= 1 ? 0 : scale * moan.peak * amount * Math.pow(Math.sin(Math.PI * Math.pow(x, lean)), 1.6)),
        40,
      );
      const osc = s.osc(wave, 100, start, start + seconds, env);
      s.curve(osc.frequency, start, seconds, (x) => path(x) * ratio, 90);
    };
    partial(1, 0.62, 0.8, "sine");
    partial(1.003, 0.3, 0.95, s.kit.mellow);
    partial(2.002, 0.2, 1.25, "sine");
    partial(3.01, 0.085, 0.7, "sine");
    partial(0.5, 0.2, 1.1, "sine");
    const breath = s.gain(0, far);
    s.curve(breath.gain, start, seconds, (x) => (x >= 1 ? 0 : scale * moan.peak * 0.5 * Math.sin(Math.PI * x) ** 2), 24);
    const throat = s.filter("bandpass", 200, 9, breath);
    s.curve(throat.frequency, start, seconds, (x) => path(x) * 2, 32);
    s.noise(s.kit.pink, start, start + seconds, throat);
  }
  return end;
}

/** A herring gull a long way off: one drawn-out call and a few short ones falling after it. */
function gullCry(s: Shot, t: number, scale: number): void {
  const count = 2 + Math.floor(Math.random() * 4);
  const key = rand(0.9, 1.1);
  const far = s.filter("bandpass", 2300, 0.6);
  let at = t;
  for (let i = 0; i < count; i++) {
    const seconds = i === 0 ? rand(0.55, 0.8) : rand(0.24, 0.34);
    const top = 1180 * key * (1 - i * 0.035);
    const env = s.gain(0, far);
    s.curve(env.gain, at, seconds, (x) => (x >= 1 ? 0 : scale * (i === 0 ? 1 : 0.8) * Math.pow(Math.sin(Math.PI * Math.pow(x, 0.6)), 1.3)), 24);
    const osc = s.osc(s.kit.cry, top, at, at + seconds, env);
    s.curve(osc.frequency, at, seconds, (x) => contour([top * 0.72, top, top * 0.95, top * 0.66], x) * (1 + 0.012 * Math.sin(TAU * 31 * x * seconds)), 40);
    at += seconds + rand(0.05, 0.14);
  }
}

/** A sea that heaves against the tower, slaps it, and runs back. */
function waveSlap(s: Shot, t: number, scale: number): void {
  const seconds = rand(3.6, 5.4);
  const peakAt = rand(0.3, 0.42);
  const env = s.gain(0);
  s.curve(env.gain, t, seconds, (x) => (x >= 1 ? 0 : scale * 1.5 * Math.pow(x < peakAt ? smooth(x / peakAt) : 1 - smooth((x - peakAt) / (1 - peakAt)), 1.4)), 40);
  const water = s.filter("lowpass", 200, 0.5, env);
  s.curve(water.frequency, t, seconds, (x) => 190 + 950 * Math.exp(-(((x - peakAt) / 0.17) ** 2)), 40);
  s.noise(s.kit.pink, t, t + seconds, water, rand(0.8, 1.1));
  const hit = t + seconds * peakAt - 0.05;
  s.burst(hit, { f: rand(560, 820), q: 0.7, peak: scale * 0.9, attack: 0.02, tau: 0.09 });
  s.tone(hit, { f: 92, to: 52, glide: 0.2, peak: scale * 0.32, attack: 0.012, tau: 0.12 });
  s.burst(hit + 0.08, { type: "highpass", f: 2600, q: 0.5, peak: scale * 0.3, attack: 0.3, tau: seconds * 0.13 });
}

// ---------------------------------------------------------------------------------------------
// The cues
// ---------------------------------------------------------------------------------------------

interface CueSpec {
  gain: number;
  dry?: number;
  room?: number;
  abyss?: number;
  cut?: number;
  /** seconds before the same cue may sound again */
  rest?: number;
  make: (s: Shot, t: number) => void;
}

const BELL: readonly (readonly [number, number, number])[] = [
  [0.5, 0.16, 1.1],
  [1, 0.5, 0.75],
  [1.183, 0.3, 0.62],
  [1.506, 0.2, 0.45],
  [2, 0.42, 0.5],
  [2.514, 0.24, 0.3],
  [2.662, 0.2, 0.26],
  [3.011, 0.2, 0.2],
  [4.166, 0.17, 0.13],
  [5.433, 0.1, 0.08],
];

const CUES: Record<Cue, CueSpec> = {
  // A knife switch closes: the blade slides home, a blue spark, and the filament comes up.
  switchOn: {
    gain: 0.19,
    room: 0.35,
    make(s, t) {
      s.burst(t, { f: 2600, to: 4800, glide: 0.05, q: 1.6, peak: 0.35, attack: 0.03, tau: 0.012 });
      const clack = t + 0.055;
      s.burst(clack, { f: 2100, q: 0.8, peak: 1.3, tau: 0.007 });
      s.modes(clack, [
        [176, 0.5, 0.045],
        [664, 0.3, 0.03],
        [1480, 0.2, 0.035],
        [2790, 0.14, 0.03],
      ]);
      const spark = s.filter("highpass", 3200, 0.7);
      const arc = s.gain(0, spark);
      s.curve(arc.gain, clack + 0.004, 0.11, (x) => (x >= 1 ? 0 : (Math.random() < 0.45 ? 1.7 : 0.15) * (1 - x)), 34);
      s.noise(s.kit.white, clack, clack + 0.13, arc);
      const glow = s.gain(0);
      s.curve(glow.gain, clack, 1.5, (x) => (x >= 1 ? 0 : 0.16 * Math.sin(Math.PI * Math.pow(x, 0.55)) ** 1.4), 40);
      s.osc("sine", 100, clack, clack + 1.5, glow);
      const glass = s.gain(0.12, glow);
      const ping = s.osc("sine", 1800, clack, clack + 1.5, glass);
      ping.frequency.setValueAtTime(1650, clack);
      ping.frequency.exponentialRampToValueAtTime(2349, clack + 0.9);
      s.osc("triangle", 200, clack, clack + 1.5, s.gain(0.5, glow));
    },
  },
  switchOff: {
    gain: 0.195,
    room: 0.35,
    make(s, t) {
      s.burst(t, { f: 1700, q: 0.8, peak: 1.2, tau: 0.008 });
      s.modes(t, [
        [168, 0.4, 0.05],
        [590, 0.24, 0.035],
        [1340, 0.16, 0.03],
      ]);
      s.tone(t + 0.045, { f: 118, to: 62, glide: 0.14, peak: 0.95, attack: 0.004, tau: 0.075 });
      s.burst(t + 0.045, { buffer: s.kit.pink, type: "lowpass", f: 520, peak: 0.9, tau: 0.03 });
      s.tone(t + 0.02, { f: 200, to: 70, glide: 0.7, wave: "triangle", peak: 0.14, attack: 0.02, tau: 0.2 });
      for (const at of [0.34, 0.61, 0.97]) {
        s.tone(t + at + rand(0, 0.08), { f: rand(2500, 3300), peak: 0.045, attack: 0.001, tau: 0.014 });
      }
    },
  },
  // The red button: a heavy brass plunger, its spring, and the relay it wakes under the floor.
  button: {
    gain: 0.18,
    room: 0.4,
    make(s, t) {
      s.burst(t, { f: 3100, q: 0.9, peak: 0.8, tau: 0.004 });
      s.modes(t, [
        [1240, 0.2, 0.05],
        [2135, 0.15, 0.04],
        [3320, 0.09, 0.028],
      ]);
      const seat = t + 0.052;
      s.burst(seat, { f: 1500, q: 0.7, peak: 1.4, tau: 0.007 });
      s.tone(seat, { f: 165, to: 78, glide: 0.09, peak: 0.95, attack: 0.002, tau: 0.05 });
      s.modes(seat, [
        [438, 0.32, 0.04],
        [905, 0.2, 0.045],
        [1710, 0.13, 0.06],
        [2640, 0.08, 0.05],
      ]);
      const relay = t + 0.19;
      s.burst(relay, { f: 1150, q: 1, peak: 0.9, tau: 0.006 });
      s.burst(relay + 0.014, { f: 1900, q: 1.2, peak: 0.6, tau: 0.005 });
      s.tone(relay, { f: 124, to: 66, glide: 0.1, peak: 0.7, attack: 0.002, tau: 0.065 });
      s.tone(relay + 0.02, { f: 100, wave: "triangle", peak: 0.2, attack: 0.05, tau: 0.13 });
      s.burst(t + 0.36, { f: 2400, q: 1, peak: 0.32, tau: 0.005 });
      s.tone(t + 0.36, { f: 780, peak: 0.08, tau: 0.03 });
    },
  },
  // An iron clamp the size of a carriage lets go, far below the floor.
  clamp: {
    gain: 0.125,
    room: 0.25,
    abyss: 1.3,
    make(s, t) {
      // it lets go at once, so that the blow falls together with the jolt; the strain sings afterwards
      const go = t + 0.012;
      stickSlip(s, t + 0.12, 0.6, 70, 24, [240, 610, 1130], 0.7, 7);
      s.tone(go, { f: 74, to: 36, glide: 0.5, peak: 1.35, attack: 0.006, tau: 0.42 });
      s.tone(go, { f: 118, to: 70, glide: 0.25, wave: "triangle", peak: 0.6, attack: 0.003, tau: 0.16 });
      s.modes(go, IRON, 0.62);
      s.burst(go, { buffer: s.kit.pink, type: "lowpass", f: 2600, to: 240, glide: 0.35, peak: 2, tau: 0.09 });
      s.burst(go, { f: 1500, q: 0.7, peak: 0.7, tau: 0.012 });
      // the jaw falls open and hits its stop
      const stop = go + 0.47;
      s.modes(stop, IRON.slice(1), 0.42, 1.12);
      s.tone(stop, { f: 62, to: 40, glide: 0.3, peak: 0.7, attack: 0.005, tau: 0.24 });
      s.burst(stop, { buffer: s.kit.pink, type: "lowpass", f: 1500, peak: 0.9, tau: 0.05 });
      let at = stop + 0.16;
      for (let i = 0; i < 7; i++) {
        s.modes(at, [[rand(520, 1150), 0.085 * (1 - i * 0.1), 0.05]]);
        s.burst(at, { f: rand(900, 1900), q: 1.5, peak: 0.2 * (1 - i * 0.11), tau: 0.009 });
        at += rand(0.07, 0.13);
      }
    },
  },
  // The whole tower takes the strain.
  lurch: {
    gain: 0.18,
    room: 0.3,
    abyss: 0.7,
    make(s, t) {
      const heave = s.gain(0);
      s.curve(heave.gain, t, 4.6, (x) => (x >= 1 ? 0 : 0.46 * Math.pow(Math.sin(Math.PI * Math.pow(x, 0.55)), 1.3)), 40);
      const deep = s.osc("sine", 41, t, t + 4.6, heave);
      s.curve(deep.frequency, t, 4.6, (x) => contour([33, 52, 44, 36], x), 24);
      s.noise(s.kit.brown, t, t + 4.6, s.filter("lowpass", 170, 0.5, heave), 0.8);
      const groan = s.gain(0);
      s.curve(groan.gain, t + 0.15, 3.7, (x) => (x >= 1 ? 0 : 3.4 * Math.pow(Math.sin(Math.PI * x), 0.8) * rand(0.6, 1)), 60);
      const metal = s.osc("sawtooth", 60, t + 0.15, t + 3.85);
      s.curve(metal.frequency, t + 0.15, 3.7, (x) => contour([52, 88, 71, 104, 61], x) * rand(0.985, 1.015), 60);
      for (const [f, amount] of [
        [186, 0.9],
        [334, 0.7],
        [587, 0.45],
        [948, 0.25],
      ] as const) {
        metal.connect(s.filter("bandpass", f, 11, s.gain(amount, groan)));
      }
      stickSlip(s, t + 0.7, 1.5, 17, 58, [430, 870, 1540], 1.3);
      stickSlip(s, t + 2.4, 1.1, 60, 24, [510, 1020], 1.1);
      ironKnock(s, t + 0.35, 0.45, 1);
      for (let i = 0; i < 9; i++) s.modes(t + 0.5 + i * rand(0.09, 0.14), [[rand(2700, 4300), 0.03, 0.03]]);
    },
  },
  // Out of the sea in one leap, and then the sea runs off the glass.
  breach: {
    gain: 0.385,
    room: 0.35,
    abyss: 0.25,
    rest: 1,
    make(s, t) {
      const surge = s.gain(0);
      s.curve(surge.gain, t, 0.4, (x) => (x >= 1 ? 0 : 1.6 * Math.pow(x, 1.6) * (1 - smooth((x - 0.75) * 4))), 32);
      const swell = s.filter("lowpass", 180, 0.8, surge);
      swell.frequency.setValueAtTime(180, t);
      swell.frequency.exponentialRampToValueAtTime(1900, t + 0.3);
      s.noise(s.kit.pink, t, t + 0.41, swell);

      const burst = t + 0.25;
      s.tone(burst, { f: 92, to: 33, glide: 0.8, peak: 0.85, attack: 0.012, tau: 0.4 });
      s.burst(burst, { buffer: s.kit.brown, type: "lowpass", f: 260, peak: 1, attack: 0.01, tau: 0.45 });
      s.burst(burst, { type: "lowpass", f: 1200, to: 9500, glide: 0.16, q: 0.5, peak: 1.5, attack: 0.015, tau: 0.34 });
      s.burst(burst + 0.05, { buffer: s.kit.pink, type: "lowpass", f: 2600, to: 520, glide: 3, q: 0.4, peak: 1.5, attack: 0.05, tau: 0.95 });

      // sheets of water, left and right of the lantern, each with its own ragged edge
      for (const side of [-1, 1]) {
        const pane = s.pan(side * 0.75);
        const sheet = s.gain(0, pane);
        const seconds = side < 0 ? 8.25 : 7.25;
        let ragged = 1;
        s.curve(
          sheet.gain,
          burst + 0.1,
          seconds,
          (x) => {
            ragged += (rand(0.35, 1.3) - ragged) * 0.45;
            return x >= 1 ? 0 : 2.1 * smooth(x * 14) * Math.pow(1 - x, 1.3) * ragged;
          },
          150,
        );
        const gloss = s.filter("lowpass", 9000, 0.4, sheet);
        gloss.frequency.setValueAtTime(9500, burst);
        gloss.frequency.exponentialRampToValueAtTime(2100, burst + seconds);
        s.noise(s.kit.white, burst, burst + seconds + 0.1, s.filter("highpass", 900, 0.4, gloss), side < 0 ? 0.93 : 1.04);
        const drum = s.gain(0, pane);
        s.curve(drum.gain, burst + 0.2, 6.5, (x) => (x >= 1 ? 0 : 2.9 * smooth(x * 8) * Math.pow(1 - x, 1.3) * rand(0.35, 1)), 120);
        s.noise(s.kit.pink, burst + 0.2, burst + 6.7, s.filter("bandpass", side < 0 ? 390 : 520, 1.6, drum));
      }
      drops(s, burst + 2.8, 34, 7, 0.17);
    },
  },
  // The water closes over the lantern and takes the treble with it.
  submerge: {
    gain: 0.265,
    room: 0.2,
    abyss: 0.6,
    rest: 1,
    make(s, t) {
      s.burst(t, { f: 1500, q: 0.4, peak: 1.3, attack: 0.09, tau: 0.3 });
      const mouth = s.gain(0);
      s.curve(mouth.gain, t, 5.2, (x) => (x >= 1 ? 0 : 1.25 * smooth(x * 9) * Math.pow(1 - x, 1.5)), 60);
      const lid = s.filter("lowpass", 9500, 0.9, s.filter("lowpass", 9500, 0.5, mouth));
      lid.frequency.setValueAtTime(9500, t + 0.25);
      lid.frequency.exponentialRampToValueAtTime(150, t + 2.7);
      s.noise(s.kit.white, t, t + 5.2, s.gain(0.5, lid));
      s.noise(s.kit.pink, t, t + 5.2, lid, 0.85);
      const gulp = t + 0.55;
      s.tone(gulp, { f: 64, to: 37, glide: 1.4, peak: 0.95, attack: 0.35, tau: 0.75 });
      s.tone(gulp + 0.1, { f: 176, to: 72, glide: 0.5, wave: s.kit.mellow, peak: 0.35, attack: 0.12, tau: 0.2 });
      bubbles(s, t + 0.7, 26, 3.4, 120, 760, 0.3);
      bubbles(s, t + 3.2, 7, 2.2, 260, 900, 0.09);
    },
  },
  // Four thousand tons, set down softly in silt.
  touchdown: {
    gain: 0.2,
    room: 0.25,
    abyss: 1,
    rest: 1,
    make(s, t) {
      s.tone(t, { f: 64, to: 31, glide: 0.9, peak: 0.95, attack: 0.03, tau: 0.45 });
      s.tone(t, { f: 128, to: 58, glide: 0.4, wave: s.kit.mellow, peak: 0.95, attack: 0.02, tau: 0.17 });
      s.burst(t, { buffer: s.kit.brown, type: "lowpass", f: 420, to: 110, glide: 1, peak: 1.2, attack: 0.02, tau: 0.34 });
      s.burst(t, { buffer: s.kit.pink, f: 310, q: 0.6, peak: 1.6, attack: 0.025, tau: 0.13 });
      const silt = s.gain(0);
      s.curve(silt.gain, t + 0.1, 6, (x) => (x >= 1 ? 0 : 1.5 * smooth(x * 7) * Math.pow(1 - x, 1.7) * rand(0.8, 1)), 60);
      const cloud = s.filter("lowpass", 620, 0.4, silt);
      cloud.frequency.setValueAtTime(620, t);
      cloud.frequency.exponentialRampToValueAtTime(130, t + 5.6);
      s.noise(s.kit.pink, t + 0.1, t + 6.1, cloud, 0.7);
      stickSlip(s, t + 0.9, 1.6, 44, 15, [230, 480, 910], 1);
      let at = t + 0.55;
      for (let i = 0; i < 5; i++) {
        ironKnock(s, at, 0.24 * (1 - i * 0.13), rand(0.85, 1.35));
        at += rand(0.45, 1.1);
      }
      bubbles(s, t + 1.4, 8, 3, 240, 780, 0.06);
    },
  },
  // A two-tone diaphone: the long note and the lower one it falls to, with a grunt at the end.
  foghorn: {
    gain: 0.2,
    room: 0.2,
    abyss: 0.85,
    rest: 1,
    make(s, t) {
      const throat = s.filter("peaking", 560, 0.9);
      throat.gain.value = 7;
      const horn = s.filter("peaking", 235, 1.1, throat);
      horn.gain.value = 5;
      const blast = (at: number, seconds: number, f: number, peak: number, grunt: number): void => {
        const env = s.gain(0, horn);
        env.gain.setValueAtTime(0, at);
        env.gain.linearRampToValueAtTime(peak, at + 0.11);
        env.gain.setValueAtTime(peak, at + seconds - 0.16);
        env.gain.linearRampToValueAtTime(0, at + seconds + 0.12);
        const bore = s.filter("lowpass", 1100, 0.6, s.filter("lowpass", 1500, 0.5, env));
        bore.frequency.setValueAtTime(260, at);
        bore.frequency.exponentialRampToValueAtTime(1250, at + 0.28);
        bore.frequency.setValueAtTime(1250, at + seconds - 0.2);
        bore.frequency.exponentialRampToValueAtTime(320, at + seconds + 0.1);
        for (const [wave, ratio, amount] of [
          ["sawtooth", 1, 0.4],
          ["sawtooth", 1.0045, 0.32],
          ["square", 0.9978, 0.24],
          ["triangle", 0.5, 0.2],
          ["sawtooth", 1.4983, 0.09],
        ] as const) {
          const osc = s.osc(wave, f * ratio, at, at + seconds + 0.13, s.gain(amount, bore));
          osc.frequency.setValueAtTime(f * ratio * 0.95, at);
          osc.frequency.exponentialRampToValueAtTime(f * ratio, at + 0.16);
          osc.frequency.setValueAtTime(f * ratio, at + seconds - 0.18);
          osc.frequency.exponentialRampToValueAtTime(f * ratio * grunt, at + seconds + 0.12);
        }
        const flutter = s.osc("sine", 23, at, at + seconds + 0.13, s.gain(peak * 0.09, env.gain));
        flutter.detune.value = rand(-60, 60);
        s.burst(at, { f: 900, q: 0.5, peak: peak * 0.5, attack: 0.05, tau: 0.16, into: horn });
      };
      blast(t, 2.7, hz("A2"), 1, 0.97);
      blast(t + 2.86, 2.2, hz("D2"), 1.12, 0.82);
    },
  },
  whale: {
    gain: 0.076,
    dry: 0.3,
    abyss: 1.5,
    rest: 4,
    make(s, t) {
      whaleSong(s, t, pick(SONGS), 1);
    },
  },
  // She comes up beside the gallery and breathes.
  blow: {
    gain: 0.355,
    room: 0.3,
    abyss: 0.12,
    make(s, t) {
      const out = s.gain(0);
      s.curve(out.gain, t, 1.9, (x) => (x >= 1 ? 0 : 1.5 * smooth(x * 22) * Math.pow(1 - x, 2.4) * rand(0.86, 1)), 90);
      s.noise(s.kit.white, t, t + 1.9, s.filter("bandpass", 1050, 0.6, out), 0.9);
      s.noise(s.kit.pink, t, t + 1.9, s.filter("bandpass", 330, 2.6, s.gain(1.5, out)));
      s.noise(s.kit.white, t, t + 1.9, s.filter("highpass", 3000, 0.5, s.gain(0.28, out)));
      s.tone(t, { f: 122, to: 64, glide: 0.35, peak: 0.42, attack: 0.03, tau: 0.13 });
      const draw = s.gain(0);
      s.curve(draw.gain, t + 2, 0.95, (x) => (x >= 1 ? 0 : 0.62 * Math.pow(Math.sin(Math.PI * Math.pow(x, 1.5)), 1.2)), 36);
      const chest = s.filter("bandpass", 420, 1.7, draw);
      chest.frequency.setValueAtTime(400, t + 2);
      chest.frequency.exponentialRampToValueAtTime(1150, t + 2.9);
      s.noise(s.kit.white, t + 2, t + 2.95, chest);
      s.noise(s.kit.pink, t + 2, t + 2.95, s.filter("bandpass", 260, 2.5, draw));
      drops(s, t + 0.7, 22, 2.4, 0.05);
      s.burst(t + 3, { buffer: s.kit.pink, type: "lowpass", f: 480, to: 200, glide: 0.9, peak: 0.6, attack: 0.35, tau: 0.3 });
    },
  },
  page: {
    gain: 0.36,
    cut: 110,
    room: 0.25,
    make(s, t) {
      const lift = s.gain(0);
      let crinkle = 0.5;
      s.curve(
        lift.gain,
        t,
        0.62,
        (x) => {
          crinkle += (rand(0, 1.25) - crinkle) * 0.6;
          return x >= 1 ? 0 : crinkle * Math.pow(Math.sin(Math.PI * Math.pow(x, 0.8)), 1.1);
        },
        74,
      );
      const paper = s.filter("bandpass", 1700, 0.7, lift);
      paper.frequency.setValueAtTime(1500, t);
      paper.frequency.exponentialRampToValueAtTime(4600, t + 0.34);
      paper.frequency.exponentialRampToValueAtTime(2200, t + 0.62);
      s.noise(s.kit.white, t, t + 0.62, paper);
      s.burst(t + 0.53, { buffer: s.kit.pink, f: 640, q: 0.6, peak: 1.1, attack: 0.012, tau: 0.035 });
      s.burst(t + 0.56, { f: 3200, q: 0.7, peak: 0.22, attack: 0.01, tau: 0.05 });
    },
  },
  // A steel nib: a handful of strokes and the full stop.
  pen: {
    gain: 0.385,
    cut: 140,
    room: 0.15,
    make(s, t) {
      let at = t;
      const strokes = 6 + Math.floor(Math.random() * 3);
      for (let i = 0; i < strokes; i++) {
        const seconds = rand(0.06, 0.17);
        const env = s.gain(0);
        const press = rand(0.6, 1);
        s.curve(env.gain, at, seconds, (x) => (x >= 1 ? 0 : press * Math.pow(Math.sin(Math.PI * x), 0.7) * rand(0.35, 1)), 22);
        const nib = s.filter("bandpass", rand(2600, 3600), 1.8, env);
        nib.frequency.setValueAtTime(rand(2500, 3400), at);
        nib.frequency.exponentialRampToValueAtTime(rand(3400, 5200), at + seconds);
        s.noise(s.kit.white, at, at + seconds, nib);
        s.noise(s.kit.pink, at, at + seconds, s.filter("bandpass", 720, 2, s.gain(0.5, env)));
        at += seconds + rand(0.015, 0.07);
      }
      s.burst(at + 0.08, { f: 2300, q: 1, peak: 0.8, tau: 0.006 });
      s.tone(at + 0.08, { f: 310, peak: 0.14, tau: 0.02 });
    },
  },
  // A small ship's bell, struck in a pair as bells at sea are.
  bell: {
    gain: 0.071,
    cut: 200,
    room: 0.5,
    abyss: 0.12,
    make(s, t) {
      const f = 1108;
      for (const [at, amount] of [
        [0, 1],
        [0.36, 0.72],
      ] as const) {
        s.modes(t + at, BELL, amount, f);
        // the two sides of a cast bell never quite agree, which makes it sing
        s.modes(t + at, [
          [1.0021, 0.3, 0.72],
          [2.0034, 0.2, 0.46],
        ], amount, f);
        s.burst(t + at, { f: 5200, q: 0.8, peak: 0.6 * amount, tau: 0.004 });
      }
    },
  },
  stamp: {
    gain: 0.17,
    cut: 55,
    room: 0.3,
    make(s, t) {
      s.burst(t, { buffer: s.kit.pink, type: "lowpass", f: 1500, to: 380, glide: 0.06, peak: 2, attack: 0.002, tau: 0.022 });
      s.tone(t, { f: 172, to: 88, glide: 0.08, peak: 1, attack: 0.002, tau: 0.045 });
      s.modes(t, [
        [262, 0.4, 0.05],
        [421, 0.24, 0.036],
        [903, 0.12, 0.018],
      ]);
      s.burst(t + 0.13, { f: 1900, q: 0.8, peak: 0.16, attack: 0.02, tau: 0.02 });
      s.modes(t + 0.19, [[640, 0.05, 0.02]]);
    },
  },
  // Not today: two soft knuckles on wood, the second one lower.
  refuse: {
    gain: 0.13,
    cut: 70,
    room: 0.4,
    make(s, t) {
      for (const [at, tune, amount] of [
        [0, 1, 1],
        [0.19, 0.84, 0.85],
      ] as const) {
        s.modes(t + at, [
          [196, 0.8, 0.055],
          [342, 0.5, 0.042],
          [571, 0.26, 0.028],
          [946, 0.1, 0.014],
        ], amount, tune);
        s.burst(t + at, { buffer: s.kit.pink, type: "lowpass", f: 900, peak: 0.7 * amount, attack: 0.002, tau: 0.012 });
      }
    },
  },
  step: {
    gain: 0.147,
    cut: 50,
    room: 0.3,
    rest: 0.08,
    make(s, t) {
      const tune = rand(0.86, 1.16);
      const weight = rand(0.75, 1.05);
      s.tone(t, { f: 118 * tune, to: 68 * tune, glide: 0.07, peak: 0.62 * weight, attack: 0.004, tau: 0.04 });
      s.modes(t, [
        [205, 0.42, 0.045],
        [338, 0.32, 0.034],
        [610, 0.2, 0.022],
        [1130, 0.08, 0.012],
      ], weight, tune * rand(0.96, 1.05));
      s.burst(t, { buffer: s.kit.pink, type: "lowpass", f: rand(650, 1150), peak: 0.75 * weight, attack: 0.003, tau: 0.018 });
      const toe = t + rand(0.075, 0.115);
      s.burst(toe, { buffer: s.kit.pink, f: rand(480, 860), q: 0.7, peak: 0.8 * weight, attack: 0.008, tau: 0.024 });
      s.tone(toe, { f: 96 * tune, peak: 0.24 * weight, attack: 0.005, tau: 0.03 });
      if (Math.random() < 0.22) stickSlip(s, t + 0.06, rand(0.25, 0.5), 38, 96, [520, 1090, 1880], 0.16);
    },
  },
  creak: {
    gain: 0.34,
    cut: 90,
    room: 0.35,
    abyss: 0.25,
    make(s, t) {
      const up = Math.random() < 0.6;
      const tune = rand(0.85, 1.2);
      stickSlip(s, t, rand(0.8, 1.5), (up ? 22 : 84) * tune, (up ? 92 : 28) * tune, [410 * tune, 860 * tune, 1590 * tune, 2500 * tune], 1);
    },
  },
  chair: {
    gain: 0.295,
    cut: 60,
    room: 0.3,
    make(s, t) {
      const drag = s.gain(0);
      s.curve(drag.gain, t, 0.4, (x) => (x >= 1 ? 0 : 1.7 * Math.pow(Math.sin(Math.PI * x), 0.8) * rand(0.5, 1)), 30);
      s.noise(s.kit.pink, t, t + 0.4, s.filter("bandpass", 480, 1.2, drag));
      const leg = s.osc("sawtooth", 130, t, t + 0.4);
      s.curve(leg.frequency, t, 0.4, (x) => mix(116, 158, x) * rand(0.94, 1.06), 26);
      leg.connect(s.filter("bandpass", 390, 5, s.gain(0.5, drag)));
      leg.connect(s.filter("bandpass", 1010, 6, s.gain(0.4, drag)));
      s.tone(t + 0.4, { f: 134, to: 88, glide: 0.08, peak: 0.42, attack: 0.003, tau: 0.045 });
      s.burst(t + 0.4, { buffer: s.kit.pink, type: "lowpass", f: 800, peak: 0.6, tau: 0.02 });
      stickSlip(s, t + 0.52, 0.55, 74, 33, [450, 930, 1700], 0.85);
    },
  },
  // The brass wheel of the lens gear: pawl clicks slowing down, a dry bearing.
  wheel: {
    gain: 0.325,
    cut: 90,
    room: 0.35,
    make(s, t) {
      let at = t;
      for (let i = 0; i < 11; i++) {
        const soft = 1 - i * 0.055;
        const tune = rand(0.95, 1.05);
        s.burst(at, { f: 2300 * tune, q: 1.2, peak: 0.75 * soft, tau: 0.005 });
        s.modes(at, [
          [640, 0.24, 0.022],
          [1470, 0.16, 0.026],
          [2980, 0.09, 0.02],
        ], soft, tune);
        at += 0.085 + i * 0.012;
      }
      const seconds = at - t;
      const turn = s.gain(0);
      s.curve(turn.gain, t, seconds, (x) => (x >= 1 ? 0 : 0.55 * Math.pow(Math.sin(Math.PI * Math.pow(x, 0.7)), 0.9)), 30);
      s.noise(s.kit.pink, t, t + seconds, s.filter("bandpass", 340, 0.9, turn));
      stickSlip(s, t + 0.25, seconds * 0.55, 120, 70, [880, 1760], 0.16, 14);
    },
  },
  glass: {
    gain: 0.108,
    cut: 400,
    room: 0.4,
    make(s, t) {
      for (const [at, amount, tune] of [
        [0, 1, 1],
        [0.085, 0.4, 1.013],
      ] as const) {
        s.modes(t + at, [
          [1868, 0.42, 0.24],
          [1874, 0.3, 0.2],
          [3246, 0.3, 0.15],
          [4835, 0.22, 0.09],
          [6890, 0.13, 0.05],
          [9120, 0.07, 0.03],
        ], amount, tune);
        s.burst(t + at, { type: "highpass", f: 5200, peak: 0.35 * amount, tau: 0.003 });
      }
    },
  },
};

// ---------------------------------------------------------------------------------------------
// The room
// ---------------------------------------------------------------------------------------------

/** How far pump() plans ahead, and how often the timer calls it. */
const AHEAD = 0.7;
const PUMP_MS = 180;
const MAX_VOICES = 28;
const MAX_AMBIENT = 14;

/** Limiter: the Web Audio compressor adds make-up gain by itself; this takes exactly that out again. */
const LIMIT = { threshold: -5, ratio: 20 };
const MAKEUP = Math.pow(10, (0.6 * (LIMIT.threshold - LIMIT.threshold / LIMIT.ratio)) / 20);

/** The strings of the sunrise: note, loudness, and the light at which it joins. */
const DAWN: readonly (readonly [note: string, gain: number, enters: number])[] = [
  ["D2", 0.62, 0],
  ["A2", 0.5, 0.02],
  ["D3", 0.46, 0.1],
  ["A3", 0.36, 0.2],
  ["F#3", 0.4, 0.3],
  ["E4", 0.3, 0.42],
  ["F#4", 0.22, 0.56],
  ["A4", 0.18, 0.68],
  ["E5", 0.1, 0.8],
];

/** The horns quote the waltz: [note, start, length] in seconds. */
const HORN_CALLS: readonly (readonly (readonly [string, number, number])[])[] = [
  [
    ["A3", 0, 1.9],
    ["D4", 1.9, 3.6],
    ["E4", 5.5, 1.9],
    ["F#4", 7.4, 5.8],
  ],
  [
    ["F#4", 0, 3.5],
    ["A4", 3.5, 1.9],
    ["B4", 5.4, 2.8],
    ["A4", 8.2, 5.4],
  ],
  [
    ["A4", 0, 3.4],
    ["F#4", 3.4, 1.9],
    ["E4", 5.3, 2.8],
    ["D4", 8.1, 6],
  ],
];

const RISE_LIFE = 26;
const RISE_VOICES = 4;
const RISE_LOW = 36.71; // D1
const RISE_OCTAVES = 4;

interface Sea {
  under: GainNode;
  rumble: GainNode;
  air: GainNode;
  airTone: BiquadFilterNode;
  windA: BiquadFilterNode;
  windB: BiquadFilterNode;
  windGainA: GainNode;
  windGainB: GainNode;
  rush: GainNode;
  rushA: BiquadFilterNode;
  rushB: BiquadFilterNode;
  spray: GainNode;
  gust: GainNode;
  iron: GainNode;
  rise: GainNode;
  riseTone: BiquadFilterNode;
  dawn: GainNode;
  dawnTone: BiquadFilterNode;
  dawnTone2: BiquadFilterNode;
  hearth: GainNode;
  lamp: GainNode;
}

interface Dawn {
  shot: Shot;
  notes: { gain: GainNode; weight: number; enters: number; breath: number }[];
  darkSince: number;
  /** when the sun was fully up, or Infinity */
  fullSince: number;
}

interface Deck {
  shot: Shot;
  level: GainNode;
  wow: GainNode;
  groove: AudioBufferSourceNode;
  disc?: AudioBufferSourceNode;
  musicAt: number;
  endsAt: number;
}

interface Voice {
  shot: Shot;
  ambient: boolean;
}

type Timer = "creak" | "iron" | "whale" | "bubbles" | "embers" | "gull" | "wave" | "wind" | "clock" | "breath" | "horn" | "strain";

export class RoomAudio {
  private ctx: BaseAudioContext | null;
  private readonly injected: boolean;
  private kit: Kit | null = null;
  private sea: Sea | null = null;
  private opening: Promise<void> | null = null;
  private disposed = false;

  private muted = false;
  private hidden = false;
  private lampOn = false;
  private musicOn = false;

  private cueBus: GainNode | null = null;
  private horn: AudioNode | null = null;
  private muteGain: GainNode | null = null;
  private gate: GainNode | null = null;
  private readonly fixed: AudioNode[] = [];
  private readonly loops: AudioScheduledSourceNode[] = [];

  private readonly voices: Voice[] = [];
  private readonly lastPlayed = new Map<Cue, number>();
  private readonly waiting: { cue: Cue; options?: { pan?: number; gain?: number }; at: number }[] = [];

  private readonly state: SeaState = { motion: 0, above: 0, light: 0 };
  private readonly applied: SeaState = { motion: -1, above: -1, light: -1 };
  private appliedAt = -1;

  private readonly due: Record<Timer, number> = {
    creak: 7,
    iron: 13,
    whale: 19,
    bubbles: 10,
    embers: 1,
    gull: 0,
    wave: 0,
    wind: 0,
    clock: 0,
    breath: 0,
    horn: Infinity,
    strain: 0,
  };
  private tock = false;
  private lampRig: Shot | null = null;
  private dawn: Dawn | null = null;
  private hornCall = 0;
  private riseDirection = 0;
  private riseDue = 0;
  private riseIdle = 0;
  private readonly riseShots: Shot[] = [];

  private record: AudioBuffer | null = null;
  private cutting: Promise<void> | null = null;
  private deck: Deck | null = null;
  private deckDue = Infinity;

  private pumpTimer: ReturnType<typeof setInterval> | null = null;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private recordTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options?: { context?: BaseAudioContext }) {
    this.ctx = options?.context ?? null;
    this.injected = this.ctx !== null;
  }

  // -- life cycle -------------------------------------------------------------------------------

  /** Call inside a user gesture. Cues played while it is still opening are kept for a moment. */
  unlock(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (!this.ctx) {
      const scope = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const Maker = scope.AudioContext ?? scope.webkitAudioContext;
      if (!Maker) return Promise.resolve();
      try {
        this.ctx = new Maker({ latencyHint: "interactive" });
      } catch {
        return Promise.resolve();
      }
    }
    if (!this.hidden) this.wake();
    this.opening ??= this.open().catch((error: unknown) => {
      this.opening = null;
      if (!this.disposed) console.warn("The room stays silent:", error);
    });
    return this.opening;
  }

  get running(): boolean {
    if (!this.sea || !this.ctx || this.disposed) return false;
    return !this.live || this.ctx.state === "running";
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.muteGain) return;
    this.muteGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, muted ? 0.07 : 0.16);
  }

  setHidden(hidden: boolean): void {
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    if (this.suspendTimer) clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
    if (!hidden) this.wake();
    const { ctx, gate } = this;
    if (!ctx || !gate) return;
    if (hidden) {
      gate.gain.setTargetAtTime(0, ctx.currentTime, 0.07);
      this.suspendTimer = setTimeout(() => {
        this.suspendTimer = null;
        this.stopPump();
        const live = this.live;
        if (live && live.state === "running") live.suspend().catch(() => undefined);
      }, 420);
    } else {
      this.startPump();
      gate.gain.setTargetAtTime(1, ctx.currentTime, 0.25);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopPump();
    if (this.suspendTimer) clearTimeout(this.suspendTimer);
    if (this.recordTimer) clearTimeout(this.recordTimer);
    for (const v of this.voices) v.shot.dispose();
    this.voices.length = 0;
    for (const s of this.riseShots) s.dispose();
    this.riseShots.length = 0;
    this.dawn?.shot.dispose();
    this.lampRig?.dispose();
    this.deck?.shot.dispose();
    this.dawn = null;
    this.lampRig = null;
    this.deck = null;
    for (const s of this.loops) {
      try {
        s.stop();
      } catch {
        // never started
      }
    }
    for (const n of this.fixed) n.disconnect();
    this.loops.length = 0;
    this.fixed.length = 0;
    this.waiting.length = 0;
    this.kit = null;
    this.sea = null;
    this.record = null;
    const live = this.live;
    if (live && !this.injected && live.state !== "closed") live.close().catch(() => undefined);
    this.ctx = null;
  }

  // -- what the engine drives -------------------------------------------------------------------

  play(cue: Cue, options?: { pan?: number; gain?: number }): void {
    if (this.muted || this.hidden || this.disposed || !this.opening) return;
    if (!this.kit || !this.cueBus || !this.ctx) {
      if (this.waiting.length < 6) this.waiting.push({ cue, options, at: clock() });
      return;
    }
    const spec = CUES[cue];
    if (!spec) return;
    const now = this.ctx.currentTime;
    if (now - (this.lastPlayed.get(cue) ?? -Infinity) < (spec.rest ?? 0.03)) return;
    this.lastPlayed.set(cue, now);
    this.makeRoom(now);
    const shot = new Shot(this.kit, now, {
      bus: this.cueBus,
      gain: spec.gain * clamp(finite(options?.gain, 1), 0, 4),
      pan: clamp(finite(options?.pan, 0), -1, 1),
      dry: spec.dry,
      room: spec.room,
      abyss: spec.abyss,
      cut: spec.cut,
    });
    spec.make(shot, now + 0.006);
    this.voices.push({ shot: shot, ambient: false });
  }

  setLamp(on: boolean): void {
    this.lampOn = on;
    this.trimLamp();
  }

  setMusic(on: boolean): void {
    if (on === this.musicOn) return;
    this.musicOn = on;
    this.applied.light = -1; // the dawn steps back behind the gramophone
    if (!this.ctx || !this.sea) return;
    if (on) {
      this.prepareMusic().catch(() => undefined);
      this.dropNeedle(this.ctx.currentTime + 0.02);
    } else this.stopPlatter(this.ctx.currentTime);
  }

  setSea(state: SeaState): void {
    this.state.motion = clamp(finite(state.motion, 0));
    this.state.above = clamp(finite(state.above, 0));
    this.state.light = clamp(finite(state.light, 0));
    if (this.ctx && this.sea && this.ctx.currentTime - this.appliedAt >= 0.05) this.applySea(this.ctx.currentTime);
  }

  /** Cuts the record ahead of time. Optional: the room does it by itself soon after unlock(). */
  prepareMusic(): Promise<void> {
    this.cutting ??= cutRecord().then(
      (disc) => {
        if (!this.ctx || this.disposed) return;
        const buffer = this.ctx.createBuffer(1, disc.length, SMALL_RATE);
        buffer.copyToChannel(disc, 0);
        this.record = buffer;
      },
      (error: unknown) => {
        this.cutting = null;
        console.warn("The record is broken:", error);
      },
    );
    return this.cutting;
  }

  /**
   * Plans everything that is due within the next moments and clears away what has ended.
   * A timer does this in the browser; an offline render calls it at every suspend().
   */
  pump(): void {
    const { ctx, sea, kit } = this;
    if (!ctx || !sea || !kit) return;
    const now = ctx.currentTime;
    this.sweep(now);
    if (now - this.appliedAt >= 0.05) this.applySea(now);
    this.planAmbience(now, now + AHEAD, kit, sea);
    this.planLamp(now, kit, sea);
    this.planRise(now, kit, sea);
    this.planDawn(now, kit, sea);
    this.planMusic(now);
  }

  // -- construction -----------------------------------------------------------------------------

  /** The context, if it is a real one that can sleep and wake. */
  private get live(): AudioContext | null {
    return this.ctx && "close" in this.ctx ? (this.ctx as AudioContext) : null;
  }

  private wake(): void {
    const live = this.live;
    if (live && live.state !== "running" && live.state !== "closed") live.resume().catch(() => undefined);
  }

  private startPump(): void {
    if (this.pumpTimer || !this.live || !this.sea) return;
    this.pumpTimer = setInterval(() => this.pump(), PUMP_MS);
  }

  private stopPump(): void {
    if (this.pumpTimer) clearInterval(this.pumpTimer);
    this.pumpTimer = null;
  }

  private async open(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    const rate = ctx.sampleRate;
    const mono = (data: Samples, at: number): AudioBuffer => {
      const buffer = ctx.createBuffer(1, data.length, at);
      buffer.copyToChannel(data, 0);
      return buffer;
    };
    const space = async (shape: Space): Promise<ConvolverNode> => {
      const left = await gently(makeImpulse(shape, rate, -1));
      const right = await gently(makeImpulse(shape, rate, 1));
      const buffer = ctx.createBuffer(2, left.length, rate);
      buffer.copyToChannel(left, 0);
      buffer.copyToChannel(right, 1);
      const node = ctx.createConvolver();
      node.normalize = false;
      node.buffer = buffer;
      await pause();
      return node;
    };

    // Dry sounds first, so that the very first click is heard as soon as possible.
    const white = mono(await gently(makeNoise("white", 3.1, rate)), rate);
    const pink = mono(await gently(makeNoise("pink", 6.7, rate)), rate);
    const brown = mono(await gently(makeNoise("brown", 8.3, rate)), rate);
    const embers = mono(await gently(makeEmbers()), SMALL_RATE);
    const groove = mono(await gently(makeGroove()), SMALL_RATE);
    const tick = mono(await gently(makeTick(1)), SMALL_RATE);
    const tock = mono(await gently(makeTick(0.84)), SMALL_RATE);
    const room = await space(ROOM);
    const abyss = await space(ABYSS);
    if (this.disposed) return;

    const keep = <T extends AudioNode>(node: T): T => {
      this.fixed.push(node);
      return node;
    };
    const gain = (value: number, into: AudioNode): GainNode => {
      const node = keep(ctx.createGain());
      node.gain.value = value;
      node.connect(into);
      return node;
    };

    // Master: headroom, limiter, and a ceiling that nothing gets through.
    const ceiling = keep(ctx.createWaveShaper());
    const steps = 2049;
    const shape = new Float32Array(steps);
    const knee = 0.84;
    for (let i = 0; i < steps; i++) {
      const x = (i / (steps - 1)) * 2 - 1;
      const a = Math.abs(x);
      shape[i] = Math.sign(x) * (a < knee ? a : knee + (0.955 - knee) * Math.tanh((a - knee) / (0.955 - knee)));
    }
    ceiling.curve = shape;
    ceiling.connect(ctx.destination);
    const trim = gain(MAKEUP, ceiling);
    const limiter = keep(ctx.createDynamicsCompressor());
    limiter.threshold.value = LIMIT.threshold;
    limiter.ratio.value = LIMIT.ratio;
    limiter.knee.value = 0;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    limiter.connect(trim);
    this.gate = gain(this.hidden ? 0 : 1, limiter);
    this.muteGain = gain(this.muted ? 0 : 1, this.gate);
    const floor = keep(ctx.createBiquadFilter());
    floor.type = "highpass";
    floor.frequency.value = 18;
    floor.Q.value = 0.6;
    floor.connect(this.muteGain);
    const master = gain(1, floor);

    keep(room).connect(gain(1, master));
    keep(abyss).connect(gain(1, master));
    const depth = keep(ctx.createBiquadFilter());
    depth.type = "highpass";
    depth.frequency.value = 72; // a long tail of pure bass is mud, not depth
    depth.Q.value = 0.5;
    depth.connect(abyss);
    this.cueBus = gain(1, master);

    this.kit = {
      ctx,
      white,
      pink,
      brown,
      embers,
      groove,
      tick,
      tock,
      room,
      abyss: depth,
      mellow: harmonics(ctx, [1, 0.42, 0.24, 0.12, 0.06, 0.03]),
      brass: harmonics(ctx, [1, 0.72, 0.5, 0.3, 0.17, 0.09, 0.04]),
      cry: harmonics(ctx, [0.35, 1, 0.75, 0.42, 0.22, 0.12]),
    };
    this.horn = this.buildGramophone(this.kit, master, gain, keep);
    this.sea = this.buildSea(this.kit, master, gain, keep);

    const now = ctx.currentTime;
    for (const key of Object.keys(this.due) as Timer[]) this.due[key] += now;
    this.applySea(now, true);
    this.trimLamp();
    if (this.musicOn) this.dropNeedle(now + 0.4);
    const heard = clock();
    for (const w of this.waiting) if (heard - w.at < 700) this.play(w.cue, w.options);
    this.waiting.length = 0;
    this.pump();
    if (!this.hidden) this.startPump();
    if (this.live && !this.record) {
      this.recordTimer = setTimeout(() => {
        this.recordTimer = null;
        this.prepareMusic().catch(() => undefined);
      }, this.musicOn ? 0 : 2500);
    }
  }

  /** The horn: a narrow, honking band with a bump, and a sound box that is always a little too full. */
  private buildGramophone(
    kit: Kit,
    master: AudioNode,
    gain: (value: number, into: AudioNode) => GainNode,
    keep: <T extends AudioNode>(node: T) => T,
  ): AudioNode {
    const { ctx } = kit;
    const filter = (type: BiquadFilterType, f: number, q: number, into: AudioNode, boost = 0): BiquadFilterNode => {
      const node = keep(ctx.createBiquadFilter());
      node.type = type;
      node.frequency.value = f;
      node.Q.value = q;
      node.gain.value = boost;
      node.connect(into);
      return node;
    };
    const mouth = gain(0.215, master);
    mouth.connect(gain(0.35, kit.room));
    const top = filter("lowpass", 3800, 0.54, filter("lowpass", 3800, 1.3, mouth));
    const bump = filter("peaking", 1080, 1.6, filter("peaking", 2250, 2.4, top, 4), 7);
    const bottom = filter("highpass", 250, 0.54, filter("highpass", 250, 1.3, bump));
    const box = keep(ctx.createWaveShaper());
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 512 - 1) * 1.1);
    box.curve = curve;
    box.connect(bottom);
    return box;
  }

  private buildSea(
    kit: Kit,
    master: AudioNode,
    gain: (value: number, into: AudioNode) => GainNode,
    keep: <T extends AudioNode>(node: T) => T,
  ): Sea {
    const { ctx } = kit;
    const now = ctx.currentTime;
    const ambience = gain(0, master);
    ambience.gain.setValueAtTime(0, now);
    ambience.gain.linearRampToValueAtTime(1, now + 3);

    const filter = (type: BiquadFilterType, f: number, q: number, into: AudioNode): BiquadFilterNode => {
      const node = keep(ctx.createBiquadFilter());
      node.type = type;
      node.frequency.value = f;
      node.Q.value = q;
      node.connect(into);
      return node;
    };
    const pan = (value: number, into: AudioNode): StereoPannerNode => {
      const node = keep(ctx.createStereoPanner());
      node.pan.value = value;
      node.connect(into);
      return node;
    };
    const loop = (buffer: AudioBuffer, rate: number, into: AudioNode): void => {
      const node = keep(ctx.createBufferSource());
      node.buffer = buffer;
      node.loop = true;
      node.playbackRate.value = rate;
      node.connect(into);
      node.start(now, Math.random() * buffer.duration * 0.98);
      this.loops.push(node);
    };
    const lfo = (f: number, depth: number, into: AudioParam): void => {
      const amount = keep(ctx.createGain());
      amount.gain.value = depth;
      amount.connect(into);
      const node = keep(ctx.createOscillator());
      node.frequency.value = f;
      node.connect(amount);
      node.start(now);
      this.loops.push(node);
    };
    const hum = (f: number, level: number, into: AudioNode): void => {
      const node = keep(ctx.createOscillator());
      node.frequency.value = f;
      node.connect(gain(level, into));
      node.start(now);
      this.loops.push(node);
    };

    // The deep: weight, and water that moves without going anywhere.
    const under = gain(1, ambience);
    const rumble = gain(1, under);
    loop(kit.brown, 0.62, filter("lowpass", 88, 0.6, gain(0.115, rumble)));
    hum(36.71, 0.007, rumble);
    hum(55.3, 0.004, rumble);
    const drift = [
      { rate: 0.47, f: 235, side: -0.75, a: 0.071, b: 0.043 },
      { rate: 0.41, f: 390, side: 0.75, a: 0.057, b: 0.031 },
    ];
    for (const d of drift) {
      const g = gain(0.1, pan(d.side, under));
      lfo(d.a, 0.05, g.gain);
      const band = filter("bandpass", d.f, 0.9, g);
      lfo(d.b, d.f * 0.38, band.frequency);
      loop(kit.pink, d.rate, band);
    }

    // The stove.
    const hearth = gain(1, ambience);
    const draught = gain(0.028, hearth);
    lfo(0.37, 0.009, draught.gain);
    loop(kit.brown, 1.1, filter("bandpass", 150, 0.6, draught));

    // Open air.
    const air = gain(0, gain(1.35, ambience));
    const airTone = filter("lowpass", 400, 0.4, air);
    const windGainA = gain(0.12, pan(-0.6, airTone));
    const windGainB = gain(0.09, pan(0.6, airTone));
    const windA = filter("bandpass", 380, 1, windGainA);
    const windB = filter("bandpass", 690, 1.3, windGainB);
    loop(kit.pink, 0.91, windA);
    loop(kit.pink, 1.07, windB);
    loop(kit.white, 0.97, filter("highpass", 3400, 0.4, gain(0.006, pan(0.35, airTone))));
    const swell = gain(0.075, airTone);
    lfo(0.083, 0.03, swell.gain);
    lfo(0.059, 0.02, swell.gain);
    loop(kit.pink, 0.55, filter("lowpass", 260, 0.5, swell));

    // The ride.
    const rush = gain(0, ambience);
    const gust = gain(1, gain(0.72, rush));
    const port = gain(0.62, pan(-0.7, gust));
    const starboard = gain(0.62, pan(0.7, gust));
    // turbulence, never the same on both sides
    lfo(0.71, 0.13, port.gain);
    lfo(1.83, 0.07, port.gain);
    lfo(0.93, 0.13, starboard.gain);
    lfo(1.51, 0.07, starboard.gain);
    const rushA = filter("bandpass", 260, 0.55, port);
    const rushB = filter("bandpass", 340, 0.55, starboard);
    loop(kit.pink, 0.83, rushA);
    loop(kit.pink, 0.96, rushB);
    loop(kit.brown, 1.3, filter("lowpass", 120, 0.6, gain(0.32, gust)));
    const spray = gain(0, gust);
    loop(kit.white, 1.02, filter("highpass", 2400, 0.4, spray));

    // Plates and railings that begin to shiver.
    const iron = gain(0, ambience);
    iron.connect(gain(0.35, kit.room));
    const shiver = keep(ctx.createGain());
    shiver.gain.value = 0.5;
    lfo(8.7, 0.32, shiver.gain);
    lfo(12.3, 0.2, shiver.gain);
    loop(kit.pink, 1.13, shiver);
    for (const [f, q, amount] of [
      [87, 14, 1.4],
      [141, 18, 1.2],
      [223, 22, 1],
      [359, 26, 0.75],
      [578, 30, 0.5],
    ] as const) {
      shiver.connect(filter("bandpass", f, q, gain(amount, iron)));
    }

    const rise = gain(0, ambience);
    rise.connect(gain(0.25, kit.abyss));
    const riseTone = filter("lowpass", 220, 0.7, rise);

    const dawn = gain(0, gain(0.145, ambience));
    dawn.connect(gain(0.052, kit.abyss));
    const dawnTone2 = filter("lowpass", 400, 0.5, dawn);
    const dawnTone = filter("lowpass", 400, 0.6, dawnTone2);

    const lamp = gain(0, ambience);
    lamp.connect(gain(0.25, kit.room));

    return {
      under,
      rumble,
      air,
      airTone,
      windA,
      windB,
      windGainA,
      windGainB,
      rush,
      rushA,
      rushB,
      spray,
      gust,
      iron,
      rise,
      riseTone,
      dawn,
      dawnTone,
      dawnTone2,
      hearth,
      lamp,
    };
  }

  // -- the sea ----------------------------------------------------------------------------------

  private applySea(now: number, force = false): void {
    const { state, applied, sea } = this;
    if (!sea) return;
    const moved =
      Math.abs(state.motion - applied.motion) > 0.003 ||
      Math.abs(state.above - applied.above) > 0.003 ||
      Math.abs(state.light - applied.light) > 0.003 ||
      // and always land exactly on the ends
      (state.motion !== applied.motion && (state.motion === 0 || state.motion === 1)) ||
      (state.above !== applied.above && (state.above === 0 || state.above === 1)) ||
      (state.light !== applied.light && (state.light === 0 || state.light === 1));
    if (!moved && !force) return;
    applied.motion = state.motion;
    applied.above = state.above;
    applied.light = state.light;
    this.appliedAt = now;

    const { motion, above, light } = state;
    const wet = Math.cos((above * Math.PI) / 2);
    const open = Math.sin((above * Math.PI) / 2);
    const to = (param: AudioParam, value: number, tau: number): void => {
      param.setTargetAtTime(value, now, tau);
    };
    to(sea.under.gain, wet * (1 - 0.3 * motion), 0.35);
    to(sea.rumble.gain, 1 + 1.6 * motion, 0.5);
    to(sea.air.gain, open, 0.4);
    to(sea.airTone.frequency, 420 * Math.pow(26, above), 0.3);
    to(sea.rush.gain, Math.pow(motion, 1.25) * (0.5 + 0.5 * wet), 0.25);
    to(sea.rushA.frequency, 230 * Math.pow(4.2, motion), 0.35);
    to(sea.rushB.frequency, 310 * Math.pow(4.4, motion), 0.35);
    to(sea.spray.gain, 0.12 * motion * motion, 0.3);
    to(sea.iron.gain, Math.pow(motion, 1.6), 0.3);
    to(sea.rise.gain, 0.2 * Math.pow(motion, 0.9) * (0.25 + 0.75 * wet), 0.6);
    to(sea.riseTone.frequency, 170 + 760 * motion, 0.5);
    to(sea.dawn.gain, this.dawnLevel(now), light <= 0 ? 1.1 : 0.8);
    const tone = 300 * Math.pow(9, light);
    to(sea.dawnTone.frequency, tone, 0.9);
    to(sea.dawnTone2.frequency, tone * 1.35, 0.9);
    if (this.dawn) this.voiceDawn(now);
  }

  private planAmbience(now: number, until: number, kit: Kit, sea: Sea): void {
    const { motion, above } = this.state;
    const deep = above < 0.4 && motion < 0.35;
    const surface = above > 0.6;

    /** Runs the event if its time has come, and draws the time of the next one. */
    const event = (key: Timer, allowed: boolean, lo: number, hi: number, run: (t: number) => void): void => {
      if (this.due[key] > until) return;
      const t = Math.max(now + 0.02, this.due[key]);
      this.due[key] = t + rand(lo, hi);
      if (allowed && this.voices.filter((v) => v.ambient).length < MAX_AMBIENT) run(t);
    };
    const place = (t: number, route: Route, make: (s: Shot) => void): void => {
      const shot = new Shot(kit, t, route);
      make(shot);
      this.voices.push({ shot: shot, ambient: true });
    };

    event("creak", above < 0.6 || motion > 0.2, 11, 34, (t) =>
      place(t, { bus: sea.under, gain: rand(0.03, 0.075), pan: rand(-0.8, 0.8), dry: 0.4, abyss: 1.4 }, (s) => {
        const tune = rand(0.6, 1.1);
        const up = Math.random() < 0.5;
        const far = s.filter("lowpass", 900, 0.5);
        stickSlip(s, t, rand(1.1, 2.6), up ? 14 : 52, up ? 55 : 17, [210 * tune, 430 * tune, 820 * tune], 1, 9, far);
      }),
    );
    event("iron", deep, 17, 55, (t) =>
      place(t, { bus: sea.under, gain: rand(0.018, 0.05), pan: rand(-0.7, 0.7), dry: 0.35, abyss: 1.6 }, (s) => {
        const tune = rand(0.75, 1.5);
        ironKnock(s, t, 1, tune);
        if (Math.random() < 0.5) ironKnock(s, t + rand(0.25, 0.9), 0.5, tune * rand(0.9, 1.1));
      }),
    );
    // the engine may show a whale and let her sing: then the others are quiet for a while
    const alone = now - (this.lastPlayed.get("whale") ?? -Infinity) > 25;
    event("whale", deep && alone, 48, 130, (t) =>
      place(t, { bus: sea.under, gain: rand(0.032, 0.058), pan: rand(-0.7, 0.7), dry: 0.12, abyss: 1.4 }, (s) => {
        whaleSong(s, t, pick(SONGS), 1);
      }),
    );
    event("bubbles", above < 0.5, motion > 0.2 ? 1.2 : 14, motion > 0.2 ? 3.5 : 42, (t) =>
      place(t, { bus: sea.under, gain: motion > 0.2 ? 0.06 : 0.04, pan: rand(-0.8, 0.8), abyss: 0.5 }, (s) => {
        bubbles(s, t, 5 + Math.floor(Math.random() * 8), rand(0.7, 1.9), 280, 1050, 0.5);
      }),
    );
    event("strain", motion > 0.3, 1.6, 4.5, (t) =>
      place(t, { bus: sea.rush, gain: rand(0.1, 0.24) * motion, pan: rand(-0.6, 0.6), dry: 0.7, room: 0.3, abyss: 0.6 }, (s) => {
        const tune = rand(0.7, 1.2);
        if (Math.random() < 0.4) ironKnock(s, t, 0.8, tune * 1.2);
        else stickSlip(s, t, rand(0.7, 1.8), 24, 78, [260 * tune, 540 * tune, 1010 * tune], 0.8);
      }),
    );
    event("embers", true, 0.5, 3.4, (t) =>
      place(t, { bus: sea.hearth, gain: 0.03 + 0.07 * Math.random() ** 2, pan: -0.35, room: 0.5 }, (s) => {
        const seconds = rand(0.25, 1.6);
        const env = s.gain(0);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(1, t + 0.02);
        env.gain.setValueAtTime(1, t + seconds - 0.03);
        env.gain.linearRampToValueAtTime(0, t + seconds);
        s.sample(kit.embers, t, env, Math.random() * 5.9, seconds, rand(0.75, 1.25));
      }),
    );
    event("wave", above > 0.35, 2.6, 6.5, (t) =>
      place(t, { bus: sea.airTone, gain: rand(0.08, 0.17), pan: rand(-0.7, 0.7), room: 0.1 }, (s) => waveSlap(s, t, 1)),
    );
    event("gull", surface && motion < 0.3, 9, 28, (t) =>
      place(t, { bus: sea.airTone, gain: rand(0.014, 0.034), pan: rand(-0.85, 0.85), room: 0.5, abyss: 0.12 }, (s) => gullCry(s, t, 1)),
    );
    if (this.due.wind <= now) {
      this.due.wind = now + rand(1.8, 4.2);
      const blow = rand(0.45, 1.2);
      sea.windA.frequency.setTargetAtTime(mix(280, 560, blow - 0.3), now, 1.4);
      sea.windB.frequency.setTargetAtTime(mix(520, 1050, blow - 0.3), now, 1.1);
      sea.windGainA.gain.setTargetAtTime(0.115 * blow, now, 1.3);
      sea.windGainB.gain.setTargetAtTime(0.085 * rand(0.4, 1.2), now, 1.5);
      sea.gust.gain.setTargetAtTime(rand(0.78, 1.12), now, 0.9);
    }
  }

  // -- the great lens ---------------------------------------------------------------------------

  private trimLamp(): void {
    if (!this.ctx || !this.sea) return;
    this.sea.lamp.gain.setTargetAtTime(this.lampOn ? 1 : 0, this.ctx.currentTime, this.lampOn ? 0.5 : 0.12);
  }

  private planLamp(now: number, kit: Kit, sea: Sea): void {
    if (!this.lampOn) {
      if (this.lampRig && this.lampRig.end === Infinity) this.lampRig.end = now + 1.2;
      if (this.lampRig && this.lampRig.end <= now) {
        this.lampRig.dispose();
        this.lampRig = null;
      }
      return;
    }
    if (this.lampRig && this.lampRig.end !== Infinity) {
      this.lampRig.dispose();
      this.lampRig = null;
    }
    if (!this.lampRig) {
      const s = new Shot(kit, now, { bus: sea.lamp });
      for (const [f, amount] of [
        [50, 0.012],
        [100.1, 0.0085],
        [149.9, 0.0035],
        [200.3, 0.003],
        [300.2, 0.0012],
      ] as const) {
        s.osc("sine", f, now, Infinity, s.gain(amount));
      }
      // pairs a fraction of a hertz apart: light turning in cut glass
      for (const [f, beat, amount, side] of [
        [2349.3, 0.23, 0.00075, -0.6],
        [2960, 0.31, 0.0005, 0.5],
        [3520, 0.17, 0.00045, 0.7],
        [4698.6, 0.41, 0.0003, -0.3],
      ] as const) {
        const spot = s.gain(amount, s.pan(side));
        s.osc("sine", f, now, Infinity, spot);
        s.osc("sine", f + beat, now, Infinity, spot);
      }
      this.lampRig = s;
      this.due.clock = now + 0.6;
    }
    // the clockwork, one beat every 0.92 s, a little uneven like every old escapement
    if (this.due.clock < now - 1) this.due.clock = now + 0.05;
    while (this.due.clock < now + AHEAD) {
      const t = Math.max(now + 0.01, this.due.clock);
      const s = new Shot(kit, t, { bus: sea.lamp, gain: this.tock ? 0.028 : 0.034, pan: 0.15 });
      s.sample(this.tock ? kit.tock : kit.tick, t, s.out);
      this.voices.push({ shot: s, ambient: true });
      this.tock = !this.tock;
      this.due.clock = t + 0.92 + (this.tock ? 0.012 : -0.012) + rand(-0.003, 0.003);
    }
  }

  // -- the ride: an endlessly rising (or sinking) glissando ---------------------------------------

  private planRise(now: number, kit: Kit, sea: Sea): void {
    if (this.state.motion > 0.02) {
      this.riseIdle = now;
      if (this.riseDirection === 0) {
        this.riseDirection = this.state.above < 0.5 ? 1 : -1;
        for (let i = 0; i < RISE_VOICES; i++) this.riseVoice(now + 0.02, (i + 0.5) / RISE_VOICES, kit, sea);
        this.riseDue = now + (RISE_LIFE / RISE_VOICES) * 0.5;
      }
      if (this.riseDue <= now + AHEAD) {
        this.riseVoice(Math.max(now + 0.02, this.riseDue), this.riseDirection > 0 ? 0 : 1, kit, sea);
        this.riseDue += RISE_LIFE / RISE_VOICES;
      }
    } else if (this.riseDirection !== 0 && now - this.riseIdle > 4) {
      this.riseDirection = 0;
      for (const s of this.riseShots) s.dispose();
      this.riseShots.length = 0;
    }
    for (let i = this.riseShots.length - 1; i >= 0; i--) {
      const s = this.riseShots[i] as Shot;
      if (s.end + 0.1 < now) {
        s.dispose();
        this.riseShots.splice(i, 1);
      }
    }
  }

  /** One of four voices an octave apart. Each is loudest in the middle of its climb. */
  private riseVoice(t: number, from: number, kit: Kit, sea: Sea): void {
    const goal = this.riseDirection > 0 ? 1 : 0;
    const seconds = Math.abs(goal - from) * RISE_LIFE;
    if (seconds < 0.5) return;
    const pitch = (p: number): number => RISE_LOW * Math.pow(2, p * RISE_OCTAVES);
    const s = new Shot(kit, t, { bus: sea.riseTone });
    const env = s.gain(0);
    s.curve(
      env.gain,
      t,
      seconds,
      (x) => {
        const p = mix(from, goal, x);
        return 0.42 * Math.exp(-(((p - 0.4) / 0.24) ** 2)) * Math.min(1, x * seconds * 2, (1 - x) * seconds * 2);
      },
      64,
    );
    for (const detune of [-7, 6]) {
      const osc = s.osc("sawtooth", pitch(from), t, t + seconds, env);
      osc.detune.value = detune;
      osc.frequency.setValueAtTime(pitch(from), t);
      osc.frequency.exponentialRampToValueAtTime(pitch(goal), t + seconds);
    }
    this.riseShots.push(s);
  }

  // -- the sunrise ------------------------------------------------------------------------------

  private planDawn(now: number, kit: Kit, sea: Sea): void {
    const { light } = this.state;
    if (light > 0.004 && !this.dawn) {
      const s = new Shot(kit, now, { bus: sea.dawnTone });
      const breeze = s.gain(3.2, null);
      s.osc("sine", 4.7, now, Infinity, breeze);
      const tide = s.gain(4.5, null);
      s.osc("sine", 0.13, now, Infinity, tide);
      const notes = DAWN.map(([name, weight, enters]) => {
        const f = hz(name);
        const gain = s.gain(0);
        // a pair of saws, one in each ear, never quite in tune with each other
        for (const [side, detune] of [
          [-0.8, rand(-9, -5)],
          [0.8, rand(4, 8)],
        ] as const) {
          const osc = s.osc("sawtooth", f, now, Infinity, s.pan(f < 130 ? side * 0.3 : side, gain));
          osc.detune.value = detune;
          (side < 0 ? tide : breeze).connect(osc.detune);
        }
        return { gain, weight, enters, breath: rand(0.8, 1) };
      });
      this.dawn = { shot: s, notes, darkSince: Infinity, fullSince: Infinity };
      this.due.breath = now + 2;
      this.voiceDawn(now);
    }
    const { dawn } = this;
    if (!dawn) return;
    if (light <= 0.004) {
      dawn.darkSince = Math.min(dawn.darkSince, now);
      if (now - dawn.darkSince > 9) {
        dawn.shot.dispose();
        this.dawn = null;
        this.due.horn = Infinity;
      }
      return;
    }
    dawn.darkSince = Infinity;
    dawn.fullSince = light > 0.9 ? Math.min(dawn.fullSince, now) : Infinity;
    if (this.due.breath <= now) {
      // bows change one at a time, so that the chord is never still
      this.due.breath = now + rand(0.7, 1.6);
      const note = pick(dawn.notes);
      note.breath = rand(0.55, 1.15);
      note.gain.gain.setTargetAtTime(this.dawnWeight(note), now, 1.6);
      sea.dawn.gain.setTargetAtTime(this.dawnLevel(now), now, 1.4);
    }
    if (light < 0.35) this.due.horn = Infinity;
    else if (light > 0.45 && this.due.horn === Infinity) {
      this.due.horn = now + 1.5;
      this.hornCall = 0;
    }
    if (this.due.horn <= now + AHEAD) {
      const call = HORN_CALLS[this.hornCall % HORN_CALLS.length] as (typeof HORN_CALLS)[number];
      if (!this.musicOn && light > 0.45) this.playHorn(Math.max(now + 0.02, this.due.horn), call, kit, sea);
      this.hornCall += 1;
      this.due.horn = now + 14.5 + (this.hornCall % HORN_CALLS.length === 0 ? rand(22, 40) : rand(1, 3));
    }
  }

  /** Swells with the light; once the sun is up it slowly steps back and only comes and goes like a tide. */
  private dawnLevel(now: number): number {
    const { light, above } = this.state;
    if (light <= 0) return 0;
    const since = now - (this.dawn?.fullSince ?? Infinity);
    const settled = since > 0 ? mix(1, 0.5, smooth((since - 18) / 60)) * (1 + 0.2 * Math.sin((TAU * since) / 43)) : 1;
    return Math.pow(light, 1.35) * (0.4 + 0.6 * above) * settled * (this.musicOn ? 0.4 : 1);
  }

  private dawnWeight(note: { weight: number; enters: number; breath: number }): number {
    return note.weight * note.breath * smooth((this.state.light - note.enters) / 0.28 + (note.enters === 0 ? 0.3 : 0));
  }

  private voiceDawn(now: number): void {
    if (!this.dawn) return;
    for (const note of this.dawn.notes) note.gain.gain.setTargetAtTime(this.dawnWeight(note), now, 1);
  }

  private playHorn(t: number, call: readonly (readonly [string, number, number])[], kit: Kit, sea: Sea): void {
    const shot = new Shot(kit, t, { bus: sea.dawn, gain: 0.95, pan: -0.15 });
    for (const [name, at, seconds] of call) {
      const start = t + at;
      const env = shot.gain(0);
      const rise = Math.min(0.7, seconds * 0.35);
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(0.75, start + rise * 0.6);
      env.gain.linearRampToValueAtTime(1, start + Math.max(rise, seconds * 0.55));
      env.gain.linearRampToValueAtTime(0.6, start + seconds);
      env.gain.linearRampToValueAtTime(0, start + seconds + 0.55);
      const bell = shot.filter("lowpass", 480, 0.7, env);
      bell.frequency.setValueAtTime(420, start);
      bell.frequency.linearRampToValueAtTime(1150, start + Math.max(rise, seconds * 0.5));
      bell.frequency.linearRampToValueAtTime(560, start + seconds + 0.5);
      const f = hz(name);
      for (const detune of [-3, 4]) {
        const osc = shot.osc(kit.brass, f, start, start + seconds + 0.56, bell);
        osc.detune.value = detune;
      }
    }
    this.voices.push({ shot: shot, ambient: false });
  }

  // -- the gramophone ---------------------------------------------------------------------------

  private dropNeedle(t: number): void {
    const { kit, horn } = this;
    if (!kit || !horn) return;
    if (this.deck) this.retireDeck(this.deck, t, 0.3);
    this.deckDue = Infinity;
    const s = new Shot(kit, t, { bus: horn });
    const level = s.gain(1);
    const contact = t + 0.38;
    // the brake comes off, then steel meets shellac
    s.burst(t, { f: 1300, q: 1, peak: 0.24, tau: 0.008 });
    s.burst(contact, { buffer: kit.pink, type: "lowpass", f: 1900, peak: 0.9, attack: 0.003, tau: 0.03 });
    s.tone(contact, { f: 330, to: 270, glide: 0.08, peak: 0.42, attack: 0.002, tau: 0.035 });
    s.burst(contact + 0.09, { f: 1500, q: 0.8, peak: 0.32, attack: 0.01, tau: 0.05 });
    const surface = s.gain(0, level);
    surface.gain.setValueAtTime(0, contact);
    surface.gain.linearRampToValueAtTime(0.3, contact + 0.06);
    const groove = s.noise(kit.groove, contact, Infinity, surface);
    // off-centre by a hair: the pitch leans once per turn, and drifts with the spring
    const wow = s.gain(0.0022, groove.playbackRate);
    s.osc("sine", 1 / REVOLUTION, contact, Infinity, wow);
    const drift = s.gain(0.6, wow);
    s.osc("sine", 0.21, contact, Infinity, drift);
    this.deck = { shot: s, level, wow, groove, musicAt: contact + 1.9, endsAt: Infinity };
  }

  private planMusic(now: number): void {
    const { deck, record, kit } = this;
    if (deck && !deck.disc && record && kit && deck.musicAt <= now + AHEAD) {
      const at = Math.max(now + 0.05, deck.musicAt);
      const disc = deck.shot.sample(record, at, deck.level);
      deck.wow.connect(disc.playbackRate);
      deck.shot.end = Infinity;
      deck.disc = disc;
      deck.musicAt = at;
      deck.endsAt = at + record.duration;
    }
    if (deck && now >= deck.endsAt + 2.2) {
      // the run-out groove, the arm goes back, and after a pause somebody plays it again
      this.retireDeck(deck, now, 0.5);
      this.deck = null;
      this.deckDue = now + 3.4;
    }
    if (this.musicOn && !this.deck && this.deckDue <= now) this.dropNeedle(now + 0.02);
  }

  private retireDeck(deck: Deck, t: number, seconds: number): void {
    deck.shot.end = Infinity;
    deck.shot.release(t, seconds);
    this.voices.push({ shot: deck.shot, ambient: false });
  }

  /** Somebody puts a finger on the brake: the record groans down to a standstill. */
  private stopPlatter(t: number): void {
    const { deck } = this;
    this.deck = null;
    this.deckDue = Infinity;
    if (!deck) return;
    const seconds = 2.3;
    for (const source of [deck.disc, deck.groove]) {
      if (!source) continue;
      if (source === deck.disc && deck.musicAt > t) {
        source.stop();
        continue;
      }
      source.playbackRate.cancelScheduledValues(t);
      source.playbackRate.setValueAtTime(1, t);
      source.playbackRate.linearRampToValueAtTime(0.05, t + seconds);
    }
    deck.wow.gain.setTargetAtTime(0, t, 0.3);
    deck.level.gain.setValueAtTime(1, t);
    deck.level.gain.linearRampToValueAtTime(0.8, t + seconds * 0.6);
    deck.level.gain.linearRampToValueAtTime(0, t + seconds);
    deck.shot.end = t + seconds + 0.1;
    this.voices.push({ shot: deck.shot, ambient: false });
  }

  // -- housekeeping -----------------------------------------------------------------------------

  private sweep(now: number): void {
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const { shot } = this.voices[i] as Voice;
      if (shot.end + 0.1 < now) {
        shot.dispose();
        this.voices.splice(i, 1);
      }
    }
  }

  /** Keeps the number of simultaneous cues bounded: the oldest one makes room for the newest. */
  private makeRoom(now: number): void {
    this.sweep(now);
    if (this.voices.length < MAX_VOICES) return;
    const sounding = this.voices.filter((v) => v.shot.end > now + 0.12);
    const oldest = sounding.find((v) => v.ambient) ?? sounding[0];
    if (sounding.length >= MAX_VOICES) oldest?.shot.release(now, 0.12);
  }
}
