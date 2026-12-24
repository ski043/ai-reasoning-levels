import type { Adjustment, EffectInstance, Project, Thing, Zoom } from '../../../shared/model/types.ts';
import { exactFps } from '../../../shared/timeline/time.ts';
import type { PlacedClip } from '../../../shared/timeline/compile.ts';
import { gridFps, shotAt } from '../../../shared/render/plan.ts';
import { finderOf } from '../engine/finder.ts';
import { closeSource, cursor, player, seek } from '../engine/index.ts';
import { designScale } from '../edit/format.ts';
import { entryOf, frame, isLocked, isMediaList, mapItems, tidy, type Entry, type Item } from '../edit/model.ts';
import { amended, pathOf, ratioOf, sizeOf, type Film, type Mark } from '../edit/things.ts';
import * as ties from '../edit/ties.ts';
import { followThing } from '../lib/api.ts';
import { newId } from '../lib/id.ts';
import { clamp } from '../lib/util.ts';
import { Store } from '../lib/store.ts';
import { hits } from '../viewer/place.ts';
import { addTitle, showTab } from './actions.ts';
import { doc, edit, mediaOf, select, store, toast, type Marking } from './editor.ts';
import { selectedEntries } from './live.ts';

/**
 * Following things in the picture. Somebody marks a face, a car or a sign; the
 * server finds it in all other pictures of the shot; and titles, areas or the
 * part of the picture that is shown go along with it.
 */

export interface Job { id: string; name: string; /** 0..1, or null while it waits for others. */ part: number | null }
export const jobs = new Store<{ list: readonly Job[] }>({ list: [] });
const stops = new Map<string, AbortController>();
export const stopFollowing = (id: string): void => stops.get(id)?.abort();

// ---- marking --------------------------------------------------------------------------------

const visibleAt = (clip: PlacedClip, time: number): boolean => clip.start <= time + 1e-4 && clip.end > time + 1e-4;
/** The item that something is marked for, if there is one. */
const itemOf = (p: Project, m: Marking): Entry | undefined => entryOf(p, (m.kind === 'follow' ? m.items[0] : m.kind === 'again' || m.kind === 'zoom' ? null : m.item) ?? '');

/** Lets somebody mark something in the picture. */
export function startMarking(marking: Marking): void {
  closeSource();
  player.pause();
  const p = doc();
  const item = itemOf(p, marking);
  if (item && isLocked(p, item.row)) { toast('This track is locked.'); return; }
  let time = cursor.value;
  // It has to be seen what the item goes along with.
  if (item && (time < item.start - 1e-4 || time >= item.end - 1e-4)) seek(time = time < item.start ? item.start + 1e-4 : item.end - frame(p) / 2);
  const finder = finderOf(p);
  const file = marking.kind === 'again' ? ties.thingIn(p, marking.thing)?.mediaId : undefined;
  const seen = [...p.clips, ...(p.overlays ?? [])].map((c) => finder.clip(c.id)).filter((c) => c && visibleAt(c, time) && (file ? c.media.id === file : marking.kind !== 'follow' || !marking.items.includes(c.item.id)));
  const drawn = marking.kind === 'zoom' && [...p.titles, ...(p.shapes ?? [])].some((x) => x.start <= time + 1e-4 && x.end > time + 1e-4);
  if (seen.length === 0 && !drawn) { toast(file ? 'Move the playhead to where it can be seen.' : 'Move the playhead onto a video or picture first.'); return; }
  store.set({ marking, handles: 'box', typing: null, picking: null });
}
export const stopMarking = (): void => store.set({ marking: null });

/** The clip that lies on top at a place of the picture, if something can be marked in it. */
function clipAt(p: Project, m: Marking, x: number, y: number): PlacedClip | undefined {
  const finder = finderOf(p);
  const { boxes } = player.shown.value;
  // Something can only go along with what lies below it.
  const level = m.kind === 'follow' ? Math.min(...m.items.map((id) => finder.levelOf(id))) : Infinity;
  const file = m.kind === 'again' ? ties.thingIn(p, m.thing)?.mediaId : undefined;
  const item = itemOf(p, m);
  const only = m.kind !== 'follow' && item && isMediaList(item.list) ? item.id : null;
  const view = { left: 0, top: 0, width: p.width, height: p.height };
  for (const b of boxes.filter((x) => finder.levelOf(x.id) < level).reverse()) {
    if ((b.kind !== 'clip' && b.kind !== 'overlay') || (only && b.id !== only) || !hits(b, x * p.width, y * p.height, view)) continue;
    const clip = finder.clip(b.id);
    if (clip && (!file || clip.media.id === file)) return clip;
  }
  return undefined;
}

