// Putting items on the timeline, moving, copying and removing them.
import { averageSpeed, evalKeyframes, itemLength, projectDuration, rateValue } from '@shared/timing';
import type { AnimProp, AnyItem, AudioItem, Clip, Marker, Overlay, Project, Title } from '@shared/types';
import { lutsOf, withLuts } from './luts';
import { withFixed } from './props';
import { timesOf } from './word-times';
import { endOf, isCaption, isMedia, mapKeyframes, mergeRanges, newId, oneChapterEach, trackKey, Work, type Ctx, type Edit, type Kind, type Node } from './work';

/** Seconds a picture stays on screen when it is added. */
export const IMAGE_LENGTH = 4;
const DEFAULT_FORMAT = { width: 1920, height: 1080, fps: 30 };

export const isEmptyProject = (p: Project) => !p.clips.length && !p.audio.length && !p.titles.length && !p.overlays?.length;

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

/** The first video in an untouched project decides its size and frame rate. */
function adoptFormat(p: Project, ctx: Ctx, mediaIds: string[]): Project {
  if (!isEmptyProject(p) || p.width !== DEFAULT_FORMAT.width || p.height !== DEFAULT_FORMAT.height || p.fps !== DEFAULT_FORMAT.fps) return p;
  const m = mediaIds.map((id) => ctx.media(id)).find((x) => x?.type === 'video');
  if (!m?.width || !m.height) return p;
  const scale = Math.min(1, 4096 / Math.max(m.width, m.height));
  const fps = m.fps ?? DEFAULT_FORMAT.fps;
  // Slow-motion recordings run at 60 or less; a whole division keeps every picture they show an original one.
  const rate = fps > 60.5 ? rateValue(fps) / Math.ceil(rateValue(fps) / 60 - 0.01) : fps;
  return { ...p, width: even(m.width * scale), height: even(m.height * scale), fps: Math.round(rate * 1000) / 1000 };
}

export interface AddMedia {
  mediaIds: string[];
  /**
   * insert: into the main track at the cut nearest to `time`, later clips move on.
   * append: at the end of the main track. overwrite: replaces what lies at `time`.
   * connect: on a track above (sounds: on a sound track) at `time`.
   * Without a mode the magnet decides: insert when it is on, overwrite when it is off.
   */
  mode?: 'insert' | 'append' | 'overwrite' | 'connect';
  /** Seconds. Default: the end of the main track, or 0 for connected items and sounds. */
  time?: number;
  /** 'main', 'v2', 'a1', .. Default: chosen by mode and media type. */
  track?: string;
  /** insert: split the clip under `time` instead of going to the nearest cut. */
  cut?: boolean;
  /** Seconds, for pictures. */
  imageLength?: number;
  /** Files of which only a part is used, in source seconds. */
  parts?: Readonly<Record<string, { in: number; out: number }>>;
  /** Whether sounds stay in place when clips move. Default: background music does. */
  pinned?: boolean;
}

/** A sound that starts with the video and lasts through most of it is music under everything, not the sound of one clip. */
function isBackground(w: Work, n: Node): boolean {
  const video = w.mainEnd();
  return video > 0 && w.time(n.a) <= 2 && n.n >= (video * 2) / 3;
}

function newItem(w: Work, mediaId: string, o: AddMedia): { item: Clip; n: number } | null {
  const m = w.ctx.media(mediaId);
  if (!m) return null;
  const item: Clip = { id: newId(), mediaId, start: 0, in: 0, out: 0, volume: 1, fadeIn: 0, fadeOut: 0 };
  if (m.type === 'image') {
    const n = Math.max(1, w.frame(o.imageLength ?? w.ctx.imageLength ?? IMAGE_LENGTH));
    return { item: { ...item, out: w.time(n) }, n };
  }
  const end = m.duration ?? 0, part = o.parts?.[mediaId];
  const from = Math.max(0, Math.min(part?.in ?? 0, end)), to = Math.min(end, part?.out ?? end);
  const n = Math.max(1, w.framesIn(to - from));
  return { item: { ...item, in: from, out: Math.min(end, from + w.time(n)) }, n };
}

const trackNumber = (key: string | undefined, lane: 'v' | 'a') => (key?.[0] === lane ? Number(key.slice(1)) : undefined);

/** Track for a picture laid over the clips: in front of other pictures there, but never hiding a title. */
function trackForPicture(w: Work, a: number, b: number): number {
  const { top, title } = w.stackAt(a, b);
  if (title > top) return w.usableTrack('v', top + 1);
  let below = 0;
  for (const n of w.nodes) if (!n.gone && n.kind === 'overlay' && n.track < title && n.a < b && endOf(n) > a) below = Math.max(below, n.track);
  if (below + 1 >= title) w.insertTrack('v', title);
  return w.usableTrack('v', below + 1);
}

/** Adds files one after the other. The new items are selected. */
export function addMedia(p: Project, ctx: Ctx, o: AddMedia): Edit {
  const toMain = !o.track || o.track === 'main';
  const w = new Work(toMain && o.mode !== 'connect' ? adoptFormat(p, ctx, o.mediaIds) : p, ctx);
  const made = o.mediaIds.map((id) => newItem(w, id, o)).filter((x) => x !== null);
  const wantsSound = o.track?.[0] === 'a';
  const isSound = (m: Clip) => ctx.media(m.mediaId)!.type === 'audio' || (wantsSound && ctx.media(m.mediaId)!.hasAudio);
  const sounds = made.filter((m) => isSound(m.item)), pictures = made.filter((m) => !isSound(m.item));

  let at = w.frame(Math.max(0, o.time ?? 0));
  const soundTrack = w.usableTrack('a', trackNumber(o.track, 'a') ?? 1);
  const heard = sounds.map(({ item, n }) => { const node = w.add('audio', item, at, n, soundTrack); at += n; return node; });

  const total = pictures.reduce((sum, m) => sum + m.n, 0);
  at = w.frame(Math.max(0, o.time ?? 0));
  if (o.mode === 'connect' || !toMain || w.tracks.main?.locked) {
    const wanted = trackNumber(o.track, 'v');
    const track = wanted ? w.usableTrack('v', wanted) : pictures.length ? trackForPicture(w, at, at + total) : 1;
    for (const { item, n } of pictures) { w.add('overlay', { ...item, kind: 'media', track } as Overlay, at, n, track); at += n; }
  } else if (pictures.length) {
    const mode = o.time === undefined ? 'append' : o.mode ?? (ctx.magnet ? 'insert' : 'overwrite');
    at = openMain(w, mode, at, total, !!o.cut);
    for (const { item, n } of pictures) { w.add('clip', item, at, n, 0); at += n; }
  }
  if (o.pinned) for (const n of heard) n.it = { ...n.it, pinned: true } as AudioItem; else if (o.pinned === undefined) keepBackground(w, heard);
  return { project: w.finish(), select: made.map((m) => m.item.id) };
}

