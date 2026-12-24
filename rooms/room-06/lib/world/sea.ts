import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { polar, SEA, seaUniforms, seeded, smoothstep } from "./shared";

// --- Sea floor ---------------------------------------------------------------

const lattice = (() => {
  const random = seeded(1911);
  return Float32Array.from({ length: 256 * 256 }, random);
})();
function valueNoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number) => lattice[((j & 255) << 8) | (i & 255)];
  return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
}
const fractal = (x: number, y: number) =>
  valueNoise(x, y) * 0.55 + valueNoise(x * 2.1 + 9, y * 2.1) * 0.27 + valueNoise(x * 4.3, y * 4.3 + 5) * 0.18;

export const WRECK = { bearing: 101, distance: 43 };
export const HOTEL = { bearing: 204, distance: 50 };
const flats = [
  { p: polar(WRECK.distance, WRECK.bearing), r: 26, y: -6.8 },
  { p: polar(HOTEL.distance, HOTEL.bearing), r: 24, y: -6.4 },
];

/** Height of the sea floor. The tower stands in it up to its neck. */
export function floorHeight(x: number, z: number) {
  const r = Math.hypot(x, z);
  let y = -6.6 + (fractal(x * 0.045 + 40, z * 0.045 + 11) - 0.5) * (2.2 + r * 0.05);
  y += Math.pow(fractal(x * 0.018 + 3, z * 0.018 + 70), 2.2) * 34 * smoothstep(45, 120, r);
  for (const flat of flats) {
    const k = smoothstep(flat.r, flat.r * 0.5, Math.hypot(x - flat.p.x, z - flat.p.z));
    y = y * (1 - k) + (flat.y + (y + 6.6) * 0.15) * k;
  }
  return y - 0.9 * Math.exp(-Math.pow((r - 7) / 2.4, 2));
}

// --- One material for everything solid in the sea ------------------------------

type SolidOptions = { map?: THREE.Texture; bump?: THREE.Texture; tile?: number; sway?: number; glow?: number; side?: THREE.Side; triplanar?: boolean };

/** Reads `color` (tint), `aGlow` (rgb light of its own) and `aSway` (0 rooted, 1 free). */
export function solidMaterial(options: SolidOptions = {}) {
  return new THREE.ShaderMaterial({
    side: options.side ?? THREE.FrontSide,
    vertexColors: true,
    defines: { ...(options.map && { MAP: 1 }), TILE: (options.tile ?? 0.25).toFixed(4), SWAY: (options.sway ?? 0).toFixed(3), GLOW: (options.glow ?? 1).toFixed(2) },
    uniforms: { ...seaUniforms, map: { value: options.map ?? null }, bump: { value: options.bump ?? null } },
    vertexShader: /* glsl */ `
      ${SEA}
      attribute vec3 aGlow; attribute float aSway;
      #ifdef USE_INSTANCING
      attribute vec4 aInst;   // glow colour, phase
      #endif
      varying vec3 vW, vN, vC, vG;
      void main() {
        mat4 m = modelMatrix; vC = color.rgb; vG = aGlow; float phase = 0.;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix; vG *= aInst.rgb; phase = aInst.a;
        #endif
        vec4 w = m * vec4(position, 1.);
        float s = SWAY * aSway * length(m[1].xyz);
        w.x += s * (sin(uTime * .63 + phase + w.y * 2.1) + .4 * sin(uTime * 1.31 + phase * 2. + position.x * 9.));
        w.z += s * (cos(uTime * .52 + phase * 1.7 + w.y * 1.8) + .4 * sin(uTime * 1.13 + position.z * 9.));
        w.xyz += normalize(w.xyz) * shockAt(w.xyz) * aSway * .5;
        #ifdef USE_INSTANCING
        vG *= .55 + .45 * sin(uTime * (.5 + fract(phase) * .7) + phase * 6.);
        #endif
        vW = w.xyz; vN = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${SEA}
      uniform sampler2D map, bump;
      varying vec3 vW, vN, vC, vG;
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.), c = vC;
        #ifdef MAP
          vec3 k = pow(abs(n), vec3(4.)); k /= k.x + k.y + k.z;
          vec2 a = vW.zy * TILE, b = vW.xz * TILE, d = vW.xy * TILE;
          c *= (texture2D(map, a).rgb * k.x + texture2D(map, b).rgb * k.y + texture2D(map, d).rgb * k.z) * 1.7;
          vec3 t = (texture2D(bump, a).xyz * k.x + texture2D(bump, b).xyz * k.y + texture2D(bump, d).xyz * k.z) * 2. - 1.;
          n = normalize(n + (k.x * vec3(0., t.y, t.x) + k.y * vec3(t.x, 0., -t.y) + k.z * vec3(t.x, t.y, 0.)) * .9);
        #endif
        vec3 l = c * c * seaLight(vW, n) * 1.9;
        l += vG * vG * uLife * GLOW * (.35 + .65 * uDark);
        gl_FragColor = vec4(fogged(l, vW), 1.);
      }`,
  });
}

