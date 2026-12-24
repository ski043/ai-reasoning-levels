/**
 * Procedural Web Audio synthesizer for Room 47 ("The St. Nicholas Observatory").
 * Zero external audio files — every sound is synthesized live via Web Audio API.
 */

class RoomAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private fireGain: GainNode | null = null;
  private fireNoiseNode: AudioBufferSourceNode | null = null;
  private crackleTimer: number | null = null;
  private musicBoxTimer: number | null = null;
  private muted = false;
  private musicBoxPlaying = false;
  private started = false;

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
      this.masterGain.gain.value = this.muted ? 0 : 0.7;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public startAmbience(): void {
    if (this.started) {
      this.ensureContext();
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.started = true;

    // Warm low fireplace rumble using filtered brown-ish noise
    const bufferSize = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.03 * white) / 1.03;
      lastOut = data[i];
      data[i] *= 2.2;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 260;

    this.fireGain = ctx.createGain();
    this.fireGain.gain.value = 0.14;

    noise.connect(filter);
    filter.connect(this.fireGain);
    this.fireGain.connect(this.masterGain);
    noise.start();
    this.fireNoiseNode = noise;

    // Gentle random wood crackles
    const scheduleCrackle = () => {
      this.crackleTimer = window.setTimeout(() => {
        if (!this.muted && this.ctx && this.ctx.state === "running") {
          this.playCracklePop(0.06 + Math.random() * 0.06);
        }
        scheduleCrackle();
      }, 280 + Math.random() * 900);
    };
    scheduleCrackle();
  }

  private playCracklePop(volume: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(900 + Math.random() * 1400, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.025);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.7,
        this.ctx.currentTime,
        0.05
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playLightSwitch(on: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    // Crisp mechanical brass toggle click
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(on ? 520 : 380, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 1400 : 190, now + 0.028);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);

    // Second tiny spring snap
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(on ? 1800 : 950, now + 0.025);
    gain2.gain.setValueAtTime(0.09, now + 0.025);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc2.connect(gain2);
    gain2.connect(this.masterGain);
    osc2.start(now + 0.025);
    osc2.stop(now + 0.065);
  }

  public playStokeFire(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    for (let i = 0; i < 6; i++) {
      window.setTimeout(() => this.playCracklePop(0.14), i * 65);
    }
  }

  public playDeskBell(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const freqs = [1567.98, 3135.96, 4700];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.16 / (idx + 1), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2 / (idx + 1));
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 1.25);
    });
  }

  /**
   * Festive multi-layer audio show for the Red Button surprise:
   * - Mechanical button thunk
   * - Miniature steam train dual-tone brass whistle
   * - Sparkle chime arpeggio
   * - Celesta / music box melody of "Jingle Bells" with soft sleigh-bell jingles
   */
  public playRedButtonSurprise(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    // 1. Satisfying tactile arcade/brass button clunk
    const thunk = ctx.createOscillator();
    const thunkGain = ctx.createGain();
    thunk.type = "triangle";
    thunk.frequency.setValueAtTime(190, now);
    thunk.frequency.exponentialRampToValueAtTime(55, now + 0.08);
    thunkGain.gain.setValueAtTime(0.28, now);
    thunkGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    thunk.connect(thunkGain);
    thunkGain.connect(this.masterGain);
    thunk.start(now);
    thunk.stop(now + 0.1);

    // 2. Toy train steam whistle (two warm brass fifths: C6 + G6)
    const playWhistle = (startOffset: number, dur: number) => {
      [587.33, 880].forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + startOffset);
        g.gain.setValueAtTime(0.001, now + startOffset);
        g.gain.linearRampToValueAtTime(0.09, now + startOffset + 0.05);
        g.gain.setValueAtTime(0.08, now + startOffset + dur - 0.06);
        g.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
        osc.connect(g);
        g.connect(this.masterGain!);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.02);
      });
    };
    playWhistle(0.12, 0.28);
    playWhistle(0.46, 0.42);

    // 3. Celesta / Music-box "Jingle Bells" chorus
    const notes: [number, number, number][] = [
      // [midiNote, startBeat, durationBeats]
      [76, 0, 0.9], // E5
      [76, 1, 0.9], // E5
      [76, 2, 1.8], // E5
      [76, 4, 0.9], // E5
      [76, 5, 0.9], // E5
      [76, 6, 1.8], // E5
      [76, 8, 0.9], // E5
      [79, 9, 0.9], // G5
      [72, 10, 1.3], // C5
      [74, 11.5, 0.5], // D5
      [76, 12, 3.2], // E5
      [77, 16, 0.9], // F5
      [77, 17, 0.9], // F5
      [77, 18, 1.3], // F5
      [77, 19.5, 0.5], // F5
      [77, 20, 0.9], // F5
      [76, 21, 0.9], // E5
      [76, 22, 0.9], // E5
      [76, 23, 0.9], // E5
      [79, 24, 0.9], // G5
      [79, 25, 0.9], // G5
      [77, 26, 0.9], // F5
      [74, 27, 0.9], // D5
      [72, 28, 3.4], // C5
    ];

    const beatSec = 0.24;
    const melodyStart = now + 0.95;

    for (const [midi, beat, dur] of notes) {
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      const t = melodyStart + beat * beatSec;
      this.playCelestaNote(ctx, freq, t, dur * beatSec + 0.35, 0.14);
    }

    // 4. Shimmering sleigh-bell jingles on every 2nd beat
    for (let b = 0; b < 30; b += 2) {
      this.playSleighBell(ctx, melodyStart + b * beatSec, 0.045);
    }
  }

  private playCelestaNote(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    duration: number,
    volume: number
  ): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const gain = ctx.createGain();
    const overtoneGain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, startTime);

    overtone.type = "sine";
    overtone.frequency.setValueAtTime(freq * 2, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    overtoneGain.gain.setValueAtTime(0.0001, startTime);
    overtoneGain.gain.linearRampToValueAtTime(volume * 0.28, startTime + 0.01);
    overtoneGain.gain.exponentialRampToValueAtTime(
      0.0001,
      startTime + duration * 0.5
    );

    osc.connect(gain);
    overtone.connect(overtoneGain);
    gain.connect(this.masterGain);
    overtoneGain.connect(this.masterGain);

    osc.start(startTime);
    overtone.start(startTime);
    osc.stop(startTime + duration + 0.05);
    overtone.stop(startTime + duration + 0.05);
  }

  private playSleighBell(
    ctx: AudioContext,
    startTime: number,
    volume: number
  ): void {
    if (!this.masterGain) return;
    const bellFreqs = [3520, 4186, 5274, 6271];
    for (const f of bellFreqs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f + (Math.random() - 0.5) * 80, startTime);
      g.gain.setValueAtTime(volume * 0.35, startTime);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.14);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(startTime);
      osc.stop(startTime + 0.16);
    }
  }

  public toggleMusicBox(): boolean {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    this.musicBoxPlaying = !this.musicBoxPlaying;
    if (this.musicBoxPlaying) {
      const scale = [72, 74, 76, 79, 81, 84, 79, 76, 74, 79, 76, 72];
      let step = 0;
      const playNext = () => {
        if (!this.musicBoxPlaying || !this.ctx) return;
        const midi = scale[step % scale.length];
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        this.playCelestaNote(this.ctx, freq, this.ctx.currentTime, 0.9, 0.08);
        step++;
        this.musicBoxTimer = window.setTimeout(playNext, 540);
      };
      playNext();
    } else if (this.musicBoxTimer !== null) {
      window.clearTimeout(this.musicBoxTimer);
      this.musicBoxTimer = null;
    }
    return this.musicBoxPlaying;
  }

  public dispose(): void {
    if (this.crackleTimer !== null) window.clearTimeout(this.crackleTimer);
    if (this.musicBoxTimer !== null) window.clearTimeout(this.musicBoxTimer);
    if (this.fireNoiseNode) {
      try {
        this.fireNoiseNode.stop();
      } catch {
        // ignore
      }
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.started = false;
  }
}

export const roomAudio = new RoomAudioEngine();
