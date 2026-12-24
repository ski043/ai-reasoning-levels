// Everything the mouse does on the tracks and in the ruler starts here: one listener for all items finds out what lies
// under the pointer and starts the right drag.
import { shell } from '../app/Shell';
import { playhead, seekTo } from '../edit/actions';
import { findItem, isTrackLocked, itemsOn, type Placed } from '../edit/ops';
import { clearSelection, getProject, select, selectEdge, selectTransition, useEditor } from '../state/store';
import { isMac, isTextEntry } from '../ui';
import { cutWithBlade, hideBlade, hoverBlade } from './blade';
import { cutsOf, TILE_HEIGHT, tileZone, type Cut } from './cuts';
import { dragBand } from './drag-band';
import { dragTransition } from './drag-cut';
import { dragCut, dragEdge, dragSlide, dragSlip } from './drag-edges';
import { addVolumeKey, dragDiamond, dragFade, dragVolume, dragVolumeKey } from './drag-levels';
import { dragItems } from './drag-move';
import { dragMarker, dragRange, scrub } from './drag-ruler';
import { elementOf } from './elements';
import { isStill } from './facts';
import { zoneOf, type Zone } from './hit';
import { currentLayout, rowName, type RowBox } from './layout';
import { renameMarker } from './MarkerFlags';
import { flashBubble } from './marks';
import { isDragging, keepStill, pointOf, type Point } from './session';
import { hideSkim, skimTo } from './skim';
import { view } from './view';

type Pointed = Pick<PointerEvent, 'target' | 'clientX' | 'clientY'>;
export interface Hit { x: Placed; zone: Zone }

/** Pixels beside an item from which its edge can still be taken. Also closes the thin line between two items. */
const BESIDE = 3;
function itemBeside(row: RowBox, t: number): Placed | undefined {
  const p = getProject()!, away = (x: Placed) => Math.max(x.start - t, t - x.end, 0) * view.pps;
  return itemsOn(p, row.key).reduce<Placed | undefined>((best, x) => (away(x) <= BESIDE && (!best || away(x) < away(best)) ? x : best), undefined);
}

/** The item under a pointer event and which part of it. */
export function hitAt(e: Pointed): Hit | null {
  const p = getProject(), layout = currentLayout(), target = e.target as Element;
  if (!p || !layout || target.closest('[data-ruler], [data-headers], [data-own-press]')) return null;
  const id = target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId, y = view.yAt(e.clientY);
  const under = id ? undefined : layout.rows.find((r) => y >= r.top && y < r.top + r.height);
  const x = id ? findItem(p, id) : under && itemBeside(under, view.timeAt(e.clientX)), row = x && layout.rows.find((r) => r.key === x.track);
  if (!x || !row) return null;
  // Worked out from its place in time: reading it from the page would force a layout on every move.
  const at = { x: e.clientX - view.clientX(x.start), y: y - row.top, width: Math.max(1, (x.end - x.start) * view.pps - 1), pps: view.pps };
  const joined = cutsOf(p).filter((c) => c.transition);
  return { x, zone: zoneOf(p, x, row, at, { in: joined.some((c) => c.id === x.id), out: joined.some((c) => c.from?.id === x.id) }) };
}

/** The transition under a pointer event. The lower part of the track belongs to the clips, also where a transition lies on them. */
export function tileAt(e: Pointed): { cut: Cut; part: 'start' | 'end' | 'cut' } | null {
  const id = (e.target as Element).closest<HTMLElement>('[data-transition]')?.dataset.transition, main = currentLayout()?.main;
  const cut = id && cutsOf(getProject()!).find((c) => c.id === id);
  if (!cut || !main || view.yAt(e.clientY) > main.top + main.height * TILE_HEIGHT) return null;
  return { cut, part: tileZone(cut, view.pps, e.clientX - view.clientX((cut.start + cut.end) / 2)) };
}

const isLocked = (track: string) => isTrackLocked(getProject()!, track);
/** Says why nothing happens. */
function sayLocked(e: Pointed, track: string): void {
  const row = currentLayout()!.rows.find((r) => r.key === track)!;
  flashBubble({ x: e.clientX, y: e.clientY }, { main: `${rowName(row)} is locked`, tone: 'no' });
}

/** A second click on the same thing within this time is a double-click. The browser's own event goes elsewhere while the pointer is captured. */
const DOUBLE = 400;
let last = { key: '', time: 0 };
function isDouble(key: string): boolean {
  const now = performance.now(), twice = last.key === key && now - last.time < DOUBLE;
  last = twice ? { key: '', time: 0 } : { key, time: now };
  return twice;
}

