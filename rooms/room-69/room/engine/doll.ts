/** The visitor's body: a wooden doll. It exists in every world, so moving it here moves the giant and the toy as well. */
import type { Skeleton } from "./skeleton";
import { Matrix4, Quaternion, Vector3, approach, clamp } from "./space";
import type { Posture } from "./visitor";

export type Reach = { at: Vector3; turn: Quaternion; share: number };

const EYES = 1.62, HIP = 0.45, SPINE = EYES - 0.13 - HIP;
const UPPER = 0.282, LOWER = 0.25;
const UP = new Vector3(0, 1, 0), RIGHT = new Vector3(1, 0, 0), AHEAD = new Vector3(0, 0, -1);
const around = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);

export class Doll {
  /** Where the hands should go; `share` 0 lets them hang, 1 puts them exactly there. */
  readonly left: Reach = { at: new Vector3(), turn: new Quaternion(), share: 0 };
  readonly right: Reach = { at: new Vector3(), turn: new Quaternion(), share: 0 };
  /** 0 to 1: how far it is into its way of waving. */
  wave = 0;
  private yaw = 0;
  private stride = 0;
  private pace = 0;
  private blink = 2;
  private scarf = 0;
  private readonly before = new Vector3();
  private readonly bones: Record<string, number>;

  constructor(private readonly skeleton: Skeleton) {
    const names = ["body", "scarf", "head", "eyes", "leg_left", "leg_right", "arm_left", "fore_left", "hand_left", "arm_right", "fore_right", "hand_right"];
    this.bones = Object.fromEntries(names.map((name) => [name, skeleton.number(name)]));
  }

  /** `stride` grows with the distance walked; half a unit is one step. */
  get step() {
    return this.stride;
  }

