// Fireworks. Every particle's flight is computed analytically in the vertex
// shader: a burst is a handful of uniforms, so nothing is uploaded or allocated
// while the show runs. Stars are drawn as soft capsules stretched along their
// own trajectory, which gives real trails instead of strings of beads.
import * as THREE from 'three';
import type { BurstEvent, BurstType, LaunchOptions } from '../types';
import { GROUND_Y } from './constants';
import { HASH, LOG_F, LOG_FPARS, LOG_V, LOG_VPARS } from './glsl';
import type { Shared } from './shared';
import { canvas2d, mulberry32 } from './util';

const TYPES: BurstType[] = ['peony', 'chrysanthemum', 'willow', 'ring', 'palm', 'crackle', 'heart'];

interface Profile { count: number; life: number; drag: number; grav: number; trail: number; glitter: number; change: number; bright: number; width: number; tau: number }
const PROFILE: Record<BurstType, Profile> = {
  peony: { count: 340, life: 2.5, drag: 2.3, grav: 3.6, trail: 0.17, glitter: 0.0, change: 1.05, bright: 4.6, width: 0.80, tau: 0.5 },
  chrysanthemum: { count: 400, life: 3.0, drag: 1.9, grav: 4.0, trail: 0.55, glitter: 0.8, change: 0, bright: 3.6, width: 0.62, tau: 0.7 },
  willow: { count: 300, life: 4.8, drag: 1.3, grav: 5.6, trail: 1.35, glitter: 1.0, change: 0, bright: 2.6, width: 0.56, tau: 1.3 },
  ring: { count: 260, life: 2.4, drag: 2.4, grav: 3.0, trail: 0.15, glitter: 0.0, change: 1.2, bright: 5.0, width: 0.85, tau: 0.45 },
  palm: { count: 280, life: 3.3, drag: 1.5, grav: 6.8, trail: 0.75, glitter: 0.5, change: 0, bright: 4.0, width: 0.95, tau: 0.7 },
  crackle: { count: 340, life: 2.7, drag: 2.2, grav: 3.5, trail: 0.26, glitter: 0.4, change: 0, bright: 3.8, width: 0.62, tau: 0.8 },
  heart: { count: 300, life: 2.9, drag: 2.6, grav: 1.6, trail: 0.20, glitter: 0.0, change: 0, bright: 4.4, width: 0.85, tau: 0.5 },
};
const CAPACITY = 400;
const BURSTS = 44;
const ROCKETS = 26;

const PALETTE: [number, number, number][] = [
  [1.0, 0.62, 0.16], [1.0, 0.36, 0.05], [1.0, 0.06, 0.035], [1.0, 0.13, 0.36], [0.50, 0.12, 1.0],
  [0.07, 0.26, 1.0], [0.04, 0.72, 1.0], [0.06, 1.0, 0.24], [0.52, 1.0, 0.08], [0.72, 0.84, 1.0],
];
const GOLD = new THREE.Color(1.0, 0.56, 0.13);

// --------------------------------------------------------------------- shaders

