// What the canvas controller shows through React: track headers, the context menu and the
// inline text field.
import { create } from 'zustand';
import type { ComponentType } from 'react';
import type { Lane } from './layout.ts';

export interface MenuItem {
  label?: string;
  icon?: ComponentType<{ size?: number }>;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
  separator?: boolean;
  onSelect?: () => void;
  submenu?: MenuItem[];
}

export interface Menu {
  /** viewport coordinates */
  x: number;
  y: number;
  items: MenuItem[];
}

export interface InlineEditor {
  /** in coordinates of the stage */
  x: number;
  y: number;
  width: number;
  value: string;
  label: string;
  multiline: boolean;
  commit: (value: string) => void;
}

export interface TimelineUI {
  lanes: Lane[];
  /** screen y (within the stage) of row coordinate 0 */
  offsetY: number;
  menu: Menu | null;
  editor: InlineEditor | null;
}

export const useTimelineUI = create<TimelineUI>()(() => ({ lanes: [], offsetY: 0, menu: null, editor: null }));

export const openMenu = (x: number, y: number, items: MenuItem[]) => useTimelineUI.setState({ menu: { x, y, items }, editor: null });
export const closeMenu = () => {
  if (useTimelineUI.getState().menu) useTimelineUI.setState({ menu: null });
};
export const openEditor = (editor: InlineEditor) => useTimelineUI.setState({ editor, menu: null });
export const closeEditor = () => {
  if (useTimelineUI.getState().editor) useTimelineUI.setState({ editor: null });
};
