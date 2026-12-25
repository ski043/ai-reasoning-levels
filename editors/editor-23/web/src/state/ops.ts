// Timeline editing operations. They mutate a project draft (the store clones it first)
// and never touch anything outside it, so every one of them is undoable.
//
// Rules every operation follows:
//  - items on a locked track are never changed or moved, also not by ripple edits;
//  - the main track never overlaps itself; editor-made overlay and sound lanes do not either;
//  - "connected" items (titles, B-roll, effects, captions) travel with the main clip under
//    them, while long beds (music, a watermark over the whole video) belong to the timeline;
//  - music that runs on (copies back to back, a looped bed) stays back to back through every
//    edit that moves footage, and two pieces of it never end up on top of each other.
import { soundSourceId } from '../../../shared/audio/items.ts';
import { clipDuration, clipEnd, keyframeValue, speedOf } from '../../../shared/timeline.ts';
import type {
  AudioClip, Caption, CaptionWord, Clip, ExtraSound, Keyframes, Marker, MediaItem, OverlayClip, ProjectData, Shape, TimedSound, Title, TrackFlags,
  Transition,
} from '../../../shared/types.ts';

export type ItemKind = 'clip' | 'overlay' | 'audio' | 'title' | 'caption' | 'shape';
export type AnyItem = Clip | OverlayClip | AudioClip | Title | Caption | Shape;
export type Found =
  | { kind: 'clip'; item: Clip }
  | { kind: 'overlay'; item: OverlayClip }
  | { kind: 'audio'; item: AudioClip }
  | { kind: 'title'; item: Title }
  | { kind: 'caption'; item: Caption }
  | { kind: 'shape'; item: Shape };

export type MediaById = Record<string, MediaItem | undefined>;

export const DEFAULT_IMAGE_SECONDS = 4;
export const DEFAULT_TITLE_SECONDS = 3;
export const DEFAULT_TRANSITION_SECONDS = 0.5;

export function uid(prefix = 'i'): string {
  return prefix + Math.random().toString(36).slice(2, 10);
}

const LISTS: [ItemKind, keyof ProjectData][] = [
  ['clip', 'clips'], ['overlay', 'overlays'], ['audio', 'audio'], ['title', 'titles'], ['caption', 'captions'], ['shape', 'shapes'],
];

/** the list of a kind, created when missing (only call this when adding to it) */
function listOf(p: ProjectData, kind: ItemKind): AnyItem[] {
  const key = LISTS.find((l) => l[0] === kind)![1];
  return ((p as any)[key] ??= []);
}

export function allItems(p: ProjectData): Found[] {
  const out: Found[] = [];
  for (const [kind, key] of LISTS) for (const item of ((p as any)[key] ?? []) as AnyItem[]) out.push({ kind, item } as Found);
  return out;
}

export function findItem(p: ProjectData, id: string): Found | null {
  for (const [kind, key] of LISTS) {
    const item = (((p as any)[key] ?? []) as AnyItem[]).find((x) => x.id === id);
    if (item) return { kind, item } as Found;
  }
  return null;
}

export const isTimed = (kind: ItemKind) => kind === 'clip' || kind === 'overlay' || kind === 'audio';

export function itemStart(f: Found): number {
  return f.item.start;
}
export function itemEnd(f: Found): number {
  return isTimed(f.kind) ? clipEnd(f.item as Clip) : (f.item as Title).end;
}

/** shortest item the editor makes: one frame */
export const minLength = (p: ProjectData) => 1 / p.fps;

