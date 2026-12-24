import type { Effect, Title } from '../../../shared/types.ts'
import type { MediaItem } from '../../../shared/types.ts'

/** What is being dragged out of a panel. Browsers hide the data until the drop, so it is kept here. */
export type Dragged =
  | { kind: 'media'; items: { m: MediaItem; from?: number; to?: number }[] }
  | { kind: 'title'; title: Partial<Title>; dur?: number }
  | { kind: 'shape'; shape: string }
  | { kind: 'transition'; type: string }
  | { kind: 'effect'; effect: Partial<Effect> }
export const drag: { now: Dragged | null } = { now: null }
export function dragProps(make: () => Dragged) {
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent) => { drag.now = make(); e.dataTransfer.setData('application/x-kerf', '1'); e.dataTransfer.effectAllowed = 'copyMove' },
    onDragEnd: () => { drag.now = null },
  }
}
