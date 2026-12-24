import type { Clip, Keyframes, MediaItem, Project, Take } from '../../../shared/model/types.ts';
import { clipLength, heardOf } from '../../../shared/timeline/clip.ts';
import { camerasOf, rebased, runningIn, seenBy } from '../../../shared/timeline/takes.ts';
import { exactFps, roundTime } from '../../../shared/timeline/time.ts';
import { newId } from '../lib/id.ts';
import { joinable, joinAt } from './join.ts';
import { entries, entryOf, frame, mapItems, onGrid, tidy, type Entry, type MediaOf } from './model.ts';
import { neighbour, removeItems, splitItems, type Mode } from './ops.ts';
import { withoutStrangers } from './ties.ts';

/** Scenes that were filmed by several cameras at the same time: making them, and cutting between the cameras. */

const isPicture = (e: Entry): boolean => e.list === 'clips' || e.list === 'overlays';
const clipOf = (e: Entry): Clip => e.item as Clip;

/** The cameras of a part. Without a choice there are none. */
export function choices(e: Entry | undefined, media: MediaOf): Take[] {
  const all = e && isPicture(e) ? camerasOf(clipOf(e), media) : [];
  return all.length > 1 ? all : [];
}

/** The number of the camera a part shows, or 0. */
export const numberOf = (e: Entry, media: MediaOf): number => choices(e, media).findIndex((t) => t.mediaId === clipOf(e).mediaId) + 1;

/** The part with several cameras at a moment: a selected one, or else that of the main track. */
export function partAt(p: Project, time: number, media: MediaOf, selection: ReadonlySet<string> = new Set()): Entry | undefined {
  const eps = 1e-4;
  const here = entries(p).filter((e) => isPicture(e) && time >= e.start - eps && time < e.end - eps && choices(e, media).length > 0);
  return here.find((e) => selection.has(e.id)) ?? here.find((e) => e.list === 'clips') ?? here.at(-1);
}

export const hasScenes = (p: Project, media: MediaOf): boolean => [...p.clips, ...(p.overlays ?? [])].some((c) => c.takes && camerasOf(c, media).length > 1);

// ---- another camera ----------------------------------------------------------------------

/** The time on the timeline a camera can be shown for. It is as long as whole pictures of it are there. */
export function reachOf(p: Project, e: Entry, camera: Take, media: MediaOf): { from: number; to: number } | null {
  const { from, to } = runningIn(clipOf(e), camera, media(camera.mediaId));
  const fps = exactFps(p.fps);
  const start = from > 1e-4 ? roundTime(Math.ceil((e.start + from) * fps - 1e-3) / fps) : e.start;
  const end = to < clipLength(clipOf(e)) - 1e-4 ? roundTime(Math.floor((e.start + to) * fps + 1e-3) / fps) : e.end;
  return end - start > frame(p) / 2 ? { from: start, to: end } : null;
}

/** What belongs to the picture of one camera. */
const OF_CAMERA = ['color', 'look', 'effects', 'crop', 'chroma', 'steady', 'hold', 'flipX', 'flipY'] as const;
/** On the main track every camera has its own place. Above it, the place is that of the spot. */
const OF_PLACE = ['scale', 'x', 'y', 'rotation'] as const;
/** How a clip lies in the picture. A camera that is shown for the first time takes it over from the one before. */
const OF_FRAME = ['fit', 'radius', 'border', 'shadow', 'backdrop', 'mask', 'opacity', 'blend'] as const;
const PLACED = new Set(['scale', 'x', 'y', 'rotation', 'opacity', 'volume']);

/** The clip looks like the nearest other one of the same camera, so its colours have to be set only once. */
function dressed(p: Project, e: Entry, clip: Clip): Clip {
  const main = e.list === 'clips';
  const like = entries(p).filter((o) => o.list === e.list && o.id !== e.id && clipOf(o).mediaId === clip.mediaId && !!clipOf(o).takes)
    .sort((a, b) => Math.abs(a.start - e.start) - Math.abs(b.start - e.start))[0];
  const next = { ...clip } as Record<string, unknown>;
  for (const key of [...OF_CAMERA, ...(main ? OF_PLACE : []), ...(main && like ? OF_FRAME : [])]) {
    const value = like && clipOf(like)[key];
    if (value === undefined) delete next[key];
    else next[key] = structuredClone(value);
  }
  const keys = Object.entries(clip.keys ?? {}).filter(([prop]) => (main ? prop === 'volume' : PLACED.has(prop)));
  if (keys.length > 0) next.keys = Object.fromEntries(keys) as Keyframes;
  else delete next.keys;
  return withoutStrangers(p, next as unknown as Clip) as Clip;
}

