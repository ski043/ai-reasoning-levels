import { useEffect, useRef, useState } from 'preact/hooks';
import * as actions from '../actions.ts';
import * as ops from '../ops.ts';
import { beginGesture, edit, emit, endGesture, mediaById, select, state, subscribe, updateGesture, useStore } from '../store.ts';
import { frameTime, onTime, player, seek } from '../engine/player.ts';
import { onAsset } from '../engine/assets.ts';
import { itemDuration, itemEnd, projectDuration, speedOf, transitionWindows } from '../../../shared/timeline.ts';
import type { Clip, Project } from '../../../shared/types.ts';
import { DRAWN, HEADER, RULER, layout, rowOf, type Layout, type Row } from './timeline-model.ts';
import { draw, tOf, xOf, type Extras, type View } from './timeline-draw.ts';
import { drag as libraryDrag } from './drag.ts';
import { Button, ContextMenu, type MenuItem } from './widgets.tsx';

type Part = 'body' | 'left' | 'right' | 'fadeIn' | 'fadeOut' | 'volume';
type Hit =
  | { type: 'item'; ref: ops.Ref; part: Part; row: Row }
  | { type: 'transition'; clipId: string }
  | { type: 'ruler' }
  | { type: 'marker'; id: string }
  | { type: 'empty'; row?: Row };

const view: View = { pps: 80, scrollX: 0, scrollY: 0, width: 800, height: 260 };
const extra: Extras = { playhead: 0, snapLine: null, marquee: null, drop: null };
let dirty = true;
const redraw = () => (dirty = true);

export function zoomBy(factor: number, aroundX = view.width / 2) {
  const t = tOf(view, aroundX);
  view.pps = Math.min(Math.max(view.pps * factor, 1), 1200);
  view.scrollX = Math.max(0, t * view.pps - (aroundX - HEADER));
  redraw();
  emit();
}

export function zoomFit() {
  const p = state.project;
  if (!p) return;
  const d = Math.max(projectDuration(p), 5);
  view.pps = Math.min(1200, Math.max(1, (view.width - HEADER - 60) / d));
  view.scrollX = 0;
  redraw();
  emit();
}

function hitTest(p: Project, l: Layout, x: number, y: number): Hit {
  if (y < RULER) {
    const m = (p.markers ?? []).find((m) => Math.abs(xOf(view, m.t) - x) < 6 && y > 8);
    return m ? { type: 'marker', id: m.id } : { type: 'ruler' };
  }
  const yy = y + view.scrollY;
  const row = l.rows.find((r) => yy >= r.y && yy < r.y + r.h);
  if (!row || x < HEADER) return { type: 'empty', row };
  if (row.type === 'main') {
    for (const w of transitionWindows(p)) {
      const a = xOf(view, w.start);
      const b = a + Math.max(10, (w.end - w.start) * view.pps);
      if (x >= a && x <= b && yy > row.y + 18 && yy < row.y + 52) return { type: 'transition', clipId: w.to.id };
    }
  }
  const found: { ref: ops.Ref; part: Part; d: number }[] = [];
  for (const kind of DRAWN) {
    for (const it of ops.listOf({ ...p }, kind)) {
      if (rowOf(l, kind, it) !== row) continue;
      const a = xOf(view, it.start);
      const b = a + Math.max(3, (ops.endOf(kind, it) - it.start) * view.pps);
      if (x < a - 4 || x > b + 4) continue;
      const r = ops.ref(kind, it.id);
      const chosen = state.selection.has(r);
      let part: Part = 'body';
      const edge = Math.min(9, (b - a) / 4);
      if (chosen && kind !== 'title' && kind !== 'caption' && yy < row.y + 13) {
        if (Math.abs(x - Math.min(b - 6, Math.max(a + 6, a + it.fadeIn * view.pps))) < 7) part = 'fadeIn';
        else if (Math.abs(x - Math.max(a + 6, Math.min(b - 6, b - it.fadeOut * view.pps))) < 7) part = 'fadeOut';
      }
      if (part === 'body') {
        if (x - a < edge) part = 'left';
        else if (b - x < edge) part = 'right';
        else if (chosen && (kind === 'audio' || kind === 'clip') && mediaById(it.mediaId)?.hasAudio) {
          const top = kind === 'clip' ? row.y + row.h - 26 : row.y + 2;
          const h = kind === 'clip' ? 26 : row.h - 3;
          if (Math.abs(yy - (top + h - (it.volume / 2) * h)) < 4) part = 'volume';
        }
      }
      // Prefer the item the pointer is really inside of.
      found.push({ ref: r, part, d: x >= a && x <= b ? 0 : 1 });
    }
  }
  found.sort((a, b) => a.d - b.d);
  return found.length ? { type: 'item', ref: found[0].ref, part: found[0].part, row } : { type: 'empty', row };
}