const BURST_VERT = /* glsl */ `
${LOG_VPARS}
attribute vec3 aDir;
attribute vec4 aRnd;
uniform vec3 uOrigin, uColA, uColB, uPlaneR, uPlaneU;
uniform vec4 uFlight;  // life, drag, gravity, trail
uniform vec4 uShape;   // size, type, glitter, colour change time
uniform vec3 uLook;    // brightness, width, seed
uniform mat3 uRot;
uniform float uT;
uniform vec2 uViewport;
varying vec3 vCol;
varying vec2 vQ;
varying float vSoft;
${HASH}

vec3 posAt(float t, vec3 v0) {
  float k = uFlight.y;
  float e = (1.0 - exp(-k * t)) / k;
  vec3 p = uOrigin + v0 * e;
  p.y -= uFlight.z * (t / k - e / k);
  return p;
}

void main() {
  float u = position.x, side = position.y, cap = position.z;
  float size = uShape.x;
  int type = int(uShape.y + 0.5);
  vec3 head, tail, col;
  float widthM = uLook.y * size * 0.0235;
  float minPx = 1.5, maxPx = 8.0;
  float bright = 0.0;
  vSoft = 0.0;

  if (gl_InstanceID < 3) {
    // the flash at the heart of the shell, and the smoke it leaves behind
    float life = uFlight.x;
    if (gl_InstanceID == 2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    if (gl_InstanceID == 0) {
      head = uOrigin;
      widthM = size * (0.30 + 0.45 * min(uT * 7.0, 1.0));
      col = mix(uColA, vec3(1.0, 0.95, 0.85), 0.62);
      bright = 2.4 * exp(-uT * 11.0) + 0.10 * exp(-uT * 2.2);
    } else {
      float s = float(gl_InstanceID);
      head = uOrigin + uRot[int(s) - 1] * size * 0.28 + vec3(uT * 2.6, uT * 0.7 - uT * uT * 0.05, 0.0);
      widthM = size * (0.34 + 0.24 * sqrt(uT));
      col = uColA * 0.042 * exp(-uT * 1.25) + vec3(0.0065, 0.0078, 0.0115) * smoothstep(0.05, 0.6, uT) * (1.0 - smoothstep(life * 0.45, life, uT));
      bright = 1.0;
      vSoft = 1.0;
    }
    tail = head;
    maxPx = 620.0;
  } else {
    vec3 dir = uRot * aDir;
    float speed = 1.0;
    col = uColA;
    float change = uShape.w;
    float inner = 0.0;
    if (type == 0) {
      speed = 0.93 + 0.07 * aRnd.x;
      if (aRnd.y < 0.20) { speed = 0.44 + 0.05 * aRnd.x; inner = 1.0; }
    } else if (type == 1) {
      speed = 0.70 + 0.30 * aRnd.x;
    } else if (type == 2) {
      speed = 0.52 + 0.48 * aRnd.x;
    } else if (type == 3) {
      if (aRnd.y < 0.74) {
        float a = aRnd.x * 6.2831853;
        dir = uPlaneR * cos(a) + uPlaneU * sin(a);
        speed = 0.99 + 0.02 * aRnd.z;
      } else { speed = 0.36 + 0.05 * aRnd.x; inner = 1.0; }
    } else if (type == 4) {
      float br = floor(aRnd.y * 11.0);
      vec3 b = hash32(vec2(br, uLook.z)) * 2.0 - 1.0;
      b.y = abs(b.y) * 0.9 + 0.12 - step(8.5, br) * 0.9;
      dir = normalize(normalize(b) + aDir * 0.040);
      speed = 0.48 + 0.52 * aRnd.x;
      if (aRnd.x > 0.86) inner = 1.0;
    } else if (type == 5) {
      speed = 0.50 + 0.50 * aRnd.x;
    } else {
      float a = aRnd.x * 6.2831853;
      float sa = sin(a);
      vec2 h = vec2(16.0 * sa * sa * sa, 13.0 * cos(a) - 5.0 * cos(2.0 * a) - 2.0 * cos(3.0 * a) - cos(4.0 * a)) / 15.5;
      dir = uPlaneR * h.x + uPlaneU * h.y;
      speed = 0.985 + 0.03 * aRnd.z;
      if (aRnd.y < 0.28) { speed = 0.62; inner = 1.0; }
    }
    vec3 v0 = dir * speed * size * uFlight.y;
    float life = uFlight.x * (0.76 + 0.34 * aRnd.z);
    float age = uT / life;
    if (age >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float trail = uFlight.w * (0.65 + 0.7 * aRnd.w);
    float t0 = max(uT - u * trail, 0.0);
    head = posAt(t0, v0);
    tail = posAt(t0 + 0.035, v0); // used only for the local tangent

    float fade = 1.0 - smoothstep(0.52, 1.0, age);
    // stars and trails are dim while still bunched at the centre, or hundreds of
    // them would add up to a white ball
    float ignite = (0.12 + 0.88 * smoothstep(0.0, 0.17, t0)) * (0.25 + 0.75 * smoothstep(0.0, 0.26, uT));
    float along = pow(1.0 - u * 0.96, 1.7);
    float glit = 1.0;
    if (uShape.z > 0.0 && u > 0.06) {
      float n = hash12(vec2(floor((u * 5.0 - uT * 3.0) * 3.0) + float(gl_InstanceID) * 7.0, floor(uT * 14.0)));
      glit = mix(1.0, step(0.52, n) * 2.3, uShape.z * smoothstep(0.06, 0.4, u));
    }
    float tw = 1.0;
    if (age > 0.55) tw = mix(1.0, step(0.5, hash12(vec2(floor(uT * 17.0), float(gl_InstanceID)))) * 2.1, smoothstep(0.55, 0.8, age));
    if (change > 0.0) col = mix(uColA, uColB, smoothstep(change - 0.08, change + 0.12, uT + (aRnd.w - 0.5) * 0.25));
    if (inner > 0.5) col = type == 4 ? uColB : mix(uColB, vec3(1.0, 0.82, 0.5), type == 0 ? 0.35 : 0.0);
    // white hot at first, then the colour comes through
    col = mix(col, vec3(1.0, 0.93, 0.80), (1.0 - smoothstep(0.0, 0.28, uT)) * 0.55 + (u < 0.05 ? 0.14 * (1.0 - age) : 0.0));
    if (type == 2) col = mix(col, vec3(1.0, 0.24, 0.03), smoothstep(0.35, 1.0, age + u * 0.35));
    bright = uLook.x * fade * ignite * along * glit * tw;
    widthM *= 1.0 - 0.55 * u;

    if (type == 5 && aRnd.w > 0.42) {
      float tc = uFlight.x * 0.34 + aRnd.y * 0.8;
      if (uT > tc) {
        vec3 jit = (hash32(vec2(float(gl_InstanceID), uLook.z)) - 0.5) * size * 0.30;
        float since = uT - tc;
        head = posAt(tc + since * 0.25, v0) + jit;
        tail = head;
        float on = step(0.80, hash12(vec2(floor(uT * 24.0), float(gl_InstanceID) + uLook.z)));
        col = mix(vec3(1.0, 0.80, 0.42), vec3(0.85, 0.92, 1.0), step(0.7, aRnd.z));
        bright = 9.0 * on * (1.0 - smoothstep(0.55, 1.0, since / (life - tc + 0.3)));
        widthM = size * 0.020 * (0.6 + on);
      }
    }
  }

  vec4 c0 = projectionMatrix * viewMatrix * vec4(head, 1.0);
  vec4 c1 = projectionMatrix * viewMatrix * vec4(tail, 1.0);
  if (c0.w < 1.0 || bright <= 0.0015) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // tangent in pixels, pointing from the tail towards the head of the trail
  vec2 sd = (c0.xy / c0.w - c1.xy / max(c1.w, 1.0)) * uViewport;
  if (gl_InstanceID >= 3) sd = -sd;
  float sl = length(sd);
  sd = sl > 0.02 ? sd / sl : vec2(0.0, 1.0);
  float wantPx = widthM * projectionMatrix[1][1] * uViewport.y * 0.5 / c0.w;
  float px = clamp(wantPx, minPx, maxPx);
  vec2 nrm = vec2(-sd.y, sd.x);
  vec2 off = (nrm * side - sd * cap) * px;
  c0.xy += off / uViewport * 2.0 * c0.w;
  gl_Position = c0;
  vCol = col * bright * clamp(wantPx / minPx, 0.55, 1.0);
  vQ = vec2(cap, side);
  ${LOG_V}
}`;

