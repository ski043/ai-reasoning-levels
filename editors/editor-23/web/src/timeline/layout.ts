// Which rows the timeline has, top to bottom, and which row every item sits in.
import { clipEnd } from '../../../shared/timeline.ts';
import type { ProjectData } from '../../../shared/types.ts';
import type { ItemKind } from '../state/ops.ts';
import { PRESETS } from './heights.ts';
import type { Heights, SizedRow } from './heights.ts';

export type RowType = 'titles' | 'shapes' | 'captions' | 'new-overlay' | 'overlay' | 'main' | 'audio' | 'new-audio';

export const ROW_HEIGHT: Record<RowType, number> = {
  titles: 24, shapes: 24, captions: 24, 'new-overlay': 14, overlay: 46, main: 84, audio: 46, 'new-audio': 36,
};
/** how far the tall rows may shrink so that more tracks fit into a low timeline */
const MIN_HEIGHT: Partial<Record<RowType, number>> = { overlay: 30, main: 46, audio: 28, 'new-audio': 16 };
/** how far rows may grow by themselves to use a tall timeline */
const GROW: Partial<Record<RowType, number>> = { overlay: 1.4, main: 1.7, audio: 1.5 };
const DEFAULT_HEIGHTS: Heights = { preset: 'medium', custom: {} };
const sized = (type: RowType): type is SizedRow => type === 'main' || type === 'overlay' || type === 'audio';

/** what a row would like to be, how small it may get and how tall it may grow */
function rowSizes(type: RowType, heights: Heights): { wanted: number; min: number; max: number } {
  if (!sized(type)) return { wanted: ROW_HEIGHT[type], min: MIN_HEIGHT[type] ?? ROW_HEIGHT[type], max: ROW_HEIGHT[type] };
  const custom = heights.custom[type];
  // a height chosen by hand, or the large preset, is kept: the timeline scrolls instead
  if (custom) return { wanted: custom, min: custom, max: custom };
  const wanted = PRESETS[heights.preset][type];
  if (heights.preset === 'large') return { wanted, min: wanted, max: wanted };
  return { wanted, min: Math.min(wanted, MIN_HEIGHT[type]!), max: heights.preset === 'small' ? wanted : Math.round(wanted * GROW[type]!) };
}
export const ROW_GAP = 3;

export interface Row {
  type: RowType;
  /** track key as used in project.tracks; several sub rows may share it */
  key: string;
  lane: number;
  /** overlapping items of one track are stacked in sub rows */
  sub: number;
  y: number;
  h: number;
}

export interface Box {
  id: string;
  kind: ItemKind;
  row: Row;
  start: number;
  end: number;
}

export interface Lane {
  key: string;
  type: RowType;
  lane: number;
  y: number;
  h: number;
  /** height of one sub row, and how many are stacked in this track */
  row: number;
  subs: number;
}

export interface Layout {
  rows: Row[];
  /** in drawing order: rows from the top, items by start */
  boxes: Box[];
  byId: Map<string, Box>;
  lanes: Lane[];
  height: number;
}

interface Span {
  id: string;
  kind: ItemKind;
  start: number;
  end: number;
}

/** greedy: each item goes into the first sub row that is free at its start */
function stack(spans: Span[]): Span[][] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const subs: Span[][] = [];
  const ends: number[] = [];
  for (const s of sorted) {
    let i = ends.findIndex((e) => e <= s.start + 1e-3);
    if (i < 0) i = subs.push([]) - 1;
    subs[i].push(s);
    ends[i] = s.end;
  }
  return subs;
}

/**
 * `squeeze` 0..1 takes the tall rows from their comfortable towards their smallest height,
 * -1..0 towards their tallest.
 */
export function buildLayout(p: ProjectData, squeeze = 0, heights: Heights = DEFAULT_HEIGHTS): Layout {
  const heightOf = (type: RowType) => {
    const { wanted, min, max } = rowSizes(type, heights);
    return Math.round(squeeze >= 0 ? wanted - squeeze * (wanted - min) : wanted - squeeze * (max - wanted));
  };
  const rows: Row[] = [];
  const boxes: Box[] = [];
  const lanes: Lane[] = [];
  let y = 0;
  const add = (type: RowType, key: string, lane: number, spans: Span[], show = true) => {
    if (!show) return;
    const subs = stack(spans);
    if (!subs.length) subs.push([]);
    const top = y;
    subs.forEach((list, sub) => {
      const row: Row = { type, key, lane, sub, y, h: heightOf(type) };
      rows.push(row);
      for (const s of list) boxes.push({ ...s, row });
      y += row.h + ROW_GAP;
    });
    lanes.push({ key, type, lane, y: top, h: y - ROW_GAP - top, row: heightOf(type), subs: subs.length });
  };
  const free = (list: { id: string; start: number; end: number }[], kind: ItemKind) =>
    list.map((x) => ({ id: x.id, kind, start: x.start, end: x.end }));
  const timed = (list: { id: string; start: number; in: number; out: number; speed?: number }[], kind: ItemKind) =>
    list.map((x) => ({ id: x.id, kind, start: x.start, end: clipEnd(x) }));

  add('titles', 'titles', 0, free(p.titles, 'title'), p.titles.length > 0);
  add('shapes', 'shapes', 0, free(p.shapes ?? [], 'shape'), !!p.shapes?.length);
  add('captions', 'captions', 0, free(p.captions ?? [], 'caption'), !!p.captions?.length);
  add('new-overlay', 'new-overlay', 0, []);
  const overlays = p.overlays ?? [];
  const top = overlays.reduce((m, c) => Math.max(m, c.track), 0);
  for (let lane = top; lane >= 1; lane--) add('overlay', `overlay-${lane}`, lane, timed(overlays.filter((c) => c.track === lane), 'overlay'));
  add('main', 'main', 0, timed(p.clips, 'clip'));
  // a main track never stacks, even if a foreign project overlaps clips
  const mainRows = rows.filter((r) => r.type === 'main');
  if (mainRows.length > 1) {
    for (const b of boxes) if (b.row.type === 'main') b.row = mainRows[0];
    for (const r of mainRows.slice(1)) rows.splice(rows.indexOf(r), 1);
    y = mainRows[0].y + mainRows[0].h + ROW_GAP;
    lanes[lanes.length - 1].h = mainRows[0].h;
  }
  const lastAudio = p.audio.reduce((m, a) => Math.max(m, a.track ?? 0), -1);
  for (let lane = 0; lane <= lastAudio; lane++) add('audio', `audio-${lane}`, lane, timed(p.audio.filter((a) => (a.track ?? 0) === lane), 'audio'));
  add('new-audio', 'new-audio', lastAudio + 1, []);

  return { rows, boxes, lanes, byId: new Map(boxes.map((b) => [b.id, b])), height: y };
}

/** the squeeze that lets a comfortably built layout fit into (or use) `available` pixels of height */
export function squeezeFor(comfortable: Layout, available: number, heights: Heights = DEFAULT_HEIGHTS): number {
  const over = comfortable.height - available;
  let give = 0;
  for (const r of comfortable.rows) {
    const { wanted, min, max } = rowSizes(r.type, heights);
    give += over > 0 ? wanted - min : max - wanted;
  }
  if (!(give > 0)) return 0;
  return over > 0 ? Math.min(1, over / give) : -Math.min(1, -over / give);
}

export function rowAt(layout: Layout, y: number): Row | null {
  for (const r of layout.rows) if (y >= r.y - ROW_GAP / 2 && y < r.y + r.h + ROW_GAP / 2) return r;
  return null;
}
