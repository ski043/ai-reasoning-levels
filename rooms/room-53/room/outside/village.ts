// The village: cottages, the church with its lit clock, the Christmas square,
// street lamps, fences and a snowman. All of it becomes one mesh.

import * as THREE from "three";
import { CHURCH, LANE, SQUARE, polar, rng, type WarmLight } from "./common.ts";
import type { Glow } from "./particles.ts";
import { KIND, type Builder, type Paint, type RGB } from "./solid.ts";
import { arch, at, ball, box, cyl, pine, snowRoof } from "./shapes.ts";
import { heightAt, type Caster } from "./terrain.ts";

export type VillageOutput = {
  lights: WarmLight[];
  casters: Caster[];
  glows: Glow[];
  chimneys: THREE.Vector3[];
  /** Circles the forest must keep out of. */
  taken: Array<{ x: number; z: number; r: number }>;
};

const SNOW = 0xe4edf8;
const WALLS = [0xd2ab78, 0x8d2a22, 0x2c5a41, 0x6b4328, 0x465a7e, 0xb8802f, 0xcfc3ae];
const BOARDS = 0x2a1a10;

// azimuth°, distance, turn°, width, depth, wall height, roof rise, colour
type HouseSpec = [number, number, number, number, number, number, number, number];

const HOUSES: HouseSpec[] = [
  // close below the window
  [-36, 25, 32, 6.0, 4.6, 2.7, 2.2, 1],
  [35, 30, -38, 6.4, 4.8, 3.0, 2.3, 2],
  [-23.5, 41, 14, 5.6, 4.4, 2.8, 2.1, 0],
  [23, 43, -22, 6.2, 4.6, 3.4, 2.2, 3],
  [-53, 40, 46, 6.0, 4.6, 3.0, 2.0, 5],
  [50, 42, -46, 5.8, 4.4, 3.2, 2.1, 6],
  // framing the square
  [-15, 55, 12, 6.2, 4.6, 3.0, 2.5, 0],
  [12.6, 56, -52, 5.4, 4.4, 2.7, 2.4, 1],
  [-26.5, 58, 28, 5.8, 4.4, 3.4, 2.2, 4],
  [22.5, 61, -18, 6.8, 4.8, 3.6, 2.3, 5],
  [-13.8, 72, 62, 5.4, 4.6, 3.3, 2.7, 2],
  [12.4, 69, -64, 5.6, 4.6, 3.4, 2.6, 6],
  [17.5, 75, -14, 5.4, 4.4, 3.0, 2.4, 3],
  [26, 76, -34, 6.0, 4.8, 3.6, 2.4, 0],
  [-20.5, 79, 16, 6.6, 4.8, 3.6, 2.5, 3],
  [-31, 77, 36, 5.6, 4.4, 3.0, 2.2, 0],
  [34, 82, -30, 6.2, 4.8, 3.2, 2.4, 1],
  // behind the square
  [-2.6, 106, 4, 6.4, 5.0, 3.6, 2.9, 5],
  [3.4, 118, -62, 5.6, 4.8, 3.4, 2.8, 4],
  [11.5, 109, 8, 6.6, 5.0, 3.4, 2.8, 0],
  [17.6, 101, -16, 6.0, 4.8, 3.8, 2.6, 2],
  [23.5, 110, -22, 6.2, 4.8, 3.2, 2.5, 1],
  [-23, 114, 22, 6.4, 5.0, 3.6, 2.8, 6],
  [-31, 104, 32, 6.0, 4.6, 3.2, 2.4, 1],
  [-15.5, 122, 66, 5.8, 4.8, 3.6, 2.9, 2],
  [-6.2, 124, -8, 6.8, 5.0, 3.8, 3.0, 1],
  [0.6, 132, 12, 6.0, 4.8, 3.4, 2.7, 0],
  [7.8, 128, -12, 6.2, 4.8, 3.6, 2.8, 3],
  [15, 123, 58, 5.6, 4.6, 3.4, 2.8, 6],
  [30, 118, -28, 6.4, 5.0, 3.4, 2.6, 0],
  // out to the sides
  [-39, 98, 36, 6.2, 4.8, 3.2, 2.5, 5],
  [41, 99, -36, 6.0, 4.8, 3.4, 2.4, 3],
  [-48, 79, 42, 6.0, 4.6, 3.2, 2.3, 2],
  [47, 75, -42, 6.4, 4.8, 3.0, 2.4, 4],
  [-61, 60, 52, 6.0, 4.6, 3.0, 2.2, 0],
  [60, 61, -52, 5.8, 4.6, 3.2, 2.2, 5],
  [-44, 119, 32, 6.4, 5.0, 3.4, 2.6, 4],
  [45, 124, -30, 6.2, 5.0, 3.4, 2.6, 2],
  [-56, 100, 42, 6.2, 4.8, 3.2, 2.4, 1],
  [56, 102, -42, 6.0, 4.6, 3.2, 2.4, 6],
  [-70, 45, 62, 5.8, 4.4, 3.0, 2.2, 3],
  [69, 46, -62, 5.8, 4.4, 3.0, 2.2, 1],
];