// ---------------------------------------------------------------- pressing

export function onPress(e: PointerEvent): void {
  const target = e.target as Element, blade = useEditor.getState().tool === 'blade';
  // Ctrl and a click is how a Mac with one button asks for the menu.
  if (e.button !== 0 || (isMac && e.ctrlKey) || isTextEntry(target) || target.closest('[data-own-press]')) return;
  if (!blade) hideSkim();
  view.measure();
  if (target.closest('[data-ruler]')) { hideSkim(); pressRuler(e, target); return; }
  if (blade) { pressBlade(e); return; }
  const tile = tileAt(e);
  if (tile) { pressTransition(e, tile.cut, tile.part); return; }
  const hit = hitAt(e);
  if (hit) pressItem(e, hit); else pressEmpty(e);
}

function pressRuler(e: PointerEvent, target: Element): void {
  const marker = target.closest<HTMLElement>('[data-marker]')?.dataset.marker;
  if (marker) { dragMarker(e, marker, () => { if (isDouble(`marker ${marker}`)) renameMarker(marker); }); return; }
  const part = target.closest<HTMLElement>('[data-range-part]')?.dataset.rangePart;
  if (part) dragRange(e, part as 'start' | 'end' | 'all'); else scrub(e);
}

function pressBlade(e: PointerEvent): void {
  const x = hitAt(e)?.x;
  e.preventDefault();
  if (x && isLocked(x.track) && !e.shiftKey) { sayLocked(e, x.track); return; }
  cutWithBlade(pointOf(e), x?.id ?? null);
}

function pressTransition(e: PointerEvent, cut: Cut, part: 'start' | 'end' | 'cut'): void {
  if (isLocked('main')) { sayLocked(e, 'main'); return; }
  const click = () => {
    selectTransition(cut.id);
    if (isDouble(`transition ${cut.id}`)) shell.setInspectorOpen(true);
  };
  if (part !== 'cut') dragTransition(e, cut.id, part, click);
  // A transition from black has no clip before it, so there the clip begins earlier or later.
  else if (cut.from) dragCut(e, cut.id, click);
  else dragEdge(e, cut.id, 'start', click);
}

function pressEmpty(e: PointerEvent): void {
  dragBand(e, (p) => {
    if (p.shift || p.mod) return;
    clearSelection();
    seekTo(Math.max(0, p.t));
  });
}

function pressItem(e: PointerEvent, { x, zone }: Hit): void {
  const id = x.id, { tool, selection } = useEditor.getState(), click = (p: Point) => clickItem(p, x);
  if (isLocked(x.track)) { sayLocked(e, x.track); pressEmpty(e); return; }
  const diamond = (e.target as Element).closest<HTMLElement>('[data-key]');
  if (diamond && elementOf(id)?.contains(diamond)) { dragDiamond(e, id, Number(diamond.dataset.key)); return; }
  const p = pointOf(e), slipping = (p.alt && p.mod && !isStill(x.item)) || (tool === 'slip' && !p.alt);
  // Selected as soon as it is pressed, so the drag already shows what it moves.
  if (!p.shift && !p.mod && zone.part !== 'cut' && !selection.ids.includes(id)) select([id], { linked: p.alt ? false : undefined });
  if (p.alt && p.mod && slipping) { dragSlip(e, id, click); return; }
  switch (zone.part) {
    case 'start': case 'end': dragEdge(e, id, zone.part, (at) => clickEdge(at, x, id, zone.part as 'start' | 'end')); return;
    case 'cut': dragCut(e, zone.later, (at) => clickEdge(at, x, zone.later, 'cut')); return;
  }
  if (tool === 'slip') { (slipping ? dragSlip : dragSlide)(e, id, click); return; }
  switch (zone.part) {
    case 'fadeIn': case 'fadeOut': dragFade(e, id, zone.part, click); return;
    case 'volumeKey': dragVolumeKey(e, id, zone.key); return;
    case 'volume': if (p.alt) { dragVolume(e, id, (at) => addVolumeKey(id, at.t)); return; } dragVolumeOrItem(e, id, click); return;
    default: dragItems(e, id, click);
  }
}

