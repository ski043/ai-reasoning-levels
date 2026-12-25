// The two orders in which several files can be put on the timeline: by name, or by when
// they were recorded. The second is the file's own date, noted in this browser at import.
import type { MediaItem } from '../../../../shared/types.ts';
import { loadPref, savePref } from '../prefs.ts';

export type AddOrder = 'name' | 'recorded';

const KEPT = 4000;
const dates = () => loadPref<Record<string, number>>('recordedAt', {});

export function rememberRecordedAt(id: string, at: number): void {
  if (!(at > 0)) return;
  const all = { ...dates(), [id]: at };
  const entries = Object.entries(all);
  savePref('recordedAt', entries.length > KEPT ? Object.fromEntries(entries.slice(-KEPT)) : all);
}

export const byName = (a: MediaItem, b: MediaItem) => a.name.localeCompare(b.name, undefined, { numeric: true });

export function inOrder(items: MediaItem[], order: AddOrder): MediaItem[] {
  if (order === 'name') return [...items].sort(byName);
  const known = dates();
  const at = (m: MediaItem) => known[m.id] ?? (Date.parse(m.createdAt) || 0);
  return [...items].sort((a, b) => at(a) - at(b) || byName(a, b));
}

export const addOrder = (): AddOrder => loadPref('addOrder', 'name' as AddOrder);
