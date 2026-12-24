import type { AudioItem, Clip, Graphic, MediaInfo, Project, Title } from '../../shared/model.ts';
import { DEFAULT_CAPTION_STYLE, durOf, endOf, speedOf } from '../../shared/model.ts';
import * as O from './ops.ts';
import { api } from './api.ts';
import { addToBin, edit, fail, get, local, mediaOf, player, select, set, setUi, toast, upload } from './store.ts';

// What buttons, menus and shortcuts do.

const ui = () => get().ui;
export const selected = () => { const { project: p, selection } = get(); return p ? selection.map((i) => O.find(p, i)).filter((f): f is O.Found => !!f) : []; };

const FORMATS: [number, number][] = [[16, 9], [9, 16], [1, 1], [4, 5], [4, 3], [3, 4], [21, 9]];
/** A new project takes on the shape and speed of its first video. */
function fitFormat(p: Project, m: MediaInfo) {
  if (!p.autoFormat || p.clips.length || p.overlays?.length || m.type === 'audio' || !m.width || !m.height) return; p.autoFormat = false; if (m.type === 'image') return;
  const r = m.width / m.height, f = FORMATS.find(([a, b]) => Math.abs(a / b / r - 1) < 0.04), side = Math.min(m.width, m.height) >= 2000 ? 2160 : 1080, ev = (v: number) => Math.round(v / 2) * 2;
  if (f) { const [a, b] = f, k = side / Math.min(a, b); p.width = ev(a * k); p.height = ev(b * k); } else { const k = side / Math.min(m.width, m.height); p.width = Math.min(8192, ev(m.width * k)); p.height = Math.min(8192, ev(m.height * k)); }
  const rates = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60], fps = m.fps ?? 30; p.fps = fps > 60.5 ? 60 : rates.reduce((x, y) => (Math.abs(y - fps) < Math.abs(x - fps) - 1e-6 ? y : x)); if (Math.abs(p.fps - fps) > 1.5 && fps < 60.5) p.fps = 30;
}

export type Place = { where: 'main' | 'overlay' | 'audio' | 'end'; t: number; track?: number; free?: boolean };
/** Puts media on the timeline. `parts` limits it to a part of the source. */
export function addMedia(ms: MediaInfo[], place: Place, part?: { in: number; out: number }) {
  if (!ms.length) return; addToBin(ms.map((m) => m.id)); const ids: string[] = [], before = get().project!;
  edit(ms.length > 1 ? 'Add media' : `Add ${ms[0].type}`, (p) => {
    let t = place.t; const main: Clip[] = [];
    for (const m of ms) {
      const span = part && m.duration != null ? part : {};
      if (m.type === 'audio' || (place.where === 'audio' && m.hasAudio)) { const a: AudioItem = O.newClip(m, O.q(p, place.where === 'end' ? player.time : t), span); a.track = O.freeAudioTrack(p, a.start, endOf(a), place.track ?? 0); p.audio.push(a); ids.push(a.id); if (place.where === 'audio') t = endOf(a); continue; }
      if (place.where === 'audio') continue; fitFormat(p, m); const c = O.newClip(m, t, span); ids.push(c.id);
      if (place.where === 'overlay') { c.start = O.q(p, t); c.track = O.freeOverlayTrack(p, c.start, endOf(c), place.track ?? 1); c.scale = 0.5; (p.overlays ??= []).push(c); t = endOf(c); } else main.push(c);
    }
    if (main.length) { const end = Math.max(0, ...p.clips.map(endOf)); O.insertMain(p, main, place.where === 'end' ? end : place.free && ui().magnetic === false ? O.q(p, t) : O.insertPoint(p, t), ui().attached && place.where !== 'end'); }
  }, '', ids);
  const now = get().project!; if (before.autoFormat && !now.autoFormat && (now.width !== before.width || now.height !== before.height || now.fps !== before.fps)) toast(`The project is now ${now.width} × ${now.height} at ${now.fps} fps, like your first clip.`);
}

