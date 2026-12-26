/** Offline modelling helpers. All generated vertices, UVs and light charts are local to this project. */
import * as T from "three";
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

export type V = [number, number, number];
export type V2 = [number, number];
export type Surface = {
  tint: string;
  map?: string;
  gloss?: number;
  metal?: number;
  glow?: number;
  // Meters per repeat. By default the image occupies the whole chart.
  tile?: [number, number];
  turn?: boolean;
  phase?: V2;
  density?: number;
  shadow?: boolean;
  reflect?: number;
};
export type Finish = string | Surface;
export const PI = Math.PI;
export const tau = PI * 2;
export const { sin, cos, abs, sqrt, pow, min, max } = Math;
const vec = (p: V) => new T.Vector3(...p);
let seed = 6449;
export const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
export const range = (a: number, b: number) => a + random() * (b - a);
export const pick = <A>(values: A[]): A => values[Math.floor(random() * values.length)];

export const cedar: Surface = { tint: "#bc8963", map: "cedar", gloss: 0.31, tile: [1.97, 0.71] };
export const walnut: Surface = { ...cedar, tint: "#89675b" };
export const vermilion: Surface = { ...cedar, tint: "#ed5850", gloss: 0.56 };
export const charcoal: Surface = { ...cedar, tint: "#332f34", gloss: 0.45 };
export const brass: Surface = { tint: "#edb461", metal: 0.84, gloss: 0.74 };
export const bronze: Surface = { tint: "#ae7538", metal: 0.71, gloss: 0.51 };
export const gold: Surface = { tint: "#ffd687", metal: 0.91, gloss: 0.82 };
export const ebony: Surface = { tint: "#241c20", gloss: 0.75, metal: 0.28 };
export const porcelain: Surface = { tint: "#f0ead7", map: "glaze", tile: [0.29, 0.29], gloss: 0.74 };
export const silk: Surface = { tint: "#fffcf6", map: "linen", tile: [0.64, 0.64], gloss: 0.13 };
export const ink: Surface = { ...silk, tint: "#213345" };
export const paper: Surface = { tint: "#e7d0b4", map: "paper", tile: [1.3, 1.3] };
export const wave: Surface = { tint: "#ffffff", map: "waves", tile: [0.94, 0.94], gloss: 0.22 };
export const plum: Surface = { tint: "#ffffff", map: "plum", tile: [1.1, 1.1], gloss: 0.25 };
export const hemp: Surface = { tint: "#ffffff", map: "hemp", tile: [0.76, 0.66], gloss: 0.22 };
export const shine = (tint: string, glow = 1): Surface => ({ tint, glow, shadow: false, density: 0.1 });
export const vertical = (mat: Surface): Surface => ({ ...mat, turn: true });
export const dim = (m: Surface, density = 0.32): Surface => ({ ...m, density });

type Patch = {
  geometry: T.BufferGeometry;
  mat: Surface;
  size: V2;
  u: number;
  v: number;
  w: number;
  h: number;
};
const patches: Patch[] = [];
const lamps: number[][] = [];
let transform = new T.Matrix4();
export function group(p: V, rotation: V | T.Quaternion, fn: () => void, scale: V = [1, 1, 1]) {
  const old = transform;
  const q =
    rotation instanceof T.Quaternion ? rotation : new T.Quaternion().setFromEuler(new T.Euler(...rotation, "YXZ"));
  transform = old.clone().multiply(new T.Matrix4().compose(vec(p), q, vec(scale)));
  fn();
  transform = old;
}
export function at(p: V, yaw: number, fn: () => void) {
  group(p, [0, yaw, 0], fn);
}
export function light(p: V, power: number, radius: number | V, direction?: V, cone = 0.18) {
  const pos = vec(p).applyMatrix4(transform);
  const dir = direction ? vec(direction).transformDirection(transform) : new T.Vector3();
  lamps.push([...pos, power, ...(typeof radius === "number" ? [radius, radius, radius] : radius), ...dir, cone]);
}

function patch(geometry: T.BufferGeometry, finish: Finish, size: V2) {
  const mat = typeof finish === "string" ? { tint: finish } : finish;
  geometry.applyMatrix4(transform);
  const s = transform.getMaxScaleOnAxis();
  patches.push({ geometry, mat, size: [size[0] * s, size[1] * s], u: 0, v: 0, w: 0, h: 0 });
}

