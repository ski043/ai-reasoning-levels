// Editing commands used by the toolbar, the context menu and the keyboard. Each one reads the
// current state, changes the project through `apply` and tells the user when it cannot.
import { api } from '../api.ts';
import { player, useEditor } from '../state/store.ts';
import {
  addMarker, addTitle, allItems, closeGaps, copyItems, deleteItems, detachAudio, duplicateItems, fillWithMusic, findItem,
  insertStill, isLocked, isLockedKey, isTimed, itemEnd, keepingMusic, liftRange, maxTransition, moveItems, pasteItems, removeMarker,
  rippleDeleteRanges, setMuted, setSpeed, setTransition, splitItem, trimItem, DEFAULT_TRANSITION_SECONDS,
} from '../state/ops.ts';
import type { Found } from '../state/ops.ts';
import { clipEnd, projectDuration, sourceFrameIndex, sourceTime } from '../../../shared/timeline.ts';
import type { Clip, MediaInfo, Project, TransitionType } from '../../../shared/types.ts';
import { timelineView } from './viewport.ts';

const state = () => useEditor.getState();
const say = (text: string, tone: 'info' | 'error' | 'success' = 'info') => state().toast(text, tone);
const magnetic = () => state().magnetic;

/** strictly inside, so that a cut there makes two pieces */
const spans = (f: Found, t: number, fps: number) => t > f.item.start + 0.5 / fps && t < itemEnd(f) - 0.5 / fps;
/** shown at t */
const covers = (f: Found, t: number) => t >= f.item.start - 1e-6 && t < itemEnd(f) - 1e-6;

/**
 * Why an edit at time t must not fall back on something else: what it would be about is on
 * a locked track. Null when there is no such reason.
 */
export function lockedAt(p: Project, t: number): string | null {
  const at = allItems(p).filter((f) => spans(f, t, p.fps));
  const picked = at.filter((f) => state().selection.includes(f.item.id));
  if (picked.some((f) => !isLocked(p, f))) return null;
  if (picked.length) return 'That track is locked. Unlock it in the timeline first.';
  return at.some((f) => f.kind === 'clip' && isLocked(p, f)) ? 'The main track is locked. Unlock it, or select what you want to change.' : null;
}

/**
 * What an edit at time t is about: the selected items there; else the main clip there;
 * else the topmost item there. Nothing if what is meant is locked (see lockedAt).
 */
export function targetsAt(p: Project, t: number, all = false): Found[] {
  const here = allItems(p).filter((f) => !isLocked(p, f) && spans(f, t, p.fps));
  if (all) return here;
  const selected = here.filter((f) => state().selection.includes(f.item.id));
  if (selected.length) return selected;
  if (lockedAt(p, t)) return [];
  const main = here.filter((f) => f.kind === 'clip');
  if (main.length) return main;
  const top = [...here].reverse().find((f) => f.kind !== 'audio') ?? here[0];
  return top ? [top] : [];
}

/** selected items that exist and may be changed */
export function selected(p: Project): Found[] {
  const ids = new Set(state().selection);
  return allItems(p).filter((f) => ids.has(f.item.id) && !isLocked(p, f));
}

/**
 * Cutting footage out of the main track also takes what sat on it. That may be out of
 * sight, so say what went. `meant` are the items the user was working on.
 */
export function tellWhatWentAlong(before: Project, meant: Iterable<string>) {
  const after = state().project;
  if (!after || after.id !== before.id) return;
  const kept = new Set(allItems(after).map((f) => f.item.id));
  const asked = new Set(meant);
  const names = { title: 'title', shape: 'shape', overlay: 'overlay', audio: 'sound' } as const;
  const counts = new Map<string, number>();
  for (const f of allItems(before)) {
    if (f.kind === 'clip' || f.kind === 'caption' || kept.has(f.item.id) || asked.has(f.item.id)) continue;
    counts.set(names[f.kind], (counts.get(names[f.kind]) ?? 0) + 1);
  }
  if (!counts.size) return;
  const list = [...counts].map(([name, n]) => `${n} ${name}${n > 1 ? 's' : ''}`).join(', ');
  say(`Also removed with that footage: ${list}. Undo brings it back.`);
}

// ------------------------------------------------------------------ cutting

