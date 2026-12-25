// Builds the room, path traces its lighting and writes what the browser loads:
//   public/bake/room.bin.gz   geometry, vertex lighting, anchors
//   public/bake/light-*.webp  one lightmap per light group (or .png)
//
//   node tools/bake/bake.ts [--draft]
//
// The results are committed, so building the app never needs to run this.

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { gzipSync } from "node:zlib";
import { buildRoom, SKY } from "../../room/scene/build.ts";
import type { Surface } from "../../room/scene/geo.ts";
import { MATERIALS, type MaterialDef, type MaterialName } from "../../room/scene/materials.ts";
import { buildBvh } from "./bvh.ts";
import { writePng } from "./png.ts";
import { FLOATERS } from "../../room/layout.ts";
import type { BakeJob } from "./worker.ts";

const draft = process.argv.includes("--draft");
const ATLAS = draft ? 1024 : 2048;
const DIRECT_SAMPLES = draft ? 10 : 56;
const INDIRECT_SAMPLES = draft ? 16 : 196;
const VERTEX_INDIRECT = draft ? 16 : 64;
const PAD = 2;
const OUT = join(import.meta.dirname, "../../public/bake");

const started = Date.now();
const log = (message: string) =>
  console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s] ${message}`);

const ctx = buildRoom();
const names = Object.keys(MATERIALS) as MaterialName[];
const defs = MATERIALS as Record<string, MaterialDef>;
const materialIndex = new Map(names.map((n, i) => [n as string, i]));
const surfaces = ctx.b.objects.flatMap((o) => o.surfaces);
for (const s of surfaces) {
  if (!materialIndex.has(s.material)) throw new Error(`unknown material ${s.material}`);
}
/** Glowing glass must not shade its own light. */
const transparentToLight = new Set(["bulbGlass"]);

// Things that fly about when the room is shaken are baked twice: the room
// without them is the lightmap, and how much they shade it at rest goes into a
// map of its own, which the engine fades out as they leave.
const owner = new Map<Surface, string>();
for (const o of ctx.b.objects) for (const s of o.surfaces) owner.set(s, o.name);
const loose = (s: Surface) => FLOATERS.some(([prefix]) => owner.get(s)!.startsWith(prefix));
/** Turns all the time, so it must not print a shadow on the dial. */
const neverShades = (s: Surface) => transparentToLight.has(s.material) || owner.get(s)!.startsWith("clock_");

// --- acceleration structures ------------------------------------------------
function acceleration(shading: Surface[]) {
  const triVerts: number[] = [];
  const triMaterial: number[] = [];
  for (const s of shading) {
    const m = materialIndex.get(s.material)!;
    for (let i = 0; i < s.index.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = s.index[i + k] * 3;
        triVerts.push(s.position[v], s.position[v + 1], s.position[v + 2]);
      }
      triMaterial.push(m);
    }
  }
  return { bvh: buildBvh(new Float32Array(triVerts), new Uint16Array(triMaterial)), triangles: triMaterial.length };
}
const everything = acceleration(surfaces.filter((s) => !neverShades(s)));
const still = acceleration(surfaces.filter((s) => !neverShades(s) && !loose(s)));
log(`${everything.triangles} triangles (${everything.triangles - still.triangles} loose), ${ctx.lights.length} lights`);

// --- lightmap atlas ---------------------------------------------------------
type Placed = { surface: Surface; x: number; y: number; w: number; h: number; turned: boolean };

function pack(density: number): Placed[] | null {
  const items: Placed[] = surfaces
    .filter((s) => s.chart)
    .map((surface) => {
      const c = surface.chart!;
      let w = Math.max(3, Math.ceil(c.w * c.density * density) + 1);
      let h = Math.max(3, Math.ceil(c.h * c.density * density) + 1);
      const turned = h > w;
      if (turned) [w, h] = [h, w];
      // very long strips are squeezed to fit
      w = Math.min(w, ATLAS - 2 * PAD);
      h = Math.min(h, ATLAS - 2 * PAD);
      return { surface, x: 0, y: 0, w, h, turned };
    });
  items.sort((a, b) => b.h - a.h || b.w - a.w);
  // first-fit onto shelves
  const shelves: { y: number; h: number; x: number }[] = [];
  let top = 0;
  for (const item of items) {
    const w = item.w + 2 * PAD;
    const h = item.h + 2 * PAD;
    let shelf = shelves.find((s) => s.h >= h && s.h <= h * 1.6 && ATLAS - s.x >= w);
    if (!shelf) shelf = shelves.find((s) => s.h >= h && ATLAS - s.x >= w && top + h > ATLAS);
    if (!shelf) {
      if (top + h > ATLAS) return null;
      shelf = { y: top, h, x: 0 };
      shelves.push(shelf);
      top += h;
    }
    item.x = shelf.x + PAD;
    item.y = shelf.y + PAD;
    shelf.x += w;
  }
  return items;
}

let low = 8;
let high = 500;
let placed: Placed[] | null = null;
for (let i = 0; i < 18; i++) {
  const mid = (low + high) / 2;
  const attempt = pack(mid);
  if (attempt) {
    placed = attempt;
    low = mid;
  } else high = mid;
}
if (!placed) throw new Error("charts do not fit the atlas");
log(`${placed.length} charts at ${low.toFixed(1)} texels/m`);

/** Per surface: lightmap coordinates of each vertex, in texels. */
const lmCoords = new Map<Surface, Float32Array>();
for (const p of placed) {
  const c = p.surface.chart!;
  const out = new Float32Array(c.uv.length);
  for (let i = 0; i < c.uv.length; i += 2) {
    let u = c.uv[i] / c.w;
    let v = c.uv[i + 1] / c.h;
    if (p.turned) [u, v] = [v, u];
    out[i] = p.x + 0.5 + u * (p.w - 1);
    out[i + 1] = p.y + 0.5 + v * (p.h - 1);
  }
  lmCoords.set(p.surface, out);
}

// --- texels -----------------------------------------------------------------
const texelChart = new Int32Array(ATLAS * ATLAS).fill(-1);
const texelDist = new Float32Array(ATLAS * ATLAS).fill(Infinity);
const texelPos = new Float32Array(ATLAS * ATLAS * 6);
const texelTwo = new Uint8Array(ATLAS * ATLAS);

placed.forEach((p, chart) => {
  const s = p.surface;
  const uv = lmCoords.get(s)!;
  const two = defs[s.material].foliage ? 1 : 0;
  // A sample sitting exactly on an edge, say in the corner of two walls, looks
  // straight past the neighbouring surface into the night sky and leaves a blue
  // seam. So samples are taken at least a centimetre inside their chart.
  const inset = (texels: number, metres: number) => Math.min(texels * 0.25, (0.012 * texels) / metres);
  const c = s.chart!;
  const insetX = inset(p.w - 1, p.turned ? c.h : c.w);
  const insetY = inset(p.h - 1, p.turned ? c.w : c.h);
  for (let i = 0; i < s.index.length; i += 3) {
    const ia = s.index[i], ib = s.index[i + 1], ic = s.index[i + 2];
    const ax = uv[ia * 2], ay = uv[ia * 2 + 1];
    const bx = uv[ib * 2], by = uv[ib * 2 + 1];
    const cx = uv[ic * 2], cy = uv[ic * 2 + 1];
    const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(p.x, Math.floor(Math.min(ax, bx, cx) - 1));
    const x1 = Math.min(p.x + p.w - 1, Math.ceil(Math.max(ax, bx, cx) + 1));
    const y0 = Math.max(p.y, Math.floor(Math.min(ay, by, cy) - 1));
    const y1 = Math.min(p.y + p.h - 1, Math.ceil(Math.max(ay, by, cy) + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        let wb = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / det;
        let wc = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / det;
        let wa = 1 - wb - wc;
        let dist = 0;
        if (wa < -1e-5 || wb < -1e-5 || wc < -1e-5) {
          const ka = Math.max(0, wa), kb = Math.max(0, wb), kc = Math.max(0, wc);
          const sum = ka + kb + kc;
          wa = ka / sum; wb = kb / sum; wc = kc / sum;
          dist = Math.hypot(wa * ax + wb * bx + wc * cx - px, wa * ay + wb * by + wc * cy - py);
          if (dist > 1.0) continue;
        }
        const t = y * ATLAS + x;
        if (dist >= texelDist[t]) continue;
        texelDist[t] = dist;
        texelChart[t] = chart;
        texelTwo[t] = two;
        const qx = Math.max(p.x + 0.5 + insetX, Math.min(p.x + p.w - 0.5 - insetX, px));
        const qy = Math.max(p.y + 0.5 + insetY, Math.min(p.y + p.h - 0.5 - insetY, py));
        if (qx !== px || qy !== py) {
          const kb = Math.max(0, ((qx - ax) * (cy - ay) - (cx - ax) * (qy - ay)) / det);
          const kc = Math.max(0, ((bx - ax) * (qy - ay) - (qx - ax) * (by - ay)) / det);
          const ka = Math.max(0, 1 - kb - kc);
          const sum = ka + kb + kc;
          wa = ka / sum; wb = kb / sum; wc = kc / sum;
        }
        for (let k = 0; k < 3; k++) {
          texelPos[t * 6 + k] = wa * s.position[ia * 3 + k] + wb * s.position[ib * 3 + k] + wc * s.position[ic * 3 + k];
          texelPos[t * 6 + 3 + k] = wa * s.normal[ia * 3 + k] + wb * s.normal[ib * 3 + k] + wc * s.normal[ic * 3 + k];
        }
        const n = Math.hypot(texelPos[t * 6 + 3], texelPos[t * 6 + 4], texelPos[t * 6 + 5]) || 1;
        for (let k = 3; k < 6; k++) texelPos[t * 6 + k] /= n;
      }
    }
  }
});

const texels: number[] = [];
for (let t = 0; t < ATLAS * ATLAS; t++) if (texelChart[t] >= 0) texels.push(t);
log(`${texels.length} texels to light`);

// --- vertex points ----------------------------------------------------------
const vertexSurfaces = surfaces.filter((s) => !s.chart);
const vertexStart = new Map<Surface, number>();
let vertexCount = 0;
for (const s of vertexSurfaces) {
  vertexStart.set(s, vertexCount);
  vertexCount += s.position.length / 3;
}
const vertexPos = new Float32Array(vertexCount * 6);
const vertexTwo = new Uint8Array(vertexCount);
for (const s of vertexSurfaces) {
  const at = vertexStart.get(s)!;
  const two = defs[s.material].foliage ? 1 : 0;
  for (let i = 0; i < s.position.length / 3; i++) {
    for (let k = 0; k < 3; k++) {
      vertexPos[(at + i) * 6 + k] = s.position[i * 3 + k];
      vertexPos[(at + i) * 6 + 3 + k] = s.normal[i * 3 + k];
    }
    vertexTwo[at + i] = two;
  }
}
log(`${vertexCount} vertices to light`);

// --- tracing ----------------------------------------------------------------
const materialData = new Float32Array(new SharedArrayBuffer(names.length * 4 * 4));
names.forEach((n, i) => {
  const d = defs[n];
  materialData.set([...d.color, d.foliage ? 1 : 0], i * 4);
});

const sharedCopy = <T extends Float32Array | Uint8Array | Int32Array>(source: T): T => {
  const copy = new (source.constructor as new (b: SharedArrayBuffer) => T)(
    new SharedArrayBuffer(source.byteLength),
  );
  copy.set(source);
  return copy;
};

async function trace(
  label: string,
  points: Float32Array,
  twoSided: Uint8Array,
  work: number[],
  mode: "direct" | "indirect",
  samples: number,
  bvh: ReturnType<typeof buildBvh>,
) {
  const count = points.length / 6;
  const job: BakeJob = {
    bvh,
    lights: ctx.lights,
    sky: SKY,
    materials: materialData,
    points: sharedCopy(points),
    twoSided: sharedCopy(twoSided),
    work: sharedCopy(Int32Array.from(work)),
    mode,
    samples,
    out: new Float32Array(new SharedArrayBuffer(count * 9 * 4)),
    buried: new Float32Array(new SharedArrayBuffer(count * 4)),
    cursor: new Int32Array(new SharedArrayBuffer(4)),
  };
  let done = 0;
  let reported = 0;
  await Promise.all(
    Array.from({ length: availableParallelism() }, () => new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL("./worker.ts", import.meta.url), { workerData: job });
      worker.on("message", (n: number) => {
        done += n;
        if (done / work.length >= reported + 0.25) {
          reported += 0.25;
          log(`  ${label}: ${Math.round((done / work.length) * 100)}%`);
        }
      });
      worker.on("error", reject);
      worker.on("exit", (code) => (code ? reject(new Error(`worker ${code}`)) : resolve()));
    })),
  );
  return { light: job.out, buried: job.buried };
}

// Loose things are lit with everything in place, the room without them. Static
// texels close to one are also lit a second time with it there, for its shadow.
const looseTexel = (t: number) => loose(placed[texelChart[t]].surface);
const boxes = ctx.b.objects
  .filter((o) => o.surfaces.length && loose(o.surfaces[0]))
  .map((o) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const s of o.surfaces) {
      for (let i = 0; i < s.position.length; i++) {
        min[i % 3] = Math.min(min[i % 3], s.position[i]);
        max[i % 3] = Math.max(max[i % 3], s.position[i]);
      }
    }
    return { min, max };
  });
const nearLoose = (t: number) =>
  !looseTexel(t) &&
  boxes.some(({ min, max }) => {
    for (let k = 0; k < 3; k++) {
      const v = texelPos[t * 6 + k];
      if (v < min[k] - 0.7 || v > max[k] + 0.7) return false;
    }
    return true;
  });
const stillTexels = texels.filter((t) => !looseTexel(t));
const movingTexels = texels.filter(looseTexel);
const shadedTexels = texels.filter(nearLoose);
log(`${movingTexels.length} texels on loose things, ${shadedTexels.length} near them`);

/** Copies the computed points of one pass over another. */
function overlay(base: Float32Array, top: Float32Array, work: number[], stride: number): Float32Array {
  const out = Float32Array.from(base);
  for (const i of work) out.set(top.subarray(i * stride, i * stride + stride), i * stride);
  return out;
}

const directStill = await trace("texels direct", texelPos, texelTwo, stillTexels, "direct", DIRECT_SAMPLES, still.bvh);
const directMoving = await trace("loose direct", texelPos, texelTwo, movingTexels, "direct", DIRECT_SAMPLES, everything.bvh);
const directRest = await trace("resting direct", texelPos, texelTwo, shadedTexels, "direct", DIRECT_SAMPLES, everything.bvh);
log("direct light done");

// Indirect light is smooth: compute it for every other texel and fill between.
const coarse = texels.filter((t) => (t % ATLAS) % 2 === 0 && Math.floor(t / ATLAS) % 2 === 0);
const coarseSet = new Set(coarse);
for (const t of texels) {
  if (coarseSet.has(t)) continue;
  const x = t % ATLAS, y = Math.floor(t / ATLAS);
  const near = [t - (x % 2), t - (y % 2) * ATLAS, t - (x % 2) - (y % 2) * ATLAS];
  if (!near.some((n) => texelChart[n] === texelChart[t])) {
    coarse.push(t);
    coarseSet.add(t);
  }
}
const shaded = new Set(shadedTexels);
const indirectStill = await trace("texels indirect", texelPos, texelTwo, coarse.filter((t) => !looseTexel(t)), "indirect", INDIRECT_SAMPLES, still.bvh);
const indirectMoving = await trace("loose indirect", texelPos, texelTwo, coarse.filter(looseTexel), "indirect", INDIRECT_SAMPLES, everything.bvh);
const indirectRest = await trace("resting indirect", texelPos, texelTwo, coarse.filter((t) => shaded.has(t)), "indirect", INDIRECT_SAMPLES, everything.bvh);
log("indirect light done");

const movingVertices: number[] = [];
const stillVertices: number[] = [];
for (const s of vertexSurfaces) {
  const at = vertexStart.get(s)!;
  const list = loose(s) ? movingVertices : stillVertices;
  for (let i = 0; i < s.position.length / 3; i++) list.push(at + i);
}
const vertexDirectStill = await trace("vertices direct", vertexPos, vertexTwo, stillVertices, "direct", DIRECT_SAMPLES, still.bvh);
const vertexIndirectStill = await trace("vertices indirect", vertexPos, vertexTwo, stillVertices, "indirect", VERTEX_INDIRECT, still.bvh);
const vertexDirectMoving = await trace("loose vertices direct", vertexPos, vertexTwo, movingVertices, "direct", DIRECT_SAMPLES, everything.bvh);
const vertexIndirectMoving = await trace("loose vertices indirect", vertexPos, vertexTwo, movingVertices, "indirect", VERTEX_INDIRECT, everything.bvh);
log("vertex light done");

// --- filtering --------------------------------------------------------------
/** Edge-aware blur that never crosses charts, sharp corners or distance. */
function filter(source: Float32Array, valid: Uint8Array, step: number, radius: number, reach: number, only = texels): Float32Array {
  const out = only === texels ? new Float32Array(source.length) : source.slice();
  const sum = new Float64Array(9);
  for (const t of only) {
    const x = t % ATLAS, y = Math.floor(t / ATLAS);
    sum.fill(0);
    let total = 0;
    for (let j = -radius; j <= radius; j++) {
      const yy = y + j * step;
      if (yy < 0 || yy >= ATLAS) continue;
      for (let i = -radius; i <= radius; i++) {
        const xx = x + i * step;
        if (xx < 0 || xx >= ATLAS) continue;
        const n = yy * ATLAS + xx;
        if (texelChart[n] !== texelChart[t] || !valid[n]) continue;
        const p = n * 6, q = t * 6;
        const d2 =
          (texelPos[p] - texelPos[q]) ** 2 +
          (texelPos[p + 1] - texelPos[q + 1]) ** 2 +
          (texelPos[p + 2] - texelPos[q + 2]) ** 2;
        const dot =
          texelPos[p + 3] * texelPos[q + 3] +
          texelPos[p + 4] * texelPos[q + 4] +
          texelPos[p + 5] * texelPos[q + 5];
        if (dot < 0.6) continue;
        const w = Math.exp(-(i * i + j * j) / (radius * radius + 0.5) - d2 / (reach * reach)) * dot ** 6;
        total += w;
        for (let k = 0; k < 9; k++) sum[k] += source[n * 9 + k] * w;
      }
    }
    if (total > 0) for (let k = 0; k < 9; k++) out[t * 9 + k] = sum[k] / total;
    else for (let k = 0; k < 9; k++) out[t * 9 + k] = source[t * 9 + k];
  }
  return out;
}

// The ceiling hangs a hand's width from hundreds of fairy lights, which leaves
// it blotchy however long it is sampled. It has no crisp shadows to lose.
const soft = texels.filter((t) => placed[texelChart[t]].surface.material === "ceiling");

/** Turns one set of raw passes into finished light per texel. */
function compose(direct: Float32Array, coarseIndirect: Float32Array, buried: Float32Array): Float32Array {
  const valid = new Uint8Array(ATLAS * ATLAS);
  for (const t of texels) valid[t] = buried[t] < 0.34 ? 1 : 0;

  // fill in the skipped indirect texels from their computed neighbours
  const indirect = new Float32Array(ATLAS * ATLAS * 9);
  for (const t of texels) {
    if (coarseSet.has(t)) {
      indirect.set(coarseIndirect.subarray(t * 9, t * 9 + 9), t * 9);
      continue;
    }
    const x = t % ATLAS, y = Math.floor(t / ATLAS);
    let total = 0;
    const sum = new Array(9).fill(0);
    for (const dy of y % 2 ? [-1, 1] : [0]) {
      for (const dx of x % 2 ? [-1, 1] : [0]) {
        const n = t + dx + dy * ATLAS;
        if (!coarseSet.has(n) || texelChart[n] !== texelChart[t]) continue;
        const w = valid[n] ? 1 : 0.001;
        total += w;
        for (let k = 0; k < 9; k++) sum[k] += coarseIndirect[n * 9 + k] * w;
      }
    }
    if (!total) {
      const n = t - (x % 2) - (y % 2) * ATLAS;
      for (let k = 0; k < 9; k++) indirect[t * 9 + k] = coarseIndirect[n * 9 + k];
    } else {
      for (let k = 0; k < 9; k++) indirect[t * 9 + k] = sum[k] / total;
    }
  }

  let smooth = filter(indirect, valid, 1, 2, 0.09);
  smooth = filter(smooth, valid, 2, 2, 0.13);
  smooth = filter(smooth, valid, 4, 2, 0.2);
  smooth = filter(smooth, valid, 8, 2, 0.4, soft);
  let sharp = filter(direct, valid, 1, 1, 0.03);
  sharp = filter(sharp, valid, 2, 2, 0.16, soft);
  sharp = filter(sharp, valid, 4, 2, 0.28, soft);

  const lit = new Float32Array(ATLAS * ATLAS * 9);
  for (const t of texels) {
    for (let k = 0; k < 9; k++) lit[t * 9 + k] = sharp[t * 9 + k] + smooth[t * 9 + k];
  }
  // grow lit texels into gutters and buried spots, so filtering never picks up black
  let filled = Uint8Array.from(valid);
  for (let pass = 0; pass < 5; pass++) {
    const next = Uint8Array.from(filled);
    for (let t = 0; t < ATLAS * ATLAS; t++) {
      if (filled[t]) continue;
      const x = t % ATLAS, y = Math.floor(t / ATLAS);
      let count = 0;
      const sum = new Array(9).fill(0);
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const xx = x + i, yy = y + j;
          if (xx < 0 || yy < 0 || xx >= ATLAS || yy >= ATLAS) continue;
          const n = yy * ATLAS + xx;
          if (!filled[n] || (texelChart[t] >= 0 && texelChart[n] !== texelChart[t])) continue;
          count++;
          for (let k = 0; k < 9; k++) sum[k] += lit[n * 9 + k];
        }
      }
      if (count) {
        for (let k = 0; k < 9; k++) lit[t * 9 + k] = sum[k] / count;
        next[t] = 1;
      }
    }
    filled = next;
  }
  return lit;
}

const buriedStill = overlay(directStill.buried, directMoving.buried, movingTexels, 1);
const lit = compose(
  overlay(directStill.light, directMoving.light, movingTexels, 9),
  overlay(indirectStill.light, indirectMoving.light, coarse.filter(looseTexel), 9),
  buriedStill,
);
const resting = compose(
  overlay(overlay(directStill.light, directMoving.light, movingTexels, 9), directRest.light, shadedTexels, 9),
  overlay(overlay(indirectStill.light, indirectMoving.light, coarse.filter(looseTexel), 9), indirectRest.light, coarse.filter((t) => shaded.has(t)), 9),
  overlay(buriedStill, directRest.buried, shadedTexels, 1),
);
log("filtered");

const vertexLight = overlay(vertexDirectStill.light, vertexDirectMoving.light, movingVertices, 9);
{
  const indirect = overlay(vertexIndirectStill.light, vertexIndirectMoving.light, movingVertices, 9);
  for (let i = 0; i < vertexLight.length; i++) vertexLight[i] += indirect[i];
}

// A loose thing's underside sits in the dark until it flies, and then it shows:
// give every point of it at least a part of the light the whole of it gets.
for (const o of ctx.b.objects) {
  if (!o.surfaces.length || !loose(o.surfaces[0])) continue;
  const mine = new Set(o.surfaces);
  const spots: [Float32Array, number][] = [];
  for (const t of movingTexels) if (mine.has(placed[texelChart[t]].surface)) spots.push([lit, t], [resting, t]);
  for (const s of o.surfaces) {
    if (s.chart) continue;
    const at = vertexStart.get(s)!;
    for (let i = 0; i < s.position.length / 3; i++) spots.push([vertexLight, at + i]);
  }
  const mean = new Array(9).fill(0);
  for (const [data, i] of spots) for (let k = 0; k < 9; k++) mean[k] += data[i * 9 + k] / spots.length;
  for (const [data, i] of spots) for (let k = 0; k < 9; k++) data[i * 9 + k] = Math.max(data[i * 9 + k], mean[k] * 0.3);
}

// --- encode -----------------------------------------------------------------

const scales = [0, 1, 2].map((g) => {
  const peaks: number[] = [];
  for (let i = 0; i < texels.length; i += 7) {
    const t = texels[i];
    peaks.push(Math.max(lit[t * 9 + g * 3], lit[t * 9 + g * 3 + 1], lit[t * 9 + g * 3 + 2]));
  }
  peaks.sort((a, b) => a - b);
  return Math.min(8, Math.max(1, peaks[Math.floor(peaks.length * 0.998)] * 1.05));
});

let noise = 0x2545f491;
const dither = () => {
  noise ^= noise << 13;
  noise ^= noise >>> 17;
  noise ^= noise << 5;
  return (noise >>> 0) / 4294967296 - 0.5;
};
const encode = (value: number, scale: number) =>
  Math.max(0, Math.min(255, Math.round(Math.sqrt(Math.min(1, Math.max(0, value / scale))) * 255 + dither() * 0.9)));

mkdirSync(OUT, { recursive: true });
const groupNames = ["ambient", "electric", "fire"];
// how much of each group's light gets through while everything is at rest
const shade = new Uint8Array(ATLAS * ATLAS * 3).fill(255);
for (let t = 0; t < ATLAS * ATLAS; t++) {
  for (let g = 0; g < 3; g++) {
    const at = t * 9 + g * 3;
    const open = lit[at] + lit[at + 1] + lit[at + 2];
    const closed = resting[at] + resting[at + 1] + resting[at + 2];
    // differences too small to see are dropped, which keeps the file small
    if (open > 1e-4 && closed < open * 0.97) shade[t * 3 + g] = Math.round((closed / open) * 255);
  }
}
writePng(join(OUT, "light-shade.png"), ATLAS, ATLAS, shade);

let format = "webp";
for (let g = 0; g < 3; g++) {
  const rgb = new Uint8Array(ATLAS * ATLAS * 3);
  for (let t = 0; t < ATLAS * ATLAS; t++) {
    for (let k = 0; k < 3; k++) rgb[t * 3 + k] = encode(lit[t * 9 + g * 3 + k], scales[g]);
  }
  const png = join(OUT, `light-${groupNames[g]}.png`);
  writePng(png, ATLAS, ATLAS, rgb);
  if (format === "webp") {
    try {
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", png, "-c:v", "libwebp", "-quality", "94", "-compression_level", "6", join(OUT, `light-${groupNames[g]}.webp`)], { stdio: "ignore" });
      rmSync(png);
    } catch {
      format = "png";
    }
  }
}
log(`lightmaps written as ${format}; ranges ${scales.map((s) => s.toFixed(2)).join(", ")}`);

// --- geometry file ----------------------------------------------------------
const chunks: Buffer[] = [];
let offset = 0;
function append(array: Float32Array | Uint16Array | Uint32Array | Uint8Array | Int8Array): number {
  const at = offset;
  const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
  chunks.push(bytes);
  offset += bytes.length;
  const pad = (4 - (offset % 4)) % 4;
  if (pad) {
    chunks.push(Buffer.alloc(pad));
    offset += pad;
  }
  return at;
}

const objects = ctx.b.objects.map((object) => {
  const groups = new Map<string, Surface[]>();
  for (const s of object.surfaces) {
    const key = `${s.material}|${s.chart ? "map" : "vertex"}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(s);
  }
  const meshes = [...groups].map(([key, list]) => {
    const [material, lighting] = key.split("|");
    const def = defs[material];
    const vcount = list.reduce((n, s) => n + s.position.length / 3, 0);
    const icount = list.reduce((n, s) => n + s.index.length, 0);
    const position = new Float32Array(vcount * 3);
    const normal = new Int8Array(vcount * 3);
    const uv = new Float32Array(vcount * 2);
    const lmuv = new Uint16Array(lighting === "map" ? vcount * 2 : 0);
    const light = [0, 1, 2].map(() => new Uint8Array(lighting === "vertex" ? vcount * 3 : 0));
    const index = vcount > 65535 ? new Uint32Array(icount) : new Uint16Array(icount);
    let v = 0;
    let n = 0;
    for (const s of list) {
      const count = s.position.length / 3;
      const coords = lmCoords.get(s);
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < 3; k++) {
          position[(v + i) * 3 + k] = s.position[i * 3 + k] - object.pivot[k];
          normal[(v + i) * 3 + k] = Math.round(s.normal[i * 3 + k] * 127);
        }
        if (def.fit && s.chart) {
          uv[(v + i) * 2] = s.chart.uv[i * 2] / s.chart.w;
          uv[(v + i) * 2 + 1] = s.chart.uv[i * 2 + 1] / s.chart.h;
        } else {
          const tile = def.tile ?? 1;
          uv[(v + i) * 2] = s.uv[i * 2] / tile;
          uv[(v + i) * 2 + 1] = s.uv[i * 2 + 1] / tile;
        }
        if (lighting === "map") {
          lmuv[(v + i) * 2] = Math.round((coords![i * 2] / ATLAS) * 65535);
          lmuv[(v + i) * 2 + 1] = Math.round((coords![i * 2 + 1] / ATLAS) * 65535);
        } else {
          const at = (vertexStart.get(s)! + i) * 9;
          for (let g = 0; g < 3; g++) {
            for (let k = 0; k < 3; k++) light[g][(v + i) * 3 + k] = encode(vertexLight[at + g * 3 + k], scales[g]);
          }
        }
      }
      for (const i of s.index) index[n++] = v + i;
      v += count;
    }
    return {
      material,
      lighting,
      vcount,
      icount,
      wide: index instanceof Uint32Array,
      position: append(position),
      normal: append(normal),
      uv: append(uv),
      lmuv: lighting === "map" ? append(lmuv) : -1,
      light: lighting === "vertex" ? light.map(append) : [],
      index: append(index),
    };
  });
  return { name: object.name, movable: object.movable, pivot: object.pivot, meshes };
});

const header = Buffer.from(
  JSON.stringify({
    atlas: ATLAS,
    format,
    scales,
    objects,
    anchors: ctx.anchors,
    stamp: Date.now().toString(36),
  }),
);
const headerPad = (4 - ((header.length + 4) % 4)) % 4;
const size = Buffer.alloc(4);
size.writeUInt32LE(header.length + headerPad, 0);
const file = gzipSync(Buffer.concat([size, header, Buffer.alloc(headerPad, 32), ...chunks]), { level: 9 });
writeFileSync(join(OUT, "room.bin.gz"), file);
log(`room.bin.gz ${(file.length / 1e6).toFixed(2)} MB`);
