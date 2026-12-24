import { dice } from "./dice";
import type { Cue } from "./flood";

/** Every sound in the room is made here, out of sines, saws and hiss. Nothing is played back from a file. */

export type Noise =
  | "switch" | "step" | "splash" | "paper" | "bell" | "tap" | "lift" | "volcano" | "purr" | "squeak" | "crunch" | "rattle"
  | "record" | "silence" | "knock" | "ottoknock" | "ink" | "stamp" | "coin" | "cushion";

type Ears = { x: number; y: number; z: number; yaw: number };
/** What the sound has to know about the room in every frame. */
export type Hearing = Ears & { time: number; dt: number; jets: number; bubbles: number; under: number; level: number; fire: number; flood: number | null };

const STOVE = [2.6, 0.5, -0.62] as const;
const GRAMOPHONE = [-2.85, 1.2, 1.5] as const;
const WINDOW = [0, 1.6, -3.8] as const;

// ------------------------------------------------------------------ music

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (name: string) => 440 * 2 ** ((STEPS[name[0]] + (name.includes("#") ? 1 : 0) + (name.includes("b") ? -1 : 0) + 12 * (Number(name.slice(-1)) + 1) - 69) / 12);

type Tune = { melody: [string, number][]; chords: string[]; meter: number; beat: number };
const tune = (melody: string, chords: string, meter: number, beat: number): Tune => ({
  melody: melody.trim().split(/\s+/).map((x) => {
    const [n, l] = x.split(":");
    return [n, Number(l)];
  }),
  chords: chords.trim().split(/\s+/),
  meter,
  beat,
});

/** Franz Xaver Gruber, 1818. */
const SILENT_NIGHT = tune(
  `G4:1.5 A4:.5 G4:1 E4:3 G4:1.5 A4:.5 G4:1 E4:3 D5:2 D5:1 B4:3 C5:2 C5:1 G4:3
   A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3 A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3
   D5:2 D5:1 F5:1.5 D5:.5 B4:1 C5:3 E5:3 C5:1 G4:1 E4:1 G4:1.5 F4:.5 D4:1 C4:6`,
  "C C C C G7 G7 C C F F C C F F C C G7 G7 C C C G7 C C",
  3,
  0.6,
);
/** James Lord Pierpont, 1857. Slowed down by 250 atmospheres. */
const JINGLE_BELLS = tune(
  `E4:1 E4:1 E4:2 E4:1 E4:1 E4:2 E4:1 G4:1 C4:1.5 D4:.5 E4:4 F4:1 F4:1 F4:1.5 F4:.5 F4:1 E4:1 E4:1 E4:.5 E4:.5 E4:1 D4:1 D4:1 E4:1 D4:2 G4:2
   E4:1 E4:1 E4:2 E4:1 E4:1 E4:2 E4:1 G4:1 C4:1.5 D4:.5 E4:4 F4:1 F4:1 F4:1.5 F4:.5 F4:1 E4:1 E4:1 E4:.5 E4:.5 G4:1 G4:1 F4:1 D4:1 C4:4`,
  "C C C C F C D7 G7 C C C C F C G7 C",
  4,
  0.42,
);
const CHORDS: Record<string, string[]> = {
  C: ["C3", "E3", "G3", "C4"],
  F: ["F2", "A3", "C4", "F3"],
  G7: ["G2", "F3", "B3", "D3"],
  D7: ["D3", "F#3", "C4", "A3"],
};

// ------------------------------------------------------------------ sound

export class Sound {
  muted = false;
  private c: BaseAudioContext | null = null;
  private out!: GainNode;
  private room!: GainNode;
  private muffle!: BiquadFilterNode;
  private clear!: GainNode;
  private hall!: GainNode;
  private hiss!: AudioBuffer;
  private rumble!: AudioBuffer;
  private levels: Record<string, GainNode> = {};
  private fireAt!: StereoPannerNode;
  private horn!: { bus: GainNode; at: StereoPannerNode; wow: ConstantSourceNode; crackle: GainNode };
  private roll = dice(77);
  private ears: Ears = { x: 0, y: 1.6, z: 3.3, yaw: 0 };
  private song: { stop: () => void } | null = null;
  private disc: { tune: Tune; bar: number; at: number } | null = null;
  private side = 0;
  private wasUnder = false;
  private nextCreak = 9;
  private nextCall = 16;
  private clock = 0;

  /** Browsers want a click before they make a sound. Calling this more than once does no harm. */
  start(context?: BaseAudioContext) {
    if (this.c) {
      if (!context && this.c instanceof AudioContext && this.c.state === "suspended" && !document.hidden) void this.c.resume();
      return;
    }
    const c = (this.c = context ?? new AudioContext({ latencyHint: "interactive" }));
    this.build(c);
    if (!context) document.addEventListener("visibilitychange", () => (document.hidden ? void (c as AudioContext).suspend() : void (c as AudioContext).resume()));
  }

  get awake() {
    return !!this.c;
  }

  mute(on: boolean) {
    this.muted = on;
    if (this.c) this.out.gain.setTargetAtTime(on ? 0 : 0.85, this.c.currentTime, 0.08);
  }