const BURST_FRAG = /* glsl */ `
${LOG_FPARS}
varying vec3 vCol;
varying vec2 vQ;
varying float vSoft;
void main() {
  float r2 = dot(vQ, vQ);
  if (r2 > 1.0) discard;
  float a = vSoft > 0.5 ? (1.0 - r2) * (1.0 - r2) : exp(-r2 * 3.2) - 0.04;
  // clamped: MSAA extrapolation can push the interpolated colour out of range
  gl_FragColor = vec4(clamp(vCol, 0.0, 10.0) * max(a, 0.0), 1.0);
  ${LOG_F}
}`;

const ROCKET_VERT = /* glsl */ `
${LOG_VPARS}
attribute vec4 aRnd;
uniform vec3 uStart, uEnd, uCol;
uniform float uT, uDur, uTime;
uniform vec2 uViewport;
varying vec3 vCol;
vec3 path(float s) {
  float x = clamp(s / uDur, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - x, 1.9);
  vec3 p = mix(uStart, uEnd, e);
  p.x += sin(x * 9.0 + uStart.x) * 1.6 * x * (1.0 - x) * 4.0;
  p.z += cos(x * 7.0 + uStart.z) * 1.2 * x * (1.0 - x) * 4.0;
  return p;
}
void main() {
  vec3 p;
  float metres, bright;
  if (gl_VertexID == 0) {
    p = path(uT);
    metres = 2.6;
    bright = uT < uDur ? 5.0 : 0.0;
    vCol = vec3(1.0, 0.85, 0.6);
  } else {
    float te = aRnd.x * uDur;
    float a = uT - te;
    float life = 0.30 + 0.65 * aRnd.y * aRnd.y;
    if (a < 0.0 || a > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
    p = path(te) + (vec3(aRnd.z, aRnd.w, fract(aRnd.z * 13.7)) - 0.5) * a * 7.0;
    p.y -= 5.0 * a * a;
    float k = 1.0 - a / life;
    metres = 1.0 * k + 0.35;
    bright = k * k * 3.2 * (0.4 + 1.2 * step(0.45, fract(sin(floor(uTime * 24.0) * 3.1 + aRnd.w * 91.0) * 43.7)));
    vCol = mix(vec3(1.0, 0.45, 0.10), mix(uCol, vec3(1.0, 0.8, 0.45), 0.7), k);
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = metres * projectionMatrix[1][1] * uViewport.y * 0.5 / max(-mv.z, 1.0);
  gl_PointSize = clamp(px, 1.5, 16.0);
  vCol *= bright * clamp(px / 1.5, 0.55, 1.0);
  ${LOG_V}
}`;

const DOT_FRAG = /* glsl */ `
${LOG_FPARS}
varying vec3 vCol;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vCol * max(exp(-r2 * 3.4) - 0.033, 0.0), 1.0);
  ${LOG_F}
}`;

const SPELL_VERT = /* glsl */ `
${LOG_VPARS}
attribute vec3 aTarget;
attribute vec4 aRnd;
attribute float aGhost;
uniform vec3 uOrigin, uR, uU, uN, uCol;
uniform float uT, uSize, uTime;
uniform vec2 uViewport;
varying vec3 vCol;
${HASH}
const float FORM = 1.15;
const float HOLD = 4.2;
vec3 at(float t, out float form, out float td) {
  float f = clamp((t - aRnd.x * 0.22) / FORM, 0.0, 1.0);
  form = 1.0 - pow(1.0 - f, 4.0);
  vec3 tg = (uR * aTarget.x + uU * aTarget.y) * uSize + uN * (aRnd.z - 0.5) * uSize * 0.07;
  vec3 p = uOrigin + tg * form;
  p += uU * sin(form * 3.14159) * uSize * 0.10 * aRnd.w + uR * sin(form * 3.14159) * (aRnd.y - 0.5) * uSize * 0.22;
  p += (uR * sin(t * 2.7 + aRnd.y * 40.0) + uU * cos(t * 2.3 + aRnd.z * 40.0)) * uSize * 0.0065 * form;
  td = t - (FORM + HOLD + aRnd.y * 1.5 + (aTarget.y + 0.5) * 0.4);
  if (td > 0.0) {
    p.y -= uSize * (0.135 * td * td + 0.03 * td);
    p += uR * sin(td * 3.0 + aRnd.w * 20.0) * uSize * 0.015 * td;
  }
  return p;
}
void main() {
  float form, td;
  float lag = aGhost * (uT > FORM + HOLD ? 0.085 : 0.045);
  float t = uT - lag;
  if (t < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec3 p = at(t, form, td);
  float holding = step(0.985, form) * step(td, 0.0);
  float fade = 1.0 - smoothstep(0.5, 2.2, td);
  float ghost = aGhost < 0.5 ? 1.0 : (1.0 - aGhost * 0.23) * (1.0 - holding);
  float tw = 0.80 + 0.30 * sin(uTime * 9.0 + aRnd.w * 50.0);
  float spark = step(0.975, hash12(vec2(floor(uTime * 11.0), aRnd.x * 913.0))) * holding;
  if (td > 0.3) tw *= step(0.45, hash12(vec2(floor(uTime * 16.0), aRnd.z * 711.0))) * 1.9;
  float edge = aTarget.z;
  vec3 col = mix(vec3(1.0, 0.93, 0.78), uCol, smoothstep(0.25, 1.2, t));
  col = mix(col, vec3(1.0, 0.34, 0.05), smoothstep(0.0, 1.4, td));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float metres = uSize * (edge > 0.5 ? 0.036 : 0.029) * (1.0 + spark * 1.3);
  float px = metres * projectionMatrix[1][1] * uViewport.y * 0.5 / max(-mv.z, 1.0);
  gl_PointSize = clamp(px, 1.8, 16.0);
  float ignite = smoothstep(0.0, 0.1, t);
  vCol = col * (edge > 0.5 ? 3.6 : 1.9) * tw * fade * ghost * ignite * (1.0 + spark * 2.0);
  if (dot(vCol, vec3(1.0)) < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
  ${LOG_V}
}`;

