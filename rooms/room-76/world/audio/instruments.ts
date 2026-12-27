// The players: sampled-style struck notes from the bank, and sustained voices
// built from periodic waves.

import { Bank, type SoundName } from './bank';
import { mtof, rng, type Rand } from './dsp';
import { filter, gain } from './graph';
import { VOWELS, formantGain } from './vocal';

export type Vowel = 'ah' | 'oo' | 'oh';

interface SampleOptions {
  /** Damp the note after this many seconds. */
  dur?: number;
  release?: number;
  rate?: number;
}

interface VoiceOptions {
  wave: PeriodicWave;
  freq: number;
  t: number;
  dur: number;
  peak: number;
  out: AudioNode;
  attack: number;
  release: number;
  detune?: number;
  /** Level after the attack settles, relative to peak. */
  sustain?: number;
  vibrato?: { rate: number; cents: number; delay: number };
  /** Start this many cents off and slide in. */
  scoop?: number;
}

export class Band {
  private waves = new Map<string, PeriodicWave>();
  private lfos = new Map<number, OscillatorNode>();
  private rand: Rand = rng(2027);

  constructor(readonly ctx: BaseAudioContext, readonly bank: Bank) {}

  // The little per-note filters below are never disconnected by hand: once a
  // voice unhooks itself they have no inputs or references and are collected.

  /** A struck or plucked note rendered by the bank. */
  note(name: SoundName, midi: number, t: number, level: number, out: AudioNode, o: SampleOptions = {}): void {
    this.play(this.bank.get(name, midi), t, level, out, o);
  }