/** Times that dragged edges stick to. */
function snapPoints(p: Project, skip: Set<ops.Ref>) {
  const points = [0, player.time, ...(p.markers ?? []).map((m) => m.t)];
  for (const kind of DRAWN) for (const it of ops.listOf({ ...p }, kind)) if (!skip.has(ops.ref(kind, it.id))) points.push(it.start, ops.endOf(kind, it));
  return points;
}

function snap(points: number[], t: number): number | null {
  if (!state.snapping) return null;
  let best: number | null = null;
  for (const p of points) if (Math.abs(p - t) * view.pps < 8 && (best === null || Math.abs(p - t) < Math.abs(best - t))) best = p;
  return best;
}

/** Starts a pointer drag; `move` also runs while the view auto-scrolls. */
function track(e: PointerEvent, el: HTMLElement, move: (x: number, y: number, ev: PointerEvent) => void, up: (cancelled: boolean) => void) {
  const rect = () => el.getBoundingClientRect();
  let last = e;
  let auto = 0;
  const run = (ev: PointerEvent) => {
    last = ev;
    const r = rect();
    move(ev.clientX - r.left, ev.clientY - r.top, ev);
    redraw();
  };
  const scroll = () => {
    const r = rect();
    const over = last.clientX > r.right - 30 ? 1 : last.clientX < r.left + HEADER + 20 && view.scrollX > 0 ? -1 : 0;
    if (over && Math.abs(last.clientX - e.clientX) > 8) {
      view.scrollX = Math.max(0, view.scrollX + over * 10);
      run(last);
    }
    auto = requestAnimationFrame(scroll);
  };
  const finish = (cancelled: boolean) => {
    cancelAnimationFrame(auto);
    window.removeEventListener('pointermove', run);
    window.removeEventListener('pointerup', done);
    window.removeEventListener('keydown', key, true);
    extra.snapLine = null;
    extra.marquee = null;
    up(cancelled);
    redraw();
  };
  const done = () => finish(false);
  const key = (k: KeyboardEvent) => {
    if (k.key === 'Escape') {
      k.stopPropagation();
      finish(true);
    }
  };
  window.addEventListener('pointermove', run);
  window.addEventListener('pointerup', done);
  window.addEventListener('keydown', key, true);
  auto = requestAnimationFrame(scroll);
}

function trim(p: Project, r: ops.Ref, side: 'left' | 'right', t: number) {
  const { kind } = ops.splitRef(r);
  const it = ops.find(p, r);
  const frame = 1 / p.fps;
  if (kind === 'title' || kind === 'caption') {
    if (side === 'left') it.start = Math.max(0, Math.min(t, it.end - frame));
    else it.end = Math.max(t, it.start + frame);
    return;
  }
  const m = it.mediaId ? mediaById(it.mediaId) : undefined;
  const limit = m && m.type !== 'image' ? m.duration! : Infinity;
  const speed = speedOf(it);
  const apply = () => {
    if (side === 'left') {
      let delta = t - it.start; // timeline seconds
      delta = Math.min(delta, itemDuration(it) - frame);
      // Cannot go before the start of the file or of the timeline.
      if (limit !== Infinity) delta = Math.max(delta, -it.in / speed);
      const free = kind !== 'clip' || !state.magnet;
      if (free) delta = Math.max(delta, -it.start);
      if (kind === 'clip' && !state.magnet) {
        const before = p.clips.filter((c) => c.id !== it.id && c.start < it.start).map(itemEnd);
        delta = Math.max(delta, Math.max(0, ...before) - it.start);
      }
      if (limit === Infinity) it.out -= delta * speed;
      else it.in = Math.max(0, it.in + delta * speed);
      it.start = Math.max(0, it.start + delta);
      if (it.keyframes) it.keyframes = it.keyframes.map((k: any) => ({ ...k, t: k.t - delta }));
    } else {
      let end = Math.max(t, it.start + frame);
      if (kind === 'clip' && !state.magnet) {
        const next = Math.min(Infinity, ...p.clips.filter((c) => c.id !== it.id && c.start > it.start).map((c) => c.start));
        end = Math.min(end, next);
      }
      it.out = Math.min(limit, it.in + (end - it.start) * speed);
    }
    const d = itemDuration(it);
    it.fadeIn = Math.min(it.fadeIn, d);
    it.fadeOut = Math.min(it.fadeOut, d);
  };
  if (kind === 'clip') ops.mainEdit(p, state.magnet, apply);
  else apply();
}

