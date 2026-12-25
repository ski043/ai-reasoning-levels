import { X } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

interface Props {
  title?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  className?: string;
  /** false: clicking the dimmed background keeps the dialog open */
  dismissable?: boolean;
}

/** A centred dialog. Keys typed in it never reach the editor's shortcuts. */
export function Modal({ title, onClose, children, footer, width = 560, className = '', dismissable = true }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const heading = useId();
  const downOnShade = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const node = box.current!;
    if (!node.contains(document.activeElement)) (node.querySelector<HTMLElement>('[data-autofocus]') ?? node).focus();
    // a button that removes itself drops the focus on the page: the dialog on top keeps the keys
    const stray = (e: KeyboardEvent) => {
      if (e.target !== document.body || [...document.querySelectorAll('.modal-shade')].at(-1) !== node.parentElement) return;
      node.focus({ preventScroll: true });
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
      }
    };
    window.addEventListener('keydown', stray);
    return () => {
      window.removeEventListener('keydown', stray);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div
      className="modal-shade"
      onPointerDown={(e) => (downOnShade.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (dismissable && downOnShade.current && e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        // the editor must not react to keys pressed while a dialog is open
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        } else if (e.key === 'Tab') {
          const items = [...box.current!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
          if (!items.length) return;
          const first = items[0], last = items[items.length - 1];
          const active = document.activeElement;
          if (e.shiftKey && (active === first || active === box.current)) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && active === last) {
            e.preventDefault();
            first.focus();
          }
        } else if ((e.metaKey || e.ctrlKey) && ['s', 'k', 'e', 'p'].includes(e.key.toLowerCase())) {
          e.preventDefault(); // keep the browser's own dialogs away
        }
      }}
    >
      <div ref={box} className={`modal ${className}`} role="dialog" aria-modal="true" aria-labelledby={title === undefined ? undefined : heading} tabIndex={-1} style={{ width }}>
        {title !== undefined && (
          <header className="modal-head">
            <h2 id={heading}>{title}</h2>
            <button className="btn ghost icon" onClick={onClose} aria-label="Close" data-tip="Close" data-keys="Esc">
              <X size={16} />
            </button>
          </header>
        )}
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

/** true while any dialog is on screen */
export const modalOpen = () => !!document.querySelector('.modal-shade');
