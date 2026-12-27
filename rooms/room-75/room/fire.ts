/** Living flames, rising embers, candle light and champagne bubbles. */
import * as THREE from "three";
import type { BuildContext } from "./context";
import { glow } from "./textures";
import { mulberry32 } from "./util/random";

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.1; a *= 0.5; }
    return v;
  }
`;

/** A sheet of fire. Several, crossed and offset, read as a volume. */
export function flame(width: number, height: number, seed: number) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uSeed: { value: seed }, uPower: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.x += sin(uTime * 3.1 + uSeed * 7.0 + uv.y * 4.0) * 0.035 * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform float uPower;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        vec2 p = vec2(vUv.x * 3.0 + uSeed * 13.0, vUv.y * 2.6 - uTime * 2.3);
        float n = fbm(p + fbm(p * 0.7 + 3.0));
        float width = (1.0 - vUv.y * 0.72) * 0.5;
        float body = 1.0 - smoothstep(width * 0.35, width, abs(vUv.x - 0.5) + (n - 0.5) * 0.42);
        float rise = 1.0 - smoothstep(0.2, 0.95, vUv.y + (0.55 - n) * 0.9);
        float heat = body * rise * smoothstep(0.0, 0.12, vUv.y);
        vec3 col = mix(vec3(0.75, 0.09, 0.0), vec3(1.0, 0.42, 0.03), smoothstep(0.15, 0.6, heat));
        col = mix(col, vec3(1.0, 0.85, 0.45), smoothstep(0.65, 1.0, heat));
        gl_FragColor = vec4(col * heat * 1.9 * uPower, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height, 1, 8).translate(0, height / 2, 0), material);
  mesh.renderOrder = 3;
  return mesh;
}

/** Small rising motes whose positions depend only on world time. */
function motes(opts: {
  count: number;
  color: THREE.ColorRepresentation;
  size: number;
  speed: [number, number];
  rise: number;
  spread: [number, number];
  sway: number;
  seed: number;
}) {
  const rand = mulberry32(opts.seed);
  const position = new Float32Array(opts.count * 3);
  const data = new Float32Array(opts.count * 3);
  for (let i = 0; i < opts.count; i++) {
    position[i * 3] = (rand() - 0.5) * opts.spread[0];
    position[i * 3 + 2] = (rand() - 0.5) * opts.spread[1];
    data[i * 3] = rand(); // phase
    data[i * 3 + 1] = opts.speed[0] + rand() * (opts.speed[1] - opts.speed[0]);
    data[i * 3 + 2] = rand(); // twinkle
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("aData", new THREE.BufferAttribute(data, 3));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, opts.rise / 2, 0), opts.rise + 1);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(opts.color) },
      uSize: { value: opts.size },
      uRise: { value: opts.rise },
      uSway: { value: opts.sway },
      uScale: { value: 600 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aData;
      uniform float uTime, uRise, uSway, uSize, uScale;
      varying float vAlpha;
      void main() {
        float life = fract(aData.x + uTime * aData.y / uRise);
        vec3 p = position;
        p.y += life * uRise;
        p.x += sin(uTime * 2.3 + aData.z * 40.0) * uSway * life;
        p.z += cos(uTime * 1.9 + aData.z * 23.0) * uSway * life;
        vAlpha = (1.0 - life) * smoothstep(0.0, 0.08, life) * (0.55 + 0.45 * sin(uTime * 11.0 + aData.z * 60.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(uColor * smoothstep(0.5, 0.08, d) * vAlpha, 1.0);
      }`,
  });
  return new THREE.Points(geometry, material);
}

