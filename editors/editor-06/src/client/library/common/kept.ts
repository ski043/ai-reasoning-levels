// Values that are remembered in this browser and are work somebody did: own styles, favourites, templates. Two open
// tabs share them, otherwise the one that writes last would throw away what the other one saved.
import { stored, type Stored } from '../../ui';

const PREFIX = 'rushes.';
const watched = new Set<string>();

export function kept<T>(key: string, initial: T): Stored<T> {
  const value = stored(key, initial);
  if (watched.has(key) || typeof window === 'undefined') return value;
  watched.add(key);
  window.addEventListener('storage', (e) => {
    if (e.key !== PREFIX + key) return;
    try { value.set(e.newValue === null ? initial : (JSON.parse(e.newValue) as T), { remember: false }); } catch { /* what is shown here stays */ }
  });
  return value;
}

/** Whether the last value really got written: the browser gives every page only a few megabytes. */
export function isKept(key: string, value: Pick<Stored<unknown>, 'get'>): boolean {
  try { return localStorage.getItem(PREFIX + key) === JSON.stringify(value.get()); } catch { return false; }
}
