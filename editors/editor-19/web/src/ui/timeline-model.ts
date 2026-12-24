// Where each track and item sits in the timeline view.
import type { Project } from '../../../shared/types.ts';
import * as ops from '../ops.ts';

export const HEADER = 92;
export const RULER = 26;

export type RowType = 'title' | 'caption' | 'overlay' | 'main' | 'audio';
export interface Row {
  type: RowType;
  track: number;
  y: number;
  h: number;
  label: string;
}

/** Stacks items that have no explicit track so they do not cover each other. */
export function lanes(list: { id: string; start: number; end: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  const ends: number[] = [];
  for (const it of [...list].sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))) {
    let lane = ends.findIndex((e) => e <= it.start + 1e-6);
    if (lane < 0) lane = ends.length;
    ends[lane] = it.end;
    out.set(it.id, lane);
  }
  return out;
}

export function layout(p: Project) {
  const rows: Row[] = [];
  let y = RULER + 4;
  const add = (type: RowType, track: number, h: number, label: string) => {
    rows.push({ type, track, y, h, label });
    y += h + 3;
  };
  const titleLane = lanes(p.titles);
  const titles = p.titles.length ? Math.max(...titleLane.values()) + 1 : 0;
  for (let i = titles - 1; i >= 0; i--) add('title', i, 24, i === 0 ? 'Titles' : '');
  if (p.captions?.length) add('caption', 0, 22, 'Captions');
  const overlayTracks = Math.max(0, ...(p.overlays ?? []).map((o) => o.track ?? 1));
  if (overlayTracks === 0) add('overlay', 1, 24, 'Overlay');
  else for (let i = overlayTracks; i >= 1; i--) add('overlay', i, 38, `Overlay ${i}`);
  add('main', 0, 84, 'Video');
  const audioTracks = p.audio.length ? Math.max(...p.audio.map((a) => a.track ?? 0)) + 1 : 1;
  for (let i = 0; i < audioTracks; i++) add('audio', i, 44, audioTracks > 1 ? `Audio ${i + 1}` : 'Audio');
  return { rows, height: y + 30, titleLane };
}

export type Layout = ReturnType<typeof layout>;

export function rowOf(l: Layout, kind: ops.Kind, item: any): Row | undefined {
  if (kind === 'clip') return l.rows.find((r) => r.type === 'main');
  if (kind === 'audio') return l.rows.find((r) => r.type === 'audio' && r.track === (item.track ?? 0));
  if (kind === 'overlay') return l.rows.find((r) => r.type === 'overlay' && r.track === (item.track ?? 1));
  if (kind === 'title') return l.rows.find((r) => r.type === 'title' && r.track === l.titleLane.get(item.id));
  if (kind === 'caption') return l.rows.find((r) => r.type === 'caption');
  return undefined;
}

export const DRAWN: ops.Kind[] = ['clip', 'overlay', 'audio', 'title', 'caption'];