/** Something was marked: the middle and size of a box, in parts of the finished picture. */
export function marked(box: { x: number; y: number; w: number; h: number }): void {
  const { marking, doc: p } = store.get();
  if (!marking) return;
  const time = player.shown.value.frame / exactFps(p.fps);
  const clip = clipAt(p, marking, box.x, box.y);
  if (!clip) {
    toast(marking.kind === 'follow' ? 'There is no video below this place.' : 'This place is not in the clip.');
    return;
  }
  store.set({ marking: null });
  void follow(marking, p, clip, time, ties.markIn(finderOf(p), clip, time, box));
}

/** Things that can be used for this right away, because they are known here already. */
export function knownFor(m: Marking, p: Project, time: number): ReturnType<typeof ties.seenAt> {
  if (m.kind === 'again' || m.kind === 'add') return [];
  if (m.kind === 'zoom') return ties.seenAt(p, finderOf(p), time);
  const file = m.kind === 'follow' ? undefined : (itemOf(p, m)?.item as { mediaId?: string } | undefined)?.mediaId;
  return ties.seenAt(p, finderOf(p), time).filter(({ thing, clip }) => (m.kind === 'follow' ? !m.items.includes(clip.item.id) : !file || thing.mediaId === file));
}

/** Something that was followed before is used once more. */
export function chosen(marking: Marking, thing: Thing): void {
  store.set({ marking: null });
  const time = cursor.value;
  const m: Marking = marking.kind === 'title' ? { kind: 'follow', items: [titleAt(doc(), thing, time)] } : marking;
  apply(m, doc(), thing, time, targetsOf(m, doc(), undefined, thing.mediaId));
}

// ---- following --------------------------------------------------------------------------------------

/** The clips that are changed: the one that was marked, and all selected ones of the same shot. */
function targetsOf(m: Marking, p: Project, at: { clip: PlacedClip; picture: number } | undefined, mediaId: string): string[] {
  if (m.kind !== 'hide' && m.kind !== 'hold' && m.kind !== 'add') return [];
  const finder = finderOf(p);
  const { selection } = store.get();
  const free = (c: PlacedClip): boolean => { const e = entryOf(p, c.item.id); return !!e && !isLocked(p, e.row); };
  const shot = at ? ties.sameShot(finder, at.clip, at.picture) : finder.clipsOf(mediaId);
  const time = cursor.value;
  return shot.filter((c) => free(c) && (c === at?.clip || c.item.id === m.item || selection.has(c.item.id) || (!at && !m.item && selection.size === 0 && visibleAt(c, time)))).map((c) => c.item.id);
}

/** A new title above a thing. Its text can be typed at once. */
function titleAt(p: Project, thing: Thing, time: number): string {
  const seen = finderOf(ties.withThing(p, thing)).seat(thing.id, time);
  const id = addTitle({ size: 0.07 }, seen ? { x: clamp(seen.x, 0.05, 0.95), y: clamp(seen.y - seen.size * 0.55 - 0.06 * designScale(p), 0.06, 0.94) } : undefined, time);
  store.set({ typing: id });
  return id;
}

const LABELS: Record<Marking['kind'], string> = { follow: 'Follow', area: 'Follow', hide: 'Hide', hold: 'Keep in its place', title: 'Follow', add: 'Follow', zoom: 'Zoom in', again: 'Mark again' };

