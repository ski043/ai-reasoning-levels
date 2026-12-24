// Edits. Every function takes a project and returns a new one.
import type { AudioItem, Caption, Clip, Key, KeyProp, Kind, Media, Placed, Project, Shape, Title } from '../../shared/types.ts';
import { clamp, clipEnd, clipLength, endOf, num, propAt, rate, speedOf } from '../../shared/timing.ts';

export type Item = Clip | Title | Shape | Caption;
export type ItemKey = string; // "clip:abc"
export interface Ref { kind: Kind; it: any; key: ItemKey }
const LIST = { clip: 'clips', overlay: 'overlays', audio: 'audio', title: 'titles', shape: 'shapes', caption: 'captions' } as const;
export const KINDS = Object.keys(LIST) as Kind[];
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
export const keyOf = (kind: Kind, it: { id: string }) => `${kind}:${it.id}`;
export const kindOf = (k: ItemKey) => k.slice(0, k.indexOf(':')) as Kind;
export const isMedia = (k: Kind) => k === 'clip' || k === 'overlay' || k === 'audio';
export const refs = (p: Project): Ref[] => KINDS.flatMap((kind) => ((p as any)[LIST[kind]] ?? []).map((it: any) => ({ kind, it, key: keyOf(kind, it) })));
export function find(p: Project, key: ItemKey): Ref | undefined {
  const kind = kindOf(key), id = key.slice(kind.length + 1), it = ((p as any)[LIST[kind]] as any[] | undefined)?.find((x) => x.id === id);
  return it && { kind, it, key };
}
export function patch(p: Project, key: ItemKey, f: (it: any) => any): Project {
  const l = LIST[kindOf(key)], id = key.slice(kindOf(key).length + 1);
  return { ...p, [l]: ((p as any)[l] ?? []).map((x: any) => (x.id === id ? f(x) : x)) };
}
export const add = (p: Project, kind: Kind, ...it: any[]): Project => ({ ...p, [LIST[kind]]: [...((p as any)[LIST[kind]] ?? []), ...it] });
export const drop = (p: Project, keys: Set<ItemKey>): Project => {
  const o: any = { ...p };
  for (const k of KINDS) if (o[LIST[k]]?.some((x: any) => keys.has(keyOf(k, x)))) o[LIST[k]] = o[LIST[k]].filter((x: any) => !keys.has(keyOf(k, x)));
  return o;
};
export const frameTime = (p: Project, t: number) => { const f = rate(p.fps).value; return Math.round(t * f) / f; };
export const oneFrame = (p: Project) => 1 / rate(p.fps).value;
export const sortedClips = (p: Project) => [...p.clips].sort((a, b) => a.start - b.start);
export const mainEnd = (p: Project) => p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);

const shiftKeys = (k: Key[] | undefined, d: number) => k?.map((x) => ({ ...x, t: x.t - d }));
export function rebase<T extends Placed>(it: T, d: number): T {
  if (!d) return it; const o: any = { ...it };
  if (it.keys) o.keys = Object.fromEntries(Object.entries(it.keys).map(([k, v]) => [k, shiftKeys(v, d)]));
  if (o.volumeKeys) o.volumeKeys = shiftKeys(o.volumeKeys, d);
  return o;
}

