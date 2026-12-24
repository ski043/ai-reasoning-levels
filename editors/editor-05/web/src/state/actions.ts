import type { Adjustment, AudioItem, CaptionStyle, Clip, Cue, EffectInstance, MediaItem, Project, Title, TrackState, Transition } from '../../../shared/model/types.ts';
import { defaultParams, effectDef } from '../../../shared/render/shaders/effects.ts';
import { transitionDef } from '../../../shared/render/shaders/transitions.ts';
import { clipLength, hasRamp, heardOf, sourceTime } from '../../../shared/timeline/clip.ts';
import { exactFps, roundTime } from '../../../shared/timeline/time.ts';
import { clipBox, coversPicture } from '../../../shared/render/geometry.ts';
import { shotAt } from '../../../shared/render/plan.ts';
import { finderOf } from '../engine/finder.ts';
import { cursor, player, seek } from '../engine/index.ts';
import { plainTitle, putDesign, type Design, type Spot } from '../edit/designs.ts';
import { applyFit, chosenSpeed, musicParts, videoEnd, type Fit } from '../edit/fit.ts';
import { alongWithClips, captionHeight, designScale, refit, type Size } from '../edit/format.ts';
import { joinable, joinAt, looseCuts } from '../edit/join.ts';
import { softenJumps } from '../edit/jumps.ts';
import { groundOf } from '../edit/marks.ts';
import { entries, entryOf, frame, groupOf, isLocked, isMediaList, isSound, isUpper, lastEnd, mainEnd, mapItems, onGrid, patchItem, tidy, withoutLostTakes, type Entry, type Item, type Row } from '../edit/model.ts';
import * as ops from '../edit/ops.ts';
import { stilled } from '../edit/ties.ts';
import { api } from '../lib/api.ts';
import { newId } from '../lib/id.ts';
import { download } from '../lib/util.ts';
import { reveal, zoomToFit } from '../timeline/view.ts';
import { doc, edit, heardIn, mediaOf, mode, openDialog, select, store, toast } from './editor.ts';
import { addMedia, chooseFiles, importFiles } from './library.ts';
import { valueAt, withRest } from './keys.ts';
import { selectedEntries } from './live.ts';

/** Everything a person can do, whichever button, menu or key it comes from. */

export const playhead = (): number => cursor.value;
const jumpTo = (time: number): void => { seek(time + 1e-4); reveal(time); };
const editable = (list: Entry[]): Entry[] => {
  const free = list.filter((e) => !isLocked(doc(), e.row));
  if (free.length < list.length && free.length === 0) toast('This track is locked.');
  return free;
};
const ids = (list: readonly { id: string }[]): Set<string> => new Set(list.map((e) => e.id));

// ---- adding -----------------------------------------------------------------------------

/** The first video decides the shape of a new project, unless somebody chose one already. */
export function matchFormat(p: Project, first: MediaItem | undefined): Project {
  if (!first || first.type !== 'video' || p.clips.length > 0 || (p.overlays?.length ?? 0) > 0) return p;
  if (p.width !== 1920 || p.height !== 1080 || p.fps !== 30) return p;
  const w = first.width!;
  const h = first.height!;
  const ratio = w / h;
  const known = [[16, 9], [9, 16], [1, 1], [4, 5], [4, 3], [3, 4], [21, 9]].find(([a, b]) => Math.abs(a / b / ratio - 1) < 0.035);
  const shape = known ? known[0] / known[1] : ratio;
  const short = Math.min(w, h) >= 2000 ? 2160 : Math.min(w, h) >= 1400 ? 1440 : 1080;
  const even = (n: number) => Math.round(n / 2) * 2;
  const [width, height] = shape >= 1 ? [even(short * shape), short] : [short, even(short / shape)];
  const real = (first.details?.fpsNum ?? 30) / (first.details?.fpsDen ?? 1);
  const fps = [24000 / 1001, 24, 25, 30000 / 1001, 30, 50, 60000 / 1001, 60].reduce((best, f) => (Math.abs(f - real) < Math.abs(best - real) ? f : best), 30);
  const nice = Math.round(fps * 100) / 100;
  return width === p.width && height === p.height && nice === p.fps ? p : { ...refit(p, { width, height }, mediaOf), fps: nice };
}

/** Tells that the project took over the format of its first video. */
export function announceFormat(before: Project): void {
  const { width, height, fps } = doc();
  if (before.width === width && before.height === height && before.fps === fps) return;
  toast(`The project is now ${width} × ${height} at ${fps} fps, like your first video.`, 'info', { label: 'Use 1920 × 1080', run: () => edit('Use 1920 × 1080', (q) => ops.changeFps(refit(q, { width: 1920, height: 1080 }, mediaOf), 30), { evenLocked: true }) });
}

const FORMAT = 'Change format';

/** Somebody who tries out one format after the other sees each of them made from the project as it was before. */
function beforeFormats(): Project {
  const { doc: now, past } = store.get();
  let base = now;
  for (let i = past.length - 1; i >= 0 && past[i].label === FORMAT && past[i].after === base; i--) base = past[i].before;
  return base;
}

