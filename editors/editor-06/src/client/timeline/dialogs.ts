// Which dialog of the timeline is open. TimelineDialogs.tsx shows them.
import { useSyncExternalStore } from 'react';

export type TimelineDialog = { kind: 'silence' | 'replace' | 'rename' | 'speed'; id: string } | { kind: 'renameTrack'; id: string };
let open: TimelineDialog | null = null;
const listeners = new Set<() => void>();
export function openDialog(next: TimelineDialog | null): void { open = next; listeners.forEach((f) => f()); }
export const useDialog = (): TimelineDialog | null => useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => open);
