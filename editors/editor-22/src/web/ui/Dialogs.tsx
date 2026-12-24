// Export, projects, project settings, shortcuts, version conflicts and silence
// removal. Recording lives in Record.tsx.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CopyPlus, Download, FilePlus2, Film, Trash2, XCircle } from 'lucide-react';
import type { ExportInfo, ExportQuality, Project, ProjectData } from '../../shared/model.ts';
import { activeRanges } from '../../shared/peaks.ts';
import { DEFAULT_QUALITY, EXPORT_QUALITIES, FPS_PRESETS, SIZE_PRESETS } from '../../shared/presets.ts';
import { frameCount, formatClock, sortByStart, speedOf } from '../../shared/time.ts';
import { cutRanges, mergeRanges } from '../../shared/ops.ts';
import { edit, get, mediaLookup, set, setModal, toast, useStore, type Modal as ModalState } from '../store.ts';
import { createAndOpen, loadProject, newProjectData, saveNow, settleConflict } from '../sync.ts';
import { api, urls } from '../api.ts';
import { downloadExport, startExport } from '../exports.ts';
import { waveform } from '../timeline/assets.ts';
import { speechClips } from '../speech.ts';
import { SHORTCUTS } from '../shortcuts.ts';
import { Button, ColorField, IconButton, Modal, NumberInput, Select, Slider, Toggle } from './controls.tsx';
import { useAssets } from './panels/MediaPanel.tsx';
import { RecordDialog } from './Record.tsx';

const close = () => setModal(null);