export function buildVillage(b: Builder): VillageOutput {
  const rand = rng(53);
  const out: VillageOutput = { lights: [], casters: [], glows: [], chimneys: [], taken: [] };
  const warm = (x: number, y: number, z: number, c: RGB, k: number, size: number, reach: number) =>
    out.lights.push({ x, y, z, r: c[0] * k, g: c[1] * k, b: c[2] * k, size, reach });

  HOUSES.forEach((spec, i) => house(b, out, spec, rand, i));
  church(b, out, warm);
  square(b, out, warm, rand);
  lamps(b, out, warm);
  fences(b, out, rand);
  snowman(b, out, -7.2, -27, 1.05);
  snowman(b, out, polar(11, 66)[0], polar(11, 66)[1], 1.2);
  sled(b, out, -3.6, -23, 0.6);
  return out;
}

function house(b: Builder, out: VillageOutput, spec: HouseSpec, rand: () => number, index: number): void {
  const [az, r, turn, w, d, h, rise, colour] = spec;
  const [x, z] = polar(az, r);
  const rot = (turn * Math.PI) / 180;
  const y = Math.min(heightAt(x, z), heightAt(x + 2, z + 2), heightAt(x - 2, z - 2)) - 0.1;
  const base = at(x, y, z, 0, rot, 0);
  const put = (geo: THREE.BufferGeometry, local: THREE.Matrix4, paint: Paint) =>
    b.add(geo, base.clone().multiply(local), paint);
  const world = (lx: number, ly: number, lz: number) => new THREE.Vector3(lx, ly, lz).applyMatrix4(base);
  const wall: Paint = { color: WALLS[colour] };
  const near = r < 62;

  out.taken.push({ x, z, r: Math.hypot(w, d) / 2 + 1.2 });
  out.casters.push({ kind: "box", x, z, w: w + 0.6, d: d + 0.6, rot, h: h + rise * 0.6 });

  // walls, front first
  const faces = [
    { nx: 0, nz: 1, width: w, off: d / 2 },
    { nx: 1, nz: 0, width: d, off: w / 2 },
    { nx: -1, nz: 0, width: d, off: w / 2 },
    { nx: 0, nz: -1, width: w, off: d / 2 },
  ];
  const lit: typeof faces = [];
  for (const f of faces) {
    const turnY = Math.atan2(f.nx, f.nz);
    put(new THREE.PlaneGeometry(f.width, h + 0.6, 3, 2), at(f.nx * f.off, (h - 0.6) / 2, f.nz * f.off, 0, turnY, 0), wall);
    // only walls that can be seen from the room get windows
    const n = world(f.nx, 0, f.nz).sub(world(0, 0, 0));
    if (n.x * -x + n.z * -z > 0.28 * r) lit.push(f);
  }
  // gables
  for (const s of [1, -1]) {
    b.tri(world((s * w) / 2, h, (s * d) / 2), world((s * w) / 2, h, (-s * d) / 2), world((s * w) / 2, h + rise, 0), wall);
  }
  // stone plinth and corner timbers
  put(box(w + 0.12, 0.5, d + 0.12), at(0, 0.15, 0), { color: 0x4a4441 });
  if (near || colour === 0 || colour === 6) {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) put(box(0.18, h, 0.18), at((sx * w) / 2, h / 2, (sz * d) / 2), { color: BOARDS });
  }

  const roof = snowRoof(w, d, h, rise, 0.34, rand);
  put(roof.snow, at(0, 0, 0), { color: SNOW, kind: KIND.snow });
  put(roof.boards, at(0, 0, 0), { color: BOARDS });

  // chimney with a cap of snow
  const cx = (index % 2 ? 1 : -1) * w * 0.27;
  const cz = -d * 0.12;
  const cy = h + rise * (1 - Math.abs(cz) / (d / 2));
  put(box(0.62, 1.5, 0.62), at(cx, cy + 0.55, cz), { color: 0x4f241c });
  put(box(0.76, 0.14, 0.76), at(cx, cy + 1.36, cz), { color: 0x35180f });
  put(box(0.78, 0.2, 0.78), at(cx, cy + 1.5, cz), { color: SNOW, kind: KIND.snow });
  if (index % 3 !== 2) out.chimneys.push(world(cx, cy + 1.7, cz));

  const windowAt = (f: (typeof faces)[number], u: number, v: number, ww: number, wh: number) => {
    const turnY = Math.atan2(f.nx, f.nz);
    const tx = Math.cos(turnY);
    const tz = -Math.sin(turnY);
    const px = f.nx * (f.off + 0.05) + tx * u;
    const pz = f.nz * (f.off + 0.05) + tz * u;
    const seed = rand();
    put(new THREE.PlaneGeometry(ww, wh), at(px, v, pz, 0, turnY, 0), { color: 0x000000, kind: KIND.window, seed });
    // snowy sill and lintel
    put(box(ww + 0.24, 0.11, 0.22), at(px + f.nx * 0.04, v - wh / 2 - 0.05, pz + f.nz * 0.04, 0, turnY, 0), {
      color: SNOW,
      kind: KIND.snow,
    });
    if (near) put(box(ww + 0.16, 0.1, 0.1), at(px, v + wh / 2 + 0.04, pz, 0, turnY, 0), { color: BOARDS });
    if (near && rand() < 0.7) {
      const shutter = colour === 2 ? 0x7c2119 : 0x1f4632;
      for (const s of [-1, 1]) {
        const su = u + s * (ww / 2 + 0.2);
        put(box(0.3, wh, 0.07), at(f.nx * (f.off + 0.04) + tx * su, v, f.nz * (f.off + 0.04) + tz * su, 0, turnY, 0), {
          color: shutter,
        });
      }
    }
    const l = world(px + f.nx * 1.1, v - 0.7, pz + f.nz * 1.1);
    out.lights.push({ x: l.x, y: l.y, z: l.z, r: 0.55, g: 0.22, b: 0.05, size: 1.5, reach: 5.5 });
  };

  for (const f of lit) {
    const front = f.nz === 1;
    const count = Math.max(1, Math.floor((f.width - (front ? 1.9 : 0.8)) / 1.7));
    const rows = h > 3.3 ? [1.15, 2.65] : [1.45];
    for (const row of rows) {
      for (let k = 0; k < count; k++) {
        let u = ((k + 0.5) / count - 0.5) * (f.width - 0.5);
        if (front && row === rows[0]) u = ((k + 0.5) / count) * (f.width - 2.0) - f.width / 2 + 0.2;
        windowAt(f, u, row, 0.82, 1.0);
      }
    }
    if (f.nx !== 0) windowAt(f, 0, h + rise * 0.32, 0.6, 0.66);
    if (front) {
      const du = w / 2 - 0.95;
      put(box(0.95, 1.9, 0.08), at(du, 0.95, d / 2 + 0.05), { color: colour === 1 ? 0x1f4632 : 0x5a1d16 });
      put(box(1.15, 0.12, 0.2), at(du, 1.97, d / 2 + 0.08), { color: BOARDS });
      put(new THREE.TorusGeometry(0.22, 0.075, 4, 8), at(du, 1.35, d / 2 + 0.14), { color: 0x2f6a34 });
      put(ball(0.07, 6, 4), at(du, 1.13, d / 2 + 0.18), { color: 0xa81d14, emit: [0.25, 0.01, 0.0] });
      const lamp = world(du - 0.75, 1.75, d / 2 + 0.2);
      put(ball(0.11, 6, 5), at(du - 0.75, 1.75, d / 2 + 0.14), { color: 0x000000, emit: [3.4, 1.6, 0.45] });
      out.glows.push({ x: lamp.x, y: lamp.y, z: lamp.z, color: [0.55, 0.26, 0.07], size: 0.9, core: 0 });
      out.lights.push({ x: lamp.x, y: lamp.y, z: lamp.z, r: 0.8, g: 0.33, b: 0.08, size: 1.4, reach: 6 });
    }
  }

  // a lit dormer peeping out of the roof on the houses closest to the window
  if (near && lit.some((f) => f.nz === 1) && index % 3 !== 2) {
    const du = index % 2 ? -w * 0.18 : w * 0.18;
    const dz = d * 0.27;
    const dy = h + rise * (1 - dz / (d / 2)) + 0.22;
    put(box(0.95, 0.95, 1.0), at(du, dy + 0.12, dz), wall);
    put(new THREE.PlaneGeometry(0.58, 0.62), at(du, dy + 0.16, dz + 0.52), { color: 0x000000, kind: KIND.window, seed: rand() * 0.8 });
    const cap = snowRoof(1.0, 1.06, 0, 0.45, 0.17, rand);
    put(cap.snow, at(du, dy + 0.58, dz, 0, Math.PI / 2, 0), { color: SNOW, kind: KIND.snow });
    for (const s of [-1, 1]) {
      b.tri(world(du - s * 0.48, dy + 0.58, dz + s * 0.51), world(du + s * 0.48, dy + 0.58, dz + s * 0.51), world(du, dy + 1.04, dz + s * 0.51), wall);
    }
  }

  // icicles and a string of fairy lights along the front eave
  const eaveY = h - (0.38 * rise) / (d / 2) - 0.02;
  const front = lit.some((f) => f.nz === 1);
  if (front && near) {
    for (let k = 0; k < 16; k++) {
      const u = -w / 2 + rand() * w;
      const len = 0.18 + rand() * 0.45;
      put(new THREE.ConeGeometry(0.045, len, 4), at(u, eaveY - len / 2, d / 2 + 0.36, Math.PI, 0, 0), {
        color: 0xbfd8f2,
        emit: [0.015, 0.03, 0.06],
      });
    }
  }
  if (front && index % 3 !== 1) {
    const hues: RGB[] = [[1, 0.55, 0.14], [1, 0.08, 0.05], [0.12, 0.75, 0.25], [0.2, 0.42, 1]];
    const count = Math.round(w * 2.2);
    for (let k = 0; k <= count; k++) {
      const u = -w / 2 - 0.2 + ((w + 0.4) * k) / count;
      const sag = Math.abs(Math.sin((k / count) * Math.PI * 4)) * 0.16;
      const p = world(u, eaveY - 0.04 - sag, d / 2 + 0.46);
      const c = index % 2 ? hues[0] : hues[k % 4];
      out.glows.push({ x: p.x, y: p.y, z: p.z, color: c, size: 0.2, core: 1 });
    }
  }
}

