// Which dialogs are open and other passing state of the window.

import { create } from 'zustand';

export type DialogName = 'export' | 'projects' | 'help' | 'palette' | 'silence' | 'record' | 'trim';

export interface MenuItem {
  label: string;
  hint?: string;
  run?: () => void;
  disabled?: boolean;
  danger?: boolean;
  checked?: boolean;
  separator?: boolean;
}

interface Ui {
  dialog: DialogName | null;
  /** What the dialog is about (a media id, for example). */
  subject: string | null;
  menu: { x: number; y: number; items: MenuItem[] } | null;
  /** Title being typed directly on the picture. */
  editingTitle: string | null;
  fullscreen: boolean;
  /** Set by the timeline, which knows its own width. */
  fitTimeline: () => void;
  open: (dialog: DialogName, subject?: string) => void;
  close: () => void;
  showMenu: (x: number, y: number, items: MenuItem[]) => void;
  hideMenu: () => void;
  editTitle: (id: string | null) => void;
  toggleFullscreen: () => void;
}

export const useUi = create<Ui>((set, get) => ({
  dialog: null,
  subject: null,
  menu: null,
  editingTitle: null,
  fullscreen: false,
  fitTimeline: () => {},
  open: (dialog, subject) => set({ dialog, subject: subject ?? null, menu: null }),
  close: () => set({ dialog: null, subject: null }),
  showMenu: (x, y, items) => set({ menu: { x, y, items } }),
  hideMenu: () => set({ menu: null }),
  editTitle: (id) => set({ editingTitle: id }),
  toggleFullscreen: () => set({ fullscreen: !get().fullscreen }),
}));
