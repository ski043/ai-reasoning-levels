import { agree, detail, fillLevels, Flow, newLevels, type Level } from './flow.ts';

/**
 * Measures how the camera moved between two pictures. Well visible points are
 * followed from one picture to the next, and the movement most of them agree
 * on is the one of the camera.
 */

export interface Movement {
  /** Movement of the picture around its middle, in parts of its height. */
  dx: number;
  dy: number;
  /** Radians, clockwise. */
  turn: number;
  /** Natural logarithm of the change in size. */
  zoom: number;
}

const LEVELS = 4;
/** So many points are followed. */
const FIELDS = 144;
const NONE: Readonly<Movement> = { dx: 0, dy: 0, turn: 0, zoom: 0 };

export class Tracker {
  readonly width: number;
  readonly height: number;
  private before: Level[];
  private now: Level[];
  private started = false;
  private readonly columns: number;
  private readonly rows: number;
  private readonly flow = new Flow();

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    const field = Math.sqrt((width * height) / FIELDS);
    this.columns = Math.max(1, Math.round(width / field));
    this.rows = Math.max(1, Math.round(height / field));
    this.before = newLevels(width, height, LEVELS);
    this.now = newLevels(width, height, LEVELS);
  }

  /** Takes the next picture (brightness only) and tells how it moved since the last one. */
  next(gray: Uint8Array): Movement {
    [this.before, this.now] = [this.now, this.before];
    fillLevels(this.now, gray);
    if (!this.started) { this.started = true; return { ...NONE }; }
    // At a cut, or if everything moves on its own, the camera counts as still.
    const found = agree(this.follow(this.points()), { least: 8, part: 0.3, spread: 30, bend: 0.2 });
    if (!found) return { ...NONE };
    const { a, b, tx, ty } = found;
    return { dx: tx / this.height, dy: ty / this.height, turn: Math.atan2(b, a), zoom: Math.log(Math.hypot(a, b)) };
  }

  /** The best visible place of every field of a grid. */
  private points(): { x: number; y: number }[] {
    const { columns, rows } = this;
    const half = this.before[1];
    const { w, h } = half;
    const found: { x: number; y: number }[] = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const [x0, x1] = [Math.max(5, Math.floor((column * w) / columns)), Math.min(w - 6, Math.floor(((column + 1) * w) / columns))];
        const [y0, y1] = [Math.max(5, Math.floor((row * h) / rows)), Math.min(h - 6, Math.floor(((row + 1) * h) / rows))];
        let best = { x: 0, y: 0, strength: 0 };
        for (let y = y0; y < y1; y += 2) {
          for (let x = x0; x < x1; x += 2) {
            const strength = detail(half, x, y);
            if (strength > best.strength) best = { x: x * 2 + 0.5, y: y * 2 + 0.5, strength };
          }
        }
        if (best.strength > 12) found.push(best);
      }
    }
    return found;
  }

  /** Where the points are in the new picture, everything counted from the middle. */
  private follow(points: { x: number; y: number }[]): Float64Array {
    const { flow, before, now, width, height } = this;
    const [mx, my] = [width / 2 - 0.5, height / 2 - 0.5];
    const pairs: number[] = [];
    for (const { x, y } of points) {
      const error = flow.find(before, now, x, y, LEVELS - 1);
      const [qx, qy] = [x + flow.vx, y + flow.vy];
      if (error < 14 && qx > 2 && qy > 2 && qx < width - 3 && qy < height - 3) pairs.push(x - mx, y - my, qx - mx, qy - my);
    }
    return Float64Array.from(pairs);
  }
}
