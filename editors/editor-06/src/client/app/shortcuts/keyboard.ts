// The keyboard as a picture: which key does what, for each combination of held keys.
import type { Command } from '../../edit/commands';
import { isMac } from '../../ui';

/** 'Ctrl' is the control key of a Mac, where 'Mod' is Command. */
export type Mod = 'Mod' | 'Alt' | 'Shift' | 'Ctrl';
const MODS: Mod[] = ['Ctrl', 'Shift', 'Alt', 'Mod'];
/** The same text for the same keys, whatever their order. */
export const layerOf = (mods: Iterable<Mod>): string => { const on = new Set(mods); return MODS.filter((m) => on.has(m)).join('+'); };

/** "Shift+Mod+K" → which keys are held, and which one is pressed. '?' needs Shift on almost every keyboard. */
export function parseKeys(shortcut: string): { layer: string; name: string } {
  const parts = shortcut.split('+'), name = parts.pop()!, held = parts.filter((p): p is Mod => MODS.includes(p as Mod));
  return { layer: layerOf(name === '?' ? [...held, 'Shift'] : held), name };
}

export interface Key {
  /** As in KeyboardEvent.code. */
  code: string;
  /** What is printed on it. */
  label: string;
  /** Names used in shortcuts. */
  names: string[];
  /** With Shift or Alt a sign key gives something else on every keyboard; then its place counts, under this name. */
  place?: string;
  mod?: Mod;
  /** Width in keys. */
  w?: number;
}

const letters = (codes: string): Key[] => [...codes].map((c) => ({ code: `Key${c}`, label: c, names: [c] }));
const digit = (n: string): Key => ({ code: `Digit${n}`, label: n, names: [n] });
const plainKey = (code: string, label: string, w?: number, names: string[] = []): Key => ({ code, label, names, w });
const held = (code: string, mod: Mod, w: number): Key => ({ code, label: { Ctrl: '⌃', Mod: isMac ? '⌘' : 'Ctrl', Alt: isMac ? '⌥' : 'Alt', Shift: isMac ? '⇧' : 'Shift' }[mod], names: [], mod, w });

/** Names of signs in shortcuts, by what is printed on their key. */
const SIGNS: Record<string, string[]> = { ',': ['comma'], '.': ['period'], '-': ['minus'], '=': ['plus'], '+': ['plus'], '/': ['?', '/'], 'ß': ['?'] };
const namesOf = (printed: string): string[] => SIGNS[printed] ?? (printed.length === 1 ? [printed.toUpperCase()] : []);
const sign = (code: string, label: string, w?: number): Key => ({ code, label, names: namesOf(label), place: namesOf(label).at(-1), w });

const ROWS: Key[][] = [
  [plainKey('Escape', 'esc', 1, ['Escape']), ...[...'1234567890'].map(digit), sign('Minus', '-'), sign('Equal', '='), plainKey('Backspace', isMac ? '⌫' : 'Backspace', 2, ['Backspace'])],
  [plainKey('Tab', isMac ? '⇥' : 'Tab', 1.5), ...letters('QWERTYUIOP'), sign('BracketLeft', '['), sign('BracketRight', ']'), sign('Backslash', '\\', 1.5)],
  [plainKey('CapsLock', isMac ? '⇪' : 'Caps', 1.8), ...letters('ASDFGHJKL'), sign('Semicolon', ';'), sign('Quote', "'"), plainKey('Enter', isMac ? '↩' : 'Enter', 2.2)],
  [held('ShiftLeft', 'Shift', 2.3), ...letters('ZXCVBNM'), sign('Comma', ','), sign('Period', '.'), sign('Slash', '/'), held('ShiftRight', 'Shift', 1.7), plainKey('ArrowUp', '↑', 1, ['ArrowUp']), plainKey('End', 'end', 1, ['End'])],
  isMac
    ? [held('ControlLeft', 'Ctrl', 1.2), held('AltLeft', 'Alt', 1.2), held('MetaLeft', 'Mod', 1.4), plainKey('Space', '', 5.2, ['Space']), held('MetaRight', 'Mod', 1.4), held('AltRight', 'Alt', 0.6 + 0.6), plainKey('Home', 'home', 0.4 + 1, ['Home']), plainKey('ArrowLeft', '←', 1, ['ArrowLeft']), plainKey('ArrowDown', '↓', 1, ['ArrowDown']), plainKey('ArrowRight', '→', 1, ['ArrowRight'])]
    : [held('ControlLeft', 'Mod', 1.4), held('AltLeft', 'Alt', 1.4), plainKey('Space', '', 6.2, ['Space']), held('AltRight', 'Alt', 1.2), held('ControlRight', 'Mod', 1.4), plainKey('Home', 'home', 0.4 + 1, ['Home']), plainKey('ArrowLeft', '←', 1, ['ArrowLeft']), plainKey('ArrowDown', '↓', 1, ['ArrowDown']), plainKey('ArrowRight', '→', 1, ['ArrowRight'])],
];

type Layout = ReadonlyMap<string, string>;
/** What is printed on the keys of this computer, where the browser tells. */
export const readLayout = async (): Promise<Layout | null> => {
  const { keyboard } = navigator as Navigator & { keyboard?: { getLayoutMap?(): Promise<Layout> } };
  return keyboard?.getLayoutMap?.().catch(() => null) ?? null;
};

