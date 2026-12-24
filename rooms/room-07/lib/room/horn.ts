import * as THREE from "three";
import type { Life } from "./life.ts";
import { bearing, clamp, ease, lerp, shared, smooth } from "./shared.ts";
import type { Walker } from "./walker.ts";
import type { Whale } from "./whale.ts";

/** Her way round the lighthouse, seen from the window she will look in at: degrees ahead of it, distance, height. */
const COURSE: [number, number, number][] = [
  [-420, 74, 19], [-360, 58, 16], [-300, 45, 12], [-240, 35, 8.6], [-185, 27, 6.4], [-135, 20, 5.0], [-90, 14.8, 4.0], [-50, 11.9, 3.35], [-15, 10.85, 3.0], [0, 10.75, 2.95], [45, 10.8, 3.0],
  [85, 11.6, 3.3], [125, 14.6, 3.6], [165, 21, 3.4], [200, 32, 3.6], [228, 48, 6], [250, 70, 10], [266, 98, 16], [276, 130, 22],
];
const EVERY = 0.25;

/** A curve through the points above, measured out in metres. */
class Course {
  private readonly table: number[] = [];
  /** Distance along the course at which a point stands right before the window. */
  readonly window: number;
  turn = 0;

  constructor() {
    const n = COURSE.length;
    const at = (q: number): [number, number] => {
      let i = 0;
      while (i < n - 2 && COURSE[i + 1][0] < q) i++;
      const [p0, p1, p2, p3] = [COURSE[Math.max(i - 1, 0)], COURSE[i], COURSE[i + 1], COURSE[Math.min(i + 2, n - 1)]];
      const h = p2[0] - p1[0];
      const u = clamp((q - p1[0]) / h);
      const out = [1, 2].map((c) => {
        const m1 = ((p2[c] - p0[c]) / (p2[0] - p0[0])) * h;
        const m2 = ((p3[c] - p1[c]) / (p3[0] - p1[0])) * h;
        return (2 * u ** 3 - 3 * u ** 2 + 1) * p1[c] + (u ** 3 - 2 * u ** 2 + u) * m1 + (3 * u ** 2 - 2 * u ** 3) * p2[c] + (u ** 3 - u ** 2) * m2;
      });
      return out as [number, number];
    };
    const point = (q: number) => { const [r, y] = at(q); const a = (q * Math.PI) / 180; return [r * Math.cos(a), y, -r * Math.sin(a)]; };
    let last = point(COURSE[0][0]);
    this.table.push(...last);
    let gone = 0;
    let next = EVERY;
    let zero = 0;
    for (let q = COURSE[0][0]; q < COURSE[n - 1][0]; q += 0.02) {
      const p = point(q);
      const l = Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]);
      while (gone + l >= next && l > 0) {
        const t = (next - gone) / l;
        this.table.push(lerp(last[0], p[0], t), lerp(last[1], p[1], t), lerp(last[2], p[2], t));
        next += EVERY;
      }
      gone += l;
      last = p;
      if (q <= 0) zero = gone;
    }
    this.window = zero;
  }

  readonly at = (d: number, out: THREE.Vector4) => {
    const most = this.table.length / 3 - 2;
    const k = clamp(d / EVERY, 0, most);
    const i = Math.floor(k);
    const t = d / EVERY - i;
    const g = (c: number) => lerp(this.table[i * 3 + c], this.table[i * 3 + 3 + c], t);
    const x = g(0);
    const z = g(2);
    const cs = Math.cos(this.turn);
    const sn = Math.sin(this.turn);
    out.set(x * cs + z * sn, g(1), -x * sn + z * cs, 0);
  };
}

export type Cue = "horn" | "answer" | "near" | "knock" | "breath" | "song" | "farewell" | "fluke" | "toot" | "over";

const CUES: [number, Cue][] = [[0.25, "horn"], [7.0, "answer"], [14.0, "near"], [21.7, "knock"], [22.4, "breath"], [31.0, "song"], [46.2, "fluke"], [52, "farewell"], [59, "over"]];
const ARRIVE = 21.6;
const LEAVE = 38.2;
const END = 59;

