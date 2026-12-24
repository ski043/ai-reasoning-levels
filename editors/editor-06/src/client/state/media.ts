// Deleting and renaming files. Deleting is a step in the history: undo brings the files back, redo deletes them again.
// People can undo and redo faster than the server answers, so one worker brings the server in line with the history.
import type { MediaItem } from '@shared/types';
import { deleteMediaItems } from '../edit/ops';
import { api, ApiError, isTemporary, messageOf } from './api';
import { flushSave } from './save';
import { commit, getMedia, getProject, markDeletedMedia, notify, pushDeletedMedia, putMedia, undo, unmarkDeletedMedia, useEditor, type EditorState } from './store';
import { hideMedia, itemsOf, leaving, restoreMedia, showMedia } from './trash';

interface Fate { item: MediaItem; /** What the history says. */ wanted: 'deleted' | 'kept'; /** On the server; `leaving`: only hidden here so far. */ now: 'deleted' | 'kept' | 'leaving' }
const fates = new Map<string, Fate>();

/**
 * Deletes files, and with them everything on the timeline that uses them, as one step. A file that another project
 * uses cannot be deleted; then the step is taken back with a message.
 */
export function deleteMedia(ids: string[]): void {
  const items = itemsOf(ids);
  if (!items.length) return;
  const all = items.map((m) => m.id), label = items.length === 1 ? `Delete ${items[0].name}` : `Delete ${items.length} files`;
  for (const item of items) { fates.set(item.id, { item, wanted: 'deleted', now: 'leaving' }); leaving.add(item.id); }
  if (getProject()) {
    if (commit(label, (p, ctx) => deleteMediaItems(p, ctx, all))) markDeletedMedia(all); else pushDeletedMedia(label, all);
  }
  const at = useEditor.getState().historyIndex, step = useEditor.getState().history[at]?.at;
  hideMedia(all);
  notify({
    kind: 'info', key: 'deleted', text: items.length === 1 ? `Deleted ${items[0].name}` : `Deleted ${items.length} files`,
    action: { label: 'Undo', run: () => {
      const s = useEditor.getState();
      // After other changes only the files come back; their places on the timeline are a matter for the history.
      if (step !== undefined && s.historyIndex === at && s.history[at]?.at === step) undo(); else all.forEach(keep);
    } },
  });
  void work();
}

function keep(id: string): void {
  unmarkDeletedMedia(id);
  const fate = fates.get(id);
  if (fate) fate.wanted = 'kept';
  void work();
}

/** Undo and redo: a step before the present one holds, a later one does not. A step that is no longer known changes nothing. */
function follow(s: EditorState): void {
  if (!fates.size) return;
  let news = false;
  for (const [id, fate] of fates) {
    const at = s.history.findIndex((h) => h.deletedMedia?.includes(id));
    const wanted = at < 0 ? fate.wanted : at <= s.historyIndex ? 'deleted' : 'kept';
    if (wanted !== fate.wanted) { fate.wanted = wanted; news = true; }
  }
  if (news) void work();
}
useEditor.subscribe((s, before) => { if (s.history !== before.history || s.historyIndex !== before.historyIndex) follow(s); });

let working = false;
/** One file after the other, until the server has what the history says. Also called when the server is back. */
export async function work(): Promise<void> {
  if (working) return;
  working = true;
  try {
    for (;;) {
      const next = [...fates].find(([, f]) => f.wanted !== f.now);
      if (!next) return;
      const [id, fate] = next;
      if (fate.wanted === 'kept') {
        if (fate.now === 'leaving') showMedia(fate.item);
        else await restoreMedia(id);
        fate.now = 'kept';
      } else await remove(id, fate);
    }
  } catch (e) {
    // Only bringing back gets here. It is tried again when the server answers, and before the project is saved.
    if (!isTemporary(e)) notify({ kind: 'error', text: messageOf(e) });
  } finally { working = false; }
}

async function remove(id: string, fate: Fate): Promise<void> {
  if (fate.now === 'kept') { fate.now = 'leaving'; leaving.add(id); hideMedia([id]); }
  try {
    // The server keeps files that a project uses, so it must know first that this one does not any more.
    await flushSave();
    if (fate.wanted !== 'deleted') return;
    await api.deleteMedia(id).catch((e) => { if (!(e instanceof ApiError) || e.status !== 404) throw e; });
    fate.now = 'deleted';
    leaving.delete(id);
  } catch (e) {
    notify({ kind: 'error', text: `${fate.item.name} was not deleted. ${messageOf(e)}`, key: 'deleted' });
    const { history, historyIndex } = useEditor.getState();
    if (history[historyIndex]?.deletedMedia?.includes(id)) undo(); else keep(id);
  }
}

export async function renameMedia(id: string, name: string): Promise<void> {
  const before = getMedia(id), wanted = name.trim();
  if (!before || !wanted || wanted === before.name) return;
  const show = (shown: string) => { const now = getMedia(id); if (now) putMedia({ ...now, name: shown }); };
  show(wanted);
  try { show((await api.renameMedia(id, wanted)).name); } catch (e) {
    show(before.name);
    notify({ kind: 'error', text: `The file was not renamed. ${messageOf(e)}` });
  }
}
