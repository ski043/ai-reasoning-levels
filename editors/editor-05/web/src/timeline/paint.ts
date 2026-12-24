/**
 * Draws the small pictures and waves of the clips without holding up the page. What does not
 * fit into this picture of the screen is drawn with the next ones, the oldest wish first.
 */

/** Milliseconds per picture of the screen. */
const BUDGET = 6;

const late = new Map<object, () => void>();
let spent = 0;
let request = 0;

function timed(draw: () => void): void {
  const start = performance.now();
  draw();
  spent += performance.now() - start;
}

function turn(): void {
  request = 0;
  spent = 0;
  for (const [key, draw] of late) {
    if (spent > BUDGET) break;
    late.delete(key);
    timed(draw);
  }
  if (late.size > 0 || spent > 0) request = requestAnimationFrame(turn);
}

/** Draws now or a little later. Of several wishes with the same key only the last one is drawn. */
export function paint(key: object, draw: () => void): void {
  if (spent < BUDGET && !late.has(key)) timed(draw);
  else late.set(key, draw);
  request ||= requestAnimationFrame(turn);
}

export const unpaint = (key: object): void => { late.delete(key); };
