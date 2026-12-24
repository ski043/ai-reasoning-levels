/** Finds the parts of a recording in which nobody speaks. */

export interface Loudness {
  /** Peak and loudness of every moment, both as square roots from 0 to 255. */
  data: Uint8Array;
  count: number;
  /** Moments per second. */
  rate: number;
}

export interface SilenceOptions {
  /** Everything below this many decibels counts as silence. */
  level: number;
  /** Shorter pauses stay, in seconds. */
  shortest: number;
  /** What is left before and after every word, in seconds. */
  keep: number;
}

const amplitude = (s: Loudness, i: number): number => (s.data[i * 2 + 1] / 255) ** 2;
const toDb = (a: number): number => 20 * Math.log10(Math.max(a, 1e-5));

/** A level between the background noise and the voice. */
export function guessLevel(s: Loudness, from: number, to: number): number {
  const values: number[] = [];
  const last = Math.min(s.count, Math.ceil(to * s.rate));
  const step = Math.max(1, Math.floor((last - from * s.rate) / 20000));
  for (let i = Math.max(0, Math.floor(from * s.rate)); i < last; i += step) values.push(toDb(amplitude(s, i)));
  if (values.length < 10) return -40;
  values.sort((a, b) => a - b);
  const noise = values[Math.floor(values.length * 0.1)];
  const voice = values[Math.floor(values.length * 0.9)];
  return Math.round(Math.min(voice - 10, Math.max(voice - 32, noise + (voice - noise) * 0.4)));
}

/** Silent parts between two moments of the file. */
export function findSilence(s: Loudness, from: number, to: number, o: SilenceOptions): { from: number; to: number }[] {
  const first = Math.max(0, Math.floor(from * s.rate));
  const last = Math.min(s.count, Math.ceil(to * s.rate));
  const half = Math.round(s.rate * 0.02);
  const limit = 10 ** (o.level / 10);
  // The mean power around a moment, so single zero crossings do not count.
  let sum = 0;
  let inside = 0;
  const power = (i: number) => amplitude(s, i) ** 2;
  for (let i = first; i < Math.min(last, first + half); i++) { sum += power(i); inside++; }
  const loud: [number, number][] = [];
  for (let i = first; i < last; i++) {
    if (i + half < last) { sum += power(i + half); inside++; }
    if (i - half - 1 >= first) { sum -= power(i - half - 1); inside--; }
    if (sum / Math.max(1, inside) < limit) continue;
    const run = loud[loud.length - 1];
    if (run && run[1] === i) run[1] = i + 1;
    else loud.push([i, i + 1]);
  }
  // A click of a mouse or a breath is not speech.
  const speech = loud.filter(([a, b]) => b - a > s.rate * 0.07);
  const found: { from: number; to: number }[] = [];
  let end = first / s.rate - o.keep;
  for (const [a, b] of [...speech, [last + o.keep * s.rate, 0] as [number, number]]) {
    const quiet = { from: end + o.keep, to: a / s.rate - o.keep };
    if (quiet.to - quiet.from >= Math.max(0.05, o.shortest - 2 * o.keep)) found.push({ from: Math.max(from, quiet.from), to: Math.min(to, quiet.to) });
    end = b / s.rate;
  }
  return found.filter((r) => r.to - r.from > 0.05);
}
