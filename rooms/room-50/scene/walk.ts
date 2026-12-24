import * as THREE from "three";

/** Things to walk around, seen from above, in metres. Circles have a radius, boxes have half sizes. */
const SOLID: ({ x: number; z: number; r: number } | { x: number; z: number; w: number; d: number })[] = [
  { x: -2.42, z: -0.88, w: 0.7, d: 1.19 }, // bed
  { x: 0, z: -3.32, w: 1.56, d: 0.31 }, // window seat
  { x: 2.6, z: -0.62, r: 0.5 }, // stove
  { x: 2.72, z: -0.06, r: 0.14 },
  { x: 2.22, z: 1.0, r: 0.5 }, // armchair
  { x: 1.6, z: 1.42, r: 0.24 }, // tea table
  { x: 2.8, z: 2.42, w: 0.33, d: 0.64 }, // desk
  { x: 2.18, z: 2.44, r: 0.2 }, // stool
  { x: -2.88, z: 1.8, w: 0.24, d: 0.72 }, // cabinet
  { x: 0, z: -2.02, r: 0.2 }, // the red button
  { x: 2.15, z: -2.38, r: 0.82 }, // tree
  { x: 1.5, z: -1.8, r: 0.2 }, // gifts
  { x: 2.03, z: -1.5, r: 0.2 },
  { x: 1.24, z: -2.18, r: 0.16 },
  { x: 2.53, z: -1.64, r: 0.22 },
  { x: -2.33, z: -2.82, r: 0.36 }, // diver
  { x: -1.28, z: 3.18, w: 0.33, d: 0.16 }, // suitcase
];
const BODY = 0.26;

/** Distance from a point on the floor to the nearest obstacle. */
export function clearance(x: number, z: number) {
  let d = Math.min(3.0 - Math.abs(x), 3.5 - Math.abs(z));
  for (const s of SOLID) {
    if ("r" in s) d = Math.min(d, Math.hypot(x - s.x, z - s.z) - s.r);
    else {
      const a = Math.abs(x - s.x) - s.w;
      const b = Math.abs(z - s.z) - s.d;
      d = Math.min(d, Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0));
    }
  }
  return d;
}

function pushOut(p: THREE.Vector2, body = BODY) {
  for (let i = 0; i < 8; i++) {
    const d = clearance(p.x, p.y);
    if (d >= body) return;
    const e = 0.01;
    const gx = clearance(p.x + e, p.y) - clearance(p.x - e, p.y);
    const gz = clearance(p.x, p.y + e) - clearance(p.x, p.y - e);
    const l = Math.hypot(gx, gz) || 1;
    p.x += (gx / l) * (body - d + 0.002);
    p.y += (gz / l) * (body - d + 0.002);
  }
}

const CELL = 0.12;
const NX = 52;
const NZ = 60;

/** The way there, around the furniture. */
export function findWay(from: THREE.Vector2, to: THREE.Vector2): THREE.Vector2[] {
  const goal = to.clone();
  pushOut(goal);
  const start = from.clone();
  pushOut(start);
  const straight = (a: THREE.Vector2, b: THREE.Vector2) => {
    const n = Math.ceil(a.distanceTo(b) / 0.05);
    for (let i = 1; i < n; i++) if (clearance(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n) < BODY - 0.02) return false;
    return true;
  };
  if (straight(start, goal)) return [goal];
  const cell = (p: THREE.Vector2) => [Math.round(p.x / CELL + NX / 2), Math.round(p.y / CELL + NZ / 2)] as const;
  const point = (i: number) => new THREE.Vector2(((i % (NX + 1)) - NX / 2) * CELL, (Math.floor(i / (NX + 1)) - NZ / 2) * CELL);
  const id = (x: number, z: number) => z * (NX + 1) + x;
  const [sx, sz] = cell(start);
  const [gx, gz] = cell(goal);
  const cost = new Map<number, number>([[id(sx, sz), 0]]);
  const back = new Map<number, number>();
  const open = [{ i: id(sx, sz), f: 0 }];
  const target = id(gx, gz);
  while (open.length) {
    let best = 0;
    for (let k = 1; k < open.length; k++) if (open[k].f < open[best].f) best = k;
    const { i } = open.splice(best, 1)[0];
    if (i === target) break;
    const x = i % (NX + 1);
    const z = Math.floor(i / (NX + 1));
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const a = x + dx;
        const b = z + dz;
        if ((!dx && !dz) || a < 0 || b < 0 || a > NX || b > NZ) continue;
        const j = id(a, b);
        const p = point(j);
        const room = clearance(p.x, p.y);
        if (room < BODY - 0.03 && j !== target) continue;
        const c = cost.get(i)! + Math.hypot(dx, dz) + Math.max(0, 0.45 - room);
        if (c < (cost.get(j) ?? Infinity)) {
          cost.set(j, c);
          back.set(j, i);
          open.push({ i: j, f: c + Math.hypot(a - gx, b - gz) });
        }
      }
  }
  if (!back.has(target)) return [goal];
  const way: THREE.Vector2[] = [goal];
  for (let i = back.get(target)!; back.has(i); i = back.get(i)!) way.unshift(point(i));
  // cut the corners that need no turning
  const short: THREE.Vector2[] = [];
  let at = start;
  for (let i = 0; i < way.length; ) {
    let far = i;
    for (let k = way.length - 1; k > i; k--)
      if (straight(at, way[k])) {
        far = k;
        break;
      }
    short.push(way[far]);
    at = way[far];
    i = far + 1;
  }
  return short;
}

