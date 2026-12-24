// Editing operations on a project. Pure functions: they change the object given.
import type { AudioItem, Caption, Clip, Item, MediaInfo, Overlay, ProjectData, Title } from '../../shared/types.ts';
import { itemDuration, itemEnd, speedOf } from '../../shared/timeline.ts';
import { PEAK_RATE } from '../../shared/audio.ts';

export type Kind = 'clip' | 'audio' | 'title' | 'overlay' | 'caption' | 'marker';
export type Ref = `${Kind}:${string}`;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const ref = (kind: Kind, id: string): Ref => `${kind}:${id}`;
export const splitRef = (r: Ref) => {
  const i = r.indexOf(':');
  return { kind: r.slice(0, i) as Kind, id: r.slice(i + 1) };
};

const LISTS = { clip: 'clips', audio: 'audio', title: 'titles', overlay: 'overlays', caption: 'captions', marker: 'markers' } as const;

export function listOf(p: ProjectData, kind: Kind): any[] {
  return ((p as any)[LISTS[kind]] ??= []);
}

export function find(p: ProjectData, r: Ref): any {
  const { kind, id } = splitRef(r);
  return ((p as any)[LISTS[kind]] ?? []).find((x: any) => x.id === id);
}

export const startOf = (kind: Kind, it: any): number => (kind === 'marker' ? it.t : it.start);
export const endOf = (kind: Kind, it: any): number =>
  kind === 'title' || kind === 'caption' ? it.end : kind === 'marker' ? it.t : itemEnd(it);

export function setStart(kind: Kind, it: any, start: number) {
  start = Math.max(0, start);
  if (kind === 'marker') it.t = start;
  else if (kind === 'title' || kind === 'caption') {
    const d = start - it.start;
    it.end += d;
    it.start = start;
    if (it.words) for (const w of it.words) { w.s += d; w.e += d; }
  } else it.start = start;
}

/** Rounds a time to the nearest frame. */
export const snapFrame = (p: ProjectData, t: number) => Math.round(t * p.fps) / p.fps;

/* ---------- keeping attached items with the main track ---------- */

type ClipSpan = { id: string; start: number; end: number; in: number; speed: number };
export const spans = (p: ProjectData): ClipSpan[] =>
  [...p.clips].sort((a, b) => a.start - b.start).map((c) => ({ id: c.id, start: c.start, end: itemEnd(c), in: c.in, speed: speedOf(c) }));

/**
 * After the main track changed, move everything that sits on top of it (titles,
 * sounds, overlays, captions, markers) along with the picture it was placed on.
 */
export function follow(p: ProjectData, before: ClipSpan[]) {
  const after = new Map(spans(p).map((s) => [s.id, s]));
  const map = (t: number): number => {
    for (let i = 0; i < before.length; i++) {
      const b = before[i];
      if (t >= b.end - 1e-6) continue;
      // t is before the end of this old clip.
      const a = after.get(b.id);
      if (a) {
        if (t >= b.start - 1e-6) {
          // Same source moment, clamped into the clip's new range.
          const local = (b.in + (t - b.start) * b.speed - a.in) / a.speed;
          return a.start + Math.min(Math.max(0, local), a.end - a.start);
        }
        return Math.max(0, a.start - (b.start - t));
      }
      // Its clip is gone: snap to where the following material now begins.
      for (let j = i + 1; j < before.length; j++) {
        const n = after.get(before[j].id);
        if (n) return n.start;
      }
      for (let j = i - 1; j >= 0; j--) {
        const n = after.get(before[j].id);
        if (n) return n.end;
      }
      return 0;
    }
    const last = before[before.length - 1];
    const a = last && after.get(last.id);
    return a ? a.end + (t - last.end) : t;
  };
  for (const kind of ['audio', 'title', 'overlay', 'caption', 'marker'] as Kind[]) {
    for (const it of listOf(p, kind)) {
      const s = startOf(kind, it);
      // Items that begin at the very start (usually music) stay there.
      if (s <= 1e-6) continue;
      setStart(kind, it, map(s));
    }
  }
  untangle(p);
}

