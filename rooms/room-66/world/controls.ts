import * as THREE from "three";
import { at, clamp, damp, smooth } from "./util";

type Rect = [x0: number, x1: number, y0: number, y1: number];
type Disc = [x: number, y: number, r: number];

const EYE = 1.62;
const FLOORS: Rect[] = [[-3.2, 3.2, -2.72, 2.72], [-2.86, 2.94, 3.55, 4.62]];
const DOORWAY: Rect = [0.80, 1.90, 2.6, 3.7];
const BLOCKS: Rect[] = [
  [-2.95, -0.22, -3, -0.62], [-3.5, -2.95, -1.25, 0.55], [-3.5, -2.62, 0.35, 2.12],
  [-3.05, -0.55, 2.28, 3], [2.12, 3.5, -1.05, 1.72],
];
const DISCS: Disc[] = [
  [-2.5, 1.22, 0.42], [-0.22, 1.42, 0.55], [1.72, -0.98, 0.66], [0.92, -1.16, 0.44], [2.78, -1.88, 0.82],
  [-2.82, 3.62, 0.38], [2.86, 3.6, 0.38], [-1.25, 4.35, 0.42],
];
const inside = (r: Rect, x: number, y: number) => x > r[0] && x < r[1] && y > r[2] && y < r[3];

export interface Pose {
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  fov?: number;
}

/** Walks a guest around: keys, dragging, and clicking on the floor. */
export class Controls {
  readonly pos = new THREE.Vector2(0.15, -2.4);
  yaw = -0.08; // 0 looks north, positive turns left
  pitch = 0.02;
  doorsOpen = 0;
  enabled = false;
  onStep: (snow: boolean) => void = () => {};
  onClick: (ndc: THREE.Vector2) => void = () => {};
  onHover: (ndc: THREE.Vector2 | null) => void = () => {};
  onLeavePose: () => void = () => {};
  /** Added by the surprise. */
  readonly shake = new THREE.Vector3();
  roll = 0;
  /** When the guest last chose to walk, in performance.now() time. */
  lastMove = 0;

  private keys = new Set<string>();
  private vel = new THREE.Vector2();
  private path: THREE.Vector2[] = [];
  /** Called when a guest walks into the closed balcony doors. */
  onDoor: () => void = () => {};
  private stuck = 0;
  private walked = 0;
  private aim: { yaw: number; pitch: number; rate: number } | null = null;
  private smoothYaw = this.yaw;
  private smoothPitch = this.pitch;
  private pose: Pose | null = null;
  private blend = 0;
  private from: Pose;
  private fov = 70;
  private drag: { x: number; y: number; moved: number; id: number } | null = null;
  private off: (() => void)[] = [];

