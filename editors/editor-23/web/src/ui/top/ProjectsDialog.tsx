// The videos on this server: open, create, find, rename and delete them; the finished
// exports of all of them; and the recently deleted ones, which can be brought back.
import { Copy, Film, History, Pencil, Plus, RotateCcw, RotateCw, Search, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api.ts';
import type { ListedExport, ListedProject } from '../../api.ts';
import { projectData, sendable, useEditor } from '../../state/store.ts';
import { projectDuration } from '../../../../shared/timeline.ts';
import { confirmDialog } from '../common/Confirm.tsx';
import { Modal } from '../common/Modal.tsx';
import { CommitInput, Segmented } from '../common/fields.tsx';
import { ExportJob } from '../dialogs/ExportDialog.tsx';
import { cancelExport, isActive, removeExport } from '../exports.ts';
import { clock } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';
import { closeDialog, openDialog } from '../uiStore.ts';
import { AspectIcon, FORMATS } from './FormatMenu.tsx';
import { when } from './when.ts';

type Tab = 'videos' | 'exports' | 'deleted';
type Sort = 'edited' | 'newest' | 'name' | 'length';

/** what the server keeps a deleted project for */
const KEPT_DAYS = 30;

let openOn: Tab = 'videos';
/** the dialog on a certain tab */
export function openProjects(tab: Tab): void {
  openOn = tab;
  openDialog('projects');
}

const say = (e: unknown) => useEditor.getState().toast(e instanceof Error ? e.message : 'Cannot reach the server.', 'error');

export async function createProjectFrom(format: { width: number; height: number }) {
  try {
    const taken = (await api.listProjects()).map((p) => p.name);
    let name = 'Untitled video';
    for (let i = 2; taken.includes(name); i++) name = `Untitled video ${i}`;
    const id = await useEditor.getState().newProject({ name, width: format.width, height: format.height });
    // the format was picked: footage of another shape is not a reason to ask again
    savePref(`format:${id}`, true);
    closeDialog();
  } catch (e) {
    say(e);
  }
}

export async function openProjectById(id: string) {
  try {
    if (useEditor.getState().project?.id !== id) await useEditor.getState().openProject(id);
    closeDialog();
  } catch (e) {
    say(e);
  }
}

/**
 * A list from the server. While it cannot be fetched it says so plainly and keeps trying,
 * instead of looking empty.
 */
function useList<T>(read: () => Promise<T[]>) {
  const [list, setList] = useState<T[] | null>(null);
  const [problem, setProblem] = useState('');
  // counted so that a retry that fails in the same way schedules the next one
  const [failures, setFailures] = useState(0);
  const latest = useRef(read);
  latest.current = read;
  const load = useRef(async () => {
    try {
      setList(await latest.current());
      setProblem('');
    } catch (e) {
      setProblem(e instanceof ApiError && e.status === 0 ? 'Cannot reach the server.' : e instanceof Error ? e.message : 'Something went wrong.');
      setFailures((n) => n + 1);
    }
  }).current;
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (!problem) return;
    const again = setTimeout(() => void load(), 3000);
    return () => clearTimeout(again);
  }, [problem, failures, load]);
  return { list, problem, load };
}

function Problem({ text, what, retry }: { text: string; what: string; retry(): void }) {
  return (
    <div className="load-problem" role="alert">
      <TriangleAlert size={18} />
      <p>
        {text} {what} safe.
      </p>
      <button className="btn" onClick={retry}>
        <RotateCw size={14} /> Retry
      </button>
    </div>
  );
}

function Thumb({ project }: { project: ListedProject }) {
  const media = useEditor((s) => s.media);
  const first = [...project.clips].sort((a, b) => a.start - b.start).find((c) => media[c.mediaId]?.status === 'ready');
  const title = project.titles[0]?.text;
  return (
    <div className="project-thumb">
      <div style={{ aspectRatio: `${project.width} / ${project.height}` }}>
        {first ? <img src={api.mediaUrl(first.mediaId, 'thumbnail')} alt="" loading="lazy" /> : title ? <span>{title}</span> : <Film size={20} />}
      </div>
    </div>
  );
}

const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

