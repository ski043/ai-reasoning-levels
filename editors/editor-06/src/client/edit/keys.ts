// Reading and showing shortcuts. A shortcut is written "Mod+Shift+K"; `Mod` is Command on a Mac and Ctrl elsewhere,
// `Ctrl` is the control key of a Mac.
import { formatShortcut, isMac } from '../ui/lib/shortcut';

export type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>;

/** Signs whose place, and whether they need Shift, depends on the keyboard. */
const SIGNS: Record<string, string[]> = { '?': ['?'], plus: ['+', '='], minus: ['-', '_'] };
const NAMED: Record<string, string> = { Space: ' ', comma: ',', period: '.' };
/** Where a sign is on most keyboards. With Shift or Alt its key gives something else, so its place counts then. */
const CODES: Record<string, string> = {
  Space: 'Space', comma: 'Comma', period: 'Period', '/': 'Slash', ';': 'Semicolon', "'": 'Quote', '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash', '`': 'Backquote',
};

function isKey(name: string, e: KeyPress): boolean {
  if (SIGNS[name]) return SIGNS[name].includes(e.key);
  if (CODES[name]) return e.key === (NAMED[name] ?? name) || ((e.shiftKey || e.altKey) && e.code === CODES[name]);
  if (name.length > 1) return e.key === name;
  // Letters go by what is printed on the key. Alt changes them, and other alphabets do not have them.
  const latin = /^[a-z0-9]$/i.test(e.key) && !e.altKey;
  return e.key.toLowerCase() === name.toLowerCase() || (!latin && (e.code === `Key${name.toUpperCase()}` || e.code === `Digit${name}`));
}
/** On some keyboards "/" or "[" cannot be typed without Shift or Alt. */
const needsShift = (name: string, e: KeyPress) => !!SIGNS[name] || (name.length === 1 && !!CODES[name] && e.key === name);

export function matchesShortcut(shortcut: string, e: KeyPress, mac = isMac): boolean {
  const parts = shortcut.split('+'), name = parts.pop()!, has = (m: string) => parts.includes(m);
  const mod = mac ? e.metaKey : e.ctrlKey, other = mac ? e.ctrlKey : e.metaKey;
  if (mod !== has('Mod') || other !== has('Ctrl') || e.altKey !== has('Alt')) return false;
  return (needsShift(name, e) || e.shiftKey === has('Shift')) && isKey(name, e);
}
export const matchesKey = (keys: readonly string[], e: KeyPress, mac = isMac): boolean => keys.some((k) => matchesShortcut(k, e, mac));

// ---------------------------------------------------------------- choosing keys

const WORDS = /^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown|Backspace|Delete|Enter|F\d{1,2})$/;

function keyName(e: KeyPress): string | null {
  if (WORDS.test(e.key)) return e.key;
  const sign = Object.keys(SIGNS).find((s) => SIGNS[s].includes(e.key)) ?? Object.keys(CODES).find((s) => (NAMED[s] ?? s) === e.key);
  if (sign) return sign;
  if (/^[a-z0-9]$/i.test(e.key) && !e.altKey) return e.key.toUpperCase();
  const place = /^(?:Key|Digit)(.)$/.exec(e.code)?.[1];
  if (place) return place;
  // Letters that only some keyboards have, like Ö.
  if (/^\p{L}$/u.test(e.key) && !e.altKey) return e.key.toUpperCase();
  return Object.keys(CODES).find((s) => CODES[s] === e.code) ?? (e.key.length === 1 ? e.key.toUpperCase() : null);
}
/** What was pressed, as a shortcut. null while only Shift and the like are down, and for keys that have a fixed meaning (Tab, Escape). */
export function shortcutOf(e: KeyPress, mac = isMac): string | null {
  const name = keyName(e);
  if (!name || (!mac && e.metaKey)) return null;
  const shift = e.shiftKey && !needsShift(name, e);
  return [mac && e.ctrlKey && 'Ctrl', e.altKey && 'Alt', shift && 'Shift', (mac ? e.metaKey : e.ctrlKey) && 'Mod', name].filter(Boolean).join('+');
}

/** The same text for the same keys, in whatever order they were written. */
export function plainShortcut(shortcut: string): string {
  const parts = shortcut.split('+'), name = parts.pop()!;
  return [...parts.sort(), name.toLowerCase()].join('+');
}

/** Keys that never reach a page, because the browser or the computer takes them first. */
const TAKEN = new Set(['Mod+W', 'Mod+T', 'Mod+N', 'Mod+Q', 'Shift+Mod+W', 'Shift+Mod+T', 'Shift+Mod+N', 'Shift+Mod+Q', ...(isMac ? ['Mod+H', 'Mod+M', 'Alt+Mod+H', 'Mod+Space', 'Ctrl+Space', 'Ctrl+ArrowUp', 'Ctrl+ArrowDown', 'Ctrl+ArrowLeft', 'Ctrl+ArrowRight', 'F11'] : ['Alt+F4'])].map(plainShortcut));
export const isTaken = (shortcut: string): boolean => TAKEN.has(plainShortcut(shortcut));

/** The first shortcut as people read it: "⇧⌘K" or "Ctrl+Shift+K". Empty when there is none. */
export const keysLabel = (keys: string | readonly string[]): string => (keys.length ? formatShortcut(keys) : '');
