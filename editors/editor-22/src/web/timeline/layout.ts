// Where tracks and items sit in the timeline.
import type { AudioClip, Clip, ProjectData, Title } from '../../shared/model.ts';
import { layoutRows, type Kind } from '../../shared/ops.ts';
import { clipEnd, itemEnd } from '../../shared/time.ts';

export const RULER = 28;
/** Pixels before time 0. */
export const PAD = 10;
export const GAP = 4;
export const HEADER_WIDTH = 108;
export const HEIGHTS = { title: 28, overlay: 46, main: 74, audio: 50 } as const;

export type RowKind = keyof typeof HEIGHTS;

export interface Row {
  /** Key into project.tracks: "t0", "v1", "main", "a0". */
  key: string;
  kind: RowKind;
  /** Track number (0 for the main track). */
  index: number;
  y: number;
  h: number;
  label: string;
}

export interface Box {
  id: string;
  kind: Kind;
  item: Clip | AudioClip | Title;
  start: number;
  end: number;
  row: Row;
}

export interface Layout {
  rows: Row[];
  boxes: Box[];
  byId: Map<string, Box>;
  height: number;
  mainY: number;
}

export function buildLayout(data: ProjectData): Layout {
  const titles = layoutRows(data.titles, (t) => t.end, 0);
  const overlays = layoutRows(data.overlays ?? [], (c) => clipEnd(c), 1);
  const audio = layoutRows(data.audio, (c) => clipEnd(c), 0);
  const rows: Row[] = [];
  let y = GAP;
  const push = (key: string, kind: RowKind, index: number, label: string): Row => {
    const row = { key, kind, index, y, h: HEIGHTS[kind], label };
    rows.push(row);
    y += row.h + GAP;
    return row;
  };

  const titleRows: Row[] = [];
  for (let i = Math.max(1, titles.count) - 1; i >= 0; i--) titleRows[i] = push(`t${i}`, 'title', i, titles.count > 1 ? `Text ${i + 1}` : 'Text');
  const overlayRows: Row[] = [];
  for (let i = overlays.count - 1; i >= 0; i--) overlayRows[i] = push(`v${i + 1}`, 'overlay', i + 1, overlays.count > 1 ? `Overlay ${i + 1}` : 'Overlay');
  const main = push('main', 'main', 0, 'Video');
  const audioRows: Row[] = [];
  for (let i = 0; i < Math.max(1, audio.count); i++) audioRows[i] = push(`a${i}`, 'audio', i, audio.count > 1 ? `Audio ${i + 1}` : 'Audio');

  const boxes: Box[] = [];
  const add = (kind: Kind, item: Clip | AudioClip | Title, row: Row) =>
    boxes.push({ id: item.id, kind, item, start: item.start, end: itemEnd(item), row });
  for (const c of data.clips) add('clip', c, main);
  for (const c of data.overlays ?? []) add('overlay', c, overlayRows[overlays.rows.get(c.id)!]);
  for (const c of data.audio) add('audio', c, audioRows[audio.rows.get(c.id)!]);
  for (const t of data.titles) add('title', t, titleRows[titles.rows.get(t.id)!]);

  return { rows, boxes, byId: new Map(boxes.map((b) => [b.id, b])), height: y + GAP, mainY: main.y };
}

/** Grid step for the ruler: at least `minPx` wide. */
export function tickStep(pps: number, fps: number, minPx = 90): number {
  const f = 1 / fps;
  const steps = [f, 2 * f, 5 * f, 10 * f, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
  return steps.find((s) => s * pps >= minPx) ?? 3600;
}
