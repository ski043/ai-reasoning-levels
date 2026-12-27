// Reflections: the suite photographs itself. One probe in the middle of the
// room and one on the balcony, each with the lamps on and off, taken once at
// load with a stand-in night sky around.
import * as THREE from 'three';

export interface ProbeSet {
  on: THREE.WebGLCubeRenderTarget;
  off: THREE.WebGLCubeRenderTarget;
}

export interface Probes {
  indoor: ProbeSet;
  outdoor: ProbeSet;
  maxLod: number;
  capture(scene: THREE.Scene, position: THREE.Vector3, target: THREE.WebGLCubeRenderTarget): void;
  dispose(): void;
}

export function createProbes(renderer: THREE.WebGLRenderer): Probes {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const cube = new THREE.WebGLCubeRenderTarget(256, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const camera = new THREE.CubeCamera(0.05, 300, cube);
  // placeholders first, so every material compiles with its reflection path
  camera.update(renderer, new THREE.Scene());
  const make = () => pmrem.fromCubemap(cube.texture) as unknown as THREE.WebGLCubeRenderTarget;
  const indoor: ProbeSet = { on: make(), off: make() };
  const outdoor: ProbeSet = { on: make(), off: make() };
  return {
    indoor,
    outdoor,
    maxLod: indoor.on.texture.mipmaps!.length - 1,
    capture(scene, position, target) {
      camera.position.copy(position);
      camera.updateMatrixWorld(true);
      camera.update(renderer, scene);
      pmrem.fromCubemap(cube.texture, target);
    },
    dispose() {
      for (const t of [indoor.on, indoor.off, outdoor.on, outdoor.off]) t.dispose();
      cube.dispose();
      pmrem.dispose();
    },
  };
}

/** A gradient night with a moon and the warm speckle of a city, for reflections only. */
export function nightDome(): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(120, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vD;
        void main() {
          vD = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vD;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vD);
          vec3 c = mix(vec3(0.05, 0.085, 0.19), vec3(0.008, 0.014, 0.045), smoothstep(0.0, 0.6, d.y));
          vec3 moon = normalize(vec3(0.458, 0.47, -0.755));
          float m = max(dot(d, moon), 0.0);
          c += vec3(0.5, 0.65, 1.0) * (pow(m, 1200.0) * 9.0 + pow(m, 24.0) * 0.12);
          if (d.y < 0.02) {
            vec2 cell = floor(vec2(atan(d.x, d.z) * 70.0, d.y * 160.0));
            float h = hash(cell);
            c = vec3(0.012, 0.014, 0.028);
            c += vec3(2.4, 1.35, 0.55) * step(0.86, h) * smoothstep(-0.55, -0.04, d.y);
            c += vec3(0.25, 0.12, 0.06) * smoothstep(-0.14, 0.0, d.y);
          }
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    }),
  );
  mesh.renderOrder = -10;
  return mesh;
}
