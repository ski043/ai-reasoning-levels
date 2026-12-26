/** All sound is synthesised here with the Web Audio API. */

export class Sound {
  private ctx?: AudioContext;
  private master!: GainNode;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private windGain!: GainNode;
  private musicTimer?: ReturnType<typeof setInterval>;
  private fireTimer?: ReturnType<typeof setInterval>;
  muted = false;
  musicOn = false;

  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    this.master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    // master -> compressor -> speakers (connect returns the compressor)

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

    const ir = ctx.createBuffer(2, ctx.sampleRate * 3.2, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.reverb.connect(wet).connect(this.master);

    // winter wind
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "bandpass";
    lp.frequency.value = 420;
    lp.Q.value = 0.8;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const depth = ctx.createGain();
    depth.gain.value = 180;
    lfo.connect(depth).connect(lp.frequency);
    lfo.start();
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.03;
    wind.connect(lp).connect(this.windGain).connect(this.master);
    wind.start();

    this.fireTimer = setInterval(() => {
      if (Math.random() < 0.55) this.hiss(0.02 + Math.random() * 0.03, 1500 + Math.random() * 3500, 0.015 + Math.random() * 0.05);
    }, 110);
  }

  dispose() {
    clearInterval(this.fireTimer);
    clearInterval(this.musicTimer);
    void this.ctx?.close();
    this.ctx = undefined;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.value = m ? 0 : 0.7;
  }

  setWind(outdoors: number) {
    if (this.ctx) this.windGain.gain.setTargetAtTime(0.02 + outdoors * 0.2, this.ctx.currentTime, 0.4);
  }

  private tone(freq: number, dur: number, vol: number, o: { type?: OscillatorType; delay?: number; to?: number; attack?: number; wet?: boolean } = {}) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? "sine";
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (o.attack ?? 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    if (o.wet) g.connect(this.reverb);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private hiss(dur: number, freq: number, vol: number, delay = 0, type: BiquadFilterType = "bandpass", to?: number) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  switchClick() {
    this.hiss(0.03, 2600, 0.5);
    this.tone(180, 0.06, 0.2, { type: "square" });
  }
  button() {
    this.tone(120, 0.35, 0.6, { to: 40 });
    this.hiss(0.08, 900, 0.5);
  }
  door() {
    this.hiss(0.6, 300, 0.12, 0, "bandpass", 900);
  }
  tick(high = false) {
    this.tone(high ? 1250 : 850, 0.09, 0.18, { type: "triangle", wet: true });
  }
  bell(delay = 0) {
    for (const [ratio, vol] of [[0.5, 0.25], [1, 0.3], [1.19, 0.14], [1.5, 0.09], [2, 0.12], [2.74, 0.06]])
      this.tone(220 * ratio, 3.2, vol * 0.7, { delay, wet: true });
  }
  chime(delay = 0) {
    [659, 523, 587, 392].forEach((f, i) => this.tone(f, 1.4, 0.12, { delay: delay + i * 0.45, wet: true }));
  }
  boom(distance: number) {
    const delay = Math.min(distance / 340, 0.5);
    const near = Math.max(0.25, 1 - distance / 220);
    this.hiss(1.2, 500, 0.7 * near, delay, "lowpass", 60);
    for (let i = 0; i < 7; i++) this.hiss(0.04, 3000 + Math.random() * 3000, 0.09 * near, delay + 0.4 + Math.random() * 0.8);
  }
  whoosh(up = true) {
    this.hiss(3, up ? 120 : 2400, 0.35, 0, "bandpass", up ? 2400 : 100);
    this.tone(up ? 80 : 420, 3, 0.2, { to: up ? 420 : 70, attack: 0.5, wet: true });
  }
  thud() {
    this.tone(90, 0.6, 0.7, { to: 30 });
    this.hiss(0.3, 200, 0.4, 0, "lowpass");
  }
  sparkle() {
    for (let i = 0; i < 24; i++)
      this.tone(1500 + Math.random() * 2600, 0.5, 0.05, { delay: i * 0.07 + Math.random() * 0.05, wet: true });
  }
  whale() {
    const phrases = [
      [150, 340, 0], [340, 270, 1.3], [110, 190, 2.9], [420, 230, 4.2],
    ];
    for (const [a, b, delay] of phrases) {
      this.tone(a, 1.9, 0.22, { to: b, delay, attack: 0.45, wet: true });
      this.tone(a * 2.01, 1.7, 0.05, { to: b * 2.01, delay: delay + 0.05, attack: 0.5, type: "triangle", wet: true });
    }
  }

  /** An original little waltz for music box, played by the gramophone. */
  toggleMusic(): boolean {
    this.musicOn = !this.musicOn;
    clearInterval(this.musicTimer);
    if (this.musicOn) {
      const chords = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59], [53, 57, 60], [50, 53, 57], [52, 56, 59], [57, 60, 64]];
      const melody = [76, 0, 72, 77, 76, 72, 74, 0, 79, 76, 0, 71, 72, 77, 81, 77, 0, 74, 76, 74, 71, 69, 0, 0];
      const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
      let beat = 0;
      const step = () => {
        const bar = Math.floor(beat / 3) % 8;
        const chord = chords[bar];
        if (beat % 3 === 0) this.tone(hz(chord[0] - 12), 1.2, 0.1, { wet: true });
        else {
          this.tone(hz(chord[1]), 0.5, 0.035, { type: "triangle" });
          this.tone(hz(chord[2]), 0.5, 0.035, { type: "triangle" });
        }
        const m = melody[beat % 24];
        if (m) this.tone(hz(m), 1.1, 0.085, { wet: true });
        beat++;
      };
      step();
      this.musicTimer = setInterval(step, 420);
    }
    return this.musicOn;
  }
}