/** Moves everything that sits above or below the main track along with the clip it belongs to. */
export function follow(before: Project, after: Project, moved: Set<ItemKey> = new Set()): Project {
  const old = sortedClips(before), now = new Map(after.clips.map((c) => [c.id, c]));
  const at = (s: number, len: number, audio: boolean) => {
    const a = old.find((c) => s >= c.start - 1e-4 && s < clipEnd(c) - 1e-4);
    if (!a || (audio && len > clipLength(a) * 1.5)) return s; // music stays where it is
    const b = now.get(a.id);
    if (!b) { // its clip is gone: stay at the join
      const next = old.find((c) => c.start >= clipEnd(a) - 1e-4 && now.has(c.id));
      return next ? Math.min(s, now.get(next.id)!.start) : Math.min(s, Math.max(0, mainEnd(after)));
    }
    const n = a.out - a.in === b.out - b.in && a.in === b.in ? s - a.start + b.start : b.start + ((s - a.start) * speedOf(a) + (a.in - b.in)) / speedOf(b);
    return Math.max(b.start, Math.min(n, Math.max(b.start, clipEnd(b) - 0.04)));
  };
  let changed = false; const o: any = { ...after };
  for (const kind of ['overlay', 'audio', 'title', 'shape', 'caption'] as Kind[]) {
    const l = LIST[kind]; if (!o[l]?.length) continue;
    o[l] = o[l].map((x: any) => {
      if (moved.has(keyOf(kind, x))) return x;
      const s = at(x.start, endOf(x) - x.start, kind === 'audio'), d = s - x.start; if (Math.abs(d) < 1e-6) return x;
      changed = true; return 'end' in x ? { ...x, start: s, end: x.end + d } : { ...x, start: s };
    });
  }
  return changed ? lanes(o) : after;
}

// ---- lanes
const upper = ['overlay', 'title', 'shape'] as Kind[];
export const laneGroup = (k: Kind) => (upper.includes(k) ? upper : k === 'audio' ? (['audio'] as Kind[]) : []);
/** Gives every item a lane of its own where two would lie on top of each other. */
export function lanes(p: Project, movable?: Set<ItemKey>): Project {
  let o = p;
  for (const group of [upper, ['audio'] as Kind[]]) {
    const all = refs(p).filter((r) => group.includes(r.kind)), order = new Map(all.map((r, i) => [r.key, i]));
    const rank = (r: Ref) => (movable?.has(r.key) ? 2 : r.it.track == null ? 1 : 0);
    all.sort((a, b) => rank(a) - rank(b) || (a.it.track ?? 0) - (b.it.track ?? 0) || order.get(a.key)! - order.get(b.key)!);
    const used = new Map<number, [number, number][]>(), top = group === upper ? Math.max(0, ...all.filter((r) => r.kind === 'overlay' && r.it.track != null).map((r) => r.it.track)) : 0;
    for (const r of all) {
      const a = r.it.start, b = endOf(r.it); let t = r.it.track ?? (r.kind === 'title' || r.kind === 'shape' ? top + 1 : 1); t = Math.max(1, Math.round(t));
      while (used.get(t)?.some(([x, y]) => a < y - 1e-3 && b > x + 1e-3)) t++;
      if (!used.has(t)) used.set(t, []); used.get(t)!.push([a, b]);
      if (t !== r.it.track) o = patch(o, r.key, (x) => ({ ...x, track: t }));
    }
  }
  return o;
}

// ---- cutting
export function cutItem(kind: Kind, it: any, t: number): [any, any] {
  const id = uid(), d = t - it.start;
  if (!isMedia(kind)) return [{ ...it, end: t, animOut: undefined, fadeOut: 0 }, { ...rebase(it, d), id, start: t, animIn: undefined, fadeIn: 0 }];
  const c = it as Clip, sp = speedOf(c);
  const cut = c.in + d * sp;
  const right = { ...rebase(c, d), id, start: t, in: cut, fadeIn: 0, animIn: undefined, transition: undefined };
  return [{ ...c, out: cut, fadeOut: 0, animOut: undefined }, right];
}
const fixImage = (c: Clip, m: Map<string, Media>) => (m.get(c.mediaId)?.type === 'image' && c.in !== 0 ? { ...c, in: 0, out: c.out - c.in } : c);
export function split(p: Project, keys: ItemKey[], t: number, media: Map<string, Media>): { p: Project; right: ItemKey[] } {
  t = frameTime(p, t); const f = oneFrame(p) * 0.9, right: ItemKey[] = [];
  for (const k of keys) {
    const r = find(p, k); if (!r || t < r.it.start + f || t > endOf(r.it) - f) continue;
    const [a, b] = cutItem(r.kind, r.it, t), l = LIST[r.kind], b2 = isMedia(r.kind) ? fixImage(b, media) : b;
    p = { ...p, [l]: (p as any)[l].flatMap((x: any) => (x === r.it ? [a, b2] : [x])) }; right.push(keyOf(r.kind, b2));
  }
  return { p, right };
}
export const under = (p: Project, t: number) => refs(p).filter((r) => t > r.it.start + 1e-4 && t < endOf(r.it) - 1e-4);

