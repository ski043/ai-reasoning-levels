import type { AudioItem, Caption, Clip, Graphic, Keys, MediaInfo, Project, Title } from '../../shared/model.ts';
import { clamp, durOf, endOf, exactFps, projectDuration, speedOf, toFrame, valueAt } from '../../shared/model.ts';

// All edits of the timeline. Every function changes a draft of the project in place.

export type Kind = 'clip' | 'overlay' | 'audio' | 'title' | 'graphic' | 'caption';
export type Item = Clip | AudioItem | Title | Graphic | Caption;
export interface Found { kind: Kind; item: any }
let counter = 0;
export const uid = (p = 'i') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const LISTS: [Kind, (p: Project) => any[]][] = [['clip', (p) => p.clips], ['overlay', (p) => p.overlays ?? []], ['audio', (p) => p.audio], ['title', (p) => p.titles], ['graphic', (p) => p.graphics ?? []], ['caption', (p) => p.captions?.items ?? []]];
export function find(p: Project, id: string): Found | null { for (const [kind, l] of LISTS) { const item = l(p).find((x) => x.id === id); if (item) return { kind, item }; } return null; }
export function allItems(p: Project): Found[] { return LISTS.flatMap(([kind, l]) => l(p).map((item) => ({ kind, item }))); }
export const isMedia = (k: Kind) => k === 'clip' || k === 'overlay' || k === 'audio';
export const itemEnd = (f: Found) => (isMedia(f.kind) ? endOf(f.item) : f.item.end);
export const itemDur = (f: Found) => itemEnd(f) - f.item.start;
export const trackKey = (f: Found) => (f.kind === 'clip' ? 'v0' : f.kind === 'overlay' ? `v${f.item.track ?? 1}` : f.kind === 'audio' ? `a${f.item.track ?? 0}` : f.kind === 'caption' ? 'cap' : `t${f.item.track ?? 0}`);
export const locked = (p: Project, f: Found) => !!p.tracks?.[trackKey(f)]?.locked;

export const frameLen = (p: Project) => 1 / exactFps(p.fps);
/** Nearest frame. */
export const q = (p: Project, t: number) => Math.max(0, toFrame(t, exactFps(p.fps)) / exactFps(p.fps));
const round = (v: number) => Math.round(v * 1e6) / 1e6;
const byStart = (a: { start: number }, b: { start: number }) => a.start - b.start;

export function removeId(p: Project, id: string) {
  p.clips = p.clips.filter((x) => x.id !== id); p.audio = p.audio.filter((x) => x.id !== id); p.titles = p.titles.filter((x) => x.id !== id);
  if (p.overlays) p.overlays = p.overlays.filter((x) => x.id !== id); if (p.graphics) p.graphics = p.graphics.filter((x) => x.id !== id); if (p.captions) p.captions.items = p.captions.items.filter((x) => x.id !== id);
}

/** Puts everything into a state the server accepts: no overlaps, nothing out of range. */
export function tidy(p: Project, media: (id: string) => MediaInfo | undefined) {
  const fr = frameLen(p);
  for (const c of [...p.clips, ...(p.overlays ?? []), ...p.audio]) {
    const m = media(c.mediaId); if (m?.duration != null && c.out > m.duration) c.out = m.duration; if (c.in < 0) c.in = 0; if (c.out - c.in < 0.001) c.in = Math.max(0, c.out - fr * speedOf(c));
    c.start = Math.max(0, round(c.start)); c.in = round(c.in); c.out = round(c.out); c.volume = clamp(c.volume, 0, 2); const d = durOf(c); c.fadeIn = round(clamp(c.fadeIn, 0, d)); c.fadeOut = round(clamp(c.fadeOut, 0, d));
  }
  p.clips.sort(byStart); for (let i = 1; i < p.clips.length; i++) { const e = endOf(p.clips[i - 1]); if (p.clips[i].start < e - 0.0005) p.clips[i].start = round(e); }
  const done: Clip[] = []; // overlays that would overlap go to a free track above
  for (const c of p.overlays ?? []) { let t = Math.max(1, c.track ?? 1); while (done.some((d) => d.track === t && d.start < endOf(c) - 0.0005 && c.start < endOf(d) - 0.0005)) t++; if (c.track !== t) c.track = t; done.push(c); }
  for (const l of [p.titles, p.graphics ?? [], p.captions?.items ?? []]) for (const t of l) { t.start = Math.max(0, round(t.start)); t.end = round(Math.max(t.end, t.start + fr)); }
  p.captions?.items.sort(byStart);
}

