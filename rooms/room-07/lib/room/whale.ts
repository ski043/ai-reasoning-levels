import * as THREE from "three";
import { BEAMS, NOISE, WATER } from "./glsl.ts";
import type { Assets } from "./load.ts";
import { build, lathe, merge } from "./shapes.ts";
import { clamp, dice, uniforms } from "./shared.ts";

/**
 * She is 44 metres long and swims with the lighthouse on her left. A point of her is given
 * by how far it lies behind the snout, how far to her left, and how high. The spine is
 * laid along her path anew for every frame, so she bends like something alive.
 */
const LONG = 44;
const SECTIONS = 40;
const STEP = LONG / (SECTIONS - 4);
const EYE_S = 8.6;
const BALL = 0.92;

type Row = [number, number, number, number, number];
/** Along the body: half width, height above and below the middle line, height of the middle line. */
const BODY: Row[] = [
  [0.0, 0.05, 0.05, 0.05, -0.35], [0.012, 0.62, 0.34, 0.5, -0.33], [0.03, 1.12, 0.62, 0.95, -0.3], [0.06, 1.72, 1.0, 1.6, -0.24], [0.1, 2.38, 1.5, 2.35, -0.14], [0.15, 2.95, 2.1, 3.0, -0.06], [0.2, 3.28, 2.65, 3.42, 0],
  [0.27, 3.6, 3.15, 3.7, 0], [0.36, 3.72, 3.35, 3.6, 0], [0.46, 3.45, 3.2, 3.15, 0.05], [0.56, 2.85, 2.8, 2.5, 0.12], [0.66, 2.05, 2.25, 1.85, 0.2], [0.75, 1.32, 1.65, 1.3, 0.28], [0.83, 0.8, 1.1, 0.95, 0.32], [0.9, 0.46, 0.7, 0.62, 0.34], [0.95, 0.3, 0.42, 0.38, 0.34], [1.0, 0.1, 0.1, 0.1, 0.34],
];

function girth(s: number): [number, number, number, number] {
  const t = clamp(s / LONG);
  let i = 0;
  while (i < BODY.length - 2 && BODY[i + 1][0] < t) i++;
  const at = (k: number) => BODY[clamp(k, 0, BODY.length - 1)];
  const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  const u = (t - p1[0]) / (p2[0] - p1[0]);
  const out: number[] = [];
  for (let c = 1; c <= 4; c++) {
    // Monotone enough for a body: tangents from the neighbours.
    const m1 = ((p2[c] - p0[c]) / Math.max(p2[0] - p0[0], 1e-6)) * (p2[0] - p1[0]);
    const m2 = ((p3[c] - p1[c]) / Math.max(p3[0] - p1[0], 1e-6)) * (p2[0] - p1[0]);
    const u2 = u * u;
    const u3 = u2 * u;
    out.push((2 * u3 - 3 * u2 + 1) * p1[c] + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * p2[c] + (u3 - u2) * m2);
  }
  return out as [number, number, number, number];
}

/** Outline of a section: angle 0 is her left, 90 degrees her back. */
function skinAt(s: number, a: number): [number, number] {
  const [w, top, low, mid] = girth(s);
  const c = Math.cos(a);
  const n = Math.sin(a);
  const x = Math.sign(c) * Math.abs(c) ** 0.88 * w;
  const y = Math.sign(n) * Math.abs(n) ** (n > 0 ? 0.95 : 0.84) * (n > 0 ? top : low) + mid;
  return [x, y];
}

const EYE_A = -0.115;
/** Her own frame is left-handed, so faces have to be listed the other way round. */
function mirror(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ix = g.index as THREE.BufferAttribute;
  for (let i = 0; i < ix.count; i += 3) {
    const t = ix.getX(i + 1);
    ix.setX(i + 1, ix.getX(i + 2));
    ix.setX(i + 2, t);
  }
  return g;
}

const eye = (() => {
  const p = skinAt(EYE_S, EYE_A);
  const q = skinAt(EYE_S, EYE_A + 0.02);
  const o = skinAt(EYE_S, EYE_A - 0.02);
  const tx = q[0] - o[0];
  const ty = q[1] - o[1];
  const l = Math.hypot(tx, ty);
  return { at: p, up: [tx / l, ty / l] as [number, number], out: [ty / l, -tx / l] as [number, number] };
})();
const bulge = (x: number, y: number) => 0.40 * Math.exp(-((x / 1.55) ** 2 + ((y - 0.06) / 1.2) ** 2));

/** Height of the bare flank over the plane of the eye. */
function flank(x: number, y: number): number {
  let best = 0;
  let err = 1e9;
  for (let k = -40; k <= 40; k++) {
    const p = skinAt(EYE_S - x, EYE_A + k * 0.02);
    const dx = p[0] - eye.at[0];
    const dy = p[1] - eye.at[1];
    const e = Math.abs(dx * eye.up[0] + dy * eye.up[1] - y);
    if (e < err) {
      err = e;
      best = dx * eye.out[0] + dy * eye.out[1];
    }
  }
  return best;
}

/** Least squares: height = k0 + k1 x + k2 y + k3 x² + k4 xy + k5 y². The eyelids are laid on it in the shader. */
function fitFlank(): number[] {
  const rows: number[][] = [];
  const goal: number[] = [];
  for (let x = -2; x <= 2.001; x += 0.4) for (let y = -1.8; y <= 1.801; y += 0.3) { rows.push([1, x, y, x * x, x * y, y * y]); goal.push(flank(x, y)); }
  const n = 6;
  const m = Array.from({ length: n }, (_, i) => Array.from({ length: n + 1 }, (_, j) => rows.reduce((sum, r, k) => sum + r[i] * (j < n ? r[j] : goal[k]), 0)));
  for (let i = 0; i < n; i++) {
    const d = m[i][i];
    for (let j = i; j <= n; j++) m[i][j] /= d;
    for (let k = 0; k < n; k++) if (k !== i) { const f = m[k][i]; for (let j = i; j <= n; j++) m[k][j] -= f * m[i][j]; }
  }
  return m.map((r) => r[n]);
}

