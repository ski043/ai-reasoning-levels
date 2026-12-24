import { X } from 'lucide-react';
import { Popover as P } from 'radix-ui';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { cx } from './lib/cx';
import { RememberFocus, useFocusReturn, usesKeyboard } from './lib/focus';
import { IconButton } from './IconButton';
import { keepOpenForMessages } from './Toast';
import floating from './floating.module.css';
import css from './Popover.module.css';

/** Escape in a field that is being typed in belongs to the field, not to the layer around it. */
export const keepEscapeInField = (e: Event) => {
  if (e.target instanceof Element && e.target.closest('[data-holds-escape]')) e.preventDefault();
};

const openPanels = new Set<() => void>();
/** For a window that opens: a panel would lie on top of it and hide a part of it. */
export const closePopovers = (): void => { for (const close of [...openPanels]) close(); };

export interface PopoverProps {
  trigger: ReactElement;
  /** Name for screen readers, and the heading when `heading` is set. */
  title: string;
  heading?: boolean;
  width?: CSSProperties['width'];
  /** No padding, for content that brings its own. */
  bare?: boolean;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  open?: boolean;
  onOpenChange?(open: boolean): void;
  /**
   * Where focus goes: `keyboard` (default) is the first control when opened from the keyboard and the panel itself when
   * opened with the mouse; `first` is always the first control, for a field to type in; `panel` never takes a control.
   */
  focus?: 'keyboard' | 'first' | 'panel';
  children: ReactNode | ((close: () => void) => ReactNode);
}

/** A small panel attached to a control. The rest of the editor stays usable. */
export function Popover({ trigger, title, heading, width = 240, bare, side = 'bottom', align = 'start', open, onOpenChange, focus = 'keyboard', children }: PopoverProps) {
  const [own, setOwn] = useState(false);
  const shown = open ?? own;
  const back = useFocusReturn();
  const change = (next: boolean) => {
    setOwn(next);
    onOpenChange?.(next);
  };
  const latest = useRef(change);
  latest.current = change;
  useEffect(() => {
    if (!shown) return;
    const close = () => latest.current(false);
    openPanels.add(close);
    return () => { openPanels.delete(close); };
  }, [shown]);
  return (
    <P.Root open={shown} onOpenChange={change}>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content
          ref={back.layerRef}
          className={cx(floating.surface, css.popover, bare && css.bare)}
          style={{ width }}
          aria-label={title}
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const panel = e.currentTarget as HTMLElement;
            const wanted = focus === 'first' || (focus === 'keyboard' && usesKeyboard());
            const first = wanted && panel.querySelector<HTMLElement>(`.${css.body} :is(button, input, textarea, [tabindex="0"]):not(:disabled)`);
            (first || panel).focus();
          }}
          onCloseAutoFocus={back.onCloseAutoFocus}
          onEscapeKeyDown={keepEscapeInField}
          onInteractOutside={keepOpenForMessages}
        >
          <RememberFocus back={back} />
          {heading && (
            <header className={css.head}>
              <h2 className={css.title}>{title}</h2>
              <IconButton icon={X} size="s" label="Close" onClick={() => change(false)} />
            </header>
          )}
          <div className={css.body}>{typeof children === 'function' ? children(() => change(false)) : children}</div>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
