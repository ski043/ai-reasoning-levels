// Dragging what lies on an item: fades, the volume line and its keyframes, keyframes of other properties.
import { evalKeyframes, itemLength, snapTime } from '@shared/timing';
import type { AnimProp, Clip, Keyframe, Project } from '@shared/types';
import { addKeyframe, findItem, setKeyframes, setProps, updateKeyframe, type Placed } from '../edit/ops';
import { begin, cancel, commit, end, getProject, select, selectKeyframe, update, useEditor } from '../state/store';
import { clamp } from '../ui';
import { keyTimes } from './Diamonds';
import { hasFilm, mediaOf, soundOf } from './facts';
import { FADE_INSET } from './hit';
import { gainBubble, gainToHeight, heightToGain, tidyGain } from './gain';
import { currentLayout, partsOf } from './layout';
import { showBubble } from './marks';
import { runSession, type Point } from './session';
import { makeSnapper, type Snapper } from './snapping';
import { clock, span } from './text';
import { view } from './view';

const itemNow = (id: string): Placed => findItem(getProject()!, id)!;

/** The item, and what is selected with it: one drag changes all of them. */
function together(id: string): string[] {
  const { ids } = useEditor.getState().selection;
  if (ids.includes(id)) return ids;
  select([id]);
  return [id];
}

// ---------------------------------------------------------------- fades

/** Pixels from the edge within which a fade is dragged away. */
const NONE = 5;

export function dragFade(down: PointerEvent, id: string, side: 'fadeIn' | 'fadeOut', onClick: (p: Point) => void): void {
  let x: Placed, ids: string[], snapper: Snapper, offset = 0;
  runSession(down, {
    cursor: 'ew-resize', scroll: 'x', threshold: 2, click: onClick,
    start(at) {
      ids = together(id);
      x = itemNow(id);
      // Without a fade the handle still stands a little inside the item. The fade always ends where the handle is.
      const length = Math.max((x.item as Clip)[side] ?? 0, FADE_INSET / view.pps);
      offset = at.t - (side === 'fadeIn' ? x.start + length : x.end - length);
      snapper = makeSnapper(getProject()!, [id]);
      begin(side === 'fadeIn' ? 'Change fade-in' : 'Change fade-out');
    },
    move(at) {
      const time = snapper.at(at.t - offset, at.mod), wanted = side === 'fadeIn' ? time - x.start : x.end - time;
      const length = wanted * view.pps < NONE ? 0 : snapTime(clamp(wanted, 0, x.end - x.start), getProject()!.fps);
      update((p) => setProps(p, ids, { [side]: length }));
      showBubble(at, length ? { main: side === 'fadeIn' ? 'Fade in' : 'Fade out', more: span(length) } : { main: 'No fade' });
    },
    end, cancel,
  });
}

// ---------------------------------------------------------------- volume

/** Where the waveform of an item lies in the content, in pixels. */
function waveOf(x: Placed): { top: number; height: number } {
  const row = currentLayout()!.rows.find((r) => r.key === x.track)!, media = mediaOf(x.item);
  const wave = partsOf(row.height, hasFilm(x.kind, media), soundOf(x.item, media) === 'on').wave ?? [0, row.height];
  return { top: row.top + wave[0] + 2, height: wave[1] - 4 };
}
/** 100 % holds the line for a moment, so it is easy to hit. */
const nearFull = (v: number) => (Math.abs(gainToHeight(v) - gainToHeight(1)) < 0.04 ? 1 : tidyGain(v));

