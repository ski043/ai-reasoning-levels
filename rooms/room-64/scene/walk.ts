import * as T from "three";
import { balconyZ, viewingZ, threshold, positions, type Item } from "./places";
import { clamp } from "./primitives";

type Point = [number, number];
const home: Point = [0, 3.94];
const deck: Point = [0, balconyZ];
const solid = [
  [-4.58, -1.147, -1.517, 1.69], // bed
  [-4.52, -3.028, -2.31, -1.27],
  [-4.52, -3.025, 1.27, 2.49],
  [-4.52, -3.394, 2.292, 5.16],
  [-4.47, -1.052, 4.314, 5.42], // back shelves
  [1.88, 4.38, 4.178, 5.46],
  [3.54, 4.51, 2.012, 5.289],
  [3.378, 4.51, -2.26, 2.179], // window sill
  [2.676, 3.704, -2.212, -1.244],
  [1.442, 2.824, -1.354, -0.027],
  [-4.76, -2.699, -2.878, -2.046], // shoji panels
  [2.699, 4.76, -2.878, -2.046],
  [-3.959, -3.084, -4.783, -3.845],
  [3.093, 3.958, -4.752, -3.804],
];
const circles = [
  [1.95, 0.761, 1.044],
  [1.924, 2.194, 0.56],
];
export function walkable(x: number, z: number) {
  if (Math.abs(x) > 4.108 || z > 4.731 || z < -4.889) return false;
  for (const [l, r, b, f] of solid) if (x > l && x < r && z > b && z < f) return false;
  for (const [a, b, d] of circles) if ((x - a) ** 2 + (z - b) ** 2 < d * d) return false;
  return true;
}
function clear(a: Point, b: Point) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const n = Math.ceil(Math.hypot(dx, dz) * 18);
  for (let i = 1; i <= n; i++) if (!walkable(a[0] + (dx * i) / n, a[1] + (dz * i) / n)) return false;
  return true;
}

// Only click-to-walk needs pathfinding. Keyboard motion resolves both axes independently
// so a guest can slide along a curved table edge or a wall without being caught on it.
function course(start: Point, end: Point) {
  if (clear(start, end)) return [end];
  const nx = 67,
    nz = 79,
    unit = 0.125;
  const count = nx * nz,
    prev = new Int32Array(count).fill(-1);
  const pos = (id: number): Point => [((id % nx) - 33) * unit, (Math.floor(id / nx) - 39) * unit];
  const distance = (id: number, q: Point) => {
    const p = pos(id);
    return Math.hypot(p[0] - q[0], p[1] - q[1]);
  };
  let first = -1,
    closest = Infinity;
  for (let i = 0; i < count; i++) {
    const d = distance(i, start);
    if (d < closest && walkable(...pos(i)) && clear(start, pos(i))) {
      first = i;
      closest = d;
    }
  }
  if (first < 0) return [];
  const queue = [first];
  prev[first] = first;
  let final = first;
  closest = distance(first, end);
  for (let i = 0; i < queue.length; i++) {
    const here = queue[i],
      p = pos(here);
    for (const step of [-1, 1, -nx, nx, -nx - 1, -nx + 1, nx - 1, nx + 1]) {
      const id = here + step;
      if (id < 0 || id >= count || prev[id] !== -1) continue;
      const pt = pos(id);
      if (Math.abs(p[0] - pt[0]) > 0.16 || !walkable(...pt) || !clear(p, pt)) continue;
      prev[id] = here;
      queue.push(id);
      const d = distance(id, end);
      if (d < closest) {
        final = id;
        closest = d;
      }
    }
  }
  const raw: Point[] = [];
  if (clear(pos(final), end)) raw.push(end);
  for (let i = final; i !== first; i = prev[i]) raw.push(pos(i));
  raw.push(pos(first));
  const path: Point[] = [];
  let last = start;
  for (let i = 0; i < raw.length;) {
    if (!clear(last, raw[i])) {
      i++;
      continue;
    }
    path.push(raw[i]);
    last = raw[i];
    raw.length = i;
    i = 0;
  }
  return path;
}

export type Markers = Record<Item, HTMLButtonElement | null>;
export type WalkEvents = {
  onOutside: (outside: boolean) => void;
  onMidnight: (midnight: boolean) => void;
  onAction: (item: Item | "map" | "sound" | "desk" | "help") => void;
  onMove: () => void;
  markers: Markers;
};

const speed = 2.47;
const lens = -0.078;
const atAngle = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const verbs: Record<string, Item | "map" | "desk" | "sound" | "help"> = {
  KeyL: "light",
  KeyR: "button",
  KeyB: "map",
  KeyM: "sound",
  KeyK: "desk",
  KeyT: "tea",
  Slash: "help",
};