function keepBackground(w: Work, sounds: Node[]): void {
  for (const n of sounds) if (!n.gone && isBackground(w, n)) { n.it = { ...n.it, pinned: true } as AudioItem; n.pinned = true; }
}
/** Keeps those of the sounds in place that are background music, now that more of the video is there. */
export function pinBackground(p: Project, ctx: Ctx, ids: string[]): Project {
  const w = new Work(p, ctx);
  keepBackground(w, w.pick(ids).filter((n) => n.kind === 'audio' && !n.pinned && !n.it.group));
  return w.finish();
}

/** Prepares the main track for `total` new frames and returns where they go. */
function openMain(w: Work, mode: 'insert' | 'append' | 'overwrite', at: number, total: number, cut: boolean, skip?: Set<Node>): number {
  if (mode === 'append') return w.mainEnd();
  if (mode === 'overwrite') { w.clearMain(at, at + total); return at; }
  let f = at;
  if (cut) { const under = clipUnder(w, at); if (under) splitWithPartners(w, under, at); }
  else f = w.cutNear(at);
  w.makeRoom(f, total, skip);
  return f;
}

/** The clip that frame `f` lies inside of (not at its edge). */
export const clipUnder = (w: Work, f: number) => w.main().find((m) => m.a < f && endOf(m) > f);

/** Splits an item together with its detached sound. Returns the right halves, the item's own first. */
export function splitWithPartners(w: Work, n: Node, f: number): Node[] {
  return [n, ...w.partners(n)].filter((x) => x.a < f && endOf(x) > f).map((x) => w.split(x, f));
}

// ---------------------------------------------------------------- moving

export interface MoveItems {
  ids: string[];
  /** The item under the pointer. Default: the first of `ids`. */
  primary?: string;
  /** New start of the primary item in seconds; the others keep their distance. */
  time: number;
  /** Track the primary item is dropped on: 'main', 'v1', 'a2', .. Default: where it is. */
  track?: string;
  /** Put the item on a new track that is inserted at the number in `track`. */
  newTrack?: boolean;
  /** Leave the originals and move copies. */
  copy?: boolean;
}

/** Moves items in time and between tracks. On the main track with the magnet on this reorders the clips. */
export function moveItems(p: Project, ctx: Ctx, o: MoveItems): Edit {
  const w = new Work(p, ctx);
  let picked = w.pick(o.ids);
  if (!picked.length) return { project: p, select: [] };
  let lead = picked.find((n) => n.it.id === (o.primary ?? o.ids[0])) ?? picked[0];
  if (o.copy) { const at = picked.indexOf(lead); picked = w.clone(picked); lead = picked[at]; }

  const lane = lead.kind === 'audio' ? 'a' : 'v';
  const wanted = trackNumber(o.track, lane);
  if (o.newTrack && wanted) w.insertTrack(lane, wanted);
  let land: (() => void) | null = null;
  if (wanted && lead.kind === 'clip') {
    const up = lift(w, picked, wanted);
    picked = up.items; land = up.land;
    lead = picked.find((n) => n.it.id === lead.it.id)!;
  }
  else if (o.track === 'main' && isMedia(lead) && lead.kind === 'overlay' && !w.tracks.main?.locked) {
    const from = lead.track, id = lead.it.id;
    picked = picked.map((n) => (isMedia(n) && n.kind === 'overlay' && n.track === from ? toClip(w, n) : n));
    lead = picked.find((n) => n.it.id === id)!;
  }

  const delta = Math.max(w.frame(Math.max(0, o.time)) - lead.a, -Math.min(...picked.map((n) => n.a)));
  const clips = picked.filter((n) => n.kind === 'clip'), rest = picked.filter((n) => n.kind !== 'clip');
  const before = lead.a;
  let carried = new Set<Node>();
  if (clips.length) {
    if (ctx.magnet) carried = reorder(w, clips, picked, w.frame(Math.max(0, o.time)) - lead.a, !!o.copy);
    else {
      for (const c of clips) w.remove(c);
      // One after the other, the one under the pointer last: it wins if they overlap each other.
      for (const c of [...clips].sort((a, b) => Number(a === lead) - Number(b === lead))) { w.clearMain(c.a + delta, endOf(c) + delta); w.restore(c, c.a + delta); }
    }
  }
  // Clips stop at a cut, and what lies over them with them: everything else keeps its distance to the grabbed item.
  const step = lead.kind === 'clip' || carried.has(lead) ? lead.a - before : delta;
  const laneOf = (n: Node) => (n.kind === 'audio' ? 'a' : 'v');
  const moving = rest.filter((n) => laneOf(n) === lane);
  const target = o.track === 'main' && lead.kind !== 'clip' ? 1 : wanted;
  const by = target && lead.kind !== 'clip' && moving.length ? Math.max(target - lead.track, 1 - Math.min(...moving.map((n) => n.track))) : 0;
  for (const n of rest) {
    if (!carried.has(n)) n.a = Math.max(0, n.a + step);
    if (by && laneOf(n) === lane) n.track += by;
    n.placed = true;
  }
  if (o.copy && clips.length) keepApart(w, rest.filter((n) => n.pinned && !carried.has(n)), totalOf(clips));
  land?.();
  return { project: w.finish(), select: picked.filter((n) => !n.gone).map((n) => n.it.id) };
}

/**
 * Copies of what stays in place, such as the music, would lie on the original. With the magnet on they go behind it by as
 * much as the video gets longer. Music that still plays there is not copied, as when it is pasted.
 */
function keepApart(w: Work, copies: Node[], longer: number): void {
  for (const n of copies) {
    const first = w.get(n.origin), meets = () => !!first && n.a < endOf(first) && endOf(n) > first.a;
    if (!first || !meets()) continue;
    if (w.ctx.magnet) n.a = first.a + longer;
    if (n.kind === 'audio' && meets()) w.remove(n);
  }
}

