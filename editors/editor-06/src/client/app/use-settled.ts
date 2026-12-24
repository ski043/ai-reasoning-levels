// A window that opens by itself may open in the middle of a word. The keys and clicks that were meant for something
// else must not answer it.
import { useEffect, useRef } from 'react';

/** ms without a key after which the next one is meant for the window */
const PAUSE = 800;
/** ms after opening in which a click or Tab was still aimed at what was there before */
const GLANCE = 400;

/** Swallows keys until the typing has stopped once. Returns whether the window has been there long enough for a click. */
export function useSettled(open: boolean): () => boolean {
  const openedAt = useRef(0);
  useEffect(() => {
    if (!open) return;
    let last = openedAt.current = performance.now(), settled = false;
    const onKey = (e: KeyboardEvent) => {
      const now = performance.now();
      settled ||= now - last > PAUSE || (e.key === 'Tab' && !e.repeat && now - openedAt.current > GLANCE);
      last = now;
      if (settled) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
  return () => performance.now() - openedAt.current > GLANCE;
}
