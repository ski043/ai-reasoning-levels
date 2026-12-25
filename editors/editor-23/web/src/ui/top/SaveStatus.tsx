import { CircleAlert, CloudCheck, CloudOff, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useEditor } from '../../state/store.ts';
import { Modal } from '../common/Modal.tsx';
import { openProjectById } from './ProjectsDialog.tsx';

const WHY = { offline: 'waiting for the server', conflict: 'changed somewhere else, open it to choose', error: 'the server refused the change' } as const;

/** changes of videos that were left before they could be saved */
function Elsewhere() {
  const list = useEditor((s) => s.unsavedElsewhere);
  if (!list.length) return null;
  const detail = list.map((v) => `“${v.name}”: ${WHY[v.why]}`).join('. ');
  return (
    <button className="save-status warn" onClick={() => void openProjectById(list[0].id)} data-tip={`${detail}. The changes are kept in this browser. Click to open.`}>
      <CloudOff size={14} /> <span>{list.length === 1 ? '1 other video not saved' : `${list.length} other videos not saved`}</span>
    </button>
  );
}

export function SaveStatus() {
  const status = useEditor((s) => s.saveStatus);
  const error = useEditor((s) => s.saveError);
  const asked = useEditor((s) => s.conflictAsked);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (status !== 'conflict') setDismissed(false);
  }, [status]);
  // saving by hand brings the question back
  useEffect(() => setDismissed(false), [asked]);

  const resolve = async (keep: 'mine' | 'theirs' | 'both') => {
    setBusy(true);
    try {
      await useEditor.getState().resolveConflict(keep);
    } catch (e) {
      useEditor.getState().toast(e instanceof Error ? e.message : 'Cannot reach the server.', 'error');
    }
    setBusy(false);
  };

  return (
    <>
      {status === 'conflict' ? (
        <button className="save-status bad" onClick={() => setDismissed(false)} data-tip="Your changes are not being saved until you choose a version. Click to choose.">
          <TriangleAlert size={14} /> <span>Save conflict</span>
        </button>
      ) : status === 'error' ? (
        <button className="save-status bad" onClick={() => void useEditor.getState().flush()} data-tip={`${error ?? 'The server refused the change.'} Click to try again.`}>
          <CircleAlert size={14} /> <span>Not saved</span>
        </button>
      ) : status === 'offline' ? (
        <button className="save-status warn" onClick={() => void useEditor.getState().flush()} data-tip="The server cannot be reached. Your changes are kept in this browser and saved when it is back.">
          <CloudOff size={14} /> <span>Offline</span>
        </button>
      ) : status === 'saved' ? (
        <span className="save-status" data-tip="All changes are saved">
          <CloudCheck size={14} /> <span>Saved</span>
        </span>
      ) : (
        <span className="save-status">
          <LoaderCircle size={14} className="spin" /> <span>Saving…</span>
        </span>
      )}
      <Elsewhere />
      {status === 'conflict' && !dismissed && (
        // It appears while the user is working: no button has the focus, so a Space meant for
        // playback or typing answers nothing.
        <Modal
          title="This project changed somewhere else"
          onClose={() => setDismissed(true)}
          width={500}
          dismissable={false}
          footer={
            <>
              <button className="btn large" disabled={busy} onClick={() => void resolve('theirs')}>
                Load theirs
              </button>
              <button className="btn large" disabled={busy} onClick={() => void resolve('mine')}>
                Keep mine
              </button>
              <button className="btn large primary" disabled={busy} onClick={() => void resolve('both')}>
                Keep both
              </button>
            </>
          }
        >
          <p>Another window or person saved it after you opened it.</p>
          <p className="dim">
            <b>Keep mine</b> saves what you see here over their version. <b>Load theirs</b> shows their version instead of yours. Either way the other one stays in the version history, and Undo brings it back.
          </p>
          <p className="dim">
            <b>Keep both</b> leaves theirs as it is and saves yours as a copy.
          </p>
        </Modal>
      )}
    </>
  );
}
