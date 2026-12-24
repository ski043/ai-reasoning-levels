// From tokens to words, and from what the decoder looked at to when each of them is said.
import type { Tokens } from './tokens';
import { PLACES } from './whisper';

/** Tokens first..end-1 make this word. */
export interface WordTokens { text: string; first: number; end: number }

/** Languages that are written without spaces between words. */
const UNSPACED = new Set(['zh', 'ja', 'th', 'lo', 'my', 'km', 'bo']);
const OPENING = /^["'“‘„‚«¿¡([{「『（《]+$/u;
const DASH = /^\p{Pd}+$/u;
const WORDY = /[\p{L}\p{N}]/u;

/** Words with their punctuation and without any spaces. Where people write no spaces, a dictionary separates them. */
export function wordsOf(tokens: number[], language: string, source: Pick<Tokens, 'bytes'>): WordTokens[] {
  const bytes = tokens.map((t) => source.bytes(t));
  const text = Buffer.concat(bytes).toString('utf8').replace(/\uFFFD+$/, '');
  const pieces = UNSPACED.has(language)
    ? [...new Intl.Segmenter(language, { granularity: 'word' }).segment(text)].map((s) => s.segment)
    : text.match(/\s*\S+/g) ?? [];
  // Where each token ends, in bytes.
  let sum = 0;
  const ends = bytes.map((b) => (sum += b.length));
  const tokenAt = (byte: number) => ends.findIndex((end) => end > byte);

  const out: WordTokens[] = [];
  let at = 0;
  let opening = null as { text: string; first: number } | null;
  for (const piece of pieces) {
    const word = piece.trim(), start = at + Buffer.byteLength(piece) - Buffer.byteLength(piece.trimStart());
    at += Buffer.byteLength(piece);
    if (!word) continue;
    const first = tokenAt(start), end = tokenAt(at - 1) + 1, last = out.at(-1);
    if (WORDY.test(word)) { out.push({ text: (opening?.text ?? '') + word, first: opening?.first ?? first, end }); opening = null; }
    // A quotation mark that opens belongs to the word after it, everything else to the one before. A dash between two words has no time of its own.
    else if (OPENING.test(word)) opening = { text: (opening?.text ?? '') + word, first: opening?.first ?? first };
    else if (last) { if (!DASH.test(word)) last.text += word; last.end = end; }
  }
  return out;
}

/** The way through all tokens and all places of the sound along which the decoder looked most. Returns the place at which each row begins. */
export function placesOf(rows: Float32Array[]): number[] {
  const columns = rows[0].length;
  const from = rows.map(() => new Uint8Array(columns));
  let above = new Float64Array(columns).fill(Infinity);
  rows.forEach((row, r) => {
    const cost = new Float64Array(columns);
    for (let c = 0; c < columns; c++) {
      const both = c ? above[c - 1] : r ? Infinity : 0, up = above[c], left = c ? cost[c - 1] : Infinity;
      const best = both <= up && both <= left ? BOTH : up <= left ? UP : LEFT;
      from[r][c] = best;
      cost[c] = (best === BOTH ? both : best === UP ? up : left) - row[c];
    }
    above = cost;
  });
  const starts = new Array<number>(rows.length).fill(0);
  for (let r = rows.length - 1, c = columns - 1; r >= 0 && c >= 0;) {
    starts[r] = c;
    const step = from[r][c];
    if (step !== LEFT) r--;
    if (step !== UP) c--;
  }
  return starts;
}
const BOTH = 0, UP = 1, LEFT = 2;

export interface TimedWord { text: string; start: number; end: number }

/** The decoder turns to a word a little before it begins, on both models and in every language that was measured, with words at known times. */
const EARLY = 0.15;

/** `rows` has one more row than there are tokens. Seconds from the start of the window. */
export function timeWords(words: WordTokens[], rows: Float32Array[]): TimedWord[] {
  const starts = placesOf(rows).map((place) => (place ? place / PLACES + EARLY : 0));
  return words.map(({ text, first, end }) => ({ text, start: starts[first], end: starts[end] }));
}
