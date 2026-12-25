// When an item starts and how long it lasts.
import { itemEnd, moveItem, trimItem } from '../../state/ops.ts';
import type { Found } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { Section } from '../common/fields.tsx';
import { TimeField } from './common.tsx';

export function Timing({ items }: { items: Found[] }) {
  const magnetic = useEditor((s) => s.magnetic);
  if (items.length !== 1) return null;
  const f = items[0];
  const id = f.item.id;
  const start = f.item.start;
  const length = itemEnd(f) - start;
  const fixed = f.kind === 'clip' && magnetic;
  const setStart = (t: number) =>
    useEditor.getState().apply('Move', (d) => {
      moveItem(d, id, t, { magnetic });
    });
  const setLength = (v: number) => {
    if (v <= 0) return;
    useEditor.getState().apply('Change length', (d) => trimItem(d, useEditor.getState().media, id, 'end', start + v, { magnetic }));
  };
  return (
    <Section title="Timing" id="timing">
      <div className="time-grid">
        <TimeField label="Starts" value={start} onCommit={setStart} disabled={fixed} />
        <TimeField label="Lasts" value={length} onCommit={setLength} />
        <TimeField label="Ends" value={start + length} onCommit={(t) => setLength(t - start)} />
      </div>
      {fixed && <p className="hint">The main track is magnetic: drag clips on the timeline to reorder them.</p>}
      {f.kind !== 'clip' && (
        <button className="btn wide-button" onClick={() => setStart(useEditor.getState().playhead)}>
          Move to the playhead
        </button>
      )}
    </Section>
  );
}
