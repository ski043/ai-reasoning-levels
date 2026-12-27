// The three pieces, wired to the desk: the gramophone record, the midnight
// anthem and the music of the red button.

import type { Band } from './instruments';
import { warmCurve } from './dsp';
import { filter, gain, hrtfPanner, place, stereoPan, type Mixer, type Vec3 } from './graph';
import { sequence, type Scheduler } from './scheduler';
import { gramophoneScore, type BandEvent, type BandPart, type BandScore } from './score-gramophone';
import { anthemScore, type AnthemEvent, type AnthemPart } from './score-anthem';
import { WONDER_SECONDS, wonderScore, type WonderEvent } from './score-wonder';

interface Stage {
  band: Band;
  mixer: Mixer;
  sched: Scheduler;
}

// ---------------------------------------------------------------- gramophone

const LEVEL: Record<BandPart, number> = {
  piano: 0.33, bass: 0.5, clar: 0.95, tpt: 0.92, vibe: 0.38, sweep: 0.33, tap: 0.36, ride: 0.18, kick: 0.42,
};

const WOW_DELAY = 0.008;

interface Deck {
  input: GainNode;
  vibes: GainNode;
  crackle: AudioBufferSourceNode;
  delay: DelayNode;
  out: GainNode;
  nodes: AudioNode[];
  oscillators: OscillatorNode[];
  cancel: () => void;
}

/** The record player: a horn, a warped disc and twelve grooves of crackle. */
export class Gramophone {
  private score: BandScore | null = null;
  private deck: Deck | null = null;
  private readonly duckState: GainNode;
  private readonly duckBrief: GainNode;
  private readonly panner: PannerNode;
  private target = 1;

  constructor(private s: Stage) {
    const { ctx } = s.band;
    this.panner = hrtfPanner(ctx, 2.6, 0.75, s.mixer.indoorMusic);
    this.duckBrief = gain(ctx, 1, this.panner);
    this.duckState = gain(ctx, 1, this.duckBrief);
    // a little of the horn fills the room from everywhere
    const bleed = gain(ctx, 0.26, s.mixer.room);
    this.duckBrief.connect(bleed);
  }

  get playing(): boolean {
    return this.deck !== null;
  }

  setPosition(v: Vec3): void {
    place(this.panner, v);
  }

  /** Long-term level: faded away for the anthem, hushed under the surprise. */
  setLevel(level: number, seconds: number): void {
    if (level === this.target) return;
    this.target = level;
    const g = this.duckState.gain;
    const now = this.s.band.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(level, now, seconds / 3);
  }

  /** A short dip so a bell or a count can be heard. */
  dip(depth: number, seconds: number): void {
    const g = this.duckBrief.gain;
    const now = this.s.band.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(depth, now, 0.08);
    g.setTargetAtTime(1, now + seconds, 0.7);
  }

  start(): void {
    if (this.deck) return;
    const { band, sched } = this.s;
    const { ctx, bank } = band;
    const now = ctx.currentTime;
    this.score ??= gramophoneScore();

    // input -> horn band-pass -> slight saturation -> wow and flutter -> out
    const out = gain(ctx, 0.47, this.duckState);
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = WOW_DELAY;
    delay.connect(out);
    const low = filter(ctx, 'lowpass', 4700, 0.55, delay);
    const bite = filter(ctx, 'peaking', 2500, 1.4, low, 2.5);
    const horn = filter(ctx, 'peaking', 1050, 0.9, bite, 3.5);
    const high = filter(ctx, 'highpass', 125, 0.65, horn);
    const shaper = ctx.createWaveShaper();
    shaper.curve = warmCurve(1.25);
    shaper.connect(high);
    const input = gain(ctx, 0.8, shaper);

    const oscillators: OscillatorNode[] = [];
    const lfo = (hz: number, depth: number, to: AudioParam) => {
      const o = ctx.createOscillator();
      o.frequency.value = hz;
      const g = gain(ctx, depth);
      o.connect(g);
      g.connect(to);
      o.start();
      oscillators.push(o);
    };
    lfo(0.77, 0.00085, delay.delayTime); // the record's own wobble
    lfo(6.4, 0.000028, delay.delayTime);
    const vibes = gain(ctx, 0.86, input);
    lfo(5.1, 0.14, vibes.gain);

    const crackle = ctx.createBufferSource();
    crackle.buffer = bank.get('vinyl');
    crackle.loop = true;
    const crackleGain = gain(ctx, 0.2, delay);
    crackle.connect(crackleGain);
    crackle.start(now);
    band.play(bank.get('needleDrop'), now, 0.4, delay);

    const deck: Deck = {
      input, vibes, crackle, delay, out, oscillators,
      nodes: [out, delay, low, bite, horn, high, shaper, input, vibes, crackleGain],
      cancel: () => {},
    };
    const score = this.score;
    deck.cancel = sched.add(sequence(score.events, now + 1.15, (e, when) => this.play(deck, e, when), {
      from: score.loopFrom,
      length: score.loopSeconds,
    }));
    this.deck = deck;
  }

