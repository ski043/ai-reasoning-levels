/** The way from the head of the visitor into the head of the tiny visitor on the table, or back out again. */
import { DOME, HALF_TURN, LARGER, Matrix4, Quaternion, SCALE, SMALLER, Vector3, clamp, mix } from "./space";
import type { Eye } from "./stage";

type Key = { time: number; at: Vector3; turn: Quaternion };

const UP = new Vector3(0, 1, 0);
const towards = (from: Vector3, to: Vector3) => new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(from, to, UP));

/** A smooth curve through numbers that are not evenly spaced in time. */
function curve(times: number[], values: number[][], t: number) {
  let k = 0;
  while (k < times.length - 2 && t > times[k + 1]) k++;
  const span = times[k + 1] - times[k], u = clamp((t - times[k]) / span);
  const slope = (n: number, c: number) => (n <= 0 || n >= times.length - 1 ? 0 : (values[n + 1][c] - values[n - 1][c]) / (times[n + 1] - times[n - 1]));
  const u2 = u * u, u3 = u2 * u;
  return values[k].map((_, c) => (2 * u3 - 3 * u2 + 1) * values[k][c] + (u3 - 2 * u2 + u) * span * slope(k, c) + (3 * u2 - 2 * u3) * values[k + 1][c] + (u3 - u2) * span * slope(k + 1, c));
}

export class Dive {
  private readonly keys: Key[] = [];
  private age = 0;
  private crossed = false;
  readonly length: number;

  /** `eye` is where the visitor looks from, `inwards` whether they shrink or grow. Everything is worked out in the small room. */
  constructor(private readonly eye: Eye, private readonly fovs: [number, number], readonly inwards: boolean) {
    const outside = eye.position.clone().applyMatrix4(LARGER), inside = eye.position.clone();
    const add = (pause: number, at: Vector3, turn: Quaternion) => {
      const before = this.keys.at(-1);
      if (before && before.turn.dot(turn) < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
      const round = before ? before.turn.angleTo(turn) / 1.7 : 0; // a large turn needs its time
      this.keys.push({ time: (before?.time ?? 0) + Math.max(pause, round), at, turn });
    };
    const c = DOME.center;
    const house = new Vector3(0, 0.6, 0.85);
    add(0, outside, HALF_TURN.clone().multiply(eye.turn));
    // around the glass to its front, coming closer all the time
    const angle = Math.atan2(outside.x - c.x, outside.z - c.z), wide = Math.hypot(outside.x - c.x, outside.z - c.z);
    const legs = Math.max(1, Math.ceil(Math.abs(angle) / 0.9));
    for (let k = 1; k <= legs; k++) {
      const t = k / legs, a = mix(angle, 0.12 * Math.sign(angle || 1), t), r = Math.max(13.5, wide * (14.5 / Math.max(wide, 15)) ** t);
      const at = new Vector3(c.x + Math.sin(a) * r, mix(outside.y, 4.2, t ** 0.7), c.z + Math.cos(a) * r);
      add(k === 1 ? 1.9 : 0.8, at, towards(at, house));
    }
    const near = new Vector3(0.35, 2.3, 7.6);
    add(1.0, near, towards(near, new Vector3(0, 1.45, 0)));
    const door = new Vector3(0, 1.66, 3.5);
    add(1.05, door, towards(door, new Vector3(0, 1.4, -1.5)));
    // past the table, then into the head from behind
    const ahead = new Vector3(0, 0, -1).applyQuaternion(eye.turn).setY(0).normalize();
    const behind = inside.clone().addScaledVector(ahead, -0.75).setY(inside.y + 0.12);
    behind.z = clamp(behind.z, -2.3, 2.7);
    const side = inside.x < 0 ? -1 : 1;
    const globe = new Vector3(0, 0.95, 1.35);
    if (inside.z < 1.2) {
      const past = new Vector3(side * 0.98, 1.68, 1.55);
      add(0.95, past, towards(past, new Vector3(-side * 0.2, 1.15, -0.4)));
    }
    add(1.0, behind, towards(behind, globe).slerp(eye.turn, 0.6));
    add(0.75, inside, eye.turn.clone());
    this.length = this.keys.at(-1)!.time;
  }

  /** True while the eye is in the small world. */
  get inside() {
    return this.crossed === this.inwards;
  }

  get progress() {
    return clamp(this.age / this.length);
  }

  /** Moves on. The result is seen from the home world; `crossing` tells when home becomes another world. */
  update(dt: number): { eye: Eye; crossing: boolean; done: boolean } {
    this.age += dt;
    const { keys, inwards, length } = this;
    const time = inwards ? Math.min(this.age, length) : Math.max(length - this.age, 0);
    const times = keys.map((key) => key.time);
    const [x, y, z] = curve(times, keys.map((key) => key.at.toArray()), time);
    const turn = new Quaternion(...(curve(times, keys.map((key) => key.turn.toArray()), time) as [number, number, number, number])).normalize();
    const position = new Vector3(x, y, z);
    const under = position.distanceTo(DOME.center) < DOME.radius && position.y > -2.8;
    const crossing = !this.crossed && under === inwards && this.age > 0.5;
    if (crossing) this.crossed = true;
    const share = clamp(time / length);
    const shrink = mix(0, -Math.log(SCALE), share * share * (3 - 2 * share));
    // home is the large world before going in and after coming out
    const large = inwards !== this.crossed;
    const eye: Eye = large
      ? { ...this.eye, position: position.applyMatrix4(SMALLER), turn: HALF_TURN.clone().multiply(turn), size: Math.exp(shrink) }
      : { ...this.eye, position, turn, size: Math.exp(shrink) * SCALE };
    eye.fov = mix(this.fovs[0], this.fovs[1], clamp(this.age / 1.6) ** 2 * (3 - 2 * clamp(this.age / 1.6)));
    return { eye, crossing, done: this.age >= length };
  }
}
