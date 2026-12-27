import * as THREE from 'three';

/** Uniform objects shared by reference between all exterior materials. */
export function createShared(noise: THREE.Texture) {
  return {
    uTime: { value: 0 },
    uNoise: { value: noise },
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uUnwrap: { value: 0 },
    uGravity: { value: 0 },
    uLamps: { value: 1 },
    uViewport: { value: new THREE.Vector2(1600, 900) },
    /** The brightest current bursts light the city and reflect in the river. */
    uBurstPos: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 100, -300)) },
    uBurstCol: { value: [0, 1, 2, 3].map(() => new THREE.Color(0, 0, 0)) },
    /** Story clock relative to midnight. */
    uStory: { value: -180 },
    /** 0..1: the city wakes up after midnight. */
    uCelebrate: { value: 0 },
  };
}
export type Shared = ReturnType<typeof createShared>;
