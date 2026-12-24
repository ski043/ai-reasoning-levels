// Commands used by buttons, menus and keyboard shortcuts.
import { api, type MediaItem } from './api.ts';
import * as ops from './ops.ts';
import { edit, emit, importFiles, mediaById, refreshMedia, select, state, toast } from './store.ts';
import { frameTime, pause, player, seek } from './engine/player.ts';
import type { Clip, Overlay, Project, Title, TransitionType } from '../../shared/types.ts';
import { itemDuration, itemEnd, projectDuration, sortedClips } from '../../shared/timeline.ts';

const now = () => frameTime(player.time);
const playhead = () => {
  const p = state.project!;
  return Math.round(player.time * p.fps) / p.fps;
};
const selected = () => [...state.selection];

/** Items the command applies to: the selection under the playhead, or the top item there. */
function targetsAt(t: number): ops.Ref[] {
  const p = state.project!;
  const under = ops.itemsAt(p, t);
  const chosen = under.filter((r) => state.selection.has(r));
  if (chosen.length) return chosen;
  const clip = under.filter((r) => r.startsWith('clip:'));
  return clip.length ? clip : under.slice(0, 1);
}

export function split() {
  const t = playhead();
  const targets = targetsAt(t);
  if (!targets.length) return toast('Move the playhead over something to split it');
  const made: ops.Ref[] = [];
  edit('Split', (p) => {
    for (const r of targets) {
      const n = ops.splitItem(p, r, t);
      if (n) made.push(n);
    }
  });
  if (made.length) select(made);
}

export function deleteSelection(ripple = state.magnet) {
  if (!state.selection.size) return;
  const refs = selected();
  edit('Delete', (p) => ops.remove(p, refs, ripple));
  select([]);
}

/** Trims the start or end of the items under the playhead to the playhead. */
export function trimToPlayhead(side: 'start' | 'end') {
  const t = playhead();
  const targets = targetsAt(t);
  if (!targets.length) return;
  edit(side === 'start' ? 'Trim start' : 'Trim end', (p) => {
    for (const r of targets) {
      const right = ops.splitItem(p, r, t);
      if (!right) continue;
      const drop = side === 'start' ? r : right;
      const { kind } = ops.splitRef(r);
      if (side === 'start' && kind === 'clip') {
        const kept = ops.find(p, right);
        kept.fadeIn = ops.find(p, r).fadeIn;
        kept.transition = ops.find(p, r).transition;
      }
      ops.remove(p, [drop], state.magnet);
    }
  });
  if (side === 'start' && state.magnet) {
    const clip = state.project!.clips.find((c) => targets.includes(ops.ref('clip', c.id)));
    seek(clip?.start ?? t);
  }
}

let clipboard: { kind: ops.Kind; item: any }[] = [];

export function copy() {
  const p = state.project!;
  clipboard = selected().map((r) => ({ kind: ops.splitRef(r).kind, item: structuredClone(ops.find(p, r)) })).filter((x) => x.item);
  if (clipboard.length) toast(`Copied ${clipboard.length} item${clipboard.length > 1 ? 's' : ''}`);
}

export function cut() {
  copy();
  deleteSelection();
}

function place(p: Project, entries: typeof clipboard, at: number): ops.Ref[] {
  const made: ops.Ref[] = [];
  const first = Math.min(...entries.map((e) => ops.startOf(e.kind, e.item)));
  for (const { kind, item } of [...entries].sort((a, b) => ops.startOf(a.kind, a.item) - ops.startOf(b.kind, b.item))) {
    const copy = structuredClone(item);
    copy.id = ops.uid();
    const start = at + ops.startOf(kind, item) - first;
    ops.setStart(kind, copy, start);
    if (kind === 'clip') {
      delete copy.transition;
      ops.insertClip(p, copy, start + 1e-3, state.magnet);
    } else {
      const list = ops.listOf(p, kind);
      if (kind === 'audio' || kind === 'overlay') copy.track = ops.freeTrack(list, copy.start, itemEnd(copy), copy.track ?? (kind === 'audio' ? 0 : 1));
      list.push(copy);
    }
    made.push(ops.ref(kind, copy.id));
  }
  return made;
}