/** Moves overlays or sounds that closing a gap pushed onto each other to a free track. */
function untangle(p: ProjectData) {
  for (const [list, base] of [[p.overlays ?? [], 1], [p.audio, 0]] as const) {
    const placed: (Item & { track?: number })[] = [];
    for (const it of [...list].sort((a, b) => a.start - b.start)) {
      const track = it.track ?? base;
      if (placed.some((o) => (o.track ?? base) === track && o.start < itemEnd(it) - 1e-6 && itemEnd(o) > it.start + 1e-6)) it.track = freeTrack(placed, it.start, itemEnd(it), base);
      placed.push(it);
    }
  }
}

/** Puts main clips back to back from 0 in their current order. */
export function pack(p: ProjectData) {
  p.clips.sort((a, b) => a.start - b.start);
  let t = 0;
  for (const c of p.clips) {
    c.start = t;
    t += itemDuration(c);
  }
}

/** Pushes clips later where they would overlap (free placement mode). */
export function separate(p: ProjectData, fixed?: string) {
  p.clips.sort((a, b) => a.start - b.start || (a.id === fixed ? -1 : b.id === fixed ? 1 : 0));
  let t = 0;
  for (const c of p.clips) {
    if (c.start < t - 1e-9) c.start = t;
    t = itemEnd(c);
  }
}

/** Runs a change to the main track and keeps the rest of the timeline in step. */
export function mainEdit(p: ProjectData, magnet: boolean, change: () => void) {
  const before = spans(p);
  change();
  if (magnet) {
    pack(p);
    follow(p, before);
  } else separate(p);
}

/* ---------- creating ---------- */

export const IMAGE_SECONDS = 4;

export function newItem(media: MediaInfo, start: number): Item & { mediaId: string } {
  return {
    id: uid(), mediaId: media.id, start, in: 0, out: media.type === 'image' ? IMAGE_SECONDS : media.duration!,
    volume: 1, fadeIn: 0, fadeOut: 0,
  };
}

/** First free position at or after t where a clip of length d fits on the main track. */
export function freeSpot(p: ProjectData, t: number, d: number): number {
  for (const s of spans(p)) {
    if (s.end <= t + 1e-6) continue;
    if (s.start >= t + d - 1e-6) break;
    t = s.end;
  }
  return t;
}

export function insertClip(p: ProjectData, clip: Clip, at: number, magnet: boolean) {
  if (magnet) {
    mainEdit(p, true, () => {
      // Insert before the first clip whose middle lies after the drop point.
      const sorted = [...p.clips].sort((a, b) => a.start - b.start);
      const next = sorted.find((c) => c.start + itemDuration(c) / 2 > at);
      clip.start = next ? next.start - 1e-4 : sorted.length ? itemEnd(sorted[sorted.length - 1]) : 0;
      p.clips.push(clip);
    });
  } else {
    clip.start = freeSpot(p, Math.max(0, at), itemDuration(clip));
    p.clips.push(clip);
    separate(p);
  }
}

/** Lowest track (from `from`) that is free for the range. */
export function freeTrack(list: (Item & { track?: number })[], start: number, end: number, from: number, skip?: string): number {
  for (let t = from; ; t++) {
    if (!list.some((o) => o.id !== skip && (o.track ?? from) === t && o.start < end - 1e-6 && itemEnd(o) > start + 1e-6)) return t;
  }
}

/* ---------- splitting and deleting ---------- */

const rebaseKeys = (v: { keyframes?: any[] }, offset: number) => {
  if (v.keyframes) v.keyframes = v.keyframes.map((k) => ({ ...k, t: k.t - offset }));
};

/** Cuts one item in two at timeline time t. Returns the new right part. */
export function splitItem(p: ProjectData, r: Ref, t: number): Ref | null {
  const { kind } = splitRef(r);
  const it = find(p, r);
  if (!it || kind === 'marker') return null;
  const start = it.start;
  const end = endOf(kind, it);
  const min = 0.5 / p.fps;
  if (t <= start + min || t >= end - min) return null;
  const right = structuredClone(it);
  right.id = uid();
  if (kind === 'title') {
    right.start = t;
    it.end = t;
    it.animOut = 'none';
    right.animIn = 'none';
  } else if (kind === 'caption') {
    const words = it.text.split(/\s+/).filter(Boolean);
    const timed = it.words?.length === words.length ? it.words : null;
    let k = timed ? timed.filter((w: any) => w.s < t).length : Math.round(words.length * ((t - start) / (end - start)));
    k = Math.max(1, Math.min(words.length - 1, k));
    if (words.length < 2) return null;
    right.start = t;
    it.end = t;
    it.text = words.slice(0, k).join(' ');
    right.text = words.slice(k).join(' ');
    if (timed) {
      it.words = timed.slice(0, k);
      right.words = timed.slice(k);
    }
  } else {
    const at = it.in + (t - start) * speedOf(it);
    right.start = t;
    right.in = at;
    it.out = at;
    it.fadeOut = 0;
    right.fadeIn = 0;
    delete right.transition;
    rebaseKeys(right, t - start);
  }
  listOf(p, kind).push(right);
  return ref(kind, right.id);
}

