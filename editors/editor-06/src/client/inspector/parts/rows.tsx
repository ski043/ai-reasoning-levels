// The rows of the inspector, bound to the selected items. Sections are lists of these.
import type { ReactNode } from 'react';
import type { AnimProp } from '@shared/types';
import {
  AngleField, ColorField, Row, Segmented, Select, SliderField, Switch,
  type SegmentOption, type SelectGroup, type SelectOption, type SliderFieldProps,
} from '../../ui';
import { useAnimated, useKeyframes } from '../model/animated';
import { useProjectColors } from '../model/colors';
import { useLens, type Lens } from '../model/shared';
import css from './rows.module.css';

type Numbers = Omit<SliderFieldProps, 'value' | 'onChange' | 'onStart' | 'onEnd' | 'onCancel' | 'keyframe' | 'defaultValue' | 'changed' | 'onReset'>;
/** Name in the undo list, where the label alone would not say enough. */
interface Named { label: string; what?: string }

export function NumberRow({ lens, what, ...ui }: Numbers & Named & { lens: Lens<number> }) {
  const { put: _, reset, changed, ...bound } = useLens(lens, what ?? ui.label.toLowerCase());
  return <SliderField {...ui} {...bound} defaultValue={lens.initial} />;
}

/** A number that can have keyframes. */
export function AnimatedRow({ prop, what, defaultValue, ...ui }: Numbers & Named & { prop: AnimProp; defaultValue: number }) {
  const name = what ?? ui.label.toLowerCase();
  const { reset, ...bound } = useAnimated(prop, name), keyframe = useKeyframes([prop], name);
  return <SliderField {...ui} {...bound} defaultValue={defaultValue} onReset={reset} keyframe={keyframe} />;
}

export function AngleRow({ lens, label, what, hint }: Named & { lens: Lens<number>; hint?: ReactNode }) {
  const { put: _, reset, changed, ...bound } = useLens(lens, what ?? label.toLowerCase());
  return <Row label={label} changed={changed} onReset={reset} hint={hint}><AngleField {...bound} defaultValue={lens.initial} /></Row>;
}

export function ColorRow({ lens, label, what, children }: Named & { lens: Lens<string>; children?: ReactNode }) {
  const { put: _, reset, changed, ...bound } = useLens(lens, what ?? label.toLowerCase());
  return <Row label={label} changed={changed} onReset={reset}><ColorField {...bound} swatches={useProjectColors()} />{children}</Row>;
}

export function SwitchedRow({ lens, label, what, hint, disabled }: Named & { lens: Lens<boolean>; hint?: ReactNode; disabled?: boolean }) {
  const { value, changed, reset, put } = useLens(lens, what ?? label.toLowerCase());
  return (
    <Row label={label} changed={changed} onReset={reset} hint={hint} disabled={disabled}>
      <Switch checked={value === true} onChange={put} disabled={disabled} />
      {value === null && <span className={css.quiet}>Not the same for all</span>}
    </Row>
  );
}

/** Two to five choices side by side. */
export function SegmentRow<T extends string>({ lens, label, what, options, hint }: Named & { lens: Lens<T>; options: readonly SegmentOption<T>[]; hint?: ReactNode }) {
  const { value, changed, reset, put } = useLens(lens, what ?? label.toLowerCase());
  return <Row label={label} changed={changed} onReset={reset} hint={hint}><Segmented<T> wide value={value} options={options} onChange={put as (v: string) => void} /></Row>;
}

export function SelectRow<T extends string>({ lens, label, what, options, hint }: Named & { lens: Lens<T>; options: readonly (SelectOption<T> | SelectGroup<T>)[]; hint?: ReactNode }) {
  const { value, changed, reset, put } = useLens(lens, what ?? label.toLowerCase());
  return <Row label={label} changed={changed} onReset={reset} hint={hint}><Select<T> width="100%" value={value} options={options} onChange={put as (v: T) => void} /></Row>;
}

/** Buttons and other things that belong to no value, on the same edges as the rows. */
export const Actions = ({ children, top }: { children: ReactNode; /** First thing in a tab. */ top?: boolean }) => <div className={css.actions} data-top={top || undefined}>{children}</div>;
export const Block = ({ children }: { children: ReactNode }) => <div className={css.block}>{children}</div>;
export const Note = ({ children, tone }: { children: ReactNode; tone?: 'warn' }) => <p className={tone ? css.warn : css.note}>{children}</p>;
