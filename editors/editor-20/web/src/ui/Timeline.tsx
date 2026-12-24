/** The timeline: tracks, ruler, playhead and every way of editing clips with the mouse. */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { MousePointer2, Scissors, Trash2, Magnet, AlignHorizontalSpaceAround, Bookmark, ZoomIn, ZoomOut, Maximize2, SplitSquareHorizontal, Copy, ScanEye, Repeat2, Blend, VolumeX, Music2, Type, Film, Layers, Shapes, Captions, Plus } from 'lucide-react';
import { addMarker, addToTimeline, commit, copySelection, deleteSelection, dragKey, duplicateSelection, edit, freezeFrame, importFiles, pasteClipboard, pasteEffects, seek, select, setPref, splitAtPlayhead, store, transport, useEditor, duration as projectLength } from '../store/editor.ts';
import * as ops from '../store/ops.ts';
import type { Kind, Ref } from '../store/ops.ts';
import { IconButton, Menu, timecode } from './controls.tsx';
import { MEDIA_DRAG, useAssets } from './MediaPanel.tsx';
import { TITLE_DRAG, TRANSITION_DRAG, applyTransition } from './Panels.tsx';
import { TITLE_PRESETS, addTitlePreset } from './presets.ts';
import { peaksOf, stillThumbOf, thumbsOf } from '../engine/assets.ts';
import { player } from '../engine/player.ts';
import { assignLanes, endOf, fadeFactor, keyValue, lengthOf, sortedClips, speedOf, clamp } from '../../../shared/timeline.ts';
import { TRANSITIONS } from '../../../shared/transitions.ts';
import type { Media, MediaItem, Project } from '../../../shared/types.ts';

/** Width of the track names on the left. */
export const LABEL_W = 96;
const RULER_H = 26;
const SNAP_PX = 8;
const HEIGHT: Record<Kind, number> = { caption: 24, title: 28, shape: 22, overlay: 48, clip: 76, audio: 46 };
const NAMES: Record<Kind, string> = { caption: 'Captions', title: 'Titles', shape: 'Shapes', overlay: 'Overlay', clip: 'Video', audio: 'Audio' };
const ICONS: Record<Kind, typeof Type> = { caption: Captions, title: Type, shape: Shapes, overlay: Layers, clip: Film, audio: Music2 };

export const MIN_PPS = 2;
export const MAX_PPS = 600;

interface Row { key: string; kind: Kind; lane: number; top: number; height: number; items: ops.Item[] }

function layout(p: Project): { rows: Row[]; height: number; mainTop: number } {
  const rows: Row[] = [];
  let top = RULER_H + 8;
  const push = (kind: Kind, lane: number, items: ops.Item[]) => {
    rows.push({ key: `${kind}:${lane}`, kind, lane, top, height: HEIGHT[kind], items });
    top += HEIGHT[kind] + 4;
  };
  const lanesOf = (kind: Kind) => {
    const items = ops.listOf(p, kind) as Array<ops.Item & { track?: number }>;
    const lanes = assignLanes(items, ops.startOf, ops.stopOf, (i) => i.track);
    const out = new Map<number, ops.Item[]>();
    for (const i of items) {
      const l = lanes.get(i) ?? 0;
      if (!out.has(l)) out.set(l, []);
      out.get(l)!.push(i);
    }
    return [...out.entries()].sort((a, b) => a[0] - b[0]);
  };
  if (p.captions?.length) push('caption', 0, p.captions);
  for (const kind of ['title', 'shape', 'overlay'] as const) for (const [lane, items] of lanesOf(kind).reverse()) push(kind, lane, items);
  // Room to drop something above the video when there is no overlay yet.
  if (!p.overlays?.length) top += 24;
  const mainTop = top;
  push('clip', 0, p.clips);
  const audio = lanesOf('audio');
  if (audio.length) for (const [lane, items] of audio) push('audio', lane, items);
  return { rows, height: top + 56, mainTop };
}

