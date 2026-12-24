// Where everything is in time. Preview and export both ask this file which source frame of which item is on
// screen at output frame n, so they cannot disagree. Pure functions, no I/O.
import { itemLength, playedAt, speedAt, type Played } from './speed';
import type { AnimProp, AudioItem, Clip, Ease, Keyframe, Keyframes, MediaItem, Overlay, Project, Title, TrackMeta, Transition } from './types';

export { averageSpeed, hasCurve, itemLength, legsIn, localOf, partOf, playedAt, reachedAt, sourceAt, speedAt, speedOf, speedRange, type CurvePoint, type Played } from './speed';

export type MediaLookup = (id: string) => Pick<MediaItem, 'id' | 'type' | 'duration' | 'width' | 'height' | 'hasAudio' | 'fps'> & Partial<Pick<MediaItem, 'alpha'>> | undefined;

// ---------------------------------------------------------------- frame rates

export interface Rate { num: number; den: number }

/** 29.97 → 30000/1001 and so on; whole numbers stay whole. */
export function toRate(fps: number): Rate {
  for (const base of [24, 30, 48, 60, 120, 240]) {
    if (Math.abs(fps - (base * 1000) / 1001) < 0.005) return { num: base * 1000, den: 1001 };
  }
  if (Number.isInteger(fps)) return { num: fps, den: 1 };
  return { num: Math.round(fps * 1000), den: 1000 };
}
export const rateValue = (fps: number) => { const r = toRate(fps); return r.num / r.den; };
export const rateString = (fps: number) => { const r = toRate(fps); return `${r.num}/${r.den}`; };
export const frameToTime = (n: number, fps: number) => n / rateValue(fps);
/** Nearest frame. */
export const timeToFrame = (t: number, fps: number) => Math.round(t * rateValue(fps));
/** Move a time onto the project's frame grid. */
export const snapTime = (t: number, fps: number) => frameToTime(timeToFrame(t, fps), fps);

/** Index of the normalised source frame that is showing at source time `t`. */
export const sourceFrameIndex = (t: number, mediaFps: number) => Math.max(0, Math.floor(t * rateValue(mediaFps) + 0.02));

// ---------------------------------------------------------------- items

type Span = Played & { start: number };

export const itemEnd = (it: Span) => it.start + itemLength(it);

export const isTitle = (it: object): it is Title => 'text' in it && 'end' in it;
export const anyEnd = (it: Span | Title) => (isTitle(it) ? it.end : itemEnd(it as Span));

/** The files a project plays. */
export const mediaIdsOf = (p: Pick<Project, 'clips' | 'audio' | 'overlays'>): string[] => [...new Set([...p.clips, ...p.audio, ...(p.overlays ?? [])].flatMap((x) => (x.mediaId ? [x.mediaId] : [])))];

/** First frame and the frame after the last, both on the nearest frame. Never empty: the shortest item has the frame it lies in. */
export function frameSpan(start: number, end: number, fps: number): [number, number] {
  const a = timeToFrame(start, fps), b = timeToFrame(end, fps);
  if (b > a) return [a, b];
  const only = Math.max(0, Math.floor(((start + end) / 2) * rateValue(fps)));
  return [only, only + 1];
}

export function projectDuration(p: Pick<Project, 'clips' | 'audio' | 'titles' | 'overlays'>): number {
  let end = 0;
  for (const c of p.clips) end = Math.max(end, itemEnd(c));
  for (const c of p.overlays ?? []) end = Math.max(end, itemEnd(c));
  for (const c of p.audio) end = Math.max(end, itemEnd(c));
  for (const c of p.titles) end = Math.max(end, c.end);
  return end;
}
/**
 * Frames in the finished video, at most one away from its exact length. What ends less than a frame after the layer
 * below it, such as the sound of a clip, ends with it: otherwise the video would close with a flash of black.
 */
export function projectFrames(p: Pick<Project, 'clips' | 'audio' | 'titles' | 'overlays' | 'fps'>): number {
  const rate = rateValue(p.fps);
  let frames = 0;
  for (const layer of [p.clips, p.overlays ?? [], p.titles, p.audio]) {
    let last: Span | Title | null = null;
    for (const it of layer) if (!last || anyEnd(it) > anyEnd(last)) last = it;
    if (last && (!frames || anyEnd(last) * rate > frames + 1 - 1e-6)) frames = frameSpan(last.start, anyEnd(last), p.fps)[1];
  }
  return frames;
}

