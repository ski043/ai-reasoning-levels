// One baking thread: computes the light arriving at a list of surface points,
// separately for the three light groups.

import { parentPort, workerData } from "node:worker_threads";
import type { Light } from "../../room/scene/context.ts";
import { Tracer, type Bvh } from "./bvh.ts";

export type BakeJob = {
  bvh: Bvh;
  lights: Light[];
  sky: [number, number, number];
  /** per material: albedo rgb, foliage flag */
  materials: Float32Array;
  /** per point: position, normal */
  points: Float32Array;
  /** per point: 1 if lit from both sides */
  twoSided: Uint8Array;
  /** which points to compute */
  work: Int32Array;
  mode: "direct" | "indirect";
  samples: number;
  /** per point: 9 numbers (3 groups x rgb) */
  out: Float32Array;
  /** per point: fraction of short rays that hit the inside of something */
  buried: Float32Array;
  cursor: Int32Array;
};

const job = workerData as BakeJob;
const tracer = new Tracer(job.bvh);
const { tris } = job.bvh;

let seed = 1;
function random(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// --- which lights matter where ---------------------------------------------
const spheres = job.lights.filter((l) => l.type === "sphere");
const suns = job.lights.filter((l) => l.type === "sun");
const GROUPS = [0, 1, 2].map((g) => spheres.filter((l) => l.group === g));
const GRID = [15, 7, 13];
const ORIGIN = [-3.75, -0.1, -3.45];
const CELL = [0.5, 0.5, 0.54];
type Cell = Float32Array[]; // one cumulative distribution per group
const cells = new Map<number, Cell>();

function cellFor(x: number, y: number, z: number): Cell {
  const i = Math.max(0, Math.min(GRID[0] - 1, Math.floor((x - ORIGIN[0]) / CELL[0])));
  const j = Math.max(0, Math.min(GRID[1] - 1, Math.floor((y - ORIGIN[1]) / CELL[1])));
  const k = Math.max(0, Math.min(GRID[2] - 1, Math.floor((z - ORIGIN[2]) / CELL[2])));
  const key = i + GRID[0] * (j + GRID[1] * k);
  let cell = cells.get(key);
  if (!cell) {
    const cx = ORIGIN[0] + (i + 0.5) * CELL[0];
    const cy = ORIGIN[1] + (j + 0.5) * CELL[1];
    const cz = ORIGIN[2] + (k + 0.5) * CELL[2];
    cell = GROUPS.map((list) => {
      const cdf = new Float32Array(list.length);
      let total = 0;
      list.forEach((l, n) => {
        const d2 = (l.pos[0] - cx) ** 2 + (l.pos[1] - cy) ** 2 + (l.pos[2] - cz) ** 2;
        total += (l.color[0] + l.color[1] + l.color[2]) / (d2 + 0.12);
        cdf[n] = total;
      });
      // a little probability for everything keeps the estimate unbiased
      const floor = (total * 0.08) / (list.length || 1);
      list.forEach((_, n) => (cdf[n] += floor * (n + 1)));
      return cdf;
    });
    cells.set(key, cell);
  }
  return cell;
}

/**
 * Light arriving at (p, n) straight from the sources, added to out[0..8] with
 * the given weight. `count` shadow rays per group.
 */
function direct(
  px: number, py: number, pz: number,
  nx: number, ny: number, nz: number,
  two: boolean, counts: number[], sunRays: number,
  weight: number[], out: Float32Array | number[],
): void {
  const cell = cellFor(px, py, pz);
  for (let g = 0; g < 3; g++) {
    const list = GROUPS[g];
    const count = counts[g];
    if (!list.length || !count) continue;
    const cdf = cell[g];
    const total = cdf[cdf.length - 1];
    const offset = random();
    for (let s = 0; s < count; s++) {
      // stratified choice of a light
      const pick = ((s + offset) / count) * total;
      let lo = 0;
      let hi = cdf.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (cdf[m] < pick) lo = m + 1;
        else hi = m;
      }
      const l = list[lo];
      const pdf = (cdf[lo] - (lo ? cdf[lo - 1] : 0)) / total;
      let rx = 0, ry = 0, rz = 0;
      do {
        rx = random() * 2 - 1;
        ry = random() * 2 - 1;
        rz = random() * 2 - 1;
      } while (rx * rx + ry * ry + rz * rz > 1);
      let dx = l.pos[0] + rx * l.radius - px;
      let dy = l.pos[1] + ry * l.radius - py;
      let dz = l.pos[2] + rz * l.radius - pz;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-5) continue;
      dx /= d; dy /= d; dz /= d;
      let cos = nx * dx + ny * dy + nz * dz;
      let side = 1;
      if (two) {
        side = cos < 0 ? -1 : 1;
        cos = 0.2 + 0.8 * Math.abs(cos);
      } else if (cos <= 0) continue;
      let shape = 1;
      if (l.down) {
        // travelling downwards means dy (towards the light) is positive
        shape = 1 - l.down + l.down * (Math.max(0, dy) * 1.5 + 0.08);
      }
      const reach = d - l.radius * 0.5;
      if (
        tracer.trace(
          px + nx * side * 0.0025, py + ny * side * 0.0025, pz + nz * side * 0.0025,
          dx, dy, dz, reach, false,
        )
      ) continue;
      const scale = (cos * shape) / (Math.max(d * d, 0.012) * pdf * count);
      out[g * 3] += l.color[0] * scale * weight[0];
      out[g * 3 + 1] += l.color[1] * scale * weight[1];
      out[g * 3 + 2] += l.color[2] * scale * weight[2];
    }
  }
  if (sunRays) {
    for (const sun of suns) {
      for (let s = 0; s < sunRays; s++) {
        let dx = sun.dir[0] + (random() - 0.5) * sun.spread * 2;
        let dy = sun.dir[1] + (random() - 0.5) * sun.spread * 2;
        let dz = sun.dir[2] + (random() - 0.5) * sun.spread * 2;
        const len = Math.hypot(dx, dy, dz);
        dx /= len; dy /= len; dz /= len;
        let cos = nx * dx + ny * dy + nz * dz;
        let side = 1;
        if (two) {
          side = cos < 0 ? -1 : 1;
          cos = Math.abs(cos);
        } else if (cos <= 0) continue;
        if (tracer.trace(px + nx * side * 0.0025, py + ny * side * 0.0025, pz + nz * side * 0.0025, dx, dy, dz, 50, false)) continue;
        const scale = cos / sunRays;
        const g = sun.group * 3;
        out[g] += sun.color[0] * scale * weight[0];
        out[g + 1] += sun.color[1] * scale * weight[1];
        out[g + 2] += sun.color[2] * scale * weight[2];
      }
    }
  }
}

