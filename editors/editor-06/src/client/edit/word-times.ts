// Keeps Title.wordTimes right while captions are cut, joined, stretched and rewritten.
import { wordsOf } from '@shared/words';
import type { Title } from '@shared/types';

const tidy = (t: number) => Math.round(t * 1e4) / 1e4;

/** When each word is said, if that is known and still fits the text. */
export const timesOf = (t: Pick<Title, 'text' | 'wordTimes'>): number[] | null =>
  (t.wordTimes?.length && t.wordTimes.length === wordsOf(t.text).length ? t.wordTimes : null);

/** The title with other word times; `null` takes them away. */
export function withTimes<T extends Partial<Title>>(t: T, times: readonly number[] | null | undefined): T {
  const { wordTimes, ...rest } = t;
  if (times?.length) return { ...rest, wordTimes: times.map(tidy) } as T;
  return wordTimes ? (rest as T) : t;
}

/** The start of the title has moved by `by` seconds; the voice has not. */
export const shiftTimes = (times: readonly number[] | undefined, by: number): number[] | undefined => times?.map((t) => t - by);

/**
 * Word times for a changed text. Words that stay keep theirs; new ones share the time between their neighbours.
 * `null` when nothing of the old text is left to hold on to.
 */
export function retimed(before: Pick<Title, 'text' | 'wordTimes'>, text: string, length: number): number[] | null {
  const times = timesOf(before);
  if (!times) return null;
  const old = wordsOf(before.text), now = wordsOf(text);
  if (now.length === old.length) return times;
  let head = 0, tail = 0;
  while (head < old.length && head < now.length && old[head] === now[head]) head++;
  while (tail < old.length - head && tail < now.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  if (!head && !tail) return null;
  const added = now.length - head - tail, removed = old.length - head - tail;
  // Where the first changed word began. Words that are only put in between start after the one before them.
  const to = tail ? times[old.length - tail] : Math.max(length, times[old.length - 1]);
  const from = removed || !head ? times[head] ?? to : times[head - 1];
  const step = (to - from) / (added + (removed || !head ? 0 : 1)), skip = removed || !head ? 0 : 1;
  const between = Array.from({ length: added }, (_, i) => from + step * (i + skip));
  return [...times.slice(0, head), ...between, ...times.slice(old.length - tail)];
}

/** About how long a word takes to say. */
export const spokenLength = (word: string) => 0.1 + 0.05 * word.length;

/** Which words of a title of `length` seconds are still heard after a cut. `keep`: whether a moment stays. */
export function heardWords(t: Pick<Title, 'text' | 'wordTimes'>, length: number, keep: (time: number) => boolean): boolean[] | null {
  const times = timesOf(t);
  if (!times) return null;
  const words = wordsOf(t.text);
  // Recognised starts are a little off, so the middle of a word decides.
  return times.map((start, i) => keep(start + Math.min(spokenLength(words[i]), Math.max(0, (times[i + 1] ?? length) - start)) / 2));
}

/** The text with only some of its words. Line breaks between the ones that stay are kept. */
export function onlyWords(text: string, stay: readonly boolean[]): string {
  let i = -1;
  return text.split('\n').map((line) => wordsOf(line).filter(() => stay[++i])).filter((l) => l.length)
    .map((l) => l.join(spaced(text) ? ' ' : '')).join('\n');
}
const spaced = (text: string) => wordsOf(text).length === text.trim().split(/\s+/).length;
