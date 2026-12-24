// Everything a person can do, shared by buttons, menus, drag and drop, and shortcuts.
import type { AudioClip, Caption, Clip, Graphic, Title } from '../../shared/types.ts';
import { arr, clamp, clipDur, clipEnd, num, projectDuration, sorted, sourceTime, speedOf, animated } from '../../shared/timeline.ts';
import { api, type LibItem } from './api.ts';
import * as ops from './ops.ts';
import { edit, fail, get, isImage, lookup, mediaById, refreshLibrary, set, toast, uploadFiles, allKeys } from './store.ts';
import { player } from './player.ts';

export type Where = { t?: number; list?: 'clips' | 'overlays' | 'audio'; track?: number };
const P = () => get().project;
export const newClip = (m: LibItem, start: number, a = 0, b?: number): Clip => {
  const f = 1 / P().fps, end = b ?? (m.type === 'image' ? 4 : m.duration!), d = m.type === 'image' ? end - a : Math.max(Math.min(f, end - a), Math.floor((end - a) * P().fps + 1e-6) / P().fps);
  return { id: ops.uid(), mediaId: m.id, start, in: m.type === 'image' ? 0 : a, out: m.type === 'image' ? d : a + d, volume: 1, fadeIn: 0, fadeOut: 0 };
};
const COMMON = [24, 25, 30, 50, 60], nearFps = (f = 30) => (Math.abs(f - 23.976) < 0.01 ? 23.976 : Math.abs(f - 29.97) < 0.01 ? 29.97 : Math.abs(f - 59.94) < 0.02 ? 59.94 : COMMON.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a)));

export function addMedia(list: LibItem[], w: Where = {}, range?: [number, number]) {
  if (!list.length) return; (document.activeElement as HTMLElement)?.blur?.(); // so that the next key works on the timeline, not on the library
  const sel: string[] = [], fresh = player.duration <= 0; let end = 0;
  edit(list.length > 1 ? 'Add clips' : 'Add clip', (p) => {
    let at = w.t ?? player.time;
    const first = list.find((m) => m.type !== 'audio');
    // The first picture decides the shape of a new video.
    if (first && !p.clips.length && !arr(p.overlays).length && !p.titles.length && w.list !== 'overlays') {
      const tall = first.height! > first.width! * 1.05, wide = p.width >= p.height;
      if (tall && wide) { p = { ...p, width: p.height, height: p.width }; toast('The project is now upright, like your first clip.'); }
      if (first.type === 'video' && !p.audio.length) p = { ...p, fps: nearFps(first.info.fps) };
    }
    for (const m of list) {
      if (m.type === 'audio' || (w.list === 'audio' && m.hasAudio)) {
        const c: AudioClip = { ...(newClip(m, ops.q(p, at), range?.[0], range?.[1]) as AudioClip), pinned: m.duration! > 20 };
        const track = ops.freeTrack(p, 'audio', c, w.list === 'audio' ? w.track ?? 0 : 0); p = { ...p, audio: [...p.audio, { ...c, track }] }; sel.push('audio:' + c.id); end = clipEnd(c); if (list.length > 1 && m.type === 'audio') at = clipEnd(c);
      } else if (w.list === 'audio') toast(`${m.name} has no sound.`);
      else if (w.list === 'overlays') {
        const c = { ...newClip(m, ops.q(p, at), range?.[0], range?.[1]), scale: 0.45, x: 0.74, y: 0.27, track: 1 }; c.track = ops.freeTrack(p, 'overlays', c, w.track ?? 1);
        p = { ...p, overlays: [...arr(p.overlays), c] }; sel.push('overlays:' + c.id); at = end = clipEnd(c);
      } else {
        const c = newClip(m, 0, range?.[0], range?.[1]), ripple = get().magnet, pos = ripple ? ops.insertPoint(p, Math.min(at, Math.max(ops.trackEnd(p), 0))) : ops.q(p, at);
        p = ops.insertMain(p, c, pos, ripple); sel.push('clips:' + c.id); at = end = pos + clipDur(c);
      }
    }
    return p;
  }, { sel });
  set({ sel }); if (w.t === undefined && end) player.seek(end - (end >= player.duration ? 1 / P().fps : 0));
  if (fresh) dispatchEvent(new CustomEvent('offcut-zoom', { detail: 'start' }));
}
export async function importFiles(files: { blob: Blob; name: string }[], w?: Where): Promise<LibItem[]> {
  const ok = (await uploadFiles(files)).filter((m): m is LibItem => !!m); if (w && ok.length) addMedia(ok, w); return ok;
}
export async function pickFiles() {
  const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = 'video/*,audio/*,image/*,.mkv,.mov,.m4a,.flac,.heic,.avif,.webm,.mts,.avi';
  i.onchange = () => void importFiles([...i.files!].map((f) => ({ blob: f, name: f.name }))); i.click();
}
export async function addSound(id: string, w: Where = {}) { try { const m = await api.addSound(id); await refreshLibrary(); const x = mediaById(m.id); if (x) addMedia([x], { t: player.time, ...w, list: 'audio' }); } catch (e) { fail(e); } }