export function remove(p: Project, keys: ItemKey[], ripple: boolean): Project {
  const set = new Set(keys); let o = drop(p, set);
  if (ripple && o.clips.length !== p.clips.length) {
    let d = 0; const at = new Map<string, number>();
    for (const c of sortedClips(p)) { if (set.has(keyOf('clip', c))) d += clipLength(c); else at.set(c.id, d); }
    o = { ...o, clips: o.clips.map((c) => (at.get(c.id) ? { ...c, start: Math.max(0, c.start - at.get(c.id)!) } : c)) };
    o = follow(p, o);
  }
  return o;
}
/** Removes a stretch of time from everything. */
export function removeRange(p: Project, a: number, b: number, media: Map<string, Media>, ripple = true): Project {
  if (b - a < 1e-3) return p;
  const o = split(split(p, refs(p).map((r) => r.key), a, media).p, [], b, media).p, q = split(o, refs(o).map((r) => r.key), b, media).p;
  const gone = new Set(refs(q).filter((r) => r.it.start >= a - 1e-3 && endOf(r.it) <= b + 1e-3).map((r) => r.key));
  const n: any = drop(q, gone); if (!ripple) return n;
  for (const k of KINDS) if (n[LIST[k]]) n[LIST[k]] = n[LIST[k]].map((x: any) => (x.start >= b - 1e-3 ? ('end' in x ? { ...x, start: x.start - (b - a), end: x.end - (b - a) } : { ...x, start: x.start - (b - a) }) : x));
  if (n.markers) n.markers = n.markers.filter((m: any) => m.time < a || m.time >= b).map((m: any) => (m.time >= b ? { ...m, time: m.time - (b - a) } : m));
  return n;
}

