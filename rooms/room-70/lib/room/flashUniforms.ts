import * as THREE from "three";
import { MAX_FLASHES, type Flash } from "./types";

/** Uniforms for FLASH_GLSL. Share one object between all materials so that it is filled once per frame. */
export function flashUniforms() {
  return {
    uFlashPos: { value: Array.from({ length: MAX_FLASHES }, () => new THREE.Vector3()) },
    uFlashColor: { value: Array.from({ length: MAX_FLASHES }, () => new THREE.Color(0, 0, 0)) },
  };
}

export type FlashUniforms = ReturnType<typeof flashUniforms>;

export function setFlashUniforms(u: FlashUniforms, flashes: readonly Flash[]) {
  for (let i = 0; i < MAX_FLASHES; i++) {
    const f = flashes[i];
    if (f) {
      u.uFlashPos.value[i].copy(f.position);
      u.uFlashColor.value[i].copy(f.color);
    } else u.uFlashColor.value[i].setRGB(0, 0, 0);
  }
}
