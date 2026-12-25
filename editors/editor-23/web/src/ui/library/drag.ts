// What the timeline receives when something is dragged out of the library.
import type { Shape, Title, TransitionType } from '../../../../shared/types.ts';

export type DragPayload =
  /** `ids`: several files dragged at once, in the order they are to be added; `id` is the first */
  | { kind: 'media'; id: string; ids?: string[] }
  | { kind: 'title'; title: Partial<Title> }
  | { kind: 'shape'; shape: Partial<Shape> }
  | { kind: 'transition'; type: TransitionType };

export function startDrag(e: React.DragEvent, payload: DragPayload): void {
  e.dataTransfer.setData('application/x-reelsmith', JSON.stringify(payload));
  e.dataTransfer.setData(`application/x-reelsmith-${payload.kind}`, '');
  e.dataTransfer.effectAllowed = 'copy';
}
