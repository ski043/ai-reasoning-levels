// Shapes, and areas that hide what is below them.
import { useMemo } from 'react';
import { SHAPES } from '@shared/render';
import type { AnyItem, Clip, Overlay, Shape } from '@shared/types';
import { setProps, type ItemPatch } from '../../edit/ops';
import { commit, useEditor } from '../../state/store';
import { ColorField, Row, Switch } from '../../ui';
import { useProjectColors } from '../model/colors';
import { inside, orNull, useLens, useScope, useShared, type Lens } from '../model/shared';
import { LiveTiles, type Choice } from '../parts/LiveTiles';
import { Part } from '../parts/Part';
import { AnimatedRow, Note, NumberRow, SegmentRow } from '../parts/rows';
import { tileProject } from '../stills/draw';
import { useCalmProject } from '../stills/hooks';

const PLAIN: Shape = SHAPES[0].shape, infoOf = (type: string) => SHAPES.find((s) => s.id === type) ?? SHAPES[0];
const shapeOf = (item: AnyItem): Shape => (item as Overlay).shape ?? PLAIN;

/** Another form of about the same size and in the same colours. */
function withType(old: Shape, type: string): Shape {
  const { shape: base } = infoOf(type), main = old.fill ?? old.stroke ?? '#ffffff', { fill: _f, stroke: _s, strokeWidth: _w, ...rest } = base;
  const next: Shape = { ...rest, w: old.w, h: Math.round(((old.w * base.h) / base.w) * 1e4) / 1e4 };
  if (base.fill) {
    next.fill = main;
    if (old.fill && old.stroke && old.strokeWidth) { next.stroke = old.stroke; next.strokeWidth = old.strokeWidth; }
  } else { next.stroke = main; next.strokeWidth = base.strokeWidth; }
  return next;
}

/** A colour that can be missing. Never both of them, so there is always something to see: the other one takes over. */
const paint = (key: 'fill' | 'stroke'): Lens<string | null> => ({
  initial: null,
  get: (it) => shapeOf(it)[key] ?? null,
  set: (it, v): ItemPatch => {
    const { [key]: old, ...others } = shapeOf(it), rest: Shape = others, other = key === 'fill' ? 'stroke' : 'fill';
    const next: Shape = v !== null ? { ...rest, [key]: v } : rest[other] || rest.type === 'progress' ? rest : { ...rest, [other]: old };
    return { shape: next.stroke && !next.strokeWidth ? { ...next, strokeWidth: 0.012 } : next };
  },
});
const FILL = paint('fill'), STROKE = paint('stroke');
const measure = (key: 'strokeWidth' | 'radius'): Lens<number> => ({ initial: 0, get: (it) => shapeOf(it)[key] ?? 0, set: (it, v) => ({ shape: { ...shapeOf(it), [key]: v } }) });
const STROKE_WIDTH = measure('strokeWidth'), RADIUS = measure('radius');
const SIZE = ['w', 'h'] as const, SQUARE = { width: 400, height: 400 };

/** Lines have one colour; closed forms have one inside and one around. */
const isLine = (item: AnyItem) => !infoOf(shapeOf(item).type).shape.fill;
const hasCorners = (item: AnyItem) => ['rect', 'bubble', 'progress'].includes(shapeOf(item).type);

