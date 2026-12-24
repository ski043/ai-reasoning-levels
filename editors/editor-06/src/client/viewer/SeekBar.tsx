import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { projectFrames } from '@shared/timing';
import { player } from '../engine/player';
import { useProject } from '../state/hooks';
import { formatDuration, startDrag } from '../ui';
import css from './Viewer.module.css';

/** The whole video as one line, for full screen, where there is no timeline. */
export function SeekBar() {
  const root = useRef<HTMLDivElement>(null), fill = useRef<HTMLDivElement>(null), p = useProject(), total = p ? projectFrames(p) : 0, fps = p?.fps ?? 30;
  useEffect(() => {
    const show = () => {
      const { frame } = player.state;
      if (fill.current) fill.current.style.transform = `scaleX(${total ? Math.min(1, frame / total) : 0})`;
      root.current?.setAttribute('aria-valuenow', String(frame));
      root.current?.setAttribute('aria-valuetext', formatDuration(frame / fps));
    };
    show();
    return player.subscribe(show);
  }, [total, fps]);
  const press = (e: PointerEvent) => {
    if (e.button !== 0 || !root.current) return;
    e.preventDefault();
    const b = root.current.getBoundingClientRect(), playing = player.state.playing;
    const to = (x: number) => player.seek(Math.round((total * Math.min(b.width, Math.max(0, x - b.left))) / b.width), { scrub: true });
    if (playing) player.pause();
    to(e.clientX);
    const end = () => { player.seek(player.state.frame); if (playing) player.play(); };
    startDrag(e, { onMove: (ev) => to(ev.clientX), onEnd: end, onCancel: end });
  };
  const key = (e: KeyboardEvent) => {
    const by: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, PageDown: -10 * fps, PageUp: 10 * fps };
    if (!(e.key in by)) return;
    e.preventDefault();
    player.step(Math.round(by[e.key] * (e.shiftKey ? fps : 1)));
  };
  return (
    <div ref={root} className={css.seek} role="slider" tabIndex={0} aria-label="Position in the video" aria-valuemin={0} aria-valuemax={total} onPointerDown={press} onKeyDown={key}>
      <div className={css.track}><div ref={fill} className={css.fill} /></div>
    </div>
  );
}
