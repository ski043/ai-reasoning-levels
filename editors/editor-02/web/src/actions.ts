// What buttons, menus and shortcuts do.
import type { Anim, Caption, Clip, Media, Project, Shape, Title } from '../../shared/types.ts';
import { clamp, clipEnd, clipLength, endOf, projectDuration, rate, speedOf } from '../../shared/timing.ts';
import * as ops from './ops.ts';
import { keyOf, uid, type ItemKey } from './ops.ts';
import { api } from './api.ts';
import { player } from './engine/player.ts';
import { addMedia, drag, edit, flush, get, oops, picked, select, set, setPref, toast, uploadFiles } from './store.ts';
import { needPeaks } from './peaks.ts';
import { SFX, sfxFile } from './sfx.ts';

export const laneOf = (r: { kind: any; it: any }) => (r.kind === 'clip' ? 'v0' : r.kind === 'caption' ? 'cc' : (r.kind === 'audio' ? 'a' : 'v') + (r.it.track ?? 1));
export const isLocked = (p: Project, r: { kind: any; it: any }) => !!p.lanes?.[laneOf(r)]?.locked;
const open = (keys: ItemKey[]) => keys.filter((k) => { const r = ops.find(get().project, k); return r && !isLocked(get().project, r); });
const now = () => player.time;

export function splitHere(t = now(), only?: ItemKey[]) {
  const { project: p, sel, media } = get(); let keys = only ?? sel.filter((k) => ops.under(p, t).some((r) => r.key === k));
  if (!keys.length) keys = ops.under(p, t).filter((r) => r.kind === 'clip').map((r) => r.key); if (!keys.length) keys = ops.under(p, t).filter((r) => r.kind !== 'caption').map((r) => r.key);
  const r = ops.split(p, open(keys), t, media); if (r.right.length) edit('Split', () => r.p, { sel: r.right });
}
export const splitAll = () => { const { project: p, media } = get(), r = ops.split(p, open(ops.under(p, now()).map((x) => x.key)), now(), media); if (r.right.length) edit('Split everything', () => r.p); };
export function del(ripple = get().magnet) { const keys = open(get().sel); if (keys.length) edit('Delete', (p) => ops.remove(p, keys, ripple), { sel: [] }); }
export function trimHere(edge: 'start' | 'end') {
  const { project: p, media, magnet } = get(), t = now(), hit = ops.under(p, t), r = hit.find((x) => get().sel.includes(x.key)) ?? hit.find((x) => x.kind === 'clip'); if (!r || isLocked(p, r)) return;
  edit('Trim to playhead', (q) => ops.trim(q, r.key, edge, t, media, { ripple: magnet })); if (edge === 'start' && magnet && r.kind === 'clip') player.seek(r.it.start);
}
let clip: { items: { kind: any; it: any }[] } = { items: [] };
export function copy() { const items = picked().map(({ kind, it }) => ({ kind, it })); if (!items.length) return; clip = { items }; try { localStorage.setItem('offcut:clipboard', JSON.stringify(clip)); } catch { /* blocked */ } toast(items.length > 1 ? `${items.length} items copied` : 'Copied'); }
export const cut = () => { copy(); del(); };
const board = () => { try { return (JSON.parse(localStorage.getItem('offcut:clipboard') ?? 'null') ?? clip) as typeof clip; } catch { return clip; } };
function put(items: { kind: any; it: any }[], at: number, label: string) {
  const { media, magnet } = get(), ok = items.filter((x) => !x.it.mediaId || media.has(x.it.mediaId)); if (!ok.length) return; const min = Math.min(...ok.map((x) => x.it.start));
  const mains = ok.filter((x) => x.kind === 'clip').sort((a, b) => a.it.start - b.it.start).map((x) => ({ ...x.it, id: uid() }) as Clip), rest = ok.filter((x) => x.kind !== 'clip').map(({ kind, it }) => { const d = at - min; return { kind, it: { ...it, id: uid(), start: it.start + d, ...('end' in it ? { end: it.end + d } : {}) } }; });
  const sel = [...mains.map((c) => keyOf('clip', c)), ...rest.map((r) => keyOf(r.kind, r.it))];
  edit(label, (p) => { if (mains.length) { const q = ops.insertMain(p, mains, at, { ripple: magnet, cut: magnet, media }); p = magnet ? ops.follow(p, q) : q; } for (const r of rest) p = ops.add(p, r.kind, r.it); return ops.lanes(p, new Set(rest.map((r) => keyOf(r.kind, r.it)))); }, { sel });
}
export const paste = () => put(board().items, now(), 'Paste');
export function duplicate() { const i = picked(); if (i.length) put(i, Math.max(...i.map((r) => endOf(r.it))), 'Duplicate'); }
const LOOK = ['color', 'look', 'lookAmount', 'fx', 'chroma', 'radius', 'borderWidth', 'borderColor', 'shadow', 'mask', 'blend', 'motion', 'motionAmount', 'animIn', 'animOut', 'fit', 'crop', 'x', 'y', 'scale', 'rotation', 'opacity', 'volume', 'pan', 'afx', 'background', 'backgroundColor', 'font', 'weight', 'italic', 'uppercase', 'align', 'letterSpacing', 'lineHeight', 'width', 'size', 'color2', 'bg', 'bgOpacity', 'bgPad', 'bgRadius', 'bgPerLine', 'strokeColor', 'strokeWidth', 'shadowColor', 'shadowBlur', 'shadowX', 'shadowY', 'shadowOpacity', 'fill', 'fillOpacity', 'stroke'];
export function pasteLook() {
  const src = board().items[0]; if (!src) return; const media = (k: string) => k === 'clip' || k === 'overlay';
  edit('Paste look', (p) => { for (const r of picked()) if (r.kind === src.kind || (media(r.kind) && media(src.kind))) p = ops.patch(p, r.key, (x) => { const o = { ...x }; for (const k of LOOK) if (k in src.it) o[k] = src.it[k]; else if (!['size', 'x', 'y', 'volume', 'color'].includes(k) || media(r.kind)) { if (k !== 'volume') delete o[k]; } return o; }); return p; });
}