const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);
const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * `glide`: metres per second, facing the same way all the time, for guests who are being carried.
 * `seat`: somewhere to sit or lie. The guest walks to `at` and settles down there.
 */
export type Spot = { at: [x: number, z: number]; eye?: number; look: [x: number, y: number, z: number]; zoom?: number; glide?: number; seat?: [x: number, z: number] };

/** Walks and looks around: drag, arrow keys or WASD, click on the floor, or a named spot. */
export class Guest {
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.04, 260);
  private at = new THREE.Vector2(0, 3.3);
  private speed = new THREE.Vector2();
  private yaw = 0;
  private pitch = 0.015;
  private wantYaw = 0;
  private wantPitch = 0.015;
  private eye = 1.62;
  private wantEye = 1.62;
  private zoom = 1;
  private wantZoom = 1;
  private way: THREE.Vector2[] = [];
  private goal: Spot | null = null;
  /** Where the guest sits or lies, and where they get up to. `down` runs from 0 to 1. */
  private rest: { spot: Spot; seat: THREE.Vector2; out: THREE.Vector2; down: number; up: boolean } | null = null;
  private step = 0;
  private lean = new THREE.Vector2();
  readonly mouse = new THREE.Vector2();
  /** The guest took the wheel. */
  onSteer: () => void = () => {};
  keys = new Set<string>();
  calm = false;
  /** 0 on foot, 1 afloat. Set by the flood. */
  float = 0;
  onStep: () => void = () => {};
  onArrive: () => void = () => {};
  onSettle: () => void = () => {};

  get position() {
    return this.camera.position;
  }
  get walking() {
    return this.way.length > 0 || this.speed.length() > 0.25;
  }

  look(dx: number, dy: number) {
    const k = 0.0032 / this.zoom;
    this.wantYaw += dx * k;
    this.wantPitch = THREE.MathUtils.clamp(this.wantPitch + dy * k, -1.25, 1.3);
    if (this.goal?.glide) this.way = [];
    if (!this.way.length) this.goal = null;
    this.onSteer();
  }

  closer(amount: number) {
    this.wantZoom = THREE.MathUtils.clamp(this.wantZoom * Math.exp(-amount), 1, 3.2);
  }

  walkTo(x: number, z: number) {
    this.onSteer();
    this.goal = null;
    this.wantEye = 1.62;
    this.way = findWay(this.standUp(), new THREE.Vector2(x, z));
  }

  /** Leaves the chair or the bed. Returns the place where the guest will be standing. */
  private standUp() {
    if (!this.rest) return this.at;
    this.rest.up = true;
    return this.rest.out;
  }

  isResting(spot: Spot) {
    return this.rest?.spot === spot && !this.rest.up;
  }

  goTo(spot: Spot, jump = false) {
    const from = this.standUp();
    this.goal = spot;
    this.wantEye = spot.seat ? 1.62 : (spot.eye ?? 1.62);
    this.wantZoom = spot.zoom ?? 1;
    this.way = findWay(from, new THREE.Vector2(...spot.at));
    const end = this.way[this.way.length - 1];
    if (end.distanceTo(from) < 0.08) this.way = [];
    if (jump) {
      this.rest = null;
      this.at.set(...spot.at);
      this.way = [];
      if (spot.seat) {
        this.sit(spot);
        this.rest!.down = 1;
        this.at.set(...spot.seat);
      }
      this.eye = this.wantEye;
      this.zoom = this.wantZoom;
      this.aim();
      this.yaw = this.wantYaw;
      this.pitch = this.wantPitch;
    }
  }

  private sit(spot: Spot) {
    this.rest = { spot, seat: new THREE.Vector2(...spot.seat!), out: this.at.clone(), down: 0, up: false };
    this.wantEye = spot.eye ?? 1.1;
    this.onSettle();
  }

  /** True when we stand where we were sent. */
  isAt(spot: Spot) {
    return this.at.distanceTo(new THREE.Vector2(...spot.at)) < 0.5;
  }

  private aim() {
    if (!this.goal) return;
    const [x, y, z] = this.goal.look;
    const dx = x - this.at.x;
    const dz = z - this.at.y;
    this.wantYaw = this.yaw + turn(this.yaw, Math.atan2(-dx, -dz));
    this.wantPitch = Math.atan2(y - this.wantEye, Math.hypot(dx, dz));
  }

  update(dt: number, time: number) {
    const k = this.keys;
    const go = new THREE.Vector2(
      (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0),
      (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0),
    );
    const want = new THREE.Vector2();
    if (go.lengthSq()) {
      this.onSteer();
      this.way = [];
      this.goal = null;
      this.wantEye = 1.62;
      this.standUp();
      go.normalize().multiplyScalar(k.has("ShiftLeft") ? 2.9 : 1.75);
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      want.set(go.x * c - go.y * s, -go.x * s - go.y * c);
    } else if (this.way.length && !this.rest) {
      const next = this.way[0];
      const d = next.clone().sub(this.at);
      let left = d.length();
      for (let i = 1; i < this.way.length; i++) left += this.way[i].distanceTo(this.way[i - 1]);
      if (d.length() < (this.way.length > 1 ? 0.18 : 0.03)) {
        this.way.shift();
        if (!this.way.length) this.onArrive();
      } else {
        const speed = Math.min(this.goal?.glide ?? 2.3, 0.35 + left * 2.4);
        want.copy(d.normalize().multiplyScalar(speed));
        if (this.goal) {
          if (left < 1.5 || this.goal.glide) this.aim();
          else {
            this.wantYaw = this.yaw + turn(this.yaw, Math.atan2(-want.x, -want.y));
            this.wantPitch = 0;
          }
        }
      }
    }
    if (this.goal?.seat && !this.rest && !this.way.length) this.sit(this.goal);
    if (this.goal) this.aim();
    const r = this.rest;
    if (r) {
      this.speed.set(0, 0);
      r.down = THREE.MathUtils.clamp(r.down + (r.up ? -dt / 0.7 : dt / 1.1), 0, 1);
      this.at.lerpVectors(r.out, r.seat, r.down * r.down * (3 - 2 * r.down));
      if (r.up && !r.down) this.rest = null;
    } else {
      this.speed.lerp(want, 1 - Math.exp(-9 * dt));
      this.at.addScaledVector(this.speed, dt);
      if (!(this.goal && !this.way.length)) pushOut(this.at, this.way.length ? BODY - 0.05 : BODY);
    }
    const turning = this.goal?.glide ? 1.3 : this.goal || this.way.length ? 4.2 : 14;
    this.yaw = damp(this.yaw, this.wantYaw, turning, dt);
    this.pitch = damp(this.pitch, this.wantPitch, turning, dt);
    this.eye = damp(this.eye, this.wantEye, this.goal?.glide ? 0.7 : 3.5, dt);
    this.zoom = damp(this.zoom, this.wantZoom, 7, dt);
    const pace = this.speed.length();
    const before = Math.floor(this.step);
    this.step += pace * dt * 1.35;
    if (Math.floor(this.step) !== before && pace > 0.5 && this.float < 0.5) this.onStep();
    const bob = this.calm ? 0 : Math.min(pace, 1.5) * (1 - this.float);
    this.lean.lerp(this.calm ? new THREE.Vector2() : this.mouse, 1 - Math.exp(-2.5 * dt));
    const breath = this.calm ? 0 : 1;
    const sway = this.calm ? 0 : this.float;
    this.camera.position.set(
      this.at.x,
      this.eye + 0.014 * bob * Math.sin(this.step * Math.PI * 2) + 0.004 * breath * Math.sin(time * 1.1) + 0.1 * sway * Math.sin(time * 0.8),
      this.at.y,
    );
    this.camera.rotation.set(
      this.pitch + (this.lean.y * 0.014) / this.zoom + 0.018 * sway * Math.sin(time * 0.63),
      this.yaw - (this.lean.x * 0.024) / this.zoom + 0.02 * sway * Math.sin(time * 0.5),
      0.028 * sway * Math.sin(time * 0.71),
      "YXZ",
    );
    const aspect = this.camera.aspect;
    const tall = Math.min(55, (2 * Math.atan(Math.tan((86 * Math.PI) / 360) / aspect) * 180) / Math.PI);
    const base = aspect < 1.1 ? Math.max(62, Math.min(78, tall + 20)) : Math.max(tall, 50);
    this.camera.fov = (2 * Math.atan(Math.tan((base * Math.PI) / 360) / this.zoom) * 180) / Math.PI;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }
}
