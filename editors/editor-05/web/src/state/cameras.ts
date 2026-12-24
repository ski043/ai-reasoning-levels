import type { Clip, MediaItem, Take } from '../../../shared/model/types.ts';
import { clipLength, hasRamp } from '../../../shared/timeline/clip.ts';
import { roundTime } from '../../../shared/timeline/time.ts';
import { addTakes, cameraName, choices, forgetTakes, hearFrom, likeThis, makeScene, partAt, recordings, sceneClips, shiftTake, switchTo } from '../edit/cameras.ts';
import { entryOf, frame, isLocked, mainEnd, type Entry } from '../edit/model.ts';
import * as ops from '../edit/ops.ts';
import { cursor, projectLength, seek } from '../engine/index.ts';
import { api } from '../lib/api.ts';
import { reveal } from '../timeline/view.ts';
import { announceFormat, matchFormat } from './actions.ts';
import { doc, edit, mediaOf, mode, select, store, toast } from './editor.ts';
import { selectedEntries } from './live.ts';

/** Several cameras that filmed the same moment: bringing them in step, and cutting between them. */

// ---- cutting to another camera -----------------------------------------------------------

/** The part of a scene at the playhead. At the very end that is the last one. */
export const partHere = (time = cursor.value): Entry | undefined => partAt(doc(), Math.min(time, projectLength() - frame(doc()) / 2), mediaOf, store.get().selection);

/** Shows another camera from the playhead on, or for the whole part. If several parts are selected, or given, all of them change. */
export function showCamera(number: number, whole = false, parts?: readonly Entry[]): void {
  const { selection } = store.get();
  const chosen = parts ?? selectedEntries(['clips', 'overlays']).filter((e) => choices(e, mediaOf).length >= number);
  const part = partHere();
  const all = parts || chosen.length > 1 ? chosen : part ? [part] : [];
  const free = all.filter((e) => !isLocked(doc(), e.row));
  if (free.length === 0) { if (all.length > 0) toast('This track is locked.'); return; }
  const from = whole || parts || chosen.length > 1 ? undefined : Math.min(cursor.value, projectLength() - frame(doc()) / 2);
  let next = doc();
  let changed = 0;
  const after = new Set(selection);
  for (const e of free) {
    const to = choices(e, mediaOf)[number - 1];
    if (!to) return;
    if ((e.item as Clip).mediaId === to.mediaId) continue;
    const done = switchTo(next, e.id, to.mediaId, mediaOf, from);
    if (!done.id) continue;
    next = done.project;
    changed++;
    if (after.delete(e.id)) after.add(done.id);
  }
  if (changed > 0) edit(`Camera ${number}`, () => next, { select: after });
  else if (free.some((e) => (e.item as Clip).mediaId !== choices(e, mediaOf)[number - 1]?.mediaId)) toast(`Camera ${number} was not running at this moment.`);
}

export const showCameras = (on = !store.get().cameras): void => store.set({ cameras: on });

// ---- bringing recordings in step -----------------------------------------------------------

/** Finds out how much later the same moment is in every other recording. Those that share no sound are left out. */
async function inStep(known: readonly Take[], others: readonly string[], use?: { from: number; to: number }): Promise<Take[]> {
  const found = [...known];
  let left = others.filter((id) => mediaOf(id)?.hasAudio);
  // A camera that was turned on late may have nothing in common with the first one, but with another.
  for (let i = 0; i < found.length && left.length > 0; i++) {
    const base = found[i];
    if (!mediaOf(base.mediaId)?.hasAudio) continue;
    const { from, to } = i === 0 && use ? use : { from: 0, to: mediaOf(base.mediaId)!.duration ?? 0 };
    const answers = await Promise.all(left.map((id) => api.matchSound(base.mediaId, id, from, to)));
    answers.forEach((answer, k) => { if (answer.sure) found.push({ mediaId: left[k], shift: roundTime(base.shift + answer.offset) }); });
    left = left.filter((id) => !found.some((t) => t.mediaId === id));
  }
  return found;
}

const names = (list: readonly string[]): string => list.map((id) => `“${mediaOf(id)?.name}”`).join(', ').replace(/, ([^,]*)$/, ' and $1');

function done(cameras: number, lost: readonly string[], guessed: readonly string[], sound?: string): void {
  if (cameras > 1) store.set({ cameras: true });
  const more = lost.length > 0 ? ` ${names(lost)} did not sound like the same moment and ${lost.length === 1 ? 'was' : 'were'} left out.`
    : guessed.length > 0 ? ` ${names(guessed)} could not be compared by the sound, so ${guessed.length === 1 ? 'its' : 'their'} place on the timeline counts.` : '';
  toast(`${cameras > 1 ? `${cameras} cameras are in step. Press 1 ${cameras === 2 ? 'or 2' : `to ${Math.min(9, cameras)}`} to cut to another one, also while it plays.` : `The video is heard by “${mediaOf(sound!)?.name}” now.`}${more}`, 'good', undefined, 9);
}

