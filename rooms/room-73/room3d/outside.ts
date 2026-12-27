import * as THREE from "three";
import { canvasTexture, dot, seeded, stone } from "./textures";

export const GROUND = -22;
const HORIZON = new THREE.Color(0x2b2a4a);

/* ---------------------------------------------------------------- the sky */

export function createSky(moonDir: THREE.Vector3) {
  const uniforms = {
    uTime: { value: 0 },
    uMoonDir: { value: moonDir.clone().normalize() },
    uWonder: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: `
      uniform float uTime, uWonder;
      uniform vec3 uMoonDir;
      varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      vec3 stars(vec3 d, float scale, float amount) {
        vec3 p = d * scale;
        vec3 cell = floor(p);
        float h = hash(cell);
        if (h < 1.0 - amount) return vec3(0.0);
        vec3 centre = cell + 0.5 + (vec3(hash(cell + 3.1), hash(cell + 5.7), hash(cell + 9.2)) - 0.5) * 0.6;
        float s = smoothstep(0.32, 0.0, length(p - centre));
        float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + h * 4.0) + h * 90.0);
        return mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.6), hash(cell + 1.3)) * s * twinkle * (0.6 + 2.0 * hash(cell + 7.7));
      }
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, -0.2, 1.0);
        vec3 col = mix(vec3(0.055, 0.052, 0.12), vec3(0.012, 0.020, 0.062), smoothstep(0.0, 0.35, up));
        col = mix(col, vec3(0.003, 0.006, 0.022), smoothstep(0.3, 0.95, up));
        col += vec3(0.085, 0.040, 0.030) * exp(-abs(d.y + 0.04) * 11.0);      // the town's glow
        float clear = smoothstep(0.0, 0.22, d.y);
        col += (stars(d, 90.0, 0.055) + stars(d, 190.0, 0.05) * 0.5) * clear * (1.0 + uWonder * 1.6);
        float band = noise(d * 5.0 + 3.0) * noise(d * 13.0);
        col += vec3(0.05, 0.05, 0.10) * band * smoothstep(0.55, 0.0, abs(dot(d, normalize(vec3(0.6, 0.5, 0.62))))) * clear * (1.0 + uWonder * 2.0);
        // moon
        float m = dot(d, uMoonDir);
        float disc = smoothstep(0.99932, 0.99945, m);
        float maria = smoothstep(0.38, 0.68, noise(d * 70.0 + 7.0) * 0.65 + noise(d * 160.0) * 0.35);
        float craters = 1.0 - 0.42 * maria + 0.3 * (noise(d * 420.0) - 0.5) + 0.2 * (noise(d * 950.0) - 0.5);
        col = mix(col, vec3(0.78, 0.8, 0.88) * craters, disc);
        col += vec3(0.20, 0.27, 0.48) * (pow(max(m, 0.0), 1500.0) * 0.5 * (1.0 - disc) + pow(max(m, 0.0), 40.0) * 0.07 * (1.0 - disc));
        // ribbons of light while time stands still
        if (uWonder > 0.0) {
          float a = atan(d.x, d.z);
          float wave = sin(a * 3.0 + uTime * 0.35) * 0.09 + sin(a * 7.0 - uTime * 0.5) * 0.04;
          float ribbon = exp(-pow((d.y - 0.34 - wave) * 9.0, 2.0)) * (0.5 + 0.5 * noise(vec3(a * 26.0, d.y * 3.0, uTime * 0.6)));
          col += mix(vec3(0.05, 0.55, 0.35), vec3(0.35, 0.12, 0.6), smoothstep(0.28, 0.46, d.y)) * ribbon * uWonder * 0.8;
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), material);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/* ---------------------------------------------------------------- town */

/** Moonlit, fogged, with windows that shine: one small shader for everything far away. */
function farMaterial(map: THREE.Texture | null, windows: THREE.Texture | null, moonDir: THREE.Vector3, color = 0xffffff, streets = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uWindows: { value: windows },
      uMoonDir: { value: moonDir },
      uColor: { value: new THREE.Color(color) },
      uFog: { value: HORIZON },
      uFlash: { value: new THREE.Color(0, 0, 0) },
    },
    defines: { ...(streets ? { HAS_STREETS: "" } : {}), ...(map ? { HAS_MAP: "" } : {}), ...(windows ? { HAS_WINDOWS: "" } : {}) },
    vertexShader: `
      varying vec3 vNormalW; varying vec3 vPos; varying vec2 vUv; varying vec3 vTint;
      void main() {
        vec4 p = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          n = mat3(instanceMatrix) * (n / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz)));
        #endif
        vTint = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #endif
        vec4 w = modelMatrix * p;
        vPos = w.xyz; vUv = uv;
        vNormalW = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform sampler2D uMap, uWindows; uniform vec3 uMoonDir, uColor, uFog, uFlash;
      varying vec3 vNormalW; varying vec3 vPos; varying vec2 vUv; varying vec3 vTint;
      float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise2(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec3 albedo = uColor * vTint;
        #ifdef HAS_MAP
          albedo *= texture2D(uMap, vUv).rgb;
        #endif
        vec3 n = normalize(vNormalW);
        float moon = max(dot(n, uMoonDir), 0.0);
        vec3 light = vec3(0.055, 0.066, 0.13) * (0.75 + 0.25 * n.y) + vec3(0.20, 0.27, 0.46) * moon;
        // streets throw a warm glow up the walls
        light += vec3(0.16, 0.07, 0.022) * (1.0 - smoothstep(-22.0, -15.0, vPos.y)) * (1.0 - abs(n.y) * 0.5);
        light += uFlash * (0.4 + 0.6 * max(n.y, 0.0));
        #ifdef HAS_STREETS
          float r = length(vPos.xz);
          float ring = min(min(abs(r - 16.0), abs(r - 28.0)), min(min(abs(r - 44.0), abs(r - 70.0)), abs(r - 105.0)));
          float turn = atan(vPos.x, vPos.z) / 6.2831853 * 8.0;
          float spoke = abs(fract(turn) - 0.5) * 6.2831853 / 8.0 * r;
          float town = smoothstep(11.0, 16.0, r) * (1.0 - smoothstep(130.0, 175.0, r));
          float way = min(ring, spoke);
          float road = (1.0 - smoothstep(1.3, 2.1, way)) * town;
          // drifts and trodden snow
          float near = 1.0 - smoothstep(40.0, 140.0, length(vPos - cameraPosition));
          albedo *= 0.98 + near * (0.5 * noise2(vPos.xz * 0.21) + 0.22 * noise2(vPos.xz * 1.3) - 0.36);
          albedo *= 1.0 - road * (0.55 + 0.2 * noise2(vPos.xz * 2.5));
          // pools of lamplight along every street, and the square round the tree
          float pool = exp(-way * way * 0.16) * town * (0.45 + 0.9 * smoothstep(0.35, 0.8, noise2(vPos.xz * 0.34)));
          float square = exp(-dot(vPos.xz - vec2(-16.0, -34.0), vPos.xz - vec2(-16.0, -34.0)) * 0.012);
          light += vec3(0.62, 0.30, 0.075) * (pool + square * 1.3);
        #endif
        vec3 col = albedo * light;
        #ifdef HAS_WINDOWS
          col += texture2D(uWindows, vUv).rgb * 1.5 * vTint;
        #endif
        float dist = length(vPos - cameraPosition);
        col = mix(col, uFog * 0.55, smoothstep(50.0, 330.0, dist) * 0.92);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function facade(seed: number, columns: number, floors: number) {
  const layout: { x: number; y: number; lit: boolean; hue: number }[] = [];
  const rand = seeded(seed);
  for (let c = 0; c < columns; c++) {
    for (let f = 0; f < floors; f++) layout.push({ x: c, y: f, lit: rand() < 0.42, hue: rand() });
  }
  const paint = (lit: boolean) =>
    canvasTexture(128, 128, (g, w, h, r) => {
      g.fillStyle = lit ? "#000" : "#8a7a72";
      g.fillRect(0, 0, w, h);
      if (!lit) {
        for (let i = 0; i < 600; i++) {
          g.fillStyle = `rgba(0,0,0,${r() * 0.2})`;
          g.fillRect(r() * w, r() * h, 3, 2);
        }
      }
      const cw = w / columns;
      const fh = h / floors;
      for (const win of layout) {
        const x = win.x * cw + cw * 0.3;
        const y = win.y * fh + fh * 0.24;
        const ww = cw * 0.4;
        const wh = fh * 0.52;
        if (lit) {
          if (!win.lit) continue;
          g.fillStyle = `hsl(${28 + win.hue * 18}, 90%, ${44 + win.hue * 20}%)`;
          g.fillRect(x, y, ww, wh);
          g.fillStyle = "#000";
          g.fillRect(x + ww / 2 - 1, y, 2, wh);
          g.fillRect(x, y + wh * 0.42, ww, 2);
        } else {
          g.fillStyle = "#171a2a";
          g.fillRect(x, y, ww, wh);
          g.fillStyle = "#e6ecff";
          g.fillRect(x - 2, y + wh, ww + 4, 3);
        }
      }
    }, seed + 1);
  const map = paint(false);
  const windows = paint(true);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, windows };
}

/** A gabled roof one unit wide, high and deep. */
function roofGeometry() {
  const v: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => v.push(...a, ...b, ...c);
  const quad = (a: number[], b: number[], c: number[], d: number[]) => (tri(a, b, c), tri(a, c, d));
  const x = 0.56;
  const z = 0.54;
  const A = [-x, 0, z], B = [x, 0, z], C = [x, 0, -z], D = [-x, 0, -z], E = [-x, 1, 0], F = [x, 1, 0];
  quad(A, B, F, E);
  quad(C, D, E, F);
  tri(D, A, E);
  tri(B, C, F);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Array((v.length / 3) * 2).fill(0), 2));
  g.computeVertexNormals();
  return g;
}

