// The editor's commands, shared by buttons, menus, drag and drop and keys.
import {
  closeAllGaps, copyItems, deleteItems, detachAudio, duplicateItems, findRef, freeTrack, insertMain, isTitle, mainEnd, newId,
  overlaysOf, pasteItems, snapFrame, splitAt, splitItem, trimItem, type ItemRef,
} from '../shared/ops.ts';
import { clipDuration, clipEnd, frameCount, itemEnd, sortByStart, speedOf } from '../shared/time.ts';
import { TITLE_PRESETS, type TitlePreset } from '../shared/presets.ts';
import type { AudioClip, Clip, ProjectData, Shape, Title, TransitionType } from '../shared/model.ts';
import { api, ApiError, uploadMedia, urls } from './api.ts';
import { edit, endMerge, forgetMedia, get, mediaLookup, redo, select, set, setPrefs, toast, undo } from './store.ts';
import { saveNow, upsertMedia } from './sync.ts';
import { transport } from './engine/transport.ts';

export const IMAGE_SECONDS = 4;

const fps = () => get().data?.fps ?? 30;
export const playhead = () => snapFrame(transport.now(), fps());

// ---------------------------------------------------------------- targets

/** Main clip under the playhead. */
export function clipAt(time: number): Clip | null {
  const d = get().data;
  if (!d) return null;
  return d.clips.find((c) => time >= c.start - 1e-6 && time < clipEnd(c) - 1e-6) ?? null;
}

/** The selection, or else what is under the playhead on the main track. */
export function targets(): ItemRef[] {
  const d = get().data;
  if (!d) return [];
  const selected = get().selection.map((id) => findRef(d, id)).filter((r): r is ItemRef => !!r);
  if (selected.length) return selected;
  const c = clipAt(playhead());
  return c ? [{ kind: 'clip', item: c }] : [];
}

/** Selected video and image clips (main or overlay). */
export function visualTargets(): Clip[] {
  return targets()
    .filter((r) => r.kind === 'clip' || r.kind === 'overlay')
    .map((r) => r.item as Clip);
}

// ---------------------------------------------------------------- history

export function doUndo(): void {
  const label = undo();
  if (label) toast(`Undid ${label.toLowerCase()}`);
}

export function doRedo(): void {
  const label = redo();
  if (label) toast(`Redid ${label.toLowerCase()}`);
}

// ---------------------------------------------------------------- import

let uploadKey = 0;
const queue: (() => Promise<void>)[] = [];
let running = 0;

function runQueue(): void {
  while (running < 3 && queue.length) {
    const job = queue.shift()!;
    running++;
    void job().finally(() => {
      running--;
      runQueue();
    });
  }
}

export interface ImportOptions {
  /** Add to the timeline once uploaded. */
  place?: { time?: number; target?: 'main' | 'overlay' | 'audio'; track?: number };
}

const UNSUPPORTED = /\.(txt|pdf|docx?|xlsx?|zip|rar|7z|exe|dmg|html?|json|js|css)$/i;

export function importFiles(files: File[], opts: ImportOptions = {}): Promise<string[]> {
  const results: Promise<string | null>[] = [];
  let placeAt = opts.place?.time;
  let chain: Promise<unknown> = Promise.resolve();
  for (const file of files) {
    if (UNSUPPORTED.test(file.name)) {
      toast(`"${file.name}" is not a video, sound or image.`, 'error');
      continue;
    }
    if (file.size > 2 * 1024 ** 3) {
      toast(`"${file.name}" is larger than 2 GB.`, 'error');
      continue;
    }
    const key = ++uploadKey;
    set((s) => ({ uploads: [...s.uploads, { key, name: file.name, size: file.size, progress: 0 }] }));
    const patch = (p: Partial<{ progress: number; error: string; abort: () => void }>) =>
      set((s) => ({ uploads: s.uploads.map((u) => (u.key === key ? { ...u, ...p } : u)) }));
    const result = new Promise<string | null>((resolve) => {
      queue.push(async () => {
        if (!get().uploads.some((u) => u.key === key)) return resolve(null);
        const handle = uploadMedia(file, file.name, (progress) => patch({ progress }));
        patch({ abort: handle.abort });
        try {
          const media = await handle.done;
          upsertMedia(media);
          set((s) => ({ uploads: s.uploads.filter((u) => u.key !== key) }));
          resolve(media.id);
        } catch (err) {
          const message = (err as ApiError).message;
          if (message === 'Upload cancelled.') set((s) => ({ uploads: s.uploads.filter((u) => u.key !== key) }));
          else {
            patch({ error: message, progress: 1 });
            toast(`${file.name}: ${message}`, 'error');
          }
          resolve(null);
        }
      });
    });
    results.push(result);
    // Place files on the timeline in the order they were chosen.
    if (opts.place) {
      chain = chain.then(async () => {
        const id = await result;
        if (!id) return;
        const end = addMediaToTimeline(id, { ...opts.place, time: placeAt });
        if (end != null && placeAt != null) placeAt = end;
      });
    }
  }
  runQueue();
  return Promise.all(results).then((ids) => ids.filter((id): id is string => !!id));
}