export async function importFiles(files: Iterable<File>, place?: Place) {
  const l = [...files].filter((f) => f.size > 0 || f.type); if (!l.length) return; const got = await Promise.all(l.map((f) => upload(f, f.name))); const ok = got.filter((m): m is MediaInfo => !!m);
  if (place) addMedia(ok, place); return ok;
}
export function chooseFiles(place?: Place) { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = 'video/*,audio/*,image/*,.mkv,.mov,.heic,.m4a,.flac,.ts,.mts'; i.onchange = () => void importFiles(i.files ?? [], place); i.click(); }

export function splitAtPlayhead(all = false) {
  const p = get().project!, t = player.time, inside = (f: O.Found) => f.item.start < t - 1e-3 && O.itemEnd(f) > t + 1e-3; let fs = all ? O.allItems(p).filter(inside) : selected().filter(inside); if (!fs.length) fs = O.allItems(p).filter((f) => f.kind === 'clip' && inside(f)); if (!fs.length && !all) fs = O.allItems(p).filter((f) => f.kind !== 'caption' && inside(f)).slice(0, 1);
  if (!fs.length) return; const ids: string[] = []; edit('Split', (d) => { for (const f of fs) { const r = O.splitItem(d, f.item.id, t); if (r) ids.push(r); } }); if (ids.length) select(ids);
}
export function remove(lift = false) { const { selection, transition } = get(); if (transition) { edit('Remove transition', (p) => { const c = p.clips.find((x) => x.id === transition); if (c) delete c.transition; }); set({ transition: null }); return; } if (!selection.length) return; edit('Delete', (p) => O.removeItems(p, selection, ui().magnetic && !lift, ui().attached)); }
export function trimToPlayhead(edge: 'l' | 'r') { const p = get().project!, t = player.time, sel = selected().find((f) => f.item.start < t - 1e-3 && O.itemEnd(f) > t + 1e-3), f = sel ?? O.allItems(p).find((x) => x.kind === 'clip' && x.item.start < t - 1e-3 && O.itemEnd(x) > t + 1e-3); if (!f) return; const s = f.item.start; edit(edge === 'l' ? 'Trim start' : 'Trim end', (d) => { O.trimEdge(d, f.item.id, edge, edge === 'l' ? t - s : t - O.itemEnd(f), mediaOf, ui().magnetic, ui().attached); }); if (edge === 'l' && f.kind === 'clip' && ui().magnetic) player.seek(s); }

export function copy() { const { project: p, selection } = get(); if (!p || !selection.length) return false; local.set('offcut:clip', O.copyItems(p, selection)); return true; }
export function cut() { if (copy()) remove(); }
export function paste() { const l = local.get<any[]>('offcut:clip'); if (!l?.length) return; const ok = l.filter((x) => !x.item.mediaId || mediaOf(x.item.mediaId)); if (!ok.length) return toast('The copied media is not available any more.', 'error'); let ids: string[] = []; addToBin(ok.map((x) => x.item.mediaId).filter(Boolean)); edit('Paste', (p) => { ids = O.pasteItems(p, ok, player.time, { magnetic: ui().magnetic, attached: ui().attached }); }); select(ids); }
export function duplicate() { const { project: p, selection } = get(); if (!p || !selection.length) return; const l = O.copyItems(p, selection), end = Math.max(...selected().map(O.itemEnd)); let ids: string[] = []; edit('Duplicate', (d) => { ids = O.pasteItems(d, l, end, { magnetic: false, attached: ui().attached }); }); select(ids); }
const LOOK_FIELDS = ['fit', 'x', 'y', 'scale', 'rotation', 'opacity', 'flipX', 'flipY', 'crop', 'mask', 'radius', 'border', 'shadow', 'blend', 'color', 'look', 'fx', 'key', 'animIn', 'animOut', 'audioFx', 'kf', 'volume', 'fadeIn', 'fadeOut', 'font', 'weight', 'italic', 'align', 'upper', 'spacing', 'leading', 'width', 'color2', 'stroke', 'bg', 'size', 'duck'];
export function pasteAttributes() { const src = local.get<any[]>('offcut:clip')?.[0]?.item; if (!src) return; edit('Paste attributes', (p) => { for (const f of get().selection.map((i) => O.find(p, i))) if (f) for (const k of LOOK_FIELDS) { if (k === 'color' && typeof src.color !== typeof (f.item.color ?? src.color)) continue; if (['shadow', 'stroke'].includes(k) && (O.isMedia(f.kind) !== !!src.mediaId)) continue; if (src[k] !== undefined) f.item[k] = JSON.parse(JSON.stringify(src[k])); else if (!['volume', 'fadeIn', 'fadeOut', 'size'].includes(k)) delete f.item[k]; } }); }
export function selectAll() { select(O.allItems(get().project!).map((f) => f.item.id)); }

