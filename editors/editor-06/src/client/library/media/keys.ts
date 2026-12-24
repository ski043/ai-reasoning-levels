// The keys of the media panel. They work without a focused tile, because a click leaves the focus where it was: files
// have the keys while they were the last thing somebody chose, and I, O and X mean the file under the pointer.
import { useEffect, useRef, type RefObject } from 'react';
import { matchesKey } from '../../edit/keys';
import { getMedia, useEditor } from '../../state/store';
import { focusFromKeys, ignoresShortcuts } from '../../ui';
import { rateOf } from './frames';
import { showsFiles } from './place';
import { pointed, type Pointed } from './pointed';
import { askToDelete, markPart, selectMedia, setPart, startRename, useMediaState } from './state';

const LAYER = '[data-ui-layer]';

/** What the keys do to the frame that is shown on a tile. */
function onFrame({ media: m, frame, show }: Pointed, e: KeyboardEvent): (() => void) | undefined {
  if (!m.duration || e.metaKey || e.ctrlKey || e.altKey) return undefined;
  const far = e.shiftKey ? Math.round(rateOf(m)) : 1;
  // Some keyboards write another sign with Shift, so the place of the key counts for the two that step.
  if (e.code === 'Comma') return () => show(frame - far);
  if (e.code === 'Period') return () => show(frame + far);
  if (matchesKey(['I'], e)) return () => markPart(m, 'in', frame);
  if (matchesKey(['O'], e)) return () => markPart(m, 'out', frame);
  if (matchesKey(['X'], e)) return () => setPart(m, null);
  return undefined;
}

/** What the keys do to the selected files. `order`: all files as they are shown. */
function onSelected(e: KeyboardEvent, order: readonly string[]): (() => void) | undefined {
  const chosen = useMediaState.getState().selected.filter((id) => getMedia(id));
  if (e.key.toLowerCase() === 'a' && (e.metaKey || e.ctrlKey) && !e.shiftKey) return () => selectMedia(order);
  if (e.metaKey || e.ctrlKey || e.altKey || !chosen.length) return undefined;
  if (e.key === 'Delete' || e.key === 'Backspace') return () => void askToDelete(chosen);
  if (e.key === 'Escape') return () => selectMedia([]);
  if (e.key === 'F2' && chosen.length === 1) return () => startRename(chosen[0]);
  return undefined;
}

/** `root`: the panel. `order`: its files as they are shown; null while it shows something else. */
export function useMediaKeys(root: RefObject<HTMLElement | null>, order: (() => readonly string[]) | null): void {
  const latest = useRef(order), on = !!order;
  latest.current = order;
  useEffect(() => {
    if (!on) return;
    showsFiles(true);
    /** Files were chosen last. A clip that was pressed or added since then means its own Delete key. */
    let mine = false;
    const off = new AbortController(), { signal } = off, opts = { capture: true, signal };
    window.addEventListener('pointerdown', (e) => {
      const at = e.target as Element;
      if (at.closest(LAYER)) return;
      mine = !!at.closest('[data-media-id]') || (mine && !!root.current?.contains(at));
    }, opts);
    const stop = useEditor.subscribe((s, before) => { if (s.selection !== before.selection) mine = false; });
    window.addEventListener('keydown', (e) => {
      if (ignoresShortcuts(e)) return;
      const at = pointed(), keyboard = focusFromKeys() && !!document.activeElement && !!root.current?.contains(document.activeElement);
      const run = (at && onFrame(at, e)) ?? (mine || keyboard ? onSelected(e, latest.current?.() ?? []) : undefined);
      if (!run) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      run();
    }, opts);
    return () => { off.abort(); stop(); showsFiles(false); };
  }, [root, on]);
}
