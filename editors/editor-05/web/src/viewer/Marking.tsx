import { useEffect, useRef, useState } from 'react';
import { Crosshair, X } from 'lucide-react';
import type { Seat } from '../../../shared/render/follow.ts';
import type { Project, Thing } from '../../../shared/model/types.ts';
import { finderOf } from '../engine/finder.ts';
import { cursor, player } from '../engine/index.ts';
import { nameOf, thingIn } from '../edit/ties.ts';
import { closeUp, timesOf } from '../edit/zoom.ts';
import { trackPointer } from '../lib/pointer.ts';
import { useStore } from '../lib/store.ts';
import { clamp, cx } from '../lib/util.ts';
import { useEditor, type Marking } from '../state/editor.ts';
import { chosen, jobs, knownFor, marked, stopFollowing, stopMarking } from '../state/following.ts';
import { zoomTo, zoomToThing } from '../state/zooming.ts';
import { IconButton, Progress } from '../ui/kit.tsx';
import type { View } from './place.ts';

/** Marking a face, a car or a sign in the picture, and what is being looked for at the moment. */

const HINTS: Record<Marking['kind'], string> = {
  follow: 'Draw a box around what it should follow',
  area: 'Draw a box around what the effect should follow',
  hide: 'Draw a box around what nobody should see',
  hold: 'Draw a box around what should stay in its place',
  title: 'Draw a box around what the title should follow',
  add: 'Draw a box around something to follow',
  zoom: 'Draw a box around what should be large, or click on it',
  again: 'Draw a box around it, where it is now',
};
/** Size of the box after a click without dragging, as a part of the picture's height. */
const USUAL = 0.16;

interface Rect { x0: number; y0: number; x1: number; y1: number }

/** A part of the picture with the same shape as the picture. It is drawn from a corner, or from its middle. */
function framed(x: number, y: number, px: number, py: number, middle: boolean): Rect {
  const [sx, sy] = [px < x ? -1 : 1, py < y ? -1 : 1];
  const wanted = Math.max(Math.abs(px - x), Math.abs(py - y));
  if (middle) { const r = Math.min(wanted, x, 1 - x, y, 1 - y); return { x0: x - r, y0: y - r, x1: x + r, y1: y + r }; }
  const size = Math.min(wanted, sx > 0 ? 1 - x : x, sy > 0 ? 1 - y : y);
  return { x0: x, y0: y, x1: x + sx * size, y1: y + sy * size };
}

/** What the zoom at the playhead leads to already. */
function viewAt(p: Project, time: number): { x: number; y: number; size: number } | null {
  const now = p.adjustments?.filter((a) => a.zoom && a.start <= time + 1e-4 && a.end > time + 1e-4).at(-1);
  return now ? finderOf(p).frame(now.id, time) : null;
}

const boxStyle = (x: number, y: number, w: number, h: number, turn = 0): React.CSSProperties => ({ left: `${(x - w / 2) * 100}%`, top: `${(y - h / 2) * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`, transform: turn ? `rotate(${turn}deg)` : undefined });

