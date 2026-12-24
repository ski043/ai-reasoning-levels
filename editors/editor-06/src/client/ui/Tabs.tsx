import type { LucideIcon } from 'lucide-react';
import { Tabs as T } from 'radix-ui';
import type { ReactNode } from 'react';
import { cx } from './lib/cx';
import { pressWithoutFocus } from './lib/focus';
import css from './Tabs.module.css';

export interface TabItem<V extends string = string> {
  value: V;
  label: string;
  icon?: LucideIcon;
  /** Small number after the label. */
  count?: number;
  disabled?: boolean;
  /** Mounted only while its tab is open. */
  content?: ReactNode;
}

export interface TabsProps<V extends string> {
  value: V;
  onChange(value: NoInfer<V>): void;
  items: readonly TabItem<V>[];
  /** Name of the group for screen readers. */
  label: string;
  /** Tabs share the whole width. */
  wide?: boolean;
  /** At the end of the tab line. */
  end?: ReactNode;
  className?: string;
}

/** A line of tabs with the content of the open one below. The content fills the rest of the height and scrolls. */
export function Tabs<V extends string>({ value, onChange, items, label, wide, end, className }: TabsProps<V>) {
  return (
    <T.Root className={cx(css.tabs, className)} value={value} onValueChange={(v) => onChange(v as V)}>
      <div className={css.bar}>
        <T.List className={cx(css.list, wide && css.wide)} aria-label={label}>
          {items.map((it) => (
            <T.Trigger
              key={it.value}
              value={it.value}
              disabled={it.disabled}
              className={css.tab}
              onMouseDown={(e) => {
                pressWithoutFocus(e);
                // Radix selects on mouse down too, but only together with moving focus.
                if (e.defaultPrevented && !it.disabled) onChange(it.value);
              }}
            >
              {it.icon && <it.icon size={14} aria-hidden />}
              <span className={css.text}>{it.label}</span>
              {it.count !== undefined && <span className={css.count}>{it.count}</span>}
            </T.Trigger>
          ))}
        </T.List>
        {end}
      </div>
      {items.map((it) => it.content !== undefined && <T.Content key={it.value} value={it.value} className={css.content}>{it.content}</T.Content>)}
    </T.Root>
  );
}
