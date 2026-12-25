// The living parts of the room: fairy lights, candle flames, the fire, snow,
// the glass of the globe, the window pane and what only shows in the dark.
// All of them work at any scale, because the room also exists tiny (inside the
// snow globe) and huge (around it).

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng } from "../scene/geo.ts";
import { DOOR, GLOBE, HALF_D, HALF_W, HEIGHT, MINI_SCALE, ROOM_CENTER, WINDOW } from "../layout.ts";
import { characterMaterial } from "./character-material.ts";
import { lightLevels } from "./lighting.ts";

/** Shared animation clock. */
export const clock = { value: 0 };

const OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

// --- fairy lights ---------------------------------------------------------------

const BULB_COLOURS = [
  new THREE.Color(1.0, 0.6, 0.25),
  new THREE.Color(1.0, 0.07, 0.04),
  new THREE.Color(0.08, 1.0, 0.22),
  new THREE.Color(0.08, 0.28, 1.0),
  new THREE.Color(1.0, 0.36, 0.02),
];

/** 0 steady twinkle, 1 chasing, 2 slow breathing. */
export const bulbMode = { value: 0 };

const bulbMaterial = new THREE.ShaderMaterial({
  uniforms: { uTime: clock, uMode: bulbMode },
  vertexShader: /* glsl */ `
    attribute vec3 tint;
    attribute float phase;
    uniform float uTime;
    uniform float uMode;
    varying vec3 vColor;
    void main() {
      float glow = 0.82 + 0.18 * sin(uTime * (1.3 + fract(phase * 7.1) * 2.0) + phase * 40.0);
      if (uMode > 0.5) glow = 0.18 + 1.2 * pow(0.5 + 0.5 * sin(uTime * 4.0 - phase * 90.0), 3.0);
      if (uMode > 1.5) glow = 0.25 + 0.95 * pow(0.5 + 0.5 * sin(uTime * 1.1 + floor(fract(phase * 3.7) * 2.0) * 3.14159), 2.0);
      vColor = tint * glow * 5.5;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vColor;
    void main() {
      gl_FragColor = vec4(vColor, 1.0);
      ${OUT}
    }
  `,
});

export function createBulbs(bulbs: { p: [number, number, number]; c: number }[]): THREE.InstancedMesh {
  const geometry = new THREE.IcosahedronGeometry(0.0085, 1);
  geometry.scale(1, 1.45, 1);
  const tint = new Float32Array(bulbs.length * 3);
  const phase = new Float32Array(bulbs.length);
  const mesh = new THREE.InstancedMesh(geometry, bulbMaterial, bulbs.length);
  const m = new THREE.Matrix4();
  bulbs.forEach((b, i) => {
    BULB_COLOURS[b.c % BULB_COLOURS.length].toArray(tint, i * 3);
    phase[i] = (i * 0.618034) % 1;
    mesh.setMatrixAt(i, m.makeTranslation(b.p[0], b.p[1], b.p[2]));
  });
  geometry.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 3));
  geometry.setAttribute("phase", new THREE.InstancedBufferAttribute(phase, 1));
  return mesh;
}

// --- candle flames ----------------------------------------------------------------