/** Gives a geometry the attributes `solidMaterial` reads. */
export function paintGeometry(
  g: THREE.BufferGeometry,
  tint: (p: THREE.Vector3) => [number, number, number],
  glow: (p: THREE.Vector3) => [number, number, number] = () => [0, 0, 0],
  sway: (p: THREE.Vector3) => number = () => 0,
) {
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3), glows = new Float32Array(n * 3), sways = new Float32Array(n);
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, i);
    colors.set(tint(p), i * 3);
    glows.set(glow(p), i * 3);
    sways[i] = sway(p);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.setAttribute("aGlow", new THREE.BufferAttribute(glows, 3));
  g.setAttribute("aSway", new THREE.BufferAttribute(sways, 1));
  g.deleteAttribute("uv");
  return g;
}

function seaFloor(map: THREE.Texture, bump: THREE.Texture) {
  const rings = 110, sectors = 168;
  const position = new Float32Array((rings + 1) * (sectors + 1) * 3);
  const index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const r = 5.2 + 150 * Math.pow(i / rings, 2.3);
    for (let j = 0; j <= sectors; j++) {
      const p = polar(r, (j / sectors) * 360);
      position.set([p.x, floorHeight(p.x, p.z), p.z], (i * (sectors + 1) + j) * 3);
      if (i < rings && j < sectors) {
        const a = i * (sectors + 1) + j, b = a + sectors + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  paintGeometry(g, () => [0.86, 0.84, 0.8]);
  return new THREE.Mesh(g, solidMaterial({ map, bump, tile: 0.16 }));
}

// --- Things that grow ----------------------------------------------------------

function anemone(random: () => number) {
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.LatheGeometry([[0.0, 0], [0.42, 0], [0.34, 0.12], [0.26, 0.4], [0.3, 0.6], [0.4, 0.72], [0.2, 0.74], [0, 0.66]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
  parts.push(paintGeometry(stem, (p) => [0.5 + p.y * 0.2, 0.3, 0.32], () => [0.05, 0.05, 0.05], (p) => p.y * 0.3));
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, r = 0.14 + 0.24 * Math.sqrt(i / 26), lean = 0.35 + r * 1.9, h = 0.55 + random() * 0.4;
    const curve = new THREE.CatmullRomCurve3([0, 0.33, 0.66, 1].map((t) => new THREE.Vector3(Math.cos(a) * (r + lean * h * t * t * 0.9), 0.7 + h * t * (1 - 0.25 * t * lean), Math.sin(a) * (r + lean * h * t * t * 0.9))));
    const g = new THREE.TubeGeometry(curve, 6, 0.028, 5);
    parts.push(paintGeometry(g, () => [0.72, 0.62, 0.6], (p) => { const t = Math.min(1, Math.max(0, (p.y - 0.75) / 0.6)); return [t * t, t * t, t * t]; }, (p) => 0.2 + Math.max(0, p.y - 0.7)));
  }
  return mergeGeometries(parts);
}

function tubeSponge(random: () => number) {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const h = 0.6 + random() * 0.9, r = 0.09 + random() * 0.07, a = random() * 6.28, d = 0.08 + random() * 0.22;
    const g = new THREE.LatheGeometry([[r * 0.6, 0], [r * 0.85, h * 0.3], [r, h * 0.8], [r * 1.12, h], [r * 0.86, h * 1.01], [r * 0.7, h * 0.8], [r * 0.4, h * 0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
    g.rotateZ((random() - 0.5) * 0.5);
    g.translate(Math.cos(a) * d, 0, Math.sin(a) * d);
    parts.push(paintGeometry(g, (p) => [0.72, 0.56 + p.y * 0.1, 0.36], (p) => { const t = Math.max(0, p.y / h - 0.72) * 2.2; return [t, t, t]; }, (p) => p.y * 0.12));
  }
  return mergeGeometries(parts);
}

function seaPen() {
  const parts: THREE.BufferGeometry[] = [paintGeometry(new THREE.CylinderGeometry(0.012, 0.03, 1.6, 6, 8).translate(0, 0.8, 0), () => [0.8, 0.7, 0.6], () => [0.1, 0.1, 0.1], (p) => p.y * p.y * 0.35)];
  for (let i = 0; i < 26; i++)
    for (const s of [-1, 1]) {
      const y = 0.45 + i * 0.044, l = 0.34 * Math.sin(((i + 2) / 29) * Math.PI);
      const g = new THREE.PlaneGeometry(l, 0.035, 5, 1).translate((s * l) / 2, 0, 0);
      const pos = g.attributes.position;
      for (let k = 0; k < pos.count; k++) { const x = Math.abs(pos.getX(k)); pos.setY(k, pos.getY(k) + y + x * 0.6); pos.setZ(k, x * x * 0.9); }
      g.computeVertexNormals();
      parts.push(paintGeometry(g, () => [0.85, 0.6, 0.55], (p) => { const t = Math.abs(p.x) / 0.34; return [t, t, t]; }, (p) => p.y * p.y * 0.35 + Math.abs(p.x) * 0.3));
    }
  return mergeGeometries(parts);
}

function rock(random: () => number) {
  const g = new THREE.IcosahedronGeometry(1, 4);
  const pos = g.attributes.position, o = random() * 100;
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i);
    const k = 0.62 + 0.55 * fractal(p.x * 1.4 + o, p.y * 1.4 + p.z * 1.7) + 0.16 * Math.abs(fractal(p.z * 4 + o, p.x * 4 + p.y * 3) - 0.5);
    pos.setXYZ(i, p.x * k * 1.25, p.y * k * 0.8, p.z * k);
  }
  g.computeVertexNormals();
  return paintGeometry(g, (p) => [0.62 + p.y * 0.2, 0.62 + p.y * 0.2, 0.6 + p.y * 0.18]);
}

const GLOWS: [number, number, number][] = [[0.25, 0.95, 1], [0.35, 1, 0.7], [0.62, 0.5, 1], [0.2, 0.7, 1], [1, 0.6, 0.28]];

type Spot = { p: THREE.Vector3; s: number; up?: THREE.Vector3 };
function scatter(g: THREE.BufferGeometry, material: THREE.Material, spots: Spot[], random: () => number, tilt = 0.15) {
  const mesh = new THREE.InstancedMesh(g, material, spots.length);
  const inst = new Float32Array(spots.length * 4), q = new THREE.Quaternion(), e = new THREE.Euler(), m = new THREE.Matrix4();
  spots.forEach(({ p, s }, i) => {
    q.setFromEuler(e.set((random() - 0.5) * tilt * 2, random() * 6.28, (random() - 0.5) * tilt * 2));
    mesh.setMatrixAt(i, m.compose(p, q, new THREE.Vector3(s, s * (0.85 + random() * 0.3), s)));
    inst.set([...GLOWS[Math.min(4, Math.floor(random() * 4.2))], random() * 20], i * 4);
  });
  g.setAttribute("aInst", new THREE.InstancedBufferAttribute(inst, 4));
  mesh.frustumCulled = false;
  return mesh;
}

function garden(textures: Record<string, THREE.Texture>) {
  const random = seeded(77), group = new THREE.Group();
  const soft = solidMaterial({ sway: 0.16, glow: 1.5, side: THREE.DoubleSide });
  const ledge = (n: number, s0: number, s1: number, r0 = 5.42, r1 = 5.95): Spot[] =>
    Array.from({ length: n }, () => ({ p: polar(r0 + random() * (r1 - r0), -36 + random() * 252, 0.76), s: s0 + random() * (s1 - s0) }));
  const ground = (n: number, s0: number, s1: number, near: number, far: number): Spot[] =>
    Array.from({ length: n }, () => {
      const p = polar(near + Math.pow(random(), 1.7) * (far - near), random() * 360);
      return { p: p.setY(floorHeight(p.x, p.z) - 0.05), s: s0 + random() * random() * (s1 - s0) };
    });
  group.add(
    scatter(anemone(random), soft, [...ledge(46, 0.09, 0.24), ...ground(60, 0.5, 1.3, 8, 34)], random),
    scatter(tubeSponge(random), soft, [...ledge(20, 0.16, 0.42), ...ground(70, 0.8, 2.6, 8, 48)], random),
    scatter(seaPen(), soft, [...ledge(14, 0.25, 0.5, 5.6), ...ground(80, 0.9, 2.4, 9, 45)], random, 0.1),
  );
  const stone = solidMaterial({ map: textures.crust, bump: textures.crust_n, tile: 0.35 });
  group.add(
    scatter(rock(random), stone, ground(60, 0.5, 3.4, 9, 60), random, 0.5),
    scatter(rock(random), stone, ground(50, 0.3, 2.2, 8.5, 40), random, 0.5),
  );
  return group;
}

function backdrop() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(175, 32, 24), new THREE.ShaderMaterial({
    uniforms: seaUniforms, side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `${SEA} varying vec3 vD; void main() { gl_FragColor = vec4(water(normalize(vD)) + shafts(vD), 1.); }`,
  }));
  mesh.renderOrder = 9; // last of the solid things: only where nothing else is
  return mesh;
}

// --- Marine snow ------------------------------------------------------------------

function snow() {
  const n = 6500, random = seeded(5), g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, random), 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(Float32Array.from({ length: n }, () => 0.4 + Math.pow(random(), 5) * 2.4), 1));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { ...seaUniforms, uPixels: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${SEA}
      attribute float aSize; uniform float uPixels; varying vec3 vC;
      void main() {
        vec3 box = vec3(52., 26., 52.);
        vec3 p = position * box + vec3(uTime * .11, -uTime * .16 * (.6 + aSize * .3), uTime * .05);
        p += vec3(sin(uTime * .3 + position.y * 40.), 0., cos(uTime * .26 + position.x * 40.)) * .3;
        p = mod(p - uCam + box * .5, box) - box * .5 + uCam;
        p += normalize(p) * shockAt(p) * .9;
        float r = length(p.xz); float d = length(p - uCam);
        float hide = step(5.5, r) * smoothstep(26., 14., d);
        vec3 light = vec3(.010, .045, .06) * mix(1., .6, uDark) + LAMPLIGHT * (beamAt(p) * .85 + uLamp * .10 * exp(-(r - 5.) * .30)) + uVisitorColor * uVisitor.w * .5 / (4. + dot(p - uVisitor.xyz, p - uVisitor.xyz) * .2);
        float spark = step(.988, hash(position * 91.)) * uLife * uDark * pow(.5 + .5 * sin(uTime * .8 + position.x * 300.), 12.);
        light += vec3(.2, .9, 1.) * (spark * 2.5 + shockAt(p) * .8);
        vC = light * hide * 1.7;
        vec4 v = viewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp(aSize * uPixels * .022 / -v.z, 1., 26.);
      }`,
    fragmentShader: `varying vec3 vC; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * smoothstep(1., .15, r), 1.); }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 21;
  return points;
}