/** Gives the project another size. Clips that filled the picture until now can go on doing so. */
export function changeFormat(size: Size): void {
  const before = beforeFormats();
  edit(FORMAT, () => refit(before, size, mediaOf), { evenLocked: true });
  const after = doc();
  const pictures = (p: Project): Clip[] => [...p.clips, ...(p.overlays ?? [])];
  const fills = (p: Project, c: Clip): boolean => { const m = mediaOf(c.mediaId); return !!m && coversPicture(clipBox(c, m, p.width, p.height, 0), p.width, p.height); };
  const filled = ids(pictures(before).filter((c) => fills(before, c)));
  const small = ids(pictures(after).filter((c) => !c.backdrop && filled.has(c.id) && !fills(after, c)));
  if (small.size === 0) return;
  toast('The clips do not fill the new format.', 'info', {
    label: 'Fill the picture',
    run: () => {
      edit('Fill the picture', (p) => alongWithClips(p, mapItems(p, small, (e) => ({ ...e.item, fit: 'fill' }) as Clip), mediaOf), { evenLocked: true });
      toast('The middle of every clip is shown now. To keep a person in the picture, let the camera follow them: menu of the clip, “Let the camera follow something…”.', 'info', undefined, 9);
    },
  });
}

export interface Place {
  /** `main` inserts, `v…` and `a…` put it on that track, `new-v`/`new-a` open a track. */
  row: Row | 'new-v' | 'new-a';
  time: number;
}

/** Puts media on the timeline. Without a place it goes to the end. */
export function placeMedia(p: Project, items: readonly MediaItem[], place: Place | null, parts?: ReadonlyMap<string, { in: number; out: number }>): ops.Added {
  let next = matchFormat(p, items.find((m) => m.type === 'video'));
  const made: string[] = [];
  const sounds = items.filter((m) => m.type === 'audio');
  const pictures = items.filter((m) => m.type !== 'audio');
  const at = place ? place.time : mainEnd(next);
  if (pictures.length > 0) {
    if (!place || place.row === 'main' || isSound(place.row as Row) || place.row === 'new-a' || place.row === 'captions') {
      const added = ops.insertMain(next, pictures.map((m) => ops.clipFrom(next, m, 0, parts?.get(m.id))), at, mode());
      next = added.project;
      made.push(...added.ids);
    } else {
      let t = onGrid(next, at);
      const lane = place.row === 'new-v' ? undefined : Number(place.row.slice(1));
      for (const m of pictures) {
        const clip: Clip = ops.clipFrom(next, m, t, parts?.get(m.id));
        const added = ops.addItem(next, 'overlays', clip, lane);
        next = added.project;
        made.push(clip.id);
        t += clipLength(clip);
      }
    }
  }
  let t = place && (isSound(place.row as Row) || place.row === 'new-a') ? place.time : pictures.length > 0 ? at : place?.time ?? 0;
  for (const m of sounds) {
    const role = m.details?.library?.startsWith('music') || (m.duration ?? 0) > 45 ? 'music' : m.details?.library ? 'effect' : undefined;
    const item = ops.soundFrom(m, onGrid(next, t), parts?.get(m.id), role);
    const lane = place && isSound(place.row as Row) ? Number(place.row.slice(1)) : ops.freeLane(next, 'a', item.start, item.start + clipLength(item), place?.row === 'new-a');
    const added = ops.addItem(next, 'audio', item, lane);
    next = added.project;
    made.push(item.id);
    t += clipLength(item);
  }
  return { project: next, ids: made };
}

export function addToTimeline(items: readonly MediaItem[], where: 'end' | 'insert' | 'over' | Place = 'end', parts?: ReadonlyMap<string, { in: number; out: number }>): void {
  if (items.length === 0) return;
  let added: ops.Added = { project: doc(), ids: [] };
  const sound = items.every((m) => m.type === 'audio');
  const place: Place | null = typeof where === 'object' ? where : where === 'over' ? { row: 'new-v', time: playhead() } : where === 'insert' || sound ? { row: sound ? 'a1' : 'main', time: playhead() } : null;
  if (place && sound && typeof where !== 'object') place.row = 'captions';
  const before = doc();
  if (!edit(items.length === 1 ? `Add ${items[0].name}` : `Add ${items.length} files`, (p) => (added = placeMedia(p, items, place, parts)).project)) return;
  select(added.ids);
  announceFormat(before);
  if (before.clips.length === 0 && doc().clips.length > 0) setTimeout(zoomToFit, 0);
  const first = entryOf(doc(), added.ids[0]);
  if (first && where === 'end' && !sound) jumpTo(first.start);
  if (first && sound && items.length === 1 && isMusic(first)) {
    const end = videoEnd(doc(), [first.item as AudioItem]);
    if (end > 5 && Math.abs(first.end - end) > 1) toast(`This music is ${first.end < end ? 'shorter' : 'longer'} than your video.`, 'info', { label: 'Fit it to the video', run: () => void fitMusic(first.id) });
  }
}