export function MarkingLayer({ marking, area }: { marking: Marking; area: () => View }) {
  const doc = useEditor((s) => s.doc);
  const [exact, setExact] = useState(player.shown.value.exact);
  const [time, setTime] = useState(cursor.value);
  const [rect, setRect] = useState<Rect | null>(null);
  const drawn = useRef<Rect | null>(null);
  useEffect(() => player.shown.listen((s) => setExact(s.exact)), []);
  useEffect(() => cursor.listen(setTime), []);

  const aspect = doc.width / doc.height;
  const known = knownFor(marking, doc, time);
  const old = marking.kind === 'again' ? thingIn(doc, marking.thing) : undefined;
  const before = old && finderOf(doc).seat(old.id, time);
  const zooming = marking.kind === 'zoom';
  const view = zooming ? viewAt(doc, time) : null;
  const use = (thing: Thing, seat: Seat) => (zooming ? zoomToThing(thing, seat) : chosen(marking, thing));
  const done = (box: { x: number; y: number; w: number; h: number }) => (zooming ? zoomTo(box) : marked(box));
  const sizeOf = (size: number, ratio = 1): [number, number] => [(size * Math.sqrt(ratio)) / aspect, size / Math.sqrt(ratio)];

  const down = (e: React.PointerEvent) => {
    // A mark belongs to the picture that is really shown.
    if (e.button !== 0 || !exact) return;
    const v = area();
    const at = (x: number, y: number): [number, number] => [clamp((x - v.left) / v.width, 0, 1), clamp((y - v.top) / v.height, 0, 1)];
    const [x, y] = at(e.clientX, e.clientY);
    const show = (r: Rect | null) => { drawn.current = r; setRect(r); };
    trackPointer(e, {
      threshold: 5,
      cursor: 'crosshair',
      move: (m) => {
        const [px, py] = at(m.x, m.y);
        // With ⌥ it grows around the point where it was begun.
        show(zooming ? framed(x, y, px, py, m.alt) : m.alt ? { x0: 2 * x - px, y0: 2 * y - py, x1: px, y1: py } : { x0: x, y0: y, x1: px, y1: py });
      },
      end: () => {
        const r = drawn.current;
        show(null);
        if (r) done({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, w: Math.max(0.01, Math.abs(r.x1 - r.x0)), h: Math.max(0.01, Math.abs(r.y1 - r.y0)) });
      },
      cancel: () => show(null),
      click: () => (zooming ? zoomTo({ x, y }) : marked({ x, y, w: USUAL / aspect, h: USUAL })),
    });
  };
  return (
    <div className={cx('marklayer', !exact && 'waiting', rect && zooming && 'drawing')} onPointerDown={down} onContextMenu={(e) => e.preventDefault()}>
      {before && <span className="markbox was" style={boxStyle(before.x, before.y, ...sizeOf(before.size, old.ratio), before.turn)} />}
      {view && !rect && <span className="markbox was" style={boxStyle(view.x, view.y, view.size, view.size)} />}
      {!rect && known.map(({ thing, seat }) => (
        <button key={thing.id} type="button" className="markbox known" style={boxStyle(seat.x, seat.y, ...sizeOf(seat.size, thing.ratio), seat.turn)} data-tip={zooming ? `Get closer to “${nameOf(thing)}”, and stay with it` : `Use “${nameOf(thing)}”`} onPointerDown={(e) => e.stopPropagation()} onClick={() => use(thing, seat)}>
          <span style={seat.turn ? { transform: `rotate(${-seat.turn}deg)` } : undefined}>{nameOf(thing)}</span>
        </button>
      ))}
      {rect && (
        <span className={cx('markbox', zooming && 'frame')} style={boxStyle((rect.x0 + rect.x1) / 2, (rect.y0 + rect.y1) / 2, Math.abs(rect.x1 - rect.x0), Math.abs(rect.y1 - rect.y0))}>
          {zooming && <em className="mono">{timesOf(closeUp({ x: 0, y: 0, w: Math.abs(rect.x1 - rect.x0), h: Math.abs(rect.x1 - rect.x0) }).by)}</em>}
        </span>
      )}
      <div className="markhint" role="status" onPointerDown={(e) => e.stopPropagation()}>
        <Crosshair size={14} />
        <span>{!exact ? 'One moment, the picture is not sharp yet…' : known.length ? `${HINTS[marking.kind]}, or click a known one` : HINTS[marking.kind]}</span>
        <IconButton small label="Cancel" keys="esc" onClick={stopMarking}><X size={13} /></IconButton>
      </div>
    </div>
  );
}

/** What is being looked for in the video. */
export function Jobs() {
  const list = useStore(jobs, (s) => s.list);
  if (list.length === 0) return null;
  return (
    <div className="jobs">
      {list.map((j) => (
        <div key={j.id} className="job" role="status">
          <Crosshair size={14} />
          <span className="cutoff">{j.part === null ? `“${j.name}” comes next` : `Following “${j.name}”`}</span>
          <Progress value={j.part ?? 0} />
          <span className="mono">{Math.round((j.part ?? 0) * 100)} %</span>
          <IconButton small label={`Stop following ${j.name}`} onClick={() => stopFollowing(j.id)}><X size={13} /></IconButton>
        </div>
      ))}
    </div>
  );
}
