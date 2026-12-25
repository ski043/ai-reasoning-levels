// Small geometry kit for the characters: signed distance "clay" that grids can
// be wrapped around, parametric shells, tubes that can be bent every frame, and
// painting helpers for vertex colours.

import * as THREE from "three";

export type Sdf = (x: number, y: number, z: number) => number;

/** Writes the colour of the point `p` with surface normal `n` into `out`. */
export type Paint = (p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color) => void;

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Small seeded random number generator, so idle animation is repeatable. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- distance fields

export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

type P3 = [number, number, number];

export function sphereSdf(c: P3, r: number): Sdf {
  const [cx, cy, cz] = c;
  return (x, y, z) => {
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
  };
}

export function ellipsoidSdf(c: P3, r: P3, rotation?: P3): Sdf {
  const [cx, cy, cz] = c;
  const [rx, ry, rz] = r;
  const m = new THREE.Matrix4();
  if (rotation) m.makeRotationFromEuler(new THREE.Euler(...rotation, "YXZ")).invert();
  const e = m.elements;
  return (x, y, z) => {
    const px = x - cx;
    const py = y - cy;
    const pz = z - cz;
    const qx = e[0] * px + e[4] * py + e[8] * pz;
    const qy = e[1] * px + e[5] * py + e[9] * pz;
    const qz = e[2] * px + e[6] * py + e[10] * pz;
    const k0 = Math.hypot(qx / rx, qy / ry, qz / rz);
    const k1 = Math.hypot(qx / (rx * rx), qy / (ry * ry), qz / (rz * rz));
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
  };
}

/** A capsule whose radius goes from r1 at `a` to r2 at `b`. */
export function coneSdf(a: P3, b: P3, r1: number, r2: number): Sdf {
  const bax = b[0] - a[0];
  const bay = b[1] - a[1];
  const baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  return (x, y, z) => {
    const pax = x - a[0];
    const pay = y - a[1];
    const paz = z - a[2];
    const t = clamp01((pax * bax + pay * bay + paz * baz) / l2);
    const dx = pax - bax * t;
    const dy = pay - bay * t;
    const dz = paz - baz * t;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - (r1 + (r2 - r1) * t);
  };
}

/** Smoothly merges parts; each entry may bring its own blend radius. */
export function blend(parts: [Sdf, number][]): Sdf {
  return (x, y, z) => {
    let d = 1e9;
    for (let i = 0; i < parts.length; i++) {
      d = smin(d, parts[i][0](x, y, z), parts[i][1]);
    }
    return d;
  };
}

export function sdfNormal(sdf: Sdf, p: THREE.Vector3, out: THREE.Vector3, e = 0.0015): THREE.Vector3 {
  return out
    .set(
      sdf(p.x + e, p.y, p.z) - sdf(p.x - e, p.y, p.z),
      sdf(p.x, p.y + e, p.z) - sdf(p.x, p.y - e, p.z),
      sdf(p.x, p.y, p.z + e) - sdf(p.x, p.y, p.z - e),
    )
    .normalize();
}

/** 1 = open to the sky, towards 0 = deep in a crease. */
export function occlusion(sdf: Sdf, p: THREE.Vector3, n: THREE.Vector3, reach = 0.05): number {
  let occ = 0;
  let total = 0;
  let w = 1;
  for (let i = 1; i <= 5; i++) {
    const h = (reach * i) / 5;
    const d = sdf(p.x + n.x * h, p.y + n.y * h, p.z + n.z * h);
    occ += clamp01((h - d) / h) * w;
    total += w;
    w *= 0.75;
  }
  return 1 - occ / total;
}

