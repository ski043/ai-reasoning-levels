// A small sound library that is synthesised here, so it is free to use anywhere.
const R = 48000;
type Gen = (t: number, i: number) => number;
let seed = 1; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return seed / 2147483648; };
const sin = (f: number, t: number) => Math.sin(2 * Math.PI * f * t), dec = (t: number, k: number) => Math.exp(-t * k);
function filtered(sweep: (t: number) => number, amp: (t: number) => number, q = 0.5): Gen { let lo = 0, bp = 0; return (t) => { const f = 2 * Math.sin(Math.PI * Math.min(0.22, sweep(t) / R)); const hi = rnd() - lo - q * bp; bp += f * hi; lo += f * bp; return bp * amp(t); }; }
const bell = (d: number, w: number) => (t: number) => Math.exp(-(((t - d) / w) ** 2));
function phase(freq: (t: number) => number, shape = Math.sin): Gen { let p = 0; return (t) => { p += (2 * Math.PI * freq(t)) / R; return shape(p); }; }
const saw = (p: number) => ((p / Math.PI) % 2) - 1;
interface Sfx { name: string; group: string; len: number; make: () => Gen }
const chord = (root: number, steps: number[]) => steps.map((s) => root * 2 ** (s / 12));
function music(bpm: number, prog: number[][], style: 'soft' | 'beat' | 'drive'): () => Gen {
  return () => {
    const beat = 60 / bpm, hat = filtered(() => 9000, () => 1, 0.9), sn = filtered(() => 2400, () => 1, 0.7);
    return (t) => {
      const b = t / beat, bar = Math.floor(b / 4) % prog.length, notes = prog[bar], ib = b % 1, tb = ib * beat, bt = (b % 4) * beat; let v = 0;
      const env = Math.min(1, bt * (style === 'soft' ? 1.5 : 8)) * Math.min(1, (4 * beat - bt) * 6);
      for (const n of notes) v += (sin(n, t) + 0.35 * sin(n * 2.003, t) + 0.12 * sin(n * 3, t)) * env * (style === 'soft' ? 0.085 : 0.05);
      const e8 = Math.floor(b * 2), n8 = notes[e8 % notes.length] * 2, t8 = ((b * 2) % 1) * beat / 2; v += sin(n8, t) * dec(t8, style === 'soft' ? 5 : 9) * 0.1;
      v += sin(notes[0] / 2, t) * dec(tb, 3) * 0.17;
      if (style !== 'soft') {
        const q = Math.floor(b) % 4, kick = style === 'drive' || q === 0 || q === 2; if (kick) v += Math.sin(2 * Math.PI * (48 * tb + 5.5 * (1 - dec(tb, 32)))) * dec(tb, 9) * 0.5;
        const s = sn(t, 0); if (q === 1 || q === 3) v += s * dec(tb, 17) * 0.22; const h = hat(t, 0); v += h * dec(t8, 55) * 0.13;
      }
      return v;
    };
  };
}
const A = [chord(220, [0, 3, 7]), chord(174.6, [0, 4, 7]), chord(261.6, [0, 4, 7]), chord(196, [0, 4, 7])], B = [chord(196, [0, 4, 7, 11]), chord(164.8, [0, 3, 7, 10]), chord(130.8, [0, 4, 7, 11]), chord(146.8, [0, 4, 7])], C = [chord(146.8, [0, 3, 7]), chord(146.8, [0, 3, 7]), chord(116.5, [0, 4, 7]), chord(130.8, [0, 4, 7])];
export const SFX: Sfx[] = [
  { name: 'Whoosh', group: 'Moves', len: 0.7, make: () => filtered((t) => 300 + 3200 * bell(0.32, 0.2)(t), (t) => bell(0.32, 0.15)(t) * 0.55) },
  { name: 'Fast swipe', group: 'Moves', len: 0.35, make: () => filtered((t) => 900 + 6000 * bell(0.13, 0.09)(t), (t) => bell(0.13, 0.06)(t) * 0.6) },
  { name: 'Deep pass', group: 'Moves', len: 1.4, make: () => filtered((t) => 90 + 700 * bell(0.7, 0.35)(t), (t) => bell(0.7, 0.3)(t) * 0.9, 0.35) },
  { name: 'Riser', group: 'Moves', len: 2.4, make: () => { const n = filtered((t) => 200 + 5000 * (t / 2.4) ** 2, (t) => (t / 2.4) ** 2 * 0.5), p = phase((t) => 90 * 2 ** (t * 1.4), saw); return (t, i) => n(t, i) + p(t, i) * (t / 2.4) ** 2 * 0.14; } },
  { name: 'Pop', group: 'Accents', len: 0.14, make: () => { const p = phase((t) => 320 + 900 * Math.min(1, t * 25)); return (t, i) => p(t, i) * dec(t, 34) * 0.7; } },
  { name: 'Click', group: 'Accents', len: 0.06, make: () => { const n = filtered(() => 3600, () => 1, 0.4); return (t, i) => n(t, i) * dec(t, 190) * 1.2; } },
  { name: 'Ding', group: 'Accents', len: 1.6, make: () => (t) => (sin(1318.5, t) + 0.5 * sin(2637, t) * dec(t, 4) + 0.25 * sin(3951, t) * dec(t, 8)) * dec(t, 3.6) * 0.32 },
  { name: 'Success', group: 'Accents', len: 1.1, make: () => (t) => [523.25, 659.25, 783.99, 1046.5].reduce((v, f, i) => (t > i * 0.09 ? v + sin(f, t) * dec(t - i * 0.09, 6) * 0.2 : v), 0) },
  { name: 'Error', group: 'Accents', len: 0.5, make: () => { const p = phase((t) => (t < 0.2 ? 196 : 147), saw); return (t, i) => p(t, i) * (t < 0.17 || t > 0.22 ? 0.2 : 0) * Math.min(1, (0.5 - t) * 12); } },
  { name: 'Boom', group: 'Impact', len: 1.8, make: () => { const p = phase((t) => 36 + 90 * dec(t, 16)), n = filtered(() => 260, (t) => dec(t, 9)); return (t, i) => p(t, i) * dec(t, 2.6) * 0.85 + n(t, i) * 0.5; } },
  { name: 'Hit', group: 'Impact', len: 0.5, make: () => { const p = phase((t) => 55 + 190 * dec(t, 40)), n = filtered(() => 1500, (t) => dec(t, 26)); return (t, i) => p(t, i) * dec(t, 11) * 0.8 + n(t, i) * 0.6; } },
  { name: 'Shutter', group: 'Impact', len: 0.22, make: () => { const n = filtered(() => 4200, () => 1, 0.6); return (t, i) => n(t, i) * (dec(t, 90) + (t > 0.09 ? dec(t - 0.09, 70) : 0)) * 0.8; } },
  { name: 'Glitch', group: 'Impact', len: 0.45, make: () => (t) => (Math.floor(t * 38) % 3 ? Math.sign(sin(110 * (1 + (Math.floor(t * 31) * 7) % 9), t)) * 0.18 : rnd() * 0.22) * Math.min(1, (0.45 - t) * 20) },
  { name: 'Slow light', group: 'Music', len: (60 / 76) * 32, make: music(76, B, 'soft') },
  { name: 'Workbench', group: 'Music', len: (60 / 98) * 32, make: music(98, A, 'beat') },
  { name: 'Night drive', group: 'Music', len: (60 / 122) * 48, make: music(122, C, 'drive') },
];
export function sfxFile(s: Sfx): Blob {
  seed = 42; const n = Math.round(s.len * R), b = new DataView(new ArrayBuffer(44 + n * 2)), g = s.make(), w = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, R, true); b.setUint32(28, R * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data'); b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const t = i / R, v = g(t, i) * Math.min(1, (n - i) / 400); b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32000, true); } return new Blob([b.buffer], { type: 'audio/wav' });
}