export function paste() {
  if (!clipboard.length) return;
  let made: ops.Ref[] = [];
  edit('Paste', (p) => (made = place(p, clipboard, playhead())));
  select(made);
}

export function duplicate() {
  const p = state.project!;
  const entries = selected().map((r) => ({ kind: ops.splitRef(r).kind, item: ops.find(p, r) })).filter((x) => x.item);
  if (!entries.length) return;
  const end = Math.max(...entries.map((e) => ops.endOf(e.kind, e.item)));
  let made: ops.Ref[] = [];
  edit('Duplicate', (p) => (made = place(p, entries, end)));
  select(made);
}

export function selectAll() {
  const p = state.project!;
  const refs: ops.Ref[] = [];
  for (const kind of ['clip', 'audio', 'title', 'overlay', 'caption'] as ops.Kind[]) for (const it of ops.listOf(structuredClone(p), kind)) refs.push(ops.ref(kind, it.id));
  select(refs);
}

/* ---------- adding things ---------- */

/** A fresh project takes its shape and frame rate from the first video added. */
function adoptFormat(p: Project, m: MediaItem) {
  if (p.clips.length || p.overlays?.length || m.type !== 'video' || !m.width || !m.height) return;
  const portrait = m.height > m.width;
  const square = Math.abs(m.width - m.height) < 8;
  const long = Math.max(m.width, m.height) >= 3000 ? 3840 : 1920;
  const short = (long * 9) / 16;
  p.width = square ? short : portrait ? short : long;
  p.height = square ? short : portrait ? long : short;
  if (m.fps) p.fps = m.fps > 45 ? Math.round(m.fps) : Math.abs(m.fps - Math.round(m.fps)) < 0.01 ? Math.round(m.fps) : Number(m.fps.toFixed(3));
}

export type Where = { lane: 'main' | 'overlay' | 'audio'; time: number; track?: number } | undefined;

export function addMedia(items: MediaItem[], where?: Where) {
  if (!items.length || !state.project) return;
  const made: ops.Ref[] = [];
  edit(items.length > 1 ? `Add ${items.length} files` : `Add ${items[0].name}`, (p) => {
    let time = where?.time ?? null;
    for (const m of items) {
      if (m.type === 'audio' || where?.lane === 'audio') {
        if (!m.hasAudio) continue;
        const start = time ?? (p.audio.length ? Math.max(...p.audio.map(itemEnd)) : 0);
        const item = { ...ops.newItem(m, Math.max(0, start)), duck: 0 } as any;
        item.track = ops.freeTrack(p.audio, item.start, itemEnd(item), where?.track ?? 0);
        p.audio.push(item);
        made.push(ops.ref('audio', item.id));
        if (time != null) time = itemEnd(item);
      } else if (where?.lane === 'overlay') {
        const o: Overlay = { ...ops.newItem(m, Math.max(0, time ?? playhead())), kind: 'media', scale: 0.4, x: 0.72, y: 0.28 };
        o.track = ops.freeTrack((p.overlays ??= []), o.start, itemEnd(o), where.track ?? 1);
        p.overlays.push(o);
        made.push(ops.ref('overlay', o.id));
        if (time != null) time = itemEnd(o);
      } else {
        adoptFormat(p, m);
        const clip = ops.newItem(m, 0) as Clip;
        const at = time ?? (p.clips.length ? Math.max(...p.clips.map(itemEnd)) + 1 : 0);
        ops.insertClip(p, clip, at, state.magnet);
        made.push(ops.ref('clip', clip.id));
        if (time != null) time = itemEnd(clip);
      }
    }
  });
  if (made.length) select(made);
}

export async function importAndAdd(files: File[] | FileList, where?: Where) {
  const project = state.project?.id;
  const items = await importFiles(files);
  if (state.project?.id === project) addMedia(items, where);
  else if (items.length) toast('You switched projects: the files are in Media, not on the timeline');
}

