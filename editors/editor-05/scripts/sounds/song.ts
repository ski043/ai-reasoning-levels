import { LoudnessMeter } from '../../shared/audio/analysis.ts';
import { dbToGain, Limiter, RATE, stereo, type Stereo } from '../../shared/audio/dsp.ts';
import type { Drum } from './drums.ts';
import type { Hit, Note } from './score.ts';
import { chorus, compress, crackle, drive, duck, echo, filter, reverb, sweep, widen, wow } from './space.ts';
import { clamp, Dice, hz, type Voice } from './synth.ts';

/** Puts instruments together to a finished piece of music. */

export interface BusOptions {
  /** How loud it is in the mix, in LUFS. The mixer measures the track and sets its gain. */
  level: number;
  pan?: number;
  width?: number;
  /** How much of it goes into the room and into the echo, in decibels. */
  room?: number;
  echo?: number;
  low?: number;
  high?: number;
  eq?: readonly (readonly ['peak' | 'lowshelf' | 'highshelf', freq: number, gain: number, q?: number])[];
  drive?: number;
  chorus?: number;
  squash?: number;
  /** How far the kick pushes it down, 0 to 1. */
  duck?: number;
  wow?: number;
  /** Filter that moves over the song: beats and frequencies. */
  sweep?: readonly (readonly [beat: number, freq: number])[];
  /** Volume over the song: beats and decibels. */
  ride?: readonly (readonly [beat: number, db: number])[];
}

export interface SongOptions {
  bpm: number;
  /** Length in beats, without the last sound fading. */
  beats: number;
  /** 0.5 is straight, 0.66 are triplets. */
  swing?: number;
  /** The notes that swing: 0.25 for sixteenths, 0.5 for eighths. */
  grid?: number;
  seed?: number;
  tail?: number;
  room?: { seconds: number; size?: number; damp?: number; before?: number };
  echo?: { beats: number; again: number; bright?: number };
}

export const loudness = (b: Stereo): number => {
  const meter = new LoudnessMeter();
  meter.add(b.l, b.r, b.l.length);
  return meter.lufs ?? -90;
};

const scale = (b: Stereo, gain: number): void => { for (const x of [b.l, b.r]) for (let i = 0; i < x.length; i++) x[i] *= gain; };
const add = (to: Stereo, from: Stereo, gl: number, gr = gl): void => {
  for (let i = 0; i < to.l.length; i++) { to.l[i] += from.l[i] * gl; to.r[i] += from.r[i] * gr; }
};

export class Bus {
  readonly buffer: Stereo;
  readonly o: BusOptions;
  private song: Song;

  constructor(song: Song, o: BusOptions) {
    this.song = song;
    this.o = o;
    this.buffer = stereo(song.frames);
  }

  play(voice: Voice, notes: readonly Note[], o: { vel?: number; loose?: number; strum?: number; gate?: number; up?: number } = {}): this {
    const { song } = this;
    const { vel = 1, loose = 5, strum = 0, gate = 1, up = 0 } = o;
    const order = new Map<number, number>();
    for (const n of [...notes].sort((a, b) => a.t - b.t || a.n - b.n)) {
      // Notes of a strummed chord follow each other.
      const place = order.get(n.t) ?? 0;
      order.set(n.t, place + 1);
      const start = song.seconds(n.t) + (song.dice.both() * loose + place * strum) / 1000;
      const seconds = song.seconds(n.t + n.d) - song.seconds(n.t);
      const at = Math.max(0, Math.round(start * RATE));
      if (at >= song.frames) continue;
      voice(this.buffer, at, hz(n.n + up), seconds * gate, clamp(n.v * vel * (1 + song.dice.both() * 0.07), 0.03, 1), song.dice);
    }
    return this;
  }

