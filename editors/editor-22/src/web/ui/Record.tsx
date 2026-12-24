// Recording a voiceover, the screen or the camera straight into the project.
import { useEffect, useRef, useState } from 'react';
import { Circle, Monitor, Square } from 'lucide-react';
import { setModal, toast } from '../store.ts';
import { addMediaToTimeline, playhead } from '../actions.ts';
import { uploadMedia } from '../api.ts';
import { upsertMedia } from '../sync.ts';
import { transport } from '../engine/transport.ts';
import { audioEngine } from '../engine/audio.ts';
import { Button, Modal, Toggle } from './controls.tsx';

const TITLES = { voice: 'Record voiceover', screen: 'Record your screen', camera: 'Record from camera' } as const;

function mimeType(video: boolean): string {
  const options = video
    ? ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return options.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
}

export function RecordDialog({ mode }: { mode: 'voice' | 'screen' | 'camera' }) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [state, setState] = useState<'ready' | 'countdown' | 'recording' | 'saving'>('ready');
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [mic, setMic] = useState(true);
  const [play, setPlay] = useState(mode === 'voice');
  const [asOverlay, setAsOverlay] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const level = useRef<HTMLElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const tracks = useRef<MediaStreamTrack[]>([]);
  const mixer = useRef<AudioContext | null>(null);
  const startAt = useRef(0);
  const alive = useRef(true);

  const keep = (s: MediaStream) => {
    tracks.current.push(...s.getTracks());
    return s;
  };

  const stopTracks = () => {
    for (const t of tracks.current) t.stop();
    tracks.current = [];
    void mixer.current?.close();
    mixer.current = null;
  };

  const request = async () => {
    setError('');
    try {
      if (mode === 'voice') setStream(keep(await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true } })));
      else if (mode === 'camera') setStream(keep(await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: true })));
      else {
        stopTracks();
        const screen = keep(await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true }));
        const sources = screen.getAudioTracks().length ? [screen] : [];
        if (mic) sources.push(keep(await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true } })));
        let audio = sources.flatMap((s) => s.getAudioTracks());
        if (audio.length > 1) {
          // MediaRecorder takes one audio track: mix system sound and microphone.
          const ctx = (mixer.current = new AudioContext());
          const out = ctx.createMediaStreamDestination();
          for (const s of sources) ctx.createMediaStreamSource(s).connect(out);
          audio = out.stream.getAudioTracks();
        }
        setStream(new MediaStream([...screen.getVideoTracks(), ...audio]));
      }
    } catch (err) {
      const name = (err as DOMException).name;
      setError(name === 'NotAllowedError' ? 'Access was not allowed. Allow it in the browser and try again.' : name === 'NotFoundError' ? 'No microphone or camera was found.' : (err as Error).message);
    }
  };

  useEffect(() => {
    alive.current = true;
    if (mode !== 'screen') void request();
    return () => {
      alive.current = false;
      if (recorder.current?.state === 'recording') recorder.current.stop();
      recorder.current = null;
      stopTracks();
    };
  }, []);

  // Live picture and level.
  useEffect(() => {
    if (!stream) return;
    if (video.current) video.current.srcObject = stream;
    if (!stream.getAudioTracks().length) return;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    let raf = 0;
    const loop = () => {
      analyser.getFloatTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v));
      if (level.current) level.current.style.width = `${Math.min(100, Math.sqrt(peak) * 100)}%`;
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      void ctx.close();
    };
  }, [stream]);

  useEffect(() => {
    if (state !== 'recording') return;
    const started = performance.now();
    const timer = window.setInterval(() => setSeconds((performance.now() - started) / 1000), 200);
    return () => clearInterval(timer);
  }, [state]);

  const save = async (blob: Blob) => {
    setState('saving');
    const stamp = new Date().toLocaleString('sv').replace(/[:]/g, '.').slice(0, 19);
    const ext = blob.type.includes('mp4') ? (mode === 'voice' ? 'm4a' : 'mp4') : blob.type.includes('ogg') ? 'ogg' : 'webm';
    const name = `${mode === 'voice' ? 'Voiceover' : mode === 'screen' ? 'Screen recording' : 'Camera'} ${stamp}.${ext}`;
    try {
      const media = await uploadMedia(blob, name, setProgress).done;
      upsertMedia(media);
      if (mode === 'voice') addMediaToTimeline(media.id, { time: startAt.current, target: 'audio' });
      else addMediaToTimeline(media.id, asOverlay ? { time: startAt.current, target: 'overlay' } : {});
      toast('Recording added to the timeline.', 'ok');
      setModal(null);
    } catch (err) {
      setError(`Could not save the recording: ${(err as Error).message}`);
      // Do not lose it: offer it as a download.
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setState('ready');
    }
  };

  const begin = () => {
    if (!stream) return;
    const chunks: Blob[] = [];
    const type = mimeType(mode !== 'voice');
    const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000 });
    recorder.current = rec;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      transport.pause();
      audioEngine.setMonitor(Number(localStorage.getItem('cutwright:volume') ?? 1), false);
      if (alive.current && chunks.length) void save(new Blob(chunks, { type: rec.mimeType }));
    };
    // Sharing stopped from the browser's own bar.
    stream.getVideoTracks()[0]?.addEventListener('ended', () => rec.state === 'recording' && rec.stop());
    startAt.current = playhead();
    rec.start(1000);
    setState('recording');
    setSeconds(0);
    if (mode === 'voice' && play) {
      audioEngine.setMonitor(0, true);
      void transport.play(1);
    }
  };

  const countdown = async () => {
    setState('countdown');
    for (let i = 3; i > 0; i--) {
      setCount(i);
      await new Promise((r) => setTimeout(r, 800));
      if (!alive.current) return;
    }
    begin();
  };

  const busy = state !== 'ready';

  return (
    <Modal
      title={TITLES[mode]}
      width={600}
      onClose={() => (busy ? undefined : setModal(null))}
      footer={
        <>
          <span className="grow panel-note">
            {state === 'recording' && (
              <>
                <span className="record-dot" /> Recording · {Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, '0')}
              </>
            )}
            {state === 'saving' && `Saving… ${Math.round(progress * 100)}%`}
          </span>
          <Button onClick={() => setModal(null)} disabled={busy}>
            Cancel
          </Button>
          {state === 'recording' ? (
            <Button variant="primary" icon={Square} onClick={() => recorder.current?.stop()}>
              Stop
            </Button>
          ) : (
            <Button variant="primary" icon={Circle} disabled={!stream || busy} onClick={() => void countdown()}>
              {state === 'countdown' ? `Starting in ${count}…` : 'Record'}
            </Button>
          )}
        </>
      }
    >
      {mode !== 'voice' && (
        <div className="record-view">
          {stream ? <video ref={video} autoPlay muted playsInline /> : mode === 'screen' ? <Button icon={Monitor} onClick={() => void request()}>Choose what to share</Button> : <span>Waiting for the camera…</span>}
        </div>
      )}
      {mode === 'voice' && <p>Recording starts at the playhead. Speak into your microphone.</p>}
      <div className="level" aria-label="Microphone level">
        <i ref={level} style={{ width: 0 }} />
      </div>
      {mode === 'screen' && <Toggle label="Include microphone" value={mic} onChange={setMic} />}
      {mode === 'voice' && <Toggle label="Play the video (muted) while recording" value={play} onChange={setPlay} />}
      {mode !== 'voice' && <Toggle label="Add as picture-in-picture at the playhead" value={asOverlay} onChange={setAsOverlay} />}
      {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}
    </Modal>
  );
}
