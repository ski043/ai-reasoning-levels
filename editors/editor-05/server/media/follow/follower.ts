import { agree, detail, fillLevels, Flow, newLevels, type Similar } from '../flow.ts';
import { Appearance } from './appearance.ts';
import { front, invert, WAYS, type Box, type Picture, type Spot } from './picture.ts';
import { ALL, better, PARTS, Portrait, type Match } from './portrait.ts';

/**
 * Follows one thing through a video: a face, a car, a sign. Three measurements
 * complete each other:
 *
 * - `Appearance` has learned how the thing and its surroundings look. It finds
 *   it again after a quick movement, and notices when it cannot be seen.
 * - Points on it tell precisely how it moved, turned and grew since the last
 *   picture.
 * - `Portrait`s, how it looked in earlier pictures, keep small errors from
 *   adding up.
 */

export interface Step extends Spot {
  /** How sure it is, 0..1. Zero while it cannot be seen. */
  sure: number;
}

/** From here on it looks enough like the same thing to learn from it. */
const SURE = 0.3;
const PORTRAITS = 6;
const EVERY: Uint8Array = new Uint8Array(ALL).fill(1);

export class Follower {
  private readonly width: number;
  private readonly height: number;
  private readonly box: Box;
  private readonly rate: number;
  private readonly appearance: Appearance;
  private readonly flow = new Flow();
  private portraits: Portrait[] = [];
  private fit = 0;
  private strange = 0;
  /** Parts that nothing stands in front of. */
  private parts = EVERY;
  /** It moves like something flat, so there is no need to think of it as round. */
  private flat = true;
  private before: Picture;
  private now: Picture;
  private spot: Spot;
  private speed = { x: 0, y: 0 };
  private count = 0;
  /** Where it was when it could be seen well, and how it moved. */
  private good: { spot: Spot; speed: { x: number; y: number }; count: number };
  /** How much it usually looks like what was learned. */
  private usual = 0.5;
  /** Pictures since it was seen last. */
  private missed = 0;
  /** It went out of the picture. */
  gone = false;

  /** `fps` pictures come per second. */
  constructor(width: number, height: number, box: Box, fps: number) {
    this.width = width;
    this.height = height;
    this.box = box;
    this.rate = Math.min(0.05, 0.6 / fps);
    this.spot = { x: box.x + box.w / 2 - 0.5, y: box.y + box.h / 2 - 0.5, size: 1, turn: 0 };
    this.good = { spot: this.spot, speed: this.speed, count: 1 };
    this.appearance = new Appearance(box);
    const picture = (): Picture => ({ number: 0, width, height, levels: newLevels(width, height, 4), u: new Uint8Array(0), v: new Uint8Array(0) });
    this.before = picture();
    this.now = picture();
  }

  /** Bytes of one picture: brightness, then both colours at half the size. */
  static bytes = (width: number, height: number): number => width * height + 2 * (width >> 1) * (height >> 1);

  next(data: Uint8Array): Step {
    [this.before, this.now] = [this.now, this.before];
    const { now, width, height } = this;
    const [luma, chroma] = [width * height, (width >> 1) * (height >> 1)];
    fillLevels(now.levels, data);
    now.u = data.subarray(luma, luma + chroma);
    now.v = data.subarray(luma + chroma, luma + 2 * chroma);
    now.number = ++this.count;
    if (this.count === 1) return this.begin();

    const seen = this.gone ? null : this.missed === 0 ? this.follow() : this.search();
    if (!seen) {
      if (this.missed++ === 0) this.gone = this.inside(this.spot) < 0.4;
      return { ...this.spot, sure: 0 };
    }
    const { spot, like } = seen;
    const share = this.missed === 0 ? 0.4 : 0;
    this.speed = { x: (1 - share) * this.speed.x + share * (spot.x - this.spot.x), y: (1 - share) * this.speed.y + share * (spot.y - this.spot.y) };
    this.missed = 0;
    this.spot = spot;
    if (this.parts === EVERY && like > this.usual * 0.75) this.good = { spot, speed: this.speed, count: this.count };
    return { ...spot, sure: Math.min(1, like) };
  }

