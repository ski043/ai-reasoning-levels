// Everything about the project as a whole: format, frame rate, tracks, markers.
import { rateValue, snapTime, timeToFrame } from '@shared/timing';
import type { AnyItem, Clip, Keyframes, Marker, Overlay, Project, ProjectInput, Title, TrackMeta } from '@shared/types';
import { normaliseProject } from './normalise';
import { fillingOverlays, followPictures, relayout, scaleBox, scaleTitle } from './relayout';
import { mapKeyframes, newId, oneChapterEach, Work, type Ctx } from './work';

export const FORMATS = [
  { id: 'youtube', label: 'YouTube', hint: '16:9, 1080p', width: 1920, height: 1080 },
  { id: 'shorts', label: 'Shorts, Reels, TikTok', hint: '9:16, 1080p', width: 1080, height: 1920 },
  { id: 'youtube-4k', label: 'YouTube 4K', hint: '16:9, 2160p', width: 3840, height: 2160 },
  { id: 'youtube-1440', label: 'YouTube 1440p', hint: '16:9, 1440p', width: 2560, height: 1440 },
  { id: 'square', label: 'Square', hint: '1:1', width: 1080, height: 1080 },
  { id: 'portrait', label: 'Portrait post', hint: '4:5', width: 1080, height: 1350 },
  { id: 'cinema', label: 'Cinema', hint: '21:9', width: 2560, height: 1080 },
] as const;
export type FormatId = (typeof FORMATS)[number]['id'];
export const FRAME_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];

export interface NewProjectOptions { name?: string; format?: FormatId; width?: number; height?: number; fps?: number }
export function newProject(o: NewProjectOptions = {}): ProjectInput {
  const f = FORMATS.find((x) => x.id === o.format) ?? FORMATS[0];
  return { name: o.name?.trim() || 'Untitled video', width: o.width ?? f.width, height: o.height ?? f.height, fps: o.fps ?? 30, clips: [], audio: [], titles: [] };
}

/** Name, background, master volume, imported looks. Size and frame rate have functions of their own. */
export function setProject(p: Project, patch: Partial<Pick<Project, 'name' | 'background' | 'master' | 'luts'>>): Project {
  const next = { ...p } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k]; else next[k] = v;
  return Object.entries(patch).every(([k, v]) => (p as unknown as Record<string, unknown>)[k] === v) ? p : (next as unknown as Project);
}

// ---------------------------------------------------------------- size and frame rate

const evenSize = (v: number) => Math.min(7680, Math.max(16, Math.round(v / 2) * 2));

/**
 * Changes the size of the video and keeps the layout. In a picture of the same shape everything stays right by itself.
 * In another shape only clips, captions and what fills the picture keep their place in relation to it, see relayout().
 */
export function setProjectSize(p: Project, width: number, height: number, media: Ctx['media']): Project {
  const w = evenSize(width), h = evenSize(height);
  if (w === p.width && h === p.height) return p;
  if (Math.abs((w * p.height) / (h * p.width) - 1) > 0.01) return relayout(p, { width: w, height: h }, media);
  const f = ((p.height / h) * Math.min(w, h)) / Math.min(p.width, p.height), out = { ...p, width: w, height: h };
  return Math.abs(f - 1) < 1e-9 ? out : {
    ...out, clips: out.clips.map((c) => scaleBox(c, f)), titles: out.titles.map((t) => scaleTitle(t, f)),
    ...(out.overlays ? { overlays: out.overlays.map((o) => scaleBox(o, f)) } : {}),
  };
}

/** How full-size pictures fill a new format: cut to fill it, whole with a blurred copy behind, or whole on black. */
export type ReframeMode = 'fill' | 'blur' | 'fit';
export const FIT_MODES: { value: ReframeMode; label: string; help: string }[] = [
  { value: 'fill', label: 'Fill', help: 'Clips fill the whole picture; what sticks out is cut off.' },
  { value: 'blur', label: 'Blurred edges', help: 'Clips stay whole, with a blurred copy behind them.' },
  { value: 'fit', label: 'Whole', help: 'Clips stay whole, on the background.' },
];

