import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { MediaItem } from '@shared/types';
import { cx, startDrag } from '../../../ui';
import { peaksOf } from '../../common/peaks';
import { frameCount, frameText, rateOf } from '../frames';
import { framesOf, setPart, useMediaState } from '../state';
import { drawStrip } from '../strips';
import type { Position } from './position';
import css from './ScrubBar.module.css';

/** The whole file from left to right, with the place that is shown and the wanted part. */
export function ScrubBar({ media: m, position }: { media: MediaItem; position: Position }) {
  const bar = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), head = useRef<HTMLSpanElement>(null);
  const part = useMediaState((s) => s.parts[m.id]), count = frameCount(m), { first, last } = framesOf(m, part);

  useEffect(() => {
    const el = canvas.current!;
    let gone = false;
    const paint = () => { if (!gone) void (m.type === 'video' ? drawStrip(el, m, () => !gone) : drawWave(el, m, () => !gone)).catch(() => { /* an empty bar works just as well */ }); };
    paint();
    const size = new ResizeObserver(paint);
    size.observe(el);
    return () => { gone = true; size.disconnect(); };
  }, [m.id, m.derived.video, m.derived.audio]);
  useEffect(() => position.subscribe(() => {
    const frame = position.read();
    if (head.current) head.current.style.left = `${((frame + 0.5) / count) * 100}%`;
    bar.current?.setAttribute('aria-valuenow', String(frame));
    bar.current?.setAttribute('aria-valuetext', frameText(frame, rateOf(m)));
  }), [position, count]);

  /** In frames, not yet whole ones. */
  const placeAt = (x: number) => { const r = bar.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (x - r.left) / r.width)) * count; };
  const scrub = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const again = position.playing(), show = (x: number) => position.go(Math.floor(placeAt(x)));
    show(e.clientX);
    startDrag(e, { cursor: 'ew-resize', onMove: (move) => show(move.clientX), onEnd: () => { if (again) position.toggle(); } });
  };
  const edge = (side: 'in' | 'out') => (e: ReactPointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const before = part ? { first, last } : null;
    startDrag(e, {
      cursor: 'ew-resize',
      onMove: (move) => {
        const at = Math.round(placeAt(move.clientX));
        setPart(m, side === 'in' ? { first: Math.min(at, last), last } : { first, last: Math.max(at - 1, first) });
        position.go(framesOf(m)[side === 'in' ? 'first' : 'last']);
      },
      onCancel: () => setPart(m, before),
    });
  };
  const share = (frames: number) => `${(frames / count) * 100}%`;
  return (
    <div ref={bar} className={css.bar} role="slider" tabIndex={0} aria-label="Place in the file" aria-valuemin={0} aria-valuemax={count - 1} aria-valuenow={0} onPointerDown={scrub}>
      <canvas ref={canvas} className={css.picture} aria-hidden />
      <span className={css.out} style={{ left: 0, width: share(first) }} />
      <span className={css.out} style={{ right: 0, width: share(count - last - 1) }} />
      <span className={cx(css.range, part && css.set)} style={{ left: share(first), right: share(count - last - 1) }} />
      <span className={cx(css.handle, css.start, part && css.set)} style={{ left: share(first) }} onPointerDown={edge('in')} title="Start of the part (I)" />
      <span className={cx(css.handle, css.end, part && css.set)} style={{ left: share(last + 1) }} onPointerDown={edge('out')} title="End of the part (O)" />
      <span ref={head} className={css.head} />
    </div>
  );
}

async function drawWave(canvas: HTMLCanvasElement, m: MediaItem, wanted: () => boolean): Promise<void> {
  const peaks = await peaksOf(m.id), ratio = Math.min(2, window.devicePixelRatio || 1), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio), n = peaks.length >> 1;
  if (!wanted() || !w || !n) return;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = getComputedStyle(canvas).getPropertyValue('--ink-3');
  for (let x = 0; x < w; x++) {
    let top = 0;
    for (let i = Math.floor((x * n) / w), to = Math.max(i + 1, Math.floor(((x + 1) * n) / w)); i < to; i++) top = Math.max(top, peaks[2 * i]);
    const height = Math.max(1, (top / 255) * (h - 6 * ratio));
    ctx.fillRect(x, (h - height) / 2, 1, height);
  }
}
