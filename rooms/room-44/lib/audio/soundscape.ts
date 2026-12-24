export class AbyssalSoundscape {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientRunning = false;
  private ambientEnabled = false;
  private ambientTimer: number | null = null;
  private ambientNodes: AudioNode[] = [];

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isAmbientEnabled(): boolean {
    return this.ambientEnabled;
  }

  public setAmbientEnabled(enabled: boolean): boolean {
    this.ambientEnabled = enabled;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return this.ambientEnabled;

    if (enabled) {
      this.startAmbient(ctx);
    } else {
      this.stopAmbient(ctx);
    }
    return this.ambientEnabled;
  }

  public toggleAmbient(): boolean {
    return this.setAmbientEnabled(!this.ambientEnabled);
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 4): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * seconds;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Brownish deep-water noise
      lastOut = (lastOut + 0.025 * white) / 1.025;
      data[i] = lastOut * 2.8;
    }
    return buffer;
  }

  private startAmbient(ctx: AudioContext): void {
    if (!this.masterGain) return;
    if (this.ambientRunning && this.ambientGain) {
      this.ambientGain.gain.cancelScheduledValues(ctx.currentTime);
      this.ambientGain.gain.setTargetAtTime(0.32, ctx.currentTime, 0.5);
      return;
    }

    const ambGain = ctx.createGain();
    ambGain.gain.setValueAtTime(0.001, ctx.currentTime);
    ambGain.gain.setTargetAtTime(0.32, ctx.currentTime, 0.8);
    ambGain.connect(this.masterGain);
    this.ambientGain = ambGain;

    // 1. Deep ocean current bed (filtered brown noise with LFO)
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = this.createNoiseBuffer(ctx, 5);
    noiseSource.loop = true;

    const currentFilter = ctx.createBiquadFilter();
    currentFilter.type = "lowpass";
    currentFilter.frequency.value = 185;
    currentFilter.Q.value = 1.1;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 65;
    lfo.connect(lfoGain);
    lfoGain.connect(currentFilter.frequency);

    const noiseLevel = ctx.createGain();
    noiseLevel.gain.value = 0.65;

    noiseSource.connect(currentFilter);
    currentFilter.connect(noiseLevel);
    noiseLevel.connect(ambGain);

    noiseSource.start();
    lfo.start();

    // 2. Subtle submarine sanctuary hull harmonic hum
    const hum1 = ctx.createOscillator();
    hum1.type = "sine";
    hum1.frequency.value = 58;
    const hum2 = ctx.createOscillator();
    hum2.type = "triangle";
    hum2.frequency.value = 87;

    const humFilter = ctx.createBiquadFilter();
    humFilter.type = "lowpass";
    humFilter.frequency.value = 140;

    const humGain = ctx.createGain();
    humGain.gain.value = 0.07;

    hum1.connect(humFilter);
    hum2.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(ambGain);

    hum1.start();
    hum2.start();

    this.ambientNodes = [
      noiseSource,
      lfo,
      hum1,
      hum2,
      currentFilter,
      lfoGain,
      noiseLevel,
      humFilter,
      humGain,
      ambGain,
    ];
    this.ambientRunning = true;

    // Schedule distant whale calls and bubbles
    this.scheduleOceanDetails();
  }

  private scheduleOceanDetails(): void {
    if (this.ambientTimer !== null) {
      window.clearTimeout(this.ambientTimer);
      this.ambientTimer = null;
    }
    if (!this.ambientEnabled) return;

    const delayMs = 4500 + Math.random() * 6500;
    this.ambientTimer = window.setTimeout(() => {
      if (!this.ambientEnabled || !this.ctx || !this.ambientGain) return;
      if (Math.random() < 0.48) {
        this.playDistantWhale(this.ctx, this.ambientGain);
      } else {
        this.playBubbleCluster(this.ctx, this.ambientGain, 0.14);
      }
      this.scheduleOceanDetails();
    }, delayMs);
  }

  private playDistantWhale(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    const startFreq = 185 + Math.random() * 90;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.68, now + 1.4);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.85, now + 2.4);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.56, now + 3.6);

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = startFreq * 0.8;
    filter.Q.value = 3.5;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.7);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.8);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    osc.start(now);
    osc.stop(now + 4.0);
  }

  private playBubbleCluster(
    ctx: AudioContext,
    dest: AudioNode,
    volume = 0.2
  ): void {
    const count = 3 + Math.floor(Math.random() * 4);
    const now = ctx.currentTime;
    for (let i = 0; i < count; i++) {
      const t = now + i * (0.06 + Math.random() * 0.09);
      const osc = ctx.createOscillator();
      osc.type = "sine";
      const base = 360 + Math.random() * 420;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 2.1, t + 0.07);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(volume, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);

      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.09);
    }
  }

  private stopAmbient(ctx: AudioContext): void {
    if (this.ambientTimer !== null) {
      window.clearTimeout(this.ambientTimer);
      this.ambientTimer = null;
    }
    if (this.ambientGain) {
      this.ambientGain.gain.cancelScheduledValues(ctx.currentTime);
      this.ambientGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.25);
    }
  }

  public playSwitchClick(isOn: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    // Crisp brass toggle snap
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isOn ? 1150 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(isOn ? 280 : 210, now + 0.045);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);

    // Secondary metallic latch click
    const click2 = ctx.createOscillator();
    click2.type = "square";
    click2.frequency.setValueAtTime(isOn ? 2200 : 1600, now + 0.02);
    click2.frequency.exponentialRampToValueAtTime(420, now + 0.05);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.setValueAtTime(0.14, now + 0.02);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    const hp = ctx.createBiquadFilter();
    hp.type = "bandpass";
    hp.frequency.value = 1800;
    hp.Q.value = 2;

    click2.connect(hp);
    hp.connect(g2);
    g2.connect(this.masterGain);
    click2.start(now + 0.02);
    click2.stop(now + 0.06);
  }

  public playConciergeBell(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const partials = [1046.5, 2093, 3136, 4698];
    const gains = [0.22, 0.11, 0.05, 0.025];

    partials.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gains[idx], now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.35 / (idx + 1));

      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 1.45);
    });
  }

  public playLeviathanSurprise(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    // 1. Heavy mechanical red-button plunger clunk (t = 0)
    const clunk = ctx.createOscillator();
    clunk.type = "sine";
    clunk.frequency.setValueAtTime(190, now);
    clunk.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    const clunkGain = ctx.createGain();
    clunkGain.gain.setValueAtTime(0.45, now);
    clunkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    clunk.connect(clunkGain);
    clunkGain.connect(this.masterGain);
    clunk.start(now);
    clunk.stop(now + 0.15);

    // 2. Deep-sea brass SONAR PING with 3 decaying ocean echoes (t = 0.15s)
    [0, 0.55, 1.1, 1.7].forEach((offset, i) => {
      const t = now + 0.14 + offset;
      const amp = 0.28 * Math.pow(0.52, i);
      const ping = ctx.createOscillator();
      ping.type = "sine";
      ping.frequency.setValueAtTime(1320, t);
      ping.frequency.exponentialRampToValueAtTime(1295, t + 0.9);

      const overtone = ctx.createOscillator();
      overtone.type = "sine";
      overtone.frequency.setValueAtTime(2640, t);

      const pGain = ctx.createGain();
      pGain.gain.setValueAtTime(0.0001, t);
      pGain.gain.linearRampToValueAtTime(amp, t + 0.015);
      pGain.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);

      const oGain = ctx.createGain();
      oGain.gain.setValueAtTime(amp * 0.25, t);
      oGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);

      ping.connect(pGain);
      overtone.connect(oGain);
      pGain.connect(this.masterGain!);
      oGain.connect(this.masterGain!);

      ping.start(t);
      ping.stop(t + 1.2);
      overtone.start(t);
      overtone.stop(t + 0.5);
    });

    // 3. Colossal Abyssal Leviathan Sub-Bass Harmonic Call (t = 1.6s .. 6.8s)
    const callStart = now + 1.55;
    const carrier = ctx.createOscillator();
    carrier.type = "sawtooth";
    carrier.frequency.setValueAtTime(64, callStart);
    carrier.frequency.exponentialRampToValueAtTime(41, callStart + 2.2);
    carrier.frequency.exponentialRampToValueAtTime(52, callStart + 3.8);
    carrier.frequency.exponentialRampToValueAtTime(31, callStart + 5.6);

    const mod = ctx.createOscillator();
    mod.type = "sine";
    mod.frequency.setValueAtTime(3.2, callStart);
    mod.frequency.linearRampToValueAtTime(1.4, callStart + 5.2);
    const modGain = ctx.createGain();
    modGain.gain.value = 8;
    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const leviFilter = ctx.createBiquadFilter();
    leviFilter.type = "lowpass";
    leviFilter.frequency.setValueAtTime(110, callStart);
    leviFilter.frequency.linearRampToValueAtTime(290, callStart + 2.0);
    leviFilter.frequency.linearRampToValueAtTime(95, callStart + 5.5);
    leviFilter.Q.value = 3.2;

    const leviGain = ctx.createGain();
    leviGain.gain.setValueAtTime(0.0001, callStart);
    leviGain.gain.linearRampToValueAtTime(0.32, callStart + 1.4);
    leviGain.gain.setValueAtTime(0.32, callStart + 3.4);
    leviGain.gain.exponentialRampToValueAtTime(0.0001, callStart + 5.8);

    carrier.connect(leviFilter);
    leviFilter.connect(leviGain);
    leviGain.connect(this.masterGain);

    carrier.start(callStart);
    mod.start(callStart);
    carrier.stop(callStart + 5.9);
    mod.stop(callStart + 5.9);

    // 4. Shimmering bioluminescent harmonic chime sweep (t = 2.5s .. 5.2s)
    const shimmerNotes = [392, 493.88, 587.33, 739.99, 987.77, 1174.66];
    shimmerNotes.forEach((freq, idx) => {
      const t = now + 2.4 + idx * 0.24;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);

      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t);
      osc.stop(t + 1.7);
    });

    // 5. Hydrothermal bubble surge as the tentacle sweeps past glass (t = 3.0s)
    window.setTimeout(() => {
      if (this.ctx && this.masterGain) {
        this.playBubbleCluster(this.ctx, this.masterGain, 0.24);
      }
    }, 2800);
    window.setTimeout(() => {
      if (this.ctx && this.masterGain) {
        this.playBubbleCluster(this.ctx, this.masterGain, 0.18);
      }
    }, 4100);

    // 6. Mechanical button reset click (t = 9.0s)
    const resetT = now + 9.0;
    const resetOsc = ctx.createOscillator();
    resetOsc.type = "triangle";
    resetOsc.frequency.setValueAtTime(760, resetT);
    resetOsc.frequency.exponentialRampToValueAtTime(320, resetT + 0.05);
    const resetGain = ctx.createGain();
    resetGain.gain.setValueAtTime(0.0001, resetT);
    resetGain.gain.linearRampToValueAtTime(0.18, resetT + 0.005);
    resetGain.gain.exponentialRampToValueAtTime(0.001, resetT + 0.06);
    resetOsc.connect(resetGain);
    resetGain.connect(this.masterGain);
    resetOsc.start(resetT);
    resetOsc.stop(resetT + 0.07);
  }

  public dispose(): void {
    if (this.ambientTimer !== null) {
      window.clearTimeout(this.ambientTimer);
      this.ambientTimer = null;
    }
    this.ambientNodes = [];
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
