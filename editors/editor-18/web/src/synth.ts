/** Sound effects and simple music beds, made in the browser and imported like any file. */
const RATE = 48000;

function wav(left: Float32Array, right: Float32Array = left): Blob {
  const n = left.length;
  const buf = new ArrayBuffer(44 + n * 4);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, left[i])) * 32767, true);
    v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, right[i])) * 32767, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

function make(seconds: number, f: (t: number, i: number) => number): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) out[i] = f(i / RATE, i);
  return out;
}
let seed = 1;
const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823 - 1; };
const TAU = Math.PI * 2;
const sine = (f: number, t: number) => Math.sin(TAU * f * t);

function sweep(seconds: number, f0: number, f1: number, env: (u: number) => number): Float32Array {
  let low = 0, band = 0;
  return make(seconds, (t) => {
    const u = t / seconds;
    const f = 2 * Math.sin((Math.PI * (f0 * Math.pow(f1 / f0, u))) / RATE);
    low += f * band;
    band += f * (noise() - low - 0.35 * band);
    return band * env(u) * 0.5;
  });
}

export const EFFECTS: { name: string; make: () => Blob }[] = [
  { name: 'Whoosh', make: () => wav(sweep(0.7, 200, 5000, (u) => Math.sin(Math.PI * u) ** 2 * 1.2)) },
  { name: 'Pop', make: () => wav(make(0.18, (t) => sine(520 + 900 * Math.exp(-t * 40), t) * Math.exp(-t * 26) * 0.8)) },
  { name: 'Click', make: () => wav(make(0.06, (t) => (noise() * 0.5 + sine(2200, t)) * Math.exp(-t * 180) * 0.6)) },
  { name: 'Ding', make: () => wav(make(1.4, (t) => (sine(1318.5, t) + 0.5 * sine(2637, t) + 0.25 * sine(3951, t)) * Math.exp(-t * 3.2) * 0.4 * Math.min(1, t * 400))) },
  { name: 'Boom', make: () => wav(make(1.6, (t) => (sine(38 + 80 * Math.exp(-t * 9), t) * 0.9 + noise() * 0.25 * Math.exp(-t * 14)) * Math.exp(-t * 2.4))) },
  { name: 'Riser', make: () => wav(sweep(2.5, 150, 7000, (u) => u * u * (u > 0.98 ? (1 - u) * 50 : 1))) },
  { name: 'Success', make: () => wav(make(0.9, (t) => { const n = t < 0.12 ? 659 : t < 0.24 ? 830 : 988; return sine(n, t) * Math.exp(-Math.max(0, t - 0.24) * 5) * 0.45 * Math.min(1, t * 200); })) },
  { name: 'Wrong', make: () => wav(make(0.6, (t) => (Math.sign(sine(150, t)) + Math.sign(sine(156, t))) * 0.18 * (t > 0.55 ? (0.6 - t) * 20 : 1))) },
];

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function song(bpm: number, chords: number[][], bars: number, style: 'calm' | 'upbeat' | 'lofi'): Blob {
  const beat = 60 / bpm, bar = beat * 4, total = bar * bars;
  const L = new Float32Array(Math.round(total * RATE)), R = new Float32Array(L.length);
  const note = (at: number, len: number, freq: number, gain: number, pan: number, kind: 'pad' | 'pluck' | 'bass') => {
    const start = Math.round(at * RATE), n = Math.round(len * RATE);
    for (let i = 0; i < n && start + i < L.length; i++) {
      const t = i / RATE;
      const env = kind === 'pad' ? Math.min(1, t * 2.5) * Math.min(1, (len - t) * 2.5) : Math.min(1, t * 300) * Math.exp(-t * (kind === 'bass' ? 3 : 6));
      let v = sine(freq, t);
      if (kind === 'pad') v = (v + sine(freq * 1.004, t) + 0.3 * sine(freq * 2, t)) / 2.3;
      if (kind === 'pluck') v = v + 0.35 * sine(freq * 2, t) + 0.15 * sine(freq * 3, t);
      v *= env * gain;
      L[start + i] += v * (1 - pan); R[start + i] += v * (1 + pan);
    }
  };
  const drum = (at: number, kind: 'kick' | 'snare' | 'hat', gain: number) => {
    const start = Math.round(at * RATE), n = Math.round((kind === 'hat' ? 0.05 : 0.22) * RATE);
    let prev = 0;
    for (let i = 0; i < n && start + i < L.length; i++) {
      const t = i / RATE, x = noise();
      const v = kind === 'kick' ? sine(45 + 90 * Math.exp(-t * 35), t) * Math.exp(-t * 16) : kind === 'snare' ? (x * 0.6 + sine(190, t) * 0.4) * Math.exp(-t * 22) : (x - prev) * 0.5 * Math.exp(-t * 90);
      prev = x;
      L[start + i] += v * gain; R[start + i] += v * gain;
    }
  };
  for (let b = 0; b < bars; b++) {
    const chord = chords[b % chords.length], at = b * bar;
    chord.forEach((n, i) => note(at, bar, midi(n), style === 'calm' ? 0.07 : 0.04, (i - 1) * 0.3, 'pad'));
    for (let k = 0; k < 8; k++) {
      const n = chord[[0, 1, 2, 1, 0, 2, 1, 2][k] % chord.length] + 12;
      if (style !== 'lofi' || k % 2 === 0 || k === 5) note(at + (k * beat) / 2 + (style === 'lofi' && k % 2 ? beat * 0.08 : 0), beat, midi(n), style === 'calm' ? 0.06 : 0.09, k % 2 ? 0.4 : -0.4, 'pluck');
    }
    for (let k = 0; k < 4; k++) {
      note(at + k * beat, beat, midi(chord[0] - 12), style === 'calm' ? (k === 0 ? 0.2 : 0) : 0.18, 0, 'bass');
      if (style === 'calm') continue;
      if (style === 'upbeat' || k % 2 === 0) drum(at + k * beat, 'kick', 0.4);
      if (k % 2 === 1) drum(at + k * beat, 'snare', style === 'lofi' ? 0.14 : 0.2);
      drum(at + (k + 0.5) * beat, 'hat', 0.12);
    }
  }
  const fade = RATE * 1.5;
  for (let i = 0; i < fade; i++) { const k = i / fade; L[L.length - 1 - i] *= k; R[R.length - 1 - i] *= k; }
  return wav(L, R);
}

export const MUSIC: { name: string; hint: string; make: () => Blob }[] = [
  { name: 'Calm morning', hint: 'Soft pads, 72 bpm', make: () => song(72, [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]], 18, 'calm') },
  { name: 'Upbeat vlog', hint: 'Bright and driving, 118 bpm', make: () => song(118, [[62, 66, 69], [57, 61, 64], [59, 62, 66], [55, 59, 62]], 30, 'upbeat') },
  { name: 'Lo-fi desk', hint: 'Laid back, 82 bpm', make: () => song(82, [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]], 20, 'lofi') },
];
