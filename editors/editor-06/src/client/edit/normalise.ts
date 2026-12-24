// Projects made through the API may leave out tracks, let items overlap on one track or repeat ids. The timeline
// needs one free track per item, so they get one in memory when a project is opened. The rules here are strict:
// nothing may look or sound different afterwards, and the same project always gets the same tracks.
import { anyEnd } from '@shared/timing';
import type { AnyItem, AudioItem, Overlay, Project, Title, TrackMeta } from '@shared/types';

type Tracks = Record<string, TrackMeta>;
type Laid = Overlay | AudioItem | Title;

/** Items may touch within this many seconds without counting as overlapping. */
const TOUCH = 1e-4;

/** Occupied stretches of one track, never overlapping. */
class Lane {
  private readonly spans: { start: number; end: number }[] = [];

  /** Index of the first span that ends after `start`. */
  private at(start: number): number {
    let lo = 0, hi = this.spans.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.spans[m].end <= start + TOUCH) lo = m + 1; else hi = m; }
    return lo;
  }
  free(item: AnyItem): boolean {
    const next = this.spans[this.at(item.start)];
    return !next || next.start >= anyEnd(item) - TOUCH;
  }
  add(item: AnyItem): void { this.spans.splice(this.at(item.start), 0, { start: item.start, end: anyEnd(item) }); }
}

/** Lowest level for an item that keeps it in front of all earlier items it overlaps. */
function levelInFront(lanes: Lane[], item: AnyItem): number {
  let level = lanes.length;
  while (level > 0 && lanes[level - 1].free(item)) level--;
  return level;
}

function byTrack<T extends Laid>(items: T[]): Map<number, T[]> {
  const out = new Map<number, T[]>();
  for (const x of items) {
    if (x.track === undefined) continue;
    const list = out.get(x.track);
    if (list) list.push(x); else out.set(x.track, [x]);
  }
  return new Map([...out].sort((a, b) => a[0] - b[0]));
}

/** Spreads items that overlap on one track over several tracks and moves the tracks behind them up. */
function untangle(items: Laid[], lane: 'v' | 'a', tracks: Tracks): { to: Map<Laid, number>; tracks: Tracks } {
  const to = new Map<Laid, number>(), extraAfter: { track: number; extra: number }[] = [];
  let shift = 0;
  for (const [track, list] of byTrack(items)) {
    const lanes: Lane[] = [];
    for (const item of list) {
      const level = levelInFront(lanes, item);
      (lanes[level] ??= new Lane()).add(item);
      if (shift + level) to.set(item, track + shift + level);
    }
    if (lanes.length > 1) { extraAfter.push({ track, extra: lanes.length - 1 }); shift += lanes.length - 1; }
  }
  if (!shift) return { to, tracks };
  const next: Tracks = {};
  for (const [key, meta] of Object.entries(tracks)) {
    const n = key[0] === lane ? Number(key.slice(1)) : NaN;
    if (!(n > 0)) { next[key] = meta; continue; }
    const base = n + extraAfter.reduce((sum, e) => sum + (e.track < n ? e.extra : 0), 0);
    const copies = extraAfter.find((e) => e.track === n)?.extra ?? 0;
    for (let i = 0; i <= copies; i++) next[lane + (base + i)] = meta;
  }
  return { to, tracks: next };
}

const gainOf = (m: TrackMeta | undefined) => `${!!m?.muted}/${!!m?.solo}/${m?.volume ?? 1}`;

/** Without a track a sound plays as if it were on the first one, so its new track needs the same volume. */
function layOutSounds(audio: AudioItem[], tracks: Tracks): { audio: AudioItem[]; tracks: Tracks } {
  const lanes = new Map<number, Lane>();
  for (const [track, list] of byTrack(audio)) { const lane = new Lane(); list.forEach((x) => lane.add(x)); lanes.set(track, lane); }
  const { muted, solo, volume } = tracks.a1 ?? {};
  const home = gainOf(tracks.a1), copy = JSON.parse(JSON.stringify({ muted, solo, volume })) as TrackMeta;
  let next = tracks;
  const place = (item: AudioItem): AudioItem => {
    for (let track = 1; ; track++) {
      const key = `a${track}`;
      if (gainOf(next[key]) !== home) {
        if (lanes.has(track) || next[key]) continue;
        next = { ...next, [key]: copy };
      }
      const lane = lanes.get(track) ?? new Lane();
      if (!lane.free(item)) continue;
      lane.add(item);
      lanes.set(track, lane);
      return { ...item, track };
    }
  };
  return { audio: audio.map((a) => (a.track === undefined ? place(a) : a)), tracks: next };
}

