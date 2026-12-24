import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../api.ts';
import * as actions from '../actions.ts';
import * as ops from '../ops.ts';
import { createProject, edit, emit, emptyProject, importFiles, mediaById, openProject, resolveConflict, saveNow, state, toast, useStore } from '../store.ts';
import { peaks } from '../engine/assets.ts';
import { pause, play, player, seek } from '../engine/player.ts';
import { formatTime, projectDuration } from '../../../shared/timeline.ts';
import type { ExportJob, Project } from '../../../shared/types.ts';
import { Button, Modal, Row, Select, Slider, Toggle } from './widgets.tsx';

const close = () => {
  state.dialog = null;
  emit();
};

const size = (b?: number) => (b ? (b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${(b / 1e6).toFixed(1)} MB`) : '');

/* ---------- export ---------- */

function ExportDialog() {
  const s = useStore();
  const p = s.project!;
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [quality, setQuality] = useState('high');
  const [starting, setStarting] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let timer = 0;
    const poll = async () => {
      try {
        const list = await api.exports(p.id);
        if (!alive) return;
        setJobs(list.reverse());
        timer = setTimeout(poll, list.some((j) => j.status === 'queued' || j.status === 'running') ? 500 : 3000) as unknown as number;
      } catch {
        if (alive) timer = setTimeout(poll, 2000) as unknown as number;
      }
    };
    void poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [p.id, starting]);

  const start = async () => {
    setStarting(true);
    setPreview(null);
    try {
      pause();
      await saveNow();
      if (state.saving !== 'saved') throw new Error('The project could not be saved yet, so the export was not started');
      const job = await api.startExport(p.id, quality);
      setJobs((j) => [job, ...j]);
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setStarting(false);
    }
  };
  const empty = projectDuration(p) <= 0;
  const latest = jobs[0];
  return (
    <Modal title="Export video" onClose={close}>
      <p class="muted">{p.width}×{p.height} · {p.fps} fps · {formatTime(projectDuration(p), p.fps, false)} · MP4 (H.264 + AAC)</p>
      <Row label="Quality"><Select value={quality} label="Quality" options={[['high', 'High — best for YouTube'], ['medium', 'Medium — smaller file'], ['small', 'Small — for sharing drafts']]} onChange={setQuality} /></Row>
      <button type="button" class="btn primary wide big" data-testid="start-export" disabled={starting || empty} onClick={() => void start()}>{starting ? 'Starting…' : 'Export'}</button>
      {empty && <p class="hint">Add something to the timeline first.</p>}
      {jobs.length > 0 && <h3>Exports</h3>}
      <div class="exports">
        {jobs.map((j) => (
          <div class={`export ${j.status}`} key={j.id} data-testid="export-job" data-status={j.status}>
            <div class="export-head">
              <strong>{j.name}</strong>
              <span class="muted">{new Date(j.createdAt!).toLocaleTimeString()} {size(j.size)}</span>
              <span class="grow" />
              <span class="status">{j.status === 'running' ? `${Math.floor(j.progress * 100)}%` : j.status}</span>
              {(j.status === 'running' || j.status === 'queued') && <button type="button" class="btn small" onClick={() => api.cancelExport(j.id).then((c) => setJobs((l) => l.map((x) => (x.id === c.id ? c : x)))).catch((e) => toast(e.message, 'error'))}>Cancel</button>}
              {j.status === 'done' && (
                <>
                  <button type="button" class="btn small" onClick={() => setPreview(preview === j.id ? null : j.id)}>Watch</button>
                  <a class="btn small primary" href={`/api/exports/${j.id}/file`} download data-testid="download">Download</a>
                </>
              )}
            </div>
            {(j.status === 'running' || j.status === 'queued') && <progress value={j.progress} max={1} />}
            {j.error && <p class="error">{j.error}</p>}
            {preview === j.id && <video controls autoPlay src={`/api/exports/${j.id}/file`} />}
          </div>
        ))}
      </div>
      {latest && (latest.status === 'running' || latest.status === 'queued') && <p class="hint">You can close this window and keep editing. The export uses the project as it was when you started it.</p>}
    </Modal>
  );
}

/* ---------- projects ---------- */

const NEW_FORMATS: [string, number, number][] = [['YouTube 16:9', 1920, 1080], ['Shorts / Reels 9:16', 1080, 1920], ['Square 1:1', 1080, 1080], ['4K 16:9', 3840, 2160]];

function ProjectsDialog() {
  const s = useStore();
  const [list, setList] = useState<Project[]>([]);
  const [confirm, setConfirm] = useState<string | null>(null);
  const load = () => api.projects().then((l) => setList(l.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))));
  useEffect(() => { void saveNow().then(load); }, []);
  const open = async (id: string) => {
    pause();
    await openProject(id);
    seek(0);
    close();
  };
  const create = async (w: number, h: number) => {
    pause();
    await createProject(emptyProject(`Video ${list.length + 1}`, w, h));
    seek(0);
    close();
  };
  const duplicate = async (p: Project) => {
    const { id, version, updatedAt, ...data } = p;
    await api.createProject({ ...data, name: `${p.name} copy` });
    await load();
  };
  const remove = async (p: Project) => {
    await api.deleteProject(p.id);
    localStorage.removeItem(`cutline.backup.${p.id}`);
    setConfirm(null);
    if (p.id === s.project?.id) {
      const rest = list.filter((x) => x.id !== p.id);
      state.project = null;
      if (rest.length) await openProject(rest[0].id);
      else await createProject(emptyProject('My video'));
    }
    await load();
  };
  return (
    <Modal title="Projects" onClose={close} wide>
      <div class="buttons">
        {NEW_FORMATS.map(([label, w, h]) => <button type="button" class="btn" onClick={() => void create(w, h)}>+ {label}</button>)}
      </div>
      <div class="projects">
        {list.map((p) => (
          <div class={`project ${p.id === s.project?.id ? 'on' : ''}`} key={p.id}>
            <button type="button" class="project-open" onClick={() => void open(p.id)}>
              <strong>{p.name || 'Untitled'}</strong>
              <span class="muted">{p.width}×{p.height} · {formatTime(projectDuration(p), p.fps, false)} · {p.updatedAt ? new Date(p.updatedAt).toLocaleString() : ''}</span>
            </button>
            <button type="button" class="btn small" onClick={() => void duplicate(p)}>Duplicate</button>
            {confirm === p.id
              ? <button type="button" class="btn small danger" onClick={() => void remove(p).catch((e) => toast(e.message, 'error'))}>Really delete?</button>
              : <button type="button" class="btn small" onClick={() => setConfirm(p.id)}>Delete</button>}
          </div>
        ))}
      </div>
    </Modal>
  );
}

/* ---------- silence ---------- */

function SilenceDialog() {
  const s = useStore();
  const p = s.project!;
  const [threshold, setThreshold] = useState(0.04);
  const [minSilence, setMin] = useState(0.5);
  const [padding, setPadding] = useState(0.12);
  const [, tick] = useState(0);
  const chosen = p.clips.filter((c) => s.selection.has(ops.ref('clip', c.id)));
  const targets = (chosen.length ? chosen : p.clips).filter((c) => !c.muted && mediaById(c.mediaId)?.hasAudio);
  const ranges: [number, number][] = [];
  let pending = false;
  for (const c of targets) {
    const pk = peaks(c.mediaId);
    if (!pk) pending = true;
    else ranges.push(...ops.silentRanges(c, pk, { threshold, minSilence, padding }));
  }
  useEffect(() => {
    if (pending) {
      const t = setTimeout(() => tick((n) => n + 1), 500);
      return () => clearTimeout(t);
    }
  });
  const saved = ranges.reduce((n, [a, b]) => n + b - a, 0);
  return (
    <Modal title="Remove silences" onClose={close}>
      <p class="muted">Cuts out the pauses in {chosen.length ? 'the selected clips' : 'all clips'} and closes the gaps. Titles and overlays stay with their moment; music keeps playing.</p>
      <Slider label="Silence is below" value={threshold} min={0.005} max={0.3} step={0.005} format={(v) => `${Math.round(20 * Math.log10(v))} dB`} onChange={setThreshold} />
      <Slider label="At least" value={minSilence} min={0.2} max={3} step={0.05} format={(v) => v.toFixed(2) + 's'} onChange={setMin} />
      <Slider label="Keep around speech" value={padding} min={0} max={0.5} step={0.01} format={(v) => v.toFixed(2) + 's'} onChange={setPadding} />
      <p data-testid="silence-summary">{!targets.length ? 'There are no clips with sound.' : pending ? 'Reading the sound…' : `${ranges.length} pause${ranges.length === 1 ? '' : 's'} found, ${saved.toFixed(1)} s in total.`}</p>
      <button type="button" class="btn primary wide" data-testid="apply-silence" disabled={!ranges.length} onClick={() => {
        edit('Remove silences', (p) => ops.removeRanges(p, ranges));
        close();
        toast(`Removed ${saved.toFixed(1)} seconds of silence`);
      }}>Remove them</button>
    </Modal>
  );
}

/* ---------- recording ---------- */

type Source = 'voice' | 'screen' | 'camera';

function RecordDialog() {
  const [source, setSource] = useState<Source>('voice');
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [monitor, setMonitor] = useState(true);
  const [error, setError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const session = useRef<{ rec: MediaRecorder; streams: MediaStream[]; keep: boolean; at: number } | null>(null);

  useEffect(() => {
    if (!recording) return;
    const t0 = Date.now();
    const id = setInterval(() => setSeconds((Date.now() - t0) / 1000), 200);
    return () => clearInterval(id);
  }, [recording]);
  // Closing the window drops the take.
  useEffect(() => () => {
    const s = session.current;
    if (s && s.rec.state !== 'inactive') {
      s.keep = false;
      s.rec.stop();
    }
  }, []);

  const [asking, setAsking] = useState(false);
  // A stray click or Escape while recording stops and keeps the take instead of losing it.
  const dismiss = () => {
    const s = session.current;
    if (s && s.rec.state !== 'inactive') s.rec.stop();
    else close();
  };

  const begin = async () => {
    setError('');
    setAsking(true);
    try {
      const streams: MediaStream[] = [];
      let stream: MediaStream;
      if (source === 'voice') stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true } });
      else if (source === 'camera') stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: 1920, height: 1080 } });
      else {
        const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        streams.push(screen);
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
        if (mic) streams.push(mic);
        stream = new MediaStream([...screen.getVideoTracks(), ...(mic?.getAudioTracks() ?? [])]);
      }
      streams.push(stream);
      if (video.current) {
        video.current.srcObject = source === 'voice' ? null : stream;
        void video.current.play().catch(() => {});
      }
      const types = source === 'voice' ? ['audio/webm;codecs=opus', 'audio/mp4'] : ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'];
      const rec = new MediaRecorder(stream, { mimeType: types.find((t) => MediaRecorder.isTypeSupported(t)), videoBitsPerSecond: 12_000_000 });
      const chunks: Blob[] = [];
      const current = { rec, streams, keep: true, at: player.time };
      session.current = current;
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        current.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
        if (source === 'voice') pause();
        setRecording(false);
        if (!current.keep) return;
        const ext = rec.mimeType.includes('mp4') ? 'mp4' : 'webm';
        const label = source === 'voice' ? 'Voiceover' : source === 'screen' ? 'Screen recording' : 'Camera';
        const file = new File(chunks, `${label} ${new Date().toLocaleTimeString().replace(/:/g, '.')}.${ext}`, { type: rec.mimeType });
        close();
        const project = state.project?.id;
        const items = await importFiles([file]);
        if (state.project?.id !== project) return toast('You switched projects: the recording is in Media');
        actions.addMedia(items, source === 'voice' ? { lane: 'audio', time: current.at } : undefined);
      };
      stream.getVideoTracks()[0]?.addEventListener('ended', () => rec.state !== 'inactive' && rec.stop());
      rec.start(1000);
      setRecording(true);
      if (source === 'voice' && monitor) void play();
    } catch (e: any) {
      setError(e.name === 'NotAllowedError' ? 'Permission was not given.' : `Recording is not possible: ${e.message}`);
    } finally {
      setAsking(false);
    }
  };

  return (
    <Modal title="Record" onClose={dismiss}>
      <div class="chips">
        {([['voice', 'Voiceover'], ['screen', 'Screen'], ['camera', 'Camera']] as [Source, string][]).map(([id, label]) => (
          <button type="button" class={`chip ${source === id ? 'on' : ''}`} disabled={recording} onClick={() => setSource(id)}>{label}</button>
        ))}
      </div>
      {source !== 'voice' && <video ref={video} muted class="record-preview" />}
      {source === 'voice' && <Toggle label="Play the video while recording (use headphones)" value={monitor} onChange={setMonitor} />}
      {source === 'voice' && <p class="hint">The recording is placed at the playhead.</p>}
      {error && <p class="error">{error}</p>}
      <button type="button" class={`btn wide big ${recording ? 'danger' : 'primary'}`} disabled={asking && !recording} onClick={() => (recording ? session.current!.rec.stop() : void begin())}>
        {recording ? `Stop and keep (${formatTime(seconds, 30, false)})` : asking ? 'Waiting for permission…' : 'Start recording'}
      </button>
    </Modal>
  );
}

/* ---------- shortcuts ---------- */

const SHORTCUTS: [string, [string, string][]][] = [
  ['Playback', [['Space', 'Play or pause'], ['J / K / L', 'Backwards, stop, forwards (press again for faster)'], ['← / →', 'One frame back or forward'], ['⇧← / ⇧→', 'One second back or forward'], ['↑ / ↓', 'Previous or next cut'], ['Home / End', 'Start or end'], ['F', 'Full screen']]],
  ['Editing', [['S or ⌘B', 'Split at playhead'], ['Q / W', 'Trim start / end to playhead'], ['⌫', 'Delete (closes the gap when magnetic)'], ['⇧⌫', 'Delete the other way'], ['⌘C ⌘X ⌘V', 'Copy, cut, paste'], ['⌘D', 'Duplicate'], ['⌘A', 'Select all'], ['Esc', 'Deselect'], [', / .', 'Nudge one frame'], ['⌘Z / ⇧⌘Z', 'Undo / redo']]],
  ['Adding and view', [['T', 'Add a title'], ['M', 'Add a marker'], ['⌘I', 'Import media'], ['⌘E', 'Export'], ['P', 'Magnetic timeline'], ['N', 'Snapping'], ['+ / −', 'Zoom timeline'], ['⇧Z', 'Show whole video'], ['?', 'This list']]],
];

function ShortcutsDialog() {
  return (
    <Modal title="Keyboard shortcuts" onClose={close} wide>
      <div class="shortcuts">
        {SHORTCUTS.map(([group, list]) => (
          <div>
            <h3>{group}</h3>
            {list.map(([k, d]) => <div class="shortcut"><kbd>{k}</kbd><span>{d}</span></div>)}
          </div>
        ))}
      </div>
      <p class="hint">On Windows and Linux use Ctrl in place of ⌘.</p>
    </Modal>
  );
}

export function Dialogs() {
  const s = useStore();
  if (!s.project) return null;
  return (
    <>
      {s.dialog === 'export' && <ExportDialog />}
      {s.dialog === 'projects' && <ProjectsDialog />}
      {s.dialog === 'silence' && <SilenceDialog />}
      {s.dialog === 'record' && <RecordDialog />}
      {s.dialog === 'shortcuts' && <ShortcutsDialog />}
      {s.saving === 'conflict' && (
        <Modal title="This project changed somewhere else" onClose={() => {}}>
          <p>Another tab or program saved a newer version. Which one do you want to keep?</p>
          <div class="buttons">
            <Button title="Keep the version in this tab" label="Keep what I see here" kind="primary" onClick={() => void resolveConflict(true)} />
            <Button title="Load the newer version" label="Load the newer one (undo brings yours back)" onClick={() => void resolveConflict(false)} />
          </div>
        </Modal>
      )}
    </>
  );
}