export interface TitlePreset { name: string; text: string; o: Partial<Title> }
export const TITLE_PRESETS: TitlePreset[] = [
  { name: 'Plain', text: 'Your text', o: { font: 'Inter', weight: 700, size: 0.09, shadow: 0.5 } },
  { name: 'Headline', text: 'BIG NEWS', o: { font: 'Anton', weight: 400, size: 0.2, uppercase: true, animIn: { type: 'rise', duration: 0.4 } } },
  { name: 'Punch', text: 'WAIT WHAT?!', o: { font: 'Bangers', weight: 400, size: 0.17, color: '#ffd23f', strokeWidth: 0.07, strokeColor: '#111111', rotation: -4, animIn: { type: 'pop', duration: 0.35 } } },
  { name: 'Label', text: 'New episode', o: { font: 'Poppins', weight: 700, size: 0.06, color: '#151515', background: '#ffd23f', backgroundPadding: 0.45, backgroundRadius: 0.25, animIn: { type: 'wipe', duration: 0.4 } } },
  { name: 'Name tag', text: 'Alex Morgan\nProduct designer', o: { font: 'SpaceGrotesk', weight: 700, size: 0.05, align: 'left', x: 0.2, y: 0.83, background: '#101010', backgroundOpacity: 0.78, backgroundPadding: 0.5, backgroundRadius: 0.2, animIn: { type: 'left', duration: 0.4 }, animOut: { type: 'left', duration: 0.3 } } },
  { name: 'Chapter', text: 'Chapter one', o: { font: 'PlayfairDisplay', weight: 700, size: 0.13, animIn: { type: 'fade', duration: 0.8 }, animOut: { type: 'fade', duration: 0.6 } } },
  { name: 'Quote', text: '“Make something\nyou would watch.”', o: { font: 'DMSerifDisplay', weight: 400, italic: true, size: 0.1, animIn: { type: 'words', duration: 1.2 } } },
  { name: 'Terminal', text: '$ npm run build', o: { font: 'JetBrainsMono', weight: 700, size: 0.06, color: '#7ef0a2', background: '#0c1210', backgroundPadding: 0.6, backgroundRadius: 0.2, animIn: { type: 'type', duration: 1 } } },
  { name: 'Handwritten', text: 'a little note', o: { font: 'Caveat', weight: 700, size: 0.13, rotation: -5, animIn: { type: 'type', duration: 0.8 } } },
  { name: 'Bubble', text: 'So good!', o: { font: 'TitanOne', weight: 400, size: 0.14, color: '#ffffff', gradient: '#ff9f7a', strokeWidth: 0.06, strokeColor: '#4a1626', animIn: { type: 'pop', duration: 0.4 }, loop: 'float' } },
  { name: 'Cinema', text: 'THE LONG WAY', o: { font: 'BebasNeue', weight: 400, size: 0.14, letterSpacing: 0.3, animIn: { type: 'zoom', duration: 1 }, animOut: { type: 'fade', duration: 0.6 } } },
  { name: 'Script', text: 'Good morning', o: { font: 'Pacifico', weight: 400, size: 0.13, shadow: 0.6, animIn: { type: 'fade', duration: 0.6 } } },
  { name: 'Outline', text: 'LEVEL UP', o: { font: 'Montserrat', weight: 900, size: 0.14, color: '#111111', strokeWidth: 0.05, strokeColor: '#ffffff', animIn: { type: 'spin', duration: 0.4 } } },
  { name: 'Subscribe', text: 'Subscribe 🔔', o: { font: 'Poppins', weight: 700, size: 0.065, background: '#e5352b', backgroundPadding: 0.6, backgroundRadius: 0.5, x: 0.5, y: 0.85, animIn: { type: 'pop', duration: 0.4 }, animOut: { type: 'fade', duration: 0.3 }, loop: 'pulse' } },
];
export function addTitle(pr: TitlePreset = TITLE_PRESETS[0], t = player.time, over: Partial<Title> = {}) {
  const p = P(), start = ops.q(p, t), tall = p.height > p.width, size = num(over.size ?? pr.o.size, 0.1) * (tall ? 0.6 : 1);
  const x: Title = { id: ops.uid(), text: pr.text, x: 0.5, y: 0.5, color: '#ffffff', ...pr.o, ...over, size, start, end: start + ops.q(p, 3) }; const k = 'titles:' + x.id;
  edit('Add title', (p) => ({ ...p, titles: [...p.titles, { ...x, track: ops.freeTrack(p, 'titles', x, 0) }] }), { sel: [k] }); set({ sel: [k] }); if (player.time < x.start || player.time > x.end) player.seek(x.start);
  if (x.animIn && !player.playing) player.seek(Math.max(player.time, start + Math.min(1, x.animIn.duration)));
}
export function addGraphic(kind: string, t = player.time) {
  const p = P(), start = ops.q(p, t), k = p.width / p.height;
  const d: Partial<Graphic> = { rect: { w: 0.3, h: 0.3 }, ellipse: { w: 0.3 / k, h: 0.3 }, line: { w: 0.4, h: 0.04 }, arrow: { w: 0.25, h: 0.1, strokeWidth: 0.016 }, star: { w: 0.3 / k, h: 0.3 }, progress: { w: 0.9, h: 0.018, y: 0.95, radius: 1 }, blur: { w: 0.25, h: 0.25, radius: 0.2 }, pixelate: { w: 0.25, h: 0.25 }, spotlight: { w: 0.4, h: 0.5 } }[kind] || {};
  const x: Graphic = { id: ops.uid(), kind, x: 0.5, y: 0.5, w: 0.3, h: 0.3, color: '#ffd23f', ...d, start, end: start + ops.q(p, 3) }; if (kind === 'progress') { x.start = 0; x.end = Math.max(1, projectDuration(p)); }
  const key = 'graphics:' + x.id; edit('Add element', (p) => ({ ...p, graphics: [...arr(p.graphics), { ...x, track: ops.freeTrack(p, 'graphics', x, 0) }] }), { sel: [key] }); set({ sel: [key] });
}
export function addTransition(type: string, clipId?: string) {
  const p = P(), cs = sorted(p.clips); if (!cs.length) return toast('Add clips to the timeline first.');
  let c = clipId ? cs.find((x) => x.id === clipId) : undefined;
  if (!c) { const s = get().sel.map(ops.parseKey).find((k) => k.list === 'clips' || (k.list as string) === 'transition'); if (s) c = cs.find((x) => x.id === s.id); }
  c ||= cs.slice(1).reduce((a, b) => (Math.abs(b.start - player.time) < Math.abs(a.start - player.time) ? b : a), cs[1] || cs[0]);
  const k = 'transition:' + c.id; edit('Add transition', (p) => ops.patch(p, 'clips:' + c!.id, { transition: { type, duration: num(c!.transition?.duration, 0.6) } }), { sel: [k] }); set({ sel: [k] });
  player.seek(Math.max(0, c.start - 0.6)); player.play();
}

