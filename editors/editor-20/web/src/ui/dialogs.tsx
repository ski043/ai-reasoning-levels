/** Export, projects, shortcuts, recording and the clip preview. */
import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Copy, Download, Film, ImageDown, Loader2, Mic, Monitor, MonitorSmartphone, Pause, Play, Plus, Square, Trash2, XCircle } from 'lucide-react';
import { api, uploadFile, type ProjectSummary } from '../api.ts';
import { addToTimeline, duration as projectLength, edit, commit, emptyProject, newProject, notify, openProject, registerMedia, saver, store, transport, useEditor, seek } from '../store/editor.ts';
import * as ops from '../store/ops.ts';
import { player } from '../engine/player.ts';
import { peaksOf, stillThumbOf, thumbsOf } from '../engine/assets.ts';
import { useAssets } from './MediaPanel.tsx';
import { Modal, Segmented, Select, Toggle, IconButton, timecode, shortTime } from './controls.tsx';
import { FORMATS, RATES } from './TopBar.tsx';
import { SHORTCUTS } from './keys.ts';
import { toSrt } from './transcribe.ts';
import { sortedClips } from '../../../shared/timeline.ts';
import type { ExportJob, Media } from '../../../shared/types.ts';

const close = () => store.set({ dialog: null });

function download(name: string, content: string | Blob, type = 'text/plain'): void {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type }) : content);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ------------------------------------------------------------ export

/** Say when an export finishes, also while its window is closed. */
const watched = new Set<string>();
function watch(id: string): void {
  if (watched.has(id)) return;
  watched.add(id);
  const tick = async () => {
    try {
      const job = await api.getExport(id);
      if (job.status === 'queued' || job.status === 'running') return void setTimeout(tick, 1000);
      if (store.state.dialog !== 'export') {
        if (job.status === 'done') notify('Your video is ready. Open Export to download it.');
        else if (job.status === 'failed') notify(`Export failed: ${job.error}`, 'error');
      }
      watched.delete(id);
    } catch {
      setTimeout(tick, 2000);
    }
  };
  void tick();
}

function ExportRow({ job, onCancel }: { job: ExportJob; onCancel: () => void }) {
  const running = job.status === 'queued' || job.status === 'running';
  const created = (job as ExportJob & { createdAt?: string; quality?: string }).createdAt;
  return (
    <li className={`export-row ${job.status}`} data-testid="export-row" data-status={job.status}>
      <div className="export-state">
        <strong>{{ queued: 'Waiting to start', running: 'Exporting', done: 'Finished', failed: 'Failed', cancelled: 'Cancelled' }[job.status]}</strong>
        {created && <small>{new Date(created).toLocaleString()}</small>}
        {job.status === 'failed' && <small className="error">{job.error}</small>}
      </div>
      {running && (
        <>
          <progress max={1} value={job.progress} />
          <span className="percent" data-testid="export-percent">{Math.floor(job.progress * 100)}%</span>
          <button type="button" onClick={onCancel}><XCircle size={14} /> Cancel</button>
        </>
      )}
      {job.status === 'done' && <a className="primary" href={`/api/exports/${job.id}/file`} download data-testid="download-link"><Download size={14} /> Download MP4</a>}
    </li>
  );
}

