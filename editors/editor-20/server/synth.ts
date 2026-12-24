/** A tiny synthesizer: every sound here is calculated, nothing is sampled. */

const SR = 48000;
const TAU = Math.PI * 2;

export interface Track { id: string; name: string; kind: 'music' | 'sfx'; duration: number; make: (s: Studio) => void }

class Studio {
  readonly L: Float32Array;
  readonly R: Float32Array;
  private seed = 1;
  constructor(duration: number) {
    this.L = new Float32Array(Math.round(duration * SR));
    this.R = new Float32Array(this.L.length);
  }
  noise(): number {
    this.seed = (this.seed * 48271) % 2147483647;
    return (this.seed / 2147483647) * 2 - 1;
  }
  /** Add a voice: fn gets the time since its start and returns a sample. */
  add(at: number, length: number, gain: number, pan: number, fn: (t: number) => number): void {
    const a = Math.round(at * SR);
    const n = Math.round(length * SR);
    const gl = gain * Math.min(1, 1 - pan);
    const gr = gain * Math.min(1, 1 + pan);
    for (let i = 0; i < n && a + i < this.L.length; i++) {
      if (a + i < 0) continue;
      const v = fn(i / SR);
      this.L[a + i] = this.L[a + i]! + v * gl;
      this.R[a + i] = this.R[a + i]! + v * gr;
    }
  }
  echo(delay: number, amount: number): void {
    const d = Math.round(delay * SR);
    for (let i = d; i < this.L.length; i++) {
      this.L[i] = this.L[i]! + this.R[i - d]! * amount;
      this.R[i] = this.R[i]! + this.L[i - d]! * amount * 0.8;
    }
  }
  kick(at: number, gain = 0.9) {
    this.add(at, 0.35, gain, 0, (t) => Math.sin(TAU * (48 * t + 3.2 * (1 - Math.exp(-t * 32)))) * Math.exp(-t * 11));
  }
  snare(at: number, gain = 0.4) {
    let last = 0;
    this.add(at, 0.25, gain, 0.05, (t) => {
      const n = this.noise();
      const hp = n - last * 0.6;
      last = n;
      return (hp * 0.7 * Math.exp(-t * 22) + Math.sin(TAU * 185 * t) * Math.exp(-t * 28) * 0.6);
    });
  }
  hat(at: number, gain = 0.14, open = false) {
    let last = 0;
    this.add(at, open ? 0.25 : 0.07, gain, -0.25, (t) => {
      const n = this.noise();
      const hp = n - last;
      last = n;
      return hp * 0.6 * Math.exp(-t * (open ? 14 : 70));
    });
  }
  /** A soft tone with a few harmonics. */
  tone(at: number, midi: number, length: number, gain: number, pan = 0, bright = 0.5, attack = 0.01, release = 0.1) {
    const f = 440 * 2 ** ((midi - 69) / 12);
    this.add(at, length + release, gain, pan, (t) => {
      const env = Math.min(1, t / attack) * (t < length ? 1 : Math.max(0, 1 - (t - length) / release));
      const p = TAU * f * t;
      return env * (Math.sin(p) + bright * 0.5 * Math.sin(2 * p + 0.3) + bright * bright * 0.33 * Math.sin(3 * p) + bright * bright * 0.15 * Math.sin(5 * p));
    });
  }
  /** Noise through a moving filter: whooshes and risers. */
  sweep(at: number, length: number, gain: number, from: number, to: number, shape: (x: number) => number) {
    let low = 0, band = 0;
    this.add(at, length, gain, 0, (t) => {
      const x = t / length;
      const f = 2 * Math.sin((Math.PI * from * (to / from) ** x) / SR);
      low += f * band;
      const high = this.noise() - low - band * 0.35;
      band += f * high;
      return band * shape(x);
    });
  }
}

interface Song { bpm: number; chords: number[][]; bass: number[]; drums: 'lofi' | 'four' | 'none' | 'half'; arp: number; pad: number; lead?: Array<[number, number, number]> }

