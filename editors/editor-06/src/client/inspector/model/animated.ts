// Values that can have keyframes: what they are at the playhead, and the diamond beside them.
import { useMemo } from 'react';
import { timeToFrame } from '@shared/timing';
import { SHAPES } from '@shared/render';
import type { AnimProp, AnyItem, Clip, Ease, Keyframe, Overlay, Project } from '@shared/types';
import { playhead, seekTo } from '../../edit/actions';
import { addKeyframe, clearKeyframes, findItem, fixedValue, mapItems, removeKeyframe, setKeyframes, setValue, updateKeyframe, valueAt, withFixed } from '../../edit/ops';
import { player } from '../../engine/player';
import { captionsFitted } from '../../library/captions/state';
import { begin, cancel, commit, end, getProject, update, useEditor } from '../../state/store';
import type { Gesture, KeyframeControl } from '../../ui';
import { useAtPlayhead } from './clock';
import { EASES } from './eases';
import { orNull, sharedValue, useScope, steady } from './shared';

export const keyframesOf = (item: AnyItem, prop: AnimProp): Keyframe[] => (item as Clip).keyframes?.[prop] ?? [];
const itemsIn = (p: Project, ids: readonly string[]) => ids.map((id) => findItem(p, id)?.item).filter((x) => x !== undefined);
const isAt = (p: Project, item: AnyItem, k: Keyframe, time: number) => timeToFrame(item.start + k.t, p.fps) === timeToFrame(time, p.fps);

const DEFAULTS: Partial<Record<AnimProp, number>> = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, volume: 1, pan: 0, blur: 0 };
const AREA_DEFAULTS: Partial<Record<AnimProp, number>> = { blur: 0.6, w: 0.25, h: 0.25 };
/** What the property is on a new item. Undefined where every item starts differently, like the size of text. */
function defaultOf(item: AnyItem, prop: AnimProp): number | undefined {
  const o = item as Overlay;
  if (o.kind === 'blur' && AREA_DEFAULTS[prop] !== undefined) return AREA_DEFAULTS[prop];
  if (o.kind === 'shape' && (prop === 'w' || prop === 'h')) return SHAPES.find((s) => s.id === o.shape?.type)?.shape[prop];
  return DEFAULTS[prop];
}

/** Back to the default, without keyframes. */
export const resetAnimated = (p: Project, ids: readonly string[], props: readonly AnimProp[]): Project =>
  props.reduce((q, prop) => mapItems(ids.reduce((r, id) => setKeyframes(r, id, prop, []), q), ids, (item) => {
    const base = defaultOf(item, prop);
    return base === undefined || fixedValue(item, prop) === base ? item : withFixed(item, prop, base);
  }), p);

export const isAnimatedChanged = (item: AnyItem, prop: AnimProp): boolean => {
  const base = defaultOf(item, prop);
  return keyframesOf(item, prop).length > 0 || (base !== undefined && fixedValue(item, prop) !== base);
};

/** Moves keyframed values to `value` at the playhead, or the fixed value where there are no keyframes. */
function animatedGesture(label: string, ids: readonly string[], prop: AnimProp): Required<Gesture<number>> {
  // The playhead may run on during the drag; the keyframe stays where the drag began.
  let time = 0;
  return {
    onStart: () => { time = playhead(); begin(label); },
    onChange: (v) => {
      if (useEditor.getState().gesture) update((p) => captionsFitted(setValue(p, ids, prop, v, time), p));
      else commit(label, (p) => captionsFitted(setValue(p, ids, prop, v, playhead()), p));
    },
    onEnd: end, onCancel: cancel,
  };
}

export interface BoundAnimated extends Required<Gesture<number>> { value: number | null; changed: boolean; reset(): void }

export function useAnimated(prop: AnimProp, what: string): BoundAnimated {
  const { ids, style } = useScope();
  const value = useAtPlayhead((p, time) => orNull(sharedValue(p, ids, (item) => valueAt(item, prop, time))), null);
  const changed = useEditor((s) => { const p = steady(s); return !!p && itemsIn(p, ids).some((item) => isAnimatedChanged(item, prop)); });
  const handlers = useMemo(() => animatedGesture(`Change ${what}`, style, prop), [what, style, prop]);
  return { ...handlers, value, changed, reset: () => { commit(`Reset ${what}`, (p) => captionsFitted(resetAnimated(p, style, [prop]), p)); } };
}

