import type { ReactNode } from 'react';
import { search } from './search';
import type { ShelfSection } from './Shelves';

export interface Entry { id: string; name: string; category: string; words?: string }

interface Options<T extends Entry> {
  entries: readonly T[];
  query: string;
  tile(entry: T): ReactNode;
  starred?: readonly string[];
  recent?: readonly string[];
}

const pick = <T extends Entry>(entries: readonly T[], ids: readonly string[]) => ids.map((id) => entries.find((e) => e.id === id)).filter((e) => e !== undefined);

/** What a search found; without one the favourites, what was used last, and then everything by category. */
export function sectionsOf<T extends Entry>({ entries, query, tile, starred = [], recent = [] }: Options<T>): ShelfSection[] {
  if (query.trim()) {
    const found = search(entries, query, (e) => ({ name: e.name, words: `${e.category} ${e.words ?? ''}` }));
    return found.length ? [{ title: found.length === 1 ? '1 result' : `${found.length} results`, content: found.map(tile) }] : [];
  }
  const categories = [...new Set(entries.map((e) => e.category))];
  return [
    { title: 'Favourites', content: pick(entries, starred).map(tile) },
    { title: 'Used last', content: pick(entries, recent).map(tile) },
    ...categories.map((title) => ({ title, content: entries.filter((e) => e.category === title).map(tile) })),
  ];
}
