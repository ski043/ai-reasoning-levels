import { cursor, player, projectLength } from '../engine/index.ts';
import { isMac, isTyping } from '../lib/util.ts';
import { reveal, zoomBy, zoomToFit } from '../timeline/view.ts';
import * as act from './actions.ts';
import { camerasFromSelection, partHere, showCamera, showCameras } from './cameras.ts';
import { cancelDrag, isDragging, openDialog, redo, store, toast, undo, type State } from './editor.ts';
import { followSelected, markInClip, stopMarking } from './following.ts';
import { saveDesign, saveLook } from './saved.ts';
import { flush } from './saving.ts';
import { startZoom } from './zooming.ts';

/** Every command with its keys. Shortcuts, menus, the palette and the help window all read this list. */

export type CommandGroup = 'Play' | 'Cut' | 'Edit' | 'Clip' | 'Add' | 'Timeline' | 'Project';

export interface Command {
  id: string;
  label: string;
  group: CommandGroup;
  /** Other words people look for it with. */
  also?: string;
  /** `mod` is ⌘ on a Mac and Ctrl elsewhere. The first one is shown in menus. */
  keys?: readonly string[];
  /** Holding the key repeats it. */
  repeats?: boolean;
  run: () => void;
  enabled?: (s: State) => boolean;
}

const selected = (s: State): boolean => s.selection.size > 0;
const something = (s: State): boolean => s.selection.size > 0 || s.cut !== null;
const flip = (key: 'magnet' | 'link' | 'snap' | 'skim' | 'loop' | 'guides', on: string, off: string) => (): void => {
  const value = !store.get()[key];
  store.set({ [key]: value });
  toast(value ? on : off, 'info', undefined, 1.6);
};

