// Finds the words of a script in what was heard, so that a pasted script gets the exact times of the voice.
import { scriptParts } from '@shared/audio';
import { wordsOf } from '@shared/words';
import type { Cue } from '../edit/ops';
import { cueOf, divideWords, settleEnds, type CaptionShape } from './compose';
import { plain, type HeardWord } from './heard';

/** For each word of `a` the place of the same word in `b`, or -1. Places only ever rise. */
export function alignWords(a: readonly string[], b: readonly string[]): Int32Array {
  const out = new Int32Array(a.length).fill(-1);
  let i0 = 0, j0 = 0;
  for (const [i, j] of [...anchors(a, b), [a.length, b.length]]) {
    matchPart(a, b, i0, i, j0, j, out);
    if (i < a.length) out[i] = j;
    i0 = i + 1; j0 = j + 1;
  }
  return out;
}

/** Three words in a row that exist only once on both sides are surely the same place. */
function anchors(a: readonly string[], b: readonly string[]): [number, number][] {
  const places = (words: readonly string[]) => {
    const found = new Map<string, number>();
    for (let i = 0; i + 2 < words.length; i++) { const key = `${words[i]} ${words[i + 1]} ${words[i + 2]}`; found.set(key, found.has(key) ? -1 : i); }
    return found;
  };
  const inB = places(b), pairs: [number, number][] = [];
  for (const [key, i] of places(a)) { const j = inB.get(key) ?? -1; if (i >= 0 && j >= 0) pairs.push([i, j]); }
  return longestRising(pairs.sort((x, y) => x[0] - y[0]));
}

/** The most pairs whose second numbers rise as well. */
function longestRising(pairs: [number, number][]): [number, number][] {
  const ends: number[] = [], before = new Array<number>(pairs.length).fill(-1);
  pairs.forEach(([, j], k) => {
    let lo = 0, hi = ends.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pairs[ends[m]][1] < j) lo = m + 1; else hi = m; }
    before[k] = lo ? ends[lo - 1] : -1;
    ends[lo] = k;
  });
  const out: [number, number][] = [];
  for (let k = ends.at(-1) ?? -1; k >= 0; k = before[k]) out.unshift(pairs[k]);
  return out;
}

/** A longer part goes piece by piece: so many words of the script are looked for in twice as many that were heard. */
const PIECE = 1200;

function matchPart(a: readonly string[], b: readonly string[], i0: number, i1: number, j0: number, j1: number, out: Int32Array): void {
  while (i1 - i0 > PIECE && j1 - j0 > PIECE) {
    matchPiece(a, b, i0, i0 + PIECE, j0, Math.min(j1, j0 + 2 * PIECE), out, true);
    // The end of a piece may have found a wrong place, so it is done again with the next one.
    i0 += PIECE * 0.75;
    out.fill(-1, i0, i0 + PIECE * 0.25);
    for (let i = i0 - 1; i >= i0 - PIECE * 0.75; i--) if (out[i] >= 0) { j0 = out[i] + 1; break; }
  }
  matchPiece(a, b, i0, i1, j0, j1, out);
}

/** Cheapest way to turn one part into the other: equal and similar words are matched, the rest is left out. `open`: b may go on. */
function matchPiece(a: readonly string[], b: readonly string[], i0: number, i1: number, j0: number, j1: number, out: Int32Array, open = false): void {
  const n = i1 - i0, m = j1 - j0;
  if (n <= 0 || m <= 0 || n * m > 40 * PIECE * PIECE) return;
  let above = Float64Array.from({ length: m + 1 }, (_, j) => j);
  const way = new Uint8Array((n + 1) * (m + 1));
  for (let i = 1; i <= n; i++) {
    const row = new Float64Array(m + 1);
    row[0] = i;
    for (let j = 1; j <= m; j++) {
      const both = above[j - 1] + difference(a[i0 + i - 1], b[j0 + j - 1]), skipA = above[j] + 1, skipB = row[j - 1] + 1;
      row[j] = Math.min(both, skipA, skipB);
      way[i * (m + 1) + j] = row[j] === both ? 0 : row[j] === skipA ? 1 : 2;
    }
    above = row;
  }
  for (let i = n, j = open ? above.indexOf(above.reduce((x, y) => Math.min(x, y))) : m; i > 0 && j > 0;) {
    const step = way[i * (m + 1) + j];
    if (step === 0) { out[i0 + i - 1] = j0 + j - 1; i--; j--; } else if (step === 1) i--; else j--;
  }
}