export function walk(
  canvas: HTMLCanvasElement,
  camera: T.PerspectiveCamera,
  events: WalkEvents,
  signal: AbortSignal
) {
  camera.position.set(home[0], 1.45, home[1]);
  const options = { signal };
  const pressed = new Set<string>();
  let yaw = 0,
    pitch = lens,
    side = 0,
    forward = 0,
    scroll = 0,
    walking = 0,
    sway = 0;
  let blocked = false,
    balcony = false,
    manual = false,
    watching = false;
  let pointer: { x: number; y: number; id: number; active: boolean } | null = null;
  let route: Point[] = [];
  let lookTo: { yaw: number; pitch: number } | null = null;
  const ray = new T.Raycaster(),
    mouse = new T.Vector2();
  const floor = new T.Plane(new T.Vector3(0, 1, 0), 0);
  const focus = new T.Vector3(),
    world = new T.Vector3();
  const projected = new T.Vector3();
  const toView = new T.Vector3();
  const where = (): Point => [camera.position.x, camera.position.z];
  const mark = () => {
    watching = false;
    if (!manual) {
      events.onMove();
      manual = true;
    }
  };
  function stop() {
    route = [];
    scroll = side = forward = 0;
    lookTo = null;
    pressed.clear();
    pointer = null;
    canvas.classList.remove("looking");
  }
  function travel(outside?: boolean) {
    stop();
    const goal = outside ?? !balcony;
    route = course(where(), goal ? deck : home);
    lookTo = { yaw: 0, pitch: goal ? 0.026 : lens };
    mark();
  }
  function showWindow() {
    stop();
    route = course(where(), balcony ? deck : [0, viewingZ]);
    lookTo = { yaw: 0, pitch: balcony ? 0.035 : 0.022 };
    mark();
    watching = true;
    return balcony;
  }
  function finishShow() {
    if (watching && !balcony) travel(false);
    watching = false;
  }
  function nearby() {
    let closest: Item | undefined;
    let score = Infinity;
    camera.getWorldDirection(focus);
    for (const key of Object.keys(positions) as Item[]) {
      const v = world.copy(positions[key]).sub(camera.position);
      const distance = v.length();
      const dot = focus.dot(v.normalize());
      const weight = 1 - dot + distance * 0.033;
      if (distance < 3.75 && dot > 0.62 && score > weight) {
        closest = key;
        score = weight;
      }
    }
    if (closest) events.onAction(closest);
  }
  function active(e: KeyboardEvent) {
    return !(
      blocked ||
      e.defaultPrevented ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      (e.target instanceof HTMLElement && e.target.matches("input,textarea,select,[contenteditable]"))
    );
  }
  window.addEventListener(
    "keydown",
    (e) => {
      if (!active(e)) return;
      if (e.code in verbs) {
        if (!e.repeat) events.onAction(verbs[e.code]);
        e.preventDefault();
        return;
      }
      if (e.code === "Home") {
        travel(false);
        e.preventDefault();
        return;
      }
      if (e.code === "KeyE") {
        if (!e.repeat) nearby();
        e.preventDefault();
        return;
      }
      if (
        ![
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "ArrowLeft",
          "ArrowRight",
          "ArrowDown",
          "ArrowUp",
          "ShiftLeft",
          "ShiftRight",
        ].includes(e.code)
      )
        return;
      mark();
      route = [];
      lookTo = null;
      pressed.add(e.code);
      e.preventDefault();
    },
    options
  );
  window.addEventListener("keyup", (e) => pressed.delete(e.code), options);
  window.addEventListener("blur", stop, options);

  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (blocked || e.button !== 0 || !e.isPrimary) return;
      pointer = { x: e.clientX, y: e.clientY, id: e.pointerId, active: false };
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      lookTo = null;
    },
    options
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (blocked || !pointer || pointer.id !== e.pointerId) return;
      const dx = e.clientX - pointer.x,
        dy = e.clientY - pointer.y;
      if (!pointer.active && Math.hypot(dx, dy) < 3) return;
      pointer.active = true;
      canvas.classList.add("looking");
      const factor = (e.pointerType === "touch" ? 3.65 : 2.72) / Math.min(940, canvas.clientHeight);
      yaw -= dx * factor;
      pitch = T.MathUtils.clamp(pitch - dy * factor, -1.457, 1.379);
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      mark();
    },
    options
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (!pointer || pointer.id !== e.pointerId) return;
      canvas.classList.remove("looking");
      const click = !pointer.active && !blocked;
      pointer = null;
      if (!click) return;
      const rect = canvas.getBoundingClientRect();
      mouse.set(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2);
      ray.setFromCamera(mouse, camera);
      // A click on the view through the opening takes the guest out onto the balcony.
      if (!balcony && ray.ray.direction.z < -0.05) {
        const along = (-2.485 - camera.position.z) / ray.ray.direction.z;
        ray.ray.at(along, world);
        if (along >= 0 && Math.abs(world.x) < 2.93 && world.y > 0.004 && world.y < 3.43) {
          travel(true);
          return;
        }
      }
      if (ray.ray.direction.y > -0.06 || !ray.ray.intersectPlane(floor, world)) return;
      route = course(where(), [T.MathUtils.clamp(world.x, -4.08, 4.08), T.MathUtils.clamp(world.z, -4.86, 4.59)]);
      mark();
    },
    options
  );
  canvas.addEventListener(
    "pointercancel",
    () => {
      pointer = null;
      canvas.classList.remove("looking");
    },
    options
  );
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (blocked || e.ctrlKey) return;
      e.preventDefault();
      lookTo = null;
      route = [];
      scroll = T.MathUtils.clamp(scroll - e.deltaY * (e.deltaMode === 1 ? 0.119 : 0.006), -2.9, 2.9);
      mark();
    },
    { ...options, passive: false }
  );

  function move(dx: number, dz: number) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.07));
    const p = camera.position;
    for (let i = 0; i < steps; i++) {
      if (walkable(p.x + dx / steps, p.z)) p.x += dx / steps;
      if (walkable(p.x, p.z + dz / steps)) p.z += dz / steps;
    }
  }
  const has = (code: string) => Number(pressed.has(code));
  function update(dt: number) {
    if (!blocked) {
      const response = 1 - Math.exp(-dt * 14);
      const rate = speed * (has("ShiftLeft") || has("ShiftRight") ? 1.59 : 1);
      const dx = has("KeyD") - has("KeyA"),
        dz = Math.sign(has("KeyW") + has("ArrowUp") - has("KeyS") - has("ArrowDown"));
      const mag = Math.max(1, Math.hypot(dx, dz));
      side += ((rate * dx) / mag - side) * response;
      forward += ((rate * dz) / mag - forward) * response;
      yaw += dt * 1.84 * (has("ArrowLeft") - has("ArrowRight"));
      if (lookTo) {
        const blend = 1 - Math.exp(-dt * 3.75);
        yaw += atAngle(yaw, lookTo.yaw) * blend;
        pitch += (lookTo.pitch - pitch) * blend;
        if (Math.abs(atAngle(yaw, lookTo.yaw)) < 0.0004 && Math.abs(pitch - lookTo.pitch) < 0.0004) lookTo = null;
      }
      const before = where();
      if (route.length) {
        const p = camera.position;
        const x = route[0][0] - p.x,
          z = route[0][1] - p.z;
        const distance = Math.hypot(x, z);
        const k = clamp(
          (Math.min(3.15, route.length > 1 ? 3.15 : distance * 5 + 0.16) * dt) / Math.max(0.0001, distance)
        );
        p.x += x * k;
        p.z += z * k;
        if (distance < 0.018 || k === 1) route.shift();
      } else {
        const u = side * dt,
          v = forward * dt + scroll * response;
        scroll *= 1 - response;
        if (Math.abs(u) + Math.abs(v) > 0.000005)
          move(Math.cos(yaw) * u - Math.sin(yaw) * v, -Math.sin(yaw) * u - Math.cos(yaw) * v);
      }
      const length = Math.hypot(before[0] - camera.position.x, before[1] - camera.position.z);
      const moving = clamp(length / Math.max(0.001, dt * speed));
      walking += length * 4.82;
      sway += (moving - sway) * response;
      camera.position.y =
        1.52 - 0.07 * T.MathUtils.smoothstep(camera.position.z, 1.69, 3.87) + Math.sin(walking) * 0.022 * sway;
      const outside = camera.position.z < threshold;
      if (balcony !== outside) {
        balcony = outside;
        events.onOutside(outside);
      }
    }
    camera.rotation.set(pitch, yaw, 0.0024 * sway * Math.sin(walking * 0.5), "YXZ");
    camera.updateMatrixWorld();
    projectButtons();
  }
  function projectButtons() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    for (const id of Object.keys(positions) as Item[]) {
      const target = events.markers[id];
      if (!target) continue;
      const p = positions[id];
      const screen = projected.copy(p).project(camera);
      const depth = -toView.copy(p).applyMatrix4(camera.matrixWorldInverse).z;
      const unavailable =
        blocked ||
        depth <= 0.1 ||
        Math.abs(screen.x) > 1.02 ||
        Math.abs(screen.y) > 1.02 ||
        (id === "light" && camera.position.z < -2.21) ||
        (id === "phone" && (camera.position.z > 4.361 || camera.position.z < -0.1));
      target.hidden = unavailable;
      if (unavailable) continue;
      const factor = (camera.projectionMatrix.elements[5] * h) / (2 * depth);
      const radius = Math.max(
        id === "button" ? 32 : 24,
        Math.min(144, factor * { light: 0.176, button: 0.173, phone: 0.32, tea: 0.238 }[id])
      );
      const x = (screen.x * 0.5 + 0.5) * w;
      const y = (0.5 - screen.y * 0.5) * h;
      target.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0) translate(-50%,-50%)";
      target.style.width = radius * 2 + "px";
      target.style.height = radius * 2 + "px";
      target.classList.toggle("down", y < 128);
    }
  }
  return {
    update,
    travel,
    showWindow,
    finishShow,
    stop,
    pause(value: boolean) {
      blocked = value;
      if (value) stop();
    },
  };
}