/** times are snapped to the frame grid and stored with microsecond precision */
export function snapFrame(p: ProjectData, t: number): number {
  return Math.round((Math.round(t * p.fps) / p.fps) * 1e6) / 1e6;
}
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function mainEnd(p: ProjectData): number {
  return p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

function sortMain(p: ProjectData) {
  p.clips.sort((a, b) => a.start - b.start);
}

/**
 * What runs after every edit. A main track that overlaps itself cannot be saved, so the
 * overlapping clip is shortened (by less than a frame) or else the next one moves along.
 * Music that fills the video follows its new length (see keepFills).
 */
export function healMain(p: ProjectData): void {
  healOverlaps(p);
  keepFills(p);
}

function healOverlaps(p: ProjectData): void {
  const clips = [...p.clips].sort((a, b) => a.start - b.start);
  for (let i = 1; i < clips.length; i++) {
    const prev = clips[i - 1], c = clips[i];
    const over = clipEnd(prev) - c.start;
    if (over <= 5e-4) continue;
    if (over < 1 / p.fps + 1e-4 && clipDuration(prev) - over >= 0.5 / p.fps) {
      prev.out = round6(prev.out - over * speedOf(prev));
      clampFades(prev);
    } else c.start = round6(clipEnd(prev));
  }
}

// ------------------------------------------------------------------ tracks

/** key of an item's track in `project.tracks` */
export function trackKey(f: Found): string {
  if (f.kind === 'clip') return 'main';
  if (f.kind === 'overlay') return `overlay-${f.item.track}`;
  if (f.kind === 'audio') return `audio-${f.item.track ?? 0}`;
  if (f.kind === 'title') return 'titles';
  if (f.kind === 'caption') return 'captions';
  return 'shapes';
}

export const isLockedKey = (p: ProjectData, key: string) => !!p.tracks?.[key]?.locked;
export const isLocked = (p: ProjectData, f: Found) => isLockedKey(p, trackKey(f));

export function setTrackFlag(p: ProjectData, key: string, flag: keyof TrackFlags, value: boolean) {
  const flags: TrackFlags = { ...p.tracks?.[key] };
  if (value) flags[flag] = true;
  else delete flags[flag];
  const tracks = { ...p.tracks };
  if (Object.keys(flags).length) tracks[key] = flags;
  else delete tracks[key];
  if (Object.keys(tracks).length) p.tracks = tracks;
  else delete p.tracks;
}

/** items of the lane an overlay or sound sits on, or of the main track */
function laneMates(p: ProjectData, f: Found): (Clip | OverlayClip | AudioClip)[] {
  if (f.kind === 'clip') return p.clips.filter((x) => x.id !== f.item.id);
  if (f.kind === 'overlay') return (p.overlays ?? []).filter((x) => x.id !== f.item.id && x.track === f.item.track);
  if (f.kind === 'audio') return p.audio.filter((x) => x.id !== f.item.id && (x.track ?? 0) === (f.item.track ?? 0));
  return [];
}

const overlaps = (items: { start: number; in: number; out: number; speed?: number }[], start: number, dur: number) =>
  items.some((c) => start < clipEnd(c) - 1e-4 && start + dur > c.start + 1e-4);

/**
 * The first lane from `wanted` upwards that is unlocked and has room for [start, start + dur].
 * Overlay lanes count from 1, sound lanes from 0.
 */
export function freeLane(p: ProjectData, kind: 'overlay' | 'audio', wanted: number, start: number, dur: number, except: string[] = []): number {
  const min = kind === 'overlay' ? 1 : 0;
  let lane = Math.max(min, Math.round(wanted));
  for (;;) {
    const list: (OverlayClip | AudioClip)[] = kind === 'overlay' ? (p.overlays ?? []) : p.audio;
    const mates = list.filter((x) => !except.includes(x.id) && (x.track ?? min) === lane);
    if (!isLockedKey(p, `${kind}-${lane}`) && !overlaps(mates, start, dur)) return lane;
    lane++;
  }
}

/** after a ripple, an item that ran into a stationary neighbour moves to a free lane */
function settleLanes(p: ProjectData) {
  for (const kind of ['overlay', 'audio'] as const) {
    const list: (OverlayClip | AudioClip)[] = kind === 'overlay' ? (p.overlays ?? []) : p.audio;
    const first = kind === 'overlay' ? 1 : 0;
    const ends = new Map<number, number>();
    for (const item of [...list].sort((a, b) => a.start - b.start)) {
      const lane = item.track ?? first;
      if (item.start < (ends.get(lane) ?? 0) - 1e-3 && !isLockedKey(p, `${kind}-${lane}`)) {
        item.track = freeLane(p, kind, lane, item.start, clipDuration(item), [item.id]);
      }
      const now = item.track ?? first;
      ends.set(now, Math.max(ends.get(now) ?? 0, clipEnd(item)));
    }
  }
}

// ------------------------------------------------------------------ shifting and ripple

function shiftItem(f: Found, delta: number) {
  f.item.start = round6(Math.max(0, f.item.start + delta));
  if (!isTimed(f.kind)) {
    const t = f.item as Title;
    t.end = round6(Math.max(t.start + 0.01, t.end + delta));
  }
  if (f.kind === 'caption') {
    for (const w of f.item.words ?? []) {
      w.start = round6(Math.max(0, w.start + delta));
      w.end = round6(Math.max(0, w.end + delta));
    }
  }
}

/**
 * Long items that start over one clip but belong to the whole video: music beds, and
 * titles, shapes or pictures that begin with the video and run past its first clip.
 */
export function isBed(f: Found, hostEnd: number): boolean {
  if (f.kind === 'clip' || f.kind === 'caption') return false;
  // music that repeats to the end of the video is one long piece, whichever repeat this is
  if (f.kind === 'audio' && (f.item as AudioClip).fill) return true;
  if (itemEnd(f) <= hostEnd + 0.5) return false;
  if (f.kind === 'audio') return f.item.role !== 'voice' && f.item.role !== 'sfx';
  return f.item.start <= 0.05;
}

/** open a hole of `dur` seconds at `at`: everything starting at or after it moves right */
export function rippleInsert(p: ProjectData, at: number, dur: number, exceptId?: string) {
  if (!(dur > 1e-9)) return;
  // a caption across the seam is cut so that it does not run over the new material
  for (const c of [...(p.captions ?? [])]) {
    if (c.start < at - 1e-4 && c.end > at + 1e-4) splitItem(p, {}, c.id, at, true);
  }
  const host = p.clips.find((c) => c.id !== exceptId && Math.abs(c.start - at) < 0.05);
  const hostEnd = host ? clipEnd(host) : at;
  const links = musicLinks(p);
  for (const f of allItems(p)) {
    if (f.item.id === exceptId || isLocked(p, f)) continue;
    if (at <= 0.05 && f.item.start <= 0.05 && isBed(f, hostEnd)) {
      // stays at the start of the video; text and graphics keep covering the same footage
      if (!isTimed(f.kind)) (f.item as Title).end = round6((f.item as Title).end + dur);
      continue;
    }
    if (f.item.start >= at - 1e-4) shiftItem(f, dur);
  }
  for (const m of p.markers ?? []) if (m.t >= at - 1e-4 && at > 0.05) m.t = round6(m.t + dur);
  rejoin(p, links);
  settleLanes(p);
  settleCaptions(p);
}

const joinWords = (words: CaptionWord[]) => words.map((w) => w.text).join(' ');

/** removes the words spoken in [s, e] and moves the later ones up */
function cutWords(c: Caption, s: number, e: number) {
  if (!c.words?.length) return;
  const kept = c.words.filter((w) => !(w.start >= s - 1e-4 && w.start < e - 1e-4));
  const changed = kept.length !== c.words.length;
  for (const w of kept) {
    if (w.start >= e - 1e-4) {
      w.start = round6(w.start - (e - s));
      w.end = round6(w.end - (e - s));
    } else if (w.end > s) w.end = round6(s);
  }
  c.words = kept;
  if (changed && kept.length) c.text = joinWords(kept);
}

/** captions are one line of text: where one has to go to lie next to the others, not on them */
const asSpan = (c: Caption) => ({ start: c.start, in: 0, out: c.end - c.start });

/**
 * A pasted or duplicated caption takes the first free time from where it was meant to go,
 * shortened to fit in front of the next one.
 */
function captionSlot(p: ProjectData, c: Caption) {
  const others = (p.captions ?? []).filter((x) => x.id !== c.id).sort((a, b) => a.start - b.start);
  const length = c.end - c.start;
  const least = Math.min(length, 0.5);
  let start = c.start;
  for (const o of others) {
    if (o.end <= start + 1e-4) continue;
    if (o.start - start >= least - 1e-4) break;
    start = o.end;
  }
  const next = others.find((o) => o.start >= start - 1e-4)?.start ?? Infinity;
  const delta = round6(start - c.start);
  c.start = round6(start);
  c.end = round6(Math.min(next, start + length));
  if (!c.words?.length) return;
  for (const w of c.words) {
    w.start = round6(w.start + delta);
    w.end = round6(Math.min(c.end, w.end + delta));
  }
  const kept = c.words.filter((w) => w.start < c.end - 1e-4);
  if (kept.length !== c.words.length && kept.length) c.text = joinWords(kept);
  c.words = kept;
}

/** after clips were rearranged, a caption that ran into the next one is cut short */
function settleCaptions(p: ProjectData) {
  if (isLockedKey(p, 'captions') || !p.captions?.length) return;
  const list = [...p.captions].sort((a, b) => a.start - b.start);
  for (let i = 1; i < list.length; i++) {
    const prev = list[i - 1], next = list[i];
    if (prev.end <= next.start + 1e-4) continue;
    prev.end = round6(Math.max(prev.start + 0.01, next.start));
    if (prev.end <= next.start) continue;
    next.start = prev.end;
    next.end = round6(Math.max(next.end, next.start + 0.01));
  }
}

// ------------------------------------------------------------------ captions follow their footage

/** where the picture and the sound end; titles, graphics and captions do not count */
export function footageEnd(p: ProjectData): number {
  return [...p.clips, ...(p.overlays ?? []), ...p.audio].reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

/** captions that lie wholly after the last picture and sound: somebody put them there */
export function captionsPastEnd(p: ProjectData): Set<string> {
  const end = footageEnd(p);
  return new Set((p.captions ?? []).filter((c) => c.start >= end - 1e-3).map((c) => c.id));
}

/**
 * Captions never make the video longer on their own: what hangs over the end of the last
 * picture or sound is cut off, and words with it. Those in `keep` already lay wholly past
 * the end before the edit (see captionsPastEnd) and stay. With `only`, just those captions
 * are looked at (new ones), and there only what carries spoken words is touched.
 */
export function fitCaptions(p: ProjectData, o: { keep?: ReadonlySet<string>; only?: ReadonlySet<string> } = {}): void {
  if (!p.captions?.length || isLockedKey(p, 'captions')) return;
  const end = round6(footageEnd(p));
  if (!(end > 0)) return;
  p.captions = p.captions.filter((c) => {
    if (o.only && (!o.only.has(c.id) || !c.words?.length)) return true;
    if (c.start >= end - 1e-3) return !!o.keep?.has(c.id);
    if (c.end > end + 1e-6) c.end = end;
    if (c.words?.length) {
      const kept = c.words.filter((w) => w.start < c.end - 1e-3);
      for (const w of kept) if (w.end > c.end) w.end = c.end;
      if (kept.length !== c.words.length && kept.length) {
        c.words = kept;
        c.text = joinWords(kept);
      }
    }
    return true;
  });
}

/** whether an item may be what captions were transcribed from */
function speaks(f: Found, media?: MediaById): boolean {
  if (f.kind === 'audio') return !f.item.muted && f.item.role !== 'music' && f.item.role !== 'sfx';
  if (f.kind !== 'clip' && f.kind !== 'overlay') return false;
  return !f.item.muted && (!!f.item.soundFrom || media?.[f.item.mediaId]?.type !== 'image');
}

/**
 * [s, e] no longer plays what it played (an item was deleted or trimmed and nothing moved
 * up): the words spoken there go, unless something else is still speaking at that moment.
 */
function dropSpeech(p: ProjectData, s: number, e: number, media?: MediaById): void {
  if (e - s <= 1e-4 || !p.captions?.length || isLockedKey(p, 'captions')) return;
  const speakers = allItems(p).filter((f) => speaks(f, media));
  const gone = (t: number) => t >= s - 1e-4 && t < e - 1e-4 && !speakers.some((f) => t >= f.item.start - 1e-4 && t < itemEnd(f) - 1e-4);
  p.captions = p.captions.filter((c) => {
    if (c.end <= s + 1e-4 || c.start >= e - 1e-4) return true;
    const starts = gone(c.start), ends = gone(c.end - 1e-3);
    if (c.words?.length) {
      const kept = c.words.filter((w) => !gone((w.start + w.end) / 2));
      if (!kept.length) return false;
      if (kept.length !== c.words.length) {
        c.words = kept;
        c.text = joinWords(kept);
      }
    } else if (starts && ends) return false;
    if (starts && !ends) c.start = round6(Math.min(e, c.end - 0.01));
    if (ends && !starts) c.end = round6(Math.max(s, c.start + 0.01));
    for (const w of c.words ?? []) {
      w.start = round6(Math.max(c.start, Math.min(w.start, c.end)));
      w.end = round6(Math.max(w.start, Math.min(w.end, c.end)));
    }
    return true;
  });
}

/** the captions transcribed from what this item says */
function captionsOf(p: ProjectData, f: Found): Caption[] {
  const covers = (x: { start: number; in: number; out: number; speed?: number }, t: number) => t >= x.start - 1e-4 && t < clipEnd(x) - 1e-4;
  return (p.captions ?? []).filter((cap) => {
    const mid = (cap.start + cap.end) / 2;
    if (!covers(f.item as Clip, mid)) return false;
    if (f.kind === 'audio') return true;
    if (p.audio.some((a) => a.role === 'voice' && !a.muted && covers(a, mid))) return false;
    return f.kind === 'clip' || !p.clips.some((c) => !c.muted && covers(c, mid));
  });
}

/**
 * After a speed change, the words are heard at new times and only as far as the item reaches.
 * Returns the captions that have found their new place.
 */
function retimeCaptions(p: ProjectData, captions: Caption[], voices: { a: { start: number }; start: number }[], start: number, oldEnd: number, ratio: number, end: number): Set<Caption> {
  const done = new Set(captions);
  const at = (t: number) => round6(start + (Math.max(start, t) - start) * ratio);
  const drop = new Set<Caption>();
  for (const cap of captions) {
    if (cap.words?.length) {
      cap.words = cap.words.map((w) => ({ ...w, start: at(w.start), end: at(Math.min(w.end, oldEnd)) })).filter((w) => w.start < end - 1e-3);
      if (!cap.words.length) drop.add(cap);
      else {
        for (const w of cap.words) w.end = Math.min(w.end, end);
        const text = joinWords(cap.words);
        if (cap.words.length < cap.text.split(/\s+/).length) cap.text = text;
      }
    }
    const length = cap.end - cap.start;
    cap.start = at(cap.start);
    cap.end = round6(Math.min(end, cap.start + length * ratio));
    if (cap.end - cap.start < 0.01) drop.add(cap);
  }
  // captions of detached speech that only moved (its own speed did not change) move with it
  for (const v of voices) {
    const moved = v.a.start - v.start;
    if (!moved) continue;
    const sound = v.a as AudioClip;
    for (const cap of p.captions ?? []) {
      const mid = (cap.start + cap.end) / 2;
      if (done.has(cap) || mid < v.start - 1e-4 || mid >= v.start + clipDuration(sound) - 1e-4) continue;
      shiftItem({ kind: 'caption', item: cap }, moved);
      done.add(cap);
    }
  }
  if (drop.size) p.captions = p.captions!.filter((c) => !drop.has(c));
  return done;
}

/**
 * Lines that are about to be deleted by hand: remembers where in their files those words are,
 * so that "Caption new footage only" does not bring them back. Lines that were not made from
 * speech (typed, or imported) have no words and leave no trace.
 */
export function dismissCaptions(p: ProjectData, ids: Iterable<string>): void {
  const wanted = new Set(ids);
  const speakers = [
    ...p.clips,
    ...p.clips.flatMap((c) => (c.extraSound ?? []).filter((x) => x.voice).map((x) => ({ ...c, mediaId: x.mediaId, soundFrom: null }))),
    ...p.audio.filter((a) => a.role === 'voice'),
  ];
  for (const c of p.captions ?? []) {
    if (!wanted.has(c.id)) continue;
    for (const w of c.words ?? []) {
      const mid = (w.start + w.end) / 2;
      for (const item of speakers) {
        if (item.muted || mid < item.start - 1e-4 || mid >= clipEnd(item) - 1e-4) continue;
        // as in captionText.ts: an item that is itself the separate recording is already in its time
        const offset = item.soundFrom && item.soundFrom.mediaId !== item.mediaId ? item.soundFrom.offset : 0;
        const at = (t: number) => round6(item.in + offset + (Math.min(Math.max(t, item.start), clipEnd(item)) - item.start) * speedOf(item));
        const id = soundSourceId(item);
        const spans = [...(p.captionsDismissed?.[id] ?? []), [at(w.start), at(w.end)] as [number, number]].sort((a, b) => a[0] - b[0]);
        const merged: [number, number][] = [];
        for (const [from, to] of spans) {
          const last = merged.at(-1);
          // the breath between two words of one line is part of it
          if (last && from <= last[1] + 0.3) last[1] = Math.max(last[1], to);
          else merged.push([from, to]);
        }
        p.captionsDismissed = { ...p.captionsDismissed, [id]: merged };
      }
    }
  }
}

/** keyframes are relative to the item's start: move that start `cut` seconds into the item */
function shiftKeys(item: { keyframes?: Keyframes }, cut: number) {
  if (!item.keyframes || Math.abs(cut) < 1e-9) return;
  if (cut > 0) item.keyframes = splitKeyframes(item.keyframes, cut)[1];
  else {
    const out: Keyframes = {};
    for (const [prop, list] of Object.entries(item.keyframes) as [keyof Keyframes, NonNullable<Keyframes[keyof Keyframes]>][]) {
      out[prop] = list.map((k) => ({ ...k, t: round6(k.t - cut) }));
    }
    item.keyframes = out;
  }
}

function clampFades(c: { in: number; out: number; speed?: number; fadeIn: number; fadeOut: number }) {
  const d = round6(clipDuration(c));
  if (c.fadeIn > d) c.fadeIn = d;
  if (c.fadeOut > d) c.fadeOut = d;
}

/**
 * Close the span [s, e] after its main-track content has been removed. Items wholly inside
 * disappear, items after it move left, items spanning it (music) stay where they are.
 * With `media`, clips that reach into the span lose the covered part of their footage.
 */
export function rippleClose(p: ProjectData, s: number, e: number, media?: MediaById) {
  const len = e - s;
  if (!(len > 0)) return;
  const links = musicLinks(p);
  // where a looped bed begins goes with the video, not with the footage that is cut away:
  // it keeps its fade in and begins where the cut was
  const heads = new Set(p.audio.filter((a: AudioClip) => a.fill && fillGroup(p, a.id)[0] === a.id).map((a) => a.id));
  const moved: string[] = [];
  for (const f of allItems(p)) {
    if (isLocked(p, f)) continue;
    const start = f.item.start, end = itemEnd(f);
    if (start >= e - 1e-4) shiftItem(f, -len);
    else if (start >= s - 1e-4) {
      if (heads.has(f.item.id) && end <= e + 1e-4) {
        f.item.start = round6(s);
        moved.push(f.item.id);
      } else if (end <= e + 1e-4) {
        if (f.kind !== 'clip') removeById(p, f.item.id);
      } else if (f.kind !== 'clip') {
        // a piece that carries music on keeps its beginning, however short it is
        const bed = isBed(f, e) || !!links.get(f.item.id)?.carries;
        if (!isTimed(f.kind)) {
          const t = f.item as Title;
          if (f.kind === 'caption') cutWords(f.item, s, e);
          else if (!bed) shiftKeys(t, e - start);
          t.start = round6(s);
          t.end = round6(Math.max(s + 0.01, bed ? end - len : s + (end - e)));
        } else {
          const c = f.item as Clip;
          const m = media?.[c.mediaId];
          if (!bed && m) {
            const cut = e - start;
            if (m.type === 'image') c.out = round6(c.out - cut * speedOf(c));
            else c.in = round6(c.in + cut * speedOf(c));
            shiftKeys(c, cut);
            clampFades(c);
          }
          c.start = round6(s);
        }
      }
    } else if (!isTimed(f.kind) && end > s + 1e-6) {
      const t = f.item as Title;
      if (f.kind === 'caption') cutWords(f.item, s, e);
      t.end = round6(end >= e ? end - len : s);
    }
  }
  for (const m of p.markers ?? []) {
    if (m.t >= e - 1e-4) m.t = round6(Math.max(0, m.t - len));
    else if (m.t > s) m.t = round6(s);
  }
  // unless nothing is left there for it to play under
  for (const id of moved) if (!(visibleEnd(p) > s + MIN_PIECE)) removeById(p, id);
  rejoin(p, links);
  settleLanes(p);
  settleCaptions(p);
}

function removeById(p: ProjectData, id: string) {
  for (const [, key] of LISTS) {
    const list = (p as any)[key] as AnyItem[] | undefined;
    const i = list ? list.findIndex((x) => x.id === id) : -1;
    if (i >= 0) {
      list!.splice(i, 1);
      return;
    }
  }
}

/** Keeps overlays, titles, sounds and captions attached to the main clip under their start. */
function withConnections(p: ProjectData, magnetic: boolean, change: () => void) {
  const anchors: { id: string; clip: string; offset: number }[] = [];
  const links = musicLinks(p);
  if (magnetic) {
    for (const f of allItems(p)) {
      // music that carries on from another piece stays with that piece, not with a clip
      if (f.kind === 'clip' || isLocked(p, f) || links.get(f.item.id)?.carries) continue;
      const c = p.clips.find((c) => f.item.start >= c.start - 1e-4 && f.item.start < clipEnd(c) - 1e-4);
      if (c && !isBed(f, clipEnd(c))) anchors.push({ id: f.item.id, clip: c.id, offset: f.item.start - c.start });
    }
  }
  change();
  for (const a of anchors) {
    const c = p.clips.find((c) => c.id === a.clip);
    const f = findItem(p, a.id);
    if (c && f) shiftItem(f, c.start + a.offset - f.item.start);
  }
  if (anchors.length) {
    rejoin(p, links);
    settleLanes(p);
    settleCaptions(p);
  }
}

/** first start >= wanted where [start, start+dur] overlaps none of `others` */
export function freeStart(others: { start: number; in: number; out: number; speed?: number }[], wanted: number, dur: number): number {
  const spans = others.map((c) => [c.start, clipEnd(c)]).sort((a, b) => a[0] - b[0]);
  let start = Math.max(0, wanted);
  for (const [s, e] of spans) if (start < e - 1e-4 && start + dur > s + 1e-4) start = e;
  return round6(start);
}

/** the start closest to `wanted` (before or after) where [start, start+dur] is free */
export function nearestFree(others: { start: number; in: number; out: number; speed?: number }[], wanted: number, dur: number): number {
  const spans = others.map((c) => [c.start, clipEnd(c)]).sort((a, b) => a[0] - b[0]);
  const want = Math.max(0, wanted);
  let best = Infinity;
  let gapStart = 0;
  for (const [s, e] of [...spans, [Infinity, Infinity]]) {
    if (s - gapStart >= dur - 1e-4) {
      const at = Math.max(gapStart, Math.min(want, s - dur));
      if (Math.abs(at - want) < Math.abs(best - want)) best = at;
    }
    gapStart = Math.max(gapStart, e);
  }
  return round6(best);
}

/** nearest main-track cut (or the start/end) to time t */
export function nearestBoundary(p: ProjectData, t: number): number {
  let best = 0;
  for (const c of p.clips) for (const b of [c.start, clipEnd(c)]) if (Math.abs(b - t) < Math.abs(best - t)) best = b;
  return round6(best);
}

export function newClip(media: MediaItem, start: number): Clip {
  const dur = media.type === 'image' ? DEFAULT_IMAGE_SECONDS : (media.duration ?? DEFAULT_IMAGE_SECONDS);
  return { id: uid('c'), mediaId: media.id, start: round6(start), in: 0, out: Math.floor(dur * 1000 + 1e-6) / 1000, volume: 1, fadeIn: 0, fadeOut: 0 };
}

/**
 * Cuts a video clip's length down to whole project frames (a still's to the nearest one),
 * so that the cuts after it fall on the frame grid.
 */
function wholeFrames(p: ProjectData, clip: { in: number; out: number; speed?: number }, media: MediaItem) {
  if (media.type === 'audio') return;
  const speed = speedOf(clip);
  const exact = clipDuration(clip) * p.fps;
  const frames = media.type === 'image' ? Math.max(1, Math.round(exact)) : Math.floor(exact + 0.05);
  if (frames >= 1) clip.out = round6(clip.in + (frames / p.fps) * speed);
}

/**
 * Makes a picture that lies over another (the camera over its screen recording) last exactly
 * `span` seconds, so that nothing blinks where one part of a long take ends and the next
 * begins. `has` is how long the file is: it may be a frame or two short, or have been rounded
 * down to fewer frames. Its last picture is held for that; a little more is made up by playing
 * it that much slower (it has no sound of its own). What is much shorter stays as it is.
 */
export function coverSpan(clip: { in: number; out: number; speed?: number }, span: number, has: number | null): void {
  const file = has ?? span;
  if (span - file > 0.5) return;
  // a saved project may reach 0.05 s past the end of a file
  if (span - file <= 0.05) clip.out = round6(clip.in + span);
  else {
    clip.out = Math.floor(file * 1000) / 1000;
    clip.speed = (clip.out - clip.in) / span;
  }
}

export interface AddTarget {
  track: 'main' | 'overlay' | 'audio';
  /** overlay or audio lane */
  lane?: number;
  /** where to put it; main track defaults to the end */
  time?: number;
  /** main track: go in exactly at `time`, splitting the clip there (not only at a cut) */
  split?: boolean;
  magnetic: boolean;
  /** only this part of the file, in source seconds */
  part?: { from: number; to: number };
  /** the library, to line new footage up with a recording that no clip uses just now */
  media?: MediaById;
}

/** sounds added from audio files since the last call, for `settleMusic` */
let addedSounds: string[] = [];
export function takeAddedSounds(): string[] {
  const ids = addedSounds;
  addedSounds = [];
  return ids;
}

/** Puts a media item on the timeline and returns the new item's id. */
export function addMedia(p: ProjectData, media: MediaItem, target: AddTarget): string {
  let track = media.type === 'audio' ? 'audio' : target.track === 'audio' && !media.hasAudio ? 'main' : target.track;
  if (track === 'main' && isLockedKey(p, 'main')) track = 'overlay';
  const make = (start: number): Clip => {
    const clip = newClip(media, start);
    if (target.part && media.type !== 'image') {
      clip.in = Math.round(Math.max(0, target.part.from) * 1000) / 1000;
      clip.out = Math.round(Math.min(media.duration ?? target.part.to, target.part.to) * 1000) / 1000;
      // a part marked in a faster file can be shorter than one frame of the project
      if (clip.out - clip.in < 1 / p.fps) {
        clip.out = round6(Math.min(media.duration ?? Infinity, clip.in + 1 / p.fps));
        clip.in = round6(Math.max(0, clip.out - 1 / p.fps));
      }
    }
    // footage that is lined up with a separate recording stays so, however often it is added
    const from = media.type === 'video' ? syncedSound(p, target.media, media.id) : null;
    if (from) clip.soundFrom = from;
    // further sound tracks belong to clips; as a sound of its own a video is its first track
    const tracks = track === 'audio' ? null : trackSoundsOf(p, media.id);
    if (tracks) clip.extraSound = tracks;
    return clip;
  };
  if (track === 'audio') {
    const clip: AudioClip = { ...make(Math.max(0, snapFrame(p, target.time ?? 0))), id: uid('a'), role: soundRole(media) };
    clip.start = flush(p, target.lane ?? 0, clip.start, clipDuration(clip));
    clip.track = freeLane(p, 'audio', target.lane ?? 0, clip.start, clipDuration(clip));
    p.audio.push(clip);
    if (media.type === 'audio') addedSounds = [...addedSounds.slice(-99), clip.id];
    return clip.id;
  }
  if (track === 'overlay') {
    const clip: OverlayClip = { ...make(Math.max(0, snapFrame(p, target.time ?? 0))), id: uid('o'), track: 1 };
    wholeFrames(p, clip, media);
    clip.track = freeLane(p, 'overlay', target.lane ?? 1, clip.start, clipDuration(clip));
    (p.overlays ??= []).push(clip);
    return clip.id;
  }
  const clip = make(0);
  wholeFrames(p, clip, media);
  const cutIn = target.split ? (target.media ?? { [media.id]: media }) : undefined;
  insertMain(p, clip, target.time ?? mainEnd(p), target.magnetic, cutIn);
  return clip.id;
}

/**
 * Puts a clip on the main track near time t without overlapping anything there. With `cutIn`
 * (the library) it goes in exactly at t: the clip playing there is split around it.
 */
export function insertMain(p: ProjectData, clip: Clip, t: number, magnetic: boolean, cutIn?: MediaById) {
  const dur = clipDuration(clip);
  if (cutIn) return spliceMain(p, cutIn, clip, t, magnetic);
  if (magnetic) {
    const at = t >= mainEnd(p) - 1e-4 ? mainEnd(p) : nearestBoundary(p, t);
    if (at < mainEnd(p) - 1e-4) rippleInsert(p, at, dur);
    clip.start = freeStart(p.clips, round6(at), dur);
  } else {
    clip.start = nearestFree(p.clips, snapFrame(p, t), dur);
  }
  p.clips.push(clip);
  sortMain(p);
}

function spliceMain(p: ProjectData, media: MediaById, clip: Clip, t: number, magnetic: boolean) {
  const dur = clipDuration(clip);
  let at = magnetic ? Math.min(snapFrame(p, t), mainEnd(p)) : snapFrame(p, t);
  const holder = p.clips.find((c) => at > c.start + 1e-4 && at < clipEnd(c) - 1e-4);
  // less than a frame from an edge there is nothing to split: go in at that edge
  if (holder && !splitItem(p, media, holder.id, at)) at = at - holder.start < clipEnd(holder) - at ? holder.start : clipEnd(holder);
  at = round6(at);
  // a gap that is large enough takes the clip; otherwise what follows makes room
  const next = Math.min(Infinity, ...p.clips.filter((c) => c.start >= at - 1e-4).map((c) => c.start));
  const needed = magnetic ? (at < mainEnd(p) - 1e-4 ? dur : 0) : at + dur - next;
  if (needed > 1e-4) rippleInsert(p, at, round6(needed));
  clip.start = freeStart(p.clips, at, dur);
  p.clips.push(clip);
  sortMain(p);
}

function splitKeyframes(k: Keyframes | undefined, at: number): [Keyframes | undefined, Keyframes | undefined] {
  if (!k) return [undefined, undefined];
  const a: Keyframes = {}, b: Keyframes = {};
  for (const [prop, list] of Object.entries(k) as [keyof Keyframes, NonNullable<Keyframes[keyof Keyframes]>][]) {
    if (!list?.length) continue;
    const v = keyframeValue(list, at, list[0].v);
    const before = [...list].filter((x) => x.t <= at + 1e-6).sort((x, y) => x.t - y.t).at(-1);
    const ease = before?.ease ? { ease: before.ease } : {};
    a[prop] = [...list.filter((x) => x.t < at - 1e-6), { t: round6(at), v }];
    b[prop] = [{ t: 0, v, ...ease }, ...list.filter((x) => x.t > at + 1e-6).map((x) => ({ ...x, t: round6(x.t - at) }))];
  }
  return [a, b];
}

/** Cuts one item in two at time t. Returns the id of the second half, or null. */
export function splitItem(p: ProjectData, media: MediaById, id: string, t: number, exact = false): string | null {
  const f = findItem(p, id);
  if (!f || isLocked(p, f)) return null;
  if (!exact) t = snapFrame(p, t);
  t = round6(t);
  const min = exact ? 1e-4 : minLength(p) - 1e-5;
  if (t - f.item.start < min || itemEnd(f) - t < min) return null;
  const second: any = structuredClone(f.item);
  second.id = uid(f.item.id[0] || 'i');
  second.start = t;
  const local = t - f.item.start;
  if (isTimed(f.kind)) {
    const first = f.item as Clip;
    if (media[first.mediaId]?.type === 'image') {
      const used = local * speedOf(first);
      second.in = 0;
      second.out = round6(first.out - used);
      first.out = round6(used);
    } else {
      const cut = round6(first.in + local * speedOf(first));
      second.in = cut;
      first.out = cut;
    }
    const [ka, kb] = splitKeyframes(first.keyframes, local);
    if (first.keyframes) {
      first.keyframes = ka;
      second.keyframes = kb;
    }
    first.fadeOut = 0;
    second.fadeIn = 0;
    clampFades(first);
    clampFades(second);
    if (f.kind !== 'audio') {
      if (first.animOut) first.animOut = null;
      if (second.animIn) second.animIn = null;
      if (second.transition) second.transition = null;
    }
  } else {
    const first = f.item as Title & Caption & Shape;
    if (f.kind === 'caption') {
      if (first.words?.length) {
        const before = first.words.filter((w) => w.start < t - 1e-4);
        const after = first.words.filter((w) => w.start >= t - 1e-4);
        if (!before.length || !after.length) return null;
        first.words = before;
        second.words = after;
        first.text = joinWords(before);
        second.text = joinWords(after);
      } else {
        const words = first.text.split(/\s+/).filter(Boolean);
        if (words.length > 1) {
          const k = Math.min(words.length - 1, Math.max(1, Math.round((words.length * local) / (first.end - first.start))));
          first.text = words.slice(0, k).join(' ');
          second.text = words.slice(k).join(' ');
        }
      }
    }
    const [ka, kb] = splitKeyframes(first.keyframes, local);
    if (first.keyframes) {
      first.keyframes = ka;
      second.keyframes = kb;
    }
    first.end = t;
    if ((first as Title).animOut) (first as Title).animOut = null;
    if (second.animIn) second.animIn = null;
  }
  const list = listOf(p, f.kind);
  list.splice(list.findIndex((x) => x.id === id) + 1, 0, second);
  return second.id;
}

export interface DeleteOptions {
  magnetic: boolean;
  /** lets a ripple delete trim clips that reach into the removed span */
  media?: MediaById;
}

/** Deletes items; with `magnetic` the main track closes up and takes what sits on it along. */
export function deleteItems(p: ProjectData, ids: string[], o: DeleteOptions) {
  const doomed = new Set(ids.filter((id) => {
    const f = findItem(p, id);
    return f && !isLocked(p, f);
  }));
  // taking a part of a looped bed away by hand ends the looping; the rest stays as it is
  unfill(p, doomed, true);
  // lines deleted on their own are unwanted; lines that go with their footage are not
  if ([...doomed].every((id) => findItem(p, id)?.kind === 'caption')) dismissCaptions(p, doomed);
  const main = p.clips.filter((c) => doomed.has(c.id)).sort((a, b) => b.start - a.start);
  const past = captionsPastEnd(p);
  /** where something that was heard has gone without the rest moving up */
  const silenced: [number, number][] = [];
  const gone = (f: Found | null) => {
    if (f && speaks(f, o.media)) silenced.push([f.item.start, itemEnd(f)]);
  };
  for (const id of doomed) {
    if (main.some((c) => c.id === id)) continue;
    gone(findItem(p, id));
    removeById(p, id);
  }
  const takeMain = () => {
    for (const c of main) {
      const s = c.start, e = clipEnd(c);
      if (!o.magnetic) gone(findItem(p, c.id));
      removeById(p, c.id);
      if (o.magnetic) rippleClose(p, s, e, o.media);
    }
  };
  if (o.magnetic && main.length) keepingMusic(p, takeMain);
  else takeMain();
  for (const [s, e] of silenced) dropSpeech(p, s, e, o.media);
  if (doomed.size) fitCaptions(p, { keep: past });
}

/** detached or recorded sound of the picture: it must be cut together with it */
const isVoice = (f: Found) => f.kind === 'audio' && (f.item.role === 'voice' || !!f.item.follows);

/** overlapping and touching ranges become one */
function joinRanges(ranges: { start: number; end: number }[]) {
  const merged: { start: number; end: number }[] = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && r.start <= last.end + 1e-4) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  return merged;
}

/** a cut never leaves a piece shorter than this behind, unless a whole word is in it */
export const SLIVER = 0.2;

type Span = { start: number; end: number };

/** the words with known times: what a cut must not throw away just because a piece is short */
export function spokenWords(p: ProjectData): Span[] {
  return (p.captions ?? []).flatMap((c) => c.words ?? []);
}

/** main-track clips that play on from each other count as one stretch of footage */
function mainRuns(p: ProjectData): Span[] {
  const runs: (Span & { last: Clip })[] = [];
  for (const c of [...p.clips].sort((a, b) => a.start - b.start)) {
    const run = runs.at(-1);
    if (run && continues(p, run.last, c)) {
      run.end = clipEnd(c);
      run.last = c;
    } else runs.push({ start: c.start, end: clipEnd(c), last: c });
  }
  return runs;
}

/** `b` goes on exactly where `a` stops, in time and in the file */
function continues(p: ProjectData, a: Clip, b: Clip): boolean {
  return a.mediaId === b.mediaId && Math.abs(clipEnd(a) - b.start) < 1e-3 && speedOf(a) === speedOf(b)
    && Math.abs(a.out - b.in) < minLength(p) * speedOf(a) + 1e-3;
}

/**
 * Widens `cuts` over what they would leave of the stretches in `runs`: a remainder shorter
 * than SLIVER next to a cut goes with it, unless a whole word is spoken in it.
 */
function swallow(cuts: Span[], runs: Span[], words: Span[]): Span[] {
  const extra: Span[] = [];
  for (const run of runs) {
    let at = run.start;
    let afterCut = false;
    const keep = (from: number, to: number, touchesCut: boolean) => {
      if (!touchesCut || to - from <= 1e-4 || to - from >= SLIVER - 1e-4) return;
      if (words.some((w) => w.start >= from - 0.02 && w.end <= to + 0.02)) return;
      extra.push({ start: from, end: to });
    };
    for (const r of cuts) {
      if (r.end <= run.start + 1e-4 || r.start >= run.end - 1e-4) {
        // a cut that ends or begins exactly here also borders this stretch
        if (Math.abs(r.end - run.start) <= 1e-4) afterCut = true;
        continue;
      }
      if (r.start > at + 1e-4) keep(at, r.start, true);
      at = Math.max(at, r.end);
      afterCut = true;
    }
    if (at < run.end - 1e-4) keep(at, run.end, afterCut || cuts.some((r) => Math.abs(r.start - run.end) <= 1e-4));
  }
  return extra.length ? joinRanges([...cuts, ...extra].map((r) => ({ start: round6(r.start), end: round6(r.end) }))) : cuts;
}

/**
 * Ranges on the frame grid, widened so that no blink of footage is left between them or
 * next to them (see `swallow`).
 */
export function cutList(p: ProjectData, ranges: Span[], words: Span[] = spokenWords(p)): Span[] {
  const frame = minLength(p);
  const snapped = ranges
    .map((r) => ({ start: snapFrame(p, r.start), end: snapFrame(p, r.end) }))
    .filter((r) => r.end - r.start >= frame - 1e-5);
  // cuts of the main track need not be on the frame grid: less than a frame never stays
  const widened = joinRanges(snapped).map((r) => {
    let { start, end } = r;
    for (const c of p.clips) {
      if (c.start < r.start - 1e-4 && r.start - c.start < frame - 1e-4) start = Math.min(start, c.start);
      const last = clipEnd(c);
      if (last > r.end + 1e-4 && last - r.end < frame - 1e-4) end = Math.max(end, last);
    }
    return { start: round6(start), end: round6(end) };
  });
  return swallow(joinRanges(widened), mainRuns(p), words);
}

/** overlays and detached speech cut together with the picture are not left as blinks either */
function dropCrumbs(p: ProjectData, cuts: Span[], words: Span[], long: ReadonlySet<string>) {
  for (const f of allItems(p)) {
    if ((f.kind !== 'overlay' && !isVoice(f)) || isLocked(p, f)) continue;
    const from = f.item.start, to = itemEnd(f);
    // only what a cut has just made short: a short item put there on purpose stays
    if (to - from >= SLIVER - 1e-4 || long.has(f.item.id)) continue;
    if (!cuts.some((r) => Math.abs(r.end - from) < 1e-4 || Math.abs(r.start - to) < 1e-4)) continue;
    if (words.some((w) => w.start >= from - 0.02 && w.end <= to + 0.02)) continue;
    removeById(p, f.item.id);
  }
}

/** a tiny piece that only goes on where its neighbour stops is made part of that neighbour */
function healCrumbs(p: ProjectData, at: number[]) {
  if (isLockedKey(p, 'main')) return;
  sortMain(p);
  for (let i = 0; i < p.clips.length; i++) {
    const c = p.clips[i];
    if (clipDuration(c) >= SLIVER - 1e-4) continue;
    if (!at.some((t) => Math.abs(c.start - t) < 1e-3 || Math.abs(clipEnd(c) - t) < 1e-3)) continue;
    const prev = p.clips[i - 1], next = p.clips[i + 1];
    if (prev && continues(p, prev, c)) {
      prev.out = c.out;
      prev.fadeOut = c.fadeOut;
      p.clips.splice(i--, 1);
    } else if (next && continues(p, c, next)) {
      next.in = c.in;
      next.start = c.start;
      next.fadeIn = c.fadeIn;
      next.transition = c.transition ?? null;
      p.clips.splice(i--, 1);
    }
  }
}

/** cuts the picked items exactly at both edges of a range, leaving no crumbs next to it */
function splitAtEdges(p: ProjectData, media: MediaById, r: { start: number; end: number }, pick: (f: Found) => boolean) {
  for (const at of [r.end, r.start]) {
    for (const f of allItems(p)) {
      if (pick(f) && at > f.item.start + 1e-4 && at < itemEnd(f) - 1e-4) splitItem(p, media, f.item.id, at, true);
    }
  }
  const crumb = minLength(p) / 2;
  for (const f of allItems(p)) {
    if (!isTimed(f.kind) || !pick(f) || isLocked(p, f) || itemEnd(f) - f.item.start >= crumb) continue;
    if (Math.abs(itemEnd(f) - r.start) < 1e-4 || Math.abs(f.item.start - r.end) < 1e-4) removeById(p, f.item.id);
  }
}

const inside = (f: Found, r: { start: number; end: number }) => f.item.start >= r.start - 1e-4 && itemEnd(f) <= r.end + 1e-4;

/** Removes time ranges from the main track (silence and transcript cuts) and closes up. */
export function rippleDeleteRanges(p: ProjectData, media: MediaById, ranges: Span[], words: Span[] = spokenWords(p)) {
  if (isLockedKey(p, 'main')) return;
  const past = captionsPastEnd(p);
  const cuts = cutList(p, ranges, words);
  /** items already short before the cut are not crumbs of it */
  const short = new Set(allItems(p).filter((f) => itemEnd(f) - f.item.start < SLIVER - 1e-4).map((f) => f.item.id));
  /** where the cuts end up once the video has closed up */
  const seams: number[] = [];
  let removed = 0;
  for (const r of cuts) {
    seams.push(round6(r.start - removed));
    removed += r.end - r.start;
  }
  if (!cuts.length) return;
  keepingMusic(p, () => {
    for (const r of [...cuts].reverse()) {
      splitAtEdges(p, media, r, (f) => f.kind === 'clip' || f.kind === 'overlay' || f.kind === 'caption' || isVoice(f));
      dropCrumbs(p, [r], words, short);
      p.clips = p.clips.filter((c) => !(c.start >= r.start - 1e-4 && clipEnd(c) <= r.end + 1e-4));
      rippleClose(p, r.start, r.end, media);
    }
    healCrumbs(p, seams);
  });
  fitCaptions(p, { keep: past });
}

/** Removes everything but music inside a time range and leaves the gap ("lift"). */
export function liftRange(p: ProjectData, media: MediaById, start: number, end: number) {
  const past = captionsPastEnd(p);
  const words = spokenWords(p);
  const short = new Set(allItems(p).filter((f) => itemEnd(f) - f.item.start < SLIVER - 1e-4).map((f) => f.item.id));
  for (const r of cutList(p, [{ start, end }], words)) {
    const pick = (f: Found) => f.kind !== 'audio' || isVoice(f);
    splitAtEdges(p, media, r, pick);
    dropCrumbs(p, [r], words, short);
    for (const f of allItems(p)) if (pick(f) && inside(f, r) && !isLocked(p, f)) removeById(p, f.item.id);
  }
  fitCaptions(p, { keep: past });
}

export interface TrimOptions {
  /** main track: following clips move so no gap or overlap appears */
  magnetic: boolean;
}

/** Drags one edge of an item to time t, as far as the source material allows. */
export function trimItem(p: ProjectData, media: MediaById, id: string, edge: 'start' | 'end', t: number, o: TrimOptions) {
  // on the magnetic main track a shorter clip makes a shorter video: the music follows
  if (o.magnetic && findItem(p, id)?.kind === 'clip') keepingMusic(p, () => trim(p, media, id, edge, t, o));
  else trim(p, media, id, edge, t, o);
}

function trim(p: ProjectData, media: MediaById, id: string, edge: 'start' | 'end', t: number, o: TrimOptions) {
  const f = findItem(p, id);
  if (!f || isLocked(p, f)) return;
  t = snapFrame(p, t);
  const min = minLength(p);
  if (!isTimed(f.kind)) {
    const item = f.item as Title & Caption;
    const oldStart = item.start, oldEnd = item.end;
    // captions form one line of text: they never overlap each other
    const mates = f.kind === 'caption' ? (p.captions ?? []).filter((c) => c.id !== id) : [];
    if (edge === 'start') {
      const prev = Math.max(0, ...mates.filter((c) => c.end <= oldStart + 1e-4).map((c) => c.end));
      item.start = round6(Math.max(prev, Math.min(t, item.end - min)));
      shiftKeys(item as Title, item.start - oldStart);
    } else {
      const next = Math.min(Infinity, ...mates.filter((c) => c.start >= oldEnd - 1e-4).map((c) => c.start));
      item.end = round6(Math.min(next, Math.max(t, item.start + min)));
    }
    if (item.words?.length) {
      const kept = item.words.filter((w) => w.start < item.end && w.end > item.start);
      if (kept.length !== item.words.length && kept.length) item.text = joinWords(kept);
      item.words = kept;
    }
    return;
  }
  const c = f.item as Clip;
  const m = media[c.mediaId];
  const still = m?.type === 'image';
  const speed = speedOf(c);
  const oldStart = c.start, oldEnd = clipEnd(c);
  const mates = laneMates(p, f);
  if (f.kind === 'audio') {
    // the length set by hand is what counts from now on
    unfill(p, [id]);
    delete (f.item as AudioClip).trimmedFrom;
  }
  const ripple = f.kind === 'clip' && o.magnetic;
  const maxOut = still ? 36000 : (m?.duration ?? c.out);
  const past = captionsPastEnd(p);
  const spoke = speaks(f, media);
  /** a trim that leaves a gap takes the words spoken there with it */
  const settle = (from: number, to: number) => {
    if (spoke && !ripple) dropSpeech(p, from, to, media);
    fitCaptions(p, { keep: past });
  };
  if (edge === 'start') {
    let delta = Math.min(t - oldStart, clipDuration(c) - min);
    // the start of the file, in whole frames so that the cuts after it stay on frames
    const earliest = still ? clipDuration(c) - maxOut / speed : -c.in / speed;
    delta = Math.max(delta, Math.min(0, Math.ceil(earliest * p.fps - 1e-6) / p.fps));
    if (!ripple) {
      const prev = Math.max(0, ...mates.filter((x) => clipEnd(x) <= oldStart + 1e-4).map(clipEnd));
      delta = Math.max(delta, prev - oldStart);
    }
    if (Math.abs(delta) < 1e-9) return;
    if (still) c.out = round6(c.out - delta * speed);
    else c.in = round6(Math.max(0, c.in + delta * speed));
    shiftKeys(c, delta);
    clampFades(c);
    if (!ripple) c.start = round6(oldStart + delta);
    else if (delta > 0) rippleClose(p, oldStart, oldStart + delta, media);
    else rippleInsert(p, oldStart, -delta, id);
    settle(oldStart, oldStart + Math.max(0, delta));
  } else {
    let end = Math.max(t, oldStart + min);
    // the end of the file, likewise on a frame
    const latest = oldStart + (maxOut - c.in) / speed;
    end = Math.min(end, Math.max(Math.min(oldEnd, latest), Math.floor(latest * p.fps + 1e-6) / p.fps));
    if (!ripple) {
      const next = Math.min(Infinity, ...mates.filter((x) => x.start >= oldEnd - 1e-4).map((x) => x.start));
      end = Math.min(end, next);
    }
    const out = round6(Math.min(maxOut, c.in + (end - oldStart) * speed));
    if (Math.abs(out - c.out) < 1e-9) return;
    c.out = out;
    clampFades(c);
    const newEnd = clipEnd(c);
    if (ripple) {
      if (newEnd < oldEnd - 1e-6) rippleClose(p, newEnd, oldEnd, media);
      else rippleInsert(p, oldEnd, newEnd - oldEnd, id);
    }
    settle(Math.min(oldEnd, newEnd), oldEnd);
  }
}

export interface MoveTarget {
  magnetic: boolean;
  /** move a video or image to another video track */
  track?: 'main' | 'overlay';
  lane?: number;
}

/** Reorders main-track clips: `ids` move to position `index` among the other clips. */
export function moveMain(p: ProjectData, ids: string[], index: number) {
  if (isLockedKey(p, 'main') || !p.clips.length) return;
  sortMain(p);
  const moved = p.clips.filter((c) => ids.includes(c.id));
  if (!moved.length) return;
  const rest = p.clips.filter((c) => !ids.includes(c.id));
  const order = [...rest.slice(0, index), ...moved, ...rest.slice(index)];
  if (order.every((c, i) => c === p.clips[i])) return;
  const origin = p.clips[0].start;
  withConnections(p, true, () => {
    let at = origin;
    for (const x of order) {
      x.start = round6(at);
      at = clipEnd(x);
    }
    p.clips = order;
  });
}

export function moveItem(p: ProjectData, id: string, start: number, o: MoveTarget) {
  const f = findItem(p, id);
  if (!f || isLocked(p, f)) return;
  start = Math.max(0, snapFrame(p, start));
  unfill(p, [id], true);
  if (f.kind === 'clip' || f.kind === 'overlay') {
    const target = o.track ?? (f.kind === 'clip' ? 'main' : 'overlay');
    if (target === 'main' && isLockedKey(p, 'main')) return;
    if (f.kind === 'clip' && target === 'main') {
      const c = f.item;
      if (o.magnetic) {
        const mid = start + clipDuration(c) / 2;
        const rest = p.clips.filter((x) => x.id !== id);
        moveMain(p, [id], rest.filter((x) => x.start + clipDuration(x) / 2 < mid).length);
      } else {
        c.start = nearestFree(p.clips.filter((x) => x.id !== id), start, clipDuration(c));
        sortMain(p);
      }
      return;
    }
    if (f.kind === 'clip') {
      const c = f.item;
      const s = c.start, e = clipEnd(c);
      // what sits on the clip goes with it to its new place
      const riders: { f: Found; offset: number }[] = [];
      const links = musicLinks(p);
      if (o.magnetic) {
        for (const other of allItems(p)) {
          if (other.kind === 'clip' || isLocked(p, other) || links.get(other.item.id)?.carries) continue;
          if (other.item.start >= s - 1e-4 && other.item.start < e - 1e-4 && !isBed(other, e)) riders.push({ f: other, offset: other.item.start - s });
        }
        for (const r of riders) removeById(p, r.f.item.id);
      }
      p.clips = p.clips.filter((x) => x.id !== id);
      if (o.magnetic) rippleClose(p, s, e);
      const dur = clipDuration(c);
      const lane = freeLane(p, 'overlay', o.lane ?? 1, start, dur);
      (p.overlays ??= []).push({ ...c, start, track: lane, transition: null });
      for (const r of riders) {
        shiftItem(r.f, start + r.offset - r.f.item.start);
        if (r.f.kind === 'overlay') r.f.item.track = freeLane(p, 'overlay', Math.max(r.f.item.track, lane + 1), r.f.item.start, clipDuration(r.f.item));
        if (r.f.kind === 'audio') r.f.item.track = freeLane(p, 'audio', r.f.item.track ?? 0, r.f.item.start, clipDuration(r.f.item));
        listOf(p, r.f.kind).push(r.f.item);
      }
      settleCaptions(p);
    } else if (target === 'main') {
      const { track: _lane, ...c } = f.item;
      p.overlays = p.overlays!.filter((x) => x.id !== id);
      insertMain(p, c, start, o.magnetic);
    } else {
      const lane = o.lane ?? f.item.track;
      f.item.start = start;
      f.item.track = freeLane(p, 'overlay', lane, start, clipDuration(f.item), [id]);
    }
    return;
  }
  if (f.kind === 'audio') {
    const lane = o.lane ?? f.item.track ?? 0;
    f.item.start = flush(p, lane, start, clipDuration(f.item), id);
    f.item.track = freeLane(p, 'audio', lane, start, clipDuration(f.item), [id]);
    return;
  }
  if (f.kind === 'caption') {
    const others = (p.captions ?? []).filter((c) => c.id !== id).map(asSpan);
    start = nearestFree(others, start, f.item.end - f.item.start);
  }
  shiftItem(f, start - f.item.start);
}

/**
 * Moves several items by the same amount of time (and overlays / sounds by `laneDelta`
 * lanes). Main-track clips only move when the track is not magnetic.
 * Returns the time actually moved.
 */
export function moveItems(p: ProjectData, ids: string[], delta: number, o: { magnetic: boolean; laneDelta?: number }): number {
  const found = allItems(p).filter((f) => ids.includes(f.item.id) && !isLocked(p, f) && !(f.kind === 'clip' && o.magnetic));
  if (!found.length) return 0;
  unfill(p, ids, true);
  const first = Math.min(...found.map((f) => f.item.start));
  delta = Math.max(snapFrame(p, first + delta) - first, -first);
  const laneDelta = o.laneDelta ?? 0;
  const moving = found.map((f) => f.item.id);
  const placed = new Set<string>();
  for (const f of found.sort((a, b) => a.item.start - b.item.start)) {
    shiftItem(f, delta);
    const waiting = moving.filter((id) => !placed.has(id));
    if (f.kind === 'overlay') f.item.track = freeLane(p, 'overlay', f.item.track + laneDelta, f.item.start, clipDuration(f.item), waiting);
    if (f.kind === 'audio') f.item.track = freeLane(p, 'audio', (f.item.track ?? 0) + laneDelta, f.item.start, clipDuration(f.item), waiting);
    if (f.kind === 'clip') f.item.start = nearestFree(p.clips.filter((x) => !waiting.includes(x.id)), f.item.start, clipDuration(f.item));
    if (f.kind === 'caption') {
      const c = f.item;
      const others = (p.captions ?? []).filter((x) => !waiting.includes(x.id)).map(asSpan);
      shiftItem(f, nearestFree(others, c.start, c.end - c.start) - c.start);
    }
    placed.add(f.item.id);
  }
  sortMain(p);
  return delta;
}

export function setSpeed(p: ProjectData, id: string, speed: number, o: { magnetic: boolean }) {
  // a faster clip on the magnetic main track makes a shorter video: the music follows
  if (o.magnetic && findItem(p, id)?.kind === 'clip') keepingMusic(p, () => respeed(p, id, speed, o));
  else respeed(p, id, speed, o);
}

function respeed(p: ProjectData, id: string, speed: number, o: { magnetic: boolean }) {
  const f = findItem(p, id);
  if (!f || !isTimed(f.kind) || isLocked(p, f) || !Number.isFinite(speed)) return;
  const c = f.item as Clip;
  const oldSpeed = speedOf(c);
  const next = Math.min(8, Math.max(0.1, speed));
  if (Math.abs(next - oldSpeed) < 1e-9) return;
  if (f.kind === 'audio' && (c as AudioClip).fill) {
    // a looped bed changes speed as one piece of music
    const pieces = fillGroup(p, id).map((x) => p.audio.find((a) => a.id === x) as AudioClip);
    for (const a of pieces) a.speed = next;
    layFill(p, pieces, fillStop(p, pieces[0]) ?? clipEnd(pieces[pieces.length - 1]));
    return;
  }
  const links = musicLinks(p);
  const oldStart = c.start, oldEnd = clipEnd(c), oldDur = clipDuration(c);
  const following = p.clips.filter((x) => x.id !== id && x.start >= oldEnd - 1e-4).sort((a, b) => a.start - b.start)[0];
  const past = captionsPastEnd(p);
  // whose words are these captions? detached and recorded speech outranks the camera's sound
  const spoken = speaks(f) && !isLockedKey(p, 'captions') ? captionsOf(p, f) : [];
  const voices = f.kind === 'clip' ? p.audio.filter((a) => a.role === 'voice' && a.id !== id).map((a) => ({ a, start: a.start })) : [];
  c.speed = next;
  // keep the cut on the frame grid by using a hair less footage
  const frames = Math.floor(clipDuration(c) * p.fps + 0.02);
  if (frames >= 1) c.out = round6(c.in + (frames / p.fps) * next);
  const ratio = clipDuration(c) / oldDur;
  if (c.keyframes) {
    for (const list of Object.values(c.keyframes)) for (const k of list ?? []) k.t = round6(k.t * ratio);
  }
  clampFades(c);
  if (f.kind === 'clip') {
    if (o.magnetic) {
      const at = (t: number) => round6(oldStart + (t - oldStart) * ratio);
      const delta = clipEnd(c) - oldEnd;
      for (const other of allItems(p)) {
        if (other.item.id === id || other.kind === 'caption' || isLocked(p, other) || links.get(other.item.id)?.carries) continue;
        const s = other.item.start;
        if (s >= oldEnd - 1e-4) shiftItem(other, delta);
        else if (s >= oldStart - 1e-4 && other.kind !== 'clip' && !isBed(other, oldEnd)) {
          if (!isTimed(other.kind)) {
            const t = other.item as Title & Caption;
            const end = t.end;
            t.start = at(s);
            t.end = end <= oldEnd + 1e-4 ? Math.max(round6(t.start + 0.01), at(end)) : round6(Math.max(t.start + 0.01, end + delta));
            for (const w of t.words ?? []) {
              w.start = at(w.start);
              w.end = at(w.end);
            }
          } else other.item.start = at(s);
        }
      }
      for (const m of p.markers ?? []) {
        if (m.t >= oldEnd - 1e-4) m.t = round6(m.t + delta);
        else if (m.t > oldStart) m.t = at(m.t);
      }
      const done = retimeCaptions(p, spoken, voices, oldStart, oldEnd, clipDuration(c) / oldDur, clipEnd(c));
      // captions that are not tied to anyone's speech still keep their place in the picture
      for (const cap of p.captions ?? []) {
        if (done.has(cap) || isLockedKey(p, 'captions') || cap.start < oldStart - 1e-4) continue;
        const shift = cap.start >= oldEnd - 1e-4 ? delta : at(cap.start) - cap.start;
        shiftItem({ kind: 'caption', item: cap }, shift);
      }
      rejoin(p, links);
      settleLanes(p);
      settleCaptions(p);
      fitCaptions(p, { keep: past });
      return;
    } else if (following && clipEnd(c) > following.start) c.out = round6(c.in + (following.start - c.start) * next);
    retimeCaptions(p, spoken, voices, oldStart, oldEnd, ratio, clipEnd(c));
    settleCaptions(p);
  } else {
    // a slower item may now run into its neighbour: move it to a free lane
    if (f.kind === 'overlay') f.item.track = freeLane(p, 'overlay', f.item.track, c.start, clipDuration(c), [id]);
    else if (f.kind === 'audio') f.item.track = freeLane(p, 'audio', f.item.track ?? 0, c.start, clipDuration(c), [id]);
    retimeCaptions(p, spoken, voices, oldStart, oldEnd, ratio, clipEnd(c));
    settleCaptions(p);
  }
  fitCaptions(p, { keep: past });
}

/** copies that can be pasted later */
export function copyItems(p: ProjectData, ids: string[]): Found[] {
  return structuredClone(allItems(p).filter((f) => ids.includes(f.item.id)));
}

/**
 * Pastes copied items with the earliest one at time t. Returns the new ids. With `after`, t is
 * where the originals end: sounds go exactly there, on their own track.
 */
export function pasteItems(p: ProjectData, items: Found[], t: number, o: { magnetic: boolean; media?: MediaById; after?: boolean }): string[] {
  if (!items.length) return [];
  const origin = Math.min(...items.map((f) => f.item.start));
  const sources = structuredClone(items).sort((a, b) => a.item.start - b.item.start);
  // something copied before its video was lined up with a recording sounds like the rest
  for (const f of sources) {
    if (!isTimed(f.kind)) continue;
    // a copy is a piece of its own: only the original goes on filling the video
    delete (f.item as AudioClip).fill;
    if ((f.item as Clip).soundFrom) continue;
    const from = syncedSound(p, o.media, (f.item as Clip).mediaId);
    if (from) (f.item as Clip).soundFrom = from;
  }
  const main = sources.filter((f) => f.kind === 'clip');
  const ids: string[] = [];
  /** how far the rest moves; follows the main clips, which may snap to a cut */
  let delta = (o.after ? Math.ceil(t * p.fps - 1e-4) / p.fps : snapFrame(p, t)) - origin;
  /** sounds need no frame: after the originals they start at the very moment those stop */
  let soundDelta = o.after ? t - origin : delta;
  // main clips first: making room for them must not push the other pasted items around
  if (main.length && !isLockedKey(p, 'main')) {
    let at = snapFrame(p, t + (main[0].item.start - origin));
    let first = true;
    for (const f of main) {
      const c = f.item as Clip;
      const oldStart = c.start;
      c.id = uid(c.id[0] || 'c');
      c.transition = null;
      insertMain(p, c, at, o.magnetic);
      if (first) delta = soundDelta = c.start - oldStart;
      first = false;
      at = clipEnd(c);
      ids.push(c.id);
    }
  }
  for (const f of sources) {
    if (f.kind === 'clip') continue;
    f.item.id = uid(f.item.id[0] || 'i');
    if (f.kind === 'audio') {
      const a = f.item;
      const lane = a.track ?? 0;
      const length = clipDuration(a);
      const wanted = round6(Math.max(0, a.start + soundDelta));
      if (o.after && !isLockedKey(p, `audio-${lane}`)) {
        // never onto more of the same, or onto other music: those are waited for on this track
        const mates = p.audio.filter((x) => (x.track ?? 0) === lane && (x.mediaId === a.mediaId || (isMusic(a) && isMusic(x))));
        a.start = freeStart(mates, wanted, length);
      } else a.start = flush(p, lane, wanted, length);
      a.track = freeLane(p, 'audio', lane, a.start, length);
      // like music that is added: under the picture, it ends with it (see settleMusic)
      if (a.role === 'music' && a.start < visibleEnd(p) - 0.5) addedSounds = [...addedSounds.slice(-99), a.id];
    } else shiftItem(f, snapFrame(p, Math.max(0, f.item.start + delta)) - f.item.start);
    if (f.kind === 'overlay') f.item.track = freeLane(p, 'overlay', f.item.track, f.item.start, clipDuration(f.item));
    else if (f.kind !== 'audio' && isLockedKey(p, trackKey(f))) continue;
    if (f.kind === 'caption') captionSlot(p, f.item);
    listOf(p, f.kind).push(f.item);
    ids.push(f.item.id);
  }
  return ids;
}

export function duplicateItems(p: ProjectData, ids: string[], o: { magnetic: boolean; media?: MediaById }): string[] {
  const items = copyItems(p, ids);
  if (!items.length) return [];
  const end = Math.max(...items.map((f) => itemEnd(findItem(p, f.item.id)!)));
  return pasteItems(p, items, end, { ...o, after: true });
}

/**
 * Moves a video clip's sound to the audio track, where it can be edited on its own. A clip
 * synced to another recording detaches that recording (`media` gives its length).
 */
export function detachAudio(p: ProjectData, id: string, lane = 0, media?: MediaById): string | null {
  const f = findItem(p, id);
  if (!f || (f.kind !== 'clip' && f.kind !== 'overlay') || f.item.muted || isLocked(p, f)) return null;
  const c = f.item;
  const a: AudioClip = {
    id: uid('a'), mediaId: c.mediaId, start: c.start, in: c.in, out: c.out, volume: c.volume,
    fadeIn: c.fadeIn, fadeOut: c.fadeOut, role: 'voice',
  };
  if (c.speed !== undefined) a.speed = c.speed;
  if (c.audioFx) a.audioFx = structuredClone(c.audioFx);
  if (c.keyframes?.volume?.length) a.keyframes = { volume: structuredClone(c.keyframes.volume) };
  if (c.soundFrom) {
    // only the part that lies inside the other recording can become an item of its own
    const speed = speedOf(c);
    const length = media?.[c.soundFrom.mediaId]?.duration ?? Infinity;
    const from = c.in + c.soundFrom.offset, to = c.out + c.soundFrom.offset;
    const head = Math.max(0, -from);
    a.mediaId = c.soundFrom.mediaId;
    a.in = round6(Math.max(0, from));
    a.out = round6(Math.min(length, to));
    if (a.out - a.in < minLength(p)) return null;
    a.start = round6(c.start + head / speed);
    clampFades(a);
  }
  a.track = freeLane(p, 'audio', lane, a.start, clipDuration(a));
  c.muted = true;
  p.audio.push(a);
  for (const x of c.extraSound ?? []) {
    const more: AudioClip = {
      id: uid('a'), mediaId: x.mediaId, start: c.start, in: c.in, out: c.out, volume: x.volume,
      fadeIn: c.fadeIn, fadeOut: c.fadeOut, role: x.voice ? 'voice' : 'sfx', follows: true,
    };
    if (c.speed !== undefined) more.speed = c.speed;
    more.track = freeLane(p, 'audio', (a.track ?? 0) + 1, more.start, clipDuration(more));
    p.audio.push(more);
  }
  delete c.extraSound;
  return a.id;
}

/** Puts a video's sound back onto a picture track, so that its picture shows again. */
export function clipFromSound(p: ProjectData, media: MediaById, id: string, target: { track: 'main' | 'overlay'; lane?: number; time: number; magnetic: boolean }): string | null {
  const f = findItem(p, id);
  if (!f || f.kind !== 'audio' || isLocked(p, f) || media[f.item.mediaId]?.type !== 'video') return null;
  if (target.track === 'main' && isLockedKey(p, 'main')) return null;
  unfill(p, [id]);
  const { role: _role, track: _track, follows: _follows, ...rest } = structuredClone(f.item) as AudioClip;
  const clip: Clip = { ...rest, id: uid('c'), start: Math.max(0, snapFrame(p, target.time)) };
  removeById(p, id);
  if (target.track === 'main') insertMain(p, clip, clip.start, target.magnetic);
  else (p.overlays ??= []).push({ ...clip, track: freeLane(p, 'overlay', target.lane ?? 1, clip.start, clipDuration(clip)) });
  return clip.id;
}

/** the further sound tracks that clips of this video already play, for a new use of it */
function trackSoundsOf(p: ProjectData, videoId: string): ExtraSound[] | null {
  const tracks = usesOf(p, videoId).map((f) => (f.item as Clip).extraSound).find(Boolean);
  return tracks ? structuredClone(tracks) : null;
}

/** gives these clips a further sound track of their file */
export function addExtraSound(p: ProjectData, clipIds: string[], sound: ExtraSound): void {
  for (const c of [...p.clips, ...(p.overlays ?? [])]) {
    if (clipIds.includes(c.id) && !c.extraSound?.some((x) => x.mediaId === sound.mediaId)) (c.extraSound ??= []).push({ ...sound });
  }
}

export function removeExtraSound(p: ProjectData, clipIds: string[], mediaId: string): void {
  for (const c of [...p.clips, ...(p.overlays ?? [])]) {
    if (!clipIds.includes(c.id) || isLocked(p, findItem(p, c.id)!) || !c.extraSound) continue;
    c.extraSound = c.extraSound.filter((x) => x.mediaId !== mediaId);
    if (!c.extraSound.length) delete c.extraSound;
  }
}

/** takes the further sound tracks that play these files off their clips */
export function dropExtraSounds(p: ProjectData, ids: string[]): void {
  for (const c of [...p.clips, ...(p.overlays ?? [])]) {
    if (!c.extraSound?.some((x) => ids.includes(x.mediaId))) continue;
    c.extraSound = c.extraSound.filter((x) => !ids.includes(x.mediaId));
    if (!c.extraSound.length) delete c.extraSound;
  }
}

/** longest transition into a main clip; 0 when no clip ends where it starts */
export function maxTransition(p: ProjectData, clipId: string): number {
  const c = p.clips.find((x) => x.id === clipId);
  if (!c) return 0;
  const before = p.clips.find((x) => x.id !== clipId && Math.abs(clipEnd(x) - c.start) <= 0.02);
  return before ? Math.min(clipDuration(before), clipDuration(c)) : 0;
}

export function setTransition(p: ProjectData, clipId: string, transition: Transition | null) {
  if (isLockedKey(p, 'main')) return;
  const c = p.clips.find((c) => c.id === clipId);
  if (c) c.transition = transition;
}

/** removes the empty space between main-track clips */
export function closeGaps(p: ProjectData) {
  if (isLockedKey(p, 'main')) return;
  sortMain(p);
  keepingMusic(p, () => withConnections(p, true, () => {
    let at = 0;
    for (const c of p.clips) {
      c.start = round6(at);
      at = clipEnd(c);
    }
  }));
}

/** everything that decides how a clip's picture looks, apart from movement over time */
const PICTURE_SETTINGS = ['transform', 'color', 'look', 'effects', 'chroma', 'blend', 'mask', 'border', 'shadow', 'backdrop', 'punch'] as const;

/** the still shows its frame as the clip did: same settings, a keyframed movement held where it was */
function likeFrameOf(still: Clip, clip: Clip, t: number) {
  for (const key of PICTURE_SETTINGS) put(still, key, clip[key]);
  for (const prop of PICTURE_PROPS) {
    const list = clip.keyframes?.[prop];
    if (list?.length) (still.transform ??= {})[prop] = round6(keyframeValue(list, t - clip.start, list[0].v));
  }
}

/** Freeze frame: cut the clip at t and put a still picture there. */
export function insertStill(p: ProjectData, media: MediaById, still: MediaItem, clipId: string, t: number, seconds: number, magnetic: boolean): string {
  const found = findItem(p, clipId);
  const source = found && (found.kind === 'clip' || found.kind === 'overlay') ? found : null;
  // as it was before the cut, which divides its keyframes
  const before = source && structuredClone(source.item as Clip);
  splitItem(p, media, clipId, t);
  const clip: Clip = { ...newClip(still, snapFrame(p, t)), out: seconds };
  wholeFrames(p, clip, still);
  if (before) likeFrameOf(clip, before, snapFrame(p, t));
  if (source?.kind === 'overlay') {
    // make room on the same lane so the still sits between the two halves
    const lane = source.item.track;
    const length = clipDuration(clip);
    for (const o of p.overlays ?? []) if (o.track === lane && o.start >= clip.start - 1e-4) o.start = round6(o.start + length);
    (p.overlays ??= []).push({ ...clip, id: uid('o'), track: freeLane(p, 'overlay', lane, clip.start, length) });
    return p.overlays.at(-1)!.id;
  }
  if (magnetic) insertMain(p, clip, clip.start, true);
  else openAndInsert(p, clip, clip.start);
  return clip.id;
}

/** puts a clip on a free-placed main track at t, pushing later material only as far as needed */
function openAndInsert(p: ProjectData, clip: Clip, t: number) {
  const holder = p.clips.find((c) => c.start < t - 1e-4 && clipEnd(c) > t + 1e-4);
  const at = holder ? (t - holder.start < clipEnd(holder) - t ? holder.start : clipEnd(holder)) : t;
  const next = Math.min(Infinity, ...p.clips.filter((c) => c.start >= at - 1e-4).map((c) => c.start));
  const needed = at + clipDuration(clip) - next;
  if (needed > 1e-4) rippleInsert(p, round6(at), round6(needed));
  clip.start = round6(at);
  p.clips.push(clip);
  sortMain(p);
}

/** Puts a title at `time`. `partial` may bring text and style, and a length as start/end. */
export function addTitle(p: ProjectData, partial: Partial<Title>, time: number): string {
  const length = partial.end !== undefined ? partial.end - (partial.start ?? 0) : DEFAULT_TITLE_SECONDS;
  const start = Math.max(0, snapFrame(p, time));
  const title: Title = {
    text: 'Your title', x: 0.5, y: 0.5, size: 0.09, color: '#ffffff', font: 'Montserrat-800',
    shadow: { color: '#000000', blur: 0.25, x: 0, y: 0.06, opacity: 0.6 },
    ...structuredClone(partial),
    id: uid('t'), start, end: snapFrame(p, start + Math.max(minLength(p), length)),
  };
  p.titles.push(title);
  return title.id;
}

export function addShape(p: ProjectData, partial: Partial<Shape>, time: number): string {
  const length = partial.end !== undefined ? partial.end - (partial.start ?? 0) : DEFAULT_TITLE_SECONDS;
  const start = Math.max(0, snapFrame(p, time));
  const shape: Shape = {
    type: 'rect', x: 0.5, y: 0.5, w: 0.3, h: 0.2, fill: '#ff6a4d',
    ...structuredClone(partial),
    id: uid('s'), start, end: snapFrame(p, start + Math.max(minLength(p), length)),
  };
  (p.shapes ??= []).push(shape);
  return shape.id;
}

/** adds a marker unless one is already on that frame; returns its id either way */
export function addMarker(p: ProjectData, t: number, extra: Partial<Marker> = {}): string {
  t = Math.max(0, snapFrame(p, t));
  const there = p.markers?.find((m) => Math.abs(m.t - t) < 0.5 / p.fps);
  if (there) return there.id;
  const marker: Marker = { ...extra, id: uid('m'), t };
  (p.markers ??= []).push(marker);
  p.markers.sort((a, b) => a.t - b.t);
  return marker.id;
}

export function removeMarker(p: ProjectData, id: string) {
  if (p.markers) p.markers = p.markers.filter((m) => m.id !== id);
}

/** Slip: show an earlier or later part of the file without moving the item on the timeline. */
export function slipItem(p: ProjectData, media: MediaById, id: string, seconds: number) {
  const f = findItem(p, id);
  if (!f || !isTimed(f.kind) || isLocked(p, f)) return;
  unfill(p, [id]);
  const c = f.item as Clip;
  const m = media[c.mediaId];
  if (!m || m.type === 'image' || m.duration === null) return;
  const length = c.out - c.in;
  const newIn = Math.max(0, Math.min(Math.max(0, m.duration - length), c.in + seconds * speedOf(c)));
  if (Math.abs(newIn - c.in) < 1e-9) return;
  c.in = round6(newIn);
  c.out = round6(Math.min(m.duration, newIn + length));
}

/** Roll: move the cut between two adjacent items; together they keep their total length. */
export function rollEdit(p: ProjectData, media: MediaById, leftId: string, rightId: string, t: number) {
  const a = findItem(p, leftId), b = findItem(p, rightId);
  if (!a || !b || !isTimed(a.kind) || !isTimed(b.kind) || isLocked(p, a) || isLocked(p, b)) return;
  const left = a.item as Clip, right = b.item as Clip;
  if (Math.abs(clipEnd(left) - right.start) > 0.02) return;
  unfill(p, [leftId, rightId]);
  const ml = media[left.mediaId], mr = media[right.mediaId];
  const min = minLength(p);
  if (clipEnd(right) - left.start < 2 * min - 1e-5) return;
  const maxOutLeft = ml?.type === 'image' ? 36000 : (ml?.duration ?? left.out);
  // the ends of the two files limit the roll; both limits fall on frames
  const low = mr?.type === 'image' ? 0 : right.start - right.in / speedOf(right);
  const high = left.start + (maxOutLeft - left.in) / speedOf(left);
  let cut = snapFrame(p, t);
  cut = Math.max(cut, left.start + min, Math.min(right.start, Math.ceil(low * p.fps - 1e-6) / p.fps));
  cut = Math.min(cut, clipEnd(right) - min, Math.max(Math.min(right.start, high), Math.floor(high * p.fps + 1e-6) / p.fps));
  const delta = cut - right.start;
  if (Math.abs(delta) < 1e-9) return;
  left.out = round6(Math.min(maxOutLeft, left.in + (cut - left.start) * speedOf(left)));
  if (mr?.type === 'image') right.out = round6(right.out - delta * speedOf(right));
  else right.in = round6(Math.max(0, right.in + delta * speedOf(right)));
  right.start = round6(clipEnd(left));
  shiftKeys(right, delta);
  clampFades(left);
  clampFades(right);
}

/** Swaps the file behind a clip or sound, keeping its place, length and look. */
export function replaceMedia(p: ProjectData, media: MediaById, id: string, next: MediaItem, magnetic: boolean): boolean {
  if (!magnetic || findItem(p, id)?.kind !== 'clip') return swap(p, media, id, next, magnetic);
  // a shorter file on the magnetic main track makes a shorter video: the music follows
  let done = false;
  keepingMusic(p, () => void (done = swap(p, media, id, next, magnetic)));
  return done;
}

function swap(p: ProjectData, media: MediaById, id: string, next: MediaItem, magnetic: boolean): boolean {
  const f = findItem(p, id);
  if (!f || !isTimed(f.kind) || isLocked(p, f)) return false;
  if (f.kind === 'audio' ? !next.hasAudio : next.type === 'audio') return false;
  unfill(p, [id]);
  delete (f.item as AudioClip).trimmedFrom;
  const c = f.item as Clip;
  const oldEnd = clipEnd(c);
  const length = c.out - c.in;
  if (next.id !== c.mediaId) {
    // further sound tracks are part of the file that goes; the new one brings its own
    delete c.extraSound;
    const tracks = f.kind !== 'audio' && next.type === 'video' ? trackSoundsOf(p, next.id) : null;
    if (tracks) c.extraSound = tracks;
  }
  c.mediaId = next.id;
  delete c.soundFrom;
  const from = next.type === 'video' ? syncedSound(p, media, next.id) : null;
  if (from) c.soundFrom = from;
  if (next.type === 'image') {
    c.in = 0;
    c.out = round6(length);
  } else {
    const total = next.duration ?? length;
    const used = Math.min(length, total);
    c.in = round6(Math.max(0, Math.min(c.in, total - used)));
    c.out = round6(Math.min(total, c.in + used));
    // only a shorter file changes the timing; then the new end belongs on a frame
    if (f.kind !== 'audio' && used < length - 1e-6) wholeFrames(p, c, next);
  }
  clampFades(c);
  if (f.kind === 'clip' && magnetic && clipEnd(c) < oldEnd - 1e-6) rippleClose(p, clipEnd(c), oldEnd, { ...media, [next.id]: next });
  return true;
}

/**
 * Quiet parts of one clip as timeline ranges. `rms` is the loudness per 20 ms of the file the
 * clip's sound comes from: its own, or the recording named by `soundFrom`, outside of which
 * the clip is silent. `threshold` is an RMS level 0..1, `minSeconds` the shortest pause to
 * report and `padding` the breathing room left on both sides.
 */
export function silentRanges(clip: TimedSound, rms: number[], threshold: number, minSeconds: number, padding: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  if (!rms.length) return out;
  const speed = speedOf(clip);
  const step = 0.02;
  const offset = clip.soundFrom?.offset ?? 0;
  const head = clip.in + offset, tail = clip.out + offset;
  const first = Math.floor(head / step + 1e-6), last = Math.ceil(tail / step - 1e-6);
  let from: number | null = null;
  for (let i = first; i <= last; i++) {
    const quiet = i < last && (rms[i] ?? 0) < threshold;
    if (quiet) from ??= i;
    else if (from !== null) {
      let a = Math.max(head, from * step), b = Math.min(tail, i * step);
      if (b - a >= minSeconds - 1e-9) {
        if (a > head + 1e-3) a += padding;
        if (b < tail - 1e-3) b -= padding;
        if (b - a > 0.05) out.push({ start: clip.start + (a - head) / speed, end: clip.start + (b - head) / speed });
      }
      from = null;
    }
  }
  return out;
}

// ------------------------------------------------------------------ music that is added

export const MUSIC_TAIL_FADE = 1.5;
export const DEFAULT_DUCKING = { enabled: true, amount: 0.7 };

export interface MusicSettled {
  /** sounds cut back to the end of the picture, with what they were before */
  trimmed: { id: string; out: number; fadeOut: number }[];
  /** ducking was turned on because music now plays over speech */
  ducked: boolean;
  /** music that only begins where there is nothing left to see */
  late: string[];
}

/** where the picture ends: the last clip or overlay */
export function pictureEnd(p: ProjectData): number {
  return [...p.clips, ...(p.overlays ?? [])].reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

/** the last moment there is anything to see: clips, overlays, titles and graphics */
export function visibleEnd(p: ProjectData): number {
  return [...p.titles, ...(p.shapes ?? [])].reduce((m, c) => Math.max(m, c.end), pictureEnd(p));
}

/** what an added sound is taken for */
const soundRole = (m: MediaItem): NonNullable<AudioClip['role']> => (m.speech ? 'voice' : (m.duration ?? 0) > 20 ? 'music' : 'sfx');

/**
 * Where a sound added "at the playhead" starts. With the playhead at the end of the video,
 * where playing it through leaves it, there is nothing for music to play under: the first
 * piece of music then goes under the whole video.
 */
export function soundTime(p: ProjectData, media: MediaItem, playhead: number): number {
  const end = visibleEnd(p);
  const under = media.type === 'audio' && soundRole(media) === 'music' && end > 0 && playhead >= end - 0.5 && !p.audio.some((a) => a.role === 'music');
  return under ? 0 : playhead;
}

/**
 * Runs an edit that takes footage out. Music under a cut stays where it is, so its end would
 * then hang over black: music that ran no further than the picture still does afterwards,
 * with a short fade. Pieces that carry each other on count as one; those left with nothing to
 * play under go. Music that was already longer than the picture was left so on purpose.
 */
export function keepingMusic(p: ProjectData, cut: () => void): void {
  const before = visibleEnd(p);
  const links = musicLinks(p);
  /** for each sound the first piece of its run, and for each run where it stops */
  const first = new Map<string, string>();
  const stop = new Map<string, number>();
  for (const a of [...p.audio].sort((x, y) => x.start - y.start)) {
    const link = links.get(a.id);
    const run = link?.joined ? (first.get(link.after) ?? link.after) : a.id;
    first.set(a.id, run);
    stop.set(run, Math.max(stop.get(run) ?? 0, clipEnd(a)));
  }
  // music that fills the video is fitted again after every edit (see keepFills)
  const fitted = new Set(p.audio
    .filter((a: AudioClip) => !a.fill && a.role !== 'voice' && a.role !== 'sfx' && stop.get(first.get(a.id)!)! <= before + 0.05)
    .map((a) => a.id));
  cut();
  const end = visibleEnd(p);
  if (!(end > 0 && end < before - 1e-3)) return;
  const fade = (a: AudioClip, wanted = MUSIC_TAIL_FADE) => {
    if (!(a.fadeOut > 0)) a.fadeOut = round6(Math.min(wanted, clipDuration(a) / 2));
  };
  for (const a of [...p.audio].sort((x, y) => x.start - y.start) as AudioClip[]) {
    if (!fitted.has(a.id) || isLockedKey(p, `audio-${a.track ?? 0}`)) continue;
    const link = links.get(a.id);
    const carried = link?.joined ? predecessor(p, links, a.id) : null;
    // it only carried the music on, and (almost) nothing is left for it to play under
    if (carried && fitted.has(carried.after.id) && a.start >= end - MIN_PIECE) {
      removeById(p, a.id);
      fade(carried.after, a.fadeOut > 0 ? a.fadeOut : MUSIC_TAIL_FADE);
      continue;
    }
    if (a.start >= end - 1e-3 || clipEnd(a) <= end + 1e-3) continue;
    a.trimmedFrom ??= a.out;
    a.out = round6(a.in + (end - a.start) * speedOf(a));
    fade(a);
    clampFades(a);
  }
}

/** moves music that began after the end to the start of the video, and fits it there */
export function putMusicUnder(p: ProjectData, media: MediaById, ids: string[]): void {
  for (const a of p.audio) {
    if (!ids.includes(a.id) || isLocked(p, findItem(p, a.id)!)) continue;
    a.start = 0;
    a.track = freeLane(p, 'audio', a.track ?? 0, 0, clipDuration(a), [a.id]);
  }
  settleMusic(p, media, ids);
}

/**
 * What goes without saying after music was added: it ends with the picture (short fade), and
 * it is lowered under speech if it plays over footage that has sound. Only for `ids` that are
 * still music; ducking is left alone once the project has a setting of its own.
 */
export function settleMusic(p: ProjectData, media: MediaById, ids: string[]): MusicSettled {
  const out: MusicSettled = { trimmed: [], ducked: false, late: [] };
  const end = pictureEnd(p);
  const seen = visibleEnd(p);
  for (const a of p.audio) {
    if (!ids.includes(a.id) || a.role !== 'music') continue;
    if (seen > 0 && a.start >= seen - 0.5 && clipEnd(a) > seen + 0.05) out.late.push(a.id);
    else if (end > 0 && a.start < end - 0.5 && clipEnd(a) > end + 0.05 && !a.keyframes) {
      out.trimmed.push({ id: a.id, out: a.out, fadeOut: a.fadeOut });
      (a as AudioClip).trimmedFrom ??= a.out;
      a.out = round6(a.in + (end - a.start) * speedOf(a));
      a.fadeOut = round6(Math.min(MUSIC_TAIL_FADE, clipDuration(a) / 2));
      clampFades(a);
    }
    const under = (c: Clip | AudioClip) => !c.muted && c.start < clipEnd(a) - 0.05 && clipEnd(c) > a.start + 0.05;
    const spoken = [...p.clips, ...(p.overlays ?? [])].some((c) => under(c) && (!!c.soundFrom || !!media[c.mediaId]?.hasAudio))
      || p.audio.some((c) => c.role === 'voice' && under(c));
    if (spoken && !p.ducking) {
      p.ducking = { ...DEFAULT_DUCKING };
      out.ducked = true;
    }
  }
  return out;
}

/** gives trimmed music its full length back, moving it to a free lane if it now needs one */
export function restoreLength(p: ProjectData, before: { id: string; out: number; fadeOut: number }[]) {
  for (const b of before) {
    const a = p.audio.find((x) => x.id === b.id);
    if (!a || isLocked(p, findItem(p, a.id)!)) continue;
    a.out = b.out;
    a.fadeOut = b.fadeOut;
    delete (a as AudioClip).trimmedFrom;
    clampFades(a);
    a.track = freeLane(p, 'audio', a.track ?? 0, a.start, clipDuration(a), [a.id]);
  }
}

// ------------------------------------------------------------------ one part of the video

/**
 * The part of the video between two moments, as a video of its own that starts at 0: what a
 * Short is made from. Everything that plays there is kept and cut to fit; the project it is
 * taken from is not changed.
 */
export function extractRange(p: ProjectData, media: MediaById, start: number, end: number): ProjectData {
  const out = structuredClone(p);
  const frame = 1 / out.fps;
  let from = Math.max(0, snapFrame(out, start));
  let to = snapFrame(out, end);
  // a flash of the neighbouring clip at either edge is not part of what was marked
  for (const c of out.clips) {
    if (clipEnd(c) > from && clipEnd(c) - from < SLIVER / 2 && c.start < from) from = clipEnd(c);
    if (c.start < to && to - c.start < SLIVER / 2 && clipEnd(c) > to) to = c.start;
  }
  const outside = (a: number, b: number) => Math.min(b, to) - Math.max(a, from) < frame - 1e-4;
  const sound = <T extends Clip>(items: T[]) => items.filter((c) => {
    if (outside(c.start, clipEnd(c))) return false;
    const speed = speedOf(c);
    const head = Math.max(0, from - c.start), tail = Math.max(0, clipEnd(c) - to);
    if (head > 1e-4) {
      if (media[c.mediaId]?.type === 'image') c.out = round6(c.out - head * speed);
      else c.in = round6(c.in + head * speed);
      shiftKeys(c, head);
      c.fadeIn = 0;
      c.transition = null;
      c.animIn = null;
    }
    if (tail > 1e-4) {
      c.out = round6(c.out - tail * speed);
      c.fadeOut = 0;
      c.animOut = null;
    }
    c.start = round6(Math.max(0, c.start - from));
    clampFades(c);
    return true;
  });
  const span = <T extends Title | Shape>(items: T[]) => items.filter((t) => {
    if (outside(t.start, t.end)) return false;
    if (from - t.start > 1e-4) {
      shiftKeys(t, from - t.start);
      t.animIn = null;
    }
    if (t.end - to > 1e-4) t.animOut = null;
    t.start = round6(Math.max(0, t.start - from));
    t.end = round6(Math.min(t.end, to) - from);
    return true;
  });

  out.clips = sound(out.clips);
  out.clips.sort((a, b) => a.start - b.start);
  if (out.clips[0] && out.clips[0].start < 1e-4) out.clips[0].transition = null;
  if (out.overlays) out.overlays = sound(out.overlays);
  const cutMusic = new Set(out.audio.filter((a) => isMusic(a) && clipEnd(a) > to + 1e-4).map((a) => a.id));
  out.audio = sound(out.audio) as AudioClip[];
  for (const a of out.audio as AudioClip[]) {
    delete a.fill;
    delete a.trimmedFrom;
    if (cutMusic.has(a.id)) a.fadeOut = round6(Math.min(MUSIC_TAIL_FADE, clipDuration(a) / 2));
  }
  out.titles = span(out.titles);
  if (out.shapes) out.shapes = span(out.shapes);
  if (out.captions) {
    out.captions = out.captions.filter((c) => {
      if (outside(c.start, c.end)) return false;
      // words belong to the moment they are spoken: those outside are not heard any more
      if (c.words?.length) {
        const kept = c.words.filter((w) => (w.start + w.end) / 2 >= from && (w.start + w.end) / 2 < to);
        if (!kept.length) return false;
        if (kept.length !== c.words.length) c.text = joinWords(kept);
        c.words = kept.map((w) => ({ ...w, start: round6(Math.max(0, w.start - from)), end: round6(Math.min(w.end, to) - from) }));
      }
      c.start = round6(Math.max(0, c.start - from));
      c.end = round6(Math.min(c.end, to) - from);
      return c.end - c.start > 1e-4;
    });
  }
  if (out.markers) out.markers = out.markers.filter((m) => m.t >= from - 1e-4 && m.t < to).map((m) => ({ ...m, t: round6(Math.max(0, m.t - from)) }));
  return out;
}

// ------------------------------------------------------------------ music that runs on

/** a piece of music shorter than this is not worth starting */
const MIN_PIECE = 1;
/** where music fills the video, it starts over for what is left unless that is only a moment */
const MIN_REPEAT = 0.25;
const MAX_PIECES = 500;

/** speech and effects belong to a moment of the footage; music is a bed under it */
const isMusic = (a: AudioClip) => a.role !== 'voice' && a.role !== 'sfx';

interface Link {
  after: string;
  gap: number;
  /** close enough to be heard as one piece (copies made a frame early count) */
  joined: boolean;
  /** joined, and the same file: it goes where the piece before it goes */
  carries: boolean;
}

/**
 * Which sound carries on which: for each, the one that ends last before it, on its track or
 * from the same file. Listed in order of their starts.
 */
function musicLinks(p: ProjectData): Map<string, Link> {
  const sorted = [...p.audio].sort((a, b) => a.start - b.start);
  const near = 1.5 / p.fps;
  const links = new Map<string, Link>();
  sorted.forEach((b, i) => {
    if (b.role === 'voice') return;
    let best: AudioClip | null = null;
    for (const a of sorted.slice(0, i)) {
      const sameFile = a.mediaId === b.mediaId;
      if (a.role === 'voice' || a.start >= b.start - 1e-4 || clipEnd(a) > b.start + near) continue;
      if (!sameFile && ((a.track ?? 0) !== (b.track ?? 0) || !isMusic(a) || !isMusic(b))) continue;
      if (!best || clipEnd(a) > clipEnd(best)) best = a;
    }
    if (!best) return;
    const gap = b.start - clipEnd(best);
    // apart from each other, only two pieces of music must be kept from colliding
    if (gap > near && !(isMusic(best) && isMusic(b))) return;
    links.set(b.id, { after: best.id, gap, joined: gap <= near, carries: gap <= near && best.mediaId === b.mediaId });
  });
  return links;
}

/** the piece that `id` follows now: the one before it, or if that was cut away, the one before that */
function predecessor(p: ProjectData, links: Map<string, Link>, id: string): { after: AudioClip; gap: number; joined: boolean } | null {
  let link = links.get(id);
  if (!link) return null;
  let joined = link.joined;
  for (;;) {
    const after = p.audio.find((a) => a.id === link!.after);
    if (after) return { after, gap: link.gap, joined };
    const up = links.get(link.after);
    if (!up) return null;
    joined &&= up.joined;
    link = { ...link, after: up.after };
  }
}

/**
 * After footage moved, two pieces of music never play on top of each other. More of the same
 * file stays back to back with the piece before it; a different song keeps the place the edit
 * gave it, and the song before it fades out where it begins. `links` are from before the edit.
 */
function rejoin(p: ProjectData, links: Map<string, Link>): void {
  const locked = (a: AudioClip) => isLockedKey(p, `audio-${a.track ?? 0}`);
  for (const id of links.keys()) {
    const b = p.audio.find((a) => a.id === id);
    if (!b || locked(b)) continue;
    const before = predecessor(p, links, id);
    if (!before) continue;
    const a = before.after;
    const end = clipEnd(a);
    if (before.joined && a.mediaId === b.mediaId) b.start = round6(end + Math.max(0, before.gap));
    else if (b.start < end - 1e-4 && b.start >= a.start - 1e-4) {
      if (a.mediaId !== b.mediaId && !locked(a) && b.start - a.start >= MIN_PIECE) {
        a.out = round6(a.in + (b.start - a.start) * speedOf(a));
        if (!(a.fadeOut > 0)) a.fadeOut = round6(Math.min(MUSIC_TAIL_FADE, clipDuration(a) / 2));
        clampFades(a);
      } else b.start = round6(end);
    }
  }
}

/** a sound that would overlap its neighbour by less than a frame sits right next to it instead */
function flush(p: ProjectData, lane: number, start: number, length: number, except?: string): number {
  const frame = 1 / p.fps + 1e-4;
  for (const a of p.audio) {
    if (a.id === except || (a.track ?? 0) !== lane) continue;
    if (start < clipEnd(a) && clipEnd(a) - start < frame) return round6(clipEnd(a));
    if (start < a.start && start + length > a.start && start + length - a.start < frame && a.start >= length) return round6(a.start - length);
  }
  return start;
}

// ------------------------------------------------------------------ music that fills the video

/** all pieces of the looped bed `id` belongs to, in order; just the item if it is not looped */
export function fillGroup(p: ProjectData, id: string): string[] {
  const own = (p.audio.find((a) => a.id === id) as AudioClip | undefined)?.fill?.id;
  if (!own) return [id];
  return p.audio.filter((a: AudioClip) => a.fill?.id === own).sort((a, b) => a.start - b.start).map((a) => a.id);
}

/**
 * The items a fade at one edge of these is set on. A looped bed is one piece of music: it fades
 * in at its first piece and out at its last, not at every repeat.
 */
export function fadeTargets(p: ProjectData, ids: Iterable<string>, edge: 'in' | 'out'): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    const bed = fillGroup(p, id);
    out.add(edge === 'in' ? bed[0] : bed[bed.length - 1]);
  }
  return [...out];
}

