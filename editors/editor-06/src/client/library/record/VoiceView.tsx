import { Mic, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { seekTo } from '../../edit/actions';
import { useCommand } from '../../edit/commands';
import { player } from '../../engine/player';
import { useEditor } from '../../state/store';
import { Button, FileName, formatDuration, IconButton, Row, Select, SwitchRow } from '../../ui';
import { DeviceRow, LevelBar, Problem } from './parts';
import { cancelCountdown, changeVoice, closeMic, micLevel, openMic, recordAgain, recordedLevels, recordedSeconds, removeLast, startVoice, stopVoice, useVoice, voiceSettings, watchMic } from './voice';
import css from './RecordPanel.module.css';

export const COUNTDOWNS = [{ value: 0, label: 'None' }, { value: 3, label: '3 seconds' }, { value: 5, label: '5 seconds' }, { value: 10, label: '10 seconds' }];

export function VoiceView() {
  const { phase, slow, count, problem, last } = useVoice(), settings = voiceSettings.use(), command = useCommand('record');
  const media = useEditor((s) => (last ? s.media[last.mediaId] : undefined)), busy = phase === 'countdown' || phase === 'recording' || phase === 'saving', on = phase !== 'off' && phase !== 'opening';
  useEffect(() => { void watchMic(true); return () => void watchMic(false); }, []);
  return (
    <div className={css.view}>
      <div className={css.stage} data-phase={phase}>
        {phase === 'countdown' ? <span className={css.count} role="timer" aria-live="assertive">{count}</span> : <RecordedWave recording={phase === 'recording'} />}
      </div>
      <div className={css.main}>
        {phase === 'recording' ? <Button variant="primary" size="l" wide icon={Square} onClick={() => void stopVoice()}>Stop</Button>
          : phase === 'countdown' ? <Button size="l" wide onClick={cancelCountdown}>Cancel</Button>
          : <Button variant="primary" size="l" wide icon={Mic} busy={phase === 'opening' || phase === 'saving'} onClick={() => void startVoice()}>Record voice-over</Button>}
        <p className={css.note}>{phase === 'recording' ? `Press ${command.shortcut || 'R'} or Space to stop` : 'Starts at the playhead while the video plays'}</p>
      </div>
      {slow && <Problem text="The microphone does not answer yet. If the browser asks for permission, allow it. Otherwise choose another microphone below." />}
      {problem && <Problem text={problem} onRetry={() => void openMic()} />}
      {media && last && !busy && (
        <div className={css.take}>
          <div className={css.words}><FileName name={media.name} className={css.name} /><span className={css.detail}>{formatDuration(media.duration ?? 0, true)}, starts at {formatDuration(last.time, true)}</span></div>
          <IconButton icon={Play} size="s" label="Listen to it with the video" onClick={() => { seekTo(last.time); player.play(); }} />
          <IconButton icon={RotateCcw} size="s" label="Record it again" onClick={() => void recordAgain()} />
          <IconButton icon={Trash2} size="s" label="Remove recording" onClick={removeLast} />
        </div>
      )}
      <div className={css.level}>
        <LevelBar read={micLevel} active={on} />
        {phase === 'opening' ? <Button size="s" onClick={closeMic}>Cancel</Button> : !on && <Button size="s" onClick={() => void openMic()}>Turn on</Button>}
      </div>
      <div className={css.rows}>
        <DeviceRow label="Microphone" kind="audioinput" value={settings.deviceId} known={on || slow} onChange={(deviceId) => void changeVoice({ deviceId })} />
        <Row label="Countdown"><Select value={settings.countdown} options={COUNTDOWNS} onChange={(countdown) => void changeVoice({ countdown })} width="100%" /></Row>
        <SwitchRow label="Clean up" hint="The browser takes out noise and echo and evens out the level. Turn it off for a good microphone in a quiet room." checked={settings.clean} disabled={busy} onChange={(clean) => void changeVoice({ clean })} />
        <SwitchRow label="Mute video" hint="Without headphones the microphone would hear the video too." checked={settings.muteVideo} onChange={(muteVideo) => void changeVoice({ muteVideo })} />
        <SwitchRow label="Hear myself" hint="Only with headphones, otherwise it whistles." checked={settings.monitor} onChange={(monitor) => void changeVoice({ monitor })} />
      </div>
    </div>
  );
}

const BAR = 3;
/** The recording as it grows, newest at the right. */
function RecordedWave({ recording }: { recording: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null), time = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = canvas.current!, ctx = el.getContext('2d')!, style = getComputedStyle(el), color = style.getPropertyValue('--signal'), rest = style.getPropertyValue('--line-strong');
    let raf = 0;
    const draw = () => {
      if (recording) raf = requestAnimationFrame(draw);
      const ratio = Math.min(2, window.devicePixelRatio || 1), w = el.clientWidth, h = el.clientHeight;
      if (el.width !== Math.round(w * ratio)) { el.width = Math.round(w * ratio); el.height = Math.round(h * ratio); }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const n = Math.floor(w / BAR), from = Math.max(0, recordedLevels.length - n);
      for (let i = 0; i < n; i++) {
        const v = recording ? recordedLevels[from + i] : undefined, height = v === undefined ? 1 : Math.max(1, v ** 0.6 * (h - 4));
        ctx.fillStyle = v === undefined ? rest : color;
        ctx.fillRect(i * BAR, (h - height) / 2, BAR - 1, height);
      }
      if (time.current) time.current.textContent = formatDuration(recordedSeconds(), true);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [recording]);
  return <><canvas ref={canvas} className={css.wave} aria-hidden />{recording && <span className={css.clock}><i aria-hidden /><span ref={time}>0:00.0</span></span>}</>;
}