const flameMaterial = (electric: boolean) =>
  new THREE.ShaderMaterial({
    uniforms: { uTime: clock, uLevels: lightLevels, uElectric: { value: electric ? 1 : 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float phase;
      uniform float uTime;
      uniform vec3 uLevels;
      uniform float uElectric;
      varying float vH;
      varying float vFacing;
      void main() {
        vec3 p = position;
        vH = clamp(p.y / 2.6 + 0.4, 0.0, 1.0);
        float flick = sin(uTime * 11.0 + phase * 33.0) * 0.5 + sin(uTime * 17.3 + phase * 71.0) * 0.5;
        p.y *= 1.0 + flick * 0.09 * step(0.0, p.y);
        p.x += sin(uTime * 5.0 + phase * 20.0) * 0.18 * max(p.y, 0.0);
        if (uElectric > 0.5) p *= smoothstep(0.02, 0.5, uLevels.y);
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vH;
      varying float vFacing;
      void main() {
        vec3 c = mix(vec3(0.15, 0.3, 1.0), vec3(1.0, 0.72, 0.22), smoothstep(0.05, 0.3, vH));
        c = mix(c, vec3(1.0, 0.36, 0.05), smoothstep(0.62, 1.0, vH));
        // antialiasing can push vFacing below zero at the tips; pow() would give NaN
        float a = pow(clamp(vFacing, 0.0, 1.0), 1.4) * (1.0 - smoothstep(0.78, 1.0, vH) * 0.7);
        gl_FragColor = vec4(c * 2.7, a);
        ${OUT}
      }
    `,
  });

export function createFlames(
  flames: { p: [number, number, number]; size: number }[],
  electric: boolean,
  origin = new THREE.Vector3(),
): THREE.InstancedMesh {
  // a teardrop, one unit wide
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const r = Math.sin(Math.PI * Math.pow(t, 0.65)) * 0.5 * (1 - t * 0.35);
    profile.push(new THREE.Vector2(Math.max(0.001, r), t * 2.2 - 0.75));
  }
  const geometry = new THREE.LatheGeometry(profile, 10);
  const phase = new Float32Array(flames.length);
  const mesh = new THREE.InstancedMesh(geometry, flameMaterial(electric), flames.length);
  const m = new THREE.Matrix4();
  flames.forEach((f, i) => {
    phase[i] = (i * 0.618034) % 1;
    m.makeScale(f.size * 0.55, f.size * 0.55, f.size * 0.55).setPosition(f.p[0] - origin.x, f.p[1] - origin.y, f.p[2] - origin.z);
    mesh.setMatrixAt(i, m);
  });
  geometry.setAttribute("phase", new THREE.InstancedBufferAttribute(phase, 1));
  mesh.renderOrder = 3;
  return mesh;
}

// --- the fire ---------------------------------------------------------------------

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.3 + noise(p * 4.3 + 2.1) * 0.15; }
`;

/** Extra flare after a log is added, decays in the engine. */
export const fireBoost = { value: 0 };

export function createFire(x: number, y: number, z: number): THREE.Group {
  const group = new THREE.Group();
  const layer = (dx: number, width: number, height: number, seed: number, strength: number) => {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: clock,
        uLevels: lightLevels,
        uBoost: fireBoost,
        uSeed: { value: seed },
        uStrength: { value: strength },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uBoost;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.y *= 1.0 + uBoost * 0.45;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uSeed;
        uniform float uStrength;
        uniform float uBoost;
        uniform vec3 uLevels;
        varying vec2 vUv;
        ${NOISE}
        void main() {
          vec2 uv = vUv;
          float t = uTime * 1.6;
          float n = fbm(vec2(uv.x * 5.0 + uSeed, uv.y * 3.2 - t * 1.5));
          float n2 = fbm(vec2(uv.x * 9.0 - uSeed, uv.y * 6.0 - t * 2.7));
          float x = (uv.x - 0.5) * 2.0 + (n - 0.5) * 0.55 * uv.y;
          float shape = 1.0 - smoothstep(0.25, 1.0, abs(x));
          float tongues = shape * (1.25 - uv.y * (1.55 - n * 1.15)) + (n2 - 0.5) * 0.7;
          float a = smoothstep(0.38, 0.95, tongues) * smoothstep(0.0, 0.08, uv.y);
          vec3 c = mix(vec3(0.95, 0.09, 0.005), vec3(1.0, 0.42, 0.03), smoothstep(0.45, 0.9, tongues));
          c = mix(c, vec3(1.0, 0.82, 0.4), smoothstep(0.95, 1.35, tongues));
          gl_FragColor = vec4(c * (2.1 + uBoost * 1.5) * uStrength * (0.75 + 0.25 * uLevels.z), a);
          ${OUT}
        }
      `,
    });
    const geometry = new THREE.PlaneGeometry(width, height);
    geometry.translate(0, height / 2, 0);
    geometry.rotateY(Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x + dx, y, z);
    mesh.renderOrder = 2;
    group.add(mesh);
  };
  layer(-0.07, 0.62, 0.62, 1.7, 0.85);
  layer(0.03, 0.54, 0.5, 4.2, 0.9);
  layer(0.11, 0.42, 0.34, 8.9, 0.75);
  group.add(createSparks(x, y, z));
  return group;
}

function quadInstances(count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const seeds = new Float32Array(count * 4);
  const rand = rng(count);
  for (let i = 0; i < count * 4; i++) seeds[i] = rand.next();
  g.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  return g;
}

/** Flakes and sparks grow with the copy of the room they are in, but only so far. */
const LEVEL_CAP = 6;

/** Billboards a corner of an instanced quad around a point in model space. */
const billboard = (cap: string) => /* glsl */ `
  float levelScale = length(modelMatrix[0].xyz);
  vec4 mv = modelViewMatrix * vec4(centre, 1.0);
  mv.xy += position.xy * size * min(levelScale, ${cap});
  gl_Position = projectionMatrix * mv;
  vCorner = position.xy;
`;
const BILLBOARD = billboard(`${LEVEL_CAP}.0`);

const DOT = /* glsl */ `
  float d = length(vCorner);
  float a = 1.0 - smoothstep(0.4, 1.0, d);
`;

function createSparks(x: number, y: number, z: number): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: clock, uBoost: fireBoost, uOrigin: { value: new THREE.Vector3(x, y, z) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float uTime;
      uniform float uBoost;
      uniform vec3 uOrigin;
      varying vec2 vCorner;
      varying float vLife;
      void main() {
        float life = fract(uTime * (0.25 + seed.x * 0.45) + seed.y);
        vec3 centre = uOrigin + vec3(
          (seed.z - 0.5) * 0.14 + life * 0.05,
          life * (0.45 + seed.w * 0.35) * (1.0 + uBoost),
          (seed.w - 0.5) * 0.45 + sin(life * 9.0 + seed.x * 30.0) * 0.04
        );
        float size = 0.0055 * (1.0 - life) * step(seed.x, 0.45 + uBoost);
        vLife = life;
        ${BILLBOARD}
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      varying float vLife;
      void main() {
        ${DOT}
        gl_FragColor = vec4(vec3(1.0, 0.5, 0.1) * 6.0, a * (1.0 - vLife));
        ${OUT}
      }
    `,
  });
  const mesh = new THREE.Mesh(quadInstances(90), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

// --- snow -------------------------------------------------------------------------

export type Snow = {
  mesh: THREE.Mesh;
  amount: { value: number };
  swirl: { value: number };
  /** How far a shake has turned the flakes, in radians. */
  turn: { value: number };
  /** Largest model scale the flakes still grow with. */
  cap: { value: number };
};

const snowFragment = /* glsl */ `
  uniform float uAmount;
  uniform vec3 uLevels;
  varying vec2 vCorner;
  varying float vFade;
  void main() {
    ${DOT}
    vec3 light = vec3(0.55, 0.62, 0.85) + vec3(0.35, 0.24, 0.12) * uLevels.y;
    gl_FragColor = vec4(light * 1.25, a * vFade * clamp(uAmount, 0.0, 1.0));
    ${OUT}
  }
`;

function snowMesh(vertexShader: string, count: number, extra: Record<string, THREE.IUniform>): Snow {
  const amount = { value: 0 };
  const swirl = { value: 0 };
  const turn = { value: 0 };
  const cap = { value: LEVEL_CAP };
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: clock, uAmount: amount, uSwirl: swirl, uTurn: turn, uCap: cap, uLevels: lightLevels, ...extra },
    transparent: true,
    depthWrite: false,
    vertexShader,
    fragmentShader: snowFragment,
  });
  const mesh = new THREE.Mesh(quadInstances(count), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return { mesh, amount, swirl, turn, cap };
}

/** The blizzard that fills the room when it is shaken. */
export function createRoomSnow(): Snow {
  return snowMesh(
    /* glsl */ `
      attribute vec4 seed;
      uniform float uTime;
      uniform float uSwirl;
      varying vec2 vCorner;
      varying float vFade;
      void main() {
        float fall = fract(seed.y - uTime * (0.05 + seed.w * 0.07));
        vec3 centre = vec3((seed.x - 0.5) * 7.0, fall * 3.1, (seed.z - 0.5) * 6.0);
        float a = uTime * (1.4 + seed.w) + seed.x * 20.0;
        centre.x += sin(a) * 0.12;
        centre.z += cos(a * 0.8) * 0.12;
        // the shake sweeps everything round the middle of the room
        float turn = uSwirl * (1.6 + seed.w) / (0.7 + length(centre.xz) * 0.4);
        float c = cos(turn), s = sin(turn);
        centre.xz = mat2(c, -s, s, c) * centre.xz;
        centre.y += sin(turn * 2.0 + seed.z * 6.0) * 0.25 * clamp(uSwirl, 0.0, 1.0);
        float size = 0.006 + seed.w * 0.01;
        float near = -(modelViewMatrix * vec4(centre, 1.0)).z / length(modelMatrix[0].xyz);
        vFade = smoothstep(0.0, 0.08, fall) * (1.0 - smoothstep(0.92, 1.0, fall)) * smoothstep(0.35, 1.5, near);
        ${BILLBOARD}
      }
    `,
    2600,
    {},
  );
}

/** The snow that never stops inside the globe (centred on the globe). */
export function createGlobeSnow(): Snow {
  const snow = snowMesh(
    /* glsl */ `
      attribute vec4 seed;
      uniform float uTime;
      uniform float uSwirl;
      uniform float uTurn;
      uniform float uCap;
      uniform float uRadius;
      varying vec2 vCorner;
      varying float vFade;
      void main() {
        float fall = fract(seed.y - uTime * (0.028 + seed.w * 0.03));
        float y = (fall * 2.0 - 1.0) * uRadius;
        float room = sqrt(max(uRadius * uRadius - y * y, 0.0));
        float angle = seed.x * 6.2831 + uTime * 0.12 + uTurn + sin(uTime + seed.w * 9.0) * 0.25;
        float r = sqrt(seed.z) * room * 0.96;
        vec3 centre = vec3(cos(angle) * r, y, sin(angle) * r);
        float size = 0.0011 + seed.w * 0.0016;
        vFade = smoothstep(0.02, 0.12, fall) * (1.0 - smoothstep(0.9, 1.0, fall)) * (0.55 + clamp(uSwirl, 0.0, 1.0) * 0.45);
        // only the lucky ones show until the globe is shaken
        vFade *= step(seed.w, 0.3 + clamp(uSwirl, 0.0, 1.0));
        ${billboard("uCap")}
      }
    `,
    900,
    { uRadius: { value: GLOBE.radius * 0.95 } },
  );
  snow.amount.value = 1;
  snow.mesh.position.set(GLOBE.x, GLOBE.y, GLOBE.z);
  return snow;
}

// --- the glass ----------------------------------------------------------------------

export function createGlass(envMap: { value: THREE.CubeTexture | null }): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { envMap, uTime: clock, uLevels: lightLevels, uFlash: { value: 0 } },
    transparent: true,
    depthWrite: false,
    // seen from inside while the camera leaves the globe
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vView;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vView = cameraPosition - world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform samplerCube envMap;
      uniform vec3 uLevels;
      uniform float uFlash;
      uniform float uTime;
      varying vec3 vNormalW;
      varying vec3 vView;
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 v = normalize(vView);
        float inside = gl_FrontFacing ? 0.0 : 1.0;
        if (!gl_FrontFacing) n = -n;
        float facing = clamp(dot(n, v), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - facing, 3.0);
        vec3 r = reflect(-v, n);
        vec3 color = textureCube(envMap, r).rgb * fresnel * 0.9;
        // two soft highlights: the window and the lamps
        color += vec3(0.5, 0.65, 1.0) * pow(max(dot(r, normalize(vec3(0.15, 0.45, -0.9))), 0.0), 60.0) * 0.7;
        color += vec3(1.0, 0.75, 0.45) * pow(max(dot(r, normalize(vec3(-0.45, 0.8, 0.4))), 0.0), 40.0) * 0.34 * (0.2 + 0.8 * uLevels.y);
        color += vec3(0.55, 0.7, 1.0) * pow(1.0 - facing, 4.0) * 0.22;
        color += vec3(1.0, 0.8, 0.5) * uFlash * (0.25 + 1.5 * pow(1.0 - facing, 2.0));
        float alpha = clamp(fresnel * 0.45, 0.0, 0.8);
        // normal blending: divide the added light by the coverage
        float cover = clamp(alpha + max(color.r, max(color.g, color.b)) * 0.55, 0.02, 1.0);
        gl_FragColor = vec4(color / max(cover, 0.25), cover * (1.0 - 0.6 * inside));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(GLOBE.radius, 72, 48), material);
  mesh.position.set(GLOBE.x, GLOBE.y, GLOBE.z);
  mesh.renderOrder = 6;
  return mesh;
}

/** The snowy hill inside the globe that the little room stands on. */
export function createGlobeGround(): THREE.Group {
  const group = new THREE.Group();
  const floor = -ROOM_CENTER.y * MINI_SCALE - 0.0012; // just under the little floor
  const shell = GLOBE.radius * 0.975;
  const edge = Math.sqrt(shell ** 2 - floor ** 2);
  const rand = rng(5);
  const pieces: THREE.BufferGeometry[] = [];
  const paint = (geometry: THREE.BufferGeometry, colour: (x: number, y: number, z: number) => [number, number, number]) => {
    const position = geometry.getAttribute("position");
    const colours = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) colours.set(colour(position.getX(i), position.getY(i), position.getZ(i)), i * 3);
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    geometry.deleteAttribute("uv");
    pieces.push(geometry.index ? geometry.toNonIndexed() : geometry);
  };
  const flat = (r: number, g: number, b: number) => () => [r, g, b] as [number, number, number];
  const snow = flat(0.74, 0.8, 0.92);

  // the bowl of the hill
  const rim = Math.asin(floor / shell);
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = -Math.PI / 2 + ((rim + Math.PI / 2) * i) / 12;
    profile.push(new THREE.Vector2(Math.cos(a) * shell + 0.0001, Math.sin(a) * shell));
  }
  paint(new THREE.LatheGeometry(profile, 72), snow);

  // its top: flat under the house, drifting outside it
  const halfX = HALF_W * MINI_SCALE;
  const halfZ = HALF_D * MINI_SCALE;
  const drift = (x: number, z: number) => {
    const out = Math.max(Math.abs(x) - halfX, Math.abs(z) - halfZ, 0);
    const lumps = 0.55 + 0.45 * Math.sin(x * 95 + z * 40) * Math.sin(z * 82 - x * 33);
    const near = THREE.MathUtils.smoothstep(out, 0.002, 0.022);
    const far = 1 - THREE.MathUtils.smoothstep(Math.hypot(x, z), edge - 0.028, edge);
    return near * far * lumps * 0.012;
  };
  const top = new THREE.RingGeometry(0.0001, edge, 96, 40);
  top.rotateX(-Math.PI / 2);
  const spot = top.getAttribute("position");
  for (let i = 0; i < spot.count; i++) spot.setY(i, floor + drift(spot.getX(i), spot.getZ(i)));
  top.computeVertexNormals();
  paint(top, (x, y) => {
    const h = THREE.MathUtils.clamp((y - floor) / 0.01, 0, 1);
    return [0.6 + h * 0.26, 0.68 + h * 0.22, 0.86 + h * 0.12];
  });

  const place = (geometry: THREE.BufferGeometry, x: number, y: number, z: number) => geometry.translate(x, floor + y, z);
  // firs: three tiers, each with snow lying on it
  for (const [x, z, size] of [
    [-0.196, -0.035, 0.016], [-0.19, 0.04, 0.012], [-0.178, 0.08, 0.009],
    [0.197, -0.02, 0.014], [0.188, 0.055, 0.017], [0.178, -0.085, 0.011],
    [-0.07, -0.19, 0.014], [0.03, -0.198, 0.011], [0.09, -0.184, 0.015],
    [-0.168, 0.125, 0.012], [0.163, 0.128, 0.01], [0.04, 0.19, 0.0075],
  ]) {
    const s = size * rand.range(0.9, 1.15);
    const base = drift(x, z) - 0.001;
    paint(place(new THREE.CylinderGeometry(s * 0.14, s * 0.18, s * 0.6, 6), x, base + s * 0.3, z), flat(0.11, 0.06, 0.03));
    for (const [y, r, h] of [[0.45, 1, 1.25], [1.05, 0.76, 1.1], [1.65, 0.52, 0.95]]) {
      paint(place(new THREE.ConeGeometry(s * r, s * h, 11), x, base + s * (y + h / 2), z), flat(0.03, 0.14, 0.09));
      paint(place(new THREE.ConeGeometry(s * r * 0.56, s * h * 0.54, 11), x, base + s * (y + h * 0.75), z), snow);
    }
  }
  // a snowman, built by a very small guest
  const [sx, sz] = [0.112, 0.172];
  const sy = drift(sx, sz) - 0.002;
  for (const [y, r] of [[0.009, 0.0105], [0.0238, 0.0078], [0.0346, 0.0056]]) {
    paint(place(new THREE.SphereGeometry(r, 14, 10), sx, sy + y, sz), flat(0.93, 0.95, 1));
  }
  paint(place(new THREE.TorusGeometry(0.0054, 0.0015, 6, 16).rotateX(Math.PI / 2), sx, sy + 0.03, sz), flat(0.6, 0.03, 0.04));
  paint(place(new THREE.ConeGeometry(0.0013, 0.006, 8).rotateX(Math.PI / 2), sx, sy + 0.0348, sz + 0.0078), flat(0.95, 0.35, 0.02));
  for (const dx of [-0.0021, 0.0021]) {
    paint(place(new THREE.SphereGeometry(0.0009, 6, 5), sx + dx, sy + 0.0368, sz + 0.0051), flat(0.01, 0.01, 0.01));
  }
  paint(place(new THREE.CylinderGeometry(0.0054, 0.0054, 0.001, 14), sx, sy + 0.0395, sz), flat(0.015, 0.012, 0.018));
  paint(place(new THREE.CylinderGeometry(0.0035, 0.0037, 0.0062, 14), sx, sy + 0.043, sz), flat(0.015, 0.012, 0.018));
  // boot prints going up to the door
  const door = DOOR.x * MINI_SCALE;
  for (let i = 0; i < 6; i++) {
    const z = halfZ + 0.006 + i * 0.011;
    const x = door + (i % 2 ? 0.0042 : -0.0042) - i * 0.0016;
    paint(place(new THREE.SphereGeometry(1, 8, 6).scale(0.0026, 0.0006, 0.0044), x, drift(x, z), z), flat(0.2, 0.27, 0.45));
  }
  // and a lamp post to come home by
  const [lx, lz] = [-0.128, 0.166];
  const ly = drift(lx, lz) - 0.001;
  paint(place(new THREE.CylinderGeometry(0.0012, 0.0019, 0.046, 8), lx, ly + 0.023, lz), flat(0.02, 0.022, 0.03));
  paint(place(new THREE.ConeGeometry(0.0068, 0.0055, 8), lx, ly + 0.0567, lz), flat(0.02, 0.022, 0.03));
  paint(place(new THREE.ConeGeometry(0.004, 0.0022, 8), lx, ly + 0.0602, lz), snow);

  const merged = mergeGeometries(pieces);
  pieces.forEach((p) => p.dispose());
  group.add(new THREE.Mesh(merged, characterMaterial({ color: 0xffffff, emissive: 0.045, rim: 0.3, vertexColors: true })));
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3, 1.3) }));
  flame.position.set(lx, floor + ly + 0.0503, lz);
  group.add(flame);
  group.position.set(GLOBE.x, GLOBE.y, GLOBE.z);
  return group;
}

