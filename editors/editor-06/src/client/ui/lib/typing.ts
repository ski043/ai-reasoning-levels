import { isTextEntry } from './focus';

// Undo inside a text field. Browsers have it, too, but there every change of the page ends what counts as typed in one
// go, and here the picture, the timeline and a second field follow each letter: it would take back one letter at a time.
// So the field that is being typed in is remembered here, and Cmd+Z takes back a whole stretch of typing. A field with
// nothing left to take back leaves Cmd+Z to the project.

type Field = HTMLInputElement | HTMLTextAreaElement;
interface Moment { text: string; from: number | null; to: number | null }

let field: Field | null = null, past: Moment[] = [], future: Moment[] = [];
/** The field after the last letter, and just before the one that is being typed. */
let last: Moment | null = null, before: Moment | null = null;

/** Set while the field says that typing was taken back or brought back. */
let moving: 'undo' | 'redo' | null = null;
/** For whoever hears of a change in a text field: null when it was typed just now. */
export const typingMoves = (): typeof moving => moving;

const isField = (el: EventTarget | null): el is Field => (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && isTextEntry(el);
const momentOf = (el: Field): Moment => ({ text: el.value, from: el.selectionStart, to: el.selectionEnd });
const same = (a: Moment | null, b: Moment | null) => !!a && !!b && a.text === b.text && a.from === b.from && a.to === b.to;
/** Letters, line breaks and deleting go on with each other. Pasting, cutting and dropping are steps of their own. */
const GOES_ON = /^(insert(Text|LineBreak|Paragraph|CompositionText|FromComposition)|delete(?!By))/;

function forget(): void {
  past = [];
  future = [];
  last = before = null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('focusin', (e) => { if (isField(e.target)) { field = e.target; forget(); } }, true);
  window.addEventListener('beforeinput', (e) => {
    if (!field || e.target !== field) return;
    // From the browser's own menu, or on a page without shortcuts.
    if (/^history/.test(e.inputType)) { e.preventDefault(); undoTyping(field, e.inputType === 'historyRedo'); } else before = momentOf(field);
  }, true);
  window.addEventListener('input', (e) => {
    const how = (e as InputEvent).inputType ?? '';
    if (e.target !== field || !field || /^history/.test(how)) return;
    // Whoever has moved the cursor in the meantime begins something new.
    if (before && !(GOES_ON.test(how) && same(before, last))) past.push(before);
    future = [];
    last = GOES_ON.test(how) ? momentOf(field) : null;
  }, true);
}

/** Takes back (or brings back) what was typed in one go in the field that has the focus. False when there is nothing. */
export function undoTyping(el: Element | null, redo: boolean): boolean {
  if (!field || el !== field) return false;
  const [from, to] = redo ? [future, past] : [past, future], next = from.pop();
  if (!next) return false;
  to.push(momentOf(field));
  last = null;
  moving = redo ? 'redo' : 'undo';
  try { write(field, next, redo ? 'historyRedo' : 'historyUndo'); } finally { moving = null; }
  return true;
}

/** As if it had been typed, so whoever listens to the field hears of it. */
function write(el: Field, m: Moment, inputType: string): void {
  // React puts its own setter on every field and would think that nothing has changed.
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, m.text);
  if (m.from !== null) el.setSelectionRange(m.from, m.to);
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }));
}
