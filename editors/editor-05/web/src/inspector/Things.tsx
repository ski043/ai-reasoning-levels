import { useLayoutEffect, useRef, useState } from 'react';
import { CopyCheck, Trash2 } from 'lucide-react';
import type { CaptionStyle, Clip, Cue, Shape } from '../../../shared/model/types.ts';
import { TRANSITIONS, transitionDef } from '../../../shared/render/shaders/transitions.ts';
import { exactFps } from '../../../shared/timeline/time.ts';
import { SHAPES } from '../../../shared/text/shapes.ts';
import { entryOf, frame, onGrid, patchItem, type Entry } from '../edit/model.ts';
import { retext, withCues } from '../edit/captions.ts';
import * as ops from '../edit/ops.ts';
import { applyTransition, CAPTION_STYLE, transitionEverywhere } from '../state/actions.ts';
import { doc, edit, mediaOf, mode, store, useEditor } from '../state/editor.ts';
import { live } from '../state/live.ts';
import { sceneClip, ScenePicture, sceneProject } from '../panels/scene.tsx';
import { restAt } from '../panels/Transitions.tsx';
import { Button, ColorField, NumberField, Param, Row, Section, Segmented } from '../ui/kit.tsx';
import { Num, Select, Toggle, useFirst, usePatch } from './parts.tsx';
import { TextControls, type Styled } from './Words.tsx';

/** Shapes, transitions, captions and the length of things. */

export function ShapeStyle() {
  const s = useFirst<Shape>();
  const patch = usePatch<Shape>();
  const line = s.kind === 'line' || s.kind === 'underline' || s.kind === 'curvedArrow' || s.kind === 'circleHand' || s.kind === 'check' || s.kind === 'cross';
  return (
    <Section title="Shape" id="shape">
      <Select label="Kind" value={s.kind} options={SHAPES.map((x) => ({ id: x.kind, label: x.label }))} onChange={(kind) => patch('Change shape', 'kind', (x) => {
        const info = SHAPES.find((i) => i.kind === kind)!;
        return { ...x, kind, points: info.points ?? x.points, fill: x.fill ?? info.fill, stroke: x.stroke ?? info.stroke };
      })} />
      {!line && <Row label="Fill"><ColorField label="Colour of the shape" value={s.fill} onChange={(fill) => patch('Change colour', 'fill', (x) => ({ ...x, fill }))} onClear={() => patch('Change colour', 'fill', (x) => ({ ...x, fill: null, stroke: x.stroke ?? { color: '#ffffff', width: 0.01 } }))} /></Row>}
      {!line && s.fill && <Num prop="fillOpacity" keyed={false} label="Fill opacity" base={1} scale={100} unit="%" />}
      <Row label={line ? 'Colour' : 'Line'}><ColorField label="Colour of the line" value={s.stroke?.color} onChange={(color) => patch('Change line', 'stroke', (x) => ({ ...x, stroke: { width: x.stroke?.width ?? 0.01, color } }))} onClear={line ? undefined : () => patch('Remove line', 'stroke', (x) => ({ ...x, stroke: null, fill: x.fill ?? '#ffb224' }))} /></Row>
      {s.stroke && <Num prop="stroke:width" keyed={false} label="Line width" base={0.01} min={0.001} max={0.12} step={0.001} scale={100} digits={1} unit="%" />}
      <Num prop="w" keyed={false} label="Width" base={0.4} min={0.005} max={4} scale={100} digits={1} unit="%" />
      <Num prop="h" keyed={false} label="Height" base={0.25} min={0.002} max={2} scale={100} digits={1} unit="%" />
      {['rect', 'frame', 'bubble', 'progress'].includes(s.kind) && <Num prop="radius" keyed={false} label="Rounding" base={0} max={0.5} scale={200} unit="%" />}
      {['star', 'burst', 'polygon'].includes(s.kind) && <Num prop="points" keyed={false} label={s.kind === 'polygon' ? 'Sides' : 'Points'} base={5} min={3} max={40} step={1} />}
      <Toggle label="Shadow" value={!!s.shadow} onChange={(on) => patch('Change shadow', 'shadow', (x) => ({ ...x, shadow: on ? { size: 0.05, opacity: 0.5 } : undefined }))} />
      {s.shadow && <><Num prop="shadow:size" keyed={false} label="Shadow size" base={0.05} min={0.004} max={0.25} scale={100} digits={1} unit="%" /><Num prop="shadow:opacity" keyed={false} label="Strength" base={0.5} scale={100} unit="%" /></>}
    </Section>
  );
}