/** The part of the timeline that is on screen, in steps so scrolling does not redraw everything. */
function useViewport(ref: React.RefObject<HTMLDivElement | null>) {
  const [view, setView] = useState({ left: 0, width: 1200 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const update = () => {
      const left = Math.floor(el.scrollLeft / 300) * 300;
      const width = Math.ceil(el.clientWidth / 100) * 100;
      setView((v) => (v.left === left && v.width === width ? v : { left, width }));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => { el.removeEventListener('scroll', update); ro.disconnect(); };
  }, []);
  return view;
}

// ------------------------------------------------------------ drawing inside an item

interface PaintProps { item: MediaItem; media: Media | undefined; kind: Kind; pps: number; from: number; width: number; height: number; muted: boolean; stamp: number }

/** Filmstrip and waveform of the visible part of a clip. */
const Paint = memo(function Paint({ item, media, kind, pps, from, width, height, muted }: PaintProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const thumbs = media && kind !== 'audio' ? thumbsOf(media) : undefined;
  const still = media && kind !== 'audio' ? stillThumbOf(media) : undefined;
  const sound = !!media?.hasAudio && !muted;
  const peaks = media && sound ? peaksOf(media) : undefined;

  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const speed = speedOf(item);
    const len = lengthOf(item);
    const sourceAt = (local: number) => (item.reverse ? item.out - local * speed : item.in + local * speed);
    const waveH = kind === 'audio' ? height : sound ? Math.round(height * 0.32) : 0;
    const filmH = height - waveH;

    if (kind !== 'audio' && (thumbs || still)) {
      const source = thumbs ?? still!;
      const aspect = thumbs ? thumbs.width / thumbs.height : still!.width / still!.height;
      const tile = Math.max(24, Math.min(200, filmH * aspect));
      const first = Math.floor(from / tile);
      for (let k = first; k * tile < from + width; k++) {
        const x = k * tile - from;
        if (thumbs) {
          const t = clamp(sourceAt(clamp((k * tile + tile / 2) / pps, 0, len)), 0, (media!.duration ?? 0));
          const i = clamp(Math.floor(t / thumbs.interval), 0, thumbs.count - 1);
          ctx.drawImage(thumbs.image, (i % thumbs.cols) * thumbs.width, Math.floor(i / thumbs.cols) * thumbs.height, thumbs.width, thumbs.height, x, 0, tile + 0.5, filmH);
        } else ctx.drawImage(source as ImageBitmap, x, 0, tile + 0.5, filmH);
      }
    }
    if (waveH) {
      const top = height - waveH;
      ctx.fillStyle = kind === 'audio' ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, top, width, waveH);
      if (peaks) {
        ctx.fillStyle = kind === 'audio' ? '#7ff0c4' : '#8fb8ff';
        const step = 2;
        for (let x = 0; x < width; x += step) {
          const local = (from + x) / pps;
          if (local > len) break;
          const a = sourceAt(local) * 100;
          const b = sourceAt(local + step / pps) * 100;
          let max = 0;
          for (let i = Math.max(0, Math.floor(Math.min(a, b))); i <= Math.max(a, b) && i < peaks.length; i++) max = Math.max(max, peaks[i]!);
          const gain = keyValue(item.keyframes?.volume, local, item.volume) * fadeFactor(item, local, len);
          // Square root makes quiet speech readable.
          const h = Math.min(waveH - 1, Math.sqrt(max / 255) * (waveH - 2) * Math.min(1.4, gain));
          if (h > 0.3) ctx.fillRect(x, height - (waveH + h) / 2, step - 0.5, h);
        }
      }
    }
  }, [item, media, pps, from, width, height, thumbs, still, peaks, sound]);

  return <canvas ref={ref} style={{ position: 'absolute', left: from, top: 0, width, height }} />;
});

// ------------------------------------------------------------ one item

interface ItemViewProps {
  item: ops.Item;
  kind: Kind;
  media: Media | undefined;
  selected: boolean;
  pps: number;
  view: { left: number; width: number };
  height: number;
  ghost: boolean;
  stamp: number;
}

function labelOf(kind: Kind, item: any, media: Media | undefined): string {
  if (kind === 'title' || kind === 'caption') return item.text.replace(/\n/g, ' ') || 'Empty title';
  if (kind === 'shape') return ({ rect: 'Rectangle', ellipse: 'Ellipse', arrow: 'Arrow', line: 'Line' } as Record<string, string>)[item.type] ?? 'Shape';
  return media?.name ?? 'Missing file';
}

const ItemView = memo(function ItemView({ item, kind, media, selected, pps, view, height, ghost, stamp }: ItemViewProps) {
  const isMedia = 'mediaId' in item;
  const start = item.start;
  const length = ops.stopOf(item) - start;
  const left = LABEL_W + start * pps;
  const width = Math.max(3, length * pps);
  // Only the visible part gets a canvas.
  const from = Math.max(0, view.left - left - 200);
  const to = Math.min(width, view.left + view.width + 500 - left);
  const mi = item as MediaItem;
  const speed = isMedia ? speedOf(mi) : 1;
  const showVolume = isMedia && !!media?.hasAudio && !mi.muted && (kind === 'audio' || selected);
  const fadeIn = isMedia ? Math.min(width, mi.fadeIn * pps) : 0;
  const fadeOut = isMedia ? Math.min(width, mi.fadeOut * pps) : 0;
  return (
    <div className={`item ${kind} ${selected ? 'selected' : ''} ${ghost ? 'dragging' : ''}`} data-kind={kind} data-id={item.id}
      style={{ left, width, height }}>
      {isMedia && to > from && <Paint item={mi} media={media} kind={kind} pps={pps} from={from} width={to - from} height={height - 2} muted={!!mi.muted} stamp={stamp} />}
      <span className="item-label" style={{ left: Math.max(6, Math.min(width - 60, view.left - left + LABEL_W + 6)) }}>
        {labelOf(kind, item, media)}
        {speed !== 1 && <em>{Number(speed.toFixed(2))}×</em>}
        {isMedia && mi.reverse && <em>reversed</em>}
        {isMedia && mi.muted && <VolumeX size={10} />}
        {media?.status === 'processing' && <em>preparing…</em>}
      </span>
      {(fadeIn > 1 || fadeOut > 1) && (
        <svg className="fades" width={width} height={height} preserveAspectRatio="none">
          {fadeIn > 1 && <path d={`M0 0H${fadeIn}C${fadeIn * 0.5} ${height * 0.1} ${fadeIn * 0.2} ${height * 0.5} 0 ${height}Z`} />}
          {fadeOut > 1 && <path d={`M${width} 0H${width - fadeOut}C${width - fadeOut * 0.5} ${height * 0.1} ${width - fadeOut * 0.2} ${height * 0.5} ${width} ${height}Z`} />}
        </svg>
      )}
      {showVolume && width > 24 && (
        <div className="volume-line" data-handle="volume" style={{ bottom: `${(mi.volume / 2) * (kind === 'audio' ? height - 8 : (height - 8) * 0.32) + 2}px` }} title={`Volume ${Math.round(mi.volume * 100)}%`} />
      )}
      {isMedia && Object.values(mi.keyframes ?? {}).flatMap((k) => k ?? []).map((k, i) => <i key={i} className="key-dot" style={{ left: k.t * pps }} />)}
      <div className="trim left" data-handle="trim-start" />
      <div className="trim right" data-handle="trim-end" />
      {isMedia && width > 40 && (
        <>
          <div className="fade-handle" data-handle="fade-in" style={{ left: Math.max(9, fadeIn) }} title="Fade in" />
          <div className="fade-handle" data-handle="fade-out" style={{ left: Math.min(width - 9, width - fadeOut) }} title="Fade out" />
        </>
      )}
    </div>
  );
});

