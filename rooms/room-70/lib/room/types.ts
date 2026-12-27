import type * as THREE from "three";

/**
 * A firework (or any other short, bright event) that lights its surroundings.
 * `color` is linear and already multiplied by its brightness. The light that arrives
 * at a point in distance d is color * FLASH_REACH^2 / (FLASH_REACH^2 + d^2).
 */
export interface Flash {
  position: THREE.Vector3;
  color: THREE.Color;
}

/** Shaders reserve exactly this many flash lights; unused ones are black. */
export const MAX_FLASHES = 4;
export const FLASH_REACH = 12;
