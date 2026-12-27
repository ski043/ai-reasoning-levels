import * as THREE from "three";
import { GLOBE } from "../layout";
import type { CatHeader } from "./asset";
import { clamp01, ease, easeSoft, mix, Spring } from "./springs";

/** Where the pads meet the glass. */
const CONTACT = new THREE.Vector3(5, 8, -45);
/** During the stroke the elbow comes forward and stands almost under the paw. */
const ELBOW_AT_GLASS = new THREE.Vector3(8.6, -10.4, -53.5);
/** The surface that the pads flatten on lies a touch outside the globe so that the glass stays in front. */
export const PRESS_RADIUS = GLOBE.radius + 0.1;

// The bat, in seconds.
const RAISED = 0.55, STRIKE = 0.9, HIT = 1.03, SLIDE = 1.65, LEAVE = 2.35, DONE = 3.6;

/** Size of the leg compared to the model. It grows on its way to the glass, which passes for perspective. */
const REST_SCALE = 0.52, RAISED_SCALE = 0.72, GLASS_SCALE = 1.36;

interface Pose {
  position: THREE.Vector3;
  turn: THREE.Quaternion;
}

/** Orientation from the direction of the toes and the direction that the palm faces. */
function facing(toes: THREE.Vector3, palm: THREE.Vector3) {
  const y = toes.clone().normalize();
  const x = new THREE.Vector3().crossVectors(y, palm).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
}

/** Choreography and bones of the front leg that bats. */
export class PawRig {
  readonly bones: THREE.Matrix4[];
  /** Middle of the big pad, in the space of the group. */
  readonly position = new THREE.Vector3();
  press = 0;
  /** Size of the leg compared to the model. */
  scale = REST_SCALE;
  /** 0..1 while the leg is busy: the rest of the cat leans with it. */
  effort = 0;
  /** Set for as long as the pads can touch the glass. */
  onGlass = false;

  private time = Infinity;
  private readonly squash = new Spring(0);
  private readonly spread = new Spring(0);
  private readonly rest: Pose = { position: new THREE.Vector3(8.4, -10.35, -71.2), turn: facing(new THREE.Vector3(-0.1, -0.06, 1), new THREE.Vector3(0, -1, 0)) };
  private readonly raised: Pose = { position: new THREE.Vector3(11.2, 2.2, -55), turn: facing(new THREE.Vector3(-0.2, 0.5, 0.84), new THREE.Vector3(-0.1, -0.85, 0.5)) };
  private readonly glass: Pose;
  /** From the point of contact to the middle of the globe. */
  private readonly inward = new THREE.Vector3(GLOBE.x, GLOBE.y, GLOBE.z).sub(CONTACT).normalize();
  private readonly turn = new THREE.Quaternion();
  private readonly wobble = new THREE.Quaternion();
  private readonly shoulder = new THREE.Vector3();
  private readonly elbow = new THREE.Vector3();
  private readonly wrist = new THREE.Vector3();
  private readonly palm = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly n = new THREE.Matrix4();

  constructor(private readonly header: CatHeader) {
    this.bones = header.pawBones.map(() => new THREE.Matrix4());
    this.glass = { position: CONTACT.clone(), turn: facing(new THREE.Vector3(-0.13, 1, 0.2), this.inward) };
  }

  get busy() {
    return this.time < DONE;
  }

  /** Returns false while a bat is under way. */
  start() {
    if (this.busy) return false;
    this.time = 0;
    return true;
  }

  /** `shift` is how far the body has moved from its place at rest; asleep, the paw is tucked under the chest. Returns true in the frame of the contact. */
  update(dt: number, clock: number, shift: THREE.Vector3, awake: number): boolean {
    const tucked = 1 - ease(0.55, 1, awake);
    const before = this.time;
    this.time += dt;
    const t = this.time;
    const hit = before < HIT && t >= HIT;
    if (hit) this.squash.kick(26);

    const up = easeSoft(0, RAISED, t) * (1 - easeSoft(LEAVE + 0.1, DONE, t));
    const strike = t < STRIKE ? 0 : Math.min(1, ((t - STRIKE) / (HIT - STRIKE)) ** 1.7) * (1 - easeSoft(LEAVE, LEAVE + 0.75, t));
    const wiggle = ease(0.3, 0.55, t) * (1 - ease(STRIKE - 0.12, STRIKE, t));
    const draw = ease(0.6, STRIKE, t) * (1 - ease(STRIKE, HIT, t)); // drawn back before the stroke
    const slide = ease(SLIDE, LEAVE + 0.1, t);
    this.effort = Math.max(up, strike);
    this.onGlass = t > STRIKE && t < LEAVE + 0.4;
    this.press = clamp01(this.squash.value);
    this.squash.target = t >= HIT && t < LEAVE ? mix(1, 0.72, slide) : 0;
    this.squash.step(dt, 24, 0.42);
    this.spread.target = t < STRIKE ? 0.25 * up : t < LEAVE ? 1 : 0.12 * up;
    this.spread.step(dt, 20, 0.6);

    // Position: rest -> raised beside the face -> glass, and back the same way.
    const p = this.position;
    p.copy(this.rest.position).add(shift);
    p.z -= 11 * tucked;
    p.x -= 1.5 * tucked;
    p.lerp(this.raised.position, up);
    p.y += Math.sin(up * Math.PI) * 1.2;
    p.x += wiggle * 0.75 * Math.sin(clock * 21) + draw * 0.8;
    p.y += wiggle * 0.35 * Math.sin(clock * 27 + 1) + draw * 1.1;
    p.z -= draw * 3.4;
    this.b.copy(this.glass.position).addScaledVector(this.inward, -0.62 * GLASS_SCALE + 0.95 * this.squash.value);
    this.b.y -= slide * 2.3 + 0.12 * Math.sin(slide * 15) * slide * (1 - slide);
    this.b.x += slide * 0.35;
    p.lerp(this.b, strike);

    this.turn.copy(this.rest.turn).slerp(this.raised.turn, up).slerp(this.glass.turn, strike);
    this.wobble.setFromAxisAngle(this.c.set(0, 0, 1), wiggle * 0.10 * Math.sin(clock * 21 + 0.7) - slide * strike * 0.07);
    this.turn.multiply(this.wobble);

    this.scale = mix(mix(REST_SCALE, RAISED_SCALE, up), GLASS_SCALE, strike);
    this.poseBones(up, strike, shift, tucked);
    return hit;
  }