const SPINE = /* glsl */ `
uniform vec4 uSpine[${SECTIONS}];
/** Frame of a section: middle, forward, left, up. The fourth number of the spine is roll. */
void section(float s, out vec3 c, out vec3 f, out vec3 left, out vec3 up) {
  float k = clamp(s / ${STEP.toFixed(5)} + 1.0, 1.0, ${(SECTIONS - 2.001).toFixed(3)});
  int i = int(floor(k));
  float t = k - float(i);
  vec4 p0 = uSpine[i - 1], p1 = uSpine[i], p2 = uSpine[i + 1], p3 = uSpine[i + 2];
  vec4 a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3, b = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3, d = 0.5 * (p2 - p0);
  vec4 q = ((a * t + b) * t + d) * t + p1;
  vec4 v = (3.0 * a * t + 2.0 * b) * t + d;
  c = q.xyz;
  f = -normalize(v.xyz);
  left = normalize(cross(vec3(0.0, 1.0, 0.0), f));
  up = cross(f, left);
  float cr = cos(q.w), sr = sin(q.w);
  vec3 l = left * cr + up * sr;
  up = up * cr - left * sr;
  left = l;
}
`;

const SKIN = /* glsl */ `
uniform sampler2D uHide;
uniform sampler2D uRough;
uniform float uStars;
uniform float uSong;

vec3 hide(vec3 p, vec3 n, vec2 at, float belly, vec2 slope, float dark, vec3 tx, vec3 ty) {
  vec3 v = normalize(cameraPosition - p);
  vec2 uv = at * 0.42;
  vec2 a = texture2D(uRough, uv).xy * 2.0 - 1.0, b = texture2D(uRough, uv * 4.7 + 0.31).xy * 2.0 - 1.0;
  slope += a * 1.15 + b * 0.6;
  vec3 m = normalize(n - tx * slope.x - ty * slope.y);
  vec3 tint = texture2D(uHide, uv * 0.6).rgb;
  float mottled = fbm2(at * 0.55);
  vec3 base = mix(vec3(0.018, 0.028, 0.037), vec3(0.125, 0.135, 0.130), belly);
  base *= 0.40 + 1.7 * dot(tint, vec3(0.45)) * (0.55 + 0.9 * noise2(at * 2.3 + 7.0));
  base = mix(base, vec3(0.105, 0.115, 0.108), smoothstep(0.58, 0.80, mottled) * 0.45);
  // Scars: a long life among rocks and squid. Short, bent, and few.
  float scar = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 q = at * (0.62 + 0.45 * float(i)) + float(i) * 17.0, k = floor(q), w = fract(q) - 0.5;
    vec2 r = hash22(k + 5.0);
    float an = r.x * 6.2832, on = step(0.52, r.y);
    w = mat2(cos(an), sin(an), -sin(an), cos(an)) * w;
    w.y += w.x * w.x * (r.y - 0.3) * 1.6 + 0.02 * (noise2(q * 9.0) - 0.5);
    float length_ = smoothstep(0.40, 0.18, abs(w.x));
    scar += on * length_ * (smoothstep(0.016, 0.003, abs(w.y)) + 0.7 * smoothstep(0.012, 0.002, abs(w.y - 0.045 * r.x)));
  }
  base += vec3(0.105, 0.115, 0.108) * min(scar, 1.0) * 0.7;
  base *= 1.0 - 0.72 * dark;
  vec3 light = min(lampUnderWater(p, m), vec3(3.4, 2.6, 1.75)) * barShadow(p);
  vec3 h = normalize(normalize(LENS - p) + v);
  float nv = clamp(dot(m, v), 0.0, 1.0);
  vec3 colour = base * (light * 1.25 + uDusk * (1.2 + n.y) * 2.0);
  colour += light * (0.085 * pow(max(dot(m, h), 0.0), 18.0) + 0.16 * pow(max(dot(m, h), 0.0), 120.0)) * (1.0 - 0.6 * dark);
  colour += vec3(0.004, 0.012, 0.015) * pow(1.0 - nv, 3.0);
  // The stars on her flank. When she sings, light runs along them.
  vec2 g = at * vec2(0.86, 0.95), cell = floor(g);
  vec3 stars = vec3(0.0);
  for (int j = 0; j < 4; j++) {
    vec2 c = cell + vec2(float(j & 1), float(j >> 1)) - step(fract(g), vec2(0.5));
    vec2 r = hash22(c + 3.0);
    // One of them would lie right in the bend where the fluke begins.
    if (r.x + r.y > 1.18 || c == vec2(36.0, 1.0)) continue;
    vec2 o = g - c - 0.25 - 0.5 * hash22(c + 40.0);
    float size = 0.022 + 0.055 * pow(hash12(c + 11.0), 3.0), e = length(o) / size;
    float wave = 0.55 + 0.45 * sin(at.x * 0.42 + uTime * 2.6 + r.x * 3.0);
    float beat = mix(0.75 + 0.25 * sin(uTime * (0.7 + r.y) + r.x * 60.0), 0.35 + 1.9 * pow(wave, 4.0), uSong);
    stars += (exp(-e * e * 1.6) * 2.6 + 0.16 / (1.0 + e * e * 0.9)) * beat * mix(vec3(0.25, 0.85, 1.0), vec3(0.62, 1.0, 0.72), r.x);
  }
  float d = length(p - cameraPosition);
  colour += stars * uStars * (1.0 - 0.75 * belly) * exp(vec3(0.05, 0.006, 0.004) * d) * 1.15;
  return colour;
}
`;

const VARY = /* glsl */ `
varying vec3 vPos;
varying vec3 vNor;
varying vec3 vFwd;
varying vec3 vUp;
varying vec3 vOwn;
varying vec2 vSkin;
`;