/**
 * Log walls around the back and sides of the room, facing outwards, so they are
 * only ever drawn for someone outside: the little house in the snow globe.
 * The door side stays open, like a doll's house.
 */
export function createCabinShell(): THREE.Group {
  const group = new THREE.Group();
  const pieces: THREE.BufferGeometry[] = [];
  const colour = (geometry: THREE.BufferGeometry, rgb: (i: number) => [number, number, number]) => {
    const count = geometry.getAttribute("position").count;
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colours.set(rgb(i), i * 3);
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    geometry.deleteAttribute("uv");
    pieces.push(geometry.index ? geometry.toNonIndexed() : geometry);
  };
  // just inside the glass of the globe
  const side = HALF_W + 0.03;
  const back = HALF_D + 0.36; // beyond the window reveal
  const logs = 11;
  const tall = HEIGHT / logs;
  const wall = (width: number, place: (g: THREE.BufferGeometry) => THREE.BufferGeometry) => {
    for (let i = 0; i < logs; i++) {
      // one log: shaded dark at the seams, lit along its belly
      const log = new THREE.PlaneGeometry(width, tall, 1, 4);
      const y = log.getAttribute("position");
      const shade = Array.from({ length: y.count }, (_, v) => 0.35 + 0.65 * Math.cos((y.getY(v) / tall) * 2.6) ** 2);
      log.translate(0, tall * (i + 0.5), 0);
      const tint = i % 2 ? 1 : 0.82;
      colour(place(log), (v) => [0.2 * shade[v] * tint, 0.105 * shade[v] * tint, 0.05 * shade[v] * tint]);
    }
  };
  wall(back + HALF_D, (g) => g.rotateY(Math.PI / 2).translate(side, 0, (HALF_D - back) / 2));
  wall(back + HALF_D, (g) => g.rotateY(-Math.PI / 2).translate(-side, 0, (HALF_D - back) / 2));
  wall(side * 2, (g) => g.rotateY(Math.PI).translate(0, 0, -back));
  // snow lying along the tops
  const ledge = (w: number, d: number, x: number, z: number) =>
    colour(new THREE.BoxGeometry(w, 0.09, d).translate(x, HEIGHT + 0.045, z), () => [0.46, 0.53, 0.68]);
  for (const x of [-side, side]) ledge(0.14, HALF_D + back - 0.24, x, (HALF_D - back + 0.24) / 2);
  ledge(side * 2 - 0.24, 0.14, 0, -back);
  // window frames on the back wall
  const bar = (w: number, h: number, x: number, y: number) =>
    colour(new THREE.PlaneGeometry(w, h).rotateY(Math.PI).translate(x, y, -back - 0.012), () => [0.05, 0.025, 0.012]);
  for (const x of [-1.3, 0, 1.3]) bar(0.12, 1.82, x, WINDOW.y);
  for (const y of [-0.89, 0.25, 0.89]) bar(2.72, 0.1, 0, WINDOW.y + y);

  const merged = mergeGeometries(pieces);
  pieces.forEach((g) => g.dispose());
  group.add(new THREE.Mesh(merged, characterMaterial({ color: 0xffffff, emissive: 0.1, rim: 0.15, vertexColors: true })));
  // and somebody has left the light on
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 1.78).rotateY(Math.PI),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 0.56, 0.13) }),
  );
  glow.position.set(0, WINDOW.y, -back - 0.006);
  group.add(glow);
  return group;
}

