import type { LucideIcon } from 'lucide-react';
import { useRef, type KeyboardEvent } from 'react';
import { cx } from './lib/cx';
import { pressWithoutFocus } from './lib/focus';
import type { Keys } from './lib/shortcut';
import { ProgressRing } from './Progress';
import { Tooltip } from './Tooltip';
import css from './Rail.module.css';

export interface RailItem<V extends string = string> {
  value: V; label: string; icon: LucideIcon; shortcut?: Keys;
  /** Something of this part goes on, also when it is closed: how far (0..1), and what, for the tooltip. */
  progress?: { value: number | null; label: string };
}

export interface RailProps<V extends string> {
  items: readonly RailItem<V>[];
  /** The open part of the library; null while the library is folded away. */
  value: V | null;
  /** Also called with the open one: use that to fold the library away. */
  onSelect(value: NoInfer<V>): void;
  label: string;
}

/** The tool rail at the left edge: icon and word, one is open. */
export function Rail<V extends string>({ items, value, onSelect, label }: RailProps<V>) {
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const buttons = [...(list.current?.querySelectorAll('button') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(at + step + buttons.length) % buttons.length]?.focus();
  };
  return (
    <div ref={list} className={css.rail} role="toolbar" aria-orientation="vertical" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((it, i) => {
        const button = (
          <button
            key={it.value}
            type="button"
            className={cx(css.item, it.value === value && css.open)}
            aria-pressed={it.value === value}
            tabIndex={it.value === value || (value === null && i === 0) ? 0 : -1}
            onMouseDown={pressWithoutFocus}
            onClick={() => onSelect(it.value)}
          >
            {it.progress ? <ProgressRing value={it.progress.value} label={it.progress.label} size={18} className={css.progress} /> : <it.icon size={18} aria-hidden />}
            <span>{it.label}</span>
          </button>
        );
        return it.shortcut ? <Tooltip key={it.value} label={it.label} detail={it.progress?.label} shortcut={it.shortcut} side="right">{button}</Tooltip> : button;
      })}
    </div>
  );
}