export function toggleTransition(type?: string) {
  const p = get().project!, sel = selected().filter((f) => f.kind === 'clip'), cs = [...p.clips].sort((a, b) => a.start - b.start); const joins = cs.filter((c, i) => i > 0 && Math.abs(endOf(cs[i - 1]) - c.start) < 0.01);
  let at = joins.filter((c) => sel.some((f) => f.item.id === c.id)); if (get().transition) at = joins.filter((c) => c.id === get().transition); if (!at.length) at = joins.length ? [joins.reduce((a, b) => (Math.abs(b.start - player.time) < Math.abs(a.start - player.time) ? b : a))] : [];
  if (!at.length) return toast('Transitions need two clips next to each other.'); edit('Transition', (d) => { for (const c of at) { const x = d.clips.find((y) => y.id === c.id)!; x.transition = { type: type ?? 'dissolve', duration: x.transition?.duration ?? 0.6 }; } }); set({ transition: at[0].id }); return at[0];
}

export function detachAudio() { const fs = selected().filter((f) => (f.kind === 'clip' || f.kind === 'overlay') && mediaOf(f.item.mediaId)?.hasAudio && !f.item.muted); if (!fs.length) return; const ids: string[] = []; edit('Detach audio', (p) => { for (const f of fs) { const c = O.find(p, f.item.id)!.item as Clip, a: AudioItem = { id: O.uid('a'), mediaId: c.mediaId, start: c.start, in: c.in, out: c.out, volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut, ...(c.speed ? { speed: c.speed } : {}), ...(c.reverse ? { reverse: true } : {}), ...(c.keepPitch === false ? { keepPitch: false } : {}), ...(c.audioFx ? { audioFx: { ...c.audioFx } } : {}) }; if (c.kf?.volume) { a.kf = { volume: c.kf.volume.map((k) => ({ ...k })) }; } a.track = O.freeAudioTrack(p, a.start, endOf(a)); c.muted = true; p.audio.push(a); ids.push(a.id); } }); select(ids); }

export async function freezeFrame(seconds = 2) {
  const p = get().project!, t = player.time, f = [...selected(), ...O.allItems(p)].find((x) => (x.kind === 'clip' || x.kind === 'overlay') && x.item.start <= t + 1e-3 && O.itemEnd(x) > t + 1e-3 && mediaOf(x.item.mediaId)?.type === 'video'); if (!f) return toast('Move the playhead onto a video first.');
  const c = f.item as Clip, local = t - c.start, src = c.reverse ? c.out - local * speedOf(c) : c.in + local * speedOf(c);
  try { const m = await api.still(c.mediaId, src); set({ media: { ...get().media, [m.id]: m }, order: get().order.includes(m.id) ? get().order : [...get().order, m.id] }); addToBin([m.id]);
    let id = ''; edit('Freeze frame', (d) => { const { transition: _t, animIn: _a, animOut: _b, kf: _k, audioFx: _x, reverse: _r, speed: _s, ...look } = JSON.parse(JSON.stringify(O.find(d, c.id)?.item ?? c)); const n: Clip = { ...look, id: O.uid('c'), mediaId: m.id, start: t, in: 0, out: seconds, fadeIn: 0, fadeOut: 0 }; id = n.id; if (f.kind === 'clip') O.insertMain(d, [n], O.q(d, t), ui().attached); else { n.start = O.q(d, t); n.track = O.freeOverlayTrack(d, n.start, endOf(n), (c.track ?? 1) + 1); d.overlays!.push(n); } }); select([id]); } catch (e) { fail(e); }
}

