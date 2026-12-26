import { generator, clamp, TAU } from "./primitives";

// The entire score and soundscape are synthesized in this page. No recording or sample bank.
const pitch = (note: number) => 440 * Math.pow(2, (note - 69) / 12);
const motif = [
  [0, 62, 1],
  [0.51, 69, 0.68],
  [1.53, 72, 0.45],
  [3.08, 74, 0.87],
  [4.39, 70, 0.52],
  [6.23, 69, 0.8],
  [6.82, 65, 0.53],
  [8.41, 62, 0.88],
  [9.16, 57, 0.43],
  [12.67, 60, 0.62],
  [13.12, 62, 0.66],
  [13.47, 65, 0.73],
  [15.53, 69, 0.79],
  [17.39, 77, 0.54],
  [18.14, 74, 0.63],
  [19.87, 69, 0.74],
  [22.42, 65, 0.53],
  [23.14, 62, 0.79],
  [26.32, 50, 0.48],
  [26.92, 57, 0.49],
  [28.37, 62, 0.64],
];

export class SuiteSound {
  private ctx: AudioContext;
  private master: GainNode;
  private music: GainNode;
  private echo: ConvolverNode;
  private wind: GainNode;
  private noise: AudioBuffer;
  private notes = new Map<number, AudioBuffer>();
  private rnd = generator(95843);
  private on = false;
  private next = 0;
  private sequence = 0;
  private start = 0;
  private chimeAt = 0;
  private outside = false;
  private lastShow = -1;