/** Without a track a title lies in front of everything, later ones in front of earlier ones. */
function layOutTitles(titles: Title[], overlays: Overlay[], tracks: Tracks): Title[] {
  const top = Math.max(0, ...[...byTrack([...overlays, ...titles]).keys()]);
  const numbers: number[] = [];
  const number = (level: number) => {
    while (numbers.length <= level) {
      let n = (numbers.at(-1) ?? top) + 1;
      while (tracks[`v${n}`]?.hidden) n++;
      numbers.push(n);
    }
    return numbers[level];
  };
  const lanes: Lane[] = [];
  return titles.map((t) => {
    if (t.track !== undefined) return t;
    const level = levelInFront(lanes, t);
    (lanes[level] ??= new Lane()).add(t);
    return { ...t, track: number(level) };
  });
}

const done = new WeakSet<Project>();

/** Gives every sound and title a track and makes sure no two items overlap on one. Same object if nothing is missing. */
export function assignTracks(p: Project): Project {
  if (done.has(p)) return p;
  let out = p;
  if (p.audio.some((a) => a.track === undefined) || p.titles.some((t) => t.track === undefined) || !isTidy(p)) out = layOut(p);
  done.add(out);
  return out;
}

/** For operations that keep the tracks in order, so the next one does not need to look again. */
export const markTidy = (p: Project): Project => { done.add(p); return p; };

function isTidy(p: Project): boolean {
  for (const items of [[...(p.overlays ?? []), ...p.titles], p.audio] as Laid[][]) {
    for (const list of byTrack(items).values()) {
      const sorted = [...list].sort((a, b) => a.start - b.start);
      for (let i = 1; i < sorted.length; i++) if (sorted[i].start < anyEnd(sorted[i - 1]) - TOUCH) return false;
    }
  }
  return true;
}

function layOut(p: Project): Project {
  let tracks = p.tracks ?? {};
  // Titles come after overlays: on the same track they are drawn in front of them.
  const upper = untangle([...(p.overlays ?? []), ...p.titles], 'v', tracks);
  const sound = untangle(p.audio, 'a', upper.tracks);
  tracks = sound.tracks;
  const moved = <T extends Laid>(items: T[], to: Map<Laid, number>): T[] => items.map((x) => (to.has(x) ? { ...x, track: to.get(x)! } : x));
  const overlays = p.overlays && moved(p.overlays, upper.to);
  const titles = layOutTitles(moved(p.titles, upper.to), overlays ?? [], tracks);
  const sounds = layOutSounds(moved(p.audio, sound.to), tracks);
  tracks = sounds.tracks;
  return {
    ...p, titles, audio: sounds.audio,
    ...(overlays ? { overlays } : {}),
    ...(p.tracks || Object.keys(tracks).length ? { tracks } : {}),
  };
}

/** Selection and history find items by id, so every id may exist only once. The first item keeps it. */
function uniqueIds(p: Project): Project {
  const seen = new Set<string>();
  const fresh = <T extends { id: string }>(x: T): T => {
    if (!seen.has(x.id)) { seen.add(x.id); return x; }
    let n = 2;
    while (seen.has(`${x.id}-${n}`)) n++;
    seen.add(`${x.id}-${n}`);
    return { ...x, id: `${x.id}-${n}` };
  };
  const all = [...p.clips, ...(p.overlays ?? []), ...p.titles, ...p.audio, ...(p.markers ?? [])];
  if (new Set(all.map((x) => x.id)).size === all.length) return p;
  return {
    ...p, clips: p.clips.map(fresh), ...(p.overlays ? { overlays: p.overlays.map(fresh) } : {}),
    titles: p.titles.map(fresh), audio: p.audio.map(fresh), ...(p.markers ? { markers: p.markers.map(fresh) } : {}),
  };
}

/** Whatever becomes of a blank project here is somebody's work, so the first change saves it without the mark. */
function unmarked(p: Project): Project {
  if (!p.blank) return p;
  const { blank: _, ...rest } = p;
  return rest;
}

/** Prepares a project from the server for editing. Returns the same object when there is nothing to do. */
export const normaliseProject = (p: Project): Project => assignTracks(uniqueIds(unmarked(p)));
