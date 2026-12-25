import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';

/** a floating panel below its button; closes on Escape or a click elsewhere */
export function Popover(props: { anchor: RefObject<HTMLElement | null>; onClose(): void; children: ReactNode; className?: string; align?: 'left' | 'right' | 'center' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const a = props.anchor.current?.getBoundingClientRect();
    const el = ref.current;
    if (!a || !el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    let left = props.align === 'right' ? a.right - w : props.align === 'center' ? a.left + a.width / 2 - w / 2 : a.left;
    let top = a.bottom + 6;
    if (top + h > innerHeight - 8) top = Math.max(8, a.top - h - 6);
    left = Math.max(8, Math.min(left, innerWidth - w - 8));
    setPos({ left, top });
  }, []);

  // only now is the panel visible, and only something visible can take the focus
  useLayoutEffect(() => {
    if (pos && !ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });
  }, [pos]);

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !props.anchor.current?.contains(t)) props.onClose();
    };
    // Escape also closes it when the focus is back on the button that opened it
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || ref.current?.contains(e.target as Node)) return;
      e.stopPropagation();
      props.onClose();
    };
    addEventListener('pointerdown', outside, true);
    addEventListener('keydown', escape, true);
    return () => {
      removeEventListener('pointerdown', outside, true);
      removeEventListener('keydown', escape, true);
    };
  }, [props.onClose]);

  return createPortal(
    <div
      ref={ref}
      className={`popover ${props.className ?? ''}`}
      role="dialog"
      tabIndex={-1}
      style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') props.onClose();
      }}
    >
      {props.children}
    </div>,
    document.body,
  );
}