/**
 * Shows another camera, for the whole part or from `time` to its end. Where that camera was not running, everything stays
 * as it is. Cuts that are not needed any more disappear. `id` is null if nothing could be changed.
 */
export function switchTo(p: Project, id: string, to: string, media: MediaOf, time?: number): { project: Project; id: string | null } {
  const e = entryOf(p, id);
  const camera = choices(e, media).find((t) => t.mediaId === to);
  const reach = camera && reachOf(p, e!, camera, media);
  if (!e || !reach || clipOf(e).mediaId === to) return { project: p, id: null };
  const half = frame(p) / 2;
  const wanted = time === undefined ? reach.from : onGrid(p, time);
  if (wanted < reach.from - half || wanted > reach.to - half) return { project: p, id: null };
  let next = p;
  let target = id;
  if (wanted > e.start + half) {
    const cut = splitItems(next, wanted, new Set([id]));
    if (cut.ids.length > 0) { next = cut.project; target = cut.ids[0]; }
  }
  if (reach.to < e.end - half) next = splitItems(next, reach.to, new Set([target])).project;
  next = mapItems(next, new Set([target]), (x) => dressed(next, x, seenBy(clipOf(x), camera!)));
  // If the same camera goes on, the cut is not needed.
  const after = joinable(next, target, 'after');
  if (after) next = joinAt(next, [after.id]);
  const before = joinable(next, target, 'before');
  if (before) { next = joinAt(next, [target]); target = before.id; }
  return { project: next, id: target };
}

/** Gives every other part of this camera the same colours, crop, size and effects. */
export function likeThis(p: Project, id: string): Project {
  const e = entryOf(p, id);
  if (!e) return p;
  const from = clipOf(e);
  const others = new Set(partsOf(p, from).filter((o) => o.id !== id && o.list === e.list && clipOf(o).mediaId === from.mediaId).map((o) => o.id));
  const keys = e.list === 'clips' ? [...OF_CAMERA, ...OF_PLACE, ...OF_FRAME] : OF_CAMERA;
  return mapItems(p, others, (o) => {
    const next = { ...o.item } as unknown as Record<string, unknown>;
    for (const key of keys) {
      if (from[key] === undefined) delete next[key];
      else next[key] = structuredClone(from[key]);
    }
    return next as unknown as Clip;
  });
}

// ---- all parts of a scene ----------------------------------------------------------------

/** All recordings a clip knows, with its own file. */
export const recordings = (c: Clip): Take[] => c.takes ?? [{ mediaId: c.mediaId, shift: 0 }, ...(c.sound && c.sound.mediaId !== c.mediaId ? [c.sound] : [])];
/** The recordings a clip can be heard by. */
export const soundsOf = (c: Clip, media: MediaOf): Take[] => recordings(c).filter((t) => media(t.mediaId)?.hasAudio);

/** Two parts belong to the same scene if they know the same recordings, in the same relation to each other. */
function sameScene(a: Clip, b: Clip): boolean {
  const [x, y] = [a.takes, b.takes];
  if (!x || !y || x.length !== y.length) return false;
  return x.every((t, i) => t.mediaId === y[i].mediaId && Math.abs(t.shift - x[0].shift - (y[i].shift - y[0].shift)) < 2e-3);
}
export const partsOf = (p: Project, c: Clip): Entry[] => entries(p).filter((e) => isPicture(e) && (e.id === c.id || sameScene(clipOf(e), c)));

const mapScene = (p: Project, c: Clip, change: (c: Clip) => Clip): Project => mapItems(p, new Set(partsOf(p, c).map((e) => e.id)), (e) => change(clipOf(e)));

/** Moves one recording against all others, if it was not quite in step. */
export function shiftTake(p: Project, c: Clip, mediaId: string, by: number, media: MediaOf): Project {
  // Where it runs out of pictures because of that, another camera has to help out.
  let next = p;
  const helped: string[] = [];
  for (const { id } of partsOf(p, c)) { const made = helpedOut(next, id, mediaId, by, media); next = made.project; helped.push(...made.ids); }
  next = mapScene(next, c, (o) => {
    const top = media(o.mediaId)?.duration ?? Infinity;
    const later = (t: Take): Take => (t.mediaId === mediaId ? rebased(t, -by) : t);
    if (o.mediaId !== mediaId) return tidy({ ...o, takes: o.takes?.map(later), sound: o.sound && later(o.sound) });
    // This part shows it. It shows another moment now, while the sound of another recording stays in its place.
    const move = Math.min(Math.max(by, -o.in), top - o.out);
    return tidy({ ...o, in: roundTime(o.in + move), out: roundTime(o.out + move), takes: o.takes?.map((t) => (t.mediaId === mediaId ? t : rebased(t, by))), sound: o.sound && rebased(o.sound, move) });
  });
  return joinAt(next, helped.flatMap((id) => [id, joinable(next, id, 'after')?.id ?? []].flat()));
}