/** Where the edges of the lids are, in metres round the middle of the eye. x points to the snout. */
const LIDS = /* glsl */ `
uniform float uOpen;
uniform float uSmile;
uniform float uFlank[6];
float corner(float x) { return pow(max(1.0 - x * x / 0.70, 0.0), 0.72); }
float seam(float x) { return -0.13 * max(1.0 - x * x / 0.70, 0.0) + 0.05 * x - 0.02; }
float lidEdge(float x, float upper) { return seam(x) + uOpen * (upper > 0.0 ? 0.68 : -0.24 + 0.17 * uSmile) * corner(x + (upper > 0.0 ? 0.04 : -0.03)); }
float bare(vec2 p) { return uFlank[0] + uFlank[1] * p.x + uFlank[2] * p.y + uFlank[3] * p.x * p.x + uFlank[4] * p.x * p.y + uFlank[5] * p.y * p.y; }
const float FRONT = 0.36;
float ball(vec2 p, float r) { return sqrt(max(r * r - dot(p, p), 0.0)) + FRONT - ${BALL.toFixed(2)}; }
float lidHeight(vec2 p) {
  float swell = 0.40 * exp(-(p.x * p.x / 2.40 + (p.y - 0.06) * (p.y - 0.06) / 1.44));
  float a = bare(p) + swell;
  float b = ball(p, ${(BALL + 0.075).toFixed(3)});
  float k = 0.16, h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  float z = mix(a, b, h) + k * h * (1.0 - h) * 0.5;
  // The upper lid folds under a heavy crease, the lower one sits on two soft bags.
  float side = smoothstep(1.35, 0.4, abs(p.x));
  float up = p.y - (0.66 - 0.30 * p.x * p.x), down = p.y + (0.50 - 0.22 * p.x * p.x);
  z += side * (0.085 * exp(-pow((up - 0.10) / 0.11, 2.0)) - 0.085 * exp(-pow(up / 0.045, 2.0)));
  z += side * (0.05 * exp(-pow((down + 0.09) / 0.09, 2.0)) - 0.06 * exp(-pow(down / 0.04, 2.0)) - 0.035 * exp(-pow((down + 0.21) / 0.045, 2.0)));
  return z;
}
`;

export class Whale {
  readonly group = new THREE.Group();
  private readonly spine = Array.from({ length: SECTIONS }, () => new THREE.Vector4());
  private readonly gaze = new THREE.Vector3(0, 0, 1);
  private readonly own = {
    uSpine: { value: this.spine },
    uStars: { value: 0 },
    uSong: { value: 0 },
    uOpen: { value: 0 },
    uSmile: { value: 0 },
    uFlank: { value: fitFlank() },
    uHide: { value: null as THREE.Texture | null },
    uRough: { value: null as THREE.Texture | null },
    uBall: { value: new THREE.Vector3() },
    uGaze: { value: this.gaze },
    uPupil: { value: 0.6 },
    uGuest: { value: new THREE.Vector3() },
    uAxisF: { value: new THREE.Vector3(1, 0, 0) },
    uAxisU: { value: new THREE.Vector3(0, 1, 0) },
    uAxisO: { value: new THREE.Vector3(0, 0, 1) },
    uLit: { value: 1 },
  };
  /** Middle of the eye in the world, for sound and for whoever wants to look at her. */
  readonly eyeAt = new THREE.Vector3();

  constructor(assets: Assets) {
    this.own.uHide.value = assets.texture("tex/skin_c");
    this.own.uRough.value = assets.texture("tex/skin_n");
    this.group.add(this.body(), this.limbs(), this.lids(), this.eyeball(), this.riders());
    this.group.visible = false;
    for (const c of this.group.children) c.frustumCulled = false;
  }

  set stars(v: number) { this.own.uStars.value = v; }
  set song(v: number) { this.own.uSong.value = v; }
  set open(v: number) { this.own.uOpen.value = v; }
  set smile(v: number) { this.own.uSmile.value = v; }
  set pupil(v: number) { this.own.uPupil.value = v; }
  set lit(v: number) { this.own.uLit.value = v; }

  /** Lays her along a path. `at` gives a place and a roll for a distance along it. */
  lay(at: (d: number, out: THREE.Vector4) => void, head: number, stroke: number) {
    for (let i = 0; i < SECTIONS; i++) {
      const s = (i - 1) * STEP;
      at(head - s, this.spine[i]);
      const t = clamp(s / LONG, 0, 1.05);
      this.spine[i].y += Math.sin(stroke - t * 5.2) * 1.9 * t ** 2.4 + Math.sin(stroke) * 0.05;
    }
    const c = new THREE.Vector3();
    const { uAxisF, uAxisU, uAxisO, uBall } = this.own;
    const left = new THREE.Vector3();
    const up = new THREE.Vector3();
    this.section(EYE_S, c, uAxisF.value, left, up);
    uAxisO.value.copy(left).multiplyScalar(eye.out[0]).addScaledVector(up, eye.out[1]);
    uAxisU.value.copy(left).multiplyScalar(eye.up[0]).addScaledVector(up, eye.up[1]);
    uBall.value.copy(c).addScaledVector(left, eye.at[0]).addScaledVector(up, eye.at[1]).addScaledVector(uAxisO.value, 0.36 - BALL);
    this.eyeAt.copy(uBall.value).addScaledVector(uAxisO.value, BALL);
  }

  /** She looks at something, as far as an eye can turn. */
  look(target: THREE.Vector3, dt: number, speed = 5) {
    const d = target.clone().sub(this.own.uBall.value).normalize();
    const o = this.own.uAxisO.value;
    const c = d.dot(o);
    const most = Math.cos(0.5);
    if (c < most) d.addScaledVector(o, -c).normalize().multiplyScalar(Math.sin(0.5)).addScaledVector(o, most);
    this.gaze.lerp(d, 1 - Math.exp(-speed * dt)).normalize();
    this.own.uGuest.value.copy(target);
  }

