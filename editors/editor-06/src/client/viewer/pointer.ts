// Mouse, wheel and keyboard on the stage.
import type { Title } from '@shared/types';
import { runCommand } from '../edit/commands';
import { player } from '../engine/player';
import { clearSelection, commit, getProject, select, useEditor } from '../state/store';
import { ignoresShortcuts, openMenu } from '../ui';
import { applyCrop, dragCrop, leaveCrop, nudgeCrop, startCrop } from './crop';
import { dragCorner, dragMask, dragMove, dragPathPoint, dragSide, dragTurn, nudgeItems } from './drags';
import { dragLeave, dragOver, drop } from './drop';
import { contains, distance, toLocal, type Point } from './geometry';
import { TURN_CURSOR, cursorFor, handleAt, isCorner, isSide } from './handles';
import { live, show } from './live';
import { pictureMenu } from './menu';
import { cropHandles, handlesNow } from './paint';
import { pathOf, pathPointAt } from './path';
import { endPick, insidePicture, look, loupe } from './pick';
import { pull } from './pull';
import { hitsAt, isMediaItem, primaryNow, seenNow, selectedNow, type Seen } from './seen';
import { blurStage, focusStage } from './surface';
import { isUnwritten, pressText, startText } from './text';
import { areaBoxOnStage, maskOnStage } from './stage-boxes';
import { boxOnStage, canPan, panBy, pictureRect, toPicture, viewer, zoomBy } from './view';

/** Thin things can be hit from this many stage pixels away. */
const REACH = 7;
const SAME_PLACE = 4;
/** A second click could still become a double click. */
const DOUBLE_CLICK = 260;
/** An unselected item in front is only preferred to a selected one when it is clearly smaller. */
const SMALLER = 0.6;

/** The picture itself and what opens from it. */
const KEEPS_STAGE = '[data-stage], [data-ui-layer], [data-messages]';

const ARROWS: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

