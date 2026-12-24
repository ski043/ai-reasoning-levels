import { Tooltip as T } from 'radix-ui';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Kbd } from './Kbd';
import { focusFromKeys } from './lib/focus';
import type { Keys } from './lib/shortcut';
import css from './Tooltip.module.css';

export interface TooltipProps {
  label: ReactNode;
  shortcut?: Keys;
  /** A second, quieter line, for example why a button is off. */
  detail?: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  /** One element that accepts a ref and mouse/focus handlers. */
  children: ReactElement;
}

/** Appears after a short rest of the pointer, or at once when moving on to the next control, also with the keyboard. */
export function Tooltip({ label, shortcut, detail, side = 'bottom', align = 'center', children }: TooltipProps) {
  const [open, setOpen] = useState(false);
  useEscapeThrough(open, () => setOpen(false));
  return (
    <T.Root open={open} onOpenChange={setOpen}>
      {/* Focus that nobody moved there with a key says nothing: a window puts it on its first control, or gives it back. */}
      <T.Trigger asChild onFocus={(e) => { if (!focusFromKeys()) e.preventDefault(); }}>{children}</T.Trigger>
      <T.Portal>
        <T.Content className={css.tip} side={side} align={align} sideOffset={6} collisionPadding={8}>
          <span className={css.line}>
            <span>{label}</span>
            {shortcut && shortcut.length > 0 && <Kbd keys={shortcut} className={css.keys} />}
          </span>
          {detail && <span className={css.detail}>{detail}</span>}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}

/**
 * Escape closes the tooltip and still does what it is there for. Left to Radix, a tooltip on top would use the key up,
 * so a dialog or a selection behind it would need a second press.
 */
function useEscapeThrough(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') flushSync(close); };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // `close` only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}
