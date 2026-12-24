import { useEffect, useRef, useState } from 'react';
import { Camera, Mic, MonitorUp, RotateCcw, Square, TriangleAlert } from 'lucide-react';
import type { MediaItem } from '../../../shared/model/types.ts';
import { clipLength } from '../../../shared/timeline/clip.ts';
import { formatDuration, roundTime } from '../../../shared/timeline/time.ts';
import { player } from '../engine/index.ts';
import * as ops from '../edit/ops.ts';
import { mainEnd } from '../edit/model.ts';
import { canRecord, canRecordScreen, deviceProblem, meterOf, record, type Recorder } from '../lib/recorder.ts';
import type { Tape } from '../lib/tape.ts';
import { sleep } from '../lib/util.ts';
import { addToTimeline, announceFormat } from '../state/actions.ts';
import { closeDialog, doc, edit, mode, select, store, toast } from '../state/editor.ts';
import { importFiles, keepForLater } from '../state/library.ts';
import { zoomToFit } from '../timeline/view.ts';
import { Button, Sheet, Spinner, Switch } from '../ui/kit.tsx';

/** Records the camera, the screen, or both at once, and puts the result on the timeline. */

type Phase = 'setup' | 'count' | 'live' | 'review' | 'saving';
interface Take { what: 'camera' | 'screen'; url: string; data: Blob; name: string; tape: Tape; startedAt: number; seconds: number; width: number; height: number }

const stopAll = (stream: MediaStream | null): void => stream?.getTracks().forEach((t) => t.stop());