const basis = new Float64Array(6);
function tangentBasis(nx: number, ny: number, nz: number) {
  const sign = nz >= 0 ? 1 : -1;
  const a = -1 / (sign + nz);
  const b = nx * ny * a;
  basis[0] = 1 + sign * nx * nx * a;
  basis[1] = sign * b;
  basis[2] = -sign * nx;
  basis[3] = b;
  basis[4] = sign + ny * ny * a;
  basis[5] = -ny;
}

const ray = new Float64Array(3);
/** Cosine-weighted direction around n; (u,v) in [0,1) pick it. */
function hemisphere(nx: number, ny: number, nz: number, u: number, v: number) {
  tangentBasis(nx, ny, nz);
  const r = Math.sqrt(u);
  const phi = 2 * Math.PI * v;
  const x = r * Math.cos(phi);
  const y = r * Math.sin(phi);
  const z = Math.sqrt(Math.max(0, 1 - u));
  ray[0] = basis[0] * x + basis[3] * y + nx * z;
  ray[1] = basis[1] * x + basis[4] * y + ny * z;
  ray[2] = basis[2] * x + basis[5] * y + nz * z;
}

const tmp = new Float32Array(9);
const hitNormal = new Float64Array(3);

function normalOfHit(tri: number) {
  const p = tri * 9;
  const ax = tris[p + 3], ay = tris[p + 4], az = tris[p + 5];
  const bx = tris[p + 6], by = tris[p + 7], bz = tris[p + 8];
  const x = ay * bz - az * by;
  const y = az * bx - ax * bz;
  const z = ax * by - ay * bx;
  const len = Math.hypot(x, y, z) || 1;
  hitNormal[0] = x / len;
  hitNormal[1] = y / len;
  hitNormal[2] = z / len;
}

