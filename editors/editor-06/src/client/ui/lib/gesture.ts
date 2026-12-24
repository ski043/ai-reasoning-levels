import { useEffect, useMemo, useRef } from 'react';

/**
 * How every value control reports changes. One drag, one held arrow key or one typed value is one gesture:
 * onStart, then onChange as often as needed, then onEnd. Map it to begin / update / end of the store and each
 * gesture is one undo step. Escape during a drag calls onCancel; without it the old value is set again.
 * onStart only comes with the first real change, so a click that changes nothing leaves no empty undo step.
 */
export interface Gesture<T> {
  onChange(value: T): void;
  onStart?(): void;
  onEnd?(): void;
  onCancel?(): void;
}

export interface GestureControl<T> {
  change(value: T): void;
  end(): void;
  cancel(): void;
  /** A complete gesture with one change. */
  once(value: T): void;
}

export function useGesture<T>(value: T | null, handlers: Gesture<T>): GestureControl<T> {
  const live = useRef({ value, handlers });
  live.current = { value, handlers };
  const open = useRef<{ before: T | null; last: T | null } | null>(null);

  const control = useMemo<GestureControl<T>>(() => {
    const self: GestureControl<T> = {
      change(next) {
        const last = open.current ? open.current.last : live.current.value;
        if (Object.is(next, last)) return;
        if (!open.current) {
          open.current = { before: live.current.value, last: null };
          live.current.handlers.onStart?.();
        }
        open.current.last = next;
        live.current.handlers.onChange(next);
      },
      end() {
        if (!open.current) return;
        open.current = null;
        live.current.handlers.onEnd?.();
      },
      cancel() {
        const g = open.current;
        if (!g) return;
        open.current = null;
        const h = live.current.handlers;
        if (h.onCancel) return h.onCancel();
        if (g.before !== null) h.onChange(g.before);
        h.onEnd?.();
      },
      once(next) {
        self.end();
        self.change(next);
        self.end();
      },
    };
    return self;
  }, []);

  // A control that disappears in the middle of a drag must not leave an undo step open.
  useEffect(() => () => control.end(), [control]);
  return control;
}
