import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';

const memory = new Map<string, unknown>();

/** Like useState, but a panel finds its search text or filter again when it is opened the next time. Until the page closes. */
export function useRemembered<T>(key: string, initial: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => (memory.has(key) ? (memory.get(key) as T) : initial));
  const set = useCallback((next: T) => { memory.set(key, next); setValue(next); }, [key]);
  return [value, set];
}

/** Keeps the scroll position of a panel. `box`: an element around the one that scrolls, or that one itself. */
export function useScrollMemory(box: RefObject<HTMLElement | null>, key: string): void {
  useLayoutEffect(() => {
    const el = scrollerIn(box.current);
    if (!el) return;
    const top = memory.get(`scroll:${key}`) as number | undefined;
    if (top) el.scrollTop = top;
    const note = () => memory.set(`scroll:${key}`, el.scrollTop);
    el.addEventListener('scroll', note, { passive: true });
    return () => el.removeEventListener('scroll', note);
  }, [box, key]);
}

function scrollerIn(el: HTMLElement | null): HTMLElement | null {
  for (let at: Element | null = el; at instanceof HTMLElement; at = at.firstElementChild) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}