  private build(c: BaseAudioContext) {
    const gain = (v: number, to?: AudioNode) => {
      const g = c.createGain();
      g.gain.value = v;
      if (to) g.connect(to);
      return g;
    };
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -12;
    limit.ratio.value = 6;
    limit.attack.value = 0.004;
    limit.release.value = 0.2;
    limit.connect(c.destination);
    this.out = gain(this.muted ? 0 : 0.85, limit);
    this.muffle = c.createBiquadFilter();
    this.muffle.type = "lowpass";
    this.muffle.frequency.value = 18000;
    this.muffle.Q.value = 0.4;
    this.muffle.connect(this.out);
    this.room = gain(1, this.muffle);
    this.clear = gain(1, this.out);
    // a small room lined with brass
    const n = Math.floor(c.sampleRate * 3.2);
    const echo = c.createBuffer(2, n, c.sampleRate);
    for (let k = 0; k < 2; k++) {
      const d = echo.getChannelData(k);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const t = i / c.sampleRate;
        const damp = Math.max(0.05, Math.exp(-t * 2.4));
        low += ((this.roll() * 2 - 1) - low) * damp;
        d[i] = low * Math.exp(-t * 2.6) * (t < 0.012 ? t / 0.012 : 1);
      }
    }
    const convolver = c.createConvolver();
    convolver.buffer = echo;
    this.hall = gain(1, convolver);
    convolver.connect(gain(0.9, this.out));

    this.hiss = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    this.rumble = c.createBuffer(1, c.sampleRate * 6, c.sampleRate);
    const w = this.hiss.getChannelData(0);
    for (let i = 0; i < w.length; i++) w[i] = this.roll() * 2 - 1;
    const b = this.rumble.getChannelData(0);
    let v = 0;
    for (let i = 0; i < b.length; i++) b[i] = v = (v + 0.02 * (this.roll() * 2 - 1)) / 1.02;
    for (let i = 0; i < b.length; i++) b[i] *= 3.5;
    // no click where the loop closes
    const blend = 4000;
    for (let i = 0; i < blend; i++) b[b.length - blend + i] = b[b.length - blend + i] * (1 - i / blend) + b[i] * (i / blend);

    // ---- what never stops
    const loop = (buffer: AudioBuffer, type: BiquadFilterType, f: number, q: number, level: number, to: AudioNode, rate = 1) => {
      const s = c.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.playbackRate.value = rate;
      const filter = c.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = f;
      filter.Q.value = q;
      const g = gain(level, to);
      s.connect(filter).connect(g);
      s.start(0, this.roll() * 2);
      return g;
    };
    const L = this.levels;
    L.sea = loop(this.rumble, "lowpass", 150, 0.5, 0, this.clear);
    L.sea.gain.setTargetAtTime(0.1, c.currentTime, 2.5);
    L.air = loop(this.hiss, "bandpass", 700, 0.4, 0.004, this.room);
    this.fireAt = c.createStereoPanner();
    this.fireAt.connect(this.room);
    L.fire = loop(this.rumble, "lowpass", 260, 0.6, 0.02, this.fireAt, 1.3);
    L.gush = loop(this.hiss, "bandpass", 820, 0.35, 0, this.room);
    L.pour = loop(this.rumble, "lowpass", 420, 0.5, 0, this.room, 1.7);
    L.deep = loop(this.rumble, "lowpass", 95, 0.8, 0, this.clear, 0.6);
    // the sea breathes
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    lfo.connect(gain(0.03, L.sea.gain as unknown as AudioNode));
    lfo.start();

