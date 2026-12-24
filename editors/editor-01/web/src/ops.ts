// Editing operations. Every one takes a project and returns a new one.
import type { AudioClip, Caption, Clip, Graphic, Keyframes, Marker, MediaItem, Project, Title } from '../../shared/types.ts';
import { arr, clamp, clipDur, clipEnd, num, sorted, speedOf } from '../../shared/timeline.ts';

export type ListName = 'clips' | 'overlays' | 'audio' | 'titles' | 'graphics' | 'captions';
export type Item = Clip | AudioClip | Title | Graphic | Caption;
export const LISTS: ListName[] = ['clips', 'overlays', 'audio', 'titles', 'graphics', 'captions'];
export const keyOf = (l: ListName, id: string) => `${l}:${id}`;
export const parseKey = (k: string) => { const i = k.indexOf(':'); return { list: k.slice(0, i) as ListName, id: k.slice(i + 1) }; };
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);

export const isMedia = (l: ListName) => l === 'clips' || l === 'overlays' || l === 'audio';
export const items = (p: Project, l: ListName): any[] => arr((p as any)[l]);
export const getItem = (p: Project, k: string): any | undefined => { const { list, id } = parseKey(k); return items(p, list).find((x) => x.id === id); };
export const endOf = (l: ListName, x: any): number => (isMedia(l) ? clipEnd(x) : x.end);
export const lenOf = (l: ListName, x: any): number => endOf(l, x) - x.start;
export const q = (p: { fps: number }, t: number) => Math.round(t * p.fps) / p.fps;
export const frame = (p: { fps: number }) => 1 / p.fps;

export function patch(p: Project, k: string, f: any | ((x: any) => any)): Project {
  const { list, id } = parseKey(k);
  return { ...p, [list]: items(p, list).map((x) => (x.id === id ? { ...x, ...(typeof f === 'function' ? f(x) : f) } : x)) };
}
const setList = (p: Project, l: ListName, v: any[]): Project => ({ ...p, [l]: v });

/** Move an item (not on the main track) to a new start time. */
const shifted = (l: ListName, x: any, d: number) => (isMedia(l) ? { ...x, start: Math.max(0, x.start + d) } : { ...x, start: Math.max(0, x.start + d), end: Math.max(0, x.start + d) + (x.end - x.start) });

export const baseTrack = (l: ListName) => (l === 'overlays' ? 1 : 0);
export const trackOf = (l: ListName, x: any) => (l === 'clips' || l === 'captions' ? 0 : num(x.track, baseTrack(l)));
/** First track, from the wished one on, where the item fits without touching others. */
export function freeTrack(p: Project, l: ListName, x: any, want: number, ignore: Set<string> = new Set()): number {
  const a = x.start + 1e-4, b = endOf(l, x) - 1e-4;
  for (let t = Math.max(baseTrack(l), want); ; t++) if (!items(p, l).some((y) => y.id !== x.id && !ignore.has(y.id) && trackOf(l, y) === t && y.start < b && endOf(l, y) > a)) return t;
}
export function settleTracks(p: Project): Project {
  let out = p;
  for (const l of ['overlays', 'audio', 'titles', 'graphics'] as ListName[]) {
    const src = items(out, l); if (src.length < 2 && l !== 'overlays') continue;
    const done: any[] = []; let changed = false;
    for (const x of [...src].sort((a, b) => a.start - b.start)) { const t = freeTrack({ ...out, [l]: done } as Project, l, x, trackOf(l, x)); if (t !== trackOf(l, x)) changed = true; done.push(t === trackOf(l, x) ? x : { ...x, track: t }); }
    if (changed) out = setList(out, l, done);
  }
  return out;
}

/** Things above and below the main track belong to the clip they start on. When main
 *  clips move, they move along; pinned sounds (music) stay where they are. */
export function carry(before: Project, after: Project, except: Set<string> = new Set()): Project {
  const old = sorted(before.clips), now = new Map(after.clips.map((c) => [c.id, c]));
  const map = (t: number): number => {
    let prev: Clip | undefined;
    for (const c of old) {
      if (c.start > t + 1e-6) break;
      if (t < clipEnd(c) - 1e-6) {
        const n = now.get(c.id); if (!n) break;
        return n.start + clamp((c.in + (t - c.start) * speedOf(c) - n.in) / speedOf(n), 0, clipDur(n));
      }
      prev = c;
    }
    if (prev) { const n = now.get(prev.id); if (n) return t + clipEnd(n) - clipEnd(prev); }
    // The clip is gone: follow the next one that is left.
    const next = old.find((c) => c.start >= t - 1e-6 && now.has(c.id));
    return next ? Math.min(t, t + now.get(next.id)!.start - next.start) : t;
  };
  let out = after;
  for (const l of ['overlays', 'audio', 'titles', 'graphics', 'captions'] as ListName[]) {
    let ch = false;
    const v = items(after, l).map((x) => { if (x.pinned || except.has(keyOf(l, x.id))) return x; const t = q(after, map(x.start)); if (Math.abs(t - x.start) < 1e-6) return x; ch = true; return shifted(l, x, t - x.start); });
    if (ch) out = setList(out, l, v);
  }
  if (arr(after.markers).length) out = { ...out, markers: after.markers!.map((m) => ({ ...m, t: q(after, map(m.t)) })) };
  return settleTracks(out);
}

