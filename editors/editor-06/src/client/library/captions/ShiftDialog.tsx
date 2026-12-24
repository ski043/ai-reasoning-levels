import { useEffect, useState } from 'react';
import type { Title } from '@shared/types';
import { playhead } from '../../edit/actions';
import * as ops from '../../edit/ops';
import { begin, cancel, end, update, useEditor } from '../../state/store';
import { Button, Dialog, Field, Segmented, SliderField } from '../../ui';
import css from './ScriptDialog.module.css';

type Which = 'all' | 'selected' | 'later';

/** Moves captions when they are all early or late. The video shows it right away. */
export function ShiftDialog({ captions, onClose }: { captions: readonly Title[]; onClose(): void }) {
  const selected = useEditor((s) => s.selection.ids), [now] = useState(playhead);
  const chosen = captions.filter((c) => selected.includes(c.id)), later = captions.filter((c) => c.start >= now - 1e-6);
  const [which, setWhich] = useState<Which>(chosen.length > 1 ? 'selected' : 'all'), [by, setBy] = useState(0);
  const [start] = useState({ chosen: chosen.map((c) => c.id), later: later.map((c) => c.id) });
  const ids = which === 'all' ? undefined : which === 'selected' ? start.chosen : start.later;
  useEffect(() => { begin('Shift captions'); return cancel; }, []);
  useEffect(() => { update((p, ctx) => ops.shiftCaptions(p, ctx, by, ids)); }, [by, which]);
  return (
    <Dialog
      open size="s" title="Shift captions" description="Give them a little lead or let them come later." onOpenChange={(open) => { if (!open) onClose(); }}
      footer={<><Button size="l" onClick={onClose}>Cancel</Button><Button variant="primary" size="l" disabled={!by} onClick={() => { end(); onClose(); }}>Shift</Button></>}
    >
      <div className={css.side}>
        <Field label="Which ones">
          <Segmented wide value={which} onChange={setWhich} options={[{ value: 'all', label: 'All' }, { value: 'selected', label: 'Selected', disabled: !start.chosen.length }, { value: 'later', label: 'From playhead', disabled: !start.later.length }]} />
        </Field>
        <div className={css.rows}><SliderField label="Seconds" min={-3} max={3} typedMin={-3600} typedMax={3600} step={0.05} origin={0} signed unit="s" value={by} onChange={setBy} hint="Less than zero: earlier." /></div>
      </div>
    </Dialog>
  );
}
