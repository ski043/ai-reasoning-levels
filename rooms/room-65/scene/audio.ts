/** Every sound is synthesised here; there are no audio files. */
const SEMITONE = (n: number) => 440 * 2 ** ((n - 69) / 12);

// Auld Lang Syne (traditional), as [MIDI note, beats].
const AULD: [number, number][] = [
  [60, 1], [65, 1.5], [65, 0.5], [65, 1], [69, 1], [67, 1.5], [65, 0.5], [67, 1], [69, 1],
  [65, 1.5], [65, 0.5], [69, 1], [72, 1], [74, 3], [74, 1],
  [72, 1.5], [69, 0.5], [69, 1], [65, 1], [67, 1.5], [65, 0.5], [67, 1], [69, 1],
  [65, 1.5], [62, 0.5], [62, 1], [60, 1], [65, 3], [74, 1],
  [72, 1.5], [69, 0.5], [69, 1], [65, 1], [67, 1.5], [65, 0.5], [67, 1], [74, 1],
  [72, 1.5], [69, 0.5], [69, 1], [72, 1], [74, 3], [74, 1],
  [72, 1.5], [69, 0.5], [69, 1], [65, 1], [67, 1.5], [65, 0.5], [67, 1], [69, 1],
  [65, 1.5], [62, 0.5], [62, 1], [60, 1], [65, 4],
];
const AULD_CHORDS = [
  [53, 57, 60], [48, 55, 64], [53, 57, 60], [46, 58, 62], [53, 57, 60], [48, 55, 64], [46, 58, 62], [53, 57, 60],
  [53, 57, 60], [48, 55, 64], [53, 57, 60], [46, 58, 62], [53, 57, 60], [48, 55, 64], [46, 58, 62], [53, 57, 60],
];

// Gramophone: a slow jazz waltz over a ii-V-I that never quite resolves.
const WALTZ = [
  { bass: 43, chord: [58, 62, 65, 69], scale: [67, 69, 70, 74, 77] },
  { bass: 48, chord: [58, 62, 64, 69], scale: [67, 69, 72, 74, 76] },
  { bass: 41, chord: [57, 60, 64, 67], scale: [65, 69, 72, 76, 77] },
  { bass: 50, chord: [57, 60, 65, 66], scale: [66, 69, 72, 74, 77] },
  { bass: 43, chord: [58, 62, 65, 69], scale: [67, 70, 74, 77, 79] },
  { bass: 48, chord: [58, 61, 64, 69], scale: [67, 70, 73, 76, 79] },
  { bass: 41, chord: [57, 60, 64, 67], scale: [69, 72, 76, 77, 81] },
  { bass: 41, chord: [57, 60, 62, 67], scale: [65, 69, 72, 74, 77] },
];

export class RoomAudio {
  private ctx?: AudioContext;
  private master!: GainNode;
  private hall!: ConvolverNode;
  private record!: GainNode;
  private recordFilter!: BiquadFilterNode;
  private wind!: GainNode;
  private engine!: GainNode;
  private engineOscillators: OscillatorNode[] = [];
  private bend!: ConstantSourceNode;
  private noise!: AudioBuffer;
  private bar = 0;
  private nextBar = 0;
  private lastNote = 72;
  private muted = false;
  private spinning = true;
  private engineLevel = 1;

  get playing() {
    return this.spinning;
  }

  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    const limiter = ctx.createDynamicsCompressor();
    this.master.connect(limiter).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const impulse = ctx.createBuffer(2, ctx.sampleRate * 2.6, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = impulse.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2;
    }
    this.hall = ctx.createConvolver();
    this.hall.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    this.hall.connect(wet).connect(this.master);

    this.bend = ctx.createConstantSource();
    this.bend.offset.value = 0;
    this.bend.start();
    this.recordFilter = ctx.createBiquadFilter();
    this.recordFilter.type = "bandpass";
    this.recordFilter.frequency.value = 1150;
    this.recordFilter.Q.value = 0.45;
    this.record = ctx.createGain();
    this.record.gain.value = 0.34;
    this.record.connect(this.recordFilter).connect(this.master);
    this.recordFilter.connect(this.hall);
    const crackle = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const cd = crackle.getChannelData(0);
    for (let i = 0; i < cd.length; i++) cd[i] = Math.random() < 0.0004 ? (Math.random() - 0.5) * 0.9 : (Math.random() - 0.5) * 0.012;
    this.loop(crackle, this.record, 1);

    this.wind = ctx.createGain();
    this.wind.gain.value = 0.02;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.6;
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.11;
    const gustDepth = ctx.createGain();
    gustDepth.gain.value = 170;
    gust.connect(gustDepth).connect(windFilter.frequency);
    gust.start();
    this.loop(this.noise, windFilter, 0.7);
    windFilter.connect(this.wind).connect(this.master);