export const selectedItems = () => { const p = P(); return get().sel.map((k) => ({ k, ...ops.parseKey(k), x: ops.getItem(p, k) })).filter((s) => s.x); };
/** The clips a command should work on: the selection, or the main clip under the playhead. */
export function targets(kinds: ops.ListName[] = ['clips', 'overlays', 'audio']) {
  const s = selectedItems().filter((x) => kinds.includes(x.list)); if (s.length) return s;
  const p = P(), t = player.time, c = p.clips.find((c) => t >= c.start - 1e-4 && t < clipEnd(c) - 1e-4); return c && kinds.includes('clips') ? [{ k: 'clips:' + c.id, list: 'clips' as const, id: c.id, x: c as any }] : [];
}
export function split(all = false) {
  const t = player.time, p0 = P(); let sel = get().sel;
  let ks = all ? allKeys(p0) : selectedItems().filter((s) => t > s.x.start && t < ops.endOf(s.list, s.x)).map((s) => s.k);
  if (!ks.length) ks = targets(['clips']).map((s) => s.k);
  const right: string[] = [];
  edit('Split', (p) => { for (const k of ks) { const r = ops.splitAt(p, k, t, isImage); p = r.p; if (r.right) right.push(r.right); } return right.length ? p : p0; });
  if (!right.length) toast('Move the playhead over a clip to split it.'); else if (sel.length) set({ sel: right });
}
export function remove(ripple = get().magnet) { const s = get().sel; if (s.length) edit(s.length > 1 ? 'Delete items' : 'Delete', (p) => ops.removeKeys(p, s, ripple), { sel: [] }); }
export function trimToPlayhead(side: 'l' | 'r') {
  const t = player.time, ts = targets(['clips', 'overlays', 'audio', 'titles', 'graphics', 'captions']).filter((s) => t > s.x.start + 1e-3 && t < ops.endOf(s.list, s.x) - 1e-3); if (!ts.length) return;
  edit(side === 'l' ? 'Trim start' : 'Trim end', (p) => ts.reduce((q, s) => ops.trimEdge(q, s.k, side, t, lookup, get().magnet), p)); if (side === 'l' && get().magnet && ts.some((s) => s.list === 'clips')) player.seek(ts.find((s) => s.list === 'clips')!.x.start);
}
interface Clipboard { items: { list: ops.ListName; x: any }[]; at: number }
let clipboard: Clipboard | null = null;
export const canPaste = () => !!(clipboard || localStorage.getItem('offcut.clipboard'));
export function copy(quiet = false) { const s = selectedItems(); if (!s.length) return false; clipboard = { items: s.map(({ list, x }) => ({ list, x })), at: Math.min(...s.map((y) => y.x.start)) }; try { localStorage.setItem('offcut.clipboard', JSON.stringify(clipboard)); } catch { /* ignore */ } if (!quiet) toast(s.length > 1 ? `${s.length} items copied` : 'Copied'); return true; }
export function cut() { if (copy(true)) remove(); }
export function paste(t = player.time, from?: Clipboard) {
  let c = from; if (!c) { try { c = JSON.parse(localStorage.getItem('offcut.clipboard') || 'null'); } catch { /* ignore */ } c ||= clipboard || undefined; } if (!c) return;
  const items = c.items.filter((i) => !ops.isMedia(i.list) || mediaById(i.x.mediaId)), sel: string[] = []; if (!items.length) return toast('The copied files are not in the library any more.', 'error');
  edit('Paste', (p) => {
    let at = get().magnet ? ops.insertPoint(p, t) : t; const main = items.filter((i) => i.list === 'clips').sort((a, b) => a.x.start - b.x.start), others = main.length ? at : t;
    for (const i of main) { const n = { ...i.x, id: ops.uid(), transition: null }; p = ops.insertMain(p, n, get().magnet ? at : ops.q(p, t + i.x.start - c!.at), get().magnet); at += clipDur(n); sel.push('clips:' + n.id); }
    for (const i of items) if (i.list !== 'clips') { const d = ops.q(p, others + i.x.start - c!.at) - i.x.start, n = { ...ops.shifted(i.list, i.x, d), id: ops.uid() }; n.track = ops.freeTrack(p, i.list, n, ops.trackOf(i.list, n)); p = ops.setList(p, i.list, [...ops.items(p, i.list), n]); sel.push(ops.keyOf(i.list, n.id)); }
    return p;
  }, { sel }); set({ sel });
}
export function duplicate() { const s = selectedItems(); if (!s.length) return; const end = Math.max(...s.map((x) => ops.endOf(x.list, x.x))); paste(end, { items: s.map(({ list, x }) => ({ list, x })), at: Math.min(...s.map((x) => x.x.start)) }); }
let styles: { list: ops.ListName; o: any } | null = null;
const LOOK_KEYS = ['fit', 'background', 'backgroundColor', 'x', 'y', 'scale', 'rotation', 'opacity', 'flipH', 'flipV', 'crop', 'radius', 'borderWidth', 'borderColor', 'shadow', 'shape', 'blend', 'motion', 'motionAmount', 'color', 'chroma', 'animIn', 'animOut', 'volume', 'enhance', 'denoise', 'bass', 'treble', 'pan'];
const TEXT_KEYS = ['size', 'color', 'font', 'weight', 'italic', 'align', 'uppercase', 'letterSpacing', 'lineHeight', 'strokeWidth', 'strokeColor', 'shadow', 'shadowColor', 'background', 'backgroundOpacity', 'backgroundPadding', 'backgroundRadius', 'gradient', 'animIn', 'animOut', 'loop', 'x', 'y', 'rotation', 'opacity'];
export function copyStyle() { const s = selectedItems()[0]; if (!s) return; styles = { list: s.list, o: Object.fromEntries((s.list === 'titles' ? TEXT_KEYS : LOOK_KEYS).map((k) => [k, s.x[k]])) }; toast('Settings copied'); }
export function pasteStyle() { if (!styles) return toast('Copy the settings of a clip first.'); const t = styles.list === 'titles', s = selectedItems().filter((x) => (x.list === 'titles') === t && ops.isMedia(x.list) === !t); edit('Paste settings', (p) => s.reduce((q, x) => { const o = { ...styles!.o }; if (x.list === 'audio') for (const k of Object.keys(o)) if (!['volume', 'enhance', 'denoise', 'bass', 'treble', 'pan'].includes(k)) delete o[k]; return ops.patch(q, x.k, o); }, p)); }

