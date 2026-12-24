// Commands that belong to the timeline.
import {
  ArrowRightToLine, AudioLines, AudioWaveform, Diff, Drum, Gauge, MousePointer2, Pencil, Replace, ScanLine, Spline, UnfoldHorizontal, VolumeX, Waves,
} from 'lucide-react';
import { frameToTime } from '@shared/timing';
import type { Clip } from '@shared/types';
import { NAMES } from '../app/words';
import * as act from '../edit/actions';
import { commandTitle, getCommand, registerCommands, type NewCommand } from '../edit/commands';
import { allItems, isEmptyProject, isTrackLocked, removeKeyframe, setTransition, SPEED_SHAPES } from '../edit/ops';
import { applyShape, isSmooth, setSmooth, shapeTitle, videosIn } from '../edit/speed-actions';
import { commit, getPrimaryItem, getProject, getSelectedItems, select, setTool, useEditor } from '../state/store';
import { cutsOf, SOUND_ONLY } from './cuts';
import { keyTimes } from './Diamonds';
import { openDialog } from './dialogs';
import { isCurved, isFromFile, isStill, mediaOf, soundOf } from './facts';
import { askMoveBy, canMoveBy } from './MoveBy';
import { step } from './navigate';
import { heldTime } from './peek';
import { copyRange, cutRange, liftRange, rangeAlone, toSystem } from './range';
import { skimming } from './skim';
import { detectBeatsOf, normalise, toggleMuted, withSound } from './sound-tools';
import { view } from './view';

const ZOOM_STEP = 1.3;

const filled = () => { const p = getProject(); return !!p && !isEmptyProject(p); };
const soundTargets = () => withSound(act.targets());
const one = () => act.targets().at(0);

/** Cuts without a transition where another sound begins. Where a clip was only divided, it goes on anyway. */
function hardCuts(): string[] {
  const p = getProject();
  if (!p || isTrackLocked(p, 'main')) return [];
  const heard = (c: Clip) => soundOf(c, mediaOf(c)) === 'on';
  const goesOn = (a: Clip, b: Clip) => a.mediaId === b.mediaId && Math.abs(a.out - b.in) < frameToTime(1, p.fps) / 2;
  return cutsOf(p).filter((c) => !c.transition && c.from && !goesOn(c.from, c.to) && (heard(c.from) || heard(c.to))).map((c) => c.id);
}

/** Everything that starts at the playhead or later, to push it back or pull it forward together. */
function selectForward(): void {
  const p = getProject();
  if (p) select(allItems(p).filter((x) => x.start >= heldTime() - 1e-6).map((x) => x.id), { linked: false });
}

/** A diamond stands for all keyframes of an item at that moment, so all of them go. */
function deleteChosen(): void {
  const { keyframe: k } = useEditor.getState().selection, item = getPrimaryItem()?.item;
  const props = k && k.prop !== 'volume' && item ? keyTimes(item).find((x) => Math.abs(x.t - k.t) < 1e-3)?.props : undefined;
  if (k && props && props.length > 1) commit('Delete keyframes', (p) => props.reduce((q, prop) => removeKeyframe(q, k.itemId, prop, k.t), p));
  else act.deleteSelection();
}

/** With nothing selected, a command that works on the selection means what lies between the in and out points. */
function orRange(id: string, title: string, run: () => void, otherwise?: () => void): NewCommand {
  const usual = getCommand(id)!;
  return {
    id, titleNow: () => (rangeAlone() ? title : commandTitle(usual)), enabled: () => (rangeAlone() ? filled() : usual.enabled()),
    run: () => (rangeAlone() ? run : otherwise ?? usual.run)(),
  };
}