export function splitAtPlayhead(all = false) {
  const { project, media, playhead } = state();
  if (!project) return;
  const targets = targetsAt(project, playhead, all);
  if (!targets.length) return say(lockedAt(project, playhead) ?? 'Move the playhead over a clip to split it');
  const made: string[] = [];
  const hadSelection = targets.some((f) => state().selection.includes(f.item.id));
  state().apply(targets.length > 1 ? 'Split clips' : 'Split', (d) => {
    for (const f of targets) {
      const id = splitItem(d, media, f.item.id, playhead);
      if (id) made.push(id);
    }
  });
  // keep the part under the playhead selected
  if (hadSelection && made.length) state().select(made);
}

export function trimToPlayhead(edge: 'start' | 'end') {
  const { project, media, playhead } = state();
  if (!project) return;
  let targets = targetsAt(project, playhead);
  if (!targets.length) return say(lockedAt(project, playhead) ?? 'Move the playhead over a clip to trim it');
  const main = targets.find((f) => f.kind === 'clip');
  // a ripple trim of the main clip already takes what sits on it along
  if (main && magnetic()) targets = [main];
  state().apply(edge === 'start' ? 'Trim start to playhead' : 'Trim end to playhead', (d) => {
    const trim = () => targets.forEach((f) => trimItem(d, media, f.item.id, edge, playhead, { magnetic: magnetic() }));
    // a ripple trim cuts footage out of the video
    if (magnetic()) keepingMusic(d, trim);
    else trim();
  });
  tellWhatWentAlong(project, targets.map((f) => f.item.id));
  if (main && magnetic() && edge === 'start') state().seek(main.item.start);
}

export function deleteSelection(ripple: boolean) {
  const { project, media, selection, selectedTransition, inPoint, outPoint } = state();
  if (!project) return;
  if (selectedTransition) return removeTransition(selectedTransition);
  if (!selection.length) {
    if (inPoint !== null && outPoint !== null && outPoint > inPoint) return deleteRange(ripple);
    return say('Select something to delete first');
  }
  if (!selected(project).length) return say('That track is locked');
  state().apply(ripple ? 'Delete' : 'Delete and leave gap', (d) => deleteItems(d, selection, { magnetic: ripple, media }));
  tellWhatWentAlong(project, selection);
  state().select([]);
  state().seek(state().playhead);
}

export function deleteRange(ripple: boolean) {
  const { project, media, inPoint, outPoint } = state();
  if (!project || inPoint === null || outPoint === null || outPoint <= inPoint) return say('Mark a range with I and O first');
  if (ripple && isLockedKey(project, 'main')) return say('The main track is locked');
  state().apply(ripple ? 'Delete range' : 'Lift range', (d) =>
    ripple ? rippleDeleteRanges(d, media, [{ start: inPoint, end: outPoint }]) : liftRange(d, media, inPoint, outPoint));
  if (ripple) tellWhatWentAlong(project, []);
  state().set({ inPoint: null, outPoint: null });
  state().select([]);
  state().seek(inPoint);
}

// ------------------------------------------------------------------ clipboard

export function copySelection(): boolean {
  if (!state().selection.length) {
    say('Select something to copy first');
    return false;
  }
  state().copy();
  return true;
}

export function cutSelection() {
  const { project } = state();
  if (!project || !copySelection()) return;
  if (!selected(project).length) return say('That track is locked');
  deleteSelection(magnetic());
}

export function paste(at?: number) {
  const { project, media, clipboard, playhead } = state();
  if (!project) return;
  const usable = clipboard.filter((f) => !('mediaId' in f.item) || media[(f.item as Clip).mediaId]).map((f) => {
    // a separate or further sound that has been deleted since is not pasted along
    const c = f.item as Clip;
    const lost = (c.soundFrom && !media[c.soundFrom.mediaId]) || c.extraSound?.some((x) => !media[x.mediaId]);
    if (!lost) return f;
    const soundFrom = c.soundFrom && media[c.soundFrom.mediaId] ? c.soundFrom : undefined;
    return { ...f, item: { ...c, soundFrom, extraSound: c.extraSound?.filter((x) => media[x.mediaId]) } } as Found;
  });
  if (!usable.length) return say(clipboard.length ? 'The copied files are no longer in the library' : 'Nothing to paste yet');
  let ids: string[] = [];
  state().apply('Paste', (d) => {
    ids = pasteItems(d, usable, at ?? playhead, { magnetic: magnetic(), media });
  });
  state().select(ids);
}

