// First-person looking and walking: drag to look, keys or floor clicks to walk.
import * as THREE from "three";

export const EYE_HEIGHT = 1.62;

export interface Pose {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
}

/** Footprints of the furniture: minX, maxX, minZ, maxZ. */
const OBSTACLES: [number, number, number, number][] = [
  [-3.6, -1.22, -0.72, 1.68], // bed and nightstand
  [2.72, 3.6, -1.12, 0.62], // desk
  [2.18, 2.68, -0.45, 0.06], // chair
  [3.12, 3.6, 1.5, 3.5], // bookshelf
  [-3.05, -1.98, -2.85, -1.85], // armchair
  [-3.6, -2.88, -1.66, -0.95], // gramophone
  [-3.35, -2.75, -3.75, -3.1], // diving helmet
  [1.95, 2.45, -3.38, -2.86], // bell pedestal
  [1.28, 1.82, -2.45, -1.95], // telescope
  [-1.88, -1.36, -3.1, -2.6], // side table
  [-1.2, 1.2, -4.0, -3.5], // window seat
];
const MARGIN = 0.2;

export const clampToRoom = (p: THREE.Vector3) => {
  p.x = THREE.MathUtils.clamp(p.x, -3.25, 3.25);
  p.z = THREE.MathUtils.clamp(p.z, -3.4, 3.85);
};

function blocked(x: number, z: number) {
  return OBSTACLES.some(([x0, x1, z0, z1]) => x > x0 - MARGIN && x < x1 + MARGIN && z > z0 - MARGIN && z < z1 + MARGIN);
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function poseLookingAt(position: THREE.Vector3, target: THREE.Vector3): Pose {
  const d = target.clone().sub(position);
  return { position: position.clone(), yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
}

export function createControls(camera: THREE.PerspectiveCamera) {
  const position = new THREE.Vector3(0.3, EYE_HEIGHT, 3.0);
  let yaw = 0.04;
  let pitch = 0;
  const keys = new Set<string>();
  const velocity = new THREE.Vector3();
  let bobbing = 0;

  let flight: { from: Pose; to: Pose; t: number; duration: number; done?: () => void } | null = null;
  let walkTo: THREE.Vector3 | null = null;
  let turning: { yaw: number; pitch: number; t: number } | null = null;

  function apply() {
    camera.position.copy(position);
    camera.position.y += Math.sin(bobbing) * 0.018;
    camera.rotation.set(pitch, yaw, 0, "YXZ");
  }

  return {
    get position() {
      return position;
    },
    get flying() {
      return flight !== null;
    },
    keyDown(code: string) {
      keys.add(code);
      walkTo = null;
    },
    keyUp(code: string) {
      keys.delete(code);
    },
    releaseAll() {
      keys.clear();
    },
    look(dx: number, dy: number) {
      turning = null;
      yaw += dx * 0.0032;
      pitch = THREE.MathUtils.clamp(pitch + dy * 0.0028, -1.2, 1.2);
    },
    /** Glides to a viewpoint. */
    flyTo(to: Pose, duration = 1.6, done?: () => void) {
      walkTo = null;
      turning = null;
      flight = { from: { position: position.clone(), yaw, pitch }, to, t: 0, duration, done };
    },
    /** Turns to face a point without moving. */
    faceTowards(target: THREE.Vector3) {
      const pose = poseLookingAt(position, target);
      turning = { yaw: pose.yaw, pitch: pose.pitch, t: 0 };
    },
    walkToPoint(point: THREE.Vector3) {
      walkTo = new THREE.Vector3(point.x, position.y, point.z);
      clampToRoom(walkTo);
    },
    get wantsToMove() {
      return ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].some((k) => keys.has(k));
    },
    update(dt: number, frozen: boolean) {
      if (flight) {
        flight.t = Math.min(1, flight.t + dt / flight.duration);
        const k = flight.t * flight.t * (3 - 2 * flight.t);
        position.lerpVectors(flight.from.position, flight.to.position, k);
        yaw = flight.from.yaw + wrap(flight.to.yaw - flight.from.yaw) * k;
        pitch = flight.from.pitch + (flight.to.pitch - flight.from.pitch) * k;
        if (flight.t >= 1) {
          const done = flight.done;
          flight = null;
          done?.();
        }
        apply();
        return;
      }
      if (turning) {
        turning.t += dt;
        const k = Math.min(1, dt * 3);
        yaw += wrap(turning.yaw - yaw) * k;
        pitch += (turning.pitch - pitch) * k;
        if (turning.t > 1.6) turning = null;
      }
      const forward = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
      const side = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
      yaw += ((keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0)) * dt * 1.8;

      const want = new THREE.Vector3(side, 0, -forward).normalize().multiplyScalar(frozen ? 0 : 2.3).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      if (walkTo && !frozen) {
        const d = walkTo.clone().sub(position);
        d.y = 0;
        if (d.length() < 0.06) walkTo = null;
        else want.copy(d.normalize().multiplyScalar(Math.min(2.3, 0.5 + d.length() * 2)));
      }
      velocity.lerp(want, Math.min(1, dt * 10));
      if (velocity.lengthSq() > 1e-4) {
        // slide along whatever is in the way
        const nx = position.x + velocity.x * dt;
        const nz = position.z + velocity.z * dt;
        const stuck = blocked(position.x, position.z);
        let moved = false;
        if (stuck || !blocked(nx, position.z)) {
          position.x = nx;
          moved = true;
        }
        if (stuck || !blocked(position.x, nz)) {
          position.z = nz;
          moved = true;
        }
        if (!moved) walkTo = null;
        clampToRoom(position);
        if (moved) bobbing += dt * velocity.length() * 3.6;
      }
      if (!frozen) position.y += (EYE_HEIGHT - position.y) * Math.min(1, dt * 6);
      apply();
    },
  };
}
export type Controls = ReturnType<typeof createControls>;
