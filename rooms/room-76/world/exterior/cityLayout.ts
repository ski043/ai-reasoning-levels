// Decides, once and deterministically, where every building, roof ornament and
// street lamp of the city stands.
import * as THREE from 'three';
import {
  BOULEVARD, CATHEDRAL, CITY_YAW, CLOCK, COUNTDOWN, distToBoulevard, FERRIS, GRID, GROUND_Y,
  gridToWorld, riverHalf, riverZ, SUNBURST, worldToGrid,
} from './constants';
import { mulberry32 } from './util';

export interface Tier {
  x: number; z: number; y0: number; w: number; h: number; d: number; rot: number;
  seed: number; style: number; lit: number; accent: [number, number, number, number];
}
export interface RoofItem {
  kind: 'pyramid' | 'spire' | 'tank' | 'dome';
  x: number; y: number; z: number; w: number; h: number; d: number; rot: number;
  mat: number; accent: [number, number, number, number];
}
export interface LightDot { x: number; y: number; z: number; r: number; g: number; b: number; size: number; twinkle: number }

export interface CityPlan {
  tiers: Tier[];
  roofs: RoofItem[];
  lights: LightDot[];
  beacons: [number, number, number][];
}

const ACCENTS: [number, number, number][] = [
  [1.0, 0.62, 0.20], [1.0, 0.62, 0.20], [1.0, 0.62, 0.20], [1.0, 0.86, 0.62], [1.0, 0.86, 0.62],
  [0.16, 0.85, 0.66], [0.55, 0.30, 1.0], [1.0, 0.16, 0.12], [0.20, 0.55, 1.0],
];

/** Parks are picked by integer arithmetic so the ground shader agrees exactly. */
export function isPark(i: number, k: number): boolean {
  return (((i * 7 + k * 13) % 19) + 19) % 19 === 3;
}

interface Hero { az: number; d: number; h: number; w: number; dp: number; style: number; accent: number; roof: 'pyramid' | 'spire' | 'dome' | 'none' }
const HEROES: Hero[] = [
  { az: 6.5, d: 650, h: 214, w: 34, dp: 34, style: 1, accent: 5, roof: 'pyramid' },
  { az: 34, d: 252, h: 160, w: 24, dp: 22, style: 1, accent: 0, roof: 'spire' },
  { az: 47, d: 430, h: 192, w: 30, dp: 26, style: 2, accent: 8, roof: 'none' },
  { az: -41, d: 305, h: 171, w: 26, dp: 26, style: 1, accent: 0, roof: 'pyramid' },
  { az: -53, d: 515, h: 204, w: 32, dp: 30, style: 1, accent: 3, roof: 'spire' },
  { az: -12, d: 790, h: 190, w: 30, dp: 30, style: 2, accent: 6, roof: 'spire' },
  { az: 13, d: 930, h: 204, w: 36, dp: 32, style: 1, accent: 0, roof: 'spire' },
  { az: -31, d: 720, h: 176, w: 28, dp: 28, style: 1, accent: 7, roof: 'pyramid' },
  { az: 62, d: 610, h: 186, w: 30, dp: 30, style: 1, accent: 1, roof: 'dome' },
  { az: 74, d: 205, h: 172, w: 26, dp: 24, style: 1, accent: 2, roof: 'pyramid' },
  { az: 101, d: 318, h: 193, w: 32, dp: 28, style: 2, accent: -1, roof: 'spire' },
  { az: 128, d: 245, h: 158, w: 28, dp: 24, style: 0, accent: 0, roof: 'spire' },
  { az: -78, d: 225, h: 168, w: 24, dp: 28, style: 1, accent: 4, roof: 'pyramid' },
  { az: -104, d: 345, h: 188, w: 30, dp: 30, style: 2, accent: -1, roof: 'none' },
  { az: 171, d: 262, h: 182, w: 28, dp: 28, style: 1, accent: 0, roof: 'spire' },
  { az: -148, d: 420, h: 205, w: 34, dp: 30, style: 1, accent: 5, roof: 'pyramid' },
  { az: 146, d: 505, h: 176, w: 30, dp: 28, style: 0, accent: -1, roof: 'dome' },
  { az: 40, d: 860, h: 172, w: 30, dp: 30, style: 2, accent: -1, roof: 'spire' },
  { az: -66, d: 880, h: 180, w: 32, dp: 32, style: 1, accent: 0, roof: 'spire' },
];