export function duplicateSelection() {
  const { project, media, selection } = state();
  if (!project || !selection.length) return say('Select something to duplicate first');
  let ids: string[] = [];
  state().apply('Duplicate', (d) => {
    ids = duplicateItems(d, selection, { magnetic: magnetic(), media });
  });
  state().select(ids);
}

export function selectAll() {
  const { project } = state();
  if (project) state().select(allItems(project).filter((f) => !isLocked(project, f)).map((f) => f.item.id));
}

export function deselect() {
  state().select([]);
}

export function nudge(frames: number) {
  const { project, selection } = state();
  if (!project || !selection.length) return;
  const items = selected(project);
  if (magnetic() && items.every((f) => f.kind === 'clip')) return say('Main clips are magnetic: drag them to reorder, or turn the magnet off (P)');
  state().apply('Nudge', (d) => {
    moveItems(d, selection, frames / d.fps, { magnetic: magnetic() });
  }, 'nudge');
}

export function closeMainGaps() {
  state().apply('Close gaps', closeGaps);
}

// ------------------------------------------------------------------ clip actions

/** selected video clips and sounds, or the clip under the playhead */
function timedTargets(): Found[] {
  const { project, playhead } = state();
  if (!project) return [];
  const picked = selected(project).filter((f) => isTimed(f.kind));
  if (picked.length) return picked;
  return targetsAt(project, playhead).filter((f) => isTimed(f.kind));
}

export const hasSound = (f: Found) => isTimed(f.kind) && (!!(f.item as Clip).soundFrom || !!state().media[(f.item as Clip).mediaId]?.hasAudio);

export function toggleMute(ids?: string[]) {
  const { project, playhead } = state();
  if (!project) return;
  const targets = (ids ? ids.map((id) => findItem(project, id)!).filter(Boolean) : timedTargets()).filter((f) => hasSound(f) && !isLocked(project, f));
  if (!targets.length) return say((ids ? null : lockedAt(project, playhead)) ?? 'There is no sound to mute here');
  const mute = targets.some((f) => !(f.item as Clip).muted);
  state().apply(mute ? 'Mute' : 'Unmute', (d) => setMuted(d, targets.map((f) => f.item.id), mute));
}

export function detachSelectedAudio(ids?: string[]) {
  const { project, playhead } = state();
  if (!project) return;
  const targets = (ids ? ids.map((id) => findItem(project, id)!).filter(Boolean) : timedTargets()).filter(
    (f) => (f.kind === 'clip' || f.kind === 'overlay') && hasSound(f) && !(f.item as Clip).muted && !isLocked(project, f));
  if (!targets.length) return say((ids ? null : lockedAt(project, playhead)) ?? 'No clip with its own sound here');
  const made: string[] = [];
  state().apply('Detach audio', (d) => {
    for (const t of targets) {
      const id = detachAudio(d, t.item.id, 0, state().media);
      if (id) made.push(id);
    }
  });
  state().select(made);
}

export function setClipSpeed(speed: number, ids?: string[]) {
  const { project, media, playhead } = state();
  if (!project) return;
  const targets = (ids ? ids.map((id) => findItem(project, id)!).filter(Boolean) : timedTargets())
    .filter((f) => media[(f.item as Clip).mediaId]?.type !== 'image' && !isLocked(project, f))
    .sort((a, b) => b.item.start - a.item.start);
  if (!targets.length) return say((ids ? null : lockedAt(project, playhead)) ?? 'Speed applies to video and sound');
  state().apply('Change speed', (d) => {
    for (const t of targets) setSpeed(d, t.item.id, speed, { magnetic: magnetic() });
  });
  state().seek(state().playhead);
}

/**
 * Loops a piece of music to the end of the picture, on one track. Without an id: the selected
 * music, or else the first music on the timeline.
 */
export function fillVideoWithMusic(id?: string) {
  const { project, media, selection } = state();
  if (!project) return;
  const sounds = [...project.audio].filter((a) => a.role !== 'voice').sort((a, b) => a.start - b.start);
  const target = id
    ?? selection.find((s) => sounds.some((a) => a.id === s))
    ?? sounds.find((a) => a.role === 'music')?.id;
  if (!target) return say('Add music to the timeline first.');
  // try it on a copy: a reason for not doing it is no undo step
  const tried = fillWithMusic(structuredClone(project), media, target);
  if (typeof tried === 'string') return say(tried);
  let ids: string[] = [];
  state().apply('Fill the video with music', (d) => {
    const made = fillWithMusic(d, media, target);
    if (Array.isArray(made)) ids = made;
  });
  state().select(ids);
  say(ids.length > 1
    ? `The music plays ${ids.length} times in a row and fades out with the video. It follows when the video gets longer or shorter.`
    : 'The music now lasts as long as the video and follows when its length changes.', 'success');
}

