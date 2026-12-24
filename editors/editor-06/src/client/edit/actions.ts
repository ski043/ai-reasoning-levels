// What the buttons, menus and keys do: operations applied to the selection and the playhead. Each is one undo step.
import { frameToTime, projectDuration, projectFrames, sourceTimeAt, timeToFrame } from '@shared/timing';
import { sourceAt } from '@shared/speed';
import type { Clip, MediaItem, Project, Title } from '@shared/types';
import { checkProject } from '@shared/validate';
import { player } from '../engine/player';
import { api, messageOf } from '../state/api';
import { quiet } from '../state/elsewhere';
import {
  addMediaItem, cancel, commit, getMedia, getPrimaryItem, getProject, getSelectedItems, mediaLookup, moment, notify, select, selectMarker, selectTransition, setRange, useEditor, type Change, type CommitOptions, type Moment,
} from '../state/store';
import { importFiles, isSubtitleFile } from '../state/uploads';
import * as ops from './ops';
import type { AddMedia, AttributeId, Clipboard, Placed } from './ops';
import { addPending } from './pending';
import { readSubtitles } from './srt';
import { defaultTitleProps } from './title-default';

export { extendEdgeHere, nudgeSelection, stepEdge } from './edge-actions';

const state = useEditor.getState;

// ---------------------------------------------------------------- playhead

/** Seconds under the playhead. */
export const playhead = (): number => { const p = getProject(); return p ? frameToTime(player.state.frame, p.fps) : 0; };
export const seekTo = (time: number): void => { const p = getProject(); if (p) player.seek(Math.max(0, timeToFrame(time, p.fps))); };
export const lastFrame = (p: Project): number => Math.max(0, projectFrames(p) - 1);

/** To the next (1) or previous (-1) cut, marker or keyframe of the selected items. */
export function jump(to: 'edit' | 'marker' | 'keyframe', dir: 1 | -1): void {
  const p = getProject();
  if (!p) return;
  const now = playhead();
  if (to === 'edit') { seekTo(ops.editPoint(p, now, dir)); return; }
  const times = to === 'marker'
    ? (p.markers ?? []).map((m) => m.t).filter((t) => (timeToFrame(t, p.fps) - player.state.frame) * dir > 0)
    : getSelectedItems().map((x) => ops.keyframeNear(x.item, now, dir)).filter((t) => t !== null);
  if (times.length) seekTo(dir > 0 ? Math.min(...times) : Math.max(...times));
}

// ---------------------------------------------------------------- cutting

const isInside = (p: Project, x: Placed, frame: number) => timeToFrame(x.start, p.fps) < frame && timeToFrame(x.end, p.fps) > frame && !ops.isTrackLocked(p, x.track);
/** Items the playhead cuts through, not just touches. */
export function underPlayhead(): Placed[] {
  const p = getProject(), { frame } = player.state;
  return p ? ops.itemsAt(p, frameToTime(frame, p.fps)).filter((x) => isInside(p, x, frame)) : [];
}

/** Without a selection the clip of the main track is meant. If that is locked, nothing else is cut in its place. */
function isMainLocked(): boolean {
  const p = getProject();
  if (!p || !ops.isTrackLocked(p, 'main') || !ops.clipAt(p, playhead())) return false;
  notify({ kind: 'info', key: 'locked', text: 'The main track is locked. Unlock it, or select what should be cut.' });
  return true;
}

/**
 * Splits at the playhead: the selected items there, else the clip of the main track, else whatever is there.
 * `all`: on every track. Music under the clips stays whole unless it is selected.
 */
export function splitHere(all = false): void {
  const here = underPlayhead(), time = playhead(), { ids } = state().selection;
  const chosen = here.filter((x) => ids.includes(x.id)).map((x) => x.id);
  if (!all && !chosen.length && isMainLocked()) return;
  const what = all ? 'all' : chosen.length ? chosen : here.some((x) => x.kind === 'clip') ? 'clip' : 'all';
  commit('Split', (p, ctx) => ops.splitAt(p, ctx, time, what), chosen.length ? {} : { select: ids });
}

export const canTrimHere = (): boolean => state().selection.ids.length > 0 || underPlayhead().length > 0;
/**
 * Cuts off what lies before ('start') or after ('end') the playhead: of the selected items if there are any, else of the
 * clip on the main track. The picture under the playhead stays there.
 */
