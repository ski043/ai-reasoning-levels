/** Looking around and walking about the room. */
import * as THREE from "three";
import { clamp01, damp, easeInOut, lerp } from "./shared";

export type ViewName = "entry" | "window" | "seat" | "bed" | "desk" | "button" | "switch" | "south" | "tidecal" | "witness" | "chart";

type View = {
  at: [number, number, number];
  look: [number, number, number];
  /** Sitting or lying down: where you stand when you get up. */
  stand?: [number, number];
  fov?: number;
};

export const VIEWS: Record<ViewName, View> = {
  entry: { at: [0.25, 1.62, 2.7], look: [0, 1.95, -3.7] },
  window: { at: [0.05, 1.62, -1.55], look: [0, 2.08, -5] },
  seat: { at: [-0.95, 1.32, -2.98], look: [0.55, 2.12, -6.6], stand: [-0.95, -2.5], fov: 70 },
  bed: { at: [-3.56, 1.1, 0.5], look: [-2.88, 4.3, 0.46], stand: [-1.65, 0.5], fov: 72 },
  desk: { at: [2.5, 1.66, -1.2], look: [3.8, 0.82, -1.55] },
  button: { at: [2.0, 1.6, -1.55], look: [3.0, 1.08, -2.85] },
  switch: { at: [-2.55, 1.55, -2.2], look: [-3.02, 1.42, -3.7] },
  south: { at: [0.5, 1.64, 0.2], look: [1.1, 1.75, 3.7] },
  tidecal: { at: [1.9, 1.76, 1.75], look: [1.98, 1.8, 3.7] },
  chart: { at: [-2.3, 1.75, 1.9], look: [-2.55, 2.1, 3.7] },
  witness: { at: [0.32, 1.72, 0.7], look: [0.22, 2.14, -4.2] },
};

// furniture you cannot walk through: x0, x1, z0, z1
const OBSTACLES = [
  [-4.3, -1.95, -0.45, 1.45],
  [-4.3, -3.68, -1.0, -0.45],
  [-4.3, -3.68, 1.45, 2.0],
  [-2.1, 2.1, -3.7, -3.1],
  [-2.95, -2.05, -3.7, -3.34],
  [2.05, 2.95, -3.7, -3.34],
  [2.75, 3.21, -3.01, -2.55],
  [3.38, 4.3, -2.42, -0.68],
  [2.76, 3.3, -1.8, -1.3],
  [3.64, 4.3, -0.46, 0.3],
  [3.86, 4.3, 0.55, 2.8],
  [-3.55, -2.5, 2.05, 3.05],
  [-2.4, -1.76, 2.76, 3.4],
  [-4.2, -3.66, 3.0, 3.56],
  [3.24, 3.66, 3.0, 3.44],
  [-0.2, 0.08, 3.4, 3.65],
];
const BODY = 0.17;
const EYE_HEIGHT = 1.62;
const FOV = 62;

const blocked = (x: number, z: number) =>
  Math.abs(x) > 4.06 || Math.abs(z) > 3.48 || OBSTACLES.some(([x0, x1, z0, z1]) => x > x0 - BODY && x < x1 + BODY && z > z0 - BODY && z < z1 + BODY);

type Handlers = {
  click(x: number, y: number): void;
  hover(x: number, y: number): void;
  leave(): void;
  moved(): void;
};