// --- Swimmers -----------------------------------------------------------------------

function fish() {
  const body = new THREE.SphereGeometry(1, 14, 10), pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), taper = Math.pow(Math.max(0, 1 - Math.pow((x + 0.15) * 0.86, 2)), 0.6) * (x < 0 ? 1 + x * 0.55 : 1);
    pos.setXYZ(i, x, pos.getY(i) * 0.34 * (0.5 + taper * 0.6), pos.getZ(i) * 0.15 * (0.5 + taper * 0.6));
  }
  body.computeVertexNormals();
  const fin = (pts: number[][]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts.flat(), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    return g;
  };
  body.deleteAttribute("uv");
  const g = mergeGeometries([body, fin([[-0.86, 0, 0], [-1.42, 0.34, 0], [-1.24, 0, 0], [-1.42, -0.34, 0]]), fin([[0.15, 0.26, 0], [-0.1, 0.5, 0], [-0.45, 0.42, 0], [-0.4, 0.2, 0]]), fin([[0.0, -0.24, 0], [-0.2, -0.44, 0], [-0.42, -0.36, 0], [-0.38, -0.18, 0]])]);
  const count = 300, random = seeded(9);
  const mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
    uniforms: seaUniforms, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      ${SEA}
      attribute vec4 aFish, aWay; varying vec3 vW, vN, vP; varying float vK;
      // A school swims as one long, loose thought around the tower.
      vec3 way(float t) {
        float s = aWay.x; float a = t * (s < .5 ? .085 : -.06) + s * 3.1;
        float r = (s < .5 ? 10.5 : 17.) + 2.6 * sin(t * .11 + s * 5.);
        return vec3(cos(a) * r, (s < .5 ? 2.0 : .2) + 1.7 * sin(t * .17 + s * 2.), sin(a) * r);
      }
      void main() {
        float t = uTime + aFish.w * 9.;
        vec3 off = aFish.xyz * vec3(2.6, 1.3, 2.6); off += .5 * sin(uTime * .5 + aFish.zxy * 9.);
        float scare = clamp(uShock.y * 1.4, 0., 1.) + smoothstep(16., 7., length(way(t) - uVisitor.xyz)) * step(.02, uVisitor.w);
        off *= 1. + scare * 1.6;
        vec3 c = way(t) + off, c2 = way(t + .25) + off; c += normalize(c) * scare * 1.5; c2 += normalize(c2) * scare * 1.5;
        vec3 f = normalize(c2 - c), s = normalize(cross(f, vec3(0., 1., 0.))), u = cross(s, f);
        float wag = sin(uTime * (7. + scare * 9.) + aFish.w * 40. - position.x * 2.6) * .12 * smoothstep(.6, -1.4, position.x);
        vec3 p = position; p.z += wag; float k = aWay.y; vP = position; vK = aFish.w;
        mat3 m = mat3(f, u, s); vW = c + m * p * k; vN = m * normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${SEA}
      varying vec3 vW, vN, vP; varying float vK;
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1. : -1.), v = normalize(uCam - vW);
        vec3 c = mix(vec3(.42, .46, .5), vec3(.05, .08, .11), smoothstep(-.02, .22, vP.y)) ;
        vec3 l = c * seaLight(vW, n) * 1.5;
        l += LAMPLIGHT * beamAt(vW) * pow(max(0., dot(reflect(-v, n), normalize(vec3(0., LAMP_Y, 0.) - vW))), 6.) * 2.;
        float row = smoothstep(.035, .0, abs(vP.y + .09)) * smoothstep(.35, .5, abs(fract(vP.x * 5.) - .5) * 1.0 + .12) * step(-.8, vP.x) * step(vP.x, .75);
        l += vec3(.25, .85, 1.) * row * uLife * uDark * (1.2 + sin(uTime * 2. + vK * 30.));
        float eye = smoothstep(.075, .05, length(vP.xy - vec2(.66, .05))); l = mix(l, vec3(.01) + .35 * uLife * uDark * vec3(.4, 1., .8), eye);
        gl_FragColor = vec4(fogged(l, vW), 1.);
      }`,
  }), count);
  const a = new Float32Array(count * 4), b = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const d = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize().multiplyScalar(Math.cbrt(random()));
    a.set([d.x, d.y, d.z, random()], i * 4);
    b.set([i < 190 ? 0 : 1, 0.1 + random() * 0.09 + (i < 190 ? 0 : 0.1), 0, 0], i * 4);
  }
  g.setAttribute("aFish", new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute("aWay", new THREE.InstancedBufferAttribute(b, 4));
  mesh.frustumCulled = false;
  return mesh;
}

function jellies() {
  const parts: THREE.BufferGeometry[] = [];
  // aPart: 0 bell, 1 tentacle, 2 frilled arm. uv.y runs from the top of the bell to the tips.
  const tag = (g: THREE.BufferGeometry, part: number) => { g.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1)); parts.push(g); };
  const bell: THREE.Vector2[] = [];
  for (let i = 0; i <= 18; i++) { const t = i / 18, a = t * 1.75; bell.push(new THREE.Vector2(Math.sin(Math.min(a, 1.57)) * (a > 1.57 ? 1 - (a - 1.57) * 0.9 : 1) + 0.0001, Math.cos(a) * 0.82)); }
  tag(new THREE.LatheGeometry(bell, 32), 0);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, g = new THREE.PlaneGeometry(0.022, 1, 1, 26), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const t = 0.5 - p.getY(k), x = p.getX(k); p.setXYZ(k, Math.cos(a) * 0.93 - Math.sin(a) * x, -0.1 - t * (3 + (i % 3)), Math.sin(a) * 0.93 + Math.cos(a) * x); g.attributes.uv.setXY(k, i, t); }
    tag(g, 1);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4, g = new THREE.PlaneGeometry(0.34, 1, 6, 30), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const t = 0.5 - p.getY(k), x = p.getX(k) * (1 - t * 0.7), w = Math.sin(t * 26 + x * 20) * 0.07 * (0.3 + t); p.setXYZ(k, Math.cos(a) * (0.2 + w) - Math.sin(a) * x, 0.15 - t * 2.3, Math.sin(a) * (0.2 + w) + Math.cos(a) * x); g.attributes.uv.setXY(k, x, t); }
    tag(g, 2);
  }
  const g = mergeGeometries(parts), n = 15, random = seeded(23);
  const mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
    uniforms: seaUniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      ${SEA}
      attribute float aPart; attribute vec4 aHome, aLook; varying vec3 vW, vN, vC; varying vec2 vUv; varying float vPart;
      void main() {
        float ph = aHome.w * 6.283, beat = uTime * (.75 + aHome.w * .35) + ph, sq = pow(.5 + .5 * sin(beat), 2.);
        vec3 p = position;
        if (aPart < .5) { float rim = smoothstep(.7, -.2, p.y); p.xz *= 1. - .30 * sq * rim; p.y += .16 * sq * rim * .6 + .08 * sq; }
        else { float t = uv.y; p.xz *= 1. - .28 * pow(.5 + .5 * sin(beat - t * 1.2), 2.) * (1. - t * .6);
          p.x += sin(uTime * .55 + ph + t * 3.6 + uv.x * .7) * .42 * t * t; p.z += cos(uTime * .47 + ph + t * 3.1 + uv.x) * .42 * t * t; }
        float r = aHome.x, a = aHome.y + uTime * .012 * (aHome.w > .5 ? 1. : -1.);
        vec3 c = vec3(cos(a) * r, aHome.z + 1.5 * sin(uTime * .07 + ph) + .14 * sin(beat - .8), sin(a) * r);
        c += normalize(c) * (shockAt(c) * 1.4 + smoothstep(12., 5., length(c - uVisitor.xyz)) * 4. * step(.02, uVisitor.w));
        float tilt = .22 * sin(uTime * .09 + ph); mat3 R = mat3(cos(tilt), sin(tilt), 0., -sin(tilt), cos(tilt), 0., 0., 0., 1.);
        vW = c + R * p * aLook.w; vN = R * normal; vC = aLook.rgb; vUv = uv; vPart = aPart;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${SEA}
      varying vec3 vW, vN, vC; varying vec2 vUv; varying float vPart;
      void main() {
        vec3 v = normalize(uCam - vW), n = normalize(vN); float f = 1. - abs(dot(v, n)); float glow = uLife * (.25 + .75 * uDark);
        vec3 c; float a;
        if (vPart < .5) {
          float ribs = pow(.5 + .5 * cos(vUv.x * 6.283 * 16.), 6.), rim = smoothstep(.80, .93, vUv.y);
          c = vC * (.10 + f * f * .9 + ribs * .22 * vUv.y + rim * .9) ; a = .10 + .35 * f * f + .1 * rim;
        } else if (vPart < 1.5) { c = vC * (.55 + .6 * step(.8, fract(vUv.y * 22. - uTime * .4))) * (1. - vUv.y * .8); a = .15 * (1. - vUv.y); }
        else { c = mix(vC, vec3(1., .75, .85), .35) * .42 * (1. - vUv.y * .8); a = .16 * (1. - vUv.y); }
        vec3 l = c * (seaLight(vW, n) * 1.3 + glow * 1.15 + .035);
        vec3 d = vW - uCam; float t = exp(-max(0., length(d) - 4.) * .034);
        gl_FragColor = vec4(l * t, a * t);
      }`,
  }), n);
  const home = new Float32Array(n * 4), look = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    home.set([8.6 + Math.pow(random(), 1.4) * 17, (i / n) * 6.283 + random() * 0.5, 0.6 + random() * 4.6, random()], i * 4);
    look.set([...GLOWS[i % 4], 0.35 + random() * 0.55], i * 4);
  }
  g.setAttribute("aHome", new THREE.InstancedBufferAttribute(home, 4));
  g.setAttribute("aLook", new THREE.InstancedBufferAttribute(look, 4));
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  return mesh;
}