// ---------------------------------------------------------------- keyframes and fades

export function ease(kind: Ease | undefined, x: number): number {
  const p = x <= 0 ? 0 : x >= 1 ? 1 : x;
  switch (kind) {
    case 'hold': return p >= 1 ? 1 : 0;
    case 'easeIn': return p * p * p;
    case 'easeOut': return 1 - (1 - p) ** 3;
    case 'easeInOut': return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
    case 'backOut': { const c = 1.70158; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; }
    case 'elasticOut': return p === 0 || p === 1 ? p : 2 ** (-10 * p) * Math.sin(((p * 10 - 0.75) * 2 * Math.PI) / 3) + 1;
    case 'bounceOut': {
      const n = 7.5625, d = 2.75;
      if (p < 1 / d) return n * p * p;
      if (p < 2 / d) { const q = p - 1.5 / d; return n * q * q + 0.75; }
      if (p < 2.5 / d) { const q = p - 2.25 / d; return n * q * q + 0.9375; }
      const q = p - 2.625 / d; return n * q * q + 0.984375;
    }
    default: return p;
  }
}

const ordered = new WeakMap<Keyframe[], Keyframe[]>();
/** First to last. The editor keeps keyframes like that, but other programs may save them in any order. */
function inOrder(list: Keyframe[]): Keyframe[] {
  let known = ordered.get(list);
  if (!known) {
    known = list.every((k, i) => !i || list[i - 1].t <= k.t) ? list : [...list].sort((a, b) => a.t - b.t);
    ordered.set(list, known);
  }
  return known;
}

/** Value of a keyframe list at `t`. */
export function evalKeyframes(keyframes: Keyframe[], t: number): number {
  const list = inOrder(keyframes), n = list.length;
  if (t <= list[0].t) return list[0].v;
  if (t >= list[n - 1].t) return list[n - 1].v;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (list[m].t <= t) lo = m; else hi = m; }
  const a = list[lo], b = list[hi];
  const span = b.t - a.t;
  return span <= 0 ? b.v : a.v + (b.v - a.v) * ease(a.ease, (t - a.t) / span);
}

