/** Every sound in the room is synthesised here; nothing is recorded. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private dry!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private timers: number[] = [];
  private musicTimer = 0;
  muted = false;

  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    let ctx: AudioContext;
    try {
      ctx = new AudioContext();
    } catch {
      return;
    }
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);

    const reverb = ctx.createConvolver();
    const ir = ctx.createBuffer(2, ctx.sampleRate * 4.5, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
    }
    reverb.buffer = ir;
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.55;
    this.dry.connect(this.master);
    this.wet.connect(reverb).connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n.length; i++) {
      last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.02;
      n[i] = last * 4;
    }

    this.ambience();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.1);
  }

  private ambience() {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 170;
    const g = ctx.createGain();
    g.gain.value = 0.22;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const depth = ctx.createGain();
    depth.gain.value = 0.08;
    lfo.connect(depth).connect(g.gain);
    src.connect(lp).connect(g).connect(this.dry);
    src.start();
    lfo.start();

    const loop = (min: number, extra: number, fn: () => void) => {
      const id = this.timers.length;
      const tick = () => {
        this.timers[id] = window.setTimeout(() => {
          if (ctx.state === "running") fn();
          tick();
        }, (min + Math.random() * extra) * 1000);
      };
      this.timers.push(0);
      tick();
    };
    loop(11, 14, () => this.tone(1180, 0, 1.6, 0.035, "sine", 1150));
    loop(9, 18, () => this.creak());
    loop(5, 9, () => this.bubbles(3 + Math.floor(Math.random() * 5), 0, 0.03));
  }

  private tone(freq: number, delay: number, dur: number, vol: number, type: OscillatorType = "sine", endFreq = freq, attack = 0.02) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.dry);
    g.connect(this.wet);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(delay: number, dur: number, vol: number, freq: number, type: BiquadFilterType = "lowpass") {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g);
    g.connect(this.dry);
    g.connect(this.wet);
    s.start(t, Math.random());
    s.stop(t + dur);
  }

  private creak() {
    const base = 55 + Math.random() * 60;
    this.tone(base, 0, 0.9, 0.025, "sawtooth", base * (0.8 + Math.random() * 0.5), 0.3);
  }

  bubbles(n: number, delay = 0, vol = 0.06) {
    for (let i = 0; i < n; i++) {
      const f = 300 + Math.random() * 700;
      this.tone(f, delay + i * 0.09 + Math.random() * 0.08, 0.09, vol, "sine", f * 2.1, 0.01);
    }
  }

  lightSwitch(on: boolean) {
    this.burst(0, 0.07, 0.6, 2600, "highpass");
    this.burst(0.01, 0.25, 0.5, 240);
    this.tone(on ? 220 : 440, 0.05, 1.1, 0.05, "triangle", on ? 660 : 110);
  }

  click() {
    this.burst(0, 0.05, 0.3, 1800, "highpass");
  }

  /** The long sequence that follows the red button. Times match world/index.ts. */
  visitation() {
    this.burst(0, 0.4, 0.9, 300);
    this.tone(90, 0, 0.5, 0.3, "sine", 40);
    // Her call, sent out through the brass horn.
    this.call([294, 440, 392, 587], 0.6, 0.55, 0.09, "triangle");
    // Silence, then a heartbeat.
    for (const d of [3.4, 4.4, 5.3, 6.1]) {
      this.tone(62, d, 0.22, 0.5, "sine", 38);
      this.tone(56, d + 0.24, 0.25, 0.35, "sine", 34);
    }
    // The answer, far off and then close.
    this.song([147, 196, 165, 110], 6.0, 1.5, 0.1);
    this.song([220, 330, 294, 392, 247], 11.2, 1.3, 0.2);
    this.burst(9.5, 7, 0.5, 90);
    this.tone(41, 10, 9, 0.2, "sine", 36, 3);
    // The eye opens.
    for (const f of [196, 294, 370, 440]) this.tone(f, 17.2, 7, 0.035, "sine", f, 2);
    // She sings the call back.
    this.song([294, 440, 392, 587, 440], 20, 1.35, 0.22);
    this.bubbles(30, 24.5, 0.05);
    this.song([330, 196, 98], 26.5, 2, 0.13);
  }

  private call(notes: number[], delay: number, len: number, vol: number, type: OscillatorType) {
    notes.forEach((f, i) => this.tone(f, delay + i * len, len * 1.5, vol, type, f, 0.06));
  }

  /** A whale voice: gliding pitch, slow vibrato and two soft harmonics. */
  private song(notes: number[], delay: number, len: number, vol: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const end = t0 + notes.length * len + 1.5;
    for (const [mult, amp, type] of [[1, 1, "sine"], [2.01, 0.28, "sine"], [0.5, 0.45, "triangle"]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(notes[0] * mult * 0.7, t0);
      notes.forEach((f, i) => o.frequency.exponentialRampToValueAtTime(f * mult, t0 + i * len + len * 0.6));
      o.frequency.exponentialRampToValueAtTime(notes[notes.length - 1] * mult * 0.6, end);
      const vib = ctx.createOscillator();
      vib.frequency.value = 4.3;
      const vg = ctx.createGain();
      vg.gain.value = notes[0] * mult * 0.015;
      vib.connect(vg).connect(o.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol * amp, t0 + 0.9);
      g.gain.setValueAtTime(vol * amp, end - 1.8);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      o.connect(g);
      g.connect(this.wet);
      g.connect(this.dry);
      o.start(t0);
      vib.start(t0);
      o.stop(end);
      vib.stop(end);
    }
  }

  /** The gramophone: an original little waltz. Returns true if it is now playing. */
  toggleMusic(): boolean {
    if (this.musicTimer) {
      window.clearTimeout(this.musicTimer);
      this.musicTimer = 0;
      return false;
    }
    const melody = [74, 81, 79, 78, 74, 71, 72, 79, 78, 74, 76, 73, 74, 81, 83, 81, 78, 74, 76, 79, 73, 74, 74, 74];
    const bass = [50, 47, 48, 45, 50, 47, 43, 50];
    const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
    const beat = 0.46;
    const play = () => {
      melody.forEach((m, i) => this.tone(hz(m), i * beat, 1.1, 0.05, "triangle", hz(m), 0.008));
      bass.forEach((m, i) => {
        this.tone(hz(m), i * beat * 3, 1.3, 0.06, "sine");
        for (const k of [1, 2]) this.tone(hz(m + 16), (i * 3 + k) * beat, 0.35, 0.018, "sine");
      });
      for (let i = 0; i < 60; i++) this.burst(Math.random() * melody.length * beat, 0.02, 0.05 * Math.random(), 3000, "highpass");
      this.musicTimer = window.setTimeout(play, melody.length * beat * 1000);
    };
    play();
    return true;
  }

  dispose() {
    this.timers.forEach((t) => window.clearTimeout(t));
    window.clearTimeout(this.musicTimer);
    void this.ctx?.close();
    this.ctx = null;
  }
}