export function CaptureSheet({ what }: { what: 'camera' | 'screen' }) {
  const [phase, setPhase] = useState<Phase>('setup');
  const [problem, setProblem] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [camera, setCamera] = useState('');
  const [mic, setMic] = useState('');
  const [sound, setSound] = useState(true);
  const [corner, setCorner] = useState(false);
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(0);
  const [takes, setTakes] = useState<Take[]>([]);
  const [sure, setSure] = useState(false);
  const [streams, setStreams] = useState<{ camera: MediaStream | null; screen: MediaStream | null; mic: MediaStream | null }>({ camera: null, screen: null, mic: null });
  const open = useRef(streams);
  open.current = streams;
  const recorders = useRef<{ what: 'camera' | 'screen'; recorder: Recorder; size: { width: number; height: number } }[]>([]);
  const mixer = useRef<AudioContext | null>(null);
  const now = useRef(phase);
  now.current = phase;
  const wantsCamera = what === 'camera' || corner;
  const secure = canRecord() && (what === 'camera' || canRecordScreen());

  useEffect(() => { player.pause(); }, []);
  useEffect(() => () => { for (const s of Object.values(open.current)) stopAll(s); void mixer.current?.close(); for (const { recorder: r } of recorders.current) void r.stop().then(() => keepForLater(r.tape)); document.title = 'Kerf'; }, []);
  useEffect(() => () => { for (const t of takes) URL.revokeObjectURL(t.url); }, [takes]);

  // ---- camera and microphone, as soon as they are wanted ----
  useEffect(() => {
    if (!secure || phase !== 'setup') return;
    let gone = false;
    const get = async () => {
      setProblem('');
      if (wantsCamera) {
        try {
          const made = await navigator.mediaDevices.getUserMedia({ video: { ...(camera ? { deviceId: { ideal: camera } } : {}), width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
          if (gone) { stopAll(made); return; }
          setStreams((s) => { stopAll(s.camera); return { ...s, camera: made }; });
        } catch (error) { if (!gone) setProblem(deviceProblem(error, 'camera')); }
      } else setStreams((s) => { stopAll(s.camera); return { ...s, camera: null }; });
      const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (!gone) setDevices(all);
    };
    void get();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsCamera, camera, secure]);
  useEffect(() => {
    if (!secure || phase !== 'setup') return;
    let gone = false;
    const get = async () => {
      if (!sound) { setStreams((s) => { stopAll(s.mic); return { ...s, mic: null }; }); return; }
      try {
        const made = await navigator.mediaDevices.getUserMedia({ audio: { ...(mic ? { deviceId: { ideal: mic } } : {}), echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        if (gone) { stopAll(made); return; }
        setStreams((s) => { stopAll(s.mic); return { ...s, mic: made }; });
        const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        if (!gone) setDevices(all);
      } catch (error) { if (!gone) { setSound(false); toast(deviceProblem(error, 'microphone'), 'bad'); } }
    };
    void get();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sound, mic, secure]);

  const chooseScreen = async (): Promise<MediaStream | null> => {
    try {
      const made = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 60 } }, audio: true });
      setProblem('');
      setStreams((s) => { stopAll(s.screen); return { ...s, screen: made }; });
      made.getVideoTracks()[0].addEventListener('ended', () => {
        // “Stop sharing” of the browser ends the recording too.
        if (now.current === 'live') void stop();
        else setStreams((s) => (s.screen === made ? { ...s, screen: null } : s));
      });
      return made;
    } catch (error) { setProblem(deviceProblem(error, 'screen')); return null; }
  };

  /** Video of one source with the sounds that belong to it. */
  const withSound = (picture: MediaStream, sounds: (MediaStream | null)[]): MediaStream => {
    const tracks = sounds.flatMap((s) => s?.getAudioTracks() ?? []).filter((t) => t.readyState === 'live');
    if (tracks.length <= 1) return new MediaStream([...picture.getVideoTracks(), ...tracks]);
    const context = mixer.current ??= new AudioContext({ sampleRate: 48000 });
    void context.resume();
    const out = context.createMediaStreamDestination();
    for (const t of tracks) context.createMediaStreamSource(new MediaStream([t])).connect(out);
    return new MediaStream([...picture.getVideoTracks(), ...out.stream.getAudioTracks()]);
  };

  const start = async () => {
    if (what === 'screen' && !open.current.screen && !(await chooseScreen())) return;
    setPhase('count');
    for (let n = 3; n > 0; n--) {
      setCount(n);
      await sleep(800);
      if (now.current !== 'count') return;
    }
    const s = open.current;
    try {
      const list: { what: 'camera' | 'screen'; stream: MediaStream }[] = [];
      if (what === 'screen' && s.screen) list.push({ what: 'screen', stream: withSound(s.screen, corner && s.camera ? [s.screen] : [s.screen, s.mic]) });
      if (wantsCamera && s.camera) list.push({ what: 'camera', stream: withSound(s.camera, [s.mic]) });
      if (list.length === 0) throw new Error('There is no picture to record.');
      const stamp = new Date().toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(/[/\\:]/g, '.');
      recorders.current = await Promise.all(list.map(async (l) => {
        const { width = 1280, height = 720 } = l.stream.getVideoTracks()[0].getSettings();
        return { what: l.what, size: { width, height }, recorder: await record(l.stream, 'picture', `${l.what === 'camera' ? 'Camera' : 'Screen'} ${stamp}`) };
      }));
      setSeconds(0);
      setPhase('live');
    } catch (error) { toast((error as Error).message, 'bad'); setPhase('setup'); }
  };

  const stop = async () => {
    if (now.current === 'count') { setPhase('setup'); return; }
    if (recorders.current.length === 0) return;
    const list = recorders.current;
    recorders.current = [];
    now.current = 'review';
    const made = await Promise.all(list.map(async ({ what, size, recorder: { name, tape, startedAt, stop: end } }) => {
      const seconds = (performance.now() - startedAt) / 1000;
      const data = await end();
      return { what, data, url: URL.createObjectURL(data), name, tape, startedAt, seconds, ...size };
    }));
    setTakes(made);
    setPhase('review');
    document.title = 'Kerf';
  };

  useEffect(() => {
    if (phase !== 'live') return;
    const timer = setInterval(() => {
      const first = recorders.current[0];
      if (!first) return;
      const s = (performance.now() - first.recorder.startedAt) / 1000;
      setSeconds(s);
      document.title = `● ${formatDuration(s, 0)} Kerf`;
    }, 200);
    return () => clearInterval(timer);
  }, [phase]);

  /** A long recording is not thrown away by a single click. */
  const again = () => {
    if (!sure && takes.some((t) => t.seconds > 20)) { setSure(true); setTimeout(() => setSure(false), 4000); return; }
    setSure(false);
    for (const t of takes) void t.tape.forget();
    setTakes([]); if (what === 'screen' && open.current.screen?.getVideoTracks()[0]?.readyState !== 'live') setStreams((s) => ({ ...s, screen: null })); setPhase('setup'); };

  const use = async (onto: 'timeline' | 'library') => {
    setPhase('saving');
    const media = await importFiles(takes);
    if (media.length < takes.length) {
      for (const t of takes) keepForLater(t.tape);
      closeDialog();
      toast('The recording is kept in this browser. It comes into your library as soon as the server can be reached.');
      return;
    }
    closeDialog();
    if (onto === 'library') { store.set({ panel: 'media', panelOpen: true }); toast('The recording is in your library.', 'good'); return; }
    if (media.length === 1) addToTimeline(media, 'end');
    else placeBoth(media[0], media[1], (takes[1].startedAt - takes[0].startedAt) / 1000);
  };

  const cameras = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
  const mics = devices.filter((d) => d.kind === 'audioinput' && d.deviceId);
  const live = phase === 'live' || phase === 'count';
  const main = what === 'camera' ? streams.camera : streams.screen;
  return (
    <Sheet title={what === 'camera' ? 'Record the camera' : 'Record the screen'} width={720} className="capture" onClose={() => { if (phase === 'live') void stop(); else if (phase === 'review') void use('library'); else if (phase !== 'saving') closeDialog(); }}
      footer={!secure ? undefined : phase === 'review' ? (
        <><Button kind={sure ? 'danger' : undefined} onClick={again}><RotateCcw size={14} />{sure ? 'Throw it away?' : 'Again'}</Button><span className="grow" /><Button onClick={() => void use('library')}>Only keep it in the library</Button><Button kind="main" onClick={() => void use('timeline')}>Add to the timeline</Button></>
      ) : phase === 'saving' ? <><span className="grow quiet">Sending the recording to the server…</span><Spinner /></> : (
        <>
          <span className="grow quiet">{phase === 'live' ? <span className="mono time">{formatDuration(seconds)}</span> : phase === 'count' ? 'Get ready' : what === 'screen' && !streams.screen ? 'The browser asks which screen or window to use.' : ''}</span>
          {live ? <Button kind="danger" onClick={() => void stop()}><Square size={13} fill="currentColor" />Stop</Button>
            : <Button kind="main" disabled={what === 'camera' && !streams.camera} onClick={() => void start()}><i className="recdot" />Record</Button>}
        </>
      )}>
      {!secure ? <div className="empty"><TriangleAlert size={22} /><strong>Recording is not possible here</strong>Browsers only allow it at a safe address. Open the editor through localhost or https, in a current desktop browser.</div> : (
        <>
          <div className="screenbox">
            {phase === 'review' || phase === 'saving' ? takes.map((t, i) => <Review key={t.url} take={t} small={i > 0} />) : (
              <>
                {main ? <Live stream={main} mirrored={what === 'camera'} /> : <div className="empty">{what === 'camera' ? <Camera size={26} /> : <MonitorUp size={26} />}{problem ? <strong>{problem}</strong> : what === 'camera' ? <Spinner /> : <Button onClick={() => void chooseScreen()}>Choose a screen or window</Button>}</div>}
                {what === 'screen' && corner && streams.camera && <div className="cornercam"><Live stream={streams.camera} mirrored /></div>}
                {phase === 'count' && <b key={count} className="countdown">{count}</b>}
              </>
            )}
          </div>
          {phase === 'setup' && (
            <div className="setuprows">
              {what === 'screen' && <div className="line"><Camera size={15} /><span className="grow">Camera in the corner</span><Switch label="Camera in the corner" value={corner} onChange={setCorner} /></div>}
              {wantsCamera && cameras.length > 1 && <Pick icon={<Camera size={15} />} label="Camera" list={cameras} value={camera || (streams.camera?.getVideoTracks()[0]?.getSettings().deviceId ?? '')} onChange={setCamera} />}
              <div className="line"><Mic size={15} /><span className="grow">Microphone</span>{streams.mic && <Level stream={streams.mic} />}<Switch label="Microphone" value={sound} onChange={setSound} /></div>
              {sound && mics.length > 1 && <Pick icon={<span />} label="Microphone" list={mics} value={mic || (streams.mic?.getAudioTracks()[0]?.getSettings().deviceId ?? '')} onChange={setMic} />}
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

/** The screen fills the picture, the camera sits in a corner above it. Both start at the same moment. */
function placeBoth(screen: MediaItem, camera: MediaItem, later: number): void {
  const before = doc();
  let made: string[] = [];
  edit('Add recording', (p) => {
    const at = mainEnd(p);
    const main = ops.clipFrom(p, screen, 0, { in: Math.max(0, later), out: screen.duration ?? 1 });
    const first = ops.insertMain(p, [main], at, mode());
    const placed = first.project.clips.find((c) => c.id === main.id)!;
    const from = Math.max(0, -later);
    const over = ops.clipFrom(first.project, camera, placed.start, { in: from, out: Math.min(camera.duration ?? 1, from + clipLength(placed)) });
    const ratio = (camera.width ?? 16) / (camera.height ?? 9);
    const scale = 0.27;
    // A picture is made as large as the frame allows. Half of what is left after scaling, plus a margin, is its place.
    const frame = p.width / p.height;
    const half = { x: ((ratio >= frame ? 1 : ratio / frame) * scale) / 2, y: ((ratio >= frame ? frame / ratio : 1) * scale) / 2 };
    const added = ops.addItem(first.project, 'overlays', { ...over, scale, x: roundTime(1 - 0.04 / frame - half.x), y: roundTime(0.96 - half.y), radius: 0.03, shadow: { size: 0.25, opacity: 0.45 } });
    made = [...first.ids, ...added.ids];
    return added.project;
  });
  select(made);
  announceFormat(before);
  if (before.clips.length === 0) setTimeout(zoomToFit, 0);
}

function Live({ stream, mirrored }: { stream: MediaStream; mirrored?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { ref.current!.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay muted playsInline className={mirrored ? 'mirrored' : undefined} />;
}

function Review({ take, small }: { take: Take; small: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  // Fresh recordings do not know their length until the end was read once.
  const repair = () => { const v = ref.current!; if (Number.isFinite(v.duration)) return; v.addEventListener('timeupdate', () => { v.currentTime = 0; }, { once: true }); v.currentTime = 1e9; };
  return <div className={small ? 'cornercam' : undefined}><video ref={ref} src={take.url} controls={!small} muted={small} playsInline onLoadedMetadata={repair} /></div>;
}

function Level({ stream }: { stream: MediaStream }) {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const meter = meterOf(stream);
    let frame = 0;
    let shown = 0;
    const draw = () => { frame = requestAnimationFrame(draw); shown = Math.max(meter.level(), shown * 0.93); if (bar.current) bar.current.style.transform = `scaleX(${shown})`; };
    draw();
    return () => { cancelAnimationFrame(frame); meter.close(); };
  }, [stream]);
  return <span className="miclevel" aria-hidden="true"><i ref={bar} /></span>;
}

function Pick({ icon, label, list, value, onChange }: { icon: React.ReactNode; label: string; list: MediaDeviceInfo[]; value: string; onChange: (id: string) => void }) {
  return <div className="line">{icon}<select className="field" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{list.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || label}</option>)}</select></div>;
}
