// Graphic shapes drawn above the video.
import type { Found } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { SHAPE_TYPES } from '../../../../shared/types.ts';
import type { Shape, ShapeType } from '../../../../shared/types.ts';
import { ColorField } from '../common/ColorField.tsx';
import { Field, Section, Select, Toggle } from '../common/fields.tsx';
import { degrees, percent } from '../common/Slider.tsx';
import { AnimSection } from './Anim.tsx';
import { Timing } from './Timing.tsx';
import { ItemSlider, PropSlider, editItems, endGesture, idsOf, shared } from './common.tsx';

const LABELS: Record<ShapeType, string> = {
  rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', star: 'Star', arrow: 'Arrow', line: 'Line', progress: 'Progress bar',
};

export function ShapeInspector({ items }: { items: Found[] }) {
  const height = useEditor((s) => s.project!.height);
  const ids = idsOf(items);
  const type = shared(items, (f) => (f.item as Shape).type);
  const fill = shared(items, (f) => (f.item as Shape).fill);
  const stroke = shared(items, (f) => (f.item as Shape).stroke ?? null);
  const rounded = items.some((f) => ['rect', 'progress'].includes((f.item as Shape).type));
  const color = (label: string, key: 'fill' | 'stroke', value: string, mixed: boolean) => (
    <ColorField label={label} value={value} mixed={mixed} alpha onChange={(v) => editItems<Shape>(label, ids, (s) => void (s[key] = v), `${key}:${ids.join()}`)} onEnd={endGesture} />
  );
  return (
    <>
      <Section title="Shape">
        <Field label="Kind">
          <Select<ShapeType>
            label="Kind of shape"
            value={type.mixed ? '' : type.value}
            onChange={(v) => editItems<Shape>('Change shape', ids, (s) => void (s.type = v))}
            options={SHAPE_TYPES.map((t) => ({ value: t, label: LABELS[t] }))}
          />
        </Field>
        <Toggle label="Filled" checked={!!fill.value} onChange={(on) => editItems<Shape>('Fill', ids, (s) => ((s.fill = on ? '#ff6a4d' : null), !on && !s.stroke && ((s.stroke = '#ff6a4d'), (s.strokeWidth ??= 0.008))))} />
        {fill.value && color('Fill', 'fill', fill.value, fill.mixed)}
        <Toggle label="Outline" checked={!!stroke.value} onChange={(on) => editItems<Shape>('Outline', ids, (s) => ((s.stroke = on ? '#ffffff' : null), on && (s.strokeWidth ||= 0.008)))} />
        {stroke.value && (
          <>
            {color('Outline', 'stroke', stroke.value, stroke.mixed)}
            <ItemSlider<Shape>
              items={items}
              label="Width"
              min={0.001}
              max={0.05}
              step={0.001}
              def={0.008}
              get={(s) => s.strokeWidth ?? 0}
              set={(s, v) => void (s.strokeWidth = v)}
              format={(v) => `${Math.round(v * height)} px`}
              parse={(t) => (Number.isFinite(parseFloat(t)) ? parseFloat(t) / height : null)}
            />
          </>
        )}
        {rounded && <ItemSlider<Shape> items={items} label="Corners" min={0} max={0.5} def={0} get={(s) => s.radius ?? 0} set={(s, v) => void (s.radius = v)} {...percent} />}
      </Section>
      <Section title="Position and size">
        <PropSlider items={items} prop="x" label="Position X" min={-0.1} max={1.1} typedMin={-1} typedMax={2} step={0.002} def={0.5} origin={0.5} {...percent} />
        <PropSlider items={items} prop="y" label="Position Y" min={-0.1} max={1.1} typedMin={-1} typedMax={2} step={0.002} def={0.5} origin={0.5} {...percent} />
        <ItemSlider<Shape> items={items} label="Width" min={0.005} max={1.2} step={0.002} typedMax={3} def={0.3} get={(s) => s.w} set={(s, v) => void (s.w = v)} {...percent} />
        <ItemSlider<Shape> items={items} label="Height" min={0.005} max={1.2} step={0.002} typedMax={3} def={0.2} get={(s) => s.h} set={(s, v) => void (s.h = v)} {...percent} />
        <PropSlider items={items} prop="rotation" label="Rotation" min={-180} max={180} typedMin={-3600} typedMax={3600} step={0.5} def={0} origin={0} {...degrees} />
        <PropSlider items={items} prop="opacity" label="Opacity" min={0} max={1} def={1} {...percent} />
      </Section>
      <Timing items={items} />
      <AnimSection items={items} />
    </>
  );
}