  /** The needle comes up and the disc winds down. */
  stop(): void {
    const deck = this.deck;
    if (!deck) return;
    this.deck = null;
    deck.cancel();
    const { band } = this.s;
    const now = band.ctx.currentTime;
    const d = deck.delay.delayTime;
    d.setValueAtTime(WOW_DELAY, now);
    d.linearRampToValueAtTime(WOW_DELAY + 0.17, now + 0.65);
    deck.out.gain.setTargetAtTime(0, now + 0.12, 0.17);
    band.play(band.bank.get('needleLift'), now, 0.32, this.duckState);
    deck.crackle.stop(now + 0.9);
    this.retire(deck, 1400);
  }

  private retire(deck: Deck, ms: number): void {
    setTimeout(() => {
      for (const o of deck.oscillators) {
        o.stop();
        o.disconnect();
      }
      for (const n of deck.nodes) n.disconnect();
    }, ms);
  }

  private play(deck: Deck, e: BandEvent, t: number): void {
    const { band } = this.s;
    const v = e.vel * LEVEL[e.part];
    const to = deck.input;
    switch (e.part) {
      case 'piano':
        band.note('piano', e.midi, t, v, to, { dur: e.d, release: 0.09 });
        break;
      case 'bass':
        band.note('bass', e.midi, t, v, to, { dur: e.d, release: 0.06 });
        break;
      case 'vibe':
        band.note('vibe', e.midi, t, v, deck.vibes, { dur: e.d, release: 0.3 });
        break;
      case 'clar':
        band.clarinet(t, e.midi, e.d, v, to);
        break;
      case 'tpt':
        band.trumpet(t, e.midi, e.d, v, to);
        break;
      case 'sweep':
        band.play(band.bank.get('sweep', e.beat % 2), t, v, to, { rate: 0.97 + (e.bar % 5) * 0.015 });
        break;
      case 'tap':
        band.play(band.bank.get('tap', (e.bar + Math.round(e.beat)) % 3), t, v, to);
        break;
      case 'ride':
        band.play(band.bank.get('ride'), t, v, to, { rate: 0.98 + (e.beat % 1) * 0.04 });
        break;
      case 'kick':
        band.play(band.bank.get('kick'), t, v, to);
        break;
    }
  }

  dispose(): void {
    if (this.deck) {
      this.deck.cancel();
      this.deck.crackle.stop();
      this.retire(this.deck, 0);
      this.deck = null;
    }
  }
}

// ------------------------------------------------------------- shared stage

/** A piece that plays once: its own fader, reverb send and seats. */
class Piece {
  readonly bus: GainNode;
  private nodes: AudioNode[] = [];
  private cancel: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seats = new Map<number, AudioNode>();

  constructor(protected s: Stage, level: number, wet: number) {
    const { ctx } = s.band;
    this.bus = gain(ctx, level, s.mixer.music);
    const send = gain(ctx, wet, s.mixer.hall);
    this.bus.connect(send);
    this.nodes.push(this.bus, send);
  }

  seat(pan: number): AudioNode {
    let n = this.seats.get(pan);
    if (!n) {
      n = stereoPan(this.s.band.ctx, pan, this.bus);
      this.seats.set(pan, n);
      this.nodes.push(n);
    }
    return n;
  }

  run(task: () => () => void, seconds: number, ended: () => void): void {
    this.cancel = task();
    this.timer = setTimeout(() => {
      this.release(0);
      ended();
    }, seconds * 1000);
  }

  fade(level: number, seconds: number): void {
    const now = this.s.band.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(level, now, seconds / 3);
  }

