import { X } from 'lucide-react';
import { AlertDialog as A, Dialog as D } from 'radix-ui';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { cx } from './lib/cx';
import { isTextEntry, RememberFocus, useFocusReturn, usesKeyboard } from './lib/focus';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { closePopovers, keepEscapeInField } from './Popover';
import { keepOpenForMessages } from './Toast';
import css from './Dialog.module.css';

export interface DialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  /** One or two sentences under the title. */
  description?: ReactNode;
  /** s 400, m 560, l 800, xl 1080 px wide */
  size?: 's' | 'm' | 'l' | 'xl';
  /** Buttons, right-aligned. Put the main action last. */
  footer?: ReactNode;
  /** Left side of the footer. */
  footerStart?: ReactNode;
  /** false while something runs that must not be interrupted: Escape, the scrim and the close button do nothing. */
  dismissable?: boolean;
  /**
   * Gets the focus when the dialog opens. Default: the first control. After a click the window itself takes it instead,
   * unless this is a field to type in; Enter still presses this button.
   */
  initialFocus?: RefObject<HTMLElement | null>;
  /** No padding around the content. */
  bare?: boolean;
  children: ReactNode;
}

/** Opened with the mouse, a frame and a tooltip on the first control would look like a mistake. A field is ready for typing in any case. */
function startFocus(e: Event, first: HTMLElement | null | undefined): void {
  e.preventDefault();
  const el = first && (usesKeyboard() || isTextEntry(first)) ? first : (e.currentTarget as HTMLElement);
  el.focus();
  if (el instanceof HTMLInputElement) el.select();
}
/** While the window itself has the focus, Enter means its main button. */
const pressMain = (e: KeyboardEvent, main: HTMLElement | null | undefined): void => {
  if (e.key !== 'Enter' || e.target !== e.currentTarget || !(main instanceof HTMLButtonElement)) return;
  e.preventDefault();
  main.click();
};
/** Whatever hangs from a control behind the window would lie on top of it. */
const useClosedPopovers = (open: boolean) => useLayoutEffect(() => { if (open) closePopovers(); }, [open]);

export function Dialog({ open, onOpenChange, title, description, size = 'm', footer, footerStart, dismissable = true, initialFocus, bare, children }: DialogProps) {
  const back = useFocusReturn();
  const body = useRef<HTMLDivElement>(null);
  useClosedPopovers(open);
  const block = (e: Event) => { if (!dismissable) e.preventDefault(); };
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={css.scrim} />
        <D.Content
          ref={back.layerRef}
          className={cx(css.dialog, css[size])}
          {...(description ? {} : { 'aria-describedby': undefined })}
          // The close button comes first in the document but is never what someone wants to press first.
          onOpenAutoFocus={(e) => startFocus(e, initialFocus?.current ?? body.current?.querySelector<HTMLElement>(FOCUSABLE))}
          onKeyDown={(e) => pressMain(e, initialFocus?.current)}
          onCloseAutoFocus={back.onCloseAutoFocus}
          onEscapeKeyDown={(e) => { keepEscapeInField(e); block(e); }}
          onPointerDownOutside={block}
          onInteractOutside={(e) => { block(e); keepOpenForMessages(e); }}
        >
          <RememberFocus back={back} />
          <header className={css.head}>
            <div>
              <D.Title className={css.title}>{title}</D.Title>
              {description && <D.Description className={css.description}>{description}</D.Description>}
            </div>
            <IconButton icon={X} label="Close" className={css.close} disabled={!dismissable} onClick={() => onOpenChange(false)} />
          </header>
          <div ref={body} className={css.main}>
            <div className={cx(css.body, bare && css.bare)}>{children}</div>
            {(footer || footerStart) && <footer className={css.foot}><div className={css.footStart}>{footerStart}</div>{footer}</footer>}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

const FOCUSABLE = 'input:not(:disabled), textarea:not(:disabled), select:not(:disabled), button:not(:disabled):not([tabindex="-1"]), [tabindex="0"], a[href]';

export interface ConfirmOptions {
  /** A question: "Delete “Holiday”?" */
  title: string;
  /** What happens, and whether it can be undone. */
  detail?: ReactNode;
  /** Names the action: "Delete project". */
  action: string;
  cancel?: string;
  tone?: 'normal' | 'danger';
}

export interface ConfirmDialogProps extends ConfirmOptions {
  open: boolean;
  onConfirm(): void;
  onCancel(): void;
}

/** A question with two answers. For danger, focus starts on the safe answer, and that is what Enter means. */
export function ConfirmDialog({ open, title, detail, action, cancel = 'Cancel', tone = 'normal', onConfirm, onCancel }: ConfirmDialogProps) {
  const back = useFocusReturn();
  const yes = useRef<HTMLButtonElement>(null), no = useRef<HTMLButtonElement>(null);
  const main = () => (tone === 'danger' ? no : yes).current;
  useClosedPopovers(open);
  return (
    <A.Root open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <A.Portal>
        <A.Overlay className={css.scrim} />
        <A.Content
          ref={back.layerRef}
          className={cx(css.dialog, css.s)}
          {...(detail ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={(e) => startFocus(e, main())}
          onKeyDown={(e) => pressMain(e, main())}
          onCloseAutoFocus={back.onCloseAutoFocus}
        >
          <RememberFocus back={back} />
          <header className={css.head}>
            <div>
              <A.Title className={css.title}>{title}</A.Title>
              {detail && <A.Description asChild><div className={css.description}>{detail}</div></A.Description>}
            </div>
          </header>
          <footer className={css.foot}>
            <A.Cancel asChild><Button ref={no} size="l" variant="secondary">{cancel}</Button></A.Cancel>
            <Button ref={yes} size="l" variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm}>{action}</Button>
          </footer>
        </A.Content>
      </A.Portal>
    </A.Root>
  );
}

interface Question extends ConfirmOptions { answer(yes: boolean): void }
let ask: ((q: Question) => void) | null = null;

/** `if (await confirm({ title: 'Delete “Holiday”?', action: 'Delete project', tone: 'danger' })) …` */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((answer) => {
    if (ask) ask({ ...options, answer });
    else answer(false);
  });
}

/** Part of UIProvider: shows the questions of `confirm`, one after the other. */
export function ConfirmHost() {
  const [queue, setQueue] = useState<Question[]>([]);
  /** Stays while the dialog fades out. */
  const [last, setLast] = useState<Question | null>(null);
  useLayoutEffect(() => {
    ask = (q) => setQueue((list) => [...list, q]);
    return () => { ask = null; };
  }, []);
  const current = queue[0] ?? null;
  useEffect(() => { if (current) setLast(current); }, [current]);
  const shown = current ?? last;
  if (!shown) return null;
  const reply = (yes: boolean) => {
    current?.answer(yes);
    setQueue((list) => list.slice(1));
  };
  return <ConfirmDialog {...shown} open={!!current} onConfirm={() => reply(true)} onCancel={() => reply(false)} />;
}