/** Lets all clips of the main track fill the picture in the same way, and with them what fills it on top. */
export function fitClips(p: Project, mode: ReframeMode, media: Ctx['media'], full = fillingOverlays(p, media)): Project {
  const fitted = <T extends Clip | Overlay>({ fit: _, ...item }: T) => (mode === 'fill' ? { ...item, fit: 'cover' } : item) as T;
  const out: Project = {
    ...p,
    clips: p.clips.map(({ backdrop: _, ...c }): Clip => (mode === 'blur' ? { ...fitted(c), backdrop: { type: 'blur', amount: 0.6 } } : fitted(c))),
  };
  if (p.overlays) out.overlays = p.overlays.map((o) => (full.has(o.id) ? fitted(o) : o));
  return followPictures(p, out, media);
}
/** How they fill it now. null: it makes no difference, because every clip has the shape of the video. */
export function fitMode(p: Project, media: Ctx['media']): ReframeMode | 'mixed' | null {
  const modes = new Set<ReframeMode>();
  for (const c of p.clips) {
    const m = media(c.mediaId);
    if (!m?.width || !m.height || Math.abs((m.width / m.height) / (p.width / p.height) - 1) < 0.01) continue;
    modes.add(c.backdrop?.type === 'blur' ? 'blur' : c.fit === 'cover' ? 'fill' : 'fit');
  }
  return modes.size > 1 ? 'mixed' : [...modes][0] ?? null;
}

/** Changes the format and fits the clips of the main track to it. */
export function reframe(p: Project, width: number, height: number, media: Ctx['media'], mode: ReframeMode = 'fill'): Project {
  return fitClips(setProjectSize(p, width, height, media), mode, media, fillingOverlays(p, media));
}

/** Changes the frame rate. Every edge moves to the nearest new frame, so cuts stay cuts. */
export function setFps(p: Project, ctx: Ctx, fps: number): Project {
  if (fps === p.fps || !(fps >= 1 && fps <= 120)) return p;
  const out = new Work({ ...p, fps }, ctx).finish(true);
  const onGrid = <T extends AnyItem>(item: T): T => {
    const k = (item as { keyframes?: Keyframes }).keyframes;
    return k ? { ...item, keyframes: mapKeyframes(k, (t) => snapTime(t, fps)) } : item;
  };
  return {
    ...out, clips: out.clips.map(onGrid), titles: out.titles.map(onGrid), audio: out.audio.map(onGrid),
    ...(out.overlays ? { overlays: out.overlays.map(onGrid) } : {}),
    ...(out.markers ? { markers: oneChapterEach(out.markers.map((m) => ({ ...m, t: snapTime(m.t, fps) })), fps) } : {}),
  };
}

// ---------------------------------------------------------------- tracks

/** Highest number among the tracks that are used or have settings. */
export function topTrack(p: Project, lane: 'v' | 'a'): number {
  let top = 0;
  for (const key of Object.keys(p.tracks ?? {})) if (key[0] === lane) top = Math.max(top, Number(key.slice(1)) || 0);
  if (lane === 'a') for (const a of p.audio) top = Math.max(top, a.track ?? 1);
  else for (const o of [...(p.overlays ?? []), ...p.titles]) top = Math.max(top, o.track ?? 1);
  return top;
}

/** Changes the settings of a track: 'main', 'v1', .. or 'a1', ... `undefined` removes a setting. */
export function setTrack(p: Project, key: string, patch: TrackMeta): Project {
  const next = { ...p.tracks?.[key] } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) if (v === undefined || v === false) delete next[k]; else next[k] = v;
  return { ...p, tracks: { ...p.tracks, [key]: next as TrackMeta } };
}

/** Adds an empty track in front of the pictures ('v') or below the sounds ('a'). Its key is the last one of the lane. */
export function addTrack(p: Project, lane: 'v' | 'a', meta: TrackMeta = {}): Project {
  return { ...p, tracks: { ...p.tracks, [`${lane}${topTrack(p, lane) + 1}`]: meta } };
}

const parseKey = (key: string) => ({ lane: key[0] as 'v' | 'a', number: Number(key.slice(1)) });

/** Gives tracks new numbers; items on a track without a new number are removed with it. */
function renumber(p: Project, lane: 'v' | 'a', to: (n: number) => number | null): Project {
  const move = <T extends { track?: number }>(list: T[]): T[] => {
    const out = list.flatMap((x) => { const n = to(x.track ?? 1); return n === null ? [] : n === x.track ? [x] : [{ ...x, track: n }]; });
    return out.length === list.length && out.every((x, i) => x === list[i]) ? list : out;
  };
  const tracks: Record<string, TrackMeta> = {};
  for (const [key, meta] of Object.entries(p.tracks ?? {})) {
    if (key[0] !== lane || !(parseKey(key).number > 0)) { tracks[key] = meta; continue; }
    const n = to(parseKey(key).number);
    if (n !== null) tracks[`${lane}${n}`] = meta;
  }
  const out = { ...p, ...(p.tracks ? { tracks } : {}) };
  if (lane === 'a') return { ...out, audio: move(p.audio) };
  return { ...out, titles: move(p.titles), ...(p.overlays ? { overlays: move(p.overlays) } : {}) };
}

