// The Neighbour. About thirty metres long; most guests only ever meet one eye.
//
// Her own coordinates: +x towards the snout, +y up, +z the side she shows us.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { NOISE_GLSL, U, WATER_GLSL } from "./shared";
import { seeded } from "./textures";

// x, half height, half width, centre height
const PROFILE: [number, number, number, number][] = [
  [-25.6, 0.04, 0.04, 0.2],
  [-24, 0.45, 0.3, 0.2],
  [-20, 0.95, 0.72, 0.2],
  [-15, 1.75, 1.4, 0.15],
  [-10, 2.75, 2.25, 0.1],
  [-5, 3.5, 3.0, 0],
  [-1, 3.6, 3.25, 0],
  [1.5, 3.3, 3.0, 0],
  [2.8, 2.8, 2.5, -0.05],
  [4, 2.0, 1.8, -0.2],
  [4.8, 1.1, 0.98, -0.3],
  [5.2, 0.03, 0.03, -0.3],
];
const POWER = 2.25;

function profile(x: number) {
  let i = 0;
  while (i < PROFILE.length - 2 && x > PROFILE[i + 1][0]) i++;
  const p0 = PROFILE[Math.max(i - 1, 0)];
  const p1 = PROFILE[i];
  const p2 = PROFILE[i + 1];
  const p3 = PROFILE[Math.min(i + 2, PROFILE.length - 1)];
  const t = THREE.MathUtils.clamp((x - p1[0]) / (p2[0] - p1[0]), 0, 1);
  const at = (k: 1 | 2 | 3) => {
    // Hermite with slopes taken from the neighbours, so the outline has no kinks.
    const h = p2[0] - p1[0];
    const m1 = ((p2[k] - p0[k]) / (p2[0] - p0[0])) * h;
    const m2 = ((p3[k] - p1[k]) / (p3[0] - p1[0])) * h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[k] + (t3 - t2) * m2;
  };
  return { h: Math.max(at(1), 0.02), w: Math.max(at(2), 0.02), y: at(3) };
}

export const EYE = { x: 1.5, y: 0.15, radius: 1.22, halfWidth: 1.16, halfHeight: 0.8, z: 0 };
EYE.z = profile(EYE.x).w - EYE.radius - 0.02;

const SWIM_GLSL = /* glsl */ `
uniform float uSwimPhase;
uniform float uSwim;
vec3 swim(vec3 p) {
  float k = clamp((-p.x - 1.0) / 22.0, 0.0, 1.0);
  p.y += sin(p.x * 0.27 + uSwimPhase) * k * k * (0.5 + 2.6 * uSwim);
  return p;
}`;

export type NeighbourState = {
  open: number;
  pupil: number;
  swim: number;
  song: number;
  presence: number;
  /** How high the little reflected guest holds their arm. */
  wave: number;
};

