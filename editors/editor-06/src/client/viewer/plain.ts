// Pictures without their colours and effects: to compare, and to pick colours from.
import { create } from 'zustand';
import type { Overlay, Project } from '@shared/types';
import { clipAt, setProps, type Placed } from '../edit/ops';
import { begin, cancel, getProject, getSelectedItems, update, useEditor } from '../state/store';
import { timeNow } from './seen';

const LOOK = { color: undefined, look: undefined, lut: undefined, effects: undefined } as const;
export const withoutLook = (p: Project, ids: string[]): Project => setProps(p, ids, LOOK, { kinds: ['clip', 'overlay'] });

/**
 * For picking a colour: without the key and all effects. `raw` is the colour as it is in the file; otherwise warmth and
 * tint stay, because a white balance is worked out from the present one.
 */
export const forPicking = (p: Project, id: string, raw: boolean): Project => setProps(p, [id], (item) => {
  const { temperature, tint } = (item as Overlay).color ?? {};
  return { ...LOOK, chroma: undefined, color: raw || !(temperature || tint) ? undefined : { temperature, tint } };
}, { kinds: ['clip', 'overlay'] });

const isPicture = (x: Placed) => x.kind === 'clip' || x.kind === 'overlay';
const hasLook = (x: Placed) => { const o = x.item as Overlay; return !!(o.color || o.look || o.lut || o.effects?.length); };
/** The selected pictures, or else the clip under the playhead, if there is something to compare. */
export function comparable(): string[] {
  const p = getProject(), chosen = getSelectedItems().filter(isPicture), under = p && !chosen.length ? clipAt(p, timeNow()) : undefined;
  return (chosen.length ? chosen : under ? [under] : []).filter(hasLook).map((x) => x.id);
}

/** True while the picture is shown without its look. */
export const useComparing = create<{ on: boolean }>()(() => ({ on: false }));

/** Shows the picture without its look until the key or the button is released. Nothing of it is ever saved. */
export function compareWhileHeld(): void {
  const ids = comparable();
  if (!ids.length || useComparing.getState().on || useEditor.getState().gesture) return;
  begin('Compare', { temporary: true });
  update((p) => withoutLook(p, ids));
  useComparing.setState({ on: true });
  const off = new AbortController();
  const stop = () => {
    off.abort();
    useComparing.setState({ on: false });
    if (useEditor.getState().gesture?.temporary) cancel();
  };
  for (const type of ['keyup', 'pointerup', 'pointercancel', 'blur'] as const) window.addEventListener(type, stop, { signal: off.signal, capture: true });
}
