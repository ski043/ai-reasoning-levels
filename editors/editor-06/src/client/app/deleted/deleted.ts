// What was deleted in the last 24 hours and can still come back.
import { useEffect, useState } from 'react';
import type { DeletedThings } from '@shared/types';
import { api, messageOf } from '../../state/api';
import { onProjectNews } from '../../state/events';
import { notify, unmarkDeletedMedia, useEditor } from '../../state/store';
import { bringBack } from '../../state/trash';
import { go } from '../route';
import { missingText } from '../versions/gone';

export interface Deleted { kind: 'project' | 'video' | 'audio' | 'image'; id: string; name: string; deletedAt: string; /** Bytes; projects take next to nothing. */ size?: number }

/** The last one first. */
export const listOf = ({ projects, media }: DeletedThings): Deleted[] => [
  ...projects.map((p): Deleted => ({ kind: 'project', id: p.id, name: p.name || 'Untitled', deletedAt: p.deletedAt })),
  ...media.map(({ type, ...m }): Deleted => ({ kind: type, ...m })),
].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));

/** Always up to date, whoever deletes something or brings it back. `turn`: another one loads the list again. */
export function useDeleted(turn = 0): Deleted[] {
  const [list, setList] = useState<Deleted[]>([]), files = useEditor((s) => s.mediaOrder.length);
  useEffect(() => {
    let wanted = true, timer: ReturnType<typeof setTimeout> | undefined;
    // Without the list nothing is wrong: whoever shows it says so when the server is away.
    const load = () => { api.deleted().then((all) => { if (wanted) setList(listOf(all)); }, () => {}); };
    load();
    const stop = onProjectNews(() => { clearTimeout(timer); timer = setTimeout(load, 120); });
    return () => { wanted = false; clearTimeout(timer); stop(); };
  }, [files, turn]);
  return list;
}

/** Returns whether it is back. */
export async function bringItBack(x: Deleted): Promise<boolean> {
  let missing = '';
  try {
    if (x.kind === 'project') { const { leftOut } = await api.restoreProject(x.id); if (leftOut) missing = `. ${missingText(leftOut)}`; }
    else if (await bringBack(x.id)) unmarkDeletedMedia(x.id); // Redo does not delete it a second time.
    else throw new Error('Its file is gone for good.');
  } catch (e) {
    notify({ kind: 'error', text: `${x.name} could not be brought back. ${messageOf(e)}` });
    return false;
  }
  notify({ kind: 'info', text: `${x.name} is back${missing}`, ...(x.kind === 'project' ? { action: { label: 'Open', run: () => { void go({ view: 'project', id: x.id }); } } } : {}) });
  return true;
}
