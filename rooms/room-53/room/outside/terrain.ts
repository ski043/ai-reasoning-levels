// The snowfield: a height function, its mesh, and a baked map holding the warm
// light pools, long blue moon shadows, the trodden lane and footprints.

import * as THREE from "three";
import {
  Bin,
  CHURCH,
  GLSL_FOG,
  GLSL_LIGHT,
  GLSL_NOISE,
  GLSL_SKY,
  GROUND,
  KEY_DIR,
  LANE,
  POND,
  RAIL,
  SQUARE,
  bakeAt,
  noise2,
  smooth,
  type Uniforms,
  type WarmLight,
} from "./common.ts";

export function heightAt(x: number, z: number): number {
  let h = GROUND + (noise2(x * 0.055 + 3.1, z * 0.055) - 0.5) * 1.3 + (noise2(x * 0.17, z * 0.17 + 9) - 0.5) * 0.35;
  // the church stands on a knoll
  h += 2.1 * (1 - smooth(9, 25, Math.hypot(x - (CHURCH.x - 5), z - CHURCH.z)));
  const ds = Math.hypot(x - SQUARE.x, z - SQUARE.z);
  h += (GROUND - h) * (1 - smooth(SQUARE.r, SQUARE.r + 6, ds));
  // river valley under the railway, then rising hills
  h -= 3.4 * Math.exp(-(((z - RAIL.z) / 13) ** 2));
  h += smooth(166, 208, -z) * (3.6 + 3.2 * noise2(x * 0.028, 1.7));
  h += smooth(55, 150, Math.abs(x)) * (1.5 + 6 * noise2(x * 0.022, z * 0.022));
  const pd = Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz);
  h += (POND.y - 0.22 - h) * (1 - smooth(0.98, 1.42, pd));
  return h;
}

/** Something that casts a moon shadow: a box footprint or a cone. */
export type Caster =
  | { kind: "box"; x: number; z: number; w: number; d: number; rot: number; h: number }
  | { kind: "cone"; x: number; z: number; r: number; h: number };

const MAP = { x0: -96, x1: 96, z0: -160, z1: -3, w: 1024, h: 838 };

type P = [number, number];

