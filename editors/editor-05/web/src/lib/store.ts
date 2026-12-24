import { useRef, useSyncExternalStore } from 'react';

/** A small store: one immutable state object, listeners, and a hook with selectors. */
export class Store<T extends object> {
  private state: T;
  private listeners = new Set<() => void>();

  constructor(initial: T) {
    this.state = initial;
  }

  get = (): T => this.state;

  set = (patch: Partial<T> | ((state: T) => Partial<T>)): void => {
    const next = typeof patch === 'function' ? patch(this.state) : patch;
    let changed = false;
    for (const key of Object.keys(next) as (keyof T)[]) if (!Object.is(this.state[key], next[key])) { changed = true; break; }
    if (!changed) return;
    this.state = { ...this.state, ...next };
    for (const listener of [...this.listeners]) listener();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

/** Compares lists and plain objects one level deep. */
export function shallow(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export function useStore<T extends object, S>(store: Store<T>, select: (state: T) => S, equal: (a: S, b: S) => boolean = Object.is): S {
  const last = useRef<{ state: T; select: (state: T) => S; value: S } | null>(null);
  const read = (): S => {
    const state = store.get();
    const known = last.current;
    if (known?.state === state && known.select === select) return known.value;
    let value = select(state);
    if (known && equal(known.value, value)) value = known.value;
    last.current = { state, select, value };
    return value;
  };
  return useSyncExternalStore(store.subscribe, read, read);
}

/** Sends values to listeners without going through React. */
export class Signal<T> {
  private listeners = new Set<(value: T) => void>();
  value: T;
  constructor(value: T) { this.value = value; }
  emit(value: T): void {
    this.value = value;
    for (const listener of [...this.listeners]) listener(value);
  }
  listen(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
