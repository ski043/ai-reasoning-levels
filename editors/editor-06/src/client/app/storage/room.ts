// Watches the room on the disk of the server, so that nobody hears about it from a failed import or export.
import type { StorageInfo } from '@shared/types';
import { api } from '../../state/api';
import { isExportOver, notify, useEditor } from '../../state/store';
import { openDialog } from '../dialog-state';
import { fileSize } from '../words';

/** Bytes. Each step is said once, until there is more room again. */
const STEPS = [5e9, 2e9, 0.5e9];
const EVERY = 5 * 60_000, SOON = 5000;

/** How many of the steps the free room is below. */
export const stepOf = (free: number): number => STEPS.filter((s) => free < s).length;
let told = 0;

export function noteRoom({ free }: Pick<StorageInfo, 'free'>): void {
  const step = stepOf(free);
  if (step > told) {
    notify({
      kind: step > 1 ? 'error' : 'info', key: 'room', text: `Only ${fileSize(free)} are free on the disk where Rushes keeps your files.`,
      action: { label: 'See what takes the room', run: () => openDialog('storage') },
    });
  }
  told = step;
}

export function watchRoom(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    clearTimeout(timer);
    timer = setTimeout(look, EVERY);
    // Without an answer there are other messages.
    if (!document.hidden) api.storage().then(noteRoom, () => {});
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(look, SOON); };
  // Imports and exports are what takes the room.
  const stop = useEditor.subscribe((s, before) => {
    if (s.mediaOrder.length > before.mediaOrder.length) soon();
    else if (s.exports !== before.exports && Object.values(s.exports).some((j) => isExportOver(j) && before.exports[j.id] && !isExportOver(before.exports[j.id]))) soon();
  });
  soon();
  return () => { clearTimeout(timer); stop(); };
}