export function detachAudio() {
  const ts = targets(['clips', 'overlays']).filter((s) => mediaById(s.x.mediaId)?.hasAudio && !s.x.muted); if (!ts.length) return toast('This clip has no sound to detach.'); const sel: string[] = [];
  edit('Detach sound', (p) => ts.reduce((q, s) => { const { id: _, mediaId, start, volume, fadeIn, fadeOut, speed, keepPitch, enhance, denoise, pan, bass, treble } = s.x; const a: any = { id: ops.uid(), mediaId, start, in: s.x.in, out: s.x.out, volume, fadeIn, fadeOut, speed, keepPitch, enhance, denoise, pan, bass, treble }; if (s.x.keyframes?.volume) a.keyframes = { volume: s.x.keyframes.volume }; a.track = ops.freeTrack(q, 'audio', a, 0); sel.push('audio:' + a.id); return { ...ops.patch(q, s.k, { muted: true }), audio: [...q.audio, a] }; }, p)); set({ sel });
}
export async function freeze() {
  const s = targets(['clips', 'overlays']).find((s) => mediaById(s.x.mediaId)?.type === 'video'); if (!s) return toast('Place the playhead on a video clip.'); const t = player.time;
  try { const src = clamp(sourceTime(s.x, t), s.x.in, s.x.out), m0 = await api.freeze(s.x.mediaId, src); await refreshLibrary(); const m = mediaById(m0.id)!; const id = ops.uid();
    edit('Freeze frame', (p) => { const c = ops.getItem(p, s.k); if (!c) return p; const { in: _a, out: _b, speed: _s, keyframes: _k, transition: _t, animIn: _i, animOut: _o, ...keep } = c; const n = { ...keep, id, mediaId: m.id, in: 0, out: 2, fadeIn: 0, fadeOut: 0, start: t };
      if (s.list === 'overlays') { const d = 2, r = ops.splitAt(p, s.k, t, isImage); let q = r.p; if (r.right) q = ops.patch(q, r.right, { start: t + d }); n.track = c.track; return ops.settleTracks({ ...q, overlays: [...arr(q.overlays), n] }); }
      return ops.insertMain(ops.splitAt(p, s.k, t, isImage).p, n, t, true); }, { sel: [s.list + ':' + id] }); set({ sel: [s.list + ':' + id] }); } catch (e) { fail(e); }
}
export async function reverse() {
  const s = targets(['clips', 'overlays']).find((s) => mediaById(s.x.mediaId)?.type === 'video'); if (!s) return toast('Select a video clip first.'); toast('Reversing the clip…');
  try { const m0 = await api.reverse(s.x.mediaId, s.x.in, Math.min(s.x.out, mediaById(s.x.mediaId)!.duration!)); await refreshLibrary(); edit('Reverse', (p) => ops.patch(p, s.k, (x: any) => ({ mediaId: m0.id, in: 0, out: Math.min(x.out - x.in, m0.duration!) }))); toast('Reversed', 'ok'); } catch (e) { fail(e); }
}
export function normalize() {
  const ts = targets().filter((s) => mediaById(s.x.mediaId)?.info.loudness !== undefined); if (!ts.length) return toast('The sound is not analysed yet.');
  edit('Even out loudness', (p) => ts.reduce((q, s) => ops.patch(q, s.k, { volume: Math.round(clamp(Math.pow(10, (-16 - mediaById(s.x.mediaId)!.info.loudness!) / 20), 0.05, 2) * 100) / 100 }), p)); toast('Volume set to a common loudness', 'ok');
}
export function addMarker() { const p = P(), t = ops.q(p, player.time), old = arr(p.markers).find((m) => Math.abs(m.t - t) < 0.5 / p.fps); edit(old ? 'Remove marker' : 'Add marker', (p) => ({ ...p, markers: old ? p.markers!.filter((m) => m !== old) : [...arr(p.markers), { id: ops.uid(), t, label: '', color: '#ff5a3c' }] })); }
export function jump(dir: 1 | -1) { const p = P(), t = player.time, e = 0.5 / p.fps, pts = [0, projectDuration(p), ...allKeys(p).flatMap((k) => { const { list } = ops.parseKey(k), x = ops.getItem(p, k); return [x.start, ops.endOf(list, x)]; }), ...arr(p.markers).map((m) => m.t)]; const c = pts.filter((x) => (dir > 0 ? x > t + e : x < t - e)); if (c.length) player.seek(dir > 0 ? Math.min(...c) : Math.max(...c)); }
export function step(n: number) { player.pause(); player.seek(player.time + n / P().fps); }
export function nudge(n: number) { const s = selectedItems().filter((x) => x.list !== 'clips' || !get().magnet), d = n / P().fps; if (!s.length) return; const min = Math.min(...s.map((x) => x.x.start)), dd = Math.max(d, -min);
  edit('Nudge', (p) => { for (const x of s) { const n = ops.shifted(x.list, ops.getItem(p, x.k), dd); p = x.list === 'clips' ? ops.overwriteMain(p, n) : ops.patch(p, x.k, n); } return ops.settleTracks(p); }, { merge: 'nudge' }); }