const isMusic = (e: Entry): boolean => e.list === 'audio' && (e.item as AudioItem).audio?.role === 'music';

/** Makes music end together with the video, or with the marked part of it. */
export async function fitMusic(id?: string): Promise<void> {
  const sounds = selectedEntries(['audio']);
  const chosen = id ? entryOf(doc(), id) : sounds.find(isMusic) ?? sounds[0] ?? entries(doc()).filter(isMusic).sort((a, b) => a.start - b.start)[0];
  if (!chosen) return toast('Add some music first.');
  if (editable([chosen]).length === 0) return;
  const old = musicParts(doc(), chosen.id);
  const { from, to } = store.get().range;
  const marked = from !== null && to !== null && to > old[0].start + 1;
  const end = marked ? to : videoEnd(doc(), old);
  if (end - old[0].start < 1) return toast(end > 0 ? 'The music starts after the end of the video.' : 'Add your video first. Then the music can be made as long as it is.');
  const media = mediaOf(old[0].mediaId);
  let fit: Fit;
  try { fit = await api.fitMusic(old[0].mediaId, (end - old[0].start) * chosenSpeed(old[0])); } catch (error) { return toast((error as Error).message, 'bad'); }
  let made: string[] = [];
  const fitted = edit('Fit the music', (p) => { const r = applyFit(p, chosen.id, fit, media?.duration ?? 0); made = r.ids; return r.project; });
  if (!fitted || made.length === 0) return;
  select(made);
  const early = end - entryOf(doc(), made[made.length - 1])!.end;
  toast(early > 0.1 ? `The music ends ${early.toFixed(1)} seconds before the ${marked ? 'marked part' : 'video'}, on its last note.` : `The music ends with the ${marked ? 'marked part' : 'video'} now.`, 'good');
}

/** Moves recordings of the same moment, for example from a microphone, so that they play together with the camera. */
export async function matchSound(): Promise<void> {
  const canMatch = (e: Entry): boolean => { const c = e.item as Clip; return isMediaList(e.list) && !!heardIn(c)?.hasAudio && !c.reverse && !hasRamp(c) && (c.speed ?? 1) === 1; };
  let chosen = selectedEntries(['clips', 'overlays', 'audio']).filter(canMatch);
  if (chosen.length === 1) {
    // One sound alone belongs to the clip it lies under.
    const [one] = chosen;
    const over = (e: Entry): number => Math.min(e.end, one.end) - Math.max(e.start, one.start);
    const partner = entries(doc()).filter((e) => e.id !== one.id && e.row !== one.row && canMatch(e) && over(e) > 0.5 && (e.item as AudioItem).audio?.role !== 'music').sort((a, b) => Number(b.list !== 'audio') - Number(a.list !== 'audio') || over(b) - over(a))[0];
    if (partner) chosen = [one, partner];
  }
  if (chosen.length < 2) return toast('Select a clip and the recording that belongs to it. Both need sound and normal speed.');
  // The main track stays where it is, then pictures before sounds.
  const rank = (e: Entry): number => (e.list === 'clips' ? 0 : e.list === 'overlays' ? 1 : 2);
  const [first, ...others] = [...chosen].sort((a, b) => rank(a) - rank(b) || a.start - b.start);
  if (editable(others).length < others.length) return;
  const base = heardOf(first.item as Clip);
  const starts = new Map<string, number>();
  let failed = 0;
  try {
    for (const e of others) {
      const item = heardOf(e.item as Clip);
      const found = await api.matchSound(base.mediaId, item.mediaId, base.in, base.out);
      const start = base.start + item.in - base.in - found.offset;
      if (found.sure && start + clipLength(item) > 0.1) starts.set(e.id, start); else failed++;
    }
  } catch (error) { return toast((error as Error).message, 'bad'); }
  if (starts.size === 0) return toast(others.length === 1 ? 'These two do not sound like the same moment.' : 'These do not sound like the same moment.', 'bad');
  if (!edit('Line up by sound', (p) => ops.placeExactly(p, starts), { select: [first.id, ...starts.keys()] })) return;
  const sounds = others.filter((e) => e.list === 'audio' && starts.has(e.id));
  const loud = !base.muted && first.list !== 'audio' && sounds.length > 0;
  toast(failed ? `${starts.size} of ${others.length} were lined up. The others sound different.` : 'They play exactly together now.', 'good', loud ? { label: 'Mute the sound of the camera', run: () => edit('Mute', (p) => mapItems(p, new Set([first.id]), (e) => ({ ...e.item, muted: true }) as Item)) } : undefined);
}

/** Imports files and puts them on the timeline once they are there. */
export async function importTo(files: readonly File[], place: Place | null | 'library'): Promise<void> {
  const done = await importFiles(files);
  if (place !== 'library') addToTimeline(done, place ?? 'end');
}
export async function pickFiles(): Promise<void> {
  const files = await chooseFiles();
  if (files.length > 0) await importFiles(files);
}

