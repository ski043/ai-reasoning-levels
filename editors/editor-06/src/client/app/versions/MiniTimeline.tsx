import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { projectDuration } from '@shared/timing';
import type { Project } from '@shared/types';
import { trackRows } from '../../edit/ops';
import { formatDuration, startDrag } from '../../ui';
import css from './Versions.module.css';

const COLOURS = { clip: '--clip', overlay: '--over', title: '--title', audio: '--sound' } as const;
const ROW = 7, GAP = 2, EDGE = 4, MOST_ROWS = 14;

function draw(canvas: HTMLCanvasElement, p: Project, duration: number): void {
  const ctx = canvas.getContext('2d'), scale = devicePixelRatio, { width, height } = canvas.getBoundingClientRect();
  if (!ctx || !width) return;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  ctx.scale(scale, scale);
  const style = getComputedStyle(canvas), rows = trackRows(p).filter((r) => r.items.length).slice(0, MOST_ROWS);
  const each = Math.min(ROW + GAP, (height - 2 * EDGE + GAP) / rows.length), top = (height - rows.length * each + GAP) / 2;
  rows.forEach((row, i) => {
    for (const { item, kind, start, end } of row.items) {
      const x = (start / duration) * width, w = ((end - start) / duration) * width;
      ctx.fillStyle = style.getPropertyValue('text' in item && item.caption ? '--caption' : 'kind' in item && item.kind === 'adjust' ? '--adjust' : COLOURS[kind]);
      ctx.fillRect(x, top + i * each, Math.max(1, w > 3 ? w - 1 : w), Math.max(1, each - GAP));
    }
  });
}

/** The whole project as a thin picture of its tracks. Moving over it chooses the moment to look at. */
export function MiniTimeline({ project: p, time, onChange }: { project: Project; time: number; onChange(t: number): void }) {
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), duration = Math.max(projectDuration(p), 0.1);
  useLayoutEffect(() => { if (canvas.current) draw(canvas.current, p, duration); }, [p, duration]);
  const put = (t: number) => onChange(Math.min(Math.max(0, duration - 1 / p.fps), Math.max(0, t)));
  const at = (x: number) => { const r = box.current!.getBoundingClientRect(); put(((x - r.left) / r.width) * duration); };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, PageDown: 10, PageUp: -10, Home: -Infinity, End: Infinity }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    put(time + (Number.isFinite(step) ? step * Math.max(1 / p.fps, duration / 100) : step > 0 ? duration : -duration));
  };
  return (
    <div
      ref={box}
      className={css.mini}
      role="slider"
      tabIndex={0}
      aria-label="Moment to look at"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={time}
      aria-valuetext={formatDuration(time)}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => { if (e.button !== 0) return; at(e.clientX); startDrag(e, { onMove: (m) => at(m.clientX) }); }}
    >
      <canvas ref={canvas} aria-hidden />
      <span className={css.head} style={{ left: `${(time / duration) * 100}%` }} />
    </div>
  );
}