  private begin(): Step {
    const { now, spot, appearance } = this;
    appearance.learn(now, spot, 1);
    // A little practice with small turns and changes in size.
    for (const [size, turn] of [[1.06, 0], [0.94, 0], [1, 0.09], [1, -0.09]]) appearance.learn(now, { ...spot, size, turn }, 0.12);
    this.portraits = [new Portrait(now, spot, this.box)];
    return { ...spot, sure: 1 };
  }

  /** The part of it that lies within the picture. */
  private inside({ x, y, size }: Spot): number {
    const [w, h] = [this.box.w * size, this.box.h * size];
    const part = (at: number, length: number, most: number) => Math.max(0, Math.min(most, at + length / 2) - Math.max(0, at - length / 2)) / length;
    return part(x, w, this.width) * part(y, h, this.height);
  }

  private follow(): { spot: Spot; like: number } | null {
    const { appearance, now, speed } = this;
    const guess = { ...this.spot, x: this.spot.x + speed.x, y: this.spot.y + speed.y };
    let coarse = appearance.find(now, guess);
    if (coarse.like < SURE) {
      // It may have stopped, or gone off in another direction.
      const reach = 0.55 * Math.sqrt(this.box.w * this.box.h) * this.spot.size;
      for (const [x, y] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const other = appearance.find(now, { ...this.spot, x: this.spot.x + x * reach, y: this.spot.y + y * reach });
        if (other.like > coarse.like * 1.15) coarse = other;
      }
    }
    const moved = this.points(coarse.x - this.spot.x, coarse.y - this.spot.y, coarse.like) ?? { ...this.spot, x: coarse.x, y: coarse.y };
    if (this.inside(moved) < 0.25) return null;
    return this.settle(moved, this.compare(moved));
  }

  /** Makes a spot exact, and learns from it. Null if it is not there. */
  private settle(near: Spot, known: Match | null): { spot: Spot; like: number } | null {
    const { appearance, now, box } = this;
    let spot = known?.spot ?? near;
    if (!this.flat) spot = appearance.anchor(now, spot);
    const check = appearance.find(now, spot);
    if (!known && check.like < Math.max(0.16, this.usual * 0.4)) return null;
    if (!known && check.like > SURE) {
      // Without a comparison the learned look keeps it from drifting away.
      const far = Math.hypot(check.x - spot.x, check.y - spot.y) > 0.2 * Math.sqrt(box.w * box.h) * spot.size;
      const pull = far ? 0.7 : 0.12;
      spot = { ...spot, x: spot.x + (check.x - spot.x) * pull, y: spot.y + (check.y - spot.y) * pull };
    }
    const covered = !!known && known.open < 0.8;
    this.parts = covered ? known.parts : EVERY;
    if (check.like > SURE && !covered) {
      appearance.learn(now, spot, this.rate, this.rate * 0.05);
      this.usual += (check.like - this.usual) * 0.05;
    }
    if (known && (known.open >= 0.6 || known.like > 0.9)) this.strange = 0;
    else if (check.like > SURE && ++this.strange >= 3) {
      // It looks different by now. This is how it looks from here on.
      this.strange = 0;
      if (this.portraits.length >= PORTRAITS) this.portraits.splice(1, 1);
      this.portraits.push(new Portrait(now, spot, box));
      this.fit = this.portraits.length - 1;
    }
    return { spot, like: Math.max(check.like, known ? SURE : 0) };
  }

