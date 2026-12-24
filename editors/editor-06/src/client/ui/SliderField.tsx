import type { ReactNode } from 'react';
import { useGesture } from './lib/gesture';
import { decimalsOf, formatNumber } from './lib/number';
import type { KeyframeControl } from './Keyframe';
import { NumberField, useScrub } from './NumberField';
import { Row } from './Row';
import { Slider, type SliderProps } from './Slider';

export interface SliderFieldProps extends Omit<SliderProps, 'label' | 'format' | 'bubble'> {
  label: string;
  unit?: string;
  /** Shown number = value × scale, see NumberField. */
  scale?: number;
  precision?: number;
  signed?: boolean;
  /** Limits for typed values where they may go beyond the slider. Default min and max. */
  typedMin?: number;
  typedMax?: number;
  /** See NumberField. */
  percentFrom?: number;
  keyframe?: KeyframeControl | null;
  hint?: ReactNode;
  /** For values that are more than a number, such as animated ones: whether they differ from the default, and how to go back. */
  changed?: boolean;
  onReset?(): void;
}

/** The standard row for a number in the inspector: reset dot, label to drag, slider, number, keyframe button. */
export function SliderField(props: SliderFieldProps) {
  const { label, unit, scale = 1, precision, signed, typedMin, typedMax, percentFrom, keyframe, hint, changed: known, onReset, className, ...slider } = props;
  const { value, min, max, step = 1, origin = min, defaultValue = origin, disabled, onChange, onStart, onEnd, onCancel } = slider;
  const number = { value, min: typedMin ?? min, max: typedMax ?? max, step, defaultValue, scale, precision, percentFrom, disabled, onChange, onStart, onEnd, onCancel };
  const scrub = useScrub(number);
  const gesture = useGesture(value, slider);
  const decimals = precision ?? decimalsOf(step * scale);
  const changed = known ?? (value === null || Math.abs(value - defaultValue) > 10 ** -decimals / scale / 2);
  return (
    <Row label={label} changed={changed} onReset={onReset ?? (() => gesture.once(defaultValue))} keyframe={keyframe} hint={hint} disabled={disabled} onLabelPointerDown={scrub} className={className}>
      <Slider {...slider} bubble={false} format={(v) => `${formatNumber(v * scale, decimals, signed)}${unit ? ` ${unit}` : ''}`} />
      <NumberField {...number} unit={unit} signed={signed} />
    </Row>
  );
}