// --- the window pane ------------------------------------------------------------------

let frost: THREE.CanvasTexture | undefined;

/** Ice ferns creeping up from the sill and into the corners of the panes. */
function frostTexture(): THREE.CanvasTexture {
  if (frost) return frost;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 680;
  const g = c.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, c.width, c.height);
  const rand = rng(2512);
  g.lineCap = "round";
  const fern = (x: number, y: number, angle: number, length: number, width: number, depth: number) => {
    const bend = rand.range(-0.5, 0.5);
    let px = x;
    let py = y;
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const a = angle + (bend * i) / steps;
      const nx = px + (Math.cos(a) * length) / steps;
      const ny = py + (Math.sin(a) * length) / steps;
      g.strokeStyle = `rgba(255,255,255,${0.2 + 0.12 * depth})`;
      g.lineWidth = width * (1 - (i / steps) * 0.75);
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(nx, ny);
      g.stroke();
      if (depth > 0 && i > 0) {
        for (const side of [-1, 1]) {
          fern(nx, ny, a + side * rand.range(0.75, 1.15), length * rand.range(0.2, 0.42) * (1 - i / (steps + 2)), width * 0.55, depth - 1);
        }
      }
      px = nx;
      py = ny;
    }
  };
  // corners of the two casements: left edge, middle bar and right edge
  for (const [cx, inward] of [[14, 1], [498, -1], [526, 1], [1010, -1]] as const) {
    const haze = g.createRadialGradient(cx, 668, 0, cx, 668, 170);
    haze.addColorStop(0, "rgba(255,255,255,0.75)");
    haze.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = haze;
    g.fillRect(cx - 170, 498, 340, 182);
    for (let i = 0; i < 7; i++) {
      const up = -Math.PI / 2 + inward * (0.1 + (i / 6) * 1.35);
      fern(cx + inward * rand.range(0, 30), 668 - rand.range(0, 14), up, rand.range(60, 190), 3.4, 2);
    }
  }
  // a low crust along the sill
  for (let i = 0; i < 70; i++) {
    fern(rand.range(0, 1024), 680, -Math.PI / 2 + rand.range(-0.9, 0.9), rand.range(14, 48), 2.2, 1);
  }
  for (let i = 0; i < 2600; i++) {
    const y = 680 - Math.pow(rand.next(), 2.6) * 130;
    g.fillStyle = `rgba(255,255,255,${rand.range(0.15, 0.6)})`;
    g.fillRect(rand.next() * 1024, y, 1.5, 1.5);
  }
  frost = new THREE.CanvasTexture(c);
  frost.anisotropy = 4;
  return frost;
}

