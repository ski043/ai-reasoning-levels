// The browser side of the shared text engine: fonts come from the server.

import { TextEngine } from '../../../shared/text.ts';

const listeners = new Set<() => void>();

export function onFontsLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const files = new Set<string>();

export const textEngine = new TextEngine({
  createCanvas: (w, h) => new OffscreenCanvas(w, h),
  files,
  read: async (name) => {
    const res = await fetch(`/fonts/${name}`);
    if (!res.ok) throw new Error(`Font ${name} is missing.`);
    return new Uint8Array(await res.arrayBuffer());
  },
  onLoad: () => {
    for (const fn of listeners) fn();
  },
});

export const fontsReady = fetch('/fonts/index.json')
  .then((r) => r.json())
  .then((list: string[]) => {
    for (const f of list) files.add(f);
    for (const fn of listeners) fn();
  });