  constructor(
    private camera: THREE.PerspectiveCamera,
    private el: HTMLElement,
  ) {
    this.from = { pos: at(this.pos.x, this.pos.y, EYE), yaw: this.yaw, pitch: this.pitch };
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, k: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as EventListener, o);
      this.off.push(() => t.removeEventListener(k, f as EventListener, o));
    };
    const ndc = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    };
    on(window, "keydown", (e) => {
      if (!this.enabled || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement).closest?.("input, button, [role=dialog]") && !e.code.startsWith("Key")) return;
      if (/^(Key[WASDQE]|Arrow)/.test(e.code)) {
        this.keys.add(e.code);
        this.path = []; this.aim = null; this.lastMove = performance.now();
        if (this.pose && !/^(KeyQ|KeyE|ArrowLeft|ArrowRight)$/.test(e.code)) this.leavePose();
        e.preventDefault();
      }
    });
    on(window, "keyup", (e) => void this.keys.delete(e.code));
    on(window, "blur", () => this.keys.clear());
    on(el, "pointerdown", (e) => {
      if (!this.enabled) return;
      this.drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
    });
    on(el, "pointermove", (e) => {
      if (!this.enabled) return;
      if (!this.drag) return this.onHover(e.pointerType === "mouse" ? ndc(e) : null);
      if (e.pointerId !== this.drag.id) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX; this.drag.y = e.clientY;
      this.drag.moved += Math.abs(dx) + Math.abs(dy);
      if (this.drag.moved > 5) {
        const k = (0.0042 * this.fov) / 70;
        this.yaw += dx * k;
        this.pitch = clamp(this.pitch + dy * k, -1.2, 1.3);
        this.aim = null;
        this.onHover(null);
      }
    });
    on(el, "pointerup", (e) => {
      if (this.drag && this.drag.moved <= 5) this.onClick(ndc(e));
      this.drag = null;
    });
    on(el, "pointercancel", () => (this.drag = null));
  }

  dispose() {
    this.off.forEach((f) => f());
  }

  get dragging() {
    return !!this.drag && this.drag.moved > 5;
  }
  get outside() {
    return this.pos.y > 3.2;
  }
  get posed() {
    return this.pose;
  }

  free(x: number, y: number) {
    const ground = FLOORS.some((r) => inside(r, x, y)) || (this.doorsOpen > 0.6 && inside(DOORWAY, x, y));
    return ground && !BLOCKS.some((r) => inside(r, x, y)) && !DISCS.some(([a, b, r]) => Math.hypot(x - a, y - b) < r);
  }

  walkTo(x: number, y: number) {
    const v = (a: number, b: number) => new THREE.Vector2(a, b);
    const out = y > 3.2;
    this.lastMove = performance.now();
    this.path = out === this.outside ? [v(x, y)] : out ? [v(1.35, 2.3), v(1.35, 3.95), v(x, y)] : [v(1.35, 3.95), v(1.35, 2.3), v(x, y)];
    this.stuck = 0;
  }
  stop() {
    this.path = [];
    this.keys.clear();
  }

  /** Turns the view gently; any input by the guest takes over. */
  lookAt(yaw: number, pitch: number, rate = 1.6) {
    const turn = Math.PI * 2;
    this.aim = { yaw: yaw + Math.round((this.yaw - yaw) / turn) * turn, pitch, rate };
  }

  /** Moves the camera to a fixed place, such as the telescope or the bed. */
  takePose(p: Pose) {
    this.stop();
    this.from = this.current();
    this.pose = p;
    this.blend = 0;
    this.yaw = p.yaw + Math.round((this.yaw - p.yaw) / (Math.PI * 2)) * Math.PI * 2;
    this.pitch = p.pitch;
    this.aim = null;
  }
  leavePose() {
    if (!this.pose) return;
    this.from = this.current();
    this.pose = null;
    this.blend = 0;
    this.onLeavePose();
  }
  /** Puts the guest somewhere at once, seen as a soft glide. */
  glideTo(x: number, y: number, yaw: number, pitch: number) {
    this.stop();
    this.from = this.current();
    this.pose = null;
    this.blend = 0;
    this.pos.set(x, y);
    this.lookAt(yaw, pitch, 2.2);
  }

  private current(): Pose {
    return { pos: this.camera.position.clone(), yaw: this.smoothYaw, pitch: this.smoothPitch, fov: this.fov };
  }

  update(dt: number) {
    const k = this.keys, has = (...c: string[]) => c.some((x) => k.has(x));
    if (this.aim) {
      this.yaw = damp(this.yaw, this.aim.yaw, this.aim.rate, dt);
      this.pitch = damp(this.pitch, this.aim.pitch, this.aim.rate, dt);
      if (Math.abs(this.yaw - this.aim.yaw) + Math.abs(this.pitch - this.aim.pitch) < 0.005) this.aim = null;
    }
    this.yaw += ((has("ArrowLeft", "KeyQ") ? 1 : 0) - (has("ArrowRight", "KeyE") ? 1 : 0)) * dt * 1.7;

    const want = new THREE.Vector2();
    if (!this.pose) {
      const f = (has("KeyW", "ArrowUp") ? 1 : 0) - (has("KeyS", "ArrowDown") ? 1 : 0);
      const s = (has("KeyD") ? 1 : 0) - (has("KeyA") ? 1 : 0);
      want.set(-Math.sin(this.yaw) * f + Math.cos(this.yaw) * s, Math.cos(this.yaw) * f + Math.sin(this.yaw) * s);
      if (want.lengthSq() > 1) want.normalize();
      if (this.path.length) {
        want.copy(this.path[0]).sub(this.pos);
        const d = want.length(), last = this.path.length === 1;
        if (this.stuck > 1.2) this.path = [];
        else if (d < (last ? 0.08 : 0.2)) this.path.shift();
        want.multiplyScalar(d < 1e-3 ? 0 : (last ? Math.min(1, d * 2.5) : 1) / d);
      }
    }
    this.vel.lerp(want.multiplyScalar(2.0), 1 - Math.exp(-9 * dt));
    const ox = this.pos.x, oy = this.pos.y;
    const nx = ox + this.vel.x * dt, ny = oy + this.vel.y * dt;
    if (this.doorsOpen < 0.6 && inside(DOORWAY, nx, ny) && want.lengthSq() > 0.1) this.onDoor();
    if (this.free(nx, ny)) this.pos.set(nx, ny);
    else if (this.free(nx, oy) && Math.abs(this.vel.x) > 0.05) this.pos.x = nx;
    else if (this.free(ox, ny) && Math.abs(this.vel.y) > 0.05) this.pos.y = ny;
    else if (!this.free(ox, oy)) this.nudge(dt);
    else this.vel.multiplyScalar(0.5);
    const moved = Math.hypot(this.pos.x - ox, this.pos.y - oy);
    if (this.path.length) this.stuck = moved < 0.25 * dt ? this.stuck + dt : 0;
    const before = Math.floor(this.walked / 0.72);
    this.walked += moved;
    if (Math.floor(this.walked / 0.72) !== before) this.onStep(this.outside);

    this.smoothYaw = damp(this.smoothYaw, this.yaw, 18, dt);
    this.smoothPitch = damp(this.smoothPitch, this.pitch, 18, dt);
    this.blend = Math.min(1, this.blend + dt / 1.3);
    const b = smooth(0, 1, this.blend);
    const bob = Math.sin((this.walked / 0.72) * Math.PI) ** 2 * 0.022;
    const home = this.pose?.pos ?? at(this.pos.x, this.pos.y, EYE + bob);
    this.camera.position.lerpVectors(this.from.pos, home, b).add(this.shake);
    const wide = this.camera.aspect < 1 ? 84 : 70;
    this.fov = THREE.MathUtils.lerp(this.from.fov ?? wide, this.pose?.fov ?? wide, b);
    this.camera.fov = this.fov;
    this.camera.rotation.set(this.smoothPitch, this.smoothYaw, this.roll, "YXZ");
    this.camera.updateProjectionMatrix();
  }

  /** Gets a guest out of furniture or a closing door. */
  private nudge(dt: number) {
    for (let r = 0.05; r < 2; r += 0.05)
      for (let a = 0; a < 16; a++) {
        const x = this.pos.x + Math.cos((a * Math.PI) / 8) * r, y = this.pos.y + Math.sin((a * Math.PI) / 8) * r;
        if (this.free(x, y)) return void this.pos.lerp(new THREE.Vector2(x, y), Math.min(1, dt * 6 + 0.02));
      }
  }
}
