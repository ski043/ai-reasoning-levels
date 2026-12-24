// Where the sound of items with a speed curve comes from. An item without one runs at one speed and needs no path.
import { itemLength, legsIn, type Played } from '../speed';
import { SAMPLE_RATE } from './base';

/** From timeline sample `n` on: the (mirrored) file sample that is heard there, the speed, and its change per sample. */
interface Leg { n: number; m: number; speed: number; gain: number }

/** What a path is made of: an item with its place on the timeline. */
export type Laid = Played & { start: number };

/** The first (mirrored) file sample of an item. */
const beginOf = (it: Laid) => (it.reverse ? -it.out : it.in) * SAMPLE_RATE;

/**
 * The way through a file of one item or of several that go on where the one before stops, such as the pieces of a clip
 * that was split. Outside of them it goes on at the speed of the nearest edge.
 */
export class Path {
  readonly from: number;
  readonly to: number;
  readonly slowest: number;
  readonly fastest: number;
  private readonly legs: Leg[] = [];
  /** The leg that was used last: whoever asks, usually asks for the next sample. */
  private recent = 0;

  constructor(items: readonly Laid[]) {
    let speed = 1;
    for (const it of items) {
      const start = it.start * SAMPLE_RATE, points = legsIn(it);
      // Tiny steps between two pieces come from rounding.
      const origin = this.legs.length ? this.at(start) : beginOf(it);
      for (let i = 0; i + 1 < points.length; i++) {
        const a = points[i], b = points[i + 1], length = (b.local - a.local) * SAMPLE_RATE;
        this.legs.push({ n: start + a.local * SAMPLE_RATE, m: origin + a.played * SAMPLE_RATE, speed: a.speed, gain: length > 0 ? (b.speed - a.speed) / length : 0 });
        speed = b.speed;
      }
    }
    const last = items[items.length - 1];
    this.from = this.legs[0].n;
    this.to = (last.start + itemLength(last)) * SAMPLE_RATE;
    this.legs.push({ n: this.to, m: this.at(this.to), speed, gain: 0 });
    const speeds = this.legs.map((l) => l.speed);
    this.slowest = Math.min(...speeds);
    this.fastest = Math.max(...speeds);
  }

  private leg(n: number): Leg {
    const { legs } = this;
    let i = this.recent;
    if (!(legs[i].n <= n && (i + 1 === legs.length || n < legs[i + 1].n))) {
      let lo = 0, hi = legs.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (legs[mid].n <= n) lo = mid; else hi = mid - 1; }
      this.recent = i = lo;
    }
    return legs[i];
  }

  /** The (mirrored) file sample heard at timeline sample `n`. */
  at(n: number): number {
    const l = this.leg(n), t = n - l.n;
    return t < 0 ? l.m + t * l.speed : l.m + t * (l.speed + (l.gain * t) / 2);
  }
  /** File samples per timeline sample at `n`. */
  speedAt(n: number): number {
    const l = this.leg(n);
    return l.speed + l.gain * Math.max(0, n - l.n);
  }
  /** The timeline sample at which (mirrored) file sample `m` is heard. */
  when(m: number): number {
    const { legs } = this;
    let lo = 0, hi = legs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (legs[mid].m <= m) lo = mid; else hi = mid - 1; }
    const l = legs[lo], x = m - l.m;
    return l.n + (x < 0 ? x / l.speed : (2 * x) / (l.speed + Math.sqrt(l.speed * l.speed + 2 * l.gain * x)));
  }

  /** As far as `this` reaches, `other` plays the same. */
  isLike(other: Path): boolean {
    const knots = [this.from, this.to, ...[...this.legs, ...other.legs].map((l) => l.n).filter((n) => n > this.from && n < this.to)].sort((a, b) => a - b);
    const same = (n: number) => Math.abs(this.at(n) - other.at(n)) < 1.01 * Math.max(1, this.speedAt(n));
    return knots.every((n, i) => same(n) && (i === 0 || same((n + knots[i - 1]) / 2)));
  }

  /** `next` begins where the last item stops, on the timeline and in the file. */
  static goesOn(before: Laid, next: Laid): boolean {
    const end = before.start + itemLength(before), file = (before.reverse ? -before.in : before.out) * SAMPLE_RATE;
    return Math.abs(end - next.start) * SAMPLE_RATE < 1 && Math.abs(beginOf(next) - file) < 1.01;
  }
}