function smoothNoise(x: number, z: number): number {
  const h = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const xi = Math.floor(x), zi = Math.floor(z);
  let fx = x - xi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = h(xi, zi) + (h(xi + 1, zi) - h(xi, zi)) * fx;
  const b = h(xi, zi + 1) + (h(xi + 1, zi + 1) - h(xi, zi + 1)) * fx;
  return a + (b - a) * fz;
}

export function planCity(): CityPlan {
  const rnd = mulberry32(31121);
  const tiers: Tier[] = [];
  const roofs: RoofItem[] = [];
  const lights: LightDot[] = [];
  const beacons: [number, number, number][] = [];
  const none: [number, number, number, number] = [0, 0, 0, 0];

  const heroes = HEROES.map((h) => {
    const a = (h.az * Math.PI) / 180;
    return { ...h, x: Math.sin(a) * h.d, z: -Math.cos(a) * h.d };
  });

  const blocked = (x: number, z: number, r: number): boolean => {
    if (Math.abs(z - riverZ(x)) < riverHalf(x) + 13 + r) return true;
    if (distToBoulevard(x, z) < BOULEVARD.half + 3 + r) return true;
    if (Math.hypot(x - CLOCK.x, z - CLOCK.z) < CLOCK.plaza + r) return true;
    if (Math.hypot(x - FERRIS.x, z - FERRIS.z) < 58 + r) return true;
    if (Math.abs(x - COUNTDOWN.x) < COUNTDOWN.w / 2 + 6 + r && Math.abs(z - COUNTDOWN.z) < COUNTDOWN.d / 2 + 6 + r) return true;
    if (Math.hypot(x - CATHEDRAL.x, z - CATHEDRAL.z) < 56 + r) return true;
    if (Math.hypot(x - SUNBURST.x, z - SUNBURST.z) < 24 + r) return true;
    for (const h of heroes) if (Math.abs(x - h.x) < h.w * 0.7 + r && Math.abs(z - h.z) < h.dp * 0.7 + r) return true;
    return false;
  };

  /** Keeps the composition from the suite: clock, ferris wheel, moon and the drop to the street. */
  const limitHeight = (x: number, z: number, h: number): number => {
    const d = Math.hypot(x, z);
    const az = (Math.atan2(x, -z) * 180) / Math.PI;
    let max = 215;
    if (d < 95) max = 62;
    if (Math.abs(az) < 58 && d < 230) max = Math.min(max, 26 + d * 0.3);
    if (az > -37 && az < -10 && d < 250) max = Math.min(max, 26 + d * 0.16);
    if (az > 5 && az < 19 && d < 320) max = Math.min(max, 40);
    if (az > -10 && az < 0 && d < 560) max = Math.min(max, 118);
    if (az > 15 && az < 23 && d < 330) max = Math.min(max, 70);
    return Math.min(h, max * (0.82 + rnd() * 0.18));
  };

  const addBuilding = (x: number, z: number, w: number, d: number, h: number, rot: number, far: boolean, forced?: Hero) => {
    const seed = rnd() * 97 + 1;
    let style: number;
    const sr = rnd();
    if (h > 90) style = sr < 0.55 ? 1 : sr < 0.85 ? 2 : 0;
    else style = sr < 0.46 ? 0 : sr < 0.66 ? 1 : sr < 0.82 ? 2 : 3;
    if (forced) style = forced.style;
    const lit = forced ? 0.34 + rnd() * 0.2 : style === 2 ? 0.08 + rnd() * rnd() * 0.6 : 0.12 + rnd() * 0.34;
    let accent: [number, number, number, number] = none;
    if (forced) {
      if (forced.accent >= 0) accent = [...ACCENTS[forced.accent], 1.25];
    } else if ((h > 100 && rnd() < 0.55) || (h > 55 && rnd() < 0.13) || rnd() < 0.018) {
      const c = ACCENTS[Math.floor(rnd() * ACCENTS.length)];
      accent = [...c, 0.55 + rnd() * 0.6];
    }

    // Art Deco setbacks
    let count = 1;
    if (forced) count = 4;
    else if (!far && h > 105) count = 3 + (rnd() < 0.4 ? 1 : 0);
    else if (!far && h > 55 && rnd() < 0.68) count = 2 + (rnd() < 0.35 ? 1 : 0);
    else if (h > 28 && rnd() < 0.2) count = 2;
    const fractions = count === 1 ? [1] : count === 2 ? [0.72, 0.28] : count === 3 ? [0.58, 0.27, 0.15] : [0.52, 0.24, 0.15, 0.09];
    let y = 0, tw = w, td = d;
    for (let i = 0; i < count; i++) {
      const th = h * fractions[i];
      tiers.push({
        x, z, y0: y, w: tw, h: th, d: td, rot, seed: seed + i * 0.37, style, lit,
        accent: i === 0 && count > 1 ? [accent[0], accent[1], accent[2], accent[3] * 0.25] : accent,
      });
      y += th;
      if (i < count - 1) {
        const k = 0.7 + rnd() * 0.16;
        tw *= k;
        td *= 0.7 + rnd() * 0.18;
      }
    }
    const top = GROUND_Y + y;
    const c = Math.cos(rot), s = Math.sin(rot);
    const local = (lx: number, lz: number): [number, number] => [x + c * lx + s * lz, z - s * lx + c * lz];

    let roof = forced ? forced.roof : 'none';
    if (!forced) {
      const r = rnd();
      if (h > 70) roof = r < 0.28 ? 'pyramid' : r < 0.42 ? 'spire' : r < 0.48 ? 'dome' : 'none';
      else if (!far) roof = r < 0.11 ? 'pyramid' : r < 0.13 ? 'dome' : 'none';
    }
    if (roof === 'pyramid') {
      const ph = Math.min(tw, td) * (0.45 + rnd() * 0.75);
      const mat = accent[3] > 0 && accent[1] > 0.5 && accent[0] > 0.8 ? 1 : rnd() < 0.6 ? 0 : 2;
      roofs.push({ kind: 'pyramid', x, y: top, z, w: tw * 0.96, h: ph, d: td * 0.96, rot, mat, accent: accent[3] > 0 ? accent : none });
      if (forced || rnd() < 0.4) {
        const sh = 6 + rnd() * 12;
        roofs.push({ kind: 'spire', x, y: top + ph * 0.8, z, w: 1.6, h: sh, d: 1.6, rot, mat: 3, accent });
        beacons.push([x, top + ph * 0.8 + sh, z]);
      }
    } else if (roof === 'spire') {
      const bw = Math.min(tw, td) * 0.5;
      roofs.push({ kind: 'pyramid', x, y: top, z, w: bw, h: bw * 0.9, d: bw, rot, mat: 2, accent });
      const sh = forced ? 26 + rnd() * 12 : 12 + rnd() * 20;
      roofs.push({ kind: 'spire', x, y: top + bw * 0.6, z, w: 2.0, h: sh, d: 2.0, rot, mat: 3, accent });
      beacons.push([x, top + bw * 0.6 + sh, z]);
    } else if (roof === 'dome') {
      const dw = Math.min(tw, td) * 0.8;
      roofs.push({ kind: 'dome', x, y: top, z, w: dw, h: dw * 0.55, d: dw, rot, mat: rnd() < 0.7 ? 0 : 1, accent });
    } else if (!far) {
      if (rnd() < 0.42) {
        const [px, pz] = local((rnd() - 0.5) * tw * 0.4, (rnd() - 0.5) * td * 0.4);
        const ph = 2.5 + rnd() * 4;
        tiers.push({ x: px, z: pz, y0: y, w: tw * (0.2 + rnd() * 0.25), h: ph, d: td * (0.2 + rnd() * 0.25), rot, seed: seed + 9, style: 0, lit: 0.12, accent: none });
      }
      if (h < 75 && rnd() < 0.3) {
        const [px, pz] = local((rnd() - 0.5) * tw * 0.6, (rnd() - 0.5) * td * 0.6);
        roofs.push({ kind: 'tank', x: px, y: top, z: pz, w: 4.2, h: 7, d: 4.2, rot, mat: 4, accent: none });
      }
    }

    // festive strings of bulbs around some roofs, and the odd rooftop tree
    const dist = Math.hypot(x, z);
    if (!far && dist < 850 && h < 110 && rnd() < 0.13) {
      const multi = rnd() < 0.35;
      const colors: [number, number, number][] = multi
        ? [[1, 0.15, 0.1], [0.15, 1, 0.35], [0.25, 0.5, 1], [1, 0.75, 0.2]]
        : [[1, 0.72, 0.32]];
      const step = 2.4;
      let n = 0;
      const edge = (ax: number, az: number, bx: number, bz: number) => {
        const len = Math.hypot(bx - ax, bz - az);
        for (let t = 0; t < len; t += step) {
          const [px, pz] = local(ax + ((bx - ax) * t) / len, az + ((bz - az) * t) / len);
          const col = colors[n++ % colors.length];
          lights.push({ x: px, y: top + 0.6, z: pz, r: col[0] * 1.6, g: col[1] * 1.6, b: col[2] * 1.6, size: 0.55, twinkle: 0.35 });
        }
      };
      const hw = tw / 2, hd = td / 2;
      edge(-hw, -hd, hw, -hd);
      edge(hw, -hd, hw, hd);
      edge(hw, hd, -hw, hd);
      edge(-hw, hd, -hw, -hd);
    } else if (!far && dist < 600 && rnd() < 0.045) {
      for (let i = 0; i < 46; i++) {
        const t = i / 46;
        const a = i * 2.4;
        const rr = (1 - t) * 2.6;
        const col = i % 9 === 0 ? [2.2, 0.3, 0.2] : i % 5 === 0 ? [2.0, 1.5, 0.5] : [0.25, 1.1, 0.4];
        lights.push({ x: x + Math.cos(a) * rr, y: top + 0.8 + t * 7, z: z + Math.sin(a) * rr, r: col[0], g: col[1], b: col[2], size: 0.55, twinkle: 0.5 });
      }
      lights.push({ x, y: top + 8.2, z, r: 5, g: 3.6, b: 1.2, size: 1.4, twinkle: 0.2 });
    }
  };

  // hero towers first
  for (const h of heroes) addBuilding(h.x, h.z, h.w, h.dp, h.h, CITY_YAW, false, h);

  const RANGE = 1750;
  const NI = Math.ceil(RANGE / GRID.px) + 1;
  const NK = Math.ceil(RANGE / GRID.pz) + 1;
  const hw = (i: number) => (((i % 4) + 4) % 4 === 0 ? GRID.avenue : GRID.street);
  for (let i = -NI; i <= NI; i++) {
    for (let k = -NK; k <= NK; k++) {
      const x0 = GRID.ox + i * GRID.px + hw(i) + 1.5;
      const x1 = GRID.ox + (i + 1) * GRID.px - hw(i + 1) - 1.5;
      const z0 = GRID.oz + k * GRID.pz + hw(k) + 1.5;
      const z1 = GRID.oz + (k + 1) * GRID.pz - hw(k + 1) - 1.5;
      const [bx, bz] = gridToWorld((x0 + x1) / 2, (z0 + z1) / 2);
      const dist = Math.hypot(bx, bz);
      if (dist > RANGE) continue;
      if (x0 < 0 && x1 > 0 && z0 < 0 && z1 > 0) continue; // the hotel's own block, wings and all
      if (isPark(i, k)) continue;
      const far = dist > 880;
      // out in the distance, thin the city where it sits behind the hotel
      if (far && bz > 500 && rnd() < 0.4) continue;
      const nx = far ? (rnd() < 0.5 ? 1 : 2) : 2 + (rnd() < 0.4 ? 1 : 0) - (rnd() < 0.15 ? 1 : 0);
      const nz = far ? 1 : rnd() < 0.62 ? 2 : 1;
      const lw = (x1 - x0) / nx;
      const ld = (z1 - z0) / nz;
      for (let a = 0; a < nx; a++) {
        for (let b = 0; b < nz; b++) {
          if (rnd() < 0.05) continue;
          const w = lw - (1.0 + rnd() * 2.5);
          const d = ld - (1.0 + rnd() * 2.5);
          if (w < 6 || d < 6) continue;
          const [x, z] = gridToWorld(x0 + lw * (a + 0.5), z0 + ld * (b + 0.5));
          if (blocked(x, z, Math.max(w, d) * 0.5)) continue;
          const cluster = smoothNoise(x / 270 + 3.1, z / 270 + 8.7);
          let h = 12 + 36 * Math.pow(rnd(), 1.7);
          if (cluster > 0.52) h += (cluster - 0.52) * 170 * (0.35 + rnd() * 0.65);
          if (!far && rnd() < 0.045 && dist > 200) h = 92 + rnd() * 68;
          if (far) h = 10 + 38 * rnd() * rnd() + (rnd() < 0.025 ? 70 + rnd() * 50 : 0) + Math.max(0, cluster - 0.6) * 90;
          h = limitHeight(x, z, h);
          addBuilding(x, z, w, d, h, CITY_YAW, far);
        }
      }
    }
  }

  addStreetLights(lights, rnd);

  // nearest first: the depth buffer then rejects most of what lies behind
  tiers.sort((a, b) => a.x * a.x + a.z * a.z - (b.x * b.x + b.z * b.z));
  return { tiers, roofs, lights, beacons };
}

