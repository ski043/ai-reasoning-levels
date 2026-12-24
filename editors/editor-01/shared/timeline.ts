import type { Clip, AudioClip, ProjectBody, Keyframe, Keyframes } from './types.ts';

export const EPS = 1e-4;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export const speedOf = (c: { speed?: number }) => clamp(num(c.speed, 1), 0.1, 16);
export const clipDur = (c: { in: number; out: number; speed?: number }) => (c.out - c.in) / speedOf(c);
export const clipEnd = (c: { start: number; in: number; out: number; speed?: number }) => c.start + clipDur(c);

export const arr = <T>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);

const sortCache = new WeakMap<object, any[]>();
/** Clips sorted by start. Cached: projects are treated as immutable values. */
export function sorted<T extends { start: number }>(list: T[] | undefined): T[] {
  const l = arr(list);
  let s = sortCache.get(l);
  if (!s) { s = [...l].sort((a, b) => a.start - b.start); sortCache.set(l, s); }
  return s as T[];
}

export function projectDuration(p: ProjectBody): number {
  let d = 0;
  for (const c of arr(p.clips)) d = Math.max(d, clipEnd(c));
  for (const c of arr(p.overlays)) d = Math.max(d, clipEnd(c));
  for (const c of arr(p.audio)) d = Math.max(d, clipEnd(c));
  for (const c of arr(p.titles)) d = Math.max(d, c.end);
  for (const c of arr(p.graphics)) d = Math.max(d, c.end);
  for (const c of arr(p.captions)) d = Math.max(d, c.end);
  return d;
}
export const frameCount = (p: ProjectBody) => {
  const d = projectDuration(p);
  return d <= 0 ? 0 : Math.max(1, Math.round(d * p.fps - 1e-6));
};

const smooth = (p: number) => p * p * (3 - 2 * p);
export function sampleKeys(keys: Keyframe[], t: number): number {
  if (t <= keys[0].t) return keys[0].v;
  const last = keys[keys.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 1; i < keys.length; i++) {
    if (t < keys[i].t) {
      const a = keys[i - 1], b = keys[i];
      return a.v + (b.v - a.v) * smooth((t - a.t) / (b.t - a.t || 1));
    }
  }
  return last.v;
}
export function animated(item: { keyframes?: Keyframes }, prop: string, t: number, base: number): number {
  const k = item.keyframes && item.keyframes[prop];
  return Array.isArray(k) && k.length ? sampleKeys(k, t) : base;
}

export function fadeAt(rel: number, dur: number, fadeIn?: number, fadeOut?: number): number {
  let g = 1;
  const fi = num(fadeIn, 0), fo = num(fadeOut, 0);
  if (fi > 0 && rel < fi) g *= clamp(rel / fi, 0, 1);
  if (fo > 0 && dur - rel < fo) g *= clamp((dur - rel) / fo, 0, 1);
  return g;
}

export interface TransitionWindow { from: Clip | null; to: Clip; type: string; start: number; end: number }

const transCache = new WeakMap<object, TransitionWindow[]>();
/** Transitions sit on a cut and never move the clips around it. Between two touching
 *  clips the window is centred on the cut; otherwise the clip comes in from black. */
export function transitions(p: ProjectBody): TransitionWindow[] {
  const key = arr(p.clips);
  let out = transCache.get(key);
  if (out) return out;
  out = [];
  const cs = sorted(p.clips);
  for (let i = 0; i < cs.length; i++) {
    const tr = cs[i].transition;
    if (!tr || typeof tr !== 'object' || !tr.type || tr.type === 'none' || !(tr.duration > 0)) continue;
    const prev = i > 0 && cs[i].start - clipEnd(cs[i - 1]) < 0.02 ? cs[i - 1] : null;
    const cut = cs[i].start;
    if (prev) {
      const half = Math.min(tr.duration / 2, clipDur(prev) / 2, clipDur(cs[i]) / 2);
      out.push({ from: prev, to: cs[i], type: tr.type, start: cut - half, end: cut + half });
    } else out.push({ from: null, to: cs[i], type: tr.type, start: cut, end: cut + Math.min(tr.duration, clipDur(cs[i])) });
  }
  transCache.set(key, out);
  return out;
}

export interface MainState { a: Clip | null; b: Clip | null; type: string | null; p: number }
/** What the main track shows at t: a single clip (a), or a transition from a to b. */
export function mainAt(p: ProjectBody, t: number): MainState {
  const tt = t + EPS;
  for (const w of transitions(p)) {
    if (tt >= w.start && tt < w.end) return { a: w.from, b: w.to, type: w.type, p: clamp((t - w.start) / (w.end - w.start), 0, 1) };
  }
  const cs = sorted(p.clips);
  let lo = 0, hi = cs.length - 1, hit = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (cs[m].start <= tt) { hit = m; lo = m + 1; } else hi = m - 1; }
  if (hit >= 0 && tt < clipEnd(cs[hit])) return { a: cs[hit], b: null, type: null, p: 0 };
  return { a: null, b: null, type: null, p: 0 };
}

export const trackState = (p: ProjectBody, key: string) => (p.tracks && p.tracks[key]) || {};
export const activeAt = <T extends { start: number; end: number }>(l: T[] | undefined, t: number) =>
  arr(l).filter((x) => t + EPS >= x.start && t + EPS < x.end);
export function overlaysAt(p: ProjectBody, t: number): Clip[] {
  return arr(p.overlays)
    .filter((c) => t + EPS >= c.start && t + EPS < clipEnd(c) && !trackState(p, 'v' + num(c.track, 1)).hidden)
    .sort((a, b) => num(a.track, 1) - num(b.track, 1) || a.start - b.start);
}
export const sourceTime = (c: Clip | AudioClip, t: number) => c.in + (t - c.start) * speedOf(c);

/** Every clip whose picture is needed at t. */
export function neededAt(p: ProjectBody, t: number): Clip[] {
  const out: Clip[] = [];
  if (!trackState(p, 'main').hidden) {
    const m = mainAt(p, t);
    if (m.a) out.push(m.a);
    if (m.b) out.push(m.b);
  }
  out.push(...overlaysAt(p, t));
  return out;
}

/** 23.976, 29.97 and 59.94 mean their exact NTSC fractions. */
export function fpsFraction(fps: number): string {
  for (const n of [24, 30, 48, 60, 120]) if (Math.abs(fps - (n * 1000) / 1001) < 0.005) return `${n * 1000}/1001`;
  if (Math.abs(fps - Math.round(fps)) < 1e-6) return String(Math.round(fps));
  return `${Math.round(fps * 1000)}/1000`;
}
export const exactFps = (fps: number) => { const [a, b] = fpsFraction(fps).split('/').map(Number); return a / (b || 1); };
