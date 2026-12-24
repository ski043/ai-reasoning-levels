// Where the picture lies on the stage, and what the stage is being used for. Positions on the stage are CSS pixels from
// its upper left corner; positions in the picture are project pixels.
import { create } from 'zustand';
import type { Mask } from '@shared/types';
import { getProject } from '../state/store';
import { clamp, type Box, type Point } from './geometry';

/** One project pixel per screen pixel is 1. */
export type Zoom = 'fit' | number;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;

export interface CropState {
  type: 'crop';
  id: string;
  /** The whole, uncut picture as it is shown for cutting. */
  full: Box;
  /** The same at its place in the video, which can reach beyond the frame. */
  placed: Box;
  /** Parts of the picture as it is seen, so mirrored pictures need no special care. */
  area: { x0: number; y0: number; x1: number; y1: number };
  before: { x0: number; y0: number; x1: number; y1: number };
  /** Width by height that the cut keeps, null when free. */
  ratio: number | null;
}
export interface PickState { type: 'pick'; label: string; onPick(hex: string): void; onCancel?(): void }
export interface TextState { type: 'text'; id: string }
export type Mode = { type: 'select' } | CropState | PickState | TextState;
export const SELECT: Mode = { type: 'select' };

interface ViewerState {
  /** Size of the stage. */
  area: { w: number; h: number };
  dpr: number;
  zoom: Zoom;
  /** From the middle of the stage to the middle of the picture. */
  pan: Point;
  mode: Mode;
  /** Item whose mask has handles. */
  maskOf: string | null;
  /** Something is being dragged on the picture. */
  dragging: boolean;
  /** The picture fills the screen. */
  full: boolean;
}
export const useViewer = create<ViewerState>()(() => ({
  area: { w: 0, h: 0 }, dpr: 1, zoom: 'fit', pan: { x: 0, y: 0 }, mode: SELECT, maskOf: null, dragging: false, full: false,
}));
export const viewer = useViewer.getState;
export const setViewer = useViewer.setState;

// ---------------------------------------------------------------- geometry

const MARGIN = 14;
/** So far the edge of an enlarged picture can be pulled into the stage. */
const SLACK = 60;

export interface PictureRect { x: number; y: number; w: number; h: number; /** Stage pixels per project pixel. */ k: number }

type Size = { width: number; height: number };
function scaleOf(s: ViewerState, p: Size): number {
  if (s.zoom !== 'fit') return s.zoom / s.dpr;
  const m = s.full ? 0 : MARGIN;
  return Math.max(0.01, Math.min((s.area.w - 2 * m) / p.width, (s.area.h - 2 * m) / p.height));
}

/** The picture on the stage. It starts and ends on whole screen pixels, so nothing gets blurred. */
export function pictureRect(p: Size | null = getProject(), s: ViewerState = viewer()): PictureRect {
  if (!p) return { x: 0, y: 0, w: 0, h: 0, k: 1 };
  const k = scaleOf(s, p), whole = (v: number) => Math.round(v * s.dpr) / s.dpr;
  const w = whole(p.width * k), h = whole(p.height * k), pan = s.zoom === 'fit' ? { x: 0, y: 0 } : limitPan(s.pan, s.area, w, h);
  return { x: whole((s.area.w - w) / 2 + pan.x), y: whole((s.area.h - h) / 2 + pan.y), w, h, k: w / p.width };
}

function limitPan(pan: Point, area: { w: number; h: number }, w: number, h: number): Point {
  const one = (v: number, room: number, size: number) => { const most = size > room ? (size - room) / 2 + SLACK : 0; return clamp(v, -most, most); };
  return { x: one(pan.x, area.w, w), y: one(pan.y, area.h, h) };
}

export const toPicture = (r: PictureRect, p: Point): Point => ({ x: (p.x - r.x) / r.k, y: (p.y - r.y) / r.k });
export const toStage = (r: PictureRect, p: Point): Point => ({ x: r.x + p.x * r.k, y: r.y + p.y * r.k });
export const boxOnStage = (r: PictureRect, b: Box): Box => ({ cx: r.x + b.cx * r.k, cy: r.y + b.cy * r.k, w: b.w * r.k, h: b.h * r.k, rotation: b.rotation });

/** Outline of a mask in the picture. Its numbers are parts of the item's own box and turn with it. */
export function maskBox(item: Box, m: Mask): Box {
  const a = (item.rotation * Math.PI) / 180, x = (m.x - 0.5) * item.w, y = (m.y - 0.5) * item.h;
  return { cx: item.cx + x * Math.cos(a) - y * Math.sin(a), cy: item.cy + x * Math.sin(a) + y * Math.cos(a), w: m.w * item.w, h: m.h * item.h, rotation: item.rotation + m.rotation };
}

// ---------------------------------------------------------------- zoom and pan

/** Present size as in "100 %", also when the picture is fitted. */
export const zoomValue = (s: ViewerState = viewer(), p: Size | null = getProject()): number => (p ? scaleOf(s, p) * s.dpr : 1);

/** Zooms and keeps the place under `at` (default: the middle of the stage) where it is. */
export function zoomTo(zoom: Zoom, at?: Point): void {
  const p = getProject(), s = viewer();
  if (!p) return;
  if (zoom === 'fit') { setViewer({ zoom, pan: { x: 0, y: 0 } }); return; }
  const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM), before = pictureRect(p, s);
  const point = at ?? { x: s.area.w / 2, y: s.area.h / 2 }, there = toPicture(before, point), k = next / s.dpr;
  const pan = { x: point.x - there.x * k - (s.area.w - p.width * k) / 2, y: point.y - there.y * k - (s.area.h - p.height * k) / 2 };
  setViewer({ zoom: next, pan: limitPan(pan, s.area, p.width * k, p.height * k) });
}
export const zoomBy = (factor: number, at?: Point): void => zoomTo(zoomValue() * factor, at);

/** The picture is larger than the stage. */
export function canPan(): boolean {
  const r = pictureRect(), { area, zoom } = viewer();
  return zoom !== 'fit' && (r.w > area.w || r.h > area.h);
}
export function panBy(dx: number, dy: number): void {
  const s = viewer(), r = pictureRect();
  setViewer({ pan: limitPan({ x: s.pan.x + dx, y: s.pan.y + dy }, s.area, r.w, r.h) });
}