/**
 * The user changed pieces by hand: their beds stop following the video. With `partOnly`, a bed
 * of which every piece is meant (moved as a whole) goes on following it.
 */
function unfill(p: ProjectData, ids: Iterable<string>, partOnly = false): void {
  const meant = new Set(ids);
  const groups = new Set(p.audio.filter((a: AudioClip) => meant.has(a.id) && a.fill).map((a: AudioClip) => a.fill!.id));
  for (const group of groups) {
    const pieces = (p.audio as AudioClip[]).filter((a) => a.fill?.id === group);
    if (!partOnly || !pieces.every((a) => meant.has(a.id))) for (const a of pieces) delete a.fill;
  }
}

/** a bed from `start` plays until the picture ends, or until other music takes over */
function fillStop(p: ProjectData, head: AudioClip): number | null {
  const others = p.audio.filter((a) => a.role === 'music' && a.mediaId !== head.mediaId && a.start > head.start + MIN_PIECE);
  const stop = Math.min(visibleEnd(p), ...others.map((a) => a.start));
  return stop > head.start + MIN_PIECE ? stop : null;
}

/**
 * Lays the pieces of one bed back to back on one track from the first one up to `stop`: whole
 * copies of the looped part, a shorter last one that fades out. Pieces that exist keep their
 * own settings; missing ones are copies of the first, surplus ones go.
 */
