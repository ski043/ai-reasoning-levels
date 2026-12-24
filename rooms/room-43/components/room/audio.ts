/**
 * 100% procedural Web Audio API sound engine for The Bathysphere Suite.
 * Zero external audio files — every sound is synthesized live.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceStarted = false;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.7;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public startAmbience(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.ambienceStarted) return;
    this.ambienceStarted = true;

    // Deep-sea pressure drone + filtered brown noise ocean current
    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = data[i];
      data[i] *= 2.4;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 180;
    filter.Q.value = 1.2;

    // Gentle LFO breathing on the ocean current filter
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 55;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    // Subtle deep hull resonance harmonic
    const drone = ctx.createOscillator();
    drone.type = "sine";
    drone.frequency.value = 54;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.045;

    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0.28;

    noise.connect(filter);
    filter.connect(this.ambienceGain);
    drone.connect(droneGain);
    droneGain.connect(this.ambienceGain);
    this.ambienceGain.connect(this.masterGain);

    noise.start();
    drone.start();
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.7, this.ctx.currentTime, 0.06);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playSwitchClick(isOn: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.startAmbience();

    const now = ctx.currentTime;

    // Short metallic brass snap
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isOn ? 520 : 390, now);
    osc.frequency.exponentialRampToValueAtTime(isOn ? 1180 : 190, now + 0.045);

    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);

    // Relay clack noise burst
    const nBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.03), ctx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < nData.length; i++) {
      nData[i] = (Math.random() * 2 - 1) * Math.exp(-i / 180);
    }
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = nBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = isOn ? 2200 : 1400;
    const nGain = ctx.createGain();
    nGain.gain.value = 0.25;
    nSrc.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.masterGain);
    nSrc.start(now);
  }

  public playRedButtonSurprise(variant: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.startAmbience();

    const now = ctx.currentTime;

    // 1. Heavy mechanical button press thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(160, now);
    thud.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    thudGain.gain.setValueAtTime(0.42, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.2);

    // 2. Classic submarine sonar ping with 3 echoing returns
    const pingFreq = variant % 3 === 0 ? 1240 : variant % 3 === 1 ? 1080 : 1380;
    const echoes = [0.08, 0.72, 1.48, 2.35];
    echoes.forEach((delay, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(pingFreq * (1 - idx * 0.008), now + delay);
      const amp = 0.26 / (idx + 1);
      g.gain.setValueAtTime(0.0001, now + delay);
      g.gain.linearRampToValueAtTime(amp, now + delay + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, now + delay + 1.15);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + delay);
      osc.stop(now + delay + 1.2);
    });

    // 3. Deep abyssal leviathan sub-rumble as it approaches
    const rumble = ctx.createOscillator();
    const rumbleGain = ctx.createGain();
    rumble.type = "sawtooth";
    rumble.frequency.setValueAtTime(38, now + 0.8);
    rumble.frequency.linearRampToValueAtTime(52, now + 3.6);
    rumble.frequency.linearRampToValueAtTime(32, now + 7.2);
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = "lowpass";
    rumbleFilter.frequency.value = 110;
    rumbleGain.gain.setValueAtTime(0.001, now + 0.8);
    rumbleGain.gain.linearRampToValueAtTime(0.18, now + 3.4);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + 7.6);
    rumble.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(this.masterGain);
    rumble.start(now + 0.8);
    rumble.stop(now + 7.7);

    // 4. Haunting harmonic whale-song chord gliding across the abyss
    const baseNotes =
      variant % 3 === 0
        ? [196, 293.66, 392]
        : variant % 3 === 1
          ? [174.61, 261.63, 349.23]
          : [220, 329.63, 440];

    baseNotes.forEach((freq, idx) => {
      const start = now + 1.4 + idx * 0.45;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq * 0.86, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, start + 1.6);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.94, start + 4.4);

      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.095 / (idx * 0.4 + 1), start + 1.1);
      g.gain.exponentialRampToValueAtTime(0.0008, start + 4.6);

      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 4.7);
    });
  }

  public playHydraulicReset(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.09);
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playChime(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    [660, 990].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.07);
      g.gain.setValueAtTime(0.11, now + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.45);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.48);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