let capturing = false;

/** cut the clip at the playhead and hold that picture for two seconds */
export async function freezeFrame(clipId?: string, time?: number) {
  const { project, media, playhead } = state();
  if (!project || capturing) return;
  const t = time ?? playhead;
  const visual = allItems(project).filter((f) => (f.kind === 'clip' || f.kind === 'overlay') && covers(f, t) && !isLocked(project, f));
  const picked = visual.find((f) => state().selection.includes(f.item.id));
  const locked = !clipId && !picked ? lockedAt(project, t) : null;
  if (locked) return say(locked);
  const found = clipId
    ? visual.find((f) => f.item.id === clipId)
    : picked ?? visual.find((f) => f.kind === 'clip') ?? visual.at(-1);
  const clip = found?.item as Clip | undefined;
  const m = clip && media[clip.mediaId];
  if (!clip || !m) return say('Move the playhead over a video clip to freeze a frame');
  if (m.type !== 'video') return say('A still picture is already frozen: drag its edge to hold it longer');
  if (m.status !== 'ready' || !m.fps) return say('This video is still being prepared. Try again in a moment.');
  const at = sourceFrameIndex(m as MediaInfo, sourceTime(clip, t)) / m.fps;
  capturing = true;
  try {
    const still = await api.captureFrame(m.id, at);
    state().addMediaItem(still);
    const now = state().project;
    const current = now && findItem(now, clip.id);
    if (!current || !covers(current, t)) return say('The frame was saved to the library');
    let id = '';
    state().apply('Freeze frame', (d) => {
      id = insertStill(d, state().media, still, clip.id, t, 2, magnetic());
    });
    state().select([id]);
  } catch (e) {
    say(`Could not capture the frame: ${(e as Error).message}`, 'error');
  } finally {
    capturing = false;
  }
}

// ------------------------------------------------------------------ transitions

/** adds a transition into `clipId`, or at the main-track cut nearest the playhead */
export function addTransition(type: TransitionType = 'dissolve', clipId?: string) {
  const { project, selection, playhead } = state();
  if (!project) return;
  if (isLockedKey(project, 'main')) return say('The main track is locked');
  let id = clipId;
  if (!id) {
    const cuts = project.clips.filter((c) => maxTransition(project, c.id) > 0);
    const near = (c: Clip) => Math.abs(c.start - playhead);
    id = (cuts.find((c) => selection.length === 1 && c.id === selection[0]) ?? cuts.sort((a, b) => near(a) - near(b))[0])?.id;
  }
  if (!id) return say('Put two clips next to each other on the main track first');
  const max = maxTransition(project, id);
  if (!max) return say('A transition needs a clip directly before this one');
  const old = project.clips.find((c) => c.id === id)?.transition;
  const duration = Math.min(old?.duration ?? DEFAULT_TRANSITION_SECONDS, max);
  state().apply(old ? 'Change transition' : 'Add transition', (d) => setTransition(d, id!, { type, duration }));
  state().selectTransition(id);
}

export function removeTransition(clipId: string) {
  state().apply('Remove transition', (d) => setTransition(d, clipId, null));
  state().selectTransition(null);
}

// ------------------------------------------------------------------ titles, markers, range

export function addTitleAtPlayhead(time?: number) {
  const { project, playhead } = state();
  if (!project) return;
  if (isLockedKey(project, 'titles')) return say('The title track is locked');
  let id = '';
  state().apply('Add title', (d) => {
    id = addTitle(d, {}, time ?? playhead);
  });
  state().select([id]);
}

/** M adds a marker at the playhead, or removes the one already there */
export function toggleMarker(time?: number) {
  const { project, playhead } = state();
  if (!project) return;
  const t = time ?? playhead;
  const there = project.markers?.find((m) => Math.abs(m.t - t) < 0.5 / project.fps);
  if (there) state().apply('Remove marker', (d) => removeMarker(d, there.id));
  else state().apply('Add marker', (d) => void addMarker(d, t));
}