  /** Fade out, then take the whole stage down. */
  release(seconds: number): void {
    this.cancel?.();
    this.cancel = null;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (seconds > 0) this.fade(0, seconds);
    const nodes = this.nodes;
    this.nodes = [];
    setTimeout(() => {
      for (const n of nodes) n.disconnect();
    }, seconds * 1800 + 50);
  }
}

// ------------------------------------------------------------------- anthem

const SEATS: Record<AnthemPart, number> = {
  bell: 0.34, celesta: 0.18, horn: -0.14, trumpet: 0.1, counter: -0.38, tuba: 0.05, strings: -0.28, lowstr: 0.24,
  melstr: 0.3, choirPad: 0, choir: -0.08, crowdM: -0.55, crowdW: 0.55, harp: -0.45, timp: 0.26, swell: 0, crash: 0,
  cheer: 0, sparkle: 0,
};

/** A second request this soon after the first is a repeat, not a restart. */
const AGAIN = 3;
/**
 * The anthem draws breath this long before its first note. If the midnight bell
 * starts striking meanwhile, it waits and comes in under the twelfth stroke.
 */
const LEAD = 0.9;

export class Anthem {
  private piece: Piece | null = null;
  private level = 1;
  private begun = 0;
  private score = anthemScore();
  /** Set while the midnight strokes ring; comes in anyway if they stop short. */
  private waiting: ReturnType<typeof setTimeout> | null = null;

  constructor(private s: Stage, private ended: () => void) {}

  get playing(): boolean {
    return this.piece !== null || this.waiting !== null;
  }

  setLevel(level: number): void {
    this.level = level;
    this.piece?.fade(level * 1.2, 1.5);
  }

  start(score = anthemScore()): void {
    const time = this.s.band.ctx.currentTime;
    if (this.waiting !== null || (this.piece && time - this.begun < AGAIN)) return;
    this.begun = time;
    this.score = score;
    this.piece?.release(0.6);
    this.enter(LEAD);
  }

  /** Told of every stroke of the midnight bell. */
  stroke(index: number): void {
    if (this.waiting === null) {
      // only a peal that begins together with the request holds the music back
      const fresh = this.s.band.ctx.currentTime - this.begun < LEAD - 0.15;
      if (index !== 0 || !this.piece || !fresh) return;
      this.piece.release(0); // nothing of it has sounded yet
      this.piece = null;
    } else this.hush();
    if (index >= 11) this.enter(1.6);
    else {
      this.waiting = setTimeout(() => {
        this.waiting = null;
        this.enter(0.25);
      }, 4000);
    }
  }

  stop(): void {
    this.hush();
    this.piece?.release(1.5);
    this.piece = null;
  }

  private hush(): void {
    if (this.waiting !== null) clearTimeout(this.waiting);
    this.waiting = null;
  }

  private enter(lead: number): void {
    const { score } = this;
    const piece = new Piece(this.s, this.level * 1.2, 0.36);
    this.piece = piece;
    const now = this.s.band.ctx.currentTime;
    piece.run(
      () => this.s.sched.add(sequence(score.events, now + lead, (e, when) => this.play(piece, e, when))),
      score.seconds + lead + 2.75,
      () => {
        this.piece = null;
        this.ended();
      },
    );
  }

