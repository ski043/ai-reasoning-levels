import {
  Camera, ChevronFirst, ChevronLast, Frame, Maximize, Minimize, Pause, Play, Repeat, StepBack, StepForward, Volume1, Volume2, VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { player, useEditor } from '../../state/store.ts';
import { projectDuration } from '../../../../shared/timeline.ts';
import { openMenu } from '../common/Menu.tsx';
import { Popover } from '../common/Popover.tsx';
import { parseTime, timecode } from '../format.ts';
import { useUi } from '../uiStore.ts';
import { frameToLibrary, saveFrame } from './snapshot.ts';

const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

/**
 * The preview over the whole screen. It is the page that goes fullscreen, with the preview laid
 * over it, so that dialogs, menus and messages still appear on top.
 */
export function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => {});
}

function Timecode() {
  const playhead = useEditor((s) => s.playhead);
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const total = useEditor((s) => (s.project ? projectDuration(s.project) : 0));
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const t = text === null ? null : parseTime(text, fps);
    if (t !== null) useEditor.getState().seek(t);
    setText(null);
  };
  return (
    <div className="timecode">
      <input
        aria-label="Current time"
        data-tip="Type a time and press Enter"
        value={text ?? timecode(playhead, fps)}
        onFocus={(e) => {
          setText(timecode(useEditor.getState().playhead, fps));
          const node = e.currentTarget;
          requestAnimationFrame(() => document.activeElement === node && node.select());
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            const node = e.currentTarget;
            setText(timecode(playhead, fps));
            requestAnimationFrame(() => node.blur());
          }
        }}
      />
      <span className="total">/ {timecode(total, fps)}</span>
    </div>
  );
}

function VolumeControl() {
  const volume = useUi((s) => s.volume);
  const muted = useUi((s) => s.muted);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const Icon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const slider = (
    <input
      type="range"
      min={0}
      max={1}
      step={0.01}
      aria-label="Preview volume"
      value={muted ? 0 : volume}
      onChange={(e) => useUi.getState().set({ volume: Number(e.target.value), muted: false })}
      onPointerUp={(e) => e.currentTarget.blur()}
      onKeyDown={(e) => e.stopPropagation()}
    />
  );
  return (
    <div className="volume">
      <button
        ref={button}
        className="btn ghost icon"
        aria-label={muted ? 'Unmute preview' : 'Mute preview'}
        data-tip={muted ? 'Unmute (preview only)' : 'Mute (preview only)'}
        onClick={() => {
          // on narrow layouts the slider hides, so the button opens it instead
          const hidden = button.current!.nextElementSibling && getComputedStyle(button.current!.nextElementSibling).display === 'none';
          if (hidden) setOpen(!open);
          else useUi.getState().set({ muted: !muted });
        }}
      >
        <Icon size={16} />
      </button>
      <span className="volume-inline">{slider}</span>
      {open && (
        <Popover anchor={button} onClose={close} align="center" className="volume-pop">
          {slider}
          <button className="btn" onClick={() => useUi.getState().set({ muted: !muted })}>
            {muted ? 'Unmute' : 'Mute'}
          </button>
        </Popover>
      )}
    </div>
  );
}

export function Transport() {
  const playing = useEditor((s) => s.playing);
  const loop = useEditor((s) => s.loop);
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const quality = useUi((s) => s.quality);
  const safe = useUi((s) => s.safeAreas);
  const [rate, setRate] = useState(() => player.getState().rate || 1);
  const [full, setFull] = useState(false);
  useEffect(() => player.subscribe((s) => setRate(s.rate)), []);
  useEffect(() => {
    const change = () => {
      setFull(!!document.fullscreenElement);
      document.body.classList.toggle('preview-full', !!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  const s = () => useEditor.getState();
  const step = (dir: number) => {
    player.pause();
    s().seek(s().playhead + dir / fps);
  };
  return (
    <div className="transport" onPointerUp={(e) => (e.target as Element).closest('button') && (document.activeElement as HTMLElement)?.blur()}>
      <Timecode />
      <div className="transport-main">
        <button className="btn ghost icon" aria-label="Go to start" data-tip="Go to start" data-keys="Home" onClick={() => s().seek(0)}>
          <ChevronFirst size={17} />
        </button>
        <button className="btn ghost icon" aria-label="Previous frame" data-tip="Previous frame" data-keys="←" onClick={() => step(-1)}>
          <StepBack size={15} />
        </button>
        <button className="play" aria-label={playing ? 'Pause' : 'Play'} data-tip={playing ? 'Pause' : 'Play'} data-keys="Space" onClick={() => s().togglePlay()}>
          {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
        </button>
        <button className="btn ghost icon" aria-label="Next frame" data-tip="Next frame" data-keys="→" onClick={() => step(1)}>
          <StepForward size={15} />
        </button>
        <button className="btn ghost icon" aria-label="Go to end" data-tip="Go to end" data-keys="End" onClick={() => s().seek(Infinity)}>
          <ChevronLast size={17} />
        </button>
        <button className={`btn ghost icon loop${loop ? ' on' : ''}`} aria-label="Loop" aria-pressed={loop} data-tip={loop ? 'Stop looping' : 'Loop (the marked range, or everything)'} onClick={() => s().set({ loop: !loop })}>
          <Repeat size={15} />
        </button>
      </div>
      <div className="transport-side">
        <VolumeControl />
        <button
          className="btn ghost rate"
          data-tip="Preview speed (does not change the video)"
          onClick={(e) => openMenu(e.currentTarget, RATES.map((r) => ({ label: `${r}×`, checked: rate === r, onClick: () => (player.setRate(r), setRate(r)) })), 'right')}
        >
          {rate < 0 ? '−' : ''}
          {Math.abs(rate)}×
        </button>
        <button
          className="btn ghost quality"
          data-tip="Preview quality (exports are always full quality)"
          onClick={(e) =>
            openMenu(
              e.currentTarget,
              [
                { heading: 'Preview quality' },
                ...(['auto', 2160, 1080, 720, 540, 360] as const).map((q) => ({
                  label: q === 'auto' ? 'Automatic' : q === 2160 ? 'Full size' : `${q}p`,
                  checked: quality === q,
                  onClick: () => useUi.getState().set({ quality: q }),
                })),
              ],
              'right',
            )
          }
        >
          {quality === 'auto' ? 'Auto' : quality === 2160 ? 'Full' : `${quality}p`}
        </button>
        <button className={`btn ghost icon safe-toggle${safe ? ' on' : ''}`} aria-label="Guides" aria-pressed={safe} data-tip="Safe areas and thirds" onClick={() => useUi.getState().set({ safeAreas: !safe })}>
          <Frame size={15} />
        </button>
        <button
          className="btn ghost icon"
          aria-label="Save this frame"
          data-tip="Save this frame as a picture (thumbnail)"
          onClick={(e) =>
            openMenu(
              e.currentTarget,
              [
                { label: 'Download as PNG thumbnail', onClick: () => void saveFrame() },
                { label: 'Add to the media library', onClick: () => void frameToLibrary() },
              ],
              'right',
            )
          }
        >
          <Camera size={15} />
        </button>
        <button className="btn ghost icon" aria-label="Full screen" data-tip="Full screen" data-keys="F" onClick={toggleFullscreen}>
          {full ? <Minimize size={15} /> : <Maximize size={15} />}
        </button>
      </div>
    </div>
  );
}