const listening = (count: number): void => toast(`Listening to ${count} recordings, to bring them in step…`, 'info', undefined, 60);
const heardAll = (): void => store.set((s) => ({ toasts: s.toasts.filter((t) => !t.text.startsWith('Listening to ')) }));

/** Whether these files could be one scene: at least two videos, and nothing but recordings. */
export const canBeScene = (files: readonly MediaItem[]): boolean => files.filter((m) => m.type === 'video').length > 1 && files.every((m) => m.type !== 'image');

/** Puts files that were recorded at the same time on the timeline, as one scene. */
export async function addScene(files: readonly MediaItem[]): Promise<void> {
  if (!canBeScene(files)) return toast('Choose at least two videos of the same moment. A sound recording can be one of the files, too.');
  const sorted = [...files].sort((a, b) => Number(a.type === 'audio') - Number(b.type === 'audio') || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const first = sorted.filter((m) => m.type === 'video' && m.hasAudio).sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))[0];
  if (!first) return toast('These videos have no sound to compare. Put them on the timeline one above the other, so that they fit, and choose “Use as cameras of one scene” in the menu there.', 'bad', undefined, 10);
  listening(files.length);
  try {
    const found = await inStep([{ mediaId: first.id, shift: 0 }], sorted.filter((m) => m !== first).map((m) => m.id));
    heardAll();
    const takes = sorted.flatMap((m) => found.find((t) => t.mediaId === m.id) ?? []);
    const cameras = takes.filter((t) => mediaOf(t.mediaId)?.type === 'video');
    if (cameras.length < 2) return toast('These videos do not sound like the same moment.', 'bad');
    const before = doc();
    let start = 0;
    const added = edit('Add a scene with several cameras', (p) => {
      const q = matchFormat(p, mediaOf(cameras[0].mediaId));
      const made = ops.insertMain(q, sceneClips(q, takes, mediaOf), mainEnd(q), mode());
      start = entryOf(made.project, made.ids[0])!.start;
      return made.project;
    }, { select: [] });
    if (!added) return;
    announceFormat(before);
    seek(start + 1e-4);
    reveal(start);
    done(cameras.length, sorted.filter((m) => !takes.some((t) => t.mediaId === m.id)).map((m) => m.id), []);
  } catch (error) { heardAll(); toast((error as Error).message, 'bad'); }
}

/** What the selection has to offer for a scene: videos and recordings in normal speed. */
function usable(): { pictures: Entry[]; sounds: Entry[] } {
  const plain = (e: Entry): boolean => {
    const c = e.item as Clip;
    const m = mediaOf(c.mediaId);
    const role = c.audio?.role;
    return !!m && m.type !== 'image' && role !== 'music' && role !== 'effect' && !c.reverse && !hasRamp(c) && (c.speed ?? 1) === 1;
  };
  const all = selectedEntries(['clips', 'overlays', 'audio']).filter(plain).sort((a, b) => a.lane - b.lane || a.start - b.start);
  const isVideo = (e: Entry): boolean => e.list !== 'audio' && mediaOf(fileOf(e))!.type === 'video';
  return { pictures: all.filter(isVideo).sort((a, b) => Number(a.list === 'overlays') - Number(b.list === 'overlays')), sounds: all.filter((e) => e.list === 'audio') };
}
const fileOf = (e: Entry): string => (e.item as Clip).mediaId;

/** What the selected clips can become: one scene with several cameras, or a video with the sound of another recording. */
export function sceneInSelection(): 'cameras' | 'sound' | null {
  const { pictures, sounds } = usable();
  const files = new Set(pictures.map(fileOf));
  const scene = pictures.find((e) => (e.item as Clip).takes);
  const known = new Set(scene ? recordings(scene.item as Clip).map((t) => t.mediaId) : []);
  if (scene ? pictures.some((e) => !known.has(fileOf(e))) : files.size > 1) return 'cameras';
  return files.size > 0 && sounds.some((e) => !files.has(fileOf(e)) && !known.has(fileOf(e))) ? 'sound' : null;
}

