// Speed that changes within a clip: ready-made shapes, and the curve itself with points to drag. From left to right lies
// the part of the file that is used, so a point stays at its picture while the length on the timeline changes.
import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { frameToTime, playedAt, reachedAt, speedAt, speedOf, timeToFrame, type CurvePoint } from '@shared/timing';
import type { Clip, Project } from '@shared/types';
import { MAX_SPEED, MIN_SPEED, setSpeedCurve, shapeOf, SPEED_SHAPES, type Ctx } from '../../edit/ops';
import { applyShape } from '../../edit/speed-actions';
import { player } from '../../engine/player';
import { begin, cancel, commit, end, update, useEditor } from '../../state/store';
import { PERCENT_FROM } from '../../timeline/facts';
import { clamp, cx, formatDuration, IconButton, NumberField, Row, startDrag, Timecode } from '../../ui';
import { gesture } from '../model/shared';
import { Note } from '../parts/rows';
import css from './SpeedCurve.module.css';

/** Points at least this part of the clip apart, so that each can still be grabbed. */
const APART = 0.01;
const FLAT: readonly CurvePoint[] = [{ at: 0, v: 1 }, { at: 1, v: 1 }];
const LINES = [4, 1, 0.25];

/** Height in the drawing, 0 at the top. Twice as fast is always the same step up. */
const heightOf = (speed: number, low = MIN_SPEED, high = MAX_SPEED) => 1 - Math.log(clamp(speed, low, high) / low) / Math.log(high / low);
const speedAtHeight = (y: number) => MIN_SPEED * (MAX_SPEED / MIN_SPEED) ** (1 - clamp(y, 0, 1));
/** As fine as it can be seen. */
const tidy = (speed: number) => { const step = speed < 1 ? 0.01 : speed < 4 ? 0.05 : 0.1; return clamp(Math.round(speed / step) * step, MIN_SPEED, MAX_SPEED); };
export const speedText = (speed: number) => `${Math.round(speed * 100) / 100}×`;

/** The line through the points in a box of 100 by 100. Between two points v² is a straight line over the file. */
function linePath(points: readonly CurvePoint[], height: (v: number) => number): string {
  const out: string[] = [];
  points.forEach((p, i) => {
    const before = points[i - 1], steps = !before || before.v === p.v ? 1 : 12;
    for (let k = before ? 1 : steps; k <= steps; k++) {
      const x = k / steps, v = before ? Math.sqrt(before.v ** 2 + (p.v ** 2 - before.v ** 2) * x) : p.v;
      out.push(`${out.length ? 'L' : 'M'}${(100 * (before ? before.at + (p.at - before.at) * x : p.at)).toFixed(2)} ${(100 * height(v)).toFixed(2)}`);
    }
  });
  return out.join('');
}

export function ShapeTiles({ ids, points }: { ids: readonly string[]; /** null: several different ones. */ points: readonly CurvePoint[] | null | undefined }) {
  const now = points === null ? undefined : shapeOf(points), box = useRef<HTMLDivElement>(null);
  const keys = (e: KeyboardEvent) => {
    const by = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 } as Record<string, number>)[e.key], all = [...box.current!.querySelectorAll('button')];
    if (!by) return;
    e.preventDefault(); e.stopPropagation();
    all[all.indexOf(document.activeElement as HTMLButtonElement) + by]?.focus();
  };
  return (
    <div ref={box} className={css.shapes} role="radiogroup" aria-label="Speed curve" onKeyDown={keys}>
      {SPEED_SHAPES.map((s, i) => (
        <button
          key={s.id} type="button" role="radio" aria-checked={s === now} title={s.points ? undefined : 'One speed from beginning to end'} tabIndex={s === now || (!now && !i) ? 0 : -1}
          className={cx(css.shape, s === now && css.on)} onMouseDown={(e) => e.preventDefault()} onClick={() => applyShape(ids, s)}
        >
          <svg viewBox="-4 0 108 100" preserveAspectRatio="none" aria-hidden><path d={linePath(s.points ?? FLAT, (v) => 0.12 + 0.76 * heightOf(v, 0.2, 6))} /></svg>
          <span>{s.name}</span>
        </button>
      ))}
    </div>
  );
}

/** Where the playhead stands in the part of the file that is used, 0..1. Less or more outside of the clip. */
const playheadShare = (item: Clip, fps: number) => playedAt(item, frameToTime(player.state.frame, fps) - item.start) / (item.out - item.in);

