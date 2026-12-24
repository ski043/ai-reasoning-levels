/*
 * First-person exploring: drag to look, WASD or arrows to walk, scroll to zoom,
 * and a handful of smooth glides to the good seats. No pointer lock, so it works
 * inside an iframe.
 */
import * as THREE from "three";

const EYE = 1.65;
const RADIUS = 0.26;
const WALK = 2.0;

export interface Pose {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
}

/** The pose at `from`, looking at `at`. */
export function poseLookingAt(from: [number, number, number], at: [number, number, number]): Pose {
  const d = new THREE.Vector3(...at).sub(new THREE.Vector3(...from));
  return {
    position: new THREE.Vector3(...from),
    yaw: Math.atan2(-d.x, -d.z),
    pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)),
  };
}

// Furniture footprints: [minX, maxX, minZ, maxZ].
const BLOCKS: [number, number, number, number][] = [
  [-2.6, -0.5, 1.62, 4], // bed
  [-2.14, -0.96, 1.05, 1.62], // trunk
  [-3.3, -2.6, 3.28, 4], // nightstands
  [-0.48, 0.18, 3.28, 4],
  [2.72, 3.6, -0.68, 0.98], // desk
  [2.14, 2.72, -0.14, 0.38], // chair
  [-2.92, -1.9, -2.24, -1.26], // armchair
  [-3.4, -2.68, -1.02, -0.34], // gramophone table
  [-3.4, -2.9, -3.12, -2.64], // floor lamp
  [1.68, 2.28, -3.02, -2.42], // red button
  [2.96, 3.6, 3.3, 4], // sea fan
];

export interface Controls {
  update(dt: number): void;
  /** Glide to a pose. `seated` keeps the height until the guest walks away. */
  glide(pose: Pose, seconds: number, seated?: boolean): void;
  isSeated(): boolean;
  /** Camera shake in metres, applied on top of the guest's own position. */
  shake(amount: number): void;
  enabled: boolean;
  /** Called when the guest takes over (moves or looks) themselves. */
  onGuestInput: (() => void) | null;
  onClick: ((x: number, y: number) => void) | null;
  onHover: ((x: number, y: number) => void) | null;
  onLeave: (() => void) | null;
  dispose(): void;
}

