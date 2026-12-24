import type { Vector3 } from "three";
import type { Cue } from "./horn.ts";
import { JOIN, type Noises } from "./noise.ts";
import { clamp } from "./shared.ts";

type Place = { x: number; y: number; z: number };

/** [note, beats] of a waltz for the gramophone; null is a rest. */
const TUNE: [string | null, number][] = [
  ["E5", 2], ["C5", 1], ["A4", 3], ["D5", 2], ["B4", 1], ["G#4", 3], ["B4", 1], ["C5", 1], ["D5", 1], ["F5", 2], ["E5", 1], ["E5", 1], ["D#5", 1], ["E5", 1], ["C5", 3],
  ["E5", 1], ["F5", 1], ["G5", 1], ["A#5", 2], ["A5", 1], ["A5", 2], ["F5", 1], ["D5", 3], ["E5", 2], ["C5", 1], ["D5", 1], ["C5", 1], ["B4", 1], ["A4", 3], [null, 1], ["E4", 1], ["G4", 1],
  ["G5", 2], ["E5", 1], ["C5", 2], ["E5", 1], ["F5", 2], ["D5", 1], ["B4", 3], ["D5", 1], ["E5", 1], ["F5", 1], ["A5", 2], ["G5", 1], ["G5", 1], ["F#5", 1], ["G5", 1], ["G#5", 3],
  ["A5", 2], ["E5", 1], ["C5", 3], ["D5", 1], ["E5", 1], ["F5", 1], ["A5", 2], ["F5", 1], ["E5", 2], ["C5", 1], ["B4", 2], ["G#4", 1], ["A4", 3], [null, 3],
];
/** Bass and chord of every bar. */
const BARS = "Am Am E E E E Am Am A A Dm Dm Am E Am Am C C G G G G C E Am Am Dm Dm Am E Am Am".split(" ");
const CHORDS: Record<string, [string, string[]]> = {
  Am: ["A2", ["C4", "E4", "A4"]], E: ["E2", ["G#3", "D4", "E4"]], A: ["A2", ["C#4", "E4", "G4"]], Dm: ["D3", ["D4", "F4", "A4"]], C: ["C3", ["C4", "E4", "G4"]], G: ["G2", ["B3", "D4", "F4"]],
};
const BEAT = 0.43;
/** What the compressor adds to a quiet sound, undone. Measured. */
const TRIM = 0.752;
/** How much louder the sea is before the guest is through the glass. */
const OUTSIDE = 2.6;
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const hertz = (n: string) => 440 * 2 ** ((STEPS[n[0]] + (n.includes("#") ? 1 : 0) + (Number(n.at(-1)) + 1) * 12 - 69) / 12);

/** Everything that can be heard. All of it is calculated here, nothing is a recording. */
export class Sound {
  private readonly out: GainNode;
  private readonly ear: BiquadFilterNode;
  private readonly room: GainNode;
  private readonly sea: GainNode;
  private readonly wetRoom: GainNode;
  private readonly wetSea: GainNode;
  private readonly hiss: GainNode;
  private readonly rattle: GainNode;
  private readonly fire: GainNode;
  private readonly purr: GainNode;
  private readonly music: GainNode;
  private readonly crackle: GainNode;
  private readonly clock: PannerNode;
  private readonly stove: PannerNode;
  private readonly horn: PannerNode;
  private readonly cat: PannerNode;
  private nextTick = 0;
  private tock = false;
  private nextCreak = 0;
  private nextPop = 0;
  private bar = -1;
  private barAt = 0;
  private playing = false;
  private dead = false;