// ---- adding
export type Where = 'end' | 'insert' | 'overlay' | { t: number; lane: string };
export function addToTimeline(ms: { m: Media; from?: number; to?: number }[], where: Where) {
  const { project: p0, magnet, media } = get(); let sel: ItemKey[] = [];
  const first = ms.find((x) => x.m.type === 'video') ?? ms[0]; const empty = !p0.clips.length && !p0.titles.length && !p0.audio.length && !p0.overlays?.length;
  edit(ms.length > 1 ? 'Add media' : `Add ${ms[0]?.m.name}`, (p) => {
    if (empty && first?.m.width && p.width === 1920 && p.height === 1080 && first.m.height! > first.m.width! * 1.2) p = { ...p, width: 1080, height: 1920 };
    const make = (x: (typeof ms)[0]) => ops.clipFrom(x.m, p, { in: x.from, out: x.to }); const vis = ms.filter((x) => x.m.type !== 'audio').map(make), snd = ms.filter((x) => x.m.type === 'audio').map(make);
    const at = typeof where === 'object' ? where.t : where === 'end' ? ops.mainEnd(p) : now(), lane = typeof where === 'object' ? where.lane : where === 'overlay' ? 'v1' : 'v0';
    const before = p;
    if (vis.length) {
      if (lane[0] === 'v' && lane !== 'v0') { let t = at; const o = vis.map((c) => { const n = { ...c, start: t, track: +lane.slice(1) || 1 }; t += clipLength(c); return n; }); p = ops.lanes(ops.add(p, 'overlay', ...o), new Set(o.map((c) => keyOf('overlay', c)))); sel = o.map((c) => keyOf('overlay', c)); }
      else if (lane[0] === 'a') { const o = ms.filter((x) => x.m.type === 'video' && x.m.hasAudio).map(make).map((c) => ({ ...c, start: at, track: +lane.slice(1) || 1 })); p = ops.lanes(ops.add(p, 'audio', ...o), new Set(o.map((c) => keyOf('audio', c)))); sel = o.map((c) => keyOf('audio', c)); }
      else { p = where === 'end' ? ops.insertMain(p, vis, at + 1e6, { ripple: magnet, media }) : ops.insertMain(p, vis, at, { ripple: magnet, cut: where === 'insert', media }); if (where === 'end' && !magnet) p = ops.insertMain(before, vis, ops.mainEnd(before), { ripple: false, media }); p = magnet ? ops.follow(before, p) : p; sel = vis.map((c) => keyOf('clip', c)); }
    }
    if (snd.length) { let t = typeof where === 'object' ? at : now(); if (t >= projectDuration(p) && typeof where !== 'object') t = 0; const o = snd.map((c) => { const n = { ...c, start: t, track: lane[0] === 'a' ? +lane.slice(1) || 1 : 1 }; t += clipLength(c); return n; }); p = ops.lanes(ops.add(p, 'audio', ...o), new Set(o.map((c) => keyOf('audio', c)))); sel.push(...o.map((c) => keyOf('audio', c))); }
    return p;
  });
  select(sel); const f = ops.find(get().project, sel[0] ?? ''); if (f && where !== 'overlay' && !player.playing) player.seek(f.it.start);
}
export const T0: Partial<Title> = { x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', font: 'Inter', weight: 700 };
export function addTitle(o: Partial<Title>[] , len = 3, t = now()) {
  const items = o.map((x) => ({ ...T0, text: 'Title', ...x, id: uid(), start: ops.frameTime(get().project, t + ((x as any).delay ?? 0)), end: ops.frameTime(get().project, t + len) }) as Title); items.forEach((x: any) => delete x.delay);
  const keys = items.map((x) => keyOf('title', x)); edit('Add title', (p) => ops.lanes(ops.add(p, 'title', ...items), new Set(keys)), { sel: keys });
}
export function addShape(o: Partial<Shape>, len = 3, t = now()) { const s = { type: 'rect', x: 0.5, y: 0.5, w: 0.3, h: 0.3, ...o, id: uid(), start: ops.frameTime(get().project, t), end: ops.frameTime(get().project, t + len) } as Shape; edit('Add element', (p) => ops.lanes(ops.add(p, 'shape', s), new Set([keyOf('shape', s)])), { sel: [keyOf('shape', s)] }); }
export function addMarker(t = now()) { const p = get().project, time = ops.frameTime(p, t), hit = p.markers?.find((m) => Math.abs(m.time - time) < 0.01); edit(hit ? 'Remove marker' : 'Add marker', (q) => ({ ...q, markers: hit ? q.markers!.filter((m) => m !== hit) : [...(q.markers ?? []), { id: uid(), time, text: '' }].sort((a, b) => a.time - b.time) })); }
export function chapters(p: Project): string {
  const m = [...(p.markers ?? [])].filter((x) => x.text).sort((a, b) => a.time - b.time); if (!m.length) return ''; const f = (s: number) => { s = Math.floor(s); const h = Math.floor(s / 3600), q = Math.floor(s / 60) % 60; return `${h ? h + ':' : ''}${h ? String(q).padStart(2, '0') : q}:${String(s % 60).padStart(2, '0')}`; };
  return [...(m[0].time >= 1 ? ['0:00 Intro'] : []), ...m.map((x) => `${f(x.time)} ${x.text}`)].join('\n');
}
export function setTransition(type: string, duration = 0.6, keys?: ItemKey[]) {
  const p = get().project, s = ops.sortedClips(p), touching = s.filter((c, i) => i && Math.abs(clipEnd(s[i - 1]) - c.start) < 0.02); let to = (keys ?? get().sel).map((k) => ops.find(p, k)).filter((r) => r?.kind === 'clip' && touching.includes(r.it)).map((r) => r!.it.id);
  if (!to.length && !keys) { const n = touching.reduce<Clip | null>((b, c) => (!b || Math.abs(c.start - now()) < Math.abs(b.start - now()) ? c : b), null); if (n) to = [n.id]; }
  if (!to.length) { toast('A transition needs two clips that touch each other.'); return; } edit(type === 'none' ? 'Remove transition' : 'Add transition', (q) => ({ ...q, clips: q.clips.map((c) => (to.includes(c.id) ? { ...c, transition: type === 'none' ? undefined : { type, duration: c.transition?.duration ?? duration } } : c)) }));
}
export const transitionsEverywhere = (type: string, duration = 0.6) => { const s = ops.sortedClips(get().project); setTransition(type, duration, s.slice(1).map((c) => keyOf('clip', c))); };

// ---- jumps
export function cuts(p: Project) { return [...new Set([0, projectDuration(p), ...ops.refs(p).filter((r) => r.kind !== 'caption').flatMap((r) => [r.it.start, endOf(r.it)]), ...(p.markers ?? []).map((m) => m.time)].map((t) => +ops.frameTime(p, t).toFixed(5)))].sort((a, b) => a - b); }
export function jump(dir: 1 | -1) { const l = cuts(get().project), e = 0.4 / get().project.fps, t = dir > 0 ? l.find((x) => x > now() + e) : l.findLast((x) => x < now() - e); if (t != null) player.seek(t); }
export const stepFrames = (n: number) => { if (player.playing) player.pause(); player.seek(player.time + n / rate(player.project.fps).value); };
export function mark(edge: 'from' | 'to') { const { range, project } = get(), t = now(), d = projectDuration(project), r = range ?? { from: 0, to: d }; const n = edge === 'from' ? { from: t, to: r.to > t ? r.to : d } : { from: r.from < t ? r.from : 0, to: t }; if (n.to > n.from) set({ range: n }); }
export function cutRange(ripple = true) { const r = get().range; if (!r) return; edit('Delete range', (p) => ops.removeRange(p, ops.frameTime(p, r.from), ops.frameTime(p, r.to), get().media, ripple), { sel: [] }); set({ range: null }); player.seek(r.from); }

// ---- media made by the server
export async function reverseClip(key: ItemKey) {
  const r = ops.find(get().project, key); if (!r) return; const c = r.it as Clip; toast('Reversing the clip…');
  try { const m = await api<Media>('POST', `media/${c.mediaId}/reverse`, { from: c.in, to: c.out }); await addMedia(m); const len = Math.min(m.duration!, c.out - c.in); edit('Reverse', (p) => ops.patch(p, key, (x) => ({ ...x, mediaId: m.id, in: 0, out: len }))); toast('Clip reversed'); } catch (e) { oops(e); }
}
export async function freezeHere(key: ItemKey, len = 2) {
  const r = ops.find(get().project, key); if (!r) return; const c = r.it as Clip, t = ops.frameTime(get().project, now()), m0 = get().media.get(c.mediaId); if (m0?.type !== 'video') return;
  try {
    const m = await api<Media>('POST', `media/${c.mediaId}/freeze`, { t: c.in + (t - c.start) * speedOf(c) }); await addMedia(m); const f: Clip = { ...ops.clean(c as any) as any, id: uid(), mediaId: m.id, in: 0, out: len, speed: undefined, start: t, volumeKeys: undefined, transition: undefined, fadeIn: 0, fadeOut: 0, animIn: undefined, animOut: undefined, keys: undefined };
    if (r.kind === 'clip') edit('Freeze frame', (p) => ops.follow(p, ops.insertMain(p, [f], t, { ripple: true, cut: true, media: get().media })), { sel: [keyOf('clip', f)] }); else edit('Freeze frame', (p) => ops.lanes(ops.add(p, 'overlay', f), new Set([keyOf('overlay', f)])), { sel: [keyOf('overlay', f)] });
  } catch (e) { oops(e); }
}
export async function saveFrame() {
  try { await flush(); const p = get().project, r = await fetch(`/api/projects/${p.id}/still?t=${now()}`); if (!r.ok) throw new Error('The picture could not be made.'); download(await r.blob(), `${p.name} ${now().toFixed(2)}s.png`); toast('Picture saved in full quality'); } catch (e) { oops(e); }
}
export function download(b: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); }

