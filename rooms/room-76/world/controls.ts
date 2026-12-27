// First person movement: drag to look, WASD / arrows to walk, click the floor to stroll there.
import * as THREE from 'three';
import { DOOR_SLIDE } from './room/motion';
import type { Collider } from './types';

const EYE = 1.65;
const RADIUS = 0.27;
const ROOM = { minX: -4.72, maxX: 4.72, minZ: -3.74, maxZ: 3.72 };
const BALCONY = { minX: -4.72, maxX: 4.72, minZ: -6.52, maxZ: -4.46 };
const DOORWAY = { minX: -0.82, maxX: 0.82, minZ: -4.5, maxZ: -3.7 };
/** How far from the middle of the doorway the guest fits between the sliding leaves. */
const gap = (open: number) => Math.min(DOORWAY.maxX, open * DOOR_SLIDE - 0.2);
/** Planned strolls stay this close to the middle of the doorway, clear of the frame. */
const DOOR_LANE = 0.6;
/** The plane of the closed balcony doors. */
const DOOR_Z = -4.1;
const BOUNDS = { minX: ROOM.minX, maxX: ROOM.maxX, minZ: BALCONY.minZ, maxZ: ROOM.maxZ };

const inside = (r: Collider, x: number, z: number) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
const near = (c: Collider, x: number, z: number, r: number) =>
  x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r;

export class Controls {
  yaw = 0;
  pitch = -0.04;
  readonly position = new THREE.Vector3(0, EYE, 2.9);
  enabled = false;
  colliders: Collider[] = [];
  doorsOpen = () => 0;
  /** Called with the distance walked since the last step sound. */
  onStep: () => void = () => {};
  /** Seconds since the guest last dragged, pressed a look key or walked. */
  idleLook = 10;
  /** True in frames where the closed balcony doors are all that stops the guest. */
  pushingDoor = false;
  /** True once the guest has walked anywhere of their own accord. */
  hasWalked = false;

  private keys = new Set<string>();
  private velocity = new THREE.Vector2();
  private path: THREE.Vector2[] = [];
  private stepDistance = 0;
  private bob = 0;
  private pathStall = 0;
  private doorWait = 0;
  /** A view to settle into while strolling (only when the guest asked to be walked there). */
  private face: { yaw: number; pitch: number } | null = null;
  private readonly abort = new AbortController();

