/**
 * 100% procedural Web Audio API sound engine for Suite 48.
 * Zero downloaded audio files — synthesizes fireplace crackle,
 * antique mantel clock tick, brass light switch clack, red button press,
 * Christmas music-box celesta melody, sleigh bells, and tiny train whistle.
 */
export class RoomAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private fireGain: GainNode | null = null;
  private fireSource: AudioBufferSourceNode | null = null;
  private crackleTimer: number | null = null;
  private tickTimer: number | null = null;
  private enabled = false;
  private disposed = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === "undefined") {
      return null;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.5 : 0.0;
      this.masterGain.connect(this.ctx.destination);
      this.startAmbientLoop();
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) {
      const ctx = this.ensureContext();
      if (ctx && this.masterGain) {
        this.masterGain.gain.cancelScheduledValues(ctx.currentTime);
        this.masterGain.gain.setTargetAtTime(0.52, ctx.currentTime, 0.12);
      }
    } else if (this.ctx && this.masterGain) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.08);
    }
  }

  public unlockIfEnabled(): void {
    if (this.enabled) {
      this.ensureContext();
    }
  }

  private startAmbientLoop(): void {
    if (!this.ctx || !this.masterGain) return;

    // Warm low-frequency fireplace rumble (brown noise)
    const bufferSize = this.ctx.sampleRate * 3;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 2.4;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 260;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.22;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.fireSource = src;
    this.fireGain = gain;

    // Randomized crisp hearth crackles
    this.crackleTimer = window.setInterval(() => {
      if (!this.enabled || !this.ctx || !this.masterGain || this.ctx.state !== "running") return;
      if (Math.random() > 0.55) return;
      this.playFirePop();
    }, 280);

    // Subtle antique mantel clock tick-tock every second
    let tock = false;
    this.tickTimer = window.setInterval(() => {
      if (!this.enabled || !this.ctx || !this.masterGain || this.ctx.state !== "running") return;
      this.playClockTick(tock);
      tock = !tock;
    }, 1000);
  }

  private playFirePop(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dur = 0.025 + Math.random() * 0.03;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp((-i / ch.length) * 6);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1200 + Math.random() * 2600;
    bp.Q.value = 2.4;

    const g = this.ctx.createGain();
    g.gain.value = 0.05 + Math.random() * 0.09;

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  private playClockTick(isTock: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isTock ? 1480 : 1860, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.018);

    gain.gain.setValueAtTime(0.022, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  public playLightSwitch(turningOn: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.enabled) return;

    const now = ctx.currentTime;
    // Mechanical brass toggle click
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(turningOn ? 920 : 680, now);
    osc.frequency.exponentialRampToValueAtTime(turningOn ? 180 : 140, now + 0.035);

    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);

    // Secondary spring snap
    const snap = ctx.createOscillator();
    const snapGain = ctx.createGain();
    snap.type = "triangle";
    snap.frequency.setValueAtTime(turningOn ? 2200 : 1650, now + 0.018);
    snap.frequency.exponentialRampToValueAtTime(600, now + 0.045);
    snapGain.gain.setValueAtTime(0.16, now + 0.018);
    snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    snap.connect(snapGain);
    snapGain.connect(this.masterGain);
    snap.start(now + 0.018);
    snap.stop(now + 0.055);
  }

  public playRedButtonSurprise(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.enabled) return;

    const now = ctx.currentTime;

    // 1. Heavy tactile brass button press thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(195, now);
    thud.frequency.exponentialRampToValueAtTime(58, now + 0.14);
    thudGain.gain.setValueAtTime(0.38, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.18);

    // 2. Cheerful tiny steam train whistle (two-tone warm chord)
    for (const freq of [659.25, 830.61]) {
      const whistle = ctx.createOscillator();
      const wg = ctx.createGain();
      whistle.type = "triangle";
      whistle.frequency.setValueAtTime(freq, now + 0.25);
      wg.gain.setValueAtTime(0.001, now + 0.25);
      wg.gain.linearRampToValueAtTime(0.08, now + 0.31);
      wg.gain.linearRampToValueAtTime(0.05, now + 0.62);
      wg.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
      whistle.connect(wg);
      wg.connect(this.masterGain);
      whistle.start(now + 0.25);
      whistle.stop(now + 0.8);
    }

    // 3. Original festive celesta / music-box Christmas arpeggio melody
    const melody: Array<{ t: number; f: number; dur: number; vel: number }> = [
      { t: 0.18, f: 523.25, dur: 0.55, vel: 0.18 }, // C5
      { t: 0.42, f: 659.25, dur: 0.55, vel: 0.18 }, // E5
      { t: 0.66, f: 783.99, dur: 0.65, vel: 0.2 }, // G5
      { t: 0.96, f: 1046.5, dur: 0.95, vel: 0.22 }, // C6
      { t: 1.44, f: 987.77, dur: 0.55, vel: 0.18 }, // B5
      { t: 1.72, f: 880.0, dur: 0.55, vel: 0.18 }, // A5
      { t: 2.02, f: 783.99, dur: 0.85, vel: 0.2 }, // G5
      { t: 2.52, f: 698.46, dur: 0.5, vel: 0.17 }, // F5
      { t: 2.8, f: 783.99, dur: 0.5, vel: 0.18 }, // G5
      { t: 3.1, f: 880.0, dur: 0.65, vel: 0.2 }, // A5
      { t: 3.48, f: 1174.66, dur: 0.85, vel: 0.22 }, // D6
      { t: 3.96, f: 1046.5, dur: 0.6, vel: 0.2 }, // C6
      { t: 4.3, f: 987.77, dur: 0.6, vel: 0.18 }, // B5
      { t: 4.65, f: 1046.5, dur: 1.45, vel: 0.24 }, // C6
      // Shimmering high music-box echo
      { t: 5.2, f: 1318.51, dur: 1.1, vel: 0.14 }, // E6
      { t: 5.5, f: 1567.98, dur: 1.3, vel: 0.14 }, // G6
      { t: 5.85, f: 2093.0, dur: 1.8, vel: 0.13 }, // C7
    ];

    for (const note of melody) {
      this.playCelestaNote(now + note.t, note.f, note.dur, note.vel);
    }

    // 4. Warm shimmering pad chord underneath
    for (const f of [261.63, 329.63, 392.0, 493.88]) {
      const pad = ctx.createOscillator();
      const pg = ctx.createGain();
      pad.type = "sine";
      pad.frequency.setValueAtTime(f, now + 0.2);
      pg.gain.setValueAtTime(0.001, now + 0.2);
      pg.gain.linearRampToValueAtTime(0.055, now + 1.2);
      pg.gain.setValueAtTime(0.05, now + 5.0);
      pg.gain.exponentialRampToValueAtTime(0.0005, now + 8.5);
      pad.connect(pg);
      pg.connect(this.masterGain);
      pad.start(now + 0.2);
      pad.stop(now + 8.6);
    }

    // 5. Delicate sleigh bell sparkles
    for (let i = 0; i < 6; i++) {
      this.playSleighBell(now + 0.6 + i * 0.95);
    }
  }

  private playCelestaNote(startTime: number, freq: number, dur: number, vel: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const ovGain = this.ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, startTime);

    overtone.type = "triangle";
    overtone.frequency.setValueAtTime(freq * 2.0, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(vel, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0005, startTime + dur);

    ovGain.gain.setValueAtTime(0.0001, startTime);
    ovGain.gain.linearRampToValueAtTime(vel * 0.25, startTime + 0.01);
    ovGain.gain.exponentialRampToValueAtTime(0.0005, startTime + dur * 0.45);

    osc.connect(gain);
    overtone.connect(ovGain);
    gain.connect(this.masterGain);
    ovGain.connect(this.masterGain);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + dur + 0.05);
    overtone.stop(startTime + dur + 0.05);
  }

  private playSleighBell(startTime: number): void {
    if (!this.ctx || !this.masterGain) return;
    const freqs = [3120, 4280, 5610, 6890];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f + Math.random() * 140, startTime);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(0.02, startTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0002, startTime + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(startTime);
      osc.stop(startTime + 0.26);
    }
  }

  public playBookingChime(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.enabled) return;
    const now = ctx.currentTime;
    this.playCelestaNote(now, 659.25, 0.45, 0.14);
    this.playCelestaNote(now + 0.11, 987.77, 0.65, 0.15);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.crackleTimer !== null) {
      window.clearInterval(this.crackleTimer);
      this.crackleTimer = null;
    }
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.fireSource) {
      try {
        this.fireSource.stop();
      } catch {
        // Ignore already stopped
      }
      this.fireSource = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.fireGain = null;
  }
}