  drum(drum: Drum, pattern: readonly Hit[], o: { vel?: number; loose?: number; pan?: number; late?: number; kick?: boolean } = {}): this {
    const { song, buffer } = this;
    const variants = Array.from({ length: 4 }, () => drum(song.dice));
    const pan = o.pan ?? 0;
    const gl = Math.min(1, 1 - pan);
    const gr = Math.min(1, 1 + pan);
    let last = -1;
    for (const [t, v] of pattern) {
      let pick = Math.floor(song.dice.next() * 4);
      if (pick === last) pick = (pick + 1) % 4;
      last = pick;
      const b = variants[pick];
      const at = Math.max(0, Math.round((song.seconds(t) + (song.dice.both() * (o.loose ?? 2) + (o.late ?? 0)) / 1000) * RATE));
      if (o.kick) song.kicks.push(at);
      const g = v * (o.vel ?? 1) * (1 + song.dice.both() * 0.06);
      const n = Math.min(b.l.length, song.frames - at);
      for (let i = 0; i < n; i++) { buffer.l[at + i] += b.l[i] * g * gl; buffer.r[at + i] += b.r[i] * g * gr; }
    }
    return this;
  }

  /** Anything that is not notes: noise that rises, a hit, a record. */
  sound(b: Stereo, beat: number, gain = 1): this {
    const at = Math.round(this.song.seconds(beat) * RATE);
    const from = Math.max(0, -at);
    const n = Math.min(b.l.length, this.song.frames - at);
    for (let i = from; i < n; i++) { this.buffer.l[at + i] += b.l[i] * gain; this.buffer.r[at + i] += b.r[i] * gain; }
    return this;
  }
}

export class Song {
  readonly o: SongOptions;
  readonly dice: Dice;
  readonly frames: number;
  readonly kicks: number[] = [];
  readonly buses: Bus[] = [];

  constructor(o: SongOptions) {
    this.o = o;
    this.dice = new Dice(o.seed ?? 1);
    this.frames = Math.round((this.seconds(o.beats) + (o.tail ?? 4)) * RATE);
  }

  /** When a beat is, with swing. */
  seconds(beat: number): number {
    const { bpm, swing = 0.5, grid = 0.25 } = this.o;
    const pair = grid * 2;
    const k = Math.floor(beat / pair + 1e-9);
    const x = Math.max(0, beat / pair - k);
    return ((k + (x < 0.5 ? x * 2 * swing : swing + (x - 0.5) * 2 * (1 - swing))) * pair * 60) / bpm;
  }

  bus(o: BusOptions): Bus {
    const bus = new Bus(this, o);
    this.buses.push(bus);
    return bus;
  }

  /** Noise of a record or tape under everything. */
  dust(level: number): void {
    const bus = this.bus({ level });
    bus.sound(crackle(this.frames, this.dice), 0);
  }

  private ride(b: Stereo, points: readonly (readonly [number, number])[]): void {
    const at = points.map(([beat, db]) => [this.seconds(beat) * RATE, dbToGain(db)] as const);
    let k = 0;
    for (let i = 0; i < b.l.length; i++) {
      while (k + 1 < at.length && at[k + 1][0] <= i) k++;
      const [from, to] = [at[k], at[Math.min(k + 1, at.length - 1)]];
      const g = i <= from[0] || to[0] <= from[0] ? from[1] : from[1] * (to[1] / from[1]) ** ((i - from[0]) / (to[0] - from[0]));
      b.l[i] *= g;
      b.r[i] *= g;
    }
  }

