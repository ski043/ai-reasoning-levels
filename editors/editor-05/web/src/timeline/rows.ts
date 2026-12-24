import type { Project } from '../../../shared/model/types.ts';
import { entries, isSound, isUpper, trackName, type Entry, type Row } from '../edit/model.ts';

/** Order and height of the tracks. */

export interface RowInfo { row: Row; height: number; name: string; entries: Entry[] }

const SIZES = {
  s: { main: 50, over: 34, plain: 24, audio: 32, captions: 22 },
  m: { main: 74, over: 48, plain: 28, audio: 46, captions: 24 },
  l: { main: 112, over: 72, plain: 32, audio: 74, captions: 26 },
};
export const GAP = 3;

export function rowsOf(p: Project, size: 's' | 'm' | 'l'): { upper: RowInfo[]; main: RowInfo; audio: RowInfo[] } {
  const heights = SIZES[size];
  const byRow = new Map<Row, Entry[]>();
  let top = 0;
  let bottom = 0;
  for (const e of entries(p)) {
    const list = byRow.get(e.row);
    if (list) list.push(e);
    else byRow.set(e.row, [e]);
    if (isUpper(e.row)) top = Math.max(top, e.lane);
    if (isSound(e.row)) bottom = Math.max(bottom, e.lane);
  }
  const upper: RowInfo[] = [];
  if (p.captions) upper.push({ row: 'captions', height: heights.captions, name: trackName('captions'), entries: byRow.get('captions') ?? [] });
  for (let i = top; i >= 1; i--) {
    const mine = byRow.get(`v${i}`) ?? [];
    upper.push({ row: `v${i}`, height: mine.some((e) => e.list === 'overlays') ? heights.over : heights.plain, name: trackName(`v${i}`), entries: mine });
  }
  const audio: RowInfo[] = [];
  for (let i = 1; i <= bottom; i++) audio.push({ row: `a${i}`, height: heights.audio, name: trackName(`a${i}`), entries: byRow.get(`a${i}`) ?? [] });
  return { upper, main: { row: 'main', height: heights.main, name: trackName('main'), entries: byRow.get('main') ?? [] }, audio };
}
export const heightOf = (rows: readonly RowInfo[]): number => rows.reduce((sum, r) => sum + r.height + GAP, 0);