function computeIndirect(point: number, samples: number) {
  const p = point * 6;
  const two = job.twoSided[point] === 1;
  const side = Math.max(1, Math.round(Math.sqrt(samples)));
  const total = side * side;
  const ru = random();
  const rv = random();
  tmp.fill(0);
  for (let s = 0; s < total; s++) {
    let px = job.points[p], py = job.points[p + 1], pz = job.points[p + 2];
    let nx = job.points[p + 3], ny = job.points[p + 4], nz = job.points[p + 5];
    if (two && random() < 0.5) {
      nx = -nx; ny = -ny; nz = -nz;
    }
    const through = [1, 1, 1];
    let u = ((s % side) + ru) / side;
    let v = (Math.floor(s / side) + rv) / side;
    for (let bounce = 0; bounce < 3; bounce++) {
      hemisphere(nx, ny, nz, u, v);
      const dx = ray[0], dy = ray[1], dz = ray[2];
      const ox = px + nx * 0.003, oy = py + ny * 0.003, oz = pz + nz * 0.003;
      if (!tracer.trace(ox, oy, oz, dx, dy, dz, 60, true)) {
        tmp[0] += job.sky[0] * through[0];
        tmp[1] += job.sky[1] * through[1];
        tmp[2] += job.sky[2] * through[2];
        break;
      }
      const t = tracer.hitT;
      const tri = tracer.hitTri;
      normalOfHit(tri);
      const m = job.bvh.material[tri] * 4;
      const flip = dx * hitNormal[0] + dy * hitNormal[1] + dz * hitNormal[2] > 0 ? -1 : 1;
      px = ox + dx * t; py = oy + dy * t; pz = oz + dz * t;
      nx = hitNormal[0] * flip; ny = hitNormal[1] * flip; nz = hitNormal[2] * flip;
      through[0] *= job.materials[m];
      through[1] *= job.materials[m + 1];
      through[2] *= job.materials[m + 2];
      direct(px, py, pz, nx, ny, nz, job.materials[m + 3] === 1, [1, 1, 1], 1, through, tmp);
      u = random();
      v = random();
    }
  }
  for (let k = 0; k < 9; k++) job.out[point * 9 + k] = tmp[k] / total;
}

function computeDirect(point: number, samples: number) {
  const p = point * 6;
  const px = job.points[p], py = job.points[p + 1], pz = job.points[p + 2];
  const nx = job.points[p + 3], ny = job.points[p + 4], nz = job.points[p + 5];
  const two = job.twoSided[point] === 1;
  tmp.fill(0);
  direct(px, py, pz, nx, ny, nz, two, [samples, Math.ceil(samples * 0.75), Math.ceil(samples * 0.5)], Math.ceil(samples / 6), [1, 1, 1], tmp);
  job.out.set(tmp, point * 9);

  // is this point inside a solid? (backs of faces all around it)
  if (!two) {
    let inside = 0;
    const probes = 12;
    for (let s = 0; s < probes; s++) {
      hemisphere(nx, ny, nz, (s + 0.5) / probes, (s * 0.618034) % 1);
      if (tracer.trace(px + nx * 0.002, py + ny * 0.002, pz + nz * 0.002, ray[0], ray[1], ray[2], 0.25, true)) {
        normalOfHit(tracer.hitTri);
        if (ray[0] * hitNormal[0] + ray[1] * hitNormal[1] + ray[2] * hitNormal[2] > 0.02) inside++;
      }
    }
    job.buried[point] = inside / probes;
  }
}

const CHUNK = 256;
for (;;) {
  const start = Atomics.add(job.cursor, 0, CHUNK);
  if (start >= job.work.length) break;
  const end = Math.min(job.work.length, start + CHUNK);
  for (let i = start; i < end; i++) {
    const point = job.work[i];
    seed = (point * 2654435761 + (job.mode === "direct" ? 1 : 7919)) | 0;
    if (job.mode === "direct") computeDirect(point, job.samples);
    else computeIndirect(point, job.samples);
  }
  parentPort?.postMessage(end - start);
}
