import * as THREE from "three";
import { BALCONY, EYE_HEIGHT, ROOM } from "./layout";
import { Walkway, type Point } from "./walkway";

export type Surface = "wood" | "rug" | "snow";

/** A place to look from, for the room plan and for seats. */
export interface Spot {
  x: number;
  z: number;
  /** Height of the eyes; standing if left out. */
  eye?: number;
  look: readonly [number, number, number];
  /** A seat may lie inside the furniture. */
  seat?: boolean;
  fov?: number;
}

const RUG = { x0: -1.35, x1: 2.05, z0: -1.75, z1: 0.65 } as const;
const WALK_SPEED = 1.75;
const HURRY = 1.7;
const TURN_SPEED = 1.9;
const MAX_PITCH = 1.35;
export const FOV = 62;
const FOV_NEAR = 24;

const { clamp, damp, lerp } = THREE.MathUtils;
const smooth = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The middle of the wall between the room and the balcony. */
const DOOR_LINE = (BALCONY.maxZ + ROOM.minZ) / 2;

const KEYS: Record<string, "forward" | "back" | "left" | "right" | "turnLeft" | "turnRight" | "lookUp" | "lookDown" | "hurry"> = {
  KeyW: "forward", KeyS: "back", KeyA: "left", KeyD: "right",
  ArrowUp: "forward", ArrowDown: "back", ArrowLeft: "turnLeft", ArrowRight: "turnRight",
  PageUp: "lookUp", PageDown: "lookDown",
  ShiftLeft: "hurry", ShiftRight: "hurry",
};

interface Glide {
  from: { p: THREE.Vector3; yaw: number; pitch: number; fov: number };
  to: { p: THREE.Vector3; yaw: number; pitch: number; fov: number };
  t: number;
  seconds: number;
  seat: boolean;
  /** Fast at first, then slower, like something that was pushed. */
  thrown: boolean;
  done(): void;
}

/** The guest: eyes, feet and the ways to steer them. */
export class Player {
  readonly walkway = new Walkway();
  readonly position = new THREE.Vector3(1.75, EYE_HEIGHT, 2.65);
  yaw = 0;
  pitch = 0;
  fov = FOV;
  /** While false, keys and pointer do nothing (menus, intro). */
  enabled = false;
  /** Less movement of the picture for people who get seasick. */
  calm = false;
  /** Called for each footfall. */
  onStep?: (surface: Surface) => void;
  /** Called when a guest wants to pass the shut balcony door. */
  onDoorInTheWay?: () => void;
  /** The guest has chosen to go somewhere: from now on nobody else decides where to stand. */
  onSteer?: () => void;

  private readonly held = new Set<string>();
  private readonly velocity = new THREE.Vector2();
  private turn = 0;
  private nod = 0;
  private way: Point[] = [];
  private arrive: (() => void) | null = null;
  private finalLook: { yaw: number; pitch: number } | null = null;
  private glide: Glide | null = null;
  private seated: { back: THREE.Vector3 } | null = null;
  private walked = 0;
  private bob = 0;
  private bobPhase = 0;
  private wantedFov = FOV;
  private lookAway = 0;
  private assist: { target: THREE.Vector3; strength: number } | null = null;
  private resisted = 0;
  private stuck = 0;
  private pushing = 0;

  constructor() {
    this.face(-0.25, 1.22, -3.4);
  }

  get outside() {
    return this.position.z < DOOR_LINE;
  }

  get isSeated() {
    return this.seated !== null;
  }

  /** Where the feet are, or will be after getting up. */
  get standing(): Point {
    return this.seated?.back ?? this.position;
  }

  get isTravelling() {
    return this.glide !== null || this.way.length > 0;
  }

  get walking() {
    return this.held.size > 0;
  }

  /** Turns the eyes to a point at once. */
  face(x: number, y: number, z: number) {
    const a = this.anglesTo(x, y, z, this.position);
    this.yaw = a.yaw;
    this.pitch = a.pitch;
  }

  private anglesTo(x: number, y: number, z: number, from: THREE.Vector3) {
    const dx = x - from.x, dy = y - from.y, dz = z - from.z;
    return { yaw: Math.atan2(-dx, -dz), pitch: clamp(Math.atan2(dy, Math.hypot(dx, dz)), -MAX_PITCH, MAX_PITCH) };
  }

