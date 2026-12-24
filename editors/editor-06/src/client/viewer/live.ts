// What only the picture on the stage knows for a moment: guide lines, the readout next to the pointer, the item under
// it. Changes many times a second, so it is painted and never goes through React.
import type { Box, Point } from './geometry';
import type { Guide } from './snap';

interface Live {
  hover: string | null;
  guides: Guide[];
  readout: { text: string; at: Point } | null;
  /** Wrap width of the title being changed, as a box in the picture. */
  wrap: Box | null;
  /** Something is held over the picture: where it would go, or the item it would go onto. */
  drop: { label: string; at: Point | null; box: Box | null } | null;
}
const NOTHING: Live = { hover: null, guides: [], readout: null, wrap: null, drop: null };
export const live: Live = { ...NOTHING };

const after = new Set<() => void>();
/** For things that float over the picture and follow it: called whenever the stage was painted. */
export const afterPaint = (fn: () => void): (() => void) => { after.add(fn); return () => { after.delete(fn); }; };
export const painted = (): void => after.forEach((fn) => fn());

let paint: (() => void) | null = null;
/** Paints the handles again before the next screen refresh. */
export const repaint = (): void => paint?.();
export const setPainter = (fn: (() => void) | null): void => { paint = fn; };

export function show(patch: Partial<Live>): void {
  Object.assign(live, patch);
  repaint();
}
