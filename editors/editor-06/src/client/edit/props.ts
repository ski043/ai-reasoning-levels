// Changing how items look and sound: properties of one or many items, keyframes, effects, transitions, attributes.
import { anyEnd, evalKeyframes, itemLength, isTitle, propAt, rateValue, timeToFrame, transitionLength } from '@shared/timing';
import type { AnimProp, AnyItem, Clip, Ease, Effect, Keyframe, MediaItem, Overlay, Project, Title, Transition } from '@shared/types';
import { withLuts } from './luts';
import { retimed, withTimes } from './word-times';
import { newId, type Kind } from './work';

type Values<K extends string> = Partial<Record<K, unknown>>;

const COMMON = ['name', 'disabled'] as const;
const VISUAL = ['x', 'y', 'scale', 'rotation', 'flipX', 'flipY', 'opacity', 'fit', 'crop', 'radius', 'border', 'shadow', 'blend', 'mask', 'color', 'look', 'lut', 'effects', 'chroma', 'animIn', 'animOut', 'animLoop', 'keyframes'] as const;
const SOUND = ['volume', 'fadeIn', 'fadeOut', 'muted', 'pan', 'audioFx', 'keepPitch', 'beats', 'duck'] as const;
const STYLE = ['font', 'weight', 'italic', 'underline', 'uppercase', 'align', 'lineHeight', 'letterSpacing', 'width', 'gradient', 'stroke', 'shadow', 'glow', 'box', 'highlight'] as const;
const TITLE = [...STYLE, 'text', 'x', 'y', 'size', 'color', 'rotation', 'opacity', 'scale', 'blend', 'fadeIn', 'fadeOut', 'animIn', 'animOut', 'animLoop', 'keyframes', 'caption', 'wordTimes'] as const;

/** Which properties an item of each kind has. Times, tracks and speed have operations of their own. */
const KEYS: Record<Kind, ReadonlySet<string>> = {
  clip: new Set([...COMMON, ...VISUAL, ...SOUND, 'slowMotion', 'backdrop']),
  overlay: new Set([...COMMON, ...VISUAL, ...SOUND, 'slowMotion', 'shape', 'blur', 'pinned']),
  audio: new Set([...COMMON, ...SOUND, 'keyframes', 'pinned']),
  title: new Set([...COMMON, ...TITLE, 'pinned']),
};

/** Properties that setProps can change. */
export type ItemPatch = Values<(typeof COMMON)[number] | (typeof VISUAL)[number] | (typeof SOUND)[number] | (typeof TITLE)[number] | 'slowMotion' | 'backdrop' | 'shape' | 'blur' | 'pinned'>;

/** Whether a property (with this value) makes sense for an item. `color` means text colour for titles, correction for pictures. */
export function accepts(kind: Kind, key: string, value?: unknown): boolean {
  if (!KEYS[kind].has(key)) return false;
  if (key === 'color' && value !== undefined) return (typeof value === 'string') === (kind === 'title');
  return true;
}

/** Runs `fn` on some items and keeps every other object as it is. Items on locked tracks are left alone. */
export function mapItems(p: Project, ids: Iterable<string> | null, fn: (item: AnyItem, kind: Kind) => AnyItem): Project {
  const wanted = ids && new Set(ids);
  if (wanted && !wanted.size) return p;
  const run = <T extends AnyItem>(list: T[], kind: Kind): T[] => {
    let out: T[] | null = null;
    list.forEach((item, i) => {
      if (wanted && !wanted.has(item.id)) return;
      if (p.tracks?.[keyOf(item, kind)]?.locked) return;
      const next = fn(item, kind) as T;
      if (next !== item) (out ??= [...list])[i] = next;
    });
    return out ?? list;
  };
  const clips = run(p.clips, 'clip'), overlays = p.overlays && run(p.overlays, 'overlay');
  const titles = run(p.titles, 'title'), audio = run(p.audio, 'audio');
  if (clips === p.clips && overlays === p.overlays && titles === p.titles && audio === p.audio) return p;
  return { ...p, clips, titles, audio, ...(overlays ? { overlays } : {}) };
}