type GridVertex = (u: number, v: number) => V;
export function grid(
  m: Finish,
  size: V2,
  steps: V2,
  surface: GridVertex,
  normal?: GridVertex,
  coords?: (u: number, v: number) => V2
) {
  const [w, h] = steps;
  const geom = new T.BufferGeometry();
  const pos = [],
    uv = [],
    norms = [],
    index = [];
  for (let j = 0; j <= h; j++)
    for (let i = 0; i <= w; i++) {
      const [s, t] = coords ? coords(i / w, j / h) : [i / w, j / h];
      pos.push(...surface(s, t));
      uv.push(s, t);
      if (normal) norms.push(...normal(s, t));
      if (i < w && j < h) {
        const k = j * (w + 1) + i;
        index.push(k, k + 1, k + w + 1, k + 1, k + w + 2, k + w + 1);
      }
    }
  geom.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geom.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geom.setIndex(index);
  if (normal) geom.setAttribute("normal", new T.Float32BufferAttribute(norms, 3));
  else geom.computeVertexNormals();
  patch(geom, m, size);
}

/** Six charts, with true radius corners and a flat center. Small joints can use a single bevel. */
export function box(p: V, d: V, m: Finish, r = 0, divisions = 1) {
  r = min(r, min(...d) * 0.485);
  const divisionsPerFace = r ? 2 * divisions + 1 : 1;
  for (let k = 0; k < 3; k++)
    for (const side of [-1, 1]) {
      const a = [2, 0, 0][k],
        b = [1, 2, 1][k];
      const uSign = k === 0 ? -side : side;
      const vSign = k === 1 ? -1 : 1;
      const sample = (u: number, v: number) => {
        const q: V = [0, 0, 0];
        q[k] = (side * d[k]) / 2;
        q[a] = (u - 0.5) * d[a] * uSign;
        q[b] = (v - 0.5) * d[b] * vSign;
        const n: V = [0, 0, 0];
        n[k] = side;
        if (r) {
          const delta = q.map((v, i) => v - min(d[i] / 2 - r, max(-d[i] / 2 + r, v))) as V;
          const length = Math.hypot(...delta);
          for (let i = 0; i < 3; i++) {
            n[i] = delta[i] / length;
            q[i] += n[i] * r - delta[i];
          }
        }
        for (let i = 0; i < 3; i++) q[i] += p[i];
        return { q, n };
      };
      const coordinate = (u: number, len: number) =>
        u < 0.5
          ? (((u * divisionsPerFace) / divisions) * r) / len
          : 1 - ((((1 - u) * divisionsPerFace) / divisions) * r) / len;
      let mat = m;
      if (typeof mat !== "string" && mat.map === "cedar" && !mat.turn && d[b] > d[a] * 1.2) mat = vertical(mat);
      grid(
        mat,
        [d[a], d[b]],
        [divisionsPerFace, divisionsPerFace],
        (u, v) => sample(u, v).q,
        (u, v) => sample(u, v).n,
        r ? (u, v) => [coordinate(u, d[a]), coordinate(v, d[b])] : undefined
      );
    }
}

