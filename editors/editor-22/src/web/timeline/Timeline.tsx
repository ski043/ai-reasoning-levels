// The timeline: a canvas inside a native scroll container, track headers, the
// playhead, and all pointer handling (select, move, trim, roll, fade, volume,
// transitions, marquee, scrub and drag and drop).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines, BetweenHorizontalStart, Bookmark, Copy, Eye, EyeOff, Lock, LockOpen, Magnet, Maximize2,
  MousePointer2, Scissors, Snowflake, SkipBack, SkipForward, Trash2, Volume2, VolumeX, ZoomIn, ZoomOut, ScanLine, Layers,
  ClipboardPaste, Gauge, Type, Rewind, Square,
} from 'lucide-react';
import type { AudioClip, Clip, ProjectData, Title, TrackState, TransitionType } from '../../shared/model.ts';
import {
  copyItems, findRef, insertionPoint, moveItems, pasteItems, rollEdit, setSpeed, snapFrame, trimItem, trimLimits,
} from '../../shared/ops.ts';
import { clamp, clipDuration, frameCount, formatTimecode, itemEnd, sortByStart } from '../../shared/time.ts';
import { areAdjacent } from '../../shared/layers.ts';
import { TITLE_PRESETS } from '../../shared/presets.ts';
import { edit, editFrom, endDrag, get, mediaLookup, select, set, setPrefs, useStore } from '../store.ts';
import {
  addMarker, addMediaToTimeline, addTitle, addTransitionsEverywhere, applyTransition, closeGaps, copySelection, deleteSelection,
  detachSelectionAudio, duplicate, freezeFrame, importFiles, jumpToCut, paste, splitAtPlayhead, toggleMagnetic, toggleSkimming,
  toggleSnapping, trimToPlayhead,
} from '../actions.ts';
import { transport } from '../engine/transport.ts';
import { playback } from '../engine/preview.ts';
import { IconButton, showMenu, type MenuItem } from '../ui/controls.tsx';
import { buildLayout, GAP, HEADER_WIDTH, PAD, RULER, type Box, type Layout, type Row } from './layout.ts';
import { drawTimeline, fadeHandles, joins, rowTop, timeToX, volumeY, waveArea, xToTime, type Ghost, type View } from './draw.ts';
import { onAssets } from './assets.ts';
import { DRAG_TYPE, dragged, hasFiles, hasItem } from './dnd.ts';

const MIN_PPS = 1;
const MAX_PPS = 1200;

type Hit =
  | { type: 'ruler' }
  | { type: 'fade'; side: 'in' | 'out'; box: Box }
  | { type: 'edge'; side: 'start' | 'end'; box: Box }
  | { type: 'volume'; box: Box; areaHeight: number }
  | { type: 'body'; box: Box }
  | { type: 'transition'; id: string }
  | { type: 'transition-edge'; id: string; at: number }
  | { type: 'empty'; row: Row | null };

type Drag =
  | { type: 'scrub' }
  | { type: 'pending'; x: number; y: number; contentX: number; box: Box; alt: boolean; wasSelected: boolean; additive: boolean }
  | { type: 'move'; base: ProjectData; contentX: number; contentY: number; box: Box; ids: string[]; alt: boolean; layout: Layout; key: string; made: string[] }
  | { type: 'trim'; base: ProjectData; box: Box; side: 'start' | 'end'; contentX: number; key: string; roll: [string, string] | null }
  | { type: 'fade'; base: ProjectData; box: Box; side: 'in' | 'out'; key: string }
  | { type: 'volume'; base: ProjectData; box: Box; y: number; volume: number; areaHeight: number; key: string }
  | { type: 'transition'; base: ProjectData; id: string; at: number; key: string }
  | { type: 'marquee'; contentX: number; contentY: number; before: string[] };

let dragCounter = 0;

function findClip(p: ProjectData, id: string): Clip | AudioClip | Title | undefined {
  return findRef(p, id)?.item;
}