/** Runs an edit of the main storyline and lets everything attached to it move along. */
export function withAttached(p: Project, on: boolean, edit: () => void) {
  if (!on) return edit();
  const old = p.clips.map((c) => ({ id: c.id, start: c.start, end: endOf(c), in: c.in, sp: speedOf(c) })).sort(byStart);
  const others: { it: any; anchor: (typeof old)[0] | undefined }[] = [...(p.overlays ?? []), ...p.audio, ...p.titles, ...(p.graphics ?? []), ...(p.captions?.items ?? [])].map((it) => ({ it, anchor: [...old].reverse().find((c) => c.start <= it.start + 1e-4) }));
  const marks = (p.markers ?? []).map((m) => ({ m, anchor: [...old].reverse().find((c) => c.start <= m.t + 1e-4) }));
  edit();
  const now = new Map(p.clips.map((c) => [c.id, c]));
  const move = (t: number, a: (typeof old)[0] | undefined): number => {
    if (!a) return t; const c = now.get(a.id); if (!c) return t;
    if (t >= a.end - 1e-4) return endOf(c) + (t - a.end);
    return clamp(c.start + (a.in + (t - a.start) * a.sp - c.in) / speedOf(c), c.start, endOf(c));
  };
  for (const { it, anchor } of others) { const s = q(p, move(it.start, anchor)), d = s - it.start; if (Math.abs(d) < 1e-6) continue; it.start = s; if ('end' in it) it.end += d; }
  for (const { m, anchor } of marks) m.t = q(p, move(m.t, anchor));
}

const splitKeys = (kf: Keys | undefined, at: number, item: any): [Keys | undefined, Keys | undefined] => {
  if (!kf) return [undefined, undefined]; const a: Keys = {}, b: Keys = {};
  for (const [k, ks] of Object.entries(kf)) { if (!ks.length) continue; const v = valueAt(item, k, at, ks[0].v); const l = ks.filter((x) => x.t < at - 1e-6).map((x) => ({ ...x })), r = ks.filter((x) => x.t > at + 1e-6).map((x) => ({ ...x, t: x.t - at })); a[k] = r.length ? [...l, { t: at, v }] : l.length ? [...l, { t: at, v }] : [{ t: 0, v }]; b[k] = [{ t: 0, v, e: l.at(-1)?.e }, ...r]; }
  return [a, b];
};
/** Cuts one item in two. Returns the id of the right half. */
export function splitItem(p: Project, id: string, time: number): string | null {
  const f = find(p, id); if (!f || locked(p, f)) return null; const t = q(p, time), it = f.item, fr = frameLen(p); if (t < it.start + fr * 0.5 || t > itemEnd(f) - fr * 0.5) return null;
  const right = JSON.parse(JSON.stringify(it)), nid = uid(f.kind[0]), local = t - it.start; right.id = nid; right.start = t; [it.kf, right.kf] = splitKeys(it.kf, local, it); if (!it.kf) { delete it.kf; delete right.kf; }
  if (isMedia(f.kind)) { const cut = local * speedOf(it); if (it.reverse) { right.out = it.out - cut; it.in = right.out; } else { it.out = it.in + cut; right.in = it.out; } it.fadeOut = 0; right.fadeIn = 0; delete right.transition; }
  else if (f.kind === 'caption') { const ws = it.text.split(/\s+/), k = clamp(Math.round((ws.length * local) / (it.end - it.start)), 1, Math.max(1, ws.length - 1)); right.text = ws.slice(k).join(' ') || it.text; it.text = ws.slice(0, k).join(' '); right.end = it.end; it.end = t; }
  else it.end = t;
  if (it.animOut) delete it.animOut; if (right.animIn) delete right.animIn;
  const l = LISTS.find(([k]) => k === f.kind)![1](p); l.splice(l.findIndex((x) => x.id === id) + 1, 0, right); return nid;
}