const shiftAfter = (cs: Clip[], t: number, d: number, skip?: string) => cs.map((c) => (c.id !== skip && c.start >= t - 1e-4 ? { ...c, start: Math.max(0, c.start + d) } : c));

export function trackEnd(p: Project) { return p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0); }
/** The nearest place between main clips where a new one can go in. */
export function insertPoint(p: Project, t: number, skip?: string): number {
  const cs = sorted(p.clips).filter((c) => c.id !== skip);
  for (const c of cs) if (t > c.start && t < clipEnd(c)) return t - c.start < clipDur(c) / 2 ? c.start : clipEnd(c);
  return cs.length ? Math.max(0, t) : 0;
}
/** Put a clip on the main track, pushing later clips to the right as far as needed. */
export function insertMain(p: Project, c: Clip, at: number, ripple: boolean): Project {
  const d = clipDur(c);
  if (!ripple) return overwriteMain(p, { ...c, start: at });
  const next = sorted(p.clips).find((x) => x.start >= at - 1e-4), room = next ? next.start - at : Infinity;
  const push = Math.max(0, d - room);
  const cs = push > 1e-6 ? shiftAfter(p.clips, at, push) : p.clips;
  return carry(p, { ...p, clips: [...cs, { ...c, start: at }] });
}
/** Place a clip on top of whatever is there, like a tape recorder. */
export function overwriteMain(p: Project, c: Clip): Project {
  const a = c.start, b = clipEnd(c), out: Clip[] = [];
  for (const x of p.clips) {
    if (x.id === c.id) continue;
    const s = x.start, e = clipEnd(x);
    if (e <= a + 1e-4 || s >= b - 1e-4) { out.push(x); continue; }
    if (s < a - 1e-4) out.push(trimTo(x, s, a));
    if (e > b + 1e-4) out.push({ ...trimTo(x, b, e), id: s < a - 1e-4 ? uid() : x.id, transition: null });
  }
  return { ...p, clips: [...out, c] };
}
/** The part of a clip between two timeline times. */
export function trimTo(x: any, a: number, b: number): any {
  const s = speedOf(x), len = clipDur(x), da = a - x.start, rel = (b - a), still = x.in === 0 && x.image;
  void still;
  return { ...x, start: a, in: x.in + da * s, out: x.in + (b - x.start) * s, fadeIn: da > 1e-4 ? 0 : Math.min(num(x.fadeIn, 0), rel), fadeOut: x.start + len - b > 1e-4 ? 0 : Math.min(num(x.fadeOut, 0), rel), keyframes: moveKeys(x.keyframes, -da) };
}
const moveKeys = (k: Keyframes | undefined, d: number) => (k && d ? Object.fromEntries(Object.entries(k).map(([n, l]) => [n, l.map((x) => ({ ...x, t: x.t + d }))])) : k);
/** Images always start at 0, so moving their left edge changes only their length. */
export const normImage = (x: any, isImage: boolean) => (isImage && x.in !== 0 ? { ...x, in: 0, out: x.out - x.in } : x);

export function removeKeys(p: Project, keys: string[], ripple: boolean): Project {
  const set = new Set(keys);
  let out = p;
  for (const l of LISTS) if (l !== 'clips' && items(p, l).some((x) => set.has(keyOf(l, x.id)))) out = setList(out, l, items(p, l).filter((x) => !set.has(keyOf(l, x.id))));
  for (const k of keys) if (k.startsWith('transition:')) out = patch(out, 'clips:' + k.slice(11), { transition: null });
  const gone = sorted(p.clips).filter((c) => set.has(keyOf('clips', c.id)));
  if (gone.length) {
    const before = out; let cs = out.clips.filter((c) => !set.has(keyOf('clips', c.id)));
    if (ripple) { let d = 0; const sh = new Map<string, number>(); for (const c of sorted(p.clips)) { if (set.has(keyOf('clips', c.id))) d += clipDur(c); else sh.set(c.id, d); } cs = cs.map((c) => (sh.get(c.id) ? { ...c, start: c.start - sh.get(c.id)! } : c)); out = carry(before, { ...out, clips: cs }); }
    else out = { ...out, clips: cs };
  }
  return out;
}

