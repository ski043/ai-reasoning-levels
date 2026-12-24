import * as THREE from "three";
import { easel, QUAD } from "./post.ts";
import { shared } from "./shared.ts";

const SIZE = 256;

/**
 * Photographs the room in all six directions, lit and dark, for everything in it that shines.
 *
 * The pictures are taken on the same kind of easel as the real one, with smoothed edges that nobody would miss here:
 * a graphics chip prepares every material anew for every kind of picture, and on a first visit that takes seconds.
 */
export function photograph(renderer: THREE.WebGLRenderer, scene: THREE.Scene, middle: THREE.Vector3, light: (lit: boolean) => void) {
  const maker = new THREE.PMREMGenerator(renderer);
  const picture = easel(SIZE, SIZE, 4);
  const cube = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.HalfFloatType, depthBuffer: false });
  const eyes = new THREE.CubeCamera(0.1, 200, cube);
  eyes.position.copy(middle);
  eyes.coordinateSystem = renderer.coordinateSystem;
  eyes.updateCoordinateSystem();
  eyes.updateMatrixWorld();
  // Only flat pictures can have smoothed edges, so each is copied to its side of the cube.
  const copy = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader: "varying vec2 vUv; uniform sampler2D uFrom; void main() { gl_FragColor = texture2D(uFrom, vUv); }", uniforms: { uFrom: { value: picture.texture } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending }),
  );
  copy.frustumCulled = false;

  const made: Partial<Record<"lit" | "dark", THREE.WebGLCubeRenderTarget>> = {};
  // The second time, what shines in the room is reflected in what shines.
  for (let round = 0; round < 2; round++) {
    for (const which of ["lit", "dark"] as const) {
      light(which === "lit");
      eyes.children.forEach((eye, side) => {
        renderer.setRenderTarget(picture);
        renderer.render(scene, eye as THREE.PerspectiveCamera);
        renderer.setRenderTarget(cube, side);
        renderer.render(copy, eye as THREE.PerspectiveCamera);
      });
      const target = (made[which] = maker.fromCubemap(cube.texture, made[which]));
      shared[which === "lit" ? "uEnvLit" : "uEnvDark"].value = target.texture;
      shared.uEnvLod.value = target.texture.mipmaps.length - 1;
    }
  }
  renderer.setRenderTarget(null);
  maker.dispose();
  picture.dispose();
  cube.dispose();
  copy.geometry.dispose();
  copy.material.dispose();
}

/** Where the processor has to draw, such pictures would take too long. All that shines sees the average colour on each side instead. */
export function guess(renderer: THREE.WebGLRenderer) {
  const wall = [0.056, 0.036, 0.022];
  const night = [0.006, 0.0025, 0.002];
  const paint = (sides: number[][]) => {
    const target = new THREE.WebGLCubeRenderTarget(2, { type: THREE.HalfFloatType });
    sides.forEach((c, i) => {
      renderer.setRenderTarget(target, i);
      renderer.setClearColor(new THREE.Color(...c), 1);
      renderer.clear();
    });
    return target.texture;
  };
  shared.uEnvLit.value = paint([wall, wall, [0.065, 0.046, 0.045], [0.27, 0.23, 0.12], wall, wall]);
  shared.uEnvDark.value = paint([night, night, night, night, night, night]);
  shared.uEnvLod.value = 0;
  renderer.setRenderTarget(null);
  renderer.setClearColor(0x000000, 1);
}
