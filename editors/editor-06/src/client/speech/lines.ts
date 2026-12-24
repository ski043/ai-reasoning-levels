// Flows the words into paragraphs and lines of one height, so that a list of hours only has to draw what can be seen.
import { plain, type HeardWord } from './heard';
import { pauseLength } from './words';
import type { Pause } from './cut';

export interface TextLine {
  /** First word, and the one after the last. */
  from: number; to: number;
  /** The first line of a paragraph stands under its time. */
  opens: boolean;
  /** Left edge of each word in pixels, for the arrow keys. */
  x: number[];
}
export type TextRow = { kind: 'time'; at: number } | ({ kind: 'line' } & TextLine);

const SENTENCE_END = /[.!?…。！？]["'”’»)\]]*$/;
/** A silence that always begins a new paragraph, one that does at the end of a sentence, and a good number of words for one. */
const LONG = 2.5, BREATH = 0.9, ENOUGH = 45, MOST = 110;

/** Where paragraphs begin. */
export function paragraphs(words: readonly HeardWord[]): number[] {
  const out: number[] = [];
  words.forEach((w, i) => {
    const before = words[i - 1];
    if (!before) { out.push(0); return; }
    const pause = w.start - before.end, length = i - out.at(-1)!, ended = SENTENCE_END.test(before.text);
    if (pause >= LONG || (ended && (pause >= BREATH || length >= ENOUGH)) || (length >= MOST && pause > 0.2)) out.push(i);
  });
  return out;
}

export interface TextMeasure { width: number; /** Pixels a text takes. */ text(s: string): number; /** Pixels around the length of a pause. */ mark: number }

export function layText(words: readonly HeardWord[], pauses: ReadonlyMap<number, Pause>, measure: TextMeasure): TextRow[] {
  const out: TextRow[] = [], starts = paragraphs(words), space = measure.text(' ');
  starts.forEach((from, n) => {
    const to = starts[n + 1] ?? words.length;
    out.push({ kind: 'time', at: from });
    let line: TextLine = { from, to: from, opens: true, x: [] }, x = 0;
    for (let i = from; i < to; i++) {
      const pause = pauses.get(i), mark = pause ? measure.text(pauseLength(pause.length)) + measure.mark : 0, width = measure.text(words[i].text);
      if (i > line.from && x + mark + width > measure.width) {
        out.push({ kind: 'line', ...line });
        line = { from: i, to: i, opens: false, x: [] };
        x = 0;
      }
      line.x.push(x + mark);
      x += mark + width + space;
      line.to = i + 1;
    }
    out.push({ kind: 'line', ...line });
  });
  return out;
}

/** Row that shows a word. */
export function rowOf(rows: readonly TextRow[], word: number): number {
  let lo = 0, hi = rows.length;
  const first = (r: TextRow) => (r.kind === 'time' ? r.at : r.from);
  while (lo < hi) { const m = (lo + hi) >> 1; if (first(rows[m]) <= word) lo = m + 1; else hi = m; }
  return Math.max(0, lo - 1);
}

/** The word nearest to `x` in a line. */
export function wordAt(line: TextLine, x: number): number {
  let best = 0;
  for (let i = 1; i < line.x.length && line.x[i] <= x; i++) best = i;
  return line.from + best;
}

/** The word above or below another one. */
export function wordBeside(rows: readonly TextRow[], word: number, by: 1 | -1): number {
  const at = rowOf(rows, word), here = rows[at];
  if (here?.kind !== 'line') return word;
  for (let i = at + by; i >= 0 && i < rows.length; i += by) { const row = rows[i]; if (row.kind === 'line') return wordAt(row, here.x[word - here.from] + 1); }
  return by < 0 ? here.from : here.to - 1;
}

/** The word that is said at a time: the last one that has begun. -1 before the first. */
export function wordNow(words: readonly HeardWord[], time: number): number {
  let lo = 0, hi = words.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (words[m].start <= time) lo = m + 1; else hi = m; }
  return lo - 1;
}

// ---------------------------------------------------------------- finding

type Text = readonly { text: string }[];
interface Searchable { /** All words with one space between them. */ all: string; /** Where each one begins in it. */ starts: number[] }

/** Commas, capitals and accents do not matter when somebody looks for words. */
const loosely = (word: string) => plain(word).normalize('NFD').replace(/\p{M}/gu, '');
/** Hours of speech are prepared once, not with every letter that is typed. */
const prepared = new WeakMap<Text, Searchable>();
function searchable(words: Text): Searchable {
  const known = prepared.get(words);
  if (known) return known;
  const starts: number[] = [], parts: string[] = [];
  let length = 0;
  for (const w of words) { const part = loosely(w.text); starts.push(length); parts.push(part); length += part.length + 1; }
  const made = { all: parts.join(' '), starts };
  prepared.set(words, made);
  return made;
}

/** Places where `query` is said, as first and last word. */
export function findText(words: Text, query: string): { from: number; to: number }[] {
  const wanted = query.split(/\s+/).map(loosely).filter(Boolean).join(' ');
  if (!wanted) return [];
  const { all, starts } = searchable(words), out: { from: number; to: number }[] = [];
  const wordOf = (at: number) => { let lo = 0, hi = starts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (starts[m] <= at) lo = m + 1; else hi = m; } return lo - 1; };
  for (let at = all.indexOf(wanted); at >= 0; at = all.indexOf(wanted, at + wanted.length)) out.push({ from: wordOf(at), to: wordOf(at + wanted.length - 1) });
  return out;
}

export const textOf = (words: readonly HeardWord[], from: number, to: number): string => {
  const breaks = new Set(paragraphs(words));
  return words.slice(from, to + 1).map((w, i) => (i ? (breaks.has(from + i) ? '\n\n' : ' ') : '') + w.text).join('');
};