/** Start and length as numbers, for one item. */
export function Timing({ entry }: { entry: Entry }) {
  const media = 'mediaId' in entry.item ? mediaOf((entry.item as Clip).mediaId) : undefined;
  const free = entry.list !== 'clips';
  return (
    <Section title="Time" id="time" open={false}>
      <div className="line">
        <span className="stack"><small>Start</small><NumberField label="Start in seconds" value={entry.start} min={0} step={0.1} digits={2} unit="s" width={86} onChange={(v) => { if (free) edit('Move', (p) => ops.moveItems(p, new Set([entry.id]), onGrid(p, v) - entry.start, 0)); else if (!mode().magnet) edit('Move', (p) => ops.slideFree(p, new Set([entry.id]), onGrid(p, v) - entry.start)); }} /></span>
        <span className="stack"><small>Length</small><NumberField label="Length in seconds" value={entry.end - entry.start} min={1 / 30} step={0.1} digits={2} unit="s" width={86} onChange={(v) => edit('Change length', (p) => ops.setLength(p, entry.id, onGrid(p, v), mode(), mediaOf))} /></span>
        {media && media.type !== 'image' && <span className="stack"><small>From second</small><span className="mono value">{((entry.item as Clip).in ?? 0).toFixed(2)}</span></span>}
      </div>
      {entry.list === 'clips' && mode().magnet && <p className="hint">Clips of the main track follow each other. Turn off the magnet to place them freely.</p>}
    </Section>
  );
}

// ---- transitions --------------------------------------------------------------------------------------------------

export function TransitionBox({ id }: { id: string }) {
  const entry = useEditor((s) => entryOf(s.doc, id));
  const [over, setOver] = useState(false);
  const c = entry?.item as Clip | undefined;
  if (!entry || !c?.transition) return null;
  const { type, duration } = c.transition;
  const def = transitionDef(type);
  const before = ops.neighbour(doc(), id, 'before');
  const most = Math.max(0.1, Math.min(6, entry.end - entry.start, before ? before.end - before.start : 6));
  const fps = exactFps(doc().fps);
  return (
    <>
      <div className="transitionpic" onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
        <ScenePicture name={`t:${type}`} playing={over} at={restAt(type)} seconds={3} make={() => sceneProject({ clips: [sceneClip('@a', { out: 1.5 }), sceneClip('@b', { start: 1.5, out: 1.5, transition: { type, duration: 1.1 } })] })} />
      </div>
      <Section title="Transition" id="transition">
        <Select label="Kind" value={type} options={TRANSITIONS.map((t) => ({ id: t.id, label: t.label, group: t.group }))} onChange={(next) => applyTransition(next, [id])} />
        <Param label="Length" value={duration} base={def.duration ?? 0.8} min={2 / fps} max={most} step={1 / fps} digits={2} unit="s" onChange={(v) => live('Change transition', `transition:${id}`, (p) => patchItem(p, id, { transition: { type, duration: Math.round(v * fps) / fps } }))} />
        <p className="hint">Half of it lies before the cut and half after it. The clips use what was trimmed away; where nothing is left, the last picture stays.</p>
      </Section>
      <Section title="More" id="transitionmore">
        <Button small wide onClick={() => transitionEverywhere(type)}><CopyCheck size={14} />Use on every cut</Button>
        <Button small wide kind="danger" onClick={() => applyTransition(null, [id])}><Trash2 size={14} />Remove</Button>
      </Section>
    </>
  );
}

