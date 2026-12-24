import { useEffect, useMemo, useState } from 'react';
import { Copy, FilePlus2, FolderOpen, History, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { Project } from '../../../shared/model/types.ts';
import { cleanProject } from '../../../shared/model/schema.ts';
import { formatDuration } from '../../../shared/timeline/time.ts';
import { projectDuration } from '../../../shared/timeline/compile.ts';
import { withoutLost } from '../edit/model.ts';
import { player } from '../engine/index.ts';
import { api, type ProjectSummary, type Revision } from '../lib/api.ts';
import { cx, timeAgo } from '../lib/util.ts';

import { closeDialog, edit, store, toast, useEditor } from '../state/editor.ts';
import { goTo, keepBefore, keepBoth, keepMine, takeTheirs } from '../state/saving.ts';
import { anchorOf, openMenu, type MenuItem } from '../ui/float.tsx';
import { Button, IconButton, SearchField, Sheet, Spinner } from '../ui/kit.tsx';

/** All projects, earlier versions of one, and what to do when two windows changed the same one. */

const say = (error: unknown): void => toast((error as Error).message, 'bad');

export function ProjectsSheet() {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [find, setFind] = useState('');
  const load = () => api.projects().then((all) => setList(all.sort((a, b) => b.updatedAt - a.updatedAt)), (e) => { say(e); setList((l) => l ?? []); });
  useEffect(() => { void load(); }, []);
  const shown = useMemo(() => { const f = find.trim().toLowerCase(); return (list ?? []).filter((p) => p.name.toLowerCase().includes(f)); }, [list, find]);
  const open = (id: string | null) => { closeDialog(); void goTo(id); };
  return (
    <Sheet title="Projects" width={920} className="projects" onClose={closeDialog} extra={<><div style={{ width: 220 }}><SearchField value={find} onChange={setFind} placeholder="Search projects" /></div><Button kind="main" onClick={() => open(null)}><FilePlus2 size={14} />New project</Button></>}>
      {!list ? <div className="empty"><Spinner /></div>
        : shown.length === 0 ? <div className="empty"><FolderOpen size={24} /><strong>{list.length ? 'No project matches' : 'No projects yet'}</strong>{list.length === 0 && 'A project is saved by itself as soon as you add something to it.'}</div>
          : <div className="projectgrid">{shown.map((p) => <ProjectCard key={p.id} project={p} onOpen={() => open(p.id)} onChanged={() => void load()} />)}</div>}
    </Sheet>
  );
}

export function Cover({ project }: { project: ProjectSummary }) {
  // The saved cover first, then the first clip, then nothing.
  const sources = [...(project.drawn ? [`/api/projects/${project.id}/cover?v=${project.version}`] : []), ...(project.cover ? [`/api/media/${project.cover}/thumb`] : [])];
  const [step, setStep] = useState(0);
  return <span className="cover">{step < sources.length ? <img src={sources[step]} alt="" loading="lazy" onError={() => setStep(step + 1)} /> : <FolderOpen size={22} />}{project.duration > 0 && <em className="mono">{formatDuration(project.duration, 0)}</em>}</span>;
}

function ProjectCard({ project: p, onOpen, onChanged }: { project: ProjectSummary; onOpen: () => void; onChanged: () => void }) {
  const current = useEditor((s) => s.doc.id === p.id);
  const [mode, setMode] = useState<'rename' | 'delete' | null>(null);
  const rename = async (name: string) => {
    setMode(null);
    if (!name.trim() || name.trim() === p.name) return;
    try {
      if (current) edit('Rename project', (q) => ({ ...q, name: name.trim() }));
      else { const { id: _id, ...body } = await api.project(p.id); await api.saveProject(p.id, { ...body, name: name.trim() }); }
      setTimeout(onChanged, current ? 900 : 0);
    } catch (error) { say(error); }
  };
  const duplicate = async () => {
    try {
      const { id: _id, version: _version, ...body } = await api.project(p.id);
      const made = await api.createProject({ ...body, name: `${p.name} copy` });
      const cover = await fetch(`/api/projects/${p.id}/cover`).then((r) => (r.ok ? r.blob() : null), () => null);
      if (cover) await api.saveCover(made.id, cover).catch(() => undefined);
      onChanged();
    } catch (error) { say(error); }
  };
  const remove = async () => {
    try {
      await api.deleteProject(p.id);
      if (current) await goTo(null).then(() => store.set({ dialog: { kind: 'projects' } }));
      onChanged();
      toast(`“${p.name}” was deleted. Its media files are still in the library.`);
    } catch (error) { say(error); }
  };
  const menu: MenuItem[] = [
    { label: 'Open', icon: <FolderOpen size={14} />, run: onOpen },
    { label: 'Rename', icon: <Pencil size={14} />, run: () => setMode('rename') },
    { label: 'Duplicate', icon: <Copy size={14} />, run: () => void duplicate() },
    '-',
    { label: 'Delete…', icon: <Trash2 size={14} />, bad: true, run: () => setMode('delete') },
  ];
  return (
    <div className={cx('project', current && 'on')} onContextMenu={(e) => { e.preventDefault(); openMenu(e, menu); }}>
      <button type="button" aria-label={`Open ${p.name}`} onClick={onOpen}><Cover project={p} /></button>
      {mode === 'delete' ? (
        <div className="sure"><span className="grow">Delete it for good?</span><Button small onClick={() => setMode(null)}>Keep</Button><Button small kind="danger" onClick={() => void remove()}>Delete</Button></div>
      ) : (
        <div className="line">
          <div className="grow">
            {mode === 'rename'
              ? <input className="field bare" autoFocus defaultValue={p.name} aria-label="Name" onFocus={(e) => e.target.select()} onBlur={(e) => void rename(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); setMode(null); } }} />
              : <strong className="cutoff" onDoubleClick={() => setMode('rename')}>{p.name}</strong>}
            <small>{p.width} × {p.height} · {timeAgo(p.updatedAt)}{current ? ' · open' : ''}</small>
          </div>
          <IconButton small label="More" onClick={(e) => openMenu(anchorOf(e.currentTarget), menu, 'end')}><MoreHorizontal size={14} /></IconButton>
        </div>
      )}
    </div>
  );
}

