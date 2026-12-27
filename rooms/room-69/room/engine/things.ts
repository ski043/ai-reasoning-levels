/** Everything in the room that moves without being touched, and all that is loose when the globe is shaken. */
import type { Bone } from "./assets";
import type { Skeleton } from "./skeleton";
import { Quaternion, Vector3, approach, chance, clamp, mix, smooth } from "./space";
import { STORY, type Storm } from "./storm";

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const around = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
const TAU = Math.PI * 2;
const KNOT = new Vector3(2.42, 0.7, 2.26); // where the balloons are tied

/** How freely something flies. Heavy things only hop; bedding would look like a board if it went far. */
const WEIGHT: Record<string, { high: number; turns: number; lean: number }> = {
  armchair: { high: 0.42, turns: 0, lean: 0.22 },
  footstool: { high: 1.1, turns: 1, lean: 0.3 },
  desk_chair: { high: 0.75, turns: 1, lean: 0.5 },
  suitcase: { high: 0.8, turns: 0, lean: 0.8 },
  duvet: { high: 0.10, turns: 0, lean: 0.02 },
  throw: { high: 0.22, turns: 0, lean: 0.05 },
  telephone: { high: 0.7, turns: 1, lean: 0.4 },
  register: { high: 0.8, turns: 1, lean: 0.4 },
  snowman_hat: { high: 1.6, turns: 2, lean: 0.4 },
};

/** Something that hangs and swings until it comes to rest. */
class Pendulum {
  angle = new Vector3();
  private readonly speed = new Vector3();
  constructor(private readonly pace: number, private readonly friction: number) {}
  update(push: Vector3, dt: number) {
    const steps = Math.ceil(dt / 0.01);
    for (let k = 0; k < steps; k++) {
      const h = dt / steps;
      this.speed.addScaledVector(this.angle, -this.pace * this.pace * h).addScaledVector(this.speed, -this.friction * h).addScaledVector(push, h);
      this.angle.addScaledVector(this.speed, h);
    }
    this.angle.clampLength(0, 0.9);
  }
}

type Loose = { bone: number; name: string; pivot: Vector3; float: Vector3; axis: Vector3; turns: number; lean: number; up: number; down: number; fall: number; seed: number };

export class Things {
  /** 0 is closed, 1 is wide open. */
  doors = 0;
  doorsOpen = false;
  /** Seconds before midnight, as a negative number. */
  clock = -300;
  switched = 1;
  /** Short hops of things that somebody touched. */
  private readonly hops = new Map<number, { age: number; high: number; turn: number }>();
  private readonly loose: Loose[] = [];
  private readonly sun = new Pendulum(2.9, 0.35);
  private readonly sign = new Pendulum(8.5, 1.1);
  private readonly balloons = new Pendulum(1.7, 0.8);
  private readonly bones: Record<string, number>;
  private lever = 1;
  private record = 0;
  private wound = 0;
  playing = false;

  constructor(private readonly skeleton: Skeleton) {
    this.bones = Object.fromEntries(skeleton.bones.map((bone, k) => [bone.name, k]));
    skeleton.bones.forEach((bone, k) => {
      if (bone.free && !bone.balloon) this.loose.push(this.prepare(bone, k));
    });
  }

  /** Finds a place in the air where this thing fits without touching a wall. */
  private prepare(bone: Bone, k: number): Loose {
    const pivot = new Vector3(...bone.pivot), low = new Vector3(...bone.low!), high = new Vector3(...bone.high!);
    const { high: lift, turns, lean } = WEIGHT[bone.name] ?? { high: 0.75 + chance(k) * 0.75, turns: 1 + (k % 2), lean: 0.6 };
    const size = high.clone().sub(low).multiplyScalar(0.5);
    const outside = pivot.z > 3.2;
    const wide = outside ? 2.0 : 3.35 - size.x;
    const light = lift > 0.5;
    const x = clamp(pivot.x * (light ? 0.86 : 1) + (chance(k + 40) - 0.5) * (light ? 0.7 : 0.1), -wide, wide);
    const z = outside ? pivot.z : clamp(pivot.z + (chance(k + 80) - 0.5) * (light ? 0.6 : 0.1), -2.75 + size.z, 2.6 - size.z);
    const under = outside ? 9 : Math.min(3.75, 3.75 - (z - 0.9) * 0.667) - size.y * 1.3;
    const y = Math.min(pivot.y + lift, Math.max(under, pivot.y + 0.05));
    const drop = y - pivot.y;
    return {
      bone: k, name: bone.name, pivot, turns: turns * (chance(k + 7) > 0.5 ? 1 : -1), lean, seed: k,
      float: new Vector3(x, y, z).sub(pivot),
      axis: new Vector3(chance(k + 3) - 0.5, (chance(k + 4) - 0.5) * 1.6, chance(k + 5) - 0.5).normalize(),
      up: STORY.lift + 0.25 + chance(k + 9) * 0.7,
      down: STORY.calm + 0.55 + chance(k + 11) * 0.65,
      fall: Math.sqrt(drop / 3.2),
    };
  }

  /** A little jump, for example of a lucky pig. */
  hop(name: string, high = 0.06, turn = 0) {
    this.hops.set(this.bones[name], { age: 0, high, turn });
  }

  /** Lets the sun, the sign or the balloons swing. */
  nudge(what: "sun" | "sign" | "balloons", x: number, z: number) {
    this[what].angle.x += x;
    this[what].angle.z += z;
  }