/** Change a setting. If it is animated, the change goes into a keyframe at the playhead. */
export function setProp(k: string, prop: string, v: any, label = 'Change', merge = k + prop) {
  edit(label, (p) => { const x = ops.getItem(p, k); if (!x) return p; const keys = x.keyframes?.[prop]; if (Array.isArray(keys) && keys.length) return ops.patch(p, k, { keyframes: { ...x.keyframes, [prop]: putKey(keys, relTime(p, k), v, p.fps) } }); return ops.patch(p, k, { [prop]: v }); }, { merge });
}
const putKey = (keys: { t: number; v: number }[], t: number, v: number, fps: number) => [...keys.filter((x) => Math.abs(x.t - t) > 0.5 / fps), { t, v }].sort((a, b) => a.t - b.t);
export const relTime = (p: ReturnType<typeof P>, k: string) => { const { list } = ops.parseKey(k), x = ops.getItem(p, k); return clamp(player.time - x.start, 0, ops.lenOf(list, x)); };
export const propAt = (k: string, prop: string, d: number) => { const x = ops.getItem(P(), k); return x ? animated(x, prop, player.time - x.start, num(x[prop], d)) : d; };
export function toggleKey(k: string, prop: string, d: number) {
  const p = P(), x = ops.getItem(p, k), t = relTime(p, k), keys: any[] = x.keyframes?.[prop] || [], here = keys.find((y) => Math.abs(y.t - t) < 0.5 / p.fps), v = propAt(k, prop, d);
  edit(here ? 'Remove keyframe' : 'Add keyframe', (p) => { const next = here ? keys.filter((y) => y !== here) : putKey(keys, t, v, p.fps), kf = { ...x.keyframes, [prop]: next }; if (!next.length) delete kf[prop]; return ops.patch(p, k, { keyframes: kf, ...(next.length ? {} : { [prop]: v }) }); });
}
export function setVolumeOf(k: string, v: number) { setProp(k, 'volume', clamp(Math.round(v * 100) / 100, 0, 2), 'Volume'); }

