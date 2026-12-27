/** What every builder gets, and what it may register. */
import type * as THREE from "three";
import type { Materials } from "./materials";

export interface Frame {
  /** Real seconds since the last frame. */
  dt: number;
  /** World seconds since the last frame: zero while time is stopped. */
  wdt: number;
  /** World time in seconds. */
  t: number;
  /** Real time in seconds. */
  rt: number;
  /** 0 = time runs, 1 = time stands still. */
  freeze: number;
  camera: THREE.PerspectiveCamera;
  /** True when the viewer is out in front of the tower (the arrival flight). */
  outside: boolean;
}

export interface Obstacle {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Lets an obstacle come and go (an opening door). */
  active?: () => boolean;
  /** Whether route planning counts it, when that differs from its state right now. */
  planned?: boolean;
}

export interface Interactable {
  id: string;
  label: () => string;
  /** Invisible volume the mouse can find. */
  hit: THREE.Object3D;
  act: () => void;
  /** Where the little golden "you can touch this" sparkle floats. */
  spark?: THREE.Vector3;
}

export interface BuildContext {
  scene: THREE.Scene;
  mats: Materials;
  obstacles: Obstacle[];
  interactables: Interactable[];
  updaters: ((frame: Frame) => void)[];
}