  /** One buffer through its own gain. */
  play(buffer: AudioBuffer, t: number, level: number, out: AudioNode, o: SampleOptions = {}): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    if (o.rate) src.playbackRate.value = o.rate;
    const g = gain(this.ctx, level, out);
    src.connect(g);
    src.start(t);
    if (o.dur !== undefined && o.dur < buffer.duration) {
      const release = o.release ?? 0.09;
      g.gain.setValueAtTime(level, t + o.dur);
      g.gain.setTargetAtTime(0, t + o.dur, release);
      src.stop(t + o.dur + release * 7);
    }
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    return src;
  }

  private periodic(key: string, amps: () => number[]): PeriodicWave {
    let w = this.waves.get(key);
    if (!w) {
      const a = amps();
      const real = new Float32Array(a.length);
      const imag = new Float32Array(a.length);
      // scattered phases keep the summed wave from being needle sharp
      const r = rng(a.length * 31 + 7);
      for (let k = 1; k < a.length; k++) {
        const phase = r() * Math.PI * 2;
        real[k] = a[k] * Math.sin(phase);
        imag[k] = a[k] * Math.cos(phase);
      }
      w = this.ctx.createPeriodicWave(real, imag);
      this.waves.set(key, w);
    }
    return w;
  }

  private lfo(rate: number): OscillatorNode {
    let l = this.lfos.get(rate);
    if (!l) {
      l = this.ctx.createOscillator();
      l.frequency.value = rate;
      l.start();
      this.lfos.set(rate, l);
    }
    return l;
  }

  private voice(o: VoiceOptions): void {
    const { ctx } = this;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(o.wave);
    osc.frequency.value = o.freq;
    const detune = o.detune ?? 0;
    if (o.scoop) {
      osc.detune.setValueAtTime(detune + o.scoop, o.t);
      osc.detune.setTargetAtTime(detune, o.t, 0.035);
    } else osc.detune.value = detune;

    let depth: GainNode | null = null;
    let lfo: OscillatorNode | null = null;
    if (o.vibrato && o.dur > o.vibrato.delay) {
      lfo = this.lfo(o.vibrato.rate);
      depth = gain(ctx, 0);
      depth.gain.setValueAtTime(0, o.t + o.vibrato.delay);
      depth.gain.linearRampToValueAtTime(o.vibrato.cents, o.t + o.vibrato.delay + 0.35);
      lfo.connect(depth);
      depth.connect(osc.detune);
    }

    const env = gain(ctx, 0, o.out);
    const attack = Math.min(o.attack, o.dur * 0.6);
    env.gain.setValueAtTime(0, o.t);
    env.gain.linearRampToValueAtTime(o.peak, o.t + attack);
    if (o.sustain !== undefined && o.dur > attack) {
      env.gain.setTargetAtTime(o.peak * o.sustain, o.t + attack, 0.12);
    }
    env.gain.setTargetAtTime(0, o.t + o.dur, o.release / 3);
    osc.connect(env);
    osc.start(o.t);
    osc.stop(o.t + o.dur + o.release * 2.2);
    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
      if (depth) {
        lfo?.disconnect(depth);
        depth.disconnect();
      }
    };
  }

  clarinet(t: number, midi: number, dur: number, vel: number, out: AudioNode): void {
    const wave = this.periodic('clar', () => [0, 1, 0.04, 0.6, 0.06, 0.34, 0.05, 0.17, 0.03, 0.09, 0.02, 0.05, 0.01, 0.03]);
    const f = mtof(midi);
    const tone = filter(this.ctx, 'lowpass', Math.min(4200, f * 5.5), 0.6, out);
    this.voice({
      wave, freq: f, t, dur, peak: vel * 0.3, out: tone, attack: 0.045, release: 0.11, sustain: 0.86,
      vibrato: { rate: 5.2, cents: 13, delay: 0.24 }, scoop: dur > 0.3 ? -55 : -20,
    });
  }

  /** Cup-muted trumpet: nasal, close and a little wry. */
  trumpet(t: number, midi: number, dur: number, vel: number, out: AudioNode): void {
    const wave = this.periodic('tpt', () => {
      const a = [0];
      for (let k = 1; k <= 24; k++) a.push((k < 3 ? 0.55 : 1) / Math.pow(k, 0.78));
      return a;
    });
    const top = filter(this.ctx, 'lowpass', 3300, 0.7, out);
    const cup = filter(this.ctx, 'peaking', 1500, 1.5, top, 9);
    const thin = filter(this.ctx, 'highpass', 520, 0.8, cup);
    cup.frequency.setValueAtTime(950, t);
    cup.frequency.setTargetAtTime(1650, t, 0.07);
    this.voice({
      wave, freq: mtof(midi), t, dur, peak: vel * 0.2, out: thin, attack: 0.026, release: 0.08, sustain: 0.78,
      vibrato: { rate: 5.6, cents: 17, delay: 0.3 }, scoop: -70,
    });
  }

  brass(t: number, midi: number, dur: number, vel: number, out: AudioNode, bright = 1): void {
    const wave = this.periodic('brass', () => {
      const a = [0];
      for (let k = 1; k <= 22; k++) a.push(1 / Math.pow(k, 0.92));
      return a;
    });
    const f = mtof(midi);
    const tone = filter(this.ctx, 'lowpass', f * 1.5, 0.8, out);
    tone.frequency.setValueAtTime(f * 1.4, t);
    tone.frequency.linearRampToValueAtTime(Math.min(8000, f * (2.5 + 4 * bright)), t + 0.09);
    tone.frequency.setTargetAtTime(Math.min(6000, f * (2 + 2.6 * bright)), t + 0.09, 0.25);
    for (const d of [-6, 7]) {
      this.voice({
        wave, freq: f, t, dur, peak: vel * 0.11, out: tone, attack: 0.06, release: 0.22, detune: d, sustain: 0.85,
        vibrato: { rate: 5, cents: 8, delay: 0.4 },
      });
    }
  }

  strings(t: number, midi: number, dur: number, vel: number, out: AudioNode, attack = 0.45): void {
    const wave = this.periodic('strings', () => {
      const a = [0];
      for (let k = 1; k <= 28; k++) a.push(1 / k);
      return a;
    });
    const f = mtof(midi);
    [-11, 2, 13].forEach((d, i) => {
      this.voice({
        wave, freq: f, t: t + i * 0.012, dur, peak: vel * 0.062, out, attack, release: 0.7,
        detune: d + (this.rand() - 0.5) * 3, vibrato: { rate: [4.6, 5.3, 5.9][i], cents: 7, delay: 0.15 },
      });
    });
  }

  private choirWave(midi: number, vowel: Vowel): PeriodicWave {
    return this.periodic(`${vowel}${midi}`, () => {
      const f = mtof(midi);
      const a = [0];
      const top = Math.min(40, Math.floor(4600 / f));
      for (let k = 1; k <= top; k++) a.push(formantGain(k * f, VOWELS[vowel], 1.5) / Math.pow(k, 0.85));
      return a;
    });
  }

  /**
   * A small section singing one note. A looser spread and looser entries turn
   * a choir into a crowd.
   */
  choir(
    t: number, midi: number, dur: number, vel: number, out: AudioNode,
    o: { vowel?: Vowel; singers?: number; spread?: number; ragged?: number; attack?: number } = {},
  ): void {
    const singers = o.singers ?? 3;
    const spread = o.spread ?? 9;
    const ragged = o.ragged ?? 0.02;
    const wave = this.choirWave(midi, o.vowel ?? 'ah');
    const f = mtof(midi);
    for (let i = 0; i < singers; i++) {
      const lateness = this.rand() * ragged;
      this.voice({
        wave, freq: f, t: t + lateness, dur: Math.max(0.1, dur - lateness * 0.5), peak: (vel * 0.22) / Math.sqrt(singers), out,
        attack: (o.attack ?? 0.18) * (0.7 + this.rand() * 0.6), release: 0.35,
        detune: (this.rand() * 2 - 1) * spread, scoop: -this.rand() * spread * 4,
        vibrato: { rate: [4.7, 5.1, 5.5, 5.9][i % 4], cents: 9 + this.rand() * 9, delay: 0.2 },
      });
    }
  }

  pad(t: number, midi: number, dur: number, vel: number, out: AudioNode): void {
    const wave = this.periodic('pad', () => [0, 1, 0.5, 0.24, 0.16, 0.09, 0.07, 0.045, 0.035, 0.025, 0.02, 0.015]);
    const f = mtof(midi);
    for (const d of [-9, 8]) {
      this.voice({ wave, freq: f, t, dur, peak: vel * 0.085, out, attack: 1.1, release: 1.6, detune: d });
    }
  }

  /** Deep sine pulse that you feel more than hear. */
  pulse(t: number, freq: number, vel: number, out: AudioNode, decay = 0.45): void {
    const wave = this.periodic('pulse', () => [0, 1, 0.3, 0.13, 0.05]);
    this.voice({ wave, freq, t, dur: decay, peak: vel * 0.5, out, attack: 0.05, release: decay, sustain: 0.6 });
  }

  dispose(): void {
    for (const l of this.lfos.values()) {
      l.stop();
      l.disconnect();
    }
    this.lfos.clear();
    this.waves.clear();
  }
}
