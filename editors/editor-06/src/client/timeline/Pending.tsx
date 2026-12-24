import { useSyncExternalStore } from 'react';
import { pendingPlaces, subscribePending, type PendingPlace } from '../edit/pending';
import { useEditor } from '../state/store';
import { uploadProgress } from '../state/uploads';
import { ProgressBar } from '../ui';
import type { Layout } from './layout';
import css from './Timeline.module.css';

export { addPending } from '../edit/pending';

/** Files that were dropped here and are still on their way, and pictures that are being made. */
export function Pending({ layout }: { layout: Layout }) {
  return useSyncExternalStore(subscribePending, pendingPlaces).map((w) => <Place key={w.id} waiting={w} layout={layout} />);
}

function Place({ waiting: w, layout }: { waiting: PendingPlace; layout: Layout }) {
  const part = useEditor((s) => { const p = w.label ? null : uploadProgress(s.uploads); return p ? Math.round(p.part * 100) / 100 : null; });
  const row = layout.rows.find((r) => r.key === w.track) ?? layout.main;
  return (
    <div className={css.pending} style={{ left: `calc(var(--pps) * ${w.time}px)`, top: row.top, height: row.height }}>
      <span>{w.names.length === 1 ? w.names[0] : `${w.names.length} files`}</span>
      <ProgressBar value={part !== null && part < 1 ? part : null} label={w.label ?? 'Adding files'} />
    </div>
  );
}