// ------------------------------------------------------------ ruler

function Ruler({ pps, view, fps }: { pps: number; view: { left: number; width: number }; fps: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const span = view.width + 600;
  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = span * dpr;
    canvas.height = RULER_H * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.font = "10px 'Kerf UI', sans-serif";
    const frame = 1 / fps;
    const steps = [frame, frame * 5, frame * 10, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
    const major = steps.find((s) => s * pps >= 74) ?? 1800;
    const minor = major / 5 >= frame && (major / 5) * pps >= 7 ? major / 5 : major / 2;
    const t0 = Math.max(0, (view.left - LABEL_W) / pps);
    const t1 = (view.left + span) / pps;
    for (let i = Math.floor(t0 / minor); i * minor <= t1; i++) {
      const t = i * minor;
      const x = LABEL_W + t * pps - view.left;
      const big = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      ctx.fillStyle = big ? '#6b6b76' : '#3a3a42';
      ctx.fillRect(Math.round(x), big ? 14 : 20, 1, big ? 12 : 6);
      if (big) {
        ctx.fillStyle = '#9a9aa6';
        const s = Math.floor(t + 1e-6);
        const rest = Math.round((t - s) * fps);
        const text = major < 1 && rest ? `${rest}f` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        ctx.fillText(text, x + 4, 12);
      }
    }
  }, [pps, view, fps, span]);
  return <canvas ref={ref} className="ruler-canvas" style={{ left: view.left, width: span, height: RULER_H }} />;
}

// ------------------------------------------------------------ the timeline

type Gesture =
  | { type: 'scrub' }
  | { type: 'range'; from: number }
  | { type: 'marquee'; x: number; y: number; add: Ref[] }
  | { type: 'move'; ref: Ref; refs: Ref[]; x: number; y: number; base: Project; moved: boolean; key: string; collapse: boolean }
  | { type: 'trim'; ref: Ref; edge: 'start' | 'end'; base: Project; key: string; x: number; offset: number }
  | { type: 'fade'; ref: Ref; side: 'fadeIn' | 'fadeOut'; key: string }
  | { type: 'volume'; ref: Ref; y: number; start: number; span: number; key: string };

interface DropHint { x: number; top: number; height: number; width: number; text: string }

