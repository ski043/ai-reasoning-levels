// What can be done to files in the library: rename, delete, try again, use as watermark.
import { api } from '../../api.ts';
import * as ops from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import type { MediaItem, ProjectData } from '../../../../shared/types.ts';
import { confirmDialog } from '../common/Confirm.tsx';
import { cornerPosition, shapeOf } from '../common/watermark.ts';
import { plural } from '../format.ts';
import { stopAudition, useAudition } from './audition.ts';
import { addToLibrary, usedMediaIds } from './projectFiles.ts';

export const itemsUsing = (p: ProjectData, mediaId: string) =>
  [...p.clips, ...(p.overlays ?? []), ...p.audio].filter((c) => c.mediaId === mediaId).map((c) => c.id);

/** takes files off the open video, ready for them to be deleted */
function takeOffTimeline(ids: string[]): void {
  const { apply, magnetic } = useEditor.getState();
  apply('Remove media', (d) => {
    ops.deleteItems(d, ids.flatMap((id) => itemsUsing(d, id)), { magnetic });
    if (d.watermark && ids.includes(d.watermark.mediaId)) delete d.watermark;
    for (const c of [...d.clips, ...(d.overlays ?? []), ...d.audio]) if (c.soundFrom && ids.includes(c.soundFrom.mediaId)) delete c.soundFrom;
    ops.dropExtraSounds(d, ids);
  });
}

interface OtherVideo {
  name: string;
  used: Set<string>;
  /** imported into it, whether or not it is on the timeline */
  listed: Set<string>;
}

const named = (names: string[]) => [...new Set(names)].map((n) => `“${n}”`).join(', ');

/**
 * What deleting these files does to other videos, beside what the server refuses: they leave
 * the libraries they were imported into, and deleted videos that use them lose them.
 */
export function deleteWarnings(files: Pick<MediaItem, 'id'>[], others: Omit<OtherVideo, 'used'>[], deleted: Omit<OtherVideo, 'used'>[]): string[] {
  const one = files.length === 1;
  const reaching = (videos: Omit<OtherVideo, 'used'>[]) => videos.filter((v) => files.some((f) => v.listed.has(f.id))).map((v) => v.name);
  const out: string[] = [];
  const listed = reaching(others);
  if (listed.length) {
    out.push(`${one ? 'This file is' : 'Some of these files are'} also in the library of ${named(listed)}, not on its timeline yet. Deleting takes ${one ? 'it' : 'them'} away there too.`);
  }
  const trashed = reaching(deleted);
  if (trashed.length) {
    out.push(`Recently deleted ${trashed.length === 1 ? 'project' : 'projects'} ${named(trashed)} ${trashed.length === 1 ? 'has' : 'have'} ${one ? 'it' : 'some of them'}: restored, ${trashed.length === 1 ? 'it' : 'they'} would show ${one ? 'it' : 'them'} as missing.`);
  }
  return out;
}

const summary = (p: ProjectData & { name: string }): OtherVideo => {
  const used = usedMediaIds(p);
  return { name: p.name, used, listed: new Set([...(p.library ?? []), ...used]) };
};