  mix(): Stereo {
    const { frames, o } = this;
    const master = stereo(frames);
    const room = stereo(frames);
    const far = stereo(frames);
    for (const { buffer: b, o: p } of this.buses) {
      if (p.drive) {
        // Drive depends on how loud it is, so the track is brought to a known level first.
        scale(b, dbToGain(-16 - loudness(b)));
        drive(b, p.drive);
      }
      if (p.low) { filter(b, 'highpass', p.low); filter(b, 'highpass', p.low); }
      if (p.high) { filter(b, 'lowpass', p.high); filter(b, 'lowpass', p.high); }
      for (const [kind, freq, gain, q] of p.eq ?? []) filter(b, kind, freq, q ?? 0.8, gain);
      if (p.sweep) sweep(b, p.sweep.map(([beat, f]) => [this.seconds(beat), f]));
      if (p.chorus) chorus(b, p.chorus);
      if (p.wow) wow(b, p.wow, this.dice);
      if (p.squash) { scale(b, dbToGain(-16 - loudness(b))); compress(b, { over: 0.12, ratio: 1 + 3 * p.squash, attack: 0.012 }); }
      if (p.duck) duck(b, this.kicks, p.duck, Math.min(0.42, 55 / o.bpm));
      if (p.width !== undefined) widen(b, p.width);
      const gain = dbToGain(p.level - loudness(b));
      if (p.ride) this.ride(b, p.ride);
      const pan = p.pan ?? 0;
      const [gl, gr] = [gain * Math.min(1, 1 - pan), gain * Math.min(1, 1 + pan)];
      add(master, b, gl, gr);
      if (p.room !== undefined) add(room, b, gl * dbToGain(p.room), gr * dbToGain(p.room));
      if (p.echo !== undefined) add(far, b, gl * dbToGain(p.echo), gr * dbToGain(p.echo));
    }
    if (loudness(far) > -80 && o.echo) {
      const wet = echo(far, { seconds: (o.echo.beats * 60) / o.bpm, again: o.echo.again, bright: o.echo.bright });
      add(master, wet, 1);
      add(room, wet, 0.35);
    }
    const dry = loudness(room);
    if (dry > -80) {
      const wet = reverb(room, o.room ?? { seconds: 1.6 });
      // The room is as loud as what goes into it, so the decibels above mean what they say.
      add(master, wet, dbToGain(dry - loudness(wet)));
    }
    return master;
  }
}

export interface Finish {
  /** Loudness of the finished piece in LUFS. */
  loud?: number;
  /** Ends with a fade of this many seconds. */
  fade?: number;
  glue?: number;
  tilt?: number;
}

/** Brings a mix to its final loudness, without a peak above full scale, and cuts the silence behind it. */
export function finish(b: Stereo, o: Finish = {}): Stereo {
  const loud = o.loud ?? -15;
  filter(b, 'highpass', 28);
  if (o.tilt) { filter(b, 'lowshelf', 200, 0.6, -o.tilt); filter(b, 'highshelf', 3500, 0.6, o.tilt); }
  scale(b, dbToGain(-18 - loudness(b)));
  if (o.glue) compress(b, { over: 0.16, ratio: 1 + o.glue, attack: 0.02, release: 0.2 });
  const n = b.l.length;
  let level = loudness(b);
  let done = b;
  for (let pass = 0; pass < 3; pass++) {
    done = { l: b.l.slice(), r: b.r.slice() };
    scale(done, dbToGain(loud - level));
    for (const x of [done.l, done.r]) for (let i = 0; i < n; i++) if (Math.abs(x[i]) > 0.7) x[i] = Math.sign(x[i]) * (0.7 + 0.35 * Math.tanh((Math.abs(x[i]) - 0.7) / 0.35));
    const limiter = new Limiter();
    const padded: Stereo = { l: new Float32Array(n + Limiter.LATENCY), r: new Float32Array(n + Limiter.LATENCY) };
    padded.l.set(done.l);
    padded.r.set(done.r);
    limiter.process(padded, padded.l.length);
    done = { l: padded.l.slice(Limiter.LATENCY), r: padded.r.slice(Limiter.LATENCY) };
    // The limiter takes some loudness away, which the next pass makes up for.
    const got = loudness(done);
    if (Math.abs(got - loud) < 0.3) break;
    level -= loud - got;
  }
  // Encoders make peaks a little higher.
  scale(done, 0.86);
  let end = n;
  while (end > RATE && Math.abs(done.l[end - 1]) < 0.0006 && Math.abs(done.r[end - 1]) < 0.0006) end--;
  end = Math.min(n, end + Math.round(0.05 * RATE));
  const out: Stereo = { l: done.l.slice(0, end), r: done.r.slice(0, end) };
  const fade = Math.round((o.fade ?? 0.4) * RATE);
  for (let i = 0; i < Math.min(fade, end); i++) { const g = (i / fade) ** 1.5; out.l[end - 1 - i] *= g; out.r[end - 1 - i] *= g; }
  return out;
}
