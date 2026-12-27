// Atmosphere around the flight: rings of song like ripples of a clock face, soft glows,
// splash rings for the far breach and the cloud bank the whale dives into.
import * as THREE from 'three';
import { NOISE_GLSL, rng, smooth } from './shared';

const billboard = /* glsl */ `
uniform float uSize;
varying vec2 vUv;
void main() {
  vUv = position.xy;
  vec4 mv = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}
`;

const glowFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uRays;
uniform float uTime;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float g = exp(-r * r * 6.0) + 0.3 * exp(-r * r * 2.0);
  float a = atan(vUv.y, vUv.x);
  float rays = pow(0.5 + 0.5 * sin(a * 12.0 + uTime * 0.6) * sin(a * 7.0 - uTime * 0.4), 3.0);
  g += uRays * rays * exp(-r * 3.5) * 0.7;
  g *= smoothstep(1.0, 0.6, r);
  gl_FragColor = vec4(uColor * g * uAlpha, 1.0);
}
`;

const ringFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
float band(float r, float at, float w) {
  float d = abs(r - at);
  float fw = fwidth(r);
  return 1.0 - smoothstep(w, w + fw * 1.5, d);
}
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = atan(vUv.x, vUv.y);
  float m = band(r, 0.96, 0.006) + 0.6 * band(r, 0.9, 0.0025) + 0.35 * band(r, 0.74, 0.002);
  float tick = 1.0 - smoothstep(0.03, 0.05, abs(fract(a / 6.28318 * 12.0 + 0.5) - 0.5) * r * 6.28318 / 12.0 * 3.0);
  m += tick * step(0.8, r) * step(r, 0.89);
  float soft = exp(-pow((r - 0.92) / 0.08, 2.0)) * 0.16;
  float v = (m + soft) * uAlpha;
  if (v < 0.004) discard;
  gl_FragColor = vec4(uColor * v, 1.0);
}
`;

export interface Glow {
  mesh: THREE.Mesh;
  set(position: THREE.Vector3, size: number, alpha: number): void;
}

export interface Effects {
  group: THREE.Group;
  glow(color: [number, number, number], rays?: number): Glow;
  /** Rings of song spreading from a point. */
  song(position: THREE.Vector3): void;
  /** A ring of light on the "surface" where the far whale breaches. */
  splash(position: THREE.Vector3): void;
  /** Cloud bank; amount 0 hides it. */
  clouds(amount: number): void;
  update(dt: number, time: number): void;
  readonly busy: boolean;
  reset(): void;
  dispose(): void;
}

