// Writing directly on the picture. A small text field with nothing to see in it takes the typing, so the keyboard, the
// clipboard and input methods work as everywhere; what is written is drawn by the compositor, and the cursor and the
// marked text are drawn over it from the title's layout.
import { TITLE_PRESETS, type TitleLayout } from '@shared/render';
import type { Title } from '@shared/types';
import { playhead } from '../edit/actions';
import { addTitle, deleteItems, findItem, isTrackLocked } from '../edit/ops';
import { player } from '../engine/player';
import { cancel, commit, getProject, select, undo, useEditor } from '../state/store';
import { isTextEntry, startDrag } from '../ui';
import { restyle } from './change';
import { clamp, contains, distance, growBox, toLocal, type Box, type Point } from './geometry';
import { repaint } from './live';
import { layoutOf, seenNow } from './seen';
import { focusStage, stageHasFocus } from './surface';
import { SELECT, boxOnStage, pictureRect, setViewer, toPicture, toStage, viewer } from './view';

/** Parts of the page with this attribute can be used without ending the writing. */
export const KEEPS_TEXT = 'data-keeps-text';

interface Session {
  id: string;
  label: string;
  /** Everything typed in one go is one step in the undo list. */
  key: string;
  created: boolean;
  field: HTMLTextAreaElement | null;
  /** Where the title begins on the timeline, and how far behind that the playhead is. In frames. */
  start: number; offset: number;
  /** What is marked as soon as the field is there. */
  first: 'all' | 'end' | Point;
  /** Where the cursor wants to be when it goes up and down through shorter lines. */
  column: number | null;
  /** A place between two lines belongs to both; this is the one the cursor is shown in. */
  line: number | null;
  composing: number | null;
  shown: boolean;
  /** The last press was on something that is used while writing. */
  inside: boolean;
  /** The picture had the keyboard before and gets it back. Otherwise the arrow keys go on stepping through the video. */
  back: boolean;
  /** Presses at the same place soon after each other: two mark a word, three a paragraph. */
  presses: { at: Point; time: number; count: number };
  stop(): void;
}
let session: Session | null = null;
let count = 0;

const titleOf = (id: string): Title | undefined => { const x = getProject() && findItem(getProject()!, id); return x?.kind === 'title' ? (x.item as Title) : undefined; };

/** What new titles say until somebody writes something else. */
const SAMPLES = new Set(['Your text', ...TITLE_PRESETS.map((x) => x.text)]);
export const isUnwritten = (t: Title): boolean => SAMPLES.has(t.text);

// ---------------------------------------------------------------- beginning and end

/** Starts writing in a title. If it is not in the picture right now, the playhead goes there first. */
export function startText(id: string, o: { first?: Session['first']; key?: string; label?: string } = {}): void {
  const p = getProject(), placed = p && findItem(p, id);
  if (!p || placed?.kind !== 'title' || placed.item.disabled || isTrackLocked(p, placed.track)) return;
  if (session?.id === id) { session.field?.focus({ preventScroll: true }); return; }
  finishText();
  player.pause();
  if (!seenNow().some((x) => x.id === id)) player.seek(Math.round(placed.start * p.fps));
  select([id], { linked: false });
  const blink = setInterval(() => { if (session) { session.shown = !session.shown; repaint(); } }, 530);
  const watching = [useEditor.subscribe(() => queueMicrotask(watch)), player.subscribe(() => queueMicrotask(watch))];
  const page = new AbortController(), { signal } = page;
  window.addEventListener('pointerdown', pressed, { capture: true, signal });
  for (const type of ['focusin', 'focusout', 'pointerup', 'keyup'] as const) window.addEventListener(type, later, { capture: true, signal });
  document.addEventListener('selectionchange', touched, { signal });
  session = {
    id, label: o.label ?? 'Edit text', key: o.key ?? `text:${id}:${++count}`, created: !!o.key, field: null, start: Math.round(placed.item.start * p.fps), offset: 0, first: o.first ?? 'all', column: null, line: null, composing: null, shown: true, inside: false, back: stageHasFocus(), presses: { at: { x: 0, y: 0 }, time: 0, count: 0 },
    stop() { clearInterval(blink); watching.forEach((off) => off()); page.abort(); },
  };
  setViewer({ mode: { type: 'text', id }, maskOf: null });
  watch();
}