function layFill(p: ProjectData, pieces: AudioClip[], stop: number): string[] {
  const head = pieces[0];
  const info = { ...head.fill! };
  const speed = speedOf(head);
  const whole = (info.out - head.in) / speed;
  const length = stop - head.start;
  let count = Math.max(1, Math.ceil(length / whole - 1e-6));
  if (count > 1 && length - (count - 1) * whole < MIN_REPEAT) count--;
  count = Math.min(count, MAX_PIECES);
  const oldTail = pieces.find((a) => a.id === info.tail);
  // a fade set by hand on the last piece is the one to keep at the end
  if (oldTail && (info.given === undefined || Math.abs(oldTail.fadeOut - info.given) > 1e-6)) info.fade = oldTail.fadeOut;
  const taken = new Set(allItems(p).map((f) => f.item.id));
  const laid: AudioClip[] = [];
  for (let i = 0; i < count; i++) {
    let piece = pieces[i];
    if (!piece) {
      const { keyframes: _keys, ...plain } = structuredClone(head);
      let id = `${info.id}-${i}`;
      while (taken.has(id)) id += 'x';
      piece = { ...plain, id, fadeIn: 0, fadeOut: 0 };
      p.audio.push(piece);
    }
    piece.start = round6(head.start + i * whole);
    piece.in = head.in;
    const part = Math.min(whole, stop - piece.start);
    piece.out = part >= whole - 1e-6 ? info.out : round6(head.in + part * speed);
    piece.track = head.track ?? 0;
    laid.push(piece);
  }
  const tail = laid[laid.length - 1];
  if (oldTail && oldTail !== tail && laid.includes(oldTail)) oldTail.fadeOut = 0;
  // also when it stays the last one: a fade that was shortened with it comes back whole
  tail.fadeOut = info.fade;
  // one piece of music: nothing fades where one repeat goes on into the next
  for (const piece of laid) {
    if (piece !== laid[0]) piece.fadeIn = 0;
    if (piece !== tail) piece.fadeOut = 0;
    clampFades(piece);
  }
  info.tail = tail.id;
  info.given = tail.fadeOut;
  for (const piece of laid) piece.fill = { ...info };
  const surplus = new Set(pieces.slice(count).map((a) => a.id));
  p.audio = p.audio.filter((a) => !surplus.has(a.id));
  // anything else that is now in the way moves to another track
  const ids = new Set(laid.map((a) => a.id));
  const lane = head.track ?? 0;
  for (const other of p.audio) {
    if (ids.has(other.id) || (other.track ?? 0) !== lane) continue;
    if (other.start < clipEnd(tail) - 1e-4 && clipEnd(other) > head.start + 1e-4) {
      other.track = freeLane(p, 'audio', lane + 1, other.start, clipDuration(other), [other.id]);
    }
  }
  return laid.map((a) => a.id);
}