export function trim(p: Project, key: ItemKey, edge: 'start' | 'end', to: number, media: Map<string, Media>, mode: { ripple: boolean; roll?: boolean }): Project {
  const r = find(p, key); if (!r) return p; const f = oneFrame(p); to = Math.max(0, frameTime(p, to));
  if (!isMedia(r.kind)) return patch(p, key, (x) => (edge === 'start' ? { ...rebase(x, Math.min(to, x.end - f) - x.start), start: Math.min(to, x.end - f) } : { ...x, end: Math.max(to, x.start + f) }));
  const c = r.it as Clip, m = media.get(c.mediaId), sp = speedOf(c), image = m?.type === 'image', main = r.kind === 'clip';
  const list = sortedClips(p), i = main ? list.findIndex((x) => x.id === c.id) : -1, prev = main ? list[i - 1] : undefined, next = main ? list[i + 1] : undefined;
  if (mode.roll && main) {
    const a = edge === 'start' ? prev : c, b = edge === 'start' ? c : next;
    if (a && b && Math.abs(clipEnd(a) - b.start) < f) {
      const ma = media.get(a.mediaId), mb = media.get(b.mediaId), sa = speedOf(a), sb = speedOf(b);
      let t = clamp(to, a.start + f, clipEnd(b) - f);
      if (ma?.type !== 'image') t = Math.min(t, a.start + ((ma?.duration ?? 0) - a.in) / sa); if (mb?.type !== 'image') t = Math.max(t, b.start - b.in / sb);
      return { ...p, clips: p.clips.map((x) => (x.id === a.id ? { ...x, out: x.in + (t - x.start) * sa } : x.id === b.id ? headTo(x, t, mb?.type === 'image') : x)) };
    }
  }
  const ripple = mode.ripple && main;
  if (edge === 'end') {
    let len = Math.max(f, to - c.start); if (!image) len = Math.min(len, ((m?.duration ?? c.out) - c.in) / sp);
    if (main && !ripple && next) len = Math.min(len, next.start - c.start);
    const d = len - clipLength(c), o = patch(p, key, (x) => ({ ...x, out: Math.min(x.in + len * sp, image ? Infinity : m?.duration ?? Infinity) }));
    if (!ripple || !d) return o;
    return follow(p, { ...o, clips: o.clips.map((x) => (x.start > c.start && x.id !== c.id ? { ...x, start: Math.max(0, x.start + d) } : x)) });
  }
  let s = Math.min(to, clipEnd(c) - f); if (!image) s = Math.max(s, c.start - c.in / sp);
  if (main && !ripple && prev) s = Math.max(s, clipEnd(prev));
  if (!ripple) return patch(p, key, (x) => headTo(x, Math.max(0, s), image));
  const d = s - c.start;
  const o = patch(p, key, (x) => ({ ...headTo(x, s, image), start: c.start }));
  return follow(p, { ...o, clips: o.clips.map((x) => (x.start > c.start && x.id !== c.id ? { ...x, start: Math.max(0, x.start - d) } : x)) });
}
function headTo(c: Clip, s: number, image?: boolean): Clip {
  const d = s - c.start, n = rebase({ ...c, start: s }, d);
  return image ? { ...n, in: 0, out: Math.max(0.01, c.out - d) } : { ...n, in: Math.max(0, c.in + d * speedOf(c)) };
}
export const slip = (p: Project, key: ItemKey, d: number, media: Map<string, Media>) => patch(p, key, (c: Clip) => {
  const dur = media.get(c.mediaId)?.duration; if (!dur) return c; const x = clamp(d * speedOf(c), -c.in, dur - c.out); return { ...c, in: c.in + x, out: c.out + x };
});
export function setSpeed(p: Project, key: ItemKey, speed: number, ripple: boolean): Project {
  const r = find(p, key); if (!r || !isMedia(r.kind)) return p; const c = r.it as Clip, k = speedOf(c) / speed;
  const scaled = (q?: Key[]) => q?.map((x) => ({ ...x, t: x.t * k }));
  const n: Clip = { ...c, speed, volumeKeys: scaled(c.volumeKeys), keys: c.keys && Object.fromEntries(Object.entries(c.keys).map(([a, b]) => [a, scaled(b)])) };
  const d = clipLength(n) - clipLength(c); let o = patch(p, key, () => n);
  if (r.kind === 'clip') {
    const next = sortedClips(p).find((x) => x.start > c.start);
    const push = ripple ? d : next ? Math.max(0, clipEnd(n) - next.start) : 0;
    if (push) o = { ...o, clips: o.clips.map((x) => (x.id !== c.id && x.start > c.start ? { ...x, start: Math.max(0, x.start + push) } : x)) };
    if (ripple) o = follow(p, o);
  }
  return lanes(o, new Set([key]));
}