/** The rows of keys, with the letters of this keyboard where they are known: Z and Y change places on a German one. */
export function keyRows(layout: Layout | null): Key[][] {
  if (!layout) return ROWS;
  return ROWS.map((row) => row.map((k): Key => {
    const printed = layout.get(k.code);
    if (!printed || k.mod || !/^(Key|Digit|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash)/.test(k.code)) return k;
    return { ...k, label: printed.length === 1 && printed !== 'ß' ? printed.toUpperCase() : printed, names: namesOf(printed) };
  }));
}

/** The names under which a key can be meant while these keys are held. */
export const namesIn = (k: Key, layer: string): string[] => (k.place && /Shift|Alt/.test(layer) ? [...k.names, k.place] : k.names);

/** layer → name of the key → command */
export function keyMap(list: readonly Command[]): Map<string, Map<string, Command>> {
  const out = new Map<string, Map<string, Command>>();
  for (const c of list) {
    for (const keys of c.keys) {
      const { layer, name } = parseKeys(keys);
      if (!out.has(layer)) out.set(layer, new Map());
      const map = out.get(layer)!;
      if (!map.has(name)) map.set(name, c);
    }
  }
  return out;
}

/** Texts that fit on a key. */
const SHORT: Record<string, string> = {
  'play-back': 'Play back', 'play-forward': 'Play', pause: 'Pause', play: 'Play or pause', loop: 'Loop', mute: 'Mute', 'frame-back': 'Frame', 'frame-forward': 'Frame', 'second-back': 'Second', 'second-forward': 'Second',
  'go-start': 'Start', 'go-end': 'End', 'previous-cut': 'Previous cut', 'next-cut': 'Next cut', 'previous-marker': 'Previous marker', 'next-marker': 'Next marker', 'previous-keyframe': 'Previous keyframe', 'next-keyframe': 'Next keyframe', 'full-screen': 'Full screen',
  split: 'Split', 'split-all': 'Split all', 'trim-start': 'Trim start', 'trim-end': 'Trim end', delete: 'Delete', 'delete-other': 'Leave gap', 'range-in': 'In point', 'range-out': 'Out point', 'range-clear': 'Clear in, out', 'range-selection': 'In, out around', 'range-play': 'Play in to out', 'range-delete': 'Cut out range',
  undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', 'paste-attributes': 'Paste look', duplicate: 'Duplicate', 'select-all': 'Select all', 'select-none': 'Select none', cancel: 'Cancel', 'nudge-back': 'Nudge', 'nudge-forward': 'Nudge', 'nudge-back-10': 'Nudge 10', 'nudge-forward-10': 'Nudge 10',
  toggle: 'On or off', 'detach-audio': 'Detach audio', 'reattach-audio': 'Reattach', freeze: 'Freeze', reverse: 'Reverse', 'clip-earlier': 'Earlier', 'clip-later': 'Later', 'bring-forward': 'Forward', 'send-backward': 'Backward', 'bring-front': 'To front', 'send-back': 'To back', link: 'Link', unlink: 'Unlink',
  import: 'Import', 'add-title': 'Title', 'add-transition': 'Transition', 'add-marker': 'Marker', 'add-chapter': 'Chapter', record: 'Record', captions: 'Captions', 'tool-select': 'Select tool', 'tool-blade': 'Blade', 'tool-slip': 'Slip, slide', 'previous-edge': 'Edge before', 'next-edge': 'Edge after', 'extend-edge': 'Extend edge', pin: 'Stay in place', snapping: 'Snapping', magnet: 'Magnet', 'zoom-in': 'Zoom in', 'zoom-out': 'Zoom out', 'zoom-fit': 'Show all',
  save: 'Save', export: 'Export', 'project-settings': 'Project', commands: 'Search', shortcuts: 'Shortcuts', 'new-project': 'New project', preferences: 'Options', 'toggle-library': 'Library', 'toggle-inspector': 'Inspector', 'focus-viewer': 'Both sides', 'next-region': 'Next part', 'previous-region': 'Previous part', messages: 'Messages',
  guides: 'Guides', 'viewer-fit': 'Fit picture', 'viewer-100': 'Picture 100 %', snapshot: 'Save picture', 'select-forward': 'Select after', 'edit-text': 'Edit text', crop: 'Crop', compare: 'Compare', 'mute-items': 'Mute clip', 'rename-item': 'Rename',
  'panel-media': 'Media', 'panel-record': 'Recording', 'panel-titles': 'Titles', 'panel-captions': 'Captions', 'panel-transcript': 'Transcript', 'write-captions': 'Write captions', 'panel-audio': 'Audio', 'panel-shapes': 'Shapes', 'panel-transitions': 'Transitions', 'panel-effects': 'Effects', 'panel-templates': 'Templates', 'find-in-library': 'Find',
  'media-append': 'Append', 'media-insert': 'Insert', 'media-connect': 'Put on top', 'media-overwrite': 'Overwrite', 'clip-speed': 'Speed',
  'zoom-selection': 'Zoom to it', 'item-left': 'Item before', 'item-right': 'Item after', 'item-up': 'Track above', 'item-down': 'Track below', skim: 'Skimming',
};
export const shortTitle = (c: Command): string => SHORT[c.id] ?? c.title;