/** What happens after somebody presses the button that says DO NOT SOUND. */
export class Horn {
  /** Seconds since the button was pressed, or -1. */
  time = -1;
  /** What the event does to the great lamp: a factor on the switch, and light of its own. */
  lamp = 1;
  relight = 0;
  shake = 0;
  gloom = 0;
  private readonly course = new Course();
  private chosen = false;
  private toot = -9;
  private swam = 0;

  constructor(
    private readonly whale: Whale,
    private readonly life: Life,
    private readonly walker: Walker,
    private readonly knock: THREE.Vector4,
    private readonly cue: (cue: Cue) => void,
  ) {}

  get running() {
    return this.time >= 0;
  }

  /** Returns false when she is already on her way; then it only gives a short toot. */
  press(): boolean {
    if (this.running) {
      if (this.time > 5 && this.time - this.toot > 2.5) {
        this.toot = this.time;
        this.cue("toot");
      }
      return false;
    }
    this.time = 0;
    this.toot = -9;
    this.chosen = false;
    this.course.turn = this.wanted();
    return true;
  }

  /** The window the guest is looking through, or the nearest one when the lens is in the way. */
  private wanted(): number {
    const p = this.walker.position;
    const own = bearing(p.x, p.z);
    const dx = -Math.sin(this.walker.yaw);
    const dz = -Math.cos(this.walker.yaw);
    const along = -(p.x * dx + p.z * dz);
    const b = p.x * dx + p.z * dz;
    const far = -b + Math.sqrt(Math.max(b * b - (p.x * p.x + p.z * p.z - 25), 0));
    const missed = Math.hypot(p.x + dx * along, p.z + dz * along) > 1.35 || along < 0;
    if (missed && far < 4.2) return bearing(p.x + dx * far, p.z + dz * far);
    return own;
  }

  update(dt: number) {
    if (!this.running) {
      this.lamp = ease(this.lamp, 1, 3, dt);
      this.relight = ease(this.relight, 0, 0.8, dt);
      this.gloom = ease(this.gloom, 0, 1, dt);
      this.shake = 0;
      return;
    }
    const before = this.time;
    this.time += dt;
    const t = this.time;
    for (const [at, cue] of CUES) if (before < at && t >= at) this.cue(cue);
    this.pose(t, dt);
    if (t >= END) {
      this.time = -1;
      this.whale.group.visible = false;
      this.life.fright = 0;
      shared.uRing.value.set(0, 0, 0, 0);
      this.knock.w = 99;
    }
  }