/** Real ground that rises into ridges all round the valley, lit by the moon. */
function mountains(moon: THREE.Vector3) {
  const around = 720;
  const out = 48;
  const near = 320;
  const far = 620;
  const hash = (x: number, y: number) => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const noise = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    const u = (x - i) * (x - i) * (3 - 2 * (x - i)), v = (y - j) * (y - j) * (3 - 2 * (y - j));
    const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * u;
    const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * u;
    return a + (b - a) * v;
  };
  // each octave is folded into creases, which is what makes ridges and gullies
  const ridged = (x: number, z: number) => {
    let sum = 0, gain = 0.55, weight = 1, scale = 1 / 130;
    for (let o = 0; o < 5; o++) {
      let n = 1 - Math.abs(noise(x * scale + o * 17.3, z * scale - o * 9.1) * 2 - 1);
      n *= n * weight;
      weight = Math.min(1, n * 2);
      sum += n * gain;
      gain *= 0.5;
      scale *= 2.1;
    }
    return sum;
  };
  const ease = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  const position: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= out; j++) {
    const radius = near + (j / out) * (far - near);
    for (let i = 0; i <= around; i++) {
      const angle = ((i % around) / around) * Math.PI * 2;
      const x = Math.sin(angle) * radius, z = Math.cos(angle) * radius;
      const envelope = ease(near, near + 150, radius) * (1 - ease(far - 60, far, radius));
      position.push(x, GROUND + envelope * (14 + 150 * ridged(x, z)), z);
    }
  }
  const row = around + 1;
  for (let j = 0; j < out; j++) {
    for (let i = 0; i < around; i++) {
      const k = j * row + i;
      index.push(k, k + row, k + row + 1, k, k + row + 1, k + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uMoonDir: { value: moon }, uFog: { value: HORIZON } },
      vertexShader: `
        varying vec3 vNormalW; varying vec3 vPos;
        void main() {
          vNormalW = normal; vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uMoonDir, uFog; varying vec3 vNormalW; varying vec3 vPos;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec3 n = normalize(vNormalW);
          float height = vPos.y - (${GROUND.toFixed(1)});
          float grain = noise(vPos.xz * 0.09) * 0.65 + noise(vPos.xz * 0.27) * 0.35;
          // snow lies where the slope is gentle enough and the ground high enough
          float snow = smoothstep(0.34, 0.62, n.y + (grain - 0.5) * 0.5) * smoothstep(12.0, 46.0, height + (grain - 0.5) * 30.0);
          vec3 albedo = mix(vec3(0.10, 0.11, 0.17), vec3(0.62, 0.68, 0.9), snow);
          float lit = max(dot(n, uMoonDir), 0.0);
          vec3 col = albedo * (vec3(0.05, 0.07, 0.16) + vec3(0.04, 0.05, 0.10) * n.x + vec3(0.04, 0.055, 0.11) * n.y + vec3(0.24, 0.31, 0.52) * lit);
          col = mix(col, uFog * 0.55, 0.16 + 0.6 * (1.0 - smoothstep(0.0, 60.0, height)));
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
}

function riverZ(x: number) {
  return -62 + Math.sin(x * 0.028) * 14 + Math.sin(x * 0.011 + 2) * 9;
}

export function createTown(moonDir: THREE.Vector3) {
  const group = new THREE.Group();
  const rand = seeded(2027);
  const materials: THREE.ShaderMaterial[] = [];
  const far = (...args: Parameters<typeof farMaterial>) => {
    const m = farMaterial(...args);
    materials.push(m);
    return m;
  };
  const moon = moonDir.clone().normalize();

  // ground
  const snowTex = stone("#c9d2ee", 31, 1);
  snowTex.repeat.set(70, 70);
  const groundMat = far(snowTex, null, moon, 0xffffff, true);
  groundMat.vertexShader = groundMat.vertexShader.replace("vUv = uv;", "vUv = uv * 60.0;");
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND;
  group.add(ground);

  // houses
  const kinds = [
    { facade: facade(101, 3, 3), count: 260, w: [3.4, 5.5], h: [3.6, 6.0], d: [3.4, 5.0] },
    { facade: facade(205, 4, 3), count: 220, w: [5.0, 8.0], h: [4.2, 6.5], d: [3.6, 5.2] },
    { facade: facade(309, 2, 4), count: 200, w: [2.8, 4.0], h: [5.0, 8.5], d: [3.0, 4.2] },
    // outlying villages, for whoever looks through the telescope
    { facade: facade(411, 3, 2), count: 900, w: [4.0, 7.0], h: [3.0, 5.0], d: [3.5, 5.0], far: [155, 180] },
  ];
  const box = new THREE.BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const roof = roofGeometry();
  const roofMat = far(null, null, moon);
  const taken: { x: number; z: number; r: number }[] = [
    { x: -16, z: -34, r: 10 }, // the square
    { x: 24, z: -52, r: 11 }, // the church
    { x: 0, z: 0, r: 12 },
  ];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  for (const kind of kinds) {
    const walls = new THREE.InstancedMesh(box, far(kind.facade.map, kind.facade.windows, moon), kind.count);
    const roofs = new THREE.InstancedMesh(roof, roofMat, kind.count);
    let n = 0;
    for (let tries = 0; tries < kind.count * 60 && n < kind.count; tries++) {
      const radius = kind.far ? kind.far[0] + rand() * kind.far[1] : 13 + Math.pow(rand(), 1.3) * 150;
      const angle = rand() * Math.PI * 2;
      const x = Math.sin(angle) * radius;
      const z = Math.cos(angle) * radius;
      if (Math.abs(z - riverZ(x)) < 10) continue;
      // keep the streets clear
      const turn = (angle / (Math.PI * 2)) * 8;
      const spoke = Math.abs((turn % 1) - 0.5) * ((Math.PI * 2) / 8) * radius;
      if (spoke < 3.6 || [16, 28, 44, 70, 105].some((ring) => Math.abs(radius - ring) < 3.6)) continue;
      const pick = (r: number[]) => r[0] + rand() * (r[1] - r[0]);
      const w = pick(kind.w), h = pick(kind.h), d = pick(kind.d);
      const size = Math.max(w, d) * 0.6;
      if (taken.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + size) ** 2)) continue;
      taken.push({ x, z, r: size });
      // streets run roughly in rings round the tower
      q.setFromAxisAngle(up, angle + (rand() - 0.5) * 0.5);
      m.compose(new THREE.Vector3(x, GROUND, z), q, new THREE.Vector3(w, h, d));
      walls.setMatrixAt(n, m);
      tint.setHSL(rand() < 0.5 ? 0.05 + rand() * 0.08 : 0.55 + rand() * 0.15, 0.25 + rand() * 0.2, 0.62 + rand() * 0.25);
      walls.setColorAt(n, tint);
      m.compose(new THREE.Vector3(x, GROUND + h, z), q, new THREE.Vector3(w, 1.3 + rand() * 2, d));
      roofs.setMatrixAt(n, m);
      roofs.setColorAt(n, tint.setRGB(0.8 + rand() * 0.15, 0.84 + rand() * 0.12, 1));
      n++;
    }
    walls.count = roofs.count = n;
    group.add(walls, roofs);
  }

  // the church
  const stoneMat = far(stone("#8b8794", 33, 1), null, moon);
  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, GROUND + y + h / 2, z);
    group.add(mesh);
    return mesh;
  };
  addBox(8, 9, 15, 24, 0, -55, stoneMat);
  addBox(5, 19, 5, 24, 0, -45, stoneMat);
  const nave = new THREE.Mesh(roof, roofMat);
  nave.rotation.y = Math.PI / 2;
  nave.position.set(24, GROUND + 9, -55);
  nave.scale.set(15, 4, 8);
  group.add(nave);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(3.6, 11, 4), far(null, null, moon, 0x7d8cb8));
  spire.rotation.y = Math.PI / 4;
  spire.position.set(24, GROUND + 24.5, -45);
  group.add(spire);
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.8) });
  const face = new THREE.Mesh(new THREE.CircleGeometry(1.5, 24), glowMat);
  face.position.set(24, GROUND + 16, -42.45);
  group.add(face);
  const handMat = new THREE.MeshBasicMaterial({ color: 0x100a08 });
  for (const [len, w, a] of [[1.25, 0.1, 0.1], [0.85, 0.18, 0.04]]) {
    const hand = new THREE.Mesh(new THREE.PlaneGeometry(w, len).translate(0, len / 2, 0), handMat);
    hand.position.set(24, GROUND + 16, -42.4);
    hand.rotation.z = a;
    group.add(hand);
  }
  const nightWindow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.75, 0.25) });
  for (const z of [-51, -55, -59]) {
    for (const x of [19.95, 28.05]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 3.6), nightWindow);
      win.position.set(x, GROUND + 4.6, z);
      win.rotation.y = x < 24 ? -Math.PI / 2 : Math.PI / 2;
      group.add(win);
    }
  }

  // the tree in the square, with its lights
  const tree = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(3.6 - i * 0.55, 3.2, 12), far(null, null, moon, 0x0d2a22));
    cone.position.y = 1.8 + i * 1.55;
    tree.add(cone);
  }
  tree.position.set(-16, GROUND, -34);
  group.add(tree);

  // street lamps, tree lights and distant sparkle as one cloud of points
  const positions: number[] = [];
  const colors: number[] = [];
  const sizes: number[] = [];
  const point = (x: number, y: number, z: number, c: THREE.Color, size: number) => {
    positions.push(x, y, z);
    colors.push(c.r, c.g, c.b);
    sizes.push(size);
  };
  for (let i = 0; i < 420; i++) {
    const t = i / 420;
    const y = 1 + t * 8.4;
    const r = (1 - t) * 3.5 + 0.3;
    const a = i * 2.399;
    point(-16 + Math.cos(a) * r, GROUND + y, -34 + Math.sin(a) * r,
      new THREE.Color().setHSL([0.11, 0.0, 0.33, 0.58][i % 4], 0.9, 0.6).multiplyScalar(2.2), 0.28);
  }
  point(-16, GROUND + 10.4, -34, new THREE.Color(6, 4.4, 1.6), 1.6);
  const lampColor = new THREE.Color(2.6, 1.35, 0.42);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    point(-16 + Math.cos(a) * 8.5, GROUND + 2.6, -34 + Math.sin(a) * 8.5, lampColor, 0.7);
  }
  for (const radius of [16, 28, 44, 70, 105]) {
    const count = Math.floor(radius * 1.1);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand() * 0.05;
      const x = Math.sin(a) * radius, z = Math.cos(a) * radius;
      if (Math.abs(z - riverZ(x)) < 8) continue;
      point(x, GROUND + 2.4, z, lampColor, 0.55);
    }
  }
  for (let x = -170; x <= 170; x += 4.5) {
    for (const side of [-7.6, 7.6]) point(x, GROUND + 1.8, riverZ(x) + side, lampColor, 0.55);
  }
  for (let i = 0; i < 700; i++) {
    const radius = 150 + rand() * 220, a = rand() * Math.PI * 2;
    point(Math.sin(a) * radius, GROUND + 1 + rand() * 5, Math.cos(a) * radius,
      new THREE.Color().setHSL(0.06 + rand() * 0.08, 0.9, 0.55).multiplyScalar(1.6), 0.9);
  }
  const lights = new THREE.BufferGeometry();
  lights.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  lights.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  lights.setAttribute("size", new THREE.Float32BufferAttribute(sizes, 1));
  group.add(new THREE.Points(lights, pointsMaterial()));

  // the river, black and full of reflections
  const riverGeo = new THREE.PlaneGeometry(420, 13, 210, 1);
  riverGeo.rotateX(-Math.PI / 2);
  const rp = riverGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) rp.setZ(i, rp.getZ(i) + riverZ(rp.getX(i)));
  const riverUniforms = { uTime: { value: 0 }, uFlash: { value: new THREE.Color(0, 0, 0) } };
  const river = new THREE.Mesh(
    riverGeo,
    new THREE.ShaderMaterial({
      uniforms: riverUniforms,
      vertexShader: `varying vec3 vPos; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform float uTime; uniform vec3 uFlash; varying vec3 vPos;
        float h(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          float ripple = sin(vPos.z * 6.0 + sin(vPos.x * 1.7 + uTime) * 2.0 + uTime * 2.0) * 0.5 + 0.5;
          float col = floor((vPos.x + sin(vPos.z * 2.0 + uTime * 1.6) * 0.35) / 1.5);
          float streak = step(0.72, h(col * 7.13)) * pow(ripple, 3.0);
          vec3 c = vec3(0.006, 0.012, 0.035);
          c += mix(vec3(1.0, 0.55, 0.18), vec3(0.45, 0.6, 1.0), step(0.93, h(col * 3.7))) * streak * 0.8;
          c += uFlash * (0.25 + ripple * 0.8);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  river.position.y = GROUND + 0.05;
  group.add(river);
  // a stone bridge
  addBox(5, 0.8, 24, -4, 1.4, riverZ(-4), stoneMat);
  for (const z of [-6, 0, 6]) addBox(5, 1.6, 1.4, -4, 0, riverZ(-4) + z, stoneMat);

  // mountains all round
  group.add(mountains(moon));

  // the rest of our own tower: shaft below, snowy roof above
  const towerFacade = facade(73, 3, 8);
  const shaftMat = far(towerFacade.map, towerFacade.windows, moon, 0x9b97a8);
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(9.6, -GROUND - 0.9, 7.8), shaftMat);
  shaft.position.set(0, GROUND + (-GROUND - 0.9) / 2, 0);
  group.add(shaft);
  const band = far(stone("#77737f", 35, 1), null, moon);
  for (const y of [-0.9, -6, -12]) {
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(10.1, 0.35, 8.3), band);
    ledge.position.y = y;
    group.add(ledge);
  }
  const eaves = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.3, 8.8), band);
  eaves.position.y = 4.85;
  group.add(eaves);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4, 1, true), far(null, null, moon, 0x8fa0d0));
  hat.rotation.y = Math.PI / 4;
  const hatGroup = new THREE.Group();
  hatGroup.add(hat);
  hatGroup.scale.set(7.3, 6.5, 6.1);
  hatGroup.position.y = 8.25;
  group.add(hatGroup);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4), band);
  rod.position.y = 12.3;
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.1, 0.4) }));
  orb.position.y = 13.6;
  group.add(rod, orb);
  for (const [x, z] of [[-4.85, -3.95], [4.85, -3.95], [-4.85, 3.95], [4.85, 3.95]]) {
    const pin = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2, 8), band);
    pin.position.set(x, 5.9, z);
    group.add(pin);
  }

  return {
    group,
    update(time: number, flash: THREE.Color) {
      riverUniforms.uTime.value = time;
      riverUniforms.uFlash.value.copy(flash).multiplyScalar(0.12);
      for (const mat of materials) mat.uniforms.uFlash.value.copy(flash).multiplyScalar(0.35);
    },
  };
}