export function createWindowPane(envMap: { value: THREE.CubeTexture | null }) {
  const uniforms = {
    uFrost: { value: frostTexture() },
    tView: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    tStill: { value: null as THREE.Texture | null },
    // 1: the live view through this window; 0: the still picture of it
    uLive: { value: 1 },
    envMap,
    uTime: clock,
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vView;
      varying vec3 vNormalW;
      void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vView = cameraPosition - world.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tView;
      uniform sampler2D tStill;
      uniform vec2 uResolution;
      uniform float uLive;
      uniform sampler2D uFrost;
      uniform samplerCube envMap;
      varying vec2 vUv;
      varying vec3 vView;
      varying vec3 vNormalW;
      void main() {
        vec3 color = mix(texture2D(tStill, vUv).rgb, texture2D(tView, gl_FragCoord.xy / uResolution).rgb, uLive);
        vec3 v = normalize(vView);
        vec3 n = normalize(vNormalW);
        // a faint reflection of the warm room in the dark glass
        color += textureCube(envMap, reflect(-v, n)).rgb * (0.15 * pow(1.0 - abs(dot(n, v)), 5.0));
        // frost creeping in from the corners of the panes
        float ice = texture2D(uFrost, vUv).r;
        color = mix(color, vec3(0.45, 0.55, 0.8), ice * 0.62);
        gl_FragColor = vec4(color, 1.0);
        ${OUT}
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WINDOW.width, WINDOW.height), material);
  mesh.position.set(WINDOW.x, WINDOW.y, WINDOW.outerZ);
  return { mesh, uniforms };
}

