// Places on the timeline where something will appear in a moment: files on their way, a picture that is being made.
export interface PendingPlace { id: number; time: number; track: string; names: string[]; /** What is going on: "Adding files". */ label?: string }

let list: PendingPlace[] = [], count = 0;
const listeners = new Set<() => void>();
const put = (next: PendingPlace[]): void => { list = next; listeners.forEach((fn) => fn()); };

export const pendingPlaces = (): PendingPlace[] => list;
export const subscribePending = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
/** Keeps a place visible. Returns a function for when what it waits for has arrived. */
export function addPending(place: Omit<PendingPlace, 'id'>): () => void {
  const id = ++count;
  put([...list, { ...place, id }]);
  return () => put(list.filter((x) => x.id !== id));
}