export function createEffects(cloudCentre: THREE.Vector3): Effects {
  const group = new THREE.Group();
  const plane = new THREE.PlaneGeometry(2, 2);
  const materials: THREE.ShaderMaterial[] = [];
  const time = { value: 0 };
  const additive = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => {
    const m = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    materials.push(m);
    return m;
  };
  const mesh = (material: THREE.Material, order: number) => {
    const m = new THREE.Mesh(plane, material);
    m.frustumCulled = false;
    m.renderOrder = order;
    m.visible = false;
    group.add(m);
    return m;
  };

  interface Timed {
    mesh: THREE.Mesh;
    material: THREE.ShaderMaterial;
    age: number;
    life: number;
  }
  const rings: Timed[] = Array.from({ length: 6 }, () => {
    const material = additive(billboard, ringFragment, {
      uSize: { value: 1 },
      uColor: { value: new THREE.Color().setRGB(1.5, 1.0, 0.45) },
      uAlpha: { value: 0 },
    });
    return { mesh: mesh(material, 18), material, age: 0, life: 0 };
  });
  const flatVertex = /* glsl */ `
    uniform float uSize;
    varying vec2 vUv;
    void main() {
      vUv = position.xy;
      vec3 p = modelMatrix[3].xyz + vec3(position.x, 0.0, position.y) * uSize;
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }
  `;
  const splashes: Timed[] = Array.from({ length: 6 }, () => {
    const material = additive(flatVertex, ringFragment, {
      uSize: { value: 1 },
      uColor: { value: new THREE.Color().setRGB(1.2, 1.9, 3.4) },
      uAlpha: { value: 0 },
    });
    return { mesh: mesh(material, 17), material, age: 0, life: 0 };
  });

  // Cloud bank: soft moonlit puffs.
  const PUFFS = 26;
  const rand = rng(12);
  const offsets = new Float32Array(PUFFS * 4);
  for (let i = 0; i < PUFFS; i++) {
    offsets.set(
      [(rand() - 0.5) * 90, (rand() - 0.62) * 22 + (i % 3) * 3, (rand() - 0.5) * 46, 13 + rand() * 17],
      i * 4,
    );
  }
  const cloudGeo = new THREE.InstancedBufferGeometry();
  cloudGeo.index = plane.index;
  cloudGeo.setAttribute('position', plane.attributes.position);
  cloudGeo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(offsets, 4));
  cloudGeo.instanceCount = PUFFS;
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uAmount: { value: 0 }, uCentre: { value: cloudCentre } },
    vertexShader: /* glsl */ `
      attribute vec4 aPuff;
      uniform vec3 uCentre;
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = position.xy;
        vSeed = aPuff.w;
        vec3 c = uCentre + aPuff.xyz + vec3(sin(uTime * 0.11 + aPuff.w) * 2.0, 0.0, 0.0);
        vec4 mv = viewMatrix * vec4(c, 1.0);
        mv.xy += position.xy * vec2(aPuff.w * 1.35, aPuff.w * 0.8);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAmount;
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      ${NOISE_GLSL}
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        vec3 q = vec3(vUv * 2.3 + vSeed, uTime * 0.07 + vSeed);
        float n = wFbm(q) * 0.72 + wNoise(q * 4.1) * 0.28;
        float a = smoothstep(1.0, 0.15, r + (0.55 - n) * 1.3) * uAmount;
        if (a < 0.004) discard;
        float lit = clamp(vUv.y * 0.6 + 0.45 + (n - 0.5) * 1.6, 0.0, 1.0);
        vec3 col = mix(vec3(0.016, 0.02, 0.045), vec3(0.11, 0.15, 0.28), lit * lit);
        col += vec3(0.03, 0.022, 0.025) * (1.0 - lit);
        gl_FragColor = vec4(col, a * 0.72);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  materials.push(cloudMat);
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.frustumCulled = false;
  cloudMesh.renderOrder = 16;
  cloudMesh.visible = false;
  group.add(cloudMesh);

  const glows: Glow[] = [];
  const launch = (pool: Timed[], position: THREE.Vector3, life: number, delay: number) => {
    const free = pool.find((r) => r.life === 0) ?? pool[0];
    free.mesh.position.copy(position);
    free.age = -delay;
    free.life = life;
  };
  const step = (pool: Timed[], dt: number, from: number, to: number, peak: number) => {
    let any = false;
    for (const r of pool) {
      if (r.life === 0) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.life = 0;
        r.mesh.visible = false;
        continue;
      }
      any = true;
      r.mesh.visible = r.age > 0;
      const k = Math.max(0, r.age / r.life);
      r.material.uniforms.uSize.value = from + (to - from) * (1 - (1 - k) * (1 - k));
      r.material.uniforms.uAlpha.value = peak * smooth(0, 0.12, k) * (1 - k) * (1 - k);
    }
    return any;
  };

  let busy = false;
  return {
    group,
    glow(color, rays = 0) {
      const material = additive(billboard, glowFragment, {
        uSize: { value: 1 },
        uColor: { value: new THREE.Color().setRGB(...color) },
        uAlpha: { value: 0 },
        uRays: { value: rays },
        uTime: time,
      });
      const m = mesh(material, 19);
      const glow: Glow = {
        mesh: m,
        set(position, size, alpha) {
          m.position.copy(position);
          material.uniforms.uSize.value = size;
          material.uniforms.uAlpha.value = alpha;
          m.visible = alpha > 0.003;
        },
      };
      glows.push(glow);
      return glow;
    },
    song(position) {
      for (let i = 0; i < 3; i++) launch(rings, position, 2.4, i * 0.34);
    },
    splash(position) {
      for (let i = 0; i < 3; i++) launch(splashes, position, 2.6, i * 0.25);
    },
    clouds(amount) {
      cloudMat.uniforms.uAmount.value = amount;
      cloudMesh.visible = amount > 0.004;
    },
    update(dt, t) {
      time.value = t;
      const a = step(rings, dt, 1.5, 12.5, 0.3);
      const b = step(splashes, dt, 4, 60, 1.0);
      busy = a || b;
    },
    get busy() {
      return busy;
    },
    reset() {
      for (const r of [...rings, ...splashes]) {
        r.life = 0;
        r.mesh.visible = false;
      }
      for (const g of glows) g.mesh.visible = false;
      cloudMesh.visible = false;
      busy = false;
    },
    dispose() {
      plane.dispose();
      cloudGeo.dispose();
      materials.forEach((m) => m.dispose());
    },
  };
}
