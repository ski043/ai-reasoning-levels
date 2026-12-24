// What is being dragged from a panel. The browser only reveals drag data on
// drop, so the panels record it here for the timeline and preview to read.
import type { TransitionType } from '../../shared/model.ts';

export type Dragged =
  | { kind: 'media'; id: string }
  | { kind: 'title'; preset: string }
  | { kind: 'transition'; type: TransitionType };

export const DRAG_TYPE = 'application/x-cutwright';

let current: Dragged | null = null;

export const dragged = () => current;

export function startDrag(e: React.DragEvent, item: Dragged): void {
  current = item;
  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item));
  e.dataTransfer.effectAllowed = 'copy';
  window.addEventListener('dragend', () => (current = null), { once: true });
}

export const hasFiles = (e: React.DragEvent | DragEvent) => !!e.dataTransfer?.types.includes('Files');
export const hasItem = (e: React.DragEvent | DragEvent) => !!e.dataTransfer?.types.includes(DRAG_TYPE);