  /** Drag or mouse look, in radians. */
  look(yaw: number, pitch: number) {
    if (!this.enabled) return;
    const k = this.fov / FOV;
    this.yaw = wrapAngle(this.yaw + yaw * k);
    this.pitch = clamp(this.pitch + pitch * k, -MAX_PITCH, MAX_PITCH);
    this.lookAway = 1.6;
    this.finalLook = null;
    // a trembling hand is no wish to look elsewhere
    this.resisted += Math.abs(yaw) + Math.abs(pitch);
    if (this.resisted > 0.04) this.assist = null;
  }

  zoom(steps: number) {
    if (this.enabled) this.wantedFov = clamp(this.wantedFov * Math.exp(steps * 0.12), FOV_NEAR, FOV);
  }

  resetZoom() {
    this.wantedFov = FOV;
  }

  /** Returns true if the key belongs to walking. */
  key(code: string, down: boolean) {
    const action = KEYS[code];
    if (!action) return false;
    if (!down) {
      this.held.delete(action);
      return true;
    }
    if (!this.enabled) return false;
    this.held.add(action);
    if (/turn|look/.test(action)) {
      this.assist = null;
      this.finalLook = null;
      this.lookAway = 1.6;
    } else if (action !== "hurry") {
      this.steer();
      this.cancelWalk();
      if (this.seated) this.standUp();
    }
    return true;
  }

  releaseKeys() {
    this.held.clear();
  }

  /** Walks to a point on the floor. */
  walkTo(x: number, z: number, then?: () => void, look?: readonly [number, number, number]) {
    if (this.seated) {
      this.standUp(() => this.walkTo(x, z, then, look));
      return;
    }
    if (this.glide) return;
    this.way = this.walkway.path(this.position, { x, z });
    this.arrive = then ?? null;
    this.stuck = 0;
    const end = this.way.at(-1) ?? this.position;
    this.finalLook = look ? this.anglesTo(look[0], look[1], look[2], new THREE.Vector3(end.x, EYE_HEIGHT, end.z)) : null;
    this.lookAway = 0;
    if (!this.way.length) this.finish();
  }

  /** Walks to a spot and looks at what is worth seeing there; sits down if it is a seat. */
  goTo(spot: Spot, then?: () => void) {
    this.steer();
    this.wantedFov = spot.fov ?? FOV;
    if (this.calm && !this.seated) {
      this.cancelWalk();
      if (!spot.seat) {
        this.position.set(spot.x, EYE_HEIGHT, spot.z);
        this.walkway.resolve(this.position);
        this.face(...spot.look);
        then?.();
        return;
      }
    }
    if (!spot.seat) return this.walkTo(spot.x, spot.z, then, spot.look);
    const sit = () => {
      const back = this.position.clone();
      const p = new THREE.Vector3(spot.x, spot.eye ?? 1.1, spot.z);
      this.startGlide(p, spot.look, 1.5, true, () => {
        this.seated = { back };
        then?.();
      });
    };
    if (this.seated) this.standUp(() => this.goTo(spot, then));
    else {
      const way = this.walkway.path(this.position, spot);
      const end = way.at(-1) ?? this.position;
      this.walkTo(end.x, end.z, sit);
    }
  }

  standUp(then?: () => void) {
    if (!this.seated || this.glide) return;
    const { back } = this.seated;
    const ahead = new THREE.Vector3(-Math.sin(this.yaw), Math.tan(this.pitch), -Math.cos(this.yaw)).multiplyScalar(3).add(back);
    this.startGlide(back, [ahead.x, ahead.y, ahead.z], 0.9, false, () => {
      this.seated = null;
      then?.();
    });
  }

  /** Something throws the guest back to a point, with the eyes on what did it. */
  stagger(x: number, z: number, look: readonly [number, number, number], seconds: number) {
    if (this.seated || this.glide) return;
    this.cancelWalk();
    this.startGlide(new THREE.Vector3(x, EYE_HEIGHT, z), look, seconds, false, () => {}, true);
  }