  update(time: number, dt: number, storm: Storm) {
    const { skeleton, bones } = this;
    const age = storm.age, force = storm.force;
    const w = TAU * 1.45;
    // whatever is not fixed feels the globe being pulled away under it
    const slosh = new Vector3(-Math.sin(w * age + 0.3), 0.5 * Math.sin(TAU * 2.2 * age + 2), -0.5 * Math.sin(TAU * 0.95 * age)).multiplyScalar(force);

    this.doors = approach(this.doors, this.doorsOpen ? 1 : 0, this.doorsOpen ? 3.6 : 4.2, dt);
    const open = this.doors * 1.92;
    skeleton.place(bones.door_left, around(Y, -open), skeleton.pivots[bones.door_left]);
    skeleton.place(bones.door_right, around(Y, open), skeleton.pivots[bones.door_right]);

    this.lever = approach(this.lever, this.switched, 26, dt);
    skeleton.place(bones.switch, around(Z, mix(0.5, -0.5, this.lever)), skeleton.pivots[bones.switch]);

    const s = Math.floor(this.clock), tick = clamp((this.clock - s) * 7), rushed = storm.clock(0) !== null && (age < STORY.hush || age > STORY.back);
    const seconds = rushed ? this.clock : s - 1 + tick + Math.sin(tick * Math.PI) * 0.16 * (1 - tick);
    skeleton.place(bones.second, around(Z, (-seconds / 60) * TAU), skeleton.pivots[bones.second]);
    skeleton.place(bones.minute, around(Z, (-this.clock / 3600) * TAU), skeleton.pivots[bones.minute]);
    skeleton.place(bones.hour, around(Z, (-this.clock / 43200) * TAU), skeleton.pivots[bones.hour]);

    this.sun.update(new Vector3(slosh.z * 5 + Math.sin(time * 0.7) * 0.012, 0, -slosh.x * 7 + Math.sin(time * 0.53) * 0.012), dt);
    skeleton.place(bones.pendant, around(X, this.sun.angle.x).multiply(around(Z, this.sun.angle.z)), skeleton.pivots[bones.pendant]);
    this.sign.update(new Vector3(0, 0, slosh.x * 60), dt);
    skeleton.place(bones.hanger, around(Z, this.sign.angle.z), skeleton.pivots[bones.hanger]);

    this.balloons.update(new Vector3(slosh.z * 3 + Math.sin(time * 0.61) * 0.05, 0, slosh.x * 3 + Math.sin(time * 0.43 + 1) * 0.05), dt);
    for (let k = 1; k <= 6; k++) {
      const bone = bones[`balloon${k}`];
      const own = around(X, this.balloons.angle.x * (0.8 + 0.08 * k) + 0.012 * Math.sin(time * 0.9 + k * 2)).multiply(around(Z, this.balloons.angle.z * (1.2 - 0.07 * k) + 0.012 * Math.cos(time * 0.8 + k)));
      skeleton.place(bone, own, skeleton.pivots[bone].clone().sub(KNOT).applyQuaternion(own).add(KNOT));
    }

    if (this.playing) this.record += dt * 8.2;
    skeleton.place(bones.record, around(Y, -this.record), skeleton.pivots[bones.record]);

    // the key of the music box turns while it plays
    if (age > STORY.midnight && age < STORY.back) this.wound += dt * 0.9;
    skeleton.place(bones.wind, around(X, this.wound), skeleton.pivots[bones.wind]);

    const pressed = age < 0 ? 0 : smooth(0.12, 0.24, age) * (1 - 0.72 * smooth(0.5, 0.8, age)) * (1 - smooth(STORY.back + 1, STORY.end - 0.2, age));
    skeleton.place(bones.button, new Quaternion(), skeleton.pivots[bones.button].clone().add(new Vector3(0, 0, -0.42 * pressed)));

    for (const thing of this.loose) {
      let to = thing.pivot, turn = new Quaternion();
      const hop = this.hops.get(thing.bone);
      if (age >= STORY.lift && age < STORY.free + 1) [to, turn] = this.fly(thing, age, slosh);
      else if (hop) {
        hop.age += dt;
        const t = hop.age / 0.42;
        if (t >= 1.5) this.hops.delete(thing.bone);
        const h = t < 1 ? 4 * t * (1 - t) : 0.6 * (t - 1) * (1.5 - t);
        to = thing.pivot.clone().add(new Vector3(0, hop.high * h, 0));
        turn = around(Y, Math.sin(clamp(t) * Math.PI * 2) * hop.turn);
      }
      skeleton.place(thing.bone, turn, to);
    }
  }

  private fly({ pivot, float, axis, turns, lean, up, down, fall, seed }: Loose, age: number, slosh: Vector3): [Vector3, Quaternion] {
    const rise = smooth(up, up + 1.5, age);
    const drop = clamp((age - down) / fall), bounce = clamp((age - down - fall) / 0.26);
    const air = rise * (1 - drop * drop);
    const wave = new Vector3(Math.sin(age * 1.3 + seed), Math.sin(age * 1.7 + seed * 2), Math.cos(age * 1.1 + seed * 3)).multiplyScalar(0.10);
    const free = Math.min(1, float.y / 0.5);
    const to = pivot.clone().addScaledVector(float, air).addScaledVector(wave, air * free).addScaledVector(slosh, 0.30 * air * free);
    to.y = Math.max(pivot.y, to.y);
    if (bounce > 0 && bounce < 1) to.y += float.y * 0.10 * 4 * bounce * (1 - bounce);
    // whole turns, so that everything lands the way it stood
    const spin = turns * TAU * smooth(up, down + fall * 0.9, age);
    const turn = new Quaternion().setFromAxisAngle(axis, spin).multiply(new Quaternion().setFromAxisAngle(X, lean * air * Math.sin(age * 1.9 + seed))).multiply(around(Z, lean * air * Math.cos(age * 1.6 + seed)));
    return [to, turn];
  }
}