const peakCache = new Map<string, Promise<Uint8Array>>();
export function peaks(id: string): Promise<Uint8Array> { let p = peakCache.get(id); if (!p) { p = fetch(`/api/media/${id}/peaks`).then((r) => { if (!r.ok) throw new Error('The sound of this file is not ready yet.'); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)); p.catch(() => peakCache.delete(id)); peakCache.set(id, p); } return p; }

/** Quiet stretches of a file in seconds, found in its loudness curve. */
export async function silences(m: MediaInfo, level: number, min: number, pad: number, from = 0, to = m.duration ?? 0): Promise<[number, number][]> {
  const d = await peaks(m.id), out: [number, number][] = [], thr = Math.sqrt(10 ** (level / 20)) * 255; let a = -1; const i0 = Math.floor(from * 100), i1 = Math.min(d.length / 2, Math.ceil(to * 100));
  const near = (i: number) => { let s = 0, n = 0; for (let k = -2; k <= 2; k++) { const v = d[(i + k) * 2 + 1]; if (v !== undefined) { s += v; n++; } } return s / n; };
  const close = (e: number) => { if (a >= 0) { const s = a === i0 ? from : a / 100 + pad, x = e >= i1 ? to : e / 100 - pad; if (x - s >= min) out.push([s, x]); } a = -1; };
  for (let i = i0; i < i1; i++) { if (near(i) < thr) { if (a < 0) a = i; } else close(i); } close(i1); return out;
}
export async function removeSilence(level = -38, min = 0.45, pad = 0.08) {
  const fs = selected().filter((f) => (f.kind === 'clip' || f.kind === 'audio') && mediaOf(f.item.mediaId)?.hasAudio); if (!fs.length) return toast('Select a clip with speech first.');
  try { const plans = await Promise.all(fs.map(async (f) => ({ id: f.item.id, r: await silences(mediaOf(f.item.mediaId)!, level, min, pad, f.item.in, f.item.out) }))); let n = 0, before = O.projectDuration(get().project!); edit('Remove silences', (p) => { for (const x of plans) { const it = O.find(p, x.id)?.item; if (it?.reverse) continue; n += O.cutRanges(p, x.id, x.r, ui().attached); } }); const saved = before - O.projectDuration(get().project!); toast(n ? `${n} silent ${n === 1 ? 'part' : 'parts'} removed, ${saved.toFixed(1)} seconds shorter.` : 'No silent parts were found. Try a higher level.', n ? 'good' : 'info'); } catch (e) { fail(e); }
}
export function matchLoudness(target = -14) { const fs = selected().filter((f) => O.isMedia(f.kind)); let n = 0; edit('Match loudness', (p) => { for (const f of fs) { const m = mediaOf(f.item.mediaId), it = O.find(p, f.item.id)!.item; if (m?.loudness == null) continue; it.volume = Math.min(2, Math.max(0, 10 ** ((target - m.loudness) / 20))); if (it.kf) delete it.kf.volume; n++; } }); if (n) toast(`Set to about ${target} LUFS.`, 'good'); }