export function buildHearthFire(ctx: BuildContext, at: [number, number, number]) {
  const group = new THREE.Group();
  group.position.set(...at);
  ctx.scene.add(group);

  // The fireplace faces east, so the sheets span Z.
  const sheets: THREE.Mesh[] = [];
  const layout: [number, number, number, number, number, number][] = [
    // z, x, width, height, seed, yaw offset
    [0, 0, 0.82, 0.78, 0.1, 0],
    [-0.22, 0.05, 0.5, 0.56, 0.37, 0.35],
    [0.24, 0.04, 0.52, 0.62, 0.61, -0.3],
    [0.04, 0.12, 0.6, 0.42, 0.83, 0.1],
    [-0.08, -0.06, 0.55, 0.68, 0.29, -0.55],
  ];
  for (const [z, x, w, h, seed, yaw] of layout) {
    const sheet = flame(w, h, seed);
    sheet.position.set(x, 0, z);
    sheet.rotation.y = Math.PI / 2 + yaw;
    group.add(sheet);
    sheets.push(sheet);
  }
  const embers = motes({
    count: 70,
    color: 0xff7a1e,
    size: 0.022,
    speed: [0.18, 0.55],
    rise: 0.85,
    spread: [0.25, 0.7],
    sway: 0.09,
    seed: 4,
  });
  group.add(embers);

  const coals = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow(),
      color: 0xff5a10,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  coals.position.set(0.05, 0.08, 0);
  coals.scale.set(1.1, 0.45, 1);
  group.add(coals);

  const light = new THREE.PointLight(0xff7a2a, 7.5, 9, 1.8);
  light.position.set(0.55, 0.45, 0);
  group.add(light);

  let stoked = 0;
  ctx.updaters.push(({ t, dt }) => {
    stoked = Math.max(0, stoked - dt * 0.5);
    for (const s of sheets) {
      const m = s.material as THREE.ShaderMaterial;
      m.uniforms.uTime.value = t;
      m.uniforms.uPower.value = 1 + stoked;
      s.scale.y = 1 + stoked * 0.35;
    }
    (embers.material as THREE.ShaderMaterial).uniforms.uTime.value = t + stoked * 1.5;
    const flicker = Math.sin(t * 11.3) * 0.5 + Math.sin(t * 27.1 + 1.7) * 0.3 + Math.sin(t * 4.7) * 0.6;
    light.intensity = 7.5 + flicker * 1.3 + stoked * 7;
    light.position.z = Math.sin(t * 7.9) * 0.05;
    coals.material.opacity = 0.55 + flicker * 0.06 + stoked * 0.3;
  });

  return {
    stoke() {
      stoked = 1;
    },
  };
}

/** Candle flames: a teardrop sprite and a soft halo each. */
export function buildCandles(ctx: BuildContext, wicks: [number, number, number][]) {
  const map = glow();
  const flames = wicks.map((at, i) => {
    const core = new THREE.Sprite(
      new THREE.SpriteMaterial({ map, color: 0xffd48a, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    core.position.set(at[0], at[1] + 0.03, at[2]);
    core.scale.set(0.05, 0.11, 1);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map,
        color: 0xff8b2c,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.position.copy(core.position);
    halo.scale.setScalar(0.34);
    ctx.scene.add(core, halo);
    return { core, halo, phase: i * 2.7 };
  });
  ctx.updaters.push(({ t }) => {
    for (const f of flames) {
      const k = 1 + Math.sin(t * 13 + f.phase) * 0.08 + Math.sin(t * 31 + f.phase * 3) * 0.06;
      f.core.scale.set(0.05 * (2 - k), 0.11 * k, 1);
      f.halo.material.opacity = 0.3 * k;
    }
  });
}

export function buildBubbles(ctx: BuildContext, at: [number, number, number][]) {
  const clouds = at.map((p, i) => {
    const c = motes({
      count: 26,
      color: 0xffe2a0,
      size: 0.006,
      speed: [0.03, 0.07],
      rise: 0.055,
      spread: [0.07, 0.07],
      sway: 0.004,
      seed: 40 + i,
    });
    c.position.set(...p);
    ctx.scene.add(c);
    return c;
  });
  ctx.updaters.push(({ t }) => {
    for (const c of clouds) (c.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
  });
}

export { motes };
