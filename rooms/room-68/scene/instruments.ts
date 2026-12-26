/**
 * What the room is made of, as sound. An instrument only says which tones and
 * which noises it needs; a player makes them, either live or onto a tape.
 */
export interface Tone {
  frequency: number;
  /** Where the pitch glides to, and in how many seconds. */
  to?: number;
  glide?: number;
  level: number;
  attack: number;
  lasts: number;
  /** Left out for a sound that fills the room. */
  pan?: number;
  wet: number;
}

/** Filtered noise: bangs, clicks, steps, cloth, breaking glass. */
export interface Burst {
  level: number;
  lasts: number;
  from: number;
  to: number;
  q?: number;
  pan?: number;
  kind?: "bandpass" | "lowpass";
  attack?: number;
  wet?: number;
}

export interface Player {
  tone(time: number, tone: Tone): void;
  burst(time: number, burst: Burst): void;
}

export const pitch = (note: number) => 440 * 2 ** ((note - 69) / 12);

const BELL: [ratio: number, loud: number, lasts: number][] = [
  [0.5, 0.55, 1], [1, 0.9, 0.75], [1.193, 0.6, 0.55], [1.5, 0.30, 0.42], [2.0, 0.75, 0.36], [2.51, 0.26, 0.22], [2.66, 0.22, 0.2], [3.01, 0.28, 0.17], [4.16, 0.20, 0.11], [5.43, 0.14, 0.07], [6.8, 0.09, 0.05],
];

/** The great bell: a hum, a prime, a minor third and everything above. */
export function bell(player: Player, time: number, base: number, level: number, long = 7): void {
  for (const [ratio, loud, lasts] of BELL) {
    for (const side of [-1, 1]) {
      player.tone(time, { frequency: base * ratio * (1 + side * 0.0007), level: level * loud * 0.16, attack: 0.004, lasts: long * lasts, wet: 1 });
    }
  }
  player.burst(time, { level: level * 0.25, lasts: 0.05, from: 2600, to: 900, q: 0.8 });
}

const SHAPES = {
  celesta: [[1, 1, 1], [4.0, 0.34, 0.32], [10.2, 0.06, 0.1]],
  bass: [[1, 1, 1], [2, 0.42, 0.55], [3, 0.14, 0.3]],
  piano: [[1, 1, 1], [2, 0.5, 0.7], [3, 0.26, 0.5], [4, 0.13, 0.35], [5, 0.06, 0.25]],
} as const;

/** A struck or plucked note with a few partials. */
export function pluck(player: Player, time: number, note: number, level: number, lasts: number, tone: keyof typeof SHAPES, pan = 0): void {
  for (const [ratio, loud, share] of SHAPES[tone]) {
    const frequency = pitch(note) * ratio;
    if (frequency > 15000) continue; // nobody could hear it
    player.tone(time, { frequency, level: level * loud, attack: 0.005, lasts: lasts * share, pan, wet: 1 });
  }
}

/** The echo of a tall room with a wooden floor, one channel of it. */
export function roomEcho(rate: number, seconds: number, next: () => number, dark = 0.6): Float32Array<ArrayBuffer> {
  const data = new Float32Array(Math.ceil(seconds * rate));
  let low = 0;
  for (let i = 0; i < data.length; i++) {
    const x = i / data.length;
    low += (next() * 2 - 1 - low) * (1 - dark * Math.min(1, 0.4 + x));
    data[i] = low * (1 - x) ** 3.2 * (i < rate * 0.012 ? 0.3 : 1);
  }
  return data;
}

export function hiss(rate: number, seconds: number, next: () => number): Float32Array<ArrayBuffer> {
  const data = new Float32Array(Math.ceil(seconds * rate));
  for (let i = 0; i < data.length; i++) data[i] = next() * 2 - 1;
  return data;
}