  private startGlide(p: THREE.Vector3, look: readonly [number, number, number], seconds: number, seat: boolean, done: () => void, thrown = false) {
    const a = this.anglesTo(look[0], look[1], look[2], p);
    this.glide = {
      from: { p: this.position.clone(), yaw: this.yaw, pitch: this.pitch, fov: this.fov },
      to: { p, yaw: this.yaw + wrapAngle(a.yaw - this.yaw), pitch: a.pitch, fov: this.wantedFov },
      t: 0, seconds, seat, done, thrown,
    };
  }

  cancelWalk() {
    this.way = [];
    this.arrive = null;
    this.finalLook = null;
  }

  /** Gently turns the head to something interesting until the guest looks elsewhere. */
  attend(target: THREE.Vector3 | null, strength = 1) {
    this.assist = target ? { target: target.clone(), strength } : null;
    this.resisted = 0;
  }

  /** To be called for every walk the guest has asked for. */
  steer() {
    this.assist = null;
    this.onSteer?.();
  }

  private finish() {
    const then = this.arrive;
    this.arrive = null;
    then?.();
  }

  update(dt: number) {
    if (this.glide) this.updateGlide(dt);
    else if (!this.seated) this.updateWalk(dt);
    else this.velocity.set(0, 0);

    const turning = (this.held.has("turnLeft") ? 1 : 0) - (this.held.has("turnRight") ? 1 : 0);
    this.turn = damp(this.turn, this.enabled ? turning : 0, 10, dt);
    this.yaw = wrapAngle(this.yaw + this.turn * TURN_SPEED * (this.fov / FOV) * dt);
    const nodding = (this.held.has("lookUp") ? 1 : 0) - (this.held.has("lookDown") ? 1 : 0);
    this.nod = damp(this.nod, this.enabled ? nodding : 0, 10, dt);
    this.pitch = clamp(this.pitch + this.nod * TURN_SPEED * 0.6 * (this.fov / FOV) * dt, -MAX_PITCH, MAX_PITCH);

    this.lookAway = Math.max(0, this.lookAway - dt);
    if (this.assist && !this.glide) {
      const { target, strength } = this.assist;
      const a = this.anglesTo(target.x, target.y, target.z, this.position);
      const k = 1 - Math.exp(-dt * 2.2 * strength);
      this.yaw = wrapAngle(this.yaw + wrapAngle(a.yaw - this.yaw) * k);
      this.pitch += (a.pitch - this.pitch) * k;
    }
    this.fov = damp(this.fov, this.wantedFov, 9, dt);
  }

  private updateGlide(dt: number) {
    const g = this.glide!;
    g.t = Math.min(1, g.t + dt / (this.calm ? 0.01 : g.seconds));
    const k = g.thrown ? 1 - (1 - g.t) ** 3 : smooth(g.t);
    this.position.lerpVectors(g.from.p, g.to.p, k);
    this.yaw = lerp(g.from.yaw, g.to.yaw, k);
    this.pitch = lerp(g.from.pitch, g.to.pitch, k);
    if (g.t < 1) return;
    this.glide = null;
    this.yaw = wrapAngle(this.yaw);
    g.done();
  }