  private poseBones(up: number, strike: number, shift: THREE.Vector3, tucked: number) {
    const { toes, wristY, elbowY, shoulderY } = this.header.paw;
    const scale = this.scale;
    const middle = -2.8; // depth of the bones in the leg
    const hand = this.bones[0].compose(this.position, this.turn, this.a.setScalar(scale));

    // Toes: spread like a fan and lean to the glass, or lie together and curl a little.
    const spread = this.spread.value;
    const squeeze = mix(0.94, 1.04, spread), curl = mix(0.10, -0.02, spread) + strike * 0.05;
    for (let i = 0; i < toes.length; i++) {
      const [x, y, lean] = toes[i];
      const fan = THREE.MathUtils.degToRad(lean) * mix(-0.75, 0.10, spread);
      const bone = this.bones[1 + i].makeRotationX(curl).multiply(this.m.makeRotationZ(fan));
      bone.scale(this.a.set(squeeze, squeeze, 1)).setPosition(x * mix(0.8, 1.02, spread), y, middle);
      bone.multiply(this.n.makeTranslation(-x, -y, -middle)).premultiply(hand);
    }

    // Two-bone chain from the shoulder to the wrist; the elbow points down and out.
    this.shoulder.set(9.2, mix(-5.2, -3.2, Math.max(up, strike)), mix(-82, -78, strike)).add(shift);
    this.shoulder.x -= 3 * tucked;
    this.shoulder.z -= 9 * tucked;
    this.wrist.set(0, wristY, middle).applyMatrix4(hand);
    let forearm = (wristY - elbowY) * scale, upper = (elbowY - shoulderY) * scale;
    const reach = this.c.copy(this.wrist).sub(this.shoulder), distance = reach.length();
    const stretch = Math.max(1, distance / ((forearm + upper) * 0.985));
    forearm *= stretch;
    upper *= stretch;
    reach.divideScalar(distance);
    const along = (distance * distance + upper * upper - forearm * forearm) / (2 * distance);
    const aside = Math.sqrt(Math.max(upper * upper - along * along, 0));
    const pole = this.a.set(0.55, -1, -0.15);
    pole.addScaledVector(reach, -pole.dot(reach)).normalize();
    this.elbow.copy(this.shoulder).addScaledVector(reach, along).addScaledVector(pole, aside);
    this.elbow.lerp(this.a.copy(ELBOW_AT_GLASS), strike);
    this.elbow.y = Math.max(this.elbow.y, -9.4 - 1.2 * strike);
    const arm = mix(scale, 1.02, strike); // the far part of the leg stays slimmer than the paw on the glass

    this.palm.set(0, 0, 1).applyQuaternion(this.turn);
    this.segment(this.bones[5], this.elbow, this.wrist, elbowY, wristY, middle, arm);
    this.segment(this.bones[6], this.shoulder, this.elbow, shoulderY, elbowY, middle, arm);
  }

  /** Lays the piece of the leg between y0 and y1 on the line from `from` to `to`, its front turned like the palm. */
  private segment(bone: THREE.Matrix4, from: THREE.Vector3, to: THREE.Vector3, y0: number, y1: number, z: number, scale: number) {
    const y = this.a.copy(to).sub(from);
    const length = y.length();
    y.divideScalar(length);
    const x = this.b.crossVectors(y, this.palm).normalize();
    const k = length / (y1 - y0);
    bone.makeBasis(x, y, this.c.crossVectors(x, y));
    bone.scale(this.a.set(scale, k, scale));
    const e = bone.elements;
    for (let r = 0; r < 3; r++) e[12 + r] = from.getComponent(r) - e[4 + r] * y0 - e[8 + r] * z;
  }
}