/** Takes clips out of the main track, closes up, and puts them in at the cut nearest to where they were dropped. */
function reorder(w: Work, clips: Node[], picked: Node[], delta: number, copy: boolean): Set<Node> {
  const settled = copy ? [] : clips.filter((c) => c.was);
  const riders = ridersOf(w, copy ? clips : settled);
  // Copies take along only what was copied with them.
  if (copy) for (const n of riders.keys()) if (!picked.includes(n)) riders.delete(n);
  const marks = settled.map((c) => ({ c, a: c.a, place: w.holdMarks(c.a, endOf(c)) }));
  const skip = new Set<Node>([...riders.keys(), ...picked]);
  for (const c of clips) w.remove(c);
  w.closeRanges(settled.map((c) => [c.a, endOf(c)]), { skip, whole: true });
  // Where each clip was, now that all of them are out: dropped there, it finds its place as it left it, with the gap behind it.
  let left = 0;
  const own = settled.map((c) => { const place = c.a - left; left += c.n; return { place, n: c.n }; });
  const at = w.cutNear(Math.max(0, clips[0].a + delta), own.map((x) => x.place));
  // What a caption beside it said there is said there again.
  const back = own.some((x) => x.place === at);
  w.openAt(at, own.reduce((sum, x) => sum + (x.place === at ? x.n : 0), 0), skip, back);
  w.makeRoom(at, totalOf(clips), skip, back);
  line(w, clips, at);
  for (const [n, r] of riders) {
    n.a = r.clip.a + r.offset;
    if (n.a < 0) w.moveHead(n, -n.a);
  }
  for (const { c, a, place } of marks) place((f) => c.a + f - a);
  return new Set(riders.keys());
}

/** Everything that belongs to the given clips: it starts over them, or is their own detached sound. */
export function ridersOf(w: Work, clips: Node[]): Map<Node, { clip: Node; offset: number }> {
  const out = new Map<Node, { clip: Node; offset: number }>();
  const own = new Set<Node>();
  for (const c of w.main()) for (const x of w.partners(c)) { own.add(x); if (clips.includes(c)) out.set(x, { clip: c, offset: x.a - c.a }); }
  for (const n of w.nodes) {
    if (n.gone || n.kind === 'clip' || n.pinned || own.has(n) || w.isLocked(n)) continue;
    const clip = clips.find((c) => c.a <= n.a && endOf(c) > n.a);
    if (clip) out.set(n, { clip, offset: n.a - clip.a });
  }
  return out;
}

/**
 * Turns clips of the main track into overlays on track `track`; the main track closes up with the magnet on.
 * Call `land` once they are where they belong: their markers go there with them.
 */
function lift(w: Work, picked: Node[], track: number): { items: Node[]; land: () => void } {
  const clips = picked.filter((n) => n.kind === 'clip');
  const originals = clips.filter((c) => c.was && !c.gone);
  const marks = w.ctx.magnet ? originals.map((c) => ({ c, a: c.a, place: w.holdMarks(c.a, endOf(c)) })) : [];
  const lifted = new Map(clips.map((c) => {
    const { transition: _t, backdrop: _b, ...it } = c.it as Clip;
    w.remove(c);
    return [c, w.add('overlay', { ...it, kind: 'media', track } as Overlay, c.a, c.n, track, c.origin)] as const;
  }));
  const out = picked.map((n) => lifted.get(n) ?? n);
  if (w.ctx.magnet) w.closeRanges(originals.map((c) => [c.a, endOf(c)]), { skip: new Set(out), whole: true });
  return { items: out, land: () => { for (const { c, a, place } of marks) place((f) => lifted.get(c)!.a + f - a); } };
}

function toClip(w: Work, n: Node): Node {
  const { kind: _k, track: _t, shape: _s, blur: _b, pinned: _p, ...it } = n.it as Overlay;
  w.remove(n);
  return w.add('clip', it as AnyItem, n.a, n.n, 0, n.origin);
}

/** Swaps a clip with the one before (-1) or after it (1). */
export function moveClipBy(p: Project, ctx: Ctx, id: string, by: -1 | 1): Project {
  const w = new Work(p, ctx), main = w.main(), i = main.findIndex((m) => m.it.id === id), other = main[i + by];
  if (i < 0 || !other || w.isLocked(main[i])) return p;
  const time = by < 0 ? other.a : main[i].a + (endOf(other) - endOf(main[i]));
  return moveItems(p, { ...ctx, magnet: true }, { ids: [id], time: w.time(time) }).project;
}

/** Moves items by whole frames without changing their track. */
export function nudge(p: Project, ctx: Ctx, ids: string[], frames: number): Project {
  const w = new Work(p, ctx), picked = w.pick(ids);
  if (!picked.length) return p;
  return moveItems(p, ctx, { ids, primary: picked[0].it.id, time: w.time(Math.max(0, picked[0].a + frames)) }).project;
}

export type Layer = 'front' | 'back' | 'forward' | 'backward';

/** Changes what an overlay or title is in front of. */
export function arrange(p: Project, ctx: Ctx, id: string, where: Layer): Project {
  const w = new Work(p, ctx), n = w.pick([id])[0];
  if (!n || (n.kind !== 'overlay' && n.kind !== 'title')) return p;
  const others = w.nodes.filter((o) => o !== n && !o.gone && (o.kind === 'overlay' || o.kind === 'title') && o.a < endOf(n) && endOf(o) > n.a);
  const above = others.filter((o) => o.track > n.track).map((o) => o.track), below = others.filter((o) => o.track < n.track).map((o) => o.track);
  const up = where === 'front' || where === 'forward';
  if (up ? !above.length : !below.length) return p;
  const pass = where === 'front' ? Math.max(...above) : where === 'forward' ? Math.min(...above) : where === 'back' ? Math.min(...below) : Math.max(...below);
  const want = up ? pass + 1 : pass - 1;
  const free = want >= 1 && !w.tracks[`v${want}`]?.locked && !w.tracks[`v${want}`]?.hidden && !others.some((o) => o.track === want);
  if (free) n.track = want;
  else { const at = up ? pass + 1 : pass; w.insertTrack('v', at); n.track = at; }
  return w.finish();
}

// ---------------------------------------------------------------- copying

