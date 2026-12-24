import { useMemo } from 'react';
import type { Project } from '@shared/types';
import { trackRows, type Placed } from '../edit/ops';
import { useEditor } from '../state/store';
import { cutsOf } from './cuts';
import { detailFor, isLong, ItemView } from './ItemView';
import type { Layout } from './layout';
import { useSpan, view } from './view';

/** How many seconds of clips lie under a transition, at their start and at their end. */
function joins(p: Project): { in: Map<string, number>; out: Map<string, number> } {
  const out = { in: new Map<string, number>(), out: new Map<string, number>() };
  if (!p.clips.some((c) => c.transition)) return out;
  for (const c of cutsOf(p)) {
    if (!c.transition) continue;
    out.in.set(c.id, c.end - c.at);
    if (c.from) out.out.set(c.from.id, c.at - c.start);
  }
  return out;
}

/** The items near the window. All are children of one element, so an item keeps its element when it changes tracks. */
export function Items({ project: p, layout }: { project: Project; layout: Layout }) {
  const span = useSpan(), { ids, primary } = useEditor((s) => s.selection);
  const joined = useMemo(() => joins(p), [p]), chosen = useMemo(() => new Set(ids), [ids]);
  const solo = useMemo(() => Object.values(p.tracks ?? {}).some((t) => t.solo), [p.tracks]);
  const shown: { x: Placed; row: Layout['rows'][number] }[] = [];
  for (const { key, items } of trackRows(p)) {
    const row = layout.rows.find((r) => r.key === key)!;
    for (const x of items) {
      if (x.start > span.to) break;
      if (x.end >= span.from || x.id === primary) shown.push({ x, row });
    }
  }
  const pps = view.pps;
  // One item can be reached with Tab: the main selected one, or the first in sight.
  const stop = primary ?? shown[0]?.x.id ?? null;
  return shown.map(({ x, row }) => {
    const px = (x.end - x.start) * pps, silent = !!row.meta.muted || (solo && !row.meta.solo);
    return (
      <ItemView
        key={x.id}
        item={x.item} kind={x.kind} track={x.track} start={x.start} end={x.end} top={row.top} height={row.height}
        detail={detailFor(px)} long={isLong(px)}
        selected={chosen.has(x.id)} primary={x.id === primary} tabStop={x.id === stop}
        off={row.lane === 'a' ? silent : !!row.meta.hidden} locked={!!row.meta.locked}
        joinIn={joined.in.get(x.id) ?? null} joinOut={joined.out.get(x.id) ?? null}
        from={Math.max(x.start, span.from)} to={Math.min(x.end, span.to)}
      />
    );
  });
}