/** delete one or more files for good; files another video needs are kept and named */
export async function deleteMediaItems(items: MediaItem[]): Promise<void> {
  if (!items.length) return;
  const toast = useEditor.getState().toast;
  try {
    const current = useEditor.getState().project;
    const [all, trash] = await Promise.all([api.listProjects(), api.listDeletedProjects()]);
    const others = all.filter((p) => p.id !== current?.id).map(summary);
    const usersOf = (id: string) => others.filter((p) => p.used.has(id)).map((p) => p.name);
    const kept = items.filter((m) => usersOf(m.id).length);
    const doomed = items.filter((m) => !usersOf(m.id).length);
    const elsewhere = [...new Set(kept.flatMap((m) => usersOf(m.id)))].map((n) => `“${n}”`).join(', ');
    if (!doomed.length) {
      await confirmDialog({
        title: kept.length === 1 ? 'This file is still in use' : 'These files are still in use',
        message:
          kept.length === 1
            ? `“${kept[0].name}” is used in ${elsewhere}. Remove it there before deleting it.`
            : `They are used in ${elsewhere}. Remove them there before deleting them.`,
        confirm: 'Got it',
        cancel: null,
      });
      return;
    }
    const mine = current ? usedMediaIds(current) : new Set<string>();
    const onTimeline = doomed.filter((m) => mine.has(m.id));
    const one = doomed.length === 1 && !kept.length ? doomed[0] : null;
    const warnings = deleteWarnings(doomed, others, trash.map(summary));
    const message = one
      ? onTimeline.length
        ? `“${one.name}” is used in this video. Deleting it also removes it from the video.`
        : 'The file is removed from your library for good.'
      : [
          `${plural(doomed.length, 'file')} will be removed from your library for good.`,
          onTimeline.length ? `${onTimeline.length === 1 ? 'One of them is' : `${onTimeline.length} of them are`} used in this video and will be removed from it.` : '',
          kept.length ? `${plural(kept.length, 'other file')} used in ${elsewhere} will be kept.` : '',
        ].filter(Boolean).join(' ');
    const ok = await confirmDialog({
      title: one ? (onTimeline.length ? 'This file is on your timeline' : `Delete “${one.name}”?`) : `Delete ${plural(doomed.length, 'file')}?`,
      message: [message, ...warnings].join(' '),
      confirm: onTimeline.length ? 'Remove and delete' : 'Delete',
      danger: true,
    });
    if (!ok) return;
    if (doomed.some((m) => m.id === useAudition.getState().id)) stopAudition();
    if (onTimeline.length) takeOffTimeline(onTimeline.map((m) => m.id));
    let deleted = 0;
    let failure = '';
    for (const m of doomed) {
      try {
        await useEditor.getState().removeMedia(m.id);
        deleted++;
      } catch (e) {
        failure = e instanceof Error ? e.message : 'A file could not be deleted.';
      }
    }
    if (failure) toast(failure, 'error');
    if (deleted) toast(one ? `Deleted “${one.name}”.` : `Deleted ${plural(deleted, 'file')}.`);
  } catch (e) {
    toast(e instanceof Error ? e.message : 'The file could not be deleted.', 'error');
  }
}

export async function renameMediaItem(id: string, name: string): Promise<void> {
  if (!name.trim()) return;
  try {
    useEditor.getState().addMediaItem(await api.renameMedia(id, name.trim()));
  } catch (e) {
    useEditor.getState().toast(e instanceof Error ? e.message : 'The file could not be renamed.', 'error');
  }
}

/** asks the server to prepare a file again after that failed */
export async function retryMedia(id: string): Promise<MediaItem | null> {
  try {
    const res = await fetch(`/api/media/${encodeURIComponent(id)}/retry`, { method: 'POST' });
    const body = await res.json();
    if (!res.ok) throw new Error(body?.error ?? 'The file could not be tried again.');
    useEditor.getState().addMediaItem(body as MediaItem);
    return body as MediaItem;
  } catch (e) {
    useEditor.getState().toast(e instanceof Error ? e.message : 'The file could not be tried again.', 'error');
    return null;
  }
}

// ---------------------------------------------------------------- watermark

export function setWatermark(item: MediaItem): void {
  const { project, apply, toast } = useEditor.getState();
  if (!project) return;
  const shape = shapeOf(item);
  // 12% of the width, less for a tall logo so that it stays small
  const height = (0.12 * project.width * shape) / project.height;
  const scale = height > 0.2 ? Math.round((0.12 * 0.2 * 1e4) / height) / 1e4 : 0.12;
  apply('Add watermark', (d) => {
    d.watermark = { mediaId: item.id, ...cornerPosition('top-right', scale, shape, d), scale, opacity: 0.85 };
  });
  addToLibrary(project.id, [item.id]);
  toast('Watermark added over the whole video.', 'success');
}

export function removeWatermark(): void {
  useEditor.getState().apply('Remove watermark', (d) => void delete d.watermark);
}