const keyOf = (item: AnyItem, kind: Kind) => (kind === 'clip' ? 'main' : `${kind === 'audio' ? 'a' : 'v'}${(item as Overlay).track ?? 1}`);
const lengthOf = (item: AnyItem) => (isTitle(item) ? item.end - item.start : itemLength(item));
const same = (a: unknown, b: unknown) => a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

function patched(item: AnyItem, kind: Kind, patch: ItemPatch): AnyItem {
  let next = { ...item } as Record<string, unknown>, changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (!accepts(kind, key, value) || same(next[key], value)) continue;
    changed = true;
    if (value === undefined) delete next[key]; else next[key] = value;
  }
  if (!changed) return item;
  if (isTitle(item) && item.wordTimes && next.text !== item.text && !('wordTimes' in patch)) {
    next = { ...withTimes(next as Partial<Title>, retimed(item, next.text as string, item.end - item.start)) };
  }
  // The fade that was just set wins over the other one.
  const len = lengthOf(item), fadeIn = Number(next.fadeIn ?? 0), fadeOut = Number(next.fadeOut ?? 0);
  if (fadeIn + fadeOut > len + 1e-9) {
    if ('fadeOut' in patch && !('fadeIn' in patch)) { next.fadeOut = Math.min(fadeOut, len); next.fadeIn = Math.max(0, len - (next.fadeOut as number)); }
    else { next.fadeIn = Math.min(fadeIn, len); next.fadeOut = Math.max(0, len - (next.fadeIn as number)); }
  }
  return next as unknown as AnyItem;
}

/**
 * Changes properties of items. Each item takes only what fits its kind; `undefined` removes a property, which
 * brings its default back. `kinds` limits the change when a mixed selection shares a property name.
 */
export function setProps(p: Project, ids: Iterable<string>, patch: ItemPatch | ((item: AnyItem, kind: Kind) => ItemPatch), o: { kinds?: Kind[] } = {}): Project {
  return mapItems(p, ids, (item, kind) => (o.kinds && !o.kinds.includes(kind) ? item : patched(item, kind, typeof patch === 'function' ? patch(item, kind) : patch)));
}

/** Turns items on or off together: if any is on, all go off. */
export function toggleDisabled(p: Project, ids: string[]): Project {
  const set = new Set(ids);
  const items = [...p.clips, ...(p.overlays ?? []), ...p.titles, ...p.audio].filter((i) => set.has(i.id));
  const off = items.some((i) => !i.disabled);
  return setProps(p, ids, { disabled: off || undefined });
}

/** Keeps sounds, overlays and titles at their time whatever happens to the clips of the main track, or lets them travel along again. */
export const setPinned = (p: Project, ids: Iterable<string>, pinned: boolean): Project => setProps(p, ids, { pinned: pinned || undefined });

/** The common value of a property, for showing many items at once. */
export function commonValue<T>(items: AnyItem[], read: (item: AnyItem) => T): { value: T | undefined; mixed: boolean } {
  if (!items.length) return { value: undefined, mixed: false };
  const first = read(items[0]);
  return items.every((i) => same(read(i), first)) ? { value: first, mixed: false } : { value: undefined, mixed: true };
}

// ---------------------------------------------------------------- animated values

const DEFAULTS: Record<AnimProp, number> = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, volume: 1, pan: 0, w: 1, h: 1, blur: 0, size: 0.1 };

const isHiddenArea = (item: AnyItem): item is Overlay => (item as Overlay).kind === 'blur';

/** The fixed value of an animatable property, without keyframes. */
export function fixedValue(item: AnyItem, prop: AnimProp): number {
  if (prop === 'w' || prop === 'h') { const o = item as Overlay; return (o.kind === 'shape' ? o.shape?.[prop] : o.blur?.[prop]) ?? DEFAULTS[prop]; }
  if (prop === 'blur') return (isHiddenArea(item) && item.blur?.amount) || DEFAULTS.blur;
  const v = (item as unknown as Record<string, unknown>)[prop];
  return typeof v === 'number' ? v : DEFAULTS[prop];
}