export function Timeline() {
  const data = useStore((s) => s.data);
  const selection = useStore((s) => s.selection);
  const transitionSelected = useStore((s) => s.transitionSelected);
  const media = useStore((s) => s.media);
  const pps = useStore((s) => s.pxPerSec);
  const prefs = useStore((s) => s.prefs);

  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const skimRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const headers = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 240 });
  const drag = useRef<Drag | null>(null);
  const transient = useRef<{ hover: string | null; snap: number | null; marquee: View['marquee']; ghost: Ghost | null; shift: number }>({
    hover: null,
    snap: null,
    marquee: null,
    ghost: null,
    shift: 0,
  });
  const frame = useRef(0);
  const pendingScroll = useRef<number | null>(null);

  const layout = useMemo(() => (data ? buildLayout(data) : null), [data]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const duration = data ? frameCount(data) / data.fps : 0;
  const contentW = Math.max(size.w, PAD * 2 + duration * pps + size.w * 0.6);
  const contentH = Math.max(size.h, RULER + (layout?.height ?? 0) + 8);

  // ------------------------------------------------------------ drawing

  const view = useCallback((): View => {
    const el = scroller.current!;
    const s = get();
    return {
      width: el.clientWidth,
      height: el.clientHeight,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      pps: s.pxPerSec,
      shift: transient.current.shift,
      selection: new Set(s.selection),
      transition: s.transitionSelected,
      hover: transient.current.hover,
      snap: transient.current.snap,
      marquee: transient.current.marquee,
      ghost: transient.current.ghost,
      markIn: transport.markIn,
      markOut: transport.markOut,
    };
  }, []);

  const placePlayhead = useCallback(() => {
    const el = scroller.current;
    const head = playheadRef.current;
    if (!el || !head) return;
    const s = get();
    const x = PAD + transport.now() * s.pxPerSec - el.scrollLeft;
    head.style.transform = `translateX(${x}px)`;
    head.style.visibility = x < -8 || x > el.clientWidth + 2 ? 'hidden' : 'visible';
    const skim = skimRef.current!;
    if (transport.skim === null) skim.style.visibility = 'hidden';
    else {
      skim.style.visibility = 'visible';
      skim.style.transform = `translateX(${PAD + transport.skim * s.pxPerSec - el.scrollLeft}px)`;
    }
  }, []);

  const draw = useCallback(() => {
    frame.current = 0;
    const el = scroller.current;
    const c = canvas.current;
    const s = get();
    const lay = layoutRef.current;
    if (!el || !c || !s.data || !lay) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const v = view();
    drawTimeline(ctx, s.data, s.media, lay, v);
    if (headers.current) headers.current.style.transform = `translateY(${v.shift - el.scrollTop}px)`;
    placePlayhead();
  }, [view, placePlayhead]);

  const requestDraw = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [draw]);

  useLayoutEffect(() => {
    if (pendingScroll.current !== null && scroller.current) {
      scroller.current.scrollLeft = pendingScroll.current;
      pendingScroll.current = null;
    }
    draw();
  }, [data, selection, transitionSelected, media, pps, size, prefs, draw]);

  useEffect(() => {
    const el = scroller.current!;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    const offAssets = onAssets(requestDraw);
    const offTransport = transport.subscribe(requestDraw);
    const offTime = playback.onTime((t) => {
      const s = get();
      if (transport.playing && s.prefs.followPlayhead && !drag.current) {
        const x = PAD + t * s.pxPerSec - el.scrollLeft;
        if (x > el.clientWidth * 0.9 || x < 0) el.scrollLeft = PAD + t * s.pxPerSec - el.clientWidth * 0.1;
      } else if (!transport.playing && !drag.current) {
        const x = PAD + t * s.pxPerSec - el.scrollLeft;
        if (x < 0 || x > el.clientWidth - 4) el.scrollLeft = PAD + t * s.pxPerSec - el.clientWidth * 0.5;
      }
      placePlayhead();
    });
    void document.fonts.ready.then(requestDraw);
    return () => {
      observer.disconnect();
      offAssets();
      offTransport();
      offTime();
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [requestDraw, placePlayhead]);

  // ------------------------------------------------------------ zoom

  const zoomTo = useCallback((next: number, anchorX?: number) => {
    const el = scroller.current!;
    const current = get().pxPerSec;
    next = clamp(next, MIN_PPS, MAX_PPS);
    if (next === current) return;
    // Keep the point under the pointer (or the playhead) where it is.
    let x = anchorX ?? PAD + transport.now() * current - el.scrollLeft;
    if (x < 0 || x > el.clientWidth) x = el.clientWidth / 2;
    const t = (el.scrollLeft + x - PAD) / current;
    pendingScroll.current = Math.max(0, PAD + t * next - x);
    set({ pxPerSec: next });
  }, []);

  const fit = useCallback(() => {
    const el = scroller.current!;
    const d = get().data;
    if (!d) return;
    const seconds = Math.max(1, frameCount(d) / d.fps);
    pendingScroll.current = 0;
    set({ pxPerSec: clamp((el.clientWidth - PAD * 2 - 60) / seconds, MIN_PPS, MAX_PPS) });
  }, []);

  useEffect(() => {
    const onZoom = (e: Event) => {
      const kind = (e as CustomEvent).detail as 'in' | 'out' | 'fit';
      if (kind === 'fit') fit();
      else zoomTo(get().pxPerSec * (kind === 'in' ? 1.5 : 1 / 1.5));
    };
    window.addEventListener('cutwright:zoom', onZoom);
    return () => window.removeEventListener('cutwright:zoom', onZoom);
  }, [fit, zoomTo]);

  // Fit a freshly opened project into view.
  const projectId = useStore((s) => s.projectId);
  const fitted = useRef<string | null>(null);
  useEffect(() => {
    if (projectId && data && fitted.current !== projectId && size.w > 100) {
      fitted.current = projectId;
      const seconds = frameCount(data) / data.fps;
      if (seconds > 0) fit();
      else set({ pxPerSec: 80 });
    }
  }, [projectId, data, size.w, fit]);

  useEffect(() => {
    const el = scroller.current!;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const delta = clamp(e.deltaY, -60, 60);
        zoomTo(get().pxPerSec * Math.exp(-delta * 0.01), e.clientX - rect.left);
      } else if (e.shiftKey && !e.deltaX) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      } else if (el.scrollHeight <= el.clientHeight + 1 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomTo]);

  // ------------------------------------------------------------ hit testing

  const local = (e: { clientX: number; clientY: number }) => {
    const rect = scroller.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const contentPoint = (x: number, y: number) => {
    const el = scroller.current!;
    return { x: x + el.scrollLeft, y: y - RULER + el.scrollTop - transient.current.shift };
  };

  const rowAt = (lay: Layout, contentY: number): Row | 'above' | 'below' => {
    const rows = lay.rows;
    if (contentY < rows[0].y - GAP / 2) return 'above';
    for (const r of rows) if (contentY < r.y + r.h + GAP / 2) return r;
    return 'below';
  };

  const hitTest = (x: number, y: number): Hit => {
    const d = get().data!;
    const lay = layoutRef.current!;
    const v = view();
    if (y < RULER) return { type: 'ruler' };
    const main = lay.rows.find((r) => r.kind === 'main')!;
    const mainTop = rowTop(main, v);
    if (y >= mainTop && y <= mainTop + main.h) {
      for (const join of joins(d)) {
        const cx = timeToX(join.at, v);
        if (join.duration) {
          const half = Math.max(9, (join.duration / 2) * v.pps);
          if (Math.abs(x - cx) <= 11 && Math.abs(y - (mainTop + main.h / 2 - 6)) <= 10) return { type: 'transition', id: join.id };
          if (Math.abs(Math.abs(x - cx) - half) <= 4) return { type: 'transition-edge', id: join.id, at: join.at };
        }
      }
    }
    for (let i = lay.boxes.length - 1; i >= 0; i--) {
      const box = lay.boxes[i];
      const top = rowTop(box.row, v);
      if (y < top || y > top + box.row.h) continue;
      const bx = timeToX(box.start, v);
      const bw = (box.end - box.start) * v.pps;
      if (x < bx - 2 || x > bx + bw + 2) continue;
      const selected = v.selection.has(box.id);
      if ((selected || v.hover === box.id) && bw > 30) {
        const h = fadeHandles(box, v);
        if (Math.hypot(x - h.in.x, y - h.in.y) <= 8) return { type: 'fade', side: 'in', box };
        if (Math.hypot(x - h.out.x, y - h.out.y) <= 8) return { type: 'fade', side: 'out', box };
      }
      const grip = Math.min(8, Math.max(3, bw / 4));
      if (x - bx <= grip) return { type: 'edge', side: 'start', box };
      if (bx + bw - x <= grip) return { type: 'edge', side: 'end', box };
      if (box.kind !== 'title') {
        const c = box.item as Clip;
        const area = waveArea(box, v, get().media[c.mediaId]);
        if (area && (box.kind === 'audio' || selected) && !c.keyframes?.volume && Math.abs(y - volumeY(area, c.muted ? 0 : c.volume)) <= 4) {
          return { type: 'volume', box, areaHeight: area.h };
        }
      }
      return { type: 'body', box };
    }
    const at = rowAt(lay, contentPoint(x, y).y);
    return { type: 'empty', row: typeof at === 'string' ? null : at };
  };

  // ------------------------------------------------------------ snapping

  const snapPoints = (exclude: Set<string>, withPlayhead = true): number[] => {
    const lay = layoutRef.current!;
    const d = get().data!;
    const points = [0];
    if (withPlayhead) points.push(transport.now());
    for (const b of lay.boxes) if (!exclude.has(b.id)) points.push(b.start, b.end);
    for (const m of d.markers ?? []) points.push(m.time);
    if (transport.markIn !== null) points.push(transport.markIn);
    if (transport.markOut !== null) points.push(transport.markOut);
    return points;
  };

  /** The offset that puts one of `edges` on a snap point, if one is near. */
  const snapOffset = (edges: number[], points: number[]): { offset: number; point: number } | null => {
    if (!get().prefs.snapping) return null;
    const limit = 9 / get().pxPerSec;
    let best: { offset: number; point: number } | null = null;
    for (const edge of edges) {
      for (const p of points) {
        const offset = p - edge;
        if (Math.abs(offset) <= limit && (!best || Math.abs(offset) < Math.abs(best.offset))) best = { offset, point: p };
      }
    }
    return best;
  };

  // ------------------------------------------------------------ tooltip

  const tip = (text: string | null, x = 0, y = 0) => {
    const el = tipRef.current!;
    if (!text) {
      el.style.visibility = 'hidden';
      return;
    }
    el.textContent = text;
    el.style.visibility = 'visible';
    el.style.transform = `translate(${Math.max(4, Math.min(x + 12, size.w - el.offsetWidth - 4))}px, ${Math.max(2, y - 30)}px)`;
  };

  // ------------------------------------------------------------ pointer

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !data || !layout) return;
    const { x, y } = local(e);
    const el = scroller.current!;
    // Ignore the scrollbars.
    if (x > el.clientWidth || y > el.clientHeight) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const hit = hitTest(x, y);
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const content = contentPoint(x, y);
    const key = `drag-timeline-${++dragCounter}`;

    if (hit.type === 'ruler') {
      drag.current = { type: 'scrub' };
      scrubTo(x);
      return;
    }
    if (hit.type === 'transition') {
      set({ transitionSelected: hit.id, selection: [] });
      return;
    }
    if (hit.type === 'transition-edge') {
      set({ transitionSelected: hit.id, selection: [] });
      drag.current = { type: 'transition', base: data, id: hit.id, at: hit.at, key };
      return;
    }
    if (hit.type === 'empty') {
      if (!additive) select([]);
      transport.seek(snapFrame(Math.max(0, xToTime(x, view())), data.fps));
      drag.current = { type: 'marquee', contentX: content.x, contentY: content.y, before: additive ? get().selection : [] };
      return;
    }

    const box = hit.box;
    const locked = !!data.tracks?.[box.row.key]?.locked;
    const wasSelected = selection.includes(box.id);
    if (hit.type === 'body') {
      if (additive) select([box.id], 'toggle');
      else if (!wasSelected) select([box.id]);
      else set({ transitionSelected: null });
      if (!locked) drag.current = { type: 'pending', x, y, contentX: content.x, box, alt: e.altKey, wasSelected, additive };
      return;
    }
    if (!wasSelected) select([box.id]);
    if (locked) return;
    if (hit.type === 'fade') drag.current = { type: 'fade', base: data, box, side: hit.side, key };
    else if (hit.type === 'volume') {
      drag.current = { type: 'volume', base: data, box, y, volume: (box.item as Clip).muted ? 0 : (box.item as Clip).volume, areaHeight: hit.areaHeight, key };
    } else {
      // Alt on a cut between two clips moves the cut (roll edit).
      let roll: [string, string] | null = null;
      if (e.altKey && box.kind === 'clip') {
        const sorted = sortByStart(data.clips);
        const i = sorted.findIndex((c) => c.id === box.id);
        const other = hit.side === 'start' ? sorted[i - 1] : sorted[i + 1];
        if (other && areAdjacent(hit.side === 'start' ? other : sorted[i], hit.side === 'start' ? sorted[i] : other, data.fps)) {
          roll = hit.side === 'start' ? [other.id, box.id] : [box.id, other.id];
        }
      }
      drag.current = { type: 'trim', base: data, box, side: hit.side, contentX: content.x, key, roll };
    }
  };

  const scrubTo = (x: number) => {
    const d = get().data!;
    let t = Math.max(0, xToTime(x, view()));
    const snap = snapOffset([t], snapPoints(new Set(), false));
    if (snap) t += snap.offset;
    transport.seek(snapFrame(t, d.fps), { scrub: true });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!data || !layout) return;
    const { x, y } = local(e);
    let d = drag.current;
    if (!d) {
      hoverAt(x, y);
      return;
    }
    const el = scroller.current!;
    // Scroll along when dragging near the edges.
    if (d.type !== 'volume' && d.type !== 'pending') {
      if (x > el.clientWidth - 24) el.scrollLeft += 14;
      else if (x < 24) el.scrollLeft -= 14;
    }
    const v = view();
    const content = contentPoint(x, y);

    if (d.type === 'scrub') {
      scrubTo(x);
      return;
    }
    if (d.type === 'marquee') {
      const box = { x0: d.contentX - el.scrollLeft, y0: d.contentY + RULER - el.scrollTop, x1: x, y1: y };
      if (Math.abs(box.x1 - box.x0) < 4 && Math.abs(box.y1 - box.y0) < 4) return;
      transient.current.marquee = box;
      const t0 = Math.min(d.contentX, content.x) - PAD;
      const t1 = Math.max(d.contentX, content.x) - PAD;
      const y0 = Math.min(d.contentY, content.y);
      const y1 = Math.max(d.contentY, content.y);
      const inside = layout.boxes
        .filter((b) => b.end * pps > t0 && b.start * pps < t1 && b.row.y + b.row.h > y0 && b.row.y < y1)
        .map((b) => b.id);
      select([...new Set([...d.before, ...inside])]);
      requestDraw();
      return;
    }
    if (d.type === 'pending') {
      if (Math.hypot(x - d.x, y - d.y) < 4) return;
      const ids = get().selection.includes(d.box.id) ? get().selection : [d.box.id];
      drag.current = d = {
        type: 'move',
        base: get().data!,
        contentX: d.contentX,
        contentY: content.y,
        box: d.box,
        ids,
        alt: d.alt,
        layout: layoutRef.current!,
        key: `drag-timeline-${++dragCounter}`,
        made: [],
      };
    }
    if (d.type === 'move') moveDrag(d, content, x, y);
    else if (d.type === 'trim') trimDrag(d, content, x, y);
    else if (d.type === 'fade') {
      const c = d.box.item as Clip;
      const length = d.box.end - d.box.start;
      const t = xToTime(x, v);
      const other = d.side === 'in' ? (c.fadeOut ?? 0) : (c.fadeIn ?? 0);
      const value = snapFrame(clamp(d.side === 'in' ? t - d.box.start : d.box.end - t, 0, Math.max(0, length - other)), data.fps);
      const side = d.side;
      const id = d.box.id;
      editFrom(d.base, side === 'in' ? 'Fade in' : 'Fade out', (p) => {
        const item = findClip(p, id) as Clip | Title | undefined;
        if (!item) return;
        if (side === 'in') item.fadeIn = value;
        else item.fadeOut = value;
      }, d.key);
      tip(`${side === 'in' ? 'Fade in' : 'Fade out'} ${value.toFixed(2)} s`, x, y);
    } else if (d.type === 'volume') {
      let value = clamp(d.volume - ((y - d.y) / d.areaHeight) * 2, 0, 2);
      if (Math.abs(value - 1) < 0.05) value = 1;
      value = Math.round(value * 100) / 100;
      const id = d.box.id;
      editFrom(d.base, 'Volume', (p) => {
        const item = findClip(p, id) as Clip | undefined;
        if (!item) return;
        item.volume = value;
        delete item.muted;
      }, d.key);
      tip(`Volume ${Math.round(value * 100)}%`, x, y);
    } else if (d.type === 'transition') {
      const id = d.id;
      const half = Math.abs(xToTime(x, v) - d.at);
      const sorted = sortByStart(d.base.clips);
      const i = sorted.findIndex((c) => c.id === id);
      const max = Math.min(clipDuration(sorted[i]), clipDuration(sorted[i - 1]));
      const value = snapFrame(clamp(half * 2, 4 / data.fps, Math.min(5, max)), data.fps);
      editFrom(d.base, 'Transition length', (p) => {
        const c = p.clips.find((o) => o.id === id);
        if (c?.transition) c.transition.duration = value;
      }, d.key);
      tip(`${value.toFixed(2)} s`, x, y);
    }
  };

  const moveDrag = (d: Extract<Drag, { type: 'move' }>, content: { x: number; y: number }, x: number, y: number) => {
    const s = get();
    const base = d.base;
    const current = buildLayout(base);
    let delta = (content.x - d.contentX) / s.pxPerSec;
    const moving = d.ids.map((id) => current.byId.get(id)).filter((b): b is Box => !!b);
    if (!moving.length) return;
    const first = Math.min(...moving.map((b) => b.start));
    delta = Math.max(delta, -first);
    const exclude = d.alt ? new Set<string>() : new Set(d.ids);
    const snap = snapOffset(moving.flatMap((b) => [b.start + delta, b.end + delta]), snapPoints(exclude));
    if (snap) delta += snap.offset;
    delta = Math.round(delta * base.fps) / base.fps;
    transient.current.snap = snap?.point ?? null;

    // Which track the pointer is over, judged by the layout at the start.
    const at = rowAt(d.layout, content.y);
    const primary = d.box;
    const overlayTracks = d.layout.rows.filter((r) => r.kind === 'overlay').map((r) => r.index);
    const titleTracks = d.layout.rows.filter((r) => r.kind === 'title').map((r) => r.index);
    const audioTracks = d.layout.rows.filter((r) => r.kind === 'audio').map((r) => r.index);
    let toTrack: { kind: 'clip' | 'overlay'; track: number } | undefined;
    let trackDelta = 0;
    if (primary.kind === 'clip' || primary.kind === 'overlay') {
      const top = Math.max(0, ...overlayTracks);
      if (typeof at === 'object' && at.kind === 'overlay') toTrack = { kind: 'overlay', track: at.index };
      else if (at === 'above' || (typeof at === 'object' && at.kind === 'title')) toTrack = { kind: 'overlay', track: top + 1 };
      else toTrack = { kind: 'clip', track: 0 };
      // A clip staying on its track needs no track change.
      if (primary.kind === 'clip' && toTrack.kind === 'clip') toTrack = undefined;
    } else if (primary.kind === 'audio') {
      const target = typeof at === 'object' && at.kind === 'audio' ? at.index : at === 'below' ? audioTracks.length : primary.row.index;
      trackDelta = target - primary.row.index;
    } else {
      const top = Math.max(0, ...titleTracks);
      const target = typeof at === 'object' && at.kind === 'title' ? at.index : at === 'above' ? top + 1 : primary.row.index;
      trackDelta = target - primary.row.index;
    }

    const magnetic = s.prefs.magnetic;
    if (d.alt) {
      const copy = copyItems(base, d.ids);
      let made: string[] = [];
      editFrom(base, 'Duplicate', (p) => {
        made = pasteItems(p, copy, first + delta, magnetic);
        if (toTrack || trackDelta) moveItems(p, made, 0, { magnetic, toTrack, trackDelta });
      }, d.key);
      d.made = made;
      set({ selection: made });
    } else {
      editFrom(base, 'Move', (p) => moveItems(p, d.ids, delta, { magnetic, toTrack, trackDelta }), d.key, d.ids);
    }
    keepMainStill(d.layout);
    tip(`${delta >= 0 ? '+' : '−'}${formatTimecode(Math.abs(delta), base.fps)}`, x, y);
  };

  /** Offsets the drawing so that the video track stays put while rows come and go. */
  const keepMainStill = (start: Layout) => {
    const now = get().data;
    if (!now) return;
    transient.current.shift = start.mainY - buildLayout(now).mainY;
    requestDraw();
  };

  const trimDrag = (d: Extract<Drag, { type: 'trim' }>, content: { x: number; y: number }, x: number, y: number) => {
    const s = get();
    const base = d.base;
    const fps = base.fps;
    const origin = d.side === 'start' ? d.box.start : d.box.end;
    let to = origin + (content.x - d.contentX) / s.pxPerSec;
    const exclude = new Set([d.box.id, ...(d.roll ?? [])]);
    const snap = snapOffset([to], snapPoints(exclude));
    if (snap) to += snap.offset;
    transient.current.snap = snap?.point ?? null;
    const magnetic = s.prefs.magnetic;
    if (d.roll) {
      const [left, right] = d.roll;
      editFrom(base, 'Roll cut', (p) => rollEdit(p, left, right, to, mediaLookup), d.key);
    } else {
      const limits = trimLimits(base, d.box.id, d.side, magnetic, mediaLookup);
      to = clamp(to, limits.min, limits.max);
      editFrom(base, d.side === 'start' ? 'Trim start' : 'Trim end', (p) => trimItem(p, d.box.id, d.side, to, { magnetic, media: mediaLookup }), d.key);
    }
    // Show the frame at the edge being dragged.
    const item = findClip(get().data!, d.box.id);
    if (item) {
      const edge = d.side === 'start' ? item.start : itemEnd(item) - 1 / fps;
      transport.setSkim(Math.max(0, edge));
      tip(`${formatTimecode(itemEnd(item) - item.start, fps)}`, x, y);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.type === 'pending') {
      if (d.wasSelected && !d.additive) select([d.box.id]);
    } else if (d.type === 'move' || d.type === 'trim' || d.type === 'fade' || d.type === 'volume' || d.type === 'transition') {
      endDrag(d.base);
      if (d.type === 'trim') transport.setSkim(null);
    }
    transient.current.snap = null;
    transient.current.marquee = null;
    transient.current.shift = 0;
    tip(null);
    requestDraw();
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  const hoverAt = (x: number, y: number) => {
    const el = scroller.current!;
    if (x > el.clientWidth || y > el.clientHeight) return;
    const hit = hitTest(x, y);
    const id = 'box' in hit ? hit.box.id : null;
    if (id !== transient.current.hover) {
      transient.current.hover = id;
      requestDraw();
    }
    el.style.cursor =
      hit.type === 'edge' ? 'ew-resize' : hit.type === 'volume' ? 'ns-resize' : hit.type === 'fade' ? 'pointer' : hit.type === 'transition-edge' ? 'col-resize' : hit.type === 'transition' ? 'pointer' : hit.type === 'ruler' ? 'text' : 'default';
    if (get().prefs.skimming && !transport.playing) transport.setSkim(Math.max(0, xToTime(x, view())));
  };

  const onPointerLeave = () => {
    if (drag.current) return;
    if (transient.current.hover) {
      transient.current.hover = null;
      requestDraw();
    }
    transport.setSkim(null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const { x, y } = local(e);
    const hit = hitTest(x, y);
    if (hit.type === 'body' && hit.box.kind === 'title') {
      const t = hit.box.item as Title;
      transport.pause();
      if (transport.now() < t.start || transport.now() >= t.end) transport.seek(t.start + Math.min(0.5, (t.end - t.start) / 2));
      if (!t.shape) set({ editingTitle: t.id });
    } else if (hit.type === 'body') {
      transport.seek(hit.box.start);
    } else if (hit.type === 'ruler') {
      addMarker();
    }
  };

  // ------------------------------------------------------------ context menu

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!data) return;
    const { x, y } = local(e);
    const hit = hitTest(x, y);
    const at = snapFrame(Math.max(0, xToTime(x, view())), data.fps);
    const items: MenuItem[] = [];
    if ('box' in hit) {
      const box = hit.box;
      if (!selection.includes(box.id)) select([box.id]);
      const c = box.item as Clip;
      const m = box.kind === 'title' ? undefined : media[c.mediaId];
      items.push(
        { label: 'Cut', shortcut: '⌘X', onClick: () => copySelection(true) },
        { label: 'Copy', shortcut: '⌘C', icon: Copy, onClick: () => copySelection() },
        { label: 'Paste at playhead', shortcut: '⌘V', icon: ClipboardPaste, onClick: paste, disabled: !get().clipboard },
        { label: 'Duplicate', shortcut: '⌘D', onClick: duplicate },
        { label: 'Delete', shortcut: '⌫', icon: Trash2, onClick: () => deleteSelection() },
        { label: '', separator: true },
        { label: 'Split at playhead', shortcut: 'S', icon: Scissors, onClick: splitAtPlayhead },
        { label: 'Trim start to playhead', shortcut: 'Q', onClick: () => trimToPlayhead('start') },
        { label: 'Trim end to playhead', shortcut: 'W', onClick: () => trimToPlayhead('end') },
      );
      if (m && box.kind !== 'title') {
        items.push({ label: '', separator: true });
        if (m.type !== 'image') {
          for (const speed of [0.5, 1, 1.5, 2]) {
            items.push({
              label: speed === 1 ? 'Normal speed' : `${speed}× speed`,
              icon: Gauge,
              checked: (c.speed ?? 1) === speed,
              onClick: () => edit('Speed', (p) => setSpeed(p, box.id, speed, get().prefs.magnetic)),
            });
          }
          items.push({ label: 'Play backwards', icon: Rewind, checked: !!c.reversed, onClick: () => edit('Reverse', (p) => {
            const item = findClip(p, box.id) as Clip;
            if (item.reversed) delete item.reversed;
            else item.reversed = true;
          }) });
        }
        if (m.hasAudio) {
          items.push({ label: 'Mute', icon: VolumeX, checked: !!c.muted, onClick: () => edit('Mute', (p) => {
            const item = findClip(p, box.id) as Clip;
            if (item.muted) delete item.muted;
            else item.muted = true;
          }) });
        }
        if (box.kind !== 'audio' && m.hasAudio) items.push({ label: 'Detach sound', icon: AudioLines, onClick: detachSelectionAudio });
        if (box.kind === 'clip' && m.type === 'video') items.push({ label: 'Freeze frame', icon: Snowflake, onClick: () => void freezeFrame() });
        if (box.kind === 'clip') {
          items.push({ label: 'Add cross dissolve', icon: Square, onClick: () => applyTransition('crossfade') });
        }
      }
    } else if (hit.type === 'transition' || hit.type === 'transition-edge') {
      set({ transitionSelected: hit.id, selection: [] });
      const current = data.clips.find((c) => c.id === hit.id)?.transition;
      items.push(
        { label: 'Remove transition', icon: Trash2, onClick: () => deleteSelection() },
        { label: 'Use on every cut', onClick: () => current && addTransitionsEverywhere(current.type as TransitionType, current.duration) },
      );
    } else {
      items.push(
        { label: 'Paste here', icon: ClipboardPaste, disabled: !get().clipboard, onClick: () => { transport.seek(at); paste(); } },
        { label: 'Add title here', icon: Type, onClick: () => addTitle(TITLE_PRESETS[0], at) },
        { label: 'Add marker here', icon: Bookmark, onClick: () => { transport.seek(at); addMarker(); } },
        { label: '', separator: true },
        { label: 'Set in point here', shortcut: 'I', onClick: () => { transport.markIn = at; requestDraw(); } },
        { label: 'Set out point here', shortcut: 'O', onClick: () => { transport.markOut = at; requestDraw(); } },
        { label: 'Clear in and out', onClick: () => { transport.markIn = transport.markOut = null; requestDraw(); } },
        { label: '', separator: true },
        { label: 'Close all gaps', onClick: closeGaps },
      );
    }
    showMenu(e.clientX, e.clientY, items);
  };

  // ------------------------------------------------------------ drag and drop

  const dropTarget = (x: number, y: number) => {
    const d = get().data!;
    const lay = layoutRef.current!;
    const time = snapFrame(Math.max(0, xToTime(x, view())), d.fps);
    const at = rowAt(lay, contentPoint(x, y).y);
    let target: 'main' | 'overlay' | 'audio' = 'main';
    let track = 1;
    if (at === 'below') (target = 'audio'), (track = lay.rows.filter((r) => r.kind === 'audio').length);
    else if (at === 'above') (target = 'overlay'), (track = Math.max(0, ...lay.rows.filter((r) => r.kind === 'overlay').map((r) => r.index)) + 1);
    else if (at.kind === 'audio') (target = 'audio'), (track = at.index);
    else if (at.kind === 'overlay') (target = 'overlay'), (track = at.index);
    else if (at.kind === 'title') (target = 'overlay'), (track = 1);
    return { time, target, track };
  };

  const onDragOver = (e: React.DragEvent) => {
    if (!data || !layout || (!hasItem(e) && !hasFiles(e))) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    const { x, y } = local(e);
    const item = dragged();
    const { time, target, track } = dropTarget(x, y);
    let ghost: Ghost;
    if (item?.kind === 'transition') {
      const near = joins(data).sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0];
      ghost = near ? { row: 'main', start: near.at, end: near.at, insert: true } : { row: 'main', start: time, end: time, insert: true };
    } else if (item?.kind === 'title') {
      const preset = TITLE_PRESETS.find((p) => p.id === item.preset)!;
      ghost = { row: 't0', start: time, end: time + preset.duration };
    } else {
      const m = item?.kind === 'media' ? media[item.id] : undefined;
      const kind = m?.type === 'audio' ? 'audio' : target;
      const length = m ? (m.type === 'image' ? 4 : (m.duration ?? 4)) : 3;
      if (kind === 'main') {
        const at = prefs.magnetic ? insertionPoint(data, time) : time;
        ghost = { row: 'main', start: at, end: at + length, insert: prefs.magnetic || !m };
      } else {
        const row = kind === 'audio' ? `a${m?.type === 'audio' && target !== 'audio' ? 0 : track}` : `v${track}`;
        ghost = { row: layout.rows.some((r) => r.key === row) ? row : kind === 'audio' ? layout.rows.at(-1)!.key : 'main', start: time, end: time + length };
      }
    }
    transient.current.ghost = ghost;
    requestDraw();
  };

  const clearGhost = () => {
    if (!transient.current.ghost) return;
    transient.current.ghost = null;
    requestDraw();
  };

  const onDrop = (e: React.DragEvent) => {
    if (!data || (!hasItem(e) && !hasFiles(e))) return;
    e.preventDefault();
    e.stopPropagation();
    clearGhost();
    window.dispatchEvent(new Event('cutwright:drop-done'));
    const { x, y } = local(e);
    const { time, target, track } = dropTarget(x, y);
    if (hasFiles(e)) {
      void importFiles([...e.dataTransfer.files], { place: { time, target, track } });
      return;
    }
    const item = JSON.parse(e.dataTransfer.getData(DRAG_TYPE));
    if (item.kind === 'media') {
      const m = media[item.id];
      addMediaToTimeline(item.id, { time, target: m?.type === 'audio' ? 'audio' : target, track });
    } else if (item.kind === 'title') {
      addTitle(TITLE_PRESETS.find((p) => p.id === item.preset)!, time);
    } else if (item.kind === 'transition') {
      const near = joins(data).sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0];
      if (near) set({ transitionSelected: near.id, selection: [] });
      applyTransition(item.type);
    }
  };

  // ------------------------------------------------------------ render

  const toggleTrack = (key: string, field: keyof TrackState) => {
    edit('Track', (p) => {
      const tracks = (p.tracks ??= {});
      const state = (tracks[key] ??= {});
      if (state[field]) delete state[field];
      else state[field] = true;
      if (!Object.keys(state).length) delete tracks[key];
      if (!Object.keys(tracks).length) delete p.tracks;
    });
  };

  const hasSelection = selection.length > 0;

  return (
    <div className="timeline">
      <div className="timeline-toolbar">
        <div className="group">
          <IconButton icon={Scissors} label="Split at playhead (S)" onClick={splitAtPlayhead} />
          <IconButton icon={SkipBack} label="Trim start to playhead (Q)" onClick={() => trimToPlayhead('start')} />
          <IconButton icon={SkipForward} label="Trim end to playhead (W)" onClick={() => trimToPlayhead('end')} />
          <IconButton icon={Trash2} label="Delete (Backspace)" onClick={() => deleteSelection()} disabled={!hasSelection && !transitionSelected} />
          <span className="divider" />
          <IconButton icon={Copy} label="Duplicate (⌘D)" onClick={duplicate} disabled={!hasSelection} />
          <IconButton icon={Snowflake} label="Freeze frame (⇧F)" onClick={() => void freezeFrame()} />
          <IconButton icon={AudioLines} label="Detach sound (⌘⇧D)" onClick={detachSelectionAudio} disabled={!hasSelection} />
          <IconButton icon={Bookmark} label="Add marker (M)" onClick={addMarker} />
          <span className="divider" />
          <IconButton icon={BetweenHorizontalStart} label="Previous cut (↑)" onClick={() => jumpToCut(-1)} />
          <IconButton icon={Layers} label="Next cut (↓)" onClick={() => jumpToCut(1)} />
        </div>
        <div className="group">
          <IconButton icon={Magnet} label={`Magnetic timeline ${prefs.magnetic ? 'on' : 'off'} (N)`} active={prefs.magnetic} onClick={toggleMagnetic} />
          <IconButton icon={MousePointer2} label={`Snapping ${prefs.snapping ? 'on' : 'off'} (⇧N)`} active={prefs.snapping} onClick={toggleSnapping} />
          <IconButton icon={ScanLine} label={`Skimming ${prefs.skimming ? 'on' : 'off'}`} active={prefs.skimming} onClick={toggleSkimming} />
          <span className="divider" />
          <IconButton icon={ZoomOut} label="Zoom out (-)" onClick={() => zoomTo(pps / 1.5)} />
          <input
            className="zoom-slider"
            type="range"
            aria-label="Zoom"
            min={Math.log(MIN_PPS)}
            max={Math.log(MAX_PPS)}
            step={0.01}
            value={Math.log(pps)}
            style={{ '--from': '0%', '--to': `${((Math.log(pps) - Math.log(MIN_PPS)) / (Math.log(MAX_PPS) - Math.log(MIN_PPS))) * 100}%` } as React.CSSProperties}
            onChange={(e) => zoomTo(Math.exp(Number(e.target.value)))}
          />
          <IconButton icon={ZoomIn} label="Zoom in (+)" onClick={() => zoomTo(pps * 1.5)} />
          <IconButton icon={Maximize2} label="Fit the whole video (⇧Z)" onClick={fit} />
        </div>
      </div>
      <div className="timeline-main">
        <div className="track-headers" style={{ width: HEADER_WIDTH }}>
          <div className="ruler-corner" style={{ height: RULER }} />
          <div className="track-headers-clip">
            <div ref={headers} className="track-headers-inner">
              {layout?.rows.map((row) => {
                const state = data?.tracks?.[row.key] ?? {};
                return (
                  <div key={row.key} className={`track-header ${row.kind}`} style={{ top: row.y, height: row.h }}>
                    <span className="track-name">{row.label}</span>
                    <span className="track-buttons">
                      {row.kind !== 'title' && (
                        <IconButton size={13} icon={state.muted ? VolumeX : Volume2} label={`${state.muted ? 'Unmute' : 'Mute'} ${row.label}`} active={state.muted} onClick={() => toggleTrack(row.key, 'muted')} />
                      )}
                      {row.kind !== 'audio' && (
                        <IconButton size={13} icon={state.hidden ? EyeOff : Eye} label={`${state.hidden ? 'Show' : 'Hide'} ${row.label}`} active={state.hidden} onClick={() => toggleTrack(row.key, 'hidden')} />
                      )}
                      <IconButton size={13} icon={state.locked ? Lock : LockOpen} label={`${state.locked ? 'Unlock' : 'Lock'} ${row.label}`} active={state.locked} onClick={() => toggleTrack(row.key, 'locked')} />
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="timeline-body">
          <div
            ref={scroller}
            className="timeline-scroll"
            data-testid="timeline-scroll"
            onScroll={requestDraw}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={onPointerLeave}
            onDoubleClick={onDoubleClick}
            onContextMenu={onContextMenu}
            onDragOver={onDragOver}
            onDragLeave={clearGhost}
            onDrop={onDrop}
          >
            <div style={{ width: contentW, height: contentH }}>
              <canvas ref={canvas} className="timeline-canvas" />
            </div>
          </div>
          <div className="timeline-overlay">
            <div ref={skimRef} className="skimmer" style={{ visibility: 'hidden' }} />
            <div ref={playheadRef} className="playhead" />
            <div ref={tipRef} className="drag-tip" style={{ visibility: 'hidden' }} />
          </div>
        </div>
      </div>
    </div>
  );
}