export function removeItems(p: Project, ids: string[], ripple: boolean, attached: boolean) {
  const fs = ids.map((i) => find(p, i)).filter((f): f is Found => !!f && !locked(p, f)), main = fs.filter((f) => f.kind === 'clip');
  for (const f of fs) if (f.kind !== 'clip') removeId(p, f.item.id);
  if (!main.length) return;
  withAttached(p, ripple && attached, () => { for (const f of main.sort((a, b) => b.item.start - a.item.start)) { const { start } = f.item, d = durOf(f.item); removeId(p, f.item.id); if (ripple) for (const c of p.clips) if (c.start >= start - 1e-4) c.start -= d; } });
}

/** Where a clip dropped at time t goes: the nearest cut. */
export function insertPoint(p: Project, t: number, without?: string[]): number {
  const cs = p.clips.filter((c) => !without?.includes(c.id)).sort(byStart); if (!cs.length) return 0;
  let best = 0, bd = Infinity; for (const x of [0, ...cs.flatMap((c) => [c.start, endOf(c)])]) { const d = Math.abs(x - t); if (d < bd - 1e-6) { bd = d; best = x; } }
  const last = endOf(cs.at(-1)!); if (t > last) best = last; // no accidental gaps after the end
  return best;
}
export function insertMain(p: Project, clips: Clip[], at: number, attached: boolean) {
  const total = clips.reduce((s, c) => s + durOf(c), 0);
  withAttached(p, attached, () => {
    const inside = p.clips.find((c) => c.start < at - 1e-3 && endOf(c) > at + 1e-3); if (inside) splitItem(p, inside.id, at);
    for (const c of p.clips) if (c.start >= at - 1e-3) c.start += total; let t = at; for (const c of clips) { c.start = t; t += durOf(c); p.clips.push(c); } p.clips.sort(byStart);
  });
}
/** Moves clips of the main storyline to another cut. */
export function reorderMain(p: Project, ids: string[], at: number, attached: boolean) {
  withAttached(p, attached, () => {
    const mv = p.clips.filter((c) => ids.includes(c.id)).sort(byStart), order = p.clips.filter((c) => !ids.includes(c.id)).sort(byStart); let shift = 0; // close the holes, then open one
    for (const c of p.clips.slice().sort(byStart)) { if (ids.includes(c.id)) shift += durOf(c); else c.start -= shift; }
    const total = mv.reduce((s, c) => s + durOf(c), 0); for (const c of order) if (c.start >= at - 1e-3) c.start += total; let t = at; for (const c of mv) { c.start = t; t += durOf(c); } p.clips.sort(byStart);
  });
}

/** Moves one edge by `d` seconds on the timeline. Returns how far it really went. */
export function trimEdge(p: Project, id: string, edge: 'l' | 'r', d: number, media: (id: string) => MediaInfo | undefined, ripple: boolean, attached: boolean): number {
  const f = find(p, id); if (!f || locked(p, f)) return 0; const it = f.item, fr = frameLen(p);
  if (!isMedia(f.kind)) {
    if (edge === 'l') { const s = clamp(q(p, it.start + d), 0, it.end - fr), k = s - it.start; if (it.kf) for (const ks of Object.values(it.kf as Keys)) for (const x of ks) x.t = Math.max(0, x.t - k); it.start = s; return k; }
    const e = Math.max(q(p, it.end + d), it.start + fr), k = e - it.end; it.end = e; return k;
  }
  const m = media(it.mediaId), still = m?.duration == null, max = m?.duration ?? Infinity, sp = speedOf(it), dur = durOf(it), l = (edge === 'l') !== !!it.reverse; // which end of the source moves
  let lo: number, hi: number; // limits for d
  if (edge === 'l') { hi = dur - fr; lo = still ? -Infinity : l ? -it.in / sp : -(max - it.out) / sp; } else { lo = fr - dur; hi = still ? Infinity : l ? it.in / sp : (max - it.out) / sp; }
  const main = f.kind === 'clip' && ripple, peers: Clip[] = f.kind === 'clip' ? p.clips : f.kind === 'overlay' ? (p.overlays ?? []).filter((c) => (c.track ?? 1) === (it.track ?? 1)) : [];
  if (!main) {
    if (edge === 'l') { const prev = Math.max(0, ...peers.filter((c) => c.id !== id && c.start < it.start).map(endOf)); lo = Math.max(lo, prev - it.start); }
    else { const nx = peers.filter((c) => c.id !== id && c.start >= endOf(it) - 1e-3).map((c) => c.start); if (nx.length) hi = Math.min(hi, Math.min(...nx) - endOf(it)); }
  }
  // stay on frames, except where the file itself ends between two of them
  d = clamp(edge === 'l' && main ? q(p, dur + 0) - q(p, dur - d) : edge === 'l' ? q(p, it.start + d) - it.start : q(p, endOf(it) + d) - endOf(it), lo, hi); if (Math.abs(d) < 1e-7) return 0;
  const go = () => {
    if (still) { it.in = 0; it.out = (edge === 'l' ? dur - d : dur + d) * sp; } else if (edge === 'l') { if (l) it.in += d * sp; else it.out -= d * sp; } else if (l) it.in -= d * sp; else it.out += d * sp;
    if (edge === 'l') { if (it.kf) for (const ks of Object.values(it.kf as Keys)) for (const x of ks) x.t = Math.max(0, x.t - d); if (!main) it.start += d; }
    if (main) { const from = edge === 'l' ? it.start + dur : it.start + dur, k = edge === 'l' ? -d : d; for (const c of p.clips) if (c.id !== id && c.start >= from - 1e-3) c.start += k; }
  };
  if (main) withAttached(p, attached, go); else go(); return d;
}

