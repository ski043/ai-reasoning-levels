// localStorage that never throws: sandboxed iframes and private windows fall back to memory.

const memory = new Map<string, string>();

export function load<T>(key: string, fallback: T): T {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    // storage is blocked
  }
  raw ??= memory.get(key) ?? null;
  if (raw === null) return fallback;
  try {
    const value = JSON.parse(raw) as T;
    // Guard against a key that was written by something else.
    if (Array.isArray(fallback) !== Array.isArray(value) || typeof value !== typeof fallback || value === null) return fallback;
    return value;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  const raw = JSON.stringify(value);
  memory.set(key, raw);
  try {
    window.localStorage.setItem(key, raw);
  } catch {
    // keep the in-memory copy only
  }
}

export const KEYS = {
  name: 'nl-guest-name',
  mine: 'nl-my-bookings',
  seen: 'nl-status-seen',
  promoted: 'nl-promoted',
};