/** Moves the playhead past the opening animation, so that something new can be seen at once. */
function reveal(ids: string[]) { if (player.playing) return; const t = Math.max(0, ...ids.map((i) => { const it = O.find(get().project!, i)?.item; return it?.animIn ? it.start + Math.min(it.animIn.duration, (it.end - it.start) / 2) : 0; })); if (t > player.time) player.seek(t + 0.02); }
export function addTitle(o: Partial<Title> = {}, at = player.time) { let id = ''; edit('Add title', (p) => { const s = O.q(p, at), t: Title = { id: O.uid('t'), text: 'Your title', start: s, end: s + 3, x: 0.5, y: 0.5, size: 0.11, color: '#ffffff', font: 'inter', weight: 900, width: 0.9, ...JSON.parse(JSON.stringify(o)) }; id = t.id; if (o.start === undefined) t.end = t.start + ((o as any).dur ?? 3); delete (t as any).dur; t.track = O.freeTextTrack(p, t.start, t.end); p.titles.push(t); }, '', undefined); reveal([id]); select([id]); setUi({ tab: 'picture' }); return id; }
export function addGraphic(o: Partial<Graphic>, at = player.time) { let id = ''; edit('Add graphic', (p) => { const s = O.q(p, at), g = { id: O.uid('g'), kind: 'rect', start: s, end: s + 3, x: 0.5, y: 0.5, w: 0.25, h: 0.25, color: '#f2c230', ...JSON.parse(JSON.stringify(o)) } as Graphic; id = g.id; g.track = O.freeTextTrack(p, g.start, g.end); (p.graphics ??= []).push(g); }); reveal([id]); select([id]); return id; }
export function addMarker(t = player.time) { edit('Add marker', (p) => { const at = O.q(p, t); if (p.markers?.some((m) => Math.abs(m.t - at) < 1e-3)) return; (p.markers ??= []).push({ id: O.uid('m'), t: at, name: `Marker ${(p.markers?.length ?? 0) + 1}`, color: '#f2c230' }); p.markers!.sort((a, b) => a.t - b.t); }); }
export function captions(p: Project) { return (p.captions ??= { items: [], style: { ...DEFAULT_CAPTION_STYLE } }); }