function addStreetLights(lights: LightDot[], rnd: () => number) {
  const y = GROUND_Y + 7;
  const push = (x: number, z: number, c: [number, number, number], k: number, size = 1.5, yy = y, twinkle = 0.12) =>
    lights.push({ x, y: yy, z, r: c[0] * k, g: c[1] * k, b: c[2] * k, size, twinkle });
  const sodium: [number, number, number] = [1.0, 0.52, 0.16];
  const gold: [number, number, number] = [1.0, 0.76, 0.38];
  const white: [number, number, number] = [0.82, 0.88, 1.0];
  const hw = (i: number) => (((i % 4) + 4) % 4 === 0 ? GRID.avenue : GRID.street);
  const R = 1250;
  for (let axis = 0; axis < 2; axis++) {
    const o = axis === 0 ? GRID.ox : GRID.oz;
    const p = axis === 0 ? GRID.px : GRID.pz;
    for (let i = -Math.ceil(R / p); i <= Math.ceil(R / p); i++) {
      const c = o + i * p;
      const major = hw(i) === GRID.avenue;
      const step = major ? 17 : 27;
      let n = 0;
      for (let s = -R; s <= R; s += step) {
        const sides = major ? [-1, 1] : [n % 2 ? -1 : 1];
        n++;
        for (const side of sides) {
          const off = c + side * (hw(i) - 1.4);
          const [x, z] = axis === 0 ? gridToWorld(off, s) : gridToWorld(s, off);
          const d = Math.hypot(x, z);
          if (d > R) continue;
          if (Math.abs(z - riverZ(x)) < riverHalf(x) + 4) continue;
          if (Math.hypot(x - CLOCK.x, z - CLOCK.z) < CLOCK.plaza) continue;
          if (distToBoulevard(x, z) < BOULEVARD.half + 2) continue;
          if (d > 800 && rnd() < 0.35) continue;
          push(x, z, major ? gold : sodium, major ? 2.6 : 1.9, 1.5);
        }
      }
    }
  }
  // the boulevard: twin lamp rows and a median of trees wound with gold lights
  const { ax, az, bx, bz, half } = BOULEVARD;
  const len = Math.hypot(bx - ax, bz - az);
  const dx = (bx - ax) / len, dz = (bz - az) / len;
  for (let t = 0; t < len; t += 13) {
    const x = ax + dx * t, z = az + dz * t;
    if (Math.hypot(x - CLOCK.x, z - CLOCK.z) < CLOCK.plaza) continue;
    const bridge = Math.abs(z - riverZ(x)) < riverHalf(x) + 4;
    const yy = bridge ? GROUND_Y + 14 : y;
    for (const side of [-1, 1]) push(x - dz * side * (half - 1), z + dx * side * (half - 1), [1.0, 0.82, 0.5], 3.0, 1.7, yy);
    if (!bridge) {
      for (let k = 0; k < 14; k++) {
        const a = rnd() * Math.PI * 2;
        const h = rnd();
        const r = (1 - h) * 3.0;
        push(x + Math.cos(a) * r, z + Math.sin(a) * r, gold, 1.5 + rnd(), 0.7, GROUND_Y + 2.5 + h * 7, 0.45);
      }
    }
  }
  // quays
  for (let x = -1700; x <= 1700; x += 21) {
    const zc = riverZ(x);
    const hwid = riverHalf(x);
    for (const side of [-1, 1]) {
      const z = zc + side * (hwid + 4);
      if (Math.hypot(x, z) > 1900) continue;
      push(x, z, side < 0 ? gold : [1.0, 0.64, 0.26], 2.4, 1.4, GROUND_Y + 6);
      if (rnd() < 0.3) push(x + rnd() * 9, z + side * 9, white, 1.2, 1.0);
    }
  }
  // ring of lanterns and garlands around the clock tower square
  for (let i = 0; i < 80; i++) {
    const a = (i / 80) * Math.PI * 2;
    push(CLOCK.x + Math.cos(a) * 46, CLOCK.z + Math.sin(a) * 46, gold, 2.6, 1.3, GROUND_Y + 4, 0.3);
  }
  for (let i = 0; i < 260; i++) {
    const a = (i / 260) * Math.PI * 2;
    const sag = Math.abs(Math.sin(a * 16));
    push(CLOCK.x + Math.cos(a) * 36, CLOCK.z + Math.sin(a) * 36, i % 3 === 0 ? [1, 0.2, 0.12] : gold, 1.5, 0.6, GROUND_Y + 5.5 - sag * 1.8, 0.4);
  }
  // odd distant lights: windows of houses, sparks of life
  for (let i = 0; i < 5200; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 1100 + Math.pow(rnd(), 0.8) * 1900;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(z - riverZ(x)) < riverHalf(x) + 3) continue;
    const c: [number, number, number] = rnd() < 0.74 ? sodium : rnd() < 0.6 ? gold : white;
    push(x, z, c, 1.2 + rnd() * 2.0, 2.0, GROUND_Y + 3 + rnd() * 9, 0.3);
  }
}

