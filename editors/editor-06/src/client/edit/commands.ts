// Every action of the editor in one list. Keyboard, command palette, menus and tooltips all read from it.
import {
  AlignVerticalJustifyCenter, ArrowDownToLine, ArrowLeftToLine, ArrowRightToLine, ArrowUpToLine, AudioLines, Blend, BookmarkPlus, BoxSelect, Captions, ChevronsLeft, ChevronsRight,
  ClipboardPaste, Command as CommandIcon, Copy, CopyPlus, Crop, Download, Eraser, Eye, FastForward, FlagTriangleRight, FolderOpen, History, Import, Keyboard, Link, Link2, Magnet, Maximize,
  Mic, MousePointer2, MoveHorizontal, Paintbrush, Pause, Pin, Play, Redo2, Repeat, Rewind, Save, Scissors, Settings2, SkipBack, SkipForward, Slice, Snowflake, SquareDashed, StepBack, StepForward,
  Trash2, Type, Undo2, Ungroup, Unlink, Volume2, X, ZoomIn, ZoomOut, type LucideIcon,
} from 'lucide-react';
import { projectFrames } from '@shared/timing';
import type { Clip, Project, Title } from '@shared/types';
import { player } from '../engine/player';
import { saveNow } from '../state/save';
import { canRedo, canUndo, clearSelection, getMedia, getProject, getSelectedItems, notify, redo, selectAll, setRange, setTool, setUi, undo, useEditor } from '../state/store';
import * as act from './actions';
import { hasEdges } from './edge-actions';
import { keysFor, subscribeKeymap } from './keymap';
import { canLineUp, isLiningUp, LINE_UP_AND_LINK, lineUpSelection } from './line-up/action';
import * as ops from './ops';

export const GROUPS = ['Playback', 'Cutting', 'Editing', 'Clip', 'Add', 'Timeline', 'Project'] as const;
export type Group = (typeof GROUPS)[number];

export interface Command {
  id: string;
  /** "Split", in sentence case. */
  title: string;
  group: Group;
  /** The first one is shown, all of them work. */
  keys: string[];
  icon?: LucideIcon;
  enabled(): boolean;
  run(): void;
  /** Title for the present state: "Undo split". */
  titleNow?(): string;
  /** For switches: on or off. */
  checked?(): boolean;
  /** Holding the key repeats it. */
  repeat?: boolean;
  /** Also works while typing in a text field. */
  everywhere?: boolean;
  /** Other words people may search for. */
  words?: string;
}

const state = useEditor.getState;
const always = () => true;
const hasProject = () => !!getProject();
const hasSelection = () => state().selection.ids.length > 0;
const hasEdge = () => !!state().selection.edge;
const movable = () => hasSelection() || hasEdge();
const hasSomething = () => { const { selection: s } = state(); return !!(s.ids.length || s.transition || s.keyframe || s.marker); };
const filled = () => { const p = getProject(); return !!p && !ops.isEmptyProject(p); };
/** Buttons ask on every frame while playing; what only depends on the project is worked out once. */
function oncePer(ask: (p: Project) => boolean): () => boolean {
  const known = new WeakMap<Project, boolean>();
  return () => {
    const p = getProject();
    if (!p) return false;
    if (!known.has(p)) known.set(p, ask(p));
    return known.get(p)!;
  };
}
const clipTarget = () => { const [x] = act.targets(); return x?.kind === 'clip' ? x : undefined; };
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const held = new Set<string>();
/** J and L: again is faster, up to eight times. With K held they go frame by frame. */
function shuttle(dir: 1 | -1): void {
  const { playing, rate } = player.state;
  if (held.has(getCommand('pause')?.keys[0]?.toLowerCase() ?? '')) player.step(dir);
  else player.play(dir * (playing && Math.sign(rate) === dir ? Math.min(8, Math.abs(rate) * 2) : 1));
}
const second = () => Math.round(getProject()?.fps ?? 30);

const saved = (): string => {
  const { state: s, message } = state().save;
  if (s === 'offline') return `${message ?? 'The server does not answer.'} Your work is kept on this computer until it can be saved.`;
  if (s === 'conflict') return message ?? 'Decide first which version to keep.';
  return s === 'unsaved' && message ? `Not saved yet: ${message}` : 'Saved. Rushes saves every change by itself.';
};

