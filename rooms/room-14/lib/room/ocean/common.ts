/*
 * Shared pieces of the ocean: uniforms, GLSL helpers, material factory,
 * deterministic randomness, terrain height and a small geometry builder.
 */
import * as THREE from "three";
import { SEABED_Y } from "../types";

export type Quality = "high" | "low";

export function createShared() {
  return {
    uTime: { value: 0 },
    /** adapted darkness: follows the lamps with the inertia of an eye */
    uDark: { value: 0 },
    /** how much lamp light still spills out of the window */
    uLamp: { value: 1 },
    uPresence: { value: 0 },
    /** accumulated swirl of the marine snow */
    uSwirl: { value: 0 },
    /** xyz = knock position, w = age in seconds */
    uTaps: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, -100, 1000)) },
    /** centre of the far hotel, for the haze behind it */
    uHaze: { value: new THREE.Vector3(-1.0, 1.6, -38) },
    /** headlamp of the shuttle */
    uBeamPos: { value: new THREE.Vector3(0, -100, 0) },
    uBeamDir: { value: new THREE.Vector3(1, 0, 0) },
    uBeam: { value: 0 },
  };
}
export type Shared = ReturnType<typeof createShared>;

/** A part of the ocean with its own per-frame work. */
export interface Part {
  objects: THREE.Object3D[];
  update?(dt: number, elapsed: number, state: FrameState): void;
  tap?(point: THREE.Vector3): void;
}

export interface FrameState {
  dark: number;
  lamp: number;
  presence: number;
}

/* ------------------------------------------------------------------ GLSL -- */

const GLSL_COMMON = /* glsl */ `
uniform float uTime;
uniform float uDark;
uniform float uLamp;
uniform float uPresence;
uniform vec4 uTaps[4];

#ifndef TAU
#define TAU 6.28318530718
#endif

float hash11(float p){ p = fract(p*0.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash13(vec3 p3){ p3 = fract(p3*0.1031); p3 += dot(p3, p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
float noise2(vec2 x){
  vec2 i = floor(x); vec2 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1.0,0.0)), f.x),
             mix(hash12(i+vec2(0.0,1.0)), hash12(i+vec2(1.0,1.0)), f.x), f.y);
}
float noise3(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash13(i), hash13(i+vec3(1,0,0)), f.x),
                 mix(hash13(i+vec3(0,1,0)), hash13(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i+vec3(0,0,1)), hash13(i+vec3(1,0,1)), f.x),
                 mix(hash13(i+vec3(0,1,1)), hash13(i+vec3(1,1,1)), f.x), f.y), f.z);
}

/* how startled something near a knock is (0..1) */
float startle(vec3 p, float radius) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uTaps[i].w;
    if (age < 6.0) {
      vec3 d = p - uTaps[i].xyz; d.z *= 0.3;
      float near = 1.0 - smoothstep(radius*0.45, radius, length(d));
      s = max(s, near * smoothstep(0.0, 0.2, age) * (1.0 - smoothstep(1.4, 5.0, age)));
    }
  }
  return s;
}

/* an expanding shell of light running out from a knock */
float tapWave(vec3 p) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uTaps[i].w;
    if (age < 4.0) {
      float d = distance(p, uTaps[i].xyz);
      float front = d - age*3.4;
      s += exp(-front*front*5.0) * exp(-age*1.15) * (1.0 - smoothstep(2.5, 7.0, d));
    }
  }
  return s;
}
`;

const GLSL_VERTEX = /* glsl */ `
#include <fog_pars_vertex>
${GLSL_COMMON}
#ifdef USE_FOG
uniform float fogDensity;
#endif
/* the same attenuation as fogAmount, for things faded per vertex */
float fogAt(float viewZ, float k) {
#ifdef USE_FOG
  float x = fogDensity * k * viewZ;
  return 1.0 - exp(-x*x);
#else
  return 0.0;
#endif
}
/* camera-facing quad; position.xy is the corner in -0.5..0.5 */
vec4 billboard(vec3 world, float size, out float dim) {
  vec4 mv = viewMatrix * vec4(world, 1.0);
  float minSize = max(-mv.z, 0.1) * 0.0026;
  dim = clamp(size / minSize, 0.0, 1.0);
  mv.xy += position.xy * max(size, minSize);
  return mv;
}
`;

