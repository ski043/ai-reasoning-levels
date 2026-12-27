import * as THREE from "three";
import { seededRandom } from "./fxShared";
import type { LooseThing } from "./suite";

interface Habit {
  thing: LooseThing;
  rise: number;
  drift: THREE.Vector3;
  turn: THREE.Vector3;
  speed: number;
  phase: number;
  delay: number;
  /** How close it may come to the eyes of the guest. */
  distance: number;
}

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Books, slippers, pillows and the like: during the shake they float like flakes, then return to exactly where they were. */
export class LooseThings {
  private habits: Habit[];
  private readonly euler = new THREE.Euler();
  private readonly away = new THREE.Vector3();
  private moving = false;

  constructor(things: readonly LooseThing[]) {
    const random = seededRandom(70);
    const spread = (v: number) => (random() * 2 - 1) * v;
    this.habits = things.map((thing) => {
      const tied = thing.name === "handset"; // hangs on its cord
      const size = tied ? 0.12 : thing.heavy ? 0.3 : 1;
      const soft = /pillow|cushion|slipper|crown|card/.test(thing.name);
      return {
        thing,
        rise: (0.28 + 0.4 * random() + (soft ? 0.25 : 0)) * size,
        drift: new THREE.Vector3(spread(0.22), 0, spread(0.22)).multiplyScalar(size),
        turn: new THREE.Vector3(spread(1.3), spread(2.4), spread(1.3)).multiplyScalar(thing.heavy || tied ? 0.16 : 1),
        speed: 0.8 + 0.7 * random(),
        phase: random() * 6.28,
        delay: 0.35 * random(),
        distance: /pillow|cushion/.test(thing.name) ? 0.95 : 0.6,
      };
    });
  }

  /** `t` seconds since the blow, `seconds` until everything lies still; `pull` is where "down" leans to. Nothing flies into the `eye`. */
  update(t: number, seconds: number, pull: THREE.Vector3, eye: THREE.Vector3, calm: boolean) {
    if (t < 0 || t > seconds) {
      if (this.moving) this.reset();
      return;
    }
    this.moving = true;
    for (const h of this.habits) {
      const { object, home } = h.thing;
      const up = smooth((t - h.delay) / 0.75), down = smooth((t - seconds * 0.6 - h.delay * 2) / (seconds * 0.4 - h.delay * 2 - 0.35));
      const a = up * (1 - down) * (calm ? 0.35 : 1);
      // sideways only while high up, so that nothing passes through a table top
      const aside = a * a;
      const w = t * h.speed + h.phase;
      const land = t - (seconds - 0.35);
      const hop = land > 0 && !h.thing.heavy ? 0.012 * Math.abs(Math.sin(land * 18)) * Math.exp(-land * 9) : 0;
      object.position.set(
        home.x + aside * (h.drift.x * Math.sin(w) * 1.3 + pull.x * 0.35 * h.rise),
        home.y + Math.pow(a, 0.8) * h.rise * (0.78 + 0.22 * Math.sin(w * 1.3)) + hop,
        home.z + aside * (h.drift.z * Math.cos(w * 0.9) * 1.3 + pull.z * 0.35 * h.rise),
      );
      const { away } = this;
      const near = away.copy(object.position).sub(eye).length();
      if (near < h.distance) object.position.addScaledVector(away.divideScalar(Math.max(near, 0.01)), (h.distance - near) * a);
      this.euler.set(aside * h.turn.x * Math.sin(w * 0.8), aside * h.turn.y * Math.sin(w * 0.45), aside * h.turn.z * Math.cos(w * 0.7));
      object.quaternion.setFromEuler(this.euler);
    }
  }

  reset() {
    this.moving = false;
    for (const { thing } of this.habits) {
      thing.object.position.copy(thing.home);
      thing.object.quaternion.identity();
    }
  }
}
