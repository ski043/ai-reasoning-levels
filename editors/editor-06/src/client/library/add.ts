// Putting things from the library into the project. A click and a drop go through the same functions; without a place
// things go to the playhead, or onto what is selected. Each call is one undo step.
import { EFFECTS, TRANSITIONS, type TransitionInfo } from '@shared/render';
import type { Overlay, Project, Title } from '@shared/types';
import { checkProject } from '@shared/validate';
import { addToTimeline, nearestCut, playhead, seekTo, targets, type Place } from '../edit/actions';
import * as ops from '../edit/ops';
import { messageOf } from '../state/api';
import { quiet } from '../state/elsewhere';
import { commit, getMedia, getProject, getSelectedItems, moment, notify, selectTransition, useEditor } from '../state/store';
import { stored } from '../ui';
import { fitCaptions } from './captions/fit';
import { selectedIds } from './captions/state';
import { isWatching } from './common/watch';
import { isProgress, layerProps, LAYERS, SHAPE_CHOICES, shapeProps } from './catalogue/layers';
import { findLook, lookPatch } from './catalogue/looks';
import { sfxMedia } from './catalogue/sfx';
import { findTemplate, insertTemplate, isUsable, missingFiles } from './catalogue/templates';
import { EMOJI, findTitleStyle, styleFor } from './catalogue/title-styles';
import type { DropTarget } from './drag';

const timeOf = (at: DropTarget) => at.time ?? playhead();
const place = (at: DropTarget) => ({ ...(at.x !== undefined ? { x: at.x } : {}), ...(at.y !== undefined ? { y: at.y } : {}) });
/** Titles, shapes and layers cannot lie on the main track or among the sounds. */
const upperTrack = (at: DropTarget) => (at.track?.[0] === 'v' ? at.track : undefined);

// ---------------------------------------------------------------- files

/** Files that are dropped into the picture get this size, so what is behind them stays visible. */
const INSET = 0.5;

export function addMedia(ids: string[], at: DropTarget & Pick<Place, 'parts'> = {}): boolean {
  const { late } = at;
  if (at.mode === 'replace') {
    const { itemId } = at;
    return !!itemId && commit('Replace file', (p, ctx) => ops.replaceMedia(p, ctx, itemId, ids[0]), { select: [itemId], late });
  }
  const { time, track, mode, cut, parts } = at;
  if (at.x === undefined && at.y === undefined) return addToTimeline(ids, { time, track, mode, cut, parts }, { late });
  return commit(ids.length === 1 ? 'Add picture on top' : 'Add pictures on top', (p, ctx) => {
    const r = ops.addMedia(p, ctx, { mediaIds: ids, time: timeOf(at), track, mode: 'connect', parts });
    return { ...r, project: ops.setProps(r.project, r.select, { ...place(at), scale: INSET }, { kinds: ['overlay'] }) };
  }, { late });
}

// ---------------------------------------------------------------- titles

export function addTitle(id: string, at: DropTarget = {}): boolean {
  const preset = findTitleStyle(id), p = getProject();
  if (!preset || !p) return false;
  const onto = at.itemId ? ops.findItem(p, at.itemId) : undefined;
  if (onto?.kind === 'title' && !id.startsWith(EMOJI)) return restyleTitles([onto.id], preset);
  const props = { ...styleFor(preset, p), text: preset.text, ...place(at) };
  return commit(id.startsWith(EMOJI) ? 'Add sticker' : `Add title ${preset.name}`, (now, ctx) => ops.addTitle(now, ctx, { time: timeOf(at), track: upperTrack(at), props }));
}

const LOOK_KEYS = ['size', 'color', 'font', 'weight', 'italic', 'underline', 'uppercase', 'align', 'lineHeight', 'letterSpacing', 'width', 'gradient', 'stroke', 'shadow', 'glow', 'box', 'highlight',
  'rotation', 'opacity', 'blend', 'animIn', 'animOut', 'animLoop'] as const satisfies readonly (keyof Title)[];