// ---- sound tools
export interface Silence { from: number; to: number }
/** Quiet parts of a clip, in timeline seconds. */
export async function silences(c: Clip, o: { level: number; min: number; pad: number }): Promise<Silence[]> {
  const pk = await needPeaks(c.mediaId), sp = speedOf(c), th = 255 * 10 ** (o.level / 20), r: Silence[] = []; let a = -1; const i0 = Math.floor(c.in * 100), i1 = Math.min(pk.length / 2, Math.ceil(c.out * 100));
  const end = (i: number) => { if (a < 0) return; let x = a / 100, y = i / 100; if (a > i0) x += o.pad; if (i < i1) y -= o.pad; if (y - x >= o.min) r.push({ from: c.start + (Math.max(x, c.in) - c.in) / sp, to: c.start + (Math.min(y, c.out) - c.in) / sp }); a = -1; };
  for (let i = i0; i < i1; i++) { if (pk[i * 2 + 1] < th) { if (a < 0) a = i; } else end(i); } end(i1); return r;
}
export function removeSilences(l: Silence[]) { const { media } = get(); edit(`Remove ${l.length} pauses`, (p) => { for (const s of [...l].sort((a, b) => b.from - a.from)) { const a = ops.frameTime(p, s.from), b = ops.frameTime(p, s.to); p = cutMain(p, a, b, media); } return p; }, { sel: [] }); }
/** Takes a stretch out of the main track; music underneath keeps playing. */
function cutMain(p: Project, a: number, b: number, media: Map<string, Media>): Project { if (b - a < 0.01) return p; const ks = (q: Project) => q.clips.map((c) => keyOf('clip', c)); let q = ops.split(p, ks(p), a, media).p; q = ops.split(q, ks(q), b, media).p; const gone = q.clips.filter((c) => c.start >= a - 1e-3 && clipEnd(c) <= b + 1e-3).map((c) => keyOf('clip', c)); return ops.remove(q, gone, true); }

