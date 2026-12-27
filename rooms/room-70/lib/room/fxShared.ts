// Small helpers that snow, glass, fireworks and confetti have in common.
import * as THREE from "three";

/** What every effect gets once per frame. */
export interface FxFrame {
  dt: number;
  time: number;
  camera: THREE.Camera;
}

/** Repeatable random numbers (mulberry32), so that the globe looks the same on every visit. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Four random numbers in 0..1 from three integers (pcg4d, Jarzynski and Olano 2020). */
export const HASH_GLSL = /* glsl */ `
vec4 hash4(uint a, uint b, uint c) {
  uvec4 v = uvec4(a, b, c, a ^ (b << 7)) * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v ^= v >> 16u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return vec4(v >> 8u) / 16777216.0;
}
`;

const drawingSize = new THREE.Vector2();

/**
 * Before each draw of `object`, writes into `uniform` how many pixels one metre covers at a
 * distance of one metre. Works for the canvas and for any render target.
 */
export function trackPixelScale(object: THREE.Object3D, uniform: { value: number }) {
  object.onBeforeRender = (renderer, _scene, camera) => {
    const target = renderer.getRenderTarget();
    const height = target ? target.height : renderer.getDrawingBufferSize(drawingSize).y;
    uniform.value = 0.5 * height * camera.projectionMatrix.elements[5];
  };
}

/** Moves `value` towards `goal`; `rate` is the share per second that is left out of e. */
export function approach(value: number, goal: number, rate: number, dt: number): number {
  return goal + (value - goal) * Math.exp(-rate * dt);
}

/** Blending for effects that are partly solid (alpha) and partly pure light (alpha 0). */
export const PREMULTIPLIED: Pick<
  THREE.ShaderMaterialParameters,
  "blending" | "blendSrc" | "blendDst" | "blendEquation" | "transparent" | "depthWrite"
> = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
};

let cloudNoise: THREE.DataTexture | undefined;

/** A tiling 256 x 256 picture of soft cloudy noise in the red channel, for smoke and snow dust. */
export function cloudNoiseTexture(): THREE.DataTexture {
  if (cloudNoise) return cloudNoise;
  const size = 256;
  const random = seededRandom(77);
  const sum = new Float32Array(size * size);
  for (let cells = 4, weight = 1; cells <= 64; cells *= 2, weight *= 0.52) {
    const lattice = Float32Array.from({ length: cells * cells }, random);
    const at = (x: number, y: number) => lattice[(y % cells) * cells + (x % cells)];
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = (x / size) * cells, v = (y / size) * cells;
        const x0 = Math.floor(u), y0 = Math.floor(v);
        const fx = THREE.MathUtils.smootherstep(u - x0, 0, 1), fy = THREE.MathUtils.smootherstep(v - y0, 0, 1);
        const top = THREE.MathUtils.lerp(at(x0, y0), at(x0 + 1, y0), fx);
        const bottom = THREE.MathUtils.lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), fx);
        sum[y * size + x] += weight * THREE.MathUtils.lerp(top, bottom, fy);
      }
  }
  let min = Infinity, max = -Infinity;
  for (const v of sum) { min = Math.min(min, v); max = Math.max(max, v); }
  cloudNoise = new THREE.DataTexture(Uint8Array.from(sum, (v) => (255 * (v - min)) / (max - min)), size, size, THREE.RedFormat);
  cloudNoise.wrapS = cloudNoise.wrapT = THREE.RepeatWrapping;
  cloudNoise.minFilter = THREE.LinearMipmapLinearFilter;
  cloudNoise.magFilter = THREE.LinearFilter;
  cloudNoise.generateMipmaps = true;
  cloudNoise.needsUpdate = true;
  return cloudNoise;
}
