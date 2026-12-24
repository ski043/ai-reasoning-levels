import * as THREE from "three";
import { BEAMS, NOISE, WATER } from "./glsl.ts";
import type { Assets } from "./load.ts";
import { build, lathe, merge, pipe, type Point } from "./shapes.ts";
import { dice, polar, smooth, uniforms } from "./shared.ts";

// ---------------------------------------------------------------- noise on this side of the bus

const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
export function noise(x: number, y: number, z = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(x - xi);
  const v = s(y - yi);
  const w = s(z - zi);
  const m = (a: number, b: number, t: number) => a + (b - a) * t;
  return m(
    m(m(hash(xi, yi, zi), hash(xi + 1, yi, zi), u), m(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), u), v),
    m(m(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), u), m(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}
export function fbm(x: number, y: number, z = 0, octaves = 4): number {
  let sum = 0;
  let a = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += a * noise(x, y, z);
    total += a;
    x = x * 2.03 + 11.3;
    y = y * 2.01 + 5.7;
    z = z * 2.02 + 3.1;
    a *= 0.5;
  }
  return sum / total;
}

/** Height of the sea floor. The rock sat down in silt up to its shoulders, so the floor is close below the windows. */
export function seabed(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const b = (Math.atan2(-z, x) * 180) / Math.PI;
  const near = (at: number, width: number) => {
    let d = Math.abs(b - at) % 360;
    if (d > 180) d = 360 - d;
    return Math.exp(-((d / width) ** 2));
  };
  let h = -9.4 + (fbm(x * 0.07, z * 0.07) - 0.5) * 4.4 + (fbm(x * 0.33 + 9, z * 0.33) - 0.5) * 0.9;
  h += 2.6 * Math.exp(-(((r - 6) / 4.5) ** 2)) * (0.7 + 0.6 * fbm(x * 0.5, z * 0.5)); // the head of the rock
  h += near(222, 34) * 5.2 * Math.exp(-(((r - 13) / 6) ** 2)); // coral ridge
  h += near(6, 16) * 2.4 * Math.exp(-(((r - 25) / 8) ** 2)); // vents
  h += near(61, 34) * 3.4 * Math.exp(-(((r - 38) / 15) ** 2)); // the bank the ship ran on to
  h += near(255, 60) * 16 * smooth(28, 62, r); // canyon wall
  h += near(165, 26) * 9 * smooth(30, 60, r);
  h -= near(118, 26) * 5 * smooth(20, 60, r); // the valley the hotel stands in
  return h;
}

// ---------------------------------------------------------------- material

type SeaLook = {
  map?: THREE.Texture;
  detail?: THREE.Texture;
  /** Repeats per metre, laid on from three sides. Without it the mesh's own coordinates are used. */
  wrap?: number;
  colour?: [number, number, number];
  silt?: number;
  crust?: number;
  bump?: number;
  sway?: number;
  /** Living light: colour, and how strong. */
  glow?: [number, number, number];
  holes?: number;
  shine?: number;
  double?: boolean;
  /** Extra light on things that should be made out from afar. */
  lift?: number;
  define?: string;
};