export function trimHere(side: 'start' | 'end'): void {
  const p = getProject(), time = playhead(), { ids } = state().selection, here = underPlayhead(), clip = here.find((x) => x.kind === 'clip');
  if (!p) return;
  const say = (text: string) => { notify({ kind: 'info', key: 'trim', text }); };
  if (!ids.length && !clip) { if (!isMainLocked()) say('There is no clip under the playhead on the main track. Select what should be trimmed.'); return; }
  const plan = ids.length ? ops.trimChosen(p, { media: mediaLookup, magnet: state().ui.magnet }, time, side, ids) : null;
  if (typeof plan === 'string') { say(whyNot(plan, side, getSelectedItems()) + (clip ? ' To trim the clip under the playhead, select nothing first.' : '')); return; }
  const cut = here.find((x) => ids.includes(x.id)) ?? clip;
  if (!commit(side === 'start' ? 'Trim start' : 'Trim end', (q, ctx) => { const r = ids.length ? ops.trimChosen(q, ctx, time, side, ids) : ops.trimToTime(q, ctx, time, side); return typeof r === 'string' ? q : r; })) return;
  const after = cut && ops.findItem(getProject()!, cut.id);
  if (after && side === 'start') seekTo(after.start);
}
function whyNot(no: ops.NoTrim, side: 'start' | 'end', items: Placed[]): string {
  const name = `The selected ${items.length === 1 ? nameOf(items[0]) : 'item'}`, end = side === 'end';
  switch (no) {
    case 'locked': return 'What is selected is on a locked track. Unlock it first.';
    case 'several': return 'The playhead is not over any of the selected items.';
    case 'clip': return 'The selected clip is not under the playhead.';
    case 'there': return `${name} already ${end ? 'ends' : 'begins'} here.`;
    case 'beyond': return `${name} ${end ? 'begins after' : 'ends before'} the playhead, so its ${side} cannot go there.`;
    case 'file': return `${name} cannot reach the playhead: its file has no more.`;
    case 'blocked': return `${name} cannot reach the playhead: something else is in the way on its track.`;
  }
}

const NAMES: Record<ops.Kind, string> = { clip: 'clip', overlay: 'overlay', title: 'title', audio: 'sound' };
const nameOf = (x: Placed) => (x.kind === 'title' && (x.item as Title).caption ? 'caption' : NAMES[x.kind]);
const what = (items: Placed[]) => (items.length === 1 ? nameOf(items[0]) : `${items.length} items`);

/** Deletes what is selected. Whether the hole on the main track closes is up to the magnet; `other` does the opposite. */
export function deleteSelection(other = false): void {
  const { selection: s, ui } = state(), items = getSelectedItems(), { keyframe, transition, marker } = s;
  if (keyframe) commit('Delete keyframe', (p) => ops.removeKeyframe(p, keyframe.itemId, keyframe.prop, keyframe.t));
  else if (transition) commit('Remove transition', (p) => ops.setTransition(p, [transition], null));
  else if (marker) commit('Delete marker', (p) => ops.removeMarkers(p, [marker]));
  else if (items.length) commit(`Delete ${what(items)}`, (p, ctx) => ops.deleteItems(p, ctx, s.ids, { ripple: ui.magnet !== other }));
}

export const closeAllGaps = (): void => { commit('Close gaps', (p, ctx) => ops.closeGaps(p, ctx)); };

// ---------------------------------------------------------------- clipboard

const MARK = '{"rushes":';

/** Remembers how an item looks and sounds, for "Paste attributes". */
export const copyStyle = ({ item, kind }: Placed): void => useEditor.setState({ copiedStyle: { item, kind, ...ops.lutsOf(getProject() ?? {}, [item]) } });
/** Copies the selected items, and the look of the main one for "Paste attributes". */
export function copySelection(): boolean {
  const p = getProject(), primary = getPrimaryItem(), board = p && ops.copyItems(p, { media: mediaLookup, magnet: state().ui.magnet }, state().selection.ids);
  if (!board) return false;
  useEditor.setState({ clipboard: board });
  if (primary) copyStyle(primary);
  return true;
}
/** With the magnet on, clips take along what lies over them. */
export function cutSelection(): void {
  const items = getSelectedItems(), { ids } = state().selection;
  if (!copySelection()) return;
  let clipboard = state().clipboard;
  if (commit(`Cut ${what(items)}`, (p, ctx) => { const { project, board } = ops.cutItems(p, ctx, ids); clipboard = board; return project; })) useEditor.setState({ clipboard });
}
/** The copied items as text for the system's clipboard, so they can be pasted into another tab. */
export const clipboardText = (): string => { const { clipboard } = state(); return clipboard ? `${MARK}${JSON.stringify(clipboard)}}` : ''; };
export function readClipboardText(text: string): Clipboard | null {
  if (!text.startsWith(MARK)) return null;
  try {
    const board = (JSON.parse(text) as { rushes: Clipboard }).rushes;
    return Number.isFinite(board.start) && Array.isArray(board.items) ? board : null;
  } catch { return null; }
}

