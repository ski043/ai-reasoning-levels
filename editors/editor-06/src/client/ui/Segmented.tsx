import type { LucideIcon } from 'lucide-react';
import { ToggleGroup as T } from 'radix-ui';
import type { ReactElement } from 'react';
import { cx } from './lib/cx';
import { pressWithoutFocus } from './lib/focus';
import type { Keys } from './lib/shortcut';
import { useControlLabel } from './Row';
import { Tooltip } from './Tooltip';
import css from './Segmented.module.css';

export interface SegmentOption<T extends string = string> {
  value: T;
  /** Shown as text, or as the tooltip when there is an icon. */
  label: string;
  /** A second, quieter line in the tooltip. */
  detail?: string;
  icon?: LucideIcon;
  shortcut?: Keys;
  disabled?: boolean;
}

interface SegmentBase<T extends string> {
  options: readonly SegmentOption<T>[];
  label?: string;
  size?: 's' | 'm';
  /** Fills the width; the free space is shared out evenly. */
  wide?: boolean;
  disabled?: boolean;
  className?: string;
}

function Segments<T extends string>({ options, size = 's' }: SegmentBase<T>) {
  return options.map((o): ReactElement => {
    const item = (
      <T.Item key={o.value} value={o.value} disabled={o.disabled} className={cx(css.item, o.icon && css.icon)} aria-label={o.icon ? o.label : undefined} onMouseDown={pressWithoutFocus}>
        {o.icon ? <o.icon size={size === 's' ? 14 : 16} aria-hidden /> : <span className={css.text}>{o.label}</span>}
      </T.Item>
    );
    return o.icon || o.shortcut ? <Tooltip key={o.value} label={o.label} detail={o.detail} shortcut={o.shortcut}>{item}</Tooltip> : item;
  });
}

export interface SegmentedProps<T extends string> extends SegmentBase<T> {
  /** null: several items with different values. */
  value: T | null;
  onChange(value: NoInfer<T>): void;
}

/** One of two to five choices, all visible. */
export function Segmented<T extends string>(props: SegmentedProps<T>) {
  const { value, onChange, size = 's', wide, disabled, className } = props;
  const label = useControlLabel(props.label);
  return (
    <T.Root type="single" className={cx(css.group, css[size], wide && css.wide, className)} value={value ?? ''} disabled={disabled} aria-label={label} onValueChange={(v) => { if (v) onChange(v as T); }}>
      <Segments {...props} />
    </T.Root>
  );
}

export interface ToggleGroupProps<T extends string> extends SegmentBase<T> {
  value: readonly T[];
  onChange(value: NoInfer<T>[]): void;
}

/** Several switches that belong together and can be on at the same time, such as bold, italic, underline. */
export function ToggleGroup<T extends string>(props: ToggleGroupProps<T>) {
  const { value, onChange, size = 's', wide, disabled, className } = props;
  const label = useControlLabel(props.label);
  return (
    <T.Root type="multiple" className={cx(css.group, css[size], wide && css.wide, className)} value={[...value]} disabled={disabled} aria-label={label} onValueChange={(v) => onChange(v as T[])}>
      <Segments {...props} />
    </T.Root>
  );
}
