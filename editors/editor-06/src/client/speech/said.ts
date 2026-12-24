// Finds the places in the files where some words are said.
import type { MediaItem } from '@shared/types';
import type { SpokenWord } from '@shared/speech';
import { findText } from './lines';

export interface Said {
  media: MediaItem;
  words: readonly SpokenWord[];
  /** First and last word that fit. */
  from: number; to: number;
}

/** With one letter nearly everything fits. */
const ENOUGH = 2;

/** In the order of the files, and in each one from its beginning. */
export function whereSaid(files: readonly MediaItem[], query: string, words: Readonly<Record<string, readonly SpokenWord[]>>): Said[] {
  if (query.trim().length < ENOUGH) return [];
  return files.flatMap((media) => { const all = words[media.id]; return all ? findText(all, query).map((hit) => ({ media, words: all, ...hit })) : []; });
}

/** What is said around the place: a few words before, so that the found ones stay in sight in a narrow panel. */
const BEFORE = 3, AFTER = 14;
export function around({ words, from, to }: Said): { before: string; found: string; after: string } {
  const text = (a: number, b: number) => words.slice(Math.max(0, a), b).map((w) => w.text).join(' ');
  return { before: text(from - BEFORE, from), found: text(from, to + 1), after: text(to + 1, to + 1 + AFTER) };
}
