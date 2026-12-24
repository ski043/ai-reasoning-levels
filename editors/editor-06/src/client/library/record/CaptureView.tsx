import { Camera, MonitorUp, Plus, Square, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { playhead } from '../../edit/actions';
import * as ops from '../../edit/ops';
import { commit, getMedia } from '../../state/store';
import { Button, FileName, formatDuration, IconButton, Row, Select, SwitchRow } from '../../ui';
import { cancelCaptureCountdown, capturedSeconds, captureSettings, closeCapture, forgetDone, openCapture, startCapture, stopCapture, useCapture, type CaptureKind } from './capture';
import { DeviceRow, Problem } from './parts';
import { COUNTDOWNS } from './VoiceView';
import css from './RecordPanel.module.css';

const TEXT: Record<CaptureKind, { open: string; note: string; icon: typeof Camera }> = {
  camera: { open: 'Turn on the camera', note: 'You see yourself before anything is recorded', icon: Camera },
  screen: { open: 'Choose what to share', note: 'The browser asks for a tab, a window or the whole screen', icon: MonitorUp },
};

export function CaptureView({ kind }: { kind: CaptureKind }) {
  const state = useCapture(), { phase, count, problem, camera, screen, done } = state, settings = captureSettings.use(), text = TEXT[kind];
  const mine = state.kind === kind, busy = phase === 'countdown' || phase === 'recording' || phase === 'saving', ready = mine && phase === 'ready';
  useEffect(() => () => { const p = useCapture.getState().phase; if (p === 'ready' || p === 'opening') closeCapture(); }, [kind]);
  const change = (patch: Partial<typeof settings>) => {
    captureSettings.set((s) => ({ ...s, ...patch }));
    // Another camera is shown at once. Asking for the screen again would only annoy.
    if (ready && kind === 'camera') void openCapture(kind);
  };
  return (
    <div className={css.view}>
      <div className={css.stage} data-phase={phase} data-wide="">
        {mine && screen && <Live stream={screen} />}
        {mine && camera && <Live stream={camera} mirrored small={!!screen} />}
        {(!mine || (!screen && !camera)) && <text.icon size={24} className={css.icon} aria-hidden />}
        {phase === 'countdown' && <span className={css.count} role="timer" aria-live="assertive">{count}</span>}
        {phase === 'recording' && <Clock />}
      </div>
      <div className={css.main}>
        {phase === 'recording' ? <Button variant="primary" size="l" wide icon={Square} onClick={() => void stopCapture()}>Stop</Button>
          : phase === 'countdown' ? <Button size="l" wide onClick={cancelCaptureCountdown}>Cancel</Button>
          : ready ? <Button variant="primary" size="l" wide icon={text.icon} onClick={() => void startCapture()}>Record</Button>
          : phase === 'opening' ? <Button size="l" wide onClick={closeCapture}>Cancel</Button>
          : <Button variant="primary" size="l" wide icon={text.icon} busy={phase === 'saving'} onClick={() => void openCapture(kind)}>{text.open}</Button>}
        <p className={css.note}>{phase === 'saving' ? 'Saving the recording' : phase === 'opening' ? 'Waiting for your camera and microphone. Allow them if the browser asks.' : phase === 'recording' ? 'The recording goes into your media' : ready ? 'Ready when you are' : text.note}</p>
      </div>
      {mine && problem && <Problem text={problem} onRetry={() => void openCapture(kind)} />}
      {mine && done.length > 0 && !busy && <Done done={done} />}
      <div className={css.rows}>
        {kind === 'screen' && <SwitchRow label="Camera as well" hint="Your camera is recorded at the same time into a file of its own, for picture in picture." checked={settings.withCamera} disabled={busy || ready} onChange={(withCamera) => change({ withCamera })} />}
        {(kind === 'camera' || settings.withCamera) && <DeviceRow label="Camera" kind="videoinput" value={settings.cameraId} known={camera} onChange={(cameraId) => change({ cameraId })} />}
        <SwitchRow label={kind === 'screen' ? 'My voice' : 'Sound'} hint={kind === 'screen' ? 'Your microphone. The sound of the tab or computer is recorded too when you allow it while choosing.' : undefined} checked={settings.sound} disabled={busy || (ready && kind === 'screen')} onChange={(sound) => change({ sound })} />
        {settings.sound && <DeviceRow label="Microphone" kind="audioinput" value={settings.micId} known={camera} onChange={(micId) => change({ micId })} />}
        <Row label="Countdown"><Select value={settings.countdown} options={COUNTDOWNS} onChange={(countdown) => captureSettings.set((s) => ({ ...s, countdown }))} width="100%" /></Row>
      </div>
    </div>
  );
}

function Live({ stream, mirrored, small }: { stream: MediaStream; mirrored?: boolean; small?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { ref.current!.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay muted playsInline className={small ? css.small : css.live} data-mirrored={mirrored || undefined} />;
}

function Clock() {
  const text = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const follow = () => { text.current!.textContent = formatDuration(capturedSeconds()); }, timer = setInterval(follow, 250);
    follow();
    return () => clearInterval(timer);
  }, []);
  return <span className={css.clock}><i aria-hidden /><span ref={text} /></span>;
}

const FACE = { x: 0.84, y: 0.8, scale: 0.26 };
/**
 * The screen as a clip at the end of the video, the camera small on top of it from the same moment on. It ends with the
 * screen: when sharing is stopped in the browser, the camera goes on for a moment, and only the small face would be left.
 */
function place(done: { kind: CaptureKind; mediaId: string }[]): void {
  const main = done.find((d) => d.kind === 'screen') ?? done[0], face = done.find((d) => d !== main);
  commit(face ? 'Add screen and camera' : 'Add recording', (p, ctx) => {
    const r = ops.addMedia(p, ctx, { mediaIds: [main.mediaId], mode: 'append', time: playhead() }), under = ops.findItem(r.project, r.select[0]);
    if (!face || !under) return r;
    const top = ops.addMedia(r.project, ctx, { mediaIds: [face.mediaId], mode: 'connect', time: under.start, parts: { [face.mediaId]: { in: 0, out: under.end - under.start } } });
    return { project: ops.setProps(top.project, top.select, { ...FACE, radius: 0.08 }, { kinds: ['overlay'] }), select: [...r.select, ...top.select] };
  });
  forgetDone();
}

function Done({ done }: { done: { kind: CaptureKind; mediaId: string }[] }) {
  const files = done.map((d) => getMedia(d.mediaId)).filter((m) => m !== undefined);
  if (!files.length) return null;
  return (
    <div className={css.take}>
      <div className={css.words}>{files.map((m) => <FileName key={m.id} name={m.name} className={css.name} />)}<span className={css.detail}>{formatDuration(files[0].duration ?? 0)}, saved in your media</span></div>
      <Button size="s" icon={Plus} onClick={() => place(done)}>Add to timeline</Button>
      <IconButton icon={X} size="s" label="Dismiss" onClick={forgetDone} />
    </div>
  );
}