/** 'here' only when every item has a keyframe at the playhead for every property. */
function stateOf(p: Project, ids: readonly string[], props: readonly AnimProp[], time: number): KeyframeControl['state'] {
  const lists = itemsIn(p, ids).flatMap((item) => props.map((prop) => ({ item, list: keyframesOf(item, prop) })));
  if (!lists.length || lists.every((x) => !x.list.length)) return 'off';
  return lists.every(({ item, list }) => list.some((k) => isAt(p, item, k, time))) ? 'here' : 'on';
}

/** The nearest keyframe before or after the playhead, in seconds on the timeline. */
function neighbour(p: Project, ids: readonly string[], props: readonly AnimProp[], time: number, dir: 1 | -1): number | null {
  const now = timeToFrame(time, p.fps);
  const times = itemsIn(p, ids).flatMap((item) => props.flatMap((prop) => keyframesOf(item, prop).map((k) => item.start + k.t)))
    .filter((t) => (timeToFrame(t, p.fps) - now) * dir > 0);
  return times.length ? (dir > 0 ? Math.min(...times) : Math.max(...times)) : null;
}

function toggleHere(ids: readonly string[], props: readonly AnimProp[], what: string): void {
  const p = getProject(), time = playhead();
  if (!p) return;
  if (stateOf(p, ids, props, time) !== 'here') { commit(`Add keyframe: ${what}`, (q) => addKeyframe(q, ids, [...props], time)); return; }
  commit(`Remove keyframe: ${what}`, (q) => itemsIn(q, ids).reduce((r, item) => props.reduce((s, prop) => {
    const k = keyframesOf(item, prop).find((x) => isAt(q, item, x, time));
    return k ? removeKeyframe(s, item.id, prop, k.t) : s;
  }, r), q));
}

/** The easing that starts at the playhead, when there is one common to all. */
function easeHere(p: Project, ids: readonly string[], props: readonly AnimProp[], time: number): Ease | null {
  const found = new Set(itemsIn(p, ids).flatMap((item) => props.flatMap((prop) => keyframesOf(item, prop).filter((k) => isAt(p, item, k, time)).map((k) => k.ease ?? 'linear'))));
  return found.size === 1 ? [...found][0] : null;
}
const setEaseHere = (p: Project, ids: readonly string[], props: readonly AnimProp[], time: number, ease: Ease) =>
  itemsIn(p, ids).reduce((r, item) => props.reduce((s, prop) => {
    const k = keyframesOf(item, prop).find((x) => isAt(p, item, x, time));
    return k ? updateKeyframe(s, item.id, prop, k.t, { ease }) : s;
  }, r), p);

/** The diamond of a row, with arrows and menu. Several properties, such as x and y, share one. */
export function useKeyframes(props: readonly AnimProp[], what: string): KeyframeControl {
  const { ids } = useScope(), key = props.join();
  const look = useAtPlayhead((p, time) => `${stateOf(p, ids, props, time)}|${+(neighbour(p, ids, props, time, -1) !== null)}|${+(neighbour(p, ids, props, time, 1) !== null)}|${easeHere(p, ids, props, time) ?? ''}`, 'off|0|0|');
  return useMemo(() => {
    const [state, before, after, ease] = look.split('|') as [KeyframeControl['state'], string, string, string];
    const go = (dir: 1 | -1) => () => {
      const p = getProject(), to = p && neighbour(p, ids, props, playhead(), dir);
      if (to != null) { player.pause(); seekTo(to); }
    };
    const onPrevious = before === '1' ? go(-1) : undefined, onNext = after === '1' ? go(1) : undefined;
    return {
      state,
      nav: { onPrevious, onNext },
      onToggle: () => toggleHere(ids, props, what),
      menu: state === 'off' ? undefined : [
        { label: 'Previous keyframe', disabled: !onPrevious, onSelect: () => onPrevious?.() },
        { label: 'Next keyframe', disabled: !onNext, onSelect: () => onNext?.() },
        'separator',
        state === 'here' && {
          kind: 'sub', label: 'Way to the next keyframe',
          items: [{ kind: 'radio', label: 'Easing', value: ease || null, options: EASES.map((e) => ({ value: e.id, label: e.name })), onChange: (v) => { commit('Change easing', (p) => setEaseHere(p, ids, props, playhead(), v as Ease)); } }],
        },
        { label: 'Remove all keyframes', danger: true, onSelect: () => { commit(`Remove keyframes: ${what}`, (p) => props.reduce((q, prop) => clearKeyframes(q, ids, prop, playhead()), p)); } },
      ],
    };
    // `key` stands for the list, which callers write inline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look, ids, key, what]);
}
