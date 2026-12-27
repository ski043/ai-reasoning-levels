/** First-person movement: drag to look, WASD or click the floor to walk. */
import * as THREE from "three";
import { clamp, smooth } from "./noise";
import { BOUNDS, COLLIDERS, DOOR_HALF, EYE, PLAYER_RADIUS, SEATS, STAND, surfaceAt, type Pose, type SeatId,
  type Surface } from "./places";

const MOVE_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

export function createControls(
  camera: THREE.PerspectiveCamera,
  element: HTMLElement,
  events: {
    onClick: (x: number, y: number) => void;
    onMove: (x: number, y: number) => void;
    onKey: (code: string) => void;
    onStep: (surface: Surface) => void;
    /** the guest is walking into the closed balcony doors */
    onBumpDoors: () => void;
    doorsBlock: () => boolean;
    onSeatChange: (seat: SeatId | null) => void;
  },
) {
  const position = new THREE.Vector2(0.15, 3.05); // x, z
  const velocity = new THREE.Vector2();
  let yaw = 0.02;
  let pitch = 0.02;
  let targetYaw = yaw;
  let targetPitch = pitch;
  let height = EYE;
  let bob = 0;
  let stride = 0;
  const keys = new Set<string>();
  let walkTo: THREE.Vector2 | null = null;
  let stuck = 0;
  let seat: SeatId | null = null;
  let enabled = true;
  let glide: {
    t: number;
    duration: number;
    from: THREE.Vector3;
    to: THREE.Vector3;
    fromYaw: number;
    toYaw: number;
    fromPitch: number;
    toPitch: number;
  } | null = null;

  /* ---- input ---- */
  let pointer: { id: number; x: number; y: number; travelled: number } | null = null;
  const locked = () => document.pointerLockElement === element;

  const down = (e: PointerEvent) => {
    if (!enabled) return;
    element.focus();
    if (locked()) {
      const r = element.getBoundingClientRect();
      events.onClick(r.left + r.width / 2, r.top + r.height / 2);
      return;
    }
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, travelled: 0 };
    element.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!enabled) return;
    if (locked()) {
      turn(e.movementX * 0.0022, e.movementY * 0.0022);
      return;
    }
    if (pointer && e.pointerId === pointer.id) {
      const dx = e.clientX - pointer.x;
      const dy = e.clientY - pointer.y;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.travelled += Math.abs(dx) + Math.abs(dy);
      if (pointer.travelled > 4) {
        const k = (camera.fov / 70) * 0.0042;
        turn(-dx * k, -dy * k);
        element.style.cursor = "grabbing";
      }
    }
    events.onMove(e.clientX, e.clientY);
  };
  const up = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    if (pointer.travelled <= 6 && enabled) events.onClick(e.clientX, e.clientY);
    pointer = null;
    element.style.cursor = "";
  };
  const turn = (dx: number, dy: number) => {
    targetYaw -= dx;
    targetPitch = clamp(targetPitch - dy, -1.25, 1.35);
    if (glide) glide = null;
  };
  const keydown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest?.("input, textarea, select, [role=dialog]")) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Space and Enter belong to a focused button or link
    if ((e.code === "Space" || e.code === "Enter") && target.closest?.("button, a")) return;
    if (MOVE_KEYS.includes(e.code) || e.code === "Space") e.preventDefault();
    keys.add(e.code);
    if (!e.repeat && enabled) events.onKey(e.code);
  };
  const keyup = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => keys.clear();
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    if (enabled) zoom = clamp(zoom + e.deltaY * 0.02, 32, 78);
  };
  let zoom = 70;
  let scope = false;

  element.addEventListener("pointerdown", down);
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", up);
  element.addEventListener("pointercancel", up);
  element.addEventListener("wheel", wheel, { passive: false });
  window.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  window.addEventListener("blur", blur);

  /* ---- movement ---- */
  const blocked = (x: number, z: number) => {
    if (x < BOUNDS.x0 + PLAYER_RADIUS || x > BOUNDS.x1 - PLAYER_RADIUS) return true;
    if (z > BOUNDS.z1 - PLAYER_RADIUS || z < BOUNDS.z0) return true;
    for (const [x0, x1, z0, z1] of COLLIDERS) {
      const dx = x - clamp(x, x0, x1);
      const dz = z - clamp(z, z0, z1);
      if (dx * dx + dz * dz < PLAYER_RADIUS * PLAYER_RADIUS) return true;
    }
    if (events.doorsBlock()) {
      if (Math.abs(x) < DOOR_HALF && Math.abs(z + 3.72) < PLAYER_RADIUS + 0.05) return true;
    } else if (z > -4.68 - PLAYER_RADIUS && z < -3.72) {
      // the two leaves, swung out onto the balcony
      const across = Math.abs(Math.abs(x) - 1.0);
      if (across < PLAYER_RADIUS + 0.04) return true;
    }
    return false;
  };

  const angles = (from: THREE.Vector3, to: THREE.Vector3) => {
    const d = to.clone().sub(from);
    return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
  };

  const glideTo = (pose: Pose, duration = 1.6) => {
    const to = new THREE.Vector3(...pose.position);
    const a = angles(to, new THREE.Vector3(...pose.look));
    let toYaw = a.yaw;
    while (toYaw - yaw > Math.PI) toYaw -= Math.PI * 2;
    while (toYaw - yaw < -Math.PI) toYaw += Math.PI * 2;
    glide = {
      t: 0,
      duration,
      from: new THREE.Vector3(position.x, height, position.y),
      to,
      fromYaw: yaw,
      toYaw,
      fromPitch: pitch,
      toPitch: a.pitch,
    };
    walkTo = null;
    velocity.set(0, 0);
  };

  const standUp = () => {
    if (!seat) return;
    const [x, z] = STAND[seat];
    seat = null;
    events.onSeatChange(null);
    glideTo({ position: [x, EYE, z], look: [x - Math.sin(yaw), EYE - 0.05, z - Math.cos(yaw)] }, 0.9);
  };

  return {
    position,
    get yaw() {
      return yaw;
    },
    get seat() {
      return seat;
    },
    get gliding() {
      return glide !== null;
    },
    get telescope() {
      return scope;
    },
    locked,
    setEnabled(value: boolean) {
      enabled = value;
      if (!value) {
        keys.clear();
        pointer = null;
      }
    },
    setTelescope(value: boolean) {
      scope = value;
    },
    lockPointer() {
      // may be refused inside a sandboxed frame; dragging always works
      try {
        if (locked()) document.exitPointerLock();
        else void (element.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
      } catch {}
    },
    sit(id: SeatId) {
      seat = id;
      events.onSeatChange(id);
      glideTo(SEATS[id], 1.8);
    },
    standUp,
    visit(pose: Pose) {
      if (seat) {
        seat = null;
        events.onSeatChange(null);
      }
      glideTo(pose, 2.2);
    },
    walk(x: number, z: number) {
      if (seat) standUp();
      walkTo = new THREE.Vector2(x, z);
      stuck = 0;
    },
    /** Place the camera directly (used for the opening shot). */
    pose(p: Pose) {
      position.set(p.position[0], p.position[2]);
      height = p.position[1];
      const a = angles(new THREE.Vector3(...p.position), new THREE.Vector3(...p.look));
      yaw = targetYaw = a.yaw;
      pitch = targetPitch = a.pitch;
      glide = null;
    },
    glideTo,
    update(dt: number) {
      const running = keys.has("ShiftLeft") || keys.has("ShiftRight");
      const forward = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
      const strafe = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
      const spin = (keys.has("ArrowLeft") ? 1 : 0) - (keys.has("ArrowRight") ? 1 : 0);
      if (enabled && spin) targetYaw += spin * dt * 1.9;
      const moving = enabled && (forward !== 0 || strafe !== 0);
      if (moving) {
        walkTo = null;
        if (seat) standUp();
        else if (glide) glide = null;
      }

      if (glide) {
        glide.t = Math.min(1, glide.t + dt / glide.duration);
        const k = smooth(0, 1, glide.t);
        const p = glide.from.clone().lerp(glide.to, k);
        // between room and balcony the only way is through the doorway, not the wall
        const cross = (glide.from.z + 3.72) / (glide.from.z - glide.to.z);
        if (cross > 0 && cross < 1) {
          const straight = glide.from.x + (glide.to.x - glide.from.x) * cross;
          const door = clamp(straight, -0.6, 0.6);
          if (door !== straight) {
            p.x = k < cross ? THREE.MathUtils.lerp(glide.from.x, door, k / cross) : THREE.MathUtils.lerp(door, glide.to.x, (k - cross) / (1 - cross));
          }
        }
        position.set(p.x, p.z);
        height = p.y;
        yaw = targetYaw = glide.fromYaw + (glide.toYaw - glide.fromYaw) * k;
        pitch = targetPitch = glide.fromPitch + (glide.toPitch - glide.fromPitch) * k;
        if (glide.t >= 1) glide = null;
      } else if (!seat) {
        const want = new THREE.Vector2();
        const speed = running ? 3.6 : 2.1;
        if (moving) {
          const sin = Math.sin(yaw);
          const cos = Math.cos(yaw);
          want.set(-sin * forward + cos * strafe, -cos * forward - sin * strafe).normalize().multiplyScalar(speed);
        } else if (walkTo) {
          want.subVectors(walkTo, position);
          const d = want.length();
          if (d < 0.08) walkTo = null;
          else want.multiplyScalar(Math.min(speed * 0.9, d * 4 + 0.3) / d);
        }
        velocity.lerp(want, 1 - Math.exp(-dt * 10));
        const nx = position.x + velocity.x * dt;
        const nz = position.y + velocity.y * dt;
        const before = position.clone();
        if (!blocked(nx, position.y)) position.x = nx;
        else velocity.x = 0;
        if (!blocked(position.x, nz)) position.y = nz;
        else {
          if (events.doorsBlock() && Math.abs(position.x) < DOOR_HALF && Math.abs(position.y + 3.72) < 0.5) events.onBumpDoors();
          velocity.y = 0;
        }
        const moved = before.distanceTo(position);
        if (walkTo) {
          stuck = moved < dt * 0.25 ? stuck + dt : 0;
          if (stuck > 0.4) walkTo = null;
        }
        if (moved > 0.0005) {
          stride += moved;
          bob += moved * 8.4;
          if (stride > 0.68) {
            stride = 0;
            events.onStep(surfaceAt(position.x, position.y));
          }
        }
        height += (EYE - height) * Math.min(1, dt * 6);
      }

      const ease = 1 - Math.exp(-dt * 22);
      yaw += (targetYaw - yaw) * ease;
      pitch += (targetPitch - pitch) * ease;
      const sway = seat || glide ? 0 : Math.sin(bob) * 0.012 * Math.min(1, velocity.length());
      camera.position.set(position.x, height + sway, position.y);
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      const fov = scope ? 13 : zoom;
      if (Math.abs(camera.fov - fov) > 0.05) {
        camera.fov += (fov - camera.fov) * Math.min(1, dt * 7);
        camera.updateProjectionMatrix();
      }
    },
    dispose() {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      element.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
      if (locked()) document.exitPointerLock();
    },
  };
}

export type Controls = ReturnType<typeof createControls>;