  private updateWalk(dt: number) {
    const wish = new THREE.Vector2();
    let speed = WALK_SPEED * (this.held.has("hurry") ? HURRY : 1);
    const steering = this.enabled && (this.held.has("forward") || this.held.has("back") || this.held.has("left") || this.held.has("right"));
    if (steering) {
      const f = (this.held.has("forward") ? 1 : 0) - (this.held.has("back") ? 1 : 0);
      const s = (this.held.has("right") ? 1 : 0) - (this.held.has("left") ? 1 : 0);
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      wish.set(-sin * f + cos * s, -cos * f - sin * s);
      if (wish.lengthSq() > 1) wish.normalize();
      // whoever leans on the shut balcony door for a moment wants to go through
      const toDoor = DOOR_LINE - this.position.z;
      const leaning = this.walkway.door < 0.3 && Math.abs(toDoor) < 0.6 && Math.abs(this.position.x) < 0.7 && wish.y * Math.sign(toDoor) > 0.6;
      this.pushing = leaning ? this.pushing + dt : 0;
      if (this.pushing > 0.25) this.onDoorInTheWay?.();
    } else if (this.way.length) {
      const next = this.way[0];
      const dx = next.x - this.position.x, dz = next.z - this.position.z, d = Math.hypot(dx, dz);
      let left = d;
      for (let i = 1; i < this.way.length; i++) left += Math.hypot(this.way[i].x - this.way[i - 1].x, this.way[i].z - this.way[i - 1].z);
      if (d < (this.way.length > 1 ? 0.22 : 0.05)) {
        this.way.shift();
        if (!this.way.length) this.finish();
      } else {
        wish.set(dx / d, dz / d);
        speed = Math.min(2.1, 0.35 + left * 2.4);
        if (this.walkway.door < 0.75 && this.way.some((p) => (p.z < DOOR_LINE) !== (this.position.z < DOOR_LINE)) && Math.abs(this.position.z - DOOR_LINE) < 1.15 && Math.abs(this.position.x) < 1.3) {
          this.onDoorInTheWay?.();
          speed = 0;
        }
        const heading = left > 0.5 ? Math.atan2(-wish.x, -wish.y) : this.yaw;
        const goal = this.finalLook && left < 1.5 ? this.finalLook : { yaw: heading, pitch: this.finalLook ? this.finalLook.pitch * 0.4 : this.pitch * 0.9 };
        if (this.lookAway <= 0) {
          const k = 1 - Math.exp(-dt * 3.2);
          this.yaw = wrapAngle(this.yaw + wrapAngle(goal.yaw - this.yaw) * k);
          this.pitch += (goal.pitch - this.pitch) * k;
        }
      }
    }
    if (!this.way.length && this.finalLook && !steering) {
      const k = 1 - Math.exp(-dt * 3.6);
      const off = wrapAngle(this.finalLook.yaw - this.yaw);
      this.yaw = wrapAngle(this.yaw + off * k);
      this.pitch += (this.finalLook.pitch - this.pitch) * k;
      if (Math.abs(off) < 0.004 && Math.abs(this.finalLook.pitch - this.pitch) < 0.004) this.finalLook = null;
    }
    const rate = wish.lengthSq() > 0 ? 9 : 11;
    this.velocity.x = damp(this.velocity.x, wish.x * speed, rate, dt);
    this.velocity.y = damp(this.velocity.y, wish.y * speed, rate, dt);

    const before = { x: this.position.x, z: this.position.z };
    // short steps, so that nobody walks through a chair leg in a slow frame
    const steps = Math.max(1, Math.ceil((this.velocity.length() * dt) / 0.08));
    for (let i = 0; i < steps; i++) {
      this.position.x += (this.velocity.x * dt) / steps;
      this.position.z += (this.velocity.y * dt) / steps;
      this.walkway.resolve(this.position);
    }
    const moved = Math.hypot(this.position.x - before.x, this.position.z - before.z);
    if (this.way.length && speed > 0) {
      this.stuck = moved < 0.2 * dt ? this.stuck + dt : 0;
      if (this.stuck > 0.7) {
        this.way = [];
        this.finish();
      }
    }
    const pace = dt > 0 ? moved / dt : 0;
    this.walked += moved;
    const stride = 0.7;
    if (this.walked > stride) {
      this.walked -= stride;
      this.onStep?.(this.surface);
    }
    this.bobPhase += (moved / stride) * Math.PI;
    this.bob = damp(this.bob, this.calm ? 0 : clamp(pace / WALK_SPEED, 0, 1.2), 8, dt);
    const floor = this.position.z < BALCONY.maxZ ? BALCONY.floorY : 0;
    const height = floor + EYE_HEIGHT - 0.017 * this.bob * (0.5 - 0.5 * Math.cos(this.bobPhase * 2));
    this.position.y = damp(this.position.y, height, 14, dt);
  }

  get surface(): Surface {
    const { x, z } = this.position;
    if (z < BALCONY.maxZ) return "snow";
    return x > RUG.x0 && x < RUG.x1 && z > RUG.z0 && z < RUG.z1 ? "rug" : "wood";
  }

  /** Puts the camera where the eyes are; `roll` tilts the head. */
  apply(camera: THREE.PerspectiveCamera, roll = 0, shake?: THREE.Vector3) {
    camera.position.copy(this.position);
    if (shake) camera.position.add(shake);
    const sway = this.calm ? 0 : 0.0035 * this.bob * Math.sin(this.bobPhase);
    camera.rotation.set(this.pitch, this.yaw, roll + sway, "YXZ");
    if (camera.fov !== this.fov) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
  }
}
