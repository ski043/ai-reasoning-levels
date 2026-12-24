// Marks that follow the pointer while something is dragged: guide lines, boxes, the bubble with numbers. They change on
// every move, so they are plain elements that are written to directly. Timeline.tsx puts them into the page.
import { clamp } from '../ui';
import { view } from './view';

export interface Marks {
  /** Where something snapped to. */ snap: HTMLElement;
  /** Where the blade would cut. */ blade: HTMLElement;
  /** Where something will land. */ landing: HTMLElement;
  /** Selecting with a box. */ band: HTMLElement;
  bubble: HTMLElement;
  /** Stands next to the pointer, outside the scrolled content. */ ghosts: HTMLElement;
}
let el: Marks | null = null;
export const setMarks = (marks: Marks | null): void => { el = marks; };

const seconds = (t: number) => `calc(var(--pps) * ${t}px)`;
const show = (e: HTMLElement | undefined, on: boolean) => { if (e) e.hidden = !on; return on && e ? e : null; };

export function showSnap(t: number | null): void {
  const e = show(el?.snap, t !== null);
  if (e) e.style.left = seconds(t!);
}
/** With `row` only over one track, without it over all. */
export function showBlade(t: number | null, row?: { top: number; height: number }): void {
  const e = show(el?.blade, t !== null);
  if (e) Object.assign(e.style, { left: seconds(t!), top: row ? `${row.top - 4}px` : '0', height: row ? `${row.height + 8}px` : '100%' });
}

export interface Landing { start: number; end: number; top: number; height: number; label?: string; /** 'insert': others make room, a thick line shows where. */ mode?: 'place' | 'insert' | 'onto' | 'no' }
export function showLanding(l: Landing | null): void {
  const e = show(el?.landing, l !== null);
  if (!e || !l) return;
  e.dataset.mode = l.mode ?? 'place';
  e.textContent = l.label ?? '';
  Object.assign(e.style, { left: seconds(l.start), width: `calc(var(--pps) * ${l.end - l.start}px)`, top: `${l.top}px`, height: `${l.height}px` });
}
export function showBand(b: { from: number; to: number; top: number; bottom: number } | null): void {
  const e = show(el?.band, b !== null);
  if (e && b) Object.assign(e.style, { left: seconds(b.from), width: seconds(b.to - b.from), top: `${b.top}px`, height: `${b.bottom - b.top}px` });
}

export interface BubbleText { main: string; /** Quieter, behind it. */ more?: string; /** Quietest, last: why it stops here, or what a key would do. */ hint?: string; tone?: 'no' }
/** Numbers in the font for numbers, so they stand still while they change. */
function part(text: string): HTMLElement {
  const e = document.createElement(/^[-+−\d]/.test(text) ? 'b' : 'span');
  e.textContent = text;
  return e;
}
let fading: ReturnType<typeof setTimeout> | undefined;
/** Numbers next to the pointer, or a reason why something does not go. */
export function showBubble(at: { x: number; y: number } | null, text?: BubbleText): void {
  clearTimeout(fading);
  const e = show(el?.bubble, at !== null);
  if (!e || !at || !text) return;
  e.dataset.tone = text.tone ?? '';
  e.replaceChildren(...[text.main, text.more, text.hint].filter((t) => t !== undefined).flatMap((t, i) => (i ? [' ', part(t)] : [part(t)])));
  const { offsetWidth: w, offsetHeight: h } = e;
  e.style.transform = `translate(${clamp(at.x - w / 2, 8, innerWidth - w - 8)}px, ${clamp(at.y - h - 14, 8, innerHeight - h - 8)}px)`;
}

/** Says something for a moment: the answer to a press that does nothing. */
export function flashBubble(at: { x: number; y: number }, text: BubbleText): void {
  showBubble(at, text);
  fading = setTimeout(() => showBubble(null), 1600);
}

// ---------------------------------------------------------------- pictures of dragged items

interface Ghost { element: HTMLElement; dx: number; dy: number }
let ghost: Ghost | null = null;
/** Takes a picture of an item that then stays with the pointer. */
export function makeGhost(item: HTMLElement, x: number, y: number): void {
  const r = item.getBoundingClientRect(), copy = item.cloneNode(true) as HTMLElement;
  const from = item.querySelector('canvas'), to = copy.querySelector('canvas');
  if (from && to) { to.width = from.width; to.height = from.height; if (from.width) to.getContext('2d')!.drawImage(from, 0, 0); }
  copy.removeAttribute('data-item-id');
  copy.setAttribute('aria-hidden', 'true');
  copy.tabIndex = -1;
  Object.assign(copy.style, { left: '0', top: '0', width: `${r.width}px`, height: `${r.height}px` });
  ghost = { element: copy, dx: r.left - x, dy: r.top - y };
}
/** Shows the picture at the pointer, or hides it while the item itself already is there. */
export function showGhost(at: { x: number; y: number } | null): void {
  if (!ghost || !el) return;
  view.element?.toggleAttribute('data-away', !!at);
  if (!at) { ghost.element.remove(); return; }
  if (!ghost.element.isConnected) el.ghosts.append(ghost.element);
  ghost.element.style.transform = `translate(${at.x + ghost.dx}px, ${at.y + ghost.dy}px)`;
}

export function clearMarks(): void {
  showSnap(null);
  showBlade(null);
  showLanding(null);
  showBand(null);
  showBubble(null);
  showGhost(null);
  ghost = null;
}