    this.engine = ctx.createGain();
    this.engine.gain.value = 0.05;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 150;
    for (const f of [41, 41.6, 82.3, 123.4]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      o.connect(low);
      o.start();
      this.engineOscillators.push(o);
    }
    low.connect(this.engine).connect(this.master);
    this.nextBar = ctx.currentTime + 0.4;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  toggleRecord() {
    if (!this.ctx) return this.spinning;
    this.spinning = !this.spinning;
    this.windRecord(this.spinning ? 1 : 0, 0.9);
    return this.spinning;
  }

  /** Slows the turntable to a halt or lets it pick up speed again, pitch and all. */
  private windRecord(to: 0 | 1, seconds: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const { offset } = this.bend;
    offset.cancelScheduledValues(t);
    offset.setValueAtTime(to ? -2400 : 0, t);
    offset.linearRampToValueAtTime(to ? 0 : -3600, t + seconds);
    this.record.gain.cancelScheduledValues(t);
    this.record.gain.setValueAtTime(to ? 0 : 0.34, t);
    this.record.gain.linearRampToValueAtTime(to ? 0.34 : 0, t + seconds);
    if (to) this.nextBar = t + 0.1;
  }

  /** Called every frame. */
  update(outside: number, engine: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.wind.gain.setTargetAtTime(0.012 + outside * 0.17 * (0.3 + 0.7 * engine), t, 0.25);
    this.engine.gain.setTargetAtTime((0.05 + outside * 0.05) * engine, t, 0.2);
    if (Math.abs(engine - this.engineLevel) > 0.01) {
      this.engineLevel = engine;
      this.engineOscillators.forEach((o) => o.detune.setTargetAtTime((engine - 1) * 1900, t, 0.1));
    }
    this.recordFilter.frequency.setTargetAtTime(1150 - outside * 550, t, 0.3);
    if (this.spinning && t > this.nextBar - 0.25) {
      if (this.nextBar < t) this.nextBar = t + 0.05;
      this.waltzBar(this.nextBar);
      this.nextBar += 2.1;
    }
  }

  private loop(buffer: AudioBuffer, to: AudioNode, rate: number) {
    const s = this.ctx!.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(to);
    s.start();
  }