export function ShapePart() {
  const { style } = useScope(), calm = useCalmProject(), type = orNull(useShared((it) => shapeOf(it).type)), line = useShared(isLine), corners = useShared(hasCorners);
  const height = useEditor((s) => s.project?.height ?? 1080), color = orNull(useShared((it) => shapeOf(it).fill ?? shapeOf(it).stroke ?? '#ffffff')) ?? '#ffffff';
  const choices = useMemo<Choice[]>(() => SHAPES.map((s) => {
    if (!calm) return { id: s.id, name: s.name, category: s.category, scene: null };
    const k = Math.min(0.66 / s.shape.h, 0.66 / s.shape.w), next = withType({ ...PLAIN, w: s.shape.w * k, fill: color }, s.id);
    const item = { id: 'tile', kind: 'shape', track: 1, start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0, shape: { ...next, ...(next.strokeWidth ? { strokeWidth: Math.max(0.05, next.strokeWidth * k) } : {}) } } as Overlay;
    return { id: s.id, name: s.name, category: s.category, scene: { project: tileProject(calm, item, null, 1, SQUARE), frame: 18 } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [color, !calm]);
  const size = { min: 0.01, max: 2, typedMin: 0, typedMax: 8, step: 1 / height, scale: height, precision: 0, unit: 'px', curve: 'log' as const };
  return (
    <Part id="shape" title="Shape" props={SIZE}>
      <LiveTiles id="shape" label="Shapes" many="shapes" aspect={1} few={8} choices={choices} value={type} onPick={(id) => { commit(`Shape: ${infoOf(id).name}`, (p) => setProps(p, style, (it) => ({ shape: withType(shapeOf(it), id) }))); }} />
      <AnimatedRow prop="w" label="Width" {...size} defaultValue={0.5} />
      <AnimatedRow prop="h" label="Height" {...size} defaultValue={0.3} />
      {line === true ? <PaintRow lens={STROKE} label="Colour" fixed /> : line === false && <><PaintRow lens={FILL} label="Fill" /><PaintRow lens={STROKE} label="Outline" /></>}
      <StrokeWidth />
      {corners === true && <NumberRow lens={RADIUS} label="Corners" what="round corners" min={0} max={0.5} step={0.01} scale={200} unit="%" />}
    </Part>
  );
}

function StrokeWidth() {
  const height = useEditor((s) => s.project?.height ?? 1080), stroked = useShared((it) => !!shapeOf(it).stroke && shapeOf(it).type !== 'progress');
  return stroked === false ? null : <NumberRow lens={STROKE_WIDTH} label="Line width" min={0} max={0.1} typedMax={1} step={1 / height} scale={height} precision={0} unit="px" />;
}

function PaintRow({ lens, label, fixed }: { lens: Lens<string | null>; label: string; fixed?: boolean }) {
  const { value, put, changed: _c, reset: _r, onChange, ...g } = useLens(lens, `${label.toLowerCase()} colour`), swatches = useProjectColors(), shared = useShared(lens.get), on = shared !== null;
  return (
    <Row label={label}>
      {!fixed && <Switch label={`${label} on`} checked={on} onChange={(next) => put(next ? (lens === FILL ? '#ffffff' : '#111111') : null)} />}
      {on && <ColorField label={`${label} colour`} value={value} swatches={swatches} onChange={onChange} {...g} />}
    </Row>
  );
}

// ---------------------------------------------------------------- hidden areas

type Area = NonNullable<Overlay['blur']>;
const AREA: Area = { style: 'blur', amount: 0.6, shape: 'rect', w: 0.25, h: 0.25 };
const AREA_STYLE = inside('blur', AREA, 'style'), AREA_SHAPE = inside('blur', AREA, 'shape'), AREA_LENSES = [AREA_STYLE, AREA_SHAPE], AREA_PROPS = ['blur', 'w', 'h'] as const;

export function AreaPart() {
  const width = useEditor((s) => s.project?.width ?? 1920), height = useEditor((s) => s.project?.height ?? 1080), moving = useShared((it) => !!(it as Clip).keyframes?.x);
  const size = { min: 0.01, max: 1, typedMin: 0, typedMax: 4, precision: 0, unit: 'px' };
  return (
    <Part id="area" title="Hidden area" lenses={AREA_LENSES} props={AREA_PROPS}>
      <SegmentRow lens={AREA_STYLE} label="Hide by" what="hidden area" options={[{ value: 'blur', label: 'Blur' }, { value: 'pixelate', label: 'Pixels' }]} />
      <AnimatedRow prop="blur" label="Strength" min={0} max={1} step={0.01} scale={100} unit="%" defaultValue={0.6} />
      <SegmentRow lens={AREA_SHAPE} label="Form" what="hidden area" options={[{ value: 'rect', label: 'Rectangle' }, { value: 'ellipse', label: 'Circle' }]} />
      <AnimatedRow prop="w" label="Width" {...size} scale={width} step={1 / width} defaultValue={0.25} />
      <AnimatedRow prop="h" label="Height" {...size} scale={height} step={1 / height} defaultValue={0.25} />
      {moving !== true && <Note>To follow a face or a number plate: put the area over it, set a keyframe for the position, go on a little, and move the area again.</Note>}
      {moving === true && <Note>The area moves. Go on a little and move it again to follow.</Note>}
    </Part>
  );
}