export function panel(p: V, size: V2, m: Finish, rot: V = [0, 0, 0]) {
  group(p, rot, () => grid(m, size, [1, 1], (u, v) => [(u - 0.5) * size[0], (v - 0.5) * size[1], 0]));
}
export function ball(p: V, r: number | V, m: Finish, segments = 20, rings = 12) {
  const s: V = typeof r === "number" ? [r, r, r] : r;
  const geom = new T.SphereGeometry(1, segments, rings);
  geom.scale(...s).translate(...p);
  patch(geom, m, [tau * (s[0] + s[2]) * 0.5, PI * (s[1] + s[0]) * 0.5]);
}
export function lathe(p: V, outline: V2[], mat: Finish, slices = 40, angle = 0, sweep = tau) {
  const geom = new T.LatheGeometry(
    outline.map(([r, y]) => new T.Vector2(max(0.00001, r), y)),
    slices,
    angle,
    sweep
  );
  geom.translate(...p);
  const dist = [0];
  for (let i = 1; i < outline.length; i++)
    dist.push(dist[i - 1] + Math.hypot(outline[i][0] - outline[i - 1][0], outline[i][1] - outline[i - 1][1]));
  const height = dist[dist.length - 1];
  const uv = geom.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setY(i, dist[i % outline.length] / height);
  patch(geom, mat, [sweep * max(...outline.map((v) => v[0])), height]);
}
export function cylinder(p: V, r: number, h: number, m: Finish, slices = 28, bevel = 0) {
  const y = h / 2,
    b = min(bevel, y * 0.86, r * 0.76);
  const shape: V2[] = b
    ? [
        [0, -y],
        [r - b, -y],
        [r - b * 0.31, -y + b * 0.24],
        [r, -y + b],
        [r, y - b],
        [r - b * 0.31, y - b * 0.24],
        [r - b, y],
        [0, y],
      ]
    : [
        [0, -y],
        [r * 0.995, -y],
        [r, -y + 0.0001],
        [r, y - 0.0001],
        [r * 0.995, y],
        [0, y],
      ];
  lathe(p, shape, m, slices);
}
export function rod(start: V, end: V, r: number, m: Finish, sides = 10, r2 = r, cap = false) {
  const v = vec(end).sub(vec(start));
  const length = v.length();
  if (length < 0.00001) return;
  const rot = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize());
  group(start, rot, () => {
    if (cap)
      lathe(
        [0, 0, 0],
        [
          [0, 0],
          [r, 0],
          [r2, length],
          [0, length],
        ],
        m,
        sides
      );
    else {
      const g = new T.CylinderGeometry(r2, r, length, sides, 1, true);
      g.translate(0, length / 2, 0);
      patch(g, m, [max(r, r2) * tau, length]);
    }
  });
}
export function tube(points: V[], width: number, m: Finish, segments = 20, sides = 8, closed = false) {
  const curve = new T.CatmullRomCurve3(points.map(vec), closed);
  const geo = new T.TubeGeometry(curve, segments, width, sides, closed);
  patch(geo, m, [curve.getLength(), width * tau]);
}
export function ring(
  p: V,
  r: number,
  width: number,
  m: Finish,
  rotation: V = [-PI / 2, 0, 0],
  slices = 40,
  sides = 7,
  arc = tau
) {
  group(p, rotation, () => patch(new T.TorusGeometry(r, width, sides, slices, arc), m, [r * arc, width * tau]));
}
export function path(start: V, end: V, w: number, h: number, m: Finish, r = 0) {
  const v = vec(end).sub(vec(start));
  const length = v.length();
  const mid = vec(start).add(vec(end)).multiplyScalar(0.5);
  const rot = new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), v.normalize());
  group(mid.toArray() as V, rot, () => box([0, 0, 0], [length, h, w], m, r));
}
export function cloth(
  p: V,
  d: V,
  m: Finish,
  pwr = 0.48,
  deform?: (x: number, y: number, z: number) => V,
  steps: V2 = [48, 26]
) {
  // Supersphere with pinched perimeter stitching and a hand-positioned displacement field.
  const signPow = (n: number, e: number) => Math.sign(n) * pow(abs(n), e);
  grid(m, [2 * (d[0] + d[2]), d[0] + d[1]], [...steps], (u, v) => {
    const t = (u - 0.5) * tau,
      angle = (v - 0.5) * PI;
    const ring = signPow(cos(angle), pwr);
    const x = signPow(sin(t), pwr) * ring,
      z = signPow(cos(t), pwr) * ring;
    const y = signPow(sin(angle), 0.71);
    const q = deform ? deform(x, y, z) : [x, y, z];
    return q.map((x, i) => (x * d[i]) / 2 + p[i]) as V;
  });
}
export function ease(a: number, b: number, t: number) {
  const s = min(1, max(0, (t - a) / (b - a)));
  return s * s * (3 - 2 * s);
}

