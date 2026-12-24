import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Project } from '@shared/types';
import { allItems, beatTimes } from '../edit/ops';
import { useEditor } from '../state/store';
import { plainColor } from './colors';
import { MarkerFlags } from './MarkerFlags';
import { sized } from './paint';
import { ticksFor } from './ticks';
import { getSpan, TICKS, useSpan, view } from './view';
import css from './Ruler.module.css';

/** Times, in and out points, markers. The playhead's grip is added by the playhead itself. */
export function Ruler({ project }: { project: Project }) {
  return (
    <>
      <Scale project={project} />
      <RangeBand />
      <MarkerFlags project={project} />
    </>
  );
}

function Scale({ project: p }: { project: Project }) {
  const canvas = useRef<HTMLCanvasElement>(null), span = useSpan(), live = useRef(p);
  live.current = p;
  const draw = useRef(() => { if (canvas.current) drawScale(canvas.current, live.current); }).current;
  useLayoutEffect(draw, [draw, span, p.fps, p.audio, p.clips, p.overlays]);
  useEffect(() => {
    void document.fonts.ready.then(draw);
    return view.onZoom(draw);
  }, [draw]);
  return <canvas ref={canvas} className={css.scale} aria-hidden />;
}

function drawScale(el: HTMLCanvasElement, p: Project): void {
  const { from, to } = getSpan(), { pps } = view, width = Math.min(16_000, (to - from) * pps), scale = Math.min(devicePixelRatio || 1, 16_000 / width);
  const c = sized(el, width * scale, TICKS * scale), line = plainColor('var(--line-strong)'), ink = plainColor('var(--ink-3)');
  Object.assign(el.style, { left: `calc(var(--pps) * ${from}px)`, width: `${el.width / scale}px`, height: `${el.height / scale}px` });
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.font = `450 11px ${getComputedStyle(el).fontFamily}`;
  c.textBaseline = 'alphabetic';
  const sharp = (t: number) => Math.round((t - from) * pps * scale) / scale;
  // Starts a little earlier, so a number that is cut off on the left is still there.
  for (const { t, label } of ticksFor(from - 100 / pps, to, pps, p.fps)) {
    const x = sharp(t);
    c.fillStyle = line;
    c.fillRect(x, label ? TICKS - 10 : TICKS - 4, 1, label ? 10 : 4);
    if (label) { c.fillStyle = ink; c.fillText(label, x + 7, TICKS - 8); }
  }
  drawBeats(c, p, from, to, pps, sharp);
}

/** Beats of music, so they can be seen above every track. */
function drawBeats(c: CanvasRenderingContext2D, p: Project, from: number, to: number, pps: number, sharp: (t: number) => number): void {
  c.fillStyle = plainColor('var(--sound)');
  for (const x of allItems(p)) {
    if (x.end < from || x.start > to) continue;
    const beats = beatTimes(x.item);
    if (beats.length < 2 || ((beats[beats.length - 1] - beats[0]) / (beats.length - 1)) * pps < 4) continue;
    for (const t of beats) if (t >= from && t <= to) c.fillRect(sharp(t), TICKS - 3, 1.5, 3);
  }
}

/** The part between the in and out points. */
function RangeBand() {
  const range = useEditor((s) => s.range);
  if (!range) return null;
  return (
    <div className={css.range} data-range style={{ left: `calc(var(--pps) * ${range.start}px)`, width: `calc(var(--pps) * ${range.end - range.start}px)` }}>
      <i className={css.bar} data-range-part="all" title="Drag to move the marked part" />
      <i className={css.in} data-range-part="start" title="In point" />
      <i className={css.out} data-range-part="end" title="Out point" />
    </div>
  );
}
