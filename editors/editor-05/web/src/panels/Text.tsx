import { useMemo, useState } from 'react';
import { Crosshair, Heading1, Heading2, MessageSquareText, Type } from 'lucide-react';
import type { Shape, Title } from '../../../shared/model/types.ts';
import { layDesign, plainTitle, putDesign, type Design } from '../edit/designs.ts';
import { addCue, addDesign, addTitle } from '../state/actions.ts';
import { keysOf } from '../state/commands.ts';
import { store } from '../state/editor.ts';
import { startMarking } from '../state/following.ts';
import { sameNames, type Incoming } from '../timeline/gestures.ts';
import { Button, SearchField } from '../ui/kit.tsx';
import { DESIGNS, type DesignCard } from './designs.ts';
import { dragOut } from './drag.tsx';
import { YourDesigns } from './saved.tsx';
import { Group, sceneClip, SceneCard, sceneProject } from './scene.tsx';

const GROUPS = ['Titles', 'Lower thirds', 'Call to action', 'Reactions', 'Openers & endings'] as const;

/** Drags a design to the timeline. */
export const designIncoming = (design: Design, label: string): Incoming => ({
  label, length: design.length ?? 4, allowed: (row) => row === 'main' || row === 'new-v' || row.startsWith('v'),
  put: sameNames((p, { row, time }) => putDesign(p, design, time, row.startsWith('v') ? Number(row.slice(1)) : undefined)),
});

const scene = (d: DesignCard) => () => {
  const p = sceneProject({ clips: [sceneClip('@a', { out: d.length ?? 4, color: { exposure: -0.28, saturation: -0.35 } })] });
  const items = layDesign(p, d, 0);
  return { ...p, titles: items.filter((i) => i.list === 'titles').map((i) => i.item as Title), shapes: items.filter((i) => i.list === 'shapes').map((i, n) => ({ ...(i.item as Shape), lane: n + 1 })) };
};

const type = (id: string) => store.set({ typing: id });

export function TextPanel() {
  const [find, setFind] = useState('');
  const shown = useMemo(() => { const f = find.trim().toLowerCase(); return DESIGNS.filter((d) => !f || `${d.label} ${d.group}`.toLowerCase().includes(f)); }, [find]);
  const plain = (label: string, icon: React.ReactNode, style: Partial<Title>) => (
    <button type="button" className="quick" onPointerDown={(e) => { if (e.button === 0) dragOut(e, { label, incoming: () => designIncoming(plainTitle(style), 'Add title'), onPicture: (x, y) => type(addTitle(style, { x, y })), click: () => type(addTitle(style)) }); }}
      onKeyDown={(e) => { if (e.key === 'Enter') type(addTitle(style)); }}>{icon}{label}</button>
  );
  return (
    <>
      <div className="head"><h2>Text</h2></div>
      <div className="tools">
        <div className="quicks">
          {plain('Title', <Heading1 size={16} />, {})}
          {plain('Subtitle', <Heading2 size={16} />, { text: 'Your subtitle', size: 0.065, weight: 600, y: 0.62 })}
          {plain('Text', <Type size={16} />, { text: 'Write here', size: 0.045, weight: 500, align: 'left', boxWidth: 0.5 })}
          <button type="button" className="quick" onClick={() => addCue()} data-keys={keysOf('caption')} data-tip="Caption at the playhead"><MessageSquareText size={16} />Caption</button>
        </div>
        <SearchField value={find} onChange={setFind} placeholder="Search designs" />
      </div>
      <div className="scroll">
        {!find && <Button small wide className="first" data-tip="Draw a box around a person or a car. The title goes along with it." onClick={() => startMarking({ kind: 'title', item: null })}><Crosshair size={14} />Title that goes with something…</Button>}
        <YourDesigns find={find} />
        {GROUPS.map((g) => {
          const list = shown.filter((d) => d.group === g);
          return list.length > 0 && (
            <Group key={g} title={g}>
              <div className="cards wide">
                {list.map((d) => <SceneCard key={d.id} name={`text:${d.id}`} label={d.label} make={scene(d)} at={d.show} seconds={d.seconds} onUse={() => addDesign(d)}
                  onDrag={(e) => dragOut(e, { label: d.label, incoming: () => designIncoming(d, `Add ${d.label.toLowerCase()}`), click: () => addDesign(d), onPicture: (x, y) => addDesign(d, { x, y }) })} />)}
              </div>
            </Group>
          );
        })}
        {shown.length === 0 && <div className="empty">No design matches.</div>}
      </div>
    </>
  );
}
