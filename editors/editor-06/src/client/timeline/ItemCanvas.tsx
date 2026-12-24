import { useEffect, useLayoutEffect, useRef } from 'react';
import type { AnyItem, MediaItem } from '@shared/types';
import { itemColors } from './colors';
import { drawItem } from './draw-item';
import type { Look } from './facts';
import type { Parts } from './layout';
import { addPainting, repaint, sized, type Painting } from './paint';
import { getSpan, view } from './view';
import css from './Items.module.css';

export interface ItemCanvasProps {
  item: AnyItem; media: MediaItem | undefined; look: Look; parts: Parts; start: number; end: number; height: number;
  joinedIn: boolean; joinedOut: boolean;
  /** Changes when more or less of the item comes near the window. */
  from: number; to: number;
}

/** Browsers give up on canvases much wider than this. */
const MAX_PIXELS = 16_000;

/**
 * Pictures and waveform. The canvas is placed in seconds, so while zooming it stretches with its item until it is drawn
 * again, and scrolling needs no drawing at all.
 */
export function ItemCanvas(props: ItemCanvasProps) {
  const canvas = useRef<HTMLCanvasElement>(null), live = useRef(props), painting = useRef<Painting>(null);
  live.current = props;
  useLayoutEffect(() => {
    let painted: { from: number; to: number; pps: number } | null = null;
    const area = () => {
      // Read when it is drawn: the window may have moved on since.
      const { start, end } = live.current, s = getSpan();
      return { from: Math.max(0, s.from - start), to: Math.min(end - start, s.to - start) };
    };
    const p: Painting = {
      get mediaId() { return live.current.media?.id ?? null; },
      urgency() {
        const { start, end } = live.current;
        const seen = start * view.pps - view.left < view.width && end * view.pps > view.left;
        if (!painted) return seen ? 0 : 1;
        return Math.abs(Math.log(view.pps / painted.pps)) > 0.7 && seen ? 1 : seen ? 2 : 3;
      },
      paint() {
        const el = canvas.current, { item, media, look, parts, height, joinedIn, joinedOut } = live.current, { from, to } = area(), { pps } = view;
        const width = (to - from) * pps;
        if (!el || width <= 0) return;
        painted = { from, to, pps };
        const scale = Math.min(devicePixelRatio || 1, MAX_PIXELS / width);
        const c = sized(el, width * scale, height * scale);
        el.style.left = `calc(var(--pps) * ${from}px)`;
        // A little wider than what is drawn, because the canvas grows in steps.
        el.style.width = `calc(var(--pps) * ${(el.width / scale) / pps}px)`;
        el.style.height = `${el.height / scale}px`;
        c.setTransform(scale, 0, 0, scale, 0, 0);
        drawItem({ c, item, media, parts, height, from, to, pps, joinedIn, joinedOut, colors: itemColors(look) });
      },
    };
    painting.current = p;
    const off = addPainting(p), offZoom = view.onZoom(() => repaint(p));
    return () => { off(); offZoom(); };
  }, []);
  const { item, media, parts, height, joinedIn, joinedOut, from, to, look } = props;
  useEffect(() => { if (painting.current) repaint(painting.current); }, [item, media, parts, height, joinedIn, joinedOut, from, to, look]);
  return <canvas ref={canvas} className={css.canvas} aria-hidden />;
}