  private section(s: number, c: THREE.Vector3, f: THREE.Vector3, left: THREE.Vector3, up: THREE.Vector3) {
    const k = clamp(s / STEP + 1, 1, SECTIONS - 2.001);
    const i = Math.floor(k);
    const t = k - i;
    const [p0, p1, p2, p3] = [this.spine[i - 1], this.spine[i], this.spine[i + 1], this.spine[i + 2]];
    const mix = (key: "x" | "y" | "z" | "w"): [number, number] => {
      const a = -0.5 * p0[key] + 1.5 * p1[key] - 1.5 * p2[key] + 0.5 * p3[key];
      const b = p0[key] - 2.5 * p1[key] + 2 * p2[key] - 0.5 * p3[key];
      const d = 0.5 * (p2[key] - p0[key]);
      return [((a * t + b) * t + d) * t + p1[key], (3 * a * t + 2 * b) * t + d];
    };
    const [x, y, z, w] = [mix("x"), mix("y"), mix("z"), mix("w")];
    c.set(x[0], y[0], z[0]);
    f.set(-x[1], -y[1], -z[1]).normalize();
    const l = new THREE.Vector3(0, 1, 0).cross(f).normalize();
    const u = f.clone().cross(l);
    left.copy(l).multiplyScalar(Math.cos(w[0])).addScaledVector(u, Math.sin(w[0]));
    up.copy(u).multiplyScalar(Math.cos(w[0])).addScaledVector(l, -Math.sin(w[0]));
  }

