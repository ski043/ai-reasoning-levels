"use client";

export class RoomSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private fireGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private crackleTimer: number | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private musicEnabled = true;
  private outsideFactor = 0; // 0 = inside doors closed, 0.45 = doors open, 1 = on balcony
  private chordIndex = 0;
  private started = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public ensureStarted(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.7;
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 3);
      this.setupAmbience();
      this.startMusicLoop();
      this.started = true;
    }

    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.7,
        this.ctx.currentTime,
        0.08
      );
    }
  }

  public toggleMute(): boolean {
    this.ensureStarted();
    this.setMuted(!this.muted);
    return this.muted;
  }

  public toggleMusic(): boolean {
    this.ensureStarted();
    this.musicEnabled = !this.musicEnabled;
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(
        this.musicEnabled ? 0.18 : 0,
        this.ctx.currentTime,
        0.25
      );
    }
    return this.musicEnabled;
  }

  public setOutsideFactor(factor: number): void {
    this.outsideFactor = Math.max(0, Math.min(1, factor));
    if (!this.ctx || !this.windGain || !this.windFilter || !this.fireGain) return;
    const now = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0.018 + this.outsideFactor * 0.13, now, 0.25);
    this.windFilter.frequency.setTargetAtTime(
      260 + this.outsideFactor * 520,
      now,
      0.25
    );
    this.fireGain.gain.setTargetAtTime(
      0.08 * (1 - this.outsideFactor * 0.75),
      now,
      0.25
    );
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  private setupAmbience(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    // Winter midnight wind
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = "bandpass";
    this.windFilter.frequency.value = 280;
    this.windFilter.Q.value = 1.6;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.02;

    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windSrc.start();

    // Warm hearth rumble
    const fireSrc = this.ctx.createBufferSource();
    fireSrc.buffer = this.noiseBuffer;
    fireSrc.loop = true;

    const fireFilter = this.ctx.createBiquadFilter();
    fireFilter.type = "lowpass";
    fireFilter.frequency.value = 190;

    this.fireGain = this.ctx.createGain();
    this.fireGain.gain.value = 0.075;

    fireSrc.connect(fireFilter);
    fireFilter.connect(this.fireGain);
    this.fireGain.connect(this.masterGain);
    fireSrc.start();

    // Periodic gentle fireplace crackles
    this.crackleTimer = window.setInterval(() => {
      if (!this.ctx || !this.fireGain || this.muted || this.ctx.state !== "running") {
        return;
      }
      if (Math.random() > 0.45) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(900 + Math.random() * 1900, now);
      osc.frequency.exponentialRampToValueAtTime(120, now + 0.022);
      gain.gain.setValueAtTime(0.035 + Math.random() * 0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
      osc.connect(gain);
      gain.connect(this.fireGain);
      osc.start(now);
      osc.stop(now + 0.03);
    }, 280);

    // Music bus
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicEnabled ? 0.18 : 0;
    this.musicGain.connect(this.masterGain);
  }

  private startMusicLoop(): void {
    // Lush midnight jazz-waltz chords (Cmaj9 -> Am9 -> Fmaj9 -> G13 -> Em9 -> A7b9 -> Dm9 -> G9sus4)
    const chords: number[][] = [
      [261.63, 329.63, 392.0, 493.88, 587.33],
      [220.0, 261.63, 329.63, 392.0, 493.88],
      [174.61, 220.0, 261.63, 329.63, 392.0],
      [196.0, 246.94, 329.63, 349.23, 440.0],
      [164.81, 196.0, 246.94, 293.66, 369.99],
      [220.0, 277.18, 329.63, 392.0, 466.16],
      [146.83, 174.61, 220.0, 261.63, 329.63],
      [196.0, 261.63, 293.66, 349.23, 440.0],
    ];

    const playChord = () => {
      if (
        !this.ctx ||
        !this.musicGain ||
        !this.musicEnabled ||
        this.muted ||
        this.ctx.state !== "running"
      ) {
        return;
      }
      const notes = chords[this.chordIndex % chords.length];
      this.chordIndex++;
      const now = this.ctx.currentTime;

      notes.forEach((freq, idx) => {
        if (!this.ctx || !this.musicGain) return;
        const start = now + idx * 0.065;
        const osc = this.ctx.createOscillator();
        const overtone = this.ctx.createOscillator();
        const noteGain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();

        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);
        overtone.type = "triangle";
        overtone.frequency.setValueAtTime(freq * 2, start);

        const overtoneGain = this.ctx.createGain();
        overtoneGain.gain.value = 0.09;

        filter.type = "lowpass";
        filter.frequency.setValueAtTime(1400, start);
        filter.frequency.exponentialRampToValueAtTime(420, start + 2.8);

        noteGain.gain.setValueAtTime(0.0001, start);
        noteGain.gain.linearRampToValueAtTime(0.11, start + 0.04);
        noteGain.gain.exponentialRampToValueAtTime(0.0008, start + 3.1);

        osc.connect(filter);
        overtone.connect(overtoneGain);
        overtoneGain.connect(filter);
        filter.connect(noteGain);
        noteGain.connect(this.musicGain);

        osc.start(start);
        overtone.start(start);
        osc.stop(start + 3.2);
        overtone.stop(start + 3.2);
      });
    };

    playChord();
    this.musicTimer = window.setInterval(playChord, 3400);
  }

  public playLightSwitch(on: boolean): void {
    this.ensureStarted();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const makeClick = (offset: number, freq: number, amp: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(180, now + offset + 0.025);
      gain.gain.setValueAtTime(amp, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.03);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.035);
    };

    makeClick(0, on ? 1400 : 950, 0.14);
    makeClick(0.032, on ? 1850 : 720, 0.11);
  }

  public playDoorToggle(opening: boolean): void {
    this.ensureStarted();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Brass latch click
    const latch = this.ctx.createOscillator();
    const latchGain = this.ctx.createGain();
    latch.type = "triangle";
    latch.frequency.setValueAtTime(opening ? 620 : 480, now);
    latch.frequency.exponentialRampToValueAtTime(160, now + 0.06);
    latchGain.gain.setValueAtTime(0.15, now);
    latchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    latch.connect(latchGain);
    latchGain.connect(this.masterGain);
    latch.start(now);
    latch.stop(now + 0.08);

    // Soft glass/wood swing whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(opening ? 240 : 420, now);
    filter.frequency.linearRampToValueAtTime(opening ? 480 : 210, now + 0.45);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.55);
  }

  public playRedButtonPress(): void {
    this.ensureStarted();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Heavy mechanical button thunk
    const thunk = this.ctx.createOscillator();
    const thunkGain = this.ctx.createGain();
    thunk.type = "sine";
    thunk.frequency.setValueAtTime(190, now);
    thunk.frequency.exponentialRampToValueAtTime(48, now + 0.12);
    thunkGain.gain.setValueAtTime(0.32, now);
    thunkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    thunk.connect(thunkGain);
    thunkGain.connect(this.masterGain);
    thunk.start(now);
    thunk.stop(now + 0.16);

    // Grand midnight bronze bell chime (Westminster-style chord + gong)
    const bellNotes = [392.0, 329.63, 293.66, 196.0];
    bellNotes.forEach((baseFreq, i) => {
      const start = now + 0.12 + i * 0.32;
      this.playBellStrike(baseFreq, start, 0.16, 2.2);
    });
    // Deep midnight strike
    this.playBellStrike(130.81, now + 1.45, 0.24, 3.6);
  }

  private playBellStrike(
    freq: number,
    startTime: number,
    volume: number,
    duration: number
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const ratios = [1, 2.0, 2.756, 3.98];
    const weights = [1, 0.45, 0.22, 0.12];

    ratios.forEach((ratio, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq * ratio, startTime);
      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(volume * weights[idx], startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(
        0.0005,
        startTime + duration / (1 + idx * 0.45)
      );
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.1);
    });
  }

  public playChampagnePop(): void {
    this.ensureStarted();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Cork pop
    const pop = this.ctx.createOscillator();
    const popGain = this.ctx.createGain();
    pop.type = "sine";
    pop.frequency.setValueAtTime(160, now);
    pop.frequency.exponentialRampToValueAtTime(680, now + 0.045);
    popGain.gain.setValueAtTime(0.32, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    pop.connect(popGain);
    popGain.connect(this.masterGain);
    pop.start(now);
    pop.stop(now + 0.07);

    // Effervescent fizz
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 3200;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now + 0.03);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now + 0.03);
    src.stop(now + 1.25);
  }

  public playFireworkLaunch(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 5;
    bp.frequency.setValueAtTime(520, now);
    bp.frequency.exponentialRampToValueAtTime(2200, now + 0.55);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.65);
  }

  public playFireworkBurst(intensity = 1): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(1, Math.max(0.25, intensity));

    // Distant sub-bass boom
    const boom = this.ctx.createOscillator();
    const boomGain = this.ctx.createGain();
    boom.type = "sine";
    boom.frequency.setValueAtTime(95 + Math.random() * 25, now);
    boom.frequency.exponentialRampToValueAtTime(28, now + 0.45);
    boomGain.gain.setValueAtTime(0.28 * vol, now);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    boom.connect(boomGain);
    boomGain.connect(this.masterGain);
    boom.start(now);
    boom.stop(now + 0.6);

    // Burst crackle wash
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.85);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.22 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.95);
  }

  public playToastClink(): void {
    this.ensureStarted();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [2640, 3960].forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(idx === 0 ? 0.14 : 0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.7);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.75);
    });
  }

  public playUiChime(): void {
    this.ensureStarted();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      gain.gain.setValueAtTime(0.08, now + i * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + i * 0.06 + 0.45);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.5);
    });
  }

  public dispose(): void {
    if (this.musicTimer !== null) clearInterval(this.musicTimer);
    if (this.crackleTimer !== null) clearInterval(this.crackleTimer);
    if (this.ctx && this.started) {
      void this.ctx.close();
    }
    this.ctx = null;
  }
}