export function createControls(camera: THREE.PerspectiveCamera, element: HTMLElement, reducedMotion: boolean): Controls {
  const position = new THREE.Vector3(0.75, EYE, 2.7);
  const velocity = new THREE.Vector2();
  let yaw = 0.13;
  let pitch = -0.02;
  let targetYaw = yaw;
  let targetPitch = pitch;
  let fov = camera.fov;
  let targetFov = fov;
  let seated = false;
  let shakeAmount = 0;
  let bob = 0;
  let time = 0;
  let glide: { from: Pose; to: Pose; t: number; seconds: number } | null = null;
  const keys = new Set<string>();
  let pointer: { id: number; x: number; y: number; moved: number } | null = null;

  const api: Controls = {
    enabled: true,
    onGuestInput: null,
    onClick: null,
    onHover: null,
    onLeave: null,
    isSeated: () => seated,
    shake(amount) {
      shakeAmount = reducedMotion ? 0 : amount;
    },
    glide(pose, seconds, sit = false) {
      let turn = (pose.yaw - yaw) % (Math.PI * 2);
      if (turn > Math.PI) turn -= Math.PI * 2;
      if (turn < -Math.PI) turn += Math.PI * 2;
      glide = {
        from: { position: position.clone(), yaw, pitch },
        to: { position: pose.position.clone(), yaw: yaw + turn, pitch: pose.pitch },
        t: 0,
        seconds: reducedMotion ? 0.01 : seconds,
      };
      seated = sit;
      velocity.set(0, 0);
    },
    update,
    dispose,
  };

  const inUi = (target: EventTarget | null) =>
    target instanceof Element && !!target.closest('input, textarea, select, button, a, [data-ui="true"]');

  const MOVES = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"];

  function keydown(e: KeyboardEvent) {
    if (!api.enabled || inUi(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!MOVES.includes(e.code)) return;
    e.preventDefault();
    keys.add(e.code);
    api.onGuestInput?.();
  }
  const keyup = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => {
    keys.clear();
    pointer = null;
  };

  function pointerdown(e: PointerEvent) {
    if (!api.enabled || e.button > 0 || pointer) return;
    element.focus({ preventScroll: true });
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    element.setPointerCapture(e.pointerId);
  }
  function pointermove(e: PointerEvent) {
    if (!pointer) {
      api.onHover?.(e.clientX, e.clientY);
      return;
    }
    if (e.pointerId !== pointer.id) return;
    const dx = e.clientX - pointer.x;
    const dy = e.clientY - pointer.y;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.moved += Math.abs(dx) + Math.abs(dy);
    if (pointer.moved < 4) return;
    const speed = (fov / 62) * (2.6 / Math.max(element.clientHeight, 500));
    // Drag the world, as if turning it by hand.
    targetYaw += dx * speed;
    targetPitch = THREE.MathUtils.clamp(targetPitch + dy * speed, -1.25, 1.3);
    if (glide) glide = null;
    api.onGuestInput?.();
    api.onLeave?.();
  }
  function pointerup(e: PointerEvent) {
    if (!pointer || e.pointerId !== pointer.id) return;
    const click = pointer.moved < 6 && e.type === "pointerup";
    pointer = null;
    if (click) api.onClick?.(e.clientX, e.clientY);
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    targetFov = THREE.MathUtils.clamp(targetFov + e.deltaY * 0.03, 36, 74);
  }
  const leave = () => api.onLeave?.();

  window.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  window.addEventListener("blur", blur);
  element.addEventListener("pointerdown", pointerdown);
  element.addEventListener("pointermove", pointermove);
  element.addEventListener("pointerup", pointerup);
  element.addEventListener("pointercancel", pointerup);
  element.addEventListener("pointerleave", leave);
  element.addEventListener("wheel", wheel, { passive: false });

  function blocked(x: number, z: number) {
    if (x < -3.6 + RADIUS + 0.06 || x > 3.6 - RADIUS - 0.06 || z < -3.98 + RADIUS || z > 4 - RADIUS) return true;
    return BLOCKS.some(([x0, x1, z0, z1]) => x > x0 - RADIUS && x < x1 + RADIUS && z > z0 - RADIUS && z < z1 + RADIUS);
  }

  function update(dt: number) {
    time += dt;
    const forward = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const strafe = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const turn = (keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0);
    if (api.enabled) targetYaw += turn * dt * 1.7;

    if ((forward || strafe) && api.enabled && glide) glide = null;
    if ((forward || strafe) && seated) {
      seated = false;
      // Stand up beside the furniture, not inside it.
      if (blocked(position.x, position.z)) standUp();
    }

    if (glide) {
      glide.t = Math.min(1, glide.t + dt / glide.seconds);
      const k = glide.t * glide.t * (3 - 2 * glide.t);
      position.lerpVectors(glide.from.position, glide.to.position, k);
      yaw = targetYaw = THREE.MathUtils.lerp(glide.from.yaw, glide.to.yaw, k);
      pitch = targetPitch = THREE.MathUtils.lerp(glide.from.pitch, glide.to.pitch, k);
      if (glide.t >= 1) glide = null;
    } else {
      const speed = WALK * (keys.has("ShiftLeft") || keys.has("ShiftRight") ? 1.7 : 1);
      const length = Math.hypot(forward, strafe) || 1;
      const sin = Math.sin(targetYaw);
      const cos = Math.cos(targetYaw);
      const wantX = api.enabled ? ((-sin * forward + cos * strafe) / length) * speed : 0;
      const wantZ = api.enabled ? ((-cos * forward - sin * strafe) / length) * speed : 0;
      const ease = 1 - Math.exp(-dt * 10);
      velocity.x += (wantX - velocity.x) * ease;
      velocity.y += (wantZ - velocity.y) * ease;
      if (!seated) {
        const nx = position.x + velocity.x * dt;
        const nz = position.z + velocity.y * dt;
        if (!blocked(nx, position.z)) position.x = nx;
        else velocity.x = 0;
        if (!blocked(position.x, nz)) position.z = nz;
        else velocity.y = 0;
        position.y += (EYE - position.y) * (1 - Math.exp(-dt * 5));
      }
      const smooth = 1 - Math.exp(-dt * 18);
      yaw += (targetYaw - yaw) * smooth;
      pitch += (targetPitch - pitch) * smooth;
    }

    const pace = Math.min(velocity.length() / WALK, 1.4);
    bob += dt * pace * 8.2;
    camera.position.copy(position);
    if (!reducedMotion) camera.position.y += Math.sin(bob) * 0.018 * pace + Math.sin(time * 0.9) * 0.0035;
    if (shakeAmount > 0) {
      camera.position.x += Math.sin(time * 41) * shakeAmount * 0.7 + Math.sin(time * 23) * shakeAmount * 0.4;
      camera.position.y += Math.sin(time * 37) * shakeAmount;
    }
    camera.rotation.set(pitch, yaw, 0, "YXZ");

    fov += (targetFov - fov) * (1 - Math.exp(-dt * 8));
    // Keep a sensible horizontal view in a narrow or tall window.
    const widen = camera.aspect < 1.3 ? Math.min(1.3 / camera.aspect, 1.6) : 1;
    const effective = (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * widen) * 180) / Math.PI;
    if (Math.abs(camera.fov - effective) > 0.01) {
      camera.fov = effective;
      camera.updateProjectionMatrix();
    }
  }

  /** Step to the nearest free spot. */
  function standUp() {
    for (let d = 0.1; d < 3; d += 0.1) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const x = position.x + Math.cos(a) * d;
        const z = position.z + Math.sin(a) * d;
        if (!blocked(x, z)) {
          position.x = x;
          position.z = z;
          return;
        }
      }
    }
  }

  function dispose() {
    window.removeEventListener("keydown", keydown);
    window.removeEventListener("keyup", keyup);
    window.removeEventListener("blur", blur);
    element.removeEventListener("pointerdown", pointerdown);
    element.removeEventListener("pointermove", pointermove);
    element.removeEventListener("pointerup", pointerup);
    element.removeEventListener("pointercancel", pointerup);
    element.removeEventListener("pointerleave", leave);
    element.removeEventListener("wheel", wheel);
  }

  return api;
}