const GLSL_FRAGMENT = /* glsl */ `
#include <fog_pars_fragment>
${GLSL_COMMON}
uniform vec3 uHaze;

/* colour of open water seen along the direction d; far things fade into it */
vec3 waterColor(vec3 d) {
  vec3 col = vec3(0.0);
#ifdef USE_FOG
  col = fogColor;
#endif
  float up = d.y;
  col += vec3(0.0004, 0.0030, 0.0070);
  col += vec3(0.0020, 0.0180, 0.0340) * smoothstep(-0.26, 0.10, up);
  col += vec3(0.0000, 0.0030, 0.0200) * smoothstep(0.05, 0.55, up);
  col *= 1.0 - 0.45 * smoothstep(0.35, 1.0, up);
  col *= mix(vec3(1.0), vec3(0.42, 0.40, 0.72), uDark);
  vec3 h = normalize(uHaze - cameraPosition);
  vec3 dh = d - h; dh.y *= 2.4;
  float g = exp(-dot(dh,dh)*11.0);
  col += g * mix(vec3(0.008, 0.044, 0.058), vec3(0.002, 0.018, 0.038), uDark);
  col *= 1.0 - 0.42*uPresence;
  return col;
}

/* FogExp2 with a scale on the density (lights carry further than shapes) */
float fogAmount(float k) {
#ifdef USE_FOG
  float x = fogDensity * k * vFogDepth;
  return 1.0 - exp(-x*x);
#else
  return 0.0;
#endif
}
`;

const GLSL_OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

export interface MaterialOptions {
  vertex: string;
  /** body of the fragment shader; must write gl_FragColor in main() */
  fragment: string;
  uniforms?: Record<string, THREE.IUniform>;
  blend?: "opaque" | "add" | "premultiplied";
  side?: THREE.Side;
  depthWrite?: boolean;
}

export function oceanMaterial(shared: Shared, o: MaterialOptions): THREE.ShaderMaterial {
  const blend = o.blend ?? "opaque";
  const uniforms = Object.assign(
    THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    shared,
    o.uniforms ?? {},
  );
  const fragment = o.fragment.replace(/\}\s*$/, `${GLSL_OUTPUT}\n}`);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: GLSL_VERTEX + o.vertex,
    fragmentShader: GLSL_FRAGMENT + fragment,
    fog: true,
    side: o.side ?? THREE.FrontSide,
  });
  if (blend === "add") {
    mat.transparent = true;
    mat.blending = THREE.AdditiveBlending;
    mat.depthWrite = false;
  } else if (blend === "premultiplied") {
    mat.transparent = true;
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.OneFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    mat.depthWrite = false;
  }
  if (o.depthWrite !== undefined) mat.depthWrite = o.depthWrite;
  return mat;
}

/** A unit quad drawn `count` times, with the given per-instance attributes. */
export function quadInstances(
  count: number,
  attributes: Record<string, [Float32Array, number]>,
): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
      3,
    ),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [name, [array, size]] of Object.entries(attributes)) {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(array, size));
  }
  g.instanceCount = count;
  return g;
}

/** An instanced copy of a base geometry with per-instance attributes. */
export function instanced(
  base: THREE.BufferGeometry,
  count: number,
  attributes: Record<string, [Float32Array, number]>,
): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  for (const [name, attribute] of Object.entries(base.attributes)) g.setAttribute(name, attribute);
  if (base.index) g.setIndex(base.index);
  for (const [name, [array, size]] of Object.entries(attributes)) {
    g.setAttribute(name, new THREE.InstancedBufferAttribute(array, size));
  }
  g.instanceCount = count;
  return g;
}

export function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  renderOrder = 0,
): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.frustumCulled = false;
  m.renderOrder = renderOrder;
  return m;
}

/* ------------------------------------------------------------ randomness -- */

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let xf = x - xi, yf = y - yi, zf = z - zi;
  xf = xf * xf * (3 - 2 * xf);
  yf = yf * yf * (3 - 2 * yf);
  zf = zf * zf * (3 - 2 * zf);
  const l = THREE.MathUtils.lerp;
  return l(
    l(
      l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), xf),
      l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), xf),
      yf,
    ),
    l(
      l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), xf),
      l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), xf),
      yf,
    ),
    zf,
  );
}

export function fbm(x: number, y: number, z = 0): number {
  return (
    noise3(x, y, z) * 0.57 +
    noise3(x * 2.1 + 7.3, y * 2.1, z * 2.1) * 0.29 +
    noise3(x * 4.3, y * 4.3 + 3.1, z * 4.3) * 0.14
  );
}

export const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