/** An animatable property at `local` seconds after the item's start: its keyframes if it has any, else its fixed value. */
export function propAt(item: { keyframes?: Keyframes }, prop: AnimProp, local: number, fallback: number): number {
  const list = item.keyframes?.[prop];
  if (list && list.length) return evalKeyframes(list, local);
  const v = (item as Record<string, unknown>)[prop];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** Linear fade factor 0..1. */
export function fadeAt(local: number, len: number, fadeIn = 0, fadeOut = 0): number {
  const t = local < 0 ? 0 : local > len ? len : local;
  let g = 1;
  if (fadeIn > 0 && t < fadeIn) g *= t / fadeIn;
  if (fadeOut > 0 && len - t < fadeOut) g *= (len - t) / fadeOut;
  return g;
}

/** Source time shown `local` seconds after the item's start (local may lie outside the item during transitions). */
export function sourceTimeAt(it: Span, local: number, mediaFps: number | null, mediaDuration: number | null): number {
  const d = playedAt(it, local);
  let t = it.reverse ? it.out - d - 0.5 / (mediaFps ? rateValue(mediaFps) : 30) : it.in + d;
  if (t < 0) t = 0;
  if (mediaDuration != null && t > mediaDuration) t = mediaDuration;
  return t;
}

// ---------------------------------------------------------------- smooth slow motion

/** So close to one of the two pictures that mixing them would only make it softer. */
const PURE = 0.04;

/** A picture of the file that is mixed over the one that is due. */
export interface Mix { sourceTime: number; /** 0..1 */ part: number }

/**
 * With `slowMotion: 'blend'`, the picture after the one at `sourceTime` and how much of it is seen already. Only while
 * an item runs forwards and so slowly that pictures of the file would be repeated. `goesOn`: what comes after the end
 * of the used part belongs to the same shot.
 */
function mixAt(it: Clip | Overlay, local: number, sourceTime: number, m: { fps: number | null; duration: number | null }, fps: number, goesOn: boolean): Mix | null {
  if (it.slowMotion !== 'blend' || it.reverse || !m.fps) return null;
  const rate = rateValue(m.fps), k = sourceFrameIndex(sourceTime, m.fps), last = Math.min(m.duration ?? Infinity, goesOn ? Infinity : it.out);
  if (speedAt(it, local) * rate > fps * 0.999 || k + 1 >= last * rate - 0.02) return null;
  const part = sourceTime * rate - k;
  return part < PURE ? null : { sourceTime: (k + 1) / rate, part: part > 1 - PURE ? 1 : part };
}

/** The file simply goes on in the item right behind this one, as after a split. */
const goesOnIn = (it: Clip | Overlay, next: Clip | Overlay | undefined): boolean =>
  !!next && next.mediaId === it.mediaId && !next.reverse && Math.abs(next.start - itemEnd(it)) < 1e-3 && Math.abs(next.in - it.out) < 1e-3;

// ---------------------------------------------------------------- compiled project

export interface TransitionWindow {
  transition: Transition;
  /** null: from black */
  from: Clip | null; to: Clip;
  /** seconds */
  cut: number; duration: number;
  /** frames, end exclusive */
  f0: number; f1: number;
}

export interface SpannedItem<T> { item: T; f0: number; f1: number; len: number }

export interface UpperItem { kind: 'overlay' | 'title'; item: Overlay | Title; f0: number; f1: number; len: number; z: number }

export interface CompiledProject {
  project: Project;
  fps: number;
  frames: number;
  duration: number;
  main: SpannedItem<Clip>[];
  transitions: TransitionWindow[];
  /** Sorted back to front. */
  upper: UpperItem[];
  /** Items in smooth slow motion whose shot goes on in the next one. */
  goingOn: ReadonlySet<Clip | Overlay>;
}

const cache = new WeakMap<Project, CompiledProject>();

/** Longest transition that fits: it never uses more than half of either clip, so two of them can never meet. */
export function transitionLength(tr: Transition, from: Clip | null, to: Clip): number {
  const max = from ? Math.min(itemLength(to), itemLength(from)) : itemLength(to) / 2;
  return Math.max(0, Math.min(tr.duration, max));
}

export function compileProject(project: Project): CompiledProject {
  const hit = cache.get(project);
  if (hit) return hit;
  const fps = rateValue(project.fps);
  const meta = (k: string): TrackMeta => project.tracks?.[k] ?? {};

  const main: SpannedItem<Clip>[] = [];
  const transitions: TransitionWindow[] = [];
  const sorted = [...project.clips].sort((a, b) => a.start - b.start);
  if (!meta('main').hidden) {
    sorted.forEach((c, i) => {
      if (c.disabled) return;
      const [f0, f1] = frameSpan(c.start, itemEnd(c), project.fps);
      main.push({ item: c, f0, f1, len: itemLength(c) });
      if (c.transition && c.transition.duration > 0 && c.transition.type !== 'none') {
        const prev = sorted[i - 1];
        const from = prev && !prev.disabled && Math.abs(itemEnd(prev) - c.start) < 0.5 / fps ? prev : null;
        const duration = transitionLength(c.transition, from, c);
        // From black there is nothing before the cut to blend with, so the whole transition lies inside the clip.
        const a = from ? c.start - duration / 2 : c.start;
        const w0 = timeToFrame(a, project.fps), w1 = timeToFrame(a + duration, project.fps);
        if (w1 > w0) transitions.push({ transition: c.transition, from, to: c, cut: c.start, duration, f0: w0, f1: w1 });
      }
    });
  }

  const upper: UpperItem[] = [];
  (project.overlays ?? []).forEach((o, i) => {
    if (o.disabled || meta(`v${o.track}`).hidden) return;
    const [f0, f1] = frameSpan(o.start, itemEnd(o), project.fps);
    upper.push({ kind: 'overlay', item: o, f0, f1, len: itemLength(o), z: (o.track || 1) * 100_000 + i });
  });
  project.titles.forEach((t, i) => {
    if (t.disabled || (t.track != null && meta(`v${t.track}`).hidden)) return;
    const [f0, f1] = frameSpan(t.start, t.end, project.fps);
    upper.push({ kind: 'title', item: t, f0, f1, len: t.end - t.start, z: (t.track ?? 9999) * 100_000 + 50_000 + i });
  });
  upper.sort((a, b) => a.z - b.z);

  const overlays = project.overlays ?? [], goingOn = new Set<Clip | Overlay>([
    ...sorted.filter((c, i) => c.slowMotion && goesOnIn(c, sorted[i + 1])),
    ...overlays.filter((o) => o.slowMotion && overlays.some((next) => next.track === o.track && goesOnIn(o, next))),
  ]);
  const out: CompiledProject = { project, fps, frames: projectFrames(project), duration: projectDuration(project), main, transitions, upper, goingOn };
  cache.set(project, out);
  return out;
}

// ---------------------------------------------------------------- one frame

/** An item as it is at one output frame. */
export interface ActiveItem<T = Clip | Overlay | Title> {
  item: T;
  /** Seconds since the item's start. Can be < 0 or > len inside a transition. */
  local: number;
  len: number;
  /** Seconds into the media file; null when the item has no moving picture. */
  sourceTime: number | null;
  /** Smooth slow motion: a second picture. */
  mix?: Mix | null;
  /** Fade factor for the picture, 0..1. */
  fade: number;
}

export type MainScene =
  | { type: 'empty' }
  | { type: 'clip'; clip: ActiveItem<Clip> }
  /** progress runs 0..1 and is taken at the middle of the frame, so it is never exactly 0 or 1. */
  | { type: 'transition'; transition: Transition; from: ActiveItem<Clip> | null; to: ActiveItem<Clip>; progress: number };

export interface Scene {
  frame: number;
  time: number;
  main: MainScene;
  /** Back to front. */
  upper: ({ kind: 'overlay'; active: ActiveItem<Overlay> } | { kind: 'title'; active: ActiveItem<Title> })[];
}

function activate<T extends Clip | Overlay>(cp: CompiledProject, item: T, f0: number, len: number, n: number, media: MediaLookup, skipIn: boolean, skipOut: boolean): ActiveItem<T> {
  const { fps } = cp, local = (n - f0) / fps;
  const m = item.mediaId ? media(item.mediaId) : undefined, sourceTime = m?.type === 'video' ? sourceTimeAt(item, local, m.fps, m.duration) : null;
  return {
    item, local, len, sourceTime,
    mix: sourceTime === null ? null : mixAt(item, local, sourceTime, m!, fps, skipOut || cp.goingOn.has(item)),
    // Taken at the middle of the frame so fade-in and fade-out mirror each other.
    fade: fadeAt(local + 0.5 / fps, len, skipIn ? 0 : item.fadeIn, skipOut ? 0 : item.fadeOut),
  };
}

/** Everything visible at output frame `n`. */
export function sceneAt(cp: CompiledProject, n: number, media: MediaLookup): Scene {
  const { fps } = cp;
  let main: MainScene = { type: 'empty' };
  const tr = cp.transitions.find((w) => n >= w.f0 && n < w.f1);
  const hasTransitionIn = (c: Clip) => cp.transitions.some((w) => w.to === c);
  const hasTransitionOut = (c: Clip) => cp.transitions.some((w) => w.from === c);
  if (tr) {
    const f0Of = (c: Clip) => timeToFrame(c.start, cp.project.fps);
    main = {
      type: 'transition', transition: tr.transition,
      from: tr.from ? activate(cp, tr.from, f0Of(tr.from), itemLength(tr.from), n, media, hasTransitionIn(tr.from), true) : null,
      to: activate(cp, tr.to, f0Of(tr.to), itemLength(tr.to), n, media, true, hasTransitionOut(tr.to)),
      progress: (n - tr.f0 + 0.5) / (tr.f1 - tr.f0),
    };
  } else {
    // Last match wins: if rounding makes two neighbours share a frame, the later clip owns it.
    let lo = 0, hi = cp.main.length - 1, at = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (cp.main[m].f0 <= n) { at = m; lo = m + 1; } else hi = m - 1; }
    const s = at >= 0 ? cp.main[at] : undefined;
    if (s && n < s.f1) {
      main = { type: 'clip', clip: activate(cp, s.item, s.f0, s.len, n, media, hasTransitionIn(s.item), hasTransitionOut(s.item)) };
    }
  }
  const upper: Scene['upper'] = [];
  for (const u of cp.upper) {
    if (n < u.f0 || n >= u.f1) continue;
    if (u.kind === 'overlay') {
      upper.push({ kind: 'overlay', active: activate(cp, u.item as Overlay, u.f0, u.len, n, media, false, false) });
    } else {
      const t = u.item as Title;
      const local = (n - u.f0) / fps;
      upper.push({ kind: 'title', active: { item: t, local, len: u.len, sourceTime: null, fade: fadeAt(local + 0.5 / fps, u.len, t.fadeIn, t.fadeOut) } });
    }
  }
  return { frame: n, time: n / fps, main, upper };
}