/** Round glowing points whose size is given in metres. */
export function pointsMaterial(additive = true) {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 500 }, uOpacity: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `
      attribute float size; attribute vec3 color; uniform float uScale;
      varying vec3 vColor;
      void main() {
        vColor = color;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = size * uScale / -mv.z;
        // very small points would sparkle, so keep them a pixel or two wide and dim them instead
        vColor *= clamp(px / 1.8, 0.0, 1.0);
        gl_PointSize = clamp(px, 1.8, 64.0);
      }`,
    fragmentShader: `
      uniform float uOpacity; varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.25, d) * uOpacity;
        if (a <= 0.01) discard;
        gl_FragColor = vec4(vColor * a, a);
      }`,
  });
}

/* ---------------------------------------------------------------- snowfall */

export function createSnow(count = 9000) {
  const rand = seeded(5);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seeds, 4));
  const uniforms = { uFall: { value: 0 }, uScale: { value: 500 }, uMap: { value: dot() }, uGlow: { value: 0 } };
  const points = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec4 seed; uniform float uFall, uScale; varying float vAlpha;
        void main() {
          // two swarms: a dense one around the tower and a wide one over the town
          bool near = seed.w < 0.45;
          vec3 lo = near ? vec3(-13.0, -4.0, -15.0) : vec3(-60.0, -22.0, -75.0);
          vec3 span = near ? vec3(26.0, 13.0, 28.0) : vec3(120.0, 45.0, 120.0);
          float speed = 0.45 + seed.w * 0.5;
          vec3 p;
          p.y = lo.y + mod(seed.y * span.y - uFall * speed, span.y);
          p.x = lo.x + mod(seed.x * span.x + uFall * 0.18 + sin(uFall * 0.9 + seed.z * 31.0) * 0.5, span.x);
          p.z = lo.z + mod(seed.z * span.z + cos(uFall * 0.7 + seed.x * 27.0) * 0.5, span.z);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp((near ? 0.022 : 0.07) * uScale / -mv.z, 1.0, 14.0);
          vAlpha = near ? 0.85 : 0.6;
          // it never snows indoors
          if (abs(p.x) < 4.95 && abs(p.z) < 4.05 && p.y > -1.0 && p.y < 8.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D uMap; uniform float uGlow; varying float vAlpha;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
          gl_FragColor = vec4(mix(vec3(0.55, 0.62, 0.85), vec3(1.5, 1.3, 0.8), uGlow), a);
        }`,
    }),
  );
  points.frustumCulled = false;
  return { points, uniforms };
}