/** Anything solid that stands in the water. */
export function seaMaterial(look: SeaLook): THREE.ShaderMaterial {
  const defines: Record<string, string> = {};
  if (look.wrap) defines.WRAP = "";
  if (look.map) defines.MAP = "";
  if (look.detail) defines.DETAIL = "";
  if (look.sway) defines.SWAY = "";
  if (look.holes) defines.HOLES = "";
  if (look.define) defines[look.define] = "";
  return new THREE.ShaderMaterial({
    name: "sea",
    defines,
    side: look.double ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: /* glsl */ `
      attribute vec4 paint;
      varying vec3 vPos;
      varying vec3 vNor;
      varying vec2 vUv;
      varying vec4 vPaint;
      varying float vSeed;
      uniform float uTime;
      uniform float uSway;
      uniform vec4 uRing;
      void main() {
        vec4 local = vec4(position, 1.0);
        vPaint = paint;
        vUv = uv;
        mat4 m = modelMatrix;
        vSeed = 0.0;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
          vSeed = fract(instanceMatrix[3].x * 3.17 + instanceMatrix[3].z * 5.31);
        #endif
        #ifdef USE_INSTANCING_COLOR
          vPaint.rgb *= instanceColor;
        #endif
        vec4 p = m * local;
        #ifdef SWAY
          // The current is slow down here. paint.a says how far a point has grown from its root.
          float bend = paint.a * paint.a * uSway;
          float t = uTime * 0.55 + vSeed * 40.0;
          p.xyz += bend * vec3(sin(t + p.y * 0.9) + 0.4 * sin(t * 2.3 + p.x), 0.15 * sin(t * 1.7), cos(t * 0.83 + p.x * 0.7)) * 0.16;
          float gust = exp(-pow((length(p.xz) - uRing.x) * 0.28, 2.0)) * uRing.y;
          p.xz += normalize(p.xz) * gust * bend * 1.4;
        #endif
        vPos = p.xyz;
        vNor = mat3(m) * normal;
        gl_Position = projectionMatrix * viewMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      varying vec3 vNor;
      varying vec2 vUv;
      varying vec4 vPaint;
      varying float vSeed;
      uniform sampler2D uMap;
      uniform sampler2D uDetail;
      uniform float uWrap;
      uniform vec3 uColour;
      uniform float uSilt;
      uniform float uCrust;
      uniform float uBump;
      uniform vec3 uLiving;
      uniform float uHoles;
      uniform float uShine;
      uniform float uLift;
      ${NOISE}
      ${BEAMS}
      ${WATER}
      void main() {
        vec3 n = normalize(vNor);
        if (!gl_FrontFacing) n = -n;
        #ifdef HOLES
          float eaten = fbm2(vUv * 0.55 + 3.0) * 0.7 + fbm2(vUv * 2.6) * 0.3;
          if (eaten < uHoles * vPaint.a) discard;
        #endif
        vec3 base = uColour * vPaint.rgb;
        float wet = 0.0;
        #ifdef WRAP
          vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z;
          vec3 q = vPos * uWrap;
          base *= texture2D(uMap, q.zy).rgb * w.x + texture2D(uMap, q.xz).rgb * w.y + texture2D(uMap, q.xy).rgb * w.z;
          vec2 a = texture2D(uDetail, q.zy).xy * 2.0 - 1.0, b = texture2D(uDetail, q.xz).xy * 2.0 - 1.0, c = texture2D(uDetail, q.xy).xy * 2.0 - 1.0;
          n = normalize(n + uBump * (vec3(0.0, a.y, a.x) * w.x + vec3(b.x, 0.0, b.y) * w.y + vec3(c.x, c.y, 0.0) * w.z));
        #else
          #ifdef MAP
            base *= texture2D(uMap, vUv).rgb;
          #endif
        #endif
        // Marine snow settles on everything that faces up.
        float patchy = fbm3(vPos * 1.3);
        float silt = smoothstep(0.35, 0.95, n.y + (patchy - 0.5) * 0.7) * uSilt;
        base = mix(base, vec3(0.19, 0.185, 0.165) * (0.75 + 0.5 * patchy), silt);
        float life = smoothstep(0.52, 0.72, fbm3(vPos * 0.55 + 20.0)) * uCrust;
        vec3 crust = mix(vec3(0.34, 0.12, 0.05), vec3(0.30, 0.27, 0.20), noise3(vPos * 0.4 + 5.0));
        crust = mix(crust, vec3(0.13, 0.05, 0.13), noise3(vPos * 0.9 + 50.0));
        base = mix(base, crust * (0.6 + 0.8 * noise3(vPos * 7.0)), life * 0.75);
        #ifdef SWAY
          // Polyps: pale specks on darker flesh. They blur away with distance.
          float close = 1.0 - smoothstep(3.0, 14.0, length(vPos - cameraPosition));
          float speck = smoothstep(0.52, 0.78, noise3(vPos * 95.0)) * close, flesh = noise3(vPos * 19.0 + vSeed * 30.0);
          base *= base * 0.9 + 0.35;
          base *= 0.42 + 0.75 * flesh;
          base = mix(base, base * 1.7 + vec3(0.10, 0.09, 0.07), speck * 0.75);
          base *= 0.35 + 0.65 * smoothstep(0.0, 0.45, vPaint.a);
        #endif
        vec3 v = normalize(cameraPosition - vPos);
        vec3 light = lampUnderWater(vPos, n) * barShadow(vPos);
        vec3 colour = base * (light + uDusk * (0.55 + 0.45 * n.y) * 1.6 + vec3(0.0015, 0.010, 0.013) * uGlow * (0.6 + 0.4 * n.y));
        colour += base * vec3(0.006, 0.021, 0.024) * uLift * (0.45 + 0.55 * n.y + 0.5 * pow(1.0 - abs(dot(n, v)), 3.0));
        colour += base * uMoon * (0.42 + 0.58 * n.y + 0.9 * pow(1.0 - abs(dot(n, v)), 3.0));
        vec3 h = normalize(normalize(LENS - vPos) + v);
        colour += light * uShine * pow(max(dot(n, h), 0.0), 38.0);
        // Thin things let light through from behind.
        #ifdef SWAY
          colour += base * lampUnderWater(vPos, -n) * 0.35;
          float pulse = 0.55 + 0.45 * sin(uTime * (0.5 + vSeed) + vSeed * 50.0 - vPaint.a * 5.0);
          colour += uLiving * vPaint.rgb * vPaint.a * vPaint.a * pulse * uGlow;
        #else
          float seam = pow(1.0 - abs(noise3(vPos * 1.1) * 2.0 - 1.0), 12.0) * smoothstep(0.55, 0.75, noise3(vPos * 0.23 + 8.0));
          colour += uLiving * seam * uGlow * (0.6 + 0.4 * sin(uTime * 0.6 + vPos.x));
        #endif
        #ifdef HOT
          float crack = pow(1.0 - abs(fbm3(vPos * vec3(2.6, 1.1, 2.6)) * 2.0 - 1.0), 26.0) * smoothstep(0.42, 0.62, noise3(vPos * vec3(0.9, 0.45, 0.9) + 4.0));
          float high = smoothstep(0.15, 1.0, vPaint.a);
          float breath = 0.7 + 0.3 * sin(uTime * 0.8 + vPos.y * 2.0 + vPos.x);
          colour += carried(vec3(1.0, 0.20, 0.03) * (crack * (0.25 + 1.6 * high) + exp((vPaint.a - 1.0) * 70.0) * 1.4) * breath * 0.9, vPos);
        #endif
        gl_FragColor = vec4(throughWater(colour, vPos), 1.0);
      }
    `,
    uniforms: uniforms({
      uMap: { value: look.map ?? null },
      uDetail: { value: look.detail ?? null },
      uWrap: { value: look.wrap ?? 1 },
      uColour: { value: new THREE.Vector3(...(look.colour ?? [1, 1, 1])) },
      uSilt: { value: look.silt ?? 0 },
      uCrust: { value: look.crust ?? 0 },
      uBump: { value: look.bump ?? 1 },
      uSway: { value: look.sway ?? 0 },
      uLiving: { value: new THREE.Vector3(...(look.glow ?? [0, 0, 0])) },
      uHoles: { value: look.holes ?? 0 },
      uShine: { value: look.shine ?? 0.05 },
      uLift: { value: look.lift ?? 0 },
    }),
  });
}

