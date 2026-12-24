// Dragging edges and cuts: trim, roll, slip, slide. The viewer shows the frame that is being chosen.
import { frameToTime, speedAt } from '@shared/timing';
import type { Clip, Project } from '@shared/types';
import { edgePartners, findItem, itemBefore, rollCut, slide, slip, trim, type EdgeRef, type Placed } from '../edit/ops';
import { begin, cancel, editCtx, end, getProject, select, selectEdge, update, useEditor } from '../state/store';
import { fileLeft, isStill } from './facts';
import { neighbour } from './hit';
import { showBubble, showSnap } from './marks';
import { endPeek, heldTime, moveHome, peekAt, startPeek } from './peek';
import { runSession, type Point } from './session';
import { makeSnapper, type Snapper } from './snapping';
import { ALT, change, clock, span } from './text';
import { hideBothSides, showBothSides } from './TwoUp';
import { view } from './view';

const nowOf = (id: string) => findItem(getProject()!, id)!;
const frame = () => frameToTime(1, getProject()!.fps);

interface Edge { cursor: string; label: string; start?(p0: Project, first: Point): void; move(at: Point): void; /** After Escape. */ undo?(): void; done?(): void; click(p: Point): void }
/** What all of these have in common: one undo step and a look at the frame. */
function run(down: PointerEvent, o: Edge): void {
  const finish = () => { hideBothSides(); endPeek(); o.done?.(); };
  runSession(down, {
    cursor: o.cursor, scroll: 'x', threshold: 2,
    start(at) { startPeek(); begin(o.label); o.start?.(getProject()!, at); },
    move: o.move,
    end() { end(); finish(); },
    cancel() { cancel(); o.undo?.(); finish(); },
    click: o.click,
  });
}

/** What moves along, and what Alt does about it. Only where a sound was detached and still has an edge at the same place. */
function company(p: Project, e: EdgeRef): (swap: boolean) => string | undefined {
  if (!edgePartners(p, editCtx(), e).length) return () => undefined;
  if (findItem(p, e.id)!.kind === 'audio') return (swap) => (swap ? 'with its picture' : 'only the sound');
  return (swap) => (swap ? 'only the picture' : `${ALT}: only the picture`);
}
/** An edge does not go further than the file has pictures or sound, a neighbour lies, or the item has frames. */
const atFileEnd = (x: Placed, side: 'start' | 'end') => fileLeft(x.item, side) < 2 * frame() * Math.max(1, speedAt(x.item as Clip, side === 'end' ? x.end - x.start : 0));

export function dragEdge(down: PointerEvent, id: string, side: 'start' | 'end', onClick: (p: Point) => void): void {
  let snapper: Snapper, offset = 0, was = 0, length = 0, playhead = 0, rippleHead = false, along: ReturnType<typeof company>;
  run(down, {
    cursor: side === 'start' ? 'w-resize' : 'e-resize', label: side === 'start' ? 'Trim start' : 'Trim end', click: onClick,
    start(p, at) {
      const x = findItem(p, id)!, { ui } = useEditor.getState();
      selectEdge(id, side);
      along = company(p, { id, edge: side });
      was = side === 'start' ? x.start : x.end;
      length = x.end - x.start;
      offset = at.t - was;
      rippleHead = side === 'start' && x.kind === 'clip' && ui.magnet;
      playhead = heldTime();
      // Everything on screen moves along with this edge except the playhead, so nothing else makes sense to stick to.
      snapper = makeSnapper(p, [id], rippleHead ? { playhead: 'only' } : {});
    },
    move(at) {
      // The shift moves only what is seen; the pointer's way counts.
      const time = snapper.at(at.t + view.lead / view.pps - offset, at.mod);
      update((p, ctx) => trim(p, ctx, id, side, time, { swap: at.alt }));
      const x = nowOf(id), by = x.end - x.start - length, wanted = side === 'start' ? was - time : time - was;
      // With the magnet the clip keeps its start on the timeline. The tracks move instead, so the edge stays at the pointer.
      if (rippleHead) {
        view.setLead(-by * view.pps);
        // The playhead stays over the same picture.
        if (playhead > was) moveHome(Math.max(was, playhead + by));
        if (snapper.stuck) showSnap(was);
      }
      peekAt(side === 'start' ? x.start : x.end - frame());
      showBothSides(side === 'start' ? id : neighbour(getProject()!, x, 'end')?.id);
      const stopped = wanted - by > frame() / 2 ? (atFileEnd(x, side) ? 'the file has no more' : 'no room') : undefined;
      showBubble(at, { main: span(x.end - x.start), more: change(by), hint: stopped ?? along(at.alt) });
    },
    undo() { view.setLead(0); if (rippleHead) moveHome(playhead); },
    done: settleLead,
  });
}
/** Scrolls to what is seen now and lets go of the shift; at the very start of the timeline the rest glides back. */
function settleLead(): void {
  const px = view.lead;
  if (!px) return;
  const { left } = view;
  view.setLead(0);
  view.scrollTo(Math.max(0, left - px));
  const rest = px - (left - view.left);
  if (Math.abs(rest) < 1) return;
  view.setLead(rest);
  requestAnimationFrame(() => view.setLead(0, true));
}