/** Gives titles another look; words, times and places stay. Captions always change together, and their lines are broken anew where the letters need it. */
export function restyleTitles(ids: string[], preset: { name: string; text: string; style: Partial<Title> }): boolean {
  return commit(`Apply style ${preset.name}`, (p) => {
    const style = styleFor(preset, p), patch = Object.fromEntries(LOOK_KEYS.map((k) => [k, style[k]]));
    const captions = ops.findItems(p, ids).some((x) => (x.item as Title).caption);
    return captions ? fitCaptions(ops.styleCaptions(p, patch), p, { keep: selectedIds(), styled: true }) : ops.setProps(p, ids, patch, { kinds: ['title'] });
  });
}

// ---------------------------------------------------------------- templates

/** With clips in it, the playhead goes behind them, as after pasting; otherwise it stays, so what was added is seen. */
export function addTemplate(id: string, at: DropTarget = {}): boolean {
  const t = findTemplate(id);
  if (!t) return false;
  if (!isUsable(t, getMedia)) { notify({ kind: 'error', key: 'library', text: `Nothing of ${t.name} is left: ${listed(missingFiles(t, getMedia))} ${Object.keys(t.files).length === 1 ? 'was' : 'were'} deleted.` }); return false; }
  const time = timeOf(at);
  let missing = 0;
  const done = commit(`Add template ${t.name}`, (p, ctx) => {
    const r = insertTemplate(p, ctx, t, time);
    // It may come from an older version, so it has to pass the server's own check.
    if (checkProject(r.project, getMedia)) { missing = -1; return p; }
    missing = r.missing;
    return r;
  });
  if (missing < 0) notify({ kind: 'error', key: 'library', text: `${t.name} cannot be added here.` });
  else if (missing) notify({ kind: 'info', key: 'library', text: `Without ${listed(missingFiles(t, getMedia))}, which ${missingFiles(t, getMedia).length === 1 ? 'was' : 'were'} deleted.` });
  const clips = getSelectedItems().filter((x) => x.kind === 'clip');
  if (done && clips.length && at.time === undefined) seekTo(Math.max(...clips.map((x) => x.end)));
  return done;
}
const names = new Intl.ListFormat('en');
const listed = (files: string[]): string => names.format(files.length > 3 ? [...files.slice(0, 2), `${files.length - 2} more`] : files);

// ---------------------------------------------------------------- shapes and layers

export function addShape(id: string, at: DropTarget = {}): boolean {
  const choice = SHAPE_CHOICES.find((s) => s.id === id);
  if (!choice) return false;
  return commit(`Add ${choice.name.toLowerCase()}`, (p, ctx) => {
    // A progress bar shows how far the video is, so it belongs to all of it.
    const whole = isProgress(choice) && ops.isEmptyProject(p) === false;
    const span = whole ? { time: 0, length: lengthOf(p) } : { time: timeOf(at) };
    return ops.addLayer(p, ctx, { kind: 'shape', ...span, track: upperTrack(at), props: { ...shapeProps(choice, p), ...(isProgress(choice) ? {} : place(at)) } });
  });
}
const lengthOf = (p: Project) => Math.max(...ops.allItems(p).map((x) => x.end));

export function addLayer(id: string, at: DropTarget = {}): boolean {
  const layer = LAYERS.find((l) => l.id === id);
  if (!layer) return false;
  return commit(`Add ${layer.name.toLowerCase()}`, (p, ctx) =>
    ops.addLayer(p, ctx, { kind: layer.kind, time: timeOf(at), track: upperTrack(at), props: { ...layerProps(layer.id, p), ...(layer.kind === 'blur' ? place(at) : {}) } }));
}

// ---------------------------------------------------------------- transitions

/** Seconds for new transitions; null: what suits each one. */
export const transitionSeconds = stored<number | null>('library.transition-length', null);
/** What Shift+T adds. */
export const defaultTransition = stored('library.default-transition', 'dissolve');
export const transitionLengthFor = (t: TransitionInfo): number => transitionSeconds.get() ?? t.duration;

/** Where the playhead was when a transition was selected. A new one is selected at once, so this alone says little about the next. */
let chosenAt = 0;
useEditor.subscribe((s, before) => { if (s.selection !== before.selection && s.selection.transition) chosenAt = playhead(); });
const chosenCut = (): string | null => (playhead() === chosenAt || isWatching() ? useEditor.getState().selection.transition : null);