export function itemsAt(p: ProjectData, t: number): Ref[] {
  const out: Ref[] = [];
  for (const kind of ['clip', 'overlay', 'audio', 'title', 'caption'] as Kind[])
    for (const it of listOf(p, kind)) if (t > it.start + 1e-6 && t < endOf(kind, it) - 1e-6) out.push(ref(kind, it.id));
  return out;
}

export function remove(p: ProjectData, refs: Iterable<Ref>, ripple: boolean) {
  const byKind = new Map<Kind, Set<string>>();
  for (const r of refs) {
    const { kind, id } = splitRef(r);
    (byKind.get(kind) ?? byKind.set(kind, new Set()).get(kind)!).add(id);
  }
  const drop = (kind: Kind) => {
    const ids = byKind.get(kind);
    if (!ids) return;
    const list = listOf(p, kind);
    for (let i = list.length - 1; i >= 0; i--) if (ids.has(list[i].id)) list.splice(i, 1);
  };
  for (const kind of ['audio', 'title', 'overlay', 'caption', 'marker'] as Kind[]) drop(kind);
  if (byKind.has('clip')) {
    mainEdit(p, ripple, () => drop('clip'));
  }
}

/**
 * Removes time ranges from the edit and closes the gaps. Video clips are cut;
 * sounds only if listed in `voice` (so background music plays on unbroken).
 */
export function removeRanges(p: ProjectData, ranges: [number, number][], voice: Set<string> = new Set()) {
  const merged: [number, number][] = [];
  for (const [a, b] of ranges.filter(([a, b]) => b - a > 1e-3).sort((x, y) => x[0] - y[0])) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1] + 1e-3) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  const edges = p.clips.flatMap((c) => [c.start, itemEnd(c)]);
  const settle = (t: number) => edges.find((e) => Math.abs(e - t) < 1 / p.fps) ?? t;
  for (const range of merged.reverse()) {
    const [a, b] = range.map(settle);
    const d = b - a;
    if (d <= 1e-3) continue;
    const cut: [Kind, any][] = [
      ...p.clips.map((c) => ['clip', c] as [Kind, any]),
      ...p.audio.filter((x) => voice.has(x.id)).map((c) => ['audio', c] as [Kind, any]),
    ];
    const whole = new Set<string>();
    for (const [kind, it] of cut) {
      const second = splitItem(p, ref(kind, it.id), a);
      const tail = splitItem(p, second ?? ref(kind, it.id), b);
      for (const x of [ref(kind, it.id), second, tail]) if (x) whole.add(x);
    }
    for (const kind of ['clip', 'audio'] as Kind[]) {
      const list = listOf(p, kind);
      for (let i = list.length - 1; i >= 0; i--) {
        const mid = (list[i].start + itemEnd(list[i])) / 2;
        if (whole.has(ref(kind, list[i].id)) && mid > a && mid < b) list.splice(i, 1);
      }
    }
    // Overlays that only belonged to the removed part go with it.
    if (p.overlays) p.overlays = p.overlays.filter((o) => o.start < a - 1e-6 || itemEnd(o) > b + 1e-6);
    // Where a moment moves to once [a, b) is gone.
    const map = (t: number) => (t <= a ? t : t >= b ? t - d : a);
    for (const kind of ['clip', 'audio', 'overlay', 'title', 'caption', 'marker'] as Kind[]) {
      const list = listOf(p, kind);
      for (let i = list.length - 1; i >= 0; i--) {
        const it = list[i];
        if (kind === 'title' || kind === 'caption') {
          const s = map(it.start), e = map(it.end);
          if (e - s < 0.5 / p.fps) list.splice(i, 1);
          else {
            setStart(kind, it, s);
            it.end = e;
          }
        } else setStart(kind, it, map(startOf(kind, it)));
      }
    }
  }
  separate(p);
  untangle(p);
}

