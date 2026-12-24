import { useEffect, type RefObject } from 'react';
import { focusFromKeys } from './focus';

const ITEM = '[data-roving]';

/**
 * One tab stop for a whole group of tiles, arrow keys between them by position, so it works for grids of any width and
 * for groups with headings in between. Items carry `data-roving` and tabIndex -1. An item that was clicked leaves the
 * keys to the timeline.
 */
export function useRovingFocus(box: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const items = () => [...el.querySelectorAll<HTMLElement>(ITEM)];
    const makeStop = (item: HTMLElement | undefined) => {
      for (const other of el.querySelectorAll<HTMLElement>(`${ITEM}[tabindex="0"]`)) if (other !== item) other.tabIndex = -1;
      if (item) item.tabIndex = 0;
    };
    const ensureStop = () => { if (!el.querySelector(`${ITEM}[tabindex="0"]`)) makeStop(items()[0]); };

    const onFocus = (e: FocusEvent) => {
      const item = (e.target as Element).closest<HTMLElement>(ITEM);
      if (item) makeStop(item);
    };
    const onKey = (e: KeyboardEvent) => {
      const from = e.target as HTMLElement;
      if (!from.matches(ITEM) || !focusFromKeys() || e.metaKey || e.ctrlKey || e.altKey) return;
      const next = neighbour(items(), from, e.key);
      if (next === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      next?.focus();
      next?.scrollIntoView({ block: 'nearest' });
    };

    ensureStop();
    const watch = new MutationObserver(ensureStop);
    watch.observe(el, { childList: true, subtree: true });
    el.addEventListener('focusin', onFocus);
    el.addEventListener('keydown', onKey);
    return () => {
      watch.disconnect();
      el.removeEventListener('focusin', onFocus);
      el.removeEventListener('keydown', onKey);
    };
  }, [box]);
}

/** undefined: not a key for moving; null: nothing in that direction. */
function neighbour(list: HTMLElement[], from: HTMLElement, key: string): HTMLElement | null | undefined {
  const at = list.indexOf(from);
  if (key === 'Home') return list[0];
  if (key === 'End') return list[list.length - 1];
  if (key === 'ArrowRight') return list[at + 1] ?? null;
  if (key === 'ArrowLeft') return list[at - 1] ?? null;
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return undefined;
  const down = key === 'ArrowDown';
  const a = from.getBoundingClientRect();
  let best: HTMLElement | null = null, bestCost = Infinity;
  for (const item of list) {
    const b = item.getBoundingClientRect();
    const away = down ? b.top - a.top : a.top - b.top;
    if (away <= a.height / 2) continue;
    // The next line first, then the closest in it.
    const cost = away * 1000 + Math.abs(b.left - a.left);
    if (cost < bestCost) { bestCost = cost; best = item; }
  }
  return best;
}