/** Pastes at the playhead and moves it behind what was pasted, so pasting again goes on from there. */
export function paste(board = state().clipboard): void {
  const project = getProject();
  if (!board || !project) return;
  const time = playhead();
  let missing = 0, wrong = false;
  const change: Change = (p, ctx) => {
    try {
      const r = ops.pasteItems(p, ctx, board, time);
      missing = r.missing;
      // The text may come from anywhere, so it has to pass the server's own check.
      if (checkProject(r.project, getMedia)) throw new Error('not usable');
      return r;
    } catch { wrong = true; return p; }
  };
  const done = commit('Paste', change);
  if (wrong) notify({ kind: 'error', text: 'What was copied cannot be pasted here.', key: 'paste' });
  else if (missing) notify({ kind: 'error', text: `${missing === 1 ? 'One item was' : `${missing} items were`} left out because the file was deleted.`, key: 'paste' });
  if (!done) return;
  // Items of a part that was cut out may go on behind it.
  if (board.part && !project.tracks?.main?.locked) seekTo(time + board.part.length);
  else if (getSelectedItems().length) seekTo(Math.max(...getSelectedItems().map((x) => x.end)));
}

/** Gives the selected items the look and sound of the copied one. Default: everything it has set. */
export function pasteStyle(which?: readonly AttributeId[]): void {
  const { copiedStyle: from, selection } = state();
  if (from) commit('Paste attributes', (p) => ops.pasteAttributes(p, from, selection.ids, which ?? ops.attributesOf(from.item, from.kind)));
}
export const duplicateSelection = (): void => { commit(`Duplicate ${what(getSelectedItems())}`, (p, ctx) => ops.duplicateItems(p, ctx, state().selection.ids)); };

// ---------------------------------------------------------------- items

/** The selected items, or else the clip under the playhead. */
export function targets(): Placed[] {
  const chosen = getSelectedItems(), p = getProject();
  if (chosen.length || !p) return chosen;
  const clip = ops.clipAt(p, playhead());
  return clip && !ops.isTrackLocked(p, clip.track) ? [clip] : [];
}
const targetIds = () => targets().map((x) => x.id);

export const toggleSelection = (): void => { const items = targets(); commit(items.some((x) => !x.item.disabled) ? `Turn off ${what(items)}` : `Turn on ${what(items)}`, (p) => ops.toggleDisabled(p, items.map((x) => x.id))); };
export const detachSound = (): void => { commit('Detach audio', (p, ctx) => ops.detachAudio(p, ctx, targetIds())); };
export function reattachSound(): void {
  if (!commit('Reattach audio', (p, ctx) => ops.reattachAudio(p, ctx, targetIds()))) notify({ kind: 'info', key: 'reattach', text: 'There is no sound to put back. A sound that was moved or sped up on its own no longer fits its picture.' });
}
export const reverseSelection = (): void => { commit('Reverse', (p, ctx) => ops.toggleReverse(p, ctx, targetIds())); };
/** Whatever stays in place when the clips of the main track move, or could. */
export const pinnable = (): Placed[] => { const p = getProject(); return p ? getSelectedItems().filter((x) => ops.canPin(p, x.id)) : []; };
export function togglePinned(): void {
  const items = pinnable(), pin = !items.every((x) => (x.item as Title).pinned);
  commit(pin ? `Keep ${what(items)} in place` : `Let ${what(items)} move with the clips`, (p) => ops.setPinned(p, items.map((x) => x.id), pin));
}
export function moveSelectedClip(by: 1 | -1): void { const [x] = targets(); if (x?.kind === 'clip') commit(by < 0 ? 'Move clip earlier' : 'Move clip later', (p, ctx) => ops.moveClipBy(p, ctx, x.id, by)); }
export function arrangeSelection(where: ops.Layer): void { const x = getPrimaryItem(); if (x) commit('Change order', (p, ctx) => ops.arrange(p, ctx, x.id, where)); }
export const linkSelection = (): void => { commit('Link', (p, ctx) => ops.linkItems(p, ctx, state().selection.ids)); };
export const unlinkSelection = (): void => { commit('Unlink', (p, ctx) => ops.unlinkItems(p, ctx, state().selection.ids)); };