/**
 * Music that fills the video still does after any edit: longer or shorter with the picture,
 * moved as a whole, or cut back where other music now begins. A bed that was taken apart by
 * hand is left as ordinary pieces.
 */
export function keepFills(p: ProjectData): void {
  const groups = new Map<string, AudioClip[]>();
  for (const a of p.audio as AudioClip[]) {
    if (a.fill) groups.set(a.fill.id, [...(groups.get(a.fill.id) ?? []), a]);
  }
  for (const pieces of groups.values()) {
    pieces.sort((a, b) => a.start - b.start);
    const head = pieces[0];
    if (pieces.some((a) => isLockedKey(p, `audio-${a.track ?? 0}`))) continue;
    const speed = speedOf(head);
    const intact = (head.fill!.out - head.in) / speed >= MIN_PIECE && pieces.every((a, i) =>
      a.mediaId === head.mediaId && (a.track ?? 0) === (head.track ?? 0) && speedOf(a) === speed && Math.abs(a.in - head.in) < 1e-3
      && (i === 0 || Math.abs(a.start - clipEnd(pieces[i - 1])) < 1.5 / p.fps));
    if (!intact) {
      for (const a of pieces) delete a.fill;
      continue;
    }
    const stop = fillStop(p, head);
    if (stop !== null) layFill(p, pieces, stop);
  }
}

