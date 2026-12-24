/** A very small observable store for React. */
import { useRef, useSyncExternalStore } from 'react';

export class Store<S> {
  private listeners = new Set<() => void>();
  state: S;
  constructor(state: S) { this.state = state; }

  set(patch: Partial<S> | ((s: S) => Partial<S>)): void {
    const next = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...next };
    for (const l of this.listeners) l();
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  };
}

function shallow(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.is((a as any)[k], (b as any)[k]));
}

export function useStoreValue<S, T>(store: Store<S>, select: (s: S) => T): T {
  const last = useRef<T | undefined>(undefined);
  return useSyncExternalStore(store.subscribe, () => {
    const next = select(store.state);
    if (last.current !== undefined && shallow(last.current, next)) return last.current;
    last.current = next;
    return next;
  });
}
