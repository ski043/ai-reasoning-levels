import { useState } from 'react';
import { stored } from '../../ui';
import { kept } from './kept';

export type Shelf = 'transition' | 'effect' | 'look' | 'title' | 'shape' | 'sfx' | 'emoji';
const RECENT = 6;

const favourites = (shelf: Shelf) => kept<string[]>(`library.favourites.${shelf}`, []);
const recent = (shelf: Shelf) => stored<string[]>(`library.recent.${shelf}`, []);

export const useFavourites = (shelf: Shelf): string[] => favourites(shelf).use();
/** As it was when the panel was opened: a new one at the top would push all tiles away under the pointer. */
export const useRecent = (shelf: Shelf): string[] => useState(recent(shelf).get)[0];
export const toggleFavourite = (shelf: Shelf, id: string): void => favourites(shelf).set((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
/** Puts something in front of the ones used last. */
export const noteUsed = (shelf: Shelf, id: string, keep = RECENT): void => recent(shelf).set((list) => [id, ...list.filter((x) => x !== id)].slice(0, keep));
