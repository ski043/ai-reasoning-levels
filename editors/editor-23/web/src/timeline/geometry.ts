// The mapping between time, rows and pixels, shared by drawing and pointer handling.
import type { Box, Row } from './layout.ts';

export const RULER_H = 26;
/** room left of time 0 so that the first clip's handle can be grabbed */
export const PAD_LEFT = 10;

export interface View {
  /** visible size in CSS pixels */
  width: number;
  height: number;
  scrollX: number;
  scrollY: number;
  /** pixels per second */
  zoom: number;
  /** space above the first row (rows are centred when there is room) */
  topPad: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const timeX = (v: View, t: number) => PAD_LEFT + t * v.zoom - v.scrollX;
export const xTime = (v: View, x: number) => (x + v.scrollX - PAD_LEFT) / v.zoom;
export const rowY = (v: View, row: { y: number }) => RULER_H + v.topPad + row.y - v.scrollY;
/** y of a pointer in the rows' own coordinates */
export const contentY = (v: View, y: number) => y - RULER_H - v.topPad + v.scrollY;

export function itemRect(v: View, start: number, end: number, row: Row): Rect {
  const x = timeX(v, start);
  return { x, y: rowY(v, row), w: Math.max(2, (end - start) * v.zoom), h: row.h };
}

export const boxRect = (v: View, box: Box, offset = 0) => itemRect(v, box.start + offset, box.end + offset, box.row);

/** how a clip of a row is divided into pictures and sound */
export function clipAreas(r: Rect, rowType: string, hasSound: boolean): { film: Rect | null; wave: Rect | null } {
  if (rowType === 'audio') return { film: null, wave: { x: r.x, y: r.y + 14, w: r.w, h: r.h - 15 } };
  if (!hasSound) return { film: r, wave: null };
  if (rowType === 'main') {
    // speech is what gets cut by: the waveform has a good share of the main clip
    const h = Math.round(r.h * 0.44);
    return { film: { x: r.x, y: r.y, w: r.w, h: r.h - h }, wave: { x: r.x, y: r.y + r.h - h, w: r.w, h } };
  }
  const h = Math.max(14, Math.round(r.h * 0.34));
  return { film: r, wave: { x: r.x, y: r.y + r.h - h, w: r.w, h } };
}

/** y of the volume line for a volume 0..2 */
export const volumeY = (area: Rect, volume: number) => area.y + area.h - 2 - (Math.min(2, Math.max(0, volume)) / 2) * (area.h - 4);

/** centre of a fade handle */
export function fadeHandle(r: Rect, edge: 'in' | 'out', seconds: number, zoom: number): { x: number; y: number } {
  const inset = Math.min(9, r.w / 2);
  const d = Math.max(inset, Math.min(r.w - inset, seconds * zoom));
  // on the top edge, clear of the name below it
  return { x: edge === 'in' ? r.x + d : r.x + r.w - d, y: r.y + 1 };
}

/** the square marking a transition on its cut */
export function transitionButton(v: View, cut: number, row: Row, size = 18): Rect {
  return { x: timeX(v, cut) - size / 2, y: rowY(v, row) + (row.h - 22) / 2 - size / 2, w: size, h: size };
}

/** zoomed far out the full squares would bury the clips, so they shrink to dots */
export function transitionSize(v: View, before: number, after: number): number {
  return Math.min(before, after) * v.zoom < 26 ? 6 : 18;
}
