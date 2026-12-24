// Dragging in the ruler: the playhead, the in and out points, markers.
import { frameToTime, snapTime, timeToFrame } from '@shared/timing';
import { player } from '../engine/player';
import { seekTo } from '../edit/actions';
import { updateMarker } from '../edit/ops';
import { begin, cancel, end, getProject, selectMarker, setRange, update, useEditor } from '../state/store';
import { showBubble } from './marks';
import { pointOf, runSession, type Point } from './session';
import { makeSnapper } from './snapping';
import { change, clock, span } from './text';

/** The playhead follows the pointer; the viewer and a short sound follow the playhead. */
export function scrub(down: PointerEvent): void {
  const p = getProject()!, { playing, rate, frame: home } = player.state, snapper = makeSnapper(p, [], { playhead: 'none' });
  const frameAt = (t: number) => timeToFrame(Math.max(0, t), p.fps);
  const resume = () => { if (playing) player.play(rate); };
  // At once, not only when the button is released.
  player.seek(frameAt(pointOf(down).t), { scrub: true });
  runSession(down, {
    scroll: 'x', threshold: 2,
    start() { if (playing) player.pause(); },
    move(at) { player.seek(frameAt(snapper.at(Math.max(0, at.t), at.mod)), { scrub: true }); },
    end() { player.seek(player.state.frame); resume(); },
    cancel() { player.seek(home); resume(); },
    click() { player.seek(player.state.frame); },
  });
}

export function dragRange(down: PointerEvent, part: 'start' | 'end' | 'all'): void {
  const p = getProject()!, was = useEditor.getState().range, one = frameToTime(1, p.fps);
  if (!was) return;
  const length = was.end - was.start, snapper = makeSnapper(p);
  let first: Point;
  runSession(down, {
    cursor: part === 'all' ? 'grabbing' : 'ew-resize', scroll: 'x', threshold: 2,
    start(at) { first = at; },
    move(at) {
      const by = at.t - first.t;
      if (part === 'all') {
        const start = Math.max(0, snapper.edges(was.start + by, [0, length], at.mod));
        setRange({ start, end: start + length });
      } else {
        const t = snapper.at(was[part] + by, at.mod);
        setRange(part === 'start' ? { start: Math.max(0, Math.min(t, was.end - one)), end: was.end } : { start: was.start, end: Math.max(t, was.start + one) });
      }
      const now = useEditor.getState().range!;
      showBubble(at, { main: part === 'end' ? `Out ${clock(now.end)}` : `In ${clock(now.start)}`, more: `${span(now.end - now.start)} long` });
    },
    cancel() { setRange(was); },
    // The bar lies on the ruler, and a click on the ruler always means the playhead.
    click(at) { player.seek(timeToFrame(Math.max(0, at.t), p.fps)); },
  });
}

export function dragMarker(down: PointerEvent, id: string, onClick: () => void): void {
  const p = getProject()!, was = p.markers?.find((m) => m.id === id);
  if (!was) return;
  const snapper = makeSnapper(p, [], { skip: [was.t] });
  let first: Point;
  runSession(down, {
    cursor: 'grabbing', scroll: 'x',
    start(at) { first = at; selectMarker(id); begin(was.chapter ? 'Move chapter' : 'Move marker'); },
    move(at) {
      const t = Math.max(0, snapTime(snapper.at(was.t + at.t - first.t, at.mod), p.fps));
      update((q) => updateMarker(q, id, { t }));
      showBubble(at, { main: clock(t), more: change(t - was.t) });
    },
    end, cancel,
    click() { selectMarker(id); seekTo(was.t); onClick(); },
  });
}