// ------------------------------------------------------------------- text dots

const SPELL_POINTS = 2400;
const GHOSTS = 4;

/** Samples the outline and body of a string into (x, y, isEdge), glyph height 1. */
function sampleText(text: string, out: Float32Array): number {
  const W = 1280, H = 360;
  const { g } = canvas2d(W, H);
  let size = 260;
  const font = (s: number) => `bold ${s}px "Didot", "Bodoni 72", "Playfair Display", Georgia, serif`;
  g.font = font(size);
  const wide = g.measureText(text).width;
  if (wide > W - 80) size = Math.floor((size * (W - 80)) / wide);
  g.font = font(size);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineWidth = 7;
  g.lineJoin = 'round';
  g.fillText(text, W / 2, H / 2);
  g.strokeText(text, W / 2, H / 2);
  const img = g.getImageData(0, 0, W, H).data;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && img[(y * W + x) * 4 + 3] > 128;
  let minX = W, maxX = 0, minY = H, maxY = 0, area = 0, rim = 0;
  const edge = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!on(x, y)) continue;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (!on(x - 2, y) || !on(x + 2, y) || !on(x, y - 2) || !on(x, y + 2)) {
        edge[y * W + x] = 1;
        rim++;
      }
    }
  if (!area) return 0;
  const gh = maxY - minY || 1;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const rnd = mulberry32(text.length * 97 + text.charCodeAt(0));
  let n = 0;
  const push = (x: number, y: number, e: number) => {
    if (n >= SPELL_POINTS) return;
    out.set([(x - cx) / gh, (cy - y) / gh, e], n * 3);
    n++;
  };
  // evenly spaced along the outline, using a fine grid as a spacing filter
  const cell = Math.max(3, rim / 2 / 1350);
  const taken = new Set<number>();
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      if (!edge[y * W + x]) continue;
      const key = Math.floor(y / cell) * 4096 + Math.floor(x / cell);
      if (taken.has(key)) continue;
      taken.add(key);
      push(x, y, 1);
    }
  const step = Math.max(4, Math.sqrt(area / 850));
  for (let y = minY; y <= maxY; y += step)
    for (let x = minX; x <= maxX; x += step) {
      const px = Math.round(x + (rnd() - 0.5) * step * 0.6), py = Math.round(y + (rnd() - 0.5) * step * 0.6);
      if (on(px, py) && !edge[py * W + px]) push(px, py, 0);
    }
  return n;
}

// ---------------------------------------------------------------------- system

interface Burst {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  active: boolean;
  age: number;
  life: number;
  type: BurstType;
  size: number;
  peak: number;
  tau: number;
  color: THREE.Color;
  position: THREE.Vector3;
  seed: number;
}
interface Rocket {
  points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  active: boolean;
  age: number;
  dur: number;
}
interface Pending {
  used: boolean;
  at: number;
  rocket: boolean;
  type: BurstType;
  size: number;
  color: THREE.Color;
  position: THREE.Vector3;
  silent: boolean;
  /** Set when this entry only announces that a spelled word has opened. */
  spell: boolean;
}
interface Spell {
  points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  active: boolean;
  age: number;
  color: THREE.Color;
}