  /** Everything as it stands `t` seconds after the button. */
  pose(t: number, dt: number) {
    const { whale, life, walker, course } = this;
    // The horn itself: two notes, and the room jumps with each.
    const blast = Math.max(smooth(0.25, 0.4, t) * (1 - smooth(2.0, 2.2, t)) * 0.75, smooth(2.15, 2.3, t) * (1 - smooth(3.9, 4.7, t)));
    const toot = Math.max(0, 1 - Math.abs(t - this.toot - 0.5) * 2) * 0.35;
    this.shake = Math.max(blast, toot, 0.42 * smooth(16, 21, t) * (1 - smooth(21.6, 23, t)), 0.5 * smooth(31, 32, t) * (1 - smooth(35.5, 37, t)), 0.36 * smooth(39, 41, t) * (1 - smooth(46.5, 48.5, t)));
    // Two shells of pressure run out through the water.
    const first = t - 0.3;
    const second = t - 2.2;
    if (second > 0) shared.uRing.value.set(5 + second * 15, 1.0 * Math.exp(-second * 0.62), 0, 0);
    else if (first > 0) shared.uRing.value.set(5 + first * 15, 0.8 * Math.exp(-first * 0.62), 0, 0);
    if (t > 45.5 && t < 52) shared.uRing.value.set(5 + (t - 45.5) * 5, 0.8 * smooth(45.5, 46.2, t) * Math.exp(-(t - 46) * 0.7), 0, 0);
    life.fright = smooth(0.3, 0.9, t) * (1 - smooth(6, 15, t)) + 0.9 * smooth(16, 19, t) * (1 - smooth(48, 57, t));

    // The compressor takes what the lamp needs. It comes back when she looks in.
    const flicker = 0.82 + 0.18 * Math.sin(t * 61) * Math.sin(t * 23.7);
    const drop = lerp(1, 0.34 * flicker, smooth(0.25, 0.7, t));
    const dark = lerp(drop, 0.035, smooth(3.9, 5.2, t));
    const back = smooth(23.6, 27.2, t);
    this.lamp = lerp(dark, 1, back);
    this.relight = 0.9 * back * (1 - smooth(40, 47, t));
    this.gloom = smooth(4.2, 7.0, t) * (1 - smooth(23.4, 25.5, t));

    // Where she is.
    const start = course.window - 172;
    const stop = course.window + 8.6;
    const in_ = clamp((t - 5.5) / (ARRIVE - 5.5));
    const hover = clamp((t - ARRIVE) / (LEAVE - ARRIVE));
    let head = lerp(start, stop, 1 - (1 - in_) ** 1.75) + hover * 0.35;
    const gone = Math.max(0, t - LEAVE);
    head += gone < 5 ? 0.45 * gone * gone * (1 + gone * 0.04) : 13.5 + (gone - 5) * 5.75 + 0.2 * (gone - 5) ** 2;
    whale.group.visible = t > 5.5;
    if (t < ARRIVE - 4.5) course.turn += Math.atan2(Math.sin(this.wanted() - course.turn), Math.cos(this.wanted() - course.turn)) * (1 - Math.exp(-0.9 * dt));
    else if (t < LEAVE) {
      // From here on she keeps to the guest: walk round the room, and she comes along.
      const p = walker.camera.position;
      if (Math.hypot(p.x, p.z) > 1.9) {
        const own = bearing(p.x, p.z);
        const off = Math.atan2(Math.sin(own - course.turn), Math.cos(own - course.turn));
        const lazy = Math.sign(off) * Math.max(0, Math.abs(off) - 0.10);
        course.turn += clamp(lazy * 0.9, -0.22, 0.22) * dt * smooth(ARRIVE - 4.5, ARRIVE + 1, t);
      }
    }
    this.swam += dt * (0.55 + 1.5 * (1 - in_) + (gone > 0 ? 1.1 * clamp(gone / 3) : 0));
    whale.lay(course.at, head, this.swam);
    const calm = Math.max(0, 1 - Math.abs(t - 29.6) / 0.95);
    const wink = Math.max(0, 1 - Math.abs(t - this.toot - 1.2) / 0.5);
    const lids = smooth(22.4, 24.6, t) * (1 - smooth(0, 1, calm) * 0.98) * (1 - smooth(0, 1, wink)) * lerp(1, 0.74, smooth(35.8, 37.2, t));
    whale.open = lids;
    whale.smile = smooth(35.4, 37, t);
    whale.pupil = lerp(1.32, 0.80, smooth(24.6, 27.4, t));
    whale.lit = Math.max(this.lamp * shared.uLamp.value, this.relight);
    whale.stars = smooth(6.2, 9.5, t) * lerp(1, 0.16, smooth(24, 27, t) * (1 - smooth(31, 32, t))) * (1 - smooth(54, 59, t));
    whale.song = Math.max(smooth(7, 7.8, t) * (1 - smooth(11, 12.5, t)), smooth(14, 14.8, t) * (1 - smooth(18, 19.5, t)), smooth(31, 31.8, t) * (1 - smooth(35.5, 37, t)), smooth(52, 52.6, t) * (1 - smooth(56, 58, t)));
    whale.look(walker.camera.position, dt);
    if (t > 21.7 && t < 25) {
      const a = course.turn;
      this.knock.set(5.0 * Math.cos(a), 2.5, -5.0 * Math.sin(a), t - 21.7);
    } else if (t > 31.2 && t < 37) {
      const a = course.turn;
      this.knock.set(5.0 * Math.cos(a), 2.2, -5.0 * Math.sin(a), ((t - 31.2) % 1.45) + 0.1);
    } else this.knock.w = 99;

    // Whoever has not found her yet is turned towards her, gently.
    if (!this.chosen && t > ARRIVE - 3.2) {
      if (t > ARRIVE + 1.4 || walker.dragging || walker.away) this.chosen = true;
      else {
        const p = walker.camera.position;
        const e = whale.eyeAt;
        const yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z));
        walker.nudge(yaw, Math.atan2(e.y - p.y, Math.hypot(e.x - p.x, e.z - p.z)), 1 - Math.exp(-1.6 * dt));
      }
    }
  }
}
