// Earlier states of the open video: when each was saved, and a way back to it.
import { Copy, Film, History, RotateCcw, RotateCw, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../api.ts';
import type { ProjectVersion } from '../../api.ts';
import { unpark } from '../../state/journal.ts';
import { projectData, sendable, useEditor } from '../../state/store.ts';
import { Modal } from '../common/Modal.tsx';
import { clock, plural } from '../format.ts';
import { openProjectById } from './ProjectsDialog.tsx';
import { when } from './when.ts';

const REASONS: Record<ProjectVersion['reason'], string> = {
  auto: 'Saved automatically',
  'before-removal': 'Before a large part was removed',
  'other-window': 'Before it was saved over from another window',
  'before-restore': 'Before an earlier version was restored',
  'set-aside': 'Your changes, set aside after a save conflict',
  recovered: 'Unsaved work from a closed window',
  named: 'Saved by you',
};

const say = (e: unknown) => useEditor.getState().toast(e instanceof Error ? e.message : 'Cannot reach the server.', 'error');
const close = () => useEditor.getState().set({ historyOpen: false });

function facts({ summary: s }: ProjectVersion): string {
  return [
    clock(s.duration),
    plural(s.clips, 'clip'),
    s.sounds ? plural(s.sounds, 'sound') : '',
    s.titles ? plural(s.titles, 'title') : '',
    s.captions ? plural(s.captions, 'caption') : '',
    `${s.width}×${s.height}`,
  ].filter(Boolean).join(' · ');
}

async function restore(projectId: string, v: ProjectVersion): Promise<void> {
  const { project } = await api.getVersion(projectId, v.id);
  await useEditor.getState().flush(true);
  // what is there now stays findable, also after Undo is gone (sent along: it may not be saved)
  const current = useEditor.getState().project;
  if (current?.id !== projectId) return;
  await api.keepVersion(projectId, { project: projectData(current), reason: 'before-restore' });
  useEditor.getState().restoreData('Restore an earlier version', projectData(unpark(project)));
  close();
  useEditor.getState().toast(`Restored the version from ${when(v.savedAt)}. Undo takes you back.`, 'success');
}

/** a new video from the old state; the open one stays as it is */
async function copy(projectId: string, v: ProjectVersion): Promise<void> {
  const { project } = await api.getVersion(projectId, v.id);
  const data = await sendable(projectData(unpark(project)));
  const created = await api.createProject({ ...data, name: `${data.name} (from ${when(v.savedAt)})` });
  close();
  await openProjectById(created.id);
  useEditor.getState().toast(`Opened “${created.name}”.`, 'success');
}

export function VersionHistory() {
  const id = useEditor((s) => s.project!.id);
  const media = useEditor((s) => s.media);
  const [versions, setVersions] = useState<ProjectVersion[] | null>(null);
  const [problem, setProblem] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      await useEditor.getState().flush(true);
      setVersions(await api.listVersions(id));
      setProblem('');
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Cannot reach the server.');
    }
  };
  useEffect(() => void load(), [id]);

  const run = async (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await job();
    } catch (e) {
      say(e);
    }
    setBusy(false);
  };

  const keep = () =>
    run(async () => {
      await useEditor.getState().flush(true);
      if (useEditor.getState().saveStatus !== 'saved') throw new Error('Your latest changes are not saved yet, so this version was not kept.');
      await api.keepVersion(id, { reason: 'named', label: name.trim() || undefined });
      setName('');
      await load();
      useEditor.getState().toast('This version is kept.', 'success');
    });

  return (
    <Modal title="Version history" onClose={close} width={640} className="history">
      <form
        className="history-keep"
        onSubmit={(e) => {
          e.preventDefault();
          void keep();
        }}
      >
        <input className="input" aria-label="Name for this version" placeholder="Name for this version, for example “Before the new intro”" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn" disabled={busy}>
          Keep this version
        </button>
      </form>
      <p className="hint">Earlier states are kept while you work, also after a restart. Restoring one can be undone.</p>
      {problem ? (
        <div className="load-problem" role="alert">
          <TriangleAlert size={18} />
          <p>{problem} Your versions are safe.</p>
          <button className="btn" onClick={() => void load()}>
            <RotateCw size={14} /> Retry
          </button>
        </div>
      ) : versions === null ? (
        <p className="dim">Loading…</p>
      ) : !versions.length ? (
        <div className="history-empty">
          <History size={22} />
          <p>No earlier versions yet. They appear as you work on this video.</p>
        </div>
      ) : (
        <ul className="history-list">
          {versions.map((v) => {
            const thumb = v.summary.thumbnail;
            return (
              <li key={v.id}>
                <span className="history-thumb">{thumb && media[thumb]?.status === 'ready' ? <img src={api.mediaUrl(thumb, 'thumbnail')} alt="" loading="lazy" /> : <Film size={16} />}</span>
                <div className="history-text">
                  <strong>{when(v.savedAt)}</strong>
                  <span title={v.label ?? REASONS[v.reason]}>{v.label ?? REASONS[v.reason]}</span>
                  <small>{facts(v)}</small>
                </div>
                <button className="btn ghost" disabled={busy} onClick={() => void run(() => copy(id, v))} data-tip="Open this version as a new video">
                  <Copy size={14} /> Open as copy
                </button>
                <button className="btn" disabled={busy} onClick={() => void run(() => restore(id, v))}>
                  <RotateCcw size={14} /> Restore
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