/** Moves the cut between two neighbours; everything else stays. */
export function rollCut(p: Project, leftId: string, rightId: string, d: number, media: (id: string) => MediaInfo | undefined) {
  const a = p.clips.find((c) => c.id === leftId), b = p.clips.find((c) => c.id === rightId); if (!a || !b) return; const fr = frameLen(p), ma = media(a.mediaId)?.duration ?? Infinity, sb = media(b.mediaId)?.duration == null;
  d = clamp(q(p, b.start + d) - b.start, Math.max(fr - durOf(a), sb ? -Infinity : -(b.reverse ? (media(b.mediaId)!.duration! - b.out) : b.in) / speedOf(b)), Math.min(durOf(b) - fr, a.reverse ? a.in / speedOf(a) : (ma - a.out) / speedOf(a)));
  if (a.reverse) a.in -= d * speedOf(a); else a.out += d * speedOf(a); if (sb) b.out -= d * speedOf(b); else if (b.reverse) b.out -= d * speedOf(b); else b.in += d * speedOf(b); b.start += d;
}
/** Shows another part of the source in the same place. */
export function slip(p: Project, id: string, d: number, media: (id: string) => MediaInfo | undefined) {
  const f = find(p, id); if (!f || !isMedia(f.kind)) return; const it = f.item, m = media(it.mediaId); if (m?.duration == null) return; const s = clamp(-d * speedOf(it) * (it.reverse ? -1 : 1), -it.in, m.duration - it.out); it.in += s; it.out += s;
}

export function setSpeed(p: Project, id: string, speed: number, ripple: boolean, attached: boolean) {
  const f = find(p, id); if (!f || !isMedia(f.kind)) return; const it = f.item, old = durOf(it), fr = frameLen(p); speed = clamp(speed, 0.05, 100);
  const go = () => {
    const src = it.out - it.in; it.speed = round(speed); let nd = src / speed; if (nd < fr) { nd = fr; it.speed = src / fr; } const k = nd / old; if (it.kf) for (const ks of Object.values(it.kf as Keys)) for (const x of ks) x.t *= k; if (it.speed === 1) delete it.speed;
    if (f.kind === 'clip') { const end = it.start + old; if (ripple || nd > old) for (const c of p.clips) if (c.id !== id && c.start >= end - 1e-3) c.start += nd - old; }
  };
  if (f.kind === 'clip') withAttached(p, attached && ripple, go); else go();
}

export function newClip(m: MediaInfo, start: number, o: Partial<Clip> = {}): Clip { return { id: uid('c'), mediaId: m.id, start, in: 0, out: m.duration ?? 4, volume: 1, fadeIn: 0, fadeOut: 0, ...o }; }

