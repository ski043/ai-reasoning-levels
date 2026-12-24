// Which dialog is open. One at a time; opening another one replaces it.
import { create } from 'zustand';
import { player } from '../engine/player';
import { closePopovers } from '../ui';

export type DialogId = 'export' | 'commands' | 'shortcuts' | 'versions' | 'project-settings' | 'preferences' | 'storage' | 'paste-attributes' | 'help' | 'about' | 'new-project';

interface DialogState {
  /** Stays after closing, so the dialog can fade out. */
  id: DialogId | null;
  open: boolean;
  /** What to show first, for example the id of an export. */
  about?: string;
  /** Counts openings: each one starts with fresh state. */
  turn: number;
}
export const useDialogs = create<DialogState>()(() => ({ id: null, open: false, turn: 0 }));

export function openDialog(id: DialogId, about?: string): void {
  closePopovers();
  // Nobody watches the video behind a window, and a finished export may play in it. The command search is over in a moment.
  if (id !== 'commands') player.pause();
  useDialogs.setState((s) => ({ id, about, open: true, turn: s.turn + 1 }));
}
export const closeDialog = (): void => useDialogs.setState({ open: false });

export interface DialogPartProps { open: boolean; onClose(): void }