function song(s: Studio, duration: number, o: Song) {
  const beat = 60 / o.bpm;
  const bar = beat * 4;
  const bars = Math.ceil(duration / bar);
  for (let b = 0; b < bars; b++) {
    const at = b * bar;
    const chord = o.chords[b % o.chords.length]!;
    const root = o.bass[b % o.bass.length]!;
    const intro = b < 2;
    chord.forEach((n, i) => s.tone(at, n, bar * 0.96, o.pad, (i - 1.5) * 0.3, 0.3, 0.25, 0.4));
    if (o.drums !== 'none') {
      for (let k = 0; k < 8; k++) {
        const t = at + (k * beat) / 2 + (k % 2 && o.drums === 'lofi' ? beat * 0.07 : 0);
        if (!intro) {
          if (o.drums === 'four' && k % 2 === 0) s.kick(t, 0.75);
          if (o.drums === 'lofi' && (k === 0 || k === 5)) s.kick(t, 0.8);
          if (o.drums === 'half' && k === 0) s.kick(t, 0.7);
          if ((o.drums !== 'half' && (k === 2 || k === 6)) || (o.drums === 'half' && k === 4)) s.snare(t, 0.3);
        }
        s.hat(t, k % 2 ? 0.1 : 0.06, o.drums === 'four' && k === 7);
      }
    }
    for (let k = 0; k < 4; k++) {
      if (o.drums !== 'none' || k === 0) s.tone(at + k * beat, root + (k === 3 ? 7 : 0), o.drums === 'none' ? bar * 0.9 : beat * 0.55, 0.19, 0, 0.35, 0.008, 0.08);
    }
    if (o.arp > 0) {
      for (let k = 0; k < 8; k++) {
        const n = chord[[0, 1, 2, 3, 2, 1, 2, 3][k]! % chord.length]! + 12;
        s.tone(at + (k * beat) / 2, n, beat * 0.22, o.arp * (k % 2 ? 0.7 : 1), k % 2 ? 0.45 : -0.45, 0.55, 0.004, 0.18);
      }
    }
    if (o.lead && b >= 4) for (const [when, note, len] of o.lead) if (when >= (b % 4) * 4 && when < (b % 4) * 4 + 4) s.tone(at + (when % 4) * beat, note, len * beat, 0.1, 0.1, 0.4, 0.02, 0.25);
  }
  s.echo(beat * 0.75, 0.2);
  // Fade the ending.
  const n = s.L.length;
  const tail = Math.min(n, SR * 3);
  for (let i = n - tail; i < n; i++) {
    const g = (n - i) / tail;
    s.L[i] = s.L[i]! * g;
    s.R[i] = s.R[i]! * g;
  }
}

const music = (id: string, name: string, o: Song, duration = 64): Track => ({ id, name, kind: 'music', duration, make: (s) => song(s, duration, o) });
const sfx = (id: string, name: string, duration: number, make: (s: Studio) => void): Track => ({ id, name, kind: 'sfx', duration, make });

