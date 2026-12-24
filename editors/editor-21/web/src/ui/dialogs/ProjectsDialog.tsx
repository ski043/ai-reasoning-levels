import { Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { type Project, emptyProject, frameCount } from '../../../../shared/model.ts';
import { FORMATS } from '../../../../shared/presets.ts';
import { api } from '../../api.ts';
import { clock } from '../../format.ts';
import { useEditor } from '../../state/editor.ts';
import { dropJournal, flush, openProject } from '../../state/persist.ts';
import { toast } from '../../state/toasts.ts';
import { useTransport } from '../../state/transport.ts';
import { useUi } from '../../state/ui.ts';
import { Modal } from '../Dialogs.tsx';

async function open(id: string): Promise<void> {
  useTransport.getState().pause();
  await openProject(id);
  useTransport.getState().seek(0);
  useUi.getState().close();
}

export function ProjectsDialog() {
  const current = useEditor((s) => s.project!);
  const media = useEditor((s) => s.mediaMap);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [format, setFormat] = useState('16:9');
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    await flush();
    const list = await api.listProjects();
    setProjects(list.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')));
  }, []);
  useEffect(() => {
    refresh().catch((e: Error) => toast(e.message, 'error'));
  }, [refresh]);

  const run = (job: () => Promise<unknown>) => void job().catch((e: Error) => toast(e.message, 'error', 6000));

  const create = () =>
    run(async () => {
      const f = FORMATS.find((x) => x.id === format)!;
      const p = await api.createProject(emptyProject(name.trim() || 'Untitled video', f.width, f.height, 30));
      await open(p.id);
    });

  const rename = (p: Project, to: string) =>
    run(async () => {
      setRenaming(null);
      if (!to.trim() || to === p.name) return;
      if (p.id === current.id) useEditor.getState().edit('Rename project', (d) => void (d.name = to.trim()));
      else await api.saveProject({ ...p, name: to.trim() });
      await refresh();
    });

  const duplicate = (p: Project) =>
    run(async () => {
      const { id: _i, version: _v, createdAt: _c, updatedAt: _u, ...rest } = p;
      await api.createProject({ ...rest, name: `${p.name} copy` });
      await refresh();
    });

  const remove = (p: Project) =>
    run(async () => {
      setDeleting(null);
      if (p.id === current.id) {
        const next = projects!.find((x) => x.id !== p.id) ?? (await api.createProject(emptyProject('My first video')));
        await openProject(next.id);
      }
      await api.deleteProject(p.id);
      dropJournal(p.id);
      await refresh();
    });

  const cover = (p: Project) => {
    const first = [...p.clips].sort((a, b) => a.start - b.start).find((c) => media.get(c.mediaId)?.type !== 'audio');
    return first && media.has(first.mediaId) ? `/api/media/${first.mediaId}/thumbs/0` : null;
  };

  return (
    <Modal title="Projects" wide>
      <div className="modal-body">
        <div className="new-project">
          <input placeholder="Name of the new video" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} aria-label="New project name" />
          <select value={format} onChange={(e) => setFormat(e.target.value)} aria-label="New project format">
            {FORMATS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button className="primary" onClick={create}>
            <Plus size={14} /> New project
          </button>
        </div>
        <div className="project-list">
          {projects?.map((p) => (
            <div key={p.id} className={p.id === current.id ? 'project-row active' : 'project-row'} data-testid="project-row">
              <button className="cover" onClick={() => run(() => open(p.id))} aria-label={`Open ${p.name}`}>
                {cover(p) ? <span style={{ backgroundImage: `url(${cover(p)})` }} /> : null}
              </button>
              <div className="about">
                {renaming === p.id ? (
                  <input
                    autoFocus
                    defaultValue={p.name}
                    aria-label="Project name"
                    onBlur={(e) => rename(p, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        setRenaming(null);
                      }
                    }}
                  />
                ) : (
                  <strong>{p.name}</strong>
                )}
                <span>
                  {p.width} × {p.height} · {clock(frameCount(p) / p.fps)} · {p.updatedAt ? new Date(p.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                  {p.id === current.id ? ' · open now' : ''}
                </span>
              </div>
              {deleting === p.id ? (
                <>
                  <span className="confirm">Delete this project?</span>
                  <button className="wide danger" onClick={() => remove(p)}>
                    Delete
                  </button>
                  <button className="wide" onClick={() => setDeleting(null)}>
                    Keep
                  </button>
                </>
              ) : (
                <>
                  <button className="icon" title="Rename" aria-label={`Rename ${p.name}`} onClick={() => setRenaming(p.id)}>
                    <Pencil size={14} />
                  </button>
                  <button className="icon" title="Duplicate" aria-label={`Duplicate ${p.name}`} onClick={() => duplicate(p)}>
                    <Copy size={14} />
                  </button>
                  <button className="icon" title="Delete" aria-label={`Delete ${p.name}`} onClick={() => setDeleting(p.id)}>
                    <Trash2 size={14} />
                  </button>
                  <button className="wide" onClick={() => run(() => open(p.id))}>
                    Open
                  </button>
                </>
              )}
            </div>
          ))}
          {!projects && <p className="hint">Loading…</p>}
        </div>
      </div>
    </Modal>
  );
}