// ---- captions ----------------------------------------------------------------------------------------------------------

export function CueText({ entry }: { entry: Entry }) {
  const cue = entry.item as Cue;
  const put = (label: string, change: (c: Cue) => Cue) => edit(label, (p) => withCues(p, CAPTION_STYLE, (all) => all.map((c) => (c.id === cue.id ? change(c) : c))), { key: `cue:${cue.id}` });
  const field = useRef<HTMLTextAreaElement>(null);
  const asked = useEditor((s) => s.typing === cue.id);
  useLayoutEffect(() => {
    // The list of captions comes first, if it is open.
    if (!asked || !field.current || document.querySelector(`[data-cue="${CSS.escape(cue.id)}"] textarea`)) return;
    store.set({ typing: null });
    field.current.focus();
    field.current.select();
  }, [asked, cue.id]);
  return (
    <Section title="Caption" id="cue">
      <textarea ref={field} className="field" aria-label="Text of the caption" rows={Math.max(2, cue.text.split('\n').length)} value={cue.text} onChange={(e) => { const text = e.target.value; put('Type caption', (c) => retext(c, text)); }} />
      <div className="line">
        <span className="stack"><small>Start</small><NumberField label="Start in seconds" value={cue.start} min={0} max={cue.end - frame(doc())} step={0.1} digits={2} unit="s" width={86} onChange={(v) => put('Change time', (c) => ({ ...c, start: onGrid(doc(), v) }))} /></span>
        <span className="stack"><small>End</small><NumberField label="End in seconds" value={cue.end} min={cue.start + frame(doc())} step={0.1} digits={2} unit="s" width={86} onChange={(v) => put('Change time', (c) => ({ ...c, end: onGrid(doc(), v) }))} /></span>
      </div>
    </Section>
  );
}

export function CaptionLook() {
  const style = useEditor((s) => s.doc.captions?.style);
  if (!style) return null;
  const set = (label: string, key: string, change: (s: CaptionStyle) => CaptionStyle) => live(label, `caption:${key}`, (p) => {
    if (!p.captions) return p;
    const next = change(p.captions.style);
    for (const k of Object.keys(next) as (keyof CaptionStyle)[]) if (next[k] === undefined) delete next[k];
    return { ...p, captions: { ...p.captions, style: { ...next } } };
  });
  const mark = style.highlight?.mode ?? 'none';
  return (
    <>
      <p className="hint lead">These settings are the same for all captions.</p>
      <Section title="Spoken word" id="spoken">
        <Segmented label="Spoken word" value={mark} options={[{ id: 'none', label: 'Off' }, { id: 'color', label: 'Colour' }, { id: 'box', label: 'Box' }, { id: 'pop', label: 'Pop' }, { id: 'reveal', label: 'Reveal' }]} onChange={(next) => set('Change highlight', 'highlight', (s) => ({ ...s, highlight: next === 'none' ? undefined : { mode: next, color: s.highlight?.color ?? '#ffe14d' } }))} />
        {mark !== 'none' && mark !== 'reveal' && <Row label="Colour"><ColorField label="Colour of the spoken word" value={style.highlight?.color} onChange={(color) => set('Change highlight', 'highlight', (s) => ({ ...s, highlight: { mode: mark, color } }))} /></Row>}
      </Section>
      <Section title="Place" id="captionplace">
        <Param label="Sideways" value={style.x - 0.5} base={0} min={-0.5} max={0.5} step={0.005} scale={100} digits={1} unit="%" onChange={(v) => set('Move captions', 'x', (s) => ({ ...s, x: v + 0.5 }))} />
        <Param label="From above" value={style.y} base={0.86} origin={0} min={0} max={1} step={0.005} scale={100} digits={1} unit="%" onChange={(v) => set('Move captions', 'y', (s) => ({ ...s, y: v }))} />
      </Section>
      <TextControls s={style as Styled} set={(label, key, change) => set(label, key, (s) => change(s as Styled) as CaptionStyle)} />
    </>
  );
}