  constructor() {
    const signal = this.abort.signal;
    window.addEventListener('keydown', (e) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(Arrow|Key[WASDQ]|Shift)/.test(e.code)) {
        this.keys.add(e.code);
        if (e.code.startsWith('Arrow')) e.preventDefault();
      }
    }, { signal });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), { signal });
    window.addEventListener('blur', () => this.keys.clear(), { signal });
  }

  dispose() {
    this.abort.abort();
  }

  releaseKeys() {
    this.keys.clear();
    this.path.length = 0;
    this.face = null;
  }

  look(dx: number, dy: number) {
    this.yaw += dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy, -1.35, 1.45);
    this.idleLook = 0;
    this.face = null;
  }

  /** Ease the view toward a world position (used for the cinematic moments). */
  gazeAt(target: THREE.Vector3, dt: number, strength = 1, minPitch = -0.5) {
    const dx = target.x - this.position.x;
    const dy = target.y - this.position.y;
    const dz = target.z - this.position.z;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), minPitch, 1.25);
    let delta = yaw - this.yaw;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    const k = 1 - Math.exp(-dt * 1.6 * strength);
    // Straight overhead the yaw flips quickly; calm it down there.
    this.yaw += delta * k * THREE.MathUtils.clamp(1.3 - Math.abs(pitch), 0.12, 1);
    this.pitch += (pitch - this.pitch) * k;
  }

  /** Whether the guest could stand here, with the doors this far open (0..1). */
  walkable(x: number, z: number, open = this.doorsOpen(), radius = RADIUS) {
    if (!(inside(ROOM, x, z) || inside(BALCONY, x, z) || (inside(DOORWAY, x, z) && Math.abs(x) <= gap(open)))) return false;
    for (const c of this.colliders) if (near(c, x, z, radius)) return false;
    return true;
  }

  /**
   * Whether a step may be taken. Walls always hold. A piece of furniture that
   * somehow already overlaps the guest only lets them walk out.
   */
  private canStep(fromX: number, fromZ: number, x: number, z: number) {
    const open = this.doorsOpen();
    if (!(inside(ROOM, x, z) || inside(BALCONY, x, z))) {
      if (!inside(DOORWAY, x, z)) return false;
      if (Math.abs(x) > gap(open)) {
        // caught in the doorway as the doors shut: away from them, never through
        const a = fromZ - DOOR_Z, b = z - DOOR_Z;
        const deeper = Math.abs(x) > Math.abs(fromX) + 1e-6; // toward a leaf
        if (!inside(DOORWAY, fromX, fromZ) || deeper || a * b < 0 || Math.abs(b) < Math.abs(a) - 1e-6) return false;
      }
    }
    for (const c of this.colliders) if (near(c, x, z, RADIUS) && !near(c, fromX, fromZ, RADIUS)) return false;
    return true;
  }

  /**
   * Walk to a floor point, around the furniture and through the balcony doors.
   * `face` turns the view there on the way (only for walks the guest asked for).
   */
  walkTo(x: number, z: number, face: { yaw: number; pitch: number } | null = null) {
    const fromBalcony = this.position.z < DOOR_Z;
    const toBalcony = z < DOOR_Z;
    const open = fromBalcony !== toBalcony || this.doorsOpen() > 0.5 ? 1 : 0;
    // a stroll is steered loosely, so between the two floors it keeps to a narrow lane
    const inFrame = (px: number, pz: number) => pz > BALCONY.maxZ && pz < ROOM.minZ && Math.abs(px) > DOOR_LANE;
    const free = (radius: number) => (px: number, pz: number) => !inFrame(px, pz) && this.walkable(px, pz, open, radius);
    // a little extra room for the corners first, the exact footprint if that is too tight
    const goal = { x: THREE.MathUtils.clamp(x, -4.7, 4.7), z: THREE.MathUtils.clamp(z, BOUNDS.minZ, BOUNDS.maxZ) };
    const wide = findPath(this.position, goal, BOUNDS, free(RADIUS + 0.05));
    const path = wide?.arrives ? wide : findPath(this.position, goal, BOUNDS, free(RADIUS));
    this.path = path ? path.points.map((p) => new THREE.Vector2(p.x, p.z)) : [];
    this.face = face;
    this.pathStall = 0;
    this.doorWait = 0;
  }

  get strolling() {
    return this.path.length > 0;
  }

  update(dt: number, camera: THREE.PerspectiveCamera) {
    this.idleLook += dt;
    let forward = 0;
    let strafe = 0;
    if (this.enabled) {
      const k = this.keys;
      if (k.has('KeyW') || k.has('ArrowUp')) forward += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) forward -= 1;
      if (k.has('KeyD')) strafe += 1;
      if (k.has('KeyA')) strafe -= 1;
      const turn = (k.has('ArrowLeft') || k.has('KeyQ') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
      if (turn) this.look(turn * dt * 1.9, 0);
    }
    const speed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 3.8 : 2.1;
    let wantX = 0;
    let wantZ = 0;
    // Walking is steering: nothing else may turn the view while the guest moves.
    if (forward || strafe || (this.path.length && this.enabled)) {
      this.idleLook = 0;
      this.hasWalked = true;
    }
    if (forward || strafe) {
      this.path.length = 0;
      this.face = null;
      const len = Math.hypot(forward, strafe);
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      wantX = ((-sin * forward + cos * strafe) / len) * speed;
      wantZ = ((-cos * forward - sin * strafe) / len) * speed;
    } else if (this.path.length && this.enabled) {
      const next = this.path[0];
      const dx = next.x - this.position.x;
      const dz = next.y - this.position.z;
      const d = Math.hypot(dx, dz);
      if (d < (this.path.length > 1 ? 0.16 : 0.08)) this.path.shift();
      else {
        const s = this.path.length > 1 ? 1.9 : Math.min(1.9, d * 3 + 0.3);
        wantX = (dx / d) * s;
        wantZ = (dz / d) * s;
      }
    }
    if (this.face && this.enabled) {
      // look where we are going until we are outside, then up at the sky
      const next = this.path[0];
      const there = !next || this.position.z < DOOR_Z;
      const yaw = there ? this.face.yaw : Math.atan2(-(next.x - this.position.x), -(next.y - this.position.z));
      const pitch = there ? this.face.pitch : 0;
      const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
      const k = 1 - Math.exp(-dt * 2.6);
      this.yaw += turn * k;
      this.pitch += (pitch - this.pitch) * k;
      if (!next && Math.abs(turn) < 0.02 && Math.abs(pitch - this.pitch) < 0.02) this.face = null;
    }
    const ease = 1 - Math.exp(-dt * 10);
    this.velocity.x += (wantX - this.velocity.x) * ease;
    this.velocity.y += (wantZ - this.velocity.y) * ease;

    const before = { x: this.position.x, z: this.position.z };
    const nx = this.position.x + this.velocity.x * dt;
    const nz = this.position.z + this.velocity.y * dt;
    this.pushingDoor = false;
    // a stroll that meets the leaves still sliding waits for them instead of
    // drifting sideways along the frame, away from the opening
    const waiting =
      this.path.length > 0 && this.doorsOpen() < 0.95 && inside(DOORWAY, this.position.x, nz) &&
      Math.abs(nx) > Math.abs(this.position.x) && !this.canStep(this.position.x, this.position.z, this.position.x, nz);
    if (!waiting && this.canStep(this.position.x, this.position.z, nx, this.position.z)) this.position.x = nx;
    if (this.canStep(this.position.x, this.position.z, this.position.x, nz)) this.position.z = nz;
    else if (this.doorsOpen() < 0.9 && inside(DOORWAY, this.position.x, nz)) {
      this.pushingDoor = Math.abs(wantZ) > 0.3;
    }
    this.position.x = THREE.MathUtils.clamp(this.position.x, BOUNDS.minX, BOUNDS.maxX);
    this.position.z = THREE.MathUtils.clamp(this.position.z, BOUNDS.minZ, BOUNDS.maxZ);

    const moved = Math.hypot(this.position.x - before.x, this.position.z - before.z);
    if (this.path.length) {
      // waiting for the doors to slide open is not being stuck
      if (this.pushingDoor) this.doorWait = 1.5;
      else this.doorWait = Math.max(0, this.doorWait - dt);
      this.pathStall = moved < dt * 0.25 && this.doorWait <= 0 ? this.pathStall + dt : 0;
      if (this.pathStall > 0.7) this.path.length = 0;
    }
    this.stepDistance += moved;
    this.bob += moved * 8.2;
    if (this.stepDistance > 0.72) {
      this.stepDistance = 0;
      this.onStep();
    }
    const bobAmount = Math.min(1, moved / Math.max(dt, 1e-3) / 2) * 0.022;
    camera.position.set(this.position.x, EYE + Math.sin(this.bob) * bobAmount, this.position.z);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.position.y = EYE;
  }
}

