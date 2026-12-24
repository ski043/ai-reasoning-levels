import { clamp } from "./shared";

/** Every sound is made here from oscillators and noise. Nothing is recorded. */
const E3 = 164.81, A2 = 110;

export class Sound {
  #ctx: AudioContext | null = null;
  #out!: GainNode;
  #sea!: ConvolverNode;
  #hall!: ConvolverNode;
  #noise!: AudioBuffer;
  #works!: GainNode;
  #record!: GainNode;
  #recordOn = false;
  #next = 0;
  #beat = 0;
  #creak = 6;
  #tick = 0;
  muted = false;

  /** Browsers allow sound only after a click or a key; call this from one. */
  wake() {
    if (this.#ctx) { if (this.#ctx.state === "suspended") void this.#ctx.resume(); return; }
    try { this.#ctx = new AudioContext(); } catch { return; }
    const ctx = this.#ctx;
    this.#out = ctx.createGain();
    this.#out.gain.value = this.muted ? 0 : 0.8;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10; limiter.ratio.value = 8;
    const headroom = ctx.createGain(); headroom.gain.value = 0.7;
    limiter.connect(headroom).connect(ctx.destination);
    const floor = ctx.createBiquadFilter(); floor.type = "highpass"; floor.frequency.value = 38;
    this.#out.connect(floor).connect(limiter);
    // Small loudspeakers cannot play the lowest notes. Their overtones let the ear fill them in.
    const low = ctx.createBiquadFilter(), bend = ctx.createWaveShaper(), over = ctx.createBiquadFilter(), hint = ctx.createGain();
    low.type = "lowpass"; low.frequency.value = 130; over.type = "highpass"; over.frequency.value = 150; hint.gain.value = 0.5;
    bend.curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1; return Math.tanh(4 * x + 0.8) - Math.tanh(0.8); });
    floor.connect(low).connect(bend).connect(over).connect(hint).connect(limiter);
    this.#noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = this.#noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.#hall = this.#space(1.1, 3.2, 0.5);
    this.#sea = this.#space(6, 2.1, 0.12);
    this.#ambience();
  }

  mute(on: boolean) {
    this.muted = on;
    if (this.#ctx) this.#out.gain.setTargetAtTime(on ? 0 : 0.8, this.#ctx.currentTime, 0.08);
  }

  #space(seconds: number, decay: number, bright: number) {
    const ctx = this.#ctx!, n = Math.floor(ctx.sampleRate * seconds), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = b.getChannelData(ch); let low = 0;
      for (let i = 0; i < n; i++) { low += (Math.random() * 2 - 1 - low) * (bright + 0.4 * bright * (1 - i / n)); x[i] = low * Math.pow(1 - i / n, decay) * Math.min(1, i / 400); }
    }
    const c = ctx.createConvolver();
    c.buffer = b;
    c.connect(this.#out);
    return c;
  }

