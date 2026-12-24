import { cx } from './lib/cx';
import { formatShortcut, shortcutKeys, type Keys } from './lib/shortcut';
import css from './Kbd.module.css';

export interface KbdProps {
  keys: Keys;
  /** `plain` for menus and tooltips, `keys` (one box per key) for help pages. */
  look?: 'plain' | 'keys';
  className?: string;
}

/** A keyboard shortcut in the notation of this computer. */
export function Kbd({ keys, look = 'plain', className }: KbdProps) {
  if (look === 'plain') return <kbd className={cx(css.plain, className)}>{formatShortcut(keys)}</kbd>;
  return (
    <span className={cx(css.group, className)}>
      {shortcutKeys(keys).map((k) => <kbd key={k} className={css.key}>{k}</kbd>)}
    </span>
  );
}