export function listenToStage(surface: HTMLElement): () => void {
  const off = new AbortController(), { signal } = off;
  const here = (e: MouseEvent): Point => { const b = surface.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const hitsNear = (stage: Point): Seen[] => { const r = pictureRect(); return hitsAt(seenNow(), toPicture(r, stage), REACH / r.k); };
  // `sinceText` counts presses since one ended the writing. The rest of that double click must not open anything.
  let over = false, space = false, panned = false, sinceText = Infinity, lastClick: { at: Point; id: string } | null = null, deeper: ReturnType<typeof setTimeout> | undefined, lastMove: MouseEvent | null = null;

  // -------------------------------------------------------------- what is under the pointer

  const cursorAt = (e: MouseEvent): { cursor: string; hover: string | null } => {
    const { mode, full } = viewer(), at = here(e);
    if (space) return { cursor: 'grab', hover: null };
    if (full) return { cursor: 'default', hover: null };
    if (mode.type === 'pick') return { cursor: 'crosshair', hover: null };
    if (mode.type === 'text') { const x = seenNow().find((q) => q.id === mode.id); return { cursor: x && contains(boxOnStage(pictureRect(), x.box), at, 10) ? 'text' : 'default', hover: null }; }
    if (mode.type === 'crop') {
      const h = handleAt(cropHandles(mode, viewer().area), at);
      return { cursor: h ? cursorFor(h, mode.full.rotation) : contains(areaBoxOnStage(mode), at) ? 'move' : 'default', hover: null };
    }
    if (player.state.playing) return { cursor: 'default', hover: null };
    const now = handlesNow(), h = now && handleAt(now.set, at);
    if (now && h) return { cursor: h === 'rotate' ? TURN_CURSOR : cursorFor(h, now.set.frame.rotation), hover: null };
    if (now?.mask && onMask(now.mask, at)) return { cursor: 'move', hover: null };
    const primary = primaryNow(), path = primary && pathOf(primary), r = pictureRect();
    if (path && pathPointAt(path, toPicture(r, at), REACH / r.k)) return { cursor: 'move', hover: null };
    const x = target(hitsNear(at));
    return { cursor: x && selectedNow().some((s) => s.id === x.id) ? 'move' : 'default', hover: x?.id ?? null };
  };
  const refresh = (e: MouseEvent | null = lastMove) => {
    if (!e || viewer().dragging) return;
    lastMove = e;
    // Coming back later is a new click, not a repeated one.
    if (lastClick && e.type === 'pointermove' && distance(lastClick.at, here(e)) > SAME_PLACE) lastClick = null;
    const { cursor, hover } = cursorAt(e);
    if (surface.style.cursor !== cursor) surface.style.cursor = cursor;
    if (live.hover !== hover) show({ hover });
  };
  const onMask = (x: Seen, at: Point): boolean => {
    const { box, line } = maskOnStage(x);
    return line ? Math.abs(toLocal(box, at).y) <= REACH : contains(box, at);
  };

  /** The item a press belongs to: the one in front, unless a selected one of about the same size lies below it. */
  const target = (hits: Seen[]): Seen | undefined => {
    const top = hits[0], { ids } = useEditor.getState().selection, chosen = hits.find((x) => ids.includes(x.id));
    if (!chosen || !top || top === chosen) return top;
    return top.box.w * top.box.h < SMALLER * chosen.box.w * chosen.box.h ? top : chosen;
  };

  // -------------------------------------------------------------- pressing

  const pan = (e: PointerEvent) => {
    let from = here(e);
    pull(e, { cursor: 'grabbing', onMove(s) { panned = true; panBy(s.stage.x - from.x, s.stage.y - from.y); from = s.stage; } });
  };

  const click = (id: string, at: Point) => {
    const again = lastClick && distance(lastClick.at, at) <= SAME_PLACE && useEditor.getState().selection.primary === lastClick.id;
    lastClick = { at, id };
    if (!again) { if (useEditor.getState().selection.ids.length > 1) select([id]); return; }
    // The same place again: the item behind it, and after the last one the first.
    const hits = hitsNear(at), next = hits[(hits.findIndex((x) => x.id === id) + 1) % hits.length];
    if (!next || next.id === id) return;
    clearTimeout(deeper);
    deeper = setTimeout(() => { select([next.id]); lastClick = { at, id: next.id }; refresh(); }, DOUBLE_CLICK);
  };

  const press = (e: PointerEvent) => {
    clearTimeout(deeper);
    sinceText++;
    const at = here(e), { mode, full } = viewer();
    if (e.button === 1 || (e.button === 0 && space)) { e.preventDefault(); if (canPan()) pan(e); return; }
    if (e.button !== 0) return;
    if (full) { runCommand('play'); return; }
    if (mode.type === 'pick') { e.preventDefault(); const seen = look(insidePicture(at)); if (seen) endPick(seen.hex); return; }
    if (mode.type === 'text') {
      if (pressText(e, at)) return;
      // The first press next to the text only ends the writing, unless it is on another title.
      sinceText = 0;
      if (hitsNear(at)[0]?.kind !== 'title') { e.preventDefault(); return; }
    }
    e.preventDefault();
    if (mode.type === 'crop') {
      const h = handleAt(cropHandles(mode, viewer().area), at);
      focusStage();
      if (h || contains(areaBoxOnStage(mode), at)) dragCrop(e, h);
      return;
    }
    const add = e.shiftKey || e.metaKey || e.ctrlKey, now = handlesNow();
    if (now && !add) {
      const h = handleAt(now.set, at);
      if (h || (now.mask && onMask(now.mask, at))) focusStage();
      if (now.mask && (h || onMask(now.mask, at))) { dragMask(e, now.mask, h); return; }
      if (h === 'rotate') { dragTurn(e, now.items); return; }
      if (h && isCorner(h)) { dragCorner(e, now.items, h); return; }
      if (h && isSide(h)) { dragSide(e, now.items[0], h); return; }
      const primary = primaryNow(), path = primary && pathOf(primary), r = pictureRect(), point = path && pathPointAt(path, toPicture(r, at), REACH / r.k);
      if (primary && point && path.points.length > 1) { focusStage(); dragPathPoint(e, primary, point.t, point.at, () => player.seek(Math.round((primary.item.start + point.t) * (getProject()?.fps ?? 30)))); return; }
    }
    const hits = hitsNear(at), x = target(hits);
    if (!x) { lastClick = null; if (!add) clearSelection(); blurStage(); if (canPan()) pan(e); return; }
    player.pause();
    focusStage();
    const chosen = useEditor.getState().selection.ids.includes(x.id);
    if (add) { lastClick = null; select([x.id], { mode: 'toggle' }); if (chosen) return; } else if (!chosen) { lastClick = { at, id: x.id }; select([x.id]); }
    const list = selectedNow();
    // The first click on something only selects it; what comes after goes deeper.
    if (list.length) dragMove(e, list, () => { if (!add && chosen) click(x.id, at); });
  };

  const doubleClick = (e: MouseEvent) => {
    clearTimeout(deeper);
    const { mode, full } = viewer(), at = here(e);
    if (full) return;
    if (mode.type === 'crop') { if (contains(areaBoxOnStage(mode), at)) applyCrop(); return; }
    if (mode.type !== 'select' || sinceText === 1 || e.shiftKey || e.metaKey || e.ctrlKey) return;
    const hits = hitsNear(at), primary = hits.find((x) => x.id === useEditor.getState().selection.primary) ?? hits[0];
    if (!primary) { runCommand('play'); return; }
    open(primary, toPicture(pictureRect(), at));
  };
  const open = (x: Seen, at?: Point) => { if (x.kind === 'title') startText(x.id, { first: at && !isUnwritten(x.item as Title) ? at : 'all' }); else if (isMediaItem(x)) startCrop(x.id); };

  const menu = (e: MouseEvent) => {
    e.preventDefault();
    if (viewer().mode.type !== 'select' || viewer().full) return;
    // From the keyboard the menu belongs to what is selected.
    const byKey = e.button !== 2 && !e.ctrlKey, hits = byKey ? selectedNow() : hitsNear(here(e)), x = byKey ? primaryNow() : target(hits), { ids } = useEditor.getState().selection;
    if (!byKey) { if (!x) clearSelection(); else if (!ids.includes(x.id)) select([x.id]); }
    const b = surface.getBoundingClientRect();
    openMenu(byKey ? { clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 } : e, pictureMenu(hits), 'Picture');
  };

  // -------------------------------------------------------------- wheel and keys

  const wheel = (e: WheelEvent) => {
    if (viewer().full) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const lines = e.deltaMode ? 16 : 1, by = Math.max(-40, Math.min(40, e.deltaY * lines));
      zoomBy(Math.exp(-by * (e.ctrlKey && Math.abs(e.deltaY) < 30 ? 0.012 : 0.006)), here(e));
    } else if (canPan()) { e.preventDefault(); panBy(-e.deltaX, -e.deltaY); }
    refresh(e);
  };

  const arrows = (e: KeyboardEvent): Point | null => { const d = ARROWS[e.key], n = e.shiftKey ? 10 : 1; return d && !e.metaKey && !e.ctrlKey && !e.altKey ? { x: d.x * n, y: d.y * n } : null; };
  const used = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); };

  const key = (e: KeyboardEvent) => {
    if (e.target !== surface || viewer().mode.type !== 'select' || viewer().full || player.state.playing) return;
    const by = arrows(e), list = selectedNow();
    if (by && list.length) {
      used(e);
      const ids = list.map((x) => x.id);
      commit('Nudge in picture', nudgeItems(ids, by), { coalesce: `nudge-picture:${ids.join()}` });
    } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && list.length === 1) { used(e); open(list[0]); }
  };

  /** Keys of the modes work wherever the focus is, but not while something else is open or typed in. */
  const modeKey = (e: KeyboardEvent) => {
    const { mode } = viewer();
    if (ignoresShortcuts(e)) return;
    const by = arrows(e);
    if (mode.type === 'crop') {
      if (e.key === 'Enter') { used(e); applyCrop(); } else if (e.key === 'Escape') { used(e); leaveCrop(); } else if (by) { used(e); nudgeCrop(by); }
    } else if (mode.type === 'pick') {
      const r = pictureRect(), at = loupe.get() ?? { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      if (e.key === 'Escape') { used(e); endPick(); } else if (e.key === 'Enter') { used(e); const seen = look(at); if (seen) endPick(seen.hex); } else if (by) { used(e); loupe.move(insidePicture({ x: at.x + by.x, y: at.y + by.y })); }
    } else if (e.key === ' ' && over && !e.repeat && !space && mode.type === 'select' && !viewer().full && canPan()) {
      // With an enlarged picture under the pointer Space takes hold of it; a short press still plays.
      used(e);
      space = true;
      panned = false;
      refresh();
    } else if (e.key === ' ' && space) used(e);
  };
  const keyUp = (e: KeyboardEvent) => {
    if (e.key !== ' ' || !space) return;
    used(e);
    space = false;
    refresh();
    if (!panned) runCommand('play');
  };

  surface.addEventListener('pointermove', (e) => { over = true; if (viewer().mode.type === 'pick') loupe.move(insidePicture(here(e))); refresh(e); }, { signal });
  surface.addEventListener('pointerleave', () => { over = false; lastMove = null; if (live.hover) show({ hover: null }); }, { signal });
  surface.addEventListener('pointerdown', press, { signal });
  // The middle button would start the browser's own scrolling.
  surface.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }, { signal });
  surface.addEventListener('dblclick', doubleClick, { signal });
  surface.addEventListener('contextmenu', menu, { signal });
  surface.addEventListener('wheel', wheel, { signal, passive: false });
  surface.addEventListener('keydown', key, { signal });
  // Whoever clicked somewhere else means the timeline with the arrow keys, not what is selected in the picture.
  window.addEventListener('pointerdown', (e) => { if (e.target instanceof Element && !e.target.closest(KEEPS_STAGE)) blurStage(); }, { signal, capture: true });
  surface.addEventListener('dragover', dragOver, { signal });
  surface.addEventListener('dragleave', dragLeave, { signal });
  surface.addEventListener('drop', (e) => void drop(e), { signal });
  window.addEventListener('keydown', modeKey, { signal, capture: true });
  window.addEventListener('keyup', keyUp, { signal, capture: true });
  window.addEventListener('blur', () => { space = false; }, { signal });
  const watching = [useEditor.subscribe(() => refresh()), player.subscribe((s) => { if (!s.playing) refresh(); else if (live.hover) show({ hover: null }); })];
  return () => { off.abort(); clearTimeout(deeper); watching.forEach((stop) => stop()); };
}