/** Value at `time` on the timeline, keyframes included. */
export const valueAt = (item: AnyItem, prop: AnimProp, time: number): number => {
  const list = (item as Clip).keyframes?.[prop];
  return list?.length ? evalKeyframes(list, time - item.start) : propAt({}, prop, 0, fixedValue(item, prop));
};

/** Sets the fixed value of an animatable property. */
export function withFixed(item: AnyItem, prop: AnimProp, v: number): AnyItem {
  if (prop === 'w' || prop === 'h') {
    const o = item as Overlay;
    if (o.kind === 'shape' && o.shape) return { ...o, shape: { ...o.shape, [prop]: v } };
    if (o.kind === 'blur' && o.blur) return { ...o, blur: { ...o.blur, [prop]: v } };
    return item;
  }
  if (prop === 'blur') return isHiddenArea(item) && item.blur ? { ...item, blur: { ...item.blur, amount: v } } : item;
  return { ...item, [prop]: v } as AnyItem;
}

const canAnimate = (item: AnyItem, kind: Kind, prop: AnimProp): boolean => {
  if (kind === 'audio') return prop === 'volume' || prop === 'pan';
  if (kind === 'title') return prop !== 'volume' && prop !== 'pan' && prop !== 'w' && prop !== 'h';
  if (prop === 'w' || prop === 'h') return (item as Overlay).kind === 'shape' || (item as Overlay).kind === 'blur';
  return prop !== 'size';
};

function withList(item: AnyItem, prop: AnimProp, list: Keyframe[]): AnyItem {
  const { keyframes, ...rest } = item as Clip;
  const next = { ...keyframes, [prop]: list };
  if (!list.length) delete next[prop];
  return (Object.keys(next).length ? { ...rest, keyframes: next } : rest) as AnyItem;
}

/** Local time of a timeline time in an item, on the frame grid and inside the item. */
function localTime(p: Project, item: AnyItem, time: number): number {
  const r = rateValue(p.fps), start = timeToFrame(item.start, p.fps);
  return Math.min(timeToFrame(anyEnd(item), p.fps) - start, Math.max(0, timeToFrame(time, p.fps) - start)) / r;
}

const EPS = 1e-4;
function put(list: Keyframe[], key: Keyframe): Keyframe[] {
  const old = list.find((k) => Math.abs(k.t - key.t) < EPS);
  const ease = key.ease ?? old?.ease;
  return [...list.filter((k) => k !== old), { ...key, ...(ease ? { ease } : {}) }].sort((a, b) => a.t - b.t);
}

/**
 * Sets a value at `time`. A property that is already animated gets a keyframe there, any other just the value.
 * This is what sliders and handles in the picture use. Blur of anything but a hidden area exists only as keyframes.
 */
export function setValue(p: Project, ids: Iterable<string>, prop: AnimProp, value: number | ((now: number, item: AnyItem) => number), time: number): Project {
  return mapItems(p, ids, (item, kind) => {
    if (!canAnimate(item, kind, prop)) return item;
    const list = (item as Clip).keyframes?.[prop], now = valueAt(item, prop, time);
    const v = typeof value === 'function' ? value(now, item) : value;
    const always = prop === 'blur' && !isHiddenArea(item) && v !== 0;
    if (list?.length || always) return withList(item, prop, put(list ?? [], { t: localTime(p, item, time), v }));
    return v === fixedValue(item, prop) ? item : withFixed(item, prop, v);
  });
}