/**
 * Loops a piece of music back to back until the picture ends, on one track, with a fade at
 * the end; other copies of it that would play at the same time go. Returns the new pieces,
 * or a sentence that says why it cannot be done.
 */
export function fillWithMusic(p: ProjectData, media: MediaById, id: string): string[] | string {
  const found = findItem(p, id);
  if (!found || found.kind !== 'audio') return 'Select a piece of music on the timeline first.';
  if (isLocked(p, found)) return 'That track is locked. Unlock it in the timeline first.';
  if (!(visibleEnd(p) > MIN_PIECE)) return 'Add footage first: the music goes as far as the picture does.';
  // start from the first piece of a row of copies
  const links = musicLinks(p);
  let head = found.item as AudioClip;
  for (let before = predecessor(p, links, head.id); before?.joined && before.after.mediaId === head.mediaId; before = predecessor(p, links, head.id)) {
    if (isLockedKey(p, `audio-${before.after.track ?? 0}`)) break;
    head = before.after;
  }
  const total = media[head.mediaId]?.duration ?? head.out;
  const out = Math.min(total, Math.max(head.out, head.fill?.out ?? 0, head.trimmedFrom ?? 0));
  if ((out - head.in) / speedOf(head) < MIN_PIECE) return 'This piece is too short to loop.';
  const row = p.audio.filter((a) => a.id === head.id || (a.mediaId === head.mediaId && a.role !== 'voice' && a.start >= head.start - 1e-4));
  const last = row.reduce((a, b) => (clipEnd(b) > clipEnd(a) ? b : a));
  const fade = last.fadeOut > 0 ? last.fadeOut : MUSIC_TAIL_FADE;
  // copies further along are replaced by the loop; one from before stops where it begins
  const gone = new Set(row.filter((a) => a.id !== head.id && !isLockedKey(p, `audio-${a.track ?? 0}`)).map((a) => a.id));
  unfill(p, [head.id, ...gone]);
  p.audio = p.audio.filter((a) => !gone.has(a.id));
  if (head.start >= visibleEnd(p) - MIN_PIECE) head.start = 0;
  for (const a of p.audio) {
    if (a === head || a.mediaId !== head.mediaId || a.role === 'voice' || isLockedKey(p, `audio-${a.track ?? 0}`)) continue;
    if (a.start < head.start && clipEnd(a) > head.start + 1e-4) {
      a.out = round6(a.in + (head.start - a.start) * speedOf(a));
      clampFades(a);
    }
  }
  head.role = 'music';
  delete head.trimmedFrom;
  const stop = fillStop(p, head);
  if (stop === null) return 'Other music already takes over there.';
  head.track = freeLane(p, 'audio', head.track ?? 0, head.start, stop - head.start, [head.id]);
  head.fadeOut = 0;
  head.fill = { id: uid('f'), out: round6(out), fade };
  return layFill(p, [head], stop);
}