/** The clip that starts at the cut nearest to the playhead. */
export function nearestCut(): string | null {
  const p = getProject(), now = playhead();
  if (!p) return null;
  const cuts = ops.findItems(p, ops.cutClipIds(p));
  return cuts.sort((a, b) => Math.abs(a.start - now) - Math.abs(b.start - now))[0]?.id ?? null;
}
export function addTransitionHere(type = 'dissolve', duration = 0.8): void {
  const id = nearestCut();
  if (id && commit('Add transition', (p) => ops.setTransition(p, [id], { type, duration }))) selectTransition(id);
}

/** Video under the playhead that can be frozen: a selected one, or the clip. */
export const freezable = (): Placed | undefined => {
  const { ids } = state().selection, videos = underPlayhead().filter((x) => (x.kind === 'clip' || x.kind === 'overlay') && getMedia((x.item as Clip).mediaId)?.type === 'video');
  return videos.find((x) => ids.includes(x.id)) ?? videos.find((x) => x.kind === 'clip');
};
let freezing = false;
export const isFreezing = (): boolean => freezing;
/** Holds the picture under the playhead for `length` seconds. */
export async function freezeHere(length = 2): Promise<void> {
  const x = freezable(), project = getProject();
  if (!x || !project || freezing) return;
  const time = playhead(), item = x.item as Clip, m = getMedia(item.mediaId)!, source = sourceAt(item, time - item.start), late = moment();
  const arrived = addPending({ time, track: x.track, names: ['Freeze frame'], label: 'Making the picture' });
  freezing = true;
  try {
    const still = await api.makeStill(item.mediaId, sourceTimeAt(item, time - item.start, m.fps, m.duration)).finally(() => { freezing = false; });
    addMediaItem(still);
    await quiet();
    const now = getProject();
    if (now?.id !== project.id) return;
    // Clips may have moved or been cut in the meantime: the still belongs to its picture, wherever that is now.
    const place = ops.findPicture(now, { id: x.id, mediaId: item.mediaId, source, near: time });
    if (!place) { notify({ kind: 'info', key: 'freeze', text: 'Nothing was frozen: the picture is no longer on the timeline.' }); return; }
    commit('Freeze frame', (p, ctx) => ops.freezeFrame(p, ctx, place.id, place.time, still.id, length), { late });
  } catch (e) {
    notify({ kind: 'error', key: 'freeze', text: `The picture could not be frozen. ${messageOf(e)}` });
  } finally { arrived(); }
}

// ---------------------------------------------------------------- adding

export const addTitleHere = (props: Partial<Omit<Title, 'id' | 'start' | 'end' | 'track'>> = {}, length?: number): void => { commit('Add title', (p, ctx) => ops.addTitle(p, ctx, { time: playhead(), props: { ...defaultTitleProps(p), ...props }, length })); };

/** Sets a marker at the playhead. Where there already is one, that one gets selected. */
export function addMarkerHere(chapter = false): void {
  const p = getProject();
  if (!p) return;
  const there = p.markers?.find((m) => timeToFrame(m.t, p.fps) === player.state.frame);
  let id = there?.id ?? '';
  if (!there) commit(chapter ? 'Add chapter' : 'Add marker', (now) => { const r = ops.addMarker(now, playhead(), chapter ? { chapter } : {}); id = r.id; return r.project; });
  else if (chapter && !there.chapter) commit('Make chapter', (now) => ops.updateMarker(now, id, { chapter }));
  selectMarker(id);
}

export type Place = Pick<AddMedia, 'mode' | 'time' | 'track' | 'cut' | 'imageLength' | 'parts' | 'pinned'>;
const filesLabel = (ids: string[]) => (ids.length === 1 ? `Add ${getMedia(ids[0])?.name ?? 'file'}` : `Add ${ids.length} files`);
/** Puts files on the timeline and selects them. Without a time they go to the end. */
export const addToTimeline = (mediaIds: string[], place: Place = {}, o: CommitOptions = {}): boolean => commit(filesLabel(mediaIds), (p, ctx) => ops.addMedia(p, ctx, { ...place, mediaIds }), o);

/**
 * Imports files. With `place` they also go onto the timeline, one behind the other in their order, as each is
 * ready; all of them are one undo step unless something else is done in between. Subtitle files become captions.
 * `late`: when they were dropped or chosen, if reading a folder came in between.
 */