/** A title that was just added. While `key` stays the same, everything done to it is one step in the undo list. */
export interface NewTitle { id: string; key: string }
/** Adds a title and starts writing in it. `again`: changes this one instead, in which nobody has written yet. */
export function writeNewTitle(props: Partial<Title> = {}, label = 'Add title', again?: NewTitle): NewTitle | null {
  finishText();
  const key = again?.key ?? `title:${++count}`;
  const done = commit(label, (p, ctx) => (again ? restyle(p, again.id, () => props) : addTitle(p, ctx, { time: playhead(), props })), { coalesce: key, within: Infinity });
  const id = again?.id ?? (done ? useEditor.getState().selection.primary : null);
  if (!id) return null;
  startText(id, { key, label });
  return { id, key };
}

/** Ends the writing. A title without any text is taken away. */
export function finishText(): void {
  const s = session;
  if (!s) return;
  session = null;
  s.stop();
  const empty = s.field ? !s.field.value.trim() : false, focused = document.activeElement === s.field;
  if (viewer().mode.type === 'text') setViewer({ mode: SELECT });
  if (useEditor.getState().gesture?.temporary) cancel();
  if (empty && titleOf(s.id)) {
    const { history, historyIndex } = useEditor.getState(), before = history[historyIndex - 1]?.project;
    // Something may have arrived since it was added; then undo would only take back the last of the typing.
    if (s.created && history[historyIndex].coalesce === s.key && before && !findItem(before, s.id)) undo();
    // Together with the typing before it this is one step, so undo brings the title back with its text.
    else commit('Delete title', (p, ctx) => deleteItems(p, ctx, [s.id]), { coalesce: s.key, within: Infinity });
  }
  if (focused && s.back) focusStage();
  repaint();
}

/** For the text field, when it comes and goes. */
export function attachField(field: HTMLTextAreaElement | null): void {
  if (!session) return;
  if (!field) { session.field = null; return; }
  const t = titleOf(session.id), { first } = session;
  if (!t) return;
  session.field = field;
  field.value = t.text;
  field.focus({ preventScroll: true });
  if (first === 'all') field.select();
  else if (first === 'end') field.setSelectionRange(field.value.length, field.value.length);
  else { const spot = nearest(first); if (spot) mark(spot.index, spot.index, spot.line); }
  touched();
}

// ---------------------------------------------------------------- while it is going on

/** Something in the project, the selection or the playhead changed. */
function watch(): void {
  const s = session, t = s && titleOf(s.id);
  if (!s) return;
  if (!t) { finishText(); return; }
  const { gesture, selection } = useEditor.getState();
  if (gesture && !gesture.temporary) return;
  // A frozen picture or a change of somebody else that came in before it moved it. The playhead goes along, so the writing goes on.
  const start = Math.round(t.start * getProject()!.fps);
  if (start !== s.start && !player.state.playing) player.seek(start + s.offset);
  s.start = start;
  s.offset = player.state.frame - start;
  if (selection.primary !== s.id || player.state.playing || !seenNow().some((x) => x.id === s.id)) { finishText(); return; }
  // Undone or changed from somewhere else, for example in the inspector.
  if (s.field && s.composing === null && s.field.value !== t.text.replace(/\r/g, '')) { const { selectionStart, selectionEnd } = s.field; s.field.value = t.text; s.field.setSelectionRange(selectionStart, selectionEnd); touched(); }
  // Animations and fades could hide what is being written.
  player.showWhole([s.id], true);
}

function pressed(e: PointerEvent): void {
  if (!session || !(e.target instanceof Element)) return;
  session.inside = !!e.target.closest(`[${KEEPS_TEXT}], [data-ui-layer]`);
  if (!session.inside && !e.target.closest('[data-stage]')) finishText();
}
const later = (): void => { setTimeout(settle); };
/** Typing goes on after something in the bar was used; if the focus went elsewhere, the writing is over. */
function settle(): void {
  const active = document.activeElement;
  if (!session?.field || active === session.field || !document.hasFocus()) return;
  const layer = document.querySelector('[data-ui-layer]:not([data-state="closed"])');
  if (layer || (active?.closest(`[${KEEPS_TEXT}]`) && isTextEntry(active))) return;
  if (session.inside) session.field.focus({ preventScroll: true });
  else if (active && active !== document.body) finishText();
}

function touched(): void {
  if (!session) return;
  session.shown = true;
  placeField();
  repaint();
}

