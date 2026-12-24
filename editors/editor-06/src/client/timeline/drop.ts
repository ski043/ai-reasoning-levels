// Things that are dragged in: from the library and files from the desktop. While they are over the tracks, the project
// itself shows what a drop would give, or a box and a few words do.
import { importTo, type Place } from '../edit/actions';
import { IMAGE_LENGTH, addLayer, addMedia, addTitle, clipAt, findItem, insertionTime, isEmptyProject, isTrackLocked, itemsOn, type Edit, type Placed } from '../edit/ops';
import { applyDrop, currentDrag, describeDrag, readDrag, type DragInfo, type DropTarget, type LibraryDrag } from '../library/drag';
import { LAYERS } from '../library/catalogue/layers';
import { findTemplate, hasClips, insertTemplate } from '../library/catalogue/templates';
import { messageOf } from '../state/api';
import { begin, cancel, editCtx, getMedia, getProject, moment, notify, update, useEditor } from '../state/store';
import { filesFromDrop } from '../state/uploads';
import { isMac } from '../ui';
import type { MediaItem, Overlay, Project } from '@shared/types';
import { cutsOf, longestAt } from './cuts';
import { takeKeyboard } from './elements';
import { nameOf } from './facts';
import { fitInto, NEAR } from './fit';
import { steadyIds } from './ids';
import { currentLayout, keepRows, layoutOf, rowAt, rowName, type Layout, type RowBox } from './layout';
import { clearMarks, showBubble, showLanding, showSnap, type BubbleText, type Landing } from './marks';
import { addPending } from './Pending';
import { pointOf, scrollAtEdges, type Point } from './session';
import { makeSnapper, type Snapper } from './snapping';
import { ALT, clock, span } from './text';
import { view } from './view';

/** `drag` null: files from outside, of which only the kind is known. */
interface Over { drag: LibraryDrag | null; info: DragInfo; count: number; p0: Project; layout: Layout; names: ReturnType<typeof steadyIds>; snapper: Snapper; at: Point; frame: number; stopScroll(): void; key: string }
/** What a drop at this place does. */
interface Plan { target: DropTarget | null; place: Place; words: BubbleText; preview?: (p: Project, ctx: Parameters<typeof addMedia>[1]) => Edit; box?: Landing }

/** Said when there is no room on the track under the pointer. */
const ELSEWHERE = ', on a free track';

let over: Over | null = null;
let plan: Plan | null = null;

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

