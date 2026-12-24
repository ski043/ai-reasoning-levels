// While a cut or an edge at a cut is dragged, the viewer shows both of its sides: the last picture before it and the
// first one after it.
import { useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';
import { timeToFrame } from '@shared/timing';
import type { Clip, Project } from '@shared/types';
import { findItem, itemBefore, type Placed } from '../edit/ops';
import { drawStill } from '../engine';
import { getProject } from '../state/store';
import { nameOf } from './facts';
import { clock } from './text';
import css from './TwoUp.module.css';

interface Cut { project: Project; before: Placed; after: Placed }
const useCut = create<{ cut: Cut | null }>()(() => ({ cut: null }));

/** `later`: the item that starts at the cut. Where nothing touches it, or there are only sounds, the viewer stays as it is. */
export function showBothSides(later: string | undefined): void {
  const p = getProject()!, after = later ? findItem(p, later) : undefined, before = after && itemBefore(p, after.id);
  if (!before || after.kind === 'audio') { hideBothSides(); return; }
  // A transition mixes the two. To place the cut they have to be seen one by one.
  const project = after.kind === 'clip' && (after.item as Clip).transition ? { ...p, clips: p.clips.map((c) => (c.id === after.id ? { ...c, transition: undefined } : c)) } : p;
  useCut.setState({ cut: { project, before, after } });
}
export function hideBothSides(): void { if (useCut.getState().cut) useCut.setState({ cut: null }); }

/** Draws one picture after the other. While one is on its way, only the latest wish is kept, so something new appears all the time. */
function painter(canvas: HTMLCanvasElement): (p: Project, frame: number) => Promise<void> {
  let next: [Project, number] | null = null, busy = false;
  return async (p, frame) => {
    next = [p, frame];
    if (busy) return;
    busy = true;
    while (next) { const [q, n]: [Project, number] = next; next = null; await drawStill(canvas, q, n).catch(() => {}); }
    busy = false;
  };
}

/** Name, and the moment in the file. */
const caption = (x: Placed, side: 'start' | 'end'): string => {
  const it = x.item as Clip;
  return it.mediaId ? `${nameOf(x.item)}  ${clock((side === 'start') !== !!it.reverse ? it.in : it.out)}` : nameOf(x.item);
};
const GAP = 8, CAPTION = 24;

export function TwoUp() {
  const on = useCut((s) => !!s.cut);
  return on && <Sides />;
}
function Sides() {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!, canvases = [...el.querySelectorAll('canvas')], names = [...el.querySelectorAll('figcaption')], paint = canvases.map(painter);
    const { width, height } = useCut.getState().cut!.project, k = Math.min((el.clientWidth - 3 * GAP) / 2 / width, (el.clientHeight - 2 * GAP - CAPTION) / height);
    for (const c of canvases) {
      Object.assign(c.style, { width: `${Math.round(width * k)}px`, height: `${Math.round(height * k)}px` });
      c.width = Math.round(width * k * devicePixelRatio);
      c.height = Math.round(height * k * devicePixelRatio);
    }
    const show = (cut: Cut | null) => {
      if (!cut) return;
      const at = timeToFrame(cut.after.start, cut.project.fps);
      void paint[0](cut.project, at - 1);
      void paint[1](cut.project, at);
      names[0].textContent = caption(cut.before, 'end');
      names[1].textContent = caption(cut.after, 'start');
    };
    show(useCut.getState().cut);
    return useCut.subscribe((s) => show(s.cut));
  }, []);
  return (
    <div ref={box} className={css.sides} data-two-up aria-hidden>
      <figure><canvas /><figcaption /></figure>
      <figure><canvas /><figcaption /></figure>
    </div>
  );
}