  constructor() {
    const c = (this.ctx = new AudioContext());
    const master = (this.master = c.createGain());
    master.gain.value = 0;
    const dynamics = c.createDynamicsCompressor();
    dynamics.threshold.value = -17;
    dynamics.knee.value = 20;
    dynamics.ratio.value = 4;
    master.connect(dynamics);
    dynamics.connect(c.destination);
    this.music = c.createGain();
    this.music.connect(master);
    this.music.gain.value = 0.86;
    const impulse = c.createBuffer(2, c.sampleRate * 3, c.sampleRate);
    for (let k = 0; k < 2; k++) {
      const data = impulse.getChannelData(k);
      let smooth = 0;
      for (let i = 0; i < data.length; i++) {
        smooth = smooth * 0.43 + this.rnd() - 0.5;
        data[i] = smooth * Math.exp((-i / c.sampleRate) * 2.53) * Math.min(1, i / 658);
      }
    }
    this.echo = c.createConvolver();
    this.echo.buffer = impulse;
    const wet = c.createGain();
    wet.gain.value = 0.32;
    this.echo.connect(wet);
    wet.connect(master);

    this.noise = c.createBuffer(1, c.sampleRate * 5, c.sampleRate);
    const noise = this.noise.getChannelData(0);
    for (let i = 0; i < noise.length; i++) noise[i] = this.rnd() * 2 - 1;
    // Quiet wind, with a filtered higher layer that opens up on the veranda.
    this.wind = c.createGain();
    this.wind.gain.value = 0.056;
    this.wind.connect(master);
    for (const [pan, hz, frequency] of [
      [-0.74, 520, 0.131],
      [0.81, 783, 0.097],
    ]) {
      const air = c.createBufferSource();
      air.buffer = this.noise;
      air.loop = true;
      const filter = c.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = hz;
      filter.Q.value = 0.91;
      const lfo = c.createOscillator();
      lfo.frequency.value = frequency;
      const mod = c.createGain();
      mod.gain.value = hz * 0.42;
      lfo.connect(mod);
      mod.connect(filter.frequency);
      lfo.start();
      const spatial = c.createStereoPanner();
      spatial.pan.value = pan;
      air.connect(filter);
      filter.connect(spatial);
      spatial.connect(this.wind);
      air.start(0, this.rnd() * 3);
    }
  }
  enable(active: boolean) {
    const c = this.ctx;
    this.on = active;
    if (active) {
      void c.resume().catch(() => {});
      this.start = c.currentTime + 0.04;
      this.next = 0;
      this.sequence = 0;
      this.chimeAt = this.start + 9;
      this.bell(880, 0.038, 0.3, 0);
    }
    this.master.gain.cancelScheduledValues(c.currentTime);
    this.master.gain.setTargetAtTime(active ? 0.71 : 0, c.currentTime, 0.06);
  }
  private stereo(source: AudioNode, pan: number, reverb = true, score = false) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    source.connect(p);
    p.connect(score ? this.music : this.master);
    if (reverb) p.connect(this.echo);
  }
  private pluck(note: number, when: number, strength: number, pan: number) {
    const c = this.ctx;
    // Fractional delay string with a dispersive bridge and an evolving low-pass response.
    if (!this.notes.has(note)) {
      const rate = c.sampleRate,
        f = pitch(note),
        period = rate / f - 0.5,
        whole = Math.floor(period),
        frac = period - whole;
      const buffer = c.createBuffer(1, Math.round(rate * 5.5), rate);
      const data = buffer.getChannelData(0);
      let previous = 0,
        average = 0;
      for (let i = 0; i < data.length; i++) {
        let v: number;
        if (i <= whole + 1) {
          v =
            0.63 * Math.sin((TAU * i) / period) +
            0.16 * Math.sin((3 * TAU * i) / period) +
            0.39 * (this.rnd() - 0.5);
        } else {
          const delayed = data[i - whole] * (1 - frac) + data[i - whole - 1] * frac;
          v = (delayed * 0.514 + previous * 0.486) * 0.9972;
          previous = delayed;
        }
        average = 0.02 * v + 0.98 * average;
        data[i] = v - average * 0.022;
        if (i < whole + 2) previous = v;
      }
      for (let i = 0; i < data.length; i++) {
        const t = i / rate;
        data[i] =
          (data[i] + 0.149 * Math.sin(t * f * TAU * 2.002) * Math.exp(-1.74 * t)) *
          Math.min(1, t / 0.005) *
          Math.exp(-0.64 * t);
      }
      this.notes.set(note, buffer);
    }
    const string = c.createBufferSource();
    string.buffer = this.notes.get(note)!;
    string.playbackRate.value = 0.996 + this.rnd() * 0.008;
    const amp = c.createGain();
    amp.gain.value = 0.194 * strength;
    string.connect(amp);
    this.stereo(amp, pan, true, true);
    string.start(when);
  }
  private bell(f: number, amount: number, pan: number, delay = 0, temple = false) {
    const start = this.ctx.currentTime + delay;
    const partials = temple
      ? [
          [1, 1, 5.7],
          [1.015, 0.41, 6],
          [1.513, 0.28, 4.8],
          [2.132, 0.21, 4.6],
          [2.978, 0.09, 3.8],
          [4.13, 0.12, 1.08],
        ]
      : [
          [1, 1, 1.73],
          [2.73, 0.31, 1.13],
          [3.95, 0.16, 0.71],
          [5.44, 0.041, 0.34],
        ];
    for (const [ratio, intensity, duration] of partials) {
      const oscillator = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      oscillator.frequency.setValueAtTime(f * ratio * 1.004, start);
      oscillator.frequency.exponentialRampToValueAtTime(f * ratio, start + 0.18);
      gain.gain.setValueAtTime(0.00001, start);
      gain.gain.linearRampToValueAtTime(amount * intensity, start + (temple ? 0.027 : 0.008));
      gain.gain.exponentialRampToValueAtTime(0.00001, start + duration);
      oscillator.connect(gain);
      this.stereo(gain, pan);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.04);
    }
  }
  private hit(f: number, amplitude: number, duration: number, pan = 0, delay = 0, attack = 0.004) {
    const c = this.ctx,
      at = c.currentTime + delay;
    const source = c.createBufferSource();
    source.buffer = this.noise;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = f;
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.00001, at);
    gain.gain.linearRampToValueAtTime(amplitude, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.00001, at + duration);
    source.connect(filter);
    filter.connect(gain);
    this.stereo(gain, pan);
    source.start(at, this.rnd() * 1.1);
    source.stop(at + duration + 0.014);
  }
  click(deep = false) {
    if (!this.on) return;
    this.hit(deep ? 657 : 2320, 0.43, 0.095, deep ? 0.29 : -0.32);
    this.hit(deep ? 431 : 1458, 0.25, 0.114, deep ? 0.29 : -0.32, 0.063);
    if (deep) {
      this.bell(111.11, 0.146, 0, 0.32, true);
      this.hit(1129, 0.094, 2.99, -0.112, 0.16, 0.93);
      for (const [i, n] of [57, 62, 65, 69, 72, 74, 81].entries())
        this.bell(pitch(n), 0.047, i * 0.21 - 0.68, 0.632 + i * 0.167);
    }
  }
  firework(x: number, size: number) {
    if (!this.on) return;
    const level = clamp(size / 6) * (0.55 + (this.outside ? 0.62 : 0));
    this.hit(161, 0.67 * level, 1.71, x / 53);
    this.hit(940, 0.097 * level, 0.959, x / 53, 0.037);
    this.hit(215, 0.192 * level, 2.21, -x / 81, 0.17);
  }
  step(pan: number) {
    if (!this.on) return;
    this.hit(192, 0.27, 0.194, pan);
    this.hit(717, 0.067, 0.32, pan, 0.023, 0.016);
  }
  frame(balcony: boolean, show: number) {
    if (!this.on) return;
    const now = this.ctx.currentTime;
    if (show >= 16.685 && this.lastShow >= 0 && this.lastShow < 16.685) {
      this.bell(pitch(74), 0.076, -0.34);
      this.bell(pitch(81), 0.061, 0.18, 0.063);
      this.bell(pitch(86), 0.037, -0.19, 0.153);
    }
    this.lastShow = show;
    if (balcony !== this.outside) {
      this.outside = balcony;
      this.wind.gain.setTargetAtTime(balcony ? 0.159 : 0.056, now, 0.45);
      this.music.gain.setTargetAtTime(balcony ? 0.59 : 0.83, now, 0.69);
    }
    if (now > this.chimeAt) {
      this.bell(pitch([81, 84, 86, 89][Math.floor(this.rnd() * 4)]), 0.039, this.rnd() * 1.8 - 0.9);
      this.chimeAt = now + 2.3 + this.rnd() * 15;
    }
    if (this.start + this.sequence * 31 + motif[this.next][0] < now - 2) {
      this.start = now;
      this.next = 0;
      this.sequence = 0;
    }
    while (this.start + this.sequence * 31 + motif[this.next][0] < now + 0.15) {
      const [offset, midi, volume] = motif[this.next++];
      const at = Math.max(now, this.start + this.sequence * 31 + offset);
      this.pluck(midi, at, volume, this.rnd() * 0.58 - 0.29);
      if (show > 0 && show < 17) this.pluck(midi + 12, at + 0.103, volume * 0.58, 0.38);
      if (this.next >= motif.length) {
        this.next = 0;
        this.sequence++;
      }
    }
  }
  visible(active: boolean) {
    if (!active) void this.ctx.suspend().catch(() => {});
    else if (this.on) void this.ctx.resume().catch(() => {});
  }
  dispose() {
    void this.ctx.close();
  }
}