/** Moves the line of the playhead without drawing the component again. */
function usePlayheadLine(item: Clip, fps: number, line: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const show = () => {
      const share = playheadShare(item, fps), el = line.current;
      if (!el) return;
      el.style.left = `${clamp(share, 0, 1) * 100}%`;
      el.dataset.outside = String(share < 0 || share > 1);
    };
    show();
    return player.subscribe(show);
  }, [item, fps, line]);
}

export function CurveEditor({ ids, item }: { ids: readonly string[]; item: Clip }) {
  const fps = useEditor((s) => s.project?.fps ?? 30), [chosen, choose] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null), line = useRef<HTMLSpanElement>(null), ghost = useRef<HTMLElement>(null);
  const base = speedOf(item), points = item.speedCurve ?? FLAT, last = points.length - 1, picked = chosen !== null && chosen <= last ? chosen : null;
  usePlayheadLine(item, fps, line);

  const used = item.out - item.in, localAt = (share: number) => reachedAt(item, share * used), speedOn = (share: number) => speedAt(item, localAt(share));
  const goTo = (share: number, scrub = false) => {
    const first = timeToFrame(item.start, fps), at = timeToFrame(item.start + localAt(clamp(share, 0, 1)), fps);
    player.pause();
    player.seek(clamp(at, first, Math.max(first, timeToFrame(item.start + localAt(1), fps) - 1)), { scrub });
  };
  const write = (list: readonly CurvePoint[]) => (p: Project, ctx: Ctx) => setSpeedCurve(p, ctx, [...ids], list);
  const place = (e: { clientX: number; clientY: number }) => {
    const box = plot.current!.getBoundingClientRect(), at = clamp((e.clientX - box.left) / box.width, 0, 1);
    return { box, at, off: e.clientY - box.top - heightOf(speedOn(at)) * box.height };
  };
  /** Whether a press there takes hold of the line. */
  const isFree = (at: number) => points.every((p) => Math.abs(p.at - at) > APART);

  const dragPoint = (e: PointerEvent, list: readonly CurvePoint[], i: number, added: boolean) => {
    const box = plot.current!.getBoundingClientRect(), from = list[i], y = heightOf(from.v * base), now = playheadShare(item, fps), inner = i > 0 && i < list.length - 1;
    const levels = [1, ...[list[i - 1], list[i + 1]].filter((p) => p !== undefined).map((p) => p.v * base)];
    let open = false;
    choose(i);
    startDrag(e, {
      cursor: 'grabbing', threshold: 3,
      onMove(ev, dx, dy) {
        if (!open) { begin(added ? 'Add speed point' : 'Change speed curve'); open = true; }
        let at = from.at + dx / box.width, speed = tidy(speedAtHeight(y + dy / box.height));
        // Sticks to the playhead, to 1× and to the height of its neighbours; Shift switches that off.
        if (!ev.shiftKey) {
          if (Math.abs(at - now) * box.width < 5) at = now;
          speed = levels.find((v) => Math.abs(heightOf(v) - y - dy / box.height) * box.height < 4) ?? speed;
        }
        at = inner ? clamp(at, list[i - 1].at + APART, list[i + 1].at - APART) : from.at;
        update(write(list.map((p, k) => (k === i ? { at, v: speed / base } : p))));
      },
      onEnd(_, moved) {
        if (open) end();
        else if (added && !moved) commit('Add speed point', write(list));
        if (!moved) goTo(from.at);
      },
      onCancel() { if (open) cancel(); if (added) choose(null); },
    });
  };
  const add = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const { at, off } = place(e);
    if (Math.abs(off) > 10 || !isFree(at)) { choose(null); return; }
    const list = [...points, { at, v: speedOn(at) / base }].sort((a, b) => a.at - b.at);
    if (ghost.current) ghost.current.hidden = true;
    dragPoint(e, list, list.findIndex((p) => p.at === at), true);
  };
  const hover = (e: PointerEvent) => {
    const el = ghost.current, { at, off } = place(e), on = e.buttons === 0 && Math.abs(off) <= 10 && isFree(at) && !(e.target as Element).closest('button');
    if (!el) return;
    el.hidden = !on;
    plot.current!.style.cursor = on ? 'copy' : '';
    if (on) { el.style.left = `${at * 100}%`; el.style.top = `${heightOf(speedOn(at)) * 100}%`; }
  };
  const remove = (i: number) => {
    if (i <= 0 || i >= last) return;
    commit('Delete speed point', write(points.filter((_, k) => k !== i)));
    choose(i - 1);
    requestAnimationFrame(() => plot.current?.querySelectorAll<HTMLElement>('button')[i - 1]?.focus());
  };
  const keys = (i: number) => (e: KeyboardEvent) => {
    const p = points[i], speed = p.v * base, step = (speed < 1 ? 0.05 : speed < 4 ? 0.1 : 0.5) * (e.shiftKey ? 5 : 1), aside = e.shiftKey ? 0.05 : 0.01;
    const up = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0, right = e.key === 'ArrowRight' ? aside : e.key === 'ArrowLeft' ? -aside : 0;
    if (e.key === 'Delete' || e.key === 'Backspace') remove(i);
    else if (up || right) {
      const at = i > 0 && i < last ? clamp(p.at + right, points[i - 1].at + APART, points[i + 1].at - APART) : p.at;
      commit('Change speed curve', write(points.map((x, k) => (k === i ? { at, v: up ? clamp(Math.round((speed + up) * 100) / 100, MIN_SPEED, MAX_SPEED) / base : x.v } : x))), { coalesce: `speed-point:${item.id}` });
    } else return;
    e.preventDefault(); e.stopPropagation();
  };
  const scrub = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const box = e.currentTarget.getBoundingClientRect(), share = (x: number) => (x - box.left) / box.width;
    goTo(share(e.clientX), true);
    startDrag(e, { cursor: 'ew-resize', onMove: (ev) => goTo(share(ev.clientX), true), onEnd: (ev) => { if (ev) goTo(share(ev.clientX)); } });
  };

  return (
    <div className={css.editor} role="group" aria-label="Points of the speed curve">
      <div className={css.ruler} onPointerDown={scrub} title="Drag to move the playhead">{[0, 0.25, 0.5, 0.75, 1].map((s) => <i key={s} style={{ left: `${s * 100}%` }} />)}</div>
      <div className={css.well} onPointerDown={add} onPointerMove={hover} onPointerLeave={() => { if (ghost.current) ghost.current.hidden = true; }}>
        <div ref={plot} className={css.plot}>
          {LINES.map((v) => <span key={v} className={cx(css.level, v === 1 && css.normal)} style={{ top: `${heightOf(v) * 100}%` }}><b>{speedText(v)}</b></span>)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><path d={linePath(points.map((p) => ({ at: p.at, v: p.v * base })), heightOf)} /></svg>
          <i ref={ghost} className={css.ghost} hidden />
          {points.map((p, i) => (
            <button
              key={i} type="button" className={cx(css.point, i === picked && css.chosen)} style={{ left: `${p.at * 100}%`, top: `${heightOf(p.v * base) * 100}%` }}
              aria-pressed={i === picked} aria-label={`Point ${i + 1} of ${points.length}: ${speedText(p.v * base)} at ${formatDuration(localAt(p.at))}`} title={speedText(p.v * base)}
              onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); dragPoint(e, points, i, false); }} onKeyDown={keys(i)} onFocus={() => choose(i)}
            ><i /></button>
          ))}
        </div>
      </div>
      <div className={css.playheadBox} aria-hidden><span ref={line} className={css.playhead} /></div>
      <div className={css.below}>
        {picked === null ? <Note>Click the line to add a point. Drag it up to go faster, down to go slower.</Note> : (
          <Row label="Point">
            <NumberField
              label="Speed at this point" width={64} unit="×" value={points[picked].v * base} min={MIN_SPEED} max={MAX_SPEED} step={0.05} precision={2} percentFrom={PERCENT_FROM}
              {...gesture<number>('Change speed curve', (p, v, ctx) => write(points.map((x, k) => (k === picked ? { at: x.at, v: v / base } : x)))(p, ctx))}
            />
            <span className={css.time}><Timecode size="s" frame={timeToFrame(localAt(points[picked].at), fps)} fps={fps} /></span>
            <IconButton icon={Trash2} size="s" variant="danger" label={picked > 0 && picked < last ? 'Delete this point' : 'The first and the last point stay'} disabled={picked === 0 || picked === last} onClick={() => remove(picked)} />
          </Row>
        )}
      </div>
    </div>
  );
}