type Def = Omit<Command, 'enabled'> & { enabled?: () => boolean };
const DEFS: Def[] = [
  // Playback
  { id: 'play', title: 'Play or pause', titleNow: () => (player.state.playing ? 'Pause' : 'Play'), group: 'Playback', keys: ['Space'], icon: Play, enabled: filled, run: () => player.toggle() },
  { id: 'play-back', title: 'Play backwards, again for faster', group: 'Playback', keys: ['J'], icon: Rewind, enabled: filled, run: () => shuttle(-1) },
  { id: 'pause', title: 'Pause', group: 'Playback', keys: ['K'], icon: Pause, enabled: filled, run: () => player.pause() },
  { id: 'play-forward', title: 'Play, again for faster', group: 'Playback', keys: ['L'], icon: FastForward, enabled: filled, run: () => shuttle(1) },
  { id: 'loop', title: 'Loop playback', group: 'Playback', keys: ['Shift+L'], icon: Repeat, enabled: hasProject, checked: () => player.state.loop, run: () => player.set({ loop: !player.state.loop }) },
  { id: 'mute', title: 'Mute preview', group: 'Playback', keys: ['Shift+M'], icon: Volume2, enabled: hasProject, checked: () => player.state.muted, run: () => player.set({ muted: !player.state.muted }) },
  { id: 'frame-back', title: 'One frame back', group: 'Playback', keys: ['ArrowLeft'], icon: StepBack, repeat: true, enabled: hasProject, run: () => player.step(-1) },
  { id: 'frame-forward', title: 'One frame forward', group: 'Playback', keys: ['ArrowRight'], icon: StepForward, repeat: true, enabled: hasProject, run: () => player.step(1) },
  { id: 'second-back', title: 'One second back', group: 'Playback', keys: ['Shift+ArrowLeft'], icon: ChevronsLeft, repeat: true, enabled: hasProject, run: () => player.step(-second()) },
  { id: 'second-forward', title: 'One second forward', group: 'Playback', keys: ['Shift+ArrowRight'], icon: ChevronsRight, repeat: true, enabled: hasProject, run: () => player.step(second()) },
  { id: 'go-start', title: 'Go to start', group: 'Playback', keys: ['Home'], icon: ArrowLeftToLine, enabled: hasProject, run: () => player.seek(0) },
  { id: 'go-end', title: 'Go to end', group: 'Playback', keys: ['End'], icon: ArrowRightToLine, enabled: filled, run: () => { const p = getProject(); if (p) player.seek(projectFrames(p)); } },
  { id: 'previous-cut', title: 'Previous cut', group: 'Playback', keys: ['ArrowUp'], icon: SkipBack, repeat: true, enabled: filled, run: () => act.jump('edit', -1) },
  { id: 'next-cut', title: 'Next cut', group: 'Playback', keys: ['ArrowDown'], icon: SkipForward, repeat: true, enabled: filled, run: () => act.jump('edit', 1) },
  { id: 'previous-marker', title: 'Previous marker', group: 'Playback', keys: ['Shift+ArrowUp'], repeat: true, enabled: () => !!getProject()?.markers?.length, run: () => act.jump('marker', -1) },
  { id: 'next-marker', title: 'Next marker', group: 'Playback', keys: ['Shift+ArrowDown'], repeat: true, enabled: () => !!getProject()?.markers?.length, run: () => act.jump('marker', 1) },
  { id: 'previous-keyframe', title: 'Previous keyframe', group: 'Playback', keys: ['Alt+ArrowLeft'], repeat: true, enabled: hasSelection, run: () => act.jump('keyframe', -1) },
  { id: 'next-keyframe', title: 'Next keyframe', group: 'Playback', keys: ['Alt+ArrowRight'], repeat: true, enabled: hasSelection, run: () => act.jump('keyframe', 1) },
  { id: 'full-screen', title: 'Full screen', group: 'Playback', keys: ['F'], icon: Maximize, enabled: hasProject, run: later },

  // Cutting
  { id: 'split', title: 'Split', group: 'Cutting', keys: ['S', 'Mod+B'], icon: Scissors, enabled: () => act.underPlayhead().length > 0, run: () => act.splitHere() },
  { id: 'split-all', title: 'Split all tracks', group: 'Cutting', keys: ['Shift+S', 'Shift+Mod+B'], icon: Slice, enabled: () => act.underPlayhead().length > 0, run: () => act.splitHere(true) },
  { id: 'trim-start', title: 'Trim start to playhead', group: 'Cutting', keys: ['Q'], icon: ArrowLeftToLine, enabled: act.canTrimHere, run: () => act.trimHere('start') },
  { id: 'trim-end', title: 'Trim end to playhead', group: 'Cutting', keys: ['W'], icon: ArrowRightToLine, enabled: act.canTrimHere, run: () => act.trimHere('end') },
  { id: 'previous-edge', title: 'Select the edge before', group: 'Cutting', keys: ['Alt+ArrowUp'], icon: ArrowLeftToLine, repeat: true, enabled: hasEdges, words: 'previous edit point cut trim roll', run: () => act.stepEdge(-1) },
  { id: 'next-edge', title: 'Select the edge after', group: 'Cutting', keys: ['Alt+ArrowDown'], icon: ArrowRightToLine, repeat: true, enabled: hasEdges, words: 'next edit point cut trim roll', run: () => act.stepEdge(1) },
  { id: 'extend-edge', title: 'Extend edge to playhead', group: 'Cutting', keys: ['Shift+E'], icon: MoveHorizontal, enabled: hasEdges, words: 'extend edit roll trim cut nearest', run: act.extendEdgeHere },
  { id: 'delete', title: 'Delete', group: 'Cutting', keys: ['Backspace', 'Delete'], icon: Trash2, enabled: hasSomething, run: () => act.deleteSelection() },
  {
    id: 'delete-other', title: 'Delete and leave a gap', titleNow: () => (state().ui.magnet ? 'Delete and leave a gap' : 'Delete and close the gap'),
    group: 'Cutting', keys: ['Shift+Backspace', 'Shift+Delete'], icon: Eraser, enabled: hasSelection, run: () => act.deleteSelection(true),
  },
  { id: 'close-gaps', title: 'Close all gaps', group: 'Cutting', keys: [], icon: AlignVerticalJustifyCenter, enabled: oncePer((p) => ops.hasGaps(p, { media: getMedia, magnet: true })), run: act.closeAllGaps },
  { id: 'range-in', title: 'Set in point', group: 'Cutting', keys: ['I'], icon: ArrowRightToLine, enabled: hasProject, run: () => act.markRange('in') },
  { id: 'range-out', title: 'Set out point', group: 'Cutting', keys: ['O'], icon: ArrowLeftToLine, enabled: hasProject, run: () => act.markRange('out') },
  { id: 'range-clear', title: 'Clear in and out points', group: 'Cutting', keys: ['X'], icon: X, enabled: () => !!state().range, run: () => setRange(null) },
  { id: 'range-selection', title: 'In and out points around selection', group: 'Cutting', keys: ['Shift+X'], icon: SquareDashed, enabled: () => act.targets().length > 0, run: act.rangeAroundSelection },
  { id: 'range-play', title: 'Play from in to out point', group: 'Cutting', keys: ['Shift+Space'], icon: Play, enabled: () => !!state().range, run: act.playRange },
  { id: 'range-delete', title: 'Cut out what is between in and out point', group: 'Cutting', keys: ['Mod+Backspace', 'Mod+Delete'], icon: Scissors, enabled: () => !!state().range && filled(), run: act.cutOutRange },
  { id: 'range-keep', title: 'Keep only this part', group: 'Cutting', keys: [], icon: Crop, words: 'keep only range between in and out point crop trim remove everything else rest short', enabled: () => !!state().range && filled(), run: act.keepOnlyRange },

  // Editing
  { id: 'undo', title: 'Undo', titleNow: () => (canUndo() ? `Undo ${lower(state().history[state().historyIndex].label)}` : 'Undo'), group: 'Editing', keys: ['Mod+Z'], icon: Undo2, repeat: true, enabled: () => canUndo() || !!state().gesture, run: undo },
  { id: 'redo', title: 'Redo', titleNow: () => (canRedo() ? `Redo ${lower(state().history[state().historyIndex + 1].label)}` : 'Redo'), group: 'Editing', keys: ['Shift+Mod+Z', 'Mod+Y'], icon: Redo2, repeat: true, enabled: () => canRedo(), run: redo },
  { id: 'cut', title: 'Cut', group: 'Editing', keys: ['Mod+X'], icon: Scissors, enabled: hasSelection, run: () => { act.cutSelection(); toSystem(); } },
  { id: 'copy', title: 'Copy', group: 'Editing', keys: ['Mod+C'], icon: Copy, enabled: hasSelection, run: () => { act.copySelection(); toSystem(); } },
  { id: 'paste', title: 'Paste', group: 'Editing', keys: ['Mod+V'], icon: ClipboardPaste, enabled: () => !!state().clipboard && hasProject(), run: () => act.paste() },
  { id: 'paste-attributes', title: 'Paste attributes', group: 'Editing', keys: ['Shift+Mod+V'], icon: Paintbrush, enabled: () => !!state().copiedStyle && hasSelection(), run: () => act.pasteStyle() },
  { id: 'duplicate', title: 'Duplicate', group: 'Editing', keys: ['Mod+D'], icon: CopyPlus, enabled: hasSelection, run: act.duplicateSelection },
  { id: 'select-all', title: 'Select all', group: 'Editing', keys: ['Mod+A'], icon: BoxSelect, enabled: filled, run: selectAll },
  { id: 'select-none', title: 'Select nothing', group: 'Editing', keys: ['Shift+Mod+A'], enabled: () => hasSomething() || hasEdge(), run: clearSelection },
  { id: 'cancel', title: 'Cancel or select nothing', group: 'Editing', keys: ['Escape'], enabled: () => hasSomething() || hasEdge() || state().tool !== 'select' || !!state().gesture, run: act.stepBack },
  { id: 'nudge-back', title: 'Move edge or selection one frame back', group: 'Editing', keys: ['comma'], repeat: true, enabled: movable, words: 'nudge trim roll cut earlier', run: () => act.nudgeSelection(-1) },
  { id: 'nudge-forward', title: 'Move edge or selection one frame forward', group: 'Editing', keys: ['period'], repeat: true, enabled: movable, words: 'nudge trim roll cut later', run: () => act.nudgeSelection(1) },
  { id: 'nudge-back-10', title: 'Move edge or selection ten frames back', group: 'Editing', keys: ['Shift+comma'], repeat: true, enabled: movable, words: 'nudge trim roll cut earlier', run: () => act.nudgeSelection(-10) },
  { id: 'nudge-forward-10', title: 'Move edge or selection ten frames forward', group: 'Editing', keys: ['Shift+period'], repeat: true, enabled: movable, words: 'nudge trim roll cut later', run: () => act.nudgeSelection(10) },

  // Clip
  { id: 'toggle', title: 'Turn on or off', group: 'Clip', keys: ['V'], icon: Eye, titleNow: () => (act.targets().some((x) => !x.item.disabled) ? 'Turn off' : 'Turn on'), enabled: () => act.targets().length > 0, run: act.toggleSelection },
  { id: 'detach-audio', title: 'Detach audio', group: 'Clip', keys: ['D'], icon: Unlink, enabled: () => act.targets().some(hasOwnSound), run: act.detachSound },
  { id: 'reattach-audio', title: 'Reattach audio', group: 'Clip', keys: ['Shift+D'], icon: Link, enabled: () => act.targets().some((x) => !!x.item.group), run: act.reattachSound },
  { id: 'line-up', title: 'Line up by sound', group: 'Clip', keys: [], icon: AudioLines, words: 'sync synchronise synchronize align match waveform clap external microphone recorder second camera multicam', enabled: () => canLineUp() && !isLiningUp(), run: () => void lineUpSelection(false) },
  { id: 'line-up-link', title: LINE_UP_AND_LINK, group: 'Clip', keys: [], icon: AudioLines, words: 'sync synchronise synchronize merge replace sound audio external microphone recorder link', enabled: () => canLineUp() && !isLiningUp(), run: () => void lineUpSelection(true) },
  { id: 'freeze', title: 'Freeze frame', group: 'Clip', keys: ['Shift+F'], icon: Snowflake, enabled: () => !!act.freezable() && !act.isFreezing(), run: () => void act.freezeHere() },
  { id: 'reverse', title: 'Play in reverse', group: 'Clip', keys: ['Shift+R'], icon: Rewind, enabled: () => act.targets().some((x) => x.kind !== 'title' && getMedia((x.item as Clip).mediaId)?.type !== 'image'), run: act.reverseSelection },
  { id: 'clip-earlier', title: 'Move clip before the previous one', group: 'Clip', keys: ['Mod+ArrowLeft'], icon: ArrowLeftToLine, repeat: true, enabled: () => !!clipTarget(), run: () => act.moveSelectedClip(-1) },
  { id: 'clip-later', title: 'Move clip behind the next one', group: 'Clip', keys: ['Mod+ArrowRight'], icon: ArrowRightToLine, repeat: true, enabled: () => !!clipTarget(), run: () => act.moveSelectedClip(1) },
  { id: 'bring-forward', title: 'Bring forward', group: 'Clip', keys: ['Mod+ArrowUp'], icon: ArrowUpToLine, enabled: isUpper, run: () => act.arrangeSelection('forward') },
  { id: 'send-backward', title: 'Send backward', group: 'Clip', keys: ['Mod+ArrowDown'], icon: ArrowDownToLine, enabled: isUpper, run: () => act.arrangeSelection('backward') },
  { id: 'bring-front', title: 'Bring to front', group: 'Clip', keys: ['Shift+Mod+ArrowUp'], enabled: isUpper, run: () => act.arrangeSelection('front') },
  { id: 'send-back', title: 'Send to back', group: 'Clip', keys: ['Shift+Mod+ArrowDown'], enabled: isUpper, run: () => act.arrangeSelection('back') },
  {
    id: 'pin', title: 'Stay in place', group: 'Clip', keys: ['Alt+P'], icon: Pin, words: 'pin music background fixed lock time do not move ripple',
    enabled: () => act.pinnable().length > 0, checked: () => { const items = act.pinnable(); return items.length > 0 && items.every((x) => !!(x.item as Title).pinned); }, run: act.togglePinned,
  },
  { id: 'link', title: 'Link', group: 'Clip', keys: ['Mod+G'], icon: Link2, enabled: () => state().selection.ids.length > 1, run: act.linkSelection },
  { id: 'unlink', title: 'Unlink', group: 'Clip', keys: ['Shift+Mod+G'], icon: Ungroup, enabled: () => getSelectedItems().some((x) => !!x.item.group), run: act.unlinkSelection },

  // Add
  { id: 'import', title: 'Import files', group: 'Add', keys: ['Mod+I'], icon: Import, run: later },
  { id: 'add-title', title: 'Add title', group: 'Add', keys: ['T'], icon: Type, enabled: hasProject, run: () => act.addTitleHere() },
  { id: 'add-transition', title: 'Add transition at the nearest cut', group: 'Add', keys: ['Shift+T'], icon: Blend, enabled: oncePer((p) => ops.cutClipIds(p).length > 0), run: () => act.addTransitionHere() },
  { id: 'add-marker', title: 'Add marker', group: 'Add', keys: ['M'], icon: BookmarkPlus, enabled: hasProject, run: () => act.addMarkerHere() },
  { id: 'add-chapter', title: 'Add chapter', group: 'Add', keys: ['Shift+C'], icon: FlagTriangleRight, enabled: hasProject, run: () => act.addMarkerHere(true) },
  { id: 'record', title: 'Record voice', group: 'Add', keys: ['R'], icon: Mic, enabled: hasProject, run: later },
  { id: 'captions', title: 'Captions', group: 'Add', keys: ['C'], icon: Captions, enabled: hasProject, run: later },

  // Timeline
  { id: 'tool-select', title: 'Select tool', group: 'Timeline', keys: ['A'], icon: MousePointer2, enabled: hasProject, checked: () => state().tool === 'select', run: () => setTool('select') },
  { id: 'tool-blade', title: 'Blade tool', group: 'Timeline', keys: ['B'], icon: Slice, enabled: hasProject, checked: () => state().tool === 'blade', run: () => setTool('blade') },
  { id: 'snapping', title: 'Snapping', group: 'Timeline', keys: ['N'], icon: AlignVerticalJustifyCenter, checked: () => state().ui.snapping, run: () => setUi({ snapping: !state().ui.snapping }) },
  { id: 'magnet', title: 'Magnet: clips close up by themselves', group: 'Timeline', keys: ['Shift+N'], icon: Magnet, checked: () => state().ui.magnet, run: () => setUi({ magnet: !state().ui.magnet }) },
  { id: 'linked', title: 'Select linked items together', group: 'Timeline', keys: [], icon: Link2, checked: () => state().ui.linked, run: () => setUi({ linked: !state().ui.linked }) },
  { id: 'follow', title: 'Timeline follows the playhead', group: 'Timeline', keys: [], icon: MoveHorizontal, checked: () => state().ui.follow, run: () => setUi({ follow: !state().ui.follow }) },
  { id: 'zoom-in', title: 'Zoom in', group: 'Timeline', keys: ['plus'], icon: ZoomIn, repeat: true, enabled: hasProject, run: later },
  { id: 'zoom-out', title: 'Zoom out', group: 'Timeline', keys: ['minus'], icon: ZoomOut, repeat: true, enabled: hasProject, run: later },
  { id: 'zoom-fit', title: 'Show the whole video', group: 'Timeline', keys: ['Shift+Z'], icon: MoveHorizontal, enabled: hasProject, run: later },

  // Project
  { id: 'save', title: 'Save', group: 'Project', keys: ['Mod+S'], icon: Save, everywhere: true, enabled: hasProject, run: () => { saveNow(); notify({ kind: 'info', text: saved(), key: 'saved' }); } },
  { id: 'export', title: 'Export video', group: 'Project', keys: ['Mod+E'], icon: Download, everywhere: true, enabled: filled, run: later },
  { id: 'project-settings', title: 'Project settings', group: 'Project', keys: ['Mod+comma'], icon: Settings2, enabled: hasProject, run: later },
  { id: 'versions', title: 'Earlier versions', group: 'Project', keys: [], icon: History, enabled: hasProject, run: later },
  { id: 'projects', title: 'All projects', group: 'Project', keys: [], icon: FolderOpen, run: later },
  { id: 'commands', title: 'Search commands', group: 'Project', keys: ['Mod+K'], icon: CommandIcon, everywhere: true, run: later },
  { id: 'shortcuts', title: 'Keyboard shortcuts', group: 'Project', keys: ['?'], icon: Keyboard, run: later },
];