export function dragCut(down: PointerEvent, later: string, onClick: (p: Point) => void): void {
  let snapper: Snapper, offset = 0, was = 0, along: ReturnType<typeof company>;
  run(down, {
    cursor: 'col-resize', label: 'Move cut', click: onClick,
    start(p, at) {
      was = findItem(p, later)!.start;
      offset = at.t - was;
      along = company(p, { id: later, edge: 'cut' });
      snapper = makeSnapper(p, [later], { skip: [was] });
      selectEdge(later, 'cut');
    },
    move(at) {
      const time = snapper.at(at.t - offset, at.mod);
      update((p, ctx) => rollCut(p, ctx, later, time, { swap: at.alt }));
      const x = nowOf(later), before = itemBefore(getProject()!, later);
      peekAt(x.start);
      showBothSides(later);
      const stopped = time - x.start > frame() / 2 && before && atFileEnd(before, 'end') ? 'the first clip has no more' : x.start - time > frame() / 2 && atFileEnd(x, 'start') ? 'the second clip has no more' : undefined;
      showBubble(at, { main: clock(x.start), more: change(x.start - was), hint: stopped ?? along(at.alt) });
    },
  });
}

const choose = (id: string) => { if (!useEditor.getState().selection.ids.includes(id)) select([id]); };

/** The item stays where it is and shows another part of its file. */
export function dragSlip(down: PointerEvent, id: string, onClick: (p: Point) => void): void {
  let first: Point, was = 0;
  run(down, {
    cursor: isStill(nowOf(id).item) ? 'not-allowed' : 'ew-resize', label: 'Slip', click: onClick,
    start(_, at) { first = at; was = (nowOf(id).item as Clip).in; choose(id); },
    move(at) {
      if (isStill(nowOf(id).item)) { showBubble(at, { main: `This has no other part to show. ${ALT} moves it between its neighbours`, tone: 'no' }); return; }
      update((p, ctx) => slip(p, ctx, id, -(at.t - first.t)));
      const x = nowOf(id), it = x.item as Clip, back = at.t > first.t;
      peekAt(x.start);
      const stopped = Math.abs(at.t - first.t) > frame() && Math.abs(it.in - was) < Math.abs(at.t - first.t) - frame() && atFileEnd(x, back ? 'start' : 'end');
      showBubble(at, { main: `From ${clock(it.in)}`, more: `to ${clock(it.out)}`, hint: stopped ? 'the file has no more' : undefined });
    },
  });
}

/** The item moves with all it shows; the one before gets longer while the one after gets shorter, or the other way round. */
export function dragSlide(down: PointerEvent, id: string, onClick: (p: Point) => void): void {
  let snapper: Snapper, offset = 0, was = 0;
  run(down, {
    cursor: 'grabbing', label: 'Slide', click: onClick,
    start(p, at) {
      const x = findItem(p, id)!;
      was = x.start;
      offset = at.t - was;
      snapper = makeSnapper(p, [id], { skip: [x.start, x.end] });
      choose(id);
    },
    move(at) {
      const x0 = nowOf(id), time = snapper.edges(Math.max(0, at.t - offset), [0, x0.end - x0.start], at.mod);
      update((p, ctx) => slide(p, ctx, id, time));
      const x = nowOf(id);
      peekAt(at.t - offset < was ? x.start : x.end - frame());
      showBubble(at, { main: clock(x.start), more: change(x.start - was), hint: Math.abs(time - x.start) > frame() / 2 ? 'its neighbours have no more' : undefined });
    },
  });
}