export function splitAt(p: Project, k: string, t: number, isImage: (id: string) => boolean): { p: Project; right: string | null } {
  const { list, id } = parseKey(k), x = getItem(p, k); if (!x) return { p, right: null };
  t = q(p, t); const e = endOf(list, x), f = frame(p) * 0.5;
  if (t <= x.start + f || t >= e - f) return { p, right: null };
  const rid = uid(); let a: any, b: any;
  if (isMedia(list)) { a = { ...trimTo(x, x.start, t), animOut: null }; b = { ...normImage(trimTo(x, t, e), isImage(x.mediaId)), id: rid, transition: null, animIn: null }; }
  else { a = { ...x, end: t, animOut: null, fadeOut: 0 }; b = { ...x, id: rid, start: t, animIn: null, fadeIn: 0, keyframes: moveKeys(x.keyframes, x.start - t) }; if (list === 'captions') { a = { id: x.id, start: x.start, end: t, text: x.text }; b = { id: rid, start: t, end: x.end, text: x.text }; const w = x.text.split(' '); if (w.length > 1) { const n = clamp(Math.round((w.length * (t - x.start)) / (x.end - x.start)), 1, w.length - 1); a.text = w.slice(0, n).join(' '); b.text = w.slice(n).join(' '); } } }
  return { p: setList(p, list, items(p, list).flatMap((y) => (y.id === id ? [a, b] : [y]))), right: keyOf(list, rid) };
}

/** Longest source range a media item allows. */
export const maxOut = (m: MediaItem | undefined) => (!m || m.type === 'image' ? Infinity : m.duration || 0);

/** Drag an edge of an item to timeline time t. */
export function trimEdge(p: Project, k: string, side: 'l' | 'r', t: number, media: (id: string) => MediaItem | undefined, ripple: boolean): Project {
  const { list } = parseKey(k), x = getItem(p, k); if (!x) return p;
  const f = frame(p); t = q(p, t);
  if (!isMedia(list)) return patch(p, k, side === 'l' ? { start: clamp(t, 0, x.end - f), keyframes: moveKeys(x.keyframes, x.start - clamp(t, 0, x.end - f)) } : { end: Math.max(x.start + f, t) });
  const m = media(x.mediaId), img = m?.type === 'image', s = speedOf(x), e = clipEnd(x), lim = maxOut(m);
  const neigh = list === 'audio' ? [] : items(p, list).filter((y) => y.id !== x.id && trackOf(list, y) === trackOf(list, x)), rip = list === 'clips' && ripple;
  if (side === 'r') {
    let ne = clamp(t, x.start + f, img ? Infinity : x.start + (lim - x.in) / s + 1e-9);
    if (!rip) for (const y of neigh) if (y.start >= e - 1e-4) ne = Math.min(ne, y.start);
    if (!img) ne = x.start + Math.min(ne - x.start, (lim - x.in) / s);
    const nx = { ...x, out: x.in + (ne - x.start) * s };
    const out = patch(p, k, nx);
    return rip ? carry(p, { ...out, clips: shiftAfter(out.clips, e, ne - e, x.id) }) : out;
  }
  let ns = clamp(t, img ? -Infinity : x.start - x.in / s, e - f);
  if (!rip) { ns = Math.max(0, ns); for (const y of neigh) if (clipEnd(y) <= x.start + 1e-4) ns = Math.max(ns, clipEnd(y)); }
  const d = ns - x.start, nx = normImage({ ...x, start: ns, in: img ? 0 : Math.max(0, x.in + d * s), out: img ? x.out - d * s : x.out, keyframes: moveKeys(x.keyframes, -d) }, img);
  if (!rip) return patch(p, k, nx);
  const out = patch(p, k, { ...nx, start: x.start });
  return carry(p, { ...out, clips: shiftAfter(out.clips, e, -d, x.id) });
}
/** Move the cut between two touching clips without changing anything else. */
export function rollEdge(p: Project, leftId: string, rightId: string, t: number, media: (id: string) => MediaItem | undefined): Project {
  const a = p.clips.find((c) => c.id === leftId)!, b = p.clips.find((c) => c.id === rightId)!, f = frame(p), cut = b.start;
  const ma = media(a.mediaId), mb = media(b.mediaId), ib = mb?.type === 'image';
  t = clamp(q(p, t), Math.max(a.start + f, ib ? 0 : cut - b.in / speedOf(b)), Math.min(clipEnd(b) - f, a.start + (maxOut(ma) - a.in) / speedOf(a)));
  const d = t - cut;
  return { ...p, clips: p.clips.map((c) => (c.id === a.id ? { ...c, out: c.out + d * speedOf(c) } : c.id === b.id ? { ...c, start: t, in: ib ? 0 : c.in + d * speedOf(c), out: ib ? c.out - d * speedOf(c) : c.out } : c)) };
}
/** Show another part of the file in the same place. */
export function slip(p: Project, k: string, d: number, media: (id: string) => MediaItem | undefined): Project {
  const x = getItem(p, k), m = media(x.mediaId); if (!m || m.type === 'image') return p;
  const s = clamp(d * speedOf(x), -x.in, maxOut(m) - x.out);
  return patch(p, k, { in: x.in + s, out: x.out + s });
}
export function setSpeed(p: Project, k: string, speed: number, ripple: boolean): Project {
  const { list } = parseKey(k), x = getItem(p, k), e = clipEnd(x), r = speedOf(x) / speed;
  const kf = x.keyframes && Object.fromEntries(Object.entries(x.keyframes as Keyframes).map(([n, l]) => [n, l.map((y) => ({ ...y, t: y.t * r }))]));
  const out = patch(p, k, { speed, keyframes: kf }), d = clipEnd({ ...x, speed }) - e;
  if (list !== 'clips') return settleTracks(out);
  const next = sorted(p.clips).find((c) => c.start >= e - 1e-4), need = ripple ? d : Math.max(0, d - (next ? next.start - e : Infinity));
  return carry(p, { ...out, clips: shiftAfter(out.clips, e, need, x.id) });
}

