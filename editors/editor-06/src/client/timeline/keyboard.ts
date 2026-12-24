// Keys on a focused item. Everything else is a command and works from anywhere.
import { runCommand } from '../edit/commands';
import { findItem } from '../edit/ops';
import { getProject, select, selectMarker, selectTransition, useEditor } from '../state/store';
import { editText } from './press';

export function onKeyDown(e: KeyboardEvent): void {
  const el = e.target as HTMLElement;
  if (e.defaultPrevented || !el.matches('[data-item-id], [data-transition], [data-marker]')) return;
  // Space always plays, also on something that looks like a button to the browser.
  if (e.key === ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) runCommand(e.shiftKey ? 'range-play' : 'play'); return; }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  e.stopPropagation();
  const { itemId, transition, marker } = el.dataset, x = itemId ? findItem(getProject()!, itemId) : undefined;
  if (transition) selectTransition(transition);
  else if (marker) selectMarker(marker);
  else if (x && x.kind === 'title' && useEditor.getState().selection.primary === x.id && !e.shiftKey) editText(x);
  else if (x) select([x.id], { mode: e.shiftKey || e.metaKey || e.ctrlKey ? 'toggle' : 'replace' });
}