/** Places copies right behind the originals. */
export function duplicateItems(p: Project, ctx: Ctx, ids: string[]): Edit {
  const w = new Work(p, ctx), picked = w.pick(ids);
  if (!picked.length) return { project: p, select: [] };
  const originals = picked.filter((n) => n.kind === 'clip');
  const at = Math.max(...(originals.length ? originals : picked).map(endOf));
  const copies = w.clone(picked), clips = copies.filter((c) => c.kind === 'clip'), rest = copies.filter((c) => c.kind !== 'clip');
  if (!clips.length) for (const n of rest) n.a += at - picked[0].a;
  const follow = keepBeside(clips, rest);
  for (const c of clips) w.remove(c);
  if (ctx.magnet) {
    w.makeRoom(at, totalOf(clips), new Set(copies));
    line(w, clips, at);
  } else {
    const by = clips.length ? at - clips[0].a : 0;
    for (const c of clips) { w.clearMain(c.a + by, endOf(c) + by); w.restore(c, c.a + by); }
  }
  follow();
  return { project: w.finish(), select: copies.map((c) => c.it.id) };
}

const totalOf = (nodes: Node[]) => nodes.reduce((sum, n) => sum + n.n, 0);

/** Puts clips one behind the other from frame `at` on. */
function line(w: Work, clips: Node[], at: number): void {
  for (const c of clips) { w.restore(c, at); at += c.n; }
}

/** Remembers where items and markers lie relative to the clips under them; call the result once the clips have moved. */
function keepBeside(clips: Node[], others: { a: number; n: number }[]): () => void {
  if (!clips.length) return () => {};
  const at = others.map((n) => { const clip = clips.find((c) => c.a <= n.a && endOf(c) > n.a) ?? clips.find((c) => c.a > n.a && c.a < n.a + n.n) ?? clips[0]; return { n, clip, offset: n.a - clip.a }; });
  return () => { for (const { n, clip, offset } of at) n.a = Math.max(0, clip.a + offset); };
}

export interface Clipboard {
  projectId: string;
  /** Seconds. */
  start: number;
  items: { kind: Kind; track: number; item: AnyItem; /** It only came along with a clip, so pasting does not select it. */ rides?: true }[];
  /** The imported looks they use, for a project that does not have them. */
  luts?: Project['luts'];
  /** Set when clips were cut: what else pasting them brings back. */
  clips?: CutClips;
  /** Set when this is a part of the video that was cut out of all tracks: pasting puts all of that time back in. */
  part?: CutPart;
}
interface CutPart {
  /** Seconds. */
  length: number;
  markers: Marker[];
  /** Transitions into the first clip of the part and into the clip behind it, with the clips that belonged together. */
  joins: { from: string; to: string | null; transition: NonNullable<Clip['transition']> }[];
  /** What went on outside the part, as it was: its piece in the part, and what the cut left of it. */
  divided: { kind: Kind; track: number; item: AnyItem; piece?: string; rest: AnyItem[] }[];
}

interface CutClips {
  /** The markers over them. */
  markers: Marker[];
  /** Transitions into one of them from a clip that stayed. */
  joins: { id: string; from: string; transition: NonNullable<Clip['transition']> }[];
  /** Where they were, if they lay together: the clips beside that place and how far away they are now, and how much of it was closed. Seconds. */
  place: { from: string | null; before: number; to: string | null; behind: number; closed: number } | null;
  /** What the cut changed in things that stayed: before, after, and the pieces that went along. */
  changed: { kind: Kind; item: AnyItem; rest: AnyItem; pieces: string[] }[];
}

/** `riders`: what comes along with the chosen items. */
export function copyItems(p: Project, ctx: Ctx, ids: string[], riders: string[] = []): Clipboard | null {
  const w = new Work(p, ctx), find = (list: string[]) => [...new Set(list)].map((id) => w.get(id)).filter((n) => n !== undefined).sort((a, b) => a.a - b.a);
  const chosen = find(ids), picked = riders.length ? find([...ids, ...riders]) : chosen;
  if (!chosen.length) return null;
  const main = w.main();
  const items = picked.map((n) => {
    let item = n.it;
    if (n.kind === 'clip' && (item as Clip).transition) {
      const prev = main[main.indexOf(n) - 1];
      if (!prev || !picked.includes(prev)) { const { transition: _, ...rest } = item as Clip; item = rest as Clip; }
    }
    return { kind: n.kind, track: n.track, item, ...(riders.includes(n.it.id) ? { rides: true as const } : {}) };
  });
  return { projectId: p.id, start: w.time(chosen[0].a), items, ...lutsOf(p, items.map((x) => x.item)) };
}

/**
 * What Cut does with the chosen items. With the magnet on, clips take along what lies over them, as when they are dragged;
 * of a caption that goes on outside, the words that are said in them. Pasting at the same place gives the old state back.
 */
