/** "Mod+Shift+K", or several alternatives of which the first is shown. `Mod` is Command on a Mac and Ctrl elsewhere. */
export type Keys = string | readonly string[];

export const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

const MAC: Record<string, string> = { mod: '⌘', cmd: '⌘', meta: '⌘', ctrl: '⌃', control: '⌃', alt: '⌥', option: '⌥', shift: '⇧' };
const PC: Record<string, string> = { mod: 'Ctrl', cmd: 'Ctrl', meta: 'Win', ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', shift: 'Shift' };
const NAMED: Record<string, string> = {
  arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', left: '←', right: '→', up: '↑', down: '↓',
  space: 'Space', ' ': 'Space', escape: 'Esc', esc: 'Esc', enter: isMac ? '↩' : 'Enter', return: isMac ? '↩' : 'Enter',
  backspace: isMac ? '⌫' : 'Backspace', delete: isMac ? '⌫' : 'Del', tab: isMac ? '⇥' : 'Tab',
  home: 'Home', end: 'End', pageup: isMac ? '⇞' : 'Page up', pagedown: isMac ? '⇟' : 'Page down',
  plus: '+', minus: '−', comma: ',', period: '.', slash: '/', backslash: '\\',
};
const MAC_ORDER = ['⌃', '⌥', '⇧', '⌘'];

/** One label per key: "Mod+Shift+K" → ["⇧", "⌘", "K"] on a Mac, ["Ctrl", "Shift", "K"] elsewhere. */
export function shortcutKeys(keys: Keys): string[] {
  const first = typeof keys === 'string' ? keys : keys[0];
  if (!first) return [];
  // "Mod++" is Mod and the plus key.
  const parts = first === '+' ? ['+'] : first.replace(/\+\+$/, '+plus').split('+').filter(Boolean);
  const labels = parts.map((part) => {
    const k = part.toLowerCase();
    return (isMac ? MAC : PC)[k] ?? NAMED[k] ?? (part.length === 1 ? part.toUpperCase() : part.replace(/^(Key|Digit)(?=.$)/, ''));
  });
  if (!isMac) return labels;
  const modifiers = labels.filter((l) => MAC_ORDER.includes(l)).sort((a, b) => MAC_ORDER.indexOf(a) - MAC_ORDER.indexOf(b));
  return [...modifiers, ...labels.filter((l) => !MAC_ORDER.includes(l))];
}

/** "⇧⌘K" on a Mac, "Ctrl+Shift+K" elsewhere. */
export const formatShortcut = (keys: Keys): string => shortcutKeys(keys).join(isMac ? '' : '+');