/** Uses a thing for what it was marked for. */
function apply(m: Marking, then: Project, thing: Thing, time: number, clips: readonly string[], picture?: number): void {
  const with1 = (p: Project) => ties.withThing(p, thing);
  let made = '';
  if (m.kind === 'follow') {
    // Its place was chosen in the picture that was seen while marking. What was changed since then stays.
    const before = with1(then);
    const tied = m.items.reduce((q, id) => ties.tieItem(q, finderOf(before), id, thing.id, time), before);
    edit(LABELS.follow, (p) => mapItems(with1(p), new Set(m.items), (e) => {
      const { follow, x, y, scale, rotation, keys, region, zoom } = (entryOf(tied, e.id)?.item ?? {}) as Record<string, unknown>;
      const loosened = !!(entryOf(then, e.id)?.item as { follow?: unknown } | undefined)?.follow;
      const own = (e.item as Adjustment).zoom;
      if (follow && zoom && own) return tidy({ ...ties.withoutKeys(e.item, ['zoom:x', 'zoom:y']), follow, ...(loosened ? { zoom, keys } : { zoom: { ...own, x: (zoom as Zoom).x, y: (zoom as Zoom).y } }) } as Item);
      return follow ? tidy({ ...e.item, follow, ...(loosened ? { x, y, scale, rotation, keys } : {}), ...(e.list === 'adjustments' ? { region } : {}) } as Item) : e.item;
    }));
  } else if (m.kind === 'area') {
    const { effect } = m;
    const before = with1(then);
    const next = (entryOf(ties.tieArea(before, finderOf(before), m.item, effect, thing.id, time), m.item)?.item as { effects?: EffectInstance[] } | undefined)?.effects?.find((f) => f.id === effect);
    if (next) edit(LABELS.area, (p) => mapItems(with1(p), new Set([m.item]), (e) => ({ ...e.item, effects: (e.item as { effects?: EffectInstance[] }).effects?.map((f) => (f.id === effect ? { ...f, area: next.area, follow: next.follow } : f)) }) as Item));
  } else if (m.kind === 'hide') {
    edit(LABELS.hide, (p) => {
      const next = with1(p);
      const finder = finderOf(next);
      return clips.reduce((q, id) => {
        const clip = finder.clip(id);
        return clip ? ties.hide(q, finder, id, thing, picture ?? shotAt(clip, time).frame, made = newId('f')) : q;
      }, next);
    });
    if (made) { if (!clips.some((id) => store.get().selection.has(id))) select(clips); showTab('colour'); }
  } else if (m.kind === 'hold') {
    edit(LABELS.hold, (p) => clips.reduce((q, id) => { const e = entryOf(q, id); const media = e && mediaOf((e.item as { mediaId: string }).mediaId); return media ? ties.hold(q, id, thing.id, media) : q; }, with1(p)));
    if (!clips.some((id) => store.get().selection.has(id))) select(clips);
    showTab('picture', '[data-section="hold"]');
  } else {
    edit(LABELS[m.kind], with1);
    if (m.kind === 'add') { if (!clips.some((id) => store.get().selection.has(id))) select(clips); showTab('picture', '[data-section="objects"]'); }
  }
}

let line: Promise<unknown> = Promise.resolve();

/** Does the same in further clips, with a thing that is known already. */
interface More { thing: Thing; clips: string[] }

