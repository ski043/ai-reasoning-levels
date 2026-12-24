import { useSyncExternalStore } from 'react';

/** A value that is remembered in this browser and can be read and changed from anywhere. */
export interface Stored<T> {
  get(): T;
  /** `remember: false` changes it for now without writing it down, for use while dragging. */
  set(next: T | ((before: T) => T), opts?: { remember?: boolean }): void;
  subscribe(fn: () => void): () => void;
  /** React hook. */
  use(): T;
}

const PREFIX = 'rushes.';
const known = new Map<string, Stored<unknown>>();

function read<T>(key: string, initial: T): T {
  try {
    const text = localStorage.getItem(PREFIX + key);
    return text === null ? initial : (JSON.parse(text) as T);
  } catch {
    return initial;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage is full or blocked: the value still holds until the page is closed.
  }
}

/** The same key always gives the same value object, so components can share it by name. */
export function stored<T>(key: string, initial: T): Stored<T> {
  const hit = known.get(key);
  if (hit) return hit as Stored<T>;
  let value = read(key, initial);
  const subs = new Set<() => void>();
  const self: Stored<T> = {
    get: () => value,
    set(next, opts) {
      value = typeof next === 'function' ? (next as (b: T) => T)(value) : next;
      if (opts?.remember !== false) write(key, value);
      subs.forEach((f) => f());
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    use: () => useSyncExternalStore(self.subscribe, self.get, self.get),
  };
  known.set(key, self as Stored<unknown>);
  return self;
}
