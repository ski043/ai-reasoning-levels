// The keyboard: finds the command for a key press, unless the key belongs to whatever has the focus.
import { copySelection, clipboardText, cutSelection, importTo, paste, playhead, readClipboardText } from './actions';
import { commands, heldKeys, type Command } from './commands';
import { matchesKey, matchesShortcut } from './keys';
import { getProject, useEditor } from '../state/store';
import { filesFromPaste } from '../state/uploads';
import { focusFromKeys } from '../ui/lib/focus';
import { undoTyping } from '../ui/lib/typing';

const NOT_TEXT = /^(range|checkbox|radio|button|submit|reset|color|file|image)$/;
export function isTyping(el: Element | null): boolean {
  if (el instanceof HTMLInputElement) return !NOT_TEXT.test(el.type) && !el.readOnly && !el.disabled;
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}
/** A dialog, a menu or another screen covers the editor and keeps it out of reach. */
const isBlocked = () => document.getElementById('root')?.getAttribute('aria-hidden') === 'true' || !!document.querySelector('dialog:modal, [data-covers-editor]');

const MOVES = /^(Arrow|Home$|End$|Page)/;
/** The focused control needs this key itself. Its own handler may not have said so with preventDefault. */
function belongsTo(el: Element | null, e: KeyboardEvent): boolean {
  if (!el || e.metaKey || e.ctrlKey) return false;
  if (el instanceof HTMLSelectElement) return true;
  if (MOVES.test(e.key)) return el.matches('input[type="range"], input[type="radio"], [role="slider"], [role="separator"][tabindex]') && focusFromKeys();
  // After a click a button keeps the focus, but Space then means play. Whoever came to it with Tab means the button.
  if (e.key === ' ' || e.key === 'Enter') return el.matches('button, a[href], summary, input, [role="button"], [role="checkbox"], [role="switch"], [role="tab"], [role="option"]') && focusFromKeys();
  return false;
}
/** Letters pressed in a small window next to a control are meant for that window. */
const inPopover = (el: Element | null) => !!el?.closest('[role="dialog"], [role="menu"], [role="listbox"]');

/** Undo is about the text while somebody types, but only until there is nothing left to take back there. */
function undoesText(c: Command, el: Element | null): boolean {
  if (!isTyping(el) || (c.id !== 'undo' && c.id !== 'redo')) return false;
  const { gesture } = useEditor.getState();
  return undoTyping(el, c.id === 'redo') || (!!gesture && !gesture.temporary);
}

/** Copying and pasting go through the browser's own events, which also carry files and work across tabs. */
const NATIVE: Record<string, string> = { copy: 'Mod+C', cut: 'Mod+X', paste: 'Mod+V' };

/** These also make sense while something covers the editor; messages stand above everything. */
const ABOVE = new Set(['save', 'messages']);

function find(e: KeyboardEvent): Command | undefined {
  const fitting = commands().filter((c) => matchesKey(c.keys, e));
  return fitting.find((c) => c.enabled()) ?? fitting[0];
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key.length === 1) heldKeys.add(e.key.toLowerCase());
  if (e.defaultPrevented || e.isComposing) return;
  const c = find(e);
  if (!c || (NATIVE[c.id] && matchesShortcut(NATIVE[c.id], e))) return;
  // People may give any command a plain letter, and that belongs to the text while they type.
  const el = document.activeElement, everywhere = c.everywhere && (e.metaKey || e.ctrlKey || /^F\d/.test(e.key));
  if (undoesText(c, el)) { e.preventDefault(); return; }
  if (!everywhere && ((isTyping(el) && c.id !== 'undo' && c.id !== 'redo') || belongsTo(el, e) || (inPopover(el) && !e.metaKey && !e.ctrlKey))) return;
  if (isBlocked() && !ABOVE.has(c.id)) return;
  // Also when the command makes no sense now: the browser's own idea (scroll, bookmark, print) never does.
  e.preventDefault();
  if (e.key === ' ') swallowSpace = true;
  if (c.enabled() && (!e.repeat || c.repeat)) c.run();
}
/** Firefox presses a focused button when Space is released. */
let swallowSpace = false;
function onKeyUp(e: KeyboardEvent): void {
  heldKeys.delete(e.key.toLowerCase());
  if (e.key === ' ' && swallowSpace) { e.preventDefault(); swallowSpace = false; }
  // While Command is down, a Mac does not report other keys going up.
  if (e.key === 'Meta') heldKeys.clear();
}

/** Text that is marked on the page, or a text field, comes first. */
const isTextMatter = () => isTyping(document.activeElement) || isBlocked() || !getSelection()?.isCollapsed;

function onCopy(e: ClipboardEvent): void {
  if (e.defaultPrevented || isTextMatter() || !getProject()) return;
  if (!useEditor.getState().selection.ids.length) return;
  if (e.type === 'cut') cutSelection(); else copySelection();
  e.clipboardData?.setData('text/plain', clipboardText());
  e.preventDefault();
}
function onPaste(e: ClipboardEvent): void {
  if (e.defaultPrevented || isTyping(document.activeElement) || isBlocked() || !getProject()) return;
  const files = filesFromPaste(e.clipboardData);
  e.preventDefault();
  if (files.length) { void importTo(files, { time: playhead() }); return; }
  paste(readClipboardText(e.clipboardData?.getData('text/plain') ?? '') ?? undefined);
}

/** Turns the shortcuts on. Returns a function that turns them off. */
export function installShortcuts(): () => void {
  const off = new AbortController(), { signal } = off;
  window.addEventListener('keydown', onKeyDown, { signal });
  window.addEventListener('keyup', onKeyUp, { signal });
  window.addEventListener('blur', () => heldKeys.clear(), { signal });
  for (const type of ['copy', 'cut'] as const) document.addEventListener(type, onCopy, { signal });
  document.addEventListener('paste', onPaste, { signal });
  return () => off.abort();
}