/** Stands for the `run` of commands that belong to a part of the interface. They exist once that part registers them. */
function later(): void {}
function hasOwnSound(x: ops.Placed): boolean { return (x.kind === 'clip' || x.kind === 'overlay') && !!getMedia((x.item as Clip).mediaId)?.hasAudio && !(x.item as Clip).muted; }
function isUpper(): boolean { const [x] = getSelectedItems(); return x?.kind === 'overlay' || x?.kind === 'title'; }
/** Copies from a menu do not come with a clipboard event. Not every browser allows this; pasting here works anyway. */
function toSystem(): void { void navigator.clipboard?.writeText(act.clipboardText()).catch(() => {}); }

// ---------------------------------------------------------------- registry

const place = new Map(DEFS.map((d, i) => [d.id, i]));
/** The last entry of each list counts, so a part of the interface can replace a command while it is on screen. */
const registry = new Map<string, Command[]>(DEFS.filter((d) => d.run !== later).map((d) => [d.id, [{ enabled: always, ...d }]]));
let listed: Command[] | null = null;
const listeners = new Set<() => void>();
/** Commands with the keys people chose. */
const keyed = new Map<string, Command>();
const changed = () => { listed = null; keyed.clear(); listeners.forEach((fn) => fn()); };
subscribeKeymap(changed);

