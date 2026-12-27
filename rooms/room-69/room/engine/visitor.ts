/** The visitor: where they stand, where they look, what their hands do. */
import { floorAt, isFree, onBalcony, route, step, type Place } from "./ground";
import type { Doll } from "./doll";
import { Quaternion, Vector3, approach, clamp, glide, mix, smooth } from "./space";
import type { Eye } from "./stage";

export const TALL = 1.62;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);
const FLAT_HAND = new Quaternion().setFromAxisAngle(X, Math.PI / 2); // from hanging down to pointing ahead
export type Posture = "standing" | "leaning" | "lying" | "sitting";

const turnOf = (yaw: number, pitch: number) => new Quaternion().setFromAxisAngle(Y, yaw).multiply(new Quaternion().setFromAxisAngle(X, pitch));
/** The short way round from one angle to another. */
const between = (from: number, to: number) => ((((to - from + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;

const READING = 1.3; // what one leans over is that much wider than high, and fits into narrow windows as well
const QUICKEST = 2.6; // radians per second: a head that turns faster on its own makes people dizzy
const LOWEST = -1.35, HIGHEST = 1.42;

type Gaze = { yaw: number; pitch: number; pace: number };
type Touch = { at: Vector3; along: Vector3; age: number; act: () => void; done: boolean; hold: number };

export class Visitor {
  readonly at: Place = { x: 0.05, z: 0.4 };
  yaw = Math.PI;
  pitch = -0.63;
  wide = 68; // the angle of view when nothing special is looked at
  readonly eye: Eye = { position: new Vector3(), turn: new Quaternion(), fov: 40, aspect: 1, size: 1 };
  readonly feet = new Vector3();
  readonly keys = new Set<string>();
  /** Set while hands hold the globe or a dive is under way. */
  locked = false;
  posture: Posture = "standing";
  zoom = 0; // what the mouse wheel did
  private pose: { at: Vector3; fov: number } | null = null;
  private share = 0;
  private way: Place[] = [];
  private target: Vector3 | null = null;
  private then: (() => void) | null = null;
  private waiting = 0;
  private notice = 0; // from how far away the visitor looks at what they came for
  /** Where the head turns on its own, and how quickly it is turning right now. */
  private gaze: Gaze | null = null;
  private readonly spin = { yaw: 0, pitch: 0 };
  /** The visitor looks around by hand on the way, and is not to be disturbed. */
  private own = false;
  private touching: Touch | null = null;
  private readonly speed = { x: 0, z: 0 };
  private bob = 0;
  /** For how many more seconds the visitor waves, and how quickly the arm is going up or down. */
  private waving = 0;
  private lift = 0;
  /** Called with every step that is heard. */
  onStep: (outside: boolean) => void = () => {};
  private steps = 0;

  constructor(readonly doll: Doll) {}

  get walking() {
    return this.way.length > 0;
  }
  get outside() {
    return onBalcony(this.at.z);
  }
  /** Where the visitor wants to go next, if anywhere. */
  get goal() {
    return this.way.at(-1) ?? null;
  }

  /** Upright, at rest, and turned to where the head wanted to go. */
  get settled() {
    const { gaze, spin, speed } = this;
    const turned = !gaze || (Math.abs(between(this.yaw, gaze.yaw)) < 0.03 && Math.abs(gaze.pitch - this.pitch) < 0.03);
    return this.posture === "standing" && this.share === 0 && !this.way.length && turned && Math.hypot(speed.x, speed.z) < 0.04 && Math.hypot(spin.yaw, spin.pitch) < 0.2;
  }

  /** Settled, and not looking around by hand. */
  get idle() {
    return this.settled && !this.own;
  }

  /** The head is turned by hand. */
  look(dx: number, dy: number) {
    const slow = this.eye.fov / 68;
    this.gaze = null;
    this.own = true;
    this.spin.yaw = this.spin.pitch = 0;
    this.yaw += dx * slow;
    this.pitch = clamp(this.pitch + dy * slow, LOWEST, HIGHEST);
  }

  /** When the hand lets go in the middle of a turn, the head goes on turning for a moment. Radians per second. */
  fling(yaw: number, pitch: number) {
    if (this.gaze) return;
    const slow = this.eye.fov / 68;
    this.spin.yaw = yaw * slow;
    this.spin.pitch = pitch * slow;
  }

  /** Turns to something, or in a direction. The pace says how eagerly. */
  face(target: Vector3 | { yaw: number; pitch: number }, pace = 5) {
    this.gaze = { ...(target instanceof Vector3 ? this.towards(target) : target), pace };
  }

  private towards(target: Vector3) {
    const from = this.pose && this.posture !== "standing" ? this.pose.at : new Vector3(this.at.x, TALL + floorAt(this.at.z), this.at.z);
    const d = target.clone().sub(from);
    return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
  }

  stop() {
    this.way = [];
    this.then = null;
    this.target = null;
  }

  /** Holds quite still, for as long as something else moves the eye. */
  freeze() {
    this.stop();
    this.keys.clear();
    this.gaze = null;
    this.spin.yaw = this.spin.pitch = this.speed.x = this.speed.z = 0;
    this.locked = true;
  }

  /** Walks somewhere, turns to something there and then does something. */
  go(to: Place, target: Vector3 | null = null, then: (() => void) | null = null) {
    if (this.locked) return;
    if (this.posture === "standing") this.gaze = null;
    else this.stand();
    const near = Math.hypot(to.x - this.at.x, to.z - this.at.z) < 0.12;
    this.way = near ? [] : route(this.at, to);
    this.target = target;
    this.then = then;
    this.waiting = 0;
    this.own = false;
    this.notice = this.left() < 1.7 ? Infinity : 1.1; // nobody turns round for two steps
    if (near && target) this.face(target);
  }

  /** How far it is to the end of the way. */
  private left() {
    let left = 0, from = this.at;
    for (const place of this.way) {
      left += Math.hypot(place.x - from.x, place.z - from.z);
      from = place;
    }
    return left;
  }

  /** Bends down to something, sits or lies down. */
  take(posture: Posture, at: Vector3, fov: number, target: Vector3 | { yaw: number; pitch: number }) {
    this.posture = posture;
    this.pose = { at, fov };
    this.zoom = 0;
    this.face(target, 4.5);
  }

  stand() {
    if (this.posture === "standing") return;
    this.posture = "standing";
    this.zoom = 0;
    this.face({ yaw: this.yaw, pitch: clamp(this.pitch, -0.5, 0.3) });
  }

  /** Waves. Whoever looks out of the window, or wants to, looks up to see the answer. */
  greet(outwards = false) {
    this.waving = 2.8;
    if (this.posture !== "standing" || this.way.length || this.locked) return;
    const there = Math.abs(between(this.yaw, Math.PI)) < 0.7;
    if (outwards || (there && this.pitch > -0.4)) this.face({ yaw: there ? this.yaw : Math.PI, pitch: Math.max(this.pitch, 0.28) }, 3);
  }

  /** Reaches out with the right hand; `act` happens when it arrives. */
  touch(at: Vector3, act: () => void, along?: Vector3, hold = 0.12) {
    const from = new Vector3(this.at.x, 1.25, this.at.z);
    this.touching = { at: at.clone(), along: (along ?? at.clone().sub(from)).clone().normalize(), age: 0, act, done: false, hold };
  }

  update(dt: number, time: number, doorsOpen: number, sway: { at: Vector3; roll: number }, holding: { grip: number; left: Vector3; right: Vector3; turn: Quaternion } | null) {
    this.walk(dt, doorsOpen);
    this.turn(dt);
    const { eye, at } = this;
    this.share = clamp(this.share + (this.posture === "standing" ? -dt : dt) * 1.15);
    const near = smooth(0, 1, this.share);
    if (this.share === 0 && this.posture === "standing") this.pose = null;

    this.feet.set(at.x, floorAt(at.z), at.z);
    const lean = holding ? smooth(0, 1, holding.grip) : 0;
    const base = new Vector3(at.x, TALL + this.feet.y + this.bob, at.z).addScaledVector(new Vector3(-Math.sin(this.yaw), -0.30, -Math.cos(this.yaw)), lean * 0.17);
    base.y += Math.sin(time * 1.1) * 0.0025;
    eye.position.copy(base);
    if (this.pose) eye.position.lerp(this.pose.at, near);
    eye.position.add(sway.at);
    eye.turn.copy(turnOf(this.yaw, this.pitch)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), sway.roll));
    const fov = mix(this.wide, this.pose ? this.fitted(this.pose.fov) : this.wide, near);
    eye.fov = approach(eye.fov, fov * (1 - 0.45 * this.zoom), 9, dt);
    eye.size = 1;

    this.reach(dt, holding);
    this.waving = Math.max(0, this.waving - dt);
    [this.doll.wave, this.lift] = glide(this.doll.wave, this.lift, this.waving > 0.3 ? 1 : 0, 9, 3, dt);
    this.doll.pose(eye.position, eye.turn, this.feet, time, dt, near > 0.5 ? this.posture : "standing");
    const steps = Math.floor(this.doll.step * 2);
    if (steps !== this.steps) {
      this.steps = steps;
      if (Math.hypot(this.speed.x, this.speed.z) > 0.25) this.onStep(this.outside);
    }
  }

  private fitted(fov: number) {
    if (this.posture !== "leaning" || this.eye.aspect > READING) return fov;
    return (Math.atan((Math.tan((fov * Math.PI) / 360) * READING) / this.eye.aspect) * 360) / Math.PI;
  }

  /** Which way two groups of keys push, -1 to 1. */
  private keyed(more: string[], less: string[]) {
    const held = (names: string[]) => Number(names.some((name) => this.keys.has(name)));
    return held(more) - held(less);
  }

  private walk(dt: number, doorsOpen: number) {
    const { at, speed } = this;
    const ahead = this.locked ? 0 : this.keyed(["w", "arrowup"], ["s", "arrowdown"]), aside = this.locked ? 0 : this.keyed(["d"], ["a"]);
    let vx = 0, vz = 0;
    if (ahead || aside) {
      this.stop();
      if (this.posture !== "standing") this.stand();
      else if (this.share === 0) this.gaze = null; // who walks by hand looks by hand
      const quick = this.keys.has("shift") ? 2.7 : 1.75;
      const n = Math.hypot(ahead, aside), s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      vx = ((-s * ahead + c * aside) / n) * quick;
      vz = ((-c * ahead - s * aside) / n) * quick;
    } else if (this.way.length && this.posture === "standing") {
      const [next] = this.way, left = this.left();
      const dx = next.x - at.x, dz = next.z - at.z, far = Math.hypot(dx, dz);
      let pace = clamp(left * 3.2, 0.35, 2.15);
      if (far < Math.max(0.05, pace * dt * 1.5)) this.way.shift();
      else {
        pace *= smooth(0.75, 0.15, this.share); // first get up
        // look where you are going; at the end, look at what you came for
        if (this.own) this.gaze = null;
        else if (this.target && left < this.notice) this.face(this.target);
        else if (left > 0.7) {
          const yaw = Math.atan2(-dx, -dz);
          this.face({ yaw, pitch: -0.08 }, 4.5);
          pace *= mix(0.2, 1, smooth(-0.1, 0.8, Math.cos(between(this.yaw, yaw)))); // nobody runs backwards
        }
        vx = (dx / far) * pace;
        vz = (dz / far) * pace;
      }
    } else if (this.then) {
      // there: turn to what it is about, come to rest, and then do it
      if (this.waiting === 0) this.own = false;
      this.waiting += dt;
      if (this.target && !this.own) this.face(this.target);
      if ((this.waiting > 0.12 && this.settled) || this.waiting > 3) {
        const { then } = this;
        this.stop();
        then();
      }
    }
    const grip = vx || vz ? 9 : 12;
    speed.x = approach(speed.x, vx, grip, dt);
    speed.z = approach(speed.z, vz, grip, dt);
    if (Math.hypot(speed.x, speed.z) > 0.02) {
      const to = step(at, speed.x * dt, speed.z * dt);
      // a closed door is in the way until it has opened
      const crossing = Math.abs(to.x) < 0.8 && to.z > 2.72 && to.z < 3.5 && doorsOpen < 0.45;
      if (!crossing || (at.z > 3.1) === (to.z > at.z)) {
        if (isFree(to.x, to.z)) { at.x = to.x; at.z = to.z; }
      }
    }
    const pace = clamp(Math.hypot(speed.x, speed.z) / 1.8);
    this.bob = approach(this.bob, (Math.abs(Math.sin(this.doll.step * Math.PI * 2)) - 0.5) * 0.022 * pace, 20, dt);
  }

  private turn(dt: number) {
    const { spin } = this;
    const hand = this.keyed(["arrowleft", "q"], ["arrowright", "e"]);
    if (hand) {
      this.gaze = null;
      this.own = true;
    }
    const { gaze } = this;
    if (!gaze) {
      spin.yaw = approach(spin.yaw, (hand * 1.9 * this.eye.fov) / 68, hand ? 14 : 7, dt);
      spin.pitch = approach(spin.pitch, 0, 7, dt);
      this.yaw += spin.yaw * dt;
      this.pitch = clamp(this.pitch + spin.pitch * dt, LOWEST, HIGHEST);
      return;
    }
    let gap = between(this.yaw, gaze.yaw);
    if (Math.abs(gap) > 2.5 && gap * spin.yaw < 0 && Math.abs(spin.yaw) > 0.4) gap += Math.sign(spin.yaw) * Math.PI * 2; // half way round there is no turning back
    [this.yaw, spin.yaw] = glide(this.yaw, spin.yaw, this.yaw + gap, gaze.pace, QUICKEST, dt);
    [this.pitch, spin.pitch] = glide(this.pitch, spin.pitch, gaze.pitch, gaze.pace, QUICKEST, dt);
    if (Math.abs(gap) < 0.002 && Math.abs(gaze.pitch - this.pitch) < 0.002) this.gaze = null;
  }

  private reach(dt: number, holding: { grip: number; left: Vector3; right: Vector3; turn: Quaternion } | null) {
    const { left, right } = this.doll;
    left.share = right.share = 0;
    if (holding && holding.grip > 0) {
      const facing = turnOf(Math.PI, 0);
      left.at.copy(holding.left);
      right.at.copy(holding.right);
      left.share = right.share = smooth(0, 1, holding.grip);
      left.turn.copy(holding.turn).multiply(facing).multiply(FLAT_HAND);
      right.turn.copy(left.turn);
    }
    const touch = this.touching;
    if (!touch) return;
    touch.age += dt;
    const there = 0.34, back = there + touch.hold;
    if (touch.age >= there && !touch.done) {
      touch.done = true;
      touch.act();
    }
    const share = smooth(0, there, touch.age) * (1 - smooth(back, back + 0.42, touch.age));
    if (touch.age > back + 0.42) this.touching = null;
    const yaw = Math.atan2(-touch.along.x, -touch.along.z), pitch = Math.asin(clamp(touch.along.y, -1, 1));
    if (share > right.share) {
      right.share = share;
      right.at.copy(touch.at).addScaledVector(touch.along, -0.205);
      right.turn.copy(turnOf(yaw, pitch)).multiply(FLAT_HAND);
    }
  }

  /** Where the own arms are drawn instead of where they are, if they are in use: they come up from below and behind. */
  get arms(): Vector3 | null {
    const { left, right, wave } = this.doll;
    const up = Math.max(left.share, right.share, wave);
    if (up < 0.005) return null;
    const away = 0.55 * (1 - smooth(0, 0.6, up));
    // a hand that waves beside the head would be out of sight, so it is held further in front
    const front = smooth(0, 1, wave) * (1 - right.share);
    return new Vector3(-0.09, 0.02, -0.2).multiplyScalar(front).applyQuaternion(turnOf(this.yaw, clamp(this.pitch, -1, 0.1)))
      .add(new Vector3(Math.sin(this.yaw) * away, -0.4 * away, Math.cos(this.yaw) * away));
  }
}
