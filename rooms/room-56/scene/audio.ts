/**
 * 100% Procedural Web Audio API sound engine for Suite 56.
 * Zero downloaded audio files; all ambient textures and interactive SFX are synthesized live.
 */
export class SuiteAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private indoorGain: GainNode | null = null;
  private outdoorGain: GainNode | null = null;
  private muted = false;
  private started = false;
  private isOutside = false;
  private clockTimer: number | null = null;
  private chordTimer: number | null = null;
  private chordStep = 0;

  public unlock(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.72;
    this.masterGain.connect(this.ctx.destination);

    this.indoorGain = this.ctx.createGain();
    this.indoorGain.gain.value = 1;
    this.indoorGain.connect(this.masterGain);

    this.outdoorGain = this.ctx.createGain();
    this.outdoorGain.gain.value = 0.12;
    this.outdoorGain.connect(this.masterGain);

    this.started = true;
    this.startFireplaceAmbience();
    this.startNightWindAmbience();
    this.startClockTick();
    this.startMidnightChords();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.72,
        this.ctx.currentTime,
        0.08
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setOutside(outside: boolean): void {
    if (this.isOutside === outside) return;
    this.isOutside = outside;
    if (!this.ctx || !this.indoorGain || !this.outdoorGain) return;
    const now = this.ctx.currentTime;
    this.indoorGain.gain.setTargetAtTime(outside ? 0.25 : 1.0, now, 0.35);
    this.outdoorGain.gain.setTargetAtTime(outside ? 0.95 : 0.14, now, 0.35);
  }

  private createNoiseBuffer(durationSec: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 2.5;
    }
    return buffer;
  }

  private startFireplaceAmbience(): void {
    if (!this.ctx || !this.indoorGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(4);
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 340;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.14;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.indoorGain);
    src.start();

    // Random soft wood crackles
    const scheduleCrackle = () => {
      if (!this.ctx || !this.indoorGain || !this.started) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const cGain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(1400 + Math.random() * 1900, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.018);

      cGain.gain.setValueAtTime(0.0001, now);
      cGain.gain.linearRampToValueAtTime(0.025 + Math.random() * 0.03, now + 0.003);
      cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

      osc.connect(cGain);
      cGain.connect(this.indoorGain);
      osc.start(now);
      osc.stop(now + 0.025);

      window.setTimeout(scheduleCrackle, 220 + Math.random() * 900);
    };
    window.setTimeout(scheduleCrackle, 500);
  }

  private startNightWindAmbience(): void {
    if (!this.ctx || !this.outdoorGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(5);
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 480;
    filter.Q.value = 2.4;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.22;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.outdoorGain);
    src.start();
  }

  private startClockTick(): void {
    let tock = false;
    this.clockTimer = window.setInterval(() => {
      if (!this.ctx || !this.indoorGain || this.ctx.state !== "running") return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(tock ? 780 : 1020, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.025);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.038, now + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

      osc.connect(gain);
      gain.connect(this.indoorGain);
      osc.start(now);
      osc.stop(now + 0.04);
      tock = !tock;
    }, 1000);
  }

  private startMidnightChords(): void {
    // Gentle warm Art Deco celesta / Rhodes jazz voicings drifting softly in the background
    const progression = [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 349.23], // G7
    ];

    const playChord = () => {
      if (!this.ctx || !this.indoorGain || this.ctx.state !== "running") return;
      const chord = progression[this.chordStep % progression.length];
      this.chordStep++;
      const now = this.ctx.currentTime;

      chord.forEach((freq, idx) => {
        if (!this.ctx || !this.indoorGain) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();

        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);

        filter.type = "lowpass";
        filter.frequency.value = 950;

        gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
        gain.gain.linearRampToValueAtTime(0.016, now + idx * 0.14 + 0.35);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 3.9);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.indoorGain);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 4.0);
      });
    };

    playChord();
    this.chordTimer = window.setInterval(playChord, 4800);
  }

  /** Crisp mechanical brass toggle switch click */
  public playLightSwitch(turningOn: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(turningOn ? 1650 : 1220, now);
    osc.frequency.exponentialRampToValueAtTime(turningOn ? 420 : 280, now + 0.035);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);

    // Subtle warm relay chime
    const chime = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    chime.type = "sine";
    chime.frequency.setValueAtTime(turningOn ? 660 : 440, now + 0.02);
    cGain.gain.setValueAtTime(0.0001, now + 0.02);
    cGain.gain.linearRampToValueAtTime(0.05, now + 0.035);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    chime.connect(cGain);
    cGain.connect(this.masterGain);
    chime.start(now + 0.02);
    chime.stop(now + 0.26);
  }

  /** French balcony door brass latch + heavy glass swing */
  public playDoorSound(opening: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const latch = this.ctx.createOscillator();
    const lGain = this.ctx.createGain();
    latch.type = "triangle";
    latch.frequency.setValueAtTime(opening ? 900 : 620, now);
    latch.frequency.exponentialRampToValueAtTime(240, now + 0.06);
    lGain.gain.setValueAtTime(0.11, now);
    lGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    latch.connect(lGain);
    lGain.connect(this.masterGain);
    latch.start(now);
    latch.stop(now + 0.08);
  }

  /** Soft firework burst sound (for ambient or finale bursts) */
  public playFireworkBurst(intensity = 0.65): void {
    if (!this.ctx || !this.masterGain || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const vol = intensity * (this.isOutside ? 0.55 : 0.28);

    // Sub boom
    const osc = this.ctx.createOscillator();
    const bGain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(115 + Math.random() * 35, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.42);
    bGain.gain.setValueAtTime(vol, now);
    bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    osc.connect(bGain);
    bGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.5);

    // Sparkling crackle burst
    const buf = this.createNoiseBuffer(0.6);
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(650, now + 0.55);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.75, now);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
  }

  /**
   * Red Button Midnight Surprise audio choreography:
   * Button clunk -> Champagne cork POP! -> Midnight golden chimes -> Auld Lang Syne inspired fanfare!
   */
  public playMidnightSurprise(pressCount: number): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Heavy tactile button press
    const btn = this.ctx.createOscillator();
    const btnG = this.ctx.createGain();
    btn.type = "sawtooth";
    btn.frequency.setValueAtTime(260, now);
    btn.frequency.exponentialRampToValueAtTime(80, now + 0.08);
    btnG.gain.setValueAtTime(0.24, now);
    btnG.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
    btn.connect(btnG);
    btnG.connect(this.masterGain);
    btn.start(now);
    btn.stop(now + 0.11);

    // 2. Champagne cork POP! at +0.28s
    const popTime = now + 0.28;
    const pop = this.ctx.createOscillator();
    const popG = this.ctx.createGain();
    pop.type = "sine";
    pop.frequency.setValueAtTime(180, popTime);
    pop.frequency.exponentialRampToValueAtTime(880, popTime + 0.045);
    popG.gain.setValueAtTime(0.35, popTime);
    popG.gain.exponentialRampToValueAtTime(0.0001, popTime + 0.09);
    pop.connect(popG);
    popG.connect(this.masterGain);
    pop.start(popTime);
    pop.stop(popTime + 0.1);

    // Fizz hiss right after cork pop
    const fizz = this.ctx.createBufferSource();
    fizz.buffer = this.createNoiseBuffer(1.1);
    const hp = this.ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 3400;
    const fG = this.ctx.createGain();
    fG.gain.setValueAtTime(0.0001, popTime + 0.04);
    fG.gain.linearRampToValueAtTime(0.14, popTime + 0.1);
    fG.gain.exponentialRampToValueAtTime(0.0001, popTime + 1.05);
    fizz.connect(hp);
    hp.connect(fG);
    fG.connect(this.masterGain);
    fizz.start(popTime + 0.04);

    // 3. Resonant midnight bell chimes + celebratory melody (varies subtly per press!)
    const melodies = [
      // Classic New Year's uplifting brass chime phrase
      [
        { t: 0.45, f: 392.0, d: 0.55 },
        { t: 0.9, f: 523.25, d: 0.7 },
        { t: 1.45, f: 523.25, d: 0.4 },
        { t: 1.85, f: 659.25, d: 0.65 },
        { t: 2.4, f: 587.33, d: 0.5 },
        { t: 2.85, f: 523.25, d: 0.45 },
        { t: 3.3, f: 587.33, d: 0.5 },
        { t: 3.75, f: 659.25, d: 0.55 },
        { t: 4.3, f: 783.99, d: 1.4 },
        { t: 5.5, f: 1046.5, d: 2.0 },
      ],
      // Shimmering celestial arpeggio fanfare
      [
        { t: 0.45, f: 440.0, d: 0.5 },
        { t: 0.8, f: 554.37, d: 0.5 },
        { t: 1.15, f: 659.25, d: 0.55 },
        { t: 1.55, f: 880.0, d: 0.95 },
        { t: 2.35, f: 783.99, d: 0.55 },
        { t: 2.8, f: 987.77, d: 0.65 },
        { t: 3.4, f: 1174.66, d: 1.6 },
      ],
    ];

    const notes = melodies[pressCount % melodies.length];
    for (const note of notes) {
      const t = now + note.t;
      const bell = this.ctx.createOscillator();
      const harmonic = this.ctx.createOscillator();
      const g = this.ctx.createGain();

      bell.type = "sine";
      bell.frequency.setValueAtTime(note.f, t);

      harmonic.type = "triangle";
      harmonic.frequency.setValueAtTime(note.f * 2.0, t);

      const hGain = this.ctx.createGain();
      hGain.gain.value = 0.22;

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + note.d);

      bell.connect(g);
      harmonic.connect(hGain);
      hGain.connect(g);
      g.connect(this.masterGain);

      bell.start(t);
      harmonic.start(t);
      bell.stop(t + note.d + 0.05);
      harmonic.stop(t + note.d + 0.05);
    }

    // 4. Deep midnight clock gong resonance
    for (let strike = 0; strike < 3; strike++) {
      const t = now + 0.5 + strike * 1.45;
      const gong = this.ctx.createOscillator();
      const gG = this.ctx.createGain();
      gong.type = "sine";
      gong.frequency.setValueAtTime(130.81, t); // C3 deep bell
      gG.gain.setValueAtTime(0.0001, t);
      gG.gain.linearRampToValueAtTime(0.18, t + 0.03);
      gG.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      gong.connect(gG);
      gG.connect(this.masterGain);
      gong.start(t);
      gong.stop(t + 2.3);
    }
  }

  public dispose(): void {
    if (this.clockTimer !== null) {
      window.clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    if (this.chordTimer !== null) {
      window.clearInterval(this.chordTimer);
      this.chordTimer = null;
    }
    this.started = false;
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