/* ---------- silence ---------- */

export interface SilenceOptions {
  /** Level (0..1 of full scale) below which sound counts as silence. */
  threshold: number;
  minSilence: number;
  padding: number;
}

/** Silent parts of a clip as timeline ranges. */
export function silentRanges(item: Item, peaks: Uint8Array, o: SilenceOptions): [number, number][] {
  const out: [number, number][] = [];
  const speed = speedOf(item);
  const limit = o.threshold * 255;
  let from = -1;
  const first = Math.floor(item.in * PEAK_RATE);
  const last = Math.ceil(item.out * PEAK_RATE);
  for (let i = first; i <= last; i++) {
    const quiet = i < last && (peaks[i] ?? 0) <= limit;
    if (quiet && from < 0) from = i;
    else if (!quiet && from >= 0) {
      let a = Math.max(item.in, from / PEAK_RATE);
      let b = Math.min(item.out, i / PEAK_RATE);
      if ((b - a) / speed >= o.minSilence) {
        if (a > item.in + 1e-3) a += o.padding * speed;
        if (b < item.out - 1e-3) b -= o.padding * speed;
        if (b - a > 0.05) out.push([item.start + (a - item.in) / speed, item.start + (b - item.in) / speed]);
      }
      from = -1;
    }
  }
  return out;
}

/* ---------- captions ---------- */

export interface Word { s: number; e: number; t: string }

/** Places words spoken in a media file onto the timeline, following every cut. */
export function timelineWords(p: ProjectData, words: Map<string, Word[]>, media: (id: string) => MediaInfo | undefined): (Word & { clip: string })[] {
  const out: (Word & { clip: string })[] = [];
  const sources: { it: any; kind: Kind }[] = [
    ...p.clips.map((it) => ({ it, kind: 'clip' as Kind })),
    ...p.audio.map((it) => ({ it, kind: 'audio' as Kind })),
    ...(p.overlays ?? []).filter((o) => o.mediaId).map((it) => ({ it, kind: 'overlay' as Kind })),
  ];
  for (const { it, kind } of sources) {
    const list = words.get(it.mediaId);
    if (!list || it.muted || !(it.volume > 0) || !media(it.mediaId)) continue;
    const speed = speedOf(it);
    for (const w of list) {
      const mid = (w.s + w.e) / 2;
      if (mid < it.in || mid >= it.out) continue;
      const s = it.start + (Math.max(w.s, it.in) - it.in) / speed;
      const e = it.start + (Math.min(Math.max(w.e, w.s + 0.05), it.out) - it.in) / speed;
      out.push({ s, e, t: w.t, clip: ref(kind, it.id) });
    }
  }
  return out.sort((a, b) => a.s - b.s);
}

export function makeCaptions(words: Word[], maxChars: number): Caption[] {
  const out: Caption[] = [];
  let group: Word[] = [];
  const flush = () => {
    if (group.length) {
      out.push({ id: uid(), start: group[0].s, end: group[group.length - 1].e, text: group.map((w) => w.t).join(' '), words: group.map((w) => ({ s: w.s, e: w.e, t: w.t })) });
      group = [];
    }
  };
  for (const w of words) {
    const prev = group[group.length - 1];
    if (prev && (w.s - prev.e > 0.6 || [...group, w].map((x) => x.t).join(' ').length > maxChars || /[.!?]$/.test(prev.t))) flush();
    group.push({ ...w });
  }
  flush();
  // Keep a caption on screen briefly, without running into the next one.
  for (let i = 0; i < out.length; i++) out[i].end = Math.max(out[i].start + 0.1, Math.min(out[i].end + 0.3, out[i + 1]?.start ?? Infinity));
  return out;
}

const srtTime = (t: number) => {
  const ms = Math.round(t * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

export const toSrt = (captions: Caption[]) =>
  [...captions].sort((a, b) => a.start - b.start).map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');

export function parseSrt(text: string): Caption[] {
  const out: Caption[] = [];
  const time = (s: string) => {
    const m = /(?:(\d+):)?(\d+):(\d+)[,.](\d+)/.exec(s);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0').slice(0, 3)) / 1000 : NaN;
  };
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->').map(time);
    const body = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (Number.isFinite(a) && b > a && body) out.push({ id: uid(), start: a, end: b, text: body });
  }
  return out;
}

export type AnyItem = Clip | AudioItem | Overlay | Title | Caption;