export function cutItems(p: Project, ctx: Ctx, ids: string[]): { project: Project; board: Clipboard | null } {
  const w = new Work(p, ctx), picked = w.pick(ids), clips = picked.filter((n) => n.kind === 'clip');
  if (!clips.length) return { project: deleteItems(p, ctx, ids), board: copyItems(p, ctx, ids) };
  const spans = mergeRanges(clips.map((c) => [c.a, endOf(c)])), [from, to] = spans[0], goes = (f: number) => spans.some(([a, b]) => f >= a && f < b);
  const over = !ctx.magnet ? [] : w.nodes.filter((n) => isCaption(n) && timesOf(n.it as Title) && !picked.includes(n) && !n.pinned && !w.isLocked(n)
    && spans.some(([a, b]) => n.a < b && endOf(n) > a) && !spans.some(([a, b]) => n.a >= a && endOf(n) <= b)).map((n) => ({ n, said: w.wordsHeard(n, goes)! }));
  const divided = over.filter(({ said }) => said.includes(true) && said.includes(false)).map(({ n }) => n);
  const riders = !ctx.magnet ? [] : [...[...ridersOf(w, clips).keys()].filter((n) => !picked.includes(n) && !over.some((x) => x.n === n)), ...over.filter(({ said }) => !said.includes(false)).map(({ n }) => n)];
  const markers = ctx.magnet ? spans.flatMap(([a, b]) => w.takeMarks(a, b)) : [];
  const main = w.main(), before = main.findLast((m) => endOf(m) <= from), after = main.find((m) => m.a >= to);
  const joins = clips.flatMap((c): CutClips['joins'] => {
    const { transition } = c.it as Clip, prev = main[main.indexOf(c) - 1];
    return transition && prev && endOf(prev) === c.a && !clips.includes(prev) ? [{ id: c.it.id, from: prev.it.id, transition }] : [];
  });
  for (const n of [...picked, ...riders]) w.remove(n);
  if (ctx.magnet) w.closeRanges(spans);
  const project = w.finish();
  const place = spans.length > 1 ? null : {
    from: before?.it.id ?? null, before: w.time(from - (before ? endOf(before) : 0)), to: after?.it.id ?? null, behind: after ? w.time(after.a - from) : 0, closed: ctx.magnet ? w.time(to - from) : 0,
  };
  // Pieces are kept as they are, however short: at the same place they become whole again.
  const b = new Work(p, ctx), pieces = new Map(divided.filter((n) => !n.gone || n.joined).map((n) => [n, within(b, b.get(n.it.id)!, spans).map((x) => { delete x.rest; return x.it.id; })]));
  const changed = w.nodes.flatMap((n): CutClips['changed'] => {
    let left = n;
    while (left.gone && left.joined) left = left.joined;
    if (!n.was || left.gone || (left === n && (n.it === n.was.it || isAsBefore(n.it, n.was.it)))) return [];
    return [{ kind: n.kind, item: n.was.it, rest: left.it, pieces: pieces.get(n) ?? [] }];
  });
  // A caption of which nothing readable is left outside goes along as a whole.
  const lost = w.nodes.filter((n) => n.gone && !n.joined && !picked.includes(n) && !riders.includes(n));
  const board = copyItems(b.finish(), ctx, ids, [...[...riders, ...lost].map((n) => n.it.id), ...[...pieces.values()].flat()]);
  return { project, board: board && { ...board, clips: { markers, joins, place, changed } } };
}
/** Cuts a caption down to what lies in these stretches. */
function within(w: Work, n: Node, spans: [number, number][]): Node[] {
  let own = [n], from = 0;
  for (const [a, b] of [...spans, [Infinity, Infinity]]) { own = own.flatMap((x) => (x.gone ? [] : w.punch(x, from, a))); from = b; }
  return own.filter((x) => !x.gone);
}

/** What lies in frames a..b on all tracks that are not locked, and which item each piece comes from. `back`: the pieces become whole again where they were, so words of a short one do not join others. */
function pieces(p: Project, ctx: Ctx, a: number, b: number, stays: (n: Node) => boolean, back = false): { board: Clipboard | null; from: Map<string, string> } {
  const w = new Work(p, ctx);
  for (const n of [...w.nodes]) {
    if (n.a >= b || endOf(n) <= a || w.isLocked(n) || stays(n)) { w.remove(n); continue; }
    if (isCaption(n)) { for (const x of within(w, n, [[a, b]])) if (back && timesOf(x.it as Title)) delete x.rest; continue; }
    // Divided as with the blade: no fade where it went on outside.
    if (endOf(n) > b) w.remove(w.split(n, b));
    if (n.a < a) { w.split(n, a); w.remove(n); }
  }
  const from = new Map(w.nodes.filter((n) => !n.gone).map((n) => [n.it.id, n.origin])), board = copyItems(w.finish(), ctx, [...from.keys()]);
  // An empty stretch at the beginning belongs to it.
  return { board: board && { ...board, start: w.time(a) }, from };
}
/** Copies what lies between two moments, cut off at both ends. */
export function copyPart(p: Project, ctx: Ctx, from: number, to: number): Clipboard | null {
  const w = new Work(p, ctx);
  return pieces(p, ctx, w.frame(Math.max(0, from)), w.frame(to), () => false).board;
}

/**
 * What `deleteRange` takes away between two moments, to be pasted: all tracks cut off at both ends, without what stays
 * in place and plays on. null when nothing can be cut out there.
 */
export function cutPart(p: Project, ctx: Ctx, from: number, to: number): Clipboard | null {
  const w = new Work(p, ctx), a = w.frame(Math.max(0, from)), b = w.frame(to);
  if (b <= a) return null;
  const main = w.main(), joins: CutPart['joins'] = [];
  for (const [i, c] of main.entries()) {
    const { transition } = c.it as Clip, before = main[i - 1];
    if (transition && before && endOf(before) === c.a && (c.a === a || c.a === b)) joins.push({ from: before.it.id, to: c.a === b ? c.it.id : null, transition });
  }
  const { board, from: origins } = pieces(p, ctx, a, b, (n) => playsOn(n, a, b), true);
  // On a locked main track the place stays empty, and there is no time to put back in.
  if (w.tracks.main?.locked) return board;
  if (!board && projectDuration(p) <= to) return null;
  const markers = (p.markers ?? []).filter((m) => { const f = w.frame(m.t); return f >= a && f < b; });
  const left = new Work(deleteRange(p, ctx, from, to), ctx).nodes, piece = new Map([...origins].map(([id, origin]) => [origin, id]));
  // Captions beside the cut may say the last words of one that was too short to stay.
  const joined = left.filter((x) => { const was = w.byId.get(x.it.id); return isCaption(x) && !!was && (was.a >= b || endOf(was) <= a) && !isAsBefore(x.it, was.it); });
  const divided = w.nodes.filter((n) => n.a < b && endOf(n) > a && (n.a < a || endOf(n) > b) && !w.isLocked(n) && !playsOn(n, a, b)).map((n) => {
    // The second half has a new id. It begins at the cut.
    const rest = left.filter((x) => x.it.id === n.it.id || (n.a < a && endOf(n) > b && x.kind === n.kind && x.track === n.track && x.a === a && !w.byId.has(x.it.id)));
    return { kind: n.kind, track: n.track, item: n.it, piece: piece.get(n.it.id), rest: (rest.length || !isCaption(n) ? rest : joined.filter((x) => x.track === n.track)).map((x) => x.it) };
  });
  divided.push(...joined.map((x) => ({ kind: x.kind, track: x.track, item: w.byId.get(x.it.id)!.it, piece: undefined, rest: [x.it] })));
  return { ...(board ?? { projectId: p.id, items: [] }), start: w.time(a), part: { length: w.time(b - a), markers, joins, divided } };
}

const alike = (a: unknown, b: unknown): boolean => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => alike(x[k], y[k]));
};
/** The same apart from its name, its links and its place. The volume of lowered music follows the speech by itself. */
function isAsBefore(now: AnyItem, then: AnyItem): boolean {
  const own = (x: AnyItem) => {
    const { id: _i, group: _g, start, ...it } = x as Clip & Partial<Title> & AudioItem;
    return { ...it, end: it.end === undefined ? undefined : it.end - start, ...(it.duck ? { keyframes: { ...it.keyframes, volume: undefined } } : {}) };
  };
  return alike(own(now), own(then));
}