function ExportDialog() {
  const project = useEditor((s) => s.project!);
  const [quality, setQuality] = useState<'high' | 'standard' | 'small'>('standard');
  const [jobs, setJobs] = useState<ExportJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const length = projectLength();

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      let again = 2500;
      try {
        const list = await api.listExports(project.id);
        if (!alive) return;
        setJobs(list.reverse());
        if (list.some((j) => j.status === 'queued' || j.status === 'running')) again = 400;
      } catch { /* try again */ }
      if (alive) timer = setTimeout(poll, again);
    };
    void poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [project.id, busy]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await saver.flush();
      if (saver.dirty) throw new Error('Your latest changes could not be saved yet, so the export was not started');
      const job = await api.startExport(project.id, quality);
      setJobs((j) => [job, ...j]);
      setShown(null);
      watch(job.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const still = async () => {
    try {
      await saver.flush();
      const res = await fetch(`/api/projects/${project.id}/still?t=${transport.time}`);
      if (!res.ok) throw new Error((await res.json()).error);
      download(`${project.name} ${timecode(transport.time, project.fps).replace(/:/g, '-')}.png`, await res.blob());
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const chapters = (project.markers ?? []).length
    ? [{ t: 0, label: 'Intro' }, ...project.markers!].filter((m, i, all) => !(i === 0 && all[1] && all[1].t < 1)).map((m, i) => `${shortTime(i === 0 ? 0 : Math.floor(m.t))} ${m.label}`).join('\n')
    : null;
  const active = jobs.find((j) => j.status === 'running' || j.status === 'queued');
  const latest = jobs.find((j) => j.status === 'done');
  const preview = shown ?? latest?.id;

  return (
    <Modal title="Export video" onClose={close} wide>
      <div className="export-grid">
        <div>
          <dl className="facts">
            <dt>Size</dt><dd>{project.width} × {project.height}</dd>
            <dt>Frame rate</dt><dd>{project.fps} fps</dd>
            <dt>Length</dt><dd>{timecode(length, project.fps)}</dd>
            <dt>Format</dt><dd>MP4 · H.264 · AAC</dd>
          </dl>
          <Segmented label="Quality" value={quality} onChange={setQuality} options={[
            { id: 'high', label: 'Best', title: 'Largest file, for uploading to video sites' },
            { id: 'standard', label: 'Standard', title: 'Very good quality, moderate size' },
            { id: 'small', label: 'Small', title: 'For sending to others' },
          ]} />
          <button type="button" className="primary wide" disabled={busy || length <= 0} onClick={start} data-testid="start-export">
            {busy ? <Loader2 size={15} className="spin" /> : <Film size={15} />} {active ? 'Start another export' : 'Export video'}
          </button>
          {length <= 0 && <p className="note">Add something to the timeline first.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="button-row">
            <button type="button" onClick={still} disabled={length <= 0}><ImageDown size={14} /> Save this frame (PNG)</button>
            {!!project.captions?.length && <button type="button" onClick={() => download(`${project.name}.srt`, toSrt(project.captions!))}><Download size={14} /> Subtitles (.srt)</button>}
          </div>
          {chapters && (
            <div className="chapters">
              <label>Chapters for your video description</label>
              <textarea readOnly rows={Math.min(8, chapters.split('\n').length)} value={chapters} />
              <button type="button" onClick={() => { void navigator.clipboard.writeText(chapters); notify('Chapters copied'); }}><Copy size={14} /> Copy</button>
            </div>
          )}
        </div>
        <div>
          {preview && <video key={preview} className="export-preview" src={`/api/exports/${preview}/file?inline`} controls preload="metadata" />}
          <ul className="export-list">
            {jobs.map((job) => (
              <div key={job.id} onClick={() => job.status === 'done' && setShown(job.id)}>
                <ExportRow job={job} onCancel={async () => {
                  try { await api.cancelExport(job.id); } catch (err) { setError((err as Error).message); }
                }} />
              </div>
            ))}
            {!jobs.length && <p className="empty-hint">The video is made on the server. You can keep editing, or close this page, while it works.</p>}
          </ul>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------ projects

function ProjectCard({ p, current, onChanged }: { p: ProjectSummary; current: boolean; onChanged: () => void }) {
  const media = useEditor((s) => s.media);
  const [confirm, setConfirm] = useState(false);
  useAssets();
  const first = sortedClips(p)[0];
  const m: Media | undefined = first && media[first.mediaId];
  const thumbs = m && thumbsOf(m);
  const still = m && stillThumbOf(m);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0c0c0f';
    ctx.fillRect(0, 0, c.width, c.height);
    const draw = (img: ImageBitmap, sx: number, sy: number, sw: number, sh: number) => {
      const k = Math.min(c.width / sw, c.height / sh);
      ctx.drawImage(img, sx, sy, sw, sh, (c.width - sw * k) / 2, (c.height - sh * k) / 2, sw * k, sh * k);
    };
    if (thumbs) {
      const i = Math.min(thumbs.count - 1, Math.floor(first!.in / thumbs.interval));
      draw(thumbs.image, (i % thumbs.cols) * thumbs.width, Math.floor(i / thumbs.cols) * thumbs.height, thumbs.width, thumbs.height);
    } else if (still) draw(still, 0, 0, still.width, still.height);
  }, [thumbs, still]);
  const open = async () => { if (!current) await openProject(p.id); close(); };
  const length = Math.max(0, ...p.clips.map((c) => c.start + (c.out - c.in) / ((c as any).speed || 1)));
  return (
    <div className={`project-card ${current ? 'current' : ''}`} data-testid="project-card">
      <button type="button" className="project-picture" onClick={open} aria-label={`Open ${p.name}`}><canvas ref={ref} width={320} height={180} />{current && <span className="badge"><Check size={11} /> Open</span>}</button>
      <div className="project-meta">
        <button type="button" className="project-title" onClick={open}>{p.name || 'Untitled video'}</button>
        <small>{p.width}×{p.height} · {shortTime(length)}{p.updatedAt ? ` · ${new Date(p.updatedAt).toLocaleDateString()}` : ''}</small>
      </div>
      <div className="project-actions">
        <IconButton title="Duplicate" onClick={async () => {
          try {
            if (current) await saver.flush();
            const { id: _i, version: _v, updatedAt: _u, ...data } = await api.getProject(p.id) as ProjectSummary;
            await api.createProject({ ...data, name: `${data.name} copy`.slice(0, 200) });
            onChanged();
          } catch (err) { notify((err as Error).message, 'error'); }
        }}><Copy size={14} /></IconButton>
        {confirm ? (
          <button type="button" className="danger" onBlur={() => setConfirm(false)} autoFocus onClick={async () => {
            try {
              await api.deleteProject(p.id);
              localStorage.removeItem(`kerf.draft.${p.id}`);
              if (current) {
                saver.detach();
                const rest = await api.listProjects();
                if (rest.length) await openProject(rest[rest.length - 1]!.id);
                else await newProject();
              }
              onChanged();
            } catch (err) { notify((err as Error).message, 'error'); }
          }}>Delete for good</button>
        ) : <IconButton title="Delete project" onClick={() => setConfirm(true)}><Trash2 size={14} /></IconButton>}
      </div>
    </div>
  );
}

function ProjectsDialog() {
  const currentId = useEditor((s) => s.project?.id);
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [turn, setTurn] = useState(0);
  const [name, setName] = useState('');
  const [format, setFormat] = useState('1920x1080');
  const [fps, setFps] = useState('30');
  useEffect(() => {
    void saver.flush().then(() => api.listProjects()).then((p) => setList(p.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')))).catch((e) => notify(e.message, 'error'));
  }, [turn, currentId]);
  const create = async () => {
    const [w, h] = format.split('x').map(Number);
    try {
      await newProject(emptyProject(name.trim() || 'Untitled video', w, h, Number(fps)));
      close();
    } catch (err) { notify((err as Error).message, 'error'); }
  };
  return (
    <Modal title="Projects" onClose={close} wide>
      <div className="new-project">
        <input aria-label="Name of the new project" placeholder="Name of a new video" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void create(); }} />
        <Select label="Format" value={format} onChange={setFormat} options={FORMATS} />
        <Select label="Frames" value={fps} onChange={setFps} options={RATES.map((r) => ({ id: String(r), label: `${r} fps` }))} />
        <button type="button" className="primary" onClick={create} data-testid="new-project"><Plus size={15} /> New project</button>
      </div>
      <div className="project-grid">
        {list?.map((p) => <ProjectCard key={p.id} p={p} current={p.id === currentId} onChanged={() => setTurn((t) => t + 1)} />)}
        {!list && <Loader2 size={20} className="spin" />}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------ shortcuts

function ShortcutsDialog() {
  return (
    <Modal title="Keyboard shortcuts" onClose={close} wide>
      <div className="shortcut-grid">
        {SHORTCUTS.map((g) => (
          <section key={g.group}>
            <h3>{g.group}</h3>
            {g.keys.map(([k, what]) => <div key={k}><kbd>{k}</kbd><span>{what}</span></div>)}
          </section>
        ))}
      </div>
      <p className="note">On the timeline: drag the edges to trim, the dots in the corners to fade, the line to set the volume. ⌘/Ctrl + scroll zooms. Drag the ruler with ⇧ to mark a range.</p>
    </Modal>
  );
}

// ------------------------------------------------------------ recording

const pickType = (types: string[]) => types.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';

interface Take { blob: Blob; name: string }

/** Record a stream into one file. */
function recorder(stream: MediaStream, types: string[]): { stop: () => Promise<Blob>; rec: MediaRecorder } {
  const type = pickType(types);
  const rec = new MediaRecorder(stream, { mimeType: type || undefined, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<Blob>((resolve) => { rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType })); });
  return { rec, stop: () => { if (rec.state !== 'inactive') rec.stop(); return done; } };
}

const extensionOf = (blob: Blob) => (blob.type.includes('mp4') ? 'mp4' : blob.type.includes('ogg') ? 'ogg' : 'webm');

async function upload(take: Take, onProgress: (p: number) => void): Promise<Media> {
  const media = await uploadFile(take.blob, take.name, onProgress).done;
  registerMedia(media);
  return media;
}

function RecordDialog({ kind }: { kind: 'voice' | 'screen' }) {
  const [source, setSource] = useState<'screen' | 'camera' | 'both'>('screen');
  const [mic, setMic] = useState(true);
  const [follow, setFollow] = useState(true);
  const [state, setState] = useState<'idle' | 'asking' | 'countdown' | 'recording' | 'saving'>('idle');
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const live = useRef<{ streams: MediaStream[]; takes: Array<{ stop: () => Promise<Blob>; rec: MediaRecorder; role: 'main' | 'camera' }>; at: number; timer?: ReturnType<typeof setInterval>; meter?: number; ctx?: AudioContext; cancelled: boolean }>({ streams: [], takes: [], at: 0, cancelled: false });

  const release = () => {
    const l = live.current;
    clearInterval(l.timer);
    cancelAnimationFrame(l.meter ?? 0);
    void l.ctx?.close().catch(() => {});
    l.ctx = undefined;
    for (const s of l.streams) for (const t of s.getTracks()) t.stop();
    l.streams = [];
    player.pause();
  };
  useEffect(() => () => { live.current.cancelled = true; release(); }, []);

  const meter = (stream: MediaStream) => {
    const ctx = new AudioContext();
    live.current.ctx = ctx;
    const analyser = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    const tick = () => {
      analyser.getFloatTimeDomainData(data);
      setLevel(Math.min(1, Math.max(...data.map(Math.abs)) * 1.4));
      live.current.meter = requestAnimationFrame(tick);
    };
    tick();
  };

  const begin = async () => {
    setError(null);
    const l = live.current;
    l.cancelled = false;
    l.takes = [];
    setState('asking');
    try {
      const audioConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
      if (kind === 'voice') {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        l.streams = [stream];
        meter(stream);
      } else {
        let screen: MediaStream | null = null;
        let cam: MediaStream | null = null;
        if (source !== 'camera') { screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true }); l.streams.push(screen); }
        if (source !== 'screen' || mic) {
          cam = await navigator.mediaDevices.getUserMedia({ video: source !== 'screen' ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : false, audio: mic ? audioConstraints : false });
          l.streams.push(cam);
        }
        const shownStream = screen ?? cam!;
        if (video.current) { video.current.srcObject = new MediaStream(shownStream.getVideoTracks()); void video.current.play(); }
        if (cam?.getAudioTracks().length) meter(cam);
      }
      if (l.cancelled) return release();
      setState('countdown');
      for (let n = 3; n > 0; n--) {
        setCount(n);
        await new Promise((r) => setTimeout(r, 800));
        if (l.cancelled) return release();
      }
      const videoTypes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
      if (kind === 'voice') l.takes = [{ ...recorder(l.streams[0]!, ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']), role: 'main' }];
      else {
        const [first, second] = l.streams;
        if (source === 'screen') {
          const tracks = [...first!.getVideoTracks(), ...(second?.getAudioTracks() ?? first!.getAudioTracks())];
          l.takes = [{ ...recorder(new MediaStream(tracks), videoTypes), role: 'main' }];
        } else if (source === 'camera') l.takes = [{ ...recorder(first!, videoTypes), role: 'main' }];
        else l.takes = [{ ...recorder(first!, videoTypes), role: 'main' }, { ...recorder(second!, videoTypes), role: 'camera' }];
      }
      l.at = transport.time;
      for (const t of l.takes) t.rec.start(1000);
      if (kind === 'voice' && follow && projectLength() > l.at) store.set({ playing: true });
      // The browser's own "stop sharing" button ends the recording too.
      l.streams[0]?.getVideoTracks()[0]?.addEventListener('ended', () => void finish());
      const began = performance.now();
      l.timer = setInterval(() => setSeconds((performance.now() - began) / 1000), 200);
      setState('recording');
    } catch (err) {
      release();
      setState('idle');
      const name = (err as Error).name;
      setError(name === 'NotAllowedError' ? 'The browser did not allow recording. Allow access and try again.' : name === 'NotFoundError' ? 'No microphone or camera was found.' : (err as Error).message);
    }
  };

  const finishing = useRef(false);
  const finish = async () => {
    const l = live.current;
    if (finishing.current || !l.takes.length) return;
    finishing.current = true;
    setState('saving');
    player.pause();
    const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.');
    const results = await Promise.all(l.takes.map(async (t) => ({ role: t.role, blob: await t.stop() })));
    release();
    try {
      let at = l.at;
      for (const r of results) {
        const label = kind === 'voice' ? 'Voiceover' : r.role === 'camera' || source === 'camera' ? 'Camera' : 'Screen';
        const media = await upload({ blob: r.blob, name: `${label} ${stamp}.${extensionOf(r.blob)}` }, () => {});
        if (kind === 'voice') addToTimeline(media.id, { target: 'audio', at });
        else if (r.role === 'camera') {
          // The camera sits as a round picture in the corner of the screen recording.
          addToTimeline(media.id, { target: 'overlay', at });
          const ref = store.state.selection[0];
          const p = store.state.project!;
          if (ref) {
            const side = Math.min(p.width, p.height) * 0.3;
            edit((d) => ops.patch(d, ref, { muted: false, mask: { shape: 'circle' }, border: { color: '#ffffff', width: 0.004 }, fit: 'cover', transform: { scale: side / p.width, x: 0.5 - side / p.width / 2 - 0.025, y: 0.5 - side / p.height / 2 - 0.04 } }));
            commit();
          }
        } else {
          at = ops.mainEnd(store.state.project!);
          addToTimeline(media.id, {});
          seek(at);
        }
      }
      notify(kind === 'voice' ? 'Voiceover added to the timeline' : 'Recording added to the timeline');
      close();
    } catch (err) {
      setError((err as Error).message);
      for (const r of results) download(`recording.${extensionOf(r.blob)}`, r.blob);
      setState('idle');
    } finally {
      finishing.current = false;
    }
  };

  return (
    <Modal title={kind === 'voice' ? 'Record a voiceover' : 'Record screen or camera'} onClose={() => { if (state !== 'saving') { live.current.cancelled = true; close(); } }}>
      {kind === 'screen' && (
        <>
          {state === 'idle' && (
            <>
              <Segmented label="Source" value={source} onChange={setSource} options={[
                { id: 'screen', label: <><Monitor size={14} /> Screen</> }, { id: 'camera', label: <><Camera size={14} /> Camera</> }, { id: 'both', label: <><MonitorSmartphone size={14} /> Both</> },
              ]} />
              <Toggle label="Record the microphone" checked={mic} onChange={setMic} />
            </>
          )}
          <video ref={video} className="record-preview" muted playsInline />
        </>
      )}
      {kind === 'voice' && state === 'idle' && (
        <>
          <p>Speak while your video plays. The recording starts at the playhead ({timecode(transport.time, store.state.project?.fps ?? 30)}).</p>
          <Toggle label="Play the video while recording (use headphones)" checked={follow} onChange={setFollow} />
        </>
      )}
      {state === 'asking' && <p><Loader2 size={15} className="spin" /> Waiting for your permission. Allow access in the box your browser shows.</p>}
      {(state === 'countdown' || state === 'recording') && <div className="level"><i style={{ width: `${level * 100}%` }} /></div>}
      {state === 'countdown' && <div className="countdown">{count}</div>}
      {state === 'recording' && <div className="recording-time"><i /> Recording {shortTime(seconds)}</div>}
      {state === 'saving' && <p><Loader2 size={15} className="spin" /> Saving the recording…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {state === 'idle' && <button type="button" className="primary wide" onClick={begin}><Mic size={15} /> Start recording</button>}
      {state === 'recording' && <button type="button" className="primary wide" onClick={finish}><Square size={15} /> Stop and add to the timeline</button>}
    </Modal>
  );
}

// ------------------------------------------------------------ preview of one file, to pick a part of it

function SourceDialog({ id }: { id: string }) {
  const media = useEditor((s) => s.media[id]);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const length = media?.duration ?? 0;
  const [range, setRange] = useState<[number, number]>([0, length]);
  useAssets();
  const peaks = media?.type === 'audio' ? peaksOf(media) : undefined;
  const done = () => store.set({ sourceMedia: null });
  const master = () => (media?.type === 'video' ? video.current : audio.current);

  useEffect(() => {
    if (!wave.current || !peaks) return;
    const c = wave.current;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#3ecf9a';
    for (let x = 0; x < c.width; x += 3) {
      let max = 0;
      for (let i = Math.floor((x / c.width) * peaks.length); i < ((x + 3) / c.width) * peaks.length && i < peaks.length; i++) max = Math.max(max, peaks[i]!);
      const h = Math.max(1, (max / 255) * c.height);
      ctx.fillRect(x, (c.height - h) / 2, 2, h);
    }
  }, [peaks]);

  const toggle = () => {
    const m = master();
    if (!m) return;
    if (m.paused) void m.play(); else m.pause();
  };
  const jump = (t: number) => {
    const at = Math.max(0, Math.min(length, t));
    setTime(at);
    if (video.current) video.current.currentTime = at;
    if (audio.current) audio.current.currentTime = at;
  };

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const m = master();
      if (m && !m.paused) {
        setTime(m.currentTime);
        const a = audio.current;
        if (a && m !== a && Math.abs(a.currentTime - m.currentTime) > 0.08) a.currentTime = m.currentTime;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [media?.type]);

  if (!media) return null;
  const add = (target: 'main' | 'overlay' | 'audio', append?: boolean) => {
    const part: [number, number] | undefined = media.type === 'image' ? undefined : range;
    addToTimeline(media.id, append ? { target, range: part } : { target, range: part, at: transport.time });
    done();
  };
  const keys = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); toggle(); }
    else if (k === 'i') setRange([time, Math.max(range[1], time + 0.1)]);
    else if (k === 'o') setRange([Math.min(range[0], Math.max(0, time - 0.1)), time]);
    else if (k === 'arrowleft') { e.preventDefault(); jump(time - (e.shiftKey ? 1 : 1 / (media.fps ?? 30))); }
    else if (k === 'arrowright') { e.preventDefault(); jump(time + (e.shiftKey ? 1 : 1 / (media.fps ?? 30))); }
  };
  const pct = (t: number) => `${length ? (t / length) * 100 : 0}%`;

  return (
    <Modal title={media.name} onClose={done} wide>
      <div className="source" onKeyDown={keys} tabIndex={0} ref={box}>
        {media.type === 'image' && <img src={`/api/media/${media.id}/proxy`} alt={media.name} />}
        {media.type === 'video' && (
          <video ref={video} src={`/api/media/${media.id}/proxy`} muted playsInline preload="auto" onClick={toggle}
            onPlay={() => { setPlaying(true); if (audio.current) { audio.current.currentTime = video.current!.currentTime; void audio.current.play(); } }}
            onPause={() => { setPlaying(false); audio.current?.pause(); }} />
        )}
        {media.type === 'audio' && <canvas ref={wave} width={800} height={140} onClick={toggle} />}
        {media.type !== 'image' && media.hasAudio && (
          <audio ref={audio} src={`/api/media/${media.id}/sound`} preload="auto"
            onPlay={() => media.type === 'audio' && setPlaying(true)} onPause={() => media.type === 'audio' && setPlaying(false)} />
        )}
        {media.type !== 'image' && (
          <>
            <div className="source-bar" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); jump(((e.clientX - r.left) / r.width) * length); }}
              onPointerMove={(e) => { if (e.buttons) { const r = e.currentTarget.getBoundingClientRect(); jump(((e.clientX - r.left) / r.width) * length); } }}>
              <div className="source-range" style={{ left: pct(range[0]), width: pct(range[1] - range[0]) }} />
              <div className="source-head" style={{ left: pct(time) }} />
            </div>
            <div className="button-row">
              <IconButton title="Play or pause (Space)" onClick={toggle}>{playing ? <Pause size={16} /> : <Play size={16} />}</IconButton>
              <span className="time">{timecode(time, media.fps ?? 30)}</span>
              <button type="button" onClick={() => setRange([time, Math.max(range[1], time + 0.1)])}>Set start (I)</button>
              <button type="button" onClick={() => setRange([Math.min(range[0], Math.max(0, time - 0.1)), time])}>Set end (O)</button>
              <button type="button" onClick={() => setRange([0, length])}>Whole file</button>
              <span className="time">Selected: {shortTime(range[1] - range[0])}</span>
            </div>
          </>
        )}
        <div className="button-row end">
          {media.type !== 'audio' && (
            <>
              <button type="button" onClick={() => add('overlay')}>Add as overlay</button>
              <button type="button" onClick={() => add('main')}>Insert at playhead</button>
              <button type="button" className="primary" onClick={() => add('main', true)}>Add to the end</button>
            </>
          )}
          {media.hasAudio && media.type === 'video' && <button type="button" onClick={() => add('audio')}>Add only its sound</button>}
          {media.type === 'audio' && <button type="button" className="primary" onClick={() => add('audio')}>Add at playhead</button>}
        </div>
      </div>
    </Modal>
  );
}

export function Dialogs() {
  const { dialog, source } = useEditor((s) => ({ dialog: s.dialog, source: s.sourceMedia }));
  return (
    <>
      {dialog === 'export' && <ExportDialog />}
      {dialog === 'projects' && <ProjectsDialog />}
      {dialog === 'shortcuts' && <ShortcutsDialog />}
      {dialog === 'record-voice' && <RecordDialog kind="voice" />}
      {dialog === 'record-screen' && <RecordDialog kind="screen" />}
      {source && <SourceDialog id={source} />}
    </>
  );
}