/** Cuts off what a part could not show any more if its own file began a little earlier or later, and shows another camera there. */
function helpedOut(p: Project, id: string, mediaId: string, by: number, media: MediaOf): { project: Project; ids: string[] } {
  const e = entryOf(p, id)!;
  const reach = clipOf(e).mediaId === mediaId ? reachOf(p, e, { mediaId, shift: by }, media) : null;
  const ids: string[] = [];
  if (!reach) return { project: p, ids };
  const half = frame(p) / 2;
  let next = p;
  const show = (part: string, sides: readonly ('before' | 'after')[]): void => {
    const x = entryOf(next, part)!;
    const running = choices(x, media).filter((t) => t.mediaId !== mediaId && isRunning(x, t, media, half));
    const beside = sides.map((side) => neighbour(next, part, side)).map((n) => n && clipOf(n).mediaId);
    const camera = running.find((t) => t.mediaId === beside[0]) ?? running.find((t) => t.mediaId === beside[1]) ?? running[0];
    if (!camera) return;
    next = mapItems(next, new Set([part]), (y) => dressed(next, y, seenBy(clipOf(y), camera)));
    ids.push(part);
  };
  if (reach.to < e.end - half) {
    const cut = splitItems(next, reach.to, new Set([id]));
    next = cut.project;
    if (cut.ids.length > 0) show(cut.ids[0], ['after', 'before']);
  }
  if (reach.from > e.start + half) {
    next = splitItems(next, reach.from, new Set([id])).project;
    show(id, ['before', 'after']);
  }
  return { project: next, ids };
}

/** Cuts a part where a recording was turned on or off. */
function cutWhereRunning(p: Project, id: string, take: Take, media: MediaOf): { project: Project; ids: Set<string> } {
  const e = entryOf(p, id)!;
  const { from, to } = runningIn(clipOf(e), take, media(take.mediaId));
  const ids = new Set([id]);
  let next = p;
  for (const at of [from, to]) {
    const cut = splitItems(next, e.start + at, ids);
    next = cut.project;
    for (const made of cut.ids) ids.add(made);
  }
  return { project: next, ids };
}

const isRunning = (e: Entry, take: Take, media: MediaOf, slack: number): boolean => {
  const { from, to } = runningIn(clipOf(e), take, media(take.mediaId));
  return to - from > e.end - e.start - slack;
};

const withSound = (c: Clip, take: Take): Clip => tidy({ ...c, muted: undefined, sound: take.mediaId === c.mediaId ? undefined : take });

/** Lets the whole scene be heard by another recording, wherever that was running. */
export function hearFrom(p: Project, c: Clip, mediaId: string, media: MediaOf): Project {
  let next = p;
  const all: string[] = [];
  for (const { id } of partsOf(p, c)) {
    // A clip that knew only its own file and one other keeps both, so it can go back.
    next = mapItems(next, new Set([id]), (e) => ({ ...clipOf(e), takes: recordings(clipOf(e)) }));
    const take = (e: Entry): Take | undefined => clipOf(e).takes!.find((t) => t.mediaId === mediaId);
    const own = take(entryOf(next, id)!);
    if (!own) continue;
    const cut = cutWhereRunning(next, id, own, media);
    next = mapItems(cut.project, cut.ids, (e) => (isRunning(e, take(e)!, media, frame(p)) ? withSound(clipOf(e), take(e)!) : e.item));
    all.push(...cut.ids);
  }
  return joinAt(next, all);
}

/** The whole scene learns about more recordings. Here they are counted from the file of this part. */
export function addTakes(p: Project, c: Clip, more: readonly Take[], media: MediaOf): Project {
  const known = new Set(recordings(c).map((t) => t.mediaId));
  const fresh = more.filter((t) => !known.has(t.mediaId));
  const isSound = (t: Take): number => Number(media(t.mediaId)?.type === 'audio');
  return fresh.length === 0 ? p : mapScene(p, c, (o) => {
    const own = recordings(o);
    const by = own.find((t) => t.mediaId === c.mediaId)?.shift ?? 0;
    return { ...o, takes: [...own, ...fresh.map((t) => rebased(t, -by))].sort((a, b) => isSound(a) - isSound(b)) };
  });
}

