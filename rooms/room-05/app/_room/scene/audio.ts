/** Every sound is synthesised here, live. No recordings. */

export class RoomAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private verb!: ConvolverNode;
  private deep!: GainNode;
  private air!: GainNode;
  private hum!: GainNode;
  private noise!: AudioBuffer;
  private timers: number[] = [];
  private melody: number | null = null;
  private radio: { stop(): void } | null = null;
  private muted = false;
  /** 1 under the sea, 0 when it has gone */
  private under = 1;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -10; limit.ratio.value = 8;
    this.master.connect(limit).connect(ctx.destination);

    const len = ctx.sampleRate * 4;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.verb = ctx.createConvolver();
    const ir = ctx.createBuffer(2, ctx.sampleRate * 3.4, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const b = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < b.length; i++) {
        const t = i / ctx.sampleRate, k = 0.12 + 0.5 * Math.exp(-t * 2.2);
        lp += ((Math.random() * 2 - 1) - lp) * k;
        b[i] = lp * Math.exp(-t * 1.9);
      }
    }
    this.verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.5;
    this.verb.connect(wet).connect(this.master);

    // The weight of the water.
    this.deep = this.bus(0.0);
    this.loop("lowpass", 95, 0.7, 0.9, this.deep, 0.06, 35);
    this.loop("bandpass", 260, 0.8, 0.09, this.deep, 0.11, 90);
    // Open night air.
    this.air = this.bus(0);
    this.loop("bandpass", 520, 0.5, 0.05, this.air, 0.07, 260);
    this.loop("highpass", 3800, 0.4, 0.006, this.air, 0.13, 900);
    // The room itself: a transformer somewhere, content.
    this.hum = this.bus(0.02);
    for (const [f, g] of [[55, 0.5], [110.4, 0.3], [165, 0.1]] as const) {
      const o = ctx.createOscillator(), a = ctx.createGain();
      o.frequency.value = f; a.gain.value = g; o.connect(a).connect(this.hum); o.start();
    }
    this.deep.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 4);
    this.every(9000, 21000, () => this.under > 0.5 && this.whale());
    this.every(1400, 5200, () => this.lap());
    this.every(16000, 34000, () => this.under > 0.5 && this.creak());
    this.every(7000, 13000, () => this.under < 0.2 && this.bell());
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.08);
  }

  setSea(under: number) {
    if (!this.ctx || Math.abs(under - this.under) < 0.01) return;
    this.under = under;
    const t = this.ctx.currentTime;
    this.deep.gain.setTargetAtTime(0.55 * under, t, 0.4);
    this.air.gain.setTargetAtTime(1 - under, t, 0.6);
  }

  dispose() {
    this.timers.forEach(clearTimeout);
    if (this.melody) clearTimeout(this.melody);
    void this.ctx?.close();
    this.ctx = null;
  }

  /* ---- things you do ---- */

  switch(on: boolean) {
    this.tick(on ? 2100 : 1500, 0.35, 0.012);
    this.tick(on ? 420 : 320, 0.4, 0.05, 0.012);
    if (this.ctx) this.hum.gain.setTargetAtTime(on ? 0.02 : 0.003, this.ctx.currentTime, 0.1);
  }

  step() { this.tick(130 + Math.random() * 50, 0.13, 0.06); this.tick(900 + Math.random() * 500, 0.02, 0.02, 0.01); }

  page() { this.sweep("highpass", 2200, 5200, 0.07, 0.22, 0.02); }

  chime(kind: "good" | "soft" | "bad") {
    const n = kind === "good" ? [659.3, 880, 1318.5] : kind === "soft" ? [523.3, 659.3] : [233.1, 220];
    n.forEach((f, i) => this.pluck(f, 0.11, i * 0.11, 1.6));
  }

  drip() { this.bubble(620 + Math.random() * 500, 0.12, 0); this.bubble(900 + Math.random() * 400, 0.06, 0.09); }

  button() {
    this.tick(90, 0.9, 0.16); this.tick(1300, 0.3, 0.02); this.tick(240, 0.5, 0.09, 0.05);
  }

  /** Someone pulls the plug: the ocean goes down the drain. */
  drain(seconds: number) {
    const ctx = this.ctx; if (!ctx) return;
    this.sweep("lowpass", 900, 120, 0.85, seconds, 1.2);
    this.sweep("bandpass", 300, 1500, 0.3, seconds * 0.95, 2.5);
    for (let i = 0; i < 90; i++) {
      const t = 0.6 + (i / 90) ** 0.8 * seconds;
      this.bubble(90 + Math.random() * 260 + i * 2.2, 0.2 * Math.random() + 0.06, t + Math.random() * 0.1, 0.12 + Math.random() * 0.14);
    }
    // the last of it, exactly like a bath
    for (let i = 0; i < 9; i++) this.gulp(seconds - 1.7 + i * (0.27 - i * 0.012), 0.5 - i * 0.03);
  }

  surge(until: number) {
    const ctx = this.ctx; if (!ctx) return;
    this.sweep("lowpass", 70, 1700, 1.0, until + 0.3, until * 0.9);
    this.sweep("bandpass", 200, 900, 0.5, until + 0.2, until * 0.9);
    this.stopMelody();
  }

  crash() {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(82, t); o.frequency.exponentialRampToValueAtTime(26, t + 1.6);
    g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
    o.connect(g).connect(this.master); o.start(); o.stop(t + 2.3);
    this.sweep("lowpass", 5200, 160, 1.0, 5, 0.03);
    for (let i = 0; i < 70; i++) this.bubble(160 + Math.random() * 700, 0.13 * Math.random(), 0.3 + Math.random() ** 1.6 * 6, 0.1);
  }

  /** A small waltz for an absent sea. Composed for this room. */
  playMelody() {
    if (!this.ctx) return;
    this.stopMelody();
    const beat = 0.62, N = (n: number) => 440 * 2 ** ((n - 69) / 12);
    const bars: [number, number[], [number, number][]][] = [
      [50, [57, 66], [[0, 78], [2, 76]]], [55, [59, 66], [[0, 74], [2, 71]]], [47, [57, 62], [[0, 73], [1, 74], [2, 78]]], [54, [57, 61], [[0, 76]]],
      [55, [59, 62], [[0, 71], [2, 74]]], [50, [57, 66], [[0, 69], [2, 74]]], [52, [59, 67], [[0, 71], [1, 73], [2, 76]]], [57, [61, 67], [[0, 73]]],
      [50, [57, 66], [[0, 78], [2, 81]]], [55, [59, 66], [[0, 83], [2, 81]]], [47, [54, 62], [[0, 78], [1, 76], [2, 74]]], [52, [59, 67], [[0, 76], [2, 71]]],
      [55, [58, 62], [[0, 70], [1, 74], [2, 77]]], [50, [57, 66], [[0, 78]]], [45, [55, 61], [[0, 76], [2, 73]]], [50, [57, 66], [[0, 74]]],
    ];
    let bar = 0;
    const play = () => {
      const [bass, chord, tune] = bars[bar % bars.length];
      this.felt(N(bass), 0.1, 0, 3.4);
      chord.forEach((c) => { this.felt(N(c), 0.035, beat, 2); this.felt(N(c), 0.03, beat * 2, 2); });
      tune.forEach(([b, n]) => this.felt(N(n), 0.1, b * beat + Math.random() * 0.02, 3));
      bar++;
      this.melody = window.setTimeout(play, beat * 3000);
    };
    play();
  }

  stopMelody() { if (this.melody) clearTimeout(this.melody); this.melody = null; }

  /** Up there people hold shells to hear the sea. Down here it works the other way round. */
  shell() {
    const ctx = this.ctx; if (!ctx) return;
    this.sweep("lowpass", 210, 260, 0.6, 7, 1.2);
    this.sweep("bandpass", 700, 480, 0.1, 7, 1.5);
    const horn = (t: number, f: number, d: number, g = 0.035) => [f, f * 1.26].forEach((h) => {
      const o = ctx.createOscillator(), a = ctx.createGain(), l = ctx.createBiquadFilter(), at = ctx.currentTime + t;
      o.type = "sawtooth"; o.frequency.value = h; l.type = "lowpass"; l.frequency.value = 900;
      a.gain.setValueAtTime(0, at); a.gain.linearRampToValueAtTime(g, at + 0.02); a.gain.setValueAtTime(g, at + d); a.gain.linearRampToValueAtTime(0, at + d + 0.06);
      o.connect(l).connect(a); a.connect(this.master); a.connect(this.verb); o.start(at); o.stop(at + d + 0.1);
    });
    horn(1.5, 392, 0.14); horn(1.75, 392, 0.4); horn(3.6, 311, 0.7, 0.02); horn(5.1, 440, 0.1, 0.028);
    const o = ctx.createOscillator(), a = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain(), t = ctx.currentTime;
    o.type = "triangle"; o.frequency.value = 760; l.frequency.value = 0.42; lg.gain.value = 260; l.connect(lg).connect(o.frequency);
    a.gain.setValueAtTime(0, t + 2); a.gain.linearRampToValueAtTime(0.018, t + 4); a.gain.linearRampToValueAtTime(0, t + 7);
    o.connect(a).connect(this.verb); o.start(); l.start(); o.stop(t + 7.2); l.stop(t + 7.2);
  }

  /** The radio gets one station, and it plays the waltz, badly. */
  toggleRadio(): boolean {
    const ctx = this.ctx; if (!ctx) return false;
    if (this.radio) { this.radio.stop(); this.radio = null; this.tick(700, 0.2, 0.03); return false; }
    this.tick(700, 0.2, 0.03);
    const out = ctx.createGain(), band = ctx.createBiquadFilter(); out.gain.value = 0.5; band.type = "bandpass"; band.frequency.value = 1300; band.Q.value = 0.9;
    band.connect(out).connect(this.master);
    const hiss = ctx.createBufferSource(), hg = ctx.createGain(); hiss.buffer = this.noise; hiss.loop = true; hg.gain.value = 0.035; hiss.connect(hg).connect(band); hiss.start();
    const tune = [74, 78, 81, 83, 81, 78, 76, 78, 74, 71, 74, 76, 78, 76, 73, 74], bass = [50, 55, 47, 57];
    let i = 0, timer = 0;
    const note = (n: number, g: number, d: number) => {
      const o = ctx.createOscillator(), a = ctx.createGain(), v = ctx.createOscillator(), vg = ctx.createGain(), t = ctx.currentTime;
      o.type = "square"; o.frequency.value = 440 * 2 ** ((n - 69) / 12); v.frequency.value = 5.5; vg.gain.value = 5; v.connect(vg).connect(o.frequency);
      a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + 0.03); a.gain.exponentialRampToValueAtTime(0.0005, t + d);
      o.connect(a).connect(band); o.start(); v.start(); o.stop(t + d); v.stop(t + d);
    };
    const go = () => {
      if (i % 2 === 0) note(tune[(i / 2) % 16], 0.16, 0.75);
      if (i % 8 === 0) note(bass[(i / 8) % 4], 0.22, 0.6); else if (i % 4 === 2) note(bass[Math.floor(i / 8) % 4] + 16, 0.06, 0.2);
      i++; timer = window.setTimeout(go, 200);
    };
    go();
    this.radio = { stop: () => { clearTimeout(timer); hiss.stop(); out.disconnect(); } };
    return true;
  }

  /* ---- building blocks ---- */

  private bus(g: number) { const n = this.ctx!.createGain(); n.gain.value = g; n.connect(this.master); return n; }

  private every(min: number, max: number, f: () => void) {
    const slot = this.timers.push(0) - 1;
    const next = () => { this.timers[slot] = window.setTimeout(() => { if (this.ctx?.state === "running") f(); next(); }, min + Math.random() * (max - min)); };
    next();
  }

  private loop(type: BiquadFilterType, f: number, q: number, g: number, to: AudioNode, lfo: number, depth: number) {
    const c = this.ctx!, s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain(), l = c.createOscillator(), lg = c.createGain();
    s.buffer = this.noise; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; a.gain.value = g;
    l.frequency.value = lfo; lg.gain.value = depth; l.connect(lg).connect(b.frequency); l.start();
    s.connect(b).connect(a).connect(to); s.start(0, Math.random() * 3);
  }

  private sweep(type: BiquadFilterType, f0: number, f1: number, g: number, d: number, attack: number) {
    const c = this.ctx; if (!c) return;
    const s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain(), t = c.currentTime;
    s.buffer = this.noise; s.loop = true; b.type = type; b.Q.value = 0.8;
    b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + d);
    a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(g, t + attack); a.gain.setValueAtTime(g, t + Math.max(attack, d * 0.55)); a.gain.exponentialRampToValueAtTime(0.0005, t + d + 0.4);
    s.connect(b).connect(a).connect(this.master); s.start(0, Math.random() * 3); s.stop(t + d + 0.5);
  }

  private tick(f: number, g: number, d: number, delay = 0) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain();
    s.buffer = this.noise; b.type = "bandpass"; b.frequency.value = f; b.Q.value = 2.2;
    a.gain.setValueAtTime(g * 3, t); a.gain.exponentialRampToValueAtTime(0.0005, t + d);
    s.connect(b).connect(a); a.connect(this.master); s.start(t, Math.random() * 3); s.stop(t + d + 0.02);
  }

  private bubble(f: number, g: number, delay: number, d = 0.09) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, o = c.createOscillator(), a = c.createGain();
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 2.3, t + d);
    a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(g, t + d * 0.2); a.gain.exponentialRampToValueAtTime(0.0005, t + d);
    o.connect(a); a.connect(this.master); a.connect(this.verb); o.start(t); o.stop(t + d + 0.02);
  }

  private gulp(delay: number, g: number) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, o = c.createOscillator(), a = c.createGain(), b = c.createBiquadFilter();
    o.type = "sawtooth"; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(210, t + 0.17); b.type = "bandpass"; b.Q.value = 5; b.frequency.setValueAtTime(260, t); b.frequency.exponentialRampToValueAtTime(900, t + 0.17);
    a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(g, t + 0.05); a.gain.exponentialRampToValueAtTime(0.0005, t + 0.21);
    o.connect(b).connect(a); a.connect(this.master); a.connect(this.verb); o.start(t); o.stop(t + 0.24);
  }

  private pluck(f: number, g: number, delay: number, d: number) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay;
    [[1, 1], [2.76, 0.25], [5.4, 0.08]].forEach(([k, v]) => {
      const o = c.createOscillator(), a = c.createGain(); o.frequency.value = f * k;
      a.gain.setValueAtTime(g * v, t); a.gain.exponentialRampToValueAtTime(0.0003, t + d / k ** 0.5);
      o.connect(a); a.connect(this.master); a.connect(this.verb); o.start(t); o.stop(t + d);
    });
  }

  private felt(f: number, g: number, delay: number, d: number) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, b = c.createBiquadFilter(), a = c.createGain();
    b.type = "lowpass"; b.frequency.setValueAtTime(f * 5, t); b.frequency.exponentialRampToValueAtTime(f * 1.5, t + d * 0.6);
    a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(g, t + 0.012); a.gain.exponentialRampToValueAtTime(0.0003, t + d);
    [[1, 1, 0], [2, 0.4, 2], [3, 0.14, -2], [1, 0.5, 3]].forEach(([k, v, det]) => { const o = c.createOscillator(), og = c.createGain(); o.type = "sine"; o.frequency.value = f * k; o.detune.value = det; og.gain.value = v; o.connect(og).connect(b); o.start(t); o.stop(t + d + 0.05); });
    b.connect(a); a.connect(this.master); a.connect(this.verb);
  }

  private whale() {
    const c = this.ctx!; let t = c.currentTime;
    const pan = c.createStereoPanner(); pan.pan.value = Math.random() * 1.4 - 0.7;
    const far = c.createBiquadFilter(); far.type = "lowpass"; far.frequency.value = 900; pan.connect(far); far.connect(this.verb);
    for (let i = 0, n = 1 + Math.floor(Math.random() * 3); i < n; i++) {
      const o = c.createOscillator(), o2 = c.createOscillator(), a = c.createGain(), d = 1.4 + Math.random() * 2.4, f = 110 + Math.random() * 240, k = 0.6 + Math.random() * 1.3;
      for (const [x, m] of [[o, 1], [o2, 2.01]] as const) { x.frequency.setValueAtTime(f * m, t); x.frequency.exponentialRampToValueAtTime(f * k * m, t + d * 0.6); x.frequency.exponentialRampToValueAtTime(f * k * (0.7 + Math.random() * 0.5) * m, t + d); x.connect(a); x.start(t); x.stop(t + d); }
      a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(0.17, t + d * 0.35); a.gain.linearRampToValueAtTime(0.0001, t + d);
      a.connect(pan); t += d * (0.9 + Math.random() * 0.6);
    }
  }

  private lap() { this.bubble(300 + Math.random() * 420, 0.018 + Math.random() * 0.02, 0, 0.07); if (Math.random() < 0.4) this.bubble(500 + Math.random() * 300, 0.012, 0.13, 0.06); }

  private creak() {
    const c = this.ctx!, t = c.currentTime, o = c.createOscillator(), a = c.createGain(), b = c.createBiquadFilter(), d = 0.9 + Math.random();
    o.type = "sawtooth"; o.frequency.setValueAtTime(38 + Math.random() * 20, t); o.frequency.linearRampToValueAtTime(30 + Math.random() * 34, t + d); b.type = "bandpass"; b.frequency.value = 340 + Math.random() * 200; b.Q.value = 9;
    a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(0.05, t + d * 0.4); a.gain.linearRampToValueAtTime(0.0001, t + d);
    o.connect(b).connect(a).connect(this.verb); o.start(); o.stop(t + d);
  }

  private bell() { this.pluck(311, 0.03, 0, 4.5); this.pluck(311, 0.02, 1.3, 4.5); }
}
