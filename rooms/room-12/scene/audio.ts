// All sound is synthesised here; there are no audio files.

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private dry!: GainNode;
  private wet!: GainNode;
  private noiseBuffer!: AudioBuffer;
  private hum: GainNode | null = null;
  private rumbleGain: GainNode | null = null;
  private timers: number[] = [];
  private gramophoneNodes: { stop: () => void } | null = null;
  muted = false;
  /** 0..1, how far the sea has gone quiet. */
  hush = 0;

  /** Must be called from a click or key press. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 8;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(limiter);
    this.dry = ctx.createGain();
    this.dry.connect(this.master);

    // a long, dark reverb made from decaying noise
    const length = ctx.sampleRate * 4.5;
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = impulse.getChannelData(c);
      let low = 0;
      for (let i = 0; i < length; i++) {
        low += (Math.random() * 2 - 1 - low) * 0.35;
        data[i] = low * Math.pow(1 - i / length, 3);
      }
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.8;
    this.wet.connect(reverb);
    reverb.connect(this.master);

    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < data.length; i++) {
      brown = (brown + (Math.random() * 2 - 1) * 0.06) * 0.995;
      data[i] = brown * 2.2 + (Math.random() * 2 - 1) * 0.12;
    }
    this.ambience();
  }

  /** Goes quiet while the room is out of sight, say in a tab or frame left behind. */
  setActive(active: boolean) {
    if (this.ctx) void (active ? this.ctx.resume() : this.ctx.suspend());
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.ctx.currentTime, 0.08);
  }

  private env(gain: number, attack: number, decay: number, at: number, reverb = 0) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(this.dry);
    if (reverb) {
      const send = ctx.createGain();
      send.gain.value = reverb;
      g.connect(send);
      send.connect(this.wet);
    }
    return g;
  }

  private tone(
    freq: number,
    { gain = 0.1, attack = 0.005, decay = 0.4, type = "sine" as OscillatorType, to = 0, reverb = 0, delay = 0, out = null as AudioNode | null } = {},
  ) {
    if (!this.ctx) return;
    const at = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + attack + decay);
    const g = this.env(gain, attack, decay, at, reverb);
    if (out) {
      g.disconnect();
      g.connect(out);
    }
    osc.connect(g);
    osc.start(at);
    osc.stop(at + attack + decay + 0.05);
  }

  private noise({ gain = 0.2, attack = 0.003, decay = 0.1, freq = 800, q = 1, type = "bandpass" as BiquadFilterType, to = 0, reverb = 0, delay = 0 } = {}) {
    if (!this.ctx) return;
    const at = this.ctx.currentTime + delay;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, at);
    if (to) filter.frequency.exponentialRampToValueAtTime(to, at + attack + decay);
    source.connect(filter);
    filter.connect(this.env(gain, attack, decay, at, reverb));
    source.start(at, Math.random() * 1.5);
    source.stop(at + attack + decay + 0.05);
  }

  private every(min: number, max: number, fn: () => void) {
    const next = () => {
      this.timers.push(
        window.setTimeout(() => {
          if (!document.hidden && this.ctx?.state === "running" && this.hush < 0.5) fn();
          next();
        }, (min + Math.random() * (max - min)) * 1000),
      );
    };
    next();
  }

  private ambience() {
    const ctx = this.ctx!;
    const bed = ctx.createGain();
    bed.gain.value = 0;
    bed.gain.setTargetAtTime(1, ctx.currentTime, 2);
    bed.connect(this.dry);
    // the pressure of four kilometres of water
    for (const [freq, level, rate] of [[48, 0.07, 0.07], [72.3, 0.035, 0.11], [96.8, 0.014, 0.17]]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.value = level * 0.6;
      lfo.connect(depth).connect(g.gain);
      osc.connect(g).connect(bed);
      osc.start();
      lfo.start();
    }
    const wash = ctx.createBufferSource();
    wash.buffer = this.noiseBuffer;
    wash.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 210;
    const level = ctx.createGain();
    level.gain.value = 0.11;
    wash.connect(filter).connect(level).connect(bed);
    wash.start();

    this.hum = ctx.createGain();
    this.hum.gain.value = 0.006;
    this.hum.connect(this.dry);
    for (const freq of [100, 200.6]) {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = freq;
      osc.connect(this.hum);
      osc.start();
    }

    this.every(2.5, 7, () => this.bubbles());
    this.every(9, 22, () => this.creak(0.05));
    this.every(24, 50, () => this.moan(0.05));
  }

  setLamps(on: boolean) {
    if (this.ctx && this.hum) this.hum.gain.setTargetAtTime(on ? 0.006 : 0, this.ctx.currentTime, 0.1);
  }

  bubbles() {
    const n = 2 + Math.floor(Math.random() * 6);
    for (let i = 0; i < n; i++) {
      const f = 260 + Math.random() * 700;
      this.tone(f, { gain: 0.018, decay: 0.07, to: f * 1.9, delay: i * (0.05 + Math.random() * 0.09), reverb: 0.5 });
    }
  }

  creak(gain = 0.12) {
    const f = 55 + Math.random() * 90;
    this.tone(f, { gain: gain * 0.5, attack: 0.25, decay: 1.1, type: "sawtooth", to: f * (0.7 + Math.random() * 0.7), reverb: 0.9 });
    this.noise({ gain: gain * 2.2, attack: 0.3, decay: 0.8, freq: f * 6, q: 22, to: f * 4, reverb: 0.8 });
  }

  /** A far-off call. */
  moan(gain = 0.08) {
    this.sing([[52, 55, 1.8], [55, 50, 2.2]], gain);
  }

  /**
   * Her voice: each note glides from one pitch to another, with vibrato, a
   * couple of formants and a lot of water around it.
   */
  sing(notes: [number, number, number][], gain = 0.3) {
    const ctx = this.ctx;
    if (!ctx) return;
    let at = ctx.currentTime + 0.05;
    for (const [from, to, seconds] of notes) {
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, at);
      out.gain.exponentialRampToValueAtTime(gain, at + seconds * 0.3);
      out.gain.setValueAtTime(gain, at + seconds * 0.65);
      out.gain.exponentialRampToValueAtTime(0.0001, at + seconds + 0.5);
      out.connect(this.wet);
      const direct = ctx.createGain();
      direct.gain.value = 0.45;
      out.connect(direct).connect(this.dry);
      const vibrato = ctx.createOscillator();
      vibrato.frequency.value = 4.2 + Math.random() * 1.4;
      const depth = ctx.createGain();
      depth.gain.value = midi(from) * 0.018;
      vibrato.connect(depth);
      vibrato.start(at);
      vibrato.stop(at + seconds + 0.6);
      const voices: [number, OscillatorType, number, number][] = [
        [1, "sine", 0.7, 0],
        [2.003, "sine", 0.22, 0],
        [1, "sawtooth", 0.3, 620],
        [1.005, "sawtooth", 0.16, 1180],
      ];
      for (const [ratio, type, level, formant] of voices) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(midi(from) * ratio, at);
        osc.frequency.exponentialRampToValueAtTime(midi(to) * ratio, at + seconds * 0.85);
        osc.frequency.exponentialRampToValueAtTime(midi(to - 1.5) * ratio, at + seconds + 0.4);
        depth.connect(osc.frequency);
        const g = ctx.createGain();
        g.gain.value = level;
        if (formant) {
          const filter = ctx.createBiquadFilter();
          filter.type = "bandpass";
          filter.frequency.setValueAtTime(formant * 0.8, at);
          filter.frequency.linearRampToValueAtTime(formant * 1.35, at + seconds);
          filter.Q.value = 5;
          osc.connect(filter).connect(g);
        } else osc.connect(g);
        g.connect(out);
        osc.start(at);
        osc.stop(at + seconds + 0.6);
      }
      at += seconds * 0.92;
    }
  }

  step(onRug: boolean) {
    this.noise({ gain: onRug ? 0.05 : 0.11, decay: 0.07, freq: onRug ? 190 : 320, q: 1.2 });
    if (!onRug) this.tone(95 + Math.random() * 30, { gain: 0.03, decay: 0.06 });
  }

  click() {
    this.tone(1800, { gain: 0.03, decay: 0.03, type: "triangle" });
  }

  switchClunk() {
    this.noise({ gain: 0.6, decay: 0.035, freq: 2600, q: 2 });
    this.tone(140, { gain: 0.22, decay: 0.09, to: 60 });
    this.noise({ gain: 0.3, decay: 0.03, freq: 1500, q: 3, delay: 0.055 });
  }

  button() {
    this.noise({ gain: 0.5, decay: 0.05, freq: 900, q: 2 });
    this.tone(110, { gain: 0.3, decay: 0.18, to: 48 });
    this.ping(0.35);
  }

  ping(delay = 0) {
    this.tone(1180, { gain: 0.2, decay: 2.2, reverb: 1.3, delay });
    this.tone(1771, { gain: 0.04, decay: 1.2, reverb: 1, delay });
  }

  cloche() {
    this.tone(2100, { gain: 0.04, decay: 0.5, reverb: 0.4 });
    this.tone(3320, { gain: 0.025, decay: 0.3, reverb: 0.4 });
  }

  heartbeat() {
    this.tone(58, { gain: 0.5, attack: 0.02, decay: 0.22, to: 36 });
    this.tone(52, { gain: 0.36, attack: 0.02, decay: 0.28, to: 32, delay: 0.3 });
  }

  eyeOpens() {
    this.noise({ gain: 0.18, attack: 0.7, decay: 1.2, freq: 160, q: 3, to: 520, reverb: 0.7 });
    this.tone(64, { gain: 0.2, attack: 0.8, decay: 1.6, to: 98, reverb: 0.5 });
  }

  glassStrain() {
    this.noise({ gain: 0.5, attack: 0.02, decay: 0.16, freq: 3400, q: 30, to: 2500, reverb: 0.6 });
    this.noise({ gain: 0.35, attack: 0.02, decay: 0.3, freq: 1900, q: 25, delay: 0.22, reverb: 0.6 });
    this.creak(0.18);
  }

  surge() {
    this.noise({ gain: 0.6, attack: 1.1, decay: 2.8, freq: 90, to: 620, q: 0.8, type: "lowpass", reverb: 0.8 });
  }

  rumble(level: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.rumbleGain) {
      if (level <= 0) return;
      this.rumbleGain = ctx.createGain();
      this.rumbleGain.gain.value = 0;
      this.rumbleGain.connect(this.dry);
      const source = ctx.createBufferSource();
      source.buffer = this.noiseBuffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 85;
      const boost = ctx.createGain();
      boost.gain.value = 1.4;
      source.connect(filter).connect(boost).connect(this.rumbleGain);
      source.start();
      const sub = ctx.createOscillator();
      sub.frequency.value = 31;
      const g = ctx.createGain();
      g.gain.value = 0.35;
      sub.connect(g).connect(this.rumbleGain);
      sub.start();
    }
    this.rumbleGain.gain.setTargetAtTime(level * 0.6, ctx.currentTime, 0.25);
  }

  bell() {
    for (const [ratio, gain, decay] of [[1, 0.12, 2.4], [2.76, 0.05, 1.2], [5.4, 0.025, 0.6]]) {
      this.tone(880 * ratio, { gain, decay, reverb: 0.6 });
    }
  }

  chirp() {
    this.sing([[76, 83, 0.35], [83, 72, 0.6]], 0.12);
  }

  private pluck(note: number, delay: number, gain: number, out: AudioNode | null = null) {
    this.tone(midi(note), { gain, decay: 1.5, delay, reverb: out ? 0 : 0.5, out });
    this.tone(midi(note) * 3.01, { gain: gain * 0.25, decay: 0.35, delay, out });
  }

  musicBox() {
    const tune = [81, 84, 88, 86, 84, 81, 79, 81, 76, 79, 81, 84, 83, 79, 76, 74, 76, 81];
    tune.forEach((note, i) => this.pluck(note, i * 0.34 + (i > 8 ? 0.2 : 0), 0.06));
  }

  get gramophonePlaying() {
    return !!this.gramophoneNodes;
  }

  /** A slow waltz through a tinny horn, with crackle. */
  toggleGramophone(): boolean {
    const ctx = this.ctx;
    if (!ctx) return false;
    if (this.gramophoneNodes) {
      this.gramophoneNodes.stop();
      this.gramophoneNodes = null;
      return false;
    }
    const horn = ctx.createBiquadFilter();
    horn.type = "bandpass";
    horn.frequency.value = 1100;
    horn.Q.value = 0.7;
    const volume = ctx.createGain();
    volume.gain.value = 1.6;
    horn.connect(volume).connect(this.dry);
    const send = ctx.createGain();
    send.gain.value = 0.25;
    volume.connect(send).connect(this.wet);

    const chords = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59], [57, 60, 64], [50, 53, 57], [52, 56, 59], [57, 60, 64]];
    const melody = [
      [76, 0, 72], [77, 0, 69], [74, 76, 77], [76, 0, 71],
      [72, 74, 76], [74, 0, 69], [71, 72, 68], [69, 0, 0],
    ];
    const beat = 0.52;
    let bar = 0;
    const play = () => {
      if (ctx.state === "suspended") return;
      const i = bar % 8;
      this.tone(midi(chords[i][0] - 12), { gain: 0.09, decay: 0.5, type: "triangle", out: horn });
      for (const note of chords[i]) {
        this.tone(midi(note), { gain: 0.03, decay: 0.3, delay: beat, type: "triangle", out: horn });
        this.tone(midi(note), { gain: 0.025, decay: 0.3, delay: beat * 2, type: "triangle", out: horn });
      }
      melody[i].forEach((note, k) => {
        if (note) this.tone(midi(note), { gain: 0.075, attack: 0.05, decay: beat * 1.4, delay: k * beat, type: "triangle", out: horn });
      });
      for (let k = 0; k < 9; k++) {
        this.noise({ gain: 0.01 + Math.random() * 0.03, decay: 0.006, freq: 4000 + Math.random() * 3000, delay: Math.random() * beat * 3 });
      }
      bar++;
    };
    play();
    const timer = window.setInterval(play, beat * 3 * 1000);
    this.gramophoneNodes = {
      stop: () => {
        window.clearInterval(timer);
        volume.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
      },
    };
    return true;
  }

  dispose() {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.gramophoneNodes?.stop();
    void this.ctx?.close();
    this.ctx = null;
  }
}