export const COMMANDS: readonly Command[] = [
  { id: 'play', label: 'Play or pause', group: 'Play', keys: ['space'], run: () => player.toggle() },
  { id: 'faster', label: 'Play, faster with every press', group: 'Play', keys: ['l'], run: () => player.shuttle(1) },
  { id: 'stop', label: 'Pause', group: 'Play', keys: ['k'], run: () => player.pause() },
  { id: 'backwards', label: 'Play backwards, faster with every press', group: 'Play', keys: ['j'], run: () => player.shuttle(-1) },
  { id: 'back', label: 'One frame back', group: 'Play', keys: ['left'], repeats: true, run: () => { player.step(-1); reveal(cursor.value); } },
  { id: 'forward', label: 'One frame forward', group: 'Play', keys: ['right'], repeats: true, run: () => { player.step(1); reveal(cursor.value); } },
  { id: 'back10', label: 'Ten frames back', group: 'Play', keys: ['shift+left'], repeats: true, run: () => { player.step(-10); reveal(cursor.value); } },
  { id: 'forward10', label: 'Ten frames forward', group: 'Play', keys: ['shift+right'], repeats: true, run: () => { player.step(10); reveal(cursor.value); } },
  { id: 'previous', label: 'To the previous cut', group: 'Play', keys: ['up'], repeats: true, run: () => act.jump(-1) },
  { id: 'next', label: 'To the next cut', group: 'Play', keys: ['down'], repeats: true, run: () => act.jump(1) },
  { id: 'start', label: 'To the start', group: 'Play', keys: ['home', 'mod+up'], run: () => (store.get().source ? player.seek(0) : act.goTo(0)) },
  { id: 'end', label: 'To the end', group: 'Play', keys: ['end', 'mod+down'], run: () => (store.get().source ? player.seek(player.duration) : act.goTo(projectLength())) },
  { id: 'loop', label: 'Loop playback', group: 'Play', keys: ['shift+l'], run: flip('loop', 'Loop is on', 'Loop is off') },
  { id: 'mute-preview', label: 'Mute the preview', group: 'Play', keys: ['shift+m'], run: () => { const { volume, muted } = player.state.get(); player.setVolume(volume, !muted); } },
  { id: 'cameras', label: 'Show or hide all cameras of a scene', group: 'Play', also: 'multicam multi-camera angles', keys: ['shift+k'], run: () => showCameras() },
  { id: 'fullscreen', label: 'Full screen preview', group: 'Play', keys: ['f'], run: () => { window.dispatchEvent(new Event('kerf:fullscreen')); } },

  { id: 'split', label: 'Split at the playhead', group: 'Cut', also: 'cut razor blade', keys: ['s', 'mod+b'], run: act.split },
  { id: 'split-all', label: 'Split all tracks', group: 'Cut', keys: ['shift+s', 'mod+shift+b'], run: act.splitAll },
  { id: 'trim-start', label: 'Trim the start to the playhead', group: 'Cut', keys: ['q', '['], run: () => act.trimTo('start') },
  { id: 'trim-end', label: 'Trim the end to the playhead', group: 'Cut', keys: ['w', ']'], run: () => act.trimTo('end') },
  { id: 'delete', label: 'Delete', group: 'Cut', also: 'remove ripple', keys: ['backspace', 'delete'], run: () => act.removeSelection(), enabled: (s) => something(s) || (s.range.from !== null && s.range.to !== null) },
  { id: 'lift', label: 'Delete and leave a gap', group: 'Cut', also: 'remove', keys: ['shift+backspace', 'shift+delete'], run: () => act.removeSelection(true), enabled: selected },
  { id: 'mark-in', label: 'Mark the start of a range', group: 'Cut', keys: ['i'], run: () => act.mark('from') },
  { id: 'mark-out', label: 'Mark the end of a range', group: 'Cut', keys: ['o'], run: () => act.mark('to') },
  { id: 'mark-clip', label: 'Mark the selection as range', group: 'Cut', keys: ['x'], run: act.markSelection },
  { id: 'mark-clear', label: 'Clear the range', group: 'Cut', keys: ['alt+x'], run: act.clearMarks, enabled: (s) => s.range.from !== null || s.range.to !== null },
  { id: 'remove-range', label: 'Delete the marked range', group: 'Cut', keys: ['mod+backspace', 'mod+delete'], run: act.removeRange, enabled: (s) => s.range.from !== null && s.range.to !== null },
  { id: 'close-gaps', label: 'Close all gaps', group: 'Cut', also: 'ripple remove empty', run: act.closeGaps },
  { id: 'join', label: 'Join parts that were cut', group: 'Cut', also: 'merge unsplit through edit', keys: ['shift+j'], run: act.join },
  { id: 'soften', label: 'Soften jump cuts: closer on every second part', group: 'Cut', also: 'punch in zoom', run: () => act.softenCuts() },
  { id: 'silence', label: 'Cut out silent parts…', group: 'Cut', also: 'pauses jump cuts gaps remove silence', run: () => { const e = act.targets()[0]; if (e) openDialog({ kind: 'silence', id: e.id }); else toast('Select a clip with speech first.'); } },

  { id: 'undo', label: 'Undo', group: 'Edit', keys: ['mod+z'], repeats: true, run: undo, enabled: (s) => s.past.length > 0 },
  { id: 'redo', label: 'Redo', group: 'Edit', keys: ['mod+shift+z', 'mod+y'], repeats: true, run: redo, enabled: (s) => s.future.length > 0 },
  { id: 'cut', label: 'Cut', group: 'Edit', keys: ['mod+x'], run: act.cutOut, enabled: selected },
  { id: 'copy', label: 'Copy', group: 'Edit', keys: ['mod+c'], run: act.copy, enabled: selected },
  { id: 'paste', label: 'Paste at the playhead', group: 'Edit', keys: ['mod+v'], run: act.paste, enabled: (s) => s.clipboard.length > 0 },
  { id: 'paste-style', label: 'Paste style', group: 'Edit', keys: ['mod+alt+v', 'mod+shift+v'], run: act.pasteLook, enabled: (s) => s.clipboard.length > 0 && selected(s) },
  { id: 'save-design', label: 'Save the selection for all projects…', group: 'Edit', also: 'template preset', keys: ['mod+shift+s'], run: saveDesign, enabled: selected },
  { id: 'save-look', label: 'Save the look of the clip for all projects…', group: 'Clip', also: 'template preset', run: saveLook, enabled: selected },
  { id: 'duplicate', label: 'Duplicate', group: 'Edit', keys: ['mod+d'], run: act.duplicate, enabled: selected },
  { id: 'group', label: 'Group', group: 'Edit', keys: ['mod+g'], run: act.group, enabled: (s) => s.selection.size > 1 },
  { id: 'ungroup', label: 'Ungroup', group: 'Edit', keys: ['mod+shift+g'], run: act.ungroup, enabled: selected },
  { id: 'select-all', label: 'Select everything', group: 'Edit', keys: ['mod+a'], run: act.selectAll },
  { id: 'select-forward', label: 'Select everything after the playhead', group: 'Edit', keys: ['shift+a'], run: act.selectForward },
  { id: 'select-none', label: 'Deselect', group: 'Edit', keys: ['mod+shift+a'], run: act.selectNone, enabled: something },
  { id: 'nudge-back', label: 'Move the selection one frame earlier', group: 'Edit', keys: ['alt+left', ','], repeats: true, run: () => act.nudge(-1) },
  { id: 'nudge-forward', label: 'Move the selection one frame later', group: 'Edit', keys: ['alt+right', '.'], repeats: true, run: () => act.nudge(1) },
  { id: 'nudge-back10', label: 'Move the selection ten frames earlier', group: 'Edit', keys: ['shift+alt+left', 'shift+,'], repeats: true, run: () => act.nudge(-10) },
  { id: 'nudge-forward10', label: 'Move the selection ten frames later', group: 'Edit', keys: ['shift+alt+right', 'shift+.'], repeats: true, run: () => act.nudge(10) },

  { id: 'disable', label: 'Turn the clip off or on', group: 'Clip', keys: ['v'], run: act.toggleDisabled, enabled: selected },
  { id: 'mute', label: 'Mute the clip', group: 'Clip', keys: ['shift+v'], run: act.toggleMuted, enabled: selected },
  { id: 'detach', label: 'Detach audio', group: 'Clip', also: 'separate unlink sound', keys: ['shift+d'], run: act.detachAudio, enabled: selected },
  { id: 'fit-music', label: 'Make the music as long as the video', group: 'Clip', also: 'loop extend shorten song', keys: ['shift+u'], run: () => void act.fitMusic() },
  { id: 'match-sound', label: 'Line up recordings by their sound', group: 'Clip', also: 'sync synchronise microphone clap', keys: ['shift+y'], run: () => void act.matchSound() },
  { id: 'use-cameras', label: 'Use the selection as cameras of one scene', group: 'Clip', also: 'multicam multi-camera angles sync synchronise microphone', keys: ['alt+c'], run: () => void camerasFromSelection() },
  { id: 'freeze', label: 'Freeze frame', group: 'Clip', also: 'still picture hold', keys: ['shift+f'], run: () => void act.freeze() },
  { id: 'reverse', label: 'Play the clip backwards', group: 'Clip', keys: ['shift+r'], run: act.toggleReverse, enabled: selected },
  { id: 'steady', label: 'Stabilise the shot', group: 'Clip', also: 'stabilize stabilizer shake shaky', run: act.toggleSteady, enabled: selected },
  { id: 'follow', label: 'Follow something in the picture…', group: 'Clip', also: 'track tracking motion attach pin', keys: ['y'], run: followSelected },
  { id: 'hide', label: 'Hide a face or something else…', group: 'Clip', also: 'blur censor pixelate mosaic number plate', keys: ['shift+h'], run: () => markInClip('hide') },
  { id: 'hold', label: 'Let the camera follow something…', group: 'Clip', also: 'track tracking reframe centre center', keys: ['shift+c'], run: () => markInClip('hold') },
  { id: 'closer', label: 'Zoom in on a part of the picture…', group: 'Clip', also: 'punch ken burns pan crop', keys: ['z'], run: startZoom },
  { id: 'replace', label: 'Replace the file of the clip…', group: 'Clip', also: 'swap relink exchange', keys: ['shift+e'], run: act.askReplace, enabled: selected },
  { id: 'lift-up', label: 'Move above the main track, or back', group: 'Clip', also: 'overlay layer picture in picture', keys: ['shift+up', 'shift+down'], run: act.liftOrDrop, enabled: selected },
  { id: 'half', label: 'Half speed', group: 'Clip', also: 'slow motion', run: () => act.setSpeed(0.5), enabled: selected },
  { id: 'normal', label: 'Normal speed', group: 'Clip', run: () => act.setSpeed(1), enabled: selected },
  { id: 'double', label: 'Double speed', group: 'Clip', also: 'fast speed up', run: () => act.setSpeed(2), enabled: selected },
  { id: 'dissolve', label: 'Add a dissolve', group: 'Clip', also: 'crossfade fade transition', keys: ['mod+t'], run: () => act.applyTransition('dissolve') },
  { id: 'dissolve-all', label: 'Add a dissolve to every cut', group: 'Clip', also: 'crossfade fade transition', run: () => act.transitionEverywhere('dissolve') },

  { id: 'import', label: 'Import files…', group: 'Add', also: 'upload add media video photo open', keys: ['mod+i'], run: () => void act.pickFiles() },
  { id: 'title', label: 'Add a title', group: 'Add', also: 'text', keys: ['t'], run: () => store.set({ typing: act.addTitle() }) },
  { id: 'caption', label: 'Add a caption', group: 'Add', also: 'subtitle', keys: ['c'], run: () => act.addCue() },
  { id: 'marker', label: 'Add or remove a marker', group: 'Add', also: 'note', keys: ['m'], run: () => act.addMarker() },
  { id: 'chapter', label: 'Add a chapter', group: 'Add', keys: ['alt+m'], run: () => { const id = act.addMarker(undefined, true); if (!player.state.get().playing) window.dispatchEvent(new CustomEvent('kerf:marker', { detail: id })); } },
  { id: 'adjustment', label: 'Add an adjustment layer', group: 'Add', run: () => act.addAdjustment({ color: {} }) },
  { id: 'voice', label: 'Record a voice-over…', group: 'Add', also: 'microphone narration voiceover', keys: ['r'], run: () => openDialog({ kind: 'record', what: 'voice' }) },
  { id: 'camera', label: 'Record the camera…', group: 'Add', also: 'webcam', run: () => openDialog({ kind: 'record', what: 'camera' }) },
  { id: 'screen', label: 'Record the screen…', group: 'Add', also: 'screencast capture', run: () => openDialog({ kind: 'record', what: 'screen' }) },

  { id: 'tool-select', label: 'Select tool', group: 'Timeline', keys: ['a', '1'], run: () => store.set({ tool: 'select' }) },
  { id: 'tool-trim', label: 'Trim tool', group: 'Timeline', keys: ['2'], run: () => store.set({ tool: 'trim' }) },
  { id: 'tool-blade', label: 'Blade tool', group: 'Timeline', keys: ['b', '3'], run: () => store.set({ tool: store.get().tool === 'blade' ? 'select' : 'blade' }) },
  { id: 'tool-hand', label: 'Hand tool', group: 'Timeline', keys: ['h', '4'], run: () => store.set({ tool: 'hand' }) },
  { id: 'zoom-in', label: 'Zoom in', group: 'Timeline', keys: ['=', '+', 'mod+=', 'mod++'], repeats: true, run: () => zoomBy(1.35) },
  { id: 'zoom-out', label: 'Zoom out', group: 'Timeline', keys: ['-', 'mod+-'], repeats: true, run: () => zoomBy(1 / 1.35) },
  { id: 'zoom-fit', label: 'Fit everything into the window', group: 'Timeline', keys: ['shift+z', '0'], run: zoomToFit },
  { id: 'magnet', label: 'Magnet for the main track', group: 'Timeline', also: 'magnetic ripple', keys: ['p'], run: flip('magnet', 'Magnet on: the main track closes gaps by itself', 'Magnet off: clips stay where you put them') },
  { id: 'link', label: 'Titles and sounds follow their clip', group: 'Timeline', also: 'connected attached', keys: ['shift+p'], run: flip('link', 'Titles and sounds follow their clip', 'Titles and sounds stay where they are') },
  { id: 'snap', label: 'Snapping', group: 'Timeline', keys: ['n'], run: flip('snap', 'Snapping is on', 'Snapping is off') },
  { id: 'skim', label: 'Skim with the pointer', group: 'Timeline', keys: ['shift+n'], run: flip('skim', 'Skimming is on: move over the timeline to look around', 'Skimming is off') },

  { id: 'export', label: 'Export video…', group: 'Project', also: 'render share download mp4 save finish', keys: ['mod+e'], run: () => openDialog({ kind: 'export' }) },
  { id: 'save-frame', label: 'Save this picture as PNG', group: 'Project', also: 'thumbnail screenshot still image', keys: ['mod+shift+e'], run: () => void act.saveFrame() },
  { id: 'projects', label: 'Projects…', group: 'Project', also: 'open new', keys: ['mod+o'], run: () => openDialog({ kind: 'projects' }) },
  { id: 'settings', label: 'Project settings…', group: 'Project', also: 'format size resolution fps frame rate vertical portrait square aspect', keys: ['mod+j'], run: () => openDialog({ kind: 'settings' }) },
  { id: 'history', label: 'Earlier versions…', group: 'Project', also: 'versions backup restore', run: () => openDialog({ kind: 'history' }), enabled: (s) => s.stored },
  { id: 'save', label: 'Save now', group: 'Project', keys: ['mod+s'], run: () => void flush().then(() => { if (store.get().save === 'saved') toast('Saved', 'good', undefined, 1.5); }) },
  { id: 'guides', label: 'Safe areas and grid', group: 'Project', also: 'thirds title safe', keys: ["'", 'g'], run: flip('guides', 'Guides are shown. They are not part of the video.', 'Guides are hidden') },
  { id: 'commands', label: 'Search all commands', group: 'Project', keys: ['mod+k', '/'], run: () => openDialog({ kind: 'commands' }) },
  { id: 'shortcuts', label: 'Keyboard shortcuts', group: 'Project', keys: ['?', 'mod+/'], run: () => openDialog({ kind: 'shortcuts' }) },
];

