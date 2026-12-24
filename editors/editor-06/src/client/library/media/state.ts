// What the media panel knows beyond the files themselves: which are selected, which part of a file is wanted, and
// which one is shown large.
import { create } from 'zustand';
import { timeToFrame } from '@shared/timing';
import type { MediaItem } from '@shared/types';
import { usedMedia } from '../../edit/ops';
import { deleteMedia } from '../../state/media';
import { getMedia, getProject } from '../../state/store';
import { confirm, stored } from '../../ui';
import { templatesWith } from '../catalogue/templates';
import { frameCount, rateOf, startOf } from './frames';

export interface Part { in: number; out: number }

interface MediaState {
  selected: readonly string[];
  /** Where a selection with Shift starts. */
  anchor: string | null;
  parts: Readonly<Record<string, Part>>;
  preview: string | null;
  /** Where the file shown large begins; null: at its wanted part. */
  previewAt: number | null;
  renaming: string | null;
  /** Shown to somebody who asked for it; `turn` counts, so the same file can be shown again. */
  reveal: { id: string; turn: number } | null;
}
/** Marked parts are work, too: they are still there after a reload. The newest ones, so that this list ends somewhere. */
const keptParts = stored<Readonly<Record<string, Part>>>('library.parts', {});
const KEPT_PARTS = 400;
export const useMediaState = create<MediaState>()(() => ({ selected: [], anchor: null, parts: keptParts.get(), preview: null, previewAt: null, renaming: null, reveal: null }));
const set = useMediaState.setState, get = useMediaState.getState;
let writing: ReturnType<typeof setTimeout> | undefined;
useMediaState.subscribe((s, before) => {
  if (s.parts === before.parts) return;
  clearTimeout(writing);
  writing = setTimeout(() => keptParts.set(Object.fromEntries(Object.entries(s.parts).slice(-KEPT_PARTS))), 200);
});

export const selectMedia = (selected: readonly string[], anchor: string | null = selected.at(-1) ?? null): void => set({ selected, anchor });
export const openPreview = (id: string | null, at: number | null = null): void => set(id ? { preview: id, previewAt: at } : { preview: null });
export const startRename = (id: string | null): void => set({ renaming: id });
export const revealMedia = (id: string): void => set((s) => ({ reveal: { id, turn: (s.reveal?.turn ?? 0) + 1 }, selected: [id], anchor: id }));

/** A click on a file. `order`: the files as they are shown. */
export function clickMedia(id: string, order: readonly string[], keys: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): void {
  const { selected, anchor } = get();
  if (keys.shiftKey && anchor && order.includes(anchor)) {
    const [a, b] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y);
    set({ selected: order.slice(a, b + 1) });
  } else if (keys.metaKey || keys.ctrlKey) set({ selected: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id], anchor: id });
  else set({ selected: [id], anchor: id });
}

// ---------------------------------------------------------------- the wanted part of a file

/** The part of a file somebody wants: from the beginning of frame `first` to the end of frame `last`. */
export interface FramePart { first: number; last: number }
export const partOf = (id: string): Part | undefined => get().parts[id];
/** The whole file when nothing is marked. */
export function framesOf(m: MediaItem, part = partOf(m.id)): FramePart {
  const end = frameCount(m) - 1;
  return part ? { first: Math.min(end, timeToFrame(part.in, rateOf(m))), last: Math.min(end, Math.max(0, timeToFrame(part.out, rateOf(m)) - 1)) } : { first: 0, last: end };
}

/** Always whole frames, at least one. Null: the whole file. */
export function setPart(m: MediaItem, part: FramePart | null): void {
  const { [m.id]: _, ...parts }: Record<string, Part> = get().parts, end = frameCount(m) - 1;
  if (part) {
    const first = Math.min(end, Math.max(0, part.first)), last = Math.min(end, Math.max(first, part.last));
    if (first > 0 || last < end) parts[m.id] = { in: startOf(m, first), out: last === end ? m.duration ?? 0 : startOf(m, last + 1) };
  }
  set({ parts });
}
/** Makes a frame the first or the last one. When it passes the other end, that goes to the end of the file. */
export function markPart(m: MediaItem, side: 'in' | 'out', frame: number): void {
  const { first, last } = framesOf(m), end = frameCount(m) - 1;
  setPart(m, side === 'in' ? { first: frame, last: last >= frame ? last : end } : { first: first <= frame ? first : 0, last: frame });
}
/** What is marked in these files, for putting them on the timeline. */
export function partsOf(ids: readonly string[]): Record<string, Part> | undefined {
  const { parts } = get(), marked = ids.filter((id) => parts[id]);
  return marked.length ? Object.fromEntries(marked.map((id) => [id, parts[id]])) : undefined;
}

// ---------------------------------------------------------------- deleting

/** Asks first when the timeline would lose something. */
export async function askToDelete(ids: readonly string[]): Promise<void> {
  const p = getProject(), used = p ? usedMedia(p) : new Set<string>(), hit = ids.filter((id) => used.has(id)), kept = templatesWith(ids);
  if (hit.length || kept.length) {
    const one = ids.length === 1, name = getMedia(ids[0])?.name ?? 'this file';
    const yes = await confirm({
      title: one ? `Delete ${name}?` : `Delete ${ids.length} files?`,
      detail: [
        hit.length && (one ? 'It is used on the timeline. Its clips are removed too.' : `${hit.length === ids.length ? 'All' : hit.length} of them ${hit.length === 1 ? 'is' : 'are'} used on the timeline. Their clips are removed too.`),
        kept.length && `${one ? 'It is' : 'They are'} missing then in your ${kept.length === 1 ? `template ${kept[0]}` : `templates ${kept.slice(0, 3).join(', ')}${kept.length > 3 ? ' and more' : ''}`}.`,
        `You can undo this, and for 24 hours Storage brings the ${one ? 'file' : 'files'} back.`,
      ].filter(Boolean).join(' '),
      action: one ? 'Delete file' : 'Delete files', tone: 'danger',
    });
    if (!yes) return;
  }
  deleteMedia([...ids]);
  set((s) => ({ selected: s.selected.filter((id) => !ids.includes(id)), preview: ids.includes(s.preview ?? '') ? null : s.preview }));
}