type WarmFn = (x: number, y: number, z: number, c: RGB, k: number, size: number, reach: number) => void;

function church(b: Builder, out: VillageOutput, warm: WarmFn): void {
  const { x, z } = CHURCH;
  const y = heightAt(x, z) - 0.3;
  const rot = Math.atan2(-x, -z) - 0.04;
  const base = at(x, y, z, 0, rot, 0);
  const put = (geo: THREE.BufferGeometry, local: THREE.Matrix4, paint: Paint) =>
    b.add(geo, base.clone().multiply(local), paint);
  const world = (lx: number, ly: number, lz: number) => new THREE.Vector3(lx, ly, lz).applyMatrix4(base);
  const stone: Paint = { color: 0xb6a592 };
  const trim: Paint = { color: 0x7d6e62 };
  const rand = rng(1225);
  const TW = 4.0;
  const TH = 9.4;

  out.taken.push({ x, z, r: 4.5 }, { x: x - 6, z: z - 1, r: 5 }, { x: x - 11, z: z - 1, r: 5 });

  // tower
  put(new THREE.BoxGeometry(TW, TH + 0.6, TW, 6, 10, 6), at(0, TH / 2 - 0.3, 0), stone);
  for (const level of [0.3, 5.0, TH]) put(box(TW + 0.34, 0.24, TW + 0.34), at(0, level, 0), trim);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) put(box(0.55, 5.0, 0.55), at((sx * TW) / 2, 2.5, (sz * TW) / 2), trim);
  put(box(TW + 0.4, 0.2, TW + 0.4), at(0, TH + 0.2, 0), { color: SNOW, kind: KIND.snow });
  // door, rose window, clock, belfry
  put(arch(1.75, 3.0), at(0, 0, TW / 2 + 0.04), { color: 0x000000, kind: KIND.window, seed: 0.31 });
  put(new THREE.TorusGeometry(0.92, 0.14, 4, 12, Math.PI), at(0, 2.12, TW / 2 + 0.08), trim);
  put(new THREE.CircleGeometry(0.78, 20), at(0, 4.0, TW / 2 + 0.04), { color: 0x000000, kind: KIND.stained, seed: 0.7 });
  put(new THREE.TorusGeometry(0.8, 0.1, 4, 20), at(0, 4.0, TW / 2 + 0.07), trim);
  put(new THREE.CircleGeometry(1.28, 32), at(0, 7.0, TW / 2 + 0.2), { color: 0x000000, kind: KIND.clock });
  put(new THREE.TorusGeometry(1.34, 0.13, 6, 32), at(0, 7.0, TW / 2 + 0.2), { color: 0xb08a3c, emit: [0.09, 0.05, 0.015] });
  put(box(2.9, 0.14, 0.45), at(0, 5.55, TW / 2 + 0.2), { color: SNOW, kind: KIND.snow });
  for (const s of [-1, 1]) {
    put(arch(0.55, 0.95), at(s * 1.42, 8.15, TW / 2 + 0.05), { color: 0x000000, kind: KIND.stained, seed: 0.2 + s * 0.1 });
  }
  // spire: a snowy octagon with darker ribs, a gilt cross on top
  put(new THREE.ConeGeometry(2.85, 6.6, 8, 3), at(0, TH + 3.5, 0, 0, Math.PI / 8, 0), { color: 0x38595a });
  put(cyl(2.3, 3.0, 1.25, 8), at(0, TH + 0.82, 0, 0, Math.PI / 8, 0), { color: SNOW, kind: KIND.snow });
  put(new THREE.ConeGeometry(0.62, 1.45, 8), at(0, TH + 6.12, 0, 0, Math.PI / 8, 0), { color: SNOW, kind: KIND.snow });
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8 + Math.PI / 8;
    const len = Math.hypot(2.85, 6.6);
    const lean = Math.atan2(2.85, 6.6);
    const g = cyl(0.03, 0.07, len, 4);
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(-lean));
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, 1.425));
    put(g, at(0, TH + 3.5, 0, 0, a, 0), { color: 0xaebfd8, kind: KIND.snow });
  }
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      put(new THREE.ConeGeometry(0.42, 1.7, 4), at(sx * 1.75, TH + 1.1, sz * 1.75, 0, Math.PI / 4, 0), {
        color: SNOW,
        kind: KIND.snow,
      });
    }
  put(box(0.13, 1.3, 0.13), at(0, TH + 7.4, 0), { color: 0xc8a14c, emit: [0.5, 0.33, 0.1] });
  put(box(0.72, 0.13, 0.13), at(0, TH + 7.62, 0), { color: 0xc8a14c, emit: [0.5, 0.33, 0.1] });
  const tip = world(0, TH + 7.6, 0);
  out.glows.push({ x: tip.x, y: tip.y, z: tip.z, color: [0.45, 0.32, 0.14], size: 1.1, core: 0 });

  // nave, running west from the tower
  const NW = 12.5;
  const ND = 6.6;
  const NH = 4.6;
  const NR = 3.3;
  const nx = -TW / 2 - NW / 2;
  const nz = -0.7;
  put(new THREE.BoxGeometry(NW, NH + 0.6, ND, 14, 5, 6), at(nx, NH / 2 - 0.3, nz), stone);
  const roof = snowRoof(NW - 0.3, ND, NH, NR, 0.36, rand);
  put(roof.snow, at(nx, 0, nz), { color: SNOW, kind: KIND.snow });
  put(roof.boards, at(nx, 0, nz), { color: BOARDS });
  for (const s of [1, -1]) {
    const gx = nx + (s * NW) / 2;
    b.tri(world(gx, NH, nz + (s * ND) / 2), world(gx, NH, nz - (s * ND) / 2), world(gx, NH + NR, nz), stone);
  }
  const front = nz + ND / 2;
  for (let k = 0; k < 4; k++) {
    const u = nx - NW / 2 + 1.7 + k * 3.0;
    put(arch(1.15, 2.7), at(u, 1.05, front + 0.05), { color: 0x000000, kind: KIND.stained, seed: 0.11 + k * 0.23 });
    put(box(1.45, 0.16, 0.34), at(u, 1.0, front + 0.1), { color: SNOW, kind: KIND.snow });
    const l = world(u, 1.2, front + 1.3);
    warm(l.x, l.y, l.z, [1.0, 0.45, 0.16], 0.5, 2.0, 7);
  }
  for (let k = 0; k < 5; k++) {
    const u = nx - NW / 2 + 0.2 + k * 3.0;
    put(box(0.45, 3.4, 0.7), at(u, 1.5, front + 0.2), trim);
    put(box(0.55, 0.2, 0.82), at(u, 3.3, front + 0.22), { color: SNOW, kind: KIND.snow });
  }

  // floodlights washing up the tower
  for (const s of [-1, 1]) {
    const l = world(s * 3.0, 1.0, TW / 2 + 3.2);
    warm(l.x, l.y, l.z, [1.0, 0.56, 0.22], 0.75, 4.5, 17);
  }
  const door = world(0, 1.4, TW / 2 + 0.8);
  warm(door.x, door.y, door.z, [1.0, 0.45, 0.14], 0.7, 2.0, 8);
  out.glows.push({ x: door.x, y: door.y, z: door.z, color: [0.16, 0.075, 0.022], size: 2.2, core: 0 });

  const s = Math.sin(rot);
  const c = Math.cos(rot);
  out.casters.push({ kind: "box", x, z, w: TW + 0.5, d: TW + 0.5, rot, h: TH + 3 });
  out.casters.push({ kind: "box", x: x + nx * c + nz * s, z: z - nx * s + nz * c, w: NW, d: ND + 0.8, rot, h: NH + 2 });
}

