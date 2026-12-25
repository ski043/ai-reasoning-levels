// Look at a file on its own, mark the part you want, and put just that on the timeline.
// Keys: Space / K / J / L play, I / O mark, E adds to the end, Q adds above at the playhead.
import { Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api.ts';
import * as ops from '../../state/ops.ts';
import { player, useEditor } from '../../state/store.ts';
import type { MediaItem } from '../../../../shared/types.ts';
import { Modal } from '../common/Modal.tsx';
import { MUSIC_MOVED } from '../edit.ts';
import { clock, shortDuration, timecode } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';
import { useUi } from '../uiStore.ts';
import { addToLibrary } from './projectFiles.ts';
import { drawStrip } from './sourceStrip.ts';

export function SourceViewer() {
  const id = useUi((s) => s.viewing);
  const item = useEditor((s) => (id ? s.media[id] : undefined));
  if (!id || !item) return null;
  return <Viewer key={id} item={item} />;
}

const close = () => useUi.getState().set({ viewing: null });

function Viewer({ item }: { item: MediaItem }) {
  if (item.type === 'image') {
    return (
      <Modal title={item.name} onClose={close} width={760} className="viewer">
        <img className="viewer-picture" src={api.mediaUrl(item.id, item.status === 'ready' ? 'proxy' : 'file')} alt={item.name} />
        <p className="dim">
          {item.width} × {item.height}
        </p>
      </Modal>
    );
  }
  return <Player item={item} />;
}

type Target = 'main' | 'overlay' | 'audio';

function Player({ item }: { item: MediaItem }) {
  const element = useRef<HTMLVideoElement>(null);
  const duration = item.duration ?? 0;
  const fps = item.fps || 30;
  const frame = 1 / fps;
  const [time, setTime] = useState(0);
  /** playback speed: 0 stands still, below 0 runs backwards */
  const [rate, setRate] = useState(0);
  const [part, setPart] = useState({ from: 0, to: duration });
  const [skim, setSkim] = useState<number | null>(null);
  const [skimming, setSkimming] = useState(() => loadPref('viewerSkim', true));
  const [stay, setStay] = useState(() => loadPref('viewerStay', false));
  const [note, setNote] = useState('');
  const [source, setSource] = useState(() => api.mediaUrl(item.id, item.type === 'video' && item.status === 'ready' ? 'proxy' : 'file'));
  const clamp = (t: number) => Math.max(0, Math.min(duration, t));
  /** play stops here when it was started inside the marked part */
  const stopAt = useRef<number | null>(null);
  const now = useRef(0);

  const show = (t: number) => {
    const v = element.current;
    if (v && Math.abs(v.currentTime - t) > 1e-4) v.currentTime = t;
  };
  const seek = (t: number) => {
    now.current = clamp(t);
    setTime(now.current);
    show(now.current);
  };
  const pause = () => {
    element.current?.pause();
    setRate(0);
    stopAt.current = null;
  };
  const play = (speed: number) => {
    const v = element.current;
    if (!v) return;
    setSkim(null);
    if (speed > 0) {
      // at the very end there is nothing left to play: begin the marked part again
      if (now.current >= duration - frame || (speed === 1 && Math.abs(now.current - part.to) < frame / 2)) seek(part.from);
      else show(now.current);
      stopAt.current = now.current < part.to - frame && part.to < duration - frame ? part.to : null;
      v.playbackRate = speed;
      void v.play().catch(() => setRate(0));
    } else {
      v.pause();
      stopAt.current = null;
    }
    setRate(speed);
  };

  useEffect(() => {
    player.pause();
  }, []);

  useEffect(() => {
    if (!rate) return;
    let raf = 0, last = performance.now();
    const tick = (at: number) => {
      const v = element.current;
      if (v) {
        if (rate > 0) {
          now.current = v.currentTime;
          if (stopAt.current !== null && v.currentTime >= stopAt.current - 0.01) {
            const end = stopAt.current;
            pause();
            seek(end);
            return;
          }
          if (v.ended) setRate(0);
        } else {
          // browsers cannot play backwards: step through the file instead
          now.current = Math.max(0, now.current + (rate * Math.min(100, at - last)) / 1000);
          if (!v.seeking) v.currentTime = now.current;
          if (now.current <= 0) setRate(0);
        }
        setTime(now.current);
      }
      last = at;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [rate]);

  /** where a mark goes: under the skimming pointer, else where the player stands */
  const here = () => skim ?? now.current;
  const markIn = () => {
    const t = Math.min(here(), duration - frame);
    setPart((p) => ({ from: t, to: t >= p.to - frame / 2 ? duration : p.to }));
  };
  const markOut = () => {
    const t = Math.max(here(), frame);
    setPart((p) => ({ from: t <= p.from + frame / 2 ? 0 : p.from, to: t }));
  };

  const add = (track: Target) => {
    const { project, media, magnetic, playhead, apply, select, toast, seek: seekTimeline } = useEditor.getState();
    if (!project) return;
    if (track === 'main' && project.tracks?.main?.locked) return toast('The main track is locked.');
    let added = '';
    const time = track === 'main' ? undefined : track === 'audio' ? ops.soundTime(project, item, playhead) : playhead;
    apply('Add part of a file', (d) => {
      added = ops.addMedia(d, item, { track, time, magnetic, media, part: { from: part.from, to: part.to } });
    });
    if (!added) return;
    const moved = track === 'audio' && time !== playhead;
    if (moved) toast(MUSIC_MOVED);
    select([added]);
    addToLibrary(project.id, [item.id]);
    pause();
    if (!stay) return close();
    const where = track === 'main' ? 'to the end of your video' : track === 'overlay' ? 'above at the playhead' : moved ? 'under the video' : 'at the playhead';
    setNote(`Added ${shortDuration(part.to - part.from)} ${where}.`);
    // the next part is put after this one, on the timeline and in the file
    if (track !== 'main') {
      const found = ops.findItem(useEditor.getState().project!, added);
      if (found) seekTimeline(ops.itemEnd(found));
    }
    if (part.to < duration - 0.2) {
      seek(part.to);
      setPart({ from: part.to, to: duration });
    }
  };
  const primary: Target = item.type === 'audio' ? 'audio' : 'main';

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const target = e.target as HTMLElement;
    if (e.metaKey || e.ctrlKey || e.altKey || target.matches('input[type="text"], input:not([type]), textarea, select')) return;
    // the handles move with the arrows themselves
    if (target.classList.contains('sv-handle') && e.key.startsWith('Arrow')) return;
    const k = e.key.toLowerCase();
    if (k === ' ') rate ? pause() : play(1);
    else if (k === 'k') pause();
    else if (k === 'l') play(rate > 0 ? Math.min(4, rate * 2) : 1);
    else if (k === 'j') play(rate < 0 ? Math.max(-4, rate * 2) : -1);
    else if (k === 'i') e.shiftKey ? (pause(), seek(part.from)) : markIn();
    else if (k === 'o') e.shiftKey ? (pause(), seek(part.to)) : markOut();
    else if (k === 'arrowleft' || k === 'arrowright') {
      pause();
      seek(now.current + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : frame));
    } else if (k === 'home') (pause(), seek(0));
    else if (k === 'end') (pause(), seek(duration));
    else if (k === 'e') add(primary);
    else if (k === 'q' && item.type === 'video') add('overlay');
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current(e);
    addEventListener('keydown', down, true);
    return () => removeEventListener('keydown', down, true);
  }, []);

  const Media = item.type === 'video' ? 'video' : 'audio';
  const shown = skim ?? time;
  return (
    <Modal
      title={item.name}
      onClose={close}
      width={840}
      className="viewer"
      footer={
        <>
          <label className="sv-stay" data-tip="Stay here after adding, to pick the next part">
            <input type="checkbox" checked={stay} onChange={(e) => (setStay(e.target.checked), savePref('viewerStay', e.target.checked))} />
            Keep open
          </label>
          <span className="grow sv-note" role="status">
            {note}
          </span>
          {item.type === 'video' && item.hasAudio && (
            <button className="btn large" onClick={() => add('audio')}>
              Add sound only
            </button>
          )}
          {item.type === 'video' && (
            <button className="btn large" onClick={() => add('overlay')} data-tip="Put this part over the video at the playhead" data-keys="Q">
              Add above at playhead
            </button>
          )}
          <button className="btn large primary" data-autofocus onClick={() => add(primary)} data-keys="E">
            {item.type === 'audio' ? 'Add at playhead' : 'Add to end of video'}
          </button>
        </>
      }
    >
      <div>
        <Media
          ref={element}
          src={source}
          preload="auto"
          playsInline
          className={item.type === 'video' ? 'viewer-picture sv-picture' : ''}
          onClick={() => (rate ? pause() : play(1))}
          onEnded={() => setRate(0)}
          onLoadedMetadata={() => show(now.current)}
          onError={() => setSource(api.mediaUrl(item.id, 'file'))}
        />
        <Scrubber
          item={item}
          part={part}
          time={time}
          skim={skim}
          frame={frame}
          onScrub={(t) => (pause(), setSkim(null), seek(t))}
          onSkim={(t) => {
            if (!skimming || rate) return;
            setSkim(t === null ? null : clamp(t));
            show(t === null ? now.current : clamp(t));
          }}
          onTrim={(edge, t) => {
            pause();
            setSkim(null);
            const value = edge === 'from' ? Math.max(0, Math.min(part.to - frame, t)) : Math.min(duration, Math.max(part.from + frame, t));
            setPart((p) => ({ ...p, [edge]: value }));
            // the picture shows the first or the last frame that will be used
            seek(edge === 'from' ? value : value - frame / 2);
          }}
        />
        <div className="sv-controls">
          <button className="btn icon" onClick={() => (rate ? pause() : play(1))} aria-label="Play or pause" data-tip="Play or pause" data-keys="Space">
            {rate ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <span className="mono" aria-label="Position in the file">
            {timecode(shown, fps)}
          </span>
          <span className="sv-rate">{rate && rate !== 1 ? `${rate}×` : ''}</span>
          <span className="dim">
            {shortDuration(part.to - part.from)} selected of {clock(duration)}
          </span>
          <span className="grow" />
          <label className="sv-stay dim" data-tip="Show the picture under the pointer as it moves over the strip">
            <input type="checkbox" checked={skimming} onChange={(e) => (setSkimming(e.target.checked), savePref('viewerSkim', e.target.checked))} />
            Skim
          </label>
          <button className="btn" onClick={markIn} data-tip="Start the part here" data-keys="I">
            Mark start {timecode(part.from, fps)}
          </button>
          <button className="btn" onClick={markOut} data-tip="End the part here" data-keys="O">
            Mark end {timecode(part.to, fps)}
          </button>
        </div>
        <p className="hint">J, K and L play backwards, stop and play forwards. Drag the coloured handles to trim the part.</p>
      </div>
    </Modal>
  );
}

interface ScrubberProps {
  item: MediaItem;
  part: { from: number; to: number };
  time: number;
  skim: number | null;
  frame: number;
  onScrub(t: number): void;
  onSkim(t: number | null): void;
  onTrim(edge: 'from' | 'to', t: number): void;
}

/** filmstrip and waveform of the whole file, with the marked part and its two handles */
function Scrubber({ item, part, time, skim, frame, onScrub, onSkim, onTrim }: ScrubberProps) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const duration = item.duration ?? 0;
  const project = useEditor((s) => s.project);
  // parts of this file that are already in the video
  const used = useMemo(
    () =>
      project
        ? [...project.clips, ...(project.overlays ?? []), ...project.audio]
            .filter((c) => c.mediaId === item.id)
            .map((c) => ({ id: c.id, from: c.in, to: c.out }))
        : [],
    [project, item.id, duration],
  );
  useEffect(() => drawStrip(canvas.current!, item), [item.id, item.status, item.filmstrip]);

  const at = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration;
  };
  const percent = (t: number) => `${(Math.max(0, Math.min(1, t / (duration || 1))) * 100).toFixed(3)}%`;

  const handle = (edge: 'from' | 'to') => ({
    role: 'slider',
    'aria-label': edge === 'from' ? 'Start of the part' : 'End of the part',
    'aria-valuemin': 0,
    'aria-valuemax': duration,
    'aria-valuenow': part[edge],
    style: { left: percent(part[edge]) },
    onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.dataset.grab = String(at(e.clientX) - part[edge]);
    },
    onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
      e.stopPropagation();
      if (e.buttons & 1 && e.currentTarget.hasPointerCapture(e.pointerId)) onTrim(edge, at(e.clientX) - Number(e.currentTarget.dataset.grab ?? 0));
    },
    onKeyDown(e: React.KeyboardEvent) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      onTrim(edge, part[edge] + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : frame));
    },
  });

  return (
    <div className="sv-track">
      <div
        ref={box}
        className={`sv-scrub${item.type === 'audio' ? ' sound' : ''}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          onScrub(at(e.clientX));
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId) && e.buttons & 1) onScrub(at(e.clientX));
          else if (!e.buttons) onSkim(at(e.clientX));
        }}
        onPointerLeave={() => onSkim(null)}
      >
        <canvas ref={canvas} />
        <i className="sv-shade" style={{ left: 0, width: percent(part.from) }} />
        <i className="sv-shade" style={{ left: percent(part.to), right: 0 }} />
        <i className="sv-range" style={{ left: percent(part.from), width: percent(part.to - part.from) }} />
        {used.map((u) => (
          <i key={u.id} className="sv-used" style={{ left: percent(u.from), width: percent(u.to - u.from) }} />
        ))}
        <i className="sv-head" style={{ left: percent(time) }} />
        {skim !== null && <i className="sv-skim" style={{ left: percent(skim) }} />}
        <button className="sv-handle in" {...handle('from')} />
        <button className="sv-handle out" {...handle('to')} />
      </div>
    </div>
  );
}
