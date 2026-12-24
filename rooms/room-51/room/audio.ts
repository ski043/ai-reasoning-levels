/**
 * Every sound in the room is synthesised here, live, with the Web Audio API. There are no audio files.
 */
type Vec3 = { x: number; y: number; z: number };

const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Melodies as [MIDI note, beats]. 0 is a rest. Both carols are in the public domain. */
const SILENT_NIGHT: [number, number][] = [
  [67, 1.5], [69, 0.5], [67, 1], [64, 3], [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [74, 2], [74, 1], [71, 3], [72, 2], [72, 1], [67, 3],
  [69, 2], [69, 1], [72, 1.5], [71, 0.5], [69, 1], [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [69, 2], [69, 1], [72, 1.5], [71, 0.5], [69, 1], [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [74, 2], [74, 1], [77, 1.5], [74, 0.5], [71, 1], [72, 3], [76, 3],
  [72, 1], [67, 1], [64, 1], [67, 1.5], [65, 0.5], [62, 1], [60, 6],
];
const SILENT_NIGHT_BASS: [number, number][] = [
  [48, 3], [48, 3], [48, 3], [48, 3], [43, 3], [43, 3], [48, 3], [48, 3], [41, 3], [41, 3], [48, 3], [48, 3], [41, 3], [41, 3], [48, 3], [48, 3], [43, 3], [43, 3], [48, 3], [48, 3], [43, 3], [43, 3], [48, 6],
];
const JINGLE_BELLS: [number, number][] = [
  [76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
  [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5], [79, 1], [79, 1], [77, 1], [74, 1], [72, 4],
];

export class RoomAudio {
  #ctx: AudioContext | null = null;
  #master!: GainNode;
  #dry!: GainNode;
  #wet!: GainNode;
  #lobby!: GainNode;
  #noise!: AudioBuffer;
  #brown!: AudioBuffer;
  #muted = false;
  #music: GainNode | null = null;
  #ambience: GainNode | null = null;
  #carolTimer = 0;
  #purr: { gain: GainNode; stop: () => void } | null = null;

  get running() {
    return this.#ctx?.state === "running";
  }

  get muted() {
    return this.#muted;
  }

  /** Browsers only allow sound after a click or key press, so call this from one. */
  unlock() {
    if (!this.#ctx) this.#build();
    if (this.#ctx?.state === "suspended") void this.#ctx.resume();
  }

  /** While the tab is hidden the room stands still, and so does its sound. */
  pause(hidden: boolean) {
    if (!this.#ctx) return;
    void (hidden ? this.#ctx.suspend() : this.#ctx.resume());
  }

  setMuted(muted: boolean) {
    this.#muted = muted;
    if (this.#ctx) this.#master.gain.setTargetAtTime(muted ? 0 : 0.85, this.#ctx.currentTime, 0.08);
  }

  dispose() {
    window.clearTimeout(this.#carolTimer);
    void this.#ctx?.close();
    this.#ctx = null;
  }

  listen(position: Vec3, forward: Vec3) {
    const l = this.#ctx?.listener;
    if (!l?.positionX) return;
    const t = this.#ctx!.currentTime + 0.03;
    for (const [param, value] of [[l.positionX, position.x], [l.positionY, position.y], [l.positionZ, position.z], [l.forwardX, forward.x], [l.forwardY, forward.y], [l.forwardZ, forward.z]] as const)
      param.linearRampToValueAtTime(value, t);
  }

  #build() {
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.#ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.ratio.value = 8;
    limiter.release.value = 0.18;
    this.#master = ctx.createGain();
    this.#master.gain.value = this.#muted ? 0 : 0.85;
    this.#master.connect(limiter).connect(ctx.destination);

    this.#noise = this.#makeNoise(2, (previous) => Math.random() * 2 - 1 + previous * 0);
    this.#brown = this.#makeNoise(4, (previous) => (previous + (Math.random() * 2 - 1) * 0.06) / 1.012);

    this.#dry = ctx.createGain();
    this.#dry.connect(this.#master);
    // A small wooden room: short and soft.
    this.#wet = ctx.createGain();
    this.#wet.gain.value = 0.35;
    this.#wet.connect(this.#reverb(0.7, 3.2, 3800)).connect(this.#master);
    // The enormous lobby on the other side of the glass: long and dull.
    this.#lobby = ctx.createGain();
    const wall = ctx.createBiquadFilter();
    wall.type = "lowpass";
    wall.frequency.value = 950;
    const hall = this.#reverb(4.2, 2.1, 2600);
    const direct = ctx.createGain();
    direct.gain.value = 0.35;
    this.#lobby.connect(hall).connect(wall);
    this.#lobby.connect(direct).connect(wall);
    const windowSpot = this.#spot({ x: 0, y: 1.8, z: -3.4 }, 2.5, 0.7);
    wall.connect(windowSpot).connect(this.#master);
    this.#startAmbience();
  }

  #makeNoise(seconds: number, next: (previous: number) => number) {
    const ctx = this.#ctx!;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let value = 0;
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs((data[i] = value = next(value))));
    const fade = Math.min(2000, data.length / 4);
    for (let i = 0; i < data.length; i++) data[i] /= peak;
    for (let i = 0; i < fade; i++) data[i] = data[i] * (i / fade) + data[data.length - fade + i] * (1 - i / fade);
    return buffer;
  }

  #reverb(seconds: number, decay: number, brightness: number) {
    const ctx = this.#ctx!;
    const buffer = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        const k = Math.min(1, (brightness * (1 - t * 0.7) * 2 * Math.PI) / ctx.sampleRate);
        low += (Math.random() * 2 - 1 - low) * k;
        data[i] = low * (1 - t) ** decay;
      }
    }
    const node = ctx.createConvolver();
    node.buffer = buffer;
    return node;
  }

  #spot(at: Vec3, near = 1.2, rolloff = 0.9) {
    const p = this.#ctx!.createPanner();
    p.panningModel = "equalpower";
    p.refDistance = near;
    p.rolloffFactor = rolloff;
    p.positionX.value = at.x;
    p.positionY.value = at.y;
    p.positionZ.value = at.z;
    return p;
  }

  /** A place to play into: a position in the room, or the lobby behind the window. */
  #out(at?: Vec3 | "lobby"): GainNode {
    const ctx = this.#ctx!;
    if (at === "lobby") return this.#lobby;
    const bus = ctx.createGain();
    if (at) {
      const spot = this.#spot(at);
      bus.connect(spot);
      spot.connect(this.#dry);
      spot.connect(this.#wet);
    } else {
      bus.connect(this.#dry);
      bus.connect(this.#wet);
    }
    return bus;
  }

  #envelope(out: AudioNode, t: number, attack: number, level: number, decay: number) {
    const g = this.#ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(out);
    return g;
  }

  #tone(out: AudioNode, t: number, frequency: number, level: number, decay: number, options: { type?: OscillatorType; attack?: number; to?: number; glide?: number } = {}) {
    if (frequency > 18_000) return; // nobody could hear it
    const osc = this.#ctx!.createOscillator();
    osc.type = options.type ?? "sine";
    osc.frequency.setValueAtTime(frequency, t);
    if (options.to) osc.frequency.exponentialRampToValueAtTime(options.to, t + (options.glide ?? decay));
    const attack = options.attack ?? 0.002;
    osc.connect(this.#envelope(out, t, attack, level, decay));
    osc.start(t);
    osc.stop(t + attack + decay + 0.05);
  }

  #hiss(out: AudioNode, t: number, level: number, decay: number, frequency: number, q = 1, options: { type?: BiquadFilterType; attack?: number; to?: number; brown?: boolean } = {}) {
    const ctx = this.#ctx!;
    const src = ctx.createBufferSource();
    src.buffer = options.brown ? this.#brown : this.#noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = options.type ?? "bandpass";
    filter.frequency.setValueAtTime(frequency, t);
    const attack = options.attack ?? 0.001;
    if (options.to) filter.frequency.exponentialRampToValueAtTime(options.to, t + attack + decay);
    filter.Q.value = q;
    src.connect(filter).connect(this.#envelope(out, t, attack, level, decay));
    src.start(t, Math.random() * 1.5);
    src.stop(t + attack + decay + 0.05);
  }

  #now(delay = 0) {
    return this.#ctx!.currentTime + 0.005 + delay;
  }

  // ------------------------------------------------------------ ambience

  #startAmbience() {
    const ctx = this.#ctx!;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.gain.linearRampToValueAtTime(1, ctx.currentTime + 4);
    bus.connect(this.#master);
    this.#ambience = bus;
    const loop = (buffer: AudioBuffer, type: BiquadFilterType, frequency: number, level: number, out: AudioNode) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = level;
      src.connect(filter).connect(gain).connect(out);
      src.start();
      return { filter, gain };
    };
    // The quiet air of a house at night, and wind far outside.
    loop(this.#brown, "lowpass", 180, 0.05, bus);
    const wind = loop(this.#noise, "bandpass", 420, 0.006, bus);
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.07;
    const depth = ctx.createGain();
    depth.gain.value = 160;
    gust.connect(depth).connect(wind.filter.frequency);
    gust.start();
    // The tea light in the stove: a soft flutter with small crackles.
    const stove = this.#spot({ x: 3.3, y: 0.8, z: 0.1 }, 0.9, 1.2);
    stove.connect(bus);
    loop(this.#brown, "bandpass", 260, 0.16, stove);
    const crackle = () => {
      if (this.#ctx !== ctx) return;
      if (ctx.state === "running") this.#hiss(stove, this.#now(), 0.05 + Math.random() * 0.12, 0.012 + Math.random() * 0.03, 1400 + Math.random() * 3600, 3);
      setTimeout(crackle, 90 + Math.random() ** 2 * 1500);
    };
    crackle();
    this.#playCarol();
  }

  /** A slow music box somewhere in the lobby, heard through the window. */
  #playCarol = () => {
    const ctx = this.#ctx;
    if (!ctx) return;
    const beat = 0.74;
    const start = this.#now(1);
    let t = start;
    for (const [note, beats] of SILENT_NIGHT) {
      this.#pluck(this.#lobby, t + Math.random() * 0.012, midi(note + 12), 0.2, 2.6);
      t += beats * beat;
    }
    let b = start;
    for (const [note, beats] of SILENT_NIGHT_BASS) {
      this.#pluck(this.#lobby, b, midi(note + 12), 0.1, 2.8);
      this.#pluck(this.#lobby, b + beat, midi(note + 19), 0.06, 2);
      this.#pluck(this.#lobby, b + beat * 2, midi(note + 24), 0.06, 2);
      b += beats * beat;
    }
    this.#carolTimer = window.setTimeout(this.#playCarol, (t - ctx.currentTime + 14) * 1000);
  };

  /** One tooth of a music box. */
  #pluck(out: AudioNode, t: number, frequency: number, level: number, decay: number) {
    this.#tone(out, t, frequency, level, decay);
    this.#tone(out, t, frequency * 2.004, level * 0.32, decay * 0.55);
    this.#tone(out, t, frequency * 5.42, level * 0.12, decay * 0.12);
    this.#hiss(out, t, level * 0.09, 0.015, 5200, 1.5);
  }

  /** Lowers the lobby music and the air while something important happens. */
  duck(level: number, seconds = 0.6) {
    if (!this.#ctx) return;
    this.#lobby.gain.setTargetAtTime(level, this.#ctx.currentTime, seconds / 3);
  }

  // ------------------------------------------------------------ things in the room

  #play(work: (t: number) => void) {
    if (this.#ctx && this.running) work(this.#now());
  }

  tick(at: Vec3) {
    this.#play((t) => {
      const out = this.#out(at);
      this.#hiss(out, t, 0.055, 0.012, 3600, 5);
      this.#tone(out, t, 1900, 0.012, 0.02);
    });
  }

  lightSwitch(on: boolean) {
    this.#play((t) => {
      const out = this.#out({ x: -2.15, y: 1.55, z: -3 });
      this.#hiss(out, t, 0.5, 0.02, on ? 2600 : 1900, 2);
      this.#tone(out, t, on ? 320 : 240, 0.4, 0.05, { to: 120 });
      this.#hiss(out, t + 0.045, 0.7, 0.03, on ? 3400 : 2400, 2);
      this.#tone(out, t + 0.045, on ? 420 : 300, 0.3, 0.06, { to: 150 });
      if (on) for (let i = 0; i < 6; i++) this.#hiss(this.#out({ x: 0, y: 2.5, z: 0.4 }), t + 0.12 + i * 0.05, 0.09, 0.12, 900 + i * 130, 1.2, { attack: 0.02, to: 300 });
      else this.#hiss(this.#out({ x: 0, y: 2.5, z: 0.4 }), t + 0.08, 0.12, 0.4, 1500, 0.7, { attack: 0.03, to: 300 });
    });
  }

  buttonPress() {
    this.#play((t) => {
      const out = this.#out({ x: 2.1, y: 1.6, z: -3 });
      this.#tone(out, t, 190, 0.7, 0.09, { to: 80 });
      this.#hiss(out, t, 0.4, 0.03, 1500, 1.4);
      this.#hiss(out, t + 0.16, 0.22, 0.03, 2300, 2);
      // Somewhere far away in the lobby a bell answers.
      for (let i = 0; i < 9; i++) this.#bellTone("lobby", t + 0.35 + i * 0.075, 1180 + (i % 2) * 90, 0.34, 0.5);
    });
  }

  #bellTone(at: Vec3 | "lobby", t: number, frequency: number, level: number, decay: number) {
    const out = this.#out(at);
    for (const [ratio, amount, length] of [[1, 1, 1], [2.76, 0.5, 0.6], [5.4, 0.3, 0.32], [8.9, 0.14, 0.16]]) this.#tone(out, t, frequency * ratio, level * amount, decay * length);
  }

  deskBell() {
    this.#play((t) => {
      this.#hiss(this.#out({ x: -3.4, y: 1.4, z: 0.5 }), t, 0.2, 0.01, 4000, 2);
      this.#bellTone({ x: -3.4, y: 1.5, z: 0.5 }, t, 2150, 0.3, 2.4);
    });
  }

  crystals(strength = 1) {
    this.#play((t) => {
      for (let i = 0; i < 9; i++) this.#bellTone({ x: 0, y: 2.4, z: 0.4 }, t + Math.random() * 0.6, 2600 + Math.random() * 3400, 0.035 * strength, 0.5 + Math.random() * 0.8);
    });
  }

  drawer(open: boolean, at: Vec3) {
    this.#play((t) => this.#hiss(this.#out(at), t, 0.16, 0.16, open ? 900 : 1400, 1.1, { attack: 0.05, to: open ? 1700 : 700 }));
  }

  page() {
    this.#play((t) => {
      const out = this.#out();
      this.#hiss(out, t, 0.1, 0.22, 1700, 0.7, { attack: 0.07, to: 4200 });
      this.#hiss(out, t + 0.2, 0.07, 0.08, 900, 0.9);
    });
  }

  stamp() {
    this.#play((t) => {
      const out = this.#out();
      this.#tone(out, t, 150, 0.55, 0.12, { to: 60 });
      this.#hiss(out, t, 0.25, 0.05, 700, 0.8);
      this.#bellTone({ x: -3.4, y: 1.5, z: 0.5 }, t + 0.16, 1760, 0.13, 1.6);
      this.#bellTone({ x: -3.4, y: 1.5, z: 0.5 }, t + 0.3, 2637, 0.11, 1.8);
    });
  }

  refuse() {
    this.#play((t) => {
      const out = this.#out();
      this.#tone(out, t, 196, 0.16, 0.16, { type: "triangle" });
      this.#tone(out, t + 0.14, 165, 0.16, 0.24, { type: "triangle" });
    });
  }

  hover() {
    this.#play((t) => this.#tone(this.#out(), t, 1320, 0.012, 0.05));
  }

  knock(at: Vec3) {
    this.#play((t) => {
      for (const d of [0, 0.13]) {
        this.#tone(this.#out(at), t + d, 330, 0.3, 0.07, { to: 170 });
        this.#hiss(this.#out(at), t + d, 0.16, 0.03, 900, 1.3);
      }
    });
  }

  porcelain() {
    this.#play((t) => {
      this.#bellTone({ x: 2.75, y: 1, z: -1.95 }, t, 1480, 0.12, 0.7);
      for (let i = 0; i < 4; i++) this.#tone(this.#out({ x: 2.75, y: 0.9, z: -1.95 }), t + 0.12 + i * 0.09 + Math.random() * 0.05, 500 + Math.random() * 300, 0.09, 0.09, { to: 1200 });
    });
  }

  squeak() {
    this.#play((t) => {
      const out = this.#out({ x: 1.95, y: 0.4, z: 1.2 });
      this.#tone(out, t, 2300, 0.05, 0.12, { to: 3100, attack: 0.02 });
      this.#tone(out, t + 0.16, 2900, 0.04, 0.2, { to: 1900, attack: 0.03 });
      this.#hiss(out, t + 0.5, 0.05, 0.7, 1100, 0.8, { attack: 0.35, to: 600 });
    });
  }

  step(wood = true) {
    this.#play((t) => {
      const out = this.#out();
      const lift = 0.8 + Math.random() * 0.4;
      this.#hiss(out, t, wood ? 0.045 : 0.03, 0.05, (wood ? 620 : 300) * lift, 1.1);
      this.#tone(out, t, (wood ? 170 : 110) * lift, 0.05, 0.05, { to: 80 });
    });
  }

  // ------------------------------------------------------------ the night porter

  /** One heavy step in the lobby. `near` goes from 0 (far away) to 1 (right outside). */
  thud(near: number) {
    this.#play((t) => {
      const out = this.#out({ x: -1.5 + near * 1.5, y: 0.5, z: -4 });
      this.#tone(out, t, 74, 0.7 + near * 1.5, 0.5 + near * 0.25, { to: 27, glide: 0.28, attack: 0.008 });
      this.#tone(out, t, 190, 0.12 + near * 0.42, 0.16, { to: 84, attack: 0.004 }); // small speakers cannot play the deep part
      this.#hiss(out, t, 0.2 + near * 0.55, 0.3, 160, 0.6, { brown: true, type: "lowpass" });
      this.#hiss(this.#out({ x: 1, y: 3.3, z: 0 }), t + 0.05, 0.03 + near * 0.07, 0.5, 3300, 0.8, { attack: 0.06 });
    });
  }

  fur() {
    this.#play((t) => this.#hiss(this.#out({ x: 0, y: 1.8, z: -3.4 }), t, 0.32, 1.3, 520, 0.5, { attack: 0.35, to: 950 }));
  }

  setPurr(level: number) {
    const ctx = this.#ctx;
    if (!ctx || !this.running) return;
    if (!this.#purr) {
      if (level <= 0) return;
      // Air pushed in pulses, about 26 a second, a little faster when breathing in.
      const src = ctx.createBufferSource();
      src.buffer = this.#brown;
      src.loop = true;
      const low = ctx.createBiquadFilter();
      low.type = "lowpass";
      low.frequency.value = 620;
      const pulse = ctx.createGain();
      pulse.gain.value = 0.45;
      const motor = ctx.createOscillator();
      motor.type = "sawtooth";
      motor.frequency.value = 26;
      const motorDepth = ctx.createGain();
      motorDepth.gain.value = 0.5;
      const breath = ctx.createOscillator();
      breath.frequency.value = 0.42;
      const breathPitch = ctx.createGain();
      breathPitch.gain.value = 3;
      breath.connect(breathPitch).connect(motor.frequency);
      const swell = ctx.createGain();
      swell.gain.value = 0.8;
      const breathDepth = ctx.createGain();
      breathDepth.gain.value = 0.28;
      breath.connect(breathDepth).connect(swell.gain);
      const body = ctx.createOscillator();
      body.type = "triangle";
      body.frequency.value = 52;
      const bodyLevel = ctx.createGain();
      bodyLevel.gain.value = 0.35;
      motor.connect(motorDepth).connect(pulse.gain);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(low).connect(pulse);
      body.connect(bodyLevel).connect(pulse);
      pulse.connect(swell).connect(gain).connect(this.#out({ x: 0, y: 1.6, z: -3.2 }));
      const nodes = [src, motor, breath, body];
      nodes.forEach((n) => n.start());
      this.#purr = { gain, stop: () => nodes.forEach((n) => n.stop()) };
    }
    const { gain, stop } = this.#purr;
    gain.gain.setTargetAtTime(level, ctx.currentTime, 0.35);
    if (level <= 0) {
      this.#purr = null;
      setTimeout(stop, 2500);
    }
  }

  /** "Mrrp?" A buzzing source through two moving formants. */
  meow() {
    this.#play((t) => {
      const ctx = this.#ctx!;
      const out = this.#out({ x: 0, y: 1.6, z: -3.2 });
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      const f = osc.frequency;
      f.setValueAtTime(190, t);
      f.linearRampToValueAtTime(230, t + 0.18);
      f.exponentialRampToValueAtTime(470, t + 0.42);
      f.exponentialRampToValueAtTime(395, t + 0.75);
      const roll = ctx.createGain();
      roll.gain.setValueAtTime(0.5, t);
      roll.gain.setValueAtTime(1, t + 0.24);
      const flutter = ctx.createOscillator();
      flutter.frequency.value = 27;
      const flutterDepth = ctx.createGain();
      flutterDepth.gain.setValueAtTime(0.5, t);
      flutterDepth.gain.linearRampToValueAtTime(0, t + 0.28);
      flutter.connect(flutterDepth).connect(roll.gain);
      const shape = ctx.createGain();
      shape.gain.setValueAtTime(0.0001, t);
      shape.gain.linearRampToValueAtTime(1.1, t + 0.05);
      shape.gain.linearRampToValueAtTime(2.1, t + 0.38);
      shape.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
      osc.connect(roll);
      for (const [from, to, q, level] of [[420, 950, 5, 1], [1300, 2100, 7, 0.55], [2900, 3300, 8, 0.2]]) {
        const formant = ctx.createBiquadFilter();
        formant.type = "bandpass";
        formant.Q.value = q;
        formant.frequency.setValueAtTime(from, t);
        formant.frequency.linearRampToValueAtTime(to, t + 0.4);
        formant.frequency.linearRampToValueAtTime(from * 1.2, t + 0.85);
        const g = ctx.createGain();
        g.gain.value = level;
        roll.connect(formant).connect(g).connect(shape);
      }
      shape.connect(out);
      osc.start(t);
      flutter.start(t);
      osc.stop(t + 0.95);
      flutter.stop(t + 0.95);
    });
  }

  windowOpens(open: boolean) {
    this.#play((t) => {
      const out = this.#out({ x: 0, y: 1.8, z: -3.1 });
      this.#hiss(out, t, 0.25, 0.03, 1800, 2);
      this.#tone(out, t + 0.05, open ? 480 : 620, 0.05, 0.5, { type: "sawtooth", to: open ? 720 : 430, attack: 0.1 });
      if (open) this.#hiss(out, t + 0.1, 0.26, 2.2, 500, 0.6, { attack: 0.5, to: 900 });
      else {
        this.#tone(out, t + 0.5, 140, 0.4, 0.12, { to: 70 });
        this.#hiss(out, t + 0.5, 0.2, 0.05, 900, 1);
      }
    });
  }

  giftDown() {
    this.#play((t) => {
      const out = this.#out({ x: 0, y: 0.2, z: -1.35 });
      this.#tone(out, t, 120, 0.6, 0.18, { to: 55 });
      this.#hiss(out, t, 0.2, 0.1, 1200, 0.8);
      this.#hiss(out, t + 0.12, 0.08, 0.25, 4200, 1, { attack: 0.05 });
    });
  }

  giftShake(i: number) {
    this.#play((t) => {
      const out = this.#out({ x: 0, y: 0.4, z: -1.35 });
      this.#hiss(out, t, 0.16, 0.07, 1500 + i * 220, 1.4);
      this.#bellTone({ x: 0, y: 0.4, z: -1.35 }, t + 0.02, 2900 + i * 280, 0.05, 0.3);
    });
  }

  giftOpens() {
    this.#play((t) => {
      const out = this.#out({ x: 0, y: 0.8, z: -1.35 });
      this.#tone(out, t, 260, 0.6, 0.16, { to: 900, attack: 0.004 });
      this.#hiss(out, t, 0.5, 0.35, 1900, 0.5, { to: 6500 });
      for (let i = 0; i < 26; i++) this.#pluck(out, t + 0.05 + i * 0.045, midi([72, 76, 79, 84, 88, 91, 96][i % 7] + (i > 13 ? 12 : 0)), 0.075, 0.9);
    });
  }

  /** The music that comes out of the gift. Returns its length in seconds. */
  jingle(): number {
    const beat = 0.3;
    const length = JINGLE_BELLS.reduce((sum, [, b]) => sum + b, 0) * beat;
    this.#play((t0) => {
      this.stopMusic();
      const out = (this.#music = this.#out({ x: 0, y: 1.4, z: -0.6 }));
      for (let round = 0; round < 2; round++) {
        let t = t0 + round * length;
        for (const [note, beats] of JINGLE_BELLS) {
          this.#pluck(out, t, midi(note + 12), 0.21, 1.3);
          if (round) this.#pluck(out, t, midi(note + 24), 0.07, 0.9);
          t += beats * beat;
        }
        const chords = [60, 60, 60, 60, 65, 60, 67, 60];
        for (let bar = 0; bar < 8; bar++) {
          const at = t0 + round * length + bar * 4 * beat;
          for (let q = 0; q < 4; q++) {
            this.#pluck(out, at + q * beat, midi(chords[bar] + [0, 7, 4, 7][q] + (q ? 12 : 0)), 0.085, 0.9);
            // Sleigh bells on every beat, lighter in between.
            for (const [d, level] of [[0, 0.09], [0.5, 0.045]]) this.#hiss(out, at + (q + d) * beat, level, 0.09, 7600, 3);
          }
        }
      }
    });
    return length * 2;
  }

  stopMusic() {
    if (this.#ctx) this.#music?.gain.setTargetAtTime(0, this.#ctx.currentTime, 0.15);
    this.#music = null;
  }

  sparkle() {
    this.#play((t) => {
      const out = this.#out({ x: 0, y: 2, z: 0 });
      for (let i = 0; i < 12; i++) this.#tone(out, t + i * 0.07, midi(100 - i * 2 + (i % 3) * 5), 0.03, 0.7);
    });
  }
}