/** The line as a whole; between two keyframes only that piece of it. */
export function dragVolume(down: PointerEvent, id: string, onClick: (p: Point) => void): void {
  let x: Placed, ids: string[], first: Point, from = 1, height = 1, piece: Keyframe[] = [];
  runSession(down, {
    cursor: 'ns-resize', scroll: 'none', threshold: 2, click: onClick,
    start(at) {
      ids = together(id);
      x = itemNow(id);
      first = at;
      height = waveOf(x).height;
      const it = x.item as Clip, list = it.keyframes?.volume ?? [], local = at.t - x.start;
      piece = list.length ? [list.filter((k) => k.t <= local).at(-1), list.find((k) => k.t > local)].filter((k) => k !== undefined) : [];
      from = list.length ? evalKeyframes(list, local) : it.volume;
      begin('Change volume');
    },
    move(at) {
      const to = nearFull(heightToGain(clamp(gainToHeight(from) + (first.y - at.y) / height, 0, 1)));
      update((p) => (piece.length ? movePiece(p, to) : setProps(p, ids, (item) => ({ volume: from > 0.001 ? tidyGain(((item as Clip).volume ?? 1) * (to / from)) : to }))));
      showBubble(at, { main: gainBubble(to) });
    },
    end, cancel,
  });
  function movePiece(p: Project, to: number): Project {
    const list = (x.item as Clip).keyframes!.volume!;
    return setKeyframes(p, id, 'volume', list.map((k) => (piece.includes(k) ? { ...k, v: from > 0.001 ? tidyGain(k.v * (to / from)) : to } : k)));
  }
}

/** Alt and a click on the line. */
export function addVolumeKey(id: string, time: number): void {
  let t = 0;
  commit('Add volume keyframe', (p) => {
    const next = addKeyframe(p, [id], 'volume', time), it = findItem(next, id)!.item as Clip;
    // It lies on the nearest frame, not exactly where the pointer was.
    const far = (k: Keyframe) => Math.abs(k.t - (time - it.start));
    t = (it.keyframes?.volume ?? []).reduce((a, k) => (far(k) < far(a) ? k : a)).t;
    return next;
  });
  selectKeyframe(id, 'volume', t);
}

export function dragVolumeKey(down: PointerEvent, id: string, key: Keyframe): void {
  let x: Placed, first: Point, height = 1, now = key.t, snapper: Snapper;
  selectKeyframe(id, 'volume', key.t);
  runSession(down, {
    cursor: 'move', scroll: 'x', threshold: 2,
    start(at) { x = itemNow(id); first = at; height = waveOf(x).height; snapper = makeSnapper(getProject()!); begin('Move volume keyframe'); },
    move(at) {
      const { fps } = getProject()!, length = itemLength(x.item as Clip);
      const v = nearFull(heightToGain(clamp(gainToHeight(key.v) + (first.y - at.y) / height, 0, 1)));
      // Shift keeps the time, so only the volume changes.
      const t = at.shift ? key.t : snapTime(clamp(snapper.at(x.start + key.t + at.t - first.t, at.mod) - x.start, 0, length), fps);
      update((p) => updateKeyframe(p, id, 'volume', key.t, { t, v }));
      now = (itemNow(id).item as Clip).keyframes?.volume?.find((k) => Math.abs(k.t - t) < 1e-3)?.t ?? t;
      selectKeyframe(id, 'volume', now);
      showBubble(at, { main: gainBubble(v), more: clock(x.start + now) });
    },
    end, cancel,
  });
}

// ---------------------------------------------------------------- other keyframes

/** All keyframes of an item that lie at one moment. */
export function dragDiamond(down: PointerEvent, id: string, t: number): void {
  const x = itemNow(id), props = keyTimes(x.item).find((k) => Math.abs(k.t - t) < 1e-3)?.props ?? [];
  if (!props.length) return;
  let first: Point, snapper: Snapper;
  selectKeyframe(id, props[0], t);
  runSession(down, {
    cursor: 'ew-resize', scroll: 'x', threshold: 2,
    start(at) { first = at; snapper = makeSnapper(getProject()!); begin(props.length > 1 ? 'Move keyframes' : 'Move keyframe'); },
    move(at) {
      const to = clamp(snapper.at(x.start + t + at.t - first.t, at.mod), x.start, x.end) - x.start;
      update((p) => props.reduce((q: Project, prop: AnimProp) => updateKeyframe(q, id, prop, t, { t: to }), p));
      const now = keyTimes(itemNow(id).item).find((k) => k.props.includes(props[0]) && Math.abs(k.t - to) < 0.5 / getProject()!.fps);
      if (now) selectKeyframe(id, props[0], now.t);
      showBubble(at, { main: clock(x.start + to) });
    },
    end, cancel,
  });
}