export function parseSrt(s: string): { start: number; end: number; text: string }[] {
  const tm = (x: string) => { const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d+)/.exec(x); return m ? +(m[1] ?? 0) * 3600 + +m[2] * 60 + +m[3] + +`0.${m[4]}` : NaN; }, out = [];
  for (const b of s.replace(/\r/g, '').replace(/^\uFEFF/, '').split(/\n\s*\n/)) { const l = b.split('\n'), i = l.findIndex((x) => x.includes('-->')); if (i < 0) continue; const [a, e] = l[i].split('-->'), start = tm(a), end = tm(e), text = l.slice(i + 1).join('\n').replace(/<[^>]+>|\{\\[^}]+\}/g, '').trim(); if (text && end > start) out.push({ start, end, text }); } return out;
}
export function toSrt(p: Project): string { const tc = (t: number) => { const ms = Math.round(t * 1000), z = (n: number, l = 2) => String(n).padStart(l, '0'); return `${z(Math.floor(ms / 3600000))}:${z(Math.floor(ms / 60000) % 60)}:${z(Math.floor(ms / 1000) % 60)},${z(ms % 1000, 3)}`; }; return (p.captions?.items ?? []).map((c, i) => `${i + 1}\n${tc(c.start)} --> ${tc(c.end)}\n${c.text}\n`).join('\n'); }
/** Spreads a written script over the parts of the timeline where somebody speaks. */
export async function captionsFromScript(text: string, perLine = 6) {
  const p = get().project!; const talk: [number, number][] = [];
  const src = [...p.clips.filter((c) => !c.muted), ...p.audio.filter((a) => !a.muted && !a.duck)].filter((c) => mediaOf(c.mediaId)?.hasAudio && !c.reverse);
  try { for (const c of src) { const m = mediaOf(c.mediaId)!, quiet = await silences(m, -36, 0.25, 0, c.in, c.out), sp = speedOf(c); let s = c.in; for (const [a, b] of [...quiet, [c.out, c.out]] as [number, number][]) { if (a - s > 0.12) talk.push([c.start + (s - c.in) / sp, c.start + (a - c.in) / sp]); s = b; } } } catch (e) { return fail(e); }
  talk.sort((a, b) => a[0] - b[0]); const spans: [number, number][] = []; for (const s of talk) { const l = spans.at(-1); if (l && s[0] <= l[1] + 0.05) l[1] = Math.max(l[1], s[1]); else spans.push([...s]); } const end = O.projectDuration(p); if (!spans.length) spans.push([0, Math.max(end, 3)]);
  const chunks: string[] = []; for (const sen of text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/)) { const w = sen.split(' ').filter(Boolean); const n = Math.max(1, Math.ceil(w.length / perLine)), k = Math.ceil(w.length / n); for (let i = 0; i < w.length; i += k) chunks.push(w.slice(i, i + k).join(' ')); }
  if (!chunks.length) return; const total = spans.reduce((s, [a, b]) => s + b - a, 0), len = chunks.reduce((s, c) => s + c.length + 3, 0); const at = (x: number) => { let r = x * total; for (const [a, b] of spans) { if (r <= b - a) return a + r; r -= b - a; } return spans.at(-1)![1]; }; let acc = 0;
  edit('Captions from script', (d) => { const c = captions(d); c.items = chunks.map((t) => { const a = at(acc / len); acc += t.length + 3; const b = at((acc - 0.01) / len); return { id: O.uid('s'), start: O.q(d, a), end: Math.max(O.q(d, a) + 0.2, O.q(d, b)), text: t }; }); for (let i = 1; i < c.items.length; i++) if (c.items[i].start < c.items[i - 1].end) c.items[i - 1].end = Math.max(c.items[i - 1].start + O.frameLen(d), c.items[i].start); }); toast(`${chunks.length} captions made. Drag their edges on the timeline to fine-tune them.`, 'good');
}
export function download(data: Blob | string, name: string) { const b = typeof data === 'string' ? new Blob([data], { type: 'text/plain' }) : data, a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
export const chapters = (p: Project) => { const l = [...(p.markers ?? [])].sort((a, b) => a.t - b.t), tc = (t: number) => { const s = Math.floor(t + 0.01), h = Math.floor(s / 3600); return `${h ? h + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }; return [...(l[0]?.t > 0.5 ? ['0:00 Intro'] : []), ...l.map((m) => `${tc(m.t)} ${m.name}`)].join('\n'); };

/** Adds a preset made of several titles and shapes, one above the other. */
export function addPreset(x: { titles: Partial<Title>[]; graphics?: Partial<Graphic>[]; dur?: number }, at = player.time) {
  const ids: string[] = []; edit('Add title', (p) => {
    const s = O.q(p, at), end = O.q(p, s + (x.dur ?? 3)); let track = -1;
    for (const g of x.graphics ?? []) { const n = { id: O.uid('g'), start: s, end, ...JSON.parse(JSON.stringify(g)) } as Graphic; n.track = track = O.freeTextTrack(p, s, end, track + 1); (p.graphics ??= []).push(n); ids.push(n.id); }
    for (const t of x.titles) { const n = { id: O.uid('t'), x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', width: 0.9, start: s, end, text: 'Title', ...JSON.parse(JSON.stringify(t)) } as Title; n.track = track = O.freeTextTrack(p, s, end, track + 1); p.titles.push(n); ids.push(n.id); }
  }); reveal(ids); const first = ids.find((i) => get().project!.titles.some((t) => t.id === i)); select(first ? [first] : ids); setUi({ tab: 'text' }); return ids;
}
export function addCaption(text = 'New caption', at = player.time) { let id = ''; edit('Add caption', (p) => { const c = captions(p), s = O.q(p, at), next = c.items.filter((i) => i.start > s + 1e-3).map((i) => i.start); id = O.uid('s'); const prev = c.items.find((i) => i.start < s && i.end > s); if (prev) prev.end = s; c.items.push({ id, start: s, end: Math.max(s + O.frameLen(p) * 3, Math.min(s + 2, ...next)), text }); }); select([id]); return id; }
/** Makes a sound once and keeps it as a normal file in the library. */
export async function addMade(name: string, make: () => Promise<Blob>): Promise<MediaInfo | null> { const s = get(), had = Object.values(s.media).find((m) => m.name === name && m.type === 'audio'); if (had) { addToBin([had.id]); return had; } return upload(await make(), name); }
