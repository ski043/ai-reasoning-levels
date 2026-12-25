// Recordings that are not on a timeline yet, with what can be done about them: also those
// that were still running when the page was closed or crashed, and those made for another
// video than the open one.
import { Check, Download, FolderOpen, Plus, RotateCw, Trash2, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api.ts';
import { useEditor } from '../../state/store.ts';
import { confirmDialog } from '../common/Confirm.tsx';
import { fileSize } from '../format.ts';
import { discardTake, downloadTake, restoreTakes, saveTake, useTakes } from './takes.ts';
import type { Take } from './takes.ts';

const kind = (t: Take) => (t.files[0].role === 'voice' ? 'voice-over' : 'recording');

/** the names of the videos these takes belong to; null for one that no longer exists */
function useVideoNames(takes: Take[], open: string | undefined): Record<string, string | null> {
  const [names, setNames] = useState<Record<string, string | null>>({});
  const wanted = [...new Set(takes.map((t) => t.projectId).filter((id) => id !== open))].sort().join(' ');
  useEffect(() => {
    if (!wanted) return;
    void api.listProjects().then(
      (list) => setNames(Object.fromEntries(wanted.split(' ').map((id) => [id, list.find((p) => p.id === id)?.name ?? null]))),
      () => {},
    );
  }, [wanted]);
  return names;
}

async function openAndAdd(t: Take): Promise<void> {
  await useEditor.getState().openProject(t.projectId);
  if (useEditor.getState().project?.id === t.projectId) await saveTake(t.id);
}

export function PendingTakes() {
  const takes = useTakes((s) => s.takes);
  const open = useEditor((s) => s.project?.id);
  useEffect(() => void restoreTakes(), []);
  // one that is being uploaded needs nothing from anybody
  const waiting = takes.filter((t) => t.error !== null || t.elsewhere);
  const names = useVideoNames(waiting, open);
  if (!waiting.length) return null;

  const discard = async (id: string) => {
    const ok = await confirmDialog({ title: 'Delete this recording?', message: 'It exists only in this browser and cannot be brought back.', confirm: 'Delete', danger: true });
    if (ok) discardTake(id);
  };

  return (
    <div className="takes" role="alert">
      {waiting.map((t) => {
        const other = t.projectId !== open;
        const name = names[t.projectId];
        const video = name ? `“${name}”` : name === null ? 'a video that was deleted' : 'another video';
        return (
          <div key={t.id} className={`take${t.elsewhere ? ' ready' : ''}`}>
            {t.elsewhere ? <Check size={16} /> : <TriangleAlert size={16} />}
            <span>
              <strong>
                {t.elsewhere ? `Your ${kind(t)} is in your media` : t.unfinished ? `An unfinished ${kind(t)}` : `Your ${kind(t)} is not saved yet.`}
              </strong>
              <small title={other ? video : undefined}>
                {[
                  other ? `For ${video}` : '',
                  t.unfinished
                    ? `${t.files[0].file.name.replace(/\.\w+$/, '')} · ${fileSize(t.files.reduce((n, f) => n + f.file.size, 0))} · interrupted`
                    : (t.error ?? ''),
                ].filter(Boolean).join(' · ')}
              </small>
            </span>
            {other ? (
              <>
                {name !== null && (
                  <button className="btn primary" onClick={() => void openAndAdd(t)}>
                    <FolderOpen size={13} /> Open it and add
                  </button>
                )}
                <button className="btn" onClick={() => void saveTake(t.id, open)}>
                  <Plus size={13} /> Add to this video
                </button>
              </>
            ) : (
              <button className="btn primary" onClick={() => void saveTake(t.id)}>
                {t.unfinished || t.elsewhere ? <Plus size={13} /> : <RotateCw size={13} />} {t.unfinished || t.elsewhere ? 'Add to video' : 'Try again'}
              </button>
            )}
            {t.elsewhere ? (
              <button className="btn ghost icon" onClick={() => discardTake(t.id)} aria-label="Leave it in the media only" data-tip="Leave it in your media only">
                <X size={14} />
              </button>
            ) : (
              <>
                <button className="btn" onClick={() => downloadTake(t.id)} aria-label="Download" data-tip="Download the recording">
                  <Download size={13} /> {other ? null : 'Download'}
                </button>
                <button className="btn ghost icon" onClick={() => void discard(t.id)} aria-label="Delete the recording" data-tip="Delete the recording">
                  <Trash2 size={14} />
                </button>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