const megabytes = (bytes: number) => (bytes > 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`);

// ---------------------------------------------------------------- export

const STATUS_TEXT = { queued: 'Waiting to start…', running: 'Rendering…', done: 'Ready', failed: 'Failed', cancelled: 'Cancelled' } as const;

function ExportDialog() {
  const data = useStore((s) => s.data)!;
  const projectId = useStore((s) => s.projectId)!;
  const [quality, setQuality] = useState<ExportQuality>(data.exportSettings?.quality ?? DEFAULT_QUALITY);
  const [list, setList] = useState<ExportInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const duration = frameCount(data) / data.fps;

  const refresh = useCallback(
    () =>
      api.exports(projectId).then((all) => setList([...all].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))), () => {}),
    [projectId],
  );
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, 700);
    return () => clearInterval(timer);
  }, [refresh]);

  const latest = list[0];
  const active = latest && (latest.status === 'queued' || latest.status === 'running');

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      if (quality !== (data.exportSettings?.quality ?? DEFAULT_QUALITY)) edit('Export quality', (p) => void (p.exportSettings = { quality }));
      await startExport(quality);
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Export video"
      width={620}
      onClose={close}
      footer={
        <>
          <span className="grow panel-note">
            {data.width}×{data.height} · {Number(data.fps.toFixed(3))} fps · {formatClock(duration)} · MP4 (H.264 + AAC)
          </span>
          <Button onClick={close}>Close</Button>
          <Button variant="primary" icon={Film} onClick={() => void start()} disabled={busy || duration <= 0}>
            Export MP4
          </Button>
        </>
      }
    >
      <div className="choice-grid" role="radiogroup" aria-label="Quality">
        {(Object.keys(EXPORT_QUALITIES) as ExportQuality[]).map((q) => (
          <button key={q} type="button" role="radio" aria-checked={quality === q} className={`choice ${quality === q ? 'on' : ''}`} onClick={() => setQuality(q)}>
            <strong>{EXPORT_QUALITIES[q].label}</strong>
            <small>{EXPORT_QUALITIES[q].hint}</small>
          </button>
        ))}
      </div>
      {duration <= 0 && <p>The timeline is empty. Add something first.</p>}
      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}
      {latest && (
        <div className="export-status" data-testid="export-status" data-status={latest.status}>
          <div className="field-row">
            <strong>
              {STATUS_TEXT[latest.status]} {active && `${Math.round(latest.progress * 100)}%`}
            </strong>
            <span className="panel-note">{latest.size ? megabytes(latest.size) : ''}</span>
          </div>
          {active && (
            <>
              <div className="progress big">
                <i style={{ width: `${latest.progress * 100}%` }} />
              </div>
              <p>You can close this window and keep editing. The export uses the video as it was when you started it.</p>
              <Button icon={XCircle} variant="danger" onClick={() => void api.cancelExport(latest.id).then(refresh, (e) => toast((e as Error).message, 'error'))}>
                Cancel export
              </Button>
            </>
          )}
          {latest.status === 'failed' && <p style={{ color: 'var(--danger)' }}>{latest.error}</p>}
          {latest.status === 'done' && (
            <>
              <video src={urls.exportFile(latest.id)} controls preload="metadata" data-testid="export-video" />
              <Button variant="primary" icon={Download} onClick={() => downloadExport(latest)}>
                Download MP4
              </Button>
            </>
          )}
        </div>
      )}
      {list.length > 1 && (
        <div className="list">
          <div className="group-title">Earlier exports</div>
          {list.slice(1, 8).map((e) => (
            <div key={e.id} className="list-row">
              <span className="main">
                {e.name ?? 'Video'} · {EXPORT_QUALITIES[e.quality ?? DEFAULT_QUALITY]?.label}
              </span>
              <span className="meta">
                {e.createdAt ? new Date(e.createdAt).toLocaleString() : ''} · {e.status === 'done' && e.size ? megabytes(e.size) : STATUS_TEXT[e.status]}
              </span>
              {e.status === 'done' && <IconButton icon={Download} size={14} label="Download" onClick={() => downloadExport(e)} />}
              {(e.status === 'queued' || e.status === 'running') && <IconButton icon={XCircle} size={14} label="Cancel" onClick={() => void api.cancelExport(e.id).then(refresh, () => {})} />}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- projects

function ProjectCard({ project, updated, current, onDeleted }: { project: Project; updated: string; current: boolean; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const length = frameCount(project) / project.fps;
  const open = () => {
    if (current) return close();
    void loadProject(project.id).then(close);
  };
  return (
    <div className={`project-card ${current ? 'on' : ''}`} data-testid="project-card">
      <div className="art" role="button" tabIndex={0} aria-label={`Open ${project.name}`} onClick={open} onKeyDown={(e) => e.key === 'Enter' && open()}>
        {length > 0 ? <img alt="" loading="lazy" src={urls.frame(project.id, Math.min(1.5, length / 2), 380) + `&v=${project.version}`} /> : <Film size={26} />}
      </div>
      <div className="info">
        <div>
          <strong title={project.name}>{project.name}</strong>
          <small>
            {formatClock(length)} · {project.width}×{project.height}
            {updated ? ` · ${new Date(updated).toLocaleDateString()}` : ''}
          </small>
        </div>
        {confirm ? (
          <Button
            variant="danger"
            onClick={() =>
              void api.deleteProject(project.id).then(
                () => {
                  localStorage.removeItem(`cutwright:draft:${project.id}`);
                  onDeleted();
                },
                (e) => toast((e as Error).message, 'error'),
              )
            }
          >
            Delete?
          </Button>
        ) : (
          <>
            <IconButton
              icon={CopyPlus}
              size={15}
              label={`Duplicate ${project.name}`}
              onClick={() => {
                const { id: _id, version: _version, ...data } = project;
                void createAndOpen({ ...(data as ProjectData), name: `${project.name} copy` }).then(close);
              }}
            />
            <IconButton icon={Trash2} size={15} label={`Delete ${project.name}`} onClick={() => setConfirm(true)} />
          </>
        )}
      </div>
    </div>
  );
}

function ProjectsDialog() {
  const current = useStore((s) => s.projectId);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [dates, setDates] = useState<Record<string, { updatedAt: string }>>({});
  const [name, setName] = useState('');
  const [size, setSize] = useState('1080p');
  const [fps, setFps] = useState(30);
  const [picked, setPicked] = useState(false);

  const refresh = useCallback(async () => {
    await saveNow();
    const [list, when] = await Promise.all([api.projects(), api.projectDates()]);
    setDates(when);
    setProjects([...list].sort((a, b) => (when[b.id]?.updatedAt ?? '').localeCompare(when[a.id]?.updatedAt ?? '')));
  }, []);
  useEffect(() => void refresh().catch((e) => toast((e as Error).message, 'error')), [refresh]);

  const create = () => {
    const preset = SIZE_PRESETS.find((p) => p.id === size)!;
    const data = newProjectData(name.trim() || `Video ${(projects?.length ?? 0) + 1}`, preset.width, preset.height, fps);
    void createAndOpen(picked ? { ...data, formatChosen: true } : data).then(close, (e) => toast((e as Error).message, 'error'));
  };

  return (
    <Modal title="Projects" width={820} onClose={() => (current && get().data ? close() : undefined)}>
      <div className="export-status">
        <strong>New project</strong>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <input type="text" aria-label="New project name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} style={{ flex: 1, minWidth: 160 }} />
          <Select label="Frame" value={size} options={SIZE_PRESETS.map((p) => ({ value: p.id, label: `${p.name} (${p.hint})` }))} onChange={(v) => (setSize(v), setPicked(true))} />
          <Select label="Frame rate" value={fps} options={FPS_PRESETS.map((f) => ({ value: f, label: `${f} fps` }))} onChange={(v) => (setFps(v), setPicked(true))} />
          <Button variant="primary" icon={FilePlus2} onClick={create}>
            Create
          </Button>
        </div>
      </div>
      {projects === null ? (
        <div className="spinner" />
      ) : (
        <div className="projects-grid">
          {projects.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              updated={dates[p.id]?.updatedAt ?? ''}
              current={p.id === current}
              onDeleted={() => {
                if (p.id !== get().projectId) return void refresh();
                // The open project is gone: open another one.
                set({ projectId: null });
                const other = projects.find((o) => o.id !== p.id);
                void (other ? loadProject(other.id) : createAndOpen(newProjectData('My first video', 1920, 1080, 30))).then(() => setModal({ type: 'projects' }));
              }}
            />
          ))}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- settings

function SettingsDialog() {
  const data = useStore((s) => s.data)!;
  const size = SIZE_PRESETS.find((p) => p.width === data.width && p.height === data.height);
  const even = (v: number) => Math.max(16, Math.min(7680, Math.round(v / 2) * 2));
  return (
    <Modal title="Project settings" width={460} onClose={close} footer={<Button variant="primary" onClick={close}>Done</Button>}>
      <Select inline label="Preset" value={size?.id ?? 'custom'} options={[...SIZE_PRESETS.map((p) => ({ value: p.id, label: `${p.name} · ${p.width}×${p.height}` })), ...(size ? [] : [{ value: 'custom', label: 'Custom' }])]} onChange={(v) => {
        const p = SIZE_PRESETS.find((x) => x.id === v);
        if (p) edit('Frame size', (d) => {
          d.width = p.width;
          d.height = p.height;
          d.formatChosen = true;
        });
      }} />
      <div className="field-row">
        <span className="field-label">Width × height</span>
        <span className="field-tools">
          <NumberInput label="Width" value={data.width} digits={0} min={16} max={7680} step={2} onCommit={(v) => edit('Width', (d) => void Object.assign(d, { width: even(v), formatChosen: true }))} />
          ×
          <NumberInput label="Height" value={data.height} digits={0} min={16} max={4320} step={2} onCommit={(v) => edit('Height', (d) => void Object.assign(d, { height: even(v), formatChosen: true }))} />
        </span>
      </div>
      <Select inline label="Frame rate" value={data.fps} options={[...new Set([...FPS_PRESETS, data.fps])].sort((a, b) => a - b).map((f) => ({ value: f, label: `${f} fps` }))} onChange={(v) => edit('Frame rate', (d) => void Object.assign(d, { fps: v, formatChosen: true }))} />
      <ColorField label="Background" value={data.background ?? '#000000'} onChange={(v, g) => edit('Background', (d) => (v === '#000000' ? void delete d.background : void (d.background = v)), { merge: g })} />
      <Slider label="Overall volume" value={data.master?.volume ?? 1} min={0} max={2} scale={100} suffix="%" reset={1} onChange={(v, g) => edit('Overall volume', (d) => (v === 1 ? void delete d.master : void (d.master = { volume: v })), { merge: g })} />
    </Modal>
  );
}

// ---------------------------------------------------------------- shortcuts

function ShortcutsDialog() {
  return (
    <Modal title="Keyboard shortcuts" width={720} onClose={close}>
      <div className="shortcuts">
        {SHORTCUTS.map((group) => (
          <section key={group.group}>
            <h4>{group.group}</h4>
            <dl>
              {group.items.map(([what, keys]) => (
                <div key={what} style={{ display: 'contents' }}>
                  <dt>{what}</dt>
                  <dd>
                    <kbd>{keys}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- conflict

function ConflictDialog({ server }: { server: Project }) {
  return (
    <Modal title="This project was changed elsewhere" width={520} onClose={() => {}}>
      <p>Another window or person saved this project while you were editing it. Nothing is lost: choose what to continue with.</p>
      <div className="button-row">
        <Button onClick={() => void settleConflict('theirs', server)}>Use their version</Button>
        <Button onClick={() => void settleConflict('mine', server)}>Keep my version</Button>
        <Button variant="primary" onClick={() => void settleConflict('copy', server)}>
          Keep both
        </Button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- silences

/** The quiet stretches of the speaking clips, as timeline ranges. */
function silences(thresholdDb: number, minPause: number, padding: number): [number, number][] {
  const { data, media } = get();
  const out: [number, number][] = [];
  for (const c of sortByStart(speechClips(data!, media))) {
    const peaks = media[c.mediaId]?.ready?.peaks ? waveform(c.mediaId) : null;
    if (!peaks) continue;
    const loud = activeRanges(peaks, thresholdDb, 0.05, minPause);
    const speed = speedOf(c);
    let from = c.in;
    const quiet: [number, number][] = [];
    for (const [a, b] of loud) {
      if (b <= c.in || a >= c.out) continue;
      if (a - from >= minPause) quiet.push([from, a]);
      from = Math.max(from, b);
    }
    if (c.out - from >= minPause) quiet.push([from, c.out]);
    for (const [a, b] of quiet) {
      // Keep a little breath around the speech.
      const start = a <= c.in + 1e-3 ? a : a + padding;
      const end = b >= c.out - 1e-3 ? b : b - padding;
      if (end - start > 0.08) out.push([c.start + (start - c.in) / speed, c.start + (end - c.in) / speed]);
    }
  }
  return mergeRanges(out);
}

function SilenceDialog() {
  const [threshold, setThreshold] = useState(-38);
  const [pause, setPause] = useState(0.5);
  const [padding, setPadding] = useState(0.12);
  const data = useStore((s) => s.data)!;
  const assets = useAssets();
  const [leading, setLeading] = useState(true);
  const ranges = useMemo(() => {
    const all = silences(threshold, pause, padding);
    return leading ? all : all.filter(([a]) => a > 0.01);
  }, [threshold, pause, padding, data, assets, leading]);
  const total = ranges.reduce((n, [a, b]) => n + b - a, 0);
  return (
    <Modal
      title="Remove silences"
      width={480}
      onClose={close}
      footer={
        <>
          <span className="grow panel-note" data-testid="silence-summary">
            {ranges.length} {ranges.length === 1 ? 'pause' : 'pauses'}, {total.toFixed(1)} seconds
          </span>
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!ranges.length}
            onClick={() => {
              let removed = 0;
              edit('Remove silences', (p) => {
                removed = cutRanges(p, ranges, mediaLookup);
              }, { selection: [] });
              close();
              toast(`Removed ${removed.toFixed(1)} seconds of silence. Undo brings them back.`, 'ok');
            }}
          >
            Cut them out
          </Button>
        </>
      }
    >
      <p>Cuts the quiet parts out of your talking clips and closes the gaps.</p>
      <Slider label="Quieter than (dB)" value={threshold} min={-60} max={-20} step={1} onChange={setThreshold} />
      <Slider label="Pauses longer than" value={pause} min={0.2} max={3} step={0.05} digits={2} suffix="s" onChange={setPause} />
      <Slider label="Keep around speech" value={padding} min={0} max={0.6} step={0.01} digits={2} suffix="s" onChange={setPadding} />
      <Toggle label="Also cut silence at the very start" value={leading} onChange={setLeading} />
    </Modal>
  );
}

export function Dialogs() {
  const modal = useStore((s) => s.modal) as ModalState | null;
  const hasData = useStore((s) => !!s.data);
  if (!modal) return null;
  if (modal.type === 'projects') return <ProjectsDialog />;
  if (!hasData) return null;
  switch (modal.type) {
    case 'export':
      return <ExportDialog />;
    case 'settings':
      return <SettingsDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'conflict':
      return <ConflictDialog server={modal.server} />;
    case 'silence':
      return <SilenceDialog />;
    case 'record':
      return <RecordDialog mode={modal.mode} />;
    default:
      return null;
  }
}