/** A picture the renderer needs. `key` is stable for one continuous run of source time, so a decoder can be kept per key. */
export interface FrameRequest {
  key: string; itemId: string; mediaId: string; type: 'video' | 'image'; sourceTime: number;
  /** Goes over the picture requested before it, which has the same key, with this opacity. */
  mix?: number;
}

/** The picture of one item, or the two that are mixed for it. */
export function requestsOf(a: ActiveItem<Clip | Overlay>, type: 'video' | 'image'): FrameRequest[] {
  const { item, mix } = a, own = { key: item.id, itemId: item.id, mediaId: item.mediaId!, type }, due = { ...own, sourceTime: a.sourceTime ?? 0 };
  if (!mix) return [due];
  const next = { ...own, sourceTime: mix.sourceTime };
  return mix.part === 1 ? [next] : [due, { ...next, mix: mix.part }];
}

/** The pictures needed to draw `scene`. */
export function frameRequests(scene: Scene, media: MediaLookup): FrameRequest[] {
  const out: FrameRequest[] = [];
  const add = (a: ActiveItem<Clip> | ActiveItem<Overlay> | null) => {
    if (!a || !a.item.mediaId) return;
    const m = media(a.item.mediaId);
    if (!m || m.type === 'audio') return;
    out.push(...requestsOf(a, m.type));
  };
  if (scene.main.type === 'clip') add(scene.main.clip);
  if (scene.main.type === 'transition') { add(scene.main.from); add(scene.main.to); }
  for (const u of scene.upper) if (u.kind === 'overlay' && u.active.item.kind === 'media') add(u.active);
  return out;
}