/** Removes a track with everything on it. The main track cannot be removed. */
export function removeTrack(p: Project, key: string): Project {
  const { lane, number } = parseKey(key);
  if (!(number > 0)) return p;
  return renumber(p, lane, (n) => (n === number ? null : n > number ? n - 1 : n));
}

/** Moves a track to another place among the tracks of its kind. */
export function moveTrack(p: Project, key: string, to: number): Project {
  const { lane, number: from } = parseKey(key), at = Math.max(1, Math.min(topTrack(p, lane), to));
  if (!(from > 0) || at === from) return p;
  return renumber(p, lane, (n) => (n === from ? at : from < at && n > from && n <= at ? n - 1 : from > at && n >= at && n < from ? n + 1 : n));
}

// ---------------------------------------------------------------- markers

const byTime = (list: Marker[]) => [...list].sort((a, b) => a.t - b.t);

const chapterAt = (p: Project, frame: number, but?: string) => p.markers?.find((m) => m.chapter && m.id !== but && timeToFrame(m.t, p.fps) === frame);

/** Adds a marker. Where a chapter begins already there is no second one: `id` is that chapter then. */
export function addMarker(p: Project, t: number, o: Partial<Omit<Marker, 'id' | 't'>> = {}): { project: Project; id: string } {
  const there = o.chapter && chapterAt(p, timeToFrame(Math.max(0, t), p.fps));
  if (there) return { project: p, id: there.id };
  const marker: Marker = { id: newId(), t: snapTime(Math.max(0, t), p.fps), name: '', ...o };
  return { project: { ...p, markers: byTime([...(p.markers ?? []), marker]) }, id: marker.id };
}

/** Adds many markers at once, for beats. Times that already have a marker are left out. */
export function addMarkers(p: Project, times: number[], o: Partial<Omit<Marker, 'id' | 't'>> = {}): Project {
  const r = rateValue(p.fps), taken = new Set((p.markers ?? []).map((m) => Math.round(m.t * r)));
  const made: Marker[] = [];
  for (const t of times) {
    const f = Math.round(t * r);
    if (f < 0 || taken.has(f)) continue;
    taken.add(f);
    made.push({ id: newId(), t: f / r, name: '', ...o });
  }
  return made.length ? { ...p, markers: byTime([...(p.markers ?? []), ...made]) } : p;
}

/** Changes a marker. A chapter that would begin on the same frame as another one stops next to it. */
export function updateMarker(p: Project, id: string, patch: Partial<Omit<Marker, 'id'>>): Project {
  const was = p.markers?.find((m) => m.id === id);
  if (!was) return p;
  const next = { ...was, ...patch, ...(patch.t === undefined ? {} : { t: snapTime(Math.max(0, patch.t), p.fps) }) };
  if (next.chapter && (patch.t !== undefined || patch.chapter)) {
    const wanted = timeToFrame(next.t, p.fps), side = was.t < next.t ? -1 : 1;
    let f = wanted;
    while (f >= 0 && chapterAt(p, f, id)) f += side;
    // No room before the first one.
    if (f < 0) { f = wanted; while (chapterAt(p, f, id)) f++; }
    if (f !== wanted) next.t = f / rateValue(p.fps);
  }
  return { ...p, markers: byTime(p.markers!.map((m) => (m.id === id ? next : m))) };
}

export function removeMarkers(p: Project, ids: Iterable<string>): Project {
  const gone = new Set(ids);
  if (!p.markers?.some((m) => gone.has(m.id))) return p;
  return { ...p, markers: p.markers.filter((m) => !gone.has(m.id)) };
}

/** Without what plays files that are not there any more. Everything else keeps its time, so sound and titles still fit. */
export function dropMissing(p: Project, isHere: (mediaId: string) => boolean): Project {
  const stays = (x: { mediaId?: string }) => !x.mediaId || isHere(x.mediaId);
  if ([...p.clips, ...(p.overlays ?? []), ...p.audio].every(stays)) return p;
  return normaliseProject({ ...p, clips: p.clips.filter(stays), audio: p.audio.filter(stays), ...(p.overlays ? { overlays: p.overlays.filter(stays) } : {}) });
}
