import { useEffect, useState } from 'preact/hooks';
import { projectDuration } from '../../../shared/timeline.ts';
import type { Project } from '../../../shared/types.ts';
import { api, type ExportInfo } from '../api.ts';
import { createProject, forgetBackups, newProjectData, openProject, save, set, state, toast, useStore } from '../store.ts';
import { player } from '../engine/player.ts';
import { Icon, IconButton, Modal, clock } from './common.tsx';

export function ProjectsDialog() {
  const s = useStore();
  const [list, setList] = useState<Project[] | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [fps, setFps] = useState(30);
  const load = () => api.projects().then(setList).catch((e) => toast(e.message, true));
  useEffect(() => { void save().then(load); }, []);
  const close = () => set({ modal: null });
  const make = async (w: number, h: number) => {
    await createProject({ ...newProjectData(`Video ${(list?.length ?? 0) + 1}`, w, h, fps), sizeChosen: true });
    close();
  };
  const duplicate = async (p: Project) => {
    const { id, version, createdAt, updatedAt, ...data } = p;
    await api.createProject({ ...data, name: `${p.name} copy` });
    await load();
  };
  const remove = async (p: Project) => {
    await api.deleteProject(p.id);
    forgetBackups(p.id);
    setConfirm(null);
    if (p.id === s.project!.id) {
      const rest = (await api.projects()).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      state.saveState = 'saved';
      if (rest[0]) await openProject(rest[0].id); else await createProject(newProjectData('My video'));
    }
    await load();
  };
  return (
    <Modal title="Your videos" onClose={close} wide>
      <div class="newrow">
        <span>New video:</span>
        <button onClick={() => make(1920, 1080)}><i style={{ width: 28, height: 16 }} />Landscape</button>
        <button onClick={() => make(1080, 1920)}><i style={{ width: 14, height: 25 }} />Vertical</button>
        <button onClick={() => make(1080, 1080)}><i style={{ width: 20, height: 20 }} />Square</button>
        <button onClick={() => make(1080, 1350)}><i style={{ width: 18, height: 23 }} />Portrait</button>
        <select aria-label="Frame rate" value={String(fps)} onChange={(e) => setFps(Number(e.currentTarget.value))}>{[24, 25, 30, 50, 60].map((f) => <option value={f}>{f} fps</option>)}</select>
      </div>
      <div class="projects">
        {!list && <p class="note">Loading…</p>}
        {[...(list ?? [])].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)).map((p) => (
          <div class={`project${p.id === s.project!.id ? ' on' : ''}`} key={p.id}>
            <button class="open" onClick={async () => { await openProject(p.id); close(); }}>
              <b>{p.name || 'Untitled'}</b>
              <span>{p.width}×{p.height} · {clock(projectDuration(p))} · {p.clips.length} clips · {new Date(p.updatedAt ?? 0).toLocaleString()}</span>
            </button>
            {confirm === p.id ? (
              <span class="confirm">Delete this video?<button class="danger" onClick={() => remove(p)}>Delete</button><button onClick={() => setConfirm(null)}>Keep</button></span>
            ) : (
              <>
                <IconButton n="copy" title="Duplicate" onClick={() => duplicate(p)} />
                <IconButton n="trash" title="Delete" onClick={() => setConfirm(p.id)} />
              </>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function ExportDialog() {
  const s = useStore();
  const p = s.project!;
  const [jobs, setJobs] = useState<ExportInfo[]>([]);
  const [quality, setQuality] = useState('standard');
  const [starting, setStarting] = useState(false);
  const duration = player.duration();
  const busy = jobs.some((j) => j.status === 'queued' || j.status === 'running');
  const load = () => api.exports(p.id).then((l) => setJobs(l.reverse())).catch(() => {});
  useEffect(() => { player.pause(); void load(); }, []);
  useEffect(() => { if (!busy) return; const i = setInterval(load, 500); return () => clearInterval(i); }, [busy]);
  const start = async () => {
    setStarting(true);
    try {
      await save();
      if (state.saveState !== 'saved') throw new Error('The latest changes are not saved yet. Please try again.');
      await api.startExport(p.id, quality);
      await load();
    } catch (e) { toast((e as Error).message, true); }
    setStarting(false);
  };
  const missing = [...p.clips, ...p.audio, ...(p.overlays ?? [])].some((c) => !s.media.has(c.mediaId));
  return (
    <Modal title="Export video" onClose={() => set({ modal: null })}>
      <div class="export-new">
        <div><b>{p.name}</b><span>MP4 · H.264 + AAC · {p.width}×{p.height} · {p.fps} fps · {clock(duration)}</span></div>
        <select aria-label="Quality" value={quality} onChange={(e) => setQuality(e.currentTarget.value)}>
          <option value="high">High quality</option><option value="standard">Standard</option><option value="small">Small file</option>
        </select>
        <button class="primary" disabled={starting || duration <= 0 || missing} onClick={start}><Icon n="export" /> Export</button>
      </div>
      {duration <= 0 && <p class="note">Add something to the timeline first.</p>}
      <div class="jobs">
        {jobs.map((j) => (
          <div class={`job ${j.status}`} key={j.id}>
            <div class="info">
              <b>{j.name}</b>
              <span>{new Date(j.createdAt).toLocaleString()} · {j.width}×{j.height} · {clock(j.duration)}</span>
              {(j.status === 'running' || j.status === 'queued') && <progress value={j.progress} max={1} />}
              {j.error && <span class="bad">{j.error}</span>}
            </div>
            <span class="status">{j.status === 'running' ? `${Math.floor(j.progress * 100)}%` : j.status === 'queued' ? 'Waiting' : j.status === 'done' ? 'Ready' : j.status === 'failed' ? 'Failed' : 'Cancelled'}</span>
            {j.status === 'done' && <a class="button primary" href={`/api/exports/${j.id}/file`} download>Download</a>}
            {(j.status === 'running' || j.status === 'queued') && <button onClick={() => api.cancelExport(j.id).then(load, (e) => toast(e.message, true))}>Cancel</button>}
          </div>
        ))}
      </div>
    </Modal>
  );
}

export const SHORTCUTS: [string, [string, string][]][] = [
  ['Playback', [['Space', 'Play / pause'], ['J  K  L', 'Backwards, stop, forwards (press again for faster)'], ['← →', 'One frame'], ['⇧ ← →', 'One second'], ['↑ ↓', 'Previous / next cut'], ['Home End', 'Start / end'], ['F', 'Full screen']]],
  ['Editing', [['S  or  ⌘B', 'Split at playhead'], ['Q / W', 'Trim start / end to playhead'], ['⌫', 'Delete (closes the gap when ripple is on)'], ['⇧⌫', 'Delete the other way'], [', .', 'Nudge selection by one frame'], ['⌘C ⌘X ⌘V', 'Copy, cut, paste'], ['⌘D', 'Duplicate'], ['⌘A', 'Select all'], ['⌘Z  ⇧⌘Z', 'Undo, redo'], ['H', 'Hold frame'], ['T', 'New title'], ['M', 'Marker'], ['D', 'Dissolve at nearest cut']]],
  ['Timeline', [['A / B', 'Select / blade tool'], ['N', 'Snapping'], ['+ −', 'Zoom'], ['⇧Z', 'Fit video'], ['⌘I', 'Import'], ['⌘E', 'Export'], ['?', 'This list']]],
];

export function ShortcutsDialog() {
  return (
    <Modal title="Keyboard shortcuts" onClose={() => set({ modal: null })} wide>
      <div class="shortcuts">
        {SHORTCUTS.map(([group, list]) => <div><h4>{group}</h4>{list.map(([k, d]) => <p><kbd>{k}</kbd><span>{d}</span></p>)}</div>)}
      </div>
    </Modal>
  );
}
