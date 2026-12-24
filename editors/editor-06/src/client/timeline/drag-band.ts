// Selecting with a box over empty space.
import { itemsBetween, withLinked } from '../edit/ops';
import { getProject, select, useEditor } from '../state/store';
import { currentLayout } from './layout';
import { showBand } from './marks';
import { runSession, type Point } from './session';

export function dragBand(down: PointerEvent, onClick: (p: Point) => void): void {
  let first: Point, before: string[] = [];
  runSession(down, {
    scroll: 'both', click: onClick,
    start(at) { first = at; before = at.shift || at.mod ? useEditor.getState().selection.ids : []; },
    move(at) {
      const from = Math.max(0, Math.min(first.t, at.t)), to = Math.max(0, first.t, at.t), top = Math.min(first.row, at.row), bottom = Math.max(first.row, at.row);
      showBand({ from, to, top, bottom });
      const rows = currentLayout()!.rows.filter((r) => r.top < bottom && r.top + r.height > top).map((r) => r.key);
      const p = getProject()!, { selection: { ids: now }, ui } = useEditor.getState(), inside = itemsBetween(p, from, to, rows);
      const ids = [...new Set([...before, ...(ui.linked ? withLinked(p, inside) : inside)])];
      if (ids.length !== now.length || ids.some((id, i) => id !== now[i])) select(ids, { linked: false });
    },
    cancel() { select(before, { linked: false }); },
  });
}
