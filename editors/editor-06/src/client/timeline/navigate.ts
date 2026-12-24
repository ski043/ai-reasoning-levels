// Bringing items into sight, and moving from one to the next with the keyboard. The arrow keys alone belong to the playhead.
import { findItem, trackRows, type Placed } from '../edit/ops';
import { getPrimaryItem, getProject, select, useEditor } from '../state/store';
import { heldTime } from './peek';
import { elementOf } from './elements';
import { currentLayout } from './layout';
import { isDragging } from './session';
import { view } from './view';

/** Brings an item into sight. The tracks stay where they are in time as long as some of it can be seen. */
function reveal(x: Placed): void {
  if (view.xOf(x.end) < 12 || view.xOf(x.start) > view.width - 12) view.reveal(x.start);
  const row = currentLayout()?.rows.find((r) => r.key === x.track);
  if (row) view.revealRow(row.top, row.height);
}

/** Something new may lie on a track, or at a time, that is out of sight. Then it would look as if nothing had happened. */
export const watchNew = (): (() => void) => useEditor.subscribe((s, before) => {
  const { primary } = s.selection;
  if (!s.project || s.project.id !== before.project?.id || s.gesture || s.historyIndex === before.historyIndex) return;
  if (!primary || findItem(before.project, primary)) return;
  // Once the tracks have been drawn again.
  requestAnimationFrame(() => { const p = getProject(), x = p && findItem(p, primary); if (x && !isDragging()) reveal(x); });
});

/** Selects an item, brings it into sight and gives it the focus. */
function goTo(x: Placed): void {
  select([x.id]);
  view.reveal(x.start);
  reveal(x);
  // Its element may only now be made.
  requestAnimationFrame(() => elementOf(x.id)?.focus({ preventScroll: true }));
}

const overlap = (a: Placed, b: Placed) => Math.min(a.end, b.end) - Math.max(a.start, b.start);
const nearest = (list: Placed[], t: number) => list.reduce<Placed | undefined>((a, b) => (a && Math.abs(a.start - t) <= Math.abs(b.start - t) ? a : b), undefined);

/** The next item in a direction: on the same track, or the one that overlaps most on the next track that has any. */
export function step(way: 'left' | 'right' | 'up' | 'down'): void {
  const p = getProject();
  if (!p) return;
  const rows = trackRows(p).filter((r) => r.items.length && !r.meta.locked), from = getPrimaryItem();
  if (!rows.length) return;
  if (!from) { const main = rows.find((r) => r.lane === 'main') ?? rows[0]; goTo(nearest(main.items, heldTime())!); return; }
  const at = rows.findIndex((r) => r.key === from.track);
  if (way === 'left' || way === 'right') {
    const list = rows[at]?.items ?? [], i = list.findIndex((x) => x.id === from.id), next = list[i + (way === 'left' ? -1 : 1)];
    if (next) goTo(next);
    return;
  }
  const row = rows[at + (way === 'up' ? -1 : 1)];
  if (row) goTo([...row.items].sort((a, b) => overlap(b, from) - overlap(a, from))[0]);
}