/** The clip whose start a transition would change: the selected one until the playhead moves on, else the cut nearest to the moment. */
export function cutFor(p: Project, at: DropTarget = {}): string | null {
  if (at.transitionOf) return at.transitionOf;
  if (at.time === undefined) return chosenCut() ?? nearestCut();
  const time = at.time, cuts = ops.findItems(p, ops.cutClipIds(p));
  return cuts.sort((a, b) => Math.abs(a.start - time) - Math.abs(b.start - time))[0]?.id ?? null;
}

const noCut = () => { notify({ kind: 'info', key: 'library', text: 'A transition goes between two clips. Put a second clip behind the first one, or split a clip.' }); return false; };

export function addTransition(id: string, at: DropTarget = {}): boolean {
  const info = TRANSITIONS.find((t) => t.id === id), p = getProject();
  if (!info || !p) return false;
  const clip = cutFor(p, at);
  if (!clip) return noCut();
  const done = commit(`Add transition ${info.name}`, (now) => ops.setTransition(now, [clip], { type: id, duration: transitionLengthFor(info) }));
  selectTransition(clip);
  return done;
}

/** At every cut. `pick` chooses the transition for each cut. */
export function addTransitions(label: string, pick: (cut: number, clipId: string) => { type: string; duration: number } | null): boolean {
  const p = getProject(), cuts = p ? ops.cutClipIds(p) : [];
  if (!cuts.length) return noCut();
  return commit(label, (now) => cuts.reduce((q, clipId, i) => { const t = pick(i, clipId); return t ? ops.setTransition(q, [clipId], t) : q; }, now));
}

// ---------------------------------------------------------------- effects and looks

const isPicture = (x: ops.Placed) => x.kind === 'clip' || (x.kind === 'overlay' && ['media', 'shape', 'adjust'].includes((x.item as Overlay).kind));

/** The pictures an effect goes onto: the one it is dropped on, else the selected ones, else the clip under the playhead. */
export function pictureTargets(at: DropTarget = {}): string[] {
  const p = getProject();
  if (!p) return [];
  if (at.itemId) return ops.findItems(p, [at.itemId]).filter(isPicture).map((x) => x.id);
  const chosen = targets().filter(isPicture);
  if (chosen.length) return chosen.map((x) => x.id);
  const under = ops.clipAt(p, timeOf(at));
  return under && !ops.isTrackLocked(p, 'main') ? [under.id] : [];
}

/** On an empty place of an upper track an adjustment layer carries it. */
const wantsLayer = (at: DropTarget) => !at.itemId && at.time !== undefined && at.track?.[0] === 'v';

function onPictures(label: string, at: DropTarget, change: (p: Project, ids: string[]) => Project): boolean {
  if (wantsLayer(at)) {
    return commit(label, (p, ctx) => {
      const r = ops.addLayer(p, ctx, { kind: 'adjust', time: timeOf(at), track: upperTrack(at) });
      return { ...r, project: change(r.project, r.select) };
    });
  }
  const ids = pictureTargets(at);
  if (ids.length) return commit(label, (p) => change(p, ids), { select: ids });
  notify({ kind: 'info', key: 'library', text: at.itemId ? 'This only works on pictures and videos.' : 'Select a clip first, or move the playhead over one.' });
  return false;
}

export function addEffect(id: string, at: DropTarget = {}): boolean {
  const info = EFFECTS.find((e) => e.id === id);
  return !!info && onPictures(`Add effect ${info.name}`, at, (p, ids) => ops.addEffect(p, ids, id));
}

export function applyLook(id: string, at: DropTarget = {}, amount = 1): boolean {
  const look = findLook(id, getProject());
  return !!look && onPictures(id === 'none' ? 'Remove look' : `Apply look ${look.name}`, at, (p, ids) => ops.setProps(p, ids, lookPatch(id, amount)));
}

// ---------------------------------------------------------------- sound effects

/** The place is remembered at the start, so the sound lands where people wanted it even if the upload takes a moment. */
export async function addSfx(id: string, at: DropTarget = {}): Promise<boolean> {
  const project = getProject(), time = timeOf(at), late = moment();
  if (!project) return false;
  try {
    const media = await sfxMedia(id);
    await quiet();
    if (getProject()?.id !== project.id) return false;
    return addToTimeline([media.id], { time, track: at.track?.[0] === 'a' ? at.track : undefined }, { late });
  } catch (e) {
    notify({ kind: 'error', key: 'library', text: `The sound was not added. ${messageOf(e)}` });
    return false;
  }
}