export function createFireworks(shared: Shared) {
  const group = new THREE.Group();
  group.name = 'fireworks';
  const rnd = mulberry32(Math.floor(Math.random() * 1e9) + 1);
  const range = (a: number, b: number) => a + (b - a) * rnd();

  // ----- shared star geometry: a capsule strip in (along, side, cap)
  const rows: [number, number][] = [[0, -1], [0, 0], [0.12, 0], [0.28, 0], [0.48, 0], [0.72, 0], [1, 0], [1, 1]];
  const strip: number[] = [], index: number[] = [];
  rows.forEach(([u, cap]) => {
    for (const side of [-1, 1]) strip.push(u, side, cap);
  });
  for (let i = 0; i < rows.length - 1; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const stripAttr = new THREE.Float32BufferAttribute(strip, 3);
  const indexAttr = new THREE.Uint16BufferAttribute(index, 1);
  const dirs = new Float32Array(CAPACITY * 3), rands = new Float32Array(CAPACITY * 4);
  for (let i = 0; i < CAPACITY; i++) {
    // a scrambled Fibonacci sphere: even, but with no visible spiral
    const y = 1 - (2 * ((i * 181) % CAPACITY) + 1) / CAPACITY;
    const r = Math.sqrt(1 - y * y);
    const a = ((i * 181) % CAPACITY) * 2.39996 + (rnd() - 0.5) * 0.12;
    dirs.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
    rands.set([rnd(), rnd(), rnd(), rnd()], i * 4);
  }
  const dirAttr = new THREE.InstancedBufferAttribute(dirs, 3);
  const rndAttr = new THREE.InstancedBufferAttribute(rands, 4);

  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide } as const;

  const bursts: Burst[] = [];
  for (let i = 0; i < BURSTS; i++) {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(indexAttr);
    g.setAttribute('position', stripAttr);
    g.setAttribute('aDir', dirAttr);
    g.setAttribute('aRnd', rndAttr);
    g.instanceCount = CAPACITY;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uOrigin: { value: new THREE.Vector3() },
        uColA: { value: new THREE.Color() },
        uColB: { value: new THREE.Color() },
        uPlaneR: { value: new THREE.Vector3(1, 0, 0) },
        uPlaneU: { value: new THREE.Vector3(0, 1, 0) },
        uFlight: { value: new THREE.Vector4(1, 2, 4, 0.2) },
        uShape: { value: new THREE.Vector4(30, 0, 0, 0) },
        uLook: { value: new THREE.Vector3(4, 0.8, 1) },
        uRot: { value: new THREE.Matrix3() },
        uT: { value: 999 },
        uViewport: shared.uViewport,
      },
      vertexShader: BURST_VERT,
      fragmentShader: BURST_FRAG,
      ...additive,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    group.add(mesh);
    bursts.push({ mesh, active: false, age: 0, life: 1, type: 'peony', size: 30, peak: 0, tau: 0.5, color: new THREE.Color(), position: new THREE.Vector3(), seed: 0 });
  }

  const sparkCount = 130;
  const sparkPos = new THREE.BufferAttribute(new Float32Array(sparkCount * 3), 3);
  const sparkRnd = new Float32Array(sparkCount * 4);
  for (let i = 0; i < sparkRnd.length; i++) sparkRnd[i] = rnd();
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', sparkPos);
  sparkGeo.setAttribute('aRnd', new THREE.BufferAttribute(sparkRnd, 4));
  const rockets: Rocket[] = [];
  for (let i = 0; i < ROCKETS; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uStart: { value: new THREE.Vector3() },
        uEnd: { value: new THREE.Vector3() },
        uCol: { value: new THREE.Color() },
        uT: { value: 999 },
        uDur: { value: 1.5 },
        uTime: shared.uTime,
        uViewport: shared.uViewport,
      },
      vertexShader: ROCKET_VERT,
      fragmentShader: DOT_FRAG,
      ...additive,
    });
    const points = new THREE.Points(sparkGeo, mat);
    points.frustumCulled = false;
    points.renderOrder = -10;
    group.add(points);
    rockets.push({ points, active: false, age: 0, dur: 1.5 });
  }

  const spells: Spell[] = [];
  const ghostAttr = new Float32Array(SPELL_POINTS * GHOSTS);
  const spellRnd = new Float32Array(SPELL_POINTS * GHOSTS * 4);
  for (let i = 0; i < SPELL_POINTS; i++) {
    const r = [rnd(), rnd(), rnd(), rnd()];
    for (let gh = 0; gh < GHOSTS; gh++) {
      ghostAttr[i * GHOSTS + gh] = gh;
      spellRnd.set(r, (i * GHOSTS + gh) * 4);
    }
  }
  for (let i = 0; i < 3; i++) {
    const g = new THREE.BufferGeometry();
    const n = SPELL_POINTS * GHOSTS;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aTarget', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('aRnd', new THREE.BufferAttribute(spellRnd, 4));
    g.setAttribute('aGhost', new THREE.BufferAttribute(ghostAttr, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uOrigin: { value: new THREE.Vector3() },
        uR: { value: new THREE.Vector3(1, 0, 0) },
        uU: { value: new THREE.Vector3(0, 1, 0) },
        uN: { value: new THREE.Vector3(0, 0, 1) },
        uCol: { value: new THREE.Color() },
        uT: { value: -1 },
        uSize: { value: 30 },
        uTime: shared.uTime,
        uViewport: shared.uViewport,
      },
      vertexShader: SPELL_VERT,
      fragmentShader: DOT_FRAG,
      ...additive,
    });
    const points = new THREE.Points(g, mat);
    points.frustumCulled = false;
    points.renderOrder = -9;
    group.add(points);
    spells.push({ points, active: false, age: 0, color: new THREE.Color() });
  }

  const pending: Pending[] = Array.from({ length: 220 }, () => ({
    used: false, at: 0, rocket: false, type: 'peony' as BurstType, size: 30, color: new THREE.Color(), position: new THREE.Vector3(), silent: false, spell: false,
  }));
  const textScratch = new Float32Array(SPELL_POINTS * 3);

  const launchCbs: ((p: THREE.Vector3) => void)[] = [];
  const burstCbs: ((e: BurstEvent) => void)[] = [];
  const flash = new THREE.Color(0, 0, 0);
  const target = new THREE.Color();
  const player = new THREE.Vector3(0, 1.65, 3);
  const scratch = new THREE.Vector3();
  const side = new THREE.Vector3();
  const euler = new THREE.Euler();
  const mat4 = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0);
  let now = 0;
  let level = 0;
  let nextShell = 0;
  let nextVolley = 0;
  let compiled = 0;

  const freePending = () => {
    for (const p of pending) if (!p.used) return p;
    return null;
  };

  const takeBurst = () => {
    let best = bursts[0], score = -1;
    for (const b of bursts) {
      if (!b.active) return b;
      const s = b.age / b.life;
      if (s > score) {
        score = s;
        best = b;
      }
    }
    return best;
  };

  function explode(type: BurstType, position: THREE.Vector3, color: THREE.Color, size: number, silent: boolean) {
    const b = takeBurst();
    const pr = PROFILE[type];
    const u = b.mesh.material.uniforms;
    b.active = true;
    b.age = 0;
    b.type = type;
    b.size = size;
    b.color.copy(color);
    b.position.copy(position);
    b.seed = rnd() * 97;
    const bigness = THREE.MathUtils.clamp(Math.sqrt(size / 40), 0.75, 1.35);
    const life = pr.life * bigness;
    b.life = life * 1.15;
    b.tau = pr.tau;
    b.peak = THREE.MathUtils.clamp((size / Math.max(60, position.distanceTo(player))) * 4.2, 0.08, 0.8);
    u.uOrigin.value.copy(position);
    u.uColA.value.copy(color);
    // a second colour that contrasts with the first
    const second = PALETTE[Math.floor(rnd() * PALETTE.length)];
    if (type === 'willow' || type === 'chrysanthemum') u.uColB.value.copy(GOLD);
    else if (type === 'palm') u.uColB.value.setRGB(1.0, 0.75, 0.35);
    else u.uColB.value.setRGB(second[0], second[1], second[2]);
    u.uFlight.value.set(life, pr.drag, pr.grav * (1 - 0.85 * shared.uGravity.value), pr.trail);
    const change = pr.change > 0 && rnd() < 0.72 ? pr.change : 0;
    u.uShape.value.set(size, TYPES.indexOf(type), pr.glitter, change);
    u.uLook.value.set(pr.bright, pr.width, b.seed);
    euler.set(range(-3.14, 3.14), range(-3.14, 3.14), range(-3.14, 3.14));
    u.uRot.value.setFromMatrix4(mat4.makeRotationFromEuler(euler));
    // flat figures (ring, heart) face the suite, tilted a little
    scratch.set(-position.x, -position.y * 0.35, -position.z).normalize();
    side.crossVectors(UP, scratch).normalize();
    const planeU = u.uPlaneU.value.crossVectors(scratch, side).normalize();
    const planeR = u.uPlaneR.value.copy(side);
    if (type === 'ring') {
      planeR.applyAxisAngle(scratch, range(-0.7, 0.7));
      planeU.applyAxisAngle(scratch, range(-0.7, 0.7)).applyAxisAngle(side, range(-0.9, 0.9));
    }
    u.uT.value = 0;
    b.mesh.geometry.instanceCount = Math.min(CAPACITY, pr.count);
    b.mesh.visible = true;
    if (!silent && burstCbs.length) {
      const e: BurstEvent = { position: b.position.clone(), color: b.color.clone(), size, type };
      for (const cb of burstCbs) cb(e);
    }
  }

  function raise(p: Pending) {
    let r = rockets.find((x) => !x.active);
    if (!r) r = rockets[0];
    const u = r.points.material.uniforms;
    const start = u.uStart.value as THREE.Vector3;
    start.set(p.position.x + range(-22, 22), GROUND_Y + range(15, 70), p.position.z + range(-22, 22));
    const dur = THREE.MathUtils.clamp((p.position.y - start.y) / 120, 1.05, 2.1) * range(0.92, 1.1);
    u.uEnd.value.copy(p.position);
    u.uCol.value.copy(p.color);
    u.uDur.value = dur;
    u.uT.value = 0;
    r.active = true;
    r.age = 0;
    r.dur = dur;
    r.points.visible = true;
    if (launchCbs.length) {
      const at = start.clone();
      for (const cb of launchCbs) cb(at);
    }
    return dur;
  }

  function fire(p: Pending) {
    if (p.rocket) {
      const dur = raise(p);
      p.rocket = false;
      p.at = now + dur;
      return;
    }
    if (p.spell) {
      // the word itself is already on its way; this only announces its burst
      if (!p.silent && burstCbs.length) {
        const e: BurstEvent = { position: p.position.clone(), color: p.color.clone(), size: p.size, type: 'chrysanthemum' };
        for (const cb of burstCbs) cb(e);
      }
    } else explode(p.type, p.position, p.color, p.size, p.silent);
    p.used = false;
  }

  function randomSpot(out: THREE.Vector3, elLo: number, elHi: number, north: number, dLo: number, dHi: number) {
    const az = rnd() < north ? range(-52, 52) : range(-180, 180);
    const a = THREE.MathUtils.degToRad(az);
    const d = range(dLo, dHi);
    out.set(Math.sin(a) * d, 1.65 + Math.tan(THREE.MathUtils.degToRad(range(elLo, elHi))) * d, -Math.cos(a) * d);
    return out;
  }

  const randomType = (): BurstType => {
    const r = rnd();
    return r < 0.28 ? 'peony' : r < 0.47 ? 'chrysanthemum' : r < 0.61 ? 'willow' : r < 0.70 ? 'ring' : r < 0.81 ? 'palm' : r < 0.93 ? 'crackle' : 'heart';
  };
  const randomColor = (out: THREE.Color, type: BurstType) => {
    if (type === 'willow' && rnd() < 0.8) return out.copy(GOLD);
    if (type === 'heart') return out.setRGB(1.0, 0.07, rnd() < 0.5 ? 0.06 : 0.3);
    const c = PALETTE[Math.floor(rnd() * PALETTE.length)];
    return out.setRGB(c[0], c[1], c[2]);
  };

  function launch(o: LaunchOptions = {}) {
    const p = freePending();
    if (!p) return;
    p.used = true;
    p.type = o.type ?? randomType();
    if (o.color === undefined) randomColor(p.color, p.type);
    else p.color.set(o.color);
    if (o.position) p.position.copy(o.position);
    else randomSpot(p.position, 3, 14, 0.75, 200, 480);
    p.size = o.size ?? range(26, 44);
    p.rocket = o.rocket ?? true;
    p.at = now + (o.delay ?? 0);
    p.silent = false;
    p.spell = false;
  }

  /** A shell from the automatic programme. */
  function shell(type: BurstType, color: THREE.Color | null, position: THREE.Vector3, size: number, delay: number, rocket = true) {
    const p = freePending();
    if (!p) return;
    p.used = true;
    p.type = type;
    if (color) p.color.copy(color);
    else randomColor(p.color, type);
    p.position.copy(position);
    p.size = size;
    p.rocket = rocket;
    p.at = now + delay;
    p.silent = false;
    p.spell = false;
  }

  const spot = new THREE.Vector3();
  const volleyColor = new THREE.Color();

  function programme() {
    if (level === 0) return;
    if (now >= nextShell) {
      const type = randomType();
      if (level === 1) {
        shell(type, null, randomSpot(spot, 3, 12, 0.72, 250, 620), range(20, 34), 0);
        nextShell = now + range(1.6, 4.2);
      } else if (level === 2) {
        shell(type, null, randomSpot(spot, 2.5, 16, 0.75, 210, 520), range(26, 46), 0);
        if (rnd() < 0.32) shell(randomType(), null, randomSpot(spot, 2.5, 14, 0.75, 220, 520), range(22, 38), range(0.1, 0.4));
        nextShell = now + range(0.45, 1.15);
      } else {
        shell(type, null, randomSpot(spot, 2.5, 21, 0.72, 210, 500), range(30, 56), 0, rnd() < 0.7);
        nextShell = now + range(0.11, 0.30);
      }
    }
    if (level === 3 && now >= nextVolley) {
      const kind = Math.floor(rnd() * 5);
      if (kind === 0) {
        // a fan of matching shells sweeping across the sky
        const type: BurstType = rnd() < 0.5 ? 'peony' : 'palm';
        randomColor(volleyColor, type);
        const dir = rnd() < 0.5 ? 1 : -1;
        const d = range(300, 400);
        for (let i = -3; i <= 3; i++) {
          const a = THREE.MathUtils.degToRad(i * 11 * dir);
          spot.set(Math.sin(a) * d, 1.65 + d * Math.tan(THREE.MathUtils.degToRad(12 - Math.abs(i) * 1.6)), -Math.cos(a) * d);
          shell(type, volleyColor, spot, 30, (i + 3) * 0.13);
        }
      } else if (kind === 1) {
        // one enormous golden willow over everything
        randomSpot(spot, 12, 17, 1, 300, 380);
        spot.x *= 0.4;
        shell('willow', GOLD, spot, range(78, 92), 0);
        shell('crackle', null, spot, 40, 0.5, false);
      } else if (kind === 2) {
        for (let i = 0; i < 5; i++) shell('chrysanthemum', null, randomSpot(spot, 4, 18, 0.9, 260, 430), range(48, 66), i * 0.04);
      } else if (kind === 3) {
        randomColor(volleyColor, 'ring');
        randomSpot(spot, 7, 13, 1, 260, 340);
        shell('ring', volleyColor, spot, 52, 0);
        shell('ring', null, spot, 34, 0.22, false);
        shell('peony', null, spot, 20, 0.44, false);
        shell('heart', null, randomSpot(spot, 6, 14, 1, 230, 330), 34, 0.3);
      } else {
        // all around the hotel, close and high
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + range(-0.3, 0.3);
          const d = range(170, 260);
          spot.set(Math.sin(a) * d, range(40, 120), -Math.cos(a) * d);
          shell(randomType(), null, spot, range(30, 46), i * 0.09);
        }
      }
      nextVolley = now + range(1.7, 2.9);
    }
  }

  function setFireworks(l: 0 | 1 | 2 | 3) {
    if (l === level) return;
    level = l;
    nextShell = now + (l === 1 ? range(0.3, 1.2) : 0.05);
    nextVolley = now + 0.2;
  }

  function spell(text: string, position: THREE.Vector3, color: number, size: number) {
    let s = spells.find((x) => !x.active);
    if (!s) s = spells.reduce((best, x) => (x.age > best.age ? x : best), spells[0]);
    const count = sampleText(text, textScratch);
    const target3 = s.points.geometry.getAttribute('aTarget') as THREE.BufferAttribute;
    const arr = target3.array as Float32Array;
    for (let i = 0; i < count; i++)
      for (let g = 0; g < GHOSTS; g++) arr.set([textScratch[i * 3], textScratch[i * 3 + 1], textScratch[i * 3 + 2]], (i * GHOSTS + g) * 3);
    target3.needsUpdate = true;
    s.points.geometry.setDrawRange(0, count * GHOSTS);
    s.color.set(color);
    const u = s.points.material.uniforms;
    u.uOrigin.value.copy(position);
    u.uCol.value.copy(s.color);
    u.uSize.value = size;
    // the lettering faces the suite
    const toSuite = u.uN.value.set(-position.x, 0, -position.z).normalize() as THREE.Vector3;
    u.uR.value.crossVectors(UP, toSuite).normalize();
    u.uU.value.crossVectors(toSuite, u.uR.value).normalize();
    // three rockets climb to meet it
    const spread = size * 0.75;
    let longest = 0;
    for (let i = -1; i <= 1; i++) {
      spot.copy(position).addScaledVector(u.uR.value, i * spread);
      const p = freePending();
      if (!p) break;
      p.used = true;
      p.rocket = false;
      p.type = 'peony';
      p.size = size * 0.3;
      p.color.copy(s.color);
      p.position.copy(spot);
      p.silent = i !== 0;
      p.spell = false;
      const dur = raise(p);
      longest = Math.max(longest, dur);
      p.at = now + dur;
    }
    // hidden (negative age) until the rockets arrive
    s.active = true;
    s.age = -longest;
    s.points.visible = true;
    u.uT.value = s.age;
    const p = freePending();
    if (!p) return;
    p.used = true;
    p.rocket = false;
    p.type = 'chrysanthemum';
    p.size = size;
    p.color.copy(s.color);
    p.position.copy(position);
    p.silent = false;
    p.spell = true;
    p.at = now + longest;
  }

  const chosen = new Uint8Array(BURSTS);
  const strength = new Float32Array(BURSTS);

  function update(dt: number, playerPosition: THREE.Vector3) {
    now += dt;
    player.copy(playerPosition);
    if (compiled < 3) compiled++;
    programme();
    for (const p of pending) if (p.used && p.at <= now) fire(p);

    target.setRGB(0, 0, 0);
    for (let i = 0; i < BURSTS; i++) {
      const b = bursts[i];
      strength[i] = 0;
      if (!b.active) {
        // drawn (and culled) for the first frames so the shader is compiled up front
        if (compiled >= 3) b.mesh.visible = false;
        continue;
      }
      b.age += dt;
      if (b.age > b.life) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      b.mesh.material.uniforms.uT.value = b.age;
      let I = (1 - Math.exp(-b.age * 34)) * Math.exp(-b.age / b.tau);
      if (b.type === 'crackle' && b.age > 0.8) I += 0.22 * Math.max(0, Math.sin(b.age * 47) * Math.sin(b.age * 29)) * Math.max(0, 1 - b.age / b.life);
      strength[i] = I * (b.size / 40);
      const k = I * b.peak;
      target.r += b.color.r * k + 0.08 * k;
      target.g += b.color.g * k + 0.06 * k;
      target.b += b.color.b * k + 0.05 * k;
    }
    for (const s of spells) {
      if (!s.active) {
        if (compiled >= 3) s.points.visible = false;
        continue;
      }
      s.age += dt;
      s.points.material.uniforms.uT.value = s.age;
      if (s.age > 10.5) {
        s.active = false;
        s.points.visible = false;
        continue;
      }
      const k = 0.34 * THREE.MathUtils.clamp(s.age * 3, 0, 1) * (1 - THREE.MathUtils.smoothstep(s.age, 4.5, 8));
      target.r += s.color.r * k;
      target.g += s.color.g * k;
      target.b += s.color.b * k;
    }
    for (const r of rockets) {
      if (!r.active) {
        if (compiled >= 3) r.points.visible = false;
        continue;
      }
      r.age += dt;
      r.points.material.uniforms.uT.value = r.age;
      if (r.age > r.dur + 1.0) {
        r.active = false;
        r.points.visible = false;
      }
    }

    // soft ceiling so a finale cannot bleach the room
    const m = Math.max(target.r, target.g, target.b);
    if (m > 1e-4) target.multiplyScalar((1.5 * (1 - Math.exp(-m / 1.5))) / m);
    flash.lerp(target, 1 - Math.exp(-dt * 24));
    shared.uFlash.value.copy(flash);

    // the four brightest bursts light the city
    chosen.fill(0);
    for (let k = 0; k < 4; k++) {
      let best = -1;
      for (let i = 0; i < BURSTS; i++) if (!chosen[i] && strength[i] > 0.02 && (best < 0 || strength[i] > strength[best])) best = i;
      const col = shared.uBurstCol.value[k];
      if (best < 0) {
        col.setRGB(0, 0, 0);
        continue;
      }
      chosen[best] = 1;
      col.copy(bursts[best].color).multiplyScalar(Math.min(1.4, strength[best]));
      shared.uBurstPos.value[k].copy(bursts[best].position);
    }
  }

  return {
    group,
    flash,
    update,
    launch,
    spell,
    setFireworks,
    onLaunch: (cb: (p: THREE.Vector3) => void) => void launchCbs.push(cb),
    onBurst: (cb: (e: BurstEvent) => void) => void burstCbs.push(cb),
  };
}