const byId = new Map(COMMANDS.map((c) => [c.id, c]));
export const command = (id: string): Command => byId.get(id)!;
export const canRun = (c: Command, s = store.get()): boolean => !c.enabled || c.enabled(s);
export function run(id: string): void {
  const c = command(id);
  if (canRun(c)) c.run();
}

// ---- how keys are written ----------------------------------------------------------------

const MAC: Record<string, string> = { mod: '⌘', shift: '⇧', alt: '⌥', backspace: '⌫', delete: '⌦', left: '←', right: '→', up: '↑', down: '↓', space: 'Space', home: '↖', end: '↘', escape: 'esc', enter: '↩' };
const PC: Record<string, string> = { mod: 'Ctrl', shift: 'Shift', alt: 'Alt', backspace: 'Backspace', delete: 'Del', left: '←', right: '→', up: '↑', down: '↓', space: 'Space', home: 'Home', end: 'End', escape: 'Esc', enter: 'Enter' };

const parts = (keys: string): string[] => (keys.endsWith('++') ? [...keys.slice(0, -2).split('+').filter(Boolean), '+'] : keys === '+' ? ['+'] : keys.split('+'));

export function showKeys(keys: string | undefined): string | undefined {
  if (!keys) return undefined;
  const names = isMac ? MAC : PC;
  return parts(keys).map((k) => names[k] ?? k.toUpperCase()).join(isMac ? '' : '+');
}
export const keysOf = (id: string): string | undefined => showKeys(command(id).keys?.[0]);

