import * as THREE from "three";
import type { Suite } from "./suite";

const REST = 0.02; // the cork on the floor, lying on its side

/** The bottle by the left window: a cork that really flies, and two glasses that fill. */
export class Champagne {
  open = false;
  private readonly bottle: THREE.Object3D;
  private readonly cork: THREE.Object3D;
  private readonly wine: THREE.Object3D[];
  private readonly home = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3(0.4, 0.2, -1).normalize();
  private readonly lying = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.45, 0, 0.9));
  private flying = false;
  private level = 0;
  private wanted = 0;
  private wait = 0;

  constructor(private readonly suite: Suite) {
    this.bottle = suite.node("bottle");
    this.cork = suite.node("cork");
    this.wine = [suite.node("wine0"), suite.node("wine1")];
    this.home.copy(this.cork.position);
    this.pour();
  }

  pop() {
    if (this.open) return;
    this.open = this.flying = true;
    this.suite.group.attach(this.cork);
    this.velocity.set(0.2, 1, 0.02).applyQuaternion(this.bottle.quaternion).multiplyScalar(3.4).add(new THREE.Vector3(0.9, 0, 0.05)); // along the window, not into the guest's face
    this.wanted = 1;
    this.wait = 0.6;
  }

  /** One sip from both glasses. Returns true if the house had to pour again. */
  sip() {
    const empty = this.wanted < 0.4;
    this.wanted = empty ? 1 : this.wanted - 0.3;
    return empty;
  }

  /** As it was before midnight. */
  seal() {
    this.open = this.flying = false;
    this.bottle.add(this.cork);
    this.cork.position.copy(this.home);
    this.cork.quaternion.identity();
    this.cork.visible = true;
    this.level = this.wanted = 0;
    this.pour();
  }

  /** For a room that is built again: the cork has gone under the bed. */
  leaveOpen() {
    this.open = true;
    this.cork.visible = false;
    this.level = this.wanted = 1;
    this.pour();
  }

  private pour() {
    for (const w of this.wine) {
      w.visible = this.level > 0.02;
      w.scale.setScalar(Math.max(0.02, Math.cbrt(this.level)));
    }
  }

  update(dt: number) {
    if (this.wait > 0) this.wait -= dt;
    else if (Math.abs(this.wanted - this.level) > 0.001) {
      this.level += THREE.MathUtils.clamp(this.wanted - this.level, -dt * 0.9, dt * 0.7);
      this.pour();
    }
    if (!this.flying) return;
    const { cork, velocity } = this;
    velocity.y -= 9.8 * dt;
    cork.position.addScaledVector(velocity, dt);
    const speed = velocity.length();
    cork.quaternion.premultiply(this.turn.setFromAxisAngle(this.axis, Math.min(speed, 4) * 5 * dt));
    if (cork.position.y > REST) return;
    cork.position.y = REST;
    velocity.set(velocity.x * 0.6, Math.abs(velocity.y) * 0.42, velocity.z * 0.6);
    if (velocity.y > 0.35) return;
    velocity.y = 0;
    cork.quaternion.slerp(this.lying, 1 - Math.exp(-dt * 14));
    velocity.multiplyScalar(Math.exp(-dt * 5));
    if (speed < 0.05 && cork.quaternion.angleTo(this.lying) < 0.02) this.flying = false;
  }
}