function square(b: Builder, out: VillageOutput, warm: WarmFn, rand: () => number): void {
  const { x, z } = SQUARE;
  const y = heightAt(x, z);
  out.taken.push({ x, z, r: SQUARE.r + 1.5 });

  // the great tree
  const H = 9.6;
  const radiusAt = (f: number) => 0.3 * H * (1 - f * 0.82) + 0.1;
  b.add(cyl(0.3, 0.42, 1.4, 8), at(x, y + 0.6, z), { color: 0x2b1a10 });
  const fir = pine(10, 11, true, rand, 0.34);
  const firColour = fir.getAttribute("color");
  for (let i = 0; i < firColour.count; i++) {
    firColour.setXYZ(i, firColour.getX(i) * 0.7, firColour.getY(i) * 1.08, firColour.getZ(i) * 0.7);
  }
  // a little green glow of its own keeps it from turning grey in the moonlight
  b.add(fir, at(x, y + 0.2, z, 0, 0.4, 0, H * 1.04, H, H * 1.04), { color: 0xffffff, emit: [0.001, 0.014, 0.006] });
  out.casters.push({ kind: "cone", x, z, r: 2.8, h: H });
  const hues: RGB[] = [[1.1, 0.52, 0.07], [1.25, 0.04, 0.02], [1.1, 0.52, 0.07], [0.04, 0.85, 0.2], [1, 0.72, 0.36], [0.08, 0.3, 1.35]];
  const LIGHTS = 190;
  for (let k = 0; k < LIGHTS; k++) {
    const f = (k + rand() * 0.6) / LIGHTS;
    // a garland spiralling up, mostly on the side facing the window
    const a = f * 34 + rand() * 0.5;
    const height = 0.13 + f * 0.76;
    const rr = radiusAt(f) * (0.9 + 0.12 * Math.sin(f * 60));
    const px = x + Math.sin(a) * rr;
    const pz = z + Math.cos(a) * rr;
    const py = y + 0.2 + height * H - 0.15 * Math.abs(Math.sin(a * 2.5));
    const hue = hues[k % hues.length];
    out.glows.push({ x: px, y: py, z: pz, color: [hue[0] * 0.68, hue[1] * 0.68, hue[2] * 0.68], size: 0.4 + rand() * 0.12, core: 1, twinkle: 0.45 });
  }
  const star = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
    const r = k % 2 ? 0.25 : 0.66;
    if (k === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const sy = y + 0.2 + H * 1.01;
  b.add(new THREE.ExtrudeGeometry(star, { depth: 0.16, bevelEnabled: false }), at(x, sy, z), {
    color: 0x000000,
    emit: [4.6, 2.9, 0.85],
  });
  out.glows.push({ x, y: sy, z: z + 0.25, color: [0.6, 0.38, 0.12], size: 3.0, core: 0, twinkle: 0.12 });
  out.glows.push({ x, y: y + H * 0.45, z: z + 2.6, color: [0.035, 0.019, 0.007], size: 7.5, core: 0 });
  warm(x, y + 1.6, z + 5.2, [1.0, 0.55, 0.22], 0.75, 4.0, 15);
  warm(x - 4.4, y + 1.8, z + 1, [1.0, 0.3, 0.1], 0.5, 2.6, 10);
  warm(x + 4.4, y + 1.8, z + 1, [0.45, 0.6, 0.25], 0.35, 2.6, 10);

  // presents under the boughs
  const wraps = [0x9b1c16, 0x1d5a3a, 0xc79a3a, 0x274a82];
  for (let k = 0; k < 11; k++) {
    const a = -1.5 + (k / 10) * 3.0;
    const s = 0.45 + rand() * 0.45;
    const px = x + Math.sin(a) * (3.1 + rand() * 0.5);
    const pz = z + Math.cos(a) * (3.1 + rand() * 0.5);
    b.add(box(s, s * 0.8, s), at(px, y + s * 0.4, pz, 0, rand() * 3, 0), { color: wraps[k % 4] });
    b.add(box(s * 1.04, s * 0.83, s * 0.16), at(px, y + s * 0.4, pz, 0, rand() * 3, 0), { color: 0xf0d28a });
  }

  // market stalls with striped awnings
  const stalls: Array<[number, number, number, number]> = [
    [-7.2, 1.5, 0.6, 0x9e1f18],
    [6.8, 0.5, -0.55, 0x1f5c3b],
    [-5.4, 7.2, 0.25, 0x1f5c3b],
    [6.2, 6.6, -0.3, 0x9e1f18],
  ];
  for (const [dx, dz, turn, stripe] of stalls) {
    const sx = x + dx;
    const sz = z + dz;
    const base = at(sx, heightAt(sx, sz), sz, 0, turn, 0);
    const put = (geo: THREE.BufferGeometry, local: THREE.Matrix4, paint: Paint) =>
      b.add(geo, base.clone().multiply(local), paint);
    put(box(2.4, 0.95, 1.1), at(0, 0.48, 0), { color: 0x5b3820 });
    put(box(2.5, 0.1, 1.25), at(0, 1.0, 0), { color: 0x7a4e2c });
    for (const px of [-1.15, 1.15]) for (const pz of [-0.5, 0.5]) put(box(0.09, 2.3, 0.09), at(px, 1.15, pz), { color: BOARDS });
    for (let k = 0; k < 8; k++) {
      put(box(0.34, 0.09, 1.7), at(-1.19 + k * 0.34, 2.38, 0.12, 0.3, 0, 0), {
        color: k % 2 ? 0xe9dcc3 : stripe,
        emit: k % 2 ? [0.09, 0.05, 0.02] : [0.05, 0.004, 0.002],
      });
    }
    put(box(2.72, 0.14, 1.0), at(0, 2.73, -0.2, 0.3, 0, 0), { color: SNOW, kind: KIND.snow });
    put(box(2.2, 1.0, 0.06), at(0, 1.6, -0.52), { color: 0x6a3d1f, emit: [0.22, 0.09, 0.02] });
    for (let k = 0; k < 5; k++) put(ball(0.13, 6, 4), at(-0.8 + k * 0.4, 1.16, 0.1), { color: wraps[k % 4] });
    const lamp = new THREE.Vector3(0, 1.95, 0.45).applyMatrix4(base);
    put(ball(0.09, 6, 4), at(0, 2.0, 0.35), { color: 0x000000, emit: [3.6, 1.7, 0.45] });
    out.glows.push({ x: lamp.x, y: lamp.y, z: lamp.z, color: [0.48, 0.23, 0.065], size: 1.4, core: 0 });
    warm(lamp.x, lamp.y, lamp.z + 0.5, [1.0, 0.4, 0.1], 0.85, 1.8, 7);
    out.casters.push({ kind: "box", x: sx, z: sz, w: 2.6, d: 1.3, rot: turn, h: 2.4 });
  }

  // villagers out for midnight
  const coats = [0x8c1f1a, 0x1f3f66, 0x1f5a3d, 0x6a3f22, 0x3d2a52, 0xb07a2a];
  const spots: Array<[number, number, number]> = [
    [-3.6, 4.6, 1], [-2.9, 4.9, 0.72], [2.2, 5.6, 1], [3.0, 5.2, 0.95], [-6.2, 3.4, 1], [5.4, 2.6, 1],
    [0.4, 6.8, 0.7], [1.1, 7.1, 1.05], [-1.2, 8.4, 1], [7.4, 4.0, 0.9], [-8.4, 5.6, 1], [4.4, 8.2, 1],
  ];
  for (let k = 0; k < spots.length; k++) {
    const [dx, dz, s] = spots[k];
    villager(b, x + dx, heightAt(x + dx, z + dz), z + dz, s, coats[k % coats.length], coats[(k + 2) % coats.length]);
  }
}

export function villager(b: Builder, x: number, y: number, z: number, s: number, coat: number, scarf: number): void {
  b.add(cyl(0.2 * s, 0.38 * s, 1.05 * s, 8), at(x, y + 0.72 * s, z), { color: coat });
  for (const side of [-0.12, 0.12]) b.add(box(0.13 * s, 0.34 * s, 0.16 * s), at(x + side * s, y + 0.14 * s, z), { color: 0x14100e });
  b.add(ball(0.18 * s, 7, 5), at(x, y + 1.42 * s, z), { color: 0xd9a27c });
  b.add(new THREE.TorusGeometry(0.16 * s, 0.065 * s, 3, 8), at(x, y + 1.25 * s, z, Math.PI / 2, 0, 0), { color: scarf });
  b.add(new THREE.ConeGeometry(0.19 * s, 0.32 * s, 7), at(x, y + 1.68 * s, z), { color: scarf });
  b.add(ball(0.06 * s, 5, 4), at(x, y + 1.86 * s, z), { color: SNOW });
}

function lamps(b: Builder, out: VillageOutput, warm: WarmFn): void {
  const spots: Array<[number, number]> = [];
  let side = 1;
  let travelled = 8;
  for (let s = 0; s + 1 < LANE.length; s++) {
    const [ax, az] = LANE[s];
    const [bx, bz] = LANE[s + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / len;
    const nz = (bx - ax) / len;
    for (let t = travelled; t < len; t += 12.5) {
      spots.push([ax + ((bx - ax) * t) / len + nx * 2.1 * side, az + ((bz - az) * t) / len + nz * 2.1 * side]);
      side = -side;
      travelled = t + 12.5 - len;
    }
  }
  for (const [dx, dz] of [[-9.6, -3], [9.4, -2], [-8.6, 9], [9.4, 9], [-2, -9.5]]) spots.push([SQUARE.x + dx, SQUARE.z + dz]);
  for (const [az, r] of [[-12, 46], [14, 50], [-19, 66], [18, 66], [-2, 99], [8, 103], [20, 92], [-27, 92], [12, 118], [-10, 112], [32, 62], [-36, 62], [-2, 118]]) {
    spots.push(polar(az, r));
  }
  for (const [x, z] of spots) {
    const y = heightAt(x, z);
    const iron: Paint = { color: 0x14181a };
    b.add(cyl(0.065, 0.11, 3.2, 5, true), at(x, y + 1.6, z), iron);
    b.add(cyl(0.16, 0.22, 0.3, 5, true), at(x, y + 0.14, z), iron);
    b.add(box(0.5, 0.06, 0.06), at(x, y + 2.9, z), iron);
    b.add(box(0.32, 0.4, 0.32), at(x, y + 3.42, z), { color: 0x000000, emit: [3.3, 1.55, 0.36] });
    for (const sx of [-0.17, 0.17]) b.add(box(0.04, 0.44, 0.04), at(x + sx, y + 3.42, z + 0.17), iron);
    b.add(new THREE.ConeGeometry(0.34, 0.26, 4), at(x, y + 3.75, z, 0, Math.PI / 4, 0), iron);
    b.add(new THREE.ConeGeometry(0.28, 0.17, 6), at(x, y + 3.85, z), { color: SNOW, kind: KIND.snow });
    out.glows.push({ x, y: y + 3.42, z, color: [0.52, 0.25, 0.07], size: 1.3, core: 0, twinkle: 0.06 });
    out.glows.push({ x, y: y + 3.3, z, color: [0.038, 0.017, 0.005], size: 4.0, core: 0 });
    warm(x, y + 3.3, z, [1.0, 0.46, 0.12], 1.75, 2.3, 11);
    out.taken.push({ x, z, r: 1.2 });
  }
}

function fences(b: Builder, out: VillageOutput, rand: () => number): void {
  const wood: Paint = { color: 0x4a2f1d };
  const runs: Array<Array<[number, number]>> = [
    [[7.4, -8], [8.2, -20], [6.4, -32], [4.6, -41]],
    [[-0.6, -13], [0.2, -24], [-1.6, -36]],
    [[-1.6, -36], [-9, -38], [-17, -35], [-22, -28]],
    [[9, -44], [16, -49], [24, -48]],
  ];
  for (const run of runs) {
    let prev: [number, number, number] | null = null;
    for (let s = 0; s + 1 < run.length; s++) {
      const [ax, az] = run[s];
      const [bx, bz] = run[s + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const steps = Math.round(len / 1.5);
      for (let k = 0; k <= steps; k++) {
        if (k === steps && s + 2 < run.length) continue;
        const x = ax + ((bx - ax) * k) / steps;
        const z = az + ((bz - az) * k) / steps;
        const y = heightAt(x, z);
        const h = 0.85 + rand() * 0.1;
        b.add(box(0.13, h, 0.13), at(x, y + h / 2 - 0.08, z), wood);
        b.add(box(0.2, 0.13, 0.2), at(x, y + h - 0.04, z), { color: SNOW, kind: KIND.snow });
        if (prev) {
          const [px, py, pz] = prev;
          const dx = x - px;
          const dz = z - pz;
          const l = Math.hypot(dx, dz);
          const yaw = Math.atan2(-dz, dx);
          const roll = Math.atan2(y - py, l);
          for (const level of [0.32, 0.62]) {
            const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, yaw, roll, "YZX"));
            m.setPosition((x + px) / 2, (y + py) / 2 + level, (z + pz) / 2);
            b.add(box(l, 0.09, 0.06), m, wood);
          }
          const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, yaw, roll, "YZX"));
          m.setPosition((x + px) / 2, (y + py) / 2 + 0.69, (z + pz) / 2);
          b.add(box(l, 0.05, 0.08), m, { color: SNOW, kind: KIND.snow });
        }
        prev = [x, y, z];
      }
    }
    out.casters.push(
      ...run.slice(0, -1).map((p, i): Caster => {
        const q = run[i + 1];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        return { kind: "box", x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, w: l, d: 0.15, rot: Math.atan2(-(q[1] - p[1]), q[0] - p[0]), h: 0.8 };
      }),
    );
  }
}