/** The field said that its text changed. */
export function typed(): void {
  const s = session;
  if (!s?.field) return;
  const text = s.field.value;
  s.column = s.line = null;
  commit(s.label, (p) => restyle(p, s.id, () => ({ text })), { coalesce: s.key, within: Infinity });
  touched();
}
export const composing = (on: boolean): void => { if (session) { session.composing = on ? session.field?.selectionStart ?? null : null; if (!on) typed(); } };

// ---------------------------------------------------------------- places in the text

interface Now { layout: TitleLayout; box: Box; /** Project pixels per pixel of the layout. */ scale: number }
function now(): Now | null {
  const x = session && seenNow().find((q) => q.id === session!.id), p = getProject();
  if (!x || !p) return null;
  const t = x.item as Title, layout = layoutOf(session!.field ? { ...t, text: session!.field.value } : t, p);
  return { layout, box: x.box, scale: x.box.w / layout.box.w || 1 };
}
type Caret = TitleLayout['carets'][number];
function caretAt(carets: Caret[], index: number, line: number | null): Caret | undefined {
  const same = carets.filter((c) => c.index === index);
  return same.find((c) => c.line === line) ?? same.at(-1) ?? carets.filter((c) => c.index < index).at(-1) ?? carets[0];
}
/** The place in the text next to a point of the picture. */
function nearest(at: Point): Caret | undefined {
  const n = now();
  if (!n) return undefined;
  const q = toLocal(n.box, at);
  return onLine(n.layout, lineAt(n.layout, q.y / n.scale), q.x / n.scale);
}
const lineAt = (l: TitleLayout, y: number): number => clamp(Math.round((y - l.lines[0].y) / l.lineStep), 0, l.lines.length - 1);
const onLine = (l: TitleLayout, line: number, x: number): Caret | undefined => l.carets.filter((c) => c.line === line).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];

function mark(anchor: number, focus: number, line: number | null = null): void {
  const f = session?.field;
  if (!session || !f) return;
  f.setSelectionRange(Math.min(anchor, focus), Math.max(anchor, focus), focus < anchor ? 'backward' : 'forward');
  session.line = line;
  touched();
}
const ends = (f: HTMLTextAreaElement): { anchor: number; focus: number } => (f.selectionDirection === 'backward' ? { anchor: f.selectionEnd, focus: f.selectionStart } : { anchor: f.selectionStart, focus: f.selectionEnd });

// ---------------------------------------------------------------- keyboard and mouse

/** The field has no lines of its own, so ways that depend on lines are worked out here. Returns true when the key was used. */
export function textKey(e: KeyboardEvent): boolean {
  const s = session, f = s?.field, mod = e.metaKey || e.ctrlKey;
  if (!s || !f || e.isComposing) return false;
  if (e.key === 'Escape' || e.key === 'Tab' || (e.key === 'Enter' && mod)) { finishText(); return true; }
  if (mod && !e.altKey && /^[bi]$/i.test(e.key)) { toggleStyle(e.key.toLowerCase() === 'b' ? 'bold' : 'italic'); return true; }
  if (e.key === 'PageUp' || e.key === 'PageDown') return true;
  const n = now(), side = e.key === 'Home' || (e.metaKey && e.key === 'ArrowLeft') ? 0 : e.key === 'End' || (e.metaKey && e.key === 'ArrowRight') ? 1 : null;
  const up = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
  if (!n || (side === null && !up) || (up && (mod || e.altKey))) { s.column = s.line = null; return false; }
  const { anchor, focus } = ends(f), here = caretAt(n.layout.carets, focus, s.line);
  if (!here) return false;
  let to: Caret | undefined;
  if (side !== null) { to = n.layout.carets.filter((c) => c.line === here.line).at(side ? -1 : 0); s.column = null; } else {
    s.column ??= here.x;
    const line = here.line + up;
    to = line < 0 ? n.layout.carets[0] : line >= n.layout.lines.length ? n.layout.carets.at(-1) : onLine(n.layout, line, s.column);
  }
  if (to) mark(e.shiftKey ? anchor : to.index, to.index, to.line);
  return true;
}

function toggleStyle(which: 'bold' | 'italic'): void {
  const t = session && titleOf(session.id);
  if (!t) return;
  if (which === 'bold') { const bold = (t.weight ?? 700) >= 600; commit(bold ? 'Regular' : 'Bold', (p) => restyle(p, t.id, () => ({ weight: bold ? 400 : 700 }))); }
  else commit('Italic', (p) => restyle(p, t.id, () => ({ italic: t.italic ? undefined : true })));
}

