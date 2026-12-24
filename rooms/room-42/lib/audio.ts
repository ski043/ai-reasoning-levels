// 100% procedural Web Audio API sound engine — zero external audio files.

class AbyssalAudio {
  private ctx: AudioContext | null = null;
  private ambientGain: GainNode | null = null;
  private ambientRunning = false;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(
        mute ? 0 : 0.14,
        this.ctx.currentTime,
        0.2
      );
    }
  }

  public startAmbient(): void {
    if (this.ambientRunning) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.ambientRunning = true;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.14;
    master.connect(ctx.destination);
    this.ambientGain = master;

    // Deep ocean sub-drone (two detuned low sine oscillators)
    const osc1 = ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.value = 46;

    const osc2 = ctx.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.value = 69.3;

    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.value = 140;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.35;

    osc1.connect(droneFilter);
    osc2.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(master);

    osc1.start();
    osc2.start();

    // Filtered pink-ish noise for underwater current
    const bufferSize = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 2.5;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = 180;
    noiseFilter.Q.value = 0.8;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.25;

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);
    noise.start();
  }

  public playLightSwitch(isOn: boolean): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Mechanical brass toggle click
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(isOn ? 520 : 380, now);
    osc.frequency.exponentialRampToValueAtTime(isOn ? 140 : 100, now + 0.045);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);

    // Subtle warm relay chime when turning ON
    if (isOn) {
      const hum = ctx.createOscillator();
      const humGain = ctx.createGain();
      hum.type = "sine";
      hum.frequency.setValueAtTime(220, now + 0.03);
      hum.frequency.exponentialRampToValueAtTime(330, now + 0.22);
      humGain.gain.setValueAtTime(0.05, now + 0.03);
      humGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      hum.connect(humGain);
      humGain.connect(ctx.destination);
      hum.start(now + 0.03);
      hum.stop(now + 0.26);
    }
  }

  public playRedButtonSurprise(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Heavy button press thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(160, now);
    thud.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    thudGain.gain.setValueAtTime(0.32, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    thud.connect(thudGain);
    thudGain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.17);

    // 2. Resonant submarine sonar ping
    const ping = ctx.createOscillator();
    const pingGain = ctx.createGain();
    ping.type = "sine";
    ping.frequency.setValueAtTime(1180, now + 0.12);
    pingGain.gain.setValueAtTime(0.001, now + 0.12);
    pingGain.gain.linearRampToValueAtTime(0.2, now + 0.15);
    pingGain.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
    ping.connect(pingGain);
    pingGain.connect(ctx.destination);
    ping.start(now + 0.12);
    ping.stop(now + 2.15);

    // 3. Ethereal Leviathan whale-song harmonic glide
    const freqs = [146.83, 220, 293.66, 369.99];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = idx % 2 === 0 ? "sine" : "triangle";
      osc.frequency.setValueAtTime(f * 0.85, now + 1.1 + idx * 0.2);
      osc.frequency.exponentialRampToValueAtTime(
        f * 1.12,
        now + 3.6 + idx * 0.2
      );
      osc.frequency.exponentialRampToValueAtTime(
        f * 0.72,
        now + 7.2 + idx * 0.15
      );

      filter.type = "lowpass";
      filter.frequency.value = 900;

      gain.gain.setValueAtTime(0.0001, now + 1.1 + idx * 0.2);
      gain.gain.linearRampToValueAtTime(0.065, now + 2.8 + idx * 0.2);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 7.8);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + 1.1 + idx * 0.2);
      osc.stop(now + 8.0);
    });
  }

  public playBookingChime(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((n, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n, now + i * 0.08);
      gain.gain.setValueAtTime(0.09, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.55);
    });
  }
}

export const abyssalAudio = new AbyssalAudio();