// ------------------------------------------------------------------ settings carried between items

/** what can be copied from one item to others */
export type SettingGroup = 'look' | 'color' | 'effects' | 'sound' | 'size' | 'punch' | 'motion' | 'anim';
export type SettingSource = Clip | OverlayClip | AudioClip;

const PICTURE_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity'] as const;

const copy = <T>(value: T): T => (value === undefined ? value : structuredClone(value));
const put = (target: any, key: string, value: unknown) => {
  if (value === undefined) delete target[key];
  else target[key] = copy(value);
};

/**
 * Gives the items `ids` the chosen settings of `from`. Picture settings only go to video
 * clips and images. Returns how many items changed; locked tracks are left alone.
 */
export function applySettings(p: ProjectData, media: MediaById, from: SettingSource, ids: string[], groups: readonly SettingGroup[]): number {
  let changed = 0;
  for (const f of allItems(p)) {
    if (!ids.includes(f.item.id) || f.item.id === from.id || !isTimed(f.kind) || isLocked(p, f)) continue;
    const c = f.item as Clip;
    const picture = f.kind !== 'audio';
    // a clip whose sound was detached is heard through that copy: the copy gets the sound
    // settings and the clip stays muted, or the sound would play twice
    const detached = picture && c.muted && groups.includes('sound') ? detachedSound(p, c) : [];
    const copies = detached.filter((a) => a.id !== from.id && !isLockedKey(p, `audio-${a.track ?? 0}`));
    const was = JSON.stringify([c, copies]);
    for (const group of groups) {
      if (group === 'sound') {
        if (!c.soundFrom && media[c.mediaId] && !media[c.mediaId]!.hasAudio) continue;
        // muted only because its own sound was detached: that mutes nobody else
        const unasked = !!from.muted && detachedSound(p, from).length > 0;
        for (const t of [c, ...copies] as TimedSound[]) {
          t.volume = from.volume;
          if (!unasked && !(t === c && detached.length)) put(t, 'muted', from.muted);
          put(t, 'audioFx', from.audioFx);
          if (t.keyframes?.volume) delete t.keyframes.volume;
        }
        // the levels of further sound tracks too, where both play the same one
        for (const x of picture ? (c.extraSound ?? []) : []) {
          x.volume = (from as Clip).extraSound?.find((y) => y.mediaId === x.mediaId)?.volume ?? x.volume;
        }
        continue;
      }
      if (!picture || !('mediaId' in from)) continue;
      const src = from as Clip;
      if (group === 'look') put(c, 'look', src.look);
      else if (group === 'color') put(c, 'color', src.color);
      else if (group === 'effects') {
        put(c, 'effects', src.effects);
        put(c, 'chroma', src.chroma);
      } else if (group === 'punch') put(c, 'punch', src.punch);
      else if (group === 'size') for (const key of ['transform', 'blend', 'mask', 'border', 'shadow', 'backdrop'] as const) put(c, key, src[key]);
      else if (group === 'anim') {
        const fit = (a: Clip['animIn']) => (a ? { ...a, duration: Math.min(a.duration, clipDuration(c) / 2) } : a);
        put(c, 'animIn', fit(src.animIn));
        put(c, 'animOut', fit(src.animOut));
      } else if (group === 'motion') {
        // movements keep their shape: their times stretch to the length of the new clip
        const ratio = clipDuration(c) / Math.max(1e-6, clipDuration(src));
        for (const prop of PICTURE_PROPS) {
          const list = src.keyframes?.[prop];
          if (list?.length) (c.keyframes ??= {})[prop] = list.map((k) => ({ ...k, t: round6(k.t * ratio) }));
          else if (c.keyframes) delete c.keyframes[prop];
        }
      }
    }
    for (const t of [c, ...copies] as TimedSound[]) if (t.keyframes && !Object.keys(t.keyframes).length) delete t.keyframes;
    if (JSON.stringify([c, copies]) !== was) changed++;
  }
  return changed;
}