// --- what the dark remembers ------------------------------------------------------------

function bootTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.shadowColor = "#fff";
  g.shadowBlur = 9;
  // the sole: broad at the toe, pinched at the waist
  g.beginPath();
  g.moveTo(64, 14);
  g.bezierCurveTo(108, 14, 116, 62, 104, 104);
  g.bezierCurveTo(96, 130, 92, 146, 94, 162);
  g.quadraticCurveTo(64, 170, 34, 162);
  g.bezierCurveTo(36, 146, 30, 130, 22, 104);
  g.bezierCurveTo(12, 62, 22, 14, 64, 14);
  g.fill();
  // the heel
  g.beginPath();
  g.roundRect(34, 184, 60, 58, [8, 8, 28, 28]);
  g.fill();
  // tread
  g.globalCompositeOperation = "destination-out";
  g.shadowBlur = 0;
  g.lineWidth = 7;
  for (let y = 42; y < 150; y += 22) {
    g.beginPath();
    g.moveTo(28, y);
    g.lineTo(64, y + 13);
    g.lineTo(100, y);
    g.stroke();
  }
  g.fillRect(40, 204, 48, 7);
  g.fillRect(44, 220, 40, 7);
  return new THREE.CanvasTexture(c);
}

function starTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const halo = g.createRadialGradient(32, 32, 0, 32, 32, 18);
  halo.addColorStop(0, "rgba(255,255,255,1)");
  halo.addColorStop(0.3, "rgba(255,255,255,0.55)");
  halo.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = halo;
  g.fillRect(0, 0, 64, 64);
  // four fine points
  g.fillStyle = "#fff";
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r = i % 2 ? 5 : 31;
    g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  g.fill();
  return new THREE.CanvasTexture(c);
}

