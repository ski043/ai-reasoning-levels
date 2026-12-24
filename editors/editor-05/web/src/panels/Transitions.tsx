import { useMemo, useState } from 'react';
import { CopyCheck, X } from 'lucide-react';
import type { Clip } from '../../../shared/model/types.ts';
import { TRANSITIONS, transitionDef, type TransitionDef } from '../../../shared/render/shaders/transitions.ts';
import { entryOf } from '../edit/model.ts';
import { neighbour } from '../edit/ops.ts';
import { applyTransition, transitionEverywhere } from '../state/actions.ts';
import { doc, useEditorShallow } from '../state/editor.ts';
import { timeAt } from '../timeline/view.ts';
import { Button, SearchField } from '../ui/kit.tsx';
import { dragOnto } from './drag.tsx';
import { Group, sceneClip, SceneCard, sceneProject } from './scene.tsx';

const GROUPS = ['Basic', 'Wipe', 'Move', 'Camera', 'Creative'] as const;
/** In the middle of a fade through a colour there is nothing to see. */
export const restAt = (type: string): number => (['black', 'white'].includes(type) ? 1.22 : 1.52);
const scene = (t: TransitionDef) => () => sceneProject({ clips: [sceneClip('@a', { out: 1.5 }), sceneClip('@b', { start: 1.5, out: 1.5, transition: { type: t.id, duration: 1.1 } })] });

export function TransitionsPanel() {
  const [find, setFind] = useState('');
  const s = useEditorShallow((x) => {
    const id = x.cut ?? (x.selection.size === 1 ? [...x.selection][0] : null);
    const e = id ? entryOf(x.doc, id) : undefined;
    return { type: (e?.item as Clip | undefined)?.transition?.type, cuts: x.doc.clips.length > 1, chosen: !!x.cut };
  });
  const list = useMemo(() => { const f = find.trim().toLowerCase(); return TRANSITIONS.filter((t) => !f || `${t.label} ${t.group}`.toLowerCase().includes(f)); }, [find]);
  return (
    <>
      <div className="head"><h2>Transitions</h2>
        {s.type && <Button small kind="plain" onClick={() => applyTransition(null)}><X size={13} />Remove</Button>}
      </div>
      <div className="tools">
        <SearchField value={find} onChange={setFind} placeholder="Search transitions" />
        {s.type ? <Button small onClick={() => transitionEverywhere(s.type!)}><CopyCheck size={14} />Use “{transitionDef(s.type).label}” on every cut</Button>
          : <p className="note">{s.cuts ? 'Click one to put it on the cut nearest to the playhead, or drag it onto a clip.' : 'Transitions connect two clips. Put at least two next to each other.'}</p>}
      </div>
      <div className="scroll">
        {GROUPS.map((g) => {
          const mine = list.filter((t) => t.group === g);
          return mine.length > 0 && (
            <Group key={g} title={g}>
              <div className="cards wide">
                {mine.map((t) => (
                  <SceneCard key={t.id} name={`t:${t.id}`} label={t.label} on={s.type === t.id} make={scene(t)} at={restAt(t.id)} seconds={3} plus={false} onUse={() => applyTransition(t.id)}
                    onDrag={(e) => dragOnto(e, {
                      label: t.label, fits: (x) => x.list === 'clips' || x.list === 'overlays', click: () => applyTransition(t.id),
                      drop: (x, pointer) => {
                        // Onto the cut that is nearer to the pointer.
                        const after = timeAt(pointer) > (x.start + x.end) / 2 ? neighbour(doc(), x.id, 'after') : undefined;
                        applyTransition(t.id, [after?.id ?? (neighbour(doc(), x.id, 'before') ? x.id : neighbour(doc(), x.id, 'after')?.id ?? x.id)]);
                      },
                    })} />
                ))}
              </div>
            </Group>
          );
        })}
        {list.length === 0 && <div className="empty">No transition matches.</div>}
      </div>
    </>
  );
}
