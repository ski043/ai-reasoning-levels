// Ready sets of shortcuts for people who come from another program. They name only what exists here and what those
// programs really use; every other command keeps its own keys, unless a set needs them.
import { isMac } from '../ui/lib/shortcut';

export type KeySetId = 'rushes' | 'final-cut' | 'premiere' | 'capcut';
type Keys = Record<string, string[]>;

const FINAL_CUT: Keys = {
  split: ['Mod+B'], 'split-all': ['Shift+Mod+B'], 'tool-blade': ['B'], 'tool-select': ['A'], 'trim-start': ['Alt+['], 'trim-end': ['Alt+]'],
  'range-selection': ['X'], 'range-clear': ['Alt+X'], 'range-play': ['/', 'Shift+Space'], loop: ['Mod+L'], 'delete-other': ['Shift+Backspace', 'Shift+Delete'],
  'extend-edge': ['Shift+X'],
  'previous-cut': ['ArrowUp', ';'], 'next-cut': ['ArrowDown', "'"], 'previous-marker': ['Ctrl+;', 'Shift+ArrowUp'], 'next-marker': ["Ctrl+'", 'Shift+ArrowDown'], 'add-marker': ['M'],
  'media-append': ['E'], 'media-insert': ['W'], 'media-connect': ['Q'], 'media-overwrite': ['D'],
  'detach-audio': ['Ctrl+Shift+S'], toggle: ['V'], freeze: ['Alt+F'], 'clip-speed': ['Mod+R'], crop: ['Shift+C'], 'paste-attributes': ['Shift+Mod+V'], duplicate: ['Mod+D'],
  snapping: ['N'], skim: ['S'], 'zoom-in': ['Mod+plus', 'plus'], 'zoom-out': ['Mod+minus', 'minus'], 'zoom-fit': ['Shift+Z'],
  'add-title': ['Ctrl+T', 'T'], captions: ['Alt+C', 'C'], import: ['Mod+I'], export: ['Mod+E'], 'project-settings': ['Mod+J'], preferences: ['Mod+comma'],
  'full-screen': ['Shift+Mod+F', 'F'], shortcuts: ['Alt+Mod+K', '?'], 'find-in-library': ['Mod+F'],
};

const PREMIERE: Keys = {
  split: ['Mod+K'], 'split-all': ['Shift+Mod+K'], 'tool-blade': ['C'], 'tool-select': ['V'], 'select-forward': ['A'], 'trim-start': ['Q'], 'trim-end': ['W'],
  'extend-edge': ['E'], 'range-selection': ['X', '/'], 'range-clear': [isMac ? 'Alt+X' : 'Shift+Mod+X'], 'range-delete': ["'", 'Mod+Backspace', 'Mod+Delete'],
  'add-marker': ['M'], 'next-marker': ['Shift+M', 'Shift+ArrowDown'], 'previous-marker': ['Shift+Mod+M', 'Shift+ArrowUp'],
  'media-insert': ['comma'], 'media-overwrite': ['period'], 'nudge-back': [isMac ? 'Mod+ArrowLeft' : 'Alt+ArrowLeft'], 'nudge-forward': [isMac ? 'Mod+ArrowRight' : 'Alt+ArrowRight'],
  snapping: ['S'], 'add-transition': ['Mod+D'], 'clip-speed': ['Mod+R'], link: ['Mod+G'], unlink: ['Shift+Mod+G'], toggle: ['Shift+Mod+E'],
  'paste-attributes': ['Alt+Mod+V'], duplicate: ['Shift+Mod+/'], 'zoom-in': ['plus'], 'zoom-out': ['minus'], 'zoom-fit': ['\\'], 'add-title': ['T'], snapshot: ['Shift+E'],
  import: ['Mod+I'], export: isMac ? ['Mod+E'] : ['Mod+M', 'Mod+E'], save: ['Mod+S'], shortcuts: ['Alt+Mod+K', '?'], commands: ['Mod+P'],
};

const CAPCUT: Keys = {
  split: ['Mod+B'], 'split-all': ['Shift+Mod+B'], 'tool-blade': ['B'], 'tool-select': ['A'], 'trim-start': ['Q'], 'trim-end': ['W'], magnet: ['P'], snapping: ['N'], skim: ['S'],
  toggle: ['V'], link: ['Mod+G'], unlink: ['Shift+Mod+G'], 'add-marker': ['M'], 'zoom-in': ['Mod+plus', 'plus'], 'zoom-out': ['Mod+minus', 'minus'], 'zoom-fit': ['Shift+Z'],
  import: ['Mod+I'], export: ['Mod+E'],
};

/** The control key next to Command exists only on a Mac. */
const usable = (set: Keys): Keys => (isMac ? set : Object.fromEntries(Object.entries(set).map(([id, keys]) => [id, keys.filter((k) => !k.startsWith('Ctrl+'))] as const).filter(([, keys]) => keys.length)));

export const KEY_SETS: { id: KeySetId; label: string; keys: Keys }[] = [
  { id: 'rushes', label: 'Rushes', keys: {} },
  { id: 'final-cut', label: 'Final Cut Pro', keys: usable(FINAL_CUT) },
  { id: 'premiere', label: 'Premiere Pro', keys: usable(PREMIERE) },
  { id: 'capcut', label: 'CapCut', keys: usable(CAPCUT) },
];