  constructor(
    readonly ctx: BaseAudioContext,
    private readonly noises: Noises,
    places: { stove: Place; horn: Place; cat: Place },
  ) {
    const c = ctx;
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.ear = c.createBiquadFilter();
    this.ear.type = "lowpass";
    this.ear.frequency.value = 420;
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -7;
    limit.knee.value = 6;
    limit.ratio.value = 8;
    limit.attack.value = 0.003;
    limit.release.value = 0.25;
    // Browsers lift everything after a compressor. TRIM takes that back, and half of it again for the rounding below.
    const round = c.createWaveShaper();
    round.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const x = (i / 1024 - 1) * 2;
      const a = Math.abs(x);
      return Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28));
    });
    round.oversample = "2x";
    this.ear.connect(this.out).connect(limit).connect(this.gain(TRIM / 2)).connect(round).connect(c.destination);
    this.room = this.gain(1, this.ear);
    const small = c.createConvolver();
    small.buffer = noises.small;
    const large = c.createConvolver();
    large.buffer = noises.large;
    this.wetRoom = this.gain(0.3);
    this.wetRoom.connect(small).connect(this.ear);
    this.wetSea = this.gain(0.9);
    this.wetSea.connect(large).connect(this.ear);

    // The weight of the water, always there.
    this.sea = this.gain(OUTSIDE, this.ear);
    const sea = this.loop(this.noises.brown);
    sea.connect(this.filter("lowpass", 150, 0.4)).connect(this.gain(0.14, this.sea));
    const surge = this.gain(0.05, this.sea);
    sea.connect(this.filter("bandpass", 320, 0.5)).connect(surge);
    this.sway(surge.gain, 0.03, 0.071);
    // The mantle of the lamp.
    this.hiss = this.gain(0, this.ear);
    this.loop(this.noises.white).connect(this.filter("bandpass", 4200, 0.6)).connect(this.hiss);

    this.clock = this.at({ x: 0, y: 0.6, z: 0 }, 1.4);
    this.stove = this.at(places.stove, 1.1);
    this.horn = this.at(places.horn, 2.6);
    this.cat = this.at(places.cat, 0.6);
    this.fire = this.gain(0.10, this.stove);
    this.loop(this.noises.brown).connect(this.filter("bandpass", 210, 0.5)).connect(this.fire);

    // Whatever stands loose in the room.
    this.rattle = this.gain(0, this.room);
    const loose = this.loop(this.noises.white);
    for (const [f, q, g] of [[2350, 14, 0.9], [3400, 20, 0.7], [640, 6, 0.6]]) loose.connect(this.filter("bandpass", f, q)).connect(this.gain(g, this.rattle));
    this.sway(this.rattle.gain, 0.0, 9);

    this.purr = this.gain(0, this.cat);
    const throat = this.gain(0, this.purr);
    this.loop(this.noises.brown).connect(this.filter("lowpass", 520, 0.7)).connect(throat);
    const flutter = c.createOscillator();
    flutter.type = "triangle";
    flutter.frequency.value = 25.5;
    flutter.connect(this.gain(1.9, throat.gain));
    flutter.start();

    // Everything the gramophone plays goes through its horn.
    this.music = this.gain(0);
    const nasal = this.filter("peaking", 1150, 1.4);
    nasal.gain.value = 9;
    this.music.connect(this.filter("highpass", 330, 0.7)).connect(nasal).connect(this.filter("lowpass", 2900, 0.8)).connect(this.gain(1.35, this.horn));
    this.crackle = this.gain(0, this.horn);
    const scratch = c.createBufferSource();
    scratch.buffer = noises.dust;
    scratch.loop = true;
    scratch.connect(this.crackle);
    scratch.start();
  }

  // ------------------------------------------------------------ building blocks

  private gain(v: number, to?: AudioNode | AudioParam): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = v;
    if (to instanceof AudioParam) g.connect(to);
    else if (to) g.connect(to);
    return g;
  }

  private filter(type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }

  private at(p: Place, near: number): PannerNode {
    const n = this.ctx.createPanner();
    n.panningModel = "equalpower";
    n.distanceModel = "inverse";
    n.refDistance = near;
    n.rolloffFactor = 1.2;
    n.positionX.value = p.x;
    n.positionY.value = p.y;
    n.positionZ.value = p.z;
    n.connect(this.room);
    n.connect(this.wetRoom);
    return n;
  }

  private loop(buffer: AudioBuffer): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.loopEnd = buffer.duration - JOIN;
    s.start(0, Math.random() * s.loopEnd);
    return s;
  }

  private sway(to: AudioParam, depth: number, f: number) {
    const o = this.ctx.createOscillator();
    o.frequency.value = f;
    o.connect(this.gain(depth, to));
    o.start();
  }

  /** A short breath of noise through one filter. */
  private puff(t: number, o: { type?: BiquadFilterType; f: number; f2?: number; q?: number; attack?: number; decay: number; gain: number; to?: AudioNode; brown?: boolean }) {
    const s = this.ctx.createBufferSource();
    s.buffer = o.brown ? this.noises.brown : this.noises.white;
    const f = this.filter(o.type ?? "bandpass", o.f, o.q ?? 1);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + (o.attack ?? 0.002) + o.decay);
    if (o.f2) f.frequency.setValueAtTime(o.f, t);
    const g = this.gain(0);
    const a = o.attack ?? 0.002;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.gain, t + a);
    g.gain.exponentialRampToValueAtTime(o.gain * 0.001, t + a + o.decay);
    s.connect(f).connect(g);
    for (const to of o.to ? [o.to] : [this.room, this.wetRoom]) g.connect(to);
    s.start(t, Math.random() * 2);
    s.stop(t + a + o.decay + 0.05);
  }

  /** One vibrating thing: a pitch, perhaps gliding, that dies away. */
  private ping(t: number, o: { f: number; f2?: number; type?: OscillatorType; attack?: number; decay: number; gain: number; to?: AudioNode; wet?: AudioNode | null }) {
    const s = this.ctx.createOscillator();
    s.type = o.type ?? "sine";
    s.frequency.setValueAtTime(o.f, t);
    const a = o.attack ?? 0.003;
    if (o.f2) s.frequency.exponentialRampToValueAtTime(o.f2, t + a + o.decay * 0.6);
    const g = this.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.gain, t + a);
    g.gain.exponentialRampToValueAtTime(o.gain * 0.001, t + a + o.decay);
    s.connect(g);
    g.connect(o.to ?? this.room);
    if (o.wet !== null) g.connect(o.wet ?? this.wetRoom);
    s.start(t);
    s.stop(t + a + o.decay + 0.05);
  }

  // ------------------------------------------------------------ the horn and her voice

  /** The diaphone: compressed air through a slotted piston. Two notes, the second one a grunt. */
  private diaphone(t0: number, notes: [number, number, number][], gain: number) {
    const c = this.ctx;
    for (const [f, at, long] of notes) {
      const t = t0 + at;
      const mix = this.gain(0.16);
      const drive = c.createWaveShaper();
      const curve = new Float32Array(512);
      for (let i = 0; i < 512; i++) curve[i] = Math.tanh(((i / 256 - 1) * 2.6));
      drive.curve = curve;
      const bite = this.filter("lowpass", 260, 1.1);
      bite.frequency.setValueAtTime(260, t);
      bite.frequency.exponentialRampToValueAtTime(1900, t + 0.13);
      bite.frequency.setTargetAtTime(1150, t + 0.2, 0.4);
      bite.frequency.setTargetAtTime(240, t + long - 0.22, 0.09);
      const g = this.gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.07);
      g.gain.setValueAtTime(gain, t + long - 0.2);
      g.gain.setTargetAtTime(0, t + long - 0.18, 0.09);
      for (const [type, k, cents, v] of [["sawtooth", 1, -7, 1], ["sawtooth", 1, 6, 1], ["square", 0.5, 0, 0.8], ["sawtooth", 2, 3, 0.35]] as const) {
        const o = c.createOscillator();
        o.type = type;
        o.detune.value = cents;
        o.frequency.setValueAtTime(f * k * 0.93, t);
        o.frequency.exponentialRampToValueAtTime(f * k, t + 0.09);
        o.frequency.setValueAtTime(f * k, t + long - 0.25);
        o.frequency.exponentialRampToValueAtTime(f * k * 0.86, t + long + 0.1);
        o.connect(this.gain(v, mix));
        o.start(t);
        o.stop(t + long + 0.6);
      }
      const air = c.createBufferSource();
      air.buffer = this.noises.white;
      air.loop = true;
      air.connect(this.filter("bandpass", 900, 0.6)).connect(this.gain(0.35, mix));
      air.start(t);
      air.stop(t + long + 0.4);
      mix.connect(drive).connect(bite).connect(g);
      g.connect(this.gain(0.5, this.room));
      g.connect(this.gain(0.5, this.wetRoom));
      g.connect(this.gain(0.75, this.wetSea));
    }
  }

  /** Her voice. Points are [seconds, hertz]; between them the pitch slides. */
  private call(t0: number, points: [number, number][], o: { gain: number; bright: number; dry: number; from?: Place; swell?: number }) {
    const c = this.ctx;
    const long = points[points.length - 1][0];
    const sum = this.gain(1);
    const tone = this.filter("lowpass", o.bright, 0.5);
    const g = this.gain(0);
    const rise = o.swell ?? 0.7;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(o.gain, t0 + rise);
    g.gain.setValueAtTime(o.gain, t0 + Math.max(rise, long - 1.1));
    g.gain.linearRampToValueAtTime(0, t0 + long + 0.25);
    const wave = c.createOscillator();
    wave.frequency.setValueAtTime(3.1, t0);
    wave.frequency.linearRampToValueAtTime(5.4, t0 + long);
    wave.start(t0);
    wave.stop(t0 + long + 0.4);
    for (const [k, v, cents] of [[1, 1, 0], [1, 0.5, 9], [2, 0.62, -4], [3, 0.34, 5], [4, 0.2, -8], [5, 0.11, 3], [6, 0.075, 0], [8, 0.035, 6]]) {
      const s = c.createOscillator();
      s.detune.value = cents;
      s.frequency.setValueAtTime(points[0][1] * k, t0);
      for (let i = 1; i < points.length; i++) s.frequency.exponentialRampToValueAtTime(points[i][1] * k, t0 + points[i][0]);
      wave.connect(this.gain(points[0][1] * k * 0.011, s.frequency));
      s.connect(this.gain(v * 0.3, sum));
      s.start(t0);
      s.stop(t0 + long + 0.4);
    }
    const breath = c.createBufferSource();
    breath.buffer = this.noises.white;
    breath.loop = true;
    breath.connect(this.filter("bandpass", points[0][1] * 5, 2.4)).connect(this.gain(0.05, sum));
    breath.start(t0);
    breath.stop(t0 + long + 0.4);
    sum.connect(tone).connect(g);
    let out: AudioNode = g;
    if (o.from) {
      const p = c.createStereoPanner();
      p.pan.value = clamp(o.from.x / 6, -0.8, 0.8);
      g.connect(p);
      out = p;
    }
    out.connect(this.gain(o.dry, this.room));
    out.connect(this.gain(1, this.wetSea));
  }

  cue(cue: Cue) {
    if (this.dead) return;
    const t = this.now() + 0.02;
    const [E, A, G, D, C] = [164.81, 110, 196, 146.83, 130.81];
    switch (cue) {
      case "horn":
        this.diaphone(t, [[E, 0, 1.85], [A, 1.95, 2.15]], 0.43);
        if (this.playing) this.fade(this.music.gain, 0.12, 0.3, t);
        break;
      case "toot":
        this.diaphone(t, [[E, 0, 0.75]], 0.36);
        this.call(t + 1.3, [[0, E], [0.7, G], [1.6, E * 2], [2.2, E]], { gain: 0.21, bright: 1500, dry: 0.45, swell: 0.3 });
        break;
      case "answer":
        this.call(t, [[0, D], [0.9, E], [2.4, E], [3.1, A * 0.99], [4.6, A]], { gain: 0.13, bright: 620, dry: 0.02, swell: 1.1 });
        break;
      case "near":
        this.call(t, [[0, C], [0.8, E], [1.9, G], [2.7, E], [3.4, E], [4.3, A], [5.0, A]], { gain: 0.18, bright: 1100, dry: 0.10, swell: 0.8 });
        this.puff(t + 1, { type: "lowpass", f: 90, f2: 160, attack: 3, decay: 3.5, gain: 1.1, brown: true, to: this.room });
        break;
      case "knock":
        this.ping(t, { f: 96, f2: 44, decay: 0.8, gain: 0.8 });
        this.puff(t, { type: "lowpass", f: 420, decay: 0.28, gain: 0.7, brown: true });
        for (let i = 0; i < 16; i++) this.ping(t + 0.03 + Math.random() * 0.5, { f: 1900 + Math.random() * 4200, decay: 0.25 + Math.random() * 0.7, gain: 0.010 + 0.022 * Math.random() });
        this.creak(t + 0.5, 0.16);
        break;
      case "breath":
        this.puff(t, { type: "bandpass", f: 260, f2: 620, q: 0.5, attack: 1.1, decay: 1.6, gain: 0.5, brown: true });
        for (let i = 0; i < 26; i++) { const f = 260 + Math.random() * 700; this.ping(t + 0.3 + Math.random() * 2.4, { f, f2: f * 1.7, decay: 0.09, gain: 0.035 * Math.random(), wet: this.wetSea }); }
        break;
      case "song": {
        // Quietly, right at the glass. The great lens begins to ring with her.
        this.call(t, [[0, E], [1.2, G], [2.2, E], [3.4, E], [4.2, A], [5.8, A]], { gain: 0.13, bright: 1500, dry: 0.55, swell: 0.9 });
        this.call(t + 0.4, [[0, E / 2], [2.6, E / 2], [3.8, A / 2], [5.6, A / 2]], { gain: 0.11, bright: 420, dry: 0.7, swell: 1.4 });
        for (const [i, f] of [659.3, 784, 880, 1318.5, 1760].entries()) for (const cents of [-1.6, 1.6]) this.ping(t + 0.8 + i * 0.75, { f: f * (1 + cents / 1000), attack: 1.5, decay: 4.2, gain: 0.030 / (1 + i * 0.3) });
        break;
      }
      case "fluke":
        this.puff(t, { type: "bandpass", f: 70, f2: 260, q: 0.6, attack: 0.7, decay: 1.9, gain: 1.7, brown: true });
        this.puff(t + 0.2, { type: "bandpass", f: 500, f2: 180, q: 0.5, attack: 0.5, decay: 1.6, gain: 0.10 });
        break;
      case "farewell":
        this.call(t, [[0, E], [1.7, E], [2.5, A], [4.6, A]], { gain: 0.12, bright: 520, dry: 0, swell: 1.2 });
        if (this.playing) this.fade(this.music.gain, 0.5, 3, t + 4);
        break;
    }
  }

  // ------------------------------------------------------------ the room

  private now() {
    return this.ctx.currentTime;
  }

  private fade(p: AudioParam, to: number, seconds: number, at = this.now()) {
    p.cancelScheduledValues(at);
    p.setTargetAtTime(to, at, seconds / 3);
  }

  private creak(t: number, gain: number) {
    const s = this.ctx.createOscillator();
    s.type = "sawtooth";
    const f = 46 + Math.random() * 40;
    const long = 0.7 + Math.random() * 1.1;
    s.frequency.setValueAtTime(f, t);
    for (let i = 1; i <= 8; i++) s.frequency.linearRampToValueAtTime(f * (0.8 + Math.random() * 0.55), t + (long * i) / 8);
    const g = this.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + long * 0.35);
    g.gain.linearRampToValueAtTime(0, t + long);
    for (const [k, q] of [[330, 9], [720, 12], [1240, 14]]) s.connect(this.filter("bandpass", k * (0.8 + Math.random() * 0.4), q)).connect(g);
    g.connect(this.wetRoom);
    g.connect(this.gain(0.5, this.wetSea));
    s.start(t);
    s.stop(t + long + 0.1);
  }

  /** Comes up from under water into the room. */
  enter() {
    this.fade(this.ear.frequency, 19000, 1.6);
    this.fade(this.sea.gain, 1, 2.4);
  }

  set volume(v: number) {
    this.fade(this.out.gain, v * 0.85, 0.25);
  }

  lever(on: boolean) {
    const t = this.now() + 0.01;
    this.puff(t, { f: 2600, q: 2, decay: 0.03, gain: 0.5 });
    this.puff(t + 0.055, { f: 1500, q: 3, decay: 0.06, gain: 0.7 });
    this.ping(t + 0.055, { f: 210, f2: 120, decay: 0.16, gain: 0.35 });
    if (on) {
      this.puff(t + 0.09, { type: "lowpass", f: 180, f2: 2600, attack: 0.28, decay: 0.8, gain: 0.32 });
      for (const [i, f] of [220, 329.6, 440, 659.3, 1318.5].entries()) this.ping(t + 0.16 + i * 0.05, { f, attack: 0.25, decay: 2.2, gain: 0.035 / (1 + i * 0.35) });
    } else {
      this.puff(t + 0.07, { type: "lowpass", f: 1800, f2: 90, attack: 0.02, decay: 0.7, gain: 0.35 });
      this.ping(t + 0.07, { f: 190, f2: 62, decay: 0.9, gain: 0.26 });
      // Hot metal cooling down.
      for (let i = 0; i < 9; i++) this.ping(t + 0.9 + Math.random() * 6, { f: 2300 + Math.random() * 1800, decay: 0.05, gain: 0.02 });
    }
  }

  small(on: boolean) {
    const t = this.now() + 0.01;
    this.puff(t, { f: on ? 3100 : 2300, q: 4, decay: 0.025, gain: 1.0 });
    this.puff(t + 0.045, { f: 1700, q: 4, decay: 0.03, gain: 0.65 });
    this.ping(t + 0.045, { f: 240, f2: 150, decay: 0.05, gain: 0.06 });
  }

  press() {
    const t = this.now() + 0.005;
    this.puff(t, { type: "lowpass", f: 900, decay: 0.05, gain: 0.8 });
    this.ping(t, { f: 160, f2: 70, decay: 0.14, gain: 0.5 });
  }

  step() {
    const t = this.now() + 0.004;
    const k = 0.8 + Math.random() * 0.4;
    this.puff(t, { type: "lowpass", f: 310 * k, decay: 0.09, gain: 0.62, brown: true });
    this.ping(t, { f: 105 * k, f2: 62, decay: 0.09, gain: 0.19 });
    this.puff(t + 0.05, { f: 1300 * k, q: 0.8, decay: 0.035, gain: 0.05 });
    if (Math.random() < 0.1) this.creak(t + 0.05, 0.035);
  }

  page() {
    const t = this.now() + 0.005;
    this.puff(t, { type: "bandpass", f: 2600, f2: 5200, q: 0.5, attack: 0.09, decay: 0.2, gain: 0.15 });
    this.puff(t + 0.16, { type: "bandpass", f: 1500, q: 0.7, decay: 0.09, gain: 0.14 });
  }

  pen() {
    const t = this.now() + 0.005;
    for (let i = 0; i < 6; i++) this.puff(t + i * 0.085 + Math.random() * 0.03, { f: 3400 + Math.random() * 1400, q: 1.6, attack: 0.02, decay: 0.05, gain: 0.17 });
  }

  /** A desk bell, for good news. */
  bell() {
    const t = this.now() + 0.01;
    for (const [f, g, d] of [[1568, 0.13, 2.1], [3150, 0.06, 1.3], [4720, 0.03, 0.8], [6380, 0.015, 0.5]]) this.ping(t, { f, decay: d, gain: g });
  }

  no() {
    const t = this.now() + 0.01;
    this.ping(t, { f: 150, f2: 110, decay: 0.2, gain: 0.22, type: "triangle" });
    this.ping(t + 0.14, { f: 120, f2: 88, decay: 0.26, gain: 0.22, type: "triangle" });
  }

  coal() {
    const t = this.now() + 0.01;
    for (let i = 0; i < 7; i++) this.puff(t + Math.random() * 0.5, { f: 500 + Math.random() * 900, q: 1.5, decay: 0.06, gain: 0.36, to: this.stove });
    this.puff(t + 0.5, { type: "lowpass", f: 300, f2: 900, attack: 0.5, decay: 2.2, gain: 0.9, brown: true, to: this.stove });
    this.fire.gain.setTargetAtTime(0.32, t + 0.4, 0.3);
    this.fire.gain.setTargetAtTime(0.10, t + 4, 2);
  }

  kettle() {
    const t = this.now() + 0.01;
    this.puff(t, { type: "bandpass", f: 5200, q: 0.8, attack: 0.5, decay: 2.8, gain: 0.12, to: this.stove });
    for (const f of [1180, 1770]) this.ping(t + 0.4, { f: f * 0.9, f2: f, attack: 1.0, decay: 1.9, gain: 0.024 });
  }

  bubbles() {
    const t = this.now() + 0.01;
    for (let i = 0; i < 18; i++) { const f = 300 + Math.random() * 900; this.ping(t + Math.random() * 1.3, { f, f2: f * 1.8, decay: 0.07, gain: 0.16 * Math.random() }); }
  }

  slide() {
    const t = this.now() + 0.01;
    for (let i = 0; i < 3; i++) { this.puff(t + i * 0.17, { f: 900 + i * 260, f2: 1300 + i * 260, q: 1.4, attack: 0.06, decay: 0.08, gain: 0.34 }); this.puff(t + i * 0.17 + 0.13, { f: 2400, q: 3, decay: 0.02, gain: 0.42 }); }
  }

  sheets() {
    const t = this.now() + 0.01;
    this.puff(t, { f: 900, f2: 500, q: 0.5, attack: 0.22, decay: 0.5, gain: 0.19 });
    this.creak(t + 0.35, 0.05);
  }

  purring(on: boolean) {
    this.fade(this.purr.gain, on ? 1.1 : 0, on ? 0.6 : 1.4);
  }

  // ------------------------------------------------------------ the waltz

  play(on: boolean) {
    if (on === this.playing) return;
    const t = this.now();
    this.playing = on;
    this.fade(this.crackle.gain, on ? 0.9 : 0, on ? 0.2 : 0.5, t);
    this.fade(this.music.gain, on ? 0.5 : 0, on ? 0.4 : 0.5, t);
    this.puff(t + 0.02, { f: 1500, q: 1, decay: 0.12, gain: 0.3, to: this.horn });
    if (on) {
      this.bar = 0;
      this.barAt = t + 1.5;
    }
  }

  private voice(t: number, f: number, long: number, gain: number, kind: "fiddle" | "pluck" | "bass") {
    const c = this.ctx;
    const g = this.gain(0, this.music);
    const wow = 1 + 0.0035 * Math.sin(t * 8.17) + 0.002 * Math.sin(t * 1.9);
    for (const cents of kind === "fiddle" ? [-6, 5] : [0]) {
      const s = c.createOscillator();
      s.type = kind === "fiddle" ? "sawtooth" : "triangle";
      s.detune.value = cents;
      s.frequency.setValueAtTime(f * wow * (kind === "fiddle" ? 0.985 : 1), t);
      if (kind === "fiddle") {
        s.frequency.exponentialRampToValueAtTime(f * wow, t + 0.07);
        const v = c.createOscillator();
        v.frequency.value = 5.7;
        const depth = this.gain(0, s.frequency);
        depth.gain.setValueAtTime(0, t + 0.12);
        depth.gain.linearRampToValueAtTime(f * 0.008, t + 0.35);
        v.connect(depth);
        v.start(t);
        v.stop(t + long + 0.2);
      }
      s.connect(g);
      s.start(t);
      s.stop(t + long + 0.25);
    }
    g.gain.setValueAtTime(0, t);
    if (kind === "fiddle") {
      g.gain.linearRampToValueAtTime(gain, t + 0.06);
      g.gain.linearRampToValueAtTime(gain * 0.75, t + long * 0.8);
      g.gain.linearRampToValueAtTime(0, t + long + 0.08);
    } else {
      g.gain.linearRampToValueAtTime(gain, t + 0.008);
      g.gain.exponentialRampToValueAtTime(gain * 0.01, t + long);
    }
  }

  private schedule() {
    while (this.playing && this.barAt < this.now() + 0.6) {
      const bar = this.bar % BARS.length;
      const t = this.barAt;
      const [bass, chord] = CHORDS[BARS[bar]];
      this.voice(t, hertz(bass) * (bar % 2 ? 1.5 : 1), BEAT * 1.6, 0.55, "bass");
      for (const beat of [1, 2]) for (const n of chord) this.voice(t + beat * BEAT + 0.012 * Math.random(), hertz(n), BEAT * 1.1, 0.17, "pluck");
      let at = 0;
      for (const [note, beats] of TUNE) {
        if (at >= bar * 3 && at < bar * 3 + 3 && note) this.voice(t + (at - bar * 3) * BEAT, hertz(note), beats * BEAT * 0.94, 0.17, "fiddle");
        at += beats;
      }
      this.bar += 1;
      this.barAt += BEAT * 3;
    }
  }

  // ------------------------------------------------------------ every frame

  update(o: { at: Vector3; yaw: number; lamp: number; shake: number }) {
    if (this.dead) return;
    const t = this.now();
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = o.at.x;
      l.positionY.value = o.at.y;
      l.positionZ.value = o.at.z;
      l.forwardX.value = -Math.sin(o.yaw);
      l.forwardY.value = 0;
      l.forwardZ.value = -Math.cos(o.yaw);
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(o.at.x, o.at.y, o.at.z);
      l.setOrientation(-Math.sin(o.yaw), 0, -Math.cos(o.yaw), 0, 1, 0);
    }
    this.hiss.gain.setTargetAtTime(0.0045 * o.lamp, t, 0.1);
    this.rattle.gain.setTargetAtTime(0.09 * o.shake ** 1.5, t, 0.05);
    // The clockwork that turns the lens.
    if (this.nextTick < t - 1) this.nextTick = t + 0.1;
    while (this.nextTick < t + 0.25) {
      const k = this.tock ? 0.8 : 1;
      this.puff(this.nextTick, { f: 2700 * k, q: 16, decay: 0.03, gain: 1.0, to: this.clock });
      this.puff(this.nextTick + 0.004, { f: 1450 * k, q: 14, decay: 0.05, gain: 0.9, to: this.clock });
      this.ping(this.nextTick, { f: 330 * k, decay: 0.05, gain: 0.05, to: this.clock, wet: null });
      this.tock = !this.tock;
      this.nextTick += 0.5;
    }
    if (this.nextPop < t) {
      this.puff(t + 0.01, { f: 900 + Math.random() * 3200, q: 2.5, decay: 0.008 + Math.random() * 0.03, gain: 0.55 * Math.random() ** 2, to: this.stove });
      this.nextPop = t + 0.05 + Math.random() ** 2 * 0.9;
    }
    if (this.nextCreak < t) {
      if (this.nextCreak > 0) this.creak(t + 0.05, 0.03 + 0.05 * Math.random());
      this.nextCreak = t + 11 + Math.random() * 22;
    }
    this.schedule();
  }

  dispose() {
    this.dead = true;
    if (this.ctx instanceof AudioContext) void this.ctx.close().catch(() => {});
  }
}
