// Short choices as words, several in a line: speeds, sound presets.
import { useRef, type KeyboardEvent } from 'react';
import { cx } from '../../ui';
import css from './Chips.module.css';

interface Chip { id: string; name: string }

/** `value`: null when none of them is chosen. */
export function Chips({ label, choices, value, onPick, columns = 3 }: { label: string; choices: readonly Chip[]; value: string | null; onPick(id: string): void; columns?: number }) {
  const box = useRef<HTMLDivElement>(null), at = Math.max(0, choices.findIndex((c) => c.id === value));
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
    const all = [...box.current!.querySelectorAll('button')], now = all.indexOf(document.activeElement as HTMLButtonElement);
    if (!by || now < 0) return;
    e.preventDefault(); e.stopPropagation();
    all[now + by]?.focus();
  };
  return (
    <div ref={box} className={css.chips} role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }} onKeyDown={keys}>
      {choices.map((c, i) => (
        <button key={c.id} type="button" role="radio" aria-checked={c.id === value} tabIndex={i === at ? 0 : -1} className={cx(css.chip, c.id === value && css.on)} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c.id)}>{c.name}</button>
      ))}
    </div>
  );
}
