import * as THREE from "three";
import { BEAMS, NOISE, REFLECT, WATER } from "./glsl.ts";
import type { Interior } from "./interior.ts";
import { LIGHTING } from "./interior.ts";
import { type Point, lathe, merge, pipe } from "./shapes.ts";
import { LENS_Y, uniforms } from "./shared.ts";

const DRUM = 0.9;
const LOW = 1.93;
const HIGH = 2.97;

/** Outline of the great lens: a drum in the middle, prisms stacked above and below. */
function outlineAt(y: number): number {
  if (y > HIGH) return DRUM - 0.43 * ((y - HIGH) / 0.9) ** 1.65;
  if (y < LOW) return DRUM - 0.23 * ((LOW - y) / 0.67) ** 1.6;
  return DRUM;
}

/** The light the prisms throw around the room, one quarter turn wide: rings of brightness with a hint of rainbow. */
export function prismPattern(): THREE.DataTexture {
  const W = 1024;
  const H = 512;
  const data = new Uint8Array(W * H * 4);
  const bell = (x: number, s: number) => Math.exp(-0.5 * (x / s) ** 2);
  const step = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j < H; j++) {
    const el = ((j + 0.5) / H - 0.5) * 180;
    const ce = Math.cos((el * Math.PI) / 180);
    for (let i = 0; i < W; i++) {
      const az = ((((i + 0.5) / W + 0.5) % 1) - 0.5) * 90;
      const away = (Math.acos(Math.min(1, ce * Math.cos((az * Math.PI) / 180))) * 180) / Math.PI;
      const bars = (1 - 0.82 * bell(45 - Math.abs(az), 1.7)) * (1 - 0.55 * bell(Math.abs(el) - 27, 0.9)) * (1 - 0.5 * bell(el - 58, 0.9));
      const drift = 1 + 0.16 * Math.sin(az * 0.31 + el * 0.13) * Math.cos(az * 0.17 - el * 0.29);
      const middle = 1 - step(25, 29, Math.abs(el));
      const open = step(56, 64, el) + step(48, 56, -el);
      for (let c = 0; c < 3; c++) {
        const a = away * (1 + (c - 1) * 0.0045) + (c - 1) * 0.05;
        const beam = 8.4 * bell(az, 3.5) * bell(el, 4.4);
        const fine = (0.5 + 0.5 * Math.cos((a / 2.7) * Math.PI * 2)) ** 5;
        const arcs = 0.42 + 1.1 * fine * Math.exp(-a / 20);
        const e = el * (1 + (c - 1) * 0.002) + (c - 1) * 0.06;
        const steps = (0.5 + 0.5 * Math.cos((e / 3.5) * Math.PI * 2 + 0.5 * Math.cos((az * Math.PI) / 45))) ** 2.2;
        const swirl = (0.5 + 0.5 * Math.cos((a / 4.6) * Math.PI * 2)) ** 3;
        const prisms = 0.55 + 0.85 * steps + 0.6 * swirl * Math.exp(-Math.abs(a - 40) / 40);
        const value = (middle * (arcs + beam) + (1 - middle) * (prisms * (1 - open) + 1.02 * open)) * bars * drift;
        data[(j * W + i) * 4 + c] = Math.round(255 * Math.min(1, Math.sqrt(value / 9)));
      }
      data[(j * W + i) * 4 + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, W, H);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const GLASS_VERTEX = /* glsl */ `
varying vec3 vPos;
varying vec3 vNor;
varying vec3 vOwn;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vPos = p.xyz;
  vOwn = position;
  vNor = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * p;
}
`;

const GLASS_FRAGMENT = /* glsl */ `
varying vec3 vPos;
varying vec3 vNor;
varying vec3 vOwn;
uniform float uBlink;
${NOISE}
${BEAMS}
${WATER}
${REFLECT}
uniform float uOutside;

/** Turns v the way that would carry a onto b. */
vec3 carry(vec3 v, vec3 a, vec3 b) {
  float c = dot(a, b);
  vec3 w = cross(a, b);
  return v * c + cross(w, v) + w * dot(w, v) / (1.0 + c);
}

/** How much of the mantle a ray through the glass runs into. */
vec2 flame(vec3 p, vec3 d) {
  vec3 q = p - LENS;
  float t = -dot(q.xz, d.xz) / max(dot(d.xz, d.xz), 1e-3);
  vec3 c = q + d * t;
  float up = max(abs(c.y) - 0.075, 0.0);
  float r2 = dot(c.xz, c.xz) + up * up;
  return t > 0.0 ? vec2(exp(-r2 / 0.0030), 1.0 / pow(1.0 + r2 / 0.0075, 1.7)) : vec2(0.0);
}

void main() {
  vec3 v = normalize(cameraPosition - vPos);
  vec3 flat_ = normalize(vNor);
  if (dot(flat_, v) < 0.0) flat_ = -flat_;
  vec3 n = flat_, axis;
  vec3 radial = normalize(vec3(vPos.x, 0.0, vPos.z));
  float edge = 0.0, odd = 0.0, deep = 0.0;
  bool drum = vOwn.y > ${LOW.toFixed(3)} && vOwn.y < ${HIGH.toFixed(3)};
  if (drum) {
    // Four panels, each a target of rings around its own bull's-eye.
    float a = atan(-vOwn.z, vOwn.x);
    float k = floor(a / 1.5707963 + 0.5);
    float own = a - k * 1.5707963;
    float turn = uTurn + k * 1.5707963;
    axis = vec3(cos(turn), 0.0, -sin(turn));
    vec3 across = vec3(sin(turn), 0.0, cos(turn));
    vec2 q = vec2(-own * ${DRUM.toFixed(2)}, vPos.y - LENS.y);
    float rho = length(q);
    vec3 outwards = normalize(across * q.x + vec3(0.0, q.y, 0.0) + 1e-5);
    float width = 0.043;
    float g = (rho - 0.165) / width;
    float ring = floor(g), f = fract(g);
    float px = fwidth(g);
    float tilt = atan(rho / 0.92);
    if (g > 0.0) {
      edge = smoothstep(1.0 - 0.16 - px, 1.0 - 0.06, f) + (1.0 - smoothstep(0.0, 0.10 + px, f)) * 0.55;
      edge *= 1.0 - smoothstep(0.35, 1.0, px);
      odd = (hash11(ring * 3.7 + k) - 0.5) * 0.030 + (f - 0.5) * 0.035;
      n = normalize(axis * cos(tilt * 1.05 + 0.10) + outwards * sin(tilt * 1.05 + 0.10));
    } else {
      n = normalize(axis * cos(tilt * 1.5) + outwards * sin(tilt * 1.5));
    }
    deep = 0.35 + 0.65 * f;
    axis = normalize(axis + outwards * odd);
  } else {
    axis = normalize(radial + vec3(0.0, (hash11(floor(vOwn.y * 14.0)) - 0.5) * 0.05, 0.0));
    deep = 0.6;
  }
  vec3 home = normalize(LENS - vPos);
  vec3 d = -v;
  // Red bends least, violet most.
  vec3 rr = carry(d, -axis, normalize(mix(-axis, home, 0.968)));
  vec3 rg = carry(d, -axis, home);
  vec3 rb = carry(d, -axis, normalize(mix(-axis, home, 1.034)));
  vec2 fr = flame(vPos, rr), fg = flame(vPos, rg), fb = flame(vPos, rb);
  vec3 core = vec3(fr.x, fg.x, fb.x), halo = vec3(fr.y, fg.y, fb.y);

  float nv = clamp(dot(n, v), 0.0, 1.0);
  float fresnel = 0.045 + 0.955 * pow(1.0 - nv, 5.0);
  vec3 through = vec3(room(vPos, rr, 0.10).r, room(vPos, rg, 0.10).g, room(vPos, rb, 0.10).b);
  vec3 body = through * vec3(0.70, 0.90, 0.83) * (0.55 + 0.45 * deep) * 1.15;
  // Bottle green gathers where the glass is thick.
  body = mix(body, body * vec3(0.30, 0.62, 0.50), edge * 0.85);
  vec3 colour = body * (1.0 - fresnel);
  vec3 lamp = uLampTint * uLamp;
  colour += lamp * (core * 17.0 + halo * 1.5) * (1.0 - 0.75 * edge);
  // Light that rattles about inside the prisms.
  // It shows as thin bright lines where one ring steps to the next.
  float near = 1.0 / (0.35 + 2.2 * dot(vPos - LENS, vPos - LENS));
  colour += lamp * vec3(0.92, 1.0, 0.84) * near * (0.030 + 0.16 * edge * edge + 0.035 * deep);
  colour += room(vPos, reflect(d, n), 0.03) * fresnel * 1.3;
  colour += room(vPos, reflect(d, flat_), 0.0) * (0.03 + 0.5 * pow(1.0 - clamp(dot(flat_, v), 0.0, 1.0), 5.0));
  // A mantle that has just gone out keeps glowing for a while.
  colour += vec3(1.0, 0.16, 0.02) * (core.g * 2.5 + halo.g * 0.35) * uBlink;
  vec3 w = vPos - cameraPosition;
  float t = length(w);
  if (uOutside > 0.5) colour = throughWater(colour, vPos);
  else colour += beamsAlong(cameraPosition, w / t, t, vec2(0.0, t));
  gl_FragColor = vec4(colour, 1.0);
}
`;

const FRAME_FRAGMENT = /* glsl */ `
varying vec3 vPos;
varying vec3 vNor;
varying vec3 vOwn;
${NOISE}
${BEAMS}
${WATER}
${REFLECT}
#define LIT_BY_HAND
${LIGHTING}
void main() {
  vec3 v = normalize(cameraPosition - vPos);
  vec3 n = normalize(vNor);
  vec3 toLens = LENS - vPos;
  float r2 = dot(toLens, toLens);
  float age = smoothstep(0.35, 0.8, fbm3(vOwn * 7.0)) * 0.55;
  vec3 base = mix(vec3(0.90, 0.63, 0.27), vec3(0.16, 0.10, 0.04), age);
  float rough = mix(0.24, 0.55, age), nv = clamp(dot(n, v), 0.02, 1.0);
  // Glass on both sides spreads the light of the mantle over the frame.
  float inner = max(dot(n, toLens / sqrt(r2)), 0.0) * 5.0 / (r2 + 0.15);
  vec3 colour = base * uLampTint * uLamp * (inner * 0.5 + 0.05);
  vec3 r = reflect(-v, n);
  vec3 seen = room(vPos, r, rough);
  colour += seen * gloss(base, rough, nv);
  colour += base * (uSea * 0.045 + uFire * 0.004);
  gl_FragColor = vec4(finish(colour, vPos), 1.0);
}
`;

/** The great lens: it floats on a bath of mercury and turns once in 28 seconds, so a beam passes every seven. */
export class Lens {
  readonly group = new THREE.Group();
  readonly blink = { value: 0 };

  constructor(interior: Interior) {
    const drum: Point[] = [];
    for (let i = 0; i <= 8; i++) drum.push([DRUM, LOW + ((HIGH - LOW) * i) / 8]);
    const glass: THREE.BufferGeometry[] = [lathe(drum, 128)];
    // Each prism is a wedge with its thin edge outside.
    const stack = (from: number, to: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const y0 = from + ((to - from) * i) / count;
        const y1 = from + ((to - from) * (i + 0.93)) / count;
        const mid = y0 + (y1 - y0) * (from >= HIGH ? 0.68 : 0.32);
        glass.push(lathe([[outlineAt(y0) - 0.012, y0], [outlineAt(mid) + 0.024, mid], [outlineAt(y1) - 0.012, y1], [outlineAt(y1) - 0.05, y1 + 0.003]], 112, 0.01));
      }
    };
    stack(HIGH + 0.035, 3.86, 13);
    stack(1.27, LOW - 0.035, 8);
    const glassMaterial = new THREE.ShaderMaterial({
      name: "lens:glass",
      vertexShader: GLASS_VERTEX,
      fragmentShader: GLASS_FRAGMENT,
      uniforms: uniforms({ uOutside: interior.outside, uBlink: this.blink }),
    });
    this.group.add(new THREE.Mesh(merge(glass), glassMaterial));

    const ring = (r: number, y: number, w: number, h: number) =>
      lathe([[r - w, y - h], [r + w * 0.6, y - h], [r + w, y - h * 0.6], [r + w, y + h * 0.6], [r + w * 0.6, y + h], [r - w, y + h]], 112, 0.3);
    const frame = [
      ring(DRUM + 0.004, LOW - 0.016, 0.026, 0.018),
      ring(DRUM + 0.004, HIGH + 0.016, 0.026, 0.018),
      ring(outlineAt(1.26) + 0.01, 1.245, 0.04, 0.028),
      lathe([[0.80, 1.11], [0.80, 1.165], [0.77, 1.18], [0.72, 1.18], [0.72, 1.225], [0.60, 1.225]], 96, 0.3),
      lathe([[outlineAt(3.87) + 0.035, 3.85], [outlineAt(3.87) + 0.04, 3.90], [outlineAt(3.87) - 0.02, 3.925], [0.30, 3.95], [0.20, 3.99], [0.17, 4.08], [0.205, 4.10], [0.205, 4.125], [0.15, 4.15], [0.12, 4.32], [0.15, 4.34], [0.0, 4.40]], 64, 0.5),
    ];
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      const path: THREE.Vector3[] = [];
      for (let i = 0; i <= 26; i++) {
        const y = 1.22 + (2.66 * i) / 26;
        const r = outlineAt(y) + 0.028;
        path.push(new THREE.Vector3(r * Math.cos(a), y, -r * Math.sin(a)));
      }
      frame.push(pipe(path, 0.021, 10));
      for (const y of [1.6, LOW - 0.016, HIGH + 0.016, 3.45]) {
        const r = outlineAt(y) + 0.036;
        const knob = lathe([[0, -0.03], [0.022, -0.024], [0.031, 0], [0.022, 0.024], [0, 0.03]], 16, 1);
        knob.translate(r * Math.cos(a), y, -r * Math.sin(a));
        frame.push(knob);
      }
    }
    const frameMaterial = new THREE.ShaderMaterial({
      name: "lens:frame",
      vertexShader: GLASS_VERTEX,
      fragmentShader: FRAME_FRAGMENT,
      uniforms: uniforms({ ...interior.lightUniforms(0) }),
    });
    this.group.add(new THREE.Mesh(merge(frame), frameMaterial));
  }

  turn(angle: number) {
    this.group.rotation.y = angle;
  }
}

export const LENS_AT = new THREE.Vector3(0, LENS_Y, 0);
