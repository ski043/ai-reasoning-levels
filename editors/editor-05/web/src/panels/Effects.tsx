import { useMemo, useState } from 'react';
import { Layers, ScanSearch, VenetianMask } from 'lucide-react';
import type { Clip } from '../../../shared/model/types.ts';
import { defaultParams, EFFECTS, type EffectDef } from '../../../shared/render/shaders/effects.ts';
import { entryOf } from '../edit/model.ts';
import { addAdjustment, applyEffect, newEffect } from '../state/actions.ts';
import { keysOf } from '../state/commands.ts';
import { useEditorShallow } from '../state/editor.ts';
import { markInClip } from '../state/following.ts';
import { startZoom } from '../state/zooming.ts';
import { openMenu } from '../ui/float.tsx';
import { Button, SearchField } from '../ui/kit.tsx';
import { dragOnto } from './drag.tsx';
import { Group, sceneClip, SceneCard, sceneProject, useNow } from './scene.tsx';

const GROUPS = ['Blur & focus', 'Light', 'Film & retro', 'Glitch', 'Distort', 'Stylize'] as const;
const MOVING = new Set(['lightLeak', 'strobe', 'flicker', 'grain', 'vhs', 'oldFilm', 'glitch', 'shake', 'pulse', 'kaleidoscope', 'wave', 'ripple', 'nightVision', 'crt']);
const scene = (e: EffectDef) => () => sceneProject({ clips: [sceneClip('@now', { effects: [{ id: 'fx', type: e.id, p: defaultParams(e.id) }] })] });

export function EffectsPanel() {
  const [find, setFind] = useState('');
  const now = useNow();
  const used = useEditorShallow((x) => (x.selection.size === 1 ? ((entryOf(x.doc, [...x.selection][0])?.item as Clip | undefined)?.effects ?? []).map((e) => e.type) : []));
  const list = useMemo(() => { const f = find.trim().toLowerCase(); return EFFECTS.filter((e) => !f || `${e.label} ${e.group}`.toLowerCase().includes(f)); }, [find]);
  const layer = (e: EffectDef) => addAdjustment({ effects: [newEffect(e.id)], name: e.label });
  return (
    <>
      <div className="head"><h2>Effects</h2><Button small data-tip="Changes everything below it" onClick={() => addAdjustment({ color: {} })}><Layers size={14} />Adjustment layer</Button></div>
      <div className="tools"><SearchField value={find} onChange={setFind} placeholder="Search effects" /></div>
      <div className="scroll">
        {!find && <Button small wide className="first" data-keys={keysOf('closer')} data-tip="The camera comes closer for a while, and goes back" onClick={startZoom}><ScanSearch size={14} />Zoom in on a part of the picture…</Button>}
        {!find && <Button small wide className="first" data-keys={keysOf('hide')} data-tip="Draw a box around it once. It stays hidden while it moves." onClick={() => markInClip('hide')}><VenetianMask size={14} />Hide a face or number plate…</Button>}
        {GROUPS.map((g) => {
          const mine = list.filter((e) => e.group === g);
          return mine.length > 0 && (
            <Group key={g} title={g}>
              <div className="cards wide">
                {mine.map((d) => (
                  <div key={d.id} onContextMenu={(e) => { e.preventDefault(); openMenu(e, [{ label: 'Add to the clip', run: () => applyEffect(d.id) }, { label: 'Add as a layer over everything', run: () => layer(d) }]); }}>
                    <SceneCard name={`fx:${d.id}:${now}`} label={d.label} on={used.includes(d.id)} make={scene(d)} at={1.05} seconds={MOVING.has(d.id) ? 3 : 0} onUse={() => applyEffect(d.id)}
                      onDrag={(e) => dragOnto(e, { label: d.label, fits: (x) => ['clips', 'overlays', 'adjustments'].includes(x.list), drop: (x) => applyEffect(d.id, [x]), click: () => applyEffect(d.id) })} />
                  </div>
                ))}
              </div>
            </Group>
          );
        })}
        {list.length === 0 && <div className="empty">No effect matches.</div>}
      </div>
    </>
  );
}
