/**
 * 100% Procedural Web Audio API soundscape & tactile SFX synthesizer
 * for Suite 57 — The Midnight Observatory.
 */

const JAZZ_CHORDS: number[][] = [
  // Cmaj9
  [130.81, 246.94, 293.66, 329.63, 392.0],
  // Am9
  [110.0, 220.0, 246.94, 261.63, 329.63],
  // Dm9
  [146.83, 261.63, 329.63, 349.23, 440.0],
  // G13
  [98.0, 246.94, 293.66, 329.63, 349.23],
  // Em9
  [164.81, 246.94, 293.66, 369.99, 392.0],
  // A7b9
  [110.0, 220.0, 277.18, 329.63, 349.23],
  // Dm9
  [146.83, 261.63, 329.63, 349.23, 440.0],
  // G9sus4
  [98.0, 220.0, 261.63, 293.66, 349.23],
];

export class SuiteAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private hearthGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private unlocked = false;
  private muted = false;
  private musicPlaying = true;
  private outdoorBlend = 0; // 0 = inside, 1 = outside on balcony
  private chordIndex = 0;
  private jazzTimer: number | null = null;
  private crackleTimer: number | null = null;
  private disposed = false;

  public unlock(): void {
    if (this.disposed) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      try {
        this.ctx = new AudioCtx();
      } catch {
        return;
      }

      this.setupGraph();
      this.startLoops();
    }

    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    this.syncGains();
  }

  private setupGraph(): void {
    const ctx = this.ctx!;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.72;
    this.masterGain.connect(ctx.destination);

    // Shared 2-second white noise buffer for wind, crackle, fireworks, switches
    const sampleRate = ctx.sampleRate;
    const len = sampleRate * 2;
    const buf = ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;

    // Music bus (vinyl jazz)
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = "lowpass";
    this.musicFilter.frequency.value = 2100;
    this.musicFilter.Q.value = 0.7;

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicPlaying ? 0.22 : 0;
    this.musicBus.connect(this.musicFilter);
    this.musicFilter.connect(this.masterGain);

    // SFX bus
    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = 0.85;
    this.sfxGain.connect(this.masterGain);

    // Fireplace warm hearth bed
    this.hearthGain = ctx.createGain();
    this.hearthGain.gain.value = 0.055;
    const hearthSrc = ctx.createBufferSource();
    hearthSrc.buffer = buf;
    hearthSrc.loop = true;
    const hearthFilter = ctx.createBiquadFilter();
    hearthFilter.type = "lowpass";
    hearthFilter.frequency.value = 240;
    hearthSrc.connect(hearthFilter);
    hearthFilter.connect(this.hearthGain);
    this.hearthGain.connect(this.masterGain);
    hearthSrc.start();

    // High-altitude winter balcony wind bed
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.012;
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 390;
    windFilter.Q.value = 1.6;
    windSrc.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windSrc.start();
  }

  private startLoops(): void {
    // Soft midnight lounge chord loop (every 3.4s)
    const playNextChord = () => {
      if (this.disposed || !this.ctx || !this.musicBus) return;
      if (this.ctx.state === "running" && this.musicPlaying && !this.muted) {
        this.triggerJazzChord(JAZZ_CHORDS[this.chordIndex % JAZZ_CHORDS.length]);
        this.chordIndex++;
      }
      this.jazzTimer = window.setTimeout(playNextChord, 3400);
    };
    this.jazzTimer = window.setTimeout(playNextChord, 300);

    // Subtle fireplace ember pops & vinyl dust crackle
    const playCrackle = () => {
      if (this.disposed || !this.ctx) return;
      if (this.ctx.state === "running" && !this.muted && this.outdoorBlend < 0.7) {
        this.triggerEmberPop();
      }
      this.crackleTimer = window.setTimeout(
        playCrackle,
        450 + Math.random() * 1400
      );
    };
    this.crackleTimer = window.setTimeout(playCrackle, 800);
  }

  private triggerJazzChord(notes: number[]): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = idx === 0 ? "triangle" : "sine";
      osc2.type = "sine";
      osc.frequency.value = freq;
      osc2.frequency.value = freq * 1.003; // Gentle warm analog detune

      const startAt = now + idx * 0.045;
      const peak = idx === 0 ? 0.16 : 0.085;
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(peak, startAt + 0.14);
      gain.gain.exponentialRampToValueAtTime(peak * 0.45, startAt + 1.8);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 3.45);

      osc.connect(gain);
      osc2.connect(gain);
      gain.connect(this.musicBus!);

      osc.start(startAt);
      osc2.start(startAt);
      osc.stop(startAt + 3.55);
      osc2.stop(startAt + 3.55);
    });

    // Subtle brushed-snare jazz pulse
    if (this.noiseBuffer) {
      for (const beatOffset of [0.85, 1.7, 2.55]) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = "bandpass";
        hp.frequency.value = 3400;
        hp.Q.value = 1.2;
        const g = ctx.createGain();
        const t = now + beatOffset;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.015, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
        src.connect(hp);
        hp.connect(g);
        g.connect(this.musicBus!);
        src.start(t);
        src.stop(t + 0.14);
      }
    }
  }

  private triggerEmberPop(): void {
    const ctx = this.ctx!;
    if (!this.noiseBuffer || !this.hearthGain) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1400 + Math.random() * 1800;
    bp.Q.value = 2.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.18 + Math.random() * 0.22, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.hearthGain);
    src.start(now, Math.random() * 1.5, 0.05);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!muted) this.unlock();
    this.syncGains();
  }

  public setMusicPlaying(playing: boolean): void {
    this.musicPlaying = playing;
    this.syncGains();
  }

  /** Smoothly shifts ambiance between warm suite interior (0) and wintry balcony (1). */
  public setOutdoorBlend(blend: number): void {
    const clamped = Math.max(0, Math.min(1, blend));
    if (Math.abs(clamped - this.outdoorBlend) < 0.01) return;
    this.outdoorBlend = clamped;
    this.syncGains();
  }

  private syncGains(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, now, 0.08);

    if (this.musicBus && this.musicFilter) {
      const musicVol = this.musicPlaying
        ? 0.22 * (1 - this.outdoorBlend * 0.65)
        : 0;
      this.musicBus.gain.setTargetAtTime(musicVol, now, 0.18);
      this.musicFilter.frequency.setTargetAtTime(
        2200 - this.outdoorBlend * 1650,
        now,
        0.18
      );
    }
    if (this.hearthGain) {
      this.hearthGain.gain.setTargetAtTime(
        0.055 * (1 - this.outdoorBlend * 0.85),
        now,
        0.2
      );
    }
    if (this.windGain) {
      this.windGain.gain.setTargetAtTime(
        0.01 + this.outdoorBlend * 0.095,
        now,
        0.22
      );
    }
  }

  public playLightSwitch(on: boolean): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Two crisp brass mechanical clicks
    for (const [offset, freq, vol] of [
      [0, on ? 1650 : 1280, 0.22],
      [0.032, on ? 2200 : 980, 0.18],
    ] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = freq;
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + offset);
      g.gain.linearRampToValueAtTime(vol, now + offset + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.028);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxGain);
      src.start(now + offset, 0.1, 0.04);
    }
  }

  public playDoorToggle(opening: boolean): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Brass handle latch click
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(opening ? 580 : 420, now);
    osc.frequency.exponentialRampToValueAtTime(opening ? 240 : 180, now + 0.07);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.1);

    // Subtle wooden swing air whoosh
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = "bandpass";
    lp.frequency.setValueAtTime(260, now + 0.06);
    lp.frequency.linearRampToValueAtTime(opening ? 480 : 190, now + 0.55);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now + 0.05);
    ng.gain.linearRampToValueAtTime(0.06, now + 0.2);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.sfxGain);
    src.start(now + 0.05, 0.2, 0.65);
  }

  public playRedButtonPress(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Tactile heavy brass switch thud
    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(170, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.11);
    tg.gain.setValueAtTime(0.32, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    thud.connect(tg);
    tg.connect(this.sfxGain);
    thud.start(now);
    thud.stop(now + 0.16);

    // Shimmering confirmation triad
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const t = now + 0.04 + i * 0.055;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(t);
      osc.stop(t + 0.75);
    });
  }

  public playCountdownChime(isMidnight: boolean): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const partials = isMidnight
      ? [
          [196.0, 0.22, 3.2],
          [293.66, 0.16, 2.8],
          [392.0, 0.18, 2.6],
          [493.88, 0.12, 2.2],
          [587.33, 0.14, 2.5],
          [783.99, 0.1, 2.1],
        ]
      : [
          [392.0, 0.16, 1.3],
          [784.0, 0.07, 0.9],
          [1176.0, 0.035, 0.65],
        ];

    for (const [freq, amp, dur] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }
  }

  public playMidnightFanfare(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Original warm celebratory celesta arpeggio (C major / G major festive glow)
    const melody: Array<[number, number]> = [
      [392.0, 0.0],
      [523.25, 0.24],
      [523.25, 0.56],
      [659.25, 0.78],
      [587.33, 1.1],
      [523.25, 1.36],
      [587.33, 1.62],
      [659.25, 1.9],
      [523.25, 2.22],
      [783.99, 2.6],
      [1046.5, 3.05],
    ];

    for (const [freq, offset] of melody) {
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      overtone.type = "triangle";
      osc.frequency.value = freq;
      overtone.frequency.value = freq * 2;

      const t = now + offset;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.095, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);

      const og = ctx.createGain();
      og.gain.value = 0.25;
      overtone.connect(og);
      og.connect(g);
      osc.connect(g);
      g.connect(this.sfxGain);

      osc.start(t);
      overtone.start(t);
      osc.stop(t + 1.15);
      overtone.stop(t + 1.15);
    }
  }

  public playChampagnePop(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Hollow cork POP!
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = "sine";
    popOsc.frequency.setValueAtTime(160, now);
    popOsc.frequency.exponentialRampToValueAtTime(640, now + 0.028);
    popOsc.frequency.exponentialRampToValueAtTime(110, now + 0.085);
    popGain.gain.setValueAtTime(0.36, now);
    popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    popOsc.connect(popGain);
    popGain.connect(this.sfxGain);
    popOsc.start(now);
    popOsc.stop(now + 0.12);

    // Effervescent fizz cascade
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 3800;
    const fg = ctx.createGain();
    fg.gain.setValueAtTime(0.0001, now + 0.03);
    fg.gain.linearRampToValueAtTime(0.11, now + 0.08);
    fg.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
    src.connect(hp);
    hp.connect(fg);
    fg.connect(this.sfxGain);
    src.start(now + 0.03, 0, 1.4);
  }

  public playFireworkLaunch(intensity: number = 1): void {
    if (!this.unlocked || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const vol = (0.045 + this.outdoorBlend * 0.045) * intensity;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(700 + Math.random() * 250, now);
    bp.frequency.exponentialRampToValueAtTime(2400 + Math.random() * 500, now + 0.55);
    bp.Q.value = 5.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now, Math.random(), 0.65);
  }

  public playFireworkBurst(intensity: number = 1): void {
    if (!this.unlocked || !this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const outdoorBoost = 0.65 + this.outdoorBlend * 0.55;

    // Deep atmospheric boom
    const boomSrc = ctx.createBufferSource();
    boomSrc.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(280, now);
    lp.frequency.exponentialRampToValueAtTime(55, now + 0.75);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, now);
    bg.gain.linearRampToValueAtTime(0.32 * intensity * outdoorBoost, now + 0.015);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
    boomSrc.connect(lp);
    lp.connect(bg);
    bg.connect(this.sfxGain);
    boomSrc.start(now, Math.random() * 0.8, 0.9);

    // Sparkling crackle scatter
    const crackleCount = intensity > 0.7 ? 5 : 2;
    for (let i = 0; i < crackleCount; i++) {
      const delay = 0.12 + Math.random() * 0.55;
      const cSrc = ctx.createBufferSource();
      cSrc.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = "bandpass";
      hp.frequency.value = 2600 + Math.random() * 2400;
      hp.Q.value = 2.0;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, now + delay);
      cg.gain.linearRampToValueAtTime(
        0.08 * intensity * outdoorBoost,
        now + delay + 0.006
      );
      cg.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.08);
      cSrc.connect(hp);
      hp.connect(cg);
      cg.connect(this.sfxGain);
      cSrc.start(now + delay, Math.random(), 0.1);
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.jazzTimer !== null) clearTimeout(this.jazzTimer);
    if (this.crackleTimer !== null) clearTimeout(this.crackleTimer);
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
