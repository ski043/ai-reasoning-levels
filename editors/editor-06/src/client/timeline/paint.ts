// Draws the pictures and waveforms of items, a little per frame, so scrolling and zooming never wait for them. Until its
// turn comes, a canvas shows its old content stretched to the new scale.

export interface Painting {
  /** File whose arrival makes a new drawing necessary. */
  mediaId: string | null;
  /** 0 comes first, higher numbers when there is time. */
  urgency(): number;
  paint(): void;
}

/** ms per frame; the rest belongs to the browser and to React. What is in sight and still empty may take longer. */
const BUDGET = 6, FIRST = 14;
const all = new Set<Painting>(), waiting = new Set<Painting>();
let frame = 0;

function run(): void {
  frame = 0;
  const begin = performance.now(), queue = [...waiting].map((p) => ({ p, u: p.urgency() })).sort((a, b) => a.u - b.u);
  for (const { p, u } of queue) {
    if (performance.now() - begin > (u > 0 ? BUDGET : FIRST)) break;
    waiting.delete(p);
    p.paint();
  }
  if (waiting.size) frame = requestAnimationFrame(run);
}

export function repaint(p: Painting): void {
  waiting.add(p);
  frame ||= requestAnimationFrame(run);
}
/** Registers something to be drawn. Returns a function that takes it out. */
export function addPainting(p: Painting): () => void {
  all.add(p);
  repaint(p);
  return () => { all.delete(p); waiting.delete(p); };
}
export const repaintMedia = (mediaId: string): void => all.forEach((p) => { if (p.mediaId === mediaId) repaint(p); });
/** For tests: nothing is left to draw. */
export const isPainted = (): boolean => !waiting.size;

const STEP = 128;
/**
 * An empty canvas of at least this size. New memory for a canvas takes longer than drawing on it, so it grows in steps.
 * It is kept in main memory: these canvases are many, small, and drawn with thousands of tiny steps.
 */
export function sized(el: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  const w = Math.ceil(width / STEP) * STEP, h = Math.ceil(height), c = el.getContext('2d', { willReadFrequently: true })!;
  if (el.width !== w || el.height !== h) { el.width = w; el.height = h; } else { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); }
  return c;
}