/** Turns the selected clips into one scene. The clip on the main track stays, the others become cameras it can change to. */
export async function camerasFromSelection(): Promise<void> {
  const what = sceneInSelection();
  if (!what) return toast('Select at least two videos of the same moment, or a video and the recording of a microphone, all of them in normal speed.');
  const { pictures, sounds } = usable();
  const all = [...pictures, ...sounds];
  if (all.some((e) => isLocked(doc(), e.row))) return toast('One of the tracks is locked.');
  // A scene that is there already learns about the others. If there is none, what lies on the main track stays. If several do, that is the one that is seen longest.
  const scene = pictures.find((e) => (e.item as Clip).takes);
  const lasting = new Map<string, number>();
  for (const e of pictures.filter((x) => x.list === pictures[0].list)) lasting.set(fileOf(e), (lasting.get(fileOf(e)) ?? 0) + clipLength(e.item as Clip));
  const base = scene ? fileOf(scene) : [...lasting].sort((a, b) => b[1] - a[1])[0][0];
  const parts = scene ? [scene] : pictures.filter((e) => fileOf(e) === base);
  const start: readonly Take[] = scene ? recordings(scene.item as Clip) : [{ mediaId: base, shift: 0 }];
  const rest = all.filter((e) => !start.some((t) => t.mediaId === fileOf(e)));
  const files = [...new Set(rest.map(fileOf))];
  const uses = parts.map((e) => e.item as Clip);
  listening(files.length + 1);
  try {
    const heard = await inStep(start, files, scene ? undefined : { from: Math.min(...uses.map((c) => c.in)), to: Math.max(...uses.map((c) => c.out)) });
    heardAll();
    const guessed: string[] = [];
    const takes = [...start];
    for (const id of files) {
      const known = heard.find((t) => t.mediaId === id);
      if (known) { takes.push(known); continue; }
      // Its sound does not help, but somebody may have put it into the right place already.
      const pair = rest.filter((e) => fileOf(e) === id).flatMap((e) => parts.map((b) => ({ e, b, over: Math.min(e.end, b.end) - Math.max(e.start, b.start) }))).sort((x, y) => y.over - x.over)[0];
      if (!pair || pair.over < 0.1) continue;
      const [c, b] = [pair.e.item as Clip, pair.b.item as Clip];
      takes.push({ mediaId: id, shift: roundTime(c.in - c.start - (b.in - b.start)) });
      guessed.push(id);
    }
    if (takes.length === start.length) return toast('These recordings do not sound like the same moment. Put them above each other, so that they fit, and try again.', 'bad');
    const isSound = (t: Take): boolean => mediaOf(t.mediaId)?.type === 'audio';
    const ordered = [...takes.filter((t) => !isSound(t)), ...takes.filter(isSound)];
    const ids = new Set(parts.map((e) => e.id));
    const others = new Set(rest.filter((e) => takes.some((t) => t.mediaId === fileOf(e))).map((e) => e.id));
    if ([...ids, ...others].some((id) => !entryOf(doc(), id))) return toast('The clips were changed in the meantime. Please try again.');
    const sound = takes.slice(start.length).find(isSound)?.mediaId;
    edit(what === 'cameras' ? 'Use as cameras of one scene' : 'Use the recording as the sound', (p) => {
      if (!scene) return makeScene(p, ids, others, ordered, mediaOf, mode());
      const known = addTakes(ops.removeItems(p, others, mode()), scene.item as Clip, takes, mediaOf);
      return sound ? hearFrom(known, entryOf(known, scene.id)!.item as Clip, sound, mediaOf) : known;
    }, { select: [...ids] });
    done(ordered.filter((t) => !isSound(t)).length, files.filter((id) => !takes.some((t) => t.mediaId === id)), guessed, sound);
  } catch (error) { heardAll(); toast((error as Error).message, 'bad'); }
}

// ---- changes for the whole scene ---------------------------------------------------------------

export function setSceneSound(c: Clip, mediaId: string): void {
  edit('Change the sound of the scene', (p) => hearFrom(p, c, mediaId, mediaOf));
}

/** One picture earlier or later against all other cameras. */
export function nudgeCamera(c: Clip, mediaId: string, pictures: number): void {
  edit(`Move ${cameraName(mediaOf(mediaId))}`, (p) => shiftTake(p, c, mediaId, pictures * frame(p), mediaOf), { key: `take:${mediaId}` });
}

export function likeThisEverywhere(id: string): void {
  const before = doc();
  if (!edit('Same look for this camera', (p) => likeThis(p, id))) return;
  toast(before === doc() ? 'All parts of this camera look like this already.' : 'All parts of this camera look like this one now.', 'good');
}

export function separate(c: Clip): void {
  edit('Forget the other cameras', (p) => forgetTakes(p, c));
  select(store.get().selection);
  toast('These are ordinary clips now. They look and sound as before.');
}
