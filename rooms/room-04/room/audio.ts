/** Every sound in the room, synthesised on the spot. */
export class RoomAudio {
  ctx: AudioContext | null = null;
  muted = false;
  music = false;
  private master!: GainNode; private wet!: GainNode; private noise!: AudioBuffer; private gram!: GainNode; private timer = 0; private bar = 0; private next = 0; private creakAt = 6;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const c = this.ctx, out = c.createDynamicsCompressor(); out.threshold.value = -14; out.connect(c.destination);
    this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(out); this.master.gain.linearRampToValueAtTime(this.muted ? 0 : 0.9, c.currentTime + 2);
    const ir = c.createBuffer(2, c.sampleRate * 5, c.sampleRate);
    for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / d.length; lp += ((Math.random() * 2 - 1) - lp) * (0.5 - 0.42 * t); d[i] = lp * (1 - t) ** 3; } }
    const rev = c.createConvolver(); rev.buffer = ir; this.wet = c.createGain(); this.wet.gain.value = 0.7; this.wet.connect(rev).connect(this.master);
    this.noise = c.createBuffer(1, c.sampleRate * 4, c.sampleRate); const n = this.noise.getChannelData(0); for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    // the weight of the water
    this.bed(110, 0.55, 0.07); this.bed(320, 0.05, 0.13);
    for (const [f, g] of [[41, 0.05], [61.7, 0.022]]) { const o = c.createOscillator(), a = c.createGain(), l = c.createOscillator(), lg = c.createGain(); o.frequency.value = f; a.gain.value = g; l.frequency.value = 0.05 + f / 1000; lg.gain.value = g * 0.6; l.connect(lg).connect(a.gain); o.connect(a).connect(this.master); o.start(); l.start(); }
    const pan = c.createPanner(); pan.panningModel = "equalpower"; pan.refDistance = 1.6; pan.positionX.value = 3.95; pan.positionY.value = 1.3; pan.positionZ.value = -1.35;
    this.gram = c.createGain(); this.gram.gain.value = 0; const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 330; const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2600; const pk = c.createBiquadFilter(); pk.type = "peaking"; pk.frequency.value = 1100; pk.gain.value = 8;
    this.gram.connect(hp).connect(lp).connect(pk).connect(pan); pan.connect(this.master); const s = c.createGain(); s.gain.value = 0.25; pan.connect(s).connect(this.wet);
    const cr = c.createBufferSource(), cb = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), cd = cb.getChannelData(0); for (let i = 0; i < cd.length; i++) cd[i] = (Math.random() * 2 - 1) * 0.012 + (Math.random() < 0.0004 ? (Math.random() * 2 - 1) * 0.7 : 0); cr.buffer = cb; cr.loop = true; cr.connect(this.gram); cr.start();
  }
  private bed(freq: number, gain: number, rate: number) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = "lowpass"; f.frequency.value = freq; g.gain.value = gain * 0.5; l.frequency.value = rate; lg.gain.value = gain * 0.2; l.connect(lg).connect(g.gain); s.connect(f).connect(g).connect(this.master); s.start(); l.start();
  }
  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.1); }

  private env(peak: number, a: number, hold: number, r: number, at = 0, wet = 1) {
    const c = this.ctx!, g = c.createGain(), t = c.currentTime + at; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + r); g.connect(this.master); const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(this.wet); return g;
  }
  private osc(type: OscillatorType, f: number | [number, number, number], to: AudioNode, at: number, dur: number) { const c = this.ctx!, o = c.createOscillator(), t = c.currentTime + at; o.type = type; if (Array.isArray(f)) { o.frequency.setValueAtTime(f[0], t); o.frequency.exponentialRampToValueAtTime(f[1], t + f[2]); } else o.frequency.value = f; o.connect(to); o.start(t); o.stop(t + dur); return o; }
  private burst(type: BiquadFilterType, f: number, q: number, peak: number, r: number, at = 0, a = 0.002) { if (!this.ctx) return; const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), t = c.currentTime + at; s.buffer = this.noise; b.type = type; b.frequency.value = f; b.Q.value = q; s.connect(b).connect(this.env(peak, a, 0, r, at, 0.3)); s.start(t, Math.random() * 3); s.stop(t + a + r + 0.1); return b; }

  lever(on: boolean) { if (!this.ctx) return; this.burst("bandpass", 1900, 3, 0.5, 0.06); this.burst("bandpass", 420, 4, 0.9, 0.16, 0.09); this.osc("sine", [150, 60, 0.12], this.env(0.5, 0.002, 0.02, 0.2, 0.09), 0.09, 0.4); if (on) { this.burst("lowpass", 700, 1, 0.5, 1.1, 0.25, 0.25); this.osc("sawtooth", [38, 74, 1], this.env(0.05, 0.3, 0.5, 1, 0.25), 0.25, 2); } else this.osc("sine", [180, 40, 1.4], this.env(0.16, 0.02, 0.1, 1.3, 0.1), 0.1, 1.6); }
  click() { if (!this.ctx) return; this.burst("bandpass", 2400, 5, 0.35, 0.03); this.osc("sine", [220, 80, 0.06], this.env(0.4, 0.001, 0.01, 0.1), 0, 0.2); }
  page() { this.burst("highpass", 2600, 0.6, 0.16, 0.22, 0, 0.08); }
  bell() { if (!this.ctx) return; for (const [f, g] of [[1318, 0.12], [2637, 0.05], [3520, 0.03]]) this.osc("sine", f, this.env(g, 0.002, 0, 1.6), 0, 1.8); }
  step() { this.burst("lowpass", 240 + Math.random() * 120, 1, 0.22, 0.09); if (Math.random() < 0.12) this.creak(0.05); }
  splash() { for (let i = 0; i < 6; i++) this.burst("bandpass", 500 + Math.random() * 900, 2, 0.12, 0.3, Math.random() * 0.5, 0.03); }

  horn() {
    if (!this.ctx) return; const c = this.ctx, g = this.env(0.55, 0.12, 2.75, 0.5, 0, 0.9), f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(260, c.currentTime); f.frequency.linearRampToValueAtTime(900, c.currentTime + 0.4); f.Q.value = 2; f.connect(g);
    for (const [h, d] of [[1, 0], [1, 5], [1.5, -4], [2.005, 3]]) { const o = this.osc("sawtooth", 73.4 * h, f, 0, 3.9); o.detune.value = d; const t = c.currentTime + 2.75; o.frequency.setValueAtTime(73.4 * h, t); o.frequency.exponentialRampToValueAtTime(49 * h, t + 0.35); }
    this.osc("sine", 36.7, this.env(0.6, 0.1, 2.9, 0.6), 0, 4); this.burst("bandpass", 600, 0.7, 0.16, 3.2, 0, 0.1);
  }
  private voice(at: number, dur: number, f0: number, f1: number, peak: number) {
    const c = this.ctx!, g = this.env(peak, dur * 0.3, dur * 0.3, dur * 0.4, at, 1.6), f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 420; f.connect(g);
    for (const [h, q] of [[1, 1], [2, 0.4], [3.02, 0.2]]) { const a = c.createGain(); a.gain.value = q; a.connect(f); const o = this.osc(h === 1 ? "triangle" : "sine", [f0 * h, f1 * h, dur * 0.8], a, at, dur + 0.2), l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 4.3; lg.gain.value = f0 * h * 0.018; l.connect(lg).connect(o.frequency); l.start(c.currentTime + at); l.stop(c.currentTime + at + dur + 0.2); }
  }
  answer() { if (!this.ctx) return; this.voice(0, 3.6, 41, 62, 0.75); this.voice(2.6, 2.6, 66, 36, 0.6); this.creak(0.25); this.osc("sine", [29, 24, 4], this.env(0.7, 1, 2, 2), 0, 5.2); }
  hum() { if (!this.ctx) return; this.voice(0, 1.5, 73.4, 73.4, 0.6); this.voice(1.3, 1.5, 110, 110, 0.5); this.voice(2.6, 2.8, 146.8, 87.3, 0.55); }
  slither(d: number) { if (!this.ctx) return; for (let i = 0; i < d * 9; i++) { const f = this.burst("bandpass", 260 + Math.random() * 700, 7, 0.22, 0.14, Math.random() * d, 0.03); if (f) f.frequency.exponentialRampToValueAtTime(1400, this.ctx.currentTime + d + 0.3); } this.creak(0.18); }
  eye() { this.burst("lowpass", 500, 3, 0.7, 0.9, 0, 0.25); }
  knock() { if (!this.ctx) return; for (const [f, g, r] of [[190, 0.9, 0.16], [523, 0.3, 0.35], [1240, 0.12, 0.5]]) this.osc("sine", [f, f * 0.93, 0.1], this.env(g, 0.001, 0, r, 0, 0.8), 0, r + 0.1); this.burst("bandpass", 1500, 1, 0.3, 0.03); }
  relight() { this.lever(true); }
  creak(v = 0.1) { if (!this.ctx) return; const c = this.ctx, g = this.env(v, 0.2, 0.5, 0.8, 0, 1.2), b = c.createBiquadFilter(); b.type = "bandpass"; b.frequency.value = 300 + Math.random() * 300; b.Q.value = 9; b.connect(g); const o = this.osc("sawtooth", [18 + Math.random() * 14, 34 + Math.random() * 30, 1.2], b, 0, 1.6); o.detune.setValueCurveAtTime(Float32Array.from({ length: 24 }, () => Math.random() * 700 - 350), c.currentTime, 1.5); }

  toggleMusic() { this.start(); this.music = !this.music; if (this.ctx) { this.gram.gain.setTargetAtTime(this.music ? 1.5 : 0, this.ctx.currentTime, 0.25); this.next = this.ctx.currentTime + 0.4; } return this.music; }
  /** A slow waltz for one, a little different every time round. */
  private playBar() {
    const c = this.ctx!, beat = 0.62, N = (m: number) => 440 * 2 ** ((m - 69) / 12), chords = [[50, 57, 62, 65], [55, 58, 62, 67], [48, 55, 60, 64], [53, 57, 60, 65], [46, 53, 58, 62], [52, 55, 58, 62], [45, 52, 57, 61], [50, 57, 62, 65]], ch = chords[this.bar % 8];
    const tone = (f: number, at: number, d: number, g: number, bow: boolean) => { const a = c.createGain(), t = this.next + at; a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + (bow ? 0.12 : 0.008)); a.gain.exponentialRampToValueAtTime(0.001, t + d); a.connect(this.gram); for (const [h, q] of bow ? [[1, 1], [2, 0.5], [3, 0.3], [4, 0.12]] : [[1, 1], [2, 0.35], [4, 0.1]]) { const o = c.createOscillator(), og = c.createGain(); og.gain.value = q; o.frequency.setValueAtTime(f * h * (1 + 0.004 * Math.sin(t * 3.4)), t); if (bow) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 5.2; lg.gain.value = f * h * 0.006; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + d); } o.connect(og).connect(a); o.start(t); o.stop(t + d); } };
    tone(N(ch[0]), 0, 1.5, 0.3, false); for (const k of [1, 2]) for (const m of ch.slice(1)) tone(N(m), k * beat, 0.7, 0.09, false);
    const mel = [[[74, 0, 2], [77, 2, 1]], [[79, 0, 1.5], [77, 1.5, 0.5], [74, 2, 1]], [[76, 0, 2], [72, 2, 1]], [[69, 0, 3]], [[70, 0, 1], [74, 1, 1], [77, 2, 1]], [[76, 0, 2], [74, 2, 1]], [[73, 0, 1.5], [76, 1.5, 0.5], [81, 2, 1]], [[74, 0, 3]]][this.bar % 8];
    if (this.bar % 16 < 14) for (const [m, at, d] of mel) tone(N(m + (this.bar % 32 >= 16 && Math.random() < 0.4 ? 12 : 0)), at * beat + Math.random() * 0.02, d * beat * 1.05, 0.17, true);
    this.next += beat * 3; this.bar++;
  }
  update(dt: number, pos: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }) {
    if (!this.ctx) return; const l = this.ctx.listener;
    if (l.positionX) { l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z; l.forwardX.value = dir.x; l.forwardY.value = dir.y; l.forwardZ.value = dir.z; }
    if (this.music) { if (this.next < this.ctx.currentTime - 1) this.next = this.ctx.currentTime + 0.1; if (this.next < this.ctx.currentTime + 0.5) this.playBar(); }
    this.timer += dt; if (this.timer > this.creakAt) { this.timer = 0; this.creakAt = 9 + Math.random() * 18; if (Math.random() < 0.55) this.creak(0.05); else this.voice(0, 4, 90 + Math.random() * 120, 60 + Math.random() * 160, 0.035); }
  }
  dispose() { void this.ctx?.close(); this.ctx = null; }
}