// ---- the keyboard ---------------------------------------------------------------------------

const table = new Map<string, Command>();
for (const c of COMMANDS) for (const keys of c.keys ?? []) table.set([...parts(keys).slice(0, -1).sort(), parts(keys).at(-1)].join('+'), c);

const NAMES: Record<string, string> = { ' ': 'space', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Backspace: 'backspace', Delete: 'delete', Home: 'home', End: 'end' };

export function commandFor(e: KeyboardEvent): Command | undefined {
  const mods = (alt: boolean, shift: boolean): string[] => [alt && 'alt', (isMac ? e.metaKey : e.ctrlKey) && 'mod', shift && 'shift'].filter((x): x is string => !!x);
  if (isMac ? e.ctrlKey : e.metaKey) return undefined;
  const named = NAMES[e.key];
  const letter = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : '';
  // The letter printed on the key counts, unless ⌥ turned it into another character.
  const key = named ?? (/^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.altKey && letter ? letter : /^[^\x00-\x7f]$/.test(e.key) && letter ? letter : e.key);
  const exact = table.get([...mods(e.altKey, e.shiftKey), key].join('+'));
  if (exact || named || /^[a-z]$/.test(key)) return exact;
  // Many keyboards need shift or ⌥ to type a sign.
  return table.get([...mods(false, false), key].join('+')) ?? (/^Digit\d$/.test(e.code) && !e.altKey ? undefined : table.get([...mods(e.altKey, false), key].join('+')));
}