/** Adds a keyframe at `time` with the value the property has there (or `v`). */
export function addKeyframe(p: Project, ids: Iterable<string>, props: AnimProp | AnimProp[], time: number, o: { v?: number; ease?: Ease } = {}): Project {
  return mapItems(p, ids, (item, kind) => {
    let out = item;
    for (const prop of [props].flat()) {
      if (!canAnimate(item, kind, prop)) continue;
      const t = localTime(p, item, time);
      out = withList(out, prop, put((out as Clip).keyframes?.[prop] ?? [], { t, v: o.v ?? valueAt(item, prop, time), ...(o.ease ? { ease: o.ease } : {}) }));
    }
    return out;
  });
}

/** Changes one keyframe; `t` is its present local time in seconds, `patch.t` the new one. */
export function updateKeyframe(p: Project, id: string, prop: AnimProp, t: number, patch: Partial<Keyframe>): Project {
  return mapItems(p, [id], (item) => {
    const list = (item as Clip).keyframes?.[prop], old = list?.find((k) => Math.abs(k.t - t) < EPS);
    if (!list || !old) return item;
    const next = { ...old, ...patch, t: patch.t === undefined ? old.t : localTime(p, item, item.start + patch.t) };
    return withList(item, prop, [...list.filter((k) => k !== old && Math.abs(k.t - next.t) >= EPS), next].sort((a, b) => a.t - b.t));
  });
}

/** Removes one keyframe. The last one leaves its value behind. */
export function removeKeyframe(p: Project, id: string, prop: AnimProp, t: number): Project {
  return mapItems(p, [id], (item) => {
    const list = (item as Clip).keyframes?.[prop];
    const rest = list?.filter((k) => Math.abs(k.t - t) >= EPS);
    if (!list || !rest || rest.length === list.length) return item;
    return rest.length ? withList(item, prop, rest) : withFixed(withList(item, prop, []), prop, list[0].v);
  });
}

/** Stops the animation of a property and keeps the value it has at `time`. */
export function clearKeyframes(p: Project, ids: Iterable<string>, prop: AnimProp, time: number): Project {
  return mapItems(p, ids, (item) => ((item as Clip).keyframes?.[prop] ? withFixed(withList(item, prop, []), prop, valueAt(item, prop, time)) : item));
}

export function setKeyframes(p: Project, id: string, prop: AnimProp, list: Keyframe[]): Project {
  return mapItems(p, [id], (item, kind) => (canAnimate(item, kind, prop) ? withList(item, prop, [...list].sort((a, b) => a.t - b.t)) : item));
}

// ---------------------------------------------------------------- effects

const withEffects = (p: Project, ids: Iterable<string>, fn: (list: Effect[]) => Effect[]): Project =>
  mapItems(p, ids, (item, kind) => {
    if (kind !== 'clip' && kind !== 'overlay') return item;
    const before = (item as Clip).effects ?? [], after = fn(before);
    if (after === before) return item;
    const { effects: _, ...rest } = item as Clip;
    return (after.length ? { ...rest, effects: after } : rest) as AnyItem;
  });

export const addEffect = (p: Project, ids: Iterable<string>, type: string, params?: Effect['params']): Project =>
  withEffects(p, ids, (list) => [...list, { id: newId(), type, ...(params ? { params } : {}) }]);

export const removeEffect = (p: Project, ids: Iterable<string>, effectId: string): Project =>
  withEffects(p, ids, (list) => (list.some((e) => e.id === effectId) ? list.filter((e) => e.id !== effectId) : list));

/** `params` are merged into the present ones. */
export const updateEffect = (p: Project, ids: Iterable<string>, effectId: string, patch: Pick<Effect, 'enabled' | 'params'>): Project =>
  withEffects(p, ids, (list) => (list.some((e) => e.id === effectId)
    ? list.map((e) => (e.id === effectId ? { ...e, ...patch, ...(patch.params ? { params: { ...e.params, ...patch.params } } : {}) } : e)) : list));

export const moveEffect = (p: Project, id: string, effectId: string, to: number): Project =>
  withEffects(p, [id], (list) => {
    const from = list.findIndex((e) => e.id === effectId), at = Math.max(0, Math.min(list.length - 1, to));
    if (from < 0 || from === at) return list;
    const next = [...list];
    next.splice(at, 0, ...next.splice(from, 1));
    return next;
  });