/** Puts a part that was cut out back in at `time`, as if it had never been away. */
function pastePart(p: Project, ctx: Ctx, board: Clipboard, part: CutPart, time: number): Edit {
  const w = new Work(p, ctx), f = w.frame(Math.max(0, time)), by = f - w.frame(board.start), shift = w.time(f) - board.start;
  // What was divided becomes whole again if everything the cut left of it is still there.
  const whole = part.divided.flatMap((x) => {
    const rest = x.rest.map((r) => w.nodes.find((n) => n.kind === x.kind && n.track === x.track && n.a === w.frame(r.start) + by && !w.isLocked(n) && isAsBefore(n.it, r)));
    // Of a caption that hardly reached out of the part nothing was left.
    return (rest.length || (x.kind === 'title' && (x.item as Title).caption)) && rest.every((n) => n !== undefined) ? [{ ...x, rest }] : [];
  });
  for (const x of whole) for (const n of x.rest) w.remove(n);
  w.insertTime(f, w.frame(part.length));
  const fresh = board.items.filter(({ item }) => !whole.some((x) => x.piece === item.id)).map(({ kind, track, item }) => {
    const lane = kind === 'audio' ? 'a' : 'v', free = kind === 'clip' ? 0 : w.tracks[lane + track]?.locked ? w.usableTrack(lane, track) : track;
    return w.adopt(kind, later(kind, item, shift), free);
  });
  const copies = w.clone(fresh);
  for (const n of fresh) w.remove(n);
  copies.forEach((n, i) => { if (part.divided.some((x) => x.piece === fresh[i].it.id)) n.rest = n.a === f ? 'end' : 'start'; });
  const back = whole.map(({ kind, track, item, rest }) => {
    const n = w.adopt(kind, later(kind, item, shift), track);
    n.placed = false;
    // The transition into the next clip belongs to the last piece.
    n.origin = rest.at(-1)?.it.id ?? item.id;
    return n;
  });
  // What the cut linked to one of the halves belongs to the whole again.
  const halves = new Map(whole.flatMap((x) => [...x.rest, { it: board.items.find((y) => y.item.id === x.piece)?.item }, { it: x.item }].flatMap(({ it }) => (it?.group && x.item.group ? [[it.group, x.item.group] as const] : []))));
  const again = (n: Node, group = n.it.group) => { if (group && halves.has(group)) n.it = { ...n.it, group: halves.get(group) } as AnyItem; };
  for (const n of w.nodes) if (n.was && !n.gone) again(n);
  fresh.forEach(({ it }, i) => again(copies[i], it.group));
  const main = w.main();
  for (const { from, to, transition } of part.joins) {
    // Only between the same two pictures as before.
    const at = main.findIndex((n) => (to ? n.it.id === to : n.a === f)), before = main[at - 1], n = main[at];
    const same = n && before && endOf(before) === n.a && (to ? n.a === f + w.frame(part.length) : before.it.id === from);
    if (same) n.it = { ...n.it, transition } as Clip;
  }
  const project = w.finish(), behind = f + w.frame(part.length);
  // A chapter that stayed at the cut goes back to where it was.
  const others = (project.markers ?? []).filter((m) => w.frame(m.t) !== behind || !part.markers.some((x) => x.id === m.id));
  return { project: withMarkers(project, w, part.markers.map((m) => ({ ...m, t: m.t + shift })), others), select: [...copies, ...back].map((c) => c.it.id) };
}
const later = (kind: Kind, item: AnyItem, by: number) => ({ ...item, start: item.start + by, ...(kind === 'title' ? { end: (item as Title).end + by } : {}) }) as AnyItem;
/** Adds markers. Where there already is one, that one counts. */
function withMarkers(p: Project, w: Work, added: Marker[], others = p.markers ?? []): Project {
  const ids = new Set(others.map((m) => m.id)), taken = new Set(others.map((m) => w.frame(m.t)));
  const markers = added.map((m) => ({ ...m, id: ids.has(m.id) ? newId() : m.id, t: w.time(w.frame(m.t)) })).filter((m) => !taken.has(w.frame(m.t)));
  return markers.length ? { ...p, markers: oneChapterEach([...others, ...markers], p.fps) } : p;
}

/** Whether frame `f` is where these clips were cut out, with the same clips beside it. */
function isBack(w: Work, { place }: CutClips, f: number): boolean {
  if (!place || (place.closed && !w.ctx.magnet) || clipUnder(w, f)) return false;
  const main = w.main(), before = main.findLast((m) => endOf(m) <= f), after = main.find((m) => m.a >= f);
  return (before?.it.id ?? null) === place.from && f - (before ? endOf(before) : 0) === w.frame(place.before) && (after?.it.id ?? null) === place.to && (after ? after.a - f : 0) === w.frame(place.behind);
}