/** Height of the sea floor. */
export function terrainHeight(x: number, z: number): number {
  const d = Math.max(0, -z - 4.5);
  let h = SEABED_Y - 0.06;
  h += (noise3(x * 0.42, z * 0.42, 1.5) - 0.5) * 0.22;
  h += (fbm(x * 0.13, z * 0.13) - 0.5) * 1.7 * smooth(6, 18, d);
  // ridges that close off the far distance and the sides
  h += smooth(36, 62, d) * fbm(x * 0.09 + 3, z * 0.09) * 6.5;
  h += smooth(9, 28, Math.abs(x)) * fbm(x * 0.11 + 10, z * 0.11 + 2) * 3.4;
  return h;
}

/* ------------------------------------------------------- geometry builder -- */

const _t = new THREE.Vector3();
const _n = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _nm = new THREE.Matrix3();

/**
 * Collects triangles into one geometry. `aData` carries (kind, s, rand, extra)
 * and `aAux` a free vec3 (usually the root of a part).
 */
export class Builder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private data: number[] = [];
  private aux: number[] = [];
  private idx: number[] = [];
  count = 0;

  vertex(
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    kind = 0, s = 0, rand = 0, extra = 0,
    ax = 0, ay = 0, az = 0,
  ): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.data.push(kind, s, rand, extra);
    this.aux.push(ax, ay, az);
    return this.count++;
  }

  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  /** A tube along path(s), s in 0..1. */
  tube(
    path: (s: number, out: THREE.Vector3) => void,
    radius: (s: number) => number,
    segments: number,
    radial: number,
    kind: number,
    rand = 0,
    aux?: THREE.Vector3,
    sRange: [number, number] = [0, 1],
  ) {
    const start = this.count;
    const normal = new THREE.Vector3(1, 0, 0);
    const point = new THREE.Vector3();
    for (let i = 0; i <= segments; i++) {
      const s = i / segments;
      path(s, point);
      path(Math.min(1, s + 0.01), _p);
      path(Math.max(0, s - 0.01), _q);
      _t.subVectors(_p, _q).normalize();
      normal.addScaledVector(_t, -normal.dot(_t));
      if (normal.lengthSq() < 1e-4) normal.set(0, 0, 1).addScaledVector(_t, -_t.z);
      normal.normalize();
      _b.crossVectors(_t, normal);
      const r = radius(s);
      const sv = sRange[0] + (sRange[1] - sRange[0]) * s;
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        _n.copy(normal).multiplyScalar(Math.cos(a)).addScaledVector(_b, Math.sin(a));
        this.vertex(
          point.x + _n.x * r, point.y + _n.y * r, point.z + _n.z * r,
          _n.x, _n.y, _n.z,
          kind, sv, rand, r,
          aux?.x ?? 0, aux?.y ?? 0, aux?.z ?? 0,
        );
      }
    }
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < radial; j++) {
        const a = start + i * radial + j;
        const b = start + i * radial + ((j + 1) % radial);
        const c = a + radial;
        const d = b + radial;
        this.tri(a, b, c);
        this.tri(b, d, c);
      }
    }
  }

  /** Merge an existing geometry, transformed. */
  add(
    geometry: THREE.BufferGeometry,
    matrix: THREE.Matrix4 | null,
    kind = 0,
    s = 0,
    rand = 0,
    aux?: THREE.Vector3,
    extra = 0,
  ) {
    const p = geometry.attributes.position;
    const n = geometry.attributes.normal;
    const start = this.count;
    if (matrix) _nm.getNormalMatrix(matrix);
    for (let i = 0; i < p.count; i++) {
      _p.fromBufferAttribute(p, i);
      _n.fromBufferAttribute(n, i);
      if (matrix) {
        _p.applyMatrix4(matrix);
        _n.applyMatrix3(_nm).normalize();
      }
      this.vertex(
        _p.x, _p.y, _p.z, _n.x, _n.y, _n.z,
        kind, s, rand, extra, aux?.x ?? 0, aux?.y ?? 0, aux?.z ?? 0,
      );
    }
    const index = geometry.index;
    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        this.tri(start + index.getX(i), start + index.getX(i + 1), start + index.getX(i + 2));
      }
    } else {
      for (let i = 0; i < p.count; i += 3) this.tri(start + i, start + i + 1, start + i + 2);
    }
    geometry.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("aData", new THREE.Float32BufferAttribute(this.data, 4));
    g.setAttribute("aAux", new THREE.Float32BufferAttribute(this.aux, 3));
    g.setIndex(this.idx);
    return g;
  }
}
