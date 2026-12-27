// Skeleton of the whale and how it swims: a spine that follows the flight path with a
// travelling tail beat, long pectoral fins that stroke like slow wings, and a supple fluke.
import * as THREE from 'three';
import {
  BONE_COUNT,
  BONE_FIN_L,
  BONE_FIN_R,
  BONE_FLUKE,
  BONE_FLUKE_L,
  BONE_FLUKE_R,
  FIN_DIR,
  FIN_ROOT,
  ROOT_Z,
  SPINE_Z,
  boneRest,
} from './anatomy';
import type { Trajectory } from './trajectory';

export interface Pose {
  /** Distance of the eye along the trajectory. */
  d: number;
  scale: number;
  /** Swim cycle phase in radians. */
  phase: number;
  /** Strength of the tail beat and fin strokes. */
  amp: number;
  /** How closely the body follows the curve of the path (0 rigid .. 1 snake). */
  follow: number;
  roll: number;
  /** Extra raise and backward sweep of each pectoral fin, radians. */
  raiseL: number;
  raiseR: number;
  sweepL: number;
  sweepR: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const TIPS = [
  [BONE_FLUKE_L, 1],
  [BONE_FLUKE_R, -1],
] as const;
const BEAT = [0.2, 0.11, 0.12, 0.13];
const RAISE = [1, 0.16, 0.1, 0.06];

export class Rig {
  readonly bones: THREE.Bone[] = [];
  readonly container = new THREE.Group();
  readonly skeleton: THREE.Skeleton;
  readonly rest = boneRest();
  private readonly headDir = new THREE.Vector3();
  private readonly dirs = SPINE_Z.map(() => new THREE.Vector3());
  private readonly t = new THREE.Vector3();
  private readonly x = new THREE.Vector3();
  private readonly y = new THREE.Vector3();
  private readonly z = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private scale = 1;

  constructor() {
    for (let i = 0; i < BONE_COUNT; i++) {
      const bone = new THREE.Bone();
      bone.position.copy(this.rest[i]);
      this.container.add(bone);
      this.bones.push(bone);
    }
    this.container.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(this.bones);
  }

  pose(path: Trajectory, p: Pose): void {
    const bones = this.bones;
    const n = SPINE_Z.length;
    this.scale = p.scale;
    path.tangent(p.d, this.headDir);
    for (let i = 0; i < n; i++) {
      const b = ROOT_Z - SPINE_Z[i];
      const d = p.d - b * p.scale;
      const dir = this.dirs[i];
      path.tangent(d, this.t);
      dir.copy(this.headDir).lerp(this.t, p.follow).normalize();
      // Orientation from heading, world up and bank.
      this.z.copy(dir);
      this.y.copy(UP).addScaledVector(this.z, -this.z.y).normalize();
      this.y.applyAxisAngle(this.z, path.bank(d) + p.roll);
      this.x.crossVectors(this.y, this.z).normalize();
      this.y.crossVectors(this.z, this.x);
      this.m.makeBasis(this.x, this.y, this.z);
      bones[i].quaternion.setFromRotationMatrix(this.m);
      // Tail beat: a wave travelling down the body, growing toward the fluke.
      const k = b / 31;
      const pitch = p.amp * (0.012 + 0.19 * k * k) * Math.sin(p.phase - b * 0.13);
      this.q.setFromAxisAngle(AX, pitch);
      bones[i].quaternion.multiply(this.q);
      dir.set(0, 0, 1).applyQuaternion(bones[i].quaternion);
      bones[i].scale.setScalar(p.scale);
    }
    path.position(p.d, bones[0].position);
    this.v.set(0, 1, 0).applyQuaternion(bones[0].quaternion);
    bones[0].position.addScaledVector(this.v, p.amp * 0.22 * p.scale * Math.sin(p.phase + 1.2));
    for (let i = 1; i < n; i++) {
      this.v.copy(this.dirs[i - 1]).add(this.dirs[i]).normalize();
      bones[i].position.copy(bones[i - 1].position).addScaledVector(this.v, -(SPINE_Z[i - 1] - SPINE_Z[i]) * p.scale);
    }

    // Fluke: lags behind the tail stock so the stroke looks soft.
    const tail = bones[n - 1];
    const fluke = bones[BONE_FLUKE];
    const lag = p.phase - 31 * 0.13;
    fluke.position.copy(this.rest[BONE_FLUKE]).sub(this.rest[n - 1]).multiplyScalar(p.scale).applyQuaternion(tail.quaternion).add(tail.position);
    this.q.setFromAxisAngle(AX, p.amp * 0.4 * Math.sin(lag - 1.25));
    fluke.quaternion.copy(tail.quaternion).multiply(this.q);
    fluke.scale.setScalar(p.scale);
    for (let i = 0; i < 2; i++) {
      const [index, side] = TIPS[i];
      const tip = bones[index];
      tip.position.copy(this.rest[index]).sub(this.rest[BONE_FLUKE]).multiplyScalar(p.scale).applyQuaternion(fluke.quaternion).add(fluke.position);
      this.q.setFromAxisAngle(AX, p.amp * 0.24 * Math.sin(lag - 2.3));
      tip.quaternion.copy(fluke.quaternion).multiply(this.q);
      this.q.setFromAxisAngle(AZ, side * p.amp * 0.08 * Math.sin(lag - 2.6));
      tip.quaternion.multiply(this.q);
      tip.scale.setScalar(p.scale);
    }

    this.poseFin(BONE_FIN_L, 1, p.phase, p.amp, p.raiseL, p.sweepL, p.scale);
    this.poseFin(BONE_FIN_R, -1, p.phase, p.amp, p.raiseR, p.sweepR, p.scale);
  }

