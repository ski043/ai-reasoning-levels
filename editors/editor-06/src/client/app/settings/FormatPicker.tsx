import { RadioGroup } from 'radix-ui';
import { useState } from 'react';
import { FORMATS, FRAME_RATES } from '../../edit/ops';
import { cx, Field, NumberField, Select, type SelectOption } from '../../ui';
import { fpsText } from '../words';
import css from './FormatPicker.module.css';

export interface Size { width: number; height: number }
const CUSTOM = 'custom';
const idOf = (s: Size) => FORMATS.find((f) => f.width === s.width && f.height === s.height)?.id;

/** Known formats as shapes, and any other size as two numbers. */
export function FormatPicker({ value, onChange }: { value: Size; onChange(size: Size): void }) {
  const [own, setOwn] = useState(!idOf(value));
  const chosen = own ? CUSTOM : idOf(value) ?? CUSTOM;
  const choose = (id: string) => {
    const f = FORMATS.find((x) => x.id === id);
    setOwn(!f);
    if (f) onChange({ width: f.width, height: f.height });
  };
  return (
    <div className={css.picker}>
      <RadioGroup.Root className={css.grid} value={chosen} onValueChange={choose} aria-label="Size">
        {FORMATS.map((f) => <Option key={f.id} id={f.id} label={f.label} hint={`${f.width} × ${f.height}`} size={f} />)}
        <Option id={CUSTOM} label="Another size" hint={own ? `${value.width} × ${value.height}` : 'Any width and height'} size={own ? value : { width: 5, height: 4 }} dashed />
      </RadioGroup.Root>
      {own && (
        <div className={css.custom}>
          <NumberField label="Width" prefix="W" unit="px" width={104} min={16} max={7680} step={2} value={value.width} onChange={(width) => onChange({ ...value, width })} />
          <NumberField label="Height" prefix="H" unit="px" width={104} min={16} max={7680} step={2} value={value.height} onChange={(height) => onChange({ ...value, height })} />
          <span className={css.note}>Even numbers from 16 to 7680.</span>
        </div>
      )}
    </div>
  );
}

function Option({ id, label, hint, size, dashed }: { id: string; label: string; hint: string; size: Size; dashed?: boolean }) {
  const scale = 26 / Math.max(size.width, size.height);
  return (
    <RadioGroup.Item value={id} className={css.option}>
      <span className={css.box}><span className={cx(css.shape, dashed && css.dashed)} style={{ width: Math.max(6, size.width * scale), height: Math.max(6, size.height * scale) }} /></span>
      <span className={css.words}><span className={css.label}>{label}</span><span className={css.hint}>{hint}</span></span>
    </RadioGroup.Item>
  );
}

const ABOUT: Record<number, string> = { 23.976: 'Film, NTSC', 24: 'Film look', 25: 'Europe', 29.97: 'TV in America', 30: 'Most videos', 50: 'Smooth, Europe', 59.94: 'Smooth, NTSC', 60: 'Games, sport' };

export function FpsField({ value, onChange, help }: { value: number; onChange(fps: number): void; help?: string }) {
  const known: SelectOption<number>[] = FRAME_RATES.map((v) => ({ value: v, label: fpsText(v), detail: ABOUT[v] }));
  const options = FRAME_RATES.includes(value) ? known : [{ value, label: fpsText(value), detail: 'Now' }, ...known];
  return <Field label="Frame rate" help={help}><Select size="l" width="100%" value={value} options={options} onChange={onChange} /></Field>;
}
