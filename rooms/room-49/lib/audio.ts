/**
 * 100% procedural Web Audio API sound engine for Suite 49.
 * Synthesizes fireplace crackle, soft Alpine winter wind, mechanical light switch clicks,
 * red button clunk + clockwork midnight chimes + original Christmas celesta waltz,
 * miniature steam train whistle, and fire stoking sparks — zero downloaded audio files.
 */

class RoomAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private muted: boolean = false;
  private ambientRunning: boolean = false;
  private crackleTimer: number | null = null;
  private activeNodes: AudioNode[] = [];
  private scheduledTimers: number[] = [];

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 0.0001;
      this.ambientGain.connect(this.masterGain);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlockAndStartAmbient(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.ambientGain) return;
    if (!this.ambientRunning) {
      this.startAmbientBeds(ctx);
      this.ambientRunning = true;
    }
    if (!this.muted) {
      const now = ctx.currentTime;
      this.ambientGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.setTargetAtTime(0.32, now, 0.8);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.72, now, 0.12);
    if (!mute && !this.ambientRunning) {
      this.unlockAndStartAmbient();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private createNoiseBuffer(
    ctx: AudioContext,
    durationSec: number,
    color: "white" | "brown"
  ): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    if (color === "white") {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    } else {
      let last = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.025 * w) / 1.025;
        data[i] = Math.max(-1, Math.min(1, last * 3.4));
      }
    }
    return buffer;
  }

  private startAmbientBeds(ctx: AudioContext): void {
    if (!this.ambientGain) return;

    // 1. Warm low fireplace rumble (brown noise -> lowpass)
    const fireNoise = ctx.createBufferSource();
    fireNoise.buffer = this.createNoiseBuffer(ctx, 4.0, "brown");
    fireNoise.loop = true;

    const fireFilter = ctx.createBiquadFilter();
    fireFilter.type = "lowpass";
    fireFilter.frequency.value = 190;

    const fireGain = ctx.createGain();
    fireGain.gain.value = 0.42;

    fireNoise.connect(fireFilter);
    fireFilter.connect(fireGain);
    fireGain.connect(this.ambientGain);
    fireNoise.start();
    this.activeNodes.push(fireNoise, fireFilter, fireGain);

    // 2. Soft distant Alpine winter wind (white noise -> modulated bandpass)
    const windNoise = ctx.createBufferSource();
    windNoise.buffer = this.createNoiseBuffer(ctx, 5.0, "white");
    windNoise.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 420;
    windFilter.Q.value = 4.5;

    const windLfo = ctx.createOscillator();
    windLfo.type = "sine";
    windLfo.frequency.value = 0.14;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 150;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);
    windLfo.start();

    const windGain = ctx.createGain();
    windGain.gain.value = 0.06;

    windNoise.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.ambientGain);
    windNoise.start();
    this.activeNodes.push(windNoise, windFilter, windLfo, windLfoGain, windGain);

    // 3. Organic fireplace crackle pops
    const schedulePop = () => {
      if (!this.ctx || !this.ambientGain) return;
      if (!this.muted && this.ctx.state === "running") {
        this.playCracklePop(this.ctx, this.ambientGain);
      }
      const nextMs = 140 + Math.random() * 680;
      this.crackleTimer = window.setTimeout(schedulePop, nextMs);
    };
    this.crackleTimer = window.setTimeout(schedulePop, 300);
  }

  private playCracklePop(ctx: AudioContext, dest: AudioNode): void {
    const now = ctx.currentTime;
    const dur = 0.014 + Math.random() * 0.025;
    const buf = this.createNoiseBuffer(ctx, dur, "white");
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1400 + Math.random() * 3200;
    bp.Q.value = 2.2;

    const gain = ctx.createGain();
    const peak = 0.06 + Math.random() * 0.14;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(dest);
    src.start(now);
    src.stop(now + dur + 0.01);
  }

  public playLightSwitch(turningOn: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;

    // Two-stage brass mechanical snap
    const snap = (offset: number, freq: number, amp: number) => {
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.35, now + offset + 0.028);

      const g = ctx.createGain();
      g.gain.setValueAtTime(amp, now + offset);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.032);

      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.036);
    };

    snap(0, turningOn ? 1150 : 880, 0.22);
    snap(0.018, turningOn ? 2450 : 1850, 0.28);

    // Tiny filtered noise burst for tactile click
    const nBuf = this.createNoiseBuffer(ctx, 0.025, "white");
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = nBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1800;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.18, now + 0.015);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
    nSrc.connect(hp);
    hp.connect(ng);
    ng.connect(this.masterGain);
    nSrc.start(now + 0.015);
  }

  public playFireStoke(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;

    // Warm whoosh + cascade of cheerful sparks
    const whoosh = ctx.createBufferSource();
    whoosh.buffer = this.createNoiseBuffer(ctx, 0.7, "brown");
    const lp = ctx.createBiquadFilter();
    lp.type = "bandpass";
    lp.frequency.setValueAtTime(140, now);
    lp.frequency.exponentialRampToValueAtTime(420, now + 0.22);
    lp.frequency.exponentialRampToValueAtTime(160, now + 0.68);
    lp.Q.value = 1.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.16);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);

    whoosh.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    whoosh.start(now);

    for (let i = 0; i < 6; i++) {
      const tid = window.setTimeout(() => {
        if (this.ctx && this.masterGain && !this.muted) {
          this.playCracklePop(this.ctx, this.masterGain);
        }
      }, 60 + i * 75);
      this.scheduledTimers.push(tid);
    }
  }

  public playTrainWhistle(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;

    // Classic miniature two-note brass steam whistle (F#5 + A#5 + soft breath)
    const freqs = [740, 932.33, 1480];
    const playBlast = (start: number, duration: number) => {
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f * 0.985, now + start);
        osc.frequency.linearRampToValueAtTime(f, now + start + 0.05);
        osc.frequency.setValueAtTime(f, now + start + duration - 0.06);
        osc.frequency.linearRampToValueAtTime(f * 0.97, now + start + duration);

        const g = ctx.createGain();
        const amp = f > 1200 ? 0.045 : 0.1;
        g.gain.setValueAtTime(0.0001, now + start);
        g.gain.linearRampToValueAtTime(amp, now + start + 0.04);
        g.gain.setValueAtTime(amp * 0.88, now + start + duration - 0.07);
        g.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);

        osc.connect(g);
        g.connect(this.masterGain!);
        osc.start(now + start);
        osc.stop(now + start + duration + 0.02);
      }

      // Soft steam puff
      const puff = ctx.createBufferSource();
      puff.buffer = this.createNoiseBuffer(ctx, duration, "white");
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 2600;
      bp.Q.value = 1.8;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0001, now + start);
      pg.gain.linearRampToValueAtTime(0.06, now + start + 0.03);
      pg.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
      puff.connect(bp);
      bp.connect(pg);
      pg.connect(this.masterGain!);
      puff.start(now + start);
    };

    playBlast(0, 0.24);
    playBlast(0.32, 0.42);
  }

  /**
   * Plays the full theatrical Red Button Christmas Miracle audio:
   * - Chunky brass button press + clockwork wind-up
   * - Warm resonant midnight bells
   * - Original celesta / music-box Alpine Christmas waltz (varies subtly per press!)
   */
  public playRedButtonMiracle(pressCount: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.muted) return;
    const now = ctx.currentTime;

    // 1. Tactile heavy brass button thud
    const thud = ctx.createOscillator();
    thud.type = "sine";
    thud.frequency.setValueAtTime(190, now);
    thud.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    const thudG = ctx.createGain();
    thudG.gain.setValueAtTime(0.4, now);
    thudG.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    thud.connect(thudG);
    thudG.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.15);

    // 2. Clockwork gear clicks accelerating
    for (let i = 0; i < 8; i++) {
      const t = now + 0.08 + i * (0.065 - i * 0.004);
      const click = ctx.createOscillator();
      click.type = "triangle";
      click.frequency.setValueAtTime(1400 + i * 110, t);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.09, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
      click.connect(cg);
      cg.connect(this.masterGain);
      click.start(t);
      click.stop(t + 0.03);
    }

    // 3. Shimmering celesta bell tone helper
    const playBell = (
      startOffset: number,
      freq: number,
      duration: number,
      volume: number
    ) => {
      const t0 = now + startOffset;
      const partials = [
        { mult: 1.0, amp: 1.0, dec: duration },
        { mult: 2.0, amp: 0.36, dec: duration * 0.65 },
        { mult: 3.01, amp: 0.14, dec: duration * 0.38 },
        { mult: 5.4, amp: 0.06, dec: duration * 0.2 },
      ];
      for (const p of partials) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq * p.mult, t0);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(volume * p.amp, t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + p.dec);
        osc.connect(g);
        g.connect(this.masterGain!);
        osc.start(t0);
        osc.stop(t0 + p.dec + 0.05);
      }
    };

    // 4. Warm shimmering pad chord (G major 9 or D major 9 depending on pressCount)
    const isVariantB = pressCount % 2 === 0;
    const padFreqs = isVariantB
      ? [293.66, 369.99, 440.0, 554.37, 659.25] // Dmaj9
      : [196.0, 246.94, 293.66, 369.99, 440.0]; // Gmaj9

    for (const f of padFreqs) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, now + 0.45);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + 0.45);
      g.gain.linearRampToValueAtTime(0.036, now + 1.8);
      g.gain.setValueAtTime(0.032, now + 8.5);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 11.4);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + 0.45);
      osc.stop(now + 11.6);
    }

    // 5. Original Alpine Christmas Music-Box Waltz (2 variations!)
    const melodyA: Array<[number, number, number]> = [
      // [timeOffsetSec, freqHz, durSec]
      [0.55, 587.33, 1.3], // D5
      [0.95, 783.99, 1.4], // G5
      [1.35, 987.77, 1.6], // B5
      [1.75, 1174.66, 1.8], // D6
      [2.35, 1108.73, 1.1], // C#6 -> shimmer
      [2.75, 987.77, 1.4], // B5
      [3.15, 880.0, 1.6], // A5
      [3.75, 739.99, 1.2], // F#5
      [4.15, 880.0, 1.3], // A5
      [4.55, 1174.66, 1.7], // D6
      [5.15, 1318.51, 1.9], // E6
      [5.75, 1174.66, 1.4], // D6
      [6.15, 987.77, 1.4], // B5
      [6.55, 783.99, 1.6], // G5
      [7.15, 880.0, 1.3], // A5
      [7.55, 987.77, 1.4], // B5
      [7.95, 1174.66, 1.8], // D6
      [8.55, 1567.98, 2.5], // G6 radiant finale!
      [9.15, 1174.66, 2.2], // D6
      [9.55, 987.77, 2.3], // B5
      [9.95, 783.99, 2.6], // G5
    ];

    const melodyB: Array<[number, number, number]> = [
      [0.55, 587.33, 1.3], // D5
      [0.95, 739.99, 1.4], // F#5
      [1.35, 880.0, 1.6], // A5
      [1.75, 1174.66, 1.8], // D6
      [2.35, 1318.51, 1.4], // E6
      [2.75, 1479.98, 1.7], // F#6
      [3.35, 1318.51, 1.3], // E6
      [3.75, 1174.66, 1.4], // D6
      [4.15, 987.77, 1.5], // B5
      [4.75, 880.0, 1.4], // A5
      [5.15, 1108.73, 1.5], // C#6
      [5.55, 1318.51, 1.8], // E6
      [6.15, 1479.98, 1.9], // F#6
      [6.75, 1760.0, 2.2], // A6
      [7.35, 1479.98, 1.6], // F#6
      [7.95, 1174.66, 1.8], // D6
      [8.55, 880.0, 2.0], // A5
      [9.15, 1174.66, 2.4], // D6
      [9.75, 1479.98, 2.6], // F#6
    ];

    const notes = isVariantB ? melodyB : melodyA;
    for (const [offset, freq, dur] of notes) {
      playBell(offset, freq, dur, 0.14);
    }

    // 6. Cheerful train whistle halfway through the spectacle!
    const tid = window.setTimeout(() => {
      this.playTrainWhistle();
    }, 3200);
    this.scheduledTimers.push(tid);
  }

  public dispose(): void {
    if (this.crackleTimer !== null) {
      clearTimeout(this.crackleTimer);
      this.crackleTimer = null;
    }
    for (const t of this.scheduledTimers) {
      clearTimeout(t);
    }
    this.scheduledTimers = [];
    for (const node of this.activeNodes) {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeNodes = [];
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.ambientRunning = false;
  }
}

export const roomAudio = new RoomAudioEngine();