  /** Movement of the thing since the last picture, told by points on it. */
  private points(dx: number, dy: number, like: number): Spot | null {
    const { flow, before, now, box, spot, width, height, parts } = this;
    const [cos, sin] = [Math.cos(spot.turn), Math.sin(spot.turn)];
    const [rx, ry] = [(box.w * spot.size) / 2, (box.h * spot.size) / 2];
    const [ex, ey] = [Math.hypot(rx * cos, ry * sin), Math.hypot(rx * sin, ry * cos)];
    const side = Math.sqrt(rx * ry) * 2;
    const top = side > 90 ? 2 : 1;
    const level = before.levels[0];
    const field = Math.max(4, Math.sqrt((4 * ex * ey) / 90));
    const stride = field > 12 ? 2 : 1;
    const pairs: number[] = [];
    const worth: number[] = [];
    let tried = 0;
    for (let fy = spot.y - ey; fy < spot.y + ey; fy += field) {
      for (let fx = spot.x - ex; fx < spot.x + ex; fx += field) {
        let best = { x: 0, y: 0, strength: 0 };
        for (let y = Math.max(3, Math.round(fy)); y < Math.min(height - 3, fy + field); y += stride) {
          for (let x = Math.max(3, Math.round(fx)); x < Math.min(width - 3, fx + field); x += stride) {
            const [ox, oy] = [x - spot.x, y - spot.y];
            const [u, v] = [(ox * cos + oy * sin) / rx, (oy * cos - ox * sin) / ry];
            if (u * u + v * v > 0.92 || !parts[Math.floor((v + 1) * 0.5 * PARTS) * PARTS + Math.floor((u + 1) * 0.5 * PARTS)]) continue;
            const strength = detail(level, x, y);
            if (strength > best.strength) best = { x, y, strength };
          }
        }
        if (best.strength < 60) continue;
        tried++;
        const { x, y } = best;
        const error = flow.find(before.levels, now.levels, x, y, top, dx, dy);
        const [qx, qy] = [x + flow.vx, y + flow.vy];
        if (!(error < 16) || qx < 2 || qy < 2 || qx > width - 3 || qy > height - 3) continue;
        // Whoever goes back from there has to arrive where it began.
        const back = flow.find(now.levels, before.levels, qx, qy, top, x - qx, y - qy);
        if (!(back < 16) || Math.hypot(qx + flow.vx - x, qy + flow.vy - y) > 0.8) continue;
        pairs.push(x - spot.x, y - spot.y, qx - spot.x, qy - spot.y);
        // Nobody draws a box exactly. What is in the middle surely belongs to the thing.
        worth.push(0.25 + front(((x - spot.x) * cos + (y - spot.y) * sin) / rx, ((y - spot.y) * cos - (x - spot.x) * sin) / ry));
      }
    }
    if (tried < 6) return null;
    const found = agree(Float64Array.from(pairs), { least: 6, part: 0.4, spread: side * 0.25, bend: 0.14 }, worth);
    if (!found || found.count < tried * 0.25) return null;
    // If most points belong to what is behind, the learned look knows better.
    if (like > SURE && Math.hypot(found.tx - dx, found.ty - dy) > side * 0.2 && found.count < tried * 0.75) return null;
    const { a, b, tx, ty } = this.flat ? found : this.round(pairs, found);
    return { x: spot.x + tx, y: spot.y + ty, size: spot.size * Math.hypot(a, b), turn: spot.turn + Math.atan2(b, a) };
  }

  /**
   * The same movement once more, but the middle may move against the edge. Otherwise it would look
   * as if a head that turns to the side were tilted.
   */
  private round(pairs: readonly number[], { a, b, tx, ty }: Similar): Similar {
    const { box, spot } = this;
    const [cos, sin] = [Math.cos(spot.turn), Math.sin(spot.turn)];
    const [rx, ry] = [(box.w * spot.size) / 2, (box.h * spot.size) / 2];
    const p = [tx, ty, a - 1, b, 0, 0];
    for (const reach of [1.2, 0.8, 0.6]) {
      const h = new Float64Array(WAYS * WAYS);
      const g = new Float64Array(WAYS);
      let sum = 0;
      for (let i = 0; i < pairs.length; i += 4) {
        const [x, y] = [pairs[i], pairs[i + 1]];
        const d = front((x * cos + y * sin) / rx, (y * cos - x * sin) / ry);
        const [mx, my] = [pairs[i + 2] - x, pairs[i + 3] - y];
        const ex = p[0] + p[2] * x - p[3] * y + p[4] * d - mx;
        const ey = p[1] + p[2] * y + p[3] * x + p[5] * d - my;
        const u = (ex * ex + ey * ey) / (reach * reach);
        if (u >= 1) continue;
        const w = (1 - u) ** 2;
        sum += w;
        const [jx, jy] = [[1, 0, x, -y, d, 0], [0, 1, y, x, 0, d]];
        for (let j = 0; j < WAYS; j++) {
          g[j] += w * (jx[j] * mx + jy[j] * my);
          for (let k = 0; k < WAYS; k++) h[j * WAYS + k] += w * (jx[j] * jx[k] + jy[j] * jy[k]);
        }
      }
      if (sum < 8) break;
      for (const k of [4, 5]) h[k * (WAYS + 1)] += sum * 0.004;
      const inverse = invert(h, WAYS);
      if (!inverse) break;
      for (let j = 0; j < WAYS; j++) { p[j] = 0; for (let k = 0; k < WAYS; k++) p[j] += g[k] * inverse[j * WAYS + k]; }
    }
    return { a: 1 + p[2], b: p[3], tx: p[0], ty: p[1] };
  }