function enter(e: DragEvent, drag: LibraryDrag | null): Over | null {
  const p0 = getProject(), info = drag ? describeDrag(drag) : filesInfo(e);
  if (!p0 || !info) return null;
  view.measure();
  const o: Over = { drag, info, count: drag?.type === 'media' ? drag.ids.length : 1, p0, layout: layoutOf(p0), names: steadyIds(), snapper: makeSnapper(p0), at: pointOf(e), frame: 0, stopScroll: () => {}, key: '' };
  view.hold();
  // A template finds its tracks by itself and may need several new ones, so for it the rows make room.
  if (drag?.type !== 'template') keepRows(true);
  o.stopScroll = scrollAtEdges(() => ({ x: o.at.x, y: o.at.y }), true, () => { o.at = { ...o.at, t: view.timeAt(o.at.x), row: view.yAt(o.at.y) }; soon(o); });
  return o;
}
const STILL = /^image\/(?!gif|webp|apng)/;
/** Before the drop the browser only tells how many files there are and roughly what kind. */
function filesInfo(e: DragEvent): DragInfo {
  const files = [...(e.dataTransfer?.items ?? [])].filter((i) => i.kind === 'file'), all = (kind: RegExp) => files.length > 0 && files.every((i) => kind.test(i.type));
  // How long a video or a sound is only turns out when it has arrived.
  const length = all(STILL) ? files.length * (editCtx().imageLength ?? IMAGE_LENGTH) : 0;
  return { label: files.length === 1 ? (length ? 'the picture' : 'the file') : files.length ? `${files.length} files` : 'files', lane: all(/^audio\//) ? 'sound' : 'clip', length };
}

/** While Command is held, macOS refuses a drop that copies and only lets one through that moves. */
const effectFor = (e: DragEvent): 'copy' | 'move' => (isMac && e.metaKey && /move|all/i.test(e.dataTransfer!.effectAllowed) ? 'move' : 'copy');

export function onDragOver(e: DragEvent): void {
  const drag = currentDrag(e);
  if ((!drag && !hasFiles(e)) || !getProject()) return;
  // Also tells the rest of the editor that this drop has a place of its own.
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = drag ? effectFor(e) : 'copy';
  over ??= enter(e, drag);
  if (!over) return;
  over.at = pointOf(e);
  soon(over);
}
function soon(o: Over): void {
  o.frame ||= requestAnimationFrame(() => { o.frame = 0; if (over === o) show(o); });
}

function show(o: Over): void {
  // The pointer rests most of the time, but the browser reports it again and again.
  const key = [o.at.t.toFixed(4), Math.round(o.at.row), o.at.mod, o.at.alt, o.at.shift].join();
  if (key === o.key) return;
  o.key = key;
  showSnap(null);
  plan = planFor(o);
  if (plan.preview) {
    if (!useEditor.getState().gesture) begin(`Add ${o.info.label}`);
    const { preview } = plan;
    update((p, ctx) => o.names(preview(p, ctx), p));
    const { track } = plan.target ?? {}, { primary } = useEditor.getState().selection, x = primary ? findItem(getProject()!, primary) : undefined;
    if (track && x && x.track !== track) plan.words = { ...plan.words, more: plan.words.more + ELSEWHERE };
  } else if (useEditor.getState().gesture) cancel();
  showLanding(plan.box ?? null);
  showBubble(o.at, plan.words);
}

export function onDragLeave(e: DragEvent): void {
  // Moving on to a child also "leaves".
  if (e.relatedTarget instanceof Node && view.element?.contains(e.relatedTarget)) return;
  leave();
}
/** Takes everything back that was only shown. */
export function leave(): void {
  if (!over) return;
  cancelAnimationFrame(over.frame);
  over.stopScroll();
  over = plan = null;
  clearMarks();
  if (useEditor.getState().gesture) cancel();
  keepRows(false);
  view.letGo();
}

export function onDrop(e: DragEvent): void {
  const drag = readDrag(e);
  if (!drag && !hasFiles(e)) return;
  e.preventDefault();
  over ??= enter(e, drag);
  if (!over) return;
  over.at = pointOf(e);
  over.key = '';
  show(over);
  const now = plan;
  leave();
  takeKeyboard();
  if (!now?.target) { if (now) notify({ kind: 'info', key: 'drop', text: `${now.words.main}.` }); return; }
  if (drag) { void applyDrop(drag, now.target).catch((x: unknown) => notify({ kind: 'error', text: messageOf(x) })); return; }
  const late = moment();
  void filesFromDrop(e.dataTransfer!).then((files) => {
    if (!files.length) { notify({ kind: 'info', key: 'drop', text: 'There is no video, sound or picture in there.' }); return; }
    const done = addPending({ time: now.place.time ?? 0, track: now.place.track ?? 'main', names: files.map((f) => f.name) });
    return importTo(files, now.place, late).finally(done);
  }).catch((x: unknown) => notify({ kind: 'error', text: messageOf(x) }));
}

// ---------------------------------------------------------------- where things go

const no = (main: string): Plan => ({ target: null, place: {}, words: { main, tone: 'no' } });
const boxOn = (row: Pick<RowBox, 'top' | 'height'>, start: number, end: number, o: Partial<Landing> = {}): Landing => ({ start, end, top: row.top, height: row.height, ...o });

function planFor(o: Over): Plan {
  if (o.drag?.type === 'template') return planTemplate(o, o.drag.id);
  const at = rowAt(o.layout, o.at.row);
  switch (o.info.lane) {
    case 'clip': return planPicture(o, at);
    case 'sound': return planSound(o, at);
    case 'upper': return planUpper(o, at);
    case 'cut': return planTransition(o);
    case 'style': return planStyle(o, at);
  }
}

type At = RowBox | 'above' | 'below';
const timeFor = (o: Over): number => Math.max(0, o.snapper.edges(Math.max(0, o.at.t), o.info.length ? [0, o.info.length] : [0], o.at.mod && !isSwitch(o)));
/** For clips Mod means overwriting, so there it does not turn snapping round. */
const isSwitch = (o: Over) => o.info.lane === 'clip';

/** On a track above or below the main one: moved a little aside when it would only just not fit. */
const roomFor = (o: Over, track: string | undefined, time: number): number => (track && track !== 'main' && o.info.length ? fitInto(o.p0, track, new Set(), time, o.info.length, NEAR / view.pps) : time);

const itemUnder = (o: Over, at: At): Placed | undefined => {
  if (typeof at === 'string') return undefined;
  const { t } = o.at;
  return itemsOn(o.p0, at.key).find((x) => x.start <= t && x.end > t);
};

type Way = 'Insert' | 'Overwrite' | 'Place' | 'On top' | 'Only the sound';
const WITH_FILES: Record<Way, (files: string) => string> = {
  Insert: (x) => `Insert ${x}`, Overwrite: (x) => `Overwrite with ${x}`, Place: (x) => `Place ${x}`, 'On top': (x) => `Put ${x} on top`, 'Only the sound': (x) => `Only the sound of ${x}`,
};
function planPicture(o: Over, at: At): Plan {
  const { drag, info, p0 } = o, media = drag?.type === 'media' ? drag : null, parts = media?.parts;
  const under = itemUnder(o, at), withSound = !media || media.ids.some((id) => getMedia(id)?.hasAudio);
  if (o.at.alt && media?.ids.length === 1 && under && (under.item as Overlay).mediaId) {
    const row = at as RowBox;
    return { target: { mode: 'replace', itemId: under.id }, place: {}, words: { main: `Replace ${nameOf(under.item)}` }, box: boxOn(row, under.start, under.end, { mode: 'onto' }) };
  }
  const soundOnly = at === 'below' || (typeof at === 'object' && at.lane === 'a');
  if (soundOnly && !withSound) return no('This has no sound. Drop it on the main track or above');
  const locked = typeof at === 'object' && isTrackLocked(p0, at.key);
  if (locked) return no(`${rowName(at as RowBox)} is locked`);
  // Into an empty project everything goes to the start.
  const empty = isEmptyProject(p0) && !soundOnly, onMain = empty || (typeof at === 'object' && at.lane === 'main');
  const track = onMain ? 'main' : at === 'above' ? `v${o.layout.nextUpper}` : at === 'below' ? `a${o.layout.nextSound}` : (at as RowBox).key;
  let time = empty ? 0 : timeFor(o), mode: NonNullable<Place['mode']> = 'connect', words: Way;
  if (onMain) {
    const { magnet } = useEditor.getState().ui;
    mode = o.at.mod || o.at.shift || !magnet ? 'overwrite' : 'insert';
    if (mode === 'insert') { showSnap(null); time = insertionTime(p0, Math.max(0, o.at.t)); }
    words = mode === 'insert' ? 'Insert' : clipAt(p0, time) || clipAt(p0, time + info.length / 2) ? 'Overwrite' : 'Place';
  } else { time = roomFor(o, track, time); words = soundOnly ? 'Only the sound' : 'On top'; }
  const place: Place = { time, track, mode, ...(parts ? { parts } : {}) };
  const more = info.length ? `${clock(time)}, ${span(info.length)} long` : clock(time);
  if (!media) {
    const x = info.length ? stillsPlace(o, place) : null, row = rowFor(x?.track ?? track);
    return {
      target: {}, place, words: { main: WITH_FILES[words](info.label), more: x && x.track !== track ? more + ELSEWHERE : more },
      box: x ? boxOn(row, x.start, x.end, { mode: mode === 'insert' ? 'insert' : 'place' }) : boxOn(row, time, time + 40 / view.pps, { mode: 'insert' }),
    };
  }
  return { target: { time, track, mode }, place, words: { main: words, more }, preview: (p, ctx) => addMedia(p, ctx, { ...place, mediaIds: media.ids }) };
}

/** Where pictures from outside will lie: asks the edit itself, because without room there they go to another track. */
function stillsPlace(o: Over, place: Place): Placed {
  const still = { id: 'still', type: 'image' } as MediaItem;
  const { project, select } = addMedia(o.p0, { ...editCtx(), imageLength: o.info.length, media: () => still }, { ...place, mediaIds: [still.id] });
  return findItem(project, select[0])!;
}

/** The row of a track, or the free place where it will be. */
function rowFor(track: string): Pick<RowBox, 'top' | 'height'> {
  const l = currentLayout()!, row = l.rows.find((r) => r.key === track);
  if (row) return row;
  const last = l.rows.at(-1)!, below = last.top + last.height + 2, { top } = l.rows[0], high = (room: number) => Math.min(30, room - 2);
  return track[0] === 'a' ? { top: below, height: high(l.height - below) } : { top: top - 2 - high(top), height: high(top) };
}

function planSound(o: Over, at: At): Plan {
  const { drag, info } = o;
  // A sound dropped among the pictures goes to the first sound track.
  const own = at === 'below' ? `a${o.layout.nextSound}` : typeof at === 'object' && at.lane === 'a' ? at.key : 'a1';
  if (typeof at === 'object' && at.lane === 'a' && isTrackLocked(o.p0, at.key)) return no(`${rowName(at)} is locked`);
  const time = roomFor(o, own, timeFor(o)), place: Place = { time, track: own }, words = { main: 'Sound', more: info.length ? `${clock(time)}, ${span(info.length)} long` : clock(time) };
  if (drag?.type === 'media') return { target: place, place, words, preview: (p, ctx) => addMedia(p, ctx, { ...place, mediaIds: drag.ids, parts: drag.parts }) };
  return { target: place, place, words, box: boxOn(rowFor(own), time, time + (info.length || 40 / view.pps), { label: info.label }) };
}

function planUpper(o: Over, at: At): Plan {
  const { drag, info } = o, under = itemUnder(o, at);
  if (drag?.type === 'title' && under?.kind === 'title' && !drag.preset.startsWith('emoji:') && !o.at.alt) {
    return { target: { itemId: under.id }, place: {}, words: { main: `Give “${nameOf(under.item)}” this style`, more: `${ALT}: add a new one` }, box: boxOn(at as RowBox, under.start, under.end, { mode: 'onto' }) };
  }
  const track = at === 'above' ? `v${o.layout.nextUpper}` : typeof at === 'object' && at.lane === 'v' ? at.key : undefined, time = roomFor(o, track, timeFor(o));
  if (track && isTrackLocked(o.p0, track)) return no(`${rowName(at as RowBox)} is locked`);
  const words = { main: info.label, more: `${clock(time)}, ${span(info.length)} long` };
  const preview: Plan['preview'] = (p, ctx) => {
    if (drag?.type === 'title') return addTitle(p, ctx, { time, track, props: { text: info.label } });
    const kind = drag?.type === 'shape' ? 'shape' : LAYERS.find((l) => drag?.type === 'layer' && l.id === drag.id)?.kind ?? 'adjust';
    return addLayer(p, ctx, { kind, time, track });
  };
  return { target: { time, track }, place: {}, words, preview };
}

/** Everything in a template keeps its place in relation to the rest, so only the moment counts, not the track. */
function planTemplate(o: Over, id: string): Plan {
  const t = findTemplate(id);
  if (!t) return no('This template is not there any more');
  const inserts = hasClips(t) && useEditor.getState().ui.magnet, time = inserts ? insertionTime(o.p0, Math.max(0, o.at.t)) : timeFor(o);
  if (inserts) showSnap(null);
  return { target: { time }, place: {}, words: { main: inserts ? `Insert ${o.info.label}` : o.info.label, more: `${clock(time)}, ${span(o.info.length)} long` }, preview: (p, ctx) => insertTemplate(p, ctx, t, time) };
}

/** Pixels around a cut within which a transition finds it. */
const CATCH = 90;
function planTransition(o: Over): Plan {
  const cuts = cutsOf(o.p0).filter((c) => c.from), { main } = currentLayout()!;
  if (!cuts.length) return no('A transition goes between two clips');
  if (main.meta.locked) return no('The main track is locked');
  const cut = cuts.reduce((a, b) => (Math.abs(b.at - o.at.t) < Math.abs(a.at - o.at.t) ? b : a));
  if (Math.abs(cut.at - o.at.t) * view.pps > CATCH) return no('Drop it on a cut between two clips');
  const length = Math.min(o.info.length, longestAt(cut));
  return { target: { transitionOf: cut.id }, place: {}, words: { main: cut.transition ? `Change to ${o.info.label}` : o.info.label, more: `${length.toFixed(1)} s` }, box: boxOn(main, cut.at - Math.max(length, 16 / view.pps) / 2, cut.at + Math.max(length, 16 / view.pps) / 2, { mode: 'onto' }) };
}

function planStyle(o: Over, at: At): Plan {
  const under = itemUnder(o, at), row = at as RowBox;
  if (under && !isTrackLocked(o.p0, under.track) && (under.kind === 'clip' || (under.kind === 'overlay' && (under.item as Overlay).kind !== 'blur'))) {
    return { target: { itemId: under.id }, place: {}, words: { main: o.info.label, more: `on ${nameOf(under.item)}` }, box: boxOn(row, under.start, under.end, { mode: 'onto' }) };
  }
  // On an empty place above the clips an adjustment layer carries it, for everything below.
  const free = !(o.drag?.type === 'look' && o.drag.id === 'none') && (at === 'above' || (typeof at === 'object' && at.lane === 'v' && !under));
  if (!free) return no(under ? 'This works on videos and pictures only' : 'Drop it on a clip');
  const track = at === 'above' ? `v${o.layout.nextUpper}` : row.key, time = roomFor(o, track, timeFor(o));
  return { target: { time, track }, place: {}, words: { main: `${o.info.label} for everything below`, more: clock(time) }, preview: (p, ctx) => addLayer(p, ctx, { kind: 'adjust', time, track, props: { name: o.info.label } }) };
}
