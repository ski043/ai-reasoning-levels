// Work of other people on the open project: how it is put together with the own one, and what is said about it.
import type { Project } from '@shared/types';
import { checkProject } from '@shared/validate';
import { addChanges, describeChanges, noChanges } from '../edit/changes';
import type { Merged } from '../edit/merge';
import { mergeVersions } from './history';
import { getMedia, mediaLookup, notify, useEditor } from './store';

/** Stands for a file that is not there. That is no fault of putting things together. */
const GONE = { name: '', type: 'video', duration: null, hasAudio: true } as const;

/** Both versions in one, or null when what comes out could not be saved. */
export function together(base: Project, mine: Project, theirs: Project): Merged | null {
  const merged = mergeVersions([base, mine, theirs], mediaLookup);
  return checkProject(merged.project, (id) => getMedia(id) ?? GONE) ? null : merged;
}

// ---------------------------------------------------------------- what is said

/** ms: somebody who is at work saves every few seconds; that is one message, not many. */
const ONE_MESSAGE = 8000;
let news = noChanges(), last = -Infinity;
export function tellChanges(before: Project, after: Project): void {
  if (Date.now() - last > ONE_MESSAGE) news = noChanges();
  last = Date.now();
  const text = describeChanges(addChanges(news, before, after));
  if (text) notify({ kind: 'info', text: `Changed in another window: ${text}.`, key: 'elsewhere' });
}

// ---------------------------------------------------------------- the right moment

/** ms without a key after which somebody has stopped typing */
const PAUSE = 1000;
let lastKey = -Infinity;
if (typeof window !== 'undefined') for (const type of ['keydown', 'input']) window.addEventListener(type, () => { lastKey = Date.now(); }, { capture: true, passive: true });

/** Resolves when no drag is going on, with `typing` only when nobody is typing either. */
export async function quiet(typing = false): Promise<void> {
  for (;;) {
    if (useEditor.getState().gesture) await new Promise<void>((resolve) => { const stop = useEditor.subscribe((s) => { if (!s.gesture) { stop(); resolve(); } }); });
    const left = typing ? lastKey + PAUSE - Date.now() : 0;
    if (left <= 0) return;
    await new Promise((resolve) => setTimeout(resolve, left));
  }
}