  private poseFin(base: number, side: 1 | -1, phase: number, amp: number, raise: number, sweep: number, scale: number) {
    const bones = this.bones;
    // The shoulder sits between spine stations 1 and 2.
    const t = (SPINE_Z[1] - FIN_ROOT.z) / (SPINE_Z[1] - SPINE_Z[2]);
    const root = bones[base];
    this.v.copy(FIN_ROOT);
    this.v.x *= side;
    this.transform(1, this.v, root.position).multiplyScalar(1 - t);
    this.transform(2, this.v, this.w);
    root.position.addScaledVector(this.w, t);
    root.quaternion.copy(bones[1].quaternion).slerp(bones[2].quaternion, t);
    for (let k = 0; k < 4; k++) {
      const bone = bones[base + k];
      if (k > 0) {
        const prev = bones[base + k - 1];
        bone.position
          .copy(this.rest[base + k])
          .sub(this.rest[base + k - 1])
          .multiplyScalar(scale)
          .applyQuaternion(prev.quaternion)
          .add(prev.position);
        bone.quaternion.copy(prev.quaternion);
      }
      if (k === 0) {
        this.q.setFromAxisAngle(AY, side * sweep);
        bone.quaternion.multiply(this.q);
      }
      const beat = amp * BEAT[k] * Math.sin(phase - 0.5 - k * 0.8);
      this.q.setFromAxisAngle(AZ, side * (beat + raise * RAISE[k]));
      bone.quaternion.multiply(this.q);
      this.v.copy(FIN_DIR);
      this.v.x *= side;
      this.q.setFromAxisAngle(this.v, side * amp * 0.1 * Math.sin(phase + 0.5 - k * 0.8));
      bone.quaternion.multiply(this.q);
      bone.scale.setScalar(scale);
    }
  }

  /** World position of a rest-space point that rides rigidly on one bone. */
  transform(bone: number, restPoint: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const b = this.bones[bone];
    return out.copy(restPoint).sub(this.rest[bone]).multiplyScalar(this.scale).applyQuaternion(b.quaternion).add(b.position);
  }

  private readonly sv = new THREE.Vector3();
  private readonly acc = new THREE.Vector3();

  /** World position of a skinned vertex, computed on the CPU. */
  vertex(geometry: THREE.BufferGeometry, index: number, out: THREE.Vector3): THREE.Vector3 {
    const pos = geometry.attributes.position;
    const si = geometry.attributes.skinIndex;
    const sw = geometry.attributes.skinWeight;
    this.sv.fromBufferAttribute(pos as THREE.BufferAttribute, index);
    this.acc.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(index, k);
      if (w === 0) continue;
      this.transform(si.getComponent(index, k), this.sv, this.w);
      this.acc.addScaledVector(this.w, w);
    }
    return out.copy(this.acc);
  }
}