export const TRACKS: Track[] = [
  music('late-shift', 'Late Shift (lo-fi)', {
    bpm: 78, drums: 'lofi', arp: 0, pad: 0.075,
    chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]], bass: [33, 29, 36, 31],
    lead: [[0, 72, 1.5], [2, 76, 1], [4, 74, 2], [8, 71, 1], [9.5, 72, 2], [12, 69, 3]],
  }),
  music('first-light', 'First Light (upbeat)', {
    bpm: 118, drums: 'four', arp: 0.07, pad: 0.05,
    chords: [[60, 64, 67, 72], [55, 59, 62, 67], [57, 60, 64, 69], [53, 57, 60, 65]], bass: [36, 31, 33, 29],
  }),
  music('still-water', 'Still Water (ambient)', {
    bpm: 62, drums: 'none', arp: 0.035, pad: 0.095,
    chords: [[50, 57, 61, 64], [47, 54, 57, 62], [43, 50, 54, 59], [45, 52, 57, 61]], bass: [38, 35, 31, 33],
  }),
  music('circuit', 'Circuit (tech)', {
    bpm: 100, drums: 'half', arp: 0.085, pad: 0.045,
    chords: [[52, 55, 59, 64], [52, 55, 60, 64], [50, 54, 59, 62], [50, 54, 57, 62]], bass: [28, 36, 35, 38],
  }),
  music('open-road', 'Open Road (warm)', {
    bpm: 92, drums: 'lofi', arp: 0.045, pad: 0.07,
    chords: [[55, 59, 62, 67], [52, 55, 59, 64], [48, 52, 55, 60], [50, 54, 57, 62]], bass: [31, 28, 36, 38],
    lead: [[0, 74, 1], [1, 76, 1], [2, 79, 2], [6, 76, 2], [8, 72, 3], [12, 74, 4]],
  }),
  sfx('whoosh', 'Whoosh', 0.8, (s) => s.sweep(0, 0.8, 0.7, 250, 4200, (x) => Math.sin(Math.PI * x) ** 2)),
  sfx('swish', 'Quick swish', 0.35, (s) => s.sweep(0, 0.35, 0.6, 1200, 7000, (x) => Math.sin(Math.PI * x) ** 3)),
  sfx('riser', 'Riser', 2.5, (s) => {
    s.sweep(0, 2.5, 0.45, 200, 6000, (x) => x * x * (x > 0.96 ? (1 - x) / 0.04 : 1));
    s.add(0, 2.4, 0.15, 0, (t) => Math.sin(TAU * (110 * t + 90 * t * t)) * (t / 2.4) ** 2);
  }),
  sfx('impact', 'Impact', 1.6, (s) => {
    s.add(0, 1.6, 0.85, 0, (t) => Math.sin(TAU * (38 * t + 2.4 * (1 - Math.exp(-t * 14)))) * Math.exp(-t * 3.2));
    s.sweep(0, 0.5, 0.35, 3000, 200, (x) => (1 - x) ** 3);
  }),
  sfx('pop', 'Pop', 0.15, (s) => s.add(0, 0.15, 0.8, 0, (t) => Math.sin(TAU * (380 * t + 2400 * t * t)) * Math.exp(-t * 38) * Math.min(1, t / 0.003))),
  sfx('click', 'Click', 0.06, (s) => s.add(0, 0.06, 0.7, 0, (t) => (Math.sin(TAU * 2200 * t) + s.noise() * 0.4) * Math.exp(-t * 180))),
  sfx('ding', 'Ding', 1.4, (s) => s.add(0, 1.4, 0.4, 0, (t) => (Math.sin(TAU * 1318.5 * t) + 0.45 * Math.sin(TAU * 2637 * t) + 0.2 * Math.sin(TAU * 3951 * t)) * Math.exp(-t * 3.5) * Math.min(1, t / 0.004))),
  sfx('success', 'Success chime', 1.2, (s) => [72, 76, 79, 84].forEach((n, i) => s.tone(i * 0.09, n, 0.12, 0.2, (i - 1.5) * 0.3, 0.3, 0.005, 0.6))),
  sfx('error', 'Wrong buzzer', 0.6, (s) => { s.tone(0, 45, 0.18, 0.3, 0, 1, 0.005, 0.02); s.tone(0.24, 44, 0.3, 0.3, 0, 1, 0.005, 0.04); }),
  sfx('shutter', 'Camera shutter', 0.3, (s) => {
    for (const at of [0, 0.11]) s.add(at, 0.07, 0.6, 0, (t) => s.noise() * Math.exp(-t * 90));
  }),
  sfx('typing', 'Keyboard typing', 1.8, (s) => {
    for (let at = 0; at < 1.7; at += 0.07 + Math.abs(s.noise()) * 0.09) {
      s.add(at, 0.035, 0.35 + Math.abs(s.noise()) * 0.2, s.noise() * 0.4, (t) => (s.noise() * 0.7 + Math.sin(TAU * 900 * t)) * Math.exp(-t * 200));
    }
  }),
];

/** The track as a 16-bit stereo WAV file. */
export function renderTrack(track: Track): Buffer {
  const s = new Studio(track.duration);
  track.make(s);
  let peak = 0;
  for (let i = 0; i < s.L.length; i++) peak = Math.max(peak, Math.abs(s.L[i]!), Math.abs(s.R[i]!));
  const gain = peak > 0 ? (track.kind === 'music' ? 0.7 : 0.82) / peak : 1;
  const data = s.L.length * 4;
  const out = Buffer.alloc(44 + data);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + data, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(SR, 24);
  out.writeUInt32LE(SR * 4, 28);
  out.writeUInt16LE(4, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(data, 40);
  for (let i = 0; i < s.L.length; i++) {
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s.L[i]! * gain)) * 32767), 44 + i * 4);
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s.R[i]! * gain)) * 32767), 46 + i * 4);
  }
  return out;
}
