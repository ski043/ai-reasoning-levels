import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Mic, MicOff, Play, RotateCcw, Square, X } from 'lucide-react';
import { formatDuration } from '../../../shared/timeline/time.ts';
import { cursor, player, projectLength, seek } from '../engine/index.ts';
import { entryOf, onGrid } from '../edit/model.ts';
import * as ops from '../edit/ops.ts';
import { canRecord, deviceProblem, meterOf, record, type Recorder } from '../lib/recorder.ts';
import { cx, isTyping, sleep } from '../lib/util.ts';
import { closeDialog, doc, edit, mode, select, toast } from '../state/editor.ts';
import { importFiles, keepForLater } from '../state/library.ts';
import { Button, IconButton, Segmented, Spinner } from '../ui/kit.tsx';

/** Records a voice-over at the playhead while the video plays. The rest of the editor stays visible. */

type Phase = 'asking' | 'blocked' | 'ready' | 'count' | 'live' | 'saving' | 'done';

const kept = (key: string): string => { try { return localStorage.getItem(key) ?? ''; } catch { return ''; } };
const keep = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* private window */ } };

export function VoiceRecorder() {
  const [phase, setPhase] = useState<Phase>('asking');
  const [problem, setProblem] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState(() => kept('kerf:mic'));
  const [hear, setHear] = useState<'picture' | 'both'>(() => (kept('kerf:hear') === 'both' ? 'both' : 'picture'));
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(0);
  const stream = useRef<MediaStream | null>(null);
  const meter = useRef<ReturnType<typeof meterOf> | null>(null);
  const bars = useRef<HTMLCanvasElement>(null);
  const tape = useRef<number[]>([]);
  const running = useRef<{ recorder: Recorder; at: number; offset: number } | null>(null);
  const last = useRef<{ item: string; at: number } | null>(null);
  const restore = useRef<() => void>(() => undefined);
  const now = useRef(phase);
  now.current = phase;

  // ---- the microphone ----
  useEffect(() => {
    let gone = false;
    const open = async () => {
      if (!canRecord()) { setProblem('Browsers only allow recording at a safe address. Open the editor through localhost or https.'); setPhase('blocked'); return; }
      setPhase('asking');
      try {
        const made = await navigator.mediaDevices.getUserMedia({ audio: { ...(device ? { deviceId: { ideal: device } } : {}), echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        if (gone) { made.getTracks().forEach((t) => t.stop()); return; }
        stream.current = made;
        meter.current = meterOf(made);
        setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'));
        setPhase('ready');
      } catch (error) { if (!gone) { setProblem(deviceProblem(error, 'microphone')); setPhase('blocked'); } }
    };
    void open();
    return () => { gone = true; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; meter.current?.close(); meter.current = null; };
  }, [device]);

  // ---- the moving level ----
  useEffect(() => {
    let frame = 0;
    let before = 0;
    const draw = (t: number) => {
      frame = requestAnimationFrame(draw);
      const canvas = bars.current;
      if (!canvas || t - before < 40) return;
      before = t;
      tape.current.push(meter.current?.level() ?? 0);
      const ratio = window.devicePixelRatio || 1;
      const { clientWidth: w, clientHeight: h } = canvas;
      if (canvas.width !== Math.round(w * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
      const g = canvas.getContext('2d')!;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, w, h);
      const many = Math.floor(w / 3);
      if (tape.current.length > many) tape.current.splice(0, tape.current.length - many);
      const live = now.current === 'live';
      tape.current.forEach((v, i) => {
        const height = Math.max(1.5, v * h);
        g.fillStyle = v > 0.985 ? '#ff7566' : live ? '#ffb224' : '#5c626b';
        g.fillRect(w - (tape.current.length - i) * 3, (h - height) / 2, 2, height);
      });
      if (running.current) setSeconds((performance.now() - running.current.recorder.startedAt) / 1000);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  // ---- recording ----
  const start = useCallback(async () => {
    if (now.current !== 'ready' && now.current !== 'done') return;
    const at = now.current === 'done' && last.current ? last.current.at : onGrid(doc(), cursor.value);
    if (now.current === 'done' && last.current && entryOf(doc(), last.current.item)) {
      const { item } = last.current;
      edit('Record again', (p) => ops.removeItems(p, new Set([item]), mode()), { select: [] });
    }
    player.pause();
    seek(at + 1e-4);
    void player.wake();
    setPhase('count');
    for (let n = 3; n > 0; n--) {
      setCount(n);
      await sleep(700);
      if ((now.current as Phase) !== 'count') return;
    }
    if (!stream.current) return;
    const { volume, muted } = player.state.get();
    try {
      const taken = doc().audio.filter((a) => a.name?.startsWith('Voice-over')).length;
      const recorder = await record(stream.current, 'sound', `Voice-over ${taken + 1}`);
      running.current = { recorder, at, offset: 0 };
      setSeconds(0);
      setPhase('live');
      if (projectLength() > at + 0.05) {
        if (hear === 'picture') { player.setVolume(volume, true); restore.current = () => player.setVolume(volume, muted); }
        await player.play();
        // The file began a little before the video. This much of it is left out.
        for (let i = 0; i < 100 && running.current && player.state.get().playing; i++) {
          const passed = player.time - at;
          if (passed > 0.08) { running.current.offset = Math.max(0, (performance.now() - recorder.startedAt) / 1000 - passed); break; }
          await sleep(16);
        }
      }
    } catch (error) { toast((error as Error).message, 'bad'); setPhase('ready'); }
  }, [hear]);

  const stop = useCallback(async () => {
    const run = running.current;
    if (!run) { if (now.current === 'count') setPhase('ready'); return; }
    running.current = null;
    setPhase('saving');
    player.pause();
    restore.current();
    restore.current = () => undefined;
    const data = await run.recorder.stop();
    const { name: file, tape } = run.recorder;
    const [media] = await importFiles([{ data, name: file, tape }]);
    if (!media) {
      keepForLater(tape);
      toast('The recording is kept in this browser. It comes into your library as soon as the server can be reached.');
      setPhase('ready');
      return;
    }
    const name = file.replace(/\.\w+$/, '');
    let id = '';
    edit('Record voice-over', (p) => {
      const length = media.duration ?? 0;
      const item = { ...ops.soundFrom(media, run.at, { in: Math.min(run.offset, Math.max(0, length - 0.1)), out: length }, 'voice'), name };
      id = item.id;
      return ops.addItem(p, 'audio', item).project;
    });
    select([id]);
    last.current = { item: id, at: run.at };
    setPhase('done');
  }, []);

  const listen = () => { if (last.current) { seek(last.current.at + 1e-4); void player.play(); } };
  const busy = phase === 'count' || phase === 'live' || phase === 'saving';
  const close = () => { if (phase === 'live') void stop().then(closeDialog); else { if (phase === 'count') setPhase('ready'); closeDialog(); } };
  useEffect(() => () => {
    restore.current();
    const run = running.current;
    if (run) void run.recorder.stop().then(() => keepForLater(run.recorder.tape));
    running.current = null;
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const active = now.current === 'count' || now.current === 'live';
      const k = e.key.toLowerCase();
      if (active ? ['r', ' ', 'escape', 'enter'].includes(k) : k === 'r') { e.preventDefault(); e.stopImmediatePropagation(); void (active ? stop() : start()); }
      else if (k === 'escape') { e.preventDefault(); e.stopImmediatePropagation(); closeDialog(); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [start, stop]);

  return (
    <>
      {busy && <div className="veil clear" />}
      <div className={cx('recorder', phase)} role="dialog" aria-label="Record a voice-over">
        <header><strong className="grow">Voice-over</strong><IconButton small label="Close" onClick={close}><X size={15} /></IconButton></header>
        {phase === 'blocked' ? <p className="blockednote"><MicOff size={18} />{problem}</p> : (
          <>
            <div className="tape"><canvas ref={bars} hidden={phase === 'asking'} />{phase === 'count' && <b key={count}>{count}</b>}{phase === 'asking' && <span>Waiting for the microphone…</span>}</div>
            <div className="line">
              {phase === 'done' ? (
                <>
                  <Button onClick={listen}><Play size={14} />Listen</Button>
                  <Button onClick={() => void start()}><RotateCcw size={14} />Again</Button>
                  <span className="grow" />
                  <Button kind="main" onClick={closeDialog}><Check size={14} />Done</Button>
                </>
              ) : (
                <>
                  <button type="button" className="reckey" aria-label={phase === 'live' || phase === 'count' ? 'Stop' : 'Record'} disabled={phase === 'asking' || phase === 'saving'} onClick={() => void (phase === 'live' || phase === 'count' ? stop() : start())}>
                    {phase === 'saving' ? <Spinner /> : phase === 'live' || phase === 'count' ? <Square size={14} fill="currentColor" /> : <Mic size={17} />}
                  </button>
                  <span className="grow quiet">{phase === 'live' ? <span className="mono time">{formatDuration(seconds)}</span> : phase === 'saving' ? 'Saving…' : phase === 'count' ? 'Get ready' : 'Starts at the playhead. Press R to begin and to stop.'}</span>
                </>
              )}
            </div>
            {(phase === 'ready' || phase === 'asking') && (
              <div className="setup">
                <select className="field" aria-label="Microphone" value={device} onChange={(e) => { keep('kerf:mic', e.target.value); setDevice(e.target.value); }}>
                  {!devices.some((d) => d.deviceId === device) && <option value={device}>Standard microphone</option>}
                  {devices.filter((d) => d.deviceId).map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Microphone'}</option>)}
                </select>
                <Segmented label="While you speak" value={hear} onChange={(v) => { keep('kerf:hear', v); setHear(v); }} options={[{ id: 'picture', label: 'Only see the video' }, { id: 'both', label: 'Hear it too', tip: 'Use headphones, or the recording picks up the sound' }]} />
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
