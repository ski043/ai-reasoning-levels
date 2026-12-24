/**
 * 100% procedural Web Audio API soundscape & SFX synthesizer for Suite 45.
 * Zero downloaded audio files; works fully offline.
 */
export class RoomAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private ambientRunning = false;
  private muted = false;
  private bubbleTimer: number | null = null;

  public isMuted(): boolean {
    return this.muted;
  }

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
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      this.reverbNode = this.createAbyssalReverb(this.ctx, 3.2);
      const reverbMix = this.ctx.createGain();
      reverbMix.gain.value = 0.42;
      this.reverbNode.connect(reverbMix);
      reverbMix.connect(this.masterGain);
    }

    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }

    if (!this.ambientRunning && this.ctx && this.masterGain) {
      this.startAmbience();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, now, 0.06);
    }
  }

  public toggleMute(): boolean {
    this.unlock();
    this.setMuted(!this.muted);
    return this.muted;
  }

  private createAbyssalReverb(
    ctx: AudioContext,
    durationSec: number
  ): ConvolverNode {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.6);
        data[i] = (Math.random() * 2 - 1) * decay * 0.55;
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = impulse;
    return conv;
  }

  private startAmbience(): void {
    if (!this.ctx || !this.masterGain) return;
    this.ambientRunning = true;
    const ctx = this.ctx;

    // 1. Cozy low-passed submarine hull & deep ocean rumble (brown noise)
    const bufLen = ctx.sampleRate * 4;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const out = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      out[i] = last * 3.0;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 115;
    lp.Q.value = 0.9;

    const hullGain = ctx.createGain();
    hullGain.gain.value = 0.14;

    noiseSrc.connect(lp);
    lp.connect(hullGain);
    hullGain.connect(this.masterGain);
    noiseSrc.start();

    // 2. Serene deep-ocean harmonic pad (D2 + A2 + F#3 very soft)
    const padGain = ctx.createGain();
    padGain.gain.value = 0.032;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = 340;
    padFilter.connect(padGain);
    padGain.connect(this.masterGain);
    if (this.reverbNode) {
      padGain.connect(this.reverbNode);
    }

    // Slow breathing LFO on pad filter
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 110;
    lfo.connect(lfoGain);
    lfoGain.connect(padFilter.frequency);
    lfo.start();

    for (const freq of [73.42, 110.0, 146.83]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(padFilter);
      osc.start();
    }

    // 3. Subtle distant hydrothermal vent bubbles every few seconds
    const scheduleBubble = () => {
      if (!this.ambientRunning) return;
      this.playGentleBubble();
      const delay = 2200 + Math.random() * 4200;
      this.bubbleTimer = window.setTimeout(scheduleBubble, delay);
    };
    this.bubbleTimer = window.setTimeout(scheduleBubble, 2000);
  }

  private playGentleBubble(): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== "running") {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const base = 240 + Math.random() * 260;

    osc.type = "sine";
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.85, now + 0.14);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.028, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(g);
    g.connect(this.masterGain);
    if (this.reverbNode) g.connect(this.reverbNode);

    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playLightSwitch(turningOn: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Crisp mechanical brass toggle clack
    const clickBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.03), ctx.sampleRate);
    const data = clickBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.005));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = clickBuf;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = turningOn ? 2200 : 1450;
    bp.Q.value = 3.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

    noise.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    noise.start(now);

    // Subtle metallic detent ring + relay hum pulse
    const tone = ctx.createOscillator();
    tone.type = "triangle";
    tone.frequency.setValueAtTime(turningOn ? 520 : 310, now);
    tone.frequency.exponentialRampToValueAtTime(turningOn ? 780 : 185, now + 0.07);

    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.11, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    tone.connect(tg);
    tg.connect(this.masterGain);
    tone.start(now);
    tone.stop(now + 0.1);
  }

  public playRedButtonPress(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Heavy pneumatic brass THUNK
    const thunk = ctx.createOscillator();
    thunk.type = "sine";
    thunk.frequency.setValueAtTime(145, now);
    thunk.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.42, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    thunk.connect(tg);
    tg.connect(this.masterGain);
    thunk.start(now);
    thunk.stop(now + 0.2);

    // 2. Deep Abyssal Sonar Ping (0.18s)
    const sonarTime = now + 0.18;
    const sonar = ctx.createOscillator();
    const sonarHarm = ctx.createOscillator();
    sonar.type = "sine";
    sonarHarm.type = "sine";
    sonar.frequency.setValueAtTime(392, sonarTime);
    sonar.frequency.exponentialRampToValueAtTime(384, sonarTime + 2.2);
    sonarHarm.frequency.setValueAtTime(784, sonarTime);

    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, sonarTime);
    sg.gain.linearRampToValueAtTime(0.24, sonarTime + 0.025);
    sg.gain.exponentialRampToValueAtTime(0.0001, sonarTime + 2.6);

    const shg = ctx.createGain();
    shg.gain.setValueAtTime(0.07, sonarTime);
    shg.gain.exponentialRampToValueAtTime(0.0001, sonarTime + 1.4);

    sonar.connect(sg);
    sonarHarm.connect(shg);
    shg.connect(sg);
    sg.connect(this.masterGain);
    if (this.reverbNode) sg.connect(this.reverbNode);

    sonar.start(sonarTime);
    sonarHarm.start(sonarTime);
    sonar.stop(sonarTime + 2.7);
    sonarHarm.stop(sonarTime + 1.5);

    // 3. Second distant echo sonar ping (1.5s)
    const echoTime = now + 1.55;
    const echo = ctx.createOscillator();
    echo.type = "sine";
    echo.frequency.setValueAtTime(293.66, echoTime);
    const eg = ctx.createGain();
    eg.gain.setValueAtTime(0.0001, echoTime);
    eg.gain.linearRampToValueAtTime(0.12, echoTime + 0.04);
    eg.gain.exponentialRampToValueAtTime(0.0001, echoTime + 2.0);
    echo.connect(eg);
    if (this.reverbNode) eg.connect(this.reverbNode);
    eg.connect(this.masterGain);
    echo.start(echoTime);
    echo.stop(echoTime + 2.1);

    // 4. Haunting Leviathan Whale Song + Sub-Bass Hull Swell (2.4s -> 9.6s)
    this.playLeviathanSong(now + 2.4);
  }

  private playLeviathanSong(startTime: number): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;

    // Sub-bass pressure wave as the giant glides past the glass
    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(42, startTime);
    sub.frequency.linearRampToValueAtTime(56, startTime + 3.2);
    sub.frequency.linearRampToValueAtTime(36, startTime + 6.8);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, startTime);
    subGain.gain.linearRampToValueAtTime(0.26, startTime + 2.8);
    subGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 7.2);

    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(startTime);
    sub.stop(startTime + 7.4);

    // Two expressive whale-song glissando calls
    const phrases: Array<{ offset: number; f0: number; f1: number; f2: number; dur: number }> = [
      { offset: 0.2, f0: 138, f1: 232, f2: 112, dur: 3.1 },
      { offset: 3.2, f0: 174, f1: 268, f2: 128, dur: 3.4 },
    ];

    for (const p of phrases) {
      const t0 = startTime + p.offset;
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      oscA.type = "sawtooth";
      oscB.type = "triangle";

      oscA.frequency.setValueAtTime(p.f0, t0);
      oscA.frequency.exponentialRampToValueAtTime(p.f1, t0 + p.dur * 0.42);
      oscA.frequency.exponentialRampToValueAtTime(p.f2, t0 + p.dur);

      oscB.frequency.setValueAtTime(p.f0 * 1.5, t0);
      oscB.frequency.exponentialRampToValueAtTime(p.f1 * 1.5, t0 + p.dur * 0.42);
      oscB.frequency.exponentialRampToValueAtTime(p.f2 * 1.5, t0 + p.dur);

      // Resonant aquatic formant filter
      const formant = ctx.createBiquadFilter();
      formant.type = "bandpass";
      formant.frequency.setValueAtTime(p.f0 * 2.1, t0);
      formant.frequency.exponentialRampToValueAtTime(p.f1 * 2.6, t0 + p.dur * 0.42);
      formant.frequency.exponentialRampToValueAtTime(p.f2 * 1.8, t0 + p.dur);
      formant.Q.value = 4.5;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.19, t0 + p.dur * 0.28);
      gain.gain.linearRampToValueAtTime(0.14, t0 + p.dur * 0.72);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + p.dur);

      oscA.connect(formant);
      oscB.connect(formant);
      formant.connect(gain);
      gain.connect(this.masterGain);
      if (this.reverbNode) gain.connect(this.reverbNode);

      oscA.start(t0);
      oscB.start(t0);
      oscA.stop(t0 + p.dur + 0.15);
      oscB.stop(t0 + p.dur + 0.15);
    }
  }

  public playRedButtonReset(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playUiTick(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.045);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public dispose(): void {
    this.ambientRunning = false;
    if (this.bubbleTimer !== null) {
      window.clearTimeout(this.bubbleTimer);
      this.bubbleTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