/** Gives every point a colour, and in alpha whatever the material wants to know. */
export function paint(g: THREE.BufferGeometry, colour: (x: number, y: number, z: number, i: number) => [number, number, number, number]): THREE.BufferGeometry {
  const p = g.attributes.position;
  const out = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) out.set(colour(p.getX(i), p.getY(i), p.getZ(i), i), i * 4);
  g.setAttribute("paint", new THREE.BufferAttribute(out, 4));
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}
const plain = (g: THREE.BufferGeometry, c: [number, number, number] = [1, 1, 1], a = 1) => paint(g, () => [c[0], c[1], c[2], a]);

// ---------------------------------------------------------------- the ground

function ground(assets: Assets): THREE.Mesh {
  const rings = 120;
  const around = 288;
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const r = 5.2 + 125 * (i / rings) ** 1.9;
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2;
      const x = r * Math.cos(a);
      const z = -r * Math.sin(a);
      position.push(x, seabed(x, z), z);
    }
  }
  for (let i = 0; i < rings; i++)
    for (let k = 0; k < around; k++) {
      const a = i * around + k;
      const b = i * around + ((k + 1) % around);
      index.push(a, a + around, b + around, a, b + around, b);
    }
  const g = plain(build(position, null, null, index));
  const mesh = new THREE.Mesh(g, seaMaterial({ map: assets.texture("tex/rock_c"), detail: assets.texture("tex/rock_n"), wrap: 0.21, colour: [2.1, 2.0, 1.85], silt: 0.85, crust: 0.5, bump: 1.2, glow: [0.02, 0.16, 0.13] }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

/** One pillar of basalt, unit tall, roughly unit wide. */
function crag(seed: number, detail: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const y = v.y * 0.5 + 0.5;
    const ridge = 1 - Math.abs(fbm(v.x * 1.6 + seed, v.y * 0.9, v.z * 1.6) * 2 - 1);
    const k = (1.15 - 0.72 * y ** 0.8) * (0.62 + 0.55 * ridge + 0.20 * fbm(v.x * 5, v.y * 5 + seed, v.z * 5)) * (0.9 + 0.07 * Math.sin(y * 21 + fbm(v.x + seed, v.z) * 7));
    v.x *= k;
    v.z *= k;
    v.y = y + (fbm(v.x * 2 + seed, v.z * 2) - 0.5) * 0.12;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return plain(g);
}

function rocks(assets: Assets): THREE.Object3D[] {
  const material = seaMaterial({ map: assets.texture("tex/rock_c"), detail: assets.texture("tex/rock_n"), wrap: 0.26, colour: [1.9, 1.85, 1.8], silt: 0.8, crust: 0.75, bump: 1.4, lift: 0.6, glow: [0.02, 0.17, 0.15] });
  const big: [number, number, number, number][] = [
    // bearing, distance, height, girth
    [30, 50, 27, 6.5], [38, 57, 21, 5.0], [88, 58, 36, 8], [96, 50, 19, 5], [142, 41, 18, 4.2], [149, 47, 24, 5.5], [172, 34, 13, 3.6],
    [198, 38, 23, 5.6], [236, 30, 15, 4.6], [252, 44, 31, 8], [268, 27, 12.5, 3.2], [284, 39, 20, 4.8], [312, 45, 25, 6.2], [322, 38, 15.5, 4.0], [343, 33, 14, 3.4],
  ];
  const list: THREE.Object3D[] = [];
  const shapes = [crag(3, 15), crag(17, 15), crag(41, 15)];
  const roll = dice(7);
  shapes.forEach((shape, s) => {
    const mine = big.filter((_, i) => i % shapes.length === s);
    const mesh = new THREE.InstancedMesh(shape, material, mine.length);
    const m = new THREE.Matrix4();
    mine.forEach(([b, r, h, w], i) => {
      const at = polar(r, b);
      at.y = seabed(at.x, at.z) - 1.5;
      m.compose(at, new THREE.Quaternion().setFromEuler(new THREE.Euler((roll() - 0.5) * 0.16, roll() * 6.3, (roll() - 0.5) * 0.16)), new THREE.Vector3(w, h, w));
      mesh.setMatrixAt(i, m);
    });
    mesh.frustumCulled = false;
    list.push(mesh);
  });
  const small = new THREE.InstancedMesh(crag(77, 4), material, 150);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 150; i++) {
    const at = polar(8 + 46 * roll() ** 0.7, roll() * 360);
    const s = 0.35 + 1.9 * roll() ** 3;
    at.y = seabed(at.x, at.z) - s * 0.25;
    m.compose(at, new THREE.Quaternion().setFromEuler(new THREE.Euler((roll() - 0.5) * 0.8, roll() * 6.3, (roll() - 0.5) * 0.8)), new THREE.Vector3(s * (0.8 + roll()), s, s * (0.8 + roll())));
    small.setMatrixAt(i, m);
  }
  small.frustumCulled = false;
  list.push(small);
  return list;
}

// ---------------------------------------------------------------- the lighthouse from outside

export const GALLERY_R = 6.2;

function tower(assets: Assets): THREE.Object3D[] {
  const stone: Point[] = [[7.1, -13], [6.6, -9], [6.15, -5.5], [5.85, -2.6], [5.75, -1.7], [5.9, -1.62], [5.95, -1.45], [5.8, -1.38], [5.8, -1.0], [6.15, -0.72], [6.45, -0.42], [6.5, -0.36], [6.5, -0.16], [6.42, -0.1]];
  const shaft = plain(lathe(stone, 128, 0.5));
  const uv = shaft.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.8, uv.getY(i) / 2.8);
  const masonry = assets.texture("tex/masonry_c");
  const list: THREE.Object3D[] = [new THREE.Mesh(shaft, seaMaterial({ map: masonry, colour: [0.62, 0.61, 0.56], silt: 0.5, crust: 0.8, glow: [0.015, 0.12, 0.1] }))];

  list.push(new THREE.Mesh(plain(lathe([[6.42, -0.1], [5.8, -0.095], [5.1, -0.09]], 128)), seaMaterial({ map: assets.texture("tex/rock_c"), detail: assets.texture("tex/rock_n"), wrap: 0.7, bump: 1.2, colour: [1.5, 1.4, 1.3], silt: 0.7, crust: 0.9, glow: [0.015, 0.12, 0.1] })));

  // Wall below the glass, gutter, copper roof and what is left of the weather vane.
  const copper: [number, number, number] = [0.16, 0.34, 0.27];
  const iron: [number, number, number] = [0.10, 0.09, 0.08];
  const roof: Point[] = [[5.05, 4.0], [5.2, 4.02], [5.24, 4.1], [5.24, 4.2], [5.12, 4.26]];
  for (let i = 0; i <= 22; i++) {
    const r = 5.08 * (1 - i / 22) + 0.7 * (i / 22);
    roof.push([r, 4.42 + 1.95 * (1 - (r / 5.12) ** 2.3) ** 0.62]);
  }
  roof.push([0.72, 6.5], [0.72, 6.95], [0.86, 7.0], [0.9, 7.1], [0.5, 7.35], [0.2, 7.5], [0.2, 7.6], [0.34, 7.72], [0.38, 7.9], [0.3, 8.1], [0.08, 8.22], [0.04, 8.5], [0, 8.52]);
  const metal: THREE.BufferGeometry[] = [plain(lathe([[5.16, -0.12], [5.16, 0.74], [5.24, 0.78], [5.24, 0.86], [5.05, 0.88]], 96, 0.4), [0.13, 0.15, 0.14]), plain(lathe(roof, 96, 0.4), copper)];
  for (let k = 0; k < 12; k++) {
    const a = ((k * 30) * Math.PI) / 180;
    const rib: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const r = 5.1 * (1 - i / 14) + 0.72 * (i / 14);
      rib.push(new THREE.Vector3(r * Math.cos(a), 4.47 + 1.95 * (1 - (r / 5.14) ** 2.3) ** 0.62, -r * Math.sin(a)));
    }
    metal.push(plain(pipe(rib, 0.045, 6), copper));
  }
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  metal.push(plain(pipe([v(0, 8.4, 0), v(0.05, 10.1, 0.02), v(0.16, 10.9, 0.05)], (t) => 0.035 - 0.022 * t, 6), iron));
  // The vane is a whale.
  const whale = new THREE.Shape();
  whale.moveTo(-0.85, 0.02);
  whale.bezierCurveTo(-0.8, 0.34, -0.2, 0.36, 0.25, 0.16);
  whale.bezierCurveTo(0.5, 0.06, 0.66, 0.08, 0.78, 0.2);
  whale.lineTo(1.02, 0.34);
  whale.lineTo(0.93, 0.1);
  whale.lineTo(1.05, -0.12);
  whale.lineTo(0.78, -0.02);
  whale.bezierCurveTo(0.4, -0.14, -0.1, -0.24, -0.5, -0.2);
  whale.bezierCurveTo(-0.75, -0.18, -0.86, -0.1, -0.85, 0.02);
  const vane = new THREE.ExtrudeGeometry(whale, { depth: 0.03, bevelEnabled: false });
  vane.deleteAttribute("uv");
  vane.rotateY(0.7);
  vane.translate(0.06, 9.5, 0.0);
  metal.push(plain(merge([indexed(vane)]), [0.2, 0.36, 0.28]));

  // Gallery rail.
  for (const [y, r] of [[1.0, 0.032], [0.55, 0.018], [0.12, 0.018]] as const) {
    const loop: THREE.Vector3[] = [];
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const sag = 1 + 0.012 * Math.sin(a * 7) * Math.sin(a * 3 + 1);
      loop.push(v(GALLERY_R * sag * Math.cos(a), y - 0.1 + 0.02 * Math.sin(a * 5), -GALLERY_R * sag * Math.sin(a)));
    }
    metal.push(plain(pipe(loop, (t) => r * (1 + 0.5 * noise(t * 90, y * 7)), 7, true), iron));
  }
  for (let k = 0; k < 36; k++) {
    const p = polar(GALLERY_R, k * 10 + 5);
    metal.push(plain(pipe([v(p.x, -0.12, p.z), v(p.x, 0.4, p.z), v(p.x, k % 3 === 0 ? 1.06 : 0.9, p.z)], (t) => (k % 3 === 0 ? 0.034 : 0.013) * (1 + 0.5 * noise(t * 8, k)), 7), iron));
    if (k % 3 === 0) {
      const ball = lathe([[0, -0.06], [0.05, -0.03], [0.06, 0], [0.05, 0.03], [0, 0.06]], 12, 2);
      ball.translate(p.x, 1.08, p.z);
      metal.push(plain(ball, iron));
    }
  }
  list.push(new THREE.Mesh(merge(metal), seaMaterial({ map: assets.texture("tex/rock_c"), detail: assets.texture("tex/rock_n"), wrap: 1.1, bump: 1.3, colour: [3.4, 3.1, 2.9], silt: 0.35, crust: 1.0, shine: 0.10, glow: [0.01, 0.10, 0.09] })));
  for (const m of list) m.frustumCulled = false;
  return list;
}

export function indexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}

/** The far side of everything: open water. */
function openWater(): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(380, 48, 32),
    new THREE.ShaderMaterial({
      name: "open water",
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `varying vec3 vPos; void main() { vPos = position + vec3(cameraPosition.x, cameraPosition.y, cameraPosition.z); gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPos;
        ${NOISE}
        ${BEAMS}
        ${WATER}
        void main() { gl_FragColor = vec4(throughWater(vec3(0.0), vPos), 1.0); }
      `,
      uniforms: uniforms({}),
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

export function land(assets: Assets): THREE.Group {
  const group = new THREE.Group();
  group.add(ground(assets), ...rocks(assets), ...tower(assets), openWater());
  return group;
}