export function addDesign(design: Design, at?: Spot, time = playhead(), label = 'Add title'): string[] {
  let added: ops.Added = { project: doc(), ids: [] };
  edit(label, (p) => (added = putDesign(p, design, time, undefined, at)).project);
  select(added.ids);
  store.set({ handles: 'box' });
  return added.ids;
}

export const addTitle = (style?: Partial<Title>, at?: Spot, time?: number): string => addDesign(plainTitle(style), at, time)[0];

export function addAdjustment(part: Partial<Adjustment>, at = playhead(), lane?: number): string {
  let added: ops.Added = { project: doc(), ids: [] };
  edit('Add adjustment', (p) => {
    const start = onGrid(p, at);
    return (added = ops.addItem(p, 'adjustments', tidy({ ...structuredClone(part), id: newId('j'), start, end: onGrid(p, start + 5) }) as Adjustment, lane)).project;
  });
  select(added.ids);
  store.set({ handles: 'box' });
  return added.ids[0];
}

// ---- looks, effects, transitions -------------------------------------------------------------

/** Clips that a look or effect goes to: the selected ones, or what is under the playhead. */
export function targets(): Entry[] {
  const chosen = selectedEntries(['clips', 'overlays', 'adjustments']);
  if (chosen.length > 0) return editable(chosen);
  const t = playhead() + 1e-4;
  const under = entries(doc()).find((e) => e.list === 'clips' && e.start <= t && e.end > t);
  return under ? editable([under]) : [];
}

export function applyLook(id: string | null, to = targets()): void {
  if (to.length === 0) { toast('Select a clip first, or move the playhead onto one.'); return; }
  edit(id ? 'Apply look' : 'Remove look', (p) => mapItems(p, ids(to), (e) => tidy({ ...e.item, look: id ? { id, amount: (e.item as Clip).look?.amount ?? 1 } : undefined } as Clip)));
}

export const newEffect = (type: string): EffectInstance => ({ id: newId('f'), type, p: defaultParams(type) });

export function applyEffect(type: string, to = targets()): void {
  if (to.length === 0) { toast('Select a clip first, or move the playhead onto one.'); return; }
  edit(`Add ${effectDef(type)?.label.toLowerCase() ?? 'effect'}`, (p) => mapItems(p, ids(to), (e) => ({ ...e.item, effects: [...((e.item as Clip).effects ?? []), newEffect(type)] } as Clip)));
  if (store.get().selection.size === 0) select(ids(to));
  showTab('colour');
}

