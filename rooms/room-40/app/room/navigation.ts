import * as THREE from "three";
import { views, type ViewName, type RoomAction } from "./views";

const { clamp, lerp } = THREE.MathUtils;
export type Pose = { x: number; y: number; z: number; yaw: number; pitch: number; zoom?: number };
export const destinations: Record<ViewName, Pose> = {
  suite: { x: 0.18, y: 1.54, z: 2.68, yaw: 0, pitch: -0.073 },
  window: { x: 0.02, y: 1.54, z: -2.296, yaw: 0.027, pitch: 0.026 },
  desk: { x: 0.77, y: 1.68, z: 0.637, yaw: -1.12, pitch: -0.309 },
  bed: { x: 0.837, y: 1.478, z: 0.582, yaw: 0.901, pitch: -0.176 },
  tree: { x: -0.16, y: 1.408, z: 0.154, yaw: -0.662, pitch: 0.023 },
  fireside: { x: -0.05, y: 1.456, z: -0.969, yaw: -3.106, pitch: -0.075 },
  pass: { x: 1.466, y: 2.055, z: 0.891, yaw: -1.411, pitch: -0.962, zoom: 2.088 },
};

export const ease = (t: number) => t * t * (3 - 2 * t);
export const smooth = (a: number, b: number, t: number) => ease(clamp((t - a) / (b - a), 0, 1));
const shortest = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

type Target = {
  action: RoomAction | ViewName;
  bounds: THREE.Box3 | THREE.Sphere;
  label?: string;
};
function box(
  action: Target["action"],
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  label?: string,
): Target {
  return {
    action,
    label,
    bounds: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, y, z), new THREE.Vector3(w, h, d)),
  };
}
export function hotspots(button: THREE.Vector3, toggle: THREE.Vector3): Target[] {
  return [
    { action: "button", bounds: new THREE.Sphere(button, 0.204) },
    { action: "lights", bounds: new THREE.Sphere(toggle, 0.166) },
    box("button", 2.043, 1.033, -0.588, 0.282, 0.135, 0.294),
    box("lights", 2.347, 1.033, -0.346, 0.277, 0.151, 0.272),
    box("ticket", 2.222, 0.959, 0.769, 0.568, 0.038, 0.618),
    box("booking", 2.635, 0.97, 0.945, 0.255, 0.113, 0.597),
    box("sound", -2.439, 1.278, 2.681, 0.844, 1.112, 1.062),
    box("lights", 2.54, 1.528, -0.82, 0.549, 0.384, 0.527),
    ...[-3.077, 0.161].map((z) => box("lights", -2.641, 1.303, z, 0.485, 0.55, 0.485)),
    ...[-1.169, 2.72].map((z) => box("lights", 0, 3.097, z, 0.733, 0.694, 0.726)),
    ...[
      [-2.716, 2.139, -0.376],
      [-2.716, 2.139, -2.434],
      [2.716, 2.074, 1.61],
      [2.716, 2.138, -1.803],
      [1.28, 2.042, 4.266],
      [-1.28, 2.042, 4.266],
    ].map(([x, y, z]) => box("lights", x, y, z, 0.335, 0.509, 0.335)),
    box("window", 0, 1.806, -4.587, 5.413, 2.188, 0.159, "Look outside"),
    box("suite", 0, 1.3, 4.436, 1.864, 2.59, 0.24, "Back to the suite"),
    box("window", -1.14, 0.77, -3.606, 1.16, 1.216, 1.176, "Go to the window"),
    box("desk", 2.365, 0.603, 0.09, 1.208, 0.638, 2.618, "Visit the desk"),
    box("bed", -1.781, 0.558, -1.367, 2.462, 1.069, 2.349, "Look at the bed"),
    box("fireside", 2.511, 0.706, 2.853, 0.931, 1.377, 1.971, "By the fire"),
    box("tree", 1.76, 1.156, -2.427, 1.6, 2.297, 1.65, "Visit the tree"),
  ];
}

// Collision footprints include enough shoulder space to turn comfortably.
const walls = [
  [-3.04, -0.373, -2.691, 0.014],
  [-3.04, -1.888, -3.49, -2.416],
  [-3.04, -1.885, -0.256, 0.794],
  [1.539, 3.04, -1.394, 1.608],
  [1.773, 3.04, 1.56, 4.05],
  [-3.04, -1.769, 1.563, 3.653],
  [-3.04, -1.027, 3.357, 4.599],
  [-2.008, -0.345, -4.587, -2.82],
  [0.553, 3.041, -3.751, -1.18],
];
function walkable(x: number, z: number) {
  if (x < -2.672 || x > 2.709 || z < -4.14 || z > 4.026) return false;
  if (Math.hypot(x - 0.078, z + 3.635) < 0.56 || Math.hypot(x + 2.034, z - 1.167) < 0.75) return false;
  return !walls.some(([a, b, c, d]) => x > a && x < b && z > c && z < d);
}