/** Moves the dragged item (and other selected ones) by dt, maybe to another row. */
function moveItems(p: Project, lead: ops.Ref, refs: ops.Ref[], dt: number, row: Row | undefined, pointerT: number) {
  const { kind } = ops.splitRef(lead);
  const item = ops.find(p, lead);
  // Between the video track and overlay tracks.
  if (refs.length === 1 && kind === 'clip' && row?.type === 'overlay') {
    ops.mainEdit(p, state.magnet, () => (p.clips = p.clips.filter((c) => c.id !== item.id)));
    const { transition, background, ...rest } = item;
    const o = { ...rest, kind: 'media' as const, start: Math.max(0, item.start + dt), track: row.track };
    o.track = ops.freeTrack((p.overlays ??= []), o.start, itemEnd(o), row.track);
    p.overlays.push(o);
    return;
  }
  if (refs.length === 1 && kind === 'overlay' && row?.type === 'main' && item.mediaId) {
    p.overlays = p.overlays!.filter((o) => o.id !== item.id);
    const { kind: _k, track: _t, w, h, blend, radius, borderWidth, borderColor, shadow, ...rest } = item;
    const clip = { ...rest, x: 0.5, y: 0.5, scale: 1, rotation: 0 } as Clip;
    ops.insertClip(p, clip, state.magnet ? pointerT : Math.max(0, item.start + dt), state.magnet);
    return;
  }
  const others = refs.filter((r) => !r.startsWith('clip:'));
  if (kind === 'clip' && state.magnet) {
    const moving = new Set(refs.filter((r) => r.startsWith('clip:')).map((r) => r.slice(5)));
    ops.mainEdit(p, true, () => {
      const rest = p.clips.filter((c) => !moving.has(c.id)).sort((a, b) => a.start - b.start);
      const moved = p.clips.filter((c) => moving.has(c.id)).sort((a, b) => a.start - b.start);
      let at = 0;
      let index = 0;
      while (index < rest.length && pointerT > at + itemDuration(rest[index]) / 2) at += itemDuration(rest[index++]);
      rest.splice(index, 0, ...moved);
      let t = 0;
      for (const c of rest) { c.start = t; t += itemDuration(c); }
      p.clips = rest;
    });
    return;
  }
  // The earliest item stops at zero and the rest keep their spacing.
  const earliest = Math.min(...refs.map((r) => ops.startOf(ops.splitRef(r).kind, ops.find(p, r))));
  dt = Math.max(dt, -earliest);
  for (const r of kind === 'clip' ? refs : others) {
    const k = ops.splitRef(r).kind;
    const it = ops.find(p, r);
    ops.setStart(k, it, ops.startOf(k, it) + dt);
  }
  if (row && (kind === 'audio' && row.type === 'audio' || kind === 'overlay' && row.type === 'overlay')) item.track = row.track;
  if (kind === 'audio' && row === undefined) item.track = Math.max(0, ...p.audio.map((a) => (a.track ?? 0))) + 1;
  if (kind === 'audio' || kind === 'overlay') {
    const list = ops.listOf(p, kind);
    item.track = ops.freeTrack(list, item.start, itemEnd(item), item.track ?? (kind === 'audio' ? 0 : 1), item.id);
  }
  if (kind === 'clip') ops.separate(p, item.id);
}

