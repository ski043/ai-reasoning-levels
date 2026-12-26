/** Every sound in the room is synthesised here; there are no audio files. */

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// "Two Minutes to Twelve": an original waltz, one [bass, chord, melody] entry per bar.
// Melody notes are [midi, beats]; 0 is a rest.
const WALTZ: [number, number[], [number, number][]][] = [
  [45, [57, 60, 64], [[76, 2], [72, 1]]],
  [45, [57, 60, 64], [[69, 3]]],
  [50, [57, 62, 65], [[74, 1], [77, 1], [81, 1]]],
  [52, [56, 59, 64], [[80, 2], [76, 1]]],
  [45, [57, 60, 64], [[81, 2], [76, 1]]],
  [41, [57, 60, 65], [[77, 2], [72, 1]]],
  [43, [55, 59, 62], [[74, 1], [71, 1], [74, 1]]],
  [48, [55, 60, 64], [[76, 3]]],
  [41, [57, 60, 65], [[81, 1], [79, 1], [77, 1]]],
  [48, [55, 60, 64], [[79, 2], [76, 1]]],
  [50, [57, 62, 65], [[77, 1], [76, 1], [74, 1]]],
  [45, [57, 60, 64], [[72, 2], [69, 1]]],
  [47, [56, 59, 62], [[71, 2], [74, 1]]],
  [52, [56, 59, 64], [[76, 1], [80, 1], [83, 1]]],
  [45, [57, 60, 64], [[81, 3]]],
  [45, [57, 60, 64], [[0, 3]]],
];

export class Sound {
  private ctx?: AudioContext;
  private master!: GainNode;
  private fx!: GainNode;
  private music!: GainNode;
  private wet!: GainNode;
  private wind!: GainNode;
  private noiseBuffer!: AudioBuffer;
  private bar = 0;
  private nextBar = 0;
  muted = false;
  musicOn = true;
  /** 0..1, set every frame from where the guest stands. */
  outside = 0;
  nearFire = 0;
  nearClock = 0;
  duck = 1;
  private nextCrackle = 0;
  private nextTick = 0;
  private tock = false;

  start() {
    if (this.ctx) return void this.ctx.resume();
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    const limiter = ctx.createDynamicsCompressor();
    this.master.connect(limiter).connect(ctx.destination);
    this.fx = ctx.createGain();
    this.fx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.5;
    this.music.connect(this.master);

    const len = ctx.sampleRate * 3;
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // A hall reverb made from decaying noise.
    const impulse = ctx.createBuffer(2, ctx.sampleRate * 4, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = impulse.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.35;
    this.wet.connect(reverb).connect(this.master);

    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "bandpass";
    lp.frequency.value = 380;
    lp.Q.value = 0.8;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const depth = ctx.createGain();
    depth.gain.value = 190;
    lfo.connect(depth).connect(lp.frequency);
    this.wind = ctx.createGain();
    this.wind.gain.value = 0;
    wind.connect(lp).connect(this.wind).connect(this.master);
    wind.start();
    lfo.start();
    this.nextBar = ctx.currentTime + 0.6;
  }

  close() {
    void this.ctx?.close();
    this.ctx = undefined;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  private tone(freq: number, at: number, dur: number, vol: number, type: OscillatorType, out: AudioNode, opt: { attack?: number; to?: number; wet?: number } = {}) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (opt.to) o.frequency.exponentialRampToValueAtTime(opt.to, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + (opt.attack ?? 0.01));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(out);
    if (opt.wet) {
      const send = ctx.createGain();
      send.gain.value = opt.wet;
      g.connect(send).connect(this.wet);
    }
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  private noise(at: number, dur: number, vol: number, type: BiquadFilterType, freq: number, out: AudioNode = this.fx, opt: { to?: number; wet?: number; attack?: number } = {}) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, at);
    if (opt.to) f.frequency.exponentialRampToValueAtTime(opt.to, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + (opt.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f).connect(g).connect(out);
    if (opt.wet) {
      const send = ctx.createGain();
      send.gain.value = opt.wet;
      g.connect(send).connect(this.wet);
    }
    s.start(at, Math.random() * 2);
    s.stop(at + dur + 0.05);
  }

  /** Called every frame: keeps the waltz, the fire and the clock going. */
  update() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    this.wind.gain.setTargetAtTime((0.025 + this.outside * 0.2) * this.duck, t, 0.3);
    this.music.gain.setTargetAtTime(this.musicOn ? 0.5 * this.duck * (1 - this.outside * 0.6) : 0, t, 0.4);

    if (this.nextBar < t) this.nextBar = t + 0.05;
    if (this.nextBar < t + 0.4) {
      const beat = 0.46;
      const [bass, chord, melody] = WALTZ[this.bar++ % WALTZ.length];
      if (this.musicOn) {
        const at = this.nextBar;
        this.tone(hz(bass), at, 1.1, 0.16, "triangle", this.music);
        for (const b of [1, 2]) for (const n of chord) this.tone(hz(n), at + b * beat, 0.4, 0.035, "triangle", this.music);
        let off = 0;
        for (const [n, len] of melody) {
          if (n) {
            this.tone(hz(n), at + off * beat, len * beat + 0.7, 0.11, "sine", this.music, { wet: 0.6 });
            this.tone(hz(n) * 3.003, at + off * beat, 0.35, 0.018, "sine", this.music);
          }
          off += len;
        }
        // Vinyl crackle.
        for (let i = 0; i < 5; i++) this.noise(at + Math.random() * 1.3, 0.008, 0.03, "highpass", 3000, this.music);
      }
      this.nextBar += beat * 3;
    }
    if (t > this.nextCrackle) {
      this.nextCrackle = t + 0.03 + Math.random() * 0.22;
      if (this.nearFire > 0.02) this.noise(t, 0.01 + Math.random() * 0.03, this.nearFire * Math.random() * 0.3, "bandpass", 900 + Math.random() * 3000);
    }
    if (t > this.nextTick) {
      this.nextTick = t + 1;
      this.tock = !this.tock;
      if (this.nearClock > 0.02) this.noise(t, 0.035, this.nearClock * 0.18, "bandpass", this.tock ? 1800 : 2500);
    }
  }

