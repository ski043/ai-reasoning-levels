/** Every sound is synthesised here; there are no audio files. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private musicBus: GainNode | null = null;
  private musicTimer = 0;
  muted = false;

  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    const rev = ctx.createConvolver();
    const len = ctx.sampleRate * 4;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let low = 0;
      for (let i = 0; i < len; i++) {
        low += (Math.random() * 2 - 1 - low) * 0.25;
        d[i] = low * Math.pow(1 - i / len, 2.6);
      }
    }
    rev.buffer = ir;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.7;
    this.wet.connect(rev).connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

    // the weight of the ocean
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 180;
    const g = ctx.createGain();
    g.gain.value = 0.22;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const depth = ctx.createGain();
    depth.gain.value = 70;
    lfo.connect(depth).connect(lp.frequency);
    src.connect(lp).connect(g).connect(this.master);
    src.start();
    lfo.start();
    for (const f of [55, 55.4, 82.5]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = 0.025;
      o.connect(og).connect(this.master);
      o.start();
    }
    const creature = () => {
      if (this.ctx !== ctx) return;
      const pick = Math.random();
      if (pick < 0.4) this.bubbles();
      else if (pick < 0.7) this.tone(1180, 1170, 0.01, 1.6, 0.03, "sine", 1);
      else if (pick < 0.85) this.tone(90, 60, 0.4, 1.8, 0.07, "sawtooth", 0.6, 300);
      else this.tone(260, 420, 0.8, 3, 0.025, "sine", 1);
      window.setTimeout(creature, 5000 + Math.random() * 9000);
    };
    window.setTimeout(creature, 4000);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  dispose() {
    window.clearInterval(this.musicTimer);
    void this.ctx?.close();
    this.ctx = null;
    this.musicBus = null;
  }

  private tone(f0: number, f1: number, attack: number, dur: number, vol: number, type: OscillatorType = "sine", wet = 0.3, lowpass = 0, delay = 0, bus?: AudioNode) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.max(0.004, attack));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let out: AudioNode = o;
    if (lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = lowpass;
      out = o.connect(f);
    }
    out.connect(g);
    g.connect(bus ?? this.master);
    if (wet) {
      const s = ctx.createGain();
      s.gain.value = wet;
      g.connect(s).connect(this.wet);
    }
    o.start(t);
    o.stop(t + dur + 0.1);
  }

  private hiss(freq: number, dur: number, vol: number, q = 1, delay = 0, bus?: AudioNode, attack = 0.003) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(bus ?? this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  bubbles() {
    for (let i = 0; i < 9; i++) {
      const f = 350 + Math.random() * 700;
      this.tone(f, f * 2.2, 0.01, 0.09, 0.035, "sine", 0.4, 0, i * (0.05 + Math.random() * 0.06));
    }
  }
  click() {
    this.hiss(2600, 0.04, 0.6, 2);
    this.tone(170, 90, 0.002, 0.09, 0.2, "square", 0.1, 900, 0.015);
  }
  clunk() {
    this.tone(120, 45, 0.004, 0.3, 0.6, "triangle", 0.3);
    this.hiss(900, 0.12, 0.5, 1);
  }
  bell() {
    for (const [f, v, d] of [[220, 0.25, 6], [440, 0.16, 4.5], [523, 0.09, 4], [661, 0.07, 3], [1109, 0.05, 2]]) this.tone(f, f * 0.995, 0.005, d, v, "sine", 1, 0, 0.1);
  }
  tap() {
    this.tone(900, 500, 0.002, 0.25, 0.18, "sine", 1);
    this.bubbles();
  }
  chime() {
    [587, 740, 880, 1175].forEach((f, i) => this.tone(f, f, 0.01, 1.8, 0.09, "sine", 0.8, 0, i * 0.11));
  }
  sad() {
    [330, 262].forEach((f, i) => this.tone(f, f, 0.02, 0.7, 0.1, "triangle", 0.5, 1200, i * 0.18));
  }
  rumble(sec: number) {
    this.tone(42, 30, sec * 0.4, sec, 0.45, "sawtooth", 0.3, 140);
    this.tone(63, 40, sec * 0.5, sec, 0.25, "triangle", 0.3, 200);
  }
  heartbeat() {
    for (const d of [0, 0.32, 1.25, 1.57]) this.tone(70, 35, 0.01, 0.3, 0.7, "sine", 0.2, 0, d);
  }
  shimmer() {
    for (let i = 0; i < 26; i++) {
      const f = [880, 988, 1175, 1319, 1568, 1760][i % 6] * (i > 12 ? 2 : 1);
      this.tone(f, f, 0.02, 1.4, 0.025, "sine", 1, 0, i * 0.11);
    }
  }
  /** Three phrases of whale song. */
  whale(k: number) {
    const phrases = [
      [[95, 150, 2.4], [150, 80, 3]],
      [[180, 420, 1.8], [420, 260, 1.6], [260, 130, 3.4]],
      [[140, 300, 2], [300, 310, 1.2], [310, 90, 4]],
    ][k % 3];
    let at = 0;
    for (const [a, b, d] of phrases) {
      this.tone(a, b, d * 0.35, d, 0.22, "sine", 1.2, 0, at);
      this.tone(a * 2.01, b * 1.98, d * 0.4, d * 0.9, 0.06, "triangle", 1.2, 900, at);
      this.tone(a * 0.5, b * 0.5, d * 0.3, d, 0.14, "sine", 0.6, 0, at);
      at += d * 0.8;
    }
  }

  /** A small waltz in D minor on a water-logged music box. Returns whether it is now playing. */
  toggleMusic(): boolean {
    this.start();
    const ctx = this.ctx!;
    if (this.musicBus) {
      window.clearInterval(this.musicTimer);
      this.musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      this.musicBus = null;
      this.click();
      return false;
    }
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(this.master);
    this.musicBus = bus;
    const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
    const bars: [number, number[], number[]][] = [
      [50, [62, 65, 69], [74, 0, 77, 81, 0, 0]],
      [46, [62, 65, 70], [82, 0, 81, 77, 0, 74]],
      [43, [62, 67, 70], [79, 0, 0, 74, 77, 79]],
      [45, [61, 64, 69], [81, 0, 0, 76, 0, 0]],
      [50, [62, 65, 69], [74, 76, 77, 81, 0, 86]],
      [48, [64, 67, 72], [84, 0, 0, 79, 0, 76]],
      [46, [62, 65, 70], [77, 0, 82, 81, 79, 77]],
      [45, [61, 64, 67], [76, 0, 73, 74, 0, 0]],
    ];
    const beat = 0.52;
    let bar = 0;
    let next = ctx.currentTime + 0.3;
    const schedule = () => {
      while (next < ctx.currentTime + 1.2) {
        const [bass, chord, tune] = bars[bar % bars.length];
        const d = next - ctx.currentTime;
        this.tone(hz(bass), hz(bass), 0.02, beat * 2.2, 0.1, "triangle", 0.4, 900, d, bus);
        for (const b of [1, 2]) for (const n of chord) this.tone(hz(n), hz(n), 0.01, beat * 0.8, 0.022, "sine", 0.4, 0, d + b * beat, bus);
        tune.forEach((n, i) => {
          if (!n) return;
          const f = hz(n) * (1 + Math.sin(bar * 6 + i) * 0.002);
          this.tone(f, f * 0.998, 0.005, 1.5, 0.07, "sine", 0.6, 0, d + i * beat * 0.5, bus);
          this.tone(f * 3, f * 3, 0.005, 0.3, 0.012, "sine", 0.6, 0, d + i * beat * 0.5, bus);
        });
        for (let i = 0; i < 7; i++) this.hiss(1500 + Math.random() * 3000, 0.02, 0.04, 3, d + Math.random() * beat * 3, bus);
        next += beat * 3;
        bar++;
      }
    };
    schedule();
    this.musicTimer = window.setInterval(schedule, 300);
    return true;
  }
}