export function pickFiles(accept = 'video/*,audio/*,image/*,.mkv,.mov,.heic,.heif,.m4a,.flac,.ogg,.opus'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = accept;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

// ---------------------------------------------------------------- adding

/**
 * Matches an empty project to the first video put into it, as phones record
 * sideways and upright. A frame someone chose stays as it is.
 */
function adoptFormat(d: ProjectData, mediaId: string): boolean {
  const m = get().media[mediaId];
  if (!m || m.type !== 'video' || d.clips.length || d.overlays?.length || !m.width || !m.height) return false;
  if (d.formatChosen || d.width !== 1920 || d.height !== 1080 || d.fps !== 30) return false;
  const portrait = m.height > m.width;
  const square = Math.abs(m.width / m.height - 1) < 0.02;
  const [w, h] = square ? [1080, 1080] : portrait ? [1080, 1920] : m.width >= 3840 ? [3840, 2160] : [1920, 1080];
  const rates = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
  const own = m.fps ?? 30;
  const nearest = rates.reduce((best, r) => (Math.abs(r - own) < Math.abs(best - own) ? r : best), rates[0]);
  const rate = Math.abs(nearest - own) < 0.05 ? nearest : d.fps;
  if (w === d.width && h === d.height && rate === d.fps) return false;
  d.width = w;
  d.height = h;
  d.fps = rate;
  return true;
}

function newClip(mediaId: string): Clip | null {
  const m = get().media[mediaId];
  if (!m) return null;
  const out = m.type === 'image' ? IMAGE_SECONDS : (m.duration ?? 1);
  return { id: newId('c'), mediaId, start: 0, in: 0, out, volume: 1, fadeIn: 0, fadeOut: 0, name: m.name };
}

/**
 * Puts a media item on the timeline. Without a time, video goes to the end of
 * the main track and sound starts at the playhead. Returns where it ends.
 */
export function addMediaToTimeline(mediaId: string, opts: { time?: number; target?: 'main' | 'overlay' | 'audio'; track?: number } = {}): number | null {
  const m = get().media[mediaId];
  const d = get().data;
  if (!m || !d) return null;
  const clip = newClip(mediaId)!;
  const target = opts.target ?? (m.type === 'audio' ? 'audio' : 'main');
  let end: number | null = null;

  if (target === 'audio') {
    if (!m.hasAudio) {
      toast(`"${m.name}" has no sound.`, 'error');
      return null;
    }
    const start = snapFrame(opts.time ?? playhead(), d.fps);
    edit('Add sound', (p) => {
      const track = freeTrack(p.audio, start, start + clipDuration(clip), opts.track ?? 0);
      p.audio.push({ ...clip, start, track, ...(m.duration && m.duration > 30 ? { tag: 'music' } : {}) });
    }, { selection: [clip.id] });
    end = start + clipDuration(clip);
  } else if (m.type === 'audio') {
    return addMediaToTimeline(mediaId, { ...opts, target: 'audio' });
  } else if (target === 'overlay') {
    const start = snapFrame(opts.time ?? playhead(), d.fps);
    edit('Add overlay', (p) => {
      const list = overlaysOf(p);
      const track = freeTrack(list, start, start + clipDuration(clip), Math.max(1, opts.track ?? 1));
      list.push({ ...clip, start, track, transform: { x: 0, y: 0, scale: 0.5, rotation: 0 } });
    }, { selection: [clip.id] });
    end = start + clipDuration(clip);
  } else {
    let adopted = false;
    edit('Add clip', (p) => {
      adopted = adoptFormat(p, mediaId);
      const c = { ...clip };
      const time = opts.time ?? mainEnd(p);
      insertMain(p, [c], time, get().prefs.magnetic);
    }, { selection: [clip.id] });
    const placed = get().data!.clips.find((c) => c.id === clip.id);
    end = placed ? clipEnd(placed) : null;
    if (adopted) {
      const now = get().data!;
      toast(`Project set to ${now.width}×${now.height}, ${now.fps} fps to match your video.`);
    }
    if (placed && !transport.playing) transport.seek(placed.start);
  }
  return end;
}

export function addTitle(preset: TitlePreset = TITLE_PRESETS[0], time = playhead()): void {
  const d = get().data;
  if (!d) return;
  const id = newId('t');
  const start = snapFrame(time, d.fps);
  const end = snapFrame(start + preset.duration, d.fps);
  edit('Add title', (p) => {
    const track = freeTrack(p.titles, start, end, 0);
    p.titles.push({ ...preset.style, id, text: preset.sample, start, end, track });
  }, { selection: [id] });
  transport.pause();
  // Show it fully animated in.
  const settled = start + Math.min((end - start) / 2, preset.style.animIn?.duration ?? 0.1);
  transport.seek(Math.max(transport.now(), settled) >= end || transport.now() < settled ? settled : transport.now());
}

export function addShape(shape: Shape, color = '#ff7a45'): void {
  const d = get().data;
  if (!d) return;
  const id = newId('s');
  const start = playhead();
  const end = snapFrame(start + 3, d.fps);
  edit('Add shape', (p) => {
    const track = freeTrack(p.titles, start, end, 0);
    p.titles.push({ id, text: '', start, end, x: 0.5, y: 0.5, size: 0.05, color, track, shape, animIn: { type: 'fade', duration: 0.2 } });
  }, { selection: [id] });
}

// ---------------------------------------------------------------- timeline commands

export function splitAtPlayhead(): void {
  const t = playhead();
  const ids = get().selection;
  let created: string[] = [];
  edit('Split', (p) => {
    created = splitAt(p, t, ids, mediaLookup);
  });
  if (!created.length) toast('Move the playhead inside a clip to split it.');
  else if (ids.length) select(created);
}

export function deleteSelection(ripple = get().prefs.magnetic): void {
  const s = get();
  if (s.transitionSelected) {
    const id = s.transitionSelected;
    edit('Remove transition', (p) => {
      const c = p.clips.find((x) => x.id === id);
      if (c) delete c.transition;
    });
    set({ transitionSelected: null });
    return;
  }
  let ids = s.selection;
  if (!ids.length) {
    const c = clipAt(playhead());
    if (!c) return;
    ids = [c.id];
  }
  edit('Delete', (p) => deleteItems(p, ids, ripple), { selection: [] });
}

/** Q and W: cut away everything before / after the playhead. */
export function trimToPlayhead(side: 'start' | 'end'): void {
  const t = playhead();
  const list = targets().filter((r) => t > r.item.start + 1e-6 && t < itemEnd(r.item) - 1e-6);
  if (!list.length) {
    toast('Move the playhead inside a clip first.');
    return;
  }
  const magnetic = get().prefs.magnetic;
  const moveTo = new Map<string, number>();
  edit(side === 'start' ? 'Trim start' : 'Trim end', (p) => {
    for (const r of list) {
      moveTo.set(r.item.id, r.item.start);
      trimItem(p, r.item.id, side, t, { magnetic, media: mediaLookup });
    }
  });
  if (side === 'start' && magnetic && list.some((r) => r.kind === 'clip')) {
    transport.seek(Math.min(...list.filter((r) => r.kind === 'clip').map((r) => r.item.start)));
  }
}

export function copySelection(cut = false): void {
  const d = get().data;
  const ids = targets().map((r) => r.item.id);
  if (!d || !ids.length) return;
  set({ clipboard: copyItems(d, ids) });
  if (cut) edit('Cut', (p) => deleteItems(p, ids, get().prefs.magnetic), { selection: [] });
  else toast(`Copied ${ids.length === 1 ? '1 item' : `${ids.length} items`}`);
}

export function paste(): void {
  const clipboard = get().clipboard;
  if (!clipboard) return;
  let ids: string[] = [];
  edit('Paste', (p) => {
    ids = pasteItems(p, clipboard, playhead(), get().prefs.magnetic);
  });
  select(ids);
}

export function duplicate(): void {
  const ids = targets().map((r) => r.item.id);
  if (!ids.length) return;
  let created: string[] = [];
  edit('Duplicate', (p) => {
    created = duplicateItems(p, ids, get().prefs.magnetic);
  });
  select(created);
}

export function selectAll(): void {
  const d = get().data;
  if (!d) return;
  select([...d.clips, ...(d.overlays ?? []), ...d.audio, ...d.titles].map((i) => i.id));
}

export function nudge(frames: number): void {
  const ids = get().selection;
  if (!ids.length) return;
  const d = get().data!;
  const delta = frames / d.fps;
  edit('Nudge', (p) => {
    for (const id of ids) {
      const r = findRef(p, id);
      if (!r) continue;
      if (r.kind === 'clip') {
        const c = r.item as Clip;
        const sorted = sortByStart(p.clips);
        const i = sorted.findIndex((x) => x.id === id);
        const prev = sorted[i - 1];
        const next = sorted[i + 1];
        const start = snapFrame(c.start + delta, p.fps);
        if (start < 0 || (prev && start < clipEnd(prev) - 1e-6) || (next && start + clipDuration(c) > next.start + 1e-6)) continue;
        c.start = start;
      } else if (isTitle(r.item)) {
        const t = r.item as Title;
        const start = Math.max(0, snapFrame(t.start + delta, p.fps));
        t.end = snapFrame(start + (t.end - t.start), p.fps);
        t.start = start;
      } else r.item.start = Math.max(0, snapFrame(r.item.start + delta, p.fps));
    }
  }, { merge: `nudge-${ids.join()}` });
}

export function detachSelectionAudio(): void {
  const clips = visualTargets();
  let made = 0;
  edit('Detach sound', (p) => {
    for (const c of clips) if (detachAudio(p, c.id, mediaLookup)) made++;
  });
  if (!made) toast('There is no sound to detach here.');
}

/** A still of the frame under the playhead, held for two seconds. */
export async function freezeFrame(): Promise<void> {
  const d = get().data;
  const t = playhead();
  const clip = clipAt(t);
  const m = clip && get().media[clip.mediaId];
  if (!d || !clip || !m || m.type !== 'video') {
    toast('Put the playhead on a video clip to freeze a frame.');
    return;
  }
  transport.pause();
  try {
    const local = (t - clip.start) * (clip.speed ?? 1);
    const source = clip.reversed ? clip.out - local - 1 / (m.fps ?? 30) : clip.in + local;
    const res = await fetch(urls.still(m.id, source));
    if (!res.ok) throw new Error('Could not take the frame.');
    const blob = await res.blob();
    const media = await uploadMedia(blob, `${m.name.replace(/\.[^.]+$/, '')} still.png`, () => {}).done;
    upsertMedia(media);
    const still: Clip = {
      id: newId('c'), mediaId: media.id, start: t, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, name: 'Freeze frame',
    };
    for (const k of ['fit', 'transform', 'crop', 'color', 'look', 'backdrop'] as const) {
      if (clip[k] !== undefined) (still as unknown as Record<string, unknown>)[k] = clip[k];
    }
    edit('Freeze frame', (p) => {
      const onMain = p.clips.find((c) => c.id === clip.id);
      if (!onMain) return;
      if (t > onMain.start + 1e-6) splitItem(p, clip.id, t, mediaLookup);
      const at = sortByStart(p.clips).find((c) => c.start >= t - 1e-6);
      if (at) {
        const shift = clipDuration(still);
        for (const c of p.clips) if (c.start >= t - 1e-6) c.start = snapFrame(c.start + shift, p.fps);
        for (const list of [p.overlays ?? [], p.audio]) for (const c of list) if (c.start >= t - 1e-6) c.start = snapFrame(c.start + shift, p.fps);
        for (const c of p.titles) if (c.start >= t - 1e-6) (c.start += shift), (c.end += shift);
      }
      still.start = t;
      p.clips.push(still);
      p.clips.sort((a, b) => a.start - b.start);
    }, { selection: [still.id] });
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}

export function addMarker(): void {
  const t = playhead();
  edit('Marker', (p) => {
    const list = (p.markers ??= []);
    const i = list.findIndex((m) => Math.abs(m.time - t) < 0.5 / p.fps);
    if (i >= 0) list.splice(i, 1);
    else {
      list.push({ id: newId('m'), time: t, label: '' });
      list.sort((a, b) => a.time - b.time);
    }
  });
}

/**
 * Puts a marker on every beat of a piece of music, where the beat is heard on
 * the timeline, so that cuts can be snapped to it. Asking again removes them.
 */
export async function markBeats(id: string): Promise<void> {
  const current = () => {
    const d = get().data;
    return d ? (findRef(d, id)?.item as AudioClip | undefined) : undefined;
  };
  const item = current();
  if (!item) return;
  const inside = (t: number, it: AudioClip) => t >= it.start - 0.02 && t < it.start + clipDuration(it) - 0.02;
  if (get().data!.markers?.some((m) => m.label === 'Beat' && inside(m.time, item))) {
    edit('Remove beat markers', (p) => {
      p.markers = p.markers!.filter((m) => m.label !== 'Beat' || !inside(m.time, item));
    });
    return;
  }
  try {
    const { beats } = await api.beats(item.mediaId);
    const now = current(); // the clip may have been moved meanwhile
    if (!now) return;
    const times = beats.map((b) => now.start + (now.reversed ? now.out - b : b - now.in) / speedOf(now)).filter((t) => inside(t, now));
    if (!times.length) return void toast('No steady beat was found in this sound.', 'error');
    edit('Mark the beat', (p) => {
      const list = (p.markers ??= []);
      for (const time of times) list.push({ id: newId('m'), time: snapFrame(Math.max(0, time), p.fps), label: 'Beat' });
      list.sort((x, y) => x.time - y.time);
    });
    toast(`Marked ${times.length} beats. Clips snap to them.`);
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}

/** Up and down arrows: jump between cuts, markers and title edges. */
export function jumpToCut(direction: 1 | -1): void {
  const d = get().data;
  if (!d) return;
  const points = new Set<number>([0, frameCount(d) / d.fps]);
  for (const c of d.clips) points.add(c.start).add(clipEnd(c));
  for (const m of d.markers ?? []) points.add(m.time);
  for (const id of get().selection) {
    const r = findRef(d, id);
    if (r) points.add(r.item.start).add(itemEnd(r.item));
  }
  const sorted = [...points].sort((a, b) => a - b);
  const t = transport.now();
  const eps = 0.5 / d.fps;
  const next = direction > 0 ? sorted.find((p) => p > t + eps) : [...sorted].reverse().find((p) => p < t - eps);
  if (next !== undefined) {
    transport.pause();
    transport.seek(next);
  }
}

export function applyTransition(type: TransitionType, duration = 0.6): void {
  const d = get().data;
  if (!d) return;
  const clips = sortByStart(d.clips);
  const s = get();
  let ids: string[] = [];
  if (s.transitionSelected) ids = [s.transitionSelected];
  else if (s.selection.length) ids = clips.filter((c) => s.selection.includes(c.id)).map((c) => c.id);
  if (!ids.length) {
    // The cut closest to the playhead.
    const t = transport.now();
    let best: Clip | null = null;
    for (let i = 1; i < clips.length; i++) {
      if (Math.abs(clipEnd(clips[i - 1]) - clips[i].start) > 1.5 / d.fps) continue;
      if (!best || Math.abs(clips[i].start - t) < Math.abs(best.start - t)) best = clips[i];
    }
    if (best) ids = [best.id];
  }
  const usable = ids.filter((id) => {
    const i = clips.findIndex((c) => c.id === id);
    return i > 0 && Math.abs(clipEnd(clips[i - 1]) - clips[i].start) <= 1.5 / d.fps;
  });
  if (!usable.length) {
    toast('Transitions go between two clips that touch. Select the second clip.');
    return;
  }
  edit('Transition', (p) => {
    for (const c of p.clips) if (usable.includes(c.id)) c.transition = { type, duration: c.transition?.duration ?? duration };
  });
  set({ transitionSelected: usable.length === 1 ? usable[0] : null });
  const first = clips.find((c) => c.id === usable[0])!;
  transport.pause();
  transport.seek(first.start - 0.3);
  void transport.play(1).then(() => window.setTimeout(() => transport.pause(), 900));
}

export function addTransitionsEverywhere(type: TransitionType, duration = 0.5): void {
  const d = get().data;
  if (!d) return;
  edit('Transitions on all cuts', (p) => {
    const clips = sortByStart(p.clips);
    for (let i = 1; i < clips.length; i++) {
      if (Math.abs(clipEnd(clips[i - 1]) - clips[i].start) <= 1.5 / p.fps) clips[i].transition = { type, duration };
    }
  });
}

export function toggleMagnetic(): void {
  const magnetic = !get().prefs.magnetic;
  setPrefs({ magnetic });
  toast(magnetic ? 'Magnetic timeline on: clips close up by themselves.' : 'Magnetic timeline off: clips stay where you put them.');
}

export function closeGaps(): void {
  edit('Close gaps', (p) => closeAllGaps(p));
}

export function toggleSnapping(): void {
  setPrefs({ snapping: !get().prefs.snapping });
}

export function toggleSkimming(): void {
  const skimming = !get().prefs.skimming;
  setPrefs({ skimming });
  if (!skimming) transport.setSkim(null);
  toast(skimming ? 'Skimming on: hover the timeline to preview.' : 'Skimming off.');
}

/** Ends a drag so the next change is a new undo step. */
export function commitGesture(): void {
  endMerge();
}

/** New text for a title. Caption word timings are kept or spread out anew. */
export function setTitleText(id: string, text: string): void {
  edit('Edit text', (p) => {
    const t = p.titles.find((x) => x.id === id);
    if (!t) return;
    if (t.words) {
      const parts = text.split(/\s+/).filter(Boolean);
      if (parts.length === t.words.length) t.words.forEach((w, i) => (w.text = parts[i]));
      else {
        const first = t.words[0]?.t ?? 0;
        const last = t.words.at(-1);
        const span = (last ? last.t + last.d : t.end - t.start) - first;
        const chars = parts.reduce((n, w) => n + w.length + 1, 0) || 1;
        let at = first;
        t.words = parts.map((word) => {
          const d = (span * (word.length + 1)) / chars;
          const out = { t: Math.round(at * 1000) / 1000, d: Math.round(d * 1000) / 1000, text: word };
          at += d;
          return out;
        });
      }
    }
    t.text = text;
  }, { merge: `text-${id}` });
}

export async function removeMedia(id: string): Promise<void> {
  const d = get().data;
  if (d && [...d.clips, ...(d.overlays ?? []), ...d.audio].some((c) => c.mediaId === id)) {
    toast(`"${get().media[id]?.name ?? 'This file'}" is used in this project. Remove it from the timeline first.`, 'error');
    return;
  }
  try {
    // The server only knows what was saved.
    await saveNow();
    await api.deleteMedia(id);
    forgetMedia(id);
    set((s) => {
      const media = { ...s.media };
      delete media[id];
      return { media };
    });
  } catch (err) {
    toast((err as Error).message, 'error');
  }
}