async function follow(marking: Marking, then: Project, clip: PlacedClip, time: number, mark: Mark, more?: More): Promise<void> {
  const { media } = clip;
  const film: Film = { width: media.width ?? 16, height: media.height ?? 9, frames: media.details?.frames ?? 1, fps: gridFps(media) };
  const old = marking.kind === 'again' ? ties.thingIn(then, marking.thing) : undefined;
  const count = ties.thingsOf(then, media.id).length + jobs.get().list.length;
  const one = [mark.frame, mark.x, mark.y, sizeOf(mark, film), 0];
  let thing: Thing = more?.thing ?? old ?? { id: newId('o'), mediaId: media.id, name: `Object ${count + 1}`, path: one, marks: [mark.frame], ratio: ratioOf(mark, film) };
  let m = marking;
  if (m.kind === 'title') {
    // The text can be typed while the server looks for the thing.
    m = { kind: 'follow', items: [titleAt(then, thing, time)] };
    then = doc();
  }
  const clips = more?.clips ?? targetsOf(m, then, { clip, picture: mark.frame }, media.id);
  if (media.type === 'image') { apply(m, then, old ? { ...old, path: one, marks: [0], ratio: ratioOf(mark, film) } : thing, time, clips, 0); return; }

  // Which pictures it has to be found in: those of everything that will be tied to it.
  const wanted = ((): ties.Span => {
    const draft = ties.withThing(then, thing);
    const finder = finderOf(draft);
    const spans = clips.map((id) => ties.picturesOf(finder.clip(id)!));
    const tied = m.kind === 'follow' ? m.items.reduce((q, id) => ties.tieItem(q, finder, id, thing.id, time), draft) : m.kind === 'area' ? ties.tieArea(draft, finder, m.item, m.effect, thing.id, time) : draft;
    spans.push(...ties.neededFor(tied, finderOf(tied), thing));
    if (spans.length === 0) spans.push(ties.picturesOf(clip));
    if (!old) return ties.shotAround(spans, mark.frame, film.fps);
    // Pictures that were marked before are right already.
    const [lo, hi] = ties.shotAround([...spans, ties.spanOf(old)], mark.frame, film.fps);
    const marks = (old.marks ?? []).filter((f) => Math.abs(f - mark.frame) > 1);
    return [Math.max(lo, ...marks.filter((f) => f < mark.frame)), Math.min(hi, ...marks.filter((f) => f > mark.frame))];
  })();
  const [ahead, behind] = [Math.max(1, wanted[1] - mark.frame + 1), Math.max(1, mark.frame - wanted[0] + 1)];

  const id = newId('w');
  const stop = new AbortController();
  stops.set(id, stop);
  const show = (part: number | null) => jobs.set((s) => ({ list: s.list.some((j) => j.id === id) ? s.list.map((j) => (j.id === id ? { ...j, part } : j)) : [...s.list, { id, name: ties.nameOf(thing), part }] }));
  show(null);
  const turn = line;
  let over = (): void => undefined;
  line = new Promise<void>((resolve) => { over = resolve; });
  try {
    await Promise.race([turn, new Promise((_, no) => stop.signal.addEventListener('abort', () => no(new Error('stopped')), { once: true }))]);
    show(0);
    const got = [0, 0];
    const progress = (side: 0 | 1) => (bytes: number) => { got[side] = bytes / 20; show(Math.min(1, (got[0] + got[1]) / (ahead + behind))); };
    const [after, before] = await Promise.all([
      followThing(media.id, mark, ahead, false, stop.signal, progress(0)),
      behind > 1 ? followThing(media.id, mark, behind, true, stop.signal, progress(1)) : new Float32Array(0),
    ]);
    const path = pathOf(mark, film, before, after);
    const now = doc();
    if (![...now.clips, ...(now.overlays ?? [])].some((c) => c.mediaId === media.id)) return;
    thing = old ? { ...amended(ties.thingIn(now, old.id) ?? old, mark.frame, path, film), ratio: ratioOf(mark, film) } : { ...thing, path };
    apply(m, then, thing, time, clips.filter((c) => entryOf(now, c)), mark.frame);
    if (!tell(thing, film)) offer(m, thing, clips, (rest) => void follow(m, doc(), clip, time, mark, { thing, clips: rest }));
  } catch (error) {
    stop.abort();
    if ((error as Error).message !== 'stopped' && (error as Error).name !== 'AbortError') toast((error as Error).message, 'bad', { label: 'Try again', run: () => void follow(m, then, clip, time, mark, more) });
  } finally {
    void turn.then(over);
    stops.delete(id);
    jobs.set((s) => ({ list: s.list.filter((j) => j.id !== id) }));
  }
}

const clock = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** After the pauses were cut out, one shot is made of many clips. Nobody wants to hide the same face in each of them. */
function offer(m: Marking, thing: Thing, done: readonly string[], again: (clips: string[]) => void): void {
  if (m.kind !== 'hide' && m.kind !== 'hold') return;
  const p = doc();
  const finder = finderOf(p);
  const first = finder.clip(done[0]);
  if (!first) return;
  const rest = ties.sameShot(finder, first, shotAt(first, first.start).frame).filter((c) => !done.includes(c.item.id) && !ties.refersTo(c.item, thing.id) && !isLocked(p, entryOf(p, c.item.id)!.row)).map((c) => c.item.id);
  if (rest.length === 0) return;
  const parts = rest.length === 1 ? 'the other part' : `the ${rest.length} other parts`;
  toast(`“${ties.nameOf(thing)}” is ${m.kind === 'hide' ? 'hidden' : 'kept in its place'} in ${done.length === 1 ? 'this clip' : `${done.length} clips`}.`, 'info', { label: `Also in ${parts} of the shot`, run: () => again(rest) }, 12);
}

