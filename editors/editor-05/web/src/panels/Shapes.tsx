import { useEffect, useMemo, useState } from 'react';
import type { Shape, Title } from '../../../shared/model/types.ts';
import { SHAPES, shapePath, type ShapeInfo } from '../../../shared/text/shapes.ts';
import type { Design } from '../edit/designs.ts';
import { addDesign } from '../state/actions.ts';
import { SearchField } from '../ui/kit.tsx';
import { dragOut } from './drag.tsx';
import { EMOJI } from './emoji.ts';
import { Group } from './scene.tsx';
import { designIncoming } from './Text.tsx';

const shapeDesign = (s: ShapeInfo): Design => {
  const { kind, w, h, fill, stroke, radius, points } = s;
  const item: Partial<Shape> = { kind, w, h, fill, stroke, radius, points, anim: { in: { type: kind === 'progress' ? 'fade' : stroke && !fill ? 'wipeRight' : 'pop', duration: 0.4 } } };
  return { at: kind === 'progress' ? [0.5, 0.95] : [0.5, 0.5], parts: [{ list: 'shapes', item }] };
};
const emojiDesign = (text: string): Design => ({ at: [0.5, 0.5], length: 3, parts: [{ list: 'titles', item: { text, size: 0.28, anim: { in: { type: 'pop', duration: 0.45 }, out: { type: 'zoomIn', duration: 0.25 } } } satisfies Partial<Title> }] });

const drag = (label: string, design: Design) => (e: React.PointerEvent) => {
  if (e.button === 0) dragOut(e, { label, incoming: () => designIncoming(design, `Add ${label.toLowerCase()}`), onPicture: (x, y) => addDesign(design, { x, y }), click: () => addDesign(design) });
};

let face: Promise<unknown> | null = null;

export function ShapesPanel() {
  const [find, setFind] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // The same pictures as in the finished video, not the ones of this computer.
    face ??= new FontFace('K Emoji', 'url("/fonts/NotoColorEmoji.ttf")').load().then((f) => document.fonts.add(f)).catch(() => undefined);
    void face.then(() => setReady(true));
  }, []);
  const words = find.trim().toLowerCase();
  const shapes = useMemo(() => SHAPES.filter((s) => s.label.toLowerCase().includes(words)), [words]);
  const emoji = useMemo(() => EMOJI.map((g) => ({ ...g, list: g.list.filter(([e, names]) => !words || names.includes(words) || e === words || g.group.toLowerCase().includes(words)) })).filter((g) => g.list.length > 0), [words]);
  return (
    <>
      <div className="head"><h2>Shapes</h2></div>
      <div className="tools"><SearchField value={find} onChange={setFind} placeholder="Search shapes and emoji" /></div>
      <div className="scroll">
        {shapes.length > 0 && (
          <Group title="Shapes">
            <div className="tiles">
              {shapes.map((s) => {
                const k = Math.min(46 / s.w, 34 / s.h);
                const w = Math.max(4, s.w * k);
                const h = Math.max(4, s.h * k);
                const path = shapePath(s.kind, w, h, { radius: (s.radius ?? 0) * k, points: s.points });
                return (
                  <button key={s.kind} type="button" className="tile" aria-label={s.label} data-tip={s.label} onPointerDown={drag(s.label, shapeDesign(s))} onKeyDown={(e) => { if (e.key === 'Enter') addDesign(shapeDesign(s)); }}>
                    <svg viewBox="-32 -25 64 50" aria-hidden="true"><path d={path.d} fill={s.fill && !path.open ? s.fill : 'none'} stroke={s.stroke?.color ?? 'none'} strokeWidth={s.stroke ? Math.max(2, s.stroke.width * k) : 0} strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                );
              })}
            </div>
          </Group>
        )}
        {ready && emoji.map((g) => (
          <Group key={g.group} title={g.group}>
            <div className="tiles emoji">
              {g.list.map(([e, names]) => <button key={e} type="button" className="tile" aria-label={names} onPointerDown={drag(e, emojiDesign(e))} onKeyDown={(k) => { if (k.key === 'Enter') addDesign(emojiDesign(e)); }}>{e}</button>)}
            </div>
          </Group>
        ))}
        {shapes.length === 0 && emoji.length === 0 && <div className="empty">Nothing matches.</div>}
      </div>
    </>
  );
}