/** On the volume line the first few pixels decide: up or down is volume, sideways moves the item. */
function dragVolumeOrItem(down: PointerEvent, id: string, click: (p: Point) => void): void {
  const off = new AbortController(), { signal } = off;
  keepStill(down, signal, () => false);
  window.addEventListener('pointermove', (e) => {
    const dx = Math.abs(e.clientX - down.clientX), dy = Math.abs(e.clientY - down.clientY);
    if (Math.max(dx, dy) < 3) return;
    off.abort();
    if (dy >= dx) dragVolume(down, id, click); else dragItems(down, id, click);
  }, { signal });
  window.addEventListener('pointerup', (e) => { off.abort(); click(pointOf(e)); }, { signal });
  window.addEventListener('pointercancel', () => off.abort(), { signal });
}

function clickItem(at: Point, x: Placed): void {
  if (at.shift || at.mod) { select([x.id], { mode: 'toggle' }); return; }
  // Alt picks one item out of a linked group.
  select([x.id], { linked: at.alt ? false : undefined });
  if (isDouble(x.id)) open(x);
}
/** Selects the edge or the cut itself, so that the keys can move it. */
function clickEdge(at: Point, x: Placed, id: string, edge: 'start' | 'end' | 'cut'): void {
  if (at.shift || at.mod) { select([x.id], { mode: 'toggle' }); return; }
  selectEdge(id, edge);
  if (isDouble(x.id)) { select([x.id]); open(x); }
}
function open(x: Placed): void { if (x.kind === 'title') editText(x); else shell.setInspectorOpen(true); }

/** The viewer or the inspector puts the cursor into the text. The title has to be on screen for that. */
export function editText(x: Placed): void {
  const now = playhead();
  if (now < x.start || now >= x.end) seekTo((x.start + x.end) / 2);
  shell.setInspectorOpen(true);
  requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('rushes:edit-text', { detail: { id: x.id } })));
}

// ---------------------------------------------------------------- hovering

const CURSORS: Record<Zone['part'], string> = { body: 'default', start: 'w-resize', end: 'e-resize', cut: 'col-resize', fadeIn: 'ew-resize', fadeOut: 'ew-resize', volume: 'ns-resize', volumeKey: 'move' };
type Hover = Pointed & Pick<PointerEvent, 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey'>;
let resting: Hover | null = null, hovering = 0;

export function onHover(e: PointerEvent): void {
  resting = e;
  if (!e.buttons) soon();
}
/** A held key changes what a press would do, also while the mouse rests. */
export function onHoverKey({ altKey, shiftKey, metaKey, ctrlKey }: KeyboardEvent): void {
  if (!resting || (resting.altKey === altKey && resting.shiftKey === shiftKey && resting.metaKey === metaKey && resting.ctrlKey === ctrlKey)) return;
  const { target, clientX, clientY } = resting;
  resting = { target, clientX, clientY, altKey, shiftKey, metaKey, ctrlKey };
  soon();
}
/** Another tool is in use. */
export function changeHover(): void {
  hideBlade();
  hideSkim();
  soon();
}
export function onLeave(): void { resting = null; cancelAnimationFrame(hovering); hideBlade(); hideSkim(); }
function soon(): void {
  cancelAnimationFrame(hovering);
  hovering = requestAnimationFrame(() => { if (resting && !isDragging()) hover(resting); });
}

function hover(e: Hover): void {
  const el = view.element, target = e.target as Element, blade = useEditor.getState().tool === 'blade';
  if (!el || !getProject()) return;
  if (target.closest('[data-headers], [data-own-press]')) { hideSkim(); hideBlade(); el.style.cursor = ''; return; }
  if (!blade || target.closest('[data-ruler]')) skimTo(view.timeAt(e.clientX));
  if (target.closest('[data-ruler]')) { if (blade) hideBlade(); el.style.cursor = ''; return; }
  const hit = hitAt(e), locked = !!hit && isLocked(hit.x.track);
  if (blade) hoverBlade(pointOf(e), hit?.x.id ?? null);
  el.style.cursor = locked && !(blade && e.shiftKey) ? 'not-allowed' : blade ? 'crosshair' : cursorAt(e, hit);
}
function cursorAt(e: Hover, hit: Hit | null): string {
  const tile = tileAt(e), at = pointOf(e), { part } = hit?.zone ?? {};
  if (tile) return tile.part !== 'cut' ? 'ew-resize' : tile.cut.from ? 'col-resize' : 'w-resize';
  if (!hit || !part) return '';
  if (at.alt && at.mod && !isStill(hit.x.item)) return 'ew-resize';
  if (part === 'start' || part === 'end' || part === 'cut') return CURSORS[part];
  if (useEditor.getState().tool === 'slip') return at.alt ? 'grab' : isStill(hit.x.item) ? 'default' : 'ew-resize';
  return part === 'volume' && at.alt ? 'copy' : CURSORS[part];
}
