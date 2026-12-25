// Screen and camera recording. Both at once gives a screen video with the camera as a
// picture-in-picture on top of it.
import { LoaderCircle, Monitor, Pause, Play, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../../state/store.ts';
import { confirmDialog } from '../common/Confirm.tsx';
import { Modal } from '../common/Modal.tsx';
import { Segmented, Select, Toggle } from '../common/fields.tsx';
import { clock, fileSize } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';
import { closeDialog, openTab, useUi } from '../uiStore.ts';
import type { RecordMode } from '../uiStore.ts';
import { Boundary } from './Boundary.tsx';
import { SILENT, captureBlocked, captureError, levelMeter, startTake, stopStream, takeFile } from './capture.ts';
import type { Take } from './capture.ts';
import { keepTake, saveTake, startRecording } from './takes.ts';
import type { Recording, TakeFile } from './takes.ts';

type Phase = 'setup' | 'countdown' | 'recording' | 'saving';
type Role = 'screen' | 'camera';

/** a part of a long recording ends before the server's limit of 2 GB per file */
const PART_BYTES = 1.5 * 1024 ** 3;
/** so long without a sound while recording is worth a warning, ms */
const QUIET = 6000;

interface Device {
  id: string;
  label: string;
}

function LiveView({ stream, className }: { stream: MediaStream | null; className: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} className={className} autoPlay muted playsInline />;
}

async function devices(kind: 'videoinput' | 'audioinput', name: string): Promise<Device[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === kind && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `${name} ${i + 1}` }));
}

/** true while the dialog holds a recording that closing the page would lose */
export const recorderBusy = { on: false };

export function Recorder() {
  return (
    <Boundary
      fallback={(_, error) => (
        <Modal title="Recording ran into a problem" onClose={closeDialog} width={420} footer={<button className="btn large" onClick={closeDialog}>Close</button>}>
          <p>{error.message}</p>
          <p>The editor and your video are fine. Anything already recorded is offered again at the top of the page.</p>
        </Modal>
      )}
    >
      <RecorderDialog />
    </Boundary>
  );
}

