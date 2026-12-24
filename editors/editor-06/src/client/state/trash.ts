// Files that were deleted here and may come back: the server keeps them for a day.
import type { MediaItem, Project } from '@shared/types';
import { dropMissing, usedMedia } from '../edit/ops';
import { api, ApiError } from './api';
import { addMediaItem, commit, dropMedia, getMedia, mediaList, notify, useEditor } from './store';

/** What was listed after each file, to put it back into its old place. */
const followers = new Map<string, string[]>();
const returning = new Map<string, Promise<MediaItem | null>>();
/** The server no longer has these. */
const gone = new Set<string>();

/** Out of the list, but the server has not deleted them yet: news about them must not bring them back. */
export const leaving = new Set<string>();

/** Takes files out of the list and remembers where they were. */
export function hideMedia(ids: string[]): void {
  const order = useEditor.getState().mediaOrder;
  for (const id of ids) if (order.includes(id)) followers.set(id, order.slice(order.indexOf(id) + 1));
  dropMedia(ids);
}

/** Puts a file back into the list, at its old place if that is known. */
export function showMedia(item: MediaItem): void {
  const { media } = useEditor.getState();
  addMediaItem(item, followers.get(item.id)?.find((id) => media[id]) ?? (followers.has(item.id) ? null : undefined));
  followers.delete(item.id);
  leaving.delete(item.id);
}

/** Brings a deleted file back. null: the server does not have it any more; the caller says so. */
export function bringBack(id: string): Promise<MediaItem | null> {
  let run = returning.get(id);
  if (!run) {
    run = api.restoreMedia(id).then((item) => { showMedia(item); return item; }, (e) => {
      if (!(e instanceof ApiError) || e.status !== 404) throw e;
      gone.add(id);
      return null;
    }).finally(() => returning.delete(id));
    returning.set(id, run);
  }
  return run;
}
/** The same, with a message when it is not possible, and a way out: the server saves no project with files it does not have. */
export async function restoreMedia(id: string): Promise<MediaItem | null> {
  const item = await bringBack(id);
  if (!item) notify({
    kind: 'error', key: 'gone', text: 'A file of this project was deleted for good. The project cannot be saved until what uses it is removed.',
    action: { label: 'Remove it', run: () => { commit('Remove what is missing', (p) => dropMissing(p, (x) => !gone.has(x) || !!getMedia(x))); } },
  });
  return item;
}

/** Files the project needs and the list does not have. */
export function missingMedia(project: Project): string[] {
  const { media, mediaLoaded } = useEditor.getState();
  return mediaLoaded ? [...usedMedia(project)].filter((id) => !media[id] && !gone.has(id)) : [];
}

export const itemsOf = (ids: string[]): MediaItem[] => mediaList().filter((m) => ids.includes(m.id));