/** A colony forty metres long that drifts past like a lit-up street. */
function siphonophore() {
  const n = 900, g = new THREE.BufferGeometry(), t = new Float32Array(n * 3), random = seeded(3);
  for (let i = 0; i < n; i++) t.set([i / n, random(), random()], i * 3);
  g.setAttribute("position", new THREE.BufferAttribute(t, 3));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { ...seaUniforms, uPixels: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      ${SEA}
      uniform float uPixels; varying vec3 vC;
      void main() {
        float s = position.x, x = uTime * .010 - s * 2.6;
        float r = 12.5 + 2.4 * sin(x * 2.3 + uTime * .02) ;
        vec3 p = vec3(cos(x) * r, 3.4 + 1.8 * sin(x * 3.1 + 1.) + .5 * sin(s * 40. + uTime * .3), sin(x) * r);
        float a = position.y * 6.283 + s * 180.; float strand = step(.45, position.z);
        p += vec3(cos(a), -strand * 5. * position.y * position.y, sin(a)) * (.05 + .10 * strand);
        float d = length(p - uCam); float pulse = pow(.5 + .5 * sin(s * 46. - uTime * 1.7), 3.);
        vec3 c = mix(vec3(.18, .75, 1.), vec3(1., .42, .35), step(.93, fract(s * 61.)));
        vC = c * (.10 + pulse) * uLife * (.18 + .82 * uDark) * exp(-d * .035) * (1. - strand * .55) + LAMPLIGHT * beamAt(p) * .12;
        vec4 v = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = clamp(uPixels * (.075 - .04 * strand) / -v.z, 1., 40.);
      }`,
    fragmentShader: `varying vec3 vC; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * (smoothstep(1., 0., r) * .5 + smoothstep(.45, .1, r)), 1.); }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 13;
  return points;
}