type Callbacks = {
  action: (type: RoomAction) => void;
  cursor: (label: string, x: number, y: number) => void;
  explore: () => void;
};
export class Navigation {
  readonly pose: Pose = { ...destinations.suite };
  private motion?: { from: Pose; to: Pose; elapsed: number; duration: number };
  private keys = new Set<string>();
  private pointer?: { x: number; y: number; originX: number; originY: number; moved: boolean };
  private hover?: { x: number; y: number };
  private raycaster = new THREE.Raycaster();
  private mouse = new THREE.Vector2();
  private aim = new THREE.Vector3();
  private walk = new THREE.Vector2();
  private wheel = 0;
  private stride = 0;
  private zoomOut = false;
  private listeners = new AbortController();
  private targets: Target[];
  private canvas: HTMLCanvasElement;
  private camera: THREE.PerspectiveCamera;
  private callbacks: Callbacks;
  private locked = false;
  private prevText = "";
  lights = true;
  sound = false;

  constructor(
    canvas: HTMLCanvasElement,
    camera: THREE.PerspectiveCamera,
    targets: Target[],
    callbacks: Callbacks,
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.targets = targets;
    this.callbacks = callbacks;
    const options = { signal: this.listeners.signal };
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button !== 0 || this.locked || !e.isPrimary) return;
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(e.pointerId);
        this.pointer = { x: e.clientX, y: e.clientY, originX: e.clientX, originY: e.clientY, moved: false };
      },
      options,
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (this.locked || !e.isPrimary) return;
        const x = e.clientX,
          y = e.clientY;
        const p = this.pointer;
        if (p) {
          if (!p.moved && Math.hypot(x - p.originX, y - p.originY) < 4) return;
          if (!p.moved) this.moved();
          p.moved = true;
          this.motion = undefined;
          const k = 2.04 / Math.max(425, Math.min(canvas.clientHeight, canvas.clientWidth));
          this.pose.yaw -= (x - p.x) * k * 1.394;
          this.pose.pitch = clamp(this.pose.pitch - (y - p.y) * k * 1.182, -1.239, 1.28);
          p.x = x;
          p.y = y;
          canvas.style.cursor = "grabbing";
          this.hideHint();
        } else if (e.pointerType !== "touch") {
          this.hover = { x, y };
          this.showHint();
        }
      },
      options,
    );
    canvas.addEventListener(
      "pointerup",
      (e) => {
        if (!e.isPrimary || e.button !== 0) return;
        const p = this.pointer;
        this.pointer = undefined;
        if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
        canvas.style.cursor = "grab";
        if (!p || p.moved || this.locked) return;
        const hit = this.hit(e.clientX, e.clientY);
        if (hit) {
          if (hit.action in views) this.goto(hit.action as ViewName);
          else this.callbacks.action(hit.action as RoomAction);
        } else if ((this.pose.zoom ?? 1) > 1.01) this.goto("desk");
        else this.walkToFloor();
      },
      options,
    );
    canvas.addEventListener("pointercancel", () => this.stop(), options);
    canvas.addEventListener("pointerleave", () => this.hideHint(), options);
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (this.locked || e.ctrlKey) return;
        e.preventDefault();
        this.wheel = clamp(this.wheel - e.deltaY * (e.deltaMode === 1 ? 0.26 : 0.0063), -2.2, 2.2);
        this.motion = undefined;
        this.moved();
      },
      { ...options, passive: false },
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (this.locked || e.ctrlKey || e.altKey || e.metaKey) return;
        if (
          [
            "KeyW",
            "KeyA",
            "KeyS",
            "KeyD",
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
            "ShiftLeft",
            "ShiftRight",
          ].includes(e.code)
        ) {
          e.preventDefault();
          if (!e.repeat) this.moved();
          this.keys.add(e.code);
          this.motion = undefined;
        }
      },
      options,
    );
    window.addEventListener("keyup", (e) => this.keys.delete(e.code), options);
    window.addEventListener("blur", () => this.stop(), options);
  }

  private hit(x: number, y: number) {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse.set((2 * (x - rect.left)) / rect.width - 1, 1 - (2 * (y - rect.top)) / rect.height);
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const ray = this.raycaster.ray;
    let nearest = Infinity,
      chosen: Target | undefined;
    for (const target of this.targets) {
      const bounds = target.bounds;
      const p =
        bounds instanceof THREE.Box3
          ? ray.intersectBox(bounds, this.aim)
          : ray.intersectSphere(bounds, this.aim);
      if (!p) continue;
      const d = p.distanceTo(ray.origin);
      if (d >= nearest) continue;
      nearest = d;
      chosen = target;
    }
    return chosen;
  }
  private walkToFloor() {
    const ray = this.raycaster.ray;
    if (ray.direction.y > -0.075) return;
    const p = ray.at(-this.pose.y / ray.direction.y, this.aim);
    const { x, z } = this.pose;
    const distance = Math.hypot(x - p.x, z - p.z);
    if (distance < 0.1 || distance > 8 || !walkable(p.x, p.z)) return;
    for (let i = 0.1; i < 1; i += 0.05) if (!walkable(lerp(x, p.x, i), lerp(z, p.z, i))) return;
    this.moved();
    this.transition(
      { ...this.pose, x: p.x, z: p.z, pitch: Math.max(this.pose.pitch, -0.23) },
      0.27 + distance * 0.318,
    );
  }
  private showHint() {
    if (!this.hover || this.locked) return;
    const { x, y } = this.hover;
    const target = this.hit(x, y);
    this.canvas.style.cursor = target ? "pointer" : "grab";
    let label = target?.label || "";
    switch (target?.action) {
      case "sound":
        label = this.sound ? "Mute sound" : "Play music";
        break;
      case "booking":
        label = "Book a stay";
        break;
      case "ticket":
        label = "Reservations";
        break;
      case "lights":
        label = this.lights ? "Switch off lights" : "Switch on lights";
        break;
      case "button":
        label = "Press the red button";
        break;
    }
    this.prevText = label;
    this.callbacks.cursor(label, x, y);
  }
  private hideHint() {
    this.hover = undefined;
    if (this.prevText) this.callbacks.cursor("", 0, 0);
    this.prevText = "";
  }
  private moved() {
    if ((this.pose.zoom ?? 1) > 1) this.zoomOut = true;
    this.hideHint();
    this.callbacks.explore();
  }
  private stop() {
    this.keys.clear();
    this.pointer = undefined;
    this.wheel = 0;
    this.canvas.style.cursor = "grab";
    this.hideHint();
  }
  lock(on: boolean) {
    this.locked = on;
    if (on) this.stop();
  }
  dispose() {
    this.listeners.abort();
  }
  transition(to: Pose, duration: number) {
    this.stop();
    this.zoomOut = false;
    this.motion = { from: { ...this.pose }, to, elapsed: 0, duration };
  }
  goto(name: ViewName) {
    if (this.locked) return;
    this.callbacks.explore();
    const to = destinations[name];
    const distance = Math.hypot(to.x - this.pose.x, to.z - this.pose.z);
    const turn = Math.abs(shortest(this.pose.yaw, to.yaw));
    this.transition(to, clamp(0.572 + 0.224 * distance + 0.21 * turn, 0.618, 1.951));
  }
  update(dt: number) {
    const p = this.pose,
      keys = this.keys;
    let bob = 0;
    if (this.motion) {
      const m = this.motion;
      const t = smooth(0, m.duration, (m.elapsed += dt));
      p.x = lerp(m.from.x, m.to.x, t);
      p.y = lerp(m.from.y, m.to.y, t);
      p.z = lerp(m.from.z, m.to.z, t);
      p.yaw = m.from.yaw + shortest(m.from.yaw, m.to.yaw) * t;
      p.pitch = lerp(m.from.pitch, m.to.pitch, t);
      p.zoom = lerp(m.from.zoom ?? 1, m.to.zoom ?? 1, t);
      if (t >= 1) this.motion = undefined;
    } else if (!this.locked) {
      if (this.zoomOut) {
        p.zoom = THREE.MathUtils.damp(p.zoom ?? 1, 1, 7.5, dt);
        p.y = THREE.MathUtils.damp(p.y, 1.54, 7.5, dt);
        if (p.zoom < 1.001) {
          p.zoom = 1;
          p.y = 1.54;
          this.zoomOut = false;
        }
      }
      const held = (key: string) => Number(keys.has(key));
      p.yaw += dt * 1.739 * (held("ArrowLeft") - held("ArrowRight"));
      const forward = (held("KeyW") || held("ArrowUp")) - (held("KeyS") || held("ArrowDown"));
      const side = held("KeyD") - held("KeyA");
      const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 2.951 : 1.781;
      const stride = this.walk
        .set(side, forward)
        .normalize()
        .multiplyScalar(dt * speed);
      const ds = this.wheel * (1 - Math.exp(-7.6 * dt));
      this.wheel -= ds;
      if (Math.abs(this.wheel) < 0.001) this.wheel = 0;
      stride.y += ds;
      const u = Math.cos(p.yaw),
        v = Math.sin(p.yaw);
      const dx = stride.x * u - stride.y * v,
        dz = -stride.y * u - stride.x * v;
      if (dx || dz) {
        if (walkable(p.x + dx, p.z)) p.x += dx;
        if (walkable(p.x, p.z + dz)) p.z += dz;
        this.stride += stride.length() * 7.8;
        bob = Math.sin(this.stride) * 0.014;
      }
    }
    const zoom = Math.max(1, (p.zoom ?? 1) * Math.min(1, this.camera.aspect * 1.13));
    if (this.camera.zoom !== zoom) {
      this.camera.zoom = zoom;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(p.x, p.y + bob, p.z);
    this.camera.rotation.set(p.pitch, p.yaw, 0, "YXZ");
    this.camera.updateMatrixWorld();
    if (this.hover) this.showHint();
  }
}