  private tone(at: number, note: number, length: number, gain: number, to: AudioNode, type: OscillatorType = "triangle", attack = 0.01, bend = false) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = SEMITONE(note);
    if (bend) this.bend.connect(o.detune);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    o.connect(g).connect(to);
    o.start(at);
    o.stop(at + length + 0.05);
    if (bend) o.onended = () => this.bend.disconnect(o.detune);
  }

  private burst(at: number, length: number, gain: number, frequency: number, type: BiquadFilterType, to: AudioNode = this.master, q = 0.7) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(frequency, at);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    s.connect(f).connect(g).connect(to);
    s.start(at, Math.random() * 1.5);
    s.stop(at + length);
    return f;
  }

  private waltzBar(at: number) {
    const { bass, chord, scale } = WALTZ[this.bar++ % WALTZ.length];
    const beat = 0.7;
    this.tone(at, bass, 0.9, 0.5, this.record, "triangle", 0.02, true);
    for (const b of [1, 2]) {
      for (const n of chord) this.tone(at + b * beat, n, 0.42, 0.085, this.record, "triangle", 0.015, true);
      this.burst(at + b * beat, 0.12, 0.05, 6000, "highpass", this.record);
    }
    let t = 0;
    while (t < 3) {
      const length = [1, 1, 1.5, 2, 0.5][Math.floor(Math.random() * 5)];
      if (Math.random() < 0.74) {
        const near = scale.filter((n) => Math.abs(n - this.lastNote) < 8 && n !== this.lastNote);
        const note = near[Math.floor(Math.random() * near.length)] ?? scale[2];
        this.lastNote = note;
        const swing = t % 1 ? 0.12 : 0;
        this.tone(at + (t + swing) * beat, note, length * beat * 1.05, 0.2, this.record, "sine", 0.05, true);
        this.tone(at + (t + swing) * beat, note + 12, length * beat * 0.6, 0.03, this.record, "sine", 0.05, true);
      }
      t += length;
    }
  }

  private now() {
    return this.ctx?.currentTime ?? 0;
  }

  click() {
    if (!this.ctx) return;
    const t = this.now();
    this.burst(t, 0.03, 0.5, 2600, "bandpass", this.master, 2);
    this.burst(t + 0.045, 0.05, 0.4, 900, "bandpass", this.master, 2);
  }

  tick(loud: number) {
    if (!this.ctx) return;
    const t = this.now();
    this.burst(t, 0.035, 0.06 + 1.1 * loud, 3100, "bandpass", this.master, 5);
    if (loud > 0.3) this.tone(t, 52, 0.25, 0.7 * loud, this.hall, "sine", 0.004);
  }

  door() {
    if (!this.ctx) return;
    const t = this.now();
    this.burst(t, 0.06, 0.35, 700, "bandpass", this.master, 2);
    this.burst(t + 0.05, 0.9, 0.12, 380, "lowpass");
  }

  clink() {
    if (!this.ctx) return;
    const t = this.now();
    for (const [n, d] of [[98, 0], [103, 0.02], [106, 0.05]]) this.tone(t + d, n, 1.1, 0.05, this.hall, "sine", 0.002);
  }

  page() {
    if (this.ctx) this.burst(this.now(), 0.22, 0.16, 2400, "highpass").frequency.exponentialRampToValueAtTime(5200, this.now() + 0.2);
  }

  press() {
    if (!this.ctx) return;
    const t = this.now();
    this.burst(t, 0.08, 0.9, 320, "lowpass");
    this.tone(t, 31, 0.5, 0.8, this.master, "sine", 0.004);
    this.tone(t + 0.12, 79, 0.9, 0.12, this.hall, "square", 0.004);
    this.tone(t + 0.34, 79, 0.9, 0.12, this.hall, "square", 0.004);
    if (this.spinning) this.windRecord(0, 2.6);
  }

  bell(gain = 0.5) {
    if (!this.ctx) return;
    const t = this.now();
    const base = 146;
    for (const [ratio, g, d] of [[0.5, 0.5, 7], [1, 0.6, 6], [1.19, 0.4, 4.5], [1.5, 0.25, 3.6], [2, 0.45, 3.2], [2.67, 0.2, 2], [4.1, 0.12, 1.1]]) {
      const n = 69 + 12 * Math.log2((base * ratio) / 440);
      this.tone(t, n, d, g * gain * 0.42, this.master, "sine", 0.004);
      this.tone(t, n + 0.06, d * 0.8, g * gain * 0.2, this.hall, "sine", 0.004);
    }
  }

  boom(distance: number, size: number, x: number, crackle: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    // Sound is allowed to be faster than physics here, but it still arrives late.
    const t = ctx.currentTime + Math.min(distance / 900, 1.6);
    const gain = Math.min(0.75, (size / 34) * (70 / (40 + distance)));
    if (gain < 0.008) return;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.8, Math.min(0.8, x / 120));
    pan.connect(this.master);
    pan.connect(this.hall);
    this.burst(t, 0.9, gain, 210, "lowpass", pan).frequency.exponentialRampToValueAtTime(60, t + 0.6);
    this.burst(t, 0.09, gain * 0.5, 1500, "lowpass", pan);
    if (crackle) for (let i = 0; i < 16; i++) this.burst(t + 0.4 + Math.random() * 1.3, 0.025, gain * 0.32, 3800, "highpass", pan);
  }

  whoosh(seconds: number) {
    if (!this.ctx) return;
    const t = this.now();
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.setValueAtTime(120, t);
    f.frequency.exponentialRampToValueAtTime(1500, t + seconds);
    f.frequency.exponentialRampToValueAtTime(200, t + seconds + 1.6);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + seconds);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 1.6);
    s.connect(f).connect(g).connect(this.master);
    s.start(t);
    s.stop(t + seconds + 1.7);
  }

  auldLangSyne() {
    if (!this.ctx) return;
    const beat = 0.58;
    const start = this.now() + 1.6;
    let t = start;
    for (const [note, beats] of AULD) {
      const length = beats * beat;
      this.tone(t, note + 24, 1.7, 0.10, this.hall, "sine", 0.003); // music box
      this.tone(t, note + 24, 1.2, 0.05, this.master, "sine", 0.003);
      this.tone(t, note + 12, length * 1.15, 0.085, this.master, "triangle", 0.05); // choir of one
      this.tone(t, note, length * 1.15, 0.05, this.hall, "sawtooth", 0.09);
      t += length;
    }
    AULD_CHORDS.forEach((chord, i) => {
      const at = start + (1 + i * 4) * beat;
      this.tone(at, chord[0] - 12, 4 * beat, 0.16, this.master, "triangle", 0.05);
      for (const n of chord) this.tone(at, n, 4.3 * beat, 0.035, this.hall, "sawtooth", 0.35);
      for (let k = 0; k < 8; k++) this.tone(at + k * 0.5 * beat, chord[k % 3] + 24 + (k > 3 ? 12 : 0), 0.7, 0.022, this.hall, "sine", 0.003);
    });
  }

  resumeRecord() {
    if (this.spinning) this.windRecord(1, 2.2);
  }

  dispose() {
    void this.ctx?.close();
  }
}