/**
 * A top-down map of the city's glow (rgb) and building heights (a), used for the
 * reflections in the frozen river and for light bouncing off the snow.
 */
export const GLOW_EXTENT = 1800;
export function makeGlowMap(plan: CityPlan): THREE.DataTexture {
  const N = 512;
  const rgb = new Float32Array(N * N * 3);
  const height = new Float32Array(N * N);
  const cell = (GLOW_EXTENT * 2) / N;
  const at = (v: number) => Math.floor((v + GLOW_EXTENT) / cell);
  const splat = (x: number, z: number, r: number, g: number, b: number, h: number) => {
    const i = at(x), k = at(z);
    if (i < 0 || k < 0 || i >= N || k >= N) return;
    const o = (k * N + i) * 3;
    rgb[o] += r;
    rgb[o + 1] += g;
    rgb[o + 2] += b;
    if (h > height[k * N + i]) height[k * N + i] = h;
  };
  for (const t of plan.tiers) {
    const light = t.lit * 0.55 * (0.4 + Math.min(1, t.h / 60));
    const accent = t.accent[3] * 0.35;
    const cool = t.style === 2;
    const r = (cool ? 0.55 : 1.0) * light + t.accent[0] * accent;
    const g = (cool ? 0.7 : 0.6) * light + t.accent[1] * accent;
    const b = (cool ? 1.0 : 0.28) * light + t.accent[2] * accent;
    for (let dx = -t.w / 2; dx <= t.w / 2; dx += cell)
      for (let dz = -t.d / 2; dz <= t.d / 2; dz += cell) splat(t.x + dx, t.z + dz, r, g, b, t.y0 + t.h);
  }
  for (const l of plan.lights) splat(l.x, l.z, l.r * 0.16 * l.size, l.g * 0.16 * l.size, l.b * 0.16 * l.size, l.y - GROUND_Y);
  // the clock tower and the countdown block glow strongly
  for (let h = 0; h < 40; h++) splat(CLOCK.x + (h % 5) * 5 - 10, CLOCK.z + Math.floor(h / 8) * 4 - 8, 0.8, 0.55, 0.22, 240);
  for (let x = -28; x <= 28; x += cell) splat(COUNTDOWN.x + x, COUNTDOWN.z, 0.9, 0.62, 0.3, COUNTDOWN.h);

  const data = new Uint8Array(N * N * 4);
  for (let k = 0; k < N; k++) {
    for (let i = 0; i < N; i++) {
      let r = 0, g = 0, b = 0, h = 0;
      for (let dk = -1; dk <= 1; dk++) {
        for (let di = -1; di <= 1; di++) {
          const kk = Math.min(N - 1, Math.max(0, k + dk));
          const ii = Math.min(N - 1, Math.max(0, i + di));
          const w = (di === 0 ? 2 : 1) * (dk === 0 ? 2 : 1);
          const o = (kk * N + ii) * 3;
          r += rgb[o] * w;
          g += rgb[o + 1] * w;
          b += rgb[o + 2] * w;
          h = Math.max(h, height[kk * N + ii]);
        }
      }
      const o = (k * N + i) * 4;
      data[o] = Math.min(255, (r / 16) * 170);
      data[o + 1] = Math.min(255, (g / 16) * 170);
      data[o + 2] = Math.min(255, (b / 16) * 170);
      data[o + 3] = Math.min(255, h);
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export { worldToGrid };
