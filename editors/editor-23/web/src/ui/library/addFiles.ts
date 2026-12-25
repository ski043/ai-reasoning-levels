// Putting files from the library on the timeline: one, several in order, or a whole drag.
import * as ops from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import type { MediaItem, Project } from '../../../../shared/types.ts';
import { addMediaToTimeline, usable } from '../edit.ts';
import { plural } from '../format.ts';
import { startDrag } from './drag.ts';
import { addOrder, inOrder } from './order.ts';
import { addToLibrary, videoMediaIds } from './projectFiles.ts';

type AddOptions = { track?: 'main' | 'overlay' | 'audio'; time?: number; adjust?(d: Project, added: string): void };

/** long enough to be placed: a picture, or a video or sound whose length is known */
export const placeable = (m: MediaItem | undefined): m is MediaItem => !!m && usable(m);

export function addFile(id: string, o: AddOptions = {}): string | null {
  const project = useEditor.getState().project;
  const added = project ? addMediaToTimeline(id, o) : null;
  if (project && added) addToLibrary(project.id, [id]);
  return added;
}

type Past = ReturnType<typeof useEditor.getState>['past'];

/** folds the undo steps made since `before` (the newest step at that time) into one */
function asOneStep(label: string, before: Past[number] | undefined): void {
  const { past } = useEditor.getState();
  const from = before ? past.indexOf(before) + 1 : 0;
  if (before && !from) return;
  if (past.length > from + 1) useEditor.setState({ past: [...past.slice(0, from), { label, data: past[from].data }] });
}

/** where the item just made ends, so that the next one can follow it */
function endOf(id: string): number | null {
  const found = ops.findItem(useEditor.getState().project!, id);
  return found ? ops.itemEnd(found) : null;
}

/**
 * Add several files, in name or recording order: pictures and videos one after another at
 * the end of the video, sounds one after another from the playhead. One undo step.
 */
export function addFiles(ids: string[], order = addOrder()): number {
  const s = useEditor.getState();
  if (!s.project) return 0;
  const items = soundsLast(inOrder(ids.map((id) => s.media[id]).filter(placeable), order));
  if (!items.length) {
    s.toast('These files are still being processed. Try again in a moment.');
    return 0;
  }
  const before = s.past.at(-1);
  const made: string[] = [];
  let soundAt = s.playhead;
  for (const m of items) {
    const id = addFile(m.id, m.type === 'audio' ? { time: soundAt } : {});
    if (!id) continue;
    made.push(id);
    if (m.type === 'audio') soundAt = endOf(id) ?? soundAt;
  }
  asOneStep(`Add ${plural(made.length, 'file')}`, before);
  if (made.length) useEditor.getState().select(made);
  if (made.length > 1) s.toast(`Added ${plural(made.length, 'file')} in ${order === 'name' ? 'name' : 'recording'} order.`, 'success');
  return made.length;
}

/** music is fitted to the picture as it arrives, so the pictures have to be there first */
const soundsLast = (items: MediaItem[]) => [...items.filter((m) => m.type !== 'audio'), ...items.filter((m) => m.type === 'audio')];

/** what "Add all in order" takes: the video's pictures and videos, or its sounds if that is all there is */
export function footageToAdd(p: Project, media: Record<string, MediaItem>): MediaItem[] {
  const mine = videoMediaIds(p);
  const all = [...mine].map((id) => media[id]).filter(placeable);
  // a logo (a picture with see-through parts) does not belong in the row of footage
  const footage = all.some((m) => m.type === 'video');
  const seen = all.filter((m) => m.type !== 'audio' && m.id !== p.watermark?.mediaId && !(footage && m.type === 'image' && m.hasAlpha));
  return seen.length ? seen : all.filter((m) => !(m.origin === 'generated'));
}

export function addAllInOrder(): void {
  const { project, media } = useEditor.getState();
  if (project) addFiles(footageToAdd(project, media).map((m) => m.id));
}

// ---------------------------------------------------------------- dragging several

let dragged: { ids: string[]; had: Set<string>; before: Past[number] | undefined } | null = null;

/** a small label under the pointer that says how many files are on their way */
function countImage(e: React.DragEvent, count: number): void {
  const tag = document.createElement('div');
  tag.className = 'drag-count';
  tag.textContent = plural(count, 'file');
  document.body.append(tag);
  e.dataTransfer.setDragImage(tag, 14, 14);
  setTimeout(() => tag.remove(), 0);
}

export function startMediaDrag(e: React.DragEvent, ids: string[]): void {
  const s = useEditor.getState();
  const order = soundsLast(inOrder(ids.map((id) => s.media[id]).filter(placeable), addOrder())).map((m) => m.id);
  const list = order.length ? order : ids.slice(0, 1);
  startDrag(e, { kind: 'media', id: list[0], ids: list.length > 1 ? list : undefined });
  if (list.length < 2 || !s.project) {
    dragged = null;
    return;
  }
  countImage(e, list.length);
  dragged = { ids: list, had: new Set(ops.allItems(s.project).map((f) => f.item.id)), before: s.past.at(-1) };
}

/** after the timeline took the first file of a drag, the others follow it on the same track */
export function endMediaDrag(e: React.DragEvent): void {
  const drag = dragged;
  dragged = null;
  const s = useEditor.getState();
  if (!drag || !s.project || e.dataTransfer.dropEffect === 'none') return;
  const made = ops.allItems(s.project).filter((f) => !drag.had.has(f.item.id) && 'mediaId' in f.item);
  const first = made.find((f) => (f.item as { mediaId: string }).mediaId === drag.ids[0]);
  if (!first) return;
  const have = new Set(made.map((f) => (f.item as { mediaId: string }).mediaId));
  const rest = drag.ids.filter((id) => !have.has(id));
  const ids = [first.item.id];
  // each kind of file queues up behind the last one of its own track
  let pictureAt = first.kind === 'audio' ? undefined : ops.itemEnd(first);
  let soundAt = first.kind === 'audio' ? ops.itemEnd(first) : first.item.start;
  for (const mediaId of rest) {
    const sound = useEditor.getState().media[mediaId]?.type === 'audio';
    const track = first.kind === 'overlay' ? 'overlay' : first.kind === 'audio' ? 'audio' : 'main';
    const id = addFile(mediaId, sound ? { time: soundAt } : { track: track === 'audio' ? 'main' : track, time: pictureAt });
    if (!id) continue;
    ids.push(id);
    const end = endOf(id);
    if (end === null) continue;
    if (sound) soundAt = end;
    else pictureAt = end;
  }
  addToLibrary(s.project.id, drag.ids);
  asOneStep(`Add ${plural(ids.length, 'file')}`, drag.before);
  useEditor.getState().select(ids);
}