export interface TitlePreset { id: string; label: string; make: Partial<Title> }
export const TITLE_PRESETS: TitlePreset[] = [
  { id: 'plain', label: 'Simple', make: { text: 'Your title', y: 0.5, size: 0.09, font: 'inter', shadow: 0.5, animIn: 'fade', animOut: 'fade' } },
  { id: 'big', label: 'Big headline', make: { text: 'BIG NEWS', y: 0.5, size: 0.17, font: 'anton', uppercase: true, strokeWidth: 0.05, animIn: 'pop', animOut: 'fade' } },
  { id: 'lower', label: 'Lower third', make: { text: 'Alex Morgan\nProduct designer', x: 0.24, y: 0.8, size: 0.055, font: 'montserrat', align: 'left', bg: '#111111', bgOpacity: 0.82, animIn: 'slide', animOut: 'slide' } },
  { id: 'subscribe', label: 'Call to action', make: { text: 'SUBSCRIBE', y: 0.82, size: 0.07, font: 'poppins', bg: '#e5262b', bgOpacity: 1, animIn: 'pop', animOut: 'zoom' } },
  { id: 'type', label: 'Typewriter', make: { text: 'Once upon a time…', y: 0.5, size: 0.075, font: 'mono', animIn: 'typewriter', animDuration: 1.4, color: '#b8ffcf' } },
  { id: 'words', label: 'Word by word', make: { text: 'one word at a time', y: 0.5, size: 0.1, font: 'inter-black', animIn: 'words', animDuration: 1.2, strokeWidth: 0.08 } },
  { id: 'elegant', label: 'Elegant', make: { text: 'A quiet morning', y: 0.5, size: 0.1, font: 'playfair', italic: false, color: '#f6ecd9', animIn: 'blur', animOut: 'blur', animDuration: 0.9 } },
  { id: 'hand', label: 'Handwritten', make: { text: 'look at this!', x: 0.7, y: 0.25, size: 0.11, font: 'caveat', color: '#ffe14d', rotation: -8, animIn: 'rise', shadow: 0.7 } },
];

export function addTitle(preset: TitlePreset = TITLE_PRESETS[0], at = playhead()) {
  const t: Title = { id: ops.uid(), text: 'Your title', start: at, end: at + 3, x: 0.5, y: 0.5, size: 0.09, color: '#ffffff', ...preset.make };
  edit('Add title', (p) => p.titles.push(t));
  select([ops.ref('title', t.id)]);
  // Show it fully, past its entrance.
  seek(Math.min(at + (t.animDuration ?? 0.5) + 0.05, projectDuration(state.project!)));
}

export function addElement(kind: Exclude<Overlay['kind'], 'media' | undefined>, at = playhead()) {
  const censor = kind === 'blur' || kind === 'pixelate';
  const o: Overlay = {
    id: ops.uid(), kind, start: at, in: 0, out: 3, volume: 1, fadeIn: 0, fadeOut: 0,
    x: 0.5, y: 0.5, w: censor ? 0.22 : kind === 'arrow' ? 0.22 : 0.24, h: censor ? 0.22 : kind === 'arrow' ? 0.14 : 0.24,
    ...(censor ? { amount: 0.6 } : { fill: kind === 'arrow' ? '#ff3b57' : '#2f8cff', shadow: 0.35 }),
  };
  edit(censor ? 'Add censor area' : 'Add shape', (p) => {
    o.track = ops.freeTrack((p.overlays ??= []), at, at + 3, 1);
    p.overlays.push(o);
  });
  select([ops.ref('overlay', o.id)]);
  seek(at);
}

/** Adds a transition at the selected clip, or at the cut nearest the playhead. */
export function addTransition(type: TransitionType, clipId?: string) {
  const p = state.project!;
  const clips = sortedClips(p);
  if (!clips.length) return toast('Add a clip first');
  let target = clipId ? [clips.find((c) => c.id === clipId)!] : clips.filter((c) => state.selection.has(ops.ref('clip', c.id)));
  if (!target.length) target = [clips.reduce((a, b) => (Math.abs(b.start - player.time) < Math.abs(a.start - player.time) ? b : a))];
  edit('Add transition', (p) => {
    for (const t of target) {
      const c = p.clips.find((x) => x.id === t.id)!;
      c.transition = { type, duration: c.transition?.duration ?? Math.min(0.8, itemDuration(c) / 2) };
    }
  });
  select(target.map((c) => ops.ref('clip', c.id)));
  seek(Math.max(0, target[0].start - 0.4));
}