/** Walks along `dir` from `from` until it meets the surface. */
export function castToSurface(sdf: Sdf, from: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 {
  const p = from.clone();
  for (let i = 0; i < 200; i++) {
    const d = sdf(p.x, p.y, p.z);
    if (d < 0.0002) break;
    p.addScaledVector(dir, Math.max(d * 0.7, 0.0003));
    if (p.distanceTo(from) > 1) break;
  }
  return p;
}

// ---------------------------------------------------------------- geometry helpers

export function buildGeometry(
  positions: number[] | Float32Array,
  normals: number[] | Float32Array,
  colors: number[] | Float32Array,
  indices: number[],
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  return g;
}

/** Repaints (or first paints) the vertex colours of a geometry. */
export function paintGeometry(g: THREE.BufferGeometry, paint: Paint): THREE.BufferGeometry {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const colors = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    paint(p, n, c);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

export const flat = (color: THREE.Color): Paint => (_p, _n, out) => {
  out.copy(color);
};

/**
 * A surface from a function of (u, v). u wraps around; rows listed as poles
 * collapse to one point. Run u so that (du x dv) points outwards.
 */
export function surface(
  uCount: number,
  vCount: number,
  point: (u: number, v: number, out: THREE.Vector3) => void,
  options: { poleStart?: boolean; poleEnd?: boolean } = {},
): THREE.BufferGeometry {
  const positions: number[] = [];
  const rows: number[][] = [];
  const p = new THREE.Vector3();
  for (let j = 0; j <= vCount; j++) {
    const pole = (j === 0 && options.poleStart) || (j === vCount && options.poleEnd);
    const row: number[] = [];
    for (let i = 0; i < uCount; i++) {
      if (pole && i > 0) {
        row.push(row[0]);
        continue;
      }
      point(i / uCount, j / vCount, p);
      row.push(positions.length / 3);
      positions.push(p.x, p.y, p.z);
    }
    rows.push(row);
  }
  const indices: number[] = [];
  for (let j = 0; j < vCount; j++) {
    for (let i = 0; i < uCount; i++) {
      const k = (i + 1) % uCount;
      const a = rows[j][i];
      const b = rows[j][k];
      const c = rows[j + 1][i];
      const d = rows[j + 1][k];
      if (a !== b) indices.push(a, b, c);
      if (c !== d) indices.push(b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(positions.length).fill(1), 3));
  return g;
}

/** An ellipsoid with `radii`, optionally pushed around by `warp`, then painted. */
export function blob(
  radii: P3,
  uCount: number,
  vCount: number,
  paint: Paint,
  warp?: (p: THREE.Vector3) => void,
): THREE.BufferGeometry {
  const g = surface(
    uCount,
    vCount,
    (u, v, out) => {
      const a = u * Math.PI * 2;
      const b = (v - 0.5) * Math.PI;
      out.set(Math.sin(a) * Math.cos(b) * radii[0], Math.sin(b) * radii[1], Math.cos(a) * Math.cos(b) * radii[2]);
      warp?.(out);
    },
    { poleStart: true, poleEnd: true },
  );
  return paintGeometry(g, paint);
}

export function place(
  g: THREE.BufferGeometry,
  position: P3,
  rotation: P3 = [0, 0, 0],
): THREE.BufferGeometry {
  g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation, "YXZ")));
  g.translate(...position);
  return g;
}

/** Joins indexed geometries that have position, normal and colour. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (const g of parts) {
    const base = positions.length / 3;
    positions.push(...(g.getAttribute("position").array as Float32Array));
    normals.push(...(g.getAttribute("normal").array as Float32Array));
    colors.push(...(g.getAttribute("color").array as Float32Array));
    for (const i of g.getIndex()!.array) indices.push(base + i);
    g.dispose();
  }
  return buildGeometry(positions, normals, colors, indices);
}

/**
 * A round tube along a path, with rounded ends, whose shape can be changed every
 * frame without allocating (cat tail, arms, whiskers, mouths).
 */
export class Tube {
  readonly geometry: THREE.BufferGeometry;
  private readonly rings: number;
  private readonly sides: number;
  private readonly caps: number;
  private readonly radius: (t: number) => number;
  private readonly points: THREE.Vector3[];
  private readonly tangent = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly binormal = new THREE.Vector3();
  private readonly radial = new THREE.Vector3();