/** Pastes at `time`. Clips are inserted there (magnet on) or replace what is there. Items whose media is gone are left out. */
export function pasteItems(p: Project, ctx: Ctx, board: Clipboard, time: number): Edit & { missing: number } {
  const usable = board.items.filter(({ item }) => { const id = (item as Clip).mediaId; return !id || ctx.media(id); }), missing = board.items.length - usable.length;
  if (board.part && !p.tracks?.main?.locked) { const r = pastePart(p, ctx, { ...board, items: usable }, board.part, time); return { ...r, project: withLuts(r.project, board.luts), missing }; }
  const w = new Work(p, ctx), at = w.frame(Math.max(0, time)), shift = w.time(at) - board.start, cut = board.clips;
  // Where the clips were cut out, everything the cut changed becomes as it was, unless it was changed again.
  const first = usable.find((x) => x.kind === 'clip'), by = first ? (ctx.magnet ? at : w.frame(first.item.start + shift)) - w.frame(first.item.start) : 0;
  const isHome = !!cut && !!first && !missing && !w.tracks.main?.locked && isBack(w, cut, w.frame(first.item.start) + by);
  const whole = !isHome ? [] : cut.changed.flatMap((x) => {
    const n = w.get(x.rest.id);
    return n && n.kind === x.kind && !w.isLocked(n) && n.a === w.frame(x.rest.start) + by && isAsBefore(n.it, x.rest) ? [{ ...x, n }] : [];
  });
  // Music that stays in place goes on under what is pasted: with a second copy of it, it would be heard twice.
  const heard = ({ kind, item }: Clipboard['items'][number]) => kind === 'audio' && !!(item as AudioItem).pinned && usable.some((x) => !(x.item as AudioItem).pinned)
    && p.audio.some((a) => a.pinned && a.mediaId === (item as AudioItem).mediaId && a.start < item.start + shift + itemLength(item as AudioItem) && a.start + itemLength(a) > item.start + shift);
  const given = usable.filter((x) => !heard(x) && !whole.some(({ pieces: own }) => own.includes(x.item.id)));
  const fresh = given.map(({ kind, track, item }) => w.adopt(kind, later(kind, item, shift), kind === 'clip' ? 0 : w.usableTrack(kind === 'audio' ? 'a' : 'v', track)));
  const copies = w.clone(fresh);
  for (const n of fresh) w.remove(n);
  let clips = copies.filter((c) => c.kind === 'clip');
  if (clips.length && w.tracks.main?.locked) { const up = lift(w, copies, trackForPicture(w, clips[0].a, endOf(clips.at(-1)!))).items; copies.splice(0, copies.length, ...up); clips = []; }
  const marks = (cut?.markers ?? []).map((m) => ({ m, a: w.frame(m.t + shift), n: 1 }));
  const follow = keepBeside(clips, [...copies.filter((c) => c.kind !== 'clip'), ...marks]);
  for (const c of clips) w.remove(c);
  if (ctx.magnet && clips.length) {
    const skip = new Set([...copies, ...whole.map((x) => x.n)]);
    if (isHome) w.openAt(at, w.frame(cut.place!.closed), skip);
    line(w, clips, isHome ? at : openMain(w, 'insert', at, totalOf(clips), true, skip));
    follow();
  } else {
    for (const c of clips) { w.clearMain(c.a, endOf(c)); w.restore(c, c.a); }
  }
  for (const { kind, item, n } of whole) { w.remove(n); w.adopt(kind, later(kind, item, w.time(by)), kind === 'clip' ? 0 : (item as Overlay).track).placed = false; }
  if (cut) {
    const main = w.main();
    copies.forEach((n, i) => {
      const { id, group } = fresh[i].it, join = cut.joins.find((x) => x.id === id), before = join && main[main.indexOf(n) - 1];
      if (join && before?.it.id === join.from && endOf(before) === n.a) n.it = { ...n.it, transition: join.transition } as Clip;
      if (isHome && group && !w.get(id)) n.it = { ...n.it, group };
      if (cut.changed.some((x) => x.pieces.includes(id))) n.rest = clips.some((c) => c.a === n.a) ? 'end' : 'start';
    });
  }
  const project = withLuts(w.finish(), board.luts);
  return { project: withMarkers(project, w, marks.map(({ m, a }) => ({ ...m, t: w.time(Math.max(0, a)) }))), select: copies.filter((n, i) => !n.gone && !given[i].rides).map((c) => c.it.id), missing };
}

// ---------------------------------------------------------------- removing

export interface Ripple { /** Close the hole on the main track. Default: the magnet decides. */ ripple?: boolean }

/** Deletes items. Things on other tracks over a deleted clip stay, except captions, which go with the words. */
export function deleteItems(p: Project, ctx: Ctx, ids: string[], o: Ripple = {}): Project {
  const w = new Work(p, ctx), picked = w.pick(ids);
  if (!picked.length) return p;
  for (const n of picked) w.remove(n);
  if (o.ripple ?? ctx.magnet) w.closeRanges(picked.filter((n) => n.kind === 'clip').map((n) => [n.a, endOf(n)]));
  return w.finish();
}

/** Removes everything that uses one of these files. */
export function deleteMediaItems(p: Project, ctx: Ctx, mediaIds: string[]): Project {
  const gone = new Set(mediaIds);
  const uses = (x: { mediaId?: string }) => !!x.mediaId && gone.has(x.mediaId);
  const ids = [...p.clips, ...(p.overlays ?? []), ...p.audio].filter(uses).map((x) => x.id);
  // Locked or not: the file cannot go while anything uses it.
  const open = { ...p, tracks: Object.fromEntries(Object.entries(p.tracks ?? {}).map(([k, t]) => [k, { ...t, locked: false }])) };
  if (!ids.length) return p;
  const out = deleteItems(open, ctx, ids);
  const { tracks: _, ...rest } = out;
  return p.tracks ? { ...rest, tracks: p.tracks } : rest;
}

export interface CutOptions extends Ripple {
  /** Tracks that hold what is cut, such as the voice: their sound never plays on. */
  tracks?: readonly string[];
  /** Titles, pictures and layers that last through a cut get shorter instead of being divided. */
  whole?: boolean;
  /** Also cut and move what stays in place, such as the music. */
  pinned?: boolean;
}

/** What stays in place goes on through a stretch that is cut out, unless it only exists there. */
const playsOn = (n: Node, x: number, y: number): boolean => n.pinned && n.a < y && endOf(n) > x && (n.a < x || endOf(n) > y);

/** Cuts a stretch of time out of the whole video, on every track. Only what stays in place is left whole. */
export const deleteRange = (p: Project, ctx: Ctx, from: number, to: number, o: Ripple = {}): Project => deleteRanges(p, ctx, [{ start: from, end: to }], o);

/** Cuts many stretches out in one go. */
export function deleteRanges(p: Project, ctx: Ctx, ranges: readonly { start: number; end: number }[], o: CutOptions = {}): Project {
  const w = new Work(p, ctx);
  const cuts = mergeRanges(ranges.map((r): [number, number] => [w.frame(Math.max(0, r.start)), w.frame(r.end)]));
  if (!cuts.length) return p;
  const ripple = o.ripple ?? true;
  // What the cut is about is cut, wherever it was meant to stay.
  for (const n of w.nodes) if (o.pinned || o.tracks?.includes(trackKey(n.kind, n.track))) n.pinned = false;
  // Captions that know their words get shorter below, so a sentence stays in one piece.
  const shrinks = (n: Node) => ripple && isCaption(n) && !!timesOf(n.it as Title);
  // From the right, so what is left of an item is always the piece still to be cut.
  for (const [x, y] of [...cuts].reverse()) for (const n of [...w.nodes]) {
    if (n.gone || n.a >= y || endOf(n) <= x || w.isLocked(n) || shrinks(n) || (ripple && playsOn(n, x, y))) continue;
    if (o.whole && w.isStill(n) && n.kind !== 'clip' && n.a < x && endOf(n) > y) shorten(w, n, x, y); else w.punch(n, x, y);
  }
  if (ripple && !w.tracks.main?.locked) w.closeRanges(cuts, { all: true, whole: true, words: true });
  return w.finish();
}