function RecorderDialog() {
  const mode = useUi((s) => s.recordMode);
  const wantsScreen = mode === 'screen' || mode === 'both';
  const wantsCamera = mode === 'camera' || mode === 'both';
  const blocked = captureBlocked();
  const [screen, setScreen] = useState<MediaStream | null>(null);
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [mic, setMic] = useState<MediaStream | null>(null);
  const [withMic, setWithMic] = useState(true);
  const [cameras, setCameras] = useState<Device[]>([]);
  const [mics, setMics] = useState<Device[]>([]);
  const [cameraId, setCameraId] = useState(() => loadPref('recordCamera', ''));
  const [micId, setMicId] = useState(() => loadPref('recordMic', ''));
  /** bumped to ask for the devices again after one was unplugged */
  const [again, setAgain] = useState(0);
  const [phase, setPhase] = useState<Phase>('setup');
  const [count, setCount] = useState(3);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState({ seconds: 0, bytes: 0, parts: 1 });
  const [level, setLevel] = useState(0);
  const [silent, setSilent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const takes = useRef<{ role: Role; label: string; take: Take }[]>([]);
  /** what has been recorded so far, safe in the browser's database */
  const kept = useRef<Recording | null>(null);
  const mixer = useRef<AudioContext | null>(null);
  const alive = useRef(true);
  /** the user said to throw the recording away */
  const thrown = useRef(false);
  const run = useRef(0);
  const finishing = useRef(false);
  const clockwork = useRef({ startedAt: 0, pausedAt: 0, done: 0, parts: 1, startedOn: new Date() });
  const streams = useRef<(MediaStream | null)[]>([]);
  streams.current = [screen, camera, mic];
  const now = useRef({ phase, paused });
  now.current = { phase, paused };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // thrown away only when that was asked for: anything else comes back as an unfinished recording
      void (thrown.current ? kept.current?.discard() : kept.current?.abandon());
      kept.current = null;
      for (const t of takes.current) void t.take.stop().catch(() => {});
      streams.current.forEach(stopStream);
      void mixer.current?.close();
    };
  }, []);

  const listDevices = () => {
    if (blocked) return;
    void devices('videoinput', 'Camera').then(setCameras, () => {});
    void devices('audioinput', 'Microphone').then(setMics, () => {});
  };
  useEffect(() => {
    if (blocked) return;
    navigator.mediaDevices.addEventListener?.('devicechange', listDevices);
    return () => navigator.mediaDevices.removeEventListener?.('devicechange', listDevices);
  }, []);

  /** a camera or microphone was unplugged, or the system took it away */
  const gone = useRef((_what: 'camera' | 'microphone') => {});

  useEffect(() => {
    if (!wantsCamera || blocked) {
      setCamera((old) => (stopStream(old), null));
      return;
    }
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ video: { deviceId: cameraId ? { ideal: cameraId } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } })
      .then((s) => {
        if (cancelled || !alive.current) return stopStream(s);
        s.getVideoTracks()[0]?.addEventListener('ended', () => gone.current('camera'));
        setCamera((old) => (stopStream(old), s));
        listDevices();
      })
      .catch((e) => setError(captureError(e, 'camera')));
    return () => {
      cancelled = true;
    };
  }, [wantsCamera, cameraId, again]);

  useEffect(() => {
    if (!withMic || blocked) {
      setMic((old) => (stopStream(old), null));
      return;
    }
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ audio: { deviceId: micId ? { ideal: micId } : undefined, echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
      .then((s) => {
        if (cancelled || !alive.current) return stopStream(s);
        s.getAudioTracks()[0]?.addEventListener('ended', () => gone.current('microphone'));
        setMic((old) => (stopStream(old), s));
        listDevices();
      })
      .catch((e) => {
        if (cancelled) return;
        setError(`${captureError(e, 'microphone')} Switch “Record my microphone” on to try again.`);
        setWithMic(false);
      });
    return () => {
      cancelled = true;
    };
  }, [withMic, micId, again]);

  useEffect(() => {
    setSilent(false);
    if (!mic) return setLevel(0);
    const meter = levelMeter(mic);
    let heard = performance.now();
    const t = setInterval(() => {
      const value = meter.read();
      if (value > SILENT || now.current.paused || now.current.phase === 'countdown') heard = performance.now();
      setLevel(value);
      setSilent(performance.now() - heard > QUIET);
    }, 90);
    return () => {
      clearInterval(t);
      meter.close();
    };
  }, [mic]);

  useEffect(() => {
    recorderBusy.on = phase !== 'setup';
    return () => void (recorderBusy.on = false);
  }, [phase]);

  // the running time and size; a part that grows too large is closed and the next begins
  useEffect(() => {
    if (phase !== 'recording' || paused) return;
    const limit = loadPref('recordPartBytes', PART_BYTES);
    const t = setInterval(() => {
      const c = clockwork.current;
      let current = takes.current.reduce((sum, x) => sum + x.take.size(), 0);
      if (takes.current.some((x) => x.take.size() >= limit)) {
        for (const x of takes.current) x.take.split();
        c.done += current;
        c.parts++;
        current = 0;
      }
      setStatus({ seconds: (performance.now() - c.startedAt) / 1000, bytes: c.done + current, parts: c.parts });
    }, 250);
    return () => clearInterval(t);
  }, [phase, paused]);

  const chooseScreen = async () => {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: true });
      if (!alive.current) return stopStream(s);
      setScreen((old) => (stopStream(old), s));
      s.getVideoTracks()[0]?.addEventListener('ended', () => {
        // the browser's own "stop sharing" button
        if (takes.current.length) void finish();
        else setScreen(null);
      });
    } catch (e) {
      if ((e as DOMException).name !== 'NotAllowedError') setError(captureError(e, 'screen'));
    }
  };

  const begin = async () => {
    setError(null);
    const mine = ++run.current;
    for (let c = 3; c > 0; c--) {
      setPhase('countdown');
      setCount(c);
      await new Promise((r) => setTimeout(r, 800));
      if (!alive.current || mine !== run.current) return;
    }
    const [liveScreen, liveCamera, liveMic] = streams.current;
    if ((wantsScreen && !liveScreen) || (wantsCamera && !liveCamera) || (withMic && !liveMic)) {
      setError(`The ${wantsScreen && !liveScreen ? 'screen' : wantsCamera && !liveCamera ? 'camera' : 'microphone'} is no longer there. Nothing was recorded.`);
      return setPhase('setup');
    }
    const sound = liveMic?.getAudioTracks() ?? [];
    const recording = startRecording(useEditor.getState().project!.id, 0);
    kept.current = recording;
    clockwork.current = { startedAt: performance.now(), pausedAt: 0, done: 0, parts: 1, startedOn: new Date() };
    const start = (role: Role, label: string, tracks: MediaStreamTrack[]) => {
      const sinks: ((piece: Blob) => void)[] = [];
      takes.current.push({ role, label, take: startTake(new MediaStream(tracks), 'video', (piece, part) => (sinks[part] ??= recording.sink(role, label, part))(piece)) });
    };
    if (liveScreen) {
      const tracks = [...liveScreen.getVideoTracks()];
      const system = liveScreen.getAudioTracks();
      if (system.length && sound.length) {
        // mix computer sound and microphone into one track
        const ctx = new AudioContext();
        const out = ctx.createMediaStreamDestination();
        ctx.createMediaStreamSource(new MediaStream(system)).connect(out);
        ctx.createMediaStreamSource(new MediaStream(sound)).connect(out);
        mixer.current = ctx;
        tracks.push(...out.stream.getAudioTracks());
      } else tracks.push(...(sound.length ? sound : system));
      start('screen', 'Screen recording', tracks);
    }
    // with a screen recording the voice goes there; alone, the camera carries it
    if (liveCamera) start('camera', 'Camera', [...liveCamera.getVideoTracks(), ...(liveScreen ? [] : sound)]);
    setStatus({ seconds: 0, bytes: 0, parts: 1 });
    setPaused(false);
    setPhase('recording');
  };

  const pause = (on: boolean) => {
    const c = clockwork.current;
    for (const x of takes.current) on ? x.take.pause() : x.take.resume();
    if (on) c.pausedAt = performance.now();
    else c.startedAt += performance.now() - c.pausedAt;
    setPaused(on);
  };

  const finish = async () => {
    if (finishing.current) return;
    finishing.current = true;
    setPhase('saving');
    const all = takes.current;
    takes.current = [];
    let recording = kept.current;
    kept.current = null;
    const project = useEditor.getState().project!.id;
    try {
      const blobs = await Promise.all(all.map((x) => x.take.stop()));
      streams.current.forEach(stopStream);
      const parts = Math.max(0, ...blobs.map((b) => b.length));
      const files: { file: File; role: TakeFile['role']; part: number }[] = [];
      for (let part = 0; part < parts; part++) {
        all.forEach((x, i) => {
          const blob = blobs[i][part];
          if (blob?.size) files.push({ file: takeFile(x.label, blob, clockwork.current.startedOn, parts > 1 ? part + 1 : undefined), role: x.role, part });
        });
      }
      if (!files.length) throw new Error('Nothing was recorded.');
      // from here the takes keeper has it, and shows it should the upload fail
      const stored = recording ?? undefined;
      recording = null;
      const id = await keepTake(files, project, 0, stored);
      // safe in the browser: editing can go on while it is uploaded
      closeDialog();
      openTab('media');
      void saveTake(id);
    } catch (e) {
      void recording?.abandon();
      setError(e instanceof Error ? e.message : 'The recording could not be saved.');
      setPhase('setup');
      finishing.current = false;
    }
  };

  gone.current = (what) => {
    if (now.current.phase === 'recording') {
      useEditor.getState().toast(`The ${what} was disconnected. The recording stopped and is being saved.`, 'error');
      void finish();
      return;
    }
    if (now.current.phase === 'countdown') {
      run.current++;
      setPhase('setup');
    }
    setError(`The ${what} was disconnected.`);
    setAgain((n) => n + 1);
  };

  const close = async () => {
    if (phase === 'recording' || phase === 'countdown') {
      const ok = await confirmDialog({
        title: 'Discard this recording?',
        message: 'The recording stops and is not saved.',
        confirm: 'Discard',
        cancel: 'Keep recording',
        danger: true,
      });
      if (!ok || finishing.current) return;
      thrown.current = true;
    }
    if (phase !== 'saving') closeDialog();
  };

  const waitingForMic = withMic && !mic && !blocked;
  const ready = !blocked && (!wantsScreen || !!screen) && (!wantsCamera || !!camera) && !waitingForMic;
  const meter = (
    <div className="level-bar" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.sqrt(level) * 100)}>
      <i style={{ width: `${Math.round(Math.sqrt(level) * 100)}%` }} />
    </div>
  );
  return (
    <Modal
      title={mode === 'screen' ? 'Record your screen' : mode === 'camera' ? 'Record your camera' : 'Record screen and camera'}
      onClose={() => void close()}
      width={720}
      dismissable={false}
      className="recorder"
      footer={
        <>
          <span className="dim grow">
            {phase === 'recording' ? (
              <span className="rec-time">
                <i className={paused ? 'paused' : ''} /> {paused ? 'Paused' : 'Recording'} {clock(status.seconds)} · {fileSize(status.bytes)}
                {status.parts > 1 ? ` · part ${status.parts}` : ''}
              </span>
            ) : mode === 'both' ? (
              'The camera is placed in the corner of the screen video.'
            ) : (
              'The recording is added to the end of your video.'
            )}
          </span>
          {phase === 'recording' ? (
            <>
              <button className="btn large" onClick={() => pause(!paused)}>
                {paused ? <Play size={13} /> : <Pause size={13} />} {paused ? 'Resume' : 'Pause'}
              </button>
              <button className="btn large destructive" onClick={() => void finish()} data-autofocus>
                <Square size={13} fill="currentColor" /> Stop and save
              </button>
            </>
          ) : phase === 'saving' ? (
            <button className="btn large" disabled>
              <LoaderCircle size={14} className="spin" /> Saving…
            </button>
          ) : (
            <button className="btn large primary" disabled={!ready || phase === 'countdown'} onClick={() => void begin()}>
              <i className="rec-dot" /> Start recording
            </button>
          )}
        </>
      }
    >
      {phase === 'setup' && (
        <Segmented
          className="wide"
          label="What to record"
          value={mode}
          onChange={(m: RecordMode) => useUi.getState().set({ recordMode: m })}
          options={[
            { value: 'screen', label: 'Screen' },
            { value: 'camera', label: 'Camera' },
            { value: 'both', label: 'Screen and camera' },
          ]}
        />
      )}
      {blocked ? (
        <p className="error-note">{blocked}</p>
      ) : (
        <div className="record-stage">
          {wantsScreen &&
            (screen ? (
              <LiveView stream={screen} className="live-screen" />
            ) : (
              <button className="choose-screen" onClick={() => void chooseScreen()}>
                <Monitor size={30} />
                <strong>Choose what to share</strong>
                <span>A screen, a window or a browser tab</span>
              </button>
            ))}
          {wantsCamera && <LiveView stream={camera} className={wantsScreen ? 'live-pip' : 'live-camera'} />}
          {phase === 'countdown' && <div className="record-count">{count}</div>}
        </div>
      )}
      {phase === 'setup' && !blocked && (
        <>
          <div className="record-options">
            <Toggle label="Record my microphone" checked={withMic} onChange={(on) => (setError(null), setWithMic(on))} />
            {withMic && mics.length > 1 && (
              <Select label="Microphone" value={micId && mics.some((m) => m.id === micId) ? micId : mics[0].id} options={mics.map((m) => ({ value: m.id, label: m.label }))} onChange={(id) => (setMicId(id), savePref('recordMic', id))} />
            )}
            {mic && meter}
            {wantsCamera && cameras.length > 1 && (
              <Select label="Camera" value={cameraId && cameras.some((c) => c.id === cameraId) ? cameraId : cameras[0].id} options={cameras.map((c) => ({ value: c.id, label: c.label }))} onChange={(id) => (setCameraId(id), savePref('recordCamera', id))} />
            )}
            {wantsScreen && screen && (
              <button className="btn" onClick={() => void chooseScreen()}>
                Share something else
              </button>
            )}
          </div>
          <p className="hint" role="status">
            {waitingForMic
              ? 'Waiting for the microphone…'
              : !withMic
                ? 'Your microphone is off: nothing you say is recorded.'
                : silent
                  ? 'Nothing heard from the microphone yet. Say something to check it.'
                  : 'Long recordings are saved in parts that follow each other on the timeline.'}
          </p>
        </>
      )}
      {phase === 'recording' && (
        <div className="record-options">
          {mic ? (
            <>
              <span>Microphone</span>
              {meter}
              {silent && <p className="error-note" role="alert">No sound from the microphone. Check that it is not muted.</p>}
            </>
          ) : (
            <p className="hint">Your microphone is off.</p>
          )}
        </div>
      )}
      {error && <p className="error-note">{error}</p>}
    </Modal>
  );
}
