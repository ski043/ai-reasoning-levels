// Every sound in the room is synthesised here: the fire, the wind, a music box
// waltz written for this room, and the small noises of switches, bells, a cat
// and a snow globe being shaken.

type Wave = OscillatorType;

const note = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// An original waltz in G major. Each bar: melody as [midi, beats], then the
// accompaniment as [bass, upper, upper].
const WALTZ: { tune: [number, number][]; chord: [number, number, number] }[] = [
  { tune: [[74, 1], [71, 1], [74, 1]], chord: [55, 62, 67] },
  { tune: [[79, 2], [78, 1]], chord: [55, 62, 67] },
  { tune: [[76, 1], [72, 1], [76, 1]], chord: [48, 64, 67] },
  { tune: [[74, 3]], chord: [55, 62, 67] },
  { tune: [[72, 1], [69, 1], [72, 1]], chord: [57, 60, 64] },
  { tune: [[76, 2], [74, 1]], chord: [48, 60, 64] },
  { tune: [[71, 1], [69, 1], [71, 1]], chord: [50, 62, 66] },
  { tune: [[67, 3]], chord: [55, 59, 62] },
  { tune: [[71, 1], [74, 1], [79, 1]], chord: [55, 62, 67] },
  { tune: [[81, 2], [79, 1]], chord: [50, 62, 66] },
  { tune: [[78, 1], [74, 1], [78, 1]], chord: [50, 62, 69] },
  { tune: [[79, 2], [76, 1]], chord: [52, 59, 64] },
  { tune: [[72, 1], [76, 1], [81, 1]], chord: [57, 60, 64] },
  { tune: [[79, 1], [78, 1], [76, 1]], chord: [48, 60, 64] },
  { tune: [[74, 1], [71, 1], [69, 1]], chord: [50, 60, 66] },
  { tune: [[67, 3]], chord: [55, 59, 62] },
];
const BEAT = 0.56;

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private echo!: GainNode;
  private fireGain!: GainNode;
  private windGain!: GainNode;
  private musicGain!: GainNode;
  private timer: number | null = null;
  private nextCrackle = 0;
  private bar = 0;
  private nextBar = 0;
  private musicOn = false;
  private abort = new AbortController();
  muted = false;

  get running(): boolean {
    return this.ctx !== null;
  }

  /** Must be called from a click: browsers only then allow sound. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    const ctx = new Context();
    this.ctx = ctx;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.ratio.value = 4;
    compressor.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    this.master.connect(compressor);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // a small room's echo, for bells and the music box
    this.echo = ctx.createGain();
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.19;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const damp = ctx.createBiquadFilter();
    damp.type = "lowpass";
    damp.frequency.value = 2600;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.echo.connect(delay);
    delay.connect(damp);
    damp.connect(feedback);
    feedback.connect(delay);
    damp.connect(wet);
    wet.connect(this.master);

    this.fireGain = ctx.createGain();
    this.fireGain.gain.value = 1.1;
    this.fireGain.connect(this.master);
    this.loop(this.fireGain, "lowpass", 260, 0.5, 0.11);

    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.3;
    this.windGain.connect(this.master);
    const wind = this.loop(this.windGain, "bandpass", 420, 0.9, 0.16);
    this.wobble(wind.filter.frequency, 0.09, 180);
    this.wobble(wind.gain.gain, 0.13, 0.06);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.master);
    this.musicGain.connect(this.echo);

    this.nextCrackle = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 90);
    // a room nobody is looking at keeps quiet
    document.addEventListener(
      "visibilitychange",
      () => void (document.hidden ? ctx.suspend() : ctx.resume()),
      { signal: this.abort.signal },
    );
  }

  dispose(): void {
    this.abort.abort();
    if (this.timer !== null) window.clearInterval(this.timer);
    void this.ctx?.close();
    this.ctx = null;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  /** How close the listener is to the fire and the window (0 … 1). */
  setPlace(fire: number, window_: number): void {
    if (!this.ctx) return;
    this.fireGain.gain.setTargetAtTime(0.75 + 1.4 * fire, this.ctx.currentTime, 0.3);
    this.windGain.gain.setTargetAtTime(0.25 + 0.75 * window_, this.ctx.currentTime, 0.3);
  }

  // ── building blocks ──

  private loop(to: AudioNode, type: BiquadFilterType, frequency: number, q: number, level: number) {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = level;
    source.connect(filter).connect(gain).connect(to);
    source.start();
    return { source, filter, gain };
  }

  private wobble(param: AudioParam, rate: number, depth: number): void {
    const ctx = this.ctx!;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rate;
    const amount = ctx.createGain();
    amount.gain.value = depth;
    lfo.connect(amount).connect(param);
    lfo.start();
  }

  private tone(
    at: number,
    frequency: number,
    level: number,
    decay: number,
    options: { type?: Wave; to?: AudioNode; attack?: number; slide?: number; echo?: boolean } = {},
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = options.type ?? "sine";
    osc.frequency.setValueAtTime(frequency, at);
    if (options.slide) osc.frequency.exponentialRampToValueAtTime(options.slide, at + decay);
    const gain = ctx.createGain();
    const attack = options.attack ?? 0.004;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    osc.connect(gain);
    gain.connect(options.to ?? this.master);
    if (options.echo) gain.connect(this.echo);
    osc.start(at);
    osc.stop(at + attack + decay + 0.05);
  }

  private burst(
    at: number,
    level: number,
    decay: number,
    type: BiquadFilterType,
    frequency: number,
    options: { q?: number; to?: AudioNode; attack?: number; sweep?: number } = {},
  ): void {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(frequency, at);
    if (options.sweep) filter.frequency.exponentialRampToValueAtTime(options.sweep, at + decay);
    filter.Q.value = options.q ?? 1;
    const gain = ctx.createGain();
    const attack = options.attack ?? 0.002;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    source.connect(filter).connect(gain).connect(options.to ?? this.master);
    source.start(at, Math.random() * 2);
    source.stop(at + attack + decay + 0.05);
  }

  private schedule(): void {
    const ctx = this.ctx!;
    const horizon = ctx.currentTime + 0.3;
    // after a stalled timer, carry on from now instead of playing the backlog at once
    this.nextCrackle = Math.max(this.nextCrackle, ctx.currentTime);
    this.nextBar = Math.max(this.nextBar, ctx.currentTime);
    while (this.nextCrackle < horizon) {
      const big = Math.random() < 0.06;
      this.burst(this.nextCrackle, big ? 0.3 : 0.03 + Math.random() * 0.09, big ? 0.05 : 0.006 + Math.random() * 0.014,
        "bandpass", 900 + Math.random() * (big ? 900 : 3800), { q: 1.4, to: this.fireGain });
      this.nextCrackle += 0.025 + Math.random() ** 2 * 0.34;
    }
    while (this.musicOn && this.nextBar < horizon) {
      const bar = WALTZ[this.bar % WALTZ.length];
      let t = this.nextBar;
      for (const [midi, beats] of bar.tune) {
        this.tine(t, midi + 12, 0.11);
        t += beats * BEAT;
      }
      this.tine(this.nextBar, bar.chord[0] + 12, 0.055);
      this.tine(this.nextBar + BEAT, bar.chord[1] + 12, 0.03);
      this.tine(this.nextBar + BEAT, bar.chord[2] + 12, 0.025);
      this.tine(this.nextBar + BEAT * 2, bar.chord[1] + 12, 0.03);
      this.tine(this.nextBar + BEAT * 2, bar.chord[2] + 12, 0.025);
      this.bar++;
      // a breath at the end of each phrase
      this.nextBar += BEAT * 3 + (this.bar % 8 === 0 ? BEAT * 0.45 : 0);
    }
  }

  /** One tooth of the music box comb. */
  private tine(at: number, midi: number, level: number): void {
    const f = note(midi) * (1 + (Math.random() - 0.5) * 0.002);
    const when = at + Math.random() * 0.012;
    this.tone(when, f, level, 1.7, { to: this.musicGain });
    this.tone(when, f * 2.0, level * 0.18, 0.7, { to: this.musicGain });
    this.tone(when, f * 5.93, level * 0.07, 0.12, { to: this.musicGain });
  }

  // ── music box ──

  setMusic(on: boolean, ranDown = false): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (on && !this.musicOn) {
      this.musicOn = true;
      this.nextBar = now + 0.25;
      this.bar = 0;
    }
    if (!on) this.musicOn = false;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(on ? 1 : 0, now, on ? 0.1 : ranDown ? 0.04 : 0.25);
  }

  // ── one-off sounds ──

  private go<T>(play: (now: number) => T): void {
    if (this.ctx) play(this.ctx.currentTime + 0.01);
  }

  click(on: boolean): void {
    this.go((t) => {
      this.burst(t, 0.5, 0.018, "bandpass", on ? 3200 : 2400, { q: 2 });
      this.tone(t, on ? 190 : 150, 0.25, 0.06);
      this.burst(t + 0.035, 0.2, 0.012, "highpass", 4000);
    });
  }

  clunk(): void {
    this.go((t) => {
      this.tone(t, 130, 0.7, 0.22, { slide: 48 });
      this.burst(t, 0.5, 0.05, "lowpass", 900);
      this.burst(t + 0.09, 0.25, 0.02, "bandpass", 2400, { q: 3 });
    });
  }

  bell(): void {
    this.go((t) => {
      for (const [f, level, decay] of [[2093, 0.22, 2.2], [2101, 0.14, 1.8], [5270, 0.08, 0.9], [8400, 0.03, 0.4]]) {
        this.tone(t, f, level, decay, { echo: true });
      }
    });
  }

  page(): void {
    this.go((t) => {
      this.burst(t, 0.18, 0.22, "bandpass", 1200, { q: 0.8, attack: 0.04, sweep: 4200 });
      this.burst(t + 0.16, 0.1, 0.09, "highpass", 3000, { attack: 0.01 });
    });
  }

  sparkle(): void {
    this.go((t) => {
      [84, 88, 91, 96, 100].forEach((m, i) => this.tone(t + i * 0.07, note(m), 0.09, 0.9, { echo: true }));
    });
  }

  purr(seconds = 4): void {
    this.go((t) => {
      const breaths = Math.floor(seconds / 1.1);
      for (let b = 0; b < breaths; b++) {
        for (let i = 0; i < 24; i++) {
          this.burst(t + b * 1.1 + i * 0.038, b % 2 ? 0.45 : 0.6, 0.03, "lowpass", b % 2 ? 190 : 230, { attack: 0.008 });
        }
      }
    });
  }

  meow(): void {
    this.go((t) => {
      const ctx = this.ctx!;
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(520, t);
      osc.frequency.linearRampToValueAtTime(760, t + 0.16);
      osc.frequency.linearRampToValueAtTime(430, t + 0.55);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.value = 5;
      filter.frequency.setValueAtTime(900, t);
      filter.frequency.linearRampToValueAtTime(2100, t + 0.2);
      filter.frequency.linearRampToValueAtTime(800, t + 0.55);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.45, t + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      osc.connect(filter).connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  }

  whistle(): void {
    this.go((t) => {
      for (const [start, length] of [[0, 0.22], [0.3, 0.6]]) {
        this.tone(t + start, 622, 0.07, length, { type: "triangle", attack: 0.04, echo: true });
        this.tone(t + start, 784, 0.055, length, { type: "triangle", attack: 0.05 });
        this.burst(t + start, 0.05, length, "bandpass", 1400, { q: 2, attack: 0.04 });
      }
    });
  }

  flare(): void {
    this.go((t) => {
      this.burst(t, 0.3, 0.9, "lowpass", 300, { attack: 0.18, sweep: 1400 });
      for (let i = 0; i < 18; i++) this.burst(t + Math.random() * 0.8, 0.14, 0.012, "bandpass", 1500 + Math.random() * 3000, { q: 2 });
    });
  }

  knock(): void {
    this.go((t) => {
      for (const d of [0, 0.23, 0.46]) {
        this.tone(t + d, 170, 0.35, 0.09, { slide: 90 });
        this.burst(t + d, 0.2, 0.03, "lowpass", 800);
      }
    });
  }

  /** The room starts to shake. */
  rumble(): void {
    this.go((t) => {
      this.burst(t, 0.9, 3.4, "lowpass", 70, { attack: 1.0 });
      this.burst(t, 0.3, 2.8, "lowpass", 220, { attack: 1.2 });
      this.tone(t, 38, 0.3, 3.0, { attack: 1.0 });
      // things rattling on their shelves
      for (let i = 0; i < 46; i++) {
        this.burst(t + 0.4 + Math.random() * 2.6, 0.08, 0.025, "bandpass", 1500 + Math.random() * 3500, { q: 8 });
      }
      this.jingle(2.6, 0.5);
    });
  }

  jingle(seconds: number, delay = 0): void {
    this.go((now) => {
      const t = now + delay;
      for (let k = 0; k < seconds * 7; k++) {
        const at = t + k / 7 + Math.random() * 0.02;
        const level = 0.035 * Math.sin((Math.PI * (k + 0.5)) / (seconds * 7));
        for (const f of [3320, 4180, 5270]) this.tone(at, f * (1 + Math.random() * 0.02), level, 0.11, { echo: true });
      }
    });
  }

  whoosh(seconds: number): void {
    this.go((t) => {
      this.burst(t, 0.4, seconds * 0.55, "bandpass", 160, { q: 1.1, attack: seconds * 0.45, sweep: 2200 });
      this.burst(t + seconds * 0.45, 0.22, seconds * 0.5, "bandpass", 1900, { q: 1.1, attack: seconds * 0.15, sweep: 180 });
      // a choir of glass as you pass through it
      for (const [m, at] of [[67, 0.1], [74, 0.22], [79, 0.34], [83, 0.46], [86, 0.58]]) {
        this.tone(t + seconds * at, note(m), 0.06, seconds * 0.5, { attack: 0.8, echo: true });
        this.tone(t + seconds * at, note(m) * 1.004, 0.05, seconds * 0.5, { attack: 0.9 });
      }
    });
  }

  land(): void {
    this.go((t) => {
      this.tone(t, 90, 0.7, 0.5, { slide: 38 });
      this.burst(t, 0.4, 0.2, "lowpass", 500);
      [67, 71, 74, 79, 83].forEach((m, i) => {
        this.tone(t + 0.45 + i * 0.13, note(m), 0.13, 2.6, { echo: true });
        this.tone(t + 0.45 + i * 0.13, note(m) * 2.76, 0.035, 0.7);
      });
    });
  }
}