function snowman(b: Builder, out: VillageOutput, x: number, z: number, s: number): void {
  const y = heightAt(x, z);
  const face = Math.atan2(-x, -z);
  const base = at(x, y, z, 0, face, 0, s);
  const put = (geo: THREE.BufferGeometry, local: THREE.Matrix4, paint: Paint) =>
    b.add(geo, base.clone().multiply(local), paint);
  const snow: Paint = { color: SNOW, kind: KIND.snow };
  put(ball(0.62, 14, 10), at(0, 0.5, 0), snow);
  put(ball(0.43, 14, 10), at(0, 1.32, 0), snow);
  put(ball(0.29, 12, 9), at(0, 1.93, 0), snow);
  for (const sx of [-0.1, 0.1]) put(ball(0.038, 5, 4), at(sx, 2.0, 0.27), { color: 0x0a0908 });
  put(new THREE.ConeGeometry(0.052, 0.32, 6), at(0, 1.93, 0.42, Math.PI / 2, 0, 0), { color: 0xd9661a, emit: [0.04, 0.012, 0] });
  for (let k = 0; k < 3; k++) put(ball(0.042, 5, 4), at(0, 1.52 - k * 0.18, 0.41 + (k === 1 ? 0.03 : 0)), { color: 0x0a0908 });
  put(new THREE.TorusGeometry(0.25, 0.08, 6, 14), at(0, 1.68, 0, Math.PI / 2, 0, 0), { color: 0xa4201a });
  put(box(0.13, 0.5, 0.07), at(0.17, 1.45, 0.37, -0.2, 0, 0.12), { color: 0xa4201a });
  put(cyl(0.3, 0.3, 0.04, 12), at(0, 2.16, 0), { color: 0x0d0c10 });
  put(cyl(0.19, 0.19, 0.3, 12), at(0, 2.32, 0), { color: 0x0d0c10 });
  put(cyl(0.195, 0.195, 0.07, 12), at(0, 2.21, 0), { color: 0x8c1f1a });
  for (const sx of [-1, 1]) {
    put(cyl(0.022, 0.03, 0.75, 4), at(sx * 0.68, 1.55, 0, 0, 0, -sx * 1.05), { color: 0x2a1a10 });
    put(cyl(0.015, 0.018, 0.24, 4), at(sx * 0.95, 1.82, 0, 0, 0, -sx * 0.25), { color: 0x2a1a10 });
  }
  out.casters.push({ kind: "cone", x, z, r: 0.6 * s, h: 2.2 * s });
  out.taken.push({ x, z, r: 2 });
}

function sled(b: Builder, out: VillageOutput, x: number, z: number, turn: number): void {
  const y = heightAt(x, z);
  const base = at(x, y, z, 0, turn, 0);
  const put = (geo: THREE.BufferGeometry, local: THREE.Matrix4, paint: Paint) =>
    b.add(geo, base.clone().multiply(local), paint);
  for (const side of [-0.28, 0.28]) {
    put(box(1.25, 0.05, 0.05), at(0, 0.05, side), { color: 0x8a6a30 });
    put(new THREE.TorusGeometry(0.16, 0.026, 4, 8, Math.PI), at(0.62, 0.2, side, 0, 0, -Math.PI / 2), { color: 0x8a6a30 });
    for (const px of [-0.4, 0.35]) put(box(0.05, 0.22, 0.05), at(px, 0.17, side), { color: 0x6a1b14 });
  }
  put(box(1.15, 0.07, 0.66), at(-0.03, 0.31, 0), { color: 0x8c231b });
  out.casters.push({ kind: "box", x, z, w: 1.4, d: 0.7, rot: turn, h: 0.4 });
}