/** Brings the settings of something that was just added into view. `part` finds them on that page. */
export function showTab(tab: 'colour' | 'picture', part = '.fxlist > :last-child'): void {
  setTimeout(() => {
    window.dispatchEvent(new CustomEvent('kerf:tab', { detail: tab }));
    setTimeout(() => document.querySelector(`.inspector ${part}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
  }, 30);
}

/** The cut that is nearest to a moment: the clip that begins there. */
export function nearestCut(time: number): Entry | null {
  const starts = entries(doc()).filter((e) => (e.list === 'clips' || e.list === 'overlays') && ops.neighbour(doc(), e.id, 'before'));
  return starts.sort((a, b) => Math.abs(a.start - time) - Math.abs(b.start - time))[0] ?? null;
}

export function applyTransition(type: string | null, onto?: readonly string[]): void {
  const { cut } = store.get();
  let where = onto ?? (cut ? [cut] : selectedEntries(['clips', 'overlays']).map((e) => e.id));
  if (where.length === 0) {
    const near = nearestCut(playhead());
    if (near) where = [near.id];
  }
  if (where.length === 0) { toast('Put two clips next to each other first.'); return; }
  const known = entryOf(doc(), where[0])?.item as Clip | undefined;
  const transition: Transition | undefined = type ? { type, duration: known?.transition?.duration ?? transitionDef(type).duration ?? 0.8 } : undefined;
  if (!edit(type ? 'Add transition' : 'Remove transition', (p) => ops.setTransition(p, new Set(where), transition))) return;
  if (type && where.length === 1) store.set({ cut: where[0], selection: new Set() });
  else store.set({ cut: null });
}

export function transitionEverywhere(type: string): void {
  const all = doc().clips.filter((c) => ops.neighbour(doc(), c.id, 'before')).map((c) => c.id);
  if (all.length === 0) { toast('Put two clips next to each other first.'); return; }
  const duration = transitionDef(type).duration ?? 0.8;
  if (!edit('Add transitions', (p) => ops.setTransition(p, new Set(all), { type, duration }))) return;
  toast(`${all.length} ${all.length === 1 ? 'cut has' : 'cuts have'} this transition now.`, 'good');
}

// ---- cutting -------------------------------------------------------------------------------------

/** Every second part of a shot gets a little closer: among the selected clips, of one file, or everywhere. */
export function softenCuts(file?: string): void {
  const chosen = file ? doc().clips.filter((c) => c.mediaId === file).map((c) => c.id) : selectedEntries(['clips']).map((e) => e.id);
  const some = chosen.length > 1 ? new Set(chosen) : undefined;
  const { jumps, changed } = softenJumps(doc(), mediaOf, some);
  if (jumps === 0) { toast('There is no jump cut: nowhere do two parts of the same shot meet.'); return; }
  if (changed === 0) { toast('Neighbouring parts have different sizes already.'); return; }
  if (!edit('Soften jump cuts', (p) => softenJumps(p, mediaOf, some).project)) return;
  toast(`${changed} ${changed === 1 ? 'part is' : 'parts are'} a little closer now, so the cuts look intended.`, 'good');
}
export const SOFTEN = 'Soften the jump cuts';

/** Joins the selected parts, or what meets at the playhead. One part alone is joined with what goes on behind it, or before it. */
export function join(): void {
  const p = doc();
  const time = playhead();
  const chosen = selectedEntries(['clips', 'overlays', 'audio']);
  const near = entries(p).filter((e) => isMediaList(e.list) && Math.abs(e.start - time) < frame(p) / 2 && joinable(p, e.id, 'before')).map((e) => e.id);
  const alone = chosen.length === 1 ? joinable(p, chosen[0].id, 'after')?.id ?? (joinable(p, chosen[0].id, 'before') ? chosen[0].id : undefined) : undefined;
  const cuts = (chosen.length > 1 ? looseCuts(p, ids(chosen)) : chosen.length === 1 ? (alone ? [alone] : []) : near).filter((id) => !isLocked(p, entryOf(p, id)!.row));
  if (cuts.length === 0) { toast('Only parts of the same recording that go on without a gap, and have the same settings, can be joined.'); return; }
  edit('Join', (q) => joinAt(q, cuts));
}

export function splitAt(time: number, only?: ReadonlySet<string>): void {
  const p = doc();
  const half = frame(p) / 2;
  const under = entries(p).filter((e) => time > e.start + half && time < e.end - half && !isLocked(p, e.row));
  const chosen = only ? under.filter((e) => only.has(e.id)) : under.filter((e) => store.get().selection.has(e.id));
  const hit = chosen.length > 0 || only ? chosen : under.filter((e) => e.list === 'clips');
  const cut = hit.length > 0 ? hit : under;
  if (cut.length === 0) return;
  let made: string[] = [];
  if (edit('Split', (q) => { const r = ops.splitItems(q, time, ids(cut)); made = r.ids; return r.project; })) select(made);
}
export const split = (): void => splitAt(playhead());
export const splitAll = (): void => splitAt(playhead(), ids(entries(doc())));

export function removeSelection(lift = false): void {
  const { cut, range, selection } = store.get();
  if (cut) { applyTransition(null, [cut]); return; }
  if (selection.size === 0 && range.from !== null && range.to !== null) { removeRange(); return; }
  const list = editable(selectedEntries());
  if (list.length === 0) return;
  edit(list.length === 1 ? 'Delete' : `Delete ${list.length} items`, (p) => ops.removeItems(p, ids(list), mode(), lift), { select: [] });
}

export function removeRange(): void {
  const { range } = store.get();
  if (range.from === null || range.to === null || range.to <= range.from) { toast('Mark a range with I and O first.'); return; }
  const { from, to } = range as { from: number; to: number };
  edit('Delete range', (p) => ops.removeRanges(p, [{ from, to }], mode()), { select: [] });
  store.set({ range: { from: null, to: null } });
  jumpTo(from);
}

/** Cuts away everything on one side of the playhead. */
export function trimTo(side: 'start' | 'end'): void {
  const t = playhead();
  const under = (e: Entry) => t > e.start + 1e-3 && t < e.end - 1e-3;
  const chosen = editable(selectedEntries().filter(under));
  const list = chosen.length > 0 ? chosen : entries(doc()).filter((e) => e.list === 'clips' && under(e) && !isLocked(doc(), e.row));
  if (list.length === 0) return;
  edit(side === 'start' ? 'Trim start' : 'Trim end', (p) => list.reduce((q, e) => ops.trim(q, e.id, side, t, mode(), mediaOf), p));
  const main = list.find((e) => e.list === 'clips');
  if (side === 'start' && main && mode().magnet) jumpTo(main.start);
}

export function nudge(frames: number): void {
  const list = editable(selectedEntries());
  if (list.length === 0) { player.step(frames); return; }
  const by = frames / exactFps(doc().fps);
  const main = list.filter((e) => e.list === 'clips');
  if (main.length > 0 && mode().magnet) { toast('Turn off the magnet to move clips of the main track freely.'); return; }
  edit('Move', (p) => (main.length > 0 ? ops.slideFree(ops.moveItems(p, ids(list.filter((e) => e.list !== 'clips')), by, 0), ids(main), by) : ops.moveItems(p, ids(list), by, 0)), { key: 'nudge' });
}

// ---- copies -----------------------------------------------------------------------------------------

export function copy(): void {
  const { selection } = store.get();
  if (selection.size === 0) return;
  store.set({ clipboard: ops.copyItems(doc(), selection) });
  toast(selection.size === 1 ? 'Copied' : `${selection.size} items copied`);
}
export function cutOut(): void {
  const { selection } = store.get();
  if (selection.size === 0) return;
  store.set({ clipboard: ops.copyItems(doc(), selection) });
  removeSelection();
}
export function paste(): void {
  const { clipboard } = store.get();
  if (clipboard.length === 0) return;
  let made: string[] = [];
  const usable = clipboard.flatMap((c) => (!isMediaList(c.list) ? [c] : mediaOf((c.item as Clip).mediaId) ? [{ ...c, item: withoutLostTakes(c.item as Clip, (id) => !!mediaOf(id)) }] : []));
  if (edit('Paste', (p) => { const r = ops.pasteItems(p, usable, playhead(), mode()); made = r.ids; return r.project; })) select(made);
}
export function pasteLook(): void {
  const from = store.get().clipboard[0];
  const to = editable(selectedEntries());
  if (!from || to.length === 0) { toast('Copy one item, select others, then paste its style.'); return; }
  edit('Paste style', (p) => ops.pasteStyle(p, from, ids(to)));
}
export function duplicate(): void {
  const { selection } = store.get();
  if (selection.size === 0) return;
  let made: string[] = [];
  if (edit('Duplicate', (p) => { const r = ops.duplicate(p, selection, mode()); made = r.ids; return r.project; })) select(made);
}
export function group(): void {
  const { selection } = store.get();
  const name = newId('g');
  edit('Group', (p) => ops.setGroup(p, selection, name));
}
export function ungroup(): void {
  const { selection } = store.get();
  edit('Ungroup', (p) => ops.setGroup(p, new Set([...selection].flatMap((id) => groupOf(p, id))), undefined));
}
export const selectAll = (): void => select(entries(doc()).map((e) => e.id));
export const selectNone = (): void => { store.set({ selection: new Set(), cut: null, typing: null }); };
export function selectForward(): void {
  const t = playhead();
  select(entries(doc()).filter((e) => e.end > t + 1e-3).map((e) => e.id));
}

// ---- changes of the selected clips ---------------------------------------------------------------------

export function toggleDisabled(): void {
  const list = editable(selectedEntries().filter((e) => e.list !== 'cues'));
  if (list.length === 0) return;
  const off = !list.every((e) => (e.item as Clip).disabled);
  edit(off ? 'Turn off' : 'Turn on', (p) => mapItems(p, ids(list), (e) => tidy({ ...e.item, disabled: off || undefined } as Clip)));
}
export function toggleMuted(): void {
  const list = editable(selectedEntries(['clips', 'overlays', 'audio']).filter((e) => heardIn(e.item)?.hasAudio));
  if (list.length === 0) return;
  const muted = !list.every((e) => (e.item as Clip).muted);
  edit(muted ? 'Mute' : 'Unmute', (p) => mapItems(p, ids(list), (e) => tidy({ ...e.item, muted: muted || undefined } as Clip)));
}
export function detachAudio(): void {
  const chosen = selectedEntries(['clips', 'overlays']);
  const list = editable(chosen);
  if (chosen.length > 0 && list.length === 0) return;
  let made: string[] = [];
  if (!edit('Detach audio', (p) => { const r = ops.detachAudio(p, ids(list), mediaOf); made = r.ids; return r.project; })) return;
  if (made.length > 0) select(made);
  else toast('The selected clips have no sound of their own.');
}
export function toggleReverse(): void {
  const list = editable(selectedEntries(['clips', 'overlays', 'audio']).filter((e) => mediaOf((e.item as Clip).mediaId)?.type !== 'image'));
  if (list.length === 0) return;
  edit('Reverse', (p) => mapItems(p, ids(list), (e) => tidy({ ...e.item, reverse: (e.item as Clip).reverse ? undefined : true } as Clip)));
}
/** Takes the shake out of the selected videos, or puts it back. */
export function toggleSteady(): void {
  const list = editable(selectedEntries(['clips', 'overlays']).filter((e) => mediaOf((e.item as Clip).mediaId)?.type === 'video'));
  if (list.length === 0) { toast('Select a video first.'); return; }
  const on = !list.every((e) => (e.item as Clip).steady);
  edit(on ? 'Stabilise' : 'Remove stabiliser', (p) => mapItems(p, ids(list), (e) => tidy({ ...e.item, steady: on ? (e.item as Clip).steady ?? 0.5 : undefined } as Clip)));
}
export function setSpeed(speed: number, only?: readonly string[]): void {
  const list = only ?? editable(selectedEntries(['clips', 'overlays', 'audio'])).map((e) => e.id);
  edit('Change speed', (p) => list.reduce((q, id) => ops.setSpeed(q, id, { speed, ramp: undefined }, mode()), p), { key: `speed:${list.join()}` });
}

/** The selected clips that a file could be put into. */
export const placesFor = (media: MediaItem, s = store.get()): Entry[] => selectedEntries(undefined, s.doc, s.selection).filter((e) => ops.canReplace(e, media));

/** Puts another file into clips and leaves everything else as it is. */
export function replaceWith(media: MediaItem, into: readonly string[], from?: number): void {
  const list = editable(into.flatMap((id) => entryOf(doc(), id) ?? []).filter((e) => ops.canReplace(e, media)));
  if (list.length === 0) return;
  edit(list.length === 1 ? 'Replace the file' : `Replace ${list.length} files`, (p) => ops.replaceMedia(p, ids(list), media, mediaOf, mode(), from));
  const cut = list.filter((e) => { const now = entryOf(doc(), e.id); return now && now.end - now.start < e.end - e.start - frame(doc()); });
  if (cut.length > 0) toast(`“${media.name}” is shorter than what was there, so ${cut.length === 1 ? 'this clip is' : `${cut.length} clips are`} shorter now.`);
}

/** Opens the window in which another file is chosen for the selected clips. */
export function askReplace(): void {
  const all = selectedEntries(['clips', 'overlays', 'audio']);
  const list = editable(all.filter((e) => (e.list === 'audio') === (all[0].list === 'audio')));
  if (list.length > 0) openDialog({ kind: 'replace', items: list.map((e) => e.id) });
  else if (all.length === 0) toast('Select a clip first.');
}

/** Keeps the picture under the playhead on screen for a while. */
export async function freeze(length = 2): Promise<void> {
  const t = playhead();
  const chosen = selectedEntries(['clips', 'overlays']).find((e) => t >= e.start - 1e-3 && t < e.end - 1e-3);
  const e = chosen ?? entries(doc()).find((x) => x.list === 'clips' && t >= x.start - 1e-3 && t < x.end - 1e-3);
  const media = e && mediaOf((e.item as Clip).mediaId);
  if (!e || media?.type !== 'video') { toast('Move the playhead onto a video first.'); return; }
  const clip = e.item as Clip;
  try {
    const still = await api.stillFrame(media.id, Math.max(0, sourceTime(clip, t - e.start)), clip);
    addMedia(still);
    let made = '';
    // What moves stops where it is at this moment.
    const now = Object.keys(clip.keys ?? {}).reduce((c, prop) => withRest<Clip>(c, prop, valueAt(e, prop, 0, t)), clip);
    const finder = finderOf();
    const placed = finder.clip(e.id);
    edit('Freeze frame', (before) => {
      const { project: p, item } = placed ? stilled(before, finder, now, shotAt(placed, t).frame, still.id, newId) : { project: before, item: now };
      const { in: _in, out: _out, speed: _speed, ramp: _ramp, reverse: _reverse, transition: _transition, anim: _anim, keys: _keys, audio: _audio, steady: _steady, sound: _sound, takes: _takes, ...looks } = item;
      const picture = tidy({ ...looks, ...ops.clipFrom(p, still, t, { in: 0, out: length }), id: newId('c') }) as Clip;
      made = picture.id;
      if (e.list === 'clips') return ops.insertMain(p, [picture], t, { ...mode(), magnet: true }).project;
      const cut = ops.splitItems(p, t, new Set([e.id]));
      const pushed = cut.ids.length ? ops.moveItems(cut.project, new Set(cut.ids), length, 0) : cut.project;
      return ops.addItem(pushed, 'overlays', picture, e.lane).project;
    });
    select([made]);
  } catch (error) {
    toast((error as Error).message, 'bad');
  }
}

export function closeGaps(): void {
  if (ops.gaps(doc()).length === 0) { toast('There are no gaps in the main track.'); return; }
  edit('Close gaps', (p) => ops.closeGaps(p, mode()));
}

/** Moves clips from the main track above it, or back. */
export function liftOrDrop(): void {
  const list = editable(selectedEntries(['clips', 'overlays']));
  if (list.length === 0) return;
  const up = list.every((e) => e.list === 'clips');
  edit(up ? 'Move above the main track' : 'Move into the main track', (p) => list.reduce((q, e) => ops.changeRow(q, e.id, up ? 'new-v' : 'main', e.start, mode()), p));
}

// ---- marks and markers ------------------------------------------------------------------------------------

export function addMarker(time = playhead(), chapter = false): string {
  const id = newId('m');
  edit(chapter ? 'Add chapter' : 'Add marker', (p) => {
    const t = onGrid(p, time);
    if (p.markers?.some((m) => Math.abs(m.t - t) < 1e-3)) return { ...p, markers: p.markers.filter((m) => Math.abs(m.t - t) >= 1e-3) };
    const count = (p.markers ?? []).filter((m) => m.chapter).length;
    const on = chapter ? undefined : groundOf(p, t, store.get().selection);
    return { ...p, markers: [...(p.markers ?? []), tidy({ id, t, name: chapter ? `Chapter ${count + 1}` : '', chapter: chapter || undefined, on })].sort((a, b) => a.t - b.t) };
  });
  return id;
}
export function mark(side: 'from' | 'to'): void {
  const { range, source } = store.get();
  if (source) {
    const at = side === 'from' ? player.time : Math.min(player.duration, player.time + frame({ fps: 30 }) / 2);
    const from = side === 'from' ? at : Math.min(source.from, at - 0.1);
    const to = side === 'to' ? at : Math.max(source.to, at + 0.1);
    store.set({ source: { ...source, from: Math.max(0, roundTime(from)), to: Math.min(player.duration, roundTime(to)) } });
    return;
  }
  const t = onGrid(doc(), playhead());
  const next = { ...range, [side]: side === 'to' ? Math.min(lastEnd(doc()), roundTime(t + frame(doc()))) : t };
  if (next.from !== null && next.to !== null && next.to <= next.from) next[side === 'from' ? 'to' : 'from'] = null;
  store.set({ range: next });
}
export function markSelection(): void {
  const list = selectedEntries();
  if (list.length === 0) { store.set({ range: { from: null, to: null } }); return; }
  store.set({ range: { from: Math.min(...list.map((e) => e.start)), to: Math.max(...list.map((e) => e.end)) } });
}
export const clearMarks = (): void => store.set({ range: { from: null, to: null } });

/** Jumps to the next place where something begins or ends. */
export function jump(direction: 1 | -1): void {
  const t = cursor.value;
  const slack = frame(doc()) / 2;
  const points = new Set<number>([0, lastEnd(doc())]);
  for (const e of entries(doc())) if (e.list === 'clips' || (doc().clips.length === 0 && e.list !== 'cues')) { points.add(e.start); points.add(e.end); }
  for (const m of doc().markers ?? []) points.add(m.t);
  const sorted = [...points].sort((a, b) => a - b);
  const next = direction > 0 ? sorted.find((x) => x > t + slack) : sorted.findLast((x) => x < t - slack);
  if (next !== undefined) jumpTo(next);
}
export const goTo = (time: number): void => jumpTo(time);

// ---- captions ------------------------------------------------------------------------------------------------

export const CAPTION_STYLE: CaptionStyle = { x: 0.5, y: 0.86, size: 0.055, color: '#ffffff', font: 'Inter', weight: 700, boxWidth: 0.8, stroke: { color: '#000000', width: 0.06 }, shadow: { color: '#000000', x: 0, y: 0.04, blur: 0.12, opacity: 0.5 } };
/** How the first captions of a project look, fitted to its format. */
export const startStyle = (p: Project = doc()): CaptionStyle => ({ ...structuredClone(CAPTION_STYLE), size: CAPTION_STYLE.size * designScale(p), y: captionHeight(p) });

export function addCue(at = playhead(), text = 'New caption'): void {
  const id = newId('q');
  edit('Add caption', (p) => {
    const captions = p.captions ?? { cues: [], style: startStyle(p) };
    const start = onGrid(p, at);
    const next = captions.cues.filter((c) => c.start > start).sort((a, b) => a.start - b.start)[0];
    const inside = captions.cues.find((c) => c.start <= start && c.end > start);
    const end = onGrid(p, Math.min(start + 2.5, next?.start ?? Infinity));
    const cues: Cue[] = inside ? captions.cues.map((c) => (c === inside ? { ...c, end: Math.max(start, c.start + frame(p)) } : c)) : captions.cues;
    return { ...p, captions: { ...captions, cues: [...cues, { id, start, end: Math.max(end, start + frame(p)), text }].sort((a, b) => a.start - b.start) } };
  });
  // Its text field takes the cursor, so the words can be typed at once.
  store.set({ selection: new Set([id]), cut: null, typing: id });
}

// ---- pictures and files -----------------------------------------------------------------------------------------

export async function saveFrame(): Promise<void> {
  const p = doc();
  const t = player.glance.value ?? player.time;
  const blob = await player.still(t, p.height, 'image/png');
  if (!blob) { toast('The picture could not be made.', 'bad'); return; }
  const url = URL.createObjectURL(blob);
  download(url, `${p.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Picture'} ${t.toFixed(2)}s.png`);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---- tracks -----------------------------------------------------------------------------------------------------

export const setTrack = (row: Row, label: string, patch: Partial<TrackState>): boolean =>
  edit(label, (p) => {
    const state = tidy({ ...p.tracks?.[row], ...patch });
    const tracks = { ...p.tracks };
    if (Object.keys(state).length > 0) tracks[row] = state;
    else delete tracks[row];
    return tidy({ ...p, tracks: Object.keys(tracks).length > 0 ? tracks : undefined });
  });

export function rename(id: string, name: string): void {
  edit('Rename', (p) => patchItem(p, id, { name: name.trim() || undefined }));
}

export const upperRows = (p: Project): Row[] => [...new Set(entries(p).filter((e) => isUpper(e.row)).map((e) => e.row))];