// ---------------------------------------------------------------- transitions

const mainInOrder = (p: Project) => [...p.clips].sort((a, b) => a.start - b.start);
const touches = (p: Project, a: Clip | undefined, b: Clip) => !!a && timeToFrame(anyEnd(a), p.fps) === timeToFrame(b.start, p.fps);

/** Ids of clips that start right where another one ends. */
export const cutClipIds = (p: Project): string[] => mainInOrder(p).filter((c, i, all) => touches(p, all[i - 1], c)).map((c) => c.id);

/**
 * Sets the transition at the start of clips; null removes it. 'all': at every cut between two clips. It gets
 * shorter when the clips are too short for it.
 */
export function setTransition(p: Project, clipIds: string[] | 'all', transition: Transition | null): Project {
  if (p.tracks?.main?.locked) return p;
  const r = rateValue(p.fps), sorted = mainInOrder(p);
  const wanted = new Set(clipIds === 'all' ? (transition ? cutClipIds(p) : p.clips.map((c) => c.id)) : clipIds);
  const prev = new Map(sorted.map((c, i) => [c.id, touches(p, sorted[i - 1], c) ? sorted[i - 1] : null]));
  return mapItems(p, wanted, (item, kind) => {
    if (kind !== 'clip') return item;
    const { transition: old, ...rest } = item as Clip;
    if (!transition) return old ? rest : item;
    const max = transitionLength({ type: '', duration: Infinity }, prev.get(item.id) ?? null, item as Clip);
    // An even number of frames puts the cut exactly in the middle.
    const frames = Math.max(1, Math.min(Math.floor(max * r + 1e-6), Math.max(2, Math.round((transition.duration * r) / 2) * 2)));
    const next = { ...transition, duration: frames / r };
    return same(old, next) ? item : { ...rest, transition: next };
  });
}

// ---------------------------------------------------------------- attributes

/** What "Paste attributes" can carry over, in the order it is shown. */
export const ATTRIBUTES = [
  { id: 'placement', label: 'Position and size', keys: ['x', 'y', 'scale', 'rotation', 'flipX', 'flipY', 'fit', 'crop'] },
  { id: 'look', label: 'Colour and look', keys: ['color', 'look', 'lut'] },
  { id: 'effects', label: 'Effects', keys: ['effects', 'chroma'] },
  { id: 'style', label: 'Opacity, border and mask', keys: ['opacity', 'blend', 'radius', 'border', 'shadow', 'mask', 'backdrop'] },
  { id: 'animation', label: 'Animations', keys: ['animIn', 'animOut', 'animLoop'] },
  { id: 'keyframes', label: 'Keyframes', keys: ['keyframes'] },
  { id: 'sound', label: 'Volume and sound', keys: ['volume', 'fadeIn', 'fadeOut', 'muted', 'pan', 'audioFx'] },
  { id: 'text', label: 'Text style', keys: [...STYLE, 'size', 'color'] },
] as const;
export type AttributeId = (typeof ATTRIBUTES)[number]['id'];

const kindOfItem = (item: AnyItem, hint: Kind): Kind => (isTitle(item) ? 'title' : 'kind' in item ? 'overlay' : hint);

/** The groups an item has anything to give for. */
export function attributesOf(source: AnyItem, kind: Kind): AttributeId[] {
  const k = kindOfItem(source, kind), from = { item: source, kind: k };
  return ATTRIBUTES.filter((a) => a.keys.some((key) => carries(a.id, key, k, k) && (source as unknown as Record<string, unknown>)[key] !== undefined))
    .filter((a) => canTake(a.id, from, source, k)).map((a) => a.id);
}