// ---- placing
/** The free place closest to `start` on a main track with gaps. */
export function freeSpot(clips: Clip[], start: number, len: number): number {
  const s = [...clips].sort((a, b) => a.start - b.start), ok = (t: number) => t >= -1e-6 && !s.some((c) => t < clipEnd(c) - 1e-4 && t + len > c.start + 1e-4);
  start = Math.max(0, start); if (ok(start)) return start;
  let best = s.length ? clipEnd(s[s.length - 1]) : 0;
  for (const t of [0, ...s.flatMap((c) => [clipEnd(c), c.start - len])]) if (ok(t) && Math.abs(t - start) < Math.abs(best - start)) best = t;
  return Math.max(0, best);
}
/** Puts clips into the main track. With `cut`, a clip under `t` is split; otherwise the nearest cut is used. */
export function insertMain(p: Project, clips: Clip[], t: number, o: { ripple: boolean; cut?: boolean; media: Map<string, Media>; base?: Project }): Project {
  const len = clips.reduce((n, c) => n + clipLength(c), 0); t = Math.max(0, t);
  if (!o.ripple) { let s = freeSpot(p.clips, t, len); return { ...p, clips: [...p.clips, ...clips.map((c) => { const n = { ...c, start: s }; s += clipLength(c); return n; })] }; }
  if (o.cut) p = split(p, p.clips.map((c) => keyOf('clip', c)), t, o.media).p;
  const s = sortedClips(p), i = s.findIndex((c) => t < c.start + clipLength(c) / 2), end = mainEnd(p);
  let at = i < 0 ? (t > end && !s.length ? 0 : end) : s[i].start;
  if (i > 0 && t < s[i].start && t >= clipEnd(s[i - 1])) at = clipEnd(s[i - 1]);
  const from = at; const n = clips.map((c) => { const x = { ...c, start: at }; at += clipLength(c); return x; });
  return { ...p, clips: [...p.clips.map((c) => (c.start >= from - 1e-4 ? { ...c, start: c.start + len } : c)), ...n] };
}

export interface MoveTo { start: number; lane: string; ripple: boolean; pointer: number; media: Map<string, Media> }
/** Moves the selection so that `key` starts at `to.start` in lane `to.lane` ("v0", "v2", "a1", …). */
export function move(p: Project, keys: ItemKey[], key: ItemKey, to: MoveTo): { p: Project; sel: ItemKey[] } {
  const lead = find(p, key)!, all = keys.map((k) => find(p, k)!).filter(Boolean); let start = Math.max(0, frameTime(p, to.start));
  const mains = all.filter((r) => r.kind === 'clip'), lane = to.lane === 'cc' ? 'v1' : to.lane, n = +lane.slice(1);
  if (lead.kind === 'clip' && lane === 'v0' && mains.length === all.length) {
    const cs = mains.map((r) => r.it as Clip).sort((a, b) => a.start - b.start);
    if (to.ripple) {
      const rest = remove(p, keys, true), base = { ...rest, overlays: p.overlays, audio: p.audio, titles: p.titles, shapes: p.shapes, captions: p.captions };
      return { p: follow(p, insertMain(base, cs, gapTime(p, base, cs, to.pointer), { ripple: true, media: to.media })), sel: keys };
    }
    const d = start - lead.it.start, others = p.clips.filter((c) => !cs.some((x) => x.id === c.id)), first = cs[0].start + d, span = clipEnd(cs[cs.length - 1]) - cs[0].start;
    const s = freeSpot(others, first, span), dd = s - cs[0].start;
    return { p: { ...p, clips: p.clips.map((c) => (cs.some((x) => x.id === c.id) ? { ...c, start: c.start + dd } : c)) }, sel: keys };
  }
  if (all.length === 1) {
    if (lead.kind === 'clip' && lane[0] === 'v') {
      const { transition: _t, background: _b, ...c } = lead.it as Clip, o = add(remove(p, keys, to.ripple), 'overlay', { ...c, start, track: Math.max(1, n) }), k = [keyOf('overlay', c)];
      return { p: lanes(o, new Set(k)), sel: k };
    }
    if (lead.kind === 'overlay' && lane === 'v0') {
      const { track: _t, ...c } = lead.it as Clip, base = drop(p, new Set(keys));
      const o = insertMain(base, [{ ...c, start }], to.ripple ? to.pointer : start, { ripple: to.ripple, media: to.media });
      return { p: to.ripple ? follow(base, o) : o, sel: [keyOf('clip', c)] };
    }
  }
  const moving = all.filter((r) => r.kind !== 'clip' || !to.ripple), min = Math.min(...moving.map((r) => r.it.start)); let d = start - lead.it.start; d = Math.max(d, -min);
  const same = lane[0] === (lead.kind === 'audio' ? 'a' : 'v'), dl = same && lead.kind !== 'caption' && lead.kind !== 'clip' ? Math.max(1, n) - (lead.it.track ?? 1) : 0;
  let o = p;
  for (const r of moving) o = patch(o, r.key, (x) => ({ ...x, start: x.start + d, ...('end' in x ? { end: x.end + d } : {}), ...(r.kind === 'clip' || r.kind === 'caption' ? {} : { track: Math.max(1, (x.track ?? 1) + (laneGroup(r.kind) === laneGroup(lead.kind) || laneGroup(r.kind)[0] === laneGroup(lead.kind)[0] ? dl : 0)) }) }));
  if (mains.length && !to.ripple) { // keep the main track free of overlaps
    const cs = sortedClips(o); for (let i = 1; i < cs.length; i++) if (cs[i].start < clipEnd(cs[i - 1]) - 1e-4) return { p, sel: keys };
  }
  return { p: lanes(o, new Set(moving.map((r) => r.key))), sel: keys };
}
/** The pointer's time after the dragged clips have been taken out of the track. */
function gapTime(p: Project, rest: Project, cs: Clip[], pointer: number) {
  const s = sortedClips(p).filter((c) => !cs.some((x) => x.id === c.id));
  const over = s.find((c) => pointer < clipEnd(c)); if (!over) return Infinity;
  const now = rest.clips.find((c) => c.id === over.id)!;
  return pointer < over.start ? now.start - 1e-3 + 1e-3 : now.start + (pointer - over.start);
}