// ---- speech and captions ---------------------------------------------
const peakCache = new Map<string, Promise<Uint8Array>>();
export function peaksOf(id: string): Promise<Uint8Array> { let c = peakCache.get(id); if (!c) { c = fetch(`/api/media/${id}/peaks`).then((r) => { if (!r.ok) throw new Error('The sound is not analysed yet.'); return r.arrayBuffer(); }).then((b) => new Uint8Array(b)); c.catch(() => peakCache.delete(id)); peakCache.set(id, c); } return c; }
/** Quiet parts of a clip, in source seconds. thr is a peak level from 0 to 1. */
export async function findSilence(x: any, thr: number, minLen: number, pad: number): Promise<[number, number][]> {
  const pk = await peaksOf(x.mediaId), lim = Math.sqrt(thr) * 255, out: [number, number][] = [], a = Math.floor(x.in * 100), b = Math.min(pk.length, Math.ceil(x.out * 100)); let from = a;
  for (let i = a; i <= b; i++) if (i === b || pk[i] > lim) { let s = from / 100, e = i / 100; if (e - s >= minLen) { s = from === a ? x.in : s + pad; e = i === b ? x.out : e - pad; if (e - s > 0.05) out.push([s, e]); } from = i + 1; }
  return out;
}
export function parseSubs(text: string): Caption[] {
  const T = (s: string) => { const m = s.trim().match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)/); return m ? +(m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +('0.' + m[4]) : NaN; };
  return text.replace(/\r/g, '').split(/\n\n+/).flatMap((b) => { const l = b.split('\n'), i = l.findIndex((x) => x.includes('-->')); if (i < 0) return []; const [a, z] = l[i].split('-->'), start = T(a), end = T(z), t = l.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim(); return Number.isFinite(start) && end > start && t ? [{ id: ops.uid(), start, end, text: t }] : []; });
}
export function toSrt(cs: Caption[]) { const f = (t: number) => { const ms = Math.round(t * 1000), p = (n: number, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; }; return [...cs].sort((a, b) => a.start - b.start).map((c, i) => `${i + 1}\n${f(c.start)} --> ${f(c.end)}\n${c.text}\n`).join('\n'); }
/** Spread a script over the parts of the video where somebody speaks. */
export async function captionsFromScript(text: string, perLine: number): Promise<Caption[]> {
  const p = P(), words = text.split(/\s+/).filter(Boolean), chunks: string[] = []; let cur: string[] = [];
  for (const w of words) { cur.push(w); if (cur.length >= perLine || (/[.!?…:]$/.test(w) && cur.length > 1)) { chunks.push(cur.join(' ')); cur = []; } } if (cur.length) chunks.push(cur.join(' '));
  let spans: [number, number][] = [];
  for (const c of sorted(p.clips)) { if (c.muted || !mediaById(c.mediaId)?.hasAudio) continue; const quiet = await findSilence(c, 0.03, 0.35, 0.08).catch(() => []); let at = c.in; const put = (a: number, b: number) => { if (b - a > 0.08) spans.push([c.start + (a - c.in) / speedOf(c), c.start + (b - c.in) / speedOf(c)]); }; for (const [a, b] of quiet) { put(at, a); at = b; } put(at, c.out); }
  if (!spans.length) spans = [[0, Math.max(projectDuration(p), words.length * 0.35)]];
  const total = spans.reduce((s, [a, b]) => s + b - a, 0), len = chunks.reduce((s, c) => s + c.length + 3, 0); // A line never starts in the last moment of one spoken part, or ends in the first moment of the next.
  const SLACK = 0.3, at = (v: number, end: boolean) => { for (const [i, [a, b]] of spans.entries()) { const d = b - a, last = i === spans.length - 1, slack = Math.min(SLACK, d / 3); if (end ? v <= d + (last ? 1e-6 : Math.min(SLACK, (spans[i + 1][1] - spans[i + 1][0]) / 3)) : v < d - (last ? 0 : slack)) return Math.min(b, a + v); v = Math.max(0, v - d); } return spans.at(-1)![1]; };
  let u = 0; return chunks.map((c) => { const d = ((c.length + 3) / len) * total, s = at(u, false), e = Math.max(s + 0.2, at(u + d, true)); u += d; return { id: ops.uid(), text: c, start: ops.q(p, s), end: ops.q(p, e) }; });
}
export function download(blob: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
export async function snapshot() { const p = P(); download(await player.still(), `${p.name} ${player.time.toFixed(2)}s.png`); }