  constructor(options: {
    rings: number;
    sides: number;
    caps?: number;
    radius: (t: number) => number;
    color: (t: number, angle: number, out: THREE.Color) => void;
    path: (t: number, out: THREE.Vector3) => void;
  }) {
    this.rings = options.rings;
    this.sides = options.sides;
    this.caps = options.caps ?? 3;
    this.radius = options.radius;
    this.points = Array.from({ length: this.rings }, () => new THREE.Vector3());
    const total = this.rings + 2 * (this.caps - 1);
    const count = total * this.sides + 2;
    const colors = new Float32Array(count * 3);
    const c = new THREE.Color();
    for (let r = 0; r < total; r++) {
      const t = Math.min(1, Math.max(0, (r - (this.caps - 1)) / (this.rings - 1)));
      for (let s = 0; s < this.sides; s++) {
        options.color(t, (s / this.sides) * Math.PI * 2, c);
        colors.set([c.r, c.g, c.b], (r * this.sides + s) * 3);
      }
    }
    options.color(0, 0, c);
    colors.set([c.r, c.g, c.b], (count - 2) * 3);
    options.color(1, 0, c);
    colors.set([c.r, c.g, c.b], (count - 1) * 3);
    const indices: number[] = [];
    const id = (r: number, s: number) => r * this.sides + (s % this.sides);
    for (let s = 0; s < this.sides; s++) {
      indices.push(count - 2, id(0, s + 1), id(0, s));
      for (let r = 0; r < total - 1; r++) {
        indices.push(id(r, s), id(r, s + 1), id(r + 1, s));
        indices.push(id(r + 1, s), id(r, s + 1), id(r + 1, s + 1));
      }
      indices.push(count - 1, id(total - 1, s), id(total - 1, s + 1));
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.geometry.setIndex(indices);
    this.update(options.path);
    this.geometry.computeBoundingSphere();
    this.geometry.boundingSphere!.radius *= 1.6;
  }

  update(path: (t: number, out: THREE.Vector3) => void): void {
    const { rings, sides, caps, points, tangent, normal, binormal, radial } = this;
    for (let i = 0; i < rings; i++) path(i / (rings - 1), points[i]);
    const pos = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    const nor = this.geometry.getAttribute("normal") as THREE.BufferAttribute;
    const P = pos.array as Float32Array;
    const N = nor.array as Float32Array;
    const total = rings + 2 * (caps - 1);
    const count = total * sides + 2;
    let length = 0;
    for (let i = 1; i < rings; i++) length += points[i].distanceTo(points[i - 1]);
    const write = (index: number, c: THREE.Vector3, along: number, across: number, r: number) => {
      const o = index * 3;
      const nx = radial.x * across + tangent.x * along;
      const ny = radial.y * across + tangent.y * along;
      const nz = radial.z * across + tangent.z * along;
      const l = Math.hypot(nx, ny, nz) || 1;
      N[o] = nx / l;
      N[o + 1] = ny / l;
      N[o + 2] = nz / l;
      P[o] = c.x + (nx / l) * r;
      P[o + 1] = c.y + (ny / l) * r;
      P[o + 2] = c.z + (nz / l) * r;
    };
    normal.set(0, 1, 0);
    for (let r = 0; r < total; r++) {
      const i = Math.min(rings - 1, Math.max(0, r - (caps - 1)));
      tangent.subVectors(points[Math.min(i + 1, rings - 1)], points[Math.max(i - 1, 0)]).normalize();
      normal.addScaledVector(tangent, -normal.dot(tangent));
      if (normal.lengthSq() < 1e-6) normal.set(1, 0, 0).addScaledVector(tangent, -tangent.x);
      normal.normalize();
      binormal.crossVectors(tangent, normal);
      const t = i / (rings - 1);
      const radius = this.radius(t);
      const cap = r < caps - 1 ? r - (caps - 1) : r > rings + caps - 2 ? r - (rings + caps - 2) : 0;
      const phi = (cap / caps) * (Math.PI / 2);
      const h = 0.5 / (rings - 1);
      const slope = cap
        ? 0
        : (this.radius(Math.max(0, t - h)) - this.radius(Math.min(1, t + h))) / (length / (rings - 1) || 1);
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        radial.copy(normal).multiplyScalar(Math.cos(a)).addScaledVector(binormal, Math.sin(a));
        write(r * sides + s, points[i], cap ? Math.sin(phi) : slope, cap ? Math.cos(phi) : 1, radius);
      }
    }
    for (const end of [0, 1]) {
      const i = end * (rings - 1);
      tangent.subVectors(points[end ? i : 1], points[end ? i - 1 : 0]).normalize();
      radial.set(0, 0, 0);
      write(count - 2 + end, points[i], end ? 1 : -1, 0, this.radius(end));
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  }
}

/** A curve through the given points, as a path function for `Tube`. */
export function curvePath(points: P3[]): (t: number, out: THREE.Vector3) => void {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(...p)),
    false,
    "centripetal",
  );
  return (t, out) => {
    curve.getPoint(t, out);
  };
}

export function triangleCount(object: THREE.Object3D): number {
  let total = 0;
  object.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      total += (o.geometry.getIndex()?.count ?? o.geometry.getAttribute("position").count) / 3;
    }
  });
  return total;
}