const words = new Intl.Segmenter(undefined, { granularity: 'word' });
/** The word or the paragraph around a place. */
function unitAt(text: string, index: number, unit: number): [number, number] {
  if (unit === 1) return [index, index];
  if (unit > 2) { const from = text.lastIndexOf('\n', index - 1) + 1, to = text.indexOf('\n', index); return [from, to < 0 ? text.length : to]; }
  const hit = words.segment(text).containing(Math.min(index, text.length - 1));
  return hit ? [hit.index, hit.index + hit.segment.length] : [index, index];
}

const AGAIN = { time: 400, distance: 5 };
function countPresses(s: Session, at: Point): number {
  const { presses } = s, time = performance.now(), again = time - presses.time < AGAIN.time && distance(presses.at, at) < AGAIN.distance;
  s.presses = { at, time, count: again ? presses.count + 1 : 1 };
  return Math.min(3, s.presses.count);
}

/** A press on the stage while writing. Returns false when it was not on the text: then the writing is over. */
export function pressText(down: PointerEvent, stage: Point): boolean {
  const n = now(), f = session?.field, at = toPicture(pictureRect(), stage);
  if (!session || !f || !n) return false;
  if (!contains(boxOnStage(pictureRect(), growBox(n.box, 0)), stage, 10)) { finishText(); return false; }
  down.preventDefault();
  f.focus({ preventScroll: true });
  const spot = nearest(at);
  if (!spot) return true;
  const unit = countPresses(session, stage), first = down.shiftKey ? [ends(f).anchor, ends(f).anchor] : unitAt(f.value, spot.index, unit);
  session.column = null;
  const extend = (to: Caret) => { const [a, b] = unitAt(f.value, to.index, unit); if (a < first[0]) mark(first[1], a, to.line); else mark(first[0], Math.max(b, first[1]), to.line); };
  extend(spot);
  const edge = (down.currentTarget as HTMLElement).getBoundingClientRect();
  startDrag(down, { cursor: 'text', threshold: 2, onMove(e) { const to = nearest(toPicture(pictureRect(), { x: e.clientX - edge.left, y: e.clientY - edge.top })); if (to) extend(to); } });
  return true;
}

// ---------------------------------------------------------------- what is drawn

interface Bar { x: number; y: number; w: number; h: number }
/** Places of a part of the text, line by line. */
function barsOf(l: TitleLayout, from: number, to: number): Bar[] {
  if (from >= to) return [];
  return l.lines.flatMap((_, line) => {
    const inside = l.carets.filter((c) => c.line === line && c.index >= from && c.index <= to);
    if (!inside.length) return [];
    const xs = inside.map((c) => c.x), x0 = Math.min(...xs), x1 = Math.max(...xs), end = l.carets.filter((c) => c.line === line).at(-1)!;
    // A marked line break shows as a little more than the line.
    const more = to > end.index && l.carets.some((c) => c.line === line + 1 && c.index > end.index) ? l.em * 0.18 : 0;
    return x1 - x0 + more > 0 ? [{ x: x0, y: inside[0].top, w: x1 - x0 + more, h: inside[0].bottom - inside[0].top }] : [];
  });
}
export function textMarks(): { box: Box; scale: number; empty: boolean; selected: Bar[]; composing: Bar[] } | null {
  const n = now(), f = session?.field;
  if (!n || !session || !f) return null;
  return {
    box: n.box, scale: n.scale, empty: !f.value, selected: barsOf(n.layout, f.selectionStart, f.selectionEnd),
    composing: session.composing === null ? [] : barsOf(n.layout, session.composing, f.selectionEnd),
  };
}
export function caretBox(always = false): Caret | null {
  const n = now(), f = session?.field;
  if (!n || !session || !f || (!always && (!session.shown || f.selectionStart !== f.selectionEnd))) return null;
  return caretAt(n.layout.carets, ends(f).focus, session.line) ?? null;
}
/** Keeps the field where the cursor is: input methods open their windows next to it. */
export function placeField(): void {
  const n = now(), caret = caretBox(true), f = session?.field;
  if (!n || !caret || !f) return;
  const a = (n.box.rotation * Math.PI) / 180, x = caret.x * n.scale, y = caret.top * n.scale, r = pictureRect();
  const at = toStage(r, { x: n.box.cx + x * Math.cos(a) - y * Math.sin(a), y: n.box.cy + x * Math.sin(a) + y * Math.cos(a) }), h = Math.max(8, (caret.bottom - caret.top) * n.scale * r.k);
  f.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
  f.style.height = `${Math.round(h)}px`;
}
