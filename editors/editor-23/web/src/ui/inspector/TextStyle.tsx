// The look of lettering, shared by titles and captions.
import { AlignCenter, AlignLeft, AlignRight, CaseUpper } from 'lucide-react';
import type { TextStyle } from '../../../../shared/types.ts';
import { ColorField } from '../common/ColorField.tsx';
import { Section, Segmented, Toggle } from '../common/fields.tsx';
import { Slider, percent } from '../common/Slider.tsx';
import { FontPicker } from './FontPicker.tsx';
import { endGesture, shared } from './common.tsx';

export type Styled = TextStyle & { color?: string; size?: number };

export interface StyleProps {
  /** the styles of everything being edited (at least one) */
  values: Styled[];
  set(recipe: (s: Styled) => void, merge?: string): void;
  /** project height, to show sizes in pixels */
  height: number;
  defaultSize: number;
  align?: boolean;
  modified?: boolean;
  onReset?(): void;
}

export function TextLooks({ values, set, height, defaultSize, align, modified, onReset }: StyleProps) {
  const font = shared(values, (s) => s.font ?? '');
  const size = shared(values, (s) => s.size ?? defaultSize);
  const color = shared(values, (s) => s.color ?? '#ffffff');
  const alignment = shared(values, (s) => s.align ?? 'center');
  const upper = shared(values, (s) => !!s.uppercase);
  const spacing = shared(values, (s) => s.letterSpacing ?? 0);
  const leading = shared(values, (s) => s.lineHeight ?? 1.2);
  const stroke = shared(values, (s) => s.stroke ?? null);
  const shadow = shared(values, (s) => s.shadow ?? null);
  const box = shared(values, (s) => s.box ?? null);
  const slider = (
    label: string,
    value: { value: number; mixed: boolean },
    write: (s: Styled, v: number) => void,
    o: { min: number; max: number; step?: number; def: number; origin?: number; typedMin?: number; typedMax?: number; log?: boolean },
    format = percent,
  ) => (
    <Slider label={label} value={value.value} mixed={value.mixed} {...o} {...format} onChange={(v) => set((s) => write(s, v), label)} onEnd={endGesture} />
  );
  const px = {
    format: (v: number) => `${Math.round(v * height)} px`,
    parse: (t: string) => (Number.isFinite(parseFloat(t)) ? parseFloat(t) / height : null),
  };

  return (
    <>
      <Section title="Text style" modified={modified} onReset={onReset}>
        <FontPicker value={font.value || undefined} mixed={font.mixed} onChange={(key) => set((s) => void (s.font = key))} />
        {slider('Size', size, (s, v) => void (s.size = v), { min: 0.015, max: 0.3, step: 0.001, def: defaultSize, typedMax: 0.8, log: true }, px)}
        <ColorField label="Colour" value={color.value} mixed={color.mixed} alpha onChange={(v) => set((s) => void (s.color = v), 'color')} onEnd={endGesture} />
        <div className="btn-row">
          {align && (
            <Segmented
              label="Alignment"
              value={alignment.mixed ? null : alignment.value}
              onChange={(v) => set((s) => void (s.align = v))}
              options={[
                { value: 'left', label: <AlignLeft size={13} />, tip: 'Align left' },
                { value: 'center', label: <AlignCenter size={13} />, tip: 'Align centre' },
                { value: 'right', label: <AlignRight size={13} />, tip: 'Align right' },
              ]}
            />
          )}
          <button className={`btn icon${upper.value && !upper.mixed ? ' on' : ''}`} aria-label="Uppercase" aria-pressed={upper.value} data-tip="ALL CAPITALS" onClick={() => set((s) => void (s.uppercase = !upper.value))}>
            <CaseUpper size={15} />
          </button>
        </div>
        {slider('Spacing', spacing, (s, v) => void (s.letterSpacing = v), { min: -0.05, max: 0.4, step: 0.005, def: 0, origin: 0 })}
        {slider('Line height', leading, (s, v) => void (s.lineHeight = v), { min: 0.8, max: 2, step: 0.05, def: 1.2 }, { format: (v) => v.toFixed(2), parse: (t) => (Number.isFinite(parseFloat(t)) ? parseFloat(t) : null) })}
      </Section>

      <Section title="Outline" id="outline" closed={!stroke.value}>
        <Toggle label="Outline" checked={!!stroke.value} onChange={(on) => set((s) => void (s.stroke = on ? { color: '#000000', width: 0.09 } : null))} />
        {stroke.value && (
          <>
            {slider('Width', shared(values, (s) => s.stroke?.width ?? 0.09), (s, v) => void (s.stroke && (s.stroke = { ...s.stroke, width: v })), { min: 0.01, max: 0.25, step: 0.005, def: 0.09 })}
            <ColorField label="Colour" value={stroke.value.color} mixed={stroke.mixed} onChange={(v) => set((s) => void (s.stroke && (s.stroke = { ...s.stroke, color: v })), 'stroke')} onEnd={endGesture} />
          </>
        )}
      </Section>

      <Section title="Shadow and glow" id="textshadow" closed={!shadow.value}>
        <Toggle label="Shadow" checked={!!shadow.value} onChange={(on) => set((s) => void (s.shadow = on ? { color: '#000000', blur: 0.18, x: 0, y: 0.06, opacity: 0.55 } : null))} />
        {shadow.value && (
          <>
            {slider('Softness', shared(values, (s) => s.shadow?.blur ?? 0.18), (s, v) => void (s.shadow && (s.shadow = { ...s.shadow, blur: v })), { min: 0, max: 0.8, def: 0.18 })}
            {slider('Offset X', shared(values, (s) => s.shadow?.x ?? 0), (s, v) => void (s.shadow && (s.shadow = { ...s.shadow, x: v })), { min: -0.25, max: 0.25, step: 0.005, def: 0, origin: 0 })}
            {slider('Offset Y', shared(values, (s) => s.shadow?.y ?? 0.06), (s, v) => void (s.shadow && (s.shadow = { ...s.shadow, y: v })), { min: -0.25, max: 0.25, step: 0.005, def: 0.06, origin: 0 })}
            {slider('Strength', shared(values, (s) => s.shadow?.opacity ?? 1), (s, v) => void (s.shadow && (s.shadow = { ...s.shadow, opacity: v })), { min: 0, max: 1, def: 0.55 })}
            <ColorField label="Colour" value={shadow.value.color} mixed={shadow.mixed} onChange={(v) => set((s) => void (s.shadow && (s.shadow = { ...s.shadow, color: v })), 'shadow')} onEnd={endGesture} />
          </>
        )}
      </Section>

      <Section title="Background plate" id="plate" closed={!box.value}>
        <Toggle label="Plate behind the text" checked={!!box.value} onChange={(on) => set((s) => void (s.box = on ? { color: '#000000', opacity: 0.7, padding: 0.28, radius: 0.18 } : null))} />
        {box.value && (
          <>
            <ColorField label="Colour" value={box.value.color} mixed={box.mixed} onChange={(v) => set((s) => void (s.box && (s.box = { ...s.box, color: v })), 'plate')} onEnd={endGesture} />
            {slider('Opacity', shared(values, (s) => s.box?.opacity ?? 0.7), (s, v) => void (s.box && (s.box = { ...s.box, opacity: v })), { min: 0, max: 1, def: 0.7 })}
            {slider('Padding', shared(values, (s) => s.box?.padding ?? 0.28), (s, v) => void (s.box && (s.box = { ...s.box, padding: v })), { min: 0, max: 0.8, def: 0.28 })}
            {slider('Corners', shared(values, (s) => s.box?.radius ?? 0.18), (s, v) => void (s.box && (s.box = { ...s.box, radius: v })), { min: 0, max: 1, def: 0.18 })}
          </>
        )}
      </Section>
    </>
  );
}