export function Timeline() {
  const s = useEditor((s) => ({
    project: s.project, media: s.media, selection: s.selection, pps: s.pps, tool: s.tool, magnetic: s.magnetic, snapping: s.snapping,
    skimming: s.skimming, loop: s.loop, rangeIn: s.rangeIn, rangeOut: s.rangeOut, transitionClip: s.transitionClip,
  }));
  const { project, pps } = s;
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const skimLine = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const view = useViewport(scroller);
  const [marquee, setMarquee] = useState<CSSProperties | null>(null);
  const [snap, setSnap] = useState<number | null>(null);
  const [insert, setInsert] = useState<DropHint | null>(null);
  const [ghost, setGhost] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; ref: Ref | null; t: number } | null>(null);
  const [marker, setMarker] = useState<string | null>(null);
  const stamp = useAssets();

  const shape = useMemo(() => (project ? layout(project) : null), [project]);
  const length = project ? projectLength() : 0;
  const width = Math.max(view.width, LABEL_W + length * pps + view.width * 0.5);

  // The playhead is moved directly, without rendering React sixty times a second.
  useEffect(() => {
    const update = () => {
      const el = scroller.current!;
      const x = LABEL_W + transport.time * store.state.pps;
      playhead.current!.style.transform = `translateX(${x}px)`;
      const sk = transport.skim;
      skimLine.current!.style.display = sk === null ? 'none' : 'block';
      if (sk !== null) skimLine.current!.style.transform = `translateX(${LABEL_W + sk * store.state.pps}px)`;
      if (store.state.playing && (x > el.scrollLeft + el.clientWidth - 40 || x < el.scrollLeft + LABEL_W)) el.scrollLeft = x - LABEL_W - 40;
    };
    update();
    return transport.subscribe(update);
  }, [pps, project]);

  // Keep the point under the pointer still while zooming.
  const anchor = useRef<{ t: number; x: number } | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current!;
    const a = anchor.current ?? { t: transport.time, x: LABEL_W + (el.clientWidth - LABEL_W) / 2 };
    el.scrollLeft = LABEL_W + a.t * pps - a.x;
    anchor.current = null;
  }, [pps]);

  useEffect(() => {
    const el = scroller.current!;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const x = e.clientX - el.getBoundingClientRect().left;
        anchor.current = { t: Math.max(0, (el.scrollLeft + x - LABEL_W) / store.state.pps), x };
        setPref({ pps: clamp(store.state.pps * Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.004)), MIN_PPS, MAX_PPS) });
      } else if (el.scrollHeight <= el.clientHeight && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const point = (e: { clientX: number; clientY: number }) => {
    const r = content.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    return { x, y, t: Math.max(0, (x - LABEL_W) / store.state.pps) };
  };
  const frameTime = (t: number) => Math.round(t * project!.fps) / project!.fps;

  /** Pull a time onto a nearby edge. `offsets` are further edges that move along with it. */
  const snapTime = (p: Project, t: number, skip: Set<string>, offsets: number[] = [0]): { t: number; line: number | null } => {
    if (!store.state.snapping) return { t: frameTime(t), line: null };
    const marks = [0, transport.time, ...(p.markers ?? []).map((m) => m.t)];
    for (const kind of ops.KINDS) for (const i of ops.listOf(p, kind)) if (!skip.has(i.id)) marks.push(i.start, ops.stopOf(i));
    let best = SNAP_PX / store.state.pps;
    let result = t;
    let line: number | null = null;
    for (const o of offsets) {
      for (const m of marks) {
        const d = Math.abs(t + o - m);
        if (d < best) { best = d; result = m - o; line = m; }
      }
    }
    return { t: line === null ? frameTime(result) : result, line };
  };

  const rowAt = (y: number) => shape!.rows.find((r) => y >= r.top - 2 && y < r.top + r.height + 2);

  const down = (e: React.PointerEvent) => {
    if (!project || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, .track-label')) return;
    player.pause();
    const { x, y, t } = point(e);
    const el = target.closest<HTMLElement>('.item');
    const handle = target.dataset.handle;
    content.current!.setPointerCapture(e.pointerId);
    transport.setSkim(null);

    if (e.clientY - scroller.current!.getBoundingClientRect().top < RULER_H) {
      if (e.shiftKey) {
        gesture.current = { type: 'range', from: frameTime(t) };
        store.set({ rangeIn: frameTime(t), rangeOut: frameTime(t) });
      } else {
        gesture.current = { type: 'scrub' };
        seek(t);
      }
      return;
    }
    if (el) {
      const ref: Ref = { kind: el.dataset.kind as Kind, id: el.dataset.id! };
      const item = ops.find(project, ref)!;
      if (s.tool === 'blade') {
        const at = snapTime(project, t, new Set([ref.id])).t;
        edit((p) => ops.splitItem(p, ref, at).project);
        gesture.current = null;
        return;
      }
      if (handle === 'trim-start' || handle === 'trim-end') {
        select([ref]);
        const edge = handle === 'trim-start' ? 'start' : 'end';
        // Keep the distance between the pointer and the edge, so the edge does not jump.
        gesture.current = { type: 'trim', ref, edge, base: project, key: dragKey(), x, offset: (edge === 'start' ? item.start : ops.stopOf(item)) - t };
        return;
      }
      if (handle === 'fade-in' || handle === 'fade-out') {
        select([ref]);
        gesture.current = { type: 'fade', ref, side: handle === 'fade-in' ? 'fadeIn' : 'fadeOut', key: dragKey() };
        return;
      }
      if (handle === 'volume') {
        select([ref]);
        gesture.current = { type: 'volume', ref, y, start: (item as MediaItem).volume, span: ref.kind === 'audio' ? el.clientHeight - 8 : (el.clientHeight - 8) * 0.32, key: dragKey() };
        return;
      }
      const has = ops.has(s.selection, ref.kind, ref.id);
      let refs = s.selection;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        refs = has ? s.selection.filter((r) => r.id !== ref.id) : [...s.selection, ref];
        select(refs);
        if (has) return;
      } else if (!has) {
        refs = [ref];
        select(refs);
      }
      gesture.current = { type: 'move', ref, refs, x, y, base: project, moved: false, key: dragKey(), collapse: has && !(e.shiftKey || e.metaKey || e.ctrlKey) };
      return;
    }
    gesture.current = { type: 'marquee', x, y, add: e.shiftKey ? s.selection : [] };
  };

  /** Where a dragged main clip would land, for the insertion marker. */
  const insertHint = (p: Project, at: number, skip?: string): DropHint => {
    const point = ops.insertionPoint(p, at, true, skip);
    const row = shape!.rows.find((r) => r.kind === 'clip')!;
    return { x: LABEL_W + point * store.state.pps, top: row.top, height: row.height, width: 3, text: '' };
  };

  const move = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!project) return;
    const { x, y, t } = point(e);
    if (!g) {
      if (s.skimming && !store.state.playing) transport.setSkim(x > LABEL_W ? Math.min(frameTime(t), length) : null);
      return;
    }
    if (g.type === 'scrub') { seek(t); return; }
    if (g.type === 'range') {
      const b = frameTime(t);
      store.set({ rangeIn: Math.min(g.from, b), rangeOut: Math.max(g.from, b) });
      return;
    }
    if (g.type === 'marquee') {
      const rect = { left: Math.min(g.x, x), top: Math.min(g.y, y), width: Math.abs(x - g.x), height: Math.abs(y - g.y) };
      if (rect.width < 3 && rect.height < 3) return;
      setMarquee(rect);
      const a = (rect.left - LABEL_W) / store.state.pps;
      const b = (rect.left + rect.width - LABEL_W) / store.state.pps;
      const inside: Ref[] = [];
      for (const row of shape!.rows) {
        if (row.top + row.height < rect.top || row.top > rect.top + rect.height) continue;
        for (const i of row.items) if (i.start < b && ops.stopOf(i) > a) inside.push({ kind: row.kind, id: i.id });
      }
      select([...g.add, ...inside.filter((r) => !ops.has(g.add, r.kind, r.id))]);
      return;
    }
    if (g.type === 'fade') {
      const item = ops.find(project, g.ref) as MediaItem;
      const len = lengthOf(item);
      const value = g.side === 'fadeIn' ? t - item.start : item.start + len - t;
      const other = g.side === 'fadeIn' ? item.fadeOut : item.fadeIn;
      edit((p) => ops.patch(p, g.ref, { [g.side]: Math.round(clamp(value, 0, len - other) * 100) / 100 }), g.key);
      return;
    }
    if (g.type === 'volume') {
      let v = clamp(g.start + ((g.y - y) / g.span) * 2, 0, 2);
      if (Math.abs(v - 1) < 0.06) v = 1;
      edit((p) => ops.patch(p, g.ref, { volume: Math.round(v * 100) / 100 }), g.key);
      return;
    }
    if (g.type === 'trim') {
      const item = ops.find(g.base, g.ref)!;
      const at = snapTime(g.base, t + g.offset, new Set([g.ref.id]));
      setSnap(at.line);
      const m = 'mediaId' in item ? store.state.media[item.mediaId] : undefined;
      edit(() => ops.trim(snapshotOf(g.base), g.ref, g.edge, at.t, { maxOut: m?.duration ?? Infinity, isImage: m?.type === 'image' }, store.state.magnetic), g.key);
      const now = ops.find(store.state.project!, g.ref)!;
      // Show the picture at the edge being moved.
      transport.setSkim(g.edge === 'start' ? now.start : Math.max(now.start, ops.stopOf(now) - 1 / project.fps));
      return;
    }
    // Moving items.
    if (!g.moved && Math.hypot(x - g.x, y - g.y) < 4) return;
    g.moved = true;
    setGhost(g.ref.id);
    const dt = (x - g.x) / store.state.pps;
    const base = snapshotOf(g.base);
    const item = ops.find(g.base, g.ref)!;
    const row = rowAt(y);
    const mainRow = shape!.rows.find((r) => r.kind === 'clip')!;

    if (g.ref.kind === 'clip' && g.refs.length > 1 && store.state.magnetic) {
      setInsert(insertHint(g.base, t));
      return;
    }
    if (g.ref.kind === 'clip' && g.refs.length === 1) {
      if (y < mainRow.top - 12) {
        setInsert({ x: LABEL_W + Math.max(0, item.start + dt) * store.state.pps, top: mainRow.top - 28, height: 24, width: Math.max(24, lengthOf(item as MediaItem) * store.state.pps), text: 'Move to overlay' });
        return;
      }
      if (store.state.magnetic) {
        setInsert(insertHint(g.base, t, g.ref.id));
        return;
      }
    }
    if (g.ref.kind === 'overlay' && g.refs.length === 1 && row?.kind === 'clip') {
      setInsert(store.state.magnetic ? insertHint(g.base, t) : { x: LABEL_W + Math.max(0, item.start + dt) * store.state.pps, top: mainRow.top, height: mainRow.height, width: 3, text: '' });
      return;
    }
    setInsert(null);
    const movable = store.state.magnetic ? g.refs.filter((r) => r.kind !== 'clip' || g.ref.kind === 'clip') : g.refs;
    const skip = new Set(movable.map((r) => r.id));
    const at = snapTime(g.base, item.start + dt, skip, [0, ops.stopOf(item) - item.start]);
    setSnap(at.line);
    edit(() => {
      let out = ops.moveItems(base, movable, at.t - item.start);
      // Dragging up or down changes the track.
      if (g.ref.kind !== 'clip' && g.ref.kind !== 'caption' && g.refs.length === 1) {
        const lane = laneUnder(g.ref.kind, y, (item as any).track ?? 0);
        out = ops.patch(out, g.ref, { track: lane });
      }
      return out;
    }, g.key);
  };

  /** The lane of one kind under the pointer; above the top one or below the bottom one makes a new lane. */
  const laneUnder = (kind: Kind, y: number, current: number): number => {
    const rows = shape!.rows.filter((r) => r.kind === kind);
    if (!rows.length) return current;
    const hit = rows.find((r) => y >= r.top - 2 && y < r.top + r.height + 2);
    if (hit) return hit.lane;
    const first = rows[0]!;
    const last = rows[rows.length - 1]!;
    if (kind === 'audio') return y > last.top + last.height + 2 ? last.lane + 1 : y < first.top ? 0 : current;
    return y < first.top - 2 ? first.lane + 1 : current;
  };

  const up = (e: React.PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    setMarquee(null);
    setSnap(null);
    setInsert(null);
    setGhost(null);
    if (!g || !project) return;
    const { x, y, t } = point(e);
    if (g.type === 'marquee') {
      if (Math.hypot(x - g.x, y - g.y) < 4) {
        select(g.add);
        seek(t);
      }
    } else if (g.type === 'range') {
      if (store.state.rangeIn === store.state.rangeOut) store.set({ rangeIn: null, rangeOut: null });
    } else if (g.type === 'trim') {
      transport.setSkim(null);
    } else if (g.type === 'move') {
      if (!g.moved) {
        if (g.collapse) select([g.ref]);
        // Bring the playhead onto what was clicked, so it can be seen on the picture.
        const item = ops.find(project, g.ref);
        if (item && (transport.time < item.start || transport.time >= ops.stopOf(item))) seek(t);
      } else if (g.refs.length > 1 && g.ref.kind === 'clip' && store.state.magnetic) {
        edit(() => ops.reorderClips(snapshotOf(g.base), g.refs.filter((r) => r.kind === 'clip').map((r) => r.id), t), g.key);
      } else if (g.refs.length === 1) {
        const mainRow = shape!.rows.find((r) => r.kind === 'clip')!;
        const item = ops.find(g.base, g.ref) as any;
        const dt = (x - g.x) / store.state.pps;
        const at = snapTime(g.base, item.start + dt, new Set([g.ref.id]), [0, ops.stopOf(item) - item.start]).t;
        if (g.ref.kind === 'clip' && y < mainRow.top - 12) {
          edit(() => {
            const without = ops.remove(snapshotOf(g.base), [g.ref], store.state.magnetic);
            return ops.addOverlay(without, { ...item, start: Math.max(0, at), transition: undefined });
          }, g.key);
          select([{ kind: 'overlay', id: item.id }]);
        } else if (g.ref.kind === 'clip' && store.state.magnetic) {
          edit(() => ops.reorderClip(snapshotOf(g.base), g.ref.id, t), g.key);
        } else if (g.ref.kind === 'overlay' && rowAt(y)?.kind === 'clip') {
          edit(() => {
            const without = ops.remove(snapshotOf(g.base), [g.ref], false);
            const { track: _track, ...clip } = item;
            return ops.insertClip(without, { ...clip, transform: undefined }, store.state.magnetic ? t : at, store.state.magnetic);
          }, g.key);
          select([{ kind: 'clip', id: item.id }]);
        }
      }
    }
    commit();
  };

  // ---------------------------------------------------------- dropping from the panels and the desktop

  const dropTarget = (e: React.DragEvent) => {
    const { y, t } = point(e);
    const types = e.dataTransfer.types;
    const row = rowAt(y);
    const mainRow = shape!.rows.find((r) => r.kind === 'clip')!;
    const at = snapTime(project!, t, new Set()).t;
    const media = types.includes(MEDIA_DRAG);
    const files = types.includes('Files');
    if (!media && !files && !types.includes(TITLE_DRAG) && !types.includes(TRANSITION_DRAG)) return null;
    let target: 'main' | 'overlay' | 'audio' = 'main';
    if (y < mainRow.top - 4) target = 'overlay';
    else if (y > mainRow.top + mainRow.height + 4) target = 'audio';
    return { at, t, target, row, mainRow };
  };

  const dragOver = (e: React.DragEvent) => {
    if (!project) return;
    const d = dropTarget(e);
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    const px = LABEL_W + d.at * pps;
    if (e.dataTransfer.types.includes(TITLE_DRAG)) {
      setInsert({ x: px, top: RULER_H + 8, height: d.mainRow.top - RULER_H - 12, width: 3, text: 'Title' });
    } else if (e.dataTransfer.types.includes(TRANSITION_DRAG)) {
      const cut = nearestCut(d.t);
      setInsert(cut ? { x: LABEL_W + cut.start * pps - 2, top: d.mainRow.top, height: d.mainRow.height, width: 5, text: 'Transition' } : null);
    } else if (d.target === 'main' && s.magnetic) {
      setInsert({ ...insertHint(project, d.t), text: '' });
    } else {
      const top = d.target === 'main' ? d.mainRow.top : d.target === 'overlay' ? (d.row?.top ?? d.mainRow.top - 28) : (d.row?.top ?? d.mainRow.top + d.mainRow.height + 4);
      setInsert({ x: px, top, height: d.row?.height ?? (d.target === 'main' ? d.mainRow.height : 24), width: 80, text: d.target === 'overlay' ? 'Overlay' : d.target === 'audio' ? 'Sound' : 'Video' });
    }
  };

  const nearestCut = (t: number) => sortedClips(project!).sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t))[0];

  const drop = (e: React.DragEvent) => {
    setInsert(null);
    if (!project) return;
    const d = dropTarget(e);
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const track = d.row && d.row.kind === (d.target === 'main' ? 'clip' : d.target) ? d.row.lane : undefined;
    const title = e.dataTransfer.getData(TITLE_DRAG);
    const transition = e.dataTransfer.getData(TRANSITION_DRAG);
    const mediaId = e.dataTransfer.getData(MEDIA_DRAG);
    if (title) {
      const preset = TITLE_PRESETS.find((p) => p.id === title);
      if (preset) addTitlePreset(preset, d.at);
    } else if (transition) {
      const cut = nearestCut(d.t);
      if (cut) applyTransition(transition, cut.id);
    } else if (mediaId) {
      addToTimeline(mediaId, { target: d.target, at: d.target === 'main' && s.magnetic ? d.t : d.at, track });
    } else if (e.dataTransfer.files.length) {
      void importFiles(e.dataTransfer.files, { target: d.target, at: d.at, track });
    }
  };

  // ---------------------------------------------------------- menu

  const context = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!project) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('.item');
    const { t } = point(e);
    let ref: Ref | null = null;
    if (el) {
      ref = { kind: el.dataset.kind as Kind, id: el.dataset.id! };
      if (!ops.has(s.selection, ref.kind, ref.id)) select([ref]);
    }
    setMenu({ x: e.clientX, y: e.clientY, ref, t: frameTime(t) });
  };

  const menuItems = () => {
    if (!menu || !project) return [];
    const ref = menu.ref;
    const item = ref ? (ops.find(project, ref) as any) : null;
    const m = item?.mediaId ? s.media[item.mediaId] : undefined;
    const items: Parameters<typeof Menu>[0]['items'] = [];
    if (ref && item) {
      items.push({ label: 'Split at playhead', key: 'S', run: splitAtPlayhead });
      items.push({ label: 'Copy', key: '⌘C', run: copySelection });
      items.push({ label: 'Duplicate', key: '⌘D', run: duplicateSelection });
      items.push({ label: 'Paste effects', key: '⌥⌘V', run: pasteEffects });
      if (m?.hasAudio && ref.kind !== 'audio' && !item.muted) items.push({ label: 'Detach sound', run: () => { edit((p) => ops.detachAudio(p, ref)); commit(); } });
      if (m?.hasAudio) items.push({ label: item.muted ? 'Unmute' : 'Mute', run: () => { edit((p) => ops.patch(p, ref, { muted: !item.muted || undefined })); commit(); } });
      if (m?.type === 'video' && ref.kind !== 'audio') items.push({ label: 'Freeze frame here', run: () => void freezeFrame(ref) });
      if (ref.kind === 'clip' && item.start > 0.001) items.push({ label: 'Add cross dissolve', run: () => applyTransition('crossfade', ref.id) });
      items.push(null);
      items.push({ label: 'Delete', key: '⌫', danger: true, run: () => deleteSelection(store.state.magnetic) });
      items.push({ label: store.state.magnetic ? 'Delete and leave a gap' : 'Delete and close the gap', key: '⇧⌫', danger: true, run: () => deleteSelection(!store.state.magnetic) });
    } else {
      items.push({ label: 'Paste here', key: '⌘V', run: () => { seek(menu.t); pasteClipboard(); } });
      items.push({ label: 'Add marker', key: 'M', run: () => { seek(menu.t); addMarker(); } });
      items.push({ label: 'Close all gaps on the video track', run: () => { edit((p) => ops.closeGaps(p)); commit(); } });
    }
    return items;
  };

  const zoom = (factor: number) => setPref({ pps: clamp(pps * factor, MIN_PPS, MAX_PPS) });
  const fit = () => {
    const el = scroller.current!;
    anchor.current = { t: 0, x: LABEL_W };
    setPref({ pps: clamp((el.clientWidth - LABEL_W - 40) / Math.max(1, length), MIN_PPS, MAX_PPS) });
  };

  const empty = !!project && !project.clips.length && !project.audio.length && !project.titles.length && !project.overlays?.length;
  const visible = (i: ops.Item) => LABEL_W + ops.stopOf(i) * pps > view.left - 400 && LABEL_W + i.start * pps < view.left + view.width + 700;
  const mainRow = shape?.rows.find((r) => r.kind === 'clip');
  const clips = project ? sortedClips(project) : [];

  return (
    <div className="timeline" data-testid="timeline">
      <div className="tl-toolbar">
        <IconButton title="Select tool (A)" active={s.tool === 'select'} onClick={() => store.set({ tool: 'select' })}><MousePointer2 size={15} /></IconButton>
        <IconButton title="Blade tool (B)" active={s.tool === 'blade'} onClick={() => store.set({ tool: 'blade' })} testId="blade"><Scissors size={15} /></IconButton>
        <span className="sep" />
        <IconButton title="Split at playhead (S)" onClick={splitAtPlayhead} testId="split"><SplitSquareHorizontal size={15} /></IconButton>
        <IconButton title="Duplicate (⌘D)" onClick={duplicateSelection} disabled={!s.selection.length}><Copy size={15} /></IconButton>
        <IconButton title="Delete (⌫)" onClick={() => deleteSelection()} disabled={!s.selection.length && !s.transitionClip && s.rangeIn === null} testId="delete"><Trash2 size={15} /></IconButton>
        <IconButton title="Add marker or chapter (M)" onClick={addMarker}><Bookmark size={15} /></IconButton>
        <span className="sep" />
        <IconButton title="Magnetic video track: clips close up, no accidental gaps" active={s.magnetic} onClick={() => setPref({ magnetic: !s.magnetic })} testId="magnetic"><Magnet size={15} /></IconButton>
        <IconButton title="Snapping (N)" active={s.snapping} onClick={() => setPref({ snapping: !s.snapping })}><AlignHorizontalSpaceAround size={15} /></IconButton>
        <IconButton title="Skimming: preview under the mouse" active={s.skimming} onClick={() => setPref({ skimming: !s.skimming })}><ScanEye size={15} /></IconButton>
        <IconButton title="Loop playback" active={s.loop} onClick={() => store.set({ loop: !s.loop })}><Repeat2 size={15} /></IconButton>
        <span className="spacer" />
        {s.rangeIn !== null && s.rangeOut !== null && (
          <span className="range-info">
            Range {timecode(s.rangeOut - s.rangeIn, project?.fps ?? 30)}
            <button type="button" onClick={() => deleteSelection()} disabled={!!s.selection.length}>Cut out</button>
            <button type="button" onClick={() => store.set({ rangeIn: null, rangeOut: null })}>Clear</button>
          </span>
        )}
        <IconButton title="Zoom out (−)" onClick={() => zoom(1 / 1.4)}><ZoomOut size={15} /></IconButton>
        <input type="range" className="zoom" aria-label="Zoom" min={Math.log(MIN_PPS)} max={Math.log(MAX_PPS)} step={0.01} value={Math.log(pps)} onChange={(e) => setPref({ pps: Math.exp(Number(e.target.value)) })} />
        <IconButton title="Zoom in (+)" onClick={() => zoom(1.4)}><ZoomIn size={15} /></IconButton>
        <IconButton title="Show the whole video (⇧Z)" onClick={fit} testId="fit"><Maximize2 size={15} /></IconButton>
      </div>
      <div className={`tl-scroll tool-${s.tool}`} ref={scroller}>
        <div className="tl-content" ref={content} style={{ width, height: shape?.height ?? 200 }} data-testid="tl-content"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          onPointerLeave={() => transport.setSkim(null)} onContextMenu={context}
          onDragOver={dragOver} onDrop={drop} onDragLeave={(e) => { if (!content.current!.contains(e.relatedTarget as Node)) setInsert(null); }}>
          <div className="ruler" style={{ width, height: RULER_H }}>
            <Ruler pps={pps} view={view} fps={project?.fps ?? 30} />
            {s.rangeIn !== null && s.rangeOut !== null && <div className="range-band" style={{ left: LABEL_W + s.rangeIn * pps, width: (s.rangeOut - s.rangeIn) * pps }} />}
            {project?.markers?.map((m) => (
              <div key={m.id} className="marker" style={{ left: LABEL_W + m.t * pps, '--c': m.color } as CSSProperties}>
                <button type="button" title={`${m.label} (double-click to rename, right-click to remove)`}
                  onClick={() => seek(m.t)} onDoubleClick={() => setMarker(m.id)}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); edit((p) => ({ ...p, markers: p.markers!.filter((x) => x.id !== m.id) })); commit(); }} />
                {marker === m.id && (
                  <input autoFocus aria-label="Marker name" defaultValue={m.label}
                    onBlur={(e) => { const label = e.target.value.trim() || m.label; edit((p) => ({ ...p, markers: p.markers!.map((x) => (x.id === m.id ? { ...x, label } : x)) })); commit(); setMarker(null); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} />
                )}
              </div>
            ))}
          </div>

          {shape?.rows.map((row) => {
            const Icon = ICONS[row.kind];
            return (
              <div key={row.key} className={`track ${row.kind}`} style={{ top: row.top, height: row.height, width }} data-track={row.key}>
                <div className="track-label"><Icon size={12} /> <span>{NAMES[row.kind]}{row.kind !== 'clip' && row.kind !== 'caption' && row.lane ? ` ${row.lane + 1}` : ''}</span></div>
                {row.items.filter(visible).map((item) => (
                  <ItemView key={item.id} item={item} kind={row.kind} media={'mediaId' in item ? s.media[item.mediaId] : undefined}
                    selected={ops.has(s.selection, row.kind, item.id)} pps={pps} view={view} height={row.height} ghost={ghost === item.id} stamp={stamp} />
                ))}
              </div>
            );
          })}

          {/* Cuts between clips: transitions live here. */}
          {mainRow && clips.map((c, i) => {
            const prev = clips[i - 1];
            const adjacent = prev ? Math.abs(endOf(prev) - c.start) < 0.02 : false;
            if (!c.transition && !adjacent) return null;
            const d = c.transition?.duration ?? 0;
            const from = adjacent ? c.start - d / 2 : c.start;
            return (
              <div key={`tr${c.id}`}>
                {c.transition && <div className={`transition-zone ${s.transitionClip === c.id ? 'selected' : ''}`} style={{ left: LABEL_W + from * pps, width: d * pps, top: mainRow.top, height: mainRow.height }} />}
                <button type="button" className={`cut-button ${c.transition ? 'has' : ''} ${s.transitionClip === c.id ? 'selected' : ''}`}
                  data-testid="cut" style={{ left: LABEL_W + c.start * pps, top: mainRow.top + mainRow.height - 1 }}
                  title={c.transition ? `${TRANSITIONS.find((x) => x.id === c.transition!.type)?.label ?? 'Transition'} – click to edit` : 'Add a transition'}
                  onClick={() => { if (c.transition) store.set({ transitionClip: c.id, selection: [] }); else applyTransition('crossfade', c.id); }}>
                  {c.transition ? <Blend size={12} /> : <Plus size={11} />}
                </button>
              </div>
            );
          })}

          {empty && mainRow && <div className="tl-empty" style={{ top: mainRow.top, height: mainRow.height, left: LABEL_W + 8, width: view.width - LABEL_W - 40 }}>Drag videos, photos or music here</div>}
          {!project?.overlays?.length && mainRow && <div className="track-hint" style={{ top: mainRow.top - 26 }} />}

          {s.rangeIn !== null && s.rangeOut !== null && <div className="range-shade" style={{ left: LABEL_W + s.rangeIn * pps, width: (s.rangeOut - s.rangeIn) * pps }} />}
          {length > 0 && <div className="end-line" style={{ left: LABEL_W + length * pps }} />}
          {snap !== null && <div className="snap-line" style={{ left: LABEL_W + snap * pps }} />}
          {insert && <div className="drop-hint" style={{ left: insert.x, top: insert.top, height: insert.height, width: insert.width }}>{insert.text}</div>}
          {marquee && <div className="marquee" style={marquee} />}
          <div className="skim-line" ref={skimLine} />
          <div className="playhead" ref={playhead} data-testid="playhead"><i /></div>
        </div>
      </div>
      {menu && <Menu x={menu.x} y={menu.y} items={menuItems()} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** The project data without its identity, as the operations expect it. */
function snapshotOf(p: Project) {
  const { id: _i, version: _v, ...data } = p;
  return data;
}