  #hiss(filter: BiquadFilterType, frequency: number, q = 1) {
    const s = this.#ctx!.createBufferSource(); s.buffer = this.#noise; s.loop = true;
    const f = this.#ctx!.createBiquadFilter(); f.type = filter; f.frequency.value = frequency; f.Q.value = q;
    s.connect(f);
    return { s, f };
  }

  #ambience() {
    const ctx = this.#ctx!, t = ctx.currentTime;
    const { s, f } = this.#hiss("lowpass", 150, 0.6), g = ctx.createGain(); g.gain.value = 0;
    g.gain.linearRampToValueAtTime(0.32, t + 4); f.connect(g).connect(this.#out); s.start();
    const wash = this.#hiss("bandpass", 420, 0.5), wv = ctx.createGain(); wv.gain.value = 0; wv.gain.linearRampToValueAtTime(0.022, t + 5); wash.f.connect(wv).connect(this.#out); wash.s.start(0, 1.7);
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.06; lg.gain.value = 60; lfo.connect(lg).connect(f.frequency); lfo.start();
    for (const [hz, v] of [[36.7, 0.10], [55, 0.05], [55.4, 0.05]]) { const o = ctx.createOscillator(), a = ctx.createGain(); o.frequency.value = hz; a.gain.value = 0; a.gain.linearRampToValueAtTime(v, t + 6); o.connect(a).connect(this.#out); o.start(); }
    // The turning optic: a soft hum with the wheels in it.
    this.#works = ctx.createGain(); this.#works.gain.value = 0; this.#works.connect(this.#out);
    for (const [hz, v] of [[98, 0.018], [196.5, 0.008]]) { const o = ctx.createOscillator(), a = ctx.createGain(); o.type = "triangle"; o.frequency.value = hz; a.gain.value = v; o.connect(a).connect(this.#works); o.start(); }
    this.#record = ctx.createGain(); this.#record.gain.value = 0;
    const horn = ctx.createBiquadFilter(); horn.type = "bandpass"; horn.frequency.value = 1050; horn.Q.value = 0.55;
    const body = ctx.createBiquadFilter(); body.type = "peaking"; body.frequency.value = 780; body.gain.value = 7; body.Q.value = 1.4;
    this.#record.connect(horn).connect(body); body.connect(this.#out); const wet = ctx.createGain(); wet.gain.value = 0.5; body.connect(wet).connect(this.#hall);
    const crackle = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), x = crackle.getChannelData(0);
    for (let i = 0; i < x.length; i++) x[i] = (Math.random() - 0.5) * 0.03 + (Math.random() < 0.0005 ? (Math.random() - 0.5) * 1.6 : 0);
    const cs = ctx.createBufferSource(); cs.buffer = crackle; cs.loop = true; const cg = ctx.createGain(); cg.gain.value = 0.35; cs.connect(cg).connect(this.#record); cs.start();
  }

  /** Called every frame. */
  update(dt: number, lamp: number) {
    const ctx = this.#ctx;
    if (!ctx || ctx.state !== "running") return;
    this.#works.gain.setTargetAtTime(lamp, ctx.currentTime, 0.4);
    this.#tick -= dt * lamp;
    if (this.#tick < 0) { this.#tick = 0.5; this.#knock(2300, 0.010, 0.012, 9); this.#knock(900, 0.008, 0.02, 5, 0.09); }
    this.#creak -= dt;
    if (this.#creak < 0) { this.#creak = 9 + Math.random() * 22; if (Math.random() < 0.6) this.#groan(); else this.#drip(); }
    this.#play();
  }

  #knock(hz: number, volume: number, length: number, q = 4, delay = 0, wet = 0.4) {
    const ctx = this.#ctx; if (!ctx) return;
    const t = ctx.currentTime + delay, { s, f } = this.#hiss("bandpass", hz, q), g = ctx.createGain();
    g.gain.setValueAtTime(volume * 8, t); g.gain.exponentialRampToValueAtTime(1e-4, t + length);
    f.connect(g); g.connect(this.#out); const w = ctx.createGain(); w.gain.value = wet; g.connect(w).connect(this.#hall);
    s.start(t, Math.random() * 3); s.stop(t + length + 0.05);
  }

  #ring(hz: number, volume: number, length: number, type: OscillatorType = "sine", delay = 0) {
    const ctx = this.#ctx; if (!ctx) return;
    const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = hz;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(volume, t + 0.004); g.gain.exponentialRampToValueAtTime(1e-4, t + length);
    o.connect(g); g.connect(this.#out); g.connect(this.#hall); o.start(t); o.stop(t + length + 0.05);
  }

  /** Iron under four hundred atmospheres. */
  #groan() {
    const ctx = this.#ctx!, t = ctx.currentTime, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), hz = 60 + Math.random() * 70;
    o.type = "sawtooth"; o.frequency.setValueAtTime(hz, t); o.frequency.linearRampToValueAtTime(hz * (0.7 + Math.random() * 0.5), t + 2.4);
    f.type = "bandpass"; f.frequency.value = 280 + Math.random() * 300; f.Q.value = 9;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.7); g.gain.linearRampToValueAtTime(0, t + 2.6);
    o.connect(f).connect(g).connect(this.#sea); o.start(); o.stop(t + 2.7);
  }

  #drip() { const hz = 700 + Math.random() * 500; this.#ring(hz, 0.012, 0.16); this.#ring(hz * 1.7, 0.006, 0.1, "sine", 0.05); }

  switch(on: boolean) {
    this.#knock(on ? 1500 : 1100, 0.10, 0.05, 2); this.#knock(300, 0.16, 0.12, 1.2, 0.012); this.#ring(on ? 2093 : 1568, 0.022, 0.7); this.#ring(on ? 3140 : 2350, 0.010, 0.4);
    if (on) { const ctx = this.#ctx; if (!ctx) return; const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sawtooth"; o.frequency.setValueAtTime(50, t); o.frequency.exponentialRampToValueAtTime(100, t + 1.2); g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(0.03, t + 0.3); g.gain.linearRampToValueAtTime(0, t + 1.6); const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 500; o.connect(f).connect(g).connect(this.#out); o.start(); o.stop(t + 1.7); }
  }
  press() { this.#knock(420, 0.16, 0.07, 1.4); this.#knock(1800, 0.05, 0.03, 3, 0.03); }
  release() { this.#knock(700, 0.09, 0.05, 1.6); this.#ring(1318, 0.014, 0.4); }
  step(run: number) { this.#knock(120 + Math.random() * 50, 0.055 * run, 0.11, 0.8, 0, 0.15); this.#knock(620 + Math.random() * 300, 0.007 * run, 0.05, 1, 0.01, 0.15); }
  page() { const ctx = this.#ctx; if (!ctx) return; const t = ctx.currentTime, { s, f } = this.#hiss("bandpass", 2600, 0.7), g = ctx.createGain(); f.frequency.setValueAtTime(1500, t); f.frequency.linearRampToValueAtTime(4200, t + 0.2); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.10, t + 0.06); g.gain.linearRampToValueAtTime(0.03, t + 0.14); g.gain.linearRampToValueAtTime(0.08, t + 0.2); g.gain.linearRampToValueAtTime(0, t + 0.34); f.connect(g).connect(this.#out); s.start(t, Math.random() * 3); s.stop(t + 0.4); }
  /** The desk bell: something has been written into the book. */
  bell() { [1318.5, 2637, 3322].forEach((hz, i) => this.#ring(hz, 0.05 / (i + 1), 1.8 - i * 0.4)); }
  refuse() { this.#ring(196, 0.07, 0.35, "triangle"); this.#ring(185, 0.07, 0.45, "triangle", 0.12); }

  /** Two notes, E falling to A. Everything in this room that sings, sings these. */
  horn() {
    const ctx = this.#ctx; if (!ctx) return;
    const t = ctx.currentTime + 0.12, g = ctx.createGain(), f = ctx.createBiquadFilter(); f.type = "lowpass"; f.Q.value = 1.2;
    f.frequency.setValueAtTime(260, t); f.frequency.linearRampToValueAtTime(1500, t + 0.35); f.frequency.setValueAtTime(1400, t + 2.5); f.frequency.linearRampToValueAtTime(520, t + 3.9);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.34, t + 0.12); g.gain.setValueAtTime(0.34, t + 2.5); g.gain.linearRampToValueAtTime(0.42, t + 2.7); g.gain.setValueAtTime(0.40, t + 3.5); g.gain.linearRampToValueAtTime(0, t + 4.1);
    for (const [k, type, v] of [[1, "sawtooth", 0.5], [1.006, "sawtooth", 0.4], [0.5, "square", 0.32], [2.003, "sawtooth", 0.16], [0.25, "sine", 0.6]] as [number, OscillatorType, number][]) {
      const o = ctx.createOscillator(), a = ctx.createGain(); o.type = type; a.gain.value = v;
      o.frequency.setValueAtTime(E3 * k * 0.93, t); o.frequency.exponentialRampToValueAtTime(E3 * k, t + 0.16); o.frequency.setValueAtTime(E3 * k, t + 2.5); o.frequency.exponentialRampToValueAtTime(A2 * k, t + 2.72);
      o.connect(a).connect(f); o.start(t); o.stop(t + 4.2);
    }
    const { s, f: air } = this.#hiss("bandpass", 900, 0.8), ag = ctx.createGain(); ag.gain.value = 0.10; air.connect(ag).connect(f); s.start(t); s.stop(t + 4.2);
    f.connect(g); g.connect(this.#out); const w = ctx.createGain(); w.gain.value = 1.1; g.connect(w).connect(this.#sea);
  }

  /** The same two notes, from something with lungs. `near` 0 far, 1 at the glass. `side` -1 left, 1 right. */
  answer(near: number, side: number) {
    const ctx = this.#ctx; if (!ctx) return;
    const t = ctx.currentTime + 0.05, pan = ctx.createStereoPanner(), g = ctx.createGain(), long = 6.4; pan.pan.value = clamp(side, -0.8, 0.8);
    const v = 0.10 + near * 0.18; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 1.1); g.gain.linearRampToValueAtTime(v * 0.7, t + 3.1); g.gain.linearRampToValueAtTime(v, t + 3.8); g.gain.linearRampToValueAtTime(0, t + long);
    const f1 = ctx.createBiquadFilter(); f1.type = "bandpass"; f1.Q.value = 2.4; f1.frequency.setValueAtTime(240, t); f1.frequency.linearRampToValueAtTime(520 + near * 260, t + 2); f1.frequency.linearRampToValueAtTime(210, t + long);
    const f2 = ctx.createBiquadFilter(); f2.type = "lowpass"; f2.frequency.value = 230;
    const wob = ctx.createOscillator(), wg = ctx.createGain(); wob.frequency.value = 4.3; wg.gain.setValueAtTime(0, t); wg.gain.linearRampToValueAtTime(9, t + 2.4); wob.connect(wg); wob.start(t); wob.stop(t + long);
    for (const [k, type, a] of [[1, "sawtooth", 0.5], [0.5, "triangle", 0.9], [1.5, "sine", 0.12], [2, "sine", 0.30], [3.01, "sine", 0.20], [4.02, "sine", 0.10]] as [number, OscillatorType, number][]) {
      const o = ctx.createOscillator(), og = ctx.createGain(); o.type = type; og.gain.value = a; wg.connect(o.detune);
      o.frequency.setValueAtTime(E3 * k * 0.80, t); o.frequency.exponentialRampToValueAtTime(E3 * k, t + 1.3); o.frequency.setValueAtTime(E3 * k, t + 2.8); o.frequency.exponentialRampToValueAtTime(A2 * k, t + 4.2); o.frequency.exponentialRampToValueAtTime(A2 * k * 0.86, t + long);
      o.connect(og); og.connect(f1); if (k <= 1) og.connect(f2); o.start(t); o.stop(t + long);
    }
    f1.connect(g); f2.connect(g); g.connect(pan); const dry = ctx.createGain(); dry.gain.value = 0.25 + near * 0.75; pan.connect(dry).connect(this.#out); const w = ctx.createGain(); w.gain.value = 1.7 - near * 0.5; pan.connect(w).connect(this.#sea);
  }

  /** Water pushed aside by something the size of a street. */
  passing(length: number, volume: number) {
    const ctx = this.#ctx; if (!ctx) return;
    const t = ctx.currentTime, { s, f } = this.#hiss("lowpass", 90, 1), g = ctx.createGain(); f.frequency.linearRampToValueAtTime(260, t + length * 0.5); f.frequency.linearRampToValueAtTime(80, t + length);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(volume, t + length * 0.5); g.gain.linearRampToValueAtTime(0, t + length); f.connect(g); g.connect(this.#out); s.start(t, Math.random()); s.stop(t + length);
  }

  /** A sound felt more than heard, while she is looking. */
  purr(length: number) {
    const ctx = this.#ctx; if (!ctx) return;
    const t = ctx.currentTime, g = ctx.createGain(), am = ctx.createOscillator(), ag = ctx.createGain(), mod = ctx.createGain(); am.frequency.value = 11; ag.gain.value = 0.5; mod.gain.value = 0.5; am.connect(ag).connect(mod.gain);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.20, t + 2); g.gain.setValueAtTime(0.20, t + length - 3); g.gain.linearRampToValueAtTime(0, t + length);
    for (const [hz, v] of [[A2 / 2, 0.4], [A2 * 0.752, 0.4], [A2, 0.45], [A2 * 2, 0.12], [A2 * 3, 0.05]]) { const o = ctx.createOscillator(), a = ctx.createGain(); o.type = "triangle"; o.frequency.value = hz; a.gain.value = v; o.connect(a).connect(mod); o.start(t); o.stop(t + length); }
    am.start(t); am.stop(t + length); mod.connect(g); g.connect(this.#out); g.connect(this.#sea);
  }

  // --- The Morrow Waltz ---------------------------------------------------------

  gramophone(on: boolean) {
    this.#recordOn = on;
    const ctx = this.#ctx; if (!ctx) return;
    this.#record.gain.setTargetAtTime(on ? 0.85 : 0, ctx.currentTime, on ? 0.3 : 0.12);
    this.#knock(1400, 0.03, 0.05, 2);
    if (on) { this.#next = ctx.currentTime + 1.1; this.#beat = 0; }
  }

  #play() {
    const ctx = this.#ctx!;
    if (!this.#recordOn) return;
    const beat = 60 / 104;
    if (this.#next < ctx.currentTime - 1) this.#next = ctx.currentTime + 0.1; // the tab was asleep
    while (this.#next < ctx.currentTime + 0.25) {
      const bar = Math.floor(this.#beat / 3) % CHORDS.length, third = this.#beat % 3, chord = CHORDS[bar], t = this.#next;
      if (third === 0) this.#pluck(chord[0], 0.26, 1.5, t); else for (const n of chord.slice(1)) this.#pluck(n, 0.075, 0.5, t + Math.random() * 0.012);
      const note = MELODY[bar][third];
      if (note) { let hold = 1; for (let k = this.#beat + 1; k < this.#beat + 6 && MELODY[Math.floor(k / 3) % MELODY.length][k % 3] === 0; k++) hold++; this.#reed(note, hold * beat, t); }
      this.#beat++;
      this.#next += beat * (third === 0 ? 1.03 : 0.985);
    }
  }

  #pluck(midi: number, volume: number, length: number, t: number) {
    const ctx = this.#ctx!, o = ctx.createOscillator(), g = ctx.createGain(); o.type = "triangle"; o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(volume, t + 0.008); g.gain.exponentialRampToValueAtTime(1e-3, t + length); o.connect(g).connect(this.#record); o.start(t); o.stop(t + length + 0.05);
  }

  #reed(midi: number, length: number, t: number) {
    const ctx = this.#ctx!, g = ctx.createGain(), hz = 440 * 2 ** ((midi - 69) / 12), wow = ctx.createOscillator(), wg = ctx.createGain(); wow.frequency.value = 5.1; wg.gain.value = 7; wow.connect(wg); wow.start(t); wow.stop(t + length + 0.2);
    for (const [k, type, v] of [[1, "sawtooth", 0.11], [1.004, "sawtooth", 0.09], [2, "sine", 0.06]] as [number, OscillatorType, number][]) { const o = ctx.createOscillator(), a = ctx.createGain(); o.type = type; o.frequency.value = hz * k; a.gain.value = v; wg.connect(o.detune); o.connect(a).connect(g); o.start(t); o.stop(t + length + 0.2); }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.05); g.gain.setValueAtTime(0.85, t + length * 0.8); g.gain.linearRampToValueAtTime(0, t + length + 0.12); g.connect(this.#record);
  }

  close() { void this.#ctx?.close(); this.#ctx = null; }
}

const Am = [45, 57, 60, 64], Dm = [50, 57, 62, 65], E = [40, 56, 59, 64], F = [41, 57, 60, 65], C = [48, 55, 60, 64], G = [43, 55, 59, 65];
const CHORDS = [Am, Am, Dm, E, E, E, Am, Am, Am, Dm, Dm, F, E, E, Am, Am, C, C, F, C, F, C, G, G, C, C, F, C, Dm, E, Am, Am];
// One row per bar, one number per beat: MIDI notes, 0 holds the last one.
const MELODY = [
  [69, 0, 72], [76, 0, 0], [74, 0, 72], [71, 0, 0], [68, 0, 71], [74, 0, 0], [72, 0, 71], [69, 0, 0],
  [69, 0, 72], [77, 0, 76], [74, 0, 77], [81, 0, 0], [80, 0, 76], [77, 74, 71], [76, 0, 0], [69, 0, 0],
  [76, 0, 79], [84, 0, 83], [81, 0, 79], [76, 0, 0], [77, 0, 81], [79, 0, 76], [74, 0, 76], [74, 0, 0],
  [76, 0, 79], [84, 0, 83], [81, 0, 84], [76, 0, 0], [74, 0, 77], [71, 0, 74], [76, 0, 0], [69, 0, 0],
];
