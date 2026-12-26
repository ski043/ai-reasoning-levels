import tune from "@/lib/tune.json";

const NOTE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (name: string) => {
  const semitone = NOTE[name[0]] + (name[1] === "#" ? 1 : 0);
  return 440 * 2 ** ((semitone - 9) / 12 + (Number(name[name.length - 1]) - 4));
};

/** Every sound in the room is synthesised here. Nothing plays until the guest first touches the page. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private room!: GainNode;
  private noise!: AudioBuffer;
  private wind!: GainNode;
  private windTone!: BiquadFilterNode;
  private purr!: GainNode;
  private purrLfo!: GainNode;
  private rumbleGain!: GainNode;
  muted = false;
  /** Seconds per beat of the music box, and where in the tune it is. */
  private nextBeat = 0;
  beat = 0;
  playing = false;
  tempo = 0.46;

  start() {
    if (this.ctx) {
      if (this.ctx.state === "suspended" && !document.hidden) void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === "undefined") return;
    const c = (this.ctx = new AudioContext());
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.68;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -14;
    this.out.connect(limiter).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // A small wooden room: noise with a quick decay as the reverb.
    const ir = c.createBuffer(2, c.sampleRate * 1.6, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const b = ir.getChannelData(ch);
      for (let i = 0; i < b.length; i++) b[i] = (Math.random() * 2 - 1) * Math.exp((-i / c.sampleRate) * 4.2);
    }
    const conv = c.createConvolver();
    conv.buffer = ir;
    this.room = c.createGain();
    this.room.gain.value = 0.3;
    this.room.connect(conv).connect(this.out);

    this.wind = c.createGain();
    this.windTone = this.filter("bandpass", 320, 0.6);
    this.loop().connect(this.windTone).connect(this.wind).connect(this.out);
    this.wind.gain.value = 0;
    // The purr: very low noise, chopped 24 times a second, breathing in and out.
    this.purr = c.createGain();
    this.purr.gain.value = 0;
    const chop = c.createGain();
    chop.gain.value = 0.5;
    const osc = c.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = 23;
    this.purrLfo = c.createGain();
    this.purrLfo.gain.value = 0.5;
    osc.connect(this.purrLfo).connect(chop.gain);
    osc.start();
    this.loop(0.5).connect(this.filter("lowpass", 170, 0.8)).connect(chop).connect(this.purr).connect(this.out);
    this.rumbleGain = c.createGain();
    this.rumbleGain.gain.value = 0;
    this.loop(0.35).connect(this.filter("lowpass", 75, 1.2)).connect(this.rumbleGain).connect(this.out);
  }

  /** Falls silent while nobody can see the room. */
  sleep(on: boolean) {
    if (this.ctx && this.ctx.state !== "closed") void (on ? this.ctx.suspend() : this.ctx.resume());
  }
  close() {
    if (this.ctx && this.ctx.state !== "closed") void this.ctx.close();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.68, this.ctx.currentTime, 0.05);
  }

  private filter(type: BiquadFilterType, f: number, q = 1) {
    const b = this.ctx!.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }
  private loop(rate = 1) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(0, Math.random() * 2);
    return s;
  }
  private env(at: number, attack: number, peak: number, decay: number, wet = 0.5) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(this.out);
    if (wet) {
      const w = this.ctx!.createGain();
      w.gain.value = wet;
      g.connect(w).connect(this.room);
    }
    return g;
  }
  private tone(f: number, at: number, peak: number, decay: number, type: OscillatorType = "sine", attack = 0.003, to?: number, wet = 0.5) {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    if (to) o.frequency.exponentialRampToValueAtTime(to, at + attack + decay);
    o.connect(this.env(at, attack, peak, decay, wet));
    o.start(at);
    o.stop(at + attack + decay + 0.05);
    return o;
  }
  private burst(at: number, f: number, q: number, peak: number, decay: number, type: BiquadFilterType = "bandpass", attack = 0.002, wet = 0.4) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    const b = this.filter(type, f, q);
    s.connect(b).connect(this.env(at, attack, peak, decay, wet));
    s.start(at, Math.random() * 2);
    s.stop(at + attack + decay + 0.05);
    return b;
  }
  private get now() {
    return this.ctx!.currentTime + 0.01;
  }
  private get ready() {
    return !!this.ctx && this.ctx.state === "running";
  }

  /** Called every frame. */
  ambience(outdoors: number, storm: number, purr: number, breath: number, rumble: number) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.wind.gain.setTargetAtTime(0.012 + outdoors * 0.07 + storm * 0.3, t, 0.25);
    this.windTone.frequency.setTargetAtTime(260 + storm * 420 + Math.sin(t * 0.37) * 80, t, 0.4);
    this.purr.gain.setTargetAtTime(purr * (0.3 + outdoors * 0.35) * (0.65 + 0.35 * breath), t, 0.15);
    this.rumbleGain.gain.setTargetAtTime(rumble * 1.5, t, 0.08);
    if (this.playing) {
      if (this.nextBeat < t - 0.5) this.nextBeat = t + 0.05;
      while (this.nextBeat < t + 0.12) {
        for (const [b, n] of tune.notes as [number, string][]) if (b >= this.beat && b < this.beat + 0.5) this.pluck(pitch(n) * 2, this.nextBeat + (b - this.beat) * this.tempo);
        this.nextBeat += 0.5 * this.tempo;
        this.beat = (this.beat + 0.5) % tune.beats;
      }
    }
  }
  private pluck(f: number, at: number) {
    this.tone(f, at, 0.075, 1.5, "sine", 0.002, undefined, 0.9);
    this.tone(f * 2.01, at, 0.022, 0.7, "sine", 0.002, undefined, 0.9);
    this.tone(f * 5.42, at, 0.012, 0.12);
    this.burst(at, 5200, 3, 0.01, 0.02);
  }

  click(up: boolean) {
    if (!this.ready) return;
    this.burst(this.now, up ? 2600 : 1900, 3, 0.35, 0.03);
    this.tone(up ? 240 : 190, this.now, 0.2, 0.05, "triangle");
  }
  step(outdoors: boolean) {
    if (!this.ready) return;
    if (outdoors) this.burst(this.now, 1500 + Math.random() * 500, 0.8, 0.05, 0.12, "bandpass", 0.03, 0);
    else {
      this.tone(95 + Math.random() * 20, this.now, 0.1, 0.09, "sine", 0.004, 60);
      this.burst(this.now, 700, 1, 0.025, 0.04);
    }
  }
  button() {
    if (!this.ready) return;
    this.tone(150, this.now, 0.5, 0.18, "sine", 0.002, 50);
    this.burst(this.now, 900, 1.5, 0.3, 0.05);
    this.burst(this.now + 0.12, 2400, 4, 0.18, 0.03);
  }
  thud(strength: number) {
    if (!this.ready) return;
    const t = this.now;
    this.tone(70, t, 0.9 * strength, 0.9, "sine", 0.004, 28);
    this.burst(t, 240, 0.7, 0.6 * strength, 0.25, "lowpass");
    // The whole dome rings.
    for (const [f, a] of [[523, 0.12], [1187, 0.07], [2093, 0.05], [3310, 0.03]]) this.tone(f, t, a * strength, 3.2, "sine", 0.004, undefined, 0.8);
    for (let i = 0; i < 14; i++) this.tone(1800 + Math.random() * 3800, t + 0.05 + Math.random() * 0.9, 0.018 * strength, 0.16, "sine", 0.002, undefined, 0.9);
  }
  sniff() {
    if (!this.ready) return;
    for (const d of [0, 0.42, 0.95]) this.burst(this.now + d, 480 + d * 180, 1.1, 0.3, 0.2, "bandpass", 0.13);
  }
  /** A very large, very polite question. */
  mrrp() {
    if (!this.ready) return;
    const c = this.ctx!, t = this.now, o = c.createOscillator(), v = c.createOscillator(), vg = c.createGain(), f = this.filter("bandpass", 380, 2.2), g = c.createGain();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(82, t);
    o.frequency.linearRampToValueAtTime(128, t + 0.75);
    o.frequency.linearRampToValueAtTime(176, t + 1.25);
    v.frequency.value = 21;
    vg.gain.setValueAtTime(22, t);
    vg.gain.linearRampToValueAtTime(0, t + 0.9);
    v.connect(vg).connect(o.frequency);
    f.frequency.setValueAtTime(320, t);
    f.frequency.linearRampToValueAtTime(980, t + 1.1);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.25);
    g.gain.setValueAtTime(0.55, t + 0.95);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    o.connect(f).connect(g).connect(this.out);
    g.connect(this.room);
    o.start(t);
    v.start(t);
    o.stop(t + 1.5);
    v.stop(t + 1.5);
  }
  bell() {
    if (!this.ready) return;
    const t = this.now;
    for (const [r, a, d] of [[0.5, 0.2, 4.5], [1, 0.22, 3.6], [1.19, 0.12, 2.8], [1.5, 0.09, 2.2], [2, 0.1, 1.8], [2.74, 0.05, 1.1], [4.07, 0.03, 0.6]]) this.tone(174 * r, t, a, d, "sine", 0.004, undefined, 0.7);
  }
  launch() {
    if (!this.ready) return;
    this.tone(700, this.now, 0.018, 0.7, "sine", 0.08, 1900);
  }
  pop(distance: number) {
    if (!this.ready) return;
    const t = this.now, a = Math.min(0.5, 9 / distance);
    this.tone(120, t, a, 0.35, "sine", 0.003, 38);
    this.burst(t, 420, 0.6, a * 0.8, 0.35, "lowpass");
    for (let i = 0; i < 9; i++) this.burst(t + 0.25 + Math.random() * 0.9, 3000 + Math.random() * 3000, 4, 0.035 * a * 3, 0.025);
  }
  cork() {
    if (!this.ready) return;
    this.tone(520, this.now, 0.5, 0.07, "sine", 0.001, 1500);
    this.burst(this.now, 1300, 1.2, 0.5, 0.06);
    this.burst(this.now + 0.05, 5200, 0.6, 0.09, 1.8, "highpass", 0.05);
  }
  creak() {
    if (!this.ready) return;
    for (let i = 0; i < 7; i++) this.tone(260 + i * 22 + Math.random() * 18, this.now + i * 0.045, 0.012, 0.05, "sawtooth");
    this.burst(this.now, 500, 1, 0.04, 0.35, "bandpass", 0.1);
  }
  splash() {
    if (!this.ready) return;
    for (let i = 0; i < 6; i++) this.tone(420 + Math.random() * 700, this.now + i * 0.06, 0.05, 0.09, "sine", 0.003, 900 + Math.random() * 700);
  }
  puff() {
    if (this.ready) this.burst(this.now, 1100, 0.7, 0.14, 0.16, "bandpass", 0.02);
  }
  page() {
    if (this.ready) this.burst(this.now, 3400, 0.8, 0.08, 0.16, "bandpass", 0.05);
  }
}