const ORDER: Record<Sort, (a: ListedProject, b: ListedProject) => number> = {
  edited: (a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
  newest: (a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  length: (a, b) => projectDuration(b) - projectDuration(a),
};

/** by name, or by the words of a title in it */
export function findVideos<T extends ListedProject>(list: T[], query: string, sort: Sort): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const text = (p: T) => plain([p.name, ...p.titles.map((t) => t.text)].join(' '));
  return list.filter((p) => words.every((w) => text(p).includes(w))).sort(ORDER[sort]);
}

function Videos() {
  const current = useEditor((s) => s.project);
  const { list: projects, problem, load } = useList(async () => {
    await useEditor.getState().flush(true);
    return api.listProjects();
  });
  const [renaming, setRenaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>(() => loadPref('projectSort', 'edited' as Sort));
  const shown = projects ? findVideos(projects, query, sort) : [];

  const run = async (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await job();
    } catch (e) {
      say(e);
    }
    await load();
    setBusy(false);
  };

  const duplicate = (p: ListedProject) =>
    run(async () => {
      const source = await api.getProject(p.id);
      await api.createProject({ ...projectData(await sendable(source)), name: `${source.name} copy` });
    });

  const rename = (p: ListedProject, name: string) =>
    run(async () => {
      if (!name.trim()) return;
      if (p.id === current?.id) {
        useEditor.getState().apply('Rename project', (d) => void (d.name = name.trim()));
        await useEditor.getState().flush(true);
      } else await api.saveProject({ ...(await sendable(await api.getProject(p.id))), name: name.trim() });
    });

  const history = async (p: ListedProject) => {
    await openProjectById(p.id);
    if (useEditor.getState().project?.id === p.id) useEditor.getState().set({ historyOpen: true });
  };

  const remove = async (p: ListedProject) => {
    const ok = await confirmDialog({
      title: `Delete “${p.name}”?`,
      message: `It moves to “Recently deleted”, where you can bring it back for ${KEPT_DAYS} days. Your media files and finished exports stay.`,
      confirm: 'Delete project',
      danger: true,
    });
    if (!ok) return;
    await run(async () => {
      // leave the project before it goes, so that nothing tries to save into it
      if (p.id === useEditor.getState().project?.id) {
        await useEditor.getState().flush(true);
        const other = (await api.listProjects()).reverse().find((x) => x.id !== p.id);
        if (other) await useEditor.getState().openProject(other.id);
        else await useEditor.getState().newProject();
      }
      await api.deleteProject(p.id);
      useEditor.getState().notify(`Deleted “${p.name}”.`, [{ label: 'Undo', run: () => void api.restoreProject(p.id).then(load, say) }]);
    });
  };

  return (
    <>
      <h3 className="caps">Start something new</h3>
      <div className="new-grid">
        {FORMATS.slice(0, 5).map((f) => (
          <button key={f.id} className="new-card" onClick={() => void createProjectFrom(f)}>
            <span className="new-shape">
              <AspectIcon width={f.width} height={f.height} size={44} />
              <Plus size={14} />
            </span>
            <span>{f.label}</span>
            <small>
              {f.width} × {f.height}
            </small>
          </button>
        ))}
      </div>
      <div className="project-tools">
        <h3 className="caps">Your projects</h3>
        <label className="project-search">
          <Search size={14} />
          <input type="search" placeholder="Search by name or title" aria-label="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select
          className="input select"
          aria-label="Sort projects"
          value={sort}
          onChange={(e) => {
            const next = e.target.value as Sort;
            savePref('projectSort', next);
            setSort(next);
          }}
        >
          <option value="edited">Last edited</option>
          <option value="newest">Newest</option>
          <option value="name">Name</option>
          <option value="length">Length</option>
        </select>
      </div>
      {problem ? (
        <Problem text={problem} what="Your projects are" retry={() => void load()} />
      ) : projects === null ? (
        <p className="dim">Loading…</p>
      ) : !shown.length ? (
        <p className="dim">No project matches “{query}”.</p>
      ) : (
        <div className="project-grid">
          {shown.map((p) => (
            <article key={p.id} className={`project-card${p.id === current?.id ? ' current' : ''}`}>
              <button className="project-open" onClick={() => void openProjectById(p.id)} aria-label={`Open ${p.name}`}>
                <Thumb project={p} />
              </button>
              <div className="project-meta">
                {renaming === p.id ? (
                  <CommitInput label="Project name" autoFocus value={p.name} onCommit={(v) => void rename(p, v)} onDone={() => setRenaming(null)} />
                ) : (
                  <strong title={p.name}>{p.name}</strong>
                )}
                <small>
                  {p.width}×{p.height} · {clock(projectDuration(p))}
                  {p.id === current?.id && <em> · open</em>}
                </small>
                {p.updatedAt && <small>Edited {when(p.updatedAt)}</small>}
              </div>
              <div className="project-actions">
                <button className="btn ghost icon" onClick={() => void history(p)} aria-label={`Version history of ${p.name}`} data-tip="Version history">
                  <History size={14} />
                </button>
                <button className="btn ghost icon" onClick={() => setRenaming(p.id)} aria-label={`Rename ${p.name}`} data-tip="Rename">
                  <Pencil size={14} />
                </button>
                <button className="btn ghost icon" disabled={busy} onClick={() => void duplicate(p)} aria-label={`Duplicate ${p.name}`} data-tip="Duplicate">
                  <Copy size={14} />
                </button>
                <button className="btn ghost icon" disabled={busy} onClick={() => void remove(p)} aria-label={`Delete ${p.name}`} data-tip="Delete">
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

/** every finished video on the server, also of projects that were deleted since */
function Exports() {
  const { list, problem, load } = useList<ListedExport>(() => api.listExports());
  const active = list?.some(isActive);
  useEffect(() => {
    if (!active) return;
    const next = setTimeout(() => void load(), 700);
    return () => clearTimeout(next);
  }, [list, active, load]);

  if (problem) return <Problem text={problem} what="Your exports are" retry={() => void load()} />;
  if (list === null) return <p className="dim">Loading…</p>;
  if (!list.length) return <p className="dim">Nothing has been exported yet.</p>;
  const latest = list.find((e) => e.status === 'done')?.id;
  return (
    <ul className="export-list">
      {list.map((job) => (
        <ExportJob
          key={job.id}
          job={job}
          latest={job.id === latest}
          from={job.projectName ? `${job.projectName}${job.projectDeleted ? ' (deleted)' : ''}` : 'a deleted project'}
          onCancel={() => void cancelExport(job.id).then(load)}
          onRemove={() => void removeExport(job.id).then(load)}
        />
      ))}
    </ul>
  );
}

function Deleted() {
  const { list, problem, load } = useList(() => api.listDeletedProjects());
  const [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await job();
    } catch (e) {
      say(e);
    }
    await load();
    setBusy(false);
  };
  const restore = (p: ListedProject) =>
    run(async () => {
      await api.restoreProject(p.id);
      // if it is the one still open here, its latest changes can be saved now
      if (useEditor.getState().project?.id === p.id) await useEditor.getState().flush(true);
      useEditor.getState().notify(`“${p.name}” is back among your projects.`, [{ label: 'Open', run: () => void openProjectById(p.id) }]);
    });
  const destroy = async (p: ListedProject) => {
    const ok = await confirmDialog({
      title: `Delete “${p.name}” for good?`,
      message: 'The project and its version history are removed. This cannot be undone. Your media files and finished exports stay.',
      confirm: 'Delete for good',
      danger: true,
    });
    if (ok) await run(() => api.destroyProject(p.id));
  };

  if (problem) return <Problem text={problem} what="Your deleted projects are" retry={() => void load()} />;
  if (list === null) return <p className="dim">Loading…</p>;
  if (!list.length) return <p className="dim">Nothing here. Deleted projects are kept for {KEPT_DAYS} days.</p>;
  return (
    <>
      <p className="hint">Deleted projects are kept for {KEPT_DAYS} days, then removed.</p>
      <div className="project-grid">
        {list.map((p) => (
          <article key={p.id} className="project-card">
            <Thumb project={p} />
            <div className="project-meta">
              <strong title={p.name}>{p.name}</strong>
              <small>
                {p.width}×{p.height} · {clock(projectDuration(p))}
              </small>
              <small>Deleted {when(p.deletedAt)}</small>
            </div>
            <div className="project-actions">
              <button className="btn" disabled={busy} onClick={() => void restore(p)} aria-label={`Restore ${p.name}`}>
                <RotateCcw size={14} /> Restore
              </button>
              <button className="btn ghost icon" disabled={busy} onClick={() => void destroy(p)} aria-label={`Delete ${p.name} for good`} data-tip="Delete for good">
                <Trash2 size={14} />
              </button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

export function ProjectsDialog() {
  const [tab, setTab] = useState<Tab>(openOn);
  useEffect(() => void (openOn = 'videos'), []);
  return (
    <Modal title="Projects" onClose={closeDialog} width={820} className="projects">
      <Segmented
        className="projects-tabs"
        label="Show"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'videos', label: 'Projects' },
          { value: 'exports', label: 'Finished exports' },
          { value: 'deleted', label: 'Recently deleted' },
        ]}
      />
      {tab === 'videos' ? <Videos /> : tab === 'exports' ? <Exports /> : <Deleted />}
    </Modal>
  );
}
