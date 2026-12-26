import { clamp } from "./util";

/** "Auld Lang Syne" (traditional) for music box: [semitones above C5, beats]. */
const TUNE: [number, number][] = [
  [-5, 1], [0, 1.5], [0, 0.5], [0, 1], [4, 1], [2, 1.5], [0, 0.5], [2, 1], [4, 1], [0, 1.5], [0, 0.5], [4, 1], [7, 1], [9, 3],
  [9, 1], [7, 1.5], [4, 0.5], [4, 1], [0, 1], [2, 1.5], [0, 0.5], [2, 1], [4, 1], [0, 1.5], [-3, 0.5], [-3, 1], [-5, 1], [0, 3],
  [9, 1], [7, 1.5], [4, 0.5], [4, 1], [0, 1], [2, 1.5], [0, 0.5], [2, 1], [9, 1], [7, 1.5], [4, 0.5], [4, 1], [7, 1], [9, 3],
  [12, 1], [7, 1.5], [4, 0.5], [4, 1], [0, 1], [2, 1.5], [0, 0.5], [2, 1], [4, 1], [0, 1.5], [-3, 0.5], [-3, 1], [-5, 1], [0, 3],
];
const CHORDS = [0, -5, -7, 0, 0, -5, -7, 0, 0, -5, 0, -7, 0, -5, -7, 0];