export async function normalize() {
  const rs = picked().filter((r) => ops.isMedia(r.kind) && get().media.get(r.it.mediaId)?.hasAudio); if (!rs.length) return;
  const gains = new Map<string, number>(); for (const r of rs) { const pk = await needPeaks(r.it.mediaId), v: number[] = []; let peak = 1; for (let i = Math.floor(r.it.in * 100); i < r.it.out * 100 && i * 2 < pk.length; i++) { peak = Math.max(peak, pk[i * 2]); if (pk[i * 2 + 1] > 3) v.push(pk[i * 2 + 1]); } v.sort((a, b) => a - b); const loud = v[Math.floor(v.length * 0.8)] || 40; gains.set(r.key, clamp(Math.min((255 * 0.17) / loud, (255 * 0.95) / peak), 0.05, 2)); }
  edit('Even out loudness', (p) => { for (const [k, g] of gains) p = ops.patch(p, k, (x) => ({ ...x, volume: Math.round(g * 100) / 100 })); return p; });
}
/** Lowers the selected music wherever somebody speaks. */
export async function duck(depth = 0.25) {
  const p = get().project, music = picked().filter((r) => r.kind === 'audio'); if (!music.length) { toast('Select the music first.'); return; }
  const voices = [...p.clips, ...(p.overlays ?? []), ...p.audio].filter((c) => !music.some((m) => m.it === c) && !c.muted && c.volume > 0 && get().media.get(c.mediaId)?.hasAudio), talk: [number, number][] = [];
  for (const v of voices) { const pk = await needPeaks(v.mediaId), sp = speedOf(v); let a = -1, quiet = 0; for (let i = Math.floor(v.in * 100); i <= v.out * 100; i++) { const on = (pk[i * 2 + 1] ?? 0) * v.volume > 9 && i < v.out * 100; if (on) { if (a < 0) a = i; quiet = 0; } else if (a >= 0 && (++quiet > 50 || i >= v.out * 100 - 1)) { talk.push([v.start + (a / 100 - v.in) / sp, v.start + ((i - quiet) / 100 - v.in) / sp]); a = -1; } } }
  talk.sort((a, b) => a[0] - b[0]); const m: [number, number][] = []; for (const t of talk) { const l = m[m.length - 1]; if (l && t[0] - l[1] < 0.9) l[1] = Math.max(l[1], t[1]); else if (t[1] - t[0] > 0.12) m.push([...t]); }
  if (!m.length) { toast('There is no speech or other sound to make room for.'); return; }
  edit('Duck music', (q) => { for (const r of music) q = ops.patch(q, r.key, (c: Clip) => { const len = clipLength(c), k = [] as NonNullable<Clip['volumeKeys']>; for (const [a, b] of m) { const x = a - c.start, y = b - c.start; if (y < 0 || x > len) continue; k.push({ t: x - 0.25, v: 1, e: 'ease' }, { t: x, v: depth, e: 'linear' }, { t: y + 0.1, v: depth, e: 'ease' }, { t: y + 0.6, v: 1, e: 'linear' }); } return { ...c, volumeKeys: k.length ? k : undefined }; }); return q; }); toast(`Music lowered in ${m.length} ${m.length > 1 ? 'places' : 'place'}`);
}
export async function beats() {
  const r = picked().find((x) => ops.isMedia(x.kind)); if (!r) return; const c = r.it as Clip, pk = await needPeaks(c.mediaId), sp = speedOf(c), e: number[] = []; for (let i = 1; i < pk.length / 2; i++) e.push(Math.max(0, pk[i * 2 + 1] - pk[i * 2 - 1])); const t: number[] = []; let last = -100;
  for (let i = 2; i < e.length - 2; i++) { let s = 0, n = 0; for (let j = Math.max(0, i - 40); j < Math.min(e.length, i + 40); j++) { s += e[j]; n++; } const avg = s / n; if (e[i] > avg * 3 + 4 && e[i] >= e[i - 1] && e[i] >= e[i + 1] && i - last > 22) { t.push(i / 100); last = i; } }
  const ms = t.filter((x) => x >= c.in && x <= c.out).map((x) => ({ id: uid(), time: ops.frameTime(get().project, c.start + (x - c.in) / sp), text: '', color: '#6fb7a4' })); if (!ms.length) { toast('No clear beats were found.'); return; }
  edit('Mark beats', (p) => ({ ...p, markers: [...(p.markers ?? []).filter((m) => m.color !== '#6fb7a4' || m.text), ...ms].sort((a, b) => a.time - b.time) })); toast(`${ms.length} beats marked. Clips snap to them.`);
}
const made = new Map<string, string>();
export function addSfx(name: string, where?: Where) {
  const s = SFX.find((x) => x.name === name)!, file = `${name}.wav`, id = made.get(name) ?? [...get().media.values()].find((m) => m.name === file && m.type === 'audio' && Math.abs(m.duration! - s.len) < 0.05)?.id, m = id && get().media.get(id);
  if (m) return addToTimeline([{ m }], where ?? 'insert'); const t = now(); uploadFiles([{ file: sfxFile(s), name: file }], (x) => { made.set(name, x.id); addToTimeline([{ m: x }], where ?? { t, lane: 'a1' }); });
}