const known = new Map<string, number>();
/** 0 for the same word, more than leaving both out when they have nothing in common. */
function difference(a: string, b: string): number {
  if (a === b) return 0;
  const longest = Math.max(a.length, b.length);
  if (longest < 3 || Math.abs(a.length - b.length) > longest / 2 || (a[0] !== b[0] && a.at(-1) !== b.at(-1))) return NOTHING;
  const pair = `${a} ${b}`;
  let cost = known.get(pair);
  if (cost === undefined) {
    const share = editDistance(a, b) / longest;
    cost = share > 0.5 ? NOTHING : 0.3 + share * 2;
    if (known.size > 200_000) known.clear();
    known.set(pair, cost);
  }
  return cost;
}
const NOTHING = 2.5;
function editDistance(a: string, b: string): number {
  let above = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row.push(Math.min(above[j] + 1, row[j - 1] + 1, above[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    above = row;
  }
  return above[b.length];
}

interface ScriptWord { text: string; start: number; end: number; found: boolean; /** Nobody says it. */ unsaid?: boolean }

/** A few words more or less are a slip, not a part that was left out. */
const SLIP = 4;
/** Share of the letters that differ when somebody was only misheard. Unrelated sentences differ in three of four. */
const ALIKE = 0.62;

/** Gives every word of a script its time. Words that were heard as something else share the time between their neighbours. */
export function timeWords(script: readonly string[], heard: readonly HeardWord[]): ScriptWord[] {
  const said = heard.map((w) => plain(w.text)), words = script.map(plain), at = alignWords(words, said);
  const out = script.map((text, i): ScriptWord => { const w = heard[at[i]]; return w ? { text, start: w.start, end: w.end, found: true } : { text, start: 0, end: 0, found: false }; });
  for (let i = 0; i < out.length; i++) {
    if (out[i].found) continue;
    let to = i;
    while (to < out.length && !out[to].found) to++;
    const before = out[i - 1], after = out[to];
    // At the start and the end of the script nothing limits them on one side.
    const spoken = (n: number) => n * 0.3, start = before?.end ?? Math.max(0, after ? after.start - spoken(to) : 0), end = Math.max(start, after?.start ?? start + spoken(out.length - i));
    const count = to - i, unsaid = count >= SLIP && !isMisheard(words.slice(i, to), said.slice(before ? at[i - 1] + 1 : 0, after ? at[to] : undefined));
    for (let k = i; k < to; k++) Object.assign(out[k], { start: start + ((end - start) * (k - i)) / count, end: start + ((end - start) * (k - i + 1)) / count, unsaid });
    i = to;
  }
  dropChance(out);
  return out;
}

/** One or two words of a sentence that nobody says are always found somewhere. */
function dropChance(words: ScriptWord[]): void {
  const ends = (w: ScriptWord | undefined) => !w || !!w.unsaid || /[.!?…。！？]["'”’»)]*$/.test(w.text);
  for (let i = 0; i < words.length; i++) {
    if (words[i].unsaid || !ends(words[i - 1])) continue;
    let to = i + 1;
    while (to < words.length && !words[to].unsaid && !ends(words[to - 1])) to++;
    if (to - i <= 2 && (words[i - 1]?.unsaid || words[to]?.unsaid)) for (let k = i; k < to; k++) words[k].unsaid = true;
    i = to - 1;
  }
}

/** Whether these words were said, but understood as others that sound like them. */
function isMisheard(script: readonly string[], heard: readonly string[]): boolean {
  // "nineteen ninety nine" is written down as 1999.
  if (heard.some((w) => /\d/.test(w))) return true;
  const a = script.join(''), b = heard.join(''), longest = Math.max(a.length, b.length);
  if (Math.min(a.length, b.length) < longest / 2 || longest > 3000) return false;
  return editDistance(a, b) / longest < ALIKE;
}

export interface PlacedScript { cues: Cue[]; /** Share of the script that was found in the voice, 0..1. */ found: number; /** Parts of it that nobody says. */ missing: number }

/** Times a script by its words. A list of captions stays as it is, only the times are new. */
export function placeScript(script: string | readonly string[], heard: readonly HeardWord[], shape: CaptionShape, end?: number): PlacedScript {
  const parts = (typeof script === 'string' ? scriptParts(script, shape) : script).filter((part) => wordsOf(part).length);
  const words = timeWords(parts.flatMap(wordsOf), heard), cues: Cue[] = [];
  let from = 0, missing = 0;
  for (const part of parts) {
    const own = words.slice(from, from += wordsOf(part).length), said = own.filter((w) => !w.unsaid);
    missing += own.filter((w, i) => w.unsaid && !own[i - 1]?.unsaid).length;
    if (said.length) cues.push(...(typeof script === 'string' ? divideWords(said, shape) : [cueOf(part, own)]));
  }
  return { cues: settleEnds(cues, end), found: words.length ? words.filter((w) => w.found).length / words.length : 0, missing };
}