let swallow = false;

export function listenToKeys(): () => void {
  const down = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    const s = store.get();
    if (isDragging()) {
      if (e.key === 'Escape') { cancelDrag(); window.dispatchEvent(new Event('kerf:stop-drag')); e.preventDefault(); }
      return;
    }
    if (document.querySelector('.veil, .menu, .markeredit')) return;
    if (isTyping(e.target)) return;
    // A control that was reached with the keyboard keeps its own keys.
    const active = document.activeElement;
    const own = active instanceof HTMLElement && active !== document.body && active.matches(':focus-visible');
    if (own && [' ', 'Enter'].includes(e.key) && active.matches('button, a, select, input')) return;
    if (own && /^(Arrow|Home$|End$|Page)/.test(e.key) && active.matches('input, select, [role="slider"], [role="listbox"]')) return;
    if (e.key === 'Escape') {
      if (s.marking) stopMarking();
      else if (s.typing) store.set({ typing: null });
      else if (s.picking) store.set({ picking: null });
      else if (s.source) store.set({ source: null });
      else if (s.tool !== 'select') store.set({ tool: 'select' });
      else if (s.handles !== 'box') store.set({ handles: 'box' });
      else act.selectNone();
      return;
    }
    // In a scene with several cameras the numbers cut to them.
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit && s.cameras && !s.source && s.phase === 'ready' && !e.metaKey && !e.ctrlKey && !e.shiftKey && partHere()) {
      e.preventDefault();
      if (!e.repeat) showCamera(Number(digit[1]), e.altKey);
      return;
    }
    const c = commandFor(e);
    if (!c) return;
    // Text that is marked on the page can still be copied.
    if ((c.id === 'copy' || c.id === 'cut') && !window.getSelection()?.isCollapsed) return;
    if (s.phase !== 'ready' && c.group !== 'Project') return;
    e.preventDefault();
    if (e.repeat && !c.repeats) return;
    if (e.key === ' ') swallow = true;
    if (canRun(c, s)) c.run();
  };
  const up = (e: KeyboardEvent) => {
    if (e.key === ' ' && swallow) { swallow = false; e.preventDefault(); }
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
  };
}