    // ---- the gramophone: a narrow voice, and a motor that is not quite steady
    const at = c.createStereoPanner();
    at.connect(this.room);
    at.connect(gain(0.16, this.hall));
    const thin = c.createBiquadFilter();
    thin.type = "highpass";
    thin.frequency.value = 320;
    const dull = c.createBiquadFilter();
    dull.type = "lowpass";
    dull.frequency.value = 2700;
    const nose = c.createBiquadFilter();
    nose.type = "peaking";
    nose.frequency.value = 1150;
    nose.Q.value = 1.1;
    nose.gain.value = 7;
    const bus = gain(0);
    bus.connect(thin).connect(nose).connect(dull).connect(at);
    const wow = c.createConstantSource();
    wow.offset.value = 0;
    wow.start();
    for (const [f, cents] of [[0.55, 9], [5.7, 3.5]]) {
      const o = c.createOscillator();
      o.frequency.value = f;
      o.connect(gain(cents, wow.offset as unknown as AudioNode));
      o.start();
    }
    const crackle = loop(this.hiss, "highpass", 2600, 0.4, 0, bus);
    this.horn = { bus, at, wow, crackle };
  }

  // ---------------------------------------------------------- tools

  /** Left or right, near or far. */
  private place(p: readonly [number, number, number]) {
    const { x, y, z, yaw } = this.ears;
    const dx = p[0] - x;
    const dz = p[2] - z;
    const d = Math.hypot(dx, p[1] - y, dz) || 0.01;
    const right = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d;
    return { pan: Math.max(-1, Math.min(1, right)) * 0.75, gain: 1 / (1 + (d / 2.1) ** 1.6) };
  }

  private exit(o: { pan?: number; at?: readonly [number, number, number]; hall?: number; loud?: number; bus?: AudioNode }) {
    const c = this.c!;
    const g = c.createGain();
    const p = c.createStereoPanner();
    const where = o.at ? this.place(o.at) : null;
    p.pan.value = where?.pan ?? o.pan ?? 0;
    g.gain.value = (where ? 0.35 + where.gain : 1) * (o.loud ?? 1);
    g.connect(p).connect(o.bus ?? this.room);
    if (o.hall) {
      const s = c.createGain();
      s.gain.value = o.hall;
      p.connect(s).connect(this.hall);
    }
    return g;
  }

  /** A tone with a pitch that moves: pairs of time and frequency, pairs of time and loudness. */
  private tone(type: OscillatorType, at: number, f: [number, number][], v: [number, number][], to: AudioNode, wow = false) {
    const c = this.c!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f[0][1], at + f[0][0]);
    for (const [t, x] of f.slice(1)) o.frequency.exponentialRampToValueAtTime(Math.max(x, 1), at + t);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    for (const [t, x] of v) g.gain.exponentialRampToValueAtTime(Math.max(x, 0.0001), at + Math.max(t, 0.001));
    if (wow) this.horn.wow.connect(o.detune);
    o.connect(g).connect(to);
    o.start(at);
    const end = at + v[v.length - 1][0];
    o.stop(end + 0.05);
    o.onended = () => {
      if (wow) this.horn.wow.disconnect(o.detune);
      g.disconnect();
    };
    return o;
  }

  /** A breath of noise through a filter. */
  private puff(at: number, type: BiquadFilterType, f: [number, number][], q: number, v: [number, number][], to: AudioNode, brown = false) {
    const c = this.c!;
    const s = c.createBufferSource();
    s.buffer = brown ? this.rumble : this.hiss;
    s.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f[0][1], at + f[0][0]);
    for (const [t, x] of f.slice(1)) filter.frequency.exponentialRampToValueAtTime(x, at + t);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    for (const [t, x] of v) g.gain.exponentialRampToValueAtTime(Math.max(x, 0.0001), at + Math.max(t, 0.001));
    s.connect(filter).connect(g).connect(to);
    s.start(at, this.roll() * 2);
    s.stop(at + v[v.length - 1][0] + 0.05);
    s.onended = () => g.disconnect();
  }

  // ---------------------------------------------------------- instruments

  /** One tooth of a music box. */
  private tooth(f: number, at: number, loud: number, to: AudioNode, long = 1.7) {
    this.tone("sine", at, [[0, f]], [[0.004, loud], [long * 0.25, loud * 0.32], [long, 0.0001]], to);
    this.tone("sine", at, [[0, f * 2.004]], [[0.003, loud * 0.28], [long * 0.5, 0.0001]], to);
    this.tone("sine", at, [[0, f * 5.41]], [[0.002, loud * 0.12], [0.16, 0.0001]], to);
  }

  /** A harmonium, as an old record remembers it. */
  private reed(f: number, at: number, length: number, loud: number) {
    const to = this.horn.bus;
    const v: [number, number][] = [[0.05, loud], [Math.max(length - 0.08, 0.06), loud * 0.8], [length + 0.05, 0.0001]];
    this.tone("triangle", at, [[0, f]], v, to, true);
    this.tone("sawtooth", at, [[0, f * 1.003]], v.map(([t, x]) => [t, x * 0.22]), to, true);
    this.tone("square", at, [[0, f * 2]], v.map(([t, x]) => [t, x * 0.07]), to, true);
  }

  /** The big voice outside. Notes slide into each other. */
  private whale(notes: [f: number, length: number][], at: number, loud: number, bus: AudioNode, hall = 0.9) {
    const c = this.c!;
    const end = at + notes.reduce((s, n) => s + n[1], 0);
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, at);
    const shape = c.createBiquadFilter();
    shape.type = "lowpass";
    shape.frequency.value = 1100;
    shape.Q.value = 2.5;
    env.connect(shape);
    shape.connect(bus);
    const far = c.createGain();
    far.gain.value = hall;
    shape.connect(far).connect(this.hall);
    const shake = c.createOscillator();
    shake.frequency.value = 4.6;
    const depth = c.createGain();
    depth.gain.setValueAtTime(3, at);
    shake.connect(depth);
    const voices = ([["sine", 1, 1], ["triangle", 1.002, 0.35], ["sine", 2.003, 0.22], ["sine", 3.01, 0.08], ["sine", 0.5, 0.3]] as const).map(([type, k, g]) => {
      const o = c.createOscillator();
      o.type = type;
      const v = c.createGain();
      v.gain.value = g;
      depth.connect(o.detune);
      o.connect(v).connect(env);
      return { o, k };
    });
    let t = at;
    for (const [i, [f, length]] of notes.entries()) {
      for (const { o, k } of voices) {
        if (!i) o.frequency.setValueAtTime(f * k * 0.86, at);
        o.frequency.setTargetAtTime(f * k, t, i ? 0.055 : 0.16);
      }
      depth.gain.setTargetAtTime(3, t, 0.05);
      depth.gain.setTargetAtTime(15, t + length * 0.4, 0.3);
      env.gain.setTargetAtTime(loud * 0.72, t, i ? 0.05 : 0.22);
      env.gain.setTargetAtTime(loud, t + Math.min(0.12, length * 0.2), 0.16);
      env.gain.setTargetAtTime(loud * 0.6, t + length * 0.72, 0.2);
      t += length;
    }
    env.gain.setTargetAtTime(0.0001, end - 0.25, 0.45);
    for (const { o } of voices) {
      o.start(at);
      o.stop(end + 2.5);
    }
    shake.start(at);
    shake.stop(end + 2.5);
    voices[0].o.onended = () => env.disconnect();
  }

  private bubble(at: number, f: number, loud: number, pan: number) {
    const to = this.exit({ pan, hall: 0.12 });
    const long = 0.035 + 18 / f;
    this.tone("sine", at, [[0, f], [long, f * (1.5 + this.roll() * 0.7)]], [[0.006, loud], [long, 0.0001]], to);
  }

  private bell(at: number, f: number, loud: number, to: AudioNode, long = 2.4) {
    for (const [k, g, l] of [[1, 1, 1], [2.02, 0.5, 0.7], [2.76, 0.32, 0.5], [4.1, 0.2, 0.3], [5.43, 0.12, 0.2]]) this.tone("sine", at, [[0, f * k]], [[0.002, loud * g], [long * l, 0.0001]], to);
  }

  // ---------------------------------------------------------- one-shots

  play(noise: Noise) {
    const c = this.c;
    if (!c || this.muted) {
      if (noise === "record") this.record(true);
      if (noise === "silence") this.record(false);
      return;
    }
    const t = c.currentTime + 0.005;
    const r = this.roll;
    switch (noise) {
      case "switch": {
        const to = this.exit({ hall: 0.1 });
        this.puff(t, "bandpass", [[0, 2600]], 1.2, [[0.002, 0.5], [0.03, 0.0001]], to);
        this.tone("sine", t, [[0, 420], [0.05, 160]], [[0.002, 0.3], [0.07, 0.0001]], to);
        this.puff(t + 0.045, "bandpass", [[0, 1500]], 1.5, [[0.002, 0.7], [0.04, 0.0001]], to);
        this.tone("sine", t + 0.045, [[0, 240], [0.06, 95]], [[0.002, 0.4], [0.09, 0.0001]], to);
        break;
      }
      case "step": {
        const to = this.exit({ pan: (this.side = -Math.sign(this.side || 1) * 0.12), hall: 0.05 });
        const f = 78 + r() * 22;
        this.tone("sine", t, [[0, f * 1.5], [0.08, f]], [[0.004, 0.11], [0.12, 0.0001]], to);
        this.puff(t, "lowpass", [[0, 900 + r() * 500], [0.06, 200]], 0.5, [[0.003, 0.05], [0.07, 0.0001]], to);
        if (r() < 0.12) this.tone("sawtooth", t + 0.05, [[0, 190 + r() * 90], [0.16, 150]], [[0.03, 0.006], [0.18, 0.0001]], to);
        break;
      }
      case "splash": {
        const to = this.exit({ pan: r() * 0.4 - 0.2, hall: 0.12 });
        this.puff(t, "bandpass", [[0, 700], [0.09, 2100], [0.34, 900]], 0.7, [[0.02, 0.16], [0.1, 0.1], [0.4, 0.0001]], to);
        for (let i = 0; i < 3; i++) this.bubble(t + 0.05 + r() * 0.2, 500 + r() * 700, 0.05, r() - 0.5);
        break;
      }
      case "paper": {
        const to = this.exit({ hall: 0.04, loud: 1.5 });
        for (let i = 0; i < 7; i++) this.puff(t + i * 0.035 + r() * 0.03, "bandpass", [[0, 2500 + r() * 4000]], 1.1, [[0.008, 0.03 + r() * 0.09], [0.05 + r() * 0.05, 0.0001]], to);
        break;
      }
      case "cushion": {
        const to = this.exit({ hall: 0.05, loud: 1.4 });
        this.puff(t, "lowpass", [[0, 520], [0.3, 140]], 0.7, [[0.04, 0.5], [0.42, 0.0001]], to);
        this.puff(t + 0.03, "bandpass", [[0, 1700], [0.25, 900]], 0.6, [[0.05, 0.05], [0.3, 0.0001]], to);
        break;
      }
      case "stamp": {
        const to = this.exit({ hall: 0.12 });
        this.tone("sine", t, [[0, 190], [0.09, 62]], [[0.003, 0.7], [0.2, 0.0001]], to);
        this.puff(t, "lowpass", [[0, 1800], [0.08, 300]], 0.6, [[0.002, 0.5], [0.09, 0.0001]], to);
        break;
      }
      case "coin":
        this.bell(t, 1570, 0.07, this.exit({ hall: 0.2, loud: 1.7 }), 0.7);
        this.bell(t + 0.09, 2093, 0.07, this.exit({ hall: 0.2, loud: 1.7 }), 0.9);
        break;
      case "bell":
        this.bell(t, 2217, 0.2, this.exit({ at: [2.63, 0.8, 2.09], hall: 0.35 }), 2.6);
        this.puff(t, "highpass", [[0, 5000]], 0.7, [[0.001, 0.12], [0.02, 0.0001]], this.exit({}));
        break;
      case "tap": {
        const to = this.exit({ hall: 0.15, loud: 1.7 });
        for (const d of [0, 0.13]) {
          this.tone("sine", t + d, [[0, 1250], [0.05, 940]], [[0.001, 0.16], [0.09, 0.0001]], to);
          this.puff(t + d, "bandpass", [[0, 3200]], 2, [[0.001, 0.1], [0.02, 0.0001]], to);
        }
        break;
      }
      case "knock":
      case "ottoknock": {
        const to = this.exit({ at: WINDOW, hall: 0.3 });
        const soft = noise === "ottoknock";
        for (const d of soft ? [0] : [0, 0.17, 0.34]) {
          this.tone("sine", t + d, [[0, soft ? 330 : 410], [0.09, soft ? 240 : 300]], [[0.002, soft ? 0.32 : 0.4], [0.16, 0.0001]], to);
          this.tone("sine", t + d, [[0, 1130]], [[0.001, 0.09], [0.12, 0.0001]], to);
        }
        break;
      }
      case "ink": {
        const to = this.exit({ at: WINDOW, hall: 0.25 });
        this.puff(t, "lowpass", [[0, 300], [0.12, 1100], [0.7, 160]], 1, [[0.05, 0.9], [0.8, 0.0001]], to, true);
        for (let i = 0; i < 9; i++) this.bubble(t + 0.08 + r() * 0.5, 220 + r() * 500, 0.08, -0.2 + r() * 0.3);
        break;
      }
      case "squeak": {
        const to = this.exit({ at: [-0.6, 0.6, -3.2], hall: 0.12 });
        for (const [d, k] of [[0, 1], [0.17, 1.14]]) {
          this.tone("triangle", t + d, [[0, 760 * k], [0.05, 1420 * k], [0.13, 1050 * k]], [[0.012, 0.22], [0.09, 0.16], [0.15, 0.0001]], to);
          this.puff(t + d, "bandpass", [[0, 2600], [0.12, 3800]], 3, [[0.02, 0.09], [0.14, 0.0001]], to);
        }
        break;
      }
      case "purr": {
        const to = this.exit({ hall: 0.03, loud: 0.42 });
        const low = c.createBiquadFilter();
        low.type = "lowpass";
        low.frequency.value = 190;
        low.connect(to);
        for (let i = 0; i < 5; i++) {
          const s = t + i * 0.74;
          const out = i % 2;
          this.tone("sawtooth", s, [[0, out ? 25 : 28], [0.6, out ? 23 : 27]], [[0.12, out ? 0.6 : 0.4], [0.5, out ? 0.5 : 0.3], [0.7, 0.0001]], low);
          this.puff(s, "bandpass", [[0, 260], [0.6, 210]], 1.4, [[0.15, 0.05], [0.66, 0.0001]], to);
        }
        break;
      }
      case "crunch": {
        const to = this.exit({ hall: 0.05, loud: 2.2 });
        for (let i = 0; i < 9; i++) this.puff(t + (i % 3) * 0.02 + Math.floor(i / 3) * 0.2 + r() * 0.03, "bandpass", [[0, 1400 + r() * 2600]], 1.6, [[0.002, 0.2 + r() * 0.2], [0.03, 0.0001]], to);
        break;
      }
      case "rattle": {
        const to = this.exit({ hall: 0.08, loud: 1.8 });
        for (let i = 0; i < 10; i++) {
          const s = t + i * 0.055 + r() * 0.02;
          this.tone("sine", s, [[0, 500 + r() * 900]], [[0.001, 0.09], [0.04, 0.0001]], to);
          this.puff(s, "bandpass", [[0, 1700 + r() * 1500]], 2, [[0.001, 0.12], [0.02, 0.0001]], to);
        }
        break;
      }
      case "lift": {
        const to = this.exit({ at: [0, 2, 3.8], hall: 0.4 });
        this.bell(t, 880, 0.16, to, 1.6);
        this.bell(t + 0.32, 698, 0.16, to, 1.9);
        // a long way up, something begins to move
        this.tone("sawtooth", t + 0.8, [[0, 44], [2, 62], [5, 58], [6.5, 40]], [[1.2, 0.03], [5, 0.02], [6.6, 0.0001]], to);
        this.bell(t + 15, 698, 0.12, to, 1.6);
        this.bell(t + 15.32, 880, 0.12, to, 1.9);
        break;
      }
      case "volcano": {
        const to = this.exit({ at: STOVE, hall: 0.35, loud: 0.6 });
        for (let i = 0; i < 4; i++) this.tone("sawtooth", t + i * 0.16, [[0, 620 + i * 60], [0.1, 760 + i * 50]], [[0.02, 0.012], [0.12, 0.0001]], to);
        this.puff(t + 0.3, "lowpass", [[0, 90], [1.2, 420], [5, 110]], 0.8, [[0.7, 1.5], [2.6, 0.9], [5.4, 0.0001]], to, true);
        this.tone("sine", t + 0.3, [[0, 34], [1, 52], [5, 30]], [[0.6, 0.5], [3, 0.25], [5.2, 0.0001]], to);
        break;
      }
      case "record":
        this.record(true);
        break;
      case "silence":
        this.record(false);
        break;
    }
  }

  // ---------------------------------------------------------- the show

  cue(cue: Cue) {
    const c = this.c;
    if (!c) return;
    const t = c.currentTime + 0.005;
    const r = this.roll;
    switch (cue) {
      case "button": {
        const to = this.exit({ hall: 0.2 });
        this.tone("sine", t, [[0, 210], [0.12, 58]], [[0.003, 0.8], [0.26, 0.0001]], to);
        this.puff(t, "bandpass", [[0, 1300]], 1, [[0.002, 0.5], [0.04, 0.0001]], to);
        if (this.disc) this.record(false);
        break;
      }
      case "klaxon": {
        // ah-OOO-gah
        const shape = c.createWaveShaper();
        shape.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 3.2));
        const mouth = c.createBiquadFilter();
        mouth.type = "bandpass";
        mouth.frequency.setValueAtTime(620, t);
        mouth.frequency.linearRampToValueAtTime(1050, t + 0.2);
        mouth.frequency.linearRampToValueAtTime(720, t + 0.66);
        mouth.Q.value = 0.9;
        const horn = this.exit({ hall: 0.35 });
        horn.gain.value = 0.6;
        shape.connect(mouth).connect(horn);
        const f: [number, number][] = [[0, 165], [0.1, 200], [0.2, 415], [0.46, 430], [0.66, 235]];
        const v: [number, number][] = [[0.03, 0.42], [0.12, 0.3], [0.2, 0.6], [0.5, 0.55], [0.7, 0.0001]];
        this.tone("sawtooth", t, f, v, shape);
        this.tone("sawtooth", t, f.map(([a, x]) => [a, x * 1.013]), v, shape);
        break;
      }
      case "fizz": {
        const to = this.exit({ hall: 0.1 });
        for (let i = 0; i < 14; i++) this.puff(t + r() * 1.15, "highpass", [[0, 3000 + r() * 4000]], 0.7, [[0.002, 0.08 + r() * 0.16], [0.02 + r() * 0.05, 0.0001]], to);
        this.tone("sawtooth", t, [[0, 100], [0.9, 96], [1.3, 38]], [[0.05, 0.03], [0.9, 0.05], [1.35, 0.0001]], to);
        break;
      }
      case "burst": {
        for (const [d, pan] of [[0, -0.6], [0.2, 0.6], [0.38, -0.4]]) {
          const to = this.exit({ pan, hall: 0.25 });
          this.tone("sine", t + d, [[0, 130], [0.2, 46]], [[0.004, 0.8], [0.35, 0.0001]], to);
          this.puff(t + d, "bandpass", [[0, 300], [0.1, 2600], [0.9, 800]], 0.5, [[0.03, 0.6], [0.3, 0.35], [1.2, 0.0001]], to);
        }
        break;
      }
      case "under": {
        const to = this.exit({ hall: 0.2, bus: this.clear });
        this.puff(t, "lowpass", [[0, 2400], [0.35, 380], [1.4, 120]], 0.8, [[0.03, 0.7], [0.3, 0.5], [1.5, 0.0001]], to, true);
        for (let i = 0; i < 26; i++) this.bubble(t + 0.05 + r() ** 1.6 * 1.6, 260 + r() * 900, 0.1, r() * 1.4 - 0.7);
        break;
      }
      case "up": {
        const to = this.exit({ hall: 0.3 });
        this.puff(t, "bandpass", [[0, 500], [0.12, 2300], [0.9, 1200]], 0.5, [[0.05, 0.5], [0.3, 0.2], [1.1, 0.0001]], to);
        for (let i = 0; i < 12; i++) this.bubble(t + 0.2 + r() * 1.4, 900 + r() * 1400, 0.05, r() * 1.4 - 0.7);
        break;
      }
      case "fish": {
        // forty small bells coming down a chimney
        for (let i = 0; i < 26; i++) this.tooth(pitch(["C6", "E6", "G6", "A6", "C7", "D7"][Math.floor(r() * 6)]), t + r() * 3.4, 0.016 + r() * 0.016, this.exit({ at: STOVE, hall: 0.9, bus: this.clear }), 0.9);
        break;
      }
      case "song":
        this.carol(t);
        break;
      case "whale":
        this.whale([[98, 0.9], [130.8, 1.1], [98, 1.6]], t, 0.12, this.clear); // in the key of the carol
        break;
      case "landed": {
        const to = this.exit({ pan: 0.35, hall: 1, bus: this.clear });
        ["C6", "E6", "G6", "C7", "E7"].forEach((n, i) => this.bell(t + i * 0.075, pitch(n), 0.075, to, 3));
        this.puff(t, "bandpass", [[0, 6000], [1.4, 9000]], 2, [[0.08, 0.03], [1.8, 0.0001]], to);
        break;
      }
      case "drain": {
        const to = this.exit({ hall: 0.3 });
        this.tone("sine", t, [[0, 70], [0.35, 180]], [[0.03, 0.8], [0.5, 0.0001]], to);
        this.puff(t, "lowpass", [[0, 200], [0.5, 900], [2, 300]], 1.2, [[0.1, 0.9], [2.2, 0.0001]], to, true);
        break;
      }
      case "pop": {
        const to = this.exit({ at: [-2.1, 0.8, -0.4], hall: 0.25 });
        this.tone("sine", t, [[0, 380], [0.05, 1500]], [[0.002, 0.5], [0.07, 0.0001]], to);
        this.puff(t, "highpass", [[0, 2500]], 0.7, [[0.001, 0.3], [0.03, 0.0001]], to);
        // the last of the water goes the way all bath water goes
        const plug = this.exit({ hall: 0.25 });
        for (let i = 0; i < 11; i++) this.puff(t + 0.35 + i * 0.085, "bandpass", [[0, 320 + i * 95], [0.07, 520 + i * 130]], 4, [[0.02, 0.5], [0.08, 0.02]], plug);
        break;
      }
      case "lamps": {
        const to = this.exit({ hall: 0.1 });
        for (const d of [0, 0.09]) this.puff(t + d, "bandpass", [[0, 1900]], 1.2, [[0.002, 0.5], [0.05, 0.0001]], to);
        this.tone("sawtooth", t, [[0, 60], [0.3, 100]], [[0.05, 0.03], [0.7, 0.0001]], to);
        break;
      }
      case "hurry":
        this.song?.stop();
        this.song = null;
        break;
    }
  }

  /** Bars 1 to 8 on a music box, then the whale takes over: "sleep in heavenly peace". */
  private carol(at: number) {
    const c = this.c!;
    const { melody, chords, beat } = SILENT_NIGHT;
    const bus = c.createGain();
    bus.gain.value = 1.55;
    bus.connect(this.clear);
    const send = c.createGain();
    send.gain.value = 0.55;
    bus.connect(send).connect(this.hall);
    const bar = 3 * beat;
    const bars = [...Array(8).keys(), ...Array.from({ length: 8 }, (_, i) => i + 16)];
    // accompaniment
    bars.forEach((n, i) => {
      const [low, a, b, d] = CHORDS[chords[n]].map((x) => pitch(x) * 2);
      const t = at + i * bar;
      const soft = i > 13 ? 0.6 : 1;
      this.tooth(low, t, 0.05 * soft, bus, 2.2);
      [a, b, d, b].forEach((f, k) => this.tooth(f, t + (k + 1) * beat * 0.6, 0.02 * soft, bus, 1.4));
    });
    // melody, first on the box …
    let t = 0;
    const second: [number, number][] = [];
    for (const [name, length] of melody) {
      const n = Math.floor(t / 3 + 1e-6);
      if (n < 8) this.tooth(pitch(name) * 2, at + t * beat, 0.085, bus, 2.4);
      if (n >= 16) second.push([pitch(name) / 2, length * beat]);
      t += length;
    }
    // … then from outside
    this.whale(second, at + 8 * bar, 0.12, bus, 0.9);
    let s = at + 8 * bar;
    for (const [f, length] of second) {
      this.tooth(f * 8, s + 0.02, 0.018, bus, 1.8);
      s += length;
    }
    this.song = { stop: () => bus.gain.setTargetAtTime(0, c.currentTime, 0.35) };
  }

  /** The gramophone. */
  private record(on: boolean) {
    const c = this.c;
    if (!c) return;
    const t = c.currentTime;
    const { bus, wow } = this.horn;
    if (on) {
      this.disc = { tune: SILENT_NIGHT, bar: -1, at: t + 1.5 };
      bus.gain.cancelScheduledValues(t);
      bus.gain.setTargetAtTime(0.7, t, 0.2);
      wow.offset.cancelScheduledValues(t);
      wow.offset.setValueAtTime(-1900, t + 1.4);
      wow.offset.linearRampToValueAtTime(-120, t + 2.3);
      this.puff(t + 0.15, "bandpass", [[0, 900], [0.3, 1800]], 0.8, [[0.03, 0.5], [0.4, 0.0001]], bus);
    } else {
      this.disc = null;
      wow.offset.cancelScheduledValues(t);
      wow.offset.setValueAtTime(-120, t);
      wow.offset.linearRampToValueAtTime(-3200, t + 1.1);
      bus.gain.cancelScheduledValues(t);
      bus.gain.setTargetAtTime(0, t + 0.6, 0.18);
    }
  }

  private playDisc(now: number) {
    const d = this.disc;
    if (!d || now + 0.6 < d.at) return;
    const { melody, chords, meter, beat } = d.tune;
    d.bar++;
    if (d.bar >= chords.length) {
      this.disc = { tune: d.tune === SILENT_NIGHT ? JINGLE_BELLS : SILENT_NIGHT, bar: -1, at: d.at + 2.4 };
      return;
    }
    const slow = beat * 1.14;
    const [low, a, b, e] = CHORDS[chords[d.bar]].map(pitch);
    this.reed(low, d.at, slow * 0.9, 0.16);
    if (meter === 3) for (const k of [1, 2]) for (const f of [a, b]) this.reed(f, d.at + k * slow, slow * 0.55, 0.055);
    else {
      this.reed(e, d.at + 2 * slow, slow * 0.8, 0.12);
      for (const k of [1, 3]) for (const f of [a, b]) this.reed(f, d.at + k * slow, slow * 0.4, 0.06);
    }
    let t = 0;
    for (const [name, length] of melody) {
      if (Math.floor(t / meter + 1e-6) === d.bar) {
        const s = d.at + (t - d.bar * meter) * slow;
        this.reed(pitch(name), s, length * slow * 0.94, 0.17);
        this.reed(pitch(name) * 2, s, length * slow * 0.94, 0.05);
      }
      t += length;
    }
    d.at += meter * slow;
  }

  // ---------------------------------------------------------- every frame

  update(h: Hearing) {
    const c = this.c;
    if (!c) return;
    this.ears = h;
    this.clock += h.dt;
    const now = c.currentTime;
    const set = (p: AudioParam, v: number, slow = 0.12) => p.setTargetAtTime(v, now, slow);
    const L = this.levels;
    const under = h.under > 0.5;
    if (under !== this.wasUnder) {
      this.wasUnder = under;
      this.muffle.frequency.cancelScheduledValues(now);
      this.muffle.frequency.setTargetAtTime(under ? 520 : 18000, now, under ? 0.05 : 0.12);
    }
    set(L.gush.gain, 0.25 * h.jets + (h.flood !== null && h.flood > 38.5 && h.flood < 47 ? 0.12 : 0));
    set(L.pour.gain, 0.42 * h.jets);
    set(L.deep.gain, h.under * 0.24, 0.4);
    const stove = this.place(STOVE);
    const wet = h.level > 0.35 ? 0 : 1;
    set(this.fireAt.pan, stove.pan);
    set(L.fire.gain, (0.012 + 0.1 * stove.gain) * wet * (1 + 3 * h.fire));
    const horn = this.place(GRAMOPHONE);
    set(this.horn.at.pan, horn.pan);
    set(this.horn.crackle.gain, this.disc ? 0.012 : 0);
    if (this.disc) this.playDisc(now);
    if (this.muted) return;
    const r = this.roll;
    // crackling
    if (wet && r() < h.dt * 7 * (1 + 3 * h.fire)) {
      const to = this.exit({ at: STOVE, hall: 0.05 });
      for (let i = 0, n = r() < 0.2 ? 4 : 1; i < n; i++) this.puff(now + 0.01 + i * 0.03 * r(), "bandpass", [[0, 900 + r() * 3600]], 1.5, [[0.001, (0.02 + 0.16 * r() ** 4) * (1 + h.fire)], [0.012 + 0.03 * r(), 0.0001]], to);
    }
    if (this.disc && r() < h.dt * 4) this.puff(now + 0.01, "highpass", [[0, 2200]], 0.7, [[0.001, 0.05 + 0.12 * r() ** 3], [0.008, 0.0001]], this.horn.bus);
    // bubbles
    if (h.level > 0 && r() < h.dt * 11 * h.bubbles) this.bubble(now + 0.01, 220 + 1100 * r() ** 1.5, 0.03 + 0.05 * r(), r() * 1.6 - 0.8);
    // glug
    if (h.flood !== null && h.flood > 39 && h.flood < 46.5 && r() < h.dt * 6) {
      const f = 70 + r() * 110;
      this.tone("sine", now + 0.01, [[0, f], [0.11, f * 2.1]], [[0.02, 0.3], [0.14, 0.0001]], this.exit({ pan: r() - 0.5, hall: 0.2 }));
    }
    if (h.flood !== null) return;
    // it is an old hull
    if (this.clock > this.nextCreak) {
      this.nextCreak = this.clock + 20 + 28 * r();
      const to = this.exit({ pan: r() * 1.6 - 0.8, hall: 0.8 });
      const f = 52 + r() * 26;
      this.tone("sawtooth", now + 0.02, [[0, f], [0.5, f * 0.86], [1.5, f * 0.93]], [[0.3, 0.02], [0.9, 0.028], [1.7, 0.0001]], to);
      this.puff(now + 0.02, "bandpass", [[0, 240], [1.4, 170]], 9, [[0.4, 0.09], [1.6, 0.0001]], to, true);
    }
    // somebody is out there, a long way off
    if (this.clock > this.nextCall && !this.disc) {
      this.nextCall = this.clock + 34 + 34 * r();
      const f = 120 + r() * 70;
      this.whale([[f, 0.8], [f * 1.5, 0.9 + r()], [f * (r() < 0.5 ? 1.18 : 0.8), 1.4]], now + 0.05, 0.014, this.clear, 1.6);
    }
  }
}