export function HistorySheet() {
  const id = useEditor((s) => s.doc.id);
  const [list, setList] = useState<Revision[] | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [old, setOld] = useState<Project | null>(null);
  useEffect(() => { void api.history(id).then((all) => { setList(all); setChosen(all[0]?.version ?? null); }, (e) => { say(e); setList([]); }); }, [id]);
  useEffect(() => {
    if (chosen === null) return;
    let gone = false;
    setOld(null);
    void api.revision(id, chosen).then((p) => { if (!gone) setOld(cleanProject(p)); }, say);
    return () => { gone = true; };
  }, [id, chosen]);
  const restore = () => {
    if (!old) return;
    // Files that were deleted since then cannot come back.
    const { media } = store.get();
    const left = withoutLost(old, (file) => media.has(file));
    const count = (p: Project) => p.clips.length + (p.overlays?.length ?? 0) + p.audio.length;
    const missing = count(old) - count(left);
    keepBefore();
    edit('Restore earlier version', (p) => ({ ...left, id: p.id, version: p.version }), { select: [], evenLocked: true });
    closeDialog();
    toast(missing ? `Restored without ${missing === 1 ? 'one clip, because its file was deleted' : `${missing} clips, because their files were deleted`}.` : 'The earlier version is back. Undo brings the newer one back.', 'good');
  };
  const days = new Map<string, Revision[]>();
  for (const v of list ?? []) {
    const day = new Date(v.createdAt).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    days.set(day, [...(days.get(day) ?? []), v]);
  }
  return (
    <Sheet title="Earlier versions" width={760} className="history" onClose={closeDialog} footer={list?.length ? <><span className="quiet grow">You can undo this afterwards.</span><Button onClick={closeDialog}>Close</Button><Button kind="main" disabled={!old} onClick={restore}>Use this version</Button></> : undefined}>
      {!list ? <div className="empty"><Spinner /></div> : list.length === 0 ? <div className="empty"><History size={24} /><strong>No earlier versions yet</strong>While you edit, the server keeps versions from time to time.</div> : (
        <div className="twohalves">
          <div className="versions scroll">
            {[...days].map(([day, all]) => (
              <section key={day}><h4>{day}</h4>
                {all.map((v) => (
                  <button key={v.version} type="button" aria-pressed={chosen === v.version} onClick={() => setChosen(v.version)}>
                    <span className="mono">{new Date(v.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="quiet">{formatDuration(v.duration, 0)} · {v.clips} {v.clips === 1 ? 'clip' : 'clips'}</span>
                  </button>
                ))}
              </section>
            ))}
          </div>
          <div className="stackup"><Peek project={old} /></div>
        </div>
      )}
    </Sheet>
  );
}

/** Pictures from the beginning, middle and end of a version. */
function Peek({ project }: { project: Project | null }) {
  const [pictures, setPictures] = useState<string[]>([]);
  useEffect(() => {
    setPictures([]);
    if (!project) return;
    const length = projectDuration(project);
    if (length <= 0) return;
    const k = 640 / Math.max(project.width, project.height);
    const stops = [0.12, 0.5, 0.85].map((at, i) => player.scene({ project, time: at * length, width: Math.round(project.width * k), height: Math.round(project.height * k) }, (image) => {
      if (!image) return;
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext('2d')!.drawImage(image, 0, 0);
      image.close();
      setPictures((all) => { const next = [...all]; next[i] = canvas.toDataURL('image/jpeg', 0.8); return next; });
    }));
    return () => stops.forEach((stop) => stop());
  }, [project]);
  const ratio = project ? `${project.width} / ${project.height}` : '16 / 9';
  return <div className="peeks">{[0, 1, 2].map((i) => <div key={i} className="stillbox" style={{ aspectRatio: ratio }}>{pictures[i] ? <img src={pictures[i]} alt="" /> : i === 0 && <Spinner />}</div>)}</div>;
}

export function ConflictSheet({ theirs }: { theirs: Project }) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="This project was changed in another window" width={520} onClose={closeDialog}>
      <p className="quiet lead">Both windows changed the same things, so they cannot be combined. Nothing is lost: choose what should happen with your version.</p>
      <div className="choices">
        <button type="button" disabled={busy} onClick={() => { setBusy(true); void keepBoth(theirs).catch((e) => { say(e); setBusy(false); }); }}><strong>Keep both</strong><span>Your version becomes a project of its own. This window shows the other one.</span></button>
        <button type="button" disabled={busy} onClick={() => keepMine(theirs)}><strong>Use my version</strong><span>Replaces the other one. It stays under “Earlier versions”.</span></button>
        <button type="button" disabled={busy} onClick={() => takeTheirs(theirs)}><strong>Use the other version</strong><span>Your changes since the last save are dropped.</span></button>
      </div>
    </Sheet>
  );
}

