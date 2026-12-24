// Loads the fonts a project uses.
import { DEFAULT_FONT, loadFonts } from '@shared/render/index';
import type { Title } from '@shared/types';

const ready = new Set<string>();
const loading = new Map<string, Promise<void>>();
const waiting = new Set<() => void>();

const missingIn = (titles: Title[]) => [...new Set(titles.map((t) => t.font ?? DEFAULT_FONT))].filter((id) => !ready.has(id));

function load(id: string): Promise<void> {
  let p = loading.get(id);
  if (!p) {
    // Until it arrives, its titles are drawn in a system font.
    p = loadFonts([id])
      .then(() => { ready.add(id); waiting.forEach((fn) => fn()); }, (e: unknown) => { console.warn(`The font ${id} did not load`, e); })
      .finally(() => loading.delete(id));
    loading.set(id, p);
  }
  return p;
}

/** null when every font of these titles is there; otherwise resolves when they have arrived, or cannot be had now. */
export function ensureFonts(titles: Title[]): Promise<void> | null {
  const missing = missingIn(titles);
  return missing.length ? Promise.all(missing.map(load)).then(() => {}) : null;
}
export const hasFonts = (titles: Title[]): boolean => !missingIn(titles).length;
/** Called when a font has arrived: whatever was measured before may be wrong. */
export const onFont = (fn: () => void): (() => void) => { waiting.add(fn); return () => { waiting.delete(fn); }; };
