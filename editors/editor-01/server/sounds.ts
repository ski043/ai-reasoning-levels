// Sound effects and simple music beds, made from scratch: free to use, no downloads.
const SR = 48000;
type Gen = { label: string; kind: 'effect' | 'music'; dur: number; f: (t: number, i: number, s: any) => number | [number, number] };
const noise = (s: any) => { s.n = ((s.n ?? 22222) * 16807) % 2147483647; return (s.n / 2147483647) * 2 - 1; };
const lp = (s: any, k: string, x: number, f: number) => (s[k] = (s[k] ?? 0) + (x - (s[k] ?? 0)) * Math.min(1, (2 * Math.PI * f) / SR));
const ph = (s: any, k: string, f: number) => (s[k] = ((s[k] ?? 0) + f / SR) % 1);
const sin = (s: any, k: string, f: number) => Math.sin(2 * Math.PI * ph(s, k, f));
const env = (t: number, a: number, d: number) => Math.min(1, t / a) * Math.exp(-Math.max(0, t - a) / d);
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

function bed(bpm: number, chords: number[][], style: 'calm' | 'drive' | 'lofi'): Gen['f'] {
  const beat = 60 / bpm;
  return (t, _i, s) => {
    const b = t / beat, bar = Math.floor(b / 4), ch = chords[bar % chords.length], inBar = b % 4, prev = chords[(bar + chords.length - 1) % chords.length];
    const x = Math.min(1, inBar / 0.4); let L = 0, R = 0;
    ch.forEach((n, i) => { const f = midi(n), g = Math.min(1, x); L += (sin(s, 'a' + i, f * 1.003) + 0.35 * sin(s, 'b' + i, f * 2.001)) * 0.05 * g; R += (sin(s, 'c' + i, f * 0.997) + 0.35 * sin(s, 'd' + i, f * 1.999)) * 0.05 * g; });
    if (x < 1) prev.forEach((n, i) => { const v = sin(s, 'p' + i, midi(n)) * 0.05 * (1 - x); L += v; R += v; });
    const step = Math.floor(b * 2), st = b * 2 - step, note = ch[(step * 5) % ch.length] + 12, pluck = sin(s, 'pl', midi(note)) * Math.exp(-st * beat * 5) * Math.min(1, st * 60) * (style === 'calm' ? 0.07 : 0.1);
    L += pluck * (step % 2 ? 1 : 0.5); R += pluck * (step % 2 ? 0.5 : 1);
    const bass = sin(s, 'bs', midi(ch[0] - 12)) * 0.16 * (style === 'drive' ? 0.6 + 0.4 * Math.exp(-(b % 0.5) * 6) : Math.exp(-inBar * 0.25)); L += bass; R += bass;
    if (style !== 'calm') {
      const kb = style === 'drive' ? b % 1 : [0, 2.5].reduce((m, q) => (inBar >= q ? inBar - q : m), 9), kt = kb * beat;
      const kick = Math.sin(2 * Math.PI * (48 * kt + 7 * (1 - Math.exp(-kt * 28)))) * Math.exp(-kt * 9) * 0.34;
      const sb = (b + 3) % 2, sn = (lp(s, 'sl', noise(s), 5200) - lp(s, 'sh', noise(s), 700)) * Math.exp(-sb * beat * 17) * 0.22;
      const hb = (b * 2) % 1, hat = noise(s) * Math.exp(-hb * beat * 45) * 0.045; L += kick + sn + hat; R += kick + sn + hat * 0.8;
    }
    return [L, R];
  };
}
export const SOUNDS: Record<string, Gen> = {
  whoosh: { label: 'Whoosh', kind: 'effect', dur: 0.8, f: (t, _i, s) => { const p = t / 0.8, e = Math.sin(Math.PI * p) ** 2; const v = lp(s, 'a', noise(s), 300 + 5000 * e); return [v * e * 0.9 * (1.2 - p), v * e * 0.9 * (0.2 + p)]; } },
  swish: { label: 'Swish', kind: 'effect', dur: 0.35, f: (t, _i, s) => { const e = Math.sin((Math.PI * t) / 0.35) ** 3; return (noise(s) - lp(s, 'a', noise(s), 2500)) * e * 0.5; } },
  pop: { label: 'Pop', kind: 'effect', dur: 0.16, f: (t, _i, s) => sin(s, 'a', 300 + 900 * t * 6) * env(t, 0.002, 0.03) * 0.8 },
  click: { label: 'Click', kind: 'effect', dur: 0.08, f: (t, _i, s) => (noise(s) * Math.exp(-t * 900) + sin(s, 'a', 2200) * Math.exp(-t * 300) * 0.5) * 0.7 },
  ding: { label: 'Ding', kind: 'effect', dur: 1.8, f: (t, _i, s) => (sin(s, 'a', 1318) + 0.5 * sin(s, 'b', 2637) + 0.25 * sin(s, 'c', 3951)) * env(t, 0.003, 0.4) * 0.35 },
  success: { label: 'Success', kind: 'effect', dur: 1.2, f: (t, _i, s) => [0, 0.11, 0.22].reduce((v, o, i) => v + (t > o ? sin(s, 'a' + i, [784, 988, 1568][i]) * env(t - o, 0.004, 0.22) * 0.28 : 0), 0) },
  error: { label: 'Wrong', kind: 'effect', dur: 0.6, f: (t, _i, s) => (ph(s, 'a', t < 0.22 ? 196 : 147) < 0.5 ? 1 : -1) * (t % 0.26 < 0.2 ? 1 : 0) * 0.22 },
  riser: { label: 'Riser', kind: 'effect', dur: 2.5, f: (t, _i, s) => { const p = t / 2.5; return (sin(s, 'a', 110 * Math.pow(8, p)) * 0.25 + lp(s, 'n', noise(s), 400 + 7000 * p * p) * 0.6) * p * p * Math.min(1, (2.5 - t) * 30); } },
  boom: { label: 'Boom', kind: 'effect', dur: 2.2, f: (t, _i, s) => Math.tanh((sin(s, 'a', 34 + 70 * Math.exp(-t * 9)) * 1.6 + lp(s, 'n', noise(s), 900) * Math.exp(-t * 14)) * env(t, 0.004, 0.5)) * 0.9 },
  shutter: { label: 'Camera', kind: 'effect', dur: 0.28, f: (t, _i, s) => noise(s) * (Math.exp(-t * 160) + (t > 0.11 ? Math.exp(-(t - 0.11) * 110) * 0.8 : 0)) * 0.55 },
  type: { label: 'Typing', kind: 'effect', dur: 1.4, f: (t, _i, s) => { const k = Math.floor(t / 0.117), o = t - k * 0.117 - ((k * 37) % 10) * 0.002; return o > 0 ? (noise(s) * Math.exp(-o * 420) + sin(s, 'a', 170) * Math.exp(-o * 130) * 0.5) * (0.35 + ((k * 7) % 5) * 0.06) : 0; } },
  scratch: { label: 'Record stop', kind: 'effect', dur: 0.7, f: (t, _i, s) => { const p = t / 0.7; return (sin(s, 'a', 900 * (1 - p) ** 2 + 60) * 0.4 + lp(s, 'n', noise(s), 3500 * (1 - p) + 100) * 0.5) * (1 - p); } },
  calm: { label: 'Slow morning', kind: 'music', dur: 48, f: bed(80, [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 67]], 'calm') },
  lofi: { label: 'Late study', kind: 'music', dur: 45.714285, f: bed(84, [[50, 57, 60, 65], [55, 59, 62, 65], [48, 55, 59, 64], [57, 60, 64, 67]], 'lofi') },
  drive: { label: 'Open road', kind: 'music', dur: 32, f: bed(120, [[52, 59, 64, 67], [48, 55, 60, 64], [55, 59, 62, 67], [50, 57, 62, 66]], 'drive') },
};
export function renderSound(name: string): Buffer | null {
  const g = Object.hasOwn(SOUNDS, name) ? SOUNDS[name] : null; if (!g) return null;
  const n = Math.round(g.dur * SR), b = Buffer.alloc(44 + n * 4), s = {};
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  const edge = g.kind === 'music' ? SR * 1.5 : 200;
  for (let i = 0; i < n; i++) { const v = g.f(i / SR, i, s), [l, r] = typeof v === 'number' ? [v, v] : v, e = Math.min(1, (n - i) / edge); const q = (x: number) => Math.round(Math.max(-1, Math.min(1, x * e)) * 32767); b.writeInt16LE(q(l), 44 + i * 4); b.writeInt16LE(q(r), 46 + i * 4); }
  return b;
}
