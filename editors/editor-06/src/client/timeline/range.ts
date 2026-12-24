// Working on the part between the in and out points when nothing else is selected.
import { clipboardText, cutOutRange } from '../edit/actions';
import { copyPart, cutPart, deleteRange } from '../edit/ops';
import { commit, editCtx, getProject, setRange, useEditor } from '../state/store';
import { isTextEntry } from '../ui';

/** The marked part, if a command like Delete can only mean that. */
export function rangeAlone(): { start: number; end: number } | null {
  const { range, selection: s } = useEditor.getState();
  return range && !s.ids.length && !s.transition && !s.keyframe && !s.marker && !s.edge ? range : null;
}

/** Returns false when there is nothing in the marked part. */
export function copyRange(): boolean {
  const p = getProject(), range = rangeAlone(), clipboard = p && range && copyPart(p, editCtx(), range.start, range.end);
  if (clipboard) useEditor.setState({ clipboard });
  return !!clipboard;
}
/** Takes the marked part out and leaves its place empty. */
export function liftRange(): void {
  const range = rangeAlone();
  if (range && commit('Delete range, leave a gap', (p, ctx) => deleteRange(p, ctx, range.start, range.end, { ripple: false }))) setRange(null);
}

/** Takes it out and closes up. What stays in place is not cut, so it does not go along. */
export function cutRange(): void {
  const p = getProject(), range = rangeAlone(), clipboard = p && range && cutPart(p, editCtx(), range.start, range.end);
  if (clipboard) { useEditor.setState({ clipboard }); cutOutRange(); }
}

/** Copying goes through the browser's own event, like for selected items. */
export function onCopyRange(e: ClipboardEvent): void {
  const busy = isTextEntry(document.activeElement) || !getSelection()?.isCollapsed || !!document.querySelector('[data-ui-layer]:not([data-state="closed"]), [data-covers-editor]');
  if (busy || !rangeAlone()) return;
  if (e.type === 'cut') cutRange(); else copyRange();
  e.clipboardData?.setData('text/plain', clipboardText());
  e.preventDefault();
}
/** For menus and buttons, where there is no such event. */
export const toSystem = (): void => { void navigator.clipboard?.writeText(clipboardText()).catch(() => {}); };