// ---- properties and keyframes
export function setProp(it: any, prop: KeyProp, v: number, t: number): any {
  const k: Key[] | undefined = it.keys?.[prop]; if (!k?.length) return { ...it, [prop]: v };
  return { ...it, keys: { ...it.keys, [prop]: putKey(k, t, v) } };
}
export function putKey(k: Key[] | undefined, t: number, v: number): Key[] {
  const i = (k ?? []).findIndex((x) => Math.abs(x.t - t) < 0.012);
  return i >= 0 ? k!.map((x, j) => (j === i ? { ...x, v } : x)) : [...(k ?? []), { t, v, e: 'ease' as const }].sort((a, b) => a.t - b.t);
}
export function toggleKey(it: any, prop: KeyProp, t: number): any {
  const k: Key[] = it.keys?.[prop] ?? [], i = k.findIndex((x) => Math.abs(x.t - t) < 0.012);
  if (i < 0) return { ...it, keys: { ...it.keys, [prop]: putKey(k, t, propAt(it, prop, t)) } };
  const rest = k.filter((_, j) => j !== i), keys = { ...it.keys, [prop]: rest }; if (!rest.length) delete keys[prop];
  const o = { ...it, keys }; if (!rest.length) o[prop] = k[i].v; if (!Object.keys(keys).length) delete o.keys; return o;
}

// ---- new items
export function clipFrom(m: Media, p: Project, o: { in?: number; out?: number; image?: number } = {}): Clip {
  const f = rate(p.fps).value, a = o.in ?? 0; let b = m.type === 'image' ? o.image ?? 4 : o.out ?? m.duration ?? 1;
  if (m.type !== 'image') { const len = Math.floor((b - a) * f + 0.01) / f; if (len > 0) b = a + len; }
  return { id: uid(), mediaId: m.id, start: 0, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0 };
}
export function detach(p: Project, key: ItemKey): Project {
  const r = find(p, key); if (!r) return p; const c = r.it as Clip;
  const a: AudioItem = { id: uid(), mediaId: c.mediaId, start: c.start, in: c.in, out: c.out, volume: num(c.volume, 1), fadeIn: c.fadeIn, fadeOut: c.fadeOut, speed: c.speed, keepPitch: c.keepPitch, afx: c.afx, volumeKeys: c.volumeKeys, pan: c.pan };
  return lanes(add(patch(p, key, (x) => ({ ...x, muted: true })), 'audio', a), new Set([keyOf('audio', a)]));
}
export const clean = (p: Project): Project => JSON.parse(JSON.stringify(p));