export function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

// ---------------------------------------------------------------- routes
// Click-to-walk: A* over a fine floor grid, then pulled taut. Runs once per
// click, never per frame.

interface Point {
  x: number;
  z: number;
}

interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const CELL = 0.1;
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/**
 * Waypoints from `from` to `to` across the places `free` allows. When `to` cannot
 * be reached the route ends at the reachable spot closest to it and `arrives` is
 * false. Returns null when there is nowhere to go at all.
 */
function findPath(from: Point, to: Point, area: Area, free: (x: number, z: number) => boolean) {
  const w = Math.floor((area.maxX - area.minX) / CELL) + 1;
  const h = Math.floor((area.maxZ - area.minZ) / CELL) + 1;
  const px = (i: number) => area.minX + i * CELL;
  const pz = (j: number) => area.minZ + j * CELL;
  const known = new Int8Array(w * h);
  const open = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= w || j >= h) return false;
    const k = j * w + i;
    if (!known[k]) known[k] = free(px(i), pz(j)) ? 1 : -1;
    return known[k] === 1;
  };

  // the start may be a hair inside something: take the closest free cell
  const si = Math.round((from.x - area.minX) / CELL), sj = Math.round((from.z - area.minZ) / CELL);
  let start = -1;
  for (let r = 0; r <= 8 && start < 0; r++) {
    let best = Infinity;
    for (let j = sj - r; j <= sj + r; j++) {
      for (let i = si - r; i <= si + r; i++) {
        const d = Math.hypot(px(i) - from.x, pz(j) - from.z);
        if (d < best && open(i, j)) {
          best = d;
          start = j * w + i;
        }
      }
    }
  }
  if (start < 0) return null;

  const cost = new Float32Array(w * h).fill(Infinity);
  const came = new Int32Array(w * h).fill(-1);
  const done = new Uint8Array(w * h);
  const guess = (k: number) => Math.hypot(px(k % w) - to.x, pz(Math.floor(k / w)) - to.z);
  // binary heap of [priority, cell]
  const heap: [number, number][] = [];
  const push = (p: number, k: number) => {
    let n = heap.push([p, k]) - 1;
    while (n > 0) {
      const up = (n - 1) >> 1;
      if (heap[up][0] <= p) break;
      heap[n] = heap[up];
      n = up;
    }
    heap[n] = [p, k];
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      let n = 0;
      for (;;) {
        let c = n * 2 + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[c][0] >= last[0]) break;
        heap[n] = heap[c];
        n = c;
      }
      heap[n] = last;
    }
    return top[1];
  };

  cost[start] = 0;
  push(guess(start), start);
  let closest = start;
  while (heap.length) {
    const k = pop();
    if (done[k]) continue;
    done[k] = 1;
    if (guess(k) < guess(closest)) closest = k;
    if (guess(k) < CELL) break;
    const i = k % w, j = Math.floor(k / w);
    for (const [di, dj] of STEPS) {
      // no cutting of corners
      if (!open(i + di, j + dj) || (di && dj && (!open(i + di, j) || !open(i, j + dj)))) continue;
      const n = (j + dj) * w + i + di;
      const c = cost[k] + (di && dj ? Math.SQRT2 : 1) * CELL;
      if (c < cost[n]) {
        cost[n] = c;
        came[n] = k;
        push(c + guess(n), n);
      }
    }
  }

  const cells: Point[] = [];
  for (let k = closest; k >= 0; k = came[k]) cells.push({ x: px(k % w), z: pz(Math.floor(k / w)) });
  cells.reverse();
  // end exactly where the guest clicked, when that spot itself is free
  const arrives = guess(closest) < CELL * 1.5 && free(to.x, to.z);
  if (arrives) cells.push({ x: to.x, z: to.z });

  // keep only the corners that are really needed
  const clear = (a: Point, b: Point) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.04);
    for (let i = 1; i < n; i++) {
      if (!free(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    }
    return true;
  };
  const points: Point[] = [];
  let at = 0;
  while (at < cells.length - 1) {
    let next = cells.length - 1;
    while (next > at + 1 && !clear(cells[at], cells[next])) next--;
    points.push(cells[next]);
    at = next;
  }
  return { points, arrives };
}