  private material(vertexMain: string, fragmentMain: string, extra: Record<string, THREE.IUniform> = {}, double = false): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      name: "whale",
      side: double ? THREE.DoubleSide : THREE.FrontSide,
      vertexShader: `${VARY}${SPINE}${vertexMain}`,
      fragmentShader: `${VARY}${NOISE}${BEAMS}${WATER}${SKIN}${fragmentMain}`,
      uniforms: uniforms({ ...this.own, ...extra }),
    });
  }

  private body(): THREE.Mesh {
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    // More rings near the eye, more points on the side that passes the window.
    const rings: number[] = [];
    for (let s = 0; s < LONG; ) {
      rings.push(s);
      s += s < 1.2 ? 0.16 : Math.abs(s - EYE_S) < 2.6 ? 0.13 : s < 16 ? 0.26 : 0.42;
    }
    rings.push(LONG);
    const angles: number[] = [];
    for (let a = -Math.PI; a < Math.PI - 1e-6; ) {
      angles.push(a);
      a += Math.abs(a - EYE_A) < 0.62 ? 0.040 : Math.abs(a) < 1.6 ? 0.075 : 0.13;
    }
    angles.push(Math.PI);
    for (const s of rings) {
      let around = 0;
      let last: [number, number] | null = null;
      const start = position.length;
      for (const a of angles) {
        let [x, y] = skinAt(s, a);
        if (last) around += Math.hypot(x - last[0], y - last[1]);
        last = [x, y];
        const ex = EYE_S - s;
        const ey = (x - eye.at[0]) * eye.up[0] + (y - eye.at[1]) * eye.up[1];
        if (x > 0) {
          const h = bulge(ex, ey);
          x += eye.out[0] * h;
          y += eye.out[1] * h;
        }
        // The line of the mouth and the brow over the eye.
        if (s < 11) {
          const line = -0.35 - 0.10 * s - 0.018 * s * s - 0.9 * clamp((s - 6.4) / 4) ** 2;
          const g = Math.exp(-(((y - line) / 0.10) ** 2)) * clamp((10.4 - s) / 1.5) * clamp(s / 0.6);
          x *= 1 - 0.05 * g;
          const lip = Math.exp(-(((y - line - 0.28) / 0.22) ** 2)) * clamp((10 - s) / 3) * clamp(s / 1.5);
          x *= 1 + 0.035 * lip;
        }
        position.push(x, y, s);
        uv.push(s, around);
      }
      // Count the way round from her left side.
      const zero = angles.findIndex((a) => a >= 0);
      const shift = uv[(start / 3 + zero) * 2 + 1];
      for (let i = 0; i < angles.length; i++) uv[(start / 3 + i) * 2 + 1] -= shift;
    }
    const w = angles.length;
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < w - 1; j++) { const a = i * w + j; index.push(a, a + w + 1, a + 1, a, a + w, a + w + 1); }
    const g = build(position, null, uv, index);
    // Seam along the belly: both ends of a ring share a normal.
    const n = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < rings.length; i++) {
      const a = i * w;
      const b = a + w - 1;
      const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
    // Normals must point away from the middle.
    const side = Math.floor(rings.length / 2) * w + angles.findIndex((a) => a >= 0);
    if (n.getX(side) * position[side * 3] < 0) for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
    else mirror(g);
    return new THREE.Mesh(g, this.material(
      /* glsl */ `
        void main() {
          vec3 c, f, l, u;
          section(position.z, c, f, l, u);
          vPos = c + l * position.x + u * position.y;
          vNor = l * normal.x + u * normal.y - f * normal.z;
          vFwd = f; vUp = cross(vNor, f);
          vOwn = position; vSkin = uv;
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }
      `,
      /* glsl */ `
        void main() {
          float s = vOwn.z;
          vec2 e = vec2(${EYE_S.toFixed(2)} - s, dot(vOwn.xy - vec2(${eye.at[0].toFixed(4)}, ${eye.at[1].toFixed(4)}), vec2(${eye.up[0].toFixed(4)}, ${eye.up[1].toFixed(4)})));
          if (vOwn.x > 0.0 && length(e / vec2(1.62, 1.42)) < 1.0) discard;
          vec3 n = normalize(vNor), f = normalize(vFwd), u = normalize(cross(n, f));
          float belly = smoothstep(-0.25, -0.75, n.y) * smoothstep(0.3, 2.0, s);
          // Pleats from the chin to the navel.
          float pleat = smoothstep(-0.10, -0.42, n.y) * smoothstep(0.6, 2.5, s) * smoothstep(25.0, 18.0, s) * (vOwn.x > 0.0 ? smoothstep(1.45, 2.7, length(e * vec2(0.85, 1.0))) : 1.0);
          float q = vSkin.y * 3.1 + 0.25 * noise2(vec2(s * 0.5, vSkin.y));
          float groove = pow(0.5 + 0.5 * cos(q * 6.2832), 7.0);
          vec2 slope = vec2(0.0, sin(q * 6.2832) * 1.1 * pleat);
          float line = -0.35 - 0.10 * s - 0.018 * s * s - 0.9 * pow(clamp((s - 6.4) / 4.0, 0.0, 1.0), 2.0);
          float mouth = exp(-pow((vOwn.y - line) / 0.05, 2.0)) * smoothstep(10.4, 9.0, s);
          vec3 colour = hide(vPos, n, vSkin, max(belly, pleat * 0.5), slope, max(groove * pleat * 0.8, mouth), f, u);
          gl_FragColor = vec4(throughWater(colour, vPos), 1.0);
        }
      `,
    ));
  }

  /** Fins and flukes: thin wings between two outlines, given in the frame of the body. */
  private limbs(): THREE.Mesh {
    const parts: THREE.BufferGeometry[] = [];
    const wing = (rows: { at: [number, number, number]; to: [number, number, number]; thick: number }[], n = 11) => {
      const position: number[] = [];
      const uv: number[] = [];
      const index: number[] = [];
      const w = n * 2;
      rows.forEach((r, i) => {
        const a = new THREE.Vector3(...r.at);
        const b = new THREE.Vector3(...r.to);
        const span = rows[Math.min(i + 1, rows.length - 1)];
        const back = rows[Math.max(i - 1, 0)];
        const out = new THREE.Vector3(...span.at).add(new THREE.Vector3(...span.to)).sub(new THREE.Vector3(...back.at)).sub(new THREE.Vector3(...back.to));
        const flat = b.clone().sub(a).cross(out).normalize();
        for (let k = 0; k < w; k++) {
          // Close together at both edges, so that they come out round.
          const t = 0.5 - 0.5 * Math.cos((Math.PI * (k < n ? k : 2 * n - k)) / n);
          const side = k < n ? 1 : -1;
          const h = r.thick * 1.6 * (Math.sqrt(t) * (1 - t) * 1.6 + 0.02) * side;
          const p = a.clone().lerp(b, t).addScaledVector(flat, h);
          position.push(p.x, p.y, p.z);
          uv.push(p.z + 100, i * 0.5 + t * 2);
        }
      });
      for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < w; k++) { const a = i * w + k; const b = i * w + ((k + 1) % w); index.push(a, b, b + w, a, b + w, a + w); }
      const g = build(position, null, uv, index);
      parts.push(g);
    };
    /** More rows between the given ones, on a soft curve through them. */
    const soft = (rows: number[][], n: number) => Array.from({ length: n + 1 }, (_, i) => {
      const last = rows.length - 1;
      const j = Math.min(Math.floor((i / n) * last), last - 1);
      const t = (i / n) * last - j;
      const [a, b, c, d] = [rows[Math.max(j - 1, 0)], rows[j], rows[j + 1], rows[Math.min(j + 2, last)]];
      return b.map((_, q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3));
    });
    for (const side of [1, -1]) {
      // Fluke. It grows out of the tail long before it spreads.
      wing(soft([[0, 38.6, 43.75, 0.44], [0.32, 39.7, 43.95, 0.42], [0.8, 41.0, 44.25, 0.33], [1.9, 42.3, 44.75, 0.22], [3.2, 43.6, 45.4, 0.15], [4.3, 44.9, 46.1, 0.10], [5.1, 46.0, 46.65, 0.05], [5.5, 46.8, 46.9, 0.01]], 30).map(([x, s0, s1, thick]) => ({ at: [side * x, 0.34 + 0.05 * x, s0], to: [side * x, 0.34 + 0.05 * x, s1], thick })));
      // Pectoral fin, folded back along the flank.
      const rows = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const s = 12.6 + 8.6 * t;
        const knob = 0.10 * Math.sin(i * 2.4) * (1 - t);
        const chord = 1.9 * (1 - t ** 2.2) + 0.12;
        const reach = 3.1 + 0.55 * Math.sin(t * 2.6);
        const y = -1.75 - 1.9 * t + 0.5 * t * t;
        rows.push({ at: [side * reach, y + 0.36 * chord + knob, s - 0.4 * chord] as [number, number, number], to: [side * (reach + 0.12), y - 0.44 * chord, s + 0.55 * chord] as [number, number, number], thick: 0.22 * (1 - t) + 0.03 });
      }
      wing(rows);
    }
    wing(soft([[0, 27.2, 31.4, 0.18], [0.35, 28.3, 31.05, 0.14], [0.75, 29.5, 31.1, 0.10], [1.05, 30.6, 31.45, 0.05], [1.2, 31.6, 31.95, 0.01]], 24).map(([h, s0, s1, thick]) => ({ at: [0, 2.32 + h, s0], to: [0, 1.9 + h * 1.33, s1], thick })));
    return new THREE.Mesh(merge(parts), this.material(
      /* glsl */ `
        void main() {
          vec3 c, f, l, u;
          section(position.z, c, f, l, u);
          // Beyond the last section the tail goes straight on.
          c -= f * max(position.z - ${LONG.toFixed(1)}, 0.0);
          vPos = c + l * position.x + u * position.y;
          vNor = l * normal.x + u * normal.y - f * normal.z;
          vFwd = f; vUp = u; vOwn = position; vSkin = vec2(position.z, position.x + position.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }
      `,
      /* glsl */ `
        void main() {
          vec3 n = normalize(vNor), f = normalize(vFwd);
          if (dot(n, cameraPosition - vPos) < 0.0) n = -n;
          vec2 at = vSkin;
          float pale = smoothstep(0.35, 0.65, noise2(vSkin * 0.7)) * step(vOwn.z, 26.0) * 0.5;
          if (vOwn.z > 36.0) {
            // The flukes grow out of the tail. Close to it they are as round as it is, and carry the same marks.
            vec2 half_ = max(mix(vec2(0.46, 0.66), vec2(0.10), (vOwn.z - 39.6) / 4.4), 0.06), o = vec2(vOwn.x, vOwn.y - 0.34) / half_;
            float own = smoothstep(1.0, 3.2, length(o));
            vec3 up = normalize(vUp);
            n = normalize(mix(normalize(cross(up, f) * o.x / half_.x + up * o.y / half_.y), n, own));
            at.y = vOwn.y - 0.34 + max(abs(vOwn.x) - half_.x, 0.0);
            pale = smoothstep(-0.25, -0.75, n.y) * (1.0 - own);
          }
          vec3 u = normalize(cross(n, f));
          gl_FragColor = vec4(throughWater(hide(vPos, n, at, pale, vec2(0.0), 0.0, f, u), vPos), 1.0);
        }
      `, {}, true,
    ));
  }

  /** The skin round the eye with both lids. x along the body, y up, drawn on the flank by the shader. */
  private lids(): THREE.Mesh {
    const position: number[] = [];
    const index: number[] = [];
    const nx = 84;
    const ny = 40;
    for (const side of [1, -1]) {
      const base = position.length / 3;
      for (let i = 0; i <= nx; i++) {
        const a = (i / nx) * 2 - 1;
        for (let j = 0; j <= ny; j++) position.push(a, j, side);
      }
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const c = base + i * (ny + 1) + j;
        const d = c + ny + 1;
        if (side > 0) index.push(c, d, d + 1, c, d + 1, c + 1);
        else index.push(c, d + 1, d, c, c + 1, d + 1);
      }
    }
    const g = mirror(build(position, new Array(position.length).fill(0), null, index));
    return new THREE.Mesh(g, this.material(
      /* glsl */ `
        ${LIDS}
        void main() {
          float side = position.z, j = position.y;
          // Lines gather where the eye opens.
          float x = 1.72 * (position.x * 0.62 + 0.38 * position.x * position.x * position.x);
          float outer = 1.50 * sqrt(max(1.0 - x * x / 2.96, 0.0)) + 0.02;
          float edge = lidEdge(x, side);
          float b = max(j - 2.0, 0.0) / ${(ny - 2).toFixed(1)};
          float y = mix(edge, side * outer, pow(b, 1.55));
          vec2 p = vec2(x, y);
          float z = lidHeight(p);
          // The first two rows are the wet rim of the lid.
          float open = step(0.02, uOpen * corner(x));
          if (j < 0.5) z = mix(z, ball(p, ${BALL.toFixed(2)}) - 0.02, open);
          else if (j < 1.5) z -= 0.020 * open;
          z -= 0.12 * smoothstep(0.84, 1.0, b);
          vec2 h = vec2(0.02, 0.0);
          vec2 slope = vec2(lidHeight(p + h.xy) - lidHeight(p - h.xy), lidHeight(p + h.yx) - lidHeight(p - h.yx)) / 0.04;
          vec3 c, f, l, u;
          section(${EYE_S.toFixed(2)} - x, c, f, l, u);
          vec3 out_ = l * ${eye.out[0].toFixed(5)} + u * ${eye.out[1].toFixed(5)}, up = l * ${eye.up[0].toFixed(5)} + u * ${eye.up[1].toFixed(5)};
          vPos = c + l * ${eye.at[0].toFixed(5)} + u * ${eye.at[1].toFixed(5)} + up * y + out_ * z;
          vNor = normalize(out_ - f * slope.x - up * slope.y);
          vFwd = f; vUp = up;
          vOwn = vec3(p, j < 1.5 ? 1.0 - j * 0.4 : 0.0);
          vSkin = vec2(${EYE_S.toFixed(2)} - x, y + ${(-0.35).toFixed(2)});
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }
      `,
      /* glsl */ `
        ${LIDS}
        /** Folds that run round the eye, and crow's feet at its corners. */
        float folds(vec2 p) {
          float e = length(vec2(p.x / 1.02, (p.y - 0.02) / 0.70));
          float w = noise2(p * 2.6) * 1.5 + noise2(p * 7.0) * 0.35;
          float ring = sin(e * 24.0 + w * 3.0) * 0.5 + sin(e * 47.0 + w * 5.0) * 0.28;
          float a = atan(p.y + 0.04, abs(p.x) - 0.70);
          float feet = sin(a * 17.0 + w * 2.0) * smoothstep(0.75, 1.0, abs(p.x)) * smoothstep(1.75, 1.15, abs(p.x));
          return (ring * smoothstep(0.62, 0.95, e) * smoothstep(1.75, 0.95, e) * (1.0 - 0.6 * smoothstep(0.75, 1.0, abs(p.x))) + feet * 0.9) * 0.030 * smoothstep(1.62, 1.1, length(p / vec2(1.0, 0.87)));
        }
        void main() {
          vec3 n = normalize(vNor), f = normalize(vFwd), u = normalize(vUp);
          vec2 p = vOwn.xy, h = vec2(0.006, 0.0);
          float k = folds(p);
          vec2 slope = vec2(folds(p + h.xy) - k, folds(p + h.yx) - k) / 0.006;
          float up = p.y - (0.66 - 0.30 * p.x * p.x), down = p.y + (0.50 - 0.22 * p.x * p.x);
          float side = smoothstep(1.35, 0.4, abs(p.x));
          float dark = side * (0.8 * exp(-pow(up / 0.05, 2.0)) + 0.55 * exp(-pow(down / 0.045, 2.0))) + clamp(-k * 16.0, 0.0, 0.55);
          float edge = min(abs(p.y - lidEdge(p.x, 1.0)), abs(p.y - lidEdge(p.x, -1.0)));
          float rim = smoothstep(0.05, 0.0, edge) * step(abs(p.x), 0.86);
          // Towards its border it is as pale as the throat it lies on.
          float belly = smoothstep(-0.25, -0.75, n.y) * smoothstep(0.62, 0.98, length(p / vec2(1.62, 1.42)));
          vec3 colour = hide(vPos, n, vSkin, belly, slope, clamp(max(dark, rim * 0.75), 0.0, 1.0), f, u);
          // The rim is wet.
          vec3 v = normalize(cameraPosition - vPos), r = reflect(-v, normalize(n + 0.10 * vec3(noise2(p * 7.0) - 0.5)));
          vec3 l = normalize(LENS - vPos);
          colour += uLampTint * uLamp * max(rim, vOwn.z) * pow(max(dot(r, l), 0.0), 40.0) * 0.09 * smoothstep(0.1, 0.5, uOpen);
          gl_FragColor = vec4(throughWater(colour, vPos), 1.0);
        }
      `,
    ));
  }

  private eyeball(): THREE.Mesh {
    const g = mirror(new THREE.SphereGeometry(1, 72, 48));
    return new THREE.Mesh(g, this.material(
      /* glsl */ `
        uniform vec3 uBall, uAxisF, uAxisU, uAxisO;
        void main() {
          vec3 n = uAxisF * position.x + uAxisU * position.y + uAxisO * position.z;
          vPos = uBall + n * ${BALL.toFixed(2)};
          vNor = n; vFwd = uAxisF; vUp = uAxisU; vOwn = position; vSkin = position.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }
      `,
      /* glsl */ `
        ${LIDS}
        uniform vec3 uBall, uGaze, uGuest, uAxisF, uAxisU, uAxisO;
        uniform float uPupil, uLit;

        /** The lighthouse as it mirrors in her eye: a ring of bright diamonds, the lamp, and somebody at the window. */
        vec3 lantern(vec3 o, vec3 d) {
          vec3 q = o - LENS;
          float a = dot(d.xz, d.xz), b = dot(q.xz, d.xz), c = dot(q.xz, q.xz) - 25.0;
          float h = b * b - a * c;
          vec3 far = uDusk * 3.0 * (0.5 + 0.5 * d.y);
          if (h < 0.0 || b > 0.0) return far;
          float t = (-b - sqrt(h)) / a;
          vec3 p = o + d * t;
          float y = (p.y - 0.8) / 3.22;
          vec3 colour = far;
          float az = atan(-p.z, p.x) * 57.29578;
          vec2 l = abs(fract(vec2(az - y * 30.0, az + y * 30.0) / 30.0 + 0.5) - 0.5);
          float bars = smoothstep(0.018, 0.034, min(l.x, l.y));
          float inside = smoothstep(-0.02, 0.02, y) * smoothstep(1.02, 0.98, y);
          float s = max(-b / a, 0.0);
          vec3 near = q + d * s;
          float glow = 0.34 + 0.8 * exp(-dot(near.xz, near.xz) * 0.55) + 30.0 * exp(-dot(near.xz, near.xz) * 26.0) * exp(-near.y * near.y * 9.0) + 1.3 * smoothstep(0.95, 0.8, length(near.xz)) * smoothstep(1.4, 1.2, abs(near.y));
          // You.
          vec3 g = uGuest - o;
          float k = max(dot(g.xz, d.xz) / a, 0.0);
          vec3 m = o + d * k - uGuest;
          float side = length(m.xz);
          float head = length(vec2(side, m.y - 0.02) / vec2(0.105, 0.145)), body = length(vec2(side, m.y + 0.62) / vec2(0.24, 0.46));
          float you = smoothstep(0.85, 1.1, min(head, body));
          colour += uLampTint * uLamp * inside * bars * glow * mix(0.03, 1.0, you) + vec3(0.05, 0.03, 0.012) * inside * bars * (1.0 - uLamp);
          return colour;
        }

        void main() {
          vec3 v = normalize(cameraPosition - vPos), n = normalize(vNor);
          float c = dot(n, uGaze);
          // The cornea stands out a little over the iris.
          float cornea = smoothstep(0.66, 0.92, c);
          vec3 lens = normalize(n + (n - uGaze * c) * 0.55 * cornea);
          vec3 d = refract(-v, lens, 0.75);
          float depth = 0.80 * ${BALL.toFixed(2)};
          float t = (depth - dot(vPos - uBall, uGaze)) / min(dot(d, uGaze), -0.15);
          vec3 q = vPos + d * max(t, 0.0) - uBall - uGaze * depth;
          vec3 ex = normalize(uAxisF - uGaze * dot(uAxisF, uGaze)), ey = cross(uGaze, ex);
          if (dot(ey, uAxisU) < 0.0) ey = -ey;
          vec2 e = vec2(dot(q, ex), dot(q, ey));
          float rho = length(e) / 0.47, an = atan(e.y, e.x);
          // A whale's pupil is a lying bean.
          vec2 b = e / vec2(0.30, 0.185) / uPupil;
          b.y += 0.16 * b.x * b.x - 0.08;
          float pupil = length(b);
          float fibre = fbm2(vec2(an * 13.0, rho * 1.6)) * 0.6 + fbm2(vec2(an * 41.0 + 3.0, rho * 3.0)) * 0.4;
          vec3 iris = mix(vec3(0.52, 0.27, 0.075), vec3(0.075, 0.075, 0.065), smoothstep(0.35, 1.0, rho + (fibre - 0.5) * 0.5));
          iris *= 0.35 + 1.5 * fibre * fibre;
          iris += vec3(0.75, 0.46, 0.13) * smoothstep(1.75, 1.0, pupil) * (0.35 + 0.65 * fibre) * 0.55;
          iris *= smoothstep(0.96, 1.09, pupil);
          float white = smoothstep(0.96, 1.08, rho);
          vec3 ball = mix(vec3(0.20, 0.165, 0.14), vec3(0.055, 0.04, 0.036), smoothstep(1.0, 1.55, rho));
          float vein = pow(1.0 - abs(noise2(vec2(an * 5.0 + noise2(e * 9.0) * 1.5, rho * 3.0)) * 2.0 - 1.0), 14.0);
          ball = mix(ball, vec3(0.20, 0.035, 0.025), vein * 0.45);
          vec3 base = mix(iris, ball, white);
          vec3 toLamp = normalize(LENS - vPos);
          float facing = clamp(dot(n, toLamp) * 0.7 + 0.3, 0.0, 1.0);
          // Light falls through the cornea and lands on the far side of the iris.
          float caustic = 1.0 + 0.9 * smoothstep(0.2, 1.0, rho) * max(dot(normalize(e + 1e-4), -vec2(dot(toLamp, ex), dot(toLamp, ey))), 0.0);
          vec3 light = min(lampUnderWater(vPos, n), vec3(2.6, 2.1, 1.5)) * 1.2 * facing + uDusk * 2.0;
          vec3 colour = base * light * mix(caustic, 1.0, white);
          // In the dark the back of the eye throws light back.
          colour += vec3(0.05, 0.30, 0.24) * (1.0 - smoothstep(0.7, 1.02, pupil)) * (1.0 - uLit) * 0.10 * smoothstep(0.75, 1.0, dot(v, uGaze));
          // Shadow of the lids.
          vec2 p = vec2(dot(vPos - uBall, uAxisF), dot(vPos - uBall, uAxisU));
          float lid = smoothstep(0.0, 0.17, lidEdge(p.x, 1.0) - p.y) * smoothstep(0.0, 0.07, p.y - lidEdge(p.x, -1.0));
          colour *= 0.16 + 0.84 * lid;
          float fresnel = 0.028 + 0.972 * pow(1.0 - clamp(dot(lens, v), 0.0, 1.0), 5.0);
          vec3 r = reflect(-v, normalize(lens + 0.012 * (vec3(noise2(p * 9.0), noise2(p * 9.0 + 5.0), 0.5) - 0.5)));
          colour += lantern(vPos, r) * (fresnel * 1.5 + 0.02) * (0.35 + 0.65 * lid);
          gl_FragColor = vec4(throughWater(colour, vPos), 1.0);
        }
      `,
    ));
  }

  /** Barnacles and knobs that travel with her. */
  private riders(): THREE.Mesh {
    const cup = lathe([[1, -0.15], [0.86, 0.32], [0.62, 0.66], [0.46, 0.70], [0.36, 0.56], [0.24, 0.22]], 9, 0.5);
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(cup.index);
    g.setAttribute("position", cup.attributes.position);
    g.setAttribute("normal", cup.attributes.normal);
    const roll = dice(1911);
    const where: number[] = [];
    const lie: number[] = [];
    const put = (s: number, a: number, size: number, high: number) => {
      const p = skinAt(s, a);
      const ex = EYE_S - s;
      const ey = (p[0] - eye.at[0]) * eye.up[0] + (p[1] - eye.at[1]) * eye.up[1];
      if (p[0] > 0 && Math.hypot(ex / 1.7, ey / 1.35) < 1) return;
      const q = skinAt(s, a + 0.02);
      const o = skinAt(s, a - 0.02);
      const l = Math.hypot(q[0] - o[0], q[1] - o[1]);
      const n = [(q[1] - o[1]) / l, -(q[0] - o[0]) / l];
      const h = p[0] > 0 ? bulge(ex, ey) : 0;
      where.push(p[0] + n[0] * h, p[1] + n[1] * h, s, size);
      lie.push(n[0], n[1], roll(), high);
    };
    const patches: [number, number, number, number][] = [[1.2, 0.55, 26, 0.55], [3.6, 0.42, 22, 0.7], [5.6, -0.32, 16, 0.5], [6.6, 0.38, 20, 0.6], [10.9, 0.30, 30, 0.8], [11.6, -0.42, 22, 0.8], [15.5, 0.12, 34, 1.1], [18.4, -0.5, 26, 1.0], [22, 0.35, 32, 1.2], [26.5, -0.1, 26, 1.1], [31, 0.3, 20, 0.9], [35.5, 0.0, 14, 0.6]];
    for (const [s, a, n, spread] of patches)
      for (let i = 0; i < n; i++) {
        const q = roll() * 6.283;
        const d = Math.sqrt(roll()) * spread;
        const [w] = girth(s);
        put(Math.max(0.3, s + Math.cos(q) * d), a + (Math.sin(q) * d) / Math.max(w, 0.6), 0.035 + 0.085 * roll() ** 2, 1);
      }
    // Knobs on the upper jaw and along the chin, the way old whales have them.
    for (let i = 0; i < 26; i++) put(0.7 + i * 0.30, (i % 2 ? 0.62 : 0.34) + 0.12 * roll(), 0.10 + 0.07 * roll(), 0);
    for (let i = 0; i < 14; i++) put(0.6 + i * 0.36, -0.55 - 0.02 * i, 0.10 + 0.06 * roll(), 0);
    g.setAttribute("where_", new THREE.InstancedBufferAttribute(new Float32Array(where), 4));
    g.setAttribute("lie", new THREE.InstancedBufferAttribute(new Float32Array(lie), 4));
    g.instanceCount = where.length / 4;
    return new THREE.Mesh(g, this.material(
      /* glsl */ `
        attribute vec4 where_;
        attribute vec4 lie;
        void main() {
          vec3 c, f, l, u;
          section(where_.z, c, f, l, u);
          vec3 out_ = l * lie.x + u * lie.y, up = cross(out_, f);
          float a = lie.z * 6.283, ca = cos(a), sa = sin(a);
          vec3 x = f * ca + up * sa, z = up * ca - f * sa;
          vec3 p = position * where_.w, n = normal;
          // A knob is a barnacle that never opened: a smooth dome.
          if (lie.w < 0.5) { float r = length(position.xz); p = vec3(position.xz * where_.w, 0.0).xzy; p.y = where_.w * 0.72 * sqrt(max(1.0 - r * r, 0.0)) - 0.03; n = normalize(vec3(position.x, sqrt(max(1.02 - r * r, 0.0)), position.z)); }
          vPos = c + l * where_.x + u * where_.y + x * p.x + out_ * p.y + z * p.z;
          vNor = x * n.x + out_ * n.y + z * n.z;
          vFwd = f; vUp = up; vOwn = vec3(position.y, lie.w, lie.z); vSkin = vec2(where_.z, where_.y) + p.xz;
          gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
        }
      `,
      /* glsl */ `
        void main() {
          vec3 n = normalize(vNor);
          if (dot(n, cameraPosition - vPos) < 0.0) n = -n;
          vec3 colour;
          if (vOwn.y > 0.5) {
            float deep = smoothstep(0.62, 0.3, vOwn.x) * step(dot(n, normalize(vNor)), 0.0);
            vec3 base = mix(vec3(0.40, 0.38, 0.33), vec3(0.24, 0.26, 0.24), vOwn.z) * (0.65 + 0.6 * noise3(vPos * 26.0));
            base *= 1.0 - 0.85 * deep;
            vec3 light = min(lampUnderWater(vPos, n), vec3(3.0, 2.4, 1.6)) * barShadow(vPos);
            colour = base * (light + uDusk * 2.4);
          } else colour = hide(vPos, n, vSkin, 0.15, vec2(0.0), 0.0, normalize(vFwd), normalize(vUp));
          gl_FragColor = vec4(throughWater(colour, vPos), 1.0);
        }
      `, {}, true,
    ));
  }
}
