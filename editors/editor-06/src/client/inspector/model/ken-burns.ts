// Slow camera moves over a photo or video, made of keyframes for size and position.
import type { AnyItem, Clip, Keyframe, Overlay, Project } from '@shared/types';
import { findItem, fixedValue, itemDuration, mapItems, setKeyframes } from '../../edit/ops';
import { boxOf } from '../stills/draw';

interface CameraMove {
  id: string; name: string;
  /** From and to, for a strength of 1: extra size, and the way sideways and down as parts of the room there is (-1..1). */
  from: { zoom: number; x: number; y: number }; to: { zoom: number; x: number; y: number };
}
const at = (zoom: number, x = 0, y = 0) => ({ zoom, x, y });
export const CAMERA_MOVES: CameraMove[] = [
  { id: 'zoom-in', name: 'Zoom in', from: at(0), to: at(1) },
  { id: 'zoom-out', name: 'Zoom out', from: at(1), to: at(0) },
  { id: 'left', name: 'Look left', from: at(1, -1), to: at(1, 1) },
  { id: 'right', name: 'Look right', from: at(1, 1), to: at(1, -1) },
  { id: 'up', name: 'Look up', from: at(1, 0, -1), to: at(1, 0, 1) },
  { id: 'down', name: 'Look down', from: at(1, 0, 1), to: at(1, 0, -1) },
  { id: 'top-left', name: 'Into the top left', from: at(0), to: at(1, 1, 1) },
  { id: 'top-right', name: 'Into the top right', from: at(0), to: at(1, -1, 1) },
  { id: 'bottom-left', name: 'Into the bottom left', from: at(0), to: at(1, 1, -1) },
];

const PROPS = ['scale', 'x', 'y'] as const;
const round = (v: number) => Math.round(v * 1e5) / 1e5;

/** `strength`: how much larger the picture gets, 0.2 is a fifth. */
export function applyCamera(p: Project, ids: readonly string[], move: CameraMove, strength: number): Project {
  // A picture with bars at its sides would show them move, so it has to fill the frame first.
  const filled = mapItems(p, ids, (item, kind) => (kind === 'clip' && ((item as Clip).fit ?? 'contain') === 'contain' && !isFull(p, item) ? ({ ...item, fit: 'cover' } as AnyItem) : item));
  return ids.reduce((q, id) => {
    const item = findItem(q, id)?.item as Clip | Overlay | undefined;
    if (!item) return q;
    const still = { ...item, keyframes: undefined }, box = boxOf(q, still, 0);
    if (!box) return q;
    const scale = fixedValue(item, 'scale'), x = fixedValue(item, 'x'), y = fixedValue(item, 'y'), end = itemDuration(item);
    const place = (s: CameraMove['from']) => {
      const grow = strength * s.zoom, room = grow / 2;
      return { scale: scale * (1 + grow), x: x + (s.x * room * box.w) / q.width, y: y + (s.y * room * box.h) / q.height };
    };
    const a = place(move.from), b = place(move.to);
    return PROPS.reduce((r, prop) => {
      const list: Keyframe[] = a[prop] === b[prop] && prop !== 'scale' && a[prop] === (prop === 'x' ? x : y) ? [] : [{ t: 0, v: round(a[prop]) }, { t: end, v: round(b[prop]) }];
      return setKeyframes(r, id, prop, list);
    }, q);
  }, filled);
}

function isFull(p: Project, item: AnyItem): boolean {
  const box = boxOf(p, { ...(item as Clip), keyframes: undefined, scale: 1 }, 0);
  return !!box && box.w >= p.width - 2 && box.h >= p.height - 2;
}

export const hasCamera = (item: AnyItem): boolean => PROPS.some((prop) => ((item as Clip).keyframes?.[prop]?.length ?? 0) > 0);
export const clearCamera = (p: Project, ids: readonly string[]): Project => ids.reduce((q, id) => PROPS.reduce((r, prop) => setKeyframes(r, id, prop, []), q), p);
