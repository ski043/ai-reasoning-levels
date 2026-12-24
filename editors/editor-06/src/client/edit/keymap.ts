// Which keys run which command. What people chose themselves comes first, then the ready set, then the keys a command
// brings along. A key belongs to one command only: whoever comes first takes it away from the others.
import { stored } from '../ui/lib/stored';
import { KEY_SETS, type KeySetId } from './key-sets';
import { plainShortcut } from './keys';

type Keys = Readonly<Record<string, readonly string[]>>;
const chosenSet = stored<KeySetId>('shortcuts.set', 'rushes');
/** Own keys, for each set. */
const chosen = stored<Partial<Record<KeySetId, Keys>>>('shortcuts.own', {});

const listeners = new Set<() => void>();
/** Called when keys may have changed. */
export const subscribeKeymap = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

interface Resolved { set: Keys; own: Keys; /** Plain shortcuts used by the own keys, and by those or the set. */ ownTakes: Set<string>; taken: Set<string> }
let resolved: Resolved | null = null;
for (const source of [chosenSet, chosen]) source.subscribe(() => { resolved = null; listeners.forEach((fn) => fn()); });

const plain = (keys: Keys): string[] => Object.values(keys).flat().map(plainShortcut);
function resolve(): Resolved {
  if (resolved) return resolved;
  const set = KEY_SETS.find((s) => s.id === chosenSet.get())?.keys ?? {}, own = chosen.get()[chosenSet.get()] ?? {}, ownTakes = new Set(plain(own));
  const others = Object.fromEntries(Object.entries(set).filter(([id]) => !own[id]));
  resolved = { set, own, ownTakes, taken: new Set([...ownTakes, ...plain(others)]) };
  return resolved;
}

/** The keys of a command; `standard` are the ones it brings along. Returns the same array when nothing is different. */
export function keysFor(id: string, standard: string[]): string[] {
  const { set, own, ownTakes, taken } = resolve();
  if (own[id]) return [...own[id]];
  const keys = set[id] ?? standard, gone = set[id] ? ownTakes : taken;
  return keys !== standard || keys.some((k) => gone.has(plainShortcut(k))) ? keys.filter((k) => !gone.has(plainShortcut(k))) : standard;
}

const change = (next: (own: Keys) => Keys) => chosen.set((all) => ({ ...all, [chosenSet.get()]: next(all[chosenSet.get()] ?? {}) }));

/** Gives a command these keys, and takes them away from whichever command had them. */
export function setKeys(id: string, keys: readonly string[]): void {
  const mine = new Set(keys.map(plainShortcut));
  change((own) => ({ ...Object.fromEntries(Object.entries(own).map(([other, list]) => [other, list.filter((k) => !mine.has(plainShortcut(k)))])), [id]: [...keys] }));
}
export const resetKeys = (id: string): void => change(({ [id]: _, ...rest }) => rest);
export const resetAllKeys = (): void => change(() => ({}));

export const hasOwnKeys = (id: string): boolean => !!resolve().own[id];
export const useKeySet = (): { set: KeySetId; own: number } => ({ set: chosenSet.use(), own: Object.keys(chosen.use()[chosenSet.get()] ?? {}).length });
export const chooseKeySet = (id: KeySetId): void => chosenSet.set(id);