export type NewCommand = Pick<Command, 'id' | 'run'> & Partial<Command>;
/**
 * Adds commands that belong to a part of the interface. For the known ones (export, commands, shortcuts, full-screen,
 * zoom-in, zoom-out, zoom-fit, import, record, captions, project-settings, versions, projects) id and run are enough; others
 * need at least a title and a group. Registering an id again replaces it. Returns a function that takes them back.
 */
export function registerCommands(list: NewCommand[]): () => void {
  const added = list.map((c): Command => {
    const known: Partial<Command> | undefined = registry.get(c.id)?.at(-1) ?? DEFS[place.get(c.id) ?? -1];
    return { title: c.id, group: 'Project', keys: [], enabled: always, ...known, ...c };
  });
  for (const c of added) registry.set(c.id, [...(registry.get(c.id) ?? []), c]);
  changed();
  return () => {
    for (const c of added) {
      const left = (registry.get(c.id) ?? []).filter((x) => x !== c);
      if (left.length) registry.set(c.id, left); else registry.delete(c.id);
    }
    changed();
  };
}
/** Everything that can be done now or later, in the order of the shortcuts window. */
export function commands(): Command[] {
  listed ??= [...registry.keys()].map((id) => getCommand(id)!)
    .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity) || 0);
  return listed;
}
export function getCommand(id: string): Command | undefined {
  const known = keyed.get(id), c = known ?? registry.get(id)?.at(-1);
  if (known || !c) return c;
  const keys = keysFor(id, c.keys), out = keys === c.keys ? c : { ...c, keys };
  keyed.set(id, out);
  return out;
}
export const commandTitle = (c: Command): string => c.titleNow?.() ?? c.title;
/** Runs a command if it exists and makes sense now. */
export function runCommand(id: string): boolean {
  const c = getCommand(id);
  if (!c?.enabled()) return false;
  c.run();
  return true;
}
/** Called when commands come or go. */
export const subscribeCommands = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export { held as heldKeys };
export { keysLabel, matchesKey } from './keys';
export { installShortcuts } from './shortcuts';
export { useCommand, type CommandView } from './use-command';