  private get now() {
    return this.ctx?.currentTime;
  }

  click() {
    const t = this.now;
    if (t === undefined) return;
    this.noise(t, 0.03, 0.5, "bandpass", 2600);
    this.noise(t + 0.06, 0.03, 0.3, "bandpass", 1500);
  }

  clunk() {
    const t = this.now;
    if (t === undefined) return;
    this.tone(160, t, 0.25, 0.5, "sine", this.fx, { to: 55 });
    this.noise(t, 0.06, 0.4, "lowpass", 900);
  }

  /** A struck bell: inharmonic partials with long tails. */
  bell(base = 196, vol = 0.22, delay = 0) {
    const t = this.now;
    if (t === undefined) return;
    [[0.5, 0.6, 5], [1, 1, 4], [1.19, 0.6, 3], [1.5, 0.4, 2.4], [2, 0.5, 2], [2.74, 0.25, 1.4], [3.76, 0.15, 1]].forEach(([mul, v, dur]) =>
      this.tone(base * mul, t + delay, dur, vol * v, "sine", this.fx, { wet: 0.5 }),
    );
  }

  chime() {
    const t = this.now;
    if (t === undefined) return;
    [76, 81, 85, 88].forEach((n, i) => this.tone(hz(n), t + i * 0.09, 1.4, 0.12, "sine", this.fx, { wet: 0.8 }));
  }

  sorry() {
    const t = this.now;
    if (t === undefined) return;
    [64, 60].forEach((n, i) => this.tone(hz(n), t + i * 0.16, 0.5, 0.14, "triangle", this.fx));
  }

  pop() {
    const t = this.now;
    if (t === undefined) return;
    this.tone(520, t, 0.12, 0.7, "sine", this.fx, { to: 120 });
    this.noise(t, 0.05, 0.6, "lowpass", 2500);
    this.noise(t + 0.08, 1.4, 0.12, "highpass", 5000, this.fx, { attack: 0.1 });
  }

  purr() {
    const t = this.now;
    if (t === undefined) return;
    for (let i = 0; i < 46; i++) this.noise(t + i * 0.045, 0.035, 0.22 * (0.6 + 0.4 * Math.sin(i / 4)), "lowpass", 260);
    this.tone(640, t + 0.3, 0.55, 0.08, "sawtooth", this.fx, { attack: 0.12, to: 470 });
  }

  whoosh() {
    const t = this.now;
    if (t === undefined) return;
    this.noise(t, 1.1, 0.07, "bandpass", 500, this.fx, { to: 2200, attack: 0.4 });
  }

  boom(distance = 1) {
    const t = this.now;
    if (t === undefined) return;
    const v = (0.25 + this.outside * 0.3) / distance;
    this.noise(t, 1.3, v * 1.6, "lowpass", 420, this.fx, { to: 70, wet: 0.7 });
    for (let i = 0; i < 14; i++) this.noise(t + 0.15 + Math.random() * 0.9, 0.015, v * 0.35 * Math.random(), "highpass", 3500);
  }

  /** Something very large sings. */
  whaleSong(delay = 0, root = 1) {
    const t0 = this.now;
    if (t0 === undefined) return;
    const t = t0 + delay;
    const phrase: [number, number, number, number][] = [
      [0, 140, 310, 2.2],
      [2.0, 330, 180, 1.8],
      [3.6, 110, 95, 1.6],
      [4.9, 220, 520, 2.6],
    ];
    for (const [at, from, to, dur] of phrase) {
      for (const [mul, vol] of [[1, 0.22], [2.01, 0.07], [0.5, 0.12]]) {
        this.tone(from * mul * root, t + at, dur, vol, "sine", this.fx, { attack: dur * 0.35, to: to * mul * root, wet: 1.6 });
      }
    }
  }

  rumble(dur = 5) {
    const t = this.now;
    if (t === undefined) return;
    this.noise(t, dur, 0.5, "lowpass", 110, this.fx, { attack: dur * 0.5 });
    this.tone(38, t, dur, 0.3, "sine", this.fx, { attack: dur * 0.5, to: 55 });
  }

  shimmer(dur = 3) {
    const t = this.now;
    if (t === undefined) return;
    for (let i = 0; i < 40; i++) this.tone(hz(84 + [0, 2, 4, 7, 9, 12, 14, 16][Math.floor(Math.random() * 8)]), t + Math.random() * dur, 0.9, 0.025, "sine", this.fx, { wet: 1 });
  }
}
