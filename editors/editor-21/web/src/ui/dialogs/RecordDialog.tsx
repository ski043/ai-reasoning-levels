// Record a voice-over with the microphone, while watching the video if wanted.

import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { addMedia } from '../../actions.ts';
import { clock, timecode } from '../../format.ts';
import { useEditor } from '../../state/editor.ts';
import { uploadFiles } from '../../state/media.ts';
import { toast } from '../../state/toasts.ts';
import { useTransport } from '../../state/transport.ts';
import { useUi } from '../../state/ui.ts';
import { audioEngine } from '../../engine/player.ts';
import { Modal } from '../Dialogs.tsx';

type Phase = 'ready' | 'asking' | 'recording' | 'done' | 'saving';

export function RecordDialog() {
  const fps = useEditor((s) => s.project!.fps);
  const [startAt] = useState(() => useTransport.getState().time);
  const [phase, setPhase] = useState<Phase>('ready');
  const [problem, setProblem] = useState<string | null>(null);
  const [watch, setWatch] = useState(true);
  const [level, setLevel] = useState(0);
  const [length, setLength] = useState(0);
  const [take, setTake] = useState<{ blob: Blob; url: string } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const meter = useRef<{ context: AudioContext; frame: number } | null>(null);
  const startedAt = useRef(0);

  const release = () => {
    if (meter.current) {
      cancelAnimationFrame(meter.current.frame);
      void meter.current.context.close();
      meter.current = null;
    }
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };

  const stop = () => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
    useTransport.getState().pause();
    audioEngine.setVolume(1);
  };

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop();
      release();
    };
  }, []);
  useEffect(() => () => void (take && URL.revokeObjectURL(take.url)), [take]);

  const start = async () => {
    setProblem(null);
    setPhase('asking');
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      // The window may have been closed while the browser was asking.
      if (!alive.current) return input.getTracks().forEach((t) => t.stop());
      stream.current = input;
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(input).connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      const draw = () => {
        analyser.getFloatTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v));
        setLevel(peak);
        if (recorder.current?.state === 'recording') setLength((performance.now() - startedAt.current) / 1000);
        meter.current!.frame = requestAnimationFrame(draw);
      };
      meter.current = { context, frame: requestAnimationFrame(draw) };

      const chunks: Blob[] = [];
      const rec = new MediaRecorder(input);
      recorder.current = rec;
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: rec.mimeType });
        release();
        setTake({ blob, url: URL.createObjectURL(blob) });
        setPhase('done');
      };
      rec.start(250);
      startedAt.current = performance.now();
      setPhase('recording');
      if (watch) {
        audioEngine.setVolume(0);
        useTransport.getState().seek(startAt);
        useTransport.getState().play();
      }
    } catch (e) {
      release();
      setPhase('ready');
      setProblem((e as Error).name === 'NotAllowedError' ? 'The browser did not allow the microphone. Allow it in the address bar and try again.' : `No microphone could be opened: ${(e as Error).message}`);
    }
  };

  const keep = async () => {
    if (!take) return;
    setPhase('saving');
    const type = take.blob.type.includes('mp4') ? 'm4a' : take.blob.type.includes('ogg') ? 'ogg' : 'webm';
    const stamp = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/:/g, '.');
    const [job] = uploadFiles([{ blob: take.blob, name: `Voice-over ${stamp}.${type}` }]);
    const item = await job!.done;
    if (!item) return setPhase('done');
    addMedia(item.id, { time: startAt, where: { kind: 'audio', track: 1 }, extra: { role: 'voice' } });
    useTransport.getState().seek(startAt);
    useUi.getState().close();
    toast('Voice-over added to the timeline.', 'success');
  };

  return (
    <Modal title="Record a voice-over">
      <div className="modal-body record">
        <p className="hint">The recording is placed at {timecode(startAt, fps)}, where the playhead was.</p>
        <div className="level" aria-hidden>
          <i style={{ width: `${Math.min(100, Math.sqrt(level) * 100)}%` }} />
        </div>
        <p className="record-time">{clock(length)}</p>
        {phase === 'asking' && <p className="hint">Waiting for the microphone. Your browser may be asking for permission.</p>}
        {phase === 'ready' && (
          <>
            <label className="field toggle">
              <span>Play the video while I talk (muted)</span>
              <input type="checkbox" checked={watch} onChange={(e) => setWatch(e.target.checked)} />
              <i />
            </label>
            <button className="primary big" onClick={() => void start()}>
              <Mic size={16} /> Start recording
            </button>
          </>
        )}
        {phase === 'recording' && (
          <button className="primary big recording" onClick={stop}>
            <Square size={14} fill="currentColor" /> Stop
          </button>
        )}
        {(phase === 'done' || phase === 'saving') && take && (
          <>
            <audio controls src={take.url} />
            <div className="row">
              <button className="wide" onClick={() => (setTake(null), setLength(0), setPhase('ready'))} disabled={phase === 'saving'}>
                Record again
              </button>
              <button className="primary" onClick={() => void keep()} disabled={phase === 'saving'}>
                {phase === 'saving' ? 'Adding…' : 'Add to timeline'}
              </button>
            </div>
          </>
        )}
        {problem && <p className="warning">{problem}</p>}
      </div>
    </Modal>
  );
}