  /** Poses the doll so that it looks out of `eye`. `feet` is where it stands. */
  pose(eye: Vector3, turn: Quaternion, feet: Vector3, time: number, dt: number, posture: Posture = "standing") {
    const { skeleton, bones } = this;
    const seated = posture === "sitting";
    const look = AHEAD.clone().applyQuaternion(turn);
    const goal = Math.atan2(-look.x, -look.z);
    const flat = Math.hypot(look.x, look.z);

    const speed = dt > 0 ? Math.hypot(feet.x - this.before.x, feet.z - this.before.z) / dt : 0;
    this.pace = approach(this.pace, clamp(speed / 1.6), 8, dt);
    this.stride += Math.min(speed, 4) * dt * 0.62;
    this.before.copy(feet);

    // the body follows the head, but takes its time
    if (flat > 0.25) {
      let gap = ((goal - this.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      const busy = this.pace > 0.1 || this.left.share > 0 || this.right.share > 0 || this.wave > 0.01;
      const slack = busy ? 0.05 : 0.5;
      if (Math.abs(gap) > slack) this.yaw += gap * (1 - Math.exp(-7 * dt));
      if (Math.abs(gap) > 1.1) this.yaw = goal - Math.sign(gap) * 1.1;
    }
    const facing = around(UP, this.yaw);
    const swing = Math.sin(this.stride * Math.PI * 2) * this.pace;

    // the head sits exactly behind the camera
    const headAt = new Vector3(0, -0.13, 0.01).applyQuaternion(turn).add(eye);
    skeleton.place(bones.head, turn, headAt);
    this.blink -= dt;
    if (this.blink < -0.13) this.blink = 1.5 + Math.random() * 4;
    skeleton.place(bones.eyes, turn, new Vector3(0, 0, -0.14).applyQuaternion(turn).add(eye), this.blink < 0 ? 0.01 : 1);

    if (posture === "lying") {
      this.lie(headAt);
      return;
    }

    // the body leans from the hips to wherever the head is
    const aside = Math.min(Math.hypot(headAt.x - feet.x, headAt.z - feet.z), SPINE * 0.9);
    const hip = seated ? headAt.clone().setY(headAt.y - SPINE) : new Vector3(feet.x, Math.min(HIP + feet.y, headAt.y - Math.sqrt(SPINE ** 2 - aside ** 2)), feet.z);
    const spine = headAt.clone().sub(hip).normalize();
    const lean = new Quaternion().setFromUnitVectors(UP, spine).multiply(facing).multiply(around(AHEAD, swing * 0.05));
    skeleton.place(bones.body, lean, hip);
    const onBody = (x: number, y: number, z: number) => new Vector3(x, y - HIP, z).applyQuaternion(lean).add(hip);
    this.scarf = approach(this.scarf, swing * 0.35 + this.pace * 0.25, 5, dt);
    skeleton.place(bones.scarf, lean.clone().multiply(around(RIGHT, this.scarf)), onBody(0.055, 1.4, -0.115));

    for (const [name, side] of [["leg_left", -1], ["leg_right", 1]] as const) {
      const at = new Vector3(side * 0.095, 0, 0).applyQuaternion(facing).add(hip);
      const lift = Math.max(0, Math.cos(this.stride * Math.PI * 2) * side) * this.pace * 0.05;
      at.y += lift;
      skeleton.place(bones[name], facing.clone().multiply(around(RIGHT, seated ? 1.35 : swing * side * 0.5)), at, seated ? 1 : Math.max(0.2, (hip.y - feet.y) / HIP));
    }

    for (const [name, side, reach] of [["left", -1, this.left], ["right", 1, this.right]] as const) {
      const shoulder = onBody(side * 0.26, 1.265, 0);
      const away = side * (0.07 + 0.02 * Math.sin(time * 1.3));
      const hang = new Vector3(side * 0.26 + away, 1.265 - UPPER - LOWER + 0.03, -0.09 - swing * side * 0.16);
      const wrist = onBody(hang.x, hang.y, hang.z);
      const palm = facing.clone();
      if (this.wave > 0 && side > 0) {
        // It waves beside its head, at whatever it looks at. The hand turns over by half a circle: written as angles,
        // because a shortest way there could be on either side.
        const { wave } = this;
        const shake = Math.sin(time * 9) * 0.35, pitch = clamp(Math.asin(clamp(look.y, -1, 1)), -1, 0.1);
        wrist.lerp(new Vector3(0.36 + shake * 0.12, -0.12, -0.2).applyAxisAngle(RIGHT, pitch).applyQuaternion(facing).add(eye), wave);
        palm.multiply(around(RIGHT, (Math.PI + pitch) * wave)).multiply(around(UP, -Math.PI / 2 * wave)).multiply(around(RIGHT, shake * wave));
      }
      if (reach.share > 0) {
        wrist.lerp(reach.at, reach.share);
        palm.slerp(reach.turn, reach.share);
      }
      this.arm(name, side, shoulder, wrist, palm, lean);
    }
  }

  /** Flat on its back in bed, feet towards the window. */
  private lie(head: Vector3) {
    const { skeleton, bones } = this;
    const flat = around(RIGHT, -Math.PI / 2).multiply(around(UP, Math.PI));
    const place = (name: string, x: number, y: number, z: number) => skeleton.place(bones[name], flat, new Vector3(x, y - (EYES - 0.13), z).applyQuaternion(flat).add(head));
    place("body", 0, HIP, 0);
    place("scarf", 0.055, 1.4, -0.115);
    for (const [name, side] of [["left", -1], ["right", 1]] as const) {
      place(`leg_${name}`, side * 0.095, HIP, 0);
      place(`arm_${name}`, side * 0.26, 1.265, 0);
      place(`fore_${name}`, side * 0.26, 1.265 - UPPER, 0);
      place(`hand_${name}`, side * 0.26, 1.265 - UPPER - LOWER, 0);
    }
  }

  /** Bends one arm so that its wrist arrives at the goal. Wooden arms may stretch a little, nobody will tell. */
  private arm(name: "left" | "right", side: number, shoulder: Vector3, wrist: Vector3, palm: Quaternion, lean: Quaternion) {
    const { skeleton, bones } = this;
    const line = wrist.clone().sub(shoulder);
    const length = Math.max(line.length(), 0.05);
    const stretch = Math.max(1, length / (UPPER + LOWER) + 0.002);
    const a = UPPER * stretch, b = LOWER * stretch;
    const along = clamp((a * a - b * b + length * length) / (2 * length), -a, a);
    const out = Math.sqrt(Math.max(0, a * a - along * along));
    line.normalize();
    const hint = new Vector3(side * 0.55, -0.75, 0.45).applyQuaternion(lean);
    hint.addScaledVector(line, -hint.dot(line)).normalize();
    const elbow = shoulder.clone().addScaledVector(line, along).addScaledVector(hint, out);
    skeleton.place(bones[`arm_${name}`], hanging(elbow.clone().sub(shoulder), lean), shoulder, stretch);
    skeleton.place(bones[`fore_${name}`], hanging(wrist.clone().sub(elbow), lean), elbow, stretch);
    skeleton.place(bones[`hand_${name}`], palm, wrist);
  }
}

/** The turn that makes something hanging straight down point in a direction instead. */
function hanging(direction: Vector3, body: Quaternion) {
  const y = direction.clone().normalize().negate();
  const x = RIGHT.clone().applyQuaternion(body);
  x.addScaledVector(y, -x.dot(y));
  if (x.lengthSq() < 1e-4) x.set(0, 0, 1);
  x.normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
}