  private play(piece: Piece, e: AnthemEvent, t: number): void {
    const { band } = this.s;
    const out = piece.seat(SEATS[e.part]);
    const { midi: m, d, vel: v } = e;
    switch (e.part) {
      case 'bell':
        band.note('chime', m, t, v * 0.27, out);
        break;
      case 'celesta':
        band.note('chime', m, t, v * 0.22, out, { dur: d, release: 0.25 });
        break;
      case 'horn':
        band.brass(t, m, d, v * 1.6, out, 0.2);
        band.choir(t, m, d, v * 0.55, out, { vowel: 'oo', singers: 2, spread: 6, attack: 0.08 });
        break;
      case 'trumpet':
        band.brass(t, m, d, v * 1.25, out, 0.95);
        break;
      case 'counter':
        band.brass(t, m, d, v * 0.98, out, 0.35);
        break;
      case 'tuba':
        band.brass(t, m, d, v * 0.7, out, 0.2);
        break;
      case 'strings':
        band.strings(t, m, d, v * 0.72, out);
        break;
      case 'lowstr':
        band.strings(t, m, d, v * 0.8, out, 0.3);
        break;
      case 'melstr':
        band.strings(t, m, d, v * 0.85, out, 0.16);
        break;
      case 'choirPad':
        band.choir(t, m, d, v * 0.62, out, { vowel: 'oo', singers: 3, attack: 0.5 });
        break;
      case 'choir':
        band.choir(t, m, d, v * 1.05, out, { vowel: 'ah', singers: 4, spread: 11 });
        break;
      case 'crowdM':
        band.choir(t, m, d, v, out, { vowel: 'oh', singers: 5, spread: 30, ragged: 0.11, attack: 0.1 });
        break;
      case 'crowdW':
        band.choir(t, m, d, v, out, { vowel: 'ah', singers: 4, spread: 30, ragged: 0.11, attack: 0.1 });
        break;
      case 'harp':
        band.note('harp', m, t, v * 0.3, out);
        break;
      case 'timp':
        band.note('timpani', m, t, v * 0.34, out);
        break;
      case 'swell':
        band.play(band.bank.get('cymbal', 1), t, v * 0.16, out);
        break;
      case 'crash':
        band.play(band.bank.get('cymbal', 0), t, v * 0.2, out);
        break;
      case 'cheer':
        band.play(band.bank.get('cheer', m), t, v * 0.34, out);
        break;
      case 'sparkle':
        band.play(band.bank.get('crowdBells'), t, v * 0.22, out);
        break;
    }
  }

  dispose(): void {
    this.hush();
    this.piece?.release(0);
    this.piece = null;
  }
}

// ------------------------------------------------------------------- wonder

export class Wonder {
  private piece: Piece | null = null;
  private begun = 0;

  constructor(private s: Stage, private ended: () => void) {}

  get playing(): boolean {
    return this.piece !== null;
  }

  start(): void {
    const time = this.s.band.ctx.currentTime;
    if (this.piece && time - this.begun < AGAIN) return;
    this.begun = time;
    this.piece?.release(0.4);
    const piece = new Piece(this.s, 0.84, 0.55);
    this.piece = piece;
    const events = wonderScore();
    const now = this.s.band.ctx.currentTime;
    piece.run(
      () => this.s.sched.add(sequence(events, now + 0.08, (e, when) => this.play(piece, e, when))),
      WONDER_SECONDS + 2,
      () => {
        this.piece = null;
        this.ended();
      },
    );
  }

  stop(): void {
    this.piece?.release(2.2);
    this.piece = null;
  }

  private play(piece: Piece, e: WonderEvent, t: number): void {
    const { band } = this.s;
    const { midi: m, d, vel: v } = e;
    switch (e.part) {
      case 'pad':
        band.pad(t, m, d, v * 0.92, piece.seat(m % 2 ? -0.4 : 0.4));
        break;
      case 'choir':
        band.choir(t, m, d, v * 0.8, piece.seat(m % 2 ? 0.35 : -0.35), {
          vowel: e.vowel, singers: 3, spread: 12, attack: 0.9,
        });
        break;
      case 'lead':
        band.choir(t, m, d, v * 1.15, piece.seat(0), { vowel: 'ah', singers: 4, spread: 10, attack: 0.3 });
        band.brass(t, m - 12, d, v * 0.85, piece.seat(-0.2), 0.3);
        band.strings(t, m, d, v * 0.7, piece.seat(0.25), 0.3);
        break;
      case 'strings':
        band.strings(t, m, d, v * 0.62, piece.seat(m % 2 ? 0.55 : -0.55), 0.9);
        break;
      case 'harp':
        band.note('harp', m, t, v * 0.34, piece.seat(m % 12 > 5 ? 0.45 : -0.45));
        break;
      case 'pulse':
        band.pulse(t, 440 * Math.pow(2, (m - 69) / 12), v * 0.52, piece.seat(0), Math.min(2.2, d));
        break;
      case 'bell':
        band.note('chime', m, t, v * 0.22, piece.seat(m % 2 ? 0.5 : -0.5));
        break;
      case 'timp':
        band.note('timpani', m, t, v * 0.3, piece.seat(0.15));
        break;
      case 'swell':
        band.play(band.bank.get('cymbal', 1), t, v * 0.17, piece.seat(0));
        break;
      case 'crash':
        band.play(band.bank.get('cymbal', 0), t, v * 0.17, piece.seat(0));
        break;
    }
  }

  dispose(): void {
    this.piece?.release(0);
    this.piece = null;
  }
}
