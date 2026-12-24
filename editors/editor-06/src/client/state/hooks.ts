// Reading the store in components. Lists are made new only when something in them changed.
import { useMemo, useSyncExternalStore } from 'react';
import type { ExportJob, MediaItem, Project } from '@shared/types';
import { findItem, findItems, type Placed } from '../edit/ops';
import { player, type PlayerState } from '../engine/player';
import { mediaList, useEditor } from './store';

export const useProject = (): Project | null => useEditor((s) => s.project);

/** All files, oldest first. */
export function useMediaList(): MediaItem[] {
  const media = useEditor((s) => s.media), mediaOrder = useEditor((s) => s.mediaOrder);
  return useMemo(() => mediaList({ media, mediaOrder }), [media, mediaOrder]);
}
export function useSelectedItems(): Placed[] {
  const project = useProject(), ids = useEditor((s) => s.selection.ids);
  return useMemo(() => (project ? findItems(project, ids) : []), [project, ids]);
}
export function usePrimaryItem(): Placed | undefined {
  const project = useProject(), id = useEditor((s) => s.selection.primary);
  return useMemo(() => (project && id ? findItem(project, id) : undefined), [project, id]);
}
/** Exports of the open project, newest first. */
export function useExports(): ExportJob[] {
  const all = useEditor((s) => s.exports), id = useEditor((s) => s.project?.id);
  return useMemo(() => Object.values(all).filter((j) => j.projectId === id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)), [all, id]);
}

const onPlayer = (fn: () => void) => player.subscribe(fn);
/** Part of the player's state: `usePlayer((s) => s.playing)`. Pick plain values, or it is drawn again on every frame. */
export const usePlayer = <T extends string | number | boolean | null>(pick: (s: PlayerState) => T): T =>
  useSyncExternalStore(onPlayer, () => pick(player.state));