export async function importTo(files: File[], place?: Place, late = moment()): Promise<MediaItem[]> {
  const key = `import:${ops.newId()}`;
  const last: Record<'sound' | 'picture', string | null> = { sound: null, picture: null }, sounds: string[] = [];
  const media = files.filter((f) => !isSubtitleFile(f)), subtitles = files.filter(isSubtitleFile);
  for (const f of subtitles) await importSubtitles(f, late);
  const put = async (item: MediaItem) => {
    await quiet();
    const project = getProject();
    if (!place || !project || project.id !== late.project) return;
    const lane = item.type === 'audio' || place.track?.[0] === 'a' ? 'sound' : 'picture';
    const before = last[lane] ? ops.findItem(project, last[lane]) : undefined;
    commit(files.length === 1 ? `Add ${item.name}` : 'Add files', (p, ctx) => {
      const r = ops.addMedia(p, ctx, { ...place, ...(before ? { time: before.end, cut: false } : {}), mediaIds: [item.id] });
      last[lane] = r.select[0] ?? last[lane];
      if (lane === 'sound') sounds.push(...r.select);
      return { ...r, project: place.pinned === undefined ? ops.pinBackground(r.project, ctx, sounds) : r.project };
    }, { coalesce: key, within: Infinity, late });
  };
  // One after the other: each goes behind the one before.
  let placed = Promise.resolve();
  const items = await importFiles(media, { onReady: (item) => { placed = placed.then(() => put(item)); } });
  await placed;
  return items;
}

async function importSubtitles(file: File, late: Moment): Promise<void> {
  const cues = await readSubtitles(file);
  if (!cues.length) { notify({ kind: 'error', text: `${file.name} has no subtitles in it. Use an .srt or .vtt file.` }); return; }
  if (!getProject()) { notify({ kind: 'error', text: `Open a project first, then import ${file.name} again.` }); return; }
  if (commit('Import captions', (p, ctx) => ops.addCaptions(p, ctx, cues), { late })) notify({ kind: 'info', text: `${cues.length} ${cues.length === 1 ? 'caption' : 'captions'} imported from ${file.name}` });
}

// ---------------------------------------------------------------- range and view

/** Sets the in or out point at the playhead. The frame under the playhead belongs to the range. */
export function markRange(side: 'in' | 'out'): void {
  const p = getProject(), { range } = state();
  if (!p) return;
  const now = playhead(), next = frameToTime(player.state.frame + 1, p.fps), end = projectDuration(p);
  if (side === 'in') setRange({ start: now, end: range && range.end > now ? range.end : Math.max(end, next) });
  else setRange({ start: range && range.start < next ? range.start : 0, end: next });
}
/** In and out points around the selected items, or the clip under the playhead. */
export function rangeAroundSelection(): void {
  const items = targets();
  if (items.length) setRange({ start: Math.min(...items.map((x) => x.start)), end: Math.max(...items.map((x) => x.end)) });
}
/** Removes the part between the in and out points. */
export function cutOutRange(): void {
  const { range } = state();
  if (!range || !commit('Cut out range', (p, ctx) => ops.deleteRange(p, ctx, range.start, range.end))) return;
  setRange(null);
  seekTo(range.start);
}
/** Removes everything but the part between the in and out points. */
export function keepOnlyRange(): void {
  const p = getProject(), { range } = state(), now = playhead();
  if (!p || !range) return;
  if (ops.isTrackLocked(p, 'main')) { notify({ kind: 'info', key: 'locked', text: 'The main track is locked. Unlock it to keep only this part.' }); return; }
  if (!commit('Keep only this part', (q, ctx) => ops.keepRange(q, ctx, range.start, range.end))) return;
  setRange(null);
  seekTo(now < range.end ? Math.max(0, now - range.start) : 0);
}
export function playRange(): void {
  const p = getProject(), { range } = state();
  if (!p || !range) { player.toggle(); return; }
  const start = timeToFrame(range.start, p.fps);
  player.setRange({ start, end: timeToFrame(range.end, p.fps) });
  player.seek(start);
  player.play();
  // Normal playback goes past the range again.
  const stop = player.subscribe((s) => { if (!s.playing) { stop(); player.setRange(null); } });
}

/** Escape: ends one thing at a time. */
export function stepBack(): void {
  const s = state();
  if (s.gesture) { cancel(); return; }
  if (s.tool !== 'select') { useEditor.setState({ tool: 'select' }); return; }
  // From an edge back to its item first.
  if (s.selection.edge && s.selection.ids.length) { useEditor.setState({ selection: { ...s.selection, edge: null } }); return; }
  select([]);
}
