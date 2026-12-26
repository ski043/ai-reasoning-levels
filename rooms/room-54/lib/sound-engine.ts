// Procedural Web Audio API sound engine for Suite 54 — zero external audio files.

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private indoorGain: GainNode | null = null;
  private outdoorGain: GainNode | null = null;
  private muted = false;
  private started = false;

  public unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.45;
      this.masterGain.connect(this.ctx.destination);
      this.setupAmbience();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.45,
        this.ctx.currentTime,
        0.08
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setOutdoor(isOutdoor: boolean): void {
    if (!this.ctx || !this.indoorGain || !this.outdoorGain) return;
    const now = this.ctx.currentTime;
    this.indoorGain.gain.setTargetAtTime(isOutdoor ? 0.08 : 0.25, now, 0.4);
    this.outdoorGain.gain.setTargetAtTime(isOutdoor ? 0.28 : 0.04, now, 0.4);
  }

  private setupAmbience(): void {
    if (!this.ctx || !this.masterGain || this.started) return;
    this.started = true;

    // Create pink-ish noise buffer for warm room / wind ambience
    const bufferSize = this.ctx.sampleRate * 3;
    const noiseBuffer = this.ctx.createBuffer(
      1,
      bufferSize,
      this.ctx.sampleRate
    );
    const data = noiseBuffer.getChannelData(0);
    let b0 = 0,
      b1 = 0,
      b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2) * 0.35;
    }

    // Indoor warm hearth hum
    const indoorSrc = this.ctx.createBufferSource();
    indoorSrc.buffer = noiseBuffer;
    indoorSrc.loop = true;
    const indoorFilter = this.ctx.createBiquadFilter();
    indoorFilter.type = "lowpass";
    indoorFilter.frequency.value = 220;
    this.indoorGain = this.ctx.createGain();
    this.indoorGain.gain.value = 0.22;
    indoorSrc.connect(indoorFilter);
    indoorFilter.connect(this.indoorGain);
    this.indoorGain.connect(this.masterGain);
    indoorSrc.start();

    // Outdoor crisp night breeze
    const outdoorSrc = this.ctx.createBufferSource();
    outdoorSrc.buffer = noiseBuffer;
    outdoorSrc.loop = true;
    const outdoorFilter = this.ctx.createBiquadFilter();
    outdoorFilter.type = "bandpass";
    outdoorFilter.frequency.value = 520;
    outdoorFilter.Q.value = 0.8;
    this.outdoorGain = this.ctx.createGain();
    this.outdoorGain.gain.value = 0.04;
    outdoorSrc.connect(outdoorFilter);
    outdoorFilter.connect(this.outdoorGain);
    this.outdoorGain.connect(this.masterGain);
    outdoorSrc.start();
  }

  public playLightSwitch(on: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(on ? 920 : 640, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 280 : 180, now + 0.045);

    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playDoorSlide(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.45);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.25;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.linearRampToValueAtTime(520, now + 0.4);
    filter.Q.value = 1.5;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  public playMidnightCelebration(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // 1. Champagne cork pop
    const popOsc = this.ctx.createOscillator();
    const popGain = this.ctx.createGain();
    popOsc.type = "sine";
    popOsc.frequency.setValueAtTime(140, now);
    popOsc.frequency.exponentialRampToValueAtTime(620, now + 0.04);
    popOsc.frequency.exponentialRampToValueAtTime(90, now + 0.12);
    popGain.gain.setValueAtTime(0.7, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    popOsc.connect(popGain);
    popGain.connect(this.masterGain);
    popOsc.start(now);
    popOsc.stop(now + 0.15);

    // 2. Celebratory chimes (Auld Lang Syne inspired bright bell motif)
    const notes = [
      { f: 392.0, t: 0.18, d: 0.45 }, // G4
      { f: 523.25, t: 0.55, d: 0.65 }, // C5
      { f: 523.25, t: 1.1, d: 0.35 }, // C5
      { f: 523.25, t: 1.45, d: 0.45 }, // C5
      { f: 659.25, t: 1.9, d: 0.65 }, // E5
      { f: 587.33, t: 2.5, d: 0.5 }, // D5
      { f: 523.25, t: 3.0, d: 0.45 }, // C5
      { f: 587.33, t: 3.45, d: 0.5 }, // D5
      { f: 659.25, t: 3.95, d: 0.5 }, // E5
      { f: 523.25, t: 4.45, d: 0.55 }, // C5
      { f: 659.25, t: 5.0, d: 0.5 }, // E5
      { f: 783.99, t: 5.5, d: 0.7 }, // G5
      { f: 880.0, t: 6.2, d: 1.2 }, // A5
    ];

    for (const n of notes) {
      const osc = this.ctx.createOscillator();
      const harmonic = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      harmonic.type = "triangle";
      osc.frequency.value = n.f;
      harmonic.frequency.value = n.f * 2;

      const start = now + n.t;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + n.d + 0.5);

      const hGain = this.ctx.createGain();
      hGain.gain.value = 0.25;

      osc.connect(gain);
      harmonic.connect(hGain);
      hGain.connect(gain);
      gain.connect(this.masterGain);

      osc.start(start);
      harmonic.start(start);
      osc.stop(start + n.d + 0.55);
      harmonic.stop(start + n.d + 0.55);
    }

    // 3. Firework booms & crackles
    const boomTimes = [0.35, 1.3, 2.2, 3.1, 4.3, 5.4, 6.8, 8.1];
    for (const bt of boomTimes) {
      this.scheduleFireworkBoom(now + bt);
    }
  }

  private scheduleFireworkBoom(startTime: number): void {
    if (!this.ctx || !this.masterGain) return;

    // Low thump
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(110, startTime);
    osc.frequency.exponentialRampToValueAtTime(32, startTime + 0.35);
    oscGain.gain.setValueAtTime(0.35, startTime);
    oscGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.4);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + 0.42);

    // Crackle burst
    const len = Math.floor(this.ctx.sampleRate * 0.55);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 1.8);
      data[i] = (Math.random() * 2 - 1) * env * (Math.random() > 0.6 ? 0.9 : 0.25);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 900;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.22;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(startTime + 0.03);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
