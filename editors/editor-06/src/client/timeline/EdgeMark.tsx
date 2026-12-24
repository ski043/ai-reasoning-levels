import type { Project } from '@shared/types';
import { edgeTime, findItem, itemBefore, type Placed } from '../edit/ops';
import { useEditor } from '../state/store';
import { cx } from '../ui';
import { fileLeft } from './facts';
import type { Layout } from './layout';
import css from './Items.module.css';

/** The selected edge: a bracket on its side, or on both sides of a cut. Another colour where the file has nothing more to show. */
export function EdgeMark({ project: p, layout }: { project: Project; layout: Layout }) {
  const e = useEditor((s) => s.selection.edge), x = e && findItem(p, e.id), row = x && layout.rows.find((r) => r.key === x.track);
  if (!e || !x || !row) return null;
  const before = e.edge === 'end' ? x : e.edge === 'cut' ? itemBefore(p, e.id) : undefined, after = e.edge === 'end' ? undefined : x;
  const spent = (i: Placed, side: 'start' | 'end') => fileLeft(i.item, side) < 0.5 / p.fps && css.spent;
  return (
    <div className={css.edge} data-edge={e.edge} style={{ left: `calc(var(--pps) * ${edgeTime(p, e)}px)`, top: row.top, height: row.height }}>
      {before && <i className={cx(css.before, spent(before, 'end'))} />}
      {after && <i className={cx(css.after, spent(after, 'start'))} />}
    </div>
  );
}