const list = (): NewCommand[] => [
  { id: 'zoom-in', run: () => view.zoomTo(view.pps * ZOOM_STEP) },
  { id: 'zoom-out', run: () => view.zoomTo(view.pps / ZOOM_STEP) },
  { id: 'zoom-fit', enabled: filled, run: () => view.fit() },
  orRange('delete', 'Delete range', act.cutOutRange, deleteChosen),
  orRange('delete-other', 'Delete range and leave a gap', liftRange),
  orRange('copy', 'Copy range', () => { if (copyRange()) toSystem(); }),
  orRange('cut', 'Cut range', () => { cutRange(); toSystem(); }),
  {
    id: 'tool-slip', title: 'Slip and slide tool', group: 'Timeline', keys: ['U'], icon: UnfoldHorizontal, words: 'trim tool move content source part of the file under clip between neighbours',
    enabled: () => !!getProject(), checked: () => useEditor.getState().tool === 'slip', run: () => setTool('slip'),
  },
  { id: 'move-by', title: 'Move edge or selection by a time, such as +2 or +12f', group: 'Editing', icon: Diff, words: 'nudge frames timecode type exact trim roll offset', enabled: canMoveBy, run: askMoveBy },
  {
    id: 'zoom-selection', title: 'Zoom to selection', group: 'Timeline', keys: ['Alt+Z'], icon: ScanLine, enabled: () => getSelectedItems().length > 0,
    run: () => { const items = getSelectedItems(); view.fitSpan(Math.min(...items.map((x) => x.start)), Math.max(...items.map((x) => x.end))); },
  },
  { id: 'select-forward', title: 'Select everything after the playhead', group: 'Editing', keys: ['Alt+A'], icon: ArrowRightToLine, enabled: filled, run: selectForward },
  { id: 'item-left', title: 'Select the item before', group: 'Timeline', keys: ['Shift+Alt+ArrowLeft'], repeat: true, enabled: filled, run: () => step('left') },
  { id: 'item-right', title: 'Select the item after', group: 'Timeline', keys: ['Shift+Alt+ArrowRight'], repeat: true, enabled: filled, run: () => step('right') },
  { id: 'item-up', title: 'Select the item on the track above', group: 'Timeline', keys: ['Shift+Alt+ArrowUp'], repeat: true, enabled: filled, run: () => step('up') },
  { id: 'item-down', title: 'Select the item on the track below', group: 'Timeline', keys: ['Shift+Alt+ArrowDown'], repeat: true, enabled: filled, run: () => step('down') },
  { id: 'skim', title: 'Preview what is under the pointer', group: 'Timeline', keys: ['Shift+K'], icon: MousePointer2, checked: () => skimming.get(), run: () => skimming.set((on) => !on) },
  { id: 'mute-items', title: 'Mute or unmute the sound', group: 'Clip', keys: ['Alt+M'], icon: VolumeX, titleNow: () => (act.targets().some((x) => !!(x.item as Clip).muted) ? 'Unmute' : 'Mute'), enabled: () => act.targets().some((x) => isFromFile(x.item)), run: () => toggleMuted(act.targets()) },
  { id: 'normalise-volume', title: NAMES.loudness, group: 'Clip', icon: AudioLines, words: 'normalise volume level equal', enabled: () => soundTargets().length > 0, run: () => normalise(soundTargets()) },
  { id: 'remove-silences', title: NAMES.pauses, group: 'Clip', icon: AudioWaveform, words: 'silences', enabled: () => soundTargets().length > 0, run: () => openDialog({ kind: 'silence', id: soundTargets()[0].id }) },
  { id: 'detect-beats', title: NAMES.beats, group: 'Clip', icon: Drum, enabled: () => soundTargets().length > 0, run: () => void detectBeatsOf(soundTargets()[0]) },
  { id: 'clip-speed', title: 'Set speed', group: 'Clip', icon: Gauge, enabled: () => act.targets().some((x) => !isStill(x.item)), run: () => openDialog({ kind: 'speed', id: act.targets().find((x) => !isStill(x.item))!.id }) },
  {
    id: 'smooth-slow', title: 'Smooth slow motion', group: 'Clip', icon: Waves, words: 'frame blending optical flow interpolate fluid in-between pictures slowmo', enabled: () => videosIn(act.targets()).length > 0,
    checked: () => { const videos = videosIn(act.targets()); return videos.length > 0 && videos.every((x) => isSmooth(x.item)); },
    run: () => { const videos = videosIn(act.targets()); setSmooth(videos.map((x) => x.id), !videos.every((x) => isSmooth(x.item))); },
  },
  ...SPEED_SHAPES.map((s): NewCommand => ({
    id: `speed-${s.id}`, title: shapeTitle(s), group: 'Clip', icon: Spline, words: 'ramp velocity time remapping changing speed slowmo',
    enabled: () => act.targets().some((x) => !isStill(x.item) && (!!s.points || isCurved(x.item))), run: () => { applyShape(act.targets().filter((x) => !isStill(x.item)).map((x) => x.id), s); },
  })),
  {
    id: 'blend-sound', title: 'Blend the sound at every cut', group: 'Clip', icon: AudioLines, words: 'audio crossfade cross fade smooth soften transition room tone',
    enabled: () => hardCuts().length > 0, run: () => { commit('Blend the sound at every cut', (p) => setTransition(p, hardCuts(), { type: SOUND_ONLY, duration: 0.2 })); },
  },
  { id: 'replace-media', title: 'Replace file', group: 'Clip', icon: Replace, enabled: () => { const x = one(); return !!x && isFromFile(x.item); }, run: () => openDialog({ kind: 'replace', id: one()!.id }) },
  { id: 'rename-item', title: 'Rename', group: 'Clip', keys: ['F2'], icon: Pencil, enabled: () => !!one(), run: () => openDialog({ kind: 'rename', id: one()!.id }) },
];

export const installTimelineCommands = (): (() => void) => registerCommands(list());