export function freeAudioTrack(p: Project, a: number, b: number, prefer = 0): number { for (let t = prefer; ; t++) if (!p.tracks?.[`a${t}`]?.locked && !p.audio.some((x) => (x.track ?? 0) === t && x.start < b - 1e-3 && endOf(x) > a + 1e-3)) return t; }
export function freeTextTrack(p: Project, a: number, b: number, prefer = 0): number { for (let t = prefer; ; t++) if (!p.tracks?.[`t${t}`]?.locked && ![...p.titles, ...(p.graphics ?? [])].some((x) => (x.track ?? 0) === t && x.start < b - 1e-3 && x.end > a + 1e-3)) return t; }
export function freeOverlayTrack(p: Project, a: number, b: number, prefer = 1): number { for (let t = prefer; ; t++) if (!p.tracks?.[`v${t}`]?.locked && !(p.overlays ?? []).some((x) => (x.track ?? 1) === t && x.start < b - 1e-3 && endOf(x) > a + 1e-3)) return t; }

/** Cuts silent parts out of a clip. `quiet` lists them in source seconds. */
export function cutRanges(p: Project, id: string, quiet: [number, number][], attached: boolean): number {
  let cur = id, n = 0;
  for (const [a, b] of quiet) {
    const c = p.clips.find((x) => x.id === cur) ?? p.audio.find((x) => x.id === cur); if (!c) break; const s = speedOf(c), ta = c.start + (Math.max(a, c.in) - c.in) / s, tb = c.start + (Math.min(b, c.out) - c.in) / s; if (tb - ta < 2 * frameLen(p)) continue;
    let mid: string | null = cur; if (ta > c.start + frameLen(p) * 0.5) mid = splitItem(p, cur, ta); if (!mid) continue; const right = splitItem(p, mid, tb), wasAudio = !!p.audio.find((x) => x.id === mid), gone = find(p, mid)!; const d = itemDur(gone);
    if (wasAudio) { removeId(p, mid); const r = right && p.audio.find((x) => x.id === right); if (r) r.start -= d; } else removeItems(p, [mid], true, attached); n++; if (!right) break; cur = right;
  }
  return n;
}

/** Copies for the clipboard with times counted from the first item. */
export function copyItems(p: Project, ids: string[]): { kind: Kind; item: any }[] { const fs = ids.map((i) => find(p, i)).filter((f): f is Found => !!f), t0 = Math.min(...fs.map((f) => f.item.start)); return JSON.parse(JSON.stringify(fs.sort((a, b) => a.item.start - b.item.start).map((f) => ({ kind: f.kind, item: { ...f.item, start: f.item.start - t0, ...('end' in f.item ? { end: f.item.end - t0 } : {}) } })))); }
export function pasteItems(p: Project, list: { kind: Kind; item: any }[], at: number, opts: { magnetic: boolean; attached: boolean }): string[] {
  const ids: string[] = [], t = q(p, at), main: Clip[] = [];
  for (const { kind, item: raw } of list) {
    const it = { ...JSON.parse(JSON.stringify(raw)), id: uid(kind[0]) }; ids.push(it.id); if (kind === 'clip') { main.push(it); continue; } it.start += t; if ('end' in it) it.end += t;
    if (kind === 'overlay') { it.track = freeOverlayTrack(p, it.start, endOf(it), it.track ?? 1); (p.overlays ??= []).push(it); } else if (kind === 'audio') { it.track = freeAudioTrack(p, it.start, endOf(it), it.track ?? 0); p.audio.push(it); }
    else if (kind === 'title') { it.track = freeTextTrack(p, it.start, it.end, it.track ?? 0); p.titles.push(it); } else if (kind === 'graphic') { it.track = freeTextTrack(p, it.start, it.end, it.track ?? 0); (p.graphics ??= []).push(it); } else if (p.captions) p.captions.items.push(it);
  }
  if (main.length) insertMain(p, main, opts.magnetic ? insertPoint(p, t) : t, opts.attached); return ids;
}

export function closeGaps(p: Project, attached: boolean) { withAttached(p, attached, () => { let t = 0; for (const c of p.clips.sort(byStart)) { c.start = t; t += durOf(c); } }); }

export function snapPoints(p: Project, skip: Set<string>, playhead: number): number[] { const s = new Set<number>([0, playhead]); for (const f of allItems(p)) if (!skip.has(f.item.id)) { s.add(f.item.start); s.add(itemEnd(f)); } for (const m of p.markers ?? []) s.add(m.t); return [...s]; }
export { projectDuration };