/** Cut time ranges (in source seconds) out of a clip and close the holes. */
export function cutRanges(p: Project, k: string, ranges: [number, number][]): Project {
  const { list, id } = parseKey(k), x = getItem(p, k), s = speedOf(x), keep: [number, number][] = []; let at = x.in;
  for (const [a, b] of ranges) { if (a > at + 0.02) keep.push([at, a]); at = Math.max(at, b); }
  if (at < x.out - 0.02) keep.push([at, x.out]);
  if (!keep.length) return p;
  let t = x.start; const parts = keep.map(([a, b], i) => { const d = Math.max(frame(p), q(p, (b - a) / s)), c = { ...x, id: i ? uid() : id, start: t, in: a, out: Math.min(a + d * s, x.out), fadeIn: i ? 0 : x.fadeIn, fadeOut: i === keep.length - 1 ? x.fadeOut : 0, transition: i ? null : x.transition, keyframes: moveKeys(x.keyframes, -(a - x.in) / s) }; t += clipDur(c); return c; });
  const e = clipEnd(x), rest = items(p, list).filter((y) => y.id !== id);
  if (list !== 'clips') return setList(p, list, [...rest, ...parts]);
  const removed = (u: number) => { const src = x.in + (clamp(u, x.start, e) - x.start) * s; let r = 0, prev = x.in; for (const [a, b] of keep) { r += Math.max(0, Math.min(src, a) - prev); prev = b; } r += Math.max(0, src - prev); return Math.max(0, r / s); };
  const total = e - t; let out: Project = { ...p, clips: [...shiftAfter(rest as Clip[], e, -total), ...parts] };
  for (const l of ['overlays', 'audio', 'titles', 'graphics', 'captions'] as ListName[]) if (items(out, l).length) out = setList(out, l, items(out, l).map((y) => (y.pinned || y.start < x.start ? y : shifted(l, y, y.start >= e ? -total : -q(p, removed(y.start))))));
  return settleTracks(out);
}

export const moveMarker = (p: Project, id: string, t: number): Project => ({ ...p, markers: arr(p.markers).map((m: Marker) => (m.id === id ? { ...m, t } : m)) });
export const blankProject = () => ({ name: 'Untitled video', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], overlays: [], graphics: [], captions: [], markers: [] });
export { shifted, setList };

/** Take main clips out and put them back in one block near time t (measured without them). */
export function reorderMain(p: Project, ids: string[], t: number): Project {
  const set = new Set(ids), moving = sorted(p.clips).filter((c) => set.has(c.id)); let d = 0;
  const rest: Clip[] = []; for (const c of sorted(p.clips)) { if (set.has(c.id)) d += clipDur(c); else rest.push(d ? { ...c, start: Math.max(0, c.start - d) } : c); }
  const at = insertPoint({ ...p, clips: rest }, Math.min(t, trackEnd({ ...p, clips: rest }))), len = moving.reduce((s, c) => s + clipDur(c), 0), next = sorted(rest).find((c) => c.start >= at - 1e-4), push = Math.max(0, len - (next ? next.start - at : Infinity));
  let x = at; const placed = moving.map((c) => { const n = { ...c, start: x }; x += clipDur(c); return n; });
  return carry(p, { ...p, clips: [...(push ? shiftAfter(rest, at, push) : rest), ...placed] });
}