// ------------------------------------------------------------------ detached sound

/**
 * The sound items that play a picture clip's own sound: what "Detach audio" made of it, also
 * after that was moved, trimmed or split (the same stretch of the same file, for the most part).
 */
export function detachedSound(p: ProjectData, clip: TimedSound): AudioClip[] {
  const heard = (x: TimedSound) => {
    const offset = x.soundFrom?.offset ?? 0;
    return { file: x.soundFrom?.mediaId ?? x.mediaId, from: x.in + offset, to: x.out + offset };
  };
  const shares = (a: { from: number; to: number }, b: { from: number; to: number }) =>
    Math.min(a.to, b.to) - Math.max(a.from, b.from) > Math.min(a.to - a.from, b.to - b.from) / 2;
  const mine = heard(clip);
  return p.audio.filter((a) => {
    if (a.id === clip.id) return false;
    const theirs = heard(a);
    return (a.mediaId === clip.mediaId && shares({ from: a.in, to: a.out }, { from: clip.in, to: clip.out }))
      || (theirs.file === mine.file && shares(theirs, mine));
  });
}

/**
 * Mutes or unmutes items. A clip whose sound was detached would play it twice, so it is only
 * unmuted when such clips are all that was asked for, not along with everything else.
 */
export function setMuted(p: ProjectData, ids: string[], muted: boolean): void {
  const found = allItems(p).filter((f) => ids.includes(f.item.id) && isTimed(f.kind) && !isLocked(p, f));
  const detached = muted ? [] : found.filter((f) => f.kind !== 'audio' && detachedSound(p, f.item as Clip).length);
  const left = new Set(detached.length < found.length ? detached : []);
  for (const f of found) if (!left.has(f)) (f.item as Clip).muted = muted;
}

/**
 * Who "all clips" and "all clips from this file" mean for the item `id`. Looks and colour go to
 * every video clip; size, position and animation stay within the same kind of track (a B-roll
 * layout is not pressed onto the main track); sound goes to every clip that has sound.
 */
export function settingTargets(p: ProjectData, media: MediaById, id: string, scope: 'all' | 'file', groups: readonly SettingGroup[]): string[] {
  const source = findItem(p, id);
  if (!source || !isTimed(source.kind)) return [];
  const soundOnly = groups.every((g) => g === 'sound');
  const layout = groups.some((g) => g === 'size' || g === 'punch' || g === 'motion' || g === 'anim');
  const from = source.item as AudioClip;
  return allItems(p).filter((f) => {
    if (f.item.id === id || !isTimed(f.kind) || isLocked(p, f)) return false;
    const c = f.item as AudioClip;
    if (f.kind === 'audio' && !soundOnly) return false;
    if (soundOnly && !c.soundFrom && !media[c.mediaId]?.hasAudio) return false;
    if (scope === 'file') return c.mediaId === from.mediaId;
    if (source.kind === 'audio') return f.kind === 'audio' && c.role === from.role;
    if (f.kind === 'audio') return false;
    return !layout || f.kind === source.kind;
  }).map((f) => f.item.id);
}

// ------------------------------------------------------------------ punch-in

export const DEFAULT_PUNCH = { zoom: 1.15, x: 0.5, y: 0.42 };
export type Punch = NonNullable<Clip['punch']>;

/** punches video clips and images in, or (null) out again */
export function setPunch(p: ProjectData, ids: string[], punch: Punch | null): number {
  let changed = 0;
  for (const f of allItems(p)) {
    if (!ids.includes(f.item.id) || (f.kind !== 'clip' && f.kind !== 'overlay') || isLocked(p, f)) continue;
    if (punch) f.item.punch = { ...punch };
    else delete f.item.punch;
    changed++;
  }
  return changed;
}

/**
 * Every other cut of the main track: the first clip stays wide, the next is punched in, and so
 * on. Returns how many clips are punched in afterwards.
 */
export function alternatePunch(p: ProjectData, punch: Punch = DEFAULT_PUNCH): number {
  if (isLockedKey(p, 'main')) return 0;
  sortMain(p);
  let punched = 0;
  p.clips.forEach((c, i) => {
    if (i % 2) {
      c.punch = { ...punch };
      punched++;
    } else delete c.punch;
  });
  return punched;
}

// ------------------------------------------------------------------ sound from another recording

/** everything that plays the camera file `videoId`: its clips, and sound detached from it */
function usesOf(p: ProjectData, videoId: string): Found[] {
  return allItems(p).filter((f) => isTimed(f.kind) && (f.item as Clip).mediaId === videoId);
}

/**
 * Makes every use of the video `videoId` sound like the file `soundId`, `offset` seconds apart,
 * so cuts made before or after stay in step. `remove` is the separate sound item that is no
 * longer wanted. Returns the ids of the items that now use the recording.
 */
export function setSoundFrom(p: ProjectData, videoId: string, soundId: string, offset: number, remove?: string): string[] {
  const done: string[] = [];
  const uses = usesOf(p, videoId).filter((f) => !isLocked(p, f));
  // a clip whose sound was detached stays muted: the detached item is what is heard
  const covered = new Set(uses.filter((f) => f.kind !== 'audio' && (f.item as Clip).muted && detachedSound(p, f.item as Clip).length));
  for (const f of uses) {
    const c = f.item as Clip;
    c.soundFrom = { mediaId: soundId, offset: round6(offset) };
    if (!covered.has(f)) delete c.muted;
    done.push(c.id);
  }
  if (done.length) (p.syncedSound ??= {})[videoId] = { sound: soundId, offset: round6(offset) };
  if (done.length && remove) deleteItems(p, [remove], { magnetic: false });
  return done;
}

/**
 * The separate recording a video file is lined up with here, as the `soundFrom` of a new use
 * of it; null when it plays its own sound. With `media`, a recording noted for the video is
 * used even when no clip of it is left, unless the file has been deleted since.
 */
export function syncedSound(p: ProjectData, media: MediaById | undefined, videoId: string): { mediaId: string; offset: number } | null {
  const noted = p.syncedSound?.[videoId];
  if (noted && media?.[noted.sound]?.hasAudio && Number.isFinite(noted.offset)) return { mediaId: noted.sound, offset: noted.offset };
  const use = usesOf(p, videoId).find((f) => (f.item as Clip).soundFrom && !isLocked(p, f));
  return use ? { ...(use.item as Clip).soundFrom! } : null;
}

/** the camera's own sound again */
export function clearSoundFrom(p: ProjectData, videoId: string): void {
  for (const f of usesOf(p, videoId)) if (!isLocked(p, f)) delete (f.item as Clip).soundFrom;
  delete p.syncedSound?.[videoId];
  if (p.syncedSound && !Object.keys(p.syncedSound).length) delete p.syncedSound;
}

/** moves the other recording earlier or later against the picture, in every use of the video */
export function nudgeSoundFrom(p: ProjectData, videoId: string, seconds: number): void {
  for (const f of usesOf(p, videoId)) {
    const c = f.item as Clip;
    if (c.soundFrom && !isLocked(p, f)) c.soundFrom = { ...c.soundFrom, offset: round6(c.soundFrom.offset + seconds) };
  }
  const noted = p.syncedSound?.[videoId];
  if (noted) p.syncedSound![videoId] = { ...noted, offset: round6(noted.offset + seconds) };
}
