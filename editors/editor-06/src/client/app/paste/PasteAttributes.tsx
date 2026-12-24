import { useMemo, useRef, useState } from 'react';
import type { Clip } from '@shared/types';
import { attributesOf, canTake, findItems, itemName, pasteAttributes, type AttributeId } from '../../edit/ops';
import { pasteStyle } from '../../edit/actions';
import { getMedia, getProject, useEditor } from '../../state/store';
import { Button, Checkbox, Dialog, stored } from '../../ui';
import type { DialogPartProps } from '../dialog-state';
import { plural } from '../words';
import { colorOf, detailOf, labelOf } from './details';
import css from './PasteAttributes.module.css';

/** What people do not want to carry over. Remembered like this, new kinds are ticked at first. */
const unticked = stored<AttributeId[]>('paste.without', []);

/** Asks which settings of the copied item the selected ones get. */
export function PasteAttributes({ open, onClose }: DialogPartProps) {
  const [{ from, ids, project }] = useState(() => { const s = useEditor.getState(); return { from: s.copiedStyle, ids: s.selection.ids, project: getProject() }; });
  const without = unticked.use(), main = useRef<HTMLButtonElement>(null);
  const kinds = useMemo(() => {
    if (!from || !project) return [];
    const chosen = findItems(project, ids);
    // Only what means something on the chosen items. What would change nothing, because they have the same already, cannot be ticked.
    return attributesOf(from.item, from.kind).filter((id) => chosen.some((x) => canTake(id, from, x.item, x.kind)))
      .map((id) => ({ id, label: labelOf(id, from.item), text: detailOf(id, from.item, project.height), color: colorOf(id, from.item), counts: pasteAttributes(project, from, ids, [id]) !== project }));
  }, [from, project, ids]);
  if (!from) return null;
  const { speed = 1, speedCurve } = from.item as Partial<Clip>;
  const wanted = kinds.filter((k) => k.counts && !without.includes(k.id)).map((k) => k.id);
  const tick = (id: AttributeId, on: boolean) => unticked.set((list) => (on ? list.filter((x) => x !== id) : [...list, id]));
  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
      title="Paste attributes"
      description={`From “${itemName(from.item, getMedia)}” to ${ids.length === 1 ? 'the selected item' : plural(ids.length, 'selected item')}.${speed !== 1 || speedCurve ? ' Speed is not carried over, because it would change the length.' : ''}`}
      size="s"
      initialFocus={main}
      footer={<><Button size="l" onClick={onClose}>Cancel</Button><Button ref={main} size="l" variant="primary" disabled={!wanted.length} onClick={() => { pasteStyle(wanted); onClose(); }}>Paste</Button></>}
    >
      {!kinds.length && <p className={css.none}>The copied item has nothing that fits here. Copy one of the same kind.</p>}
      <ul className={css.kinds}>
        {kinds.map((k) => (
          <li key={k.id}>
            <Checkbox checked={k.counts && !without.includes(k.id)} disabled={!k.counts} onChange={(on) => tick(k.id, on)}>{k.label}</Checkbox>
            <span className={css.what}>
              {k.counts && k.color && <span className={css.color} style={{ background: k.color }} role="img" aria-label={`Colour ${k.color}`} />}
              {k.counts ? k.text : 'No difference'}
            </span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