// ---- captions
const stamp = (s: string) => { const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d+)/.exec(s); return m ? +(m[1] ?? 0) * 3600 + +m[2] * 60 + +m[3] + +('0.' + m[4]) : NaN; };
export function parseSubs(text: string): Caption[] {
  return text.replace(/\r/g, '').split(/\n\s*\n/).flatMap((b) => { const l = b.split('\n'), i = l.findIndex((x) => x.includes('-->')); if (i < 0) return []; const [a, z] = l[i].split('-->'), start = stamp(a), end = stamp(z), t = l.slice(i + 1).join('\n').replace(/<[^>]+>|\{\\[^}]+\}/g, '').trim(); return t && end > start ? [{ id: uid(), start, end, text: t }] : []; });
}
export function subs(c: Caption[]): string { const f = (t: number) => { const ms = Math.round(t * 1000), p = (n: number, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; }; return [...c].sort((a, b) => a.start - b.start).map((x, i) => `${i + 1}\n${f(x.start)} --> ${f(x.end)}\n${x.text}\n`).join('\n'); }
/** Spreads a transcript over the parts of the main track where somebody speaks. */
export async function captionsFromText(text: string, perLine: number) {
  const p = get().project, words = text.trim().split(/\s+/).filter(Boolean); if (!words.length) return; const talk: [number, number][] = [];
  for (const c of ops.sortedClips(p)) { if (!get().media.get(c.mediaId)?.hasAudio || c.muted) continue; const q = await silences(c, { level: -38, min: 0.25, pad: 0.04 }); let t = c.start; for (const s of q) { if (s.from - t > 0.08) talk.push([t, s.from]); t = s.to; } if (clipEnd(c) - t > 0.08) talk.push([t, clipEnd(c)]); }
  if (!talk.length) for (const c of p.audio) { let t = c.start; for (const s of await silences(c, { level: -38, min: 0.25, pad: 0.04 })) { if (s.from - t > 0.08) talk.push([t, s.from]); t = s.to; } if (clipEnd(c) - t > 0.08) talk.push([t, clipEnd(c)]); }
  if (!talk.length) talk.push([0, Math.max(words.length / 2.6, projectDuration(p))]);
  const total = talk.reduce((n, t) => n + t[1] - t[0], 0), weight = words.map((w) => w.length + 1.5 + (/[.!?]$/.test(w) ? 3 : /[,;:]$/.test(w) ? 1.5 : 0)), sum = weight.reduce((a, b) => a + b, 0);
  const at = (x: number, end = false) => { let d = (x / sum) * total; for (const [a, b] of talk) { if (d < b - a - 1e-9 || (end && d <= b - a + 1e-9)) return a + d; d -= b - a; } return talk[talk.length - 1][1]; };
  const out: Caption[] = []; let line: string[] = [], w0 = 0, acc = 0; const close = () => { if (line.length) out.push({ id: uid(), start: at(w0), end: at(acc, true), text: line.join(' ') }); line = []; w0 = acc; };
  words.forEach((w, i) => { if (line.length && (line.join(' ') + ' ' + w).length > perLine) close(); line.push(w); acc += weight[i]; if (/[.!?]$/.test(w)) close(); }); close();
  for (let i = 0; i < out.length; i++) { out[i].start = ops.frameTime(p, out[i].start); out[i].end = Math.max(out[i].start + 2 / p.fps, ops.frameTime(p, out[i].end)); if (i && out[i].start < out[i - 1].end) out[i - 1].end = Math.max(out[i - 1].start + 1 / p.fps, out[i].start); }
  edit('Create captions', (q) => ({ ...q, captions: out }));
}
export const setAnim = (key: ItemKey, side: 'animIn' | 'animOut', a: Anim) => edit('Animation', (p) => ops.patch(p, key, (x) => ({ ...x, [side]: a.type === 'none' ? undefined : a })), { group: side + key });
export const toggle = (k: 'snap' | 'magnet') => { set({ [k]: !get()[k] } as any); setPref(k, get()[k]); };
export { drag };