/** Says where it was lost, if something needs it there. */
function tell(thing: Thing, film: Film): boolean {
  const p = doc();
  const finder = finderOf(p);
  const spans = ties.neededFor(p, finder, thing);
  if (spans.length === 0) return false;
  const seen = [...p.titles, ...(p.shapes ?? []), ...(p.adjustments ?? [])].filter((x) => ties.refersTo(x, thing.id));
  // Titles only need it while they are shown.
  const clips = finder.clipsOf(thing.mediaId).filter((c) => ties.refersTo(c.item, thing.id) || seen.some((x) => x.end > c.start && x.start < c.end));
  const shown = clips.map((c) => (ties.refersTo(c.item, thing.id) ? ties.picturesOf(c, undefined, undefined, 0) : ties.picturesOf(c, Math.max(c.start, Math.min(...seen.map((x) => x.start))), Math.min(c.end, Math.max(...seen.map((x) => x.end))), 0)));
  const [first, last] = ties.spanOf(thing);
  const slack = film.fps * 0.25;
  const out = (at: number): boolean => { const [x, y, size] = thing.path.slice(at + 1, at + 4); const r = Math.sqrt(thing.ratio ?? 1); return x < (size * r * film.height) / film.width / 2 - 0.01 || x > 1.01 - (size * r * film.height) / film.width / 2 || y < size / r / 2 - 0.01 || y > 1.01 - size / r / 2; };
  const end = shown.some(([, b]) => b > last + slack) && !out(thing.path.length - 5);
  const start = shown.some(([a]) => a < first - slack) && !out(0);
  if (!end && !start) return false;
  const at = ties.timeOf(finder, thing.mediaId, end ? last : first, cursor.value);
  if (at === null) return false;
  toast(end ? `“${ties.nameOf(thing)}” was lost at ${clock(at)}.` : `“${ties.nameOf(thing)}” is only found from ${clock(at)} on.`, 'info', { label: 'Go there', run: () => seek(at + 1e-4) });
  return true;
}

// ---- afterwards ----------------------------------------------------------------------------------------

const all = (ids: readonly string[], change: (p: Project, id: string) => Project) => (p: Project): Project => ids.reduce(change, p);
export const release = (ids: readonly string[]): boolean => edit('Stop following', (p) => all(ids, (q, id) => ties.freeItem(q, finderOf(p), id, cursor.value))(p));
/** They grow or turn with what they follow, or stop doing that. Nothing jumps at this moment. */
export const goAlong = (ids: readonly string[], ways: ties.Ways): boolean => edit('Change following', (p) => all(ids, (q, id) => {
  const thing = (entryOf(q, id)?.item as { follow?: { thing: string } } | undefined)?.follow?.thing;
  return thing ? ties.tieItem(q, finderOf(p), id, thing, cursor.value, ways) : q;
})(p));
export const areaAlong = (id: string, effect: string, thing: string, ways: ties.Ways): boolean => edit('Change following', (p) => ties.tieArea(p, finderOf(p), id, effect, thing, cursor.value, ways));
export const releaseArea = (id: string, effect: string): boolean => edit('Stop following', (p) => ties.freeArea(p, finderOf(p), id, effect, cursor.value));
export const releaseHold = (ids: readonly string[]): boolean => edit('Stop moving the picture', (p) => all(ids, (q, id) => ties.unhold(q, finderOf(p), id, cursor.value))(p));
export function forget(thing: Thing): void {
  edit('Remove object', (p) => ties.removeThing(p, finderOf(p), thing.id, cursor.value));
}
export const nameThing = (id: string, name: string): boolean => edit('Rename', (p) => ({ ...p, things: p.things?.map((t) => (t.id === id ? { ...t, name: name.trim() || 'Object' } : t)) }));

// ---- commands -------------------------------------------------------------------------------------------

const FOLLOWERS: ReadonlySet<string> = new Set(['titles', 'shapes', 'overlays', 'adjustments']);
const PICTURES: ReadonlySet<string> = new Set(['clips', 'overlays']);

/** What is selected goes along with something. Without a selection, a new title does. */
export function followSelected(): void {
  const items = selectedEntries().filter((e) => FOLLOWERS.has(e.list));
  if (items.length > 0) startMarking({ kind: 'follow', items: items.map((e) => e.id) });
  else startMarking({ kind: 'title', item: null });
}
/** Hides something in the selected clip or keeps it in its place there. Without one, that is the clip it is marked in. */
export function markInClip(kind: 'hide' | 'hold' | 'add'): void {
  const clips = selectedEntries().filter((e) => PICTURES.has(e.list));
  const here = clips.find((e) => e.start <= cursor.value + 1e-4 && e.end > cursor.value + 1e-4);
  startMarking({ kind, item: (here ?? clips[0])?.id ?? null });
}