/** Black smokers to the north-east: the only fire down here. */
function vents(textures: Record<string, THREE.Texture>) {
  const group = new THREE.Group(), random = seeded(31), chimneys: THREE.BufferGeometry[] = [], mouths: THREE.Vector3[] = [];
  const centre = polar(27, 57);
  for (let i = 0; i < 7; i++) {
    const x = centre.x + (random() - 0.5) * 11, z = centre.z + (random() - 0.5) * 9, h = 2.4 + random() * 4.6, y = floorHeight(x, z) - 0.4;
    const g = new THREE.CylinderGeometry(0.28, 0.95 + random() * 0.5, h, 18, 26, true), p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const v = p.getY(k) / h + 0.5, a = Math.atan2(p.getZ(k), p.getX(k)), q = 0.7 + 0.75 * fractal(Math.cos(a) * 1.6 + i * 9, Math.sin(a) * 1.6 + v * h * 1.3);
      p.setX(k, p.getX(k) * q + Math.sin(v * 3 + i) * 0.3 * v); p.setZ(k, p.getZ(k) * q);
    }
    g.computeVertexNormals();
    g.translate(x, y + h / 2, z);
    chimneys.push(paintGeometry(g, (v) => { const t = (v.y - y) / h; return [0.42 + t * 0.35, 0.40 + t * 0.16, 0.40]; }, (v) => { const t = smoothstep(0.86, 1, (v.y - y) / h); return [t * 1.5, t * 0.62, t * 0.16]; }));
    mouths.push(new THREE.Vector3(x + Math.sin(3 + i) * 0.3, y + h, z));
  }
  const stone = solidMaterial({ map: textures.crust, bump: textures.crust_n, tile: 0.5, glow: 5, side: THREE.DoubleSide });
  group.add(new THREE.Mesh(mergeGeometries(chimneys), stone));
  const n = 330, a = new Float32Array(n * 3), b = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const m = mouths[i % mouths.length]; a.set([m.x, m.y, m.z], i * 3); b.set([random(), random()], i * 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(a, 3));
  g.setAttribute("aLife", new THREE.BufferAttribute(b, 2));
  const smoke = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { ...seaUniforms, uPixels: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      ${SEA}
      attribute vec2 aLife; uniform float uPixels; varying vec4 vC;
      void main() {
        float t = fract(aLife.x + uTime * .055), h = t * 11.;
        vec3 p = position + vec3(sin(t * 7. + aLife.y * 6. + uTime * .2) * (.1 + t * 1.3) + t * t * 3., h, cos(t * 6. + aLife.y * 9.) * (.1 + t * 1.1));
        float fade = smoothstep(0., .04, t) * smoothstep(1., .3, t), f = exp(-max(0., length(p - uCam) - 4.) * .03);
        vec3 c = vec3(.004, .010, .013) + LAMPLIGHT * beamAt(p) * .16 + vec3(1.2, .38, .07) * exp(-t * 26.) * 1.2;
        vC = vec4(c * fade * f, fade * f * .42);
        vec4 v = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = min(uPixels * (.35 + t * 2.4) / -v.z, 190.);
      }`,
    fragmentShader: `varying vec4 vC; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vC * pow(smoothstep(1., 0., r), 1.5); }`,
  }));
  smoke.frustumCulled = false;
  smoke.renderOrder = 11;
  group.add(smoke);
  return group;
}

export function buildSea(textures: Record<string, THREE.Texture>) {
  const group = new THREE.Group();
  group.add(backdrop(), seaFloor(textures.seabed, textures.seabed_n), garden(textures), vents(textures), fish(), jellies(), siphonophore(), snow());
  group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m.material as THREE.Material).transparent && !m.renderOrder) m.renderOrder = 5; });
  const pixelUniforms: { value: number }[] = [];
  group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (m?.uniforms?.uPixels) pixelUniforms.push(m.uniforms.uPixels);
  });
  return {
    group,
    /** Points are sized in pixels, so they need to know the picture's height and zoom. */
    setPixels(value: number) { for (const u of pixelUniforms) u.value = value; },
  };
}