/** The parts become ordinary clips. They look and sound as before. */
export const forgetTakes = (p: Project, c: Clip): Project => mapScene(p, c, ({ takes: _takes, ...rest }) => rest);

// ---- making a scene ------------------------------------------------------------------------

/** Recordings of a scene, counted from the first one. Cameras come first, then sound recorders. */
export type Recordings = readonly Take[];

/** The recording to hear: that of a sound recorder, or else of the first camera with sound. */
const bySound = (takes: Recordings, media: MediaOf): Take[] =>
  takes.filter((t) => media(t.mediaId)?.hasAudio).sort((a, b) => Number(media(b.mediaId)!.type === 'audio') - Number(media(a.mediaId)!.type === 'audio'));

const covers = (t: Take, media: MediaOf, from: number, to: number): boolean => from + t.shift > -2e-3 && to + t.shift < (media(t.mediaId)?.duration ?? 0) + 2e-3;

/**
 * The clips of a whole scene, from the moment the first camera was turned on until the last one stopped. Each part shows
 * the first camera that was running, and is heard by the best recording there is.
 */
export function sceneClips(p: Project, takes: Recordings, media: MediaOf): Clip[] {
  const cameras = takes.filter((t) => media(t.mediaId)?.type === 'video');
  const sounds = bySound(takes, media);
  const span = (t: Take): [number, number] => [-t.shift, (media(t.mediaId)?.duration ?? 0) - t.shift];
  const begin = Math.min(...cameras.map((t) => span(t)[0]));
  const end = Math.max(...cameras.map((t) => span(t)[1]));
  const fps = exactFps(p.fps);
  // Every part has whole pictures. A recording counts from its first whole one on.
  const borders = new Set<number>([0, Math.floor((end - begin) * fps + 1e-3)]);
  for (const t of [...cameras, ...sounds]) {
    const [a, b] = span(t);
    for (const n of [Math.ceil((a - begin) * fps - 1e-3), Math.floor((b - begin) * fps + 1e-3)]) if (n > 0 && n < (end - begin) * fps) borders.add(n);
  }
  const clips: Clip[] = [];
  const sorted = [...borders].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) {
    const [from, to] = [begin + sorted[i - 1] / fps, begin + sorted[i] / fps];
    const camera = cameras.find((t) => covers(t, media, from, to));
    if (!camera) continue;
    const sound = sounds.find((t) => covers(t, media, from, to));
    const last = clips.at(-1);
    const part: Clip = tidy({
      id: newId('c'), mediaId: camera.mediaId, start: 0, in: roundTime(Math.max(0, from + camera.shift)), out: roundTime(to + camera.shift), volume: 1, fadeIn: 0, fadeOut: 0,
      sound: sound && sound.mediaId !== camera.mediaId ? rebased(sound, camera.shift) : undefined, takes: takes.map((t) => rebased(t, camera.shift)),
    });
    if (last && last.mediaId === part.mediaId && last.sound?.mediaId === part.sound?.mediaId && Math.abs(last.out - part.in) < 1e-3) last.out = part.out;
    else clips.push(part);
  }
  return clips;
}

/**
 * Turns clips into parts of a scene. All parts that show the first recording stay where they are, `others` leave the
 * timeline and can be shown instead.
 */
export function makeScene(p: Project, parts: ReadonlySet<string>, others: ReadonlySet<string>, takes: Recordings, media: MediaOf, mode: Mode): Project {
  const sounds = bySound(takes, media);
  const recorder = sounds.find((t) => media(t.mediaId)?.type === 'audio');
  let next = p;
  for (const id of parts) {
    const cut = recorder ? cutWhereRunning(next, id, recorder, media) : { project: next, ids: new Set([id]) };
    next = mapItems(cut.project, cut.ids, (e) => {
      const c = { ...clipOf(e), takes: [...takes] };
      if (recorder && isRunning(e, recorder, media, frame(p))) return withSound(c, recorder);
      // A camera without sound is heard by another one.
      const sound = c.muted || media(heardOf(c).mediaId)?.hasAudio ? undefined : sounds.find((t) => isRunning(e, t, media, frame(p)));
      return sound ? withSound(c, sound) : c;
    });
  }
  return removeItems(next, others, mode);
}

/** The name of a camera on its button: that of its file. */
export const cameraName = (file: MediaItem | undefined): string => file?.name.replace(/\.[a-z0-9]{1,5}$/i, '') ?? 'Missing file';
