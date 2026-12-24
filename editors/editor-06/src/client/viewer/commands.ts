// What the viewer adds to the keyboard, the menus and the command palette.
import { Camera, Contrast, Crop, Expand, FlipHorizontal2, FlipVertical2, Frame, Grid3x3, RotateCcw, RotateCw, Scan, Shrink, Type } from 'lucide-react';
import { projectFrames } from '@shared/timing';
import { registerCommands, type NewCommand } from '../edit/commands';
import { player } from '../engine/player';
import { getPrimaryItem, getProject } from '../state/store';
import { FILL, fitPictures, flip, pictures, placed, quarterTurn, resetPlacement, WHOLE } from './arrange';
import { applyCrop, croppable, startCrop } from './crop';
import { toggleFullScreen } from './fullscreen';
import { anyGuide, guides, toggleGuides } from './guides';
import { comparable, compareWhileHeld } from './plain';
import { downloadFrame, useSnapshot } from './snapshot';
import { startText, writeNewTitle } from './text';
import { viewer, zoomTo } from './view';

const hasProject = () => !!getProject();
const filled = () => { const p = getProject(); return !!p && projectFrames(p) > 0; };
const title = () => { const x = getPrimaryItem(); return x?.kind === 'title' ? x : undefined; };
const cropping = () => viewer().mode.type === 'crop';
const movable = () => placed().length > 0 || pictures().length > 0;

// The two flip icons are named after the axis they show, not after the direction of the flip.
const COMMANDS: NewCommand[] = [
  { id: 'full-screen', titleNow: () => (viewer().full ? 'Leave full screen' : 'Full screen'), checked: () => viewer().full, run: () => void toggleFullScreen() },
  { id: 'add-title', run: () => writeNewTitle() },
  { id: 'edit-text', title: 'Edit text', group: 'Clip', keys: ['Shift+Enter'], icon: Type, enabled: () => !!title(), run: () => { const x = title(); if (x) startText(x.id); } },
  { id: 'crop', title: 'Crop', group: 'Clip', keys: ['Alt+C'], icon: Crop, checked: cropping, enabled: () => cropping() || (!player.state.playing && !!croppable()), run: () => { const x = croppable(); if (cropping()) applyCrop(); else if (x) startCrop(x.id); } },
  { id: 'fit-frame', title: WHOLE, group: 'Clip', icon: Shrink, words: 'fit in frame contain letterbox', enabled: () => pictures().length > 0, run: () => fitPictures('contain') },
  { id: 'fill-frame', title: FILL, group: 'Clip', icon: Expand, words: 'cover crop zoom no borders', enabled: () => pictures().length > 0, run: () => fitPictures('cover') },
  { id: 'flip-sideways', title: 'Flip sideways', group: 'Clip', icon: FlipVertical2, enabled: movable, run: () => flip('flipX') },
  { id: 'flip-upside-down', title: 'Flip upside down', group: 'Clip', icon: FlipHorizontal2, enabled: movable, run: () => flip('flipY') },
  { id: 'quarter-turn', title: 'Rotate by 90°', group: 'Clip', icon: RotateCw, enabled: movable, run: quarterTurn },
  { id: 'reset-placement', title: 'Reset position and size', group: 'Clip', icon: RotateCcw, enabled: () => placed().length > 0, run: resetPlacement },
  { id: 'compare', title: 'Hold to see the picture without colour and effects', group: 'Clip', keys: ['Y'], icon: Contrast, enabled: () => comparable().length > 0, run: compareWhileHeld },
  { id: 'guides', title: 'Guides over the picture', group: 'Playback', keys: ['G'], icon: Grid3x3, enabled: hasProject, checked: () => { const g = guides.get(), p = getProject(); return g.shown && !!p && anyGuide(g, p); }, run: () => { const p = getProject(); if (p) toggleGuides(p); } },
  { id: 'viewer-fit', title: 'Fit the picture into the viewer', group: 'Playback', keys: ['Shift+1'], icon: Scan, enabled: hasProject, checked: () => viewer().zoom === 'fit', run: () => zoomTo('fit') },
  { id: 'viewer-100', title: 'Show the picture at 100 %', group: 'Playback', keys: ['Shift+2'], icon: Frame, enabled: hasProject, checked: () => viewer().zoom === 1, run: () => zoomTo(1) },
  { id: 'snapshot', title: 'Save this picture as a file', group: 'Playback', keys: ['Shift+P'], icon: Camera, enabled: () => filled() && !useSnapshot.getState().busy, run: () => void downloadFrame() },
];
export const installViewerCommands = (): (() => void) => registerCommands(COMMANDS);