const vertexSkin = /* glsl */ `
  uniform float uBulge;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vNormal;
  ${SWIM_GLSL}
  void main() {
    vec3 p = position;
    vLocal = position;
    if (uBulge > 0.0 && p.z > 1.0) {
      float r = length(vec2((p.x - ${EYE.x.toFixed(3)}) / ${EYE.halfWidth.toFixed(3)}, (p.y - ${EYE.y.toFixed(3)}) / ${(EYE.halfHeight * 1.1).toFixed(3)}));
      p += normal * (exp(-pow((r - 1.18) * 2.3, 2.0)) * 0.17 + exp(-pow((r - 1.85) * 2.6, 2.0)) * 0.08) * uBulge;
    }
    p = swim(p);
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const fragmentSkin = /* glsl */ `
  uniform float uTime;
  uniform float uLamp;
  uniform float uOpen;
  uniform float uSong;
  uniform float uPresence;
  uniform float uAperture;
  uniform float uFreckles;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vNormal;
  ${NOISE_GLSL}
  ${WATER_GLSL}

  // little lights scattered like constellations
  vec3 freckles(vec3 p, float scale, float rarity, float size) {
    vec3 q = p * scale;
    vec3 base = floor(q - 0.5);
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      vec3 cell = base + vec3(float(i & 1), float((i >> 1) & 1), float((i >> 2) & 1));
      vec3 h = hash33(cell);
      float pick = hash13(cell + 17.0);
      if (pick < rarity) continue;
      vec3 centre = cell + 0.5 + (h - 0.5) * 0.7;
      float d = length(q - centre) / (size * (0.45 + h.x));
      float twinkle = 0.62 + 0.38 * sin(uTime * (0.6 + h.y * 1.6) + h.z * 40.0);
      vec3 tint = h.z < 0.62 ? vec3(0.1, 0.9, 0.95) : (h.z < 0.86 ? vec3(0.2, 0.45, 1.0) : vec3(1.0, 0.75, 0.3));
      sum += tint * (smoothstep(1.0, 0.25, d) * 1.6 + exp(-d * d * 0.9) * 0.22) * twinkle;
    }
    return sum;
  }

  void main() {
    vec3 p = vLocal;
    vec2 e = vec2((p.x - ${EYE.x.toFixed(3)}) / ${EYE.halfWidth.toFixed(3)}, p.y - ${EYE.y.toFixed(3)});
    float ring = length(vec2(e.x, e.y / ${(EYE.halfHeight * 1.1).toFixed(3)}));
    if (uAperture > 0.5 && p.z > 1.0 && abs(e.x) < 1.0) {
      float lid = ${EYE.halfHeight.toFixed(3)} * uOpen * pow(1.0 - e.x * e.x, 0.8);
      float dy = e.y - 0.07 * e.x;
      if (dy < lid && dy > -lid * 0.85) discard;
    }

    float near = uAperture * smoothstep(3.2, 1.1, ring) * step(1.0, p.z);
    float warp = fbm3(p * 0.8);
    float folds = sin(ring * 17.0 + warp * 7.0) * near;
    float wrinkle = abs(fbm3(p * vec3(1.4, 3.2, 1.4) + warp) - 0.5);
    float pleat = smoothstep(-1.0, -2.0, p.y) * abs(sin(p.y * 11.0 + p.x * 0.35 + warp * 2.0));
    float bumps = vnoise(p * 7.0);
    float height = wrinkle * 0.16 + folds * 0.045 + pleat * 0.09 + bumps * 0.018;

    // bend the normal along the slope of the height field
    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    vec3 dpx = dFdx(vWorld);
    vec3 dpy = dFdy(vWorld);
    vec3 r1 = cross(dpy, n);
    vec3 r2 = cross(n, dpx);
    float det = dot(dpx, r1);
    n = normalize(abs(det) * n - sign(det) * (dFdx(height) * r1 + dFdy(height) * r2) * 1.4);

    vec3 v = normalize(cameraPosition - vWorld);
    float mottle = fbm3(p * 0.55 + 4.0);
    vec3 skin = mix(vec3(0.012, 0.028, 0.05), vec3(0.075, 0.12, 0.155), smoothstep(0.35, 0.75, mottle));
    skin = mix(skin, vec3(0.13, 0.17, 0.2), smoothstep(-0.8, -2.6, p.y));
    skin *= 0.55 + bumps * 0.35 + wrinkle * 1.3;
    skin *= 1.0 - near * smoothstep(0.2, -0.9, folds) * 0.45;

    vec3 toWindow = vec3(0.0, 1.9, -3.4) - vWorld;
    float close = 1.0 / (1.0 + dot(toWindow, toWindow) * 0.035);
    float key = max(dot(n, normalize(vec3(-0.25, 0.4, 0.88))), 0.0);
    vec3 keyColor = mix(vec3(0.22, 0.62, 1.0), vec3(1.5, 0.92, 0.52), uLamp);
    vec3 color = skin * keyColor * key * (0.55 + close * 3.2);
    color += skin * vec3(0.1, 0.35, 0.55) * (0.25 + 0.75 * max(n.y, 0.0));
    float wet = pow(max(dot(reflect(-v, n), normalize(vec3(-0.2, 0.5, 0.8))), 0.0), 26.0);
    color += keyColor * wet * 0.055 * (0.3 + close * 2.0);
    float rim = pow(1.0 - abs(dot(n, v)), 3.0);
    color += vec3(0.015, 0.13, 0.22) * rim;

    color = underwater(color, vWorld, 0.022);

    float patch_ = smoothstep(0.34, 0.66, vnoise(p * 0.45 + 2.0));
    float flank = exp(-pow((p.y + 0.75) * 1.1, 2.0)) + exp(-pow((p.y - 2.0) * 1.2, 2.0));
    vec3 light = freckles(p, 2.3, 0.8 - patch_ * 0.2 - flank * 0.12, 0.17) * (0.3 + patch_ + flank * 0.6);
    light += freckles(p, 6.5, 0.8, 0.14) * 0.4 * patch_;
    // the row of lamps along her side
    float row = length(vec2((fract(p.x * 0.75) - 0.5) / 0.75, p.y + 1.15 + sin(p.x * 0.4) * 0.15));
    light += vec3(0.15, 0.85, 1.0) * (smoothstep(0.13, 0.05, row) + exp(-row * row * 20.0) * 0.25) * (0.7 + 0.3 * sin(uTime * 2.0 - p.x * 1.4));
    // when she sings, waves of light run from head to tail
    float wave = pow(max(sin(p.x * 0.55 + uTime * 4.2), 0.0), 6.0);
    light *= 0.85 + uSong * (0.5 + wave * 3.0);
    light += vec3(0.02, 0.2, 0.3) * wave * uSong * patch_;
    light *= (1.0 - near * smoothstep(1.9, 1.0, ring) * 0.92) * uFreckles;
    color += light * (1.0 - waterFog(vWorld, 0.012));

    // the seam of a closed lid
    if (uAperture > 0.5 && p.z > 1.0) {
      float seam = smoothstep(0.05, 0.0, abs(e.y - 0.07 * e.x)) * smoothstep(1.05, 0.8, abs(e.x));
      color *= 1.0 - seam * 0.7 * (1.0 - smoothstep(0.0, 0.1, uOpen));
    }
    gl_FragColor = vec4(color * uPresence, 1.0);
  }`;

function loft() {
  const slices = 300;
  const around = 200;
  const positions: number[] = [];
  const indices: number[] = [];
  const x0 = PROFILE[0][0];
  const x1 = PROFILE[PROFILE.length - 1][0];
  for (let i = 0; i <= slices; i++) {
    // more slices near the head, where the eye is
    const s = i / slices;
    const x = x0 + (x1 - x0) * (1 - Math.pow(1 - s, 1.7));
    const { h, w, y } = profile(x);
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2;
      const c = Math.cos(a);
      const sin = Math.sin(a);
      positions.push(
        x,
        y + h * Math.sign(sin) * Math.pow(Math.abs(sin), 2 / POWER),
        w * Math.sign(c) * Math.pow(Math.abs(c), 2 / POWER),
      );
    }
  }
  const row = around + 1;
  for (let i = 0; i < slices; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * row + j;
      indices.push(a, a + row + 1, a + row, a, a + 1, a + row + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // make the normals face outward
  const normal = geometry.attributes.normal;
  const probe = Math.floor(slices / 2) * row;
  if (normal.getZ(probe) < 0) {
    for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
    geometry.setIndex(indices.reverse());
  }
  return geometry;
}

function sheet(nu: number, nv: number, fn: (u: number, v: number) => [number, number, number]) {
  const geometry = new THREE.PlaneGeometry(1, 1, nu, nv);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = fn(p.getX(i) + 0.5, p.getY(i) + 0.5);
    p.setXYZ(i, x, y, z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function fins() {
  const parts: THREE.BufferGeometry[] = [];
  // long pectoral fins, one on each side
  for (const side of [-1, 1]) {
    parts.push(
      sheet(40, 10, (u, v) => {
        const chord = 1.9 * Math.sin(Math.PI * Math.min(u * 0.85 + 0.12, 1)) * (1 - u * 0.45);
        return [
          -3.5 - u * 8.5 - (v - 0.5) * chord * 0.6 - Math.sin(u * 3) * 0.6,
          -2.4 - u * 3.4 + Math.sin(u * 2.4) * 1.1 + (v - 0.5) * chord,
          side * (2.45 + u * 2.6),
        ];
      }),
    );
  }
  // tail flukes
  for (const side of [-1, 1]) {
    parts.push(
      sheet(26, 10, (u, v) => {
        const chord = 2.6 * Math.pow(1 - u, 0.65) + 0.08;
        return [-24.4 - u * 3.6 - (v - 0.5) * chord, 0.2 + Math.sin(u * 2.6) * 0.35, side * u * 5.6];
      }),
    );
  }
  // a frilled sail along her back
  parts.push(
    sheet(90, 6, (u, v) => {
      const x = -4 - u * 17;
      const { h, y } = profile(x);
      const tall = Math.sin(Math.PI * u) * 1.7 * (0.72 + 0.28 * Math.abs(Math.sin(u * 40)));
      return [x - v * v * 1.1, y + h - 0.12 + v * tall, Math.sin(u * 26) * 0.12 * v];
    }),
  );
  return mergeGeometries(parts)!;
}

function whiskers() {
  const rnd = seeded(31);
  const tubes: THREE.BufferGeometry[] = [];
  const bulbs: number[] = [];
  for (let i = 0; i < 16; i++) {
    const x = 4.4 - i * 0.36;
    const side = i % 2 ? 1 : -1;
    const { h, w, y } = profile(x);
    const from = new THREE.Vector3(x, y - h * 0.86, side * w * 0.5);
    const length = 1.6 + rnd() * 2.8;
    const curve = new THREE.CubicBezierCurve3(
      from,
      from.clone().add(new THREE.Vector3(-0.2, -length * 0.45, side * 0.3)),
      from.clone().add(new THREE.Vector3(-0.9 - rnd(), -length * 0.8, side * 0.2)),
      from.clone().add(new THREE.Vector3(-1.3 - rnd() * 1.2, -length * (0.75 + rnd() * 0.3), side * rnd() * 0.5)),
    );
    tubes.push(new THREE.TubeGeometry(curve, 24, 0.035, 6, false));
    bulbs.push(...curve.getPoint(1).toArray());
    for (const t of [0.55, 0.8]) bulbs.push(...curve.getPoint(t).toArray());
  }
  return { tubes: mergeGeometries(tubes)!, bulbs };
}

const eyeFragment = /* glsl */ `
  uniform float uTime;
  uniform float uLamp;
  uniform float uOpen;
  uniform float uPupil;
  uniform float uSong;
  uniform float uWave;
  uniform float uPresence;
  uniform vec3 uCenter;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vNormal;
  ${NOISE_GLSL}
  ${WATER_GLSL}
  void main() {
    vec3 d = normalize(vLocal);
    vec2 q = vec2(d.x, d.y * 1.12);
    float r = d.z > 0.0 ? asin(min(length(q), 1.0)) : 2.0;
    float a = atan(d.y, d.x);
    vec2 c = vec2(cos(a), sin(a));
    const float IRIS = 0.56;

    vec3 color;
    // white of the eye, which in her is nearly black
    float veins = pow(1.0 - abs(fbm3(d * 7.0) - 0.5) * 2.0, 9.0);
    color = mix(vec3(0.012, 0.03, 0.036), vec3(0.075, 0.035, 0.032), veins * 0.8);
    color += vec3(0.02, 0.07, 0.07) * smoothstep(IRIS + 0.3, IRIS, r);

    if (r < IRIS + 0.02) {
      float pupil = uPupil * (1.0 + 0.05 * vnoise(vec3(c * 9.0, uTime * 0.6)));
      float t = clamp((r - pupil) / (IRIS - pupil), 0.0, 1.0);
      float warp = vnoise(vec3(c * 5.0, r * 9.0)) * 0.5;
      float fine = vnoise(vec3(c * 34.0 + warp * 3.0, r * 5.0));
      float coarse = vnoise(vec3(c * 13.0, r * 11.0 + warp));
      vec3 gold = vec3(1.15, 0.66, 0.1);
      vec3 amber = vec3(0.56, 0.17, 0.012);
      vec3 sea = vec3(0.015, 0.3, 0.3);
      vec3 iris = mix(gold, amber, smoothstep(0.08, 0.55, t));
      iris = mix(iris, sea, smoothstep(0.52, 0.9, t + (coarse - 0.5) * 0.35));
      iris *= 0.22 + fine * 0.95 + coarse * 0.45;
      // the ragged collar around the pupil
      iris += vec3(1.2, 0.78, 0.22) * exp(-pow((t - 0.2 - (coarse - 0.5) * 0.16) * 11.0, 2.0)) * (0.35 + fine);
      // gold dust
      iris += vec3(1.2, 0.9, 0.35) * step(0.93, vnoise(vec3(q * 46.0, 2.0))) * (1.0 - t);
      iris *= 1.0 - smoothstep(0.8, 1.0, t) * 0.85;
      iris *= 0.5 + uSong * 0.22 * (0.5 + 0.5 * sin(t * 9.0 - uTime * 6.0));
      color = mix(iris, color, smoothstep(IRIS - 0.015, IRIS + 0.02, r));
      color = mix(vec3(0.001, 0.002, 0.004), color, smoothstep(pupil - 0.012, pupil + 0.016, r));
    }

    // shadow cast by the lids
    float yy = vWorld.y - uCenter.y;
    float xx = clamp((vWorld.x - uCenter.x) / ${EYE.halfWidth.toFixed(3)}, -1.0, 1.0);
    float lid = ${EYE.halfHeight.toFixed(3)} * uOpen * pow(1.0 - xx * xx, 0.8);
    float shade = smoothstep(lid + 0.05, lid - 0.42, yy) * smoothstep(-lid * 0.85 - 0.02, -lid * 0.85 + 0.25, yy);
    color *= 0.12 + 0.88 * shade;

    // the wet surface: our porthole and lamps, mirrored
    vec3 n = normalize(vNormal);
    vec3 v = normalize(cameraPosition - vWorld);
    vec3 m = reflect(-v, n);
    vec3 toWindow = normalize(vec3(0.0, 1.9, -3.2) - vWorld);
    float aim = dot(m, toWindow);
    // our porthole, mirrored in her eye, with someone standing in it
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toWindow));
    vec2 p = vec2(dot(m, side), dot(m, cross(toWindow, side))) / 0.36;
    float facing = step(0.0, aim);
    float head = length(p - vec2(0.0, 0.0)) - 0.21;
    float torso = (length((p - vec2(0.0, -0.8)) / vec2(0.52, 0.6)) - 1.0) * 0.52;
    vec2 shoulder = vec2(0.28, -0.42);
    vec2 reach = vec2(0.26 + sin(uTime * 10.0) * 0.2, 0.66) * uWave;
    float along = clamp(dot(p - shoulder, reach) / max(dot(reach, reach), 1e-4), 0.0, 1.0);
    float arm = min(length(p - shoulder - reach * along) - 0.08, length(p - shoulder - reach) - 0.12);
    float you = 1.0 - smoothstep(-0.02, 0.04, min(min(head, torso), mix(1.0, arm, step(0.01, uWave))));
    vec3 behind = mix(vec3(0.045, 0.2, 0.3), vec3(0.42, 0.26, 0.11), uLamp);
    color += behind * smoothstep(1.0, 0.9, length(p)) * facing * (1.0 - you * 0.94);
    color += mix(vec3(0.1, 0.5, 0.8), vec3(1.0, 0.65, 0.3), uLamp) * exp(-pow((length(p) - 1.0) * 13.0, 2.0)) * 0.42 * facing;
    color += vec3(1.0, 0.95, 0.85) * pow(max(dot(m, normalize(vec3(-0.34, 0.42, 0.84))), 0.0), 380.0) * 2.4;
    color += vec3(0.6, 0.9, 1.0) * pow(max(dot(m, normalize(vec3(0.42, -0.12, 0.9))), 0.0), 1400.0) * 1.6;
    color += vec3(0.02, 0.09, 0.14) * pow(1.0 - max(dot(n, v), 0.0), 2.0);
    gl_FragColor = vec4(underwater(color, vWorld, 0.022) * uPresence, 1.0);
  }`;

/** A fleshy rim that follows the edge of each eyelid. */
function lidRim(uniforms: Record<string, THREE.IUniform>) {
  const nu = 80;
  const nv = 12;
  const data: number[] = [];
  const index: number[] = [];
  for (const side of [1, -1]) {
    const base = data.length / 3;
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) data.push((i / nu) * 2 - 1, (j / nv) * Math.PI * 2, side);
    }
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nv; j++) {
        const a = base + i * (nv + 1) + j;
        index.push(a, a + nv + 1, a + 1, a + 1, a + nv + 1, a + nv + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
  geometry.setIndex(index);
  // local quadratic fit of her half width, to lay the rim on the skin
  const w0 = profile(EYE.x).w;
  const wa = profile(EYE.x - EYE.halfWidth).w;
  const wb = profile(EYE.x + EYE.halfWidth).w;
  const b = (wb - wa) / (2 * EYE.halfWidth);
  const c = (wb + wa - 2 * w0) / (2 * EYE.halfWidth ** 2);
  const { h, y } = profile(EYE.x);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: {
        ...uniforms,
        uFit: { value: new THREE.Vector3(w0, b, c) },
        uBody: { value: new THREE.Vector2(h, y) },
      },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uOpen;
        uniform vec3 uFit;
        uniform vec2 uBody;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying vec2 vEdge;
        vec3 edge(float u, float side) {
          float x = ${EYE.x.toFixed(3)} + u * ${EYE.halfWidth.toFixed(3)};
          float open = ${EYE.halfHeight.toFixed(3)} * uOpen * pow(max(1.0 - u * u, 0.0), 0.8);
          float y = ${EYE.y.toFixed(3)} + 0.07 * u + (side > 0.0 ? open : -open * 0.85);
          float dx = u * ${EYE.halfWidth.toFixed(3)};
          float w = uFit.x + uFit.y * dx + uFit.z * dx * dx;
          float t = min(abs((y - uBody.y) / uBody.x), 0.99);
          return vec3(x, y, w * pow(1.0 - pow(t, ${POWER.toFixed(2)}), ${(1 / POWER).toFixed(4)}) + 0.07);
        }
        void main() {
          float u = position.x;
          vec3 centre = edge(u, position.z);
          vec3 tangent = normalize(edge(min(u + 0.01, 1.0), position.z) - edge(max(u - 0.01, -1.0), position.z));
          vec3 across = normalize(cross(tangent, vec3(0.0, 0.0, 1.0)));
          vec3 out_ = cross(across, tangent);
          vec3 normal_ = across * cos(position.y) + out_ * sin(position.y);
          float radius = (position.z > 0.0 ? 0.11 : 0.075) * (1.0 - 0.5 * u * u);
          vec4 world = modelMatrix * vec4(centre + normal_ * radius, 1.0);
          vWorld = world.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal_);
          vEdge = vec2(u, position.y);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uLamp;
        uniform float uPresence;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying vec2 vEdge;
        ${NOISE_GLSL}
        ${WATER_GLSL}
        void main() {
          vec3 n = normalize(vNormal);
          vec3 v = normalize(cameraPosition - vWorld);
          float grain = fbm3(vWorld * 6.0);
          vec3 skin = vec3(0.04, 0.07, 0.095) * (0.5 + grain);
          vec3 keyColor = mix(vec3(0.22, 0.62, 1.0), vec3(1.5, 0.92, 0.52), uLamp);
          vec3 color = skin * keyColor * max(dot(n, normalize(vec3(-0.25, 0.4, 0.88))), 0.0) * 2.4;
          color += skin * vec3(0.1, 0.35, 0.55) * (0.4 + 0.6 * max(n.y, 0.0));
          color += vec3(0.015, 0.11, 0.18) * pow(1.0 - abs(dot(n, v)), 3.0);
          gl_FragColor = vec4(underwater(color, vWorld, 0.022) * uPresence, 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

export function createNeighbour() {
  const shared = {
    uTime: U.time,
    uLamp: U.lamp,
    uOpen: { value: 0 },
    uPupil: { value: 0.25 },
    uSong: { value: 0 },
    uWave: { value: 0 },
    uSwim: { value: 0.1 },
    uSwimPhase: { value: 0 },
    uPresence: { value: 1 },
    uCenter: { value: new THREE.Vector3() },
  };
  const skin = (bulge: number, aperture: number, freckles: number, side: THREE.Side) =>
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uBulge: { value: bulge }, uAperture: { value: aperture }, uFreckles: { value: freckles } },
      vertexShader: vertexSkin,
      fragmentShader: fragmentSkin,
      side,
    });

  const group = new THREE.Group();
  const body = new THREE.Mesh(loft(), skin(1, 1, 1, THREE.FrontSide));
  const finMesh = new THREE.Mesh(fins(), skin(0, 0, 0.8, THREE.DoubleSide));
  const hair = whiskers();
  const whiskerMesh = new THREE.Mesh(hair.tubes, skin(0, 0, 0.3, THREE.FrontSide));
  const bulbGeometry = new THREE.BufferGeometry();
  bulbGeometry.setAttribute("position", new THREE.Float32BufferAttribute(hair.bulbs, 3));
  const bulbs = new THREE.Points(
    bulbGeometry,
    new THREE.ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uSong;
        varying float vPulse;
        ${SWIM_GLSL}
        void main() {
          vec3 p = swim(position);
          p.x += sin(uTime * 0.9 + position.x * 3.0) * 0.06;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vPulse = 0.55 + 0.45 * sin(uTime * (1.6 + uSong * 5.0) + position.x * 4.0 + position.y * 2.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min((140.0 + uSong * 90.0) / -mv.z, 42.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uPresence;
        varying float vPulse;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.0, r);
          gl_FragColor = vec4(vec3(0.3, 1.0, 0.9) * a * a * a * vPulse * 1.3 * uPresence, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  for (const m of [body, finMesh, whiskerMesh, bulbs]) m.frustumCulled = false;

  const eyeball = new THREE.Mesh(
    new THREE.SphereGeometry(EYE.radius, 128, 96),
    new THREE.ShaderMaterial({
      uniforms: { ...shared },
      vertexShader: /* glsl */ `
        varying vec3 vLocal;
        varying vec3 vWorld;
        varying vec3 vNormal;
        void main() {
          vLocal = position;
          vec3 d = normalize(position);
          float a = acos(clamp(d.z, -1.0, 1.0));
          vec3 p = position * (1.0 + 0.055 * smoothstep(0.66, 0.1, a));
          vec3 n = normalize(d + vec3(d.xy * 0.45 * smoothstep(0.66, 0.3, a), 0.0));
          vec4 world = modelMatrix * vec4(p, 1.0);
          vWorld = world.xyz;
          vNormal = normalize(mat3(modelMatrix) * n);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: eyeFragment,
    }),
  );
  eyeball.position.set(EYE.x, EYE.y, EYE.z);
  // behind the eyeball, so nothing of her inside can be seen past it
  const socket = new THREE.Mesh(new THREE.CircleGeometry(1.55, 48), new THREE.MeshBasicMaterial({ color: 0x010306 }));
  socket.position.set(EYE.x, EYE.y, EYE.z - 0.1);
  const rim = lidRim(shared);
  group.add(body, finMesh, whiskerMesh, bulbs, socket, eyeball, rim);

  const state: NeighbourState = { open: 0, pupil: 0.25, swim: 0.1, song: 0, presence: 1, wave: 0 };
  const gaze = new THREE.Quaternion();
  const wanted = new THREE.Quaternion();
  const forward = new THREE.Vector3(0, 0, 1);
  const local = new THREE.Vector3();
  let phase = 0;

  return {
    group,
    state,
    /** Turns the eye towards a point in the room, as far as an eye can turn. */
    update(dt: number, target: THREE.Vector3 | null) {
      phase += dt * (0.8 + state.swim * 2.2);
      shared.uSwimPhase.value = phase;
      shared.uSwim.value = state.swim;
      shared.uOpen.value = state.open;
      shared.uPupil.value = state.pupil;
      shared.uSong.value = state.song;
      shared.uWave.value = state.wave;
      shared.uPresence.value = state.presence;
      group.updateMatrixWorld();
      eyeball.getWorldPosition(shared.uCenter.value);
      if (target) {
        local.copy(target);
        group.worldToLocal(local).sub(eyeball.position).normalize();
        const angle = local.angleTo(forward);
        wanted.setFromUnitVectors(forward, local);
        if (angle > 0.42) wanted.slerp(new THREE.Quaternion(), 1 - 0.42 / angle);
      } else wanted.identity();
      gaze.slerp(wanted, Math.min(1, dt * 7));
      eyeball.quaternion.copy(gaze);
    },
    eyeLocal: new THREE.Vector3(EYE.x, EYE.y, EYE.z),
  };
}