export function Timeline() {
  const s = useStore();
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuItem | null)[] } | null>(null);

  useEffect(() => {
    const el = canvas.current!;
    const c = el.getContext('2d')!;
    let id = 0;
    let scrollTimeFollow = false;
    const loop = () => {
      id = requestAnimationFrame(loop);
      const p = state.project;
      if (!dirty || !p) return;
      dirty = false;
      const l = layout(p);
      view.scrollY = Math.max(0, Math.min(view.scrollY, l.height - view.height));
      const dpr = window.devicePixelRatio || 1;
      if (el.width !== Math.round(view.width * dpr) || el.height !== Math.round(view.height * dpr)) {
        el.width = Math.round(view.width * dpr);
        el.height = Math.round(view.height * dpr);
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      extra.playhead = player.time;
      draw(c, p, l, view, state.selection, extra);
    };
    loop();
    const ro = new ResizeObserver(([entry]) => {
      view.width = entry.contentRect.width;
      view.height = entry.contentRect.height;
      el.style.width = view.width + 'px';
      el.style.height = view.height + 'px';
      redraw();
    });
    ro.observe(host.current!);
    const offs = [
      subscribe(redraw), onAsset(redraw),
      onTime(() => {
        redraw();
        // Keep the playhead in view.
        if (!scrollTimeFollow) {
          const x = xOf(view, player.time);
          if (x > view.width - 24 || x < HEADER) view.scrollX = Math.max(0, player.time * view.pps - (player.playing ? 40 : (view.width - HEADER) / 2));
        }
      }),
    ];
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomBy(Math.exp(-e.deltaY * 0.01), Math.max(HEADER, e.clientX - r.left));
      else {
        const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
        const p = state.project!;
        const tall = layout(p).height > view.height;
        view.scrollX = Math.max(0, view.scrollX + (horizontal || (tall ? 0 : e.deltaY)));
        if (!horizontal && tall) view.scrollY = Math.max(0, view.scrollY + e.deltaY);
        redraw();
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    (el as any).setScrubbing = (v: boolean) => (scrollTimeFollow = v);
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
      offs.forEach((f) => f());
      el.removeEventListener('wheel', wheel);
    };
  }, []);

  const local = (e: MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: PointerEvent) => {
    const p = state.project;
    if (!p || e.button !== 0) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    const el = canvas.current!;
    const { x, y } = local(e);
    const l = layout(p);
    const hit = hitTest(p, l, x, y);
    const add = e.shiftKey || e.metaKey || e.ctrlKey;

    if (hit.type === 'ruler') {
      const points = snapPoints(p, new Set()).filter((t) => t !== player.time);
      const go = (px: number) => {
        const t = Math.max(0, tOf(view, px));
        seek(snap(points, t) ?? t);
      };
      (el as any).setScrubbing(true);
      go(x);
      return track(e, el, (px) => go(px), () => (el as any).setScrubbing(false));
    }
    if (hit.type === 'marker') {
      select([ops.ref('marker', hit.id)], add);
      const m = p.markers!.find((m) => m.id === hit.id)!;
      let moved = false;
      return track(e, el, (px) => {
        if (!moved && Math.abs(px - x) < 4) return;
        if (!moved) { beginGesture('Move marker'); moved = true; }
        updateGesture((p) => (p.markers!.find((k) => k.id === m.id)!.t = Math.max(0, ops.snapFrame(p, m.t + (px - x) / view.pps))));
      }, (c) => (moved ? endGesture(c) : seek(m.t)));
    }
    if (hit.type === 'transition') {
      return select([ops.ref('clip', hit.clipId)], add);
    }
    if (hit.type === 'empty') {
      if (x < HEADER) return;
      const base = add ? [...state.selection] : [];
      if (!add) select([]);
      let moved = false;
      return track(e, el, (px, py) => {
        if (!moved && Math.hypot(px - x, py - y) < 5) return;
        moved = true;
        const m = { x0: Math.min(x, px), x1: Math.max(x, px), y0: Math.min(y, py), y1: Math.max(y, py) };
        extra.marquee = m;
        const found: ops.Ref[] = [...base];
        for (const kind of DRAWN) {
          for (const it of ops.listOf({ ...state.project! }, kind)) {
            const row = rowOf(l, kind, it);
            if (!row) continue;
            const a = xOf(view, it.start), b = xOf(view, ops.endOf(kind, it));
            if (b > m.x0 && a < m.x1 && row.y + row.h - view.scrollY > m.y0 && row.y - view.scrollY < m.y1) found.push(ops.ref(kind, it.id));
          }
        }
        select(found);
      }, () => { if (!moved) seek(Math.max(0, tOf(view, x))); });
    }

    // An item.
    const { ref: r, part } = hit;
    const wasSelected = state.selection.has(r);
    if (add && part === 'body') select([r], true);
    else if (!wasSelected) select([r]);
    const { kind } = ops.splitRef(r);
    const original = ops.find(p, r);
    const origin = { start: original.start, end: ops.endOf(kind, original), volume: original.volume, fadeIn: original.fadeIn, fadeOut: original.fadeOut };
    let moved = false;
    const begin = (label: string) => {
      if (!moved) beginGesture(label);
      moved = true;
    };
    track(e, el, (px, py, ev) => {
      if (!moved && Math.hypot(px - x, py - y) < 4) return;
      const dt = (px - x) / view.pps;
      const useSnap = !ev.altKey;
      if (part === 'volume') {
        begin('Volume');
        const h = kind === 'clip' ? 26 : hit.row.h - 3;
        const v = Math.min(2, Math.max(0, origin.volume - ((py - y) / h) * 2));
        updateGesture((p) => (ops.find(p, r).volume = Math.abs(v - 1) < 0.06 ? 1 : Math.round(v * 100) / 100));
        return;
      }
      if (part === 'fadeIn' || part === 'fadeOut') {
        begin(part === 'fadeIn' ? 'Fade in' : 'Fade out');
        const d = origin.end - origin.start;
        const v = Math.min(d, Math.max(0, origin[part] + (part === 'fadeIn' ? dt : -dt)));
        updateGesture((p) => (ops.find(p, r)[part] = Math.round(v * 100) / 100));
        return;
      }
      if (part === 'left' || part === 'right') {
        begin(part === 'left' ? 'Trim start' : 'Trim end');
        const points = snapPoints(p, new Set([r]));
        let t = (part === 'left' ? origin.start : origin.end) + dt;
        const stick = useSnap ? snap(points, t) : null;
        t = stick ?? ops.snapFrame(p, t);
        extra.snapLine = stick;
        updateGesture((p) => trim(p, r, part, t));
        const now = ops.find(state.project!, r);
        // Show the picture at the edge being trimmed.
        if (now && (kind === 'clip' || kind === 'overlay')) seek(part === 'left' ? now.start : Math.max(now.start, itemEnd(now) - 1 / p.fps));
        return;
      }
      begin('Move');
      const refs = state.selection.has(r) ? [...state.selection].filter((x) => !x.startsWith('marker:') && ops.find(p, x)) : [r];
      const points = snapPoints(p, new Set(refs));
      const len = origin.end - origin.start;
      let start = origin.start + dt;
      let line: number | null = null;
      if (useSnap && !(kind === 'clip' && state.magnet)) {
        const a = snap(points, start);
        const b = snap(points, start + len);
        if (a !== null) { start = a; line = a; }
        else if (b !== null) { start = b - len; line = b; }
      }
      if (line === null) start = ops.snapFrame(p, start);
      extra.snapLine = line;
      const yy = py + view.scrollY;
      const lNow = l;
      const row = lNow.rows.find((q) => yy >= q.y && yy < q.y + q.h);
      const below = yy >= lNow.rows[lNow.rows.length - 1].y + lNow.rows[lNow.rows.length - 1].h;
      updateGesture((p) => moveItems(p, r, refs, start - origin.start, below ? undefined : (row ?? rowOf(lNow, kind, original)), tOf(view, px)));
    }, (cancelled) => {
      if (moved) endGesture(cancelled);
      else if (wasSelected && !add && part === 'body') select([r]);
    });
  };

  const hover = (e: PointerEvent) => {
    const p = state.project;
    if (!p || e.buttons) return;
    const { x, y } = local(e);
    const hit = hitTest(p, layout(p), x, y);
    const cursors: Record<Part, string> = { body: 'grab', left: 'ew-resize', right: 'ew-resize', fadeIn: 'pointer', fadeOut: 'pointer', volume: 'ns-resize' };
    canvas.current!.style.cursor = hit.type === 'item' ? cursors[hit.part] : hit.type === 'ruler' || hit.type === 'marker' ? 'col-resize' : hit.type === 'transition' ? 'pointer' : 'default';
  };

  const context = (e: MouseEvent) => {
    e.preventDefault();
    const p = state.project!;
    const { x, y } = local(e);
    const hit = hitTest(p, layout(p), x, y);
    if (hit.type === 'item' && !state.selection.has(hit.ref)) select([hit.ref]);
    if (hit.type === 'transition') select([ops.ref('clip', hit.clipId)]);
    const clips = [...state.selection].some((r) => r.startsWith('clip:'));
    const has = state.selection.size > 0;
    const items: (MenuItem | null)[] = hit.type === 'item' || hit.type === 'transition' ? [
      { label: 'Split at playhead', hint: 'S', run: actions.split },
      { label: 'Duplicate', hint: '⌘D', run: actions.duplicate },
      { label: 'Copy', hint: '⌘C', run: actions.copy },
      { label: 'Cut', hint: '⌘X', run: actions.cut },
      { label: 'Paste at playhead', hint: '⌘V', run: actions.paste },
      null,
      { label: 'Detach sound', disabled: !clips, run: actions.detachAudio },
      { label: 'Freeze frame at playhead', disabled: !clips, run: () => void actions.freezeFrame() },
      { label: 'Remove silences…', disabled: !has, run: () => { state.dialog = 'silence'; emit(); } },
      { label: 'Remove transition', disabled: hit.type !== 'transition', run: () => { const id = (hit as any).clipId; edit('Remove transition', (p) => delete p.clips.find((c) => c.id === id)!.transition); } },
      null,
      { label: 'Delete', hint: '⌫', danger: true, run: () => actions.deleteSelection() },
      { label: state.magnet ? 'Delete, leave a gap' : 'Delete and close the gap', hint: '⇧⌫', danger: true, run: () => actions.deleteSelection(!state.magnet) },
    ] : [
      { label: 'Paste at playhead', hint: '⌘V', run: actions.paste },
      { label: 'Add marker', hint: 'M', run: actions.addMarker },
      { label: 'Add title', hint: 'T', run: () => actions.addTitle() },
      { label: 'Select all', hint: '⌘A', run: actions.selectAll },
    ];
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  /* ---------- drops from the library or the desktop ---------- */

  const dropTarget = (e: DragEvent) => {
    const p = state.project!;
    const { x, y } = local(e);
    const l = layout(p);
    const yy = y + view.scrollY;
    const row = l.rows.find((r) => yy >= r.y && yy < r.y + r.h);
    let t = Math.max(0, tOf(view, x));
    const stick = snap(snapPoints(p, new Set()), t);
    if (stick !== null) t = stick;
    const media = libraryDrag.payload?.type === 'media' ? mediaById(libraryDrag.payload.id) : undefined;
    let lane: 'main' | 'overlay' | 'audio' = 'main';
    if (media?.type === 'audio' || row?.type === 'audio') lane = 'audio';
    else if (row && row.type !== 'main') lane = 'overlay';
    const shown = l.rows.find((r) => r.type === lane && (lane === 'main' || r === row)) ?? l.rows.find((r) => r.type === lane)!;
    return { t, lane, track: row?.type === lane ? row.track : undefined, shown, media };
  };

  const dragOver = (e: DragEvent) => {
    if (!state.project) return;
    const files = e.dataTransfer?.types.includes('Files');
    if (!libraryDrag.payload && !files) return;
    e.preventDefault();
    e.stopPropagation();
    const d = dropTarget(e);
    const len = d.media?.duration ?? 4;
    extra.drop = libraryDrag.payload?.type === 'transition'
      ? { x: xOf(view, d.t) - 12, y: d.shown.y, w: 24, h: d.shown.h }
      : { x: xOf(view, d.t), y: d.shown.y, w: libraryDrag.payload ? Math.max(8, len * view.pps) : 8, h: d.shown.h };
    redraw();
  };

  const drop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    document.body.classList.remove('file-drag');
    const d = dropTarget(e);
    extra.drop = null;
    redraw();
    const payload = libraryDrag.payload;
    libraryDrag.payload = null;
    const where = { lane: d.lane, time: d.t, track: d.track };
    if (payload?.type === 'media') actions.addMedia([mediaById(payload.id)!], where);
    else if (payload?.type === 'title') actions.addTitle(actions.TITLE_PRESETS.find((x) => x.id === payload.id), ops.snapFrame(state.project!, d.t));
    else if (payload?.type === 'transition') {
      const clips = state.project!.clips;
      if (!clips.length) return;
      const best = clips.reduce((a, b) => (Math.abs(b.start - d.t) < Math.abs(a.start - d.t) ? b : a));
      actions.addTransition(payload.id as any, best.id);
    } else if (e.dataTransfer?.files.length) void actions.importAndAdd(e.dataTransfer.files, where);
  };


  const has = s.selection.size > 0;
  return (
    <section class="timeline">
      <div class="timeline-tools">
        <Button icon="split" title="Split at playhead (S)" label="Split" testid="split" onClick={actions.split} />
        <Button icon="trash" title="Delete selection (⌫)" testid="delete" disabled={!has} onClick={() => actions.deleteSelection()} />
        <Button icon="copy" title="Duplicate (⌘D)" disabled={!has} onClick={actions.duplicate} />
        <span class="sep" />
        <Button icon="magnet" title="Magnetic timeline: clips stay back to back (P)" active={s.magnet} onClick={() => actions.setToggle('magnet')} />
        <Button icon="snap" title="Snapping (N)" active={s.snapping} onClick={() => actions.setToggle('snapping')} />
        <span class="sep" />
        <Button icon="text" title="Add title (T)" label="Title" testid="add-title" onClick={() => actions.addTitle()} />
        <Button icon="silence" title="Cut out silences" label="Remove silences" testid="silences" onClick={() => { state.dialog = 'silence'; emit(); }} />
        <Button icon="freeze" title="Freeze frame" onClick={() => void actions.freezeFrame()} />
        <Button icon="detach" title="Detach sound from video" onClick={actions.detachAudio} />
        <Button icon="marker" title="Add marker (M)" onClick={actions.addMarker} />
        <span class="grow" />
        <Button icon="zoomout" title="Zoom out (-)" onClick={() => zoomBy(1 / 1.4)} />
        <input type="range" class="zoom" aria-label="Timeline zoom" min={0} max={Math.log(1200)} step={0.01} value={Math.log(view.pps)} onInput={(e) => zoomBy(Math.exp(Number(e.currentTarget.value)) / view.pps, xOf(view, frameTime(player.time)) > HEADER ? Math.min(view.width, xOf(view, player.time)) : view.width / 2)} />
        <Button icon="zoomin" title="Zoom in (+)" onClick={() => zoomBy(1.4)} />
        <Button icon="fit" title="Show the whole video (⇧Z)" onClick={zoomFit} />
      </div>
      <div class="timeline-canvas" ref={host} onDragOver={dragOver} onDrop={drop} onDragLeave={() => { extra.drop = null; redraw(); }}>
        <canvas ref={canvas} data-testid="timeline" onPointerDown={down} onPointerMove={hover} onContextMenu={context}
          onDblClick={(e) => {
            const q = state.project!;
            const { x, y } = local(e);
            const h = hitTest(q, layout(q), x, y);
            if (h.type === 'item') seek(ops.find(q, h.ref).start);
          }} />
      </div>
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </section>
  );
}

/** Read by automated tests. */
(window as any).__timeline = { view, layout: () => layout(state.project!), xOf: (t: number) => xOf(view, t) };