/** Every sound is synthesised here; there are no audio files. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private hall!: ConvolverNode;
  private noise!: AudioBuffer;
  private music!: GainNode;
  private windGain!: GainNode;
  private windTone!: BiquadFilterNode;
  private purrGain!: GainNode;
  private fireGain!: GainNode;
  private timer = 0;
  private nextNote = 0;
  private note = 0;
  private bar = 0;
  tempo = 1;
  playing = true;
  muted = false;

  /** Browsers only allow sound after a click. */
  start() {
    if (this.ctx) return void this.ctx.resume();
    let c: AudioContext;
    try {
      c = new AudioContext();
    } catch {
      return;
    }
    this.ctx = c;
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -12; limit.ratio.value = 8;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(limit).connect(c.destination);
    this.hall = c.createConvolver();
    const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch);
      for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 3.2);
    }
    this.hall.buffer = ir;
    const wet = c.createGain();
    wet.gain.value = 0.32;
    this.hall.connect(wet).connect(this.master);

    this.music = c.createGain();
    this.music.gain.value = 0.20;
    this.music.connect(this.master);
    this.music.connect(this.hall);

    const loop = (type: BiquadFilterType, freq: number, q: number, gain: number) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = gain;
      s.connect(f).connect(g).connect(this.master);
      s.start(0, Math.random() * 2);
      return [f, g] as const;
    };
    [this.windTone, this.windGain] = loop("bandpass", 320, 0.7, 0.03);
    [, this.fireGain] = loop("lowpass", 240, 0.4, 0.09);

    // Purring: a low growl opened and closed 23 times a second.
    const [, purr] = loop("lowpass", 170, 1.2, 0);
    this.purrGain = c.createGain();
    this.purrGain.gain.value = 0;
    purr.disconnect(); purr.gain.value = 0.55;
    const lfo = c.createOscillator(), depth = c.createGain(), tone = c.createOscillator(), tg = c.createGain();
    lfo.type = "sawtooth"; lfo.frequency.value = 23; depth.gain.value = 0.5; lfo.connect(depth).connect(purr.gain); lfo.start();
    tone.frequency.value = 46; tg.gain.value = 0.28; tone.connect(tg).connect(this.purrGain); tone.start();
    purr.connect(this.purrGain).connect(this.master);

    this.nextNote = c.currentTime + 0.6;
    this.timer = window.setInterval(() => this.tick(), 60);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.08);
  }

  dispose() {
    clearInterval(this.timer);
    void this.ctx?.close();
  }

  /** Continuous levels, set every frame. */
  ambience(outside: number, storm: number, purr: number, fire: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0.018 + outside * 0.05 + storm * 0.30, t, 0.3);
    this.windTone.frequency.setTargetAtTime(300 + storm * 500 + Math.sin(t * 0.4) * 90, t, 0.3);
    this.purrGain.gain.setTargetAtTime(purr, t, 0.4);
    this.fireGain.gain.setTargetAtTime(0.09 * fire, t, 0.2);
    this.music.gain.setTargetAtTime(this.playing ? 0.20 * (1 - outside * 0.65) : 0, t, 0.12);
    if (Math.random() < 0.055 * fire) this.crack(0.03 + Math.random() * 0.09 * fire);
  }

  private tick() {
    const c = this.ctx!;
    if (c.state !== "running") return;
    if (this.nextNote < c.currentTime - 1) this.nextNote = c.currentTime + 0.1;
    while (this.nextNote < c.currentTime + 0.25) {
      const [n, beats] = TUNE[this.note];
      const beat = 0.62 / this.tempo;
      this.pluck(523.25 * 2 ** (n / 12), this.nextNote, 0.9);
      if (beats >= 1 && this.note % 2 === 0) this.pluck(523.25 * 2 ** ((n - 12) / 12), this.nextNote + 0.012, 0.25);
      if (this.note % 4 === 1) {
        const r = CHORDS[this.bar++ % CHORDS.length];
        [r - 12, r - 5, r].forEach((k, i) => this.pluck(261.63 * 2 ** (k / 12), this.nextNote + i * beat * 0.5, 0.35));
      }
      this.nextNote += beats * beat;
      this.note = (this.note + 1) % TUNE.length;
      if (this.note === 0) { this.bar = 0; this.nextNote += beat * 3; }
    }
  }

  private pluck(freq: number, when: number, vel: number) {
    const c = this.ctx!;
    for (const [m, g, d] of [[1, 0.5, 1.9], [2.76, 0.10, 0.5], [5.4, 0.05, 0.16]]) {
      const o = c.createOscillator(), a = c.createGain();
      o.frequency.value = freq * m * (1 + (Math.random() - 0.5) * 0.002);
      a.gain.setValueAtTime(0, when);
      a.gain.linearRampToValueAtTime(g * vel, when + 0.004);
      a.gain.exponentialRampToValueAtTime(0.0001, when + d);
      o.connect(a).connect(this.music);
      o.start(when); o.stop(when + d + 0.05);
    }
  }

  private hit(o: { type?: BiquadFilterType; freq: number; to?: number; q?: number; gain: number; dur: number; delay?: number; attack?: number; hall?: number }) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + (o.delay ?? 0), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = o.type ?? "lowpass"; f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.freq, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.gain, t + (o.attack ?? 0.003));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    s.connect(f).connect(g).connect(this.master);
    if (o.hall) g.connect(this.hall);
    s.start(t, Math.random() * 2); s.stop(t + o.dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, o: { to?: number; type?: OscillatorType; delay?: number; attack?: number; hall?: boolean } = {}) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + (o.delay ?? 0), s = c.createOscillator(), g = c.createGain();
    s.type = o.type ?? "sine";
    s.frequency.setValueAtTime(freq, t);
    if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + (o.attack ?? 0.003));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(g).connect(this.master);
    if (o.hall) g.connect(this.hall);
    s.start(t); s.stop(t + dur + 0.05);
  }

  private crack(gain: number) {
    this.hit({ type: "bandpass", freq: 900 + Math.random() * 2600, q: 2, gain, dur: 0.03 + Math.random() * 0.05 });
  }
  click(on = true) {
    this.hit({ type: "bandpass", freq: on ? 2600 : 1900, q: 3, gain: 0.5, dur: 0.035 });
    this.tone(on ? 340 : 260, 0.05, 0.12);
  }
  press() {
    this.tone(120, 0.14, 0.5, { to: 60 });
    this.hit({ type: "bandpass", freq: 1500, q: 2, gain: 0.5, dur: 0.05 });
  }
  bell(gain = 0.22) {
    for (const [m, g, d] of [[1, 1, 1.8], [2.01, 0.5, 1.2], [3.02, 0.35, 0.7], [5.1, 0.15, 0.3]]) this.tone(2093 * m, d, gain * g, { hall: true });
  }
  page() {
    this.hit({ type: "highpass", freq: 1800, to: 5000, gain: 0.10, dur: 0.22, attack: 0.08 });
  }
  door() {
    this.tone(150, 0.35, 0.08, { to: 210, type: "sawtooth", attack: 0.08 });
    this.hit({ freq: 500, gain: 0.3, dur: 0.18 });
  }
  step(snow: boolean) {
    if (snow) this.hit({ type: "bandpass", freq: 1700 + Math.random() * 600, q: 0.9, gain: 0.085, dur: 0.15, attack: 0.03 });
    else this.hit({ freq: 210 + Math.random() * 80, gain: 0.24, dur: 0.09 });
  }
  pop() {
    this.tone(260, 0.09, 0.7, { to: 90 });
    this.hit({ type: "bandpass", freq: 1100, q: 1, gain: 0.8, dur: 0.07, hall: 0.4 });
    this.hit({ type: "highpass", freq: 5200, gain: 0.07, dur: 1.8, delay: 0.08 });
  }
  scratch() {
    this.hit({ type: "bandpass", freq: 700, to: 3600, q: 4, gain: 0.5, dur: 0.22 });
  }
  /** A paw the size of a church against the sky. */
  thump(gain = 1) {
    this.tone(58, 1.5, 0.9 * gain, { to: 26 });
    this.hit({ freq: 420, to: 60, gain: 0.9 * gain, dur: 0.7, hall: 1 });
    for (const f of [1320, 1987, 2790]) this.tone(f, 2.4, 0.028 * gain, { hall: true });
    this.rattle(0.12 * gain);
  }
  rattle(gain = 0.1) {
    for (let i = 0; i < 9; i++) this.tone(2400 + Math.random() * 3200, 0.12, gain * 0.35 * Math.random(), { delay: 0.05 + Math.random() * 0.5 });
  }
  rumble(dur: number, gain = 0.5) {
    this.hit({ freq: 90, to: 50, gain, dur, attack: dur * 0.4 });
    this.tone(34, dur, gain * 0.6, { attack: dur * 0.4 });
  }
  /** Mrrow, two octaves too low. */
  meow() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, o = c.createOscillator(), g = c.createGain(), dur = 1.7;
    o.type = "sawtooth";
    o.frequency.setValueCurveAtTime(new Float32Array([92, 128, 168, 176, 160, 128, 96]), t, dur);
    const trill = c.createOscillator(), tg = c.createGain();
    trill.frequency.value = 24; tg.gain.setValueAtTime(18, t); tg.gain.linearRampToValueAtTime(0, t + 0.55);
    trill.connect(tg).connect(o.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.42, t + 0.25); g.gain.setValueAtTime(0.42, t + 1.0); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    for (const [curve, q, level] of [[[300, 620, 860, 700, 380], 5, 1], [[1700, 1900, 1300, 1000, 760], 7, 0.5]] as const) {
      const f = c.createBiquadFilter(), v = c.createGain();
      f.type = "bandpass"; f.Q.value = q; v.gain.value = level;
      f.frequency.setValueCurveAtTime(new Float32Array(curve), t, dur);
      o.connect(f).connect(v).connect(g);
    }
    g.connect(this.master); g.connect(this.hall);
    o.start(t); trill.start(t); o.stop(t + dur); trill.stop(t + dur);
  }
  chime() {
    for (const [m, g, d] of [[0.5, 0.5, 5], [1, 0.8, 4.2], [1.19, 0.4, 3], [1.5, 0.3, 2.4], [2, 0.35, 2], [2.74, 0.16, 1.1]])
      this.tone(196 * m, d, g * 0.22, { hall: true });
    this.hit({ freq: 1200, gain: 0.12, dur: 0.08 });
  }
  firework(distance = 1) {
    const g = clamp(1.1 - distance * 0.5, 0.2, 1);
    this.tone(500 + Math.random() * 300, 0.5, 0.025, { to: 1700, delay: 0 });
    this.tone(90, 0.7, 0.55 * g, { to: 32, delay: 0.05 });
    this.hit({ freq: 900, to: 110, gain: 0.55 * g, dur: 0.9, hall: 0.8 });
    for (let i = 0; i < 14; i++) this.hit({ type: "bandpass", freq: 2500 + Math.random() * 3000, q: 3, gain: 0.07 * g, dur: 0.04, delay: 0.5 + Math.random() * 1.1 });
  }
}