/** Colour and shadow have the same names on titles and pictures but mean different things: on titles they are part of the text style. */
function carries(id: AttributeId, key: string, from: Kind, to: Kind): boolean {
  if (id === 'text' ? from !== 'title' || to !== 'title' : (from === 'title' || to === 'title') && (key === 'color' || key === 'shadow')) return false;
  return accepts(from, key) && accepts(to, key);
}
/** Whether a group of the copied item means anything for this one. */
export function canTake(id: AttributeId, source: { item: AnyItem; kind: Kind }, item: AnyItem, kind: Kind): boolean {
  // A cover that slides in would show what it hides, and an adjustment has no picture that could move.
  if (id === 'animation' && 'kind' in item && (item.kind === 'blur' || item.kind === 'adjust')) return false;
  if (id === 'keyframes') return (Object.keys((source.item as Clip).keyframes ?? {}) as AnimProp[]).some((prop) => canAnimate(item, kind, prop));
  return ATTRIBUTES.find((a) => a.id === id)!.keys.some((key) => carries(id, key, source.kind, kind));
}

/** An item whose look and sound others can get. `luts`: the imported looks of its project. */
export interface StyleSource { item: AnyItem; kind: Kind; luts?: Project['luts'] }
/**
 * Gives items the look and sound of `source`. A value that is pasted also ends its animation, or it would have no effect;
 * other animations of the item stay. Speed is changed with setSpeed, because it changes the length.
 */
export function pasteAttributes(p: Project, source: StyleSource, ids: Iterable<string>, which: readonly AttributeId[]): Project {
  const from = source.item as unknown as Record<string, unknown>;
  const out = mapItems(p, ids, (item, kind) => {
    const patch: Record<string, unknown> = {}, moves = { ...(item as Clip).keyframes };
    for (const group of ATTRIBUTES) {
      if (!which.includes(group.id) || group.id === 'keyframes') continue;
      if (!canTake(group.id, source, item, kind)) continue;
      for (const key of group.keys) {
        if (!carries(group.id, key, source.kind, kind)) continue;
        patch[key] = from[key];
        delete moves[key as AnimProp];
      }
    }
    if (which.includes('keyframes')) {
      for (const [prop, list] of Object.entries((source.item as Clip).keyframes ?? {}) as [AnimProp, Keyframe[]][]) if (canAnimate(item, kind, prop)) moves[prop] = list;
    }
    patch.keyframes = Object.keys(moves).length ? moves : undefined;
    if (Array.isArray(patch.effects)) patch.effects = (patch.effects as Effect[]).map((e) => ({ ...e, id: newId() }));
    if ('volume' in patch && patch.volume === undefined) delete patch.volume;
    if (kind !== 'title') for (const f of ['fadeIn', 'fadeOut']) if (f in patch) patch[f] ??= 0;
    return patched(item, kind, patch as ItemPatch);
  });
  return out === p ? p : withLuts(out, source.luts);
}

// ---------------------------------------------------------------- loudness

/** YouTube turns louder videos down to this. */
export const TARGET_LOUDNESS = -14;

/** Brings items to the same loudness. Items whose file has not been measured yet are left alone. */
export function normaliseVolume(p: Project, ids: Iterable<string>, facts: (mediaId: string) => Pick<MediaItem, 'loudness' | 'peak'> | undefined, target = TARGET_LOUDNESS): Project {
  return mapItems(p, ids, (item) => {
    const it = item as Clip, m = it.mediaId ? facts(it.mediaId) : undefined;
    if (!m || m.loudness == null || !Number.isFinite(m.loudness)) return item;
    // The limiter catches short peaks, up to 3 dB of them.
    const gain = Math.min(2, 10 ** ((target - m.loudness) / 20), m.peak ? 1.41 / m.peak : 2);
    const volume = Math.round(gain * 1000) / 1000, list = it.keyframes?.volume;
    const next = { ...it, volume } as Clip;
    if (list && it.volume > 0) next.keyframes = { ...it.keyframes, volume: list.map((k) => ({ ...k, v: Math.min(2, (k.v * volume) / it.volume) })) };
    return next;
  });
}