export function detachAudio() {
  const p = state.project!;
  const clips = p.clips.filter((c) => state.selection.has(ops.ref('clip', c.id)) && !c.muted && mediaById(c.mediaId)?.hasAudio);
  if (!clips.length) return toast('Select a video clip with sound');
  edit('Detach sound', (p) => {
    for (const c of p.clips) {
      if (!clips.some((x) => x.id === c.id)) continue;
      const a = { id: ops.uid(), mediaId: c.mediaId, start: c.start, in: c.in, out: c.out, volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut, speed: c.speed, track: 0 };
      a.track = ops.freeTrack(p.audio, a.start, itemEnd(a), 0);
      p.audio.push(a);
      c.muted = true;
    }
  });
}

export async function freezeFrame(seconds = 2) {
  const p = state.project!;
  const t = now();
  const clip = p.clips.find((c) => t >= c.start && t < itemEnd(c));
  const m = clip && mediaById(clip.mediaId);
  if (!clip || m?.type !== 'video') return toast('Put the playhead on a video clip');
  pause();
  toast('Creating freeze frame…');
  try {
    const image = await api.frame(m.id, Math.min(clip.in + (t - clip.start) * (clip.speed ?? 1), m.duration! - 0.001));
    state.media = [...state.media, image];
    emit();
    edit('Freeze frame', (p) => {
      const c = p.clips.find((x) => x.id === clip.id);
      if (!c) return;
      ops.mainEdit(p, state.magnet, () => {
        const right = ops.splitItem(p, ops.ref('clip', c.id), t);
        const still: Clip = { ...ops.newItem(image, t), out: seconds };
        for (const k of ['fit', 'scale', 'x', 'y', 'rotation', 'look', 'color', 'crop', 'background', 'flipH'] as const) if (c[k] !== undefined) (still as any)[k] = structuredClone(c[k]);
        const after = right ? ops.find(p, right) : null;
        if (after) {
          for (const other of p.clips) if (other.start >= t - 1e-6) other.start += seconds;
        } else {
          still.start = t <= c.start + 1e-3 ? c.start - 1e-4 : itemEnd(c);
        }
        p.clips.push(still);
      });
    });
    void refreshMedia().catch(() => {});
  } catch (e: any) {
    toast(e.message, 'error');
  }
}

export function addMarker() {
  const t = playhead();
  edit('Add marker', (p) => {
    const list = (p.markers ??= []);
    if (!list.some((m) => Math.abs(m.t - t) < 0.5 / p.fps)) list.push({ id: ops.uid(), t, label: `Marker ${list.length + 1}` });
  });
}

export function jumpCut(direction: 1 | -1) {
  const p = state.project!;
  const points = new Set<number>([0, projectDuration(p)]);
  for (const c of p.clips) points.add(c.start).add(itemEnd(c));
  for (const m of p.markers ?? []) points.add(m.t);
  const sorted = [...points].sort((a, b) => a - b);
  const next = direction > 0 ? sorted.find((x) => x > player.time + 1e-3) : [...sorted].reverse().find((x) => x < player.time - 1e-3);
  if (next !== undefined) seek(next);
}

/** Moves the selected items by whole frames. */
export function nudge(frames: number) {
  if (!state.selection.size) return;
  const refs = selected().filter((r) => !(state.magnet && r.startsWith('clip:')));
  if (!refs.length) return toast('Turn off the magnetic timeline to nudge clips');
  edit('Nudge', (p) => {
    for (const r of refs) {
      const { kind } = ops.splitRef(r);
      const it = ops.find(p, r);
      if (it) ops.setStart(kind, it, ops.startOf(kind, it) + frames / p.fps);
    }
    ops.separate(p, refs.find((r) => r.startsWith('clip:'))?.slice(5));
  }, 'nudge');
}

export function setToggle(key: 'magnet' | 'snapping') {
  state[key] = !state[key];
  localStorage.setItem(key === 'magnet' ? 'cutline.magnet' : 'cutline.snap', state[key] ? '1' : '0');
  toast(`${key === 'magnet' ? 'Magnetic timeline' : 'Snapping'} ${state[key] ? 'on' : 'off'}`);
}

export async function saveFrame() {
  const p = state.project!;
  const { renderStill } = await import('./engine/still.ts');
  const blob = await renderStill(p, now());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${p.name || 'frame'} ${now().toFixed(2)}s.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Saved the current frame as a PNG');
}
