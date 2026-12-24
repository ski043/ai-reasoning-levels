import type { AudioItem, Clip, MediaItem, Project } from '../../../shared/model/types.ts';
import { heardOf, localTimeOf } from '../../../shared/timeline/clip.ts';
import { trackOf } from '../../../shared/timeline/compile.ts';
import { roundTime } from '../../../shared/timeline/time.ts';
import { entries, type Entry, type MediaOf } from './model.ts';

/** The video as a text: every spoken word with its place on the timeline. */

export interface SpokenWord {
  w: string;
  /** Seconds in the file. */
  s: number;
  e: number;
  /** How sure the computer is about it, from 0 to 1. */
  p: number;
}

export interface ScriptWord extends SpokenWord {
  /** The clip in which it is spoken. Here `s` and `e` are seconds on the timeline. */
  clip: string;
  /** Where it is in the file, so the same word can be found again after a cut. */
  at: number;
}

/** Everything on the timeline in which somebody may speak. */
export function voices(p: Project, media: MediaOf): Entry[] {
  return entries(p).filter((e) => {
    if (e.list !== 'clips' && e.list !== 'overlays' && e.list !== 'audio') return false;
    const item = e.item as Clip & AudioItem;
    const file: MediaItem | undefined = media(heardOf(item).mediaId);
    if (!file?.hasAudio || item.muted || item.disabled || item.reverse || item.volume <= 0) return false;
    return item.audio?.role !== 'music' && item.audio?.role !== 'effect' && !trackOf(p, e.row).muted;
  }).sort((a, b) => a.start - b.start);
}

/** The parts of the files that are used for speech, with neighbours put together. */
export function spokenRanges(p: Project, media: MediaOf): Map<string, [number, number][]> {
  const all = new Map<string, [number, number][]>();
  for (const e of voices(p, media)) {
    const { mediaId, in: from, out: to } = heardOf(e.item as Clip);
    all.set(mediaId, [...(all.get(mediaId) ?? []), [from, to]]);
  }
  for (const [id, list] of all) {
    const merged: [number, number][] = [];
    for (const [from, to] of list.sort((a, b) => a[0] - b[0])) {
      const last = merged[merged.length - 1];
      if (last && from <= last[1] + 15) last[1] = Math.max(last[1], to);
      else merged.push([from, to]);
    }
    all.set(id, merged);
  }
  return all;
}

export function scriptOf(p: Project, media: MediaOf, spoken: (mediaId: string) => readonly SpokenWord[] | undefined): ScriptWord[] {
  const words: ScriptWord[] = [];
  for (const e of voices(p, media)) {
    const item = heardOf(e.item as Clip);
    for (const w of spoken(item.mediaId) ?? []) {
      const middle = (w.s + w.e) / 2;
      if (middle < item.in || middle >= item.out) continue;
      const s = Math.max(e.start, e.start + localTimeOf(item, Math.max(item.in, w.s)));
      const t = Math.min(e.end, e.start + localTimeOf(item, Math.min(item.out, w.e)));
      words.push({ ...w, s: roundTime(s), e: roundTime(Math.max(s, t)), clip: e.id, at: w.s });
    }
  }
  return words.sort((a, b) => a.s - b.s);
}

/** Groups words to paragraphs: a new one begins after a long pause, or after a few sentences. */
export function paragraphs(words: readonly ScriptWord[]): { from: number; to: number }[] {
  const all: { from: number; to: number }[] = [];
  let from = 0;
  for (let i = 1; i <= words.length; i++) {
    const last = words[i - 1];
    const next = words[i];
    const ends = /[.!?…。！？]$/.test(last.w);
    if (!next || next.s - last.e > 1.6 || (ends && (next.s - last.e > 0.75 || i - from > 55))) { all.push({ from, to: i }); from = i; }
  }
  return words.length ? all : [];
}

/** The part of the video in which the words from `i` to `j` are spoken. One natural pause stays. */
export function partOf(words: readonly ScriptWord[], i: number, j: number): { from: number; to: number } {
  const [before, first, last, after] = [words[i - 1], words[i], words[j], words[j + 1]];
  const lead = before ? Math.max(0, first.s - before.e) : Infinity;
  const trail = after ? Math.max(0, after.s - last.e) : Infinity;
  const near = (gap: number) => Math.min(0.06, gap / 2);
  if (after && (trail <= lead || !before)) return { from: first.s - near(lead), to: after.s - near(trail) };
  return { from: before ? before.e + near(lead) : first.s - 0.06, to: last.e + near(trail) };
}

/** Pauses between words that are longer than `longest`. All but `keep` seconds of them can go. */
export function pauses(words: readonly ScriptWord[], longest: number, keep: number): { from: number; to: number; after: number }[] {
  const all: { from: number; to: number; after: number }[] = [];
  let end = words[0]?.e ?? 0;
  for (let i = 1; i < words.length; i++) {
    if (words[i].s - end > longest) all.push({ from: end + keep / 2, to: words[i].s - keep / 2, after: i - 1 });
    end = Math.max(end, words[i].e);
  }
  return all;
}

const FILLERS: Record<string, RegExp> = {
  en: /^(u+h*m+|u+h+|e+r+m*|h+m+|m+h*m+|a+h+m+)$/,
  de: /^(ä+h*m*|ö+h*m*|h+m+|e+h*m+|u+h*m+)$/,
  fr: /^(e+u+h+|h+e+u+|h+u+m+)$/,
  es: /^(e+h+m*|e+m+|m+)$/,
};
const OTHER = /^(u+h*m+|u+h+|e+h*m+|ä+h*m*|h+m+)$/;

/** Sounds like “um”, and words that were said twice by mistake. */
export function fillers(words: readonly ScriptWord[], language: string | null): number[] {
  const plain = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const known = FILLERS[language ?? ''] ?? OTHER;
  // These are often said twice on purpose.
  const wanted = /^(very|really|no|yes|yeah|ha|so|bye|that|had|sehr|ja|nein|die|das|der)$/;
  return words.flatMap((w, i) => {
    const word = plain(w.w);
    if (known.test(word)) return [i];
    const next = words[i + 1];
    return next && word.length > 0 && word === plain(next.w) && !/[.!?…]$/.test(w.w) && next.s - w.e < 0.8 && !wanted.test(word) && !/\d/.test(word) ? [i] : [];
  });
}

/** Puts neighbouring parts together, so a cut is never shorter than it has to be. */
export function joinParts(parts: readonly { from: number; to: number }[]): { from: number; to: number }[] {
  const all: { from: number; to: number }[] = [];
  for (const r of [...parts].sort((a, b) => a.from - b.from)) {
    const last = all[all.length - 1];
    if (last && r.from <= last.to + 0.04) last.to = Math.max(last.to, r.to);
    else all.push({ ...r });
  }
  return all;
}