function glow(map: THREE.Texture | null, colour: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, uColour: { value: colour }, uLevels: lightLevels, uTime: clock },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    defines: map ? { USE_SHAPE: "" } : {},
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 p = instanceMatrix * vec4(position, 1.0);
          vPhase = float(gl_InstanceID) * 0.73;
        #else
          vec4 p = vec4(position, 1.0);
          vPhase = 0.0;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      #ifdef USE_SHAPE
        uniform sampler2D map;
      #endif
      uniform vec3 uColour;
      uniform vec3 uLevels;
      uniform float uTime;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        float dark = 1.0 - smoothstep(0.0, 0.7, uLevels.y);
        #ifdef USE_SHAPE
          float a = texture2D(map, vUv).a;
        #else
          float a = 1.0;
        #endif
        float shimmer = 0.75 + 0.25 * sin(uTime * 1.7 + vPhase);
        gl_FragColor = vec4(uColour * shimmer, a * dark);
        ${OUT}
      }
    `,
  });
}

/** Glowing boot prints from the hearth to the tree, and stars on the ceiling. */
export function createDarkSecrets(): THREE.Group {
  const group = new THREE.Group();
  const path = new THREE.CatmullRomCurve3(
    [
      [-2.72, -0.5], [-2.1, -1.15], [-1.2, -1.62], [-0.15, -1.9], [0.85, -1.82], [1.55, -1.78],
    ].map(([x, z]) => new THREE.Vector3(x, 0.016, z)),
  );
  const boot = new THREE.PlaneGeometry(0.13, 0.27);
  boot.rotateX(-Math.PI / 2);
  const steps = 15;
  const prints = new THREE.InstancedMesh(boot, glow(bootTexture(), new THREE.Color(0.25, 0.75, 1.0).multiplyScalar(0.9)), steps);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.3) / steps;
    const p = path.getPointAt(t);
    const d = path.getTangentAt(t);
    const side = i % 2 ? 1 : -1;
    dummy.position.set(p.x - d.z * side * 0.1, p.y, p.z + d.x * side * 0.1);
    dummy.rotation.set(0, Math.atan2(-d.x, -d.z) + side * 0.09, 0);
    dummy.updateMatrix();
    prints.setMatrixAt(i, dummy.matrix);
  }
  prints.renderOrder = 1;
  group.add(prints);

  // the ceiling keeps a constellation: a 5, a 3 and a scatter of others
  const points: [number, number][] = [];
  const stroke = (ox: number, oz: number, path2: [number, number][]) => {
    for (let i = 0; i + 1 < path2.length; i++) {
      for (let k = 0; k < 3; k++) {
        const t = k / 3;
        points.push([
          ox + (path2[i][0] + (path2[i + 1][0] - path2[i][0]) * t) * 0.42,
          oz - (path2[i][1] + (path2[i + 1][1] - path2[i][1]) * t) * 0.42,
        ]);
      }
    }
    const [lx, ly] = path2[path2.length - 1];
    points.push([ox + lx * 0.42, oz - ly * 0.42]);
  };
  // seen from below while facing north: +x is right, +z is the top of the view
  stroke(-0.55, 1.05, [[0.8, -1], [0, -1], [0, 0], [0.8, 0], [0.8, 1], [0, 1]]);
  stroke(0.25, 1.05, [[0, -1], [0.8, -1], [0.25, -0.15], [0.8, 0.4], [0.62, 1], [0, 1]]);
  const figures = points.length;
  const rand = rng(19);
  for (let i = 0; i < 90; i++) points.push([rand.range(-3.3, 3.3), rand.range(-HALF_D + 0.3, HALF_D - 0.3)]);
  const dot = new THREE.PlaneGeometry(2, 2);
  dot.rotateX(Math.PI / 2);
  const stars = new THREE.InstancedMesh(dot, glow(starTexture(), new THREE.Color(0.55, 1.0, 0.75).multiplyScalar(1.5)), points.length);
  points.forEach(([x, z], i) => {
    dummy.position.set(x, HEIGHT - 0.004, z);
    dummy.rotation.set(0, rand.range(-0.35, 0.35), 0);
    dummy.scale.setScalar(i < figures ? 0.044 : rand.range(0.01, 0.036));
    dummy.updateMatrix();
    stars.setMatrixAt(i, dummy.matrix);
  });
  stars.name = "ceiling-stars";
  group.add(stars);
  return group;
}