/** Keeps only what lies between two moments, on every track and also of the music, and puts it at the beginning. */
export function keepRange(p: Project, ctx: Ctx, from: number, to: number): Project {
  if (p.tracks?.main?.locked) return p;
  const last = Math.max(to, projectDuration(p), ...(p.markers ?? []).map((m) => m.t));
  const out = deleteRanges(p, ctx, [{ start: 0, end: from }, { start: to, end: last + 1 }], { pinned: true });
  if (out !== p && Object.values(p.tracks ?? {}).some((t) => t.locked)) ctx.tell?.('What lies on locked tracks stayed as it was.');
  return out;
}

/** Takes frames x..y out of the middle of something that does not move. */
function shorten(w: Work, n: Node, x: number, y: number): void {
  const at = w.time(x - n.a), gone = w.time(y - x), it = n.it as Overlay;
  if (it.keyframes) n.it = { ...it, keyframes: mapKeyframes(it.keyframes, (t) => (t <= at ? t : Math.max(at, t - gone))) };
  w.moveTail(n, x - y);
}

/** Pulls the clips of the main track together. */
export function closeGaps(p: Project, ctx: Ctx): Project {
  const w = new Work(p, ctx);
  if (w.tracks.main?.locked) return p;
  w.closeRanges(gaps(w.main()), { whole: true, empty: true });
  return w.finish();
}

function gaps(sorted: Node[]): [number, number][] {
  const out: [number, number][] = [];
  let end = 0;
  for (const n of sorted) { if (n.a > end) out.push([end, n.a]); end = Math.max(end, endOf(n)); }
  return out;
}

export const hasGaps = (p: Project, ctx: Ctx) => gaps(new Work(p, ctx).main()).length > 0;

/** Closes one gap: the empty stretch of the main track at `time`. */
export function closeGapAt(p: Project, ctx: Ctx, time: number): Project {
  const w = new Work(p, ctx), f = w.frame(time), gap = gaps(w.main()).find(([a, b]) => f >= a && f < b);
  if (!gap || w.tracks.main?.locked) return p;
  w.closeRanges([gap], { whole: true, empty: true });
  return w.finish();
}

// ---------------------------------------------------------------- freeze frame and replace

/** Splits the item at `time` and holds the picture `imageId` (a still of that moment) for `length` seconds. */
export function freezeFrame(p: Project, ctx: Ctx, id: string, time: number, imageId: string, length = 2): Edit {
  const w = new Work(p, ctx), n = w.pick([id])[0], f = w.frame(time), len = Math.max(1, w.frame(length));
  if (!n || !isMedia(n) || f < n.a || f > endOf(n)) return { project: p, select: [] };
  const { keyframes, speed: _s, speedCurve: _c, slowMotion: _m, reverse: _r, animIn: _i, animOut: _o, audioFx: _a, group: _g, transition: _t, pan: _p, keepPitch: _k, ...it } = n.it as Clip;
  let still = { ...it, id: newId(), mediaId: imageId, in: 0, out: w.time(len), volume: 1, fadeIn: 0, fadeOut: 0 } as Clip;
  delete still.muted;
  // The still shows the picture as the clip looked at that moment.
  for (const [prop, list] of Object.entries(keyframes ?? {})) {
    if (prop !== 'volume' && prop !== 'pan' && list.length) still = withFixed(still, prop as AnimProp, evalKeyframes(list, w.time(f - n.a))) as Clip;
  }
  if (f > n.a && f < endOf(n)) splitWithPartners(w, n, f);
  if (n.kind === 'clip') { if (ctx.magnet) w.makeRoom(f, len); else w.pushIn(f, len); w.add('clip', still, f, len, 0); }
  else { w.shiftTrack(n, f, len); w.add('overlay', still, f, len, n.track).placed = false; }
  return { project: w.finish(), select: [still.id] };
}

/** Uses another file for an item and keeps everything else. A shorter file makes the item shorter. */
export function replaceMedia(p: Project, ctx: Ctx, id: string, mediaId: string): Project {
  const w = new Work(p, ctx), n = w.pick([id])[0], m = ctx.media(mediaId);
  if (!n || !m || !('mediaId' in n.it) || !n.it.mediaId || (n.kind === 'audio' ? !m.hasAudio : m.type === 'audio')) return p;
  // What was heard in the old file is not true for another one.
  const { beats: _b, synced: _y, ...others } = n.it as AudioItem, it = (mediaId === n.it.mediaId ? n.it : others) as Clip, old = n.n, end = endOf(n);
  if (m.type === 'image') {
    const { speed: _s, speedCurve: _c, slowMotion: _m, reverse: _r, ...rest } = it;
    n.it = { ...rest, mediaId, in: 0, out: w.time(n.n) } as Clip;
    return w.finish();
  }
  const duration = m.duration ?? 0, speed = averageSpeed(it), need = w.source(n, n.n);
  const from = Math.max(0, Math.min(w.isStill(n) ? 0 : it.in, duration - need));
  n.n = Math.max(1, Math.min(n.n, w.framesIn(duration - from, speed)));
  n.it = { ...it, mediaId, in: from, out: Math.min(duration, from + w.source(n, n.n)) };
  w.clampTimes(n);
  if (n.kind === 'clip' && ctx.magnet && n.n < old) w.closeRanges([[end - (old - n.n), end]]);
  return w.finish();
}

/** Puts items under one link, so they are selected and moved together. */
export function linkItems(p: Project, ctx: Ctx, ids: string[]): Project {
  const w = new Work(p, ctx), picked = w.pick(ids), group = newId();
  if (picked.length < 2) return p;
  for (const n of picked) n.it = { ...n.it, group };
  return w.finish();
}

/** Dissolves the links of these items; items left alone in a link lose it too. */
export function unlinkItems(p: Project, ctx: Ctx, ids: string[]): Project {
  const w = new Work(p, ctx);
  const groups = new Set(w.pick(ids).map((n) => n.it.group).filter(Boolean));
  for (const n of w.nodes) if (n.it.group && groups.has(n.it.group)) { const { group: _, ...it } = n.it as Clip; n.it = it as AnyItem; }
  return w.finish();
}