  /** Corrects a spot with how the thing looked before. The oldest picture counts most, because it cannot have drifted. */
  private compare(from: Spot, wide = 1): Match | null {
    const { portraits, now, box } = this;
    const side = Math.sqrt(box.w * box.h) * from.size;
    let best: (Match & { n: number }) | null = null;
    for (const n of new Set([0, this.fit, portraits.length - 1])) {
      const plain = portraits[n].match(now, from, this.parts, true);
      const flat = !!plain && plain.open >= 0.6 && plain.like > 0.9;
      const found = flat ? plain : better(plain, portraits[n].match(now, from, this.parts, false));
      // If only a part looks the same, it has to do so clearly. Something stands in front of the rest then.
      if (!found || found.open < 0.3 || found.like < (found.open < 0.6 ? 0.92 : 0.8)) continue;
      if (n === 0) this.flat = flat || (found === plain && found.open < 0.6);
      const { spot } = found;
      if (Math.hypot(spot.x - from.x, spot.y - from.y) > side * 0.16 * wide || Math.abs(Math.log(spot.size / from.size)) > 0.16 * wide || Math.abs(spot.turn - from.turn) > 0.22 * wide) continue;
      if (!best || found.like * found.open > best.like * best.open + 0.05) best = { ...found, n };
      if (found.like * found.open > 0.65) break;
    }
    if (!best) { this.flat = false; return null; }
    this.fit = best.n;
    const { spot } = best;
    // Not all at once, so that nothing jumps. The turn is only sure while it looks like in the beginning.
    const pull = 0.4;
    return {
      ...best, spot: {
        x: from.x + (spot.x - from.x) * pull, y: from.y + (spot.y - from.y) * pull,
        size: from.size * (spot.size / from.size) ** pull, turn: from.turn + (best.n === 0 && this.flat ? (spot.turn - from.turn) * pull : 0),
      },
    };
  }

  /** Looks around the place where it was seen last. */
  private search(): { spot: Spot; like: number } | null {
    const { appearance, now, box, good: { spot, speed, count } } = this;
    const missed = this.count - count;
    this.parts = EVERY;
    const side = Math.sqrt(box.w * box.h) * spot.size;
    // It may have gone on behind something, or stopped there.
    const reach = Math.min(3, 1 + missed / 10);
    let best: { x: number; y: number; like: number } | null = null;
    for (let i = 0; i < 10; i++) {
      // Every time at other places.
      const angle = (missed * 10 + i) * 2.39996;
      const far = i < 2 ? 0 : side * 0.6 * reach * Math.sqrt((i - 1) / 9);
      const on = i % 2 === 0 ? missed : 0;
      const at = { ...spot, x: spot.x + speed.x * on + Math.cos(angle) * far, y: spot.y + speed.y * on + Math.sin(angle) * far };
      if (at.x < -side / 2 || at.y < -side / 2 || at.x > this.width + side / 2 || at.y > this.height + side / 2) continue;
      const found = appearance.find(now, at);
      if (!best || found.like > best.like) best = found;
    }
    if (!best || best.like < this.usual * 0.4) return null;
    const again = appearance.find(now, { ...spot, x: best.x, y: best.y });
    const place = { ...spot, x: again.x, y: again.y };
    const known = this.compare(place, 1.5);
    const sure = known && known.open > 0.6 && known.like > 0.85 ? 0.5 : 0.85;
    if (again.like < Math.max(SURE, this.usual * sure)) return null;
    this.speed = speed;
    return this.settle(place, known);
  }
}
