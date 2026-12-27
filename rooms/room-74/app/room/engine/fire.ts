/** Flames and embers in the fireplace. */
import * as THREE from "three";
import { GLSL_NOISE, seeded } from "./noise";

export function createFire() {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 }, uScale: { value: 500 } };

  const flame = new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uSeed: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uSeed; varying vec2 vUv;
      ${GLSL_NOISE}
      void main(){
        float x = vUv.x * 2.0 - 1.0;
        float y = vUv.y;
        float n = fbm(vec3(x * 2.6 + uSeed, y * 2.4 - uTime * 2.3, uTime * 0.6 + uSeed));
        float tongues = fbm(vec3(x * 5.0 - uSeed, y * 3.5 - uTime * 3.4, 2.0));
        float shape = 1.0 - abs(x) * (1.0 + y * 0.9) - y * 0.82;
        float body = smoothstep(0.02, 0.55, shape + (n - 0.5) * 1.15 + (tongues - 0.5) * 0.55);
        vec3 col = mix(vec3(0.75, 0.06, 0.0), vec3(1.0, 0.38, 0.02), smoothstep(0.1, 0.6, body));
        col = mix(col, vec3(1.0, 0.82, 0.38), smoothstep(0.65, 1.0, body) * (1.0 - y));
        float alpha = body * smoothstep(0.0, 0.1, y) * (1.0 - smoothstep(0.75, 1.0, y));
        gl_FragColor = vec4(col * alpha * 2.3, alpha);
      }`,
  });
  const layers: [number, number, number, number, number][] = [
    // x, z offset, width, height, seed
    [-4.0, 0.02, 0.8, 0.62, 1.3],
    [-3.93, -0.2, 0.46, 0.5, 4.1],
    [-3.92, 0.22, 0.42, 0.44, 7.7],
    [-3.87, 0.02, 0.56, 0.34, 2.9],
  ];
  for (const [x, dz, w, h, seed] of layers) {
    const material = flame.clone();
    material.uniforms.uTime = uniforms.uTime;
    material.uniforms.uSeed.value = seed;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    plane.rotation.y = Math.PI / 2;
    plane.position.set(x, 0.14 + h / 2, -0.35 + dz);
    group.add(plane);
  }

  // glowing coals
  const rand = seeded(12);
  const coalMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.55, 0.08) });
  for (let i = 0; i < 26; i++) {
    const coal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.018 + rand() * 0.022, 0), coalMat);
    coal.position.set(-4.08 + rand() * 0.24, 0.035 + rand() * 0.04, -0.35 + (rand() - 0.5) * 0.66);
    coal.scale.y = 0.6;
    group.add(coal);
  }

  const n = 46;
  const seeds = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) seeds[i] = rand();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
  const embers = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime, uScale; varying float vA;
        void main(){
          vec3 s = position;
          float t = fract(uTime * (0.25 + s.x * 0.4) + s.y);
          vec3 p = vec3(-3.98 + sin(t * 9.0 + s.z * 20.0) * 0.05,
                        0.18 + t * 0.72,
                        -0.35 + (s.z - 0.5) * 0.55 * (1.0 - t * 0.5) + sin(t * 13.0 + s.x * 30.0) * 0.04);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(1.0, 0.012 * (1.0 - t) * projectionMatrix[1][1] * uScale / -mv.z);
          vA = (1.0 - t) * step(0.35, fract(s.y * 7.3 + uTime * 0.13));
        }`,
      fragmentShader: /* glsl */ `
        varying float vA;
        void main(){ float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)) * vA; gl_FragColor = vec4(vec3(3.5, 1.3, 0.25) * a, a); }`,
    }),
  );
  embers.frustumCulled = false;
  embers.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    uniforms.uScale.value = (target ? target.height : renderer.domElement.height) / 2;
  };
  group.add(embers);

  return {
    group,
    /** Returns the current brightness of the fire, about 1. */
    update(time: number) {
      uniforms.uTime.value = time;
      return (
        1 +
        Math.sin(time * 7.3) * 0.05 +
        Math.sin(time * 13.7 + 1.9) * 0.045 +
        Math.sin(time * 3.1 + 0.4) * 0.07 +
        Math.sin(time * 23.0) * 0.025
      );
    },
  };
}
