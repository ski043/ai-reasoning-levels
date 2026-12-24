// What is said on the timeline: the words of the files that are used there, through every cut, speed and direction.
import type { SpokenWord } from '@shared/speech';
import { itemLength, localOf } from '@shared/timing';
import type { AudioItem, Clip, Project } from '@shared/types';
import type * as ops from '../edit/ops';
import { heardOn, type Lookup } from '../library/captions/speech';
import type { Span } from './cut';

/** A word where it is heard, in seconds of the timeline. */
export interface HeardWord {
  text: string; start: number; end: number;
  /** Item that plays it, and the track that is on. */
  item: string; track: string;
  mediaId: string;
}

export type WordsOf = (mediaId: string) => readonly SpokenWord[] | undefined;

/** Lower case, without punctuation around it: to compare words. */
export const plain = (word: string): string => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/[’‘]/g, "'");
const isWord = (w: SpokenWord) => /[\p{L}\p{N}]/u.test(w.text);

/** The middle of a word decides whether it belongs to a clip. Ends can reach into the silence behind a word. */
const middle = (w: Span) => w.start + Math.min(w.end - w.start, 1) / 2;

function firstFrom(words: readonly Span[], t: number): number {
  let lo = 0, hi = words.length;
  while (lo < hi) { const at = (lo + hi) >> 1; if (middle(words[at]) < t) lo = at + 1; else hi = at; }
  return lo;
}

/** What one item plays of a list in seconds of its file, in the order it is heard. */
function played<T extends Span>(x: ops.Placed, list: readonly T[]): (T & Span)[] {
  const it = x.item as Clip | AudioItem, end = x.start + itemLength(it), out: T[] = [];
  const place = (source: number) => Math.min(end, Math.max(x.start, x.start + localOf(it, source)));
  for (let i = firstFrom(list, it.in); i < list.length && middle(list[i]) < it.out; i++) {
    const a = place(list[i].start), b = place(list[i].end);
    out.push({ ...list[i], start: Math.min(a, b), end: Math.max(a, b) });
  }
  return it.reverse ? out.reverse() : out;
}
const wordsIn = (x: ops.Placed, words: readonly SpokenWord[]): HeardWord[] =>
  played(x, words).filter(isWord).map(({ text, start, end }) => ({ text, start, end, item: x.id, track: x.track, mediaId: (x.item as Clip).mediaId }));

/** Somebody who pauses this long may be answered. */
const TURN = 0.4;
function turns(words: HeardWord[]): HeardWord[][] {
  const out: HeardWord[][] = [];
  words.forEach((w, i) => { if (i && w.start - words[i - 1].end < TURN) out.at(-1)!.push(w); else out.push([w]); });
  return out;
}

/** The same recording on two tracks is heard once. */
function withoutEchoes(list: HeardWord[][]): HeardWord[][] {
  const recent = new Map<string, HeardWord[]>();
  return list.filter((turn) => {
    const known = turn.filter((w) => recent.get(plain(w.text))?.some((o) => o.track !== w.track && Math.abs(o.start - w.start) < 0.3)).length;
    if (known > turn.length / 2) return false;
    for (const w of turn) { const key = plain(w.text), before = recent.get(key)?.slice(-3) ?? []; recent.set(key, [...before, w]); }
    return true;
  });
}

/** Everything that is said on these tracks, in order. Files without a transcript are left out. */
export function heardWords(p: Project, tracks: readonly string[], media: Lookup, wordsOf: WordsOf): HeardWord[] {
  const lists = tracks.map((track) => heardOn(p, track, media).flatMap((x) => wordsIn(x, wordsOf((x.item as Clip).mediaId) ?? []))).filter((l) => l.length);
  if (lists.length < 2) return lists[0] ?? [];
  return withoutEchoes(lists.flatMap(turns).sort((a, b) => a[0].start - b[0].start)).flat();
}

/** Sounds without a word between the words on these tracks. Where others speak meanwhile, they do not count. */
export function heardSounds(p: Project, tracks: readonly string[], media: Lookup, words: readonly HeardWord[], soundsOf: (mediaId: string) => readonly Span[] | undefined): Span[] {
  const sounds = tracks.flatMap((track) => heardOn(p, track, media).flatMap((x) => played(x, soundsOf((x.item as Clip).mediaId) ?? []))).sort((a, b) => a.start - b.start);
  return sounds.filter((s) => { const w = words[firstFrom(words, s.start) - 1], after = words[firstFrom(words, s.start)]; return !(w && w.end > s.start + 0.05) && !(after && after.start < s.end - 0.05); });
}

/** The files that are heard on these tracks. */
export const heardMedia = (p: Project, tracks: readonly string[], media: Lookup): string[] =>
  [...new Set(tracks.flatMap((track) => heardOn(p, track, media)).map((x) => (x.item as Clip).mediaId))];
