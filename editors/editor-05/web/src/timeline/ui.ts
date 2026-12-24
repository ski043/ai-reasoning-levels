import type { Row } from '../edit/model.ts';
import { Store } from '../lib/store.ts';

/** What the timeline shows only while something is being dragged. */

export interface Ghost {
  /** Position of the pointer's copy inside the timeline's content. */
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  hue: string;
  count: number;
}

export interface TimelineUi {
  /** Items that are being moved. They are drawn lighter where they will land. */
  lifted: ReadonlySet<string>;
  ghost: Ghost | null;
  /** Moment that something snapped to. */
  guide: number | null;
  /** Keeps the right side in place while the start of a clip is trimmed. */
  shift: { ids: ReadonlySet<string>; by: number } | null;
  marquee: { x: number; y: number; w: number; h: number } | null;
  /** Row that a file from outside would land on. */
  target: Row | 'new-v' | 'new-a' | null;
  /** Neighbours glide to their new places. */
  gliding: boolean;
  /** Where the blade would cut. */
  blade: { time: number; id: string } | null;
  /** Clip that something from the library would be dropped on. */
  aim: string | null;
  /** Small label next to the pointer, such as the new length. */
  note: { x: number; y: number; text: string } | null;
}

const idle: TimelineUi = { lifted: new Set(), ghost: null, guide: null, shift: null, marquee: null, target: null, gliding: false, blade: null, aim: null, note: null };
export const ui = new Store<TimelineUi>(idle);

let calm = 0;
/** Ends a gesture. Clips still glide into place for a moment. */
export function settleUi(): void {
  ui.set({ ...idle, gliding: true });
  clearTimeout(calm);
  calm = window.setTimeout(() => ui.set({ gliding: false }), 220);
}
export function glide(): void {
  clearTimeout(calm);
  ui.set({ gliding: true });
}