// ---------------------------------------------------------------- sound

/** One sounding stretch: a clip, an overlay with sound, or an audio item. All times are exact seconds, not frames. */
export interface Voice {
  id: string;
  mediaId: string;
  item: Clip | Overlay | AudioItem;
  trackKey: string;
  /** Where the item itself lies. */
  start: number; end: number;
  /** Where it sounds: longer than start..end inside a cross-fading transition. */
  from: number; to: number;
  /** Equal-power cross-fades from transitions, as [begin, end] in timeline seconds. */
  crossIn: [number, number] | null;
  crossOut: [number, number] | null;
  /** Track volume, 0 when muted or another track is soloed. */
  trackGain: number;
}

/** Everything that can be heard, in no particular order. */
export function voicesOf(cp: CompiledProject, media: MediaLookup): Voice[] {
  const p = cp.project;
  const tracks = p.tracks ?? {};
  const solo = Object.values(tracks).some((t) => t.solo);
  const gain = (k: string) => { const t = tracks[k]; return t?.muted || (solo && !t?.solo) ? 0 : t?.volume ?? 1; };
  const out: Voice[] = [];
  const add = (item: Clip | Overlay | AudioItem, trackKey: string) => {
    if (item.disabled || item.muted || !item.mediaId) return;
    const m = media(item.mediaId);
    if (!m || !m.hasAudio) return;
    const trackGain = gain(trackKey);
    if (trackGain <= 0) return;
    const end = itemEnd(item);
    const v: Voice = { id: item.id, mediaId: item.mediaId, item, trackKey, start: item.start, end, from: item.start, to: end, crossIn: null, crossOut: null, trackGain };
    if (trackKey === 'main') {
      const tin = cp.transitions.find((t) => t.to === item), tout = cp.transitions.find((t) => t.from === item);
      if (tin) { const a = tin.from ? tin.cut - tin.duration / 2 : tin.cut; v.from = a; v.crossIn = [a, a + tin.duration]; }
      if (tout) { const a = tout.cut - tout.duration / 2; v.to = a + tout.duration; v.crossOut = [a, a + tout.duration]; }
    }
    out.push(v);
  };
  for (const c of p.clips) add(c, 'main');
  for (const o of p.overlays ?? []) if (o.kind === 'media') add(o, `v${o.track}`);
  for (const a of p.audio) add(a, `a${a.track ?? 1}`);
  return out;
}