export function createControls(camera: THREE.PerspectiveCamera, element: HTMLElement, handlers: Handlers) {
  const position = new THREE.Vector3(...VIEWS.entry.at);
  let yaw = 0;
  let pitch = 0;
  let fov = FOV;
  let seated: [number, number] | null = null;
  let flight: { t: number; duration: number; from: number[]; to: number[] } | null = null;
  const keys = new Set<string>();
  const velocity = new THREE.Vector2();
  let drag: { id: number; x: number; y: number; total: number; started: number } | null = null;
  let lastTouched = -10;
  let now = 0;
  let stride = 0;
  let onStep: (() => void) | null = null;

  const angles = (from: THREE.Vector3, to: THREE.Vector3) => {
    const d = to.clone().sub(from);
    return [Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z))];
  };
  const point = new THREE.Vector3();
  [yaw, pitch] = angles(position, point.set(...VIEWS.entry.look));

  function goTo(at: THREE.Vector3, look: [number, number] | null, targetFov: number, duration?: number) {
    let [toYaw, toPitch] = look ?? [yaw, pitch];
    toYaw = yaw + Math.atan2(Math.sin(toYaw - yaw), Math.cos(toYaw - yaw));
    toPitch = Math.max(-1.45, Math.min(1.45, toPitch));
    const distance = position.distanceTo(at) + Math.abs(toYaw - yaw) * 0.5;
    flight = {
      t: 0,
      duration: duration ?? Math.min(1.9, 0.55 + distance * 0.2),
      from: [position.x, position.y, position.z, yaw, pitch, fov],
      to: [at.x, at.y, at.z, toYaw, toPitch, targetFov],
    };
    velocity.set(0, 0);
  }

  function view(name: ViewName, duration?: number) {
    const v = VIEWS[name];
    const at = new THREE.Vector3(...v.at);
    const [y, p] = angles(at, point.set(...v.look));
    goTo(at, [y, p], v.fov ?? FOV, duration);
    seated = v.stand ?? null;
  }

  function standUp() {
    if (!seated) return;
    goTo(new THREE.Vector3(seated[0], EYE_HEIGHT, seated[1]), [yaw, Math.min(pitch, 0.1)], FOV, 0.8);
    seated = null;
  }

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    element.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, total: 0, started: performance.now() };
  };
  const move = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) {
      handlers.hover(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.total += Math.abs(dx) + Math.abs(dy);
    if (drag.total < 5) return;
    const sensitivity = (fov / FOV) * 0.0031;
    yaw += dx * sensitivity;
    pitch = Math.max(-1.45, Math.min(1.45, pitch + dy * sensitivity));
    if (flight) flight = null;
    lastTouched = now;
    handlers.leave();
    handlers.moved();
  };
  const up = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const clicked = drag.total < 7 && performance.now() - drag.started < 600;
    drag = null;
    if (clicked) handlers.click(e.clientX, e.clientY);
  };
  const cancel = () => {
    drag = null;
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    fov = Math.max(34, Math.min(76, fov + e.deltaY * 0.025));
    lastTouched = now;
  };
  const MOVES = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
  const keyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || target?.closest("[data-ui]")) return;
    if (!MOVES.has(e.code)) return;
    e.preventDefault();
    keys.add(e.code);
    lastTouched = now;
  };
  const keyUp = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => keys.clear();

  element.addEventListener("pointerdown", down);
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", up);
  element.addEventListener("pointercancel", cancel);
  element.addEventListener("pointerleave", handlers.leave);
  element.addEventListener("wheel", wheel, { passive: false });
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  window.addEventListener("blur", blur);

  return {
    view,
    /** Walks to a spot on the floor, if there is room to stand there. */
    walk(x: number, z: number) {
      if (blocked(x, z)) return false;
      seated = null;
      goTo(new THREE.Vector3(x, EYE_HEIGHT, z), null, fov);
      return true;
    },
    /** Seconds since the guest last steered the camera. */
    idle: () => now - lastTouched,
    steering: () => drag !== null || keys.size > 0,
    onStep(callback: () => void) {
      onStep = callback;
    },
    update(dt: number, time: number) {
      now = time;
      const forward = Number(keys.has("KeyW") || keys.has("ArrowUp")) - Number(keys.has("KeyS") || keys.has("ArrowDown"));
      const strafe = Number(keys.has("KeyD")) - Number(keys.has("KeyA"));
      const turn = Number(keys.has("ArrowLeft")) - Number(keys.has("ArrowRight"));
      if (forward || strafe || turn) {
        flight = null;
        standUp();
        handlers.moved();
      }
      yaw += turn * dt * 1.9;
      if (flight) {
        flight.t += dt;
        const t = easeInOut(clamp01(flight.t / flight.duration));
        const v = flight.from.map((from, i) => lerp(from, flight!.to[i], t));
        position.set(v[0], v[1], v[2]);
        [, , , yaw, pitch, fov] = v;
        if (flight.t >= flight.duration) flight = null;
      } else if (!seated) {
        const speed = 2.3;
        const wantX = (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * speed;
        const wantZ = (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * speed;
        velocity.x = damp(velocity.x, wantX, 10, dt);
        velocity.y = damp(velocity.y, wantZ, 10, dt);
        const nx = position.x + velocity.x * dt;
        const nz = position.z + velocity.y * dt;
        // axis by axis, so that walls let you slide along them
        if (!blocked(nx, position.z)) position.x = nx;
        else velocity.x = 0;
        if (!blocked(position.x, nz)) position.z = nz;
        else velocity.y = 0;
        position.y = damp(position.y, EYE_HEIGHT, 6, dt);
        const pace = velocity.length();
        if (pace > 0.4) {
          const before = Math.floor(stride / Math.PI);
          stride += pace * dt * 3.6;
          if (Math.floor(stride / Math.PI) !== before) onStep?.();
        }
      }
      camera.position.copy(position);
      camera.position.y += Math.abs(Math.sin(stride)) * 0.022 * Math.min(1, velocity.length());
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      // keep the whole window in sight on narrow screens
      const wide = camera.aspect >= 1.25 ? fov : Math.min(92, fov * Math.pow(1.25 / camera.aspect, 0.6));
      if (Math.abs(camera.fov - wide) > 0.01) {
        camera.fov = wide;
        camera.updateProjectionMatrix();
      }
    },
    dispose() {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", cancel);
      element.removeEventListener("pointerleave", handlers.leave);
      element.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
    },
  };
}

export type Controls = ReturnType<typeof createControls>;