function hull(points: P[]): P[] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: P[]) => {
    const out: P[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return half(points).concat(half(points.slice().reverse()));
}

function bakeMap(lights: readonly WarmLight[], casters: readonly Caster[]): THREE.DataTexture {
  const { w, h } = MAP;
  const sx = (MAP.x1 - MAP.x0) / w;
  const sz = (MAP.z1 - MAP.z0) / h;
  const data = new Uint8Array(w * h * 4);
  const shade = new Float32Array(w * h).fill(1);
  const height = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const z = MAP.z0 + (j + 0.5) * sz;
    for (let i = 0; i < w; i++) height[j * w + i] = heightAt(MAP.x0 + (i + 0.5) * sx, z);
  }

  const over = (x0: number, x1: number, z0: number, z1: number, fn: (i: number, x: number, z: number) => void) => {
    const i0 = Math.max(0, Math.floor((x0 - MAP.x0) / sx));
    const i1 = Math.min(w - 1, Math.ceil((x1 - MAP.x0) / sx));
    const j0 = Math.max(0, Math.floor((z0 - MAP.z0) / sz));
    const j1 = Math.min(h - 1, Math.ceil((z1 - MAP.z0) / sz));
    for (let j = j0; j <= j1; j++) {
      const z = MAP.z0 + (j + 0.5) * sz;
      for (let i = i0; i <= i1; i++) fn(j * w + i, MAP.x0 + (i + 0.5) * sx, z);
    }
  };

  // warm light, splatted light by light
  const warm = new Float32Array(w * h * 3);
  const out: [number, number, number] = [0, 0, 0];
  const one: WarmLight[] = [];
  for (const l of lights) {
    one[0] = l;
    over(l.x - l.reach, l.x + l.reach, l.z - l.reach, l.z + l.reach, (k, x, z) => {
      bakeAt(out, one, x, height[k], z, 0, 1, 0);
      warm[k * 3] += out[0];
      warm[k * 3 + 1] += out[1];
      warm[k * 3 + 2] += out[2];
    });
  }

  // long moon shadows
  const shiftX = -KEY_DIR.x / KEY_DIR.y;
  const shiftZ = -KEY_DIR.z / KEY_DIR.y;
  for (const c of casters) {
    const base: P[] = [];
    if (c.kind === "box") {
      const cs = Math.cos(c.rot);
      const sn = Math.sin(c.rot);
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const lx = (u * c.w) / 2;
        const lz = (v * c.d) / 2;
        base.push([c.x + lx * cs + lz * sn, c.z - lx * sn + lz * cs]);
      }
    } else {
      for (let a = 0; a < 6; a++) base.push([c.x + Math.cos(a) * c.r, c.z + Math.sin(a) * c.r]);
    }
    const pts: P[] = base.slice();
    if (c.kind === "box") for (const p of base) pts.push([p[0] + shiftX * c.h, p[1] + shiftZ * c.h]);
    else pts.push([c.x + shiftX * c.h * 0.9, c.z + shiftZ * c.h * 0.9]);
    const poly = hull(pts);
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    over(Math.min(...xs) - 1, Math.max(...xs) + 1, Math.min(...zs) - 1, Math.max(...zs) + 1, (k, x, z) => {
      let inside = 1e9;
      for (let e = 0; e < poly.length; e++) {
        const a = poly[e];
        const b = poly[(e + 1) % poly.length];
        const ex = b[0] - a[0];
        const ez = b[1] - a[1];
        const d = (ex * (z - a[1]) - ez * (x - a[0])) / (Math.hypot(ex, ez) || 1);
        if (d < inside) inside = d;
      }
      const cover = smooth(-0.5, 0.5, inside);
      shade[k] = Math.min(shade[k], 1 - 0.78 * cover);
    });
    // contact darkening
    const reach = c.kind === "box" ? Math.max(c.w, c.d) * 0.5 + 1.5 : c.r * 1.5;
    over(c.x - reach, c.x + reach, c.z - reach, c.z + reach, (k, x, z) => {
      const d = Math.hypot(x - c.x, z - c.z) / reach;
      if (d < 1) shade[k] *= 1 - 0.3 * (1 - d * d);
    });
  }

  const darken = (x: number, z: number, radius: number, amount: number) => {
    over(x - radius, x + radius, z - radius, z + radius, (k, px, pz) => {
      const d = Math.hypot(px - x, pz - z) / radius;
      if (d < 1) shade[k] = Math.min(shade[k], Math.max(shade[k] - amount, 1 - amount * (1 - d * d * d)));
    });
  };
  // the trodden lane with two sledge ruts
  for (let s = 0; s + 1 < LANE.length; s++) {
    const [ax, az] = LANE[s];
    const [bx, bz] = LANE[s + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / len;
    const nz = (bx - ax) / len;
    for (let t = 0; t < len; t += 0.16) {
      const x = ax + ((bx - ax) * t) / len;
      const z = az + ((bz - az) * t) / len;
      const wob = (noise2(t * 0.2, s * 7.3) - 0.5) * 0.7;
      darken(x + nx * wob, z + nz * wob, 1.5, 0.1);
      darken(x + nx * (wob + 0.55), z + nz * (wob + 0.55), 0.3, 0.3);
      darken(x + nx * (wob - 0.55), z + nz * (wob - 0.55), 0.3, 0.3);
    }
  }
  // footprints wandering across the near field
  const walk = (ax: number, az: number, bx: number, bz: number, bend: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / len;
    const nz = (bx - ax) / len;
    let side = 1;
    for (let t = 0; t < len; t += 0.55) {
      const f = t / len;
      const off = Math.sin(f * 7) * bend + side * 0.2;
      darken(ax + (bx - ax) * f + nx * off, az + (bz - az) * f + nz * off, 0.3, 0.55);
      side = -side;
    }
  };
  walk(-1.5, -6, -7, -29, 0.8);
  walk(3.5, -24, -2, -66, 1.4);
  walk(-7, -30, -14, -52, 1.0);
  walk(SQUARE.x + 4, SQUARE.z + 6, POND.x - 9, POND.z + 9, 0.5);

  for (let k = 0; k < w * h; k++) {
    for (let c = 0; c < 3; c++) data[k * 4 + c] = Math.min(255, Math.round(Math.sqrt(warm[k * 3 + c] / 3) * 255));
    data[k * 4 + 3] = Math.round(Math.max(0, Math.min(1, shade[k])) * 255);
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.generateMipmaps = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

const vertexShader = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normal;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const fragmentShader = /* glsl */ `
uniform sampler2D uMap;
uniform vec4 uRect;
uniform vec3 uMoonDir;
uniform vec3 uKeyDir;
uniform float uTime;
varying vec3 vW;
varying vec3 vN;
${GLSL_NOISE}
${GLSL_SKY}
${GLSL_FOG}
${GLSL_LIGHT}

float drift(vec2 p){
  return noise2(p*vec2(0.22,0.34))*0.9 + noise2(p*vec2(0.75,1.2) + 3.7)*0.22;
}

void main(){
  vec2 p = vW.xz;
  vec3 v = normalize(cameraPosition - vW);
  float dist = length(cameraPosition - vW);

  vec2 lu = (p - uRect.xy)*uRect.zw;
  vec4 m = texture(uMap, clamp(lu, 0.001, 0.999));
  vec3 warm = m.rgb*m.rgb*3.0;
  float shade = m.a;

  const float e = 0.35;
  float d0 = drift(p);
  vec3 n = normalize(vN);
  float bump = 0.55 * (1.0 - smoothstep(60.0, 190.0, dist));
  n = normalize(n + vec3(d0 - drift(p + vec2(e,0.0)), 0.0, d0 - drift(p + vec2(0.0,e)))*bump/e*0.6);

  vec3 alb = vec3(0.74,0.80,0.90) * (0.93 + 0.07*noise2(p*1.4));
  float ndl = max(dot(n, uKeyDir), 0.0);
  vec3 light = mix(AMB_DOWN, AMB_UP, n.y*0.5+0.5)*(0.52 + 0.48*shade)
             + KEY_COL*ndl*1.15*smoothstep(0.25, 1.0, shade);
  vec3 col = alb*(light + warm);

  // the moon's sheen on the crust, and tiny ice sparkles
  float sheen = pow(max(dot(reflect(-v, n), uMoonDir), 0.0), 14.0);
  col += vec3(0.16,0.25,0.46)*sheen*0.30*shade;
  vec2 g = p*11.0;
  vec2 cell = floor(g);
  float hs = hash21(cell);
  if (hs > 0.955) {
    vec2 f = fract(g) - 0.5;
    float dotShape = smoothstep(0.34, 0.05, length(f));
    float tw = pow(max(sin(hs*640.0 + dot(v, vec3(91.0, 57.0, 73.0)) + uTime*0.8), 0.0), 24.0);
    float fade = 1.0 - smoothstep(14.0, 55.0, dist);
    col += (vec3(0.8,0.95,1.3) + warm*4.0) * dotShape*tw*fade*1.6*(0.35 + 0.65*shade);
  }

  gl_FragColor = vec4(applyFog(col, vW), 1.0);
}
`;

export function createTerrain(
  u: Uniforms,
  bin: Bin,
  lights: readonly WarmLight[],
  casters: readonly Caster[],
): { mesh: THREE.Mesh; map: THREE.DataTexture } {
  const NX = 130;
  const NZ = 104;
  const positions = new Float32Array((NX + 1) * (NZ + 1) * 3);
  for (let j = 0; j <= NZ; j++) {
    const t = j / NZ;
    const z = -3.7 - 222 * Math.pow(t, 1.55);
    const half = 56 + -z * 1.35;
    for (let i = 0; i <= NX; i++) {
      const s = (i / NX) * 2 - 1;
      const x = half * (0.36 * s + 0.64 * s * s * s);
      const k = (j * (NX + 1) + i) * 3;
      positions[k] = x;
      positions[k + 1] = heightAt(x, z);
      positions[k + 2] = z;
    }
  }
  const indices: number[] = [];
  for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i;
      const b = a + 1;
      const c = a + NX + 1;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const map = bin.add(bakeMap(lights, casters));
  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: map },
        uRect: { value: new THREE.Vector4(MAP.x0, MAP.z0, 1 / (MAP.x1 - MAP.x0), 1 / (MAP.z1 - MAP.z0)) },
        uMoonDir: u.uMoonDir,
        uKeyDir: u.uKeyDir,
        uTime: u.uTime,
      },
      vertexShader,
      fragmentShader,
    }),
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -2;
  return { mesh, map };
}