export function setInPoint(t = state().playhead) {
  const { outPoint } = state();
  state().set({ inPoint: t, outPoint: outPoint !== null && outPoint <= t + 1e-6 ? null : outPoint });
}

export function setOutPoint(t = state().playhead) {
  const { inPoint } = state();
  if (t <= 1e-6) return;
  state().set({ outPoint: t, inPoint: inPoint !== null && inPoint >= t - 1e-6 ? null : inPoint });
}

export function clearRange(which: 'in' | 'out' | 'both' = 'both') {
  state().set({ ...(which !== 'out' ? { inPoint: null } : {}), ...(which !== 'in' ? { outPoint: null } : {}) });
}

/** range = the selected items, or the clip under the playhead */
export function markSelection() {
  const { project, playhead } = state();
  if (!project) return;
  let items = state().selection.map((id) => findItem(project, id)!).filter(Boolean);
  if (!items.length) items = targetsAt(project, playhead);
  if (!items.length) {
    const main = project.clips.find((c) => playhead >= c.start && playhead < clipEnd(c));
    if (main) items = [{ kind: 'clip', item: main }];
  }
  if (!items.length) return say('Select a clip to mark it');
  state().set({ inPoint: Math.min(...items.map((f) => f.item.start)), outPoint: Math.max(...items.map(itemEnd)) });
}

// ------------------------------------------------------------------ transport and view

export function togglePlay() {
  const s = player.getState();
  if (s.playing) return player.pause();
  if (s.rate !== 1) player.setRate(1);
  player.play();
}

/** J and L: 1x, 2x, 4x in either direction */
export function shuttle(direction: 1 | -1) {
  const s = player.getState();
  const same = s.playing && Math.sign(s.rate) === direction;
  player.setRate(direction * (same ? Math.min(4, Math.abs(s.rate) * 2) : 1));
  if (!s.playing) player.play();
}

export function stop() {
  player.pause();
  player.setRate(1);
}

function goTo(t: number) {
  state().seek(t);
  timelineView()?.reveal(t);
}

export function stepFrames(frames: number) {
  const { project } = state();
  if (!project) return;
  if (player.getState().playing) player.pause();
  goTo((Math.round(player.getState().time * project.fps) + frames) / project.fps);
}

export function stepSeconds(seconds: number) {
  const { project } = state();
  if (project) stepFrames(Math.round(seconds * project.fps));
}

export const goToStart = () => goTo(0);
export const goToEnd = () => {
  const { project } = state();
  if (project) goTo(projectDuration(project));
};

/** previous or next cut; with `everything` the edges of all items count */
export function jumpCut(direction: 1 | -1, everything = false) {
  const { project } = state();
  if (!project) return;
  const items = everything || !project.clips.length ? allItems(project) : allItems(project).filter((f) => f.kind === 'clip');
  const points = [0, projectDuration(project), ...items.flatMap((f) => [f.item.start, itemEnd(f)]), ...(project.markers ?? []).map((m) => m.t)];
  const t = player.getState().time, half = 0.6 / project.fps;
  const next = direction > 0 ? Math.min(...points.filter((x) => x > t + half)) : Math.max(...points.filter((x) => x < t - half));
  if (Number.isFinite(next)) goTo(next);
}

export function playFromStart() {
  const { inPoint } = state();
  player.pause();
  player.setRate(1);
  goTo(inPoint ?? 0);
  player.play();
}

export function zoomBy(factor: number) {
  const view = timelineView();
  if (view) view.zoomBy(factor);
  else state().set({ zoom: Math.min(1200, Math.max(1, state().zoom * factor)) });
}

export const zoomToFit = () => timelineView()?.fit();

export function toggleTool(tool: 'select' | 'blade') {
  state().set({ tool });
}
export const toggleSnapping = () => {
  state().set({ snapping: !state().snapping });
  say(state().snapping ? 'Snapping on' : 'Snapping off');
};
export const toggleMagnetic = () => {
  state().set({ magnetic: !state().magnetic });
  say(state().magnetic ? 'Magnetic main track on: it closes gaps' : 'Magnetic main track off: clips stay where you put them');
};
export const toggleLoop = () => {
  state().set({ loop: !state().loop });
  say(state().loop ? 'Loop playback on' : 'Loop playback off');
};