// Rectangle charts use the same padded layout during tracing and display. Narrow ornaments
// receive a smaller chart budget, leaving high-frequency soft shadows on the larger surfaces.
export function exportRoom(texels: number) {
  const width = texels < 32 ? 2048 : 4096;
  const pad = 2;
  for (const patch of patches) {
    const d = texels * (patch.mat.density ?? 1);
    patch.w = max(2, Math.ceil(patch.size[0] * d));
    patch.h = max(2, Math.ceil(patch.size[1] * d));
  }
  let x = 0,
    y = 0,
    row = 0;
  for (const p of [...patches].sort((a, b) => b.h - a.h)) {
    if (x + p.w + pad * 2 > width) {
      y += row;
      row = 0;
      x = 0;
    }
    p.u = x + pad;
    p.v = y + pad;
    row = max(row, p.h + pad * 2);
    x += p.w + pad * 2;
  }
  const height = Math.ceil((y + row) / 32) * 32;
  const count = patches.reduce((n, p) => n + p.geometry.attributes.position.count, 0);
  const triangles = patches.reduce((n, p) => n + p.geometry.index!.count / 3, 0);
  console.log({ patches: patches.length, lamps: lamps.length, width, height, vertices: count, triangles });
  if (height > 8192) throw Error("Light chart exceeds texture budget.");
  const file = new Float32Array(5 + lamps.length * 11 + count * 8 + triangles * 4);
  file.set([width, height, count, triangles, lamps.length, ...lamps.flat()]);
  const vertexOffset = 5 + lamps.length * 11;
  const indexOffset = vertexOffset + count * 8;
  const batches: Record<string, { v: number[]; i: number[] }> = {};
  let id = 0,
    face = 0;
  for (const part of patches) {
    const { geometry, mat, size } = part;
    const g = geometry.attributes;
    const index = geometry.index!;
    const tex = mat.map || "solid";
    const { v, i } = (batches[tex] ??= { v: [], i: [] });
    const first = v.length / 16;
    const color = new T.Color(mat.tint).convertLinearToSRGB().toArray();
    const refl =
      mat.shadow === false
        ? -1
        : (mat.reflect ??
          min(0.74, max(0.075, ((color[0] + color[1] + color[2]) / 4.5) * (tex === "cedar" ? 0.6 : 1))));
    const normal = g.normal;
    for (let k = 0; k < g.position.count; k++) {
      const u = g.uv.getX(k),
        w = g.uv.getY(k);
      const lx = part.u + 0.5 + (part.w - 1) * u;
      const ly = part.v + 0.5 + (part.h - 1) * w;
      const pos = [g.position.getX(k), g.position.getY(k), g.position.getZ(k)];
      const n = [normal.getX(k), normal.getY(k), normal.getZ(k)];
      file.set([...pos, ...n, lx, ly], vertexOffset + (id + k) * 8);
      const a = mat.turn ? w : u,
        b = mat.turn ? u : w;
      const tx = (mat.phase?.[0] ?? 0) + a * (mat.tile ? (mat.turn ? size[1] : size[0]) / mat.tile[0] : 1);
      const ty = (mat.phase?.[1] ?? 0) + b * (mat.tile ? (mat.turn ? size[0] : size[1]) / mat.tile[1] : 1);
      const data = [
        ...pos.map((a) => a * 4096),
        ...n.map((a) => a * 32767),
        tx * 1024,
        ty * 1024,
        (lx / width) * 32767,
        (ly / height) * 32767,
        ...color.map((a) => a * 4096),
        (mat.gloss ?? 0.05) * 1024,
        (mat.metal ?? 0) * 1024,
        (mat.glow ?? 0) * 1024,
      ];
      v.push(...data.map((a) => min(32767, max(-32767, Math.round(a)))));
    }
    for (let j = 0; j < index.count; j += 3) {
      const a = index.getX(j),
        b = index.getX(j + 1),
        c = index.getX(j + 2);
      file.set([id + a, id + b, id + c, refl], indexOffset + face++ * 4);
      i.push(first + a, first + b, first + c);
    }
    id += g.position.count;
  }
  writeFileSync(".checks/room.bin", Buffer.from(file.buffer));
  const data: Buffer[] = [];
  const header: [string, number, number][] = [];
  for (const [key, batch] of Object.entries(batches)) {
    header.push([key, batch.v.length / 16, batch.i.length]);
    data.push(Buffer.from(Int16Array.from(batch.v).buffer), Buffer.from(Uint32Array.from(batch.i).buffer));
  }
  const meta = Buffer.from(JSON.stringify(header));
  const pre = Buffer.alloc(Math.ceil((meta.length + 4) / 4) * 4);
  pre.writeUInt32LE(meta.length);
  meta.copy(pre, 4);
  writeFileSync(".checks/suite.bin.gz", gzipSync(Buffer.concat([pre, ...data]), { level: 7 }));
}
