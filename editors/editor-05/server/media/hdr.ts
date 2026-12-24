import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dirs } from '../config.ts';

/**
 * Phones film in HDR. The project works in normal range, so bright light is
 * rolled off and the wide colours are brought in, with a table for ffmpeg.
 */
const SIZE = 49;
const WHITE = 203;

const hlg = (e: number): number => {
  const a = 0.17883277;
  const b = 1 - 4 * a;
  const c = 0.5 - a * Math.log(4 * a);
  return e <= 0.5 ? (e * e) / 3 : (Math.exp((e - c) / a) + b) / 12;
};
const pq = (e: number): number => {
  const m1 = 2610 / 16384; const m2 = (2523 / 4096) * 128; const c1 = 3424 / 4096; const c2 = (2413 / 4096) * 32; const c3 = (2392 / 4096) * 32;
  const p = e ** (1 / m2);
  return 10000 * (Math.max(p - c1, 0) / (c2 - c3 * p)) ** (1 / m1);
};

/** Straight up to 70 % of white, then a soft shoulder that ends at the peak. */
function shoulder(x: number, peak: number): number {
  const knee = 0.7;
  if (x <= knee) return x;
  const t = (x - knee) / (peak - knee);
  const k = (peak - knee) / (1 - knee);
  return knee + (1 - knee) * ((k * t) / (1 + (k - 1) * t));
}

export function toneMap(kind: 'hlg' | 'pq', r: number, g: number, b: number): [number, number, number] {
  let rgb: number[];
  if (kind === 'hlg') {
    const l = [hlg(r), hlg(g), hlg(b)];
    const y = 0.2627 * l[0] + 0.678 * l[1] + 0.0593 * l[2];
    rgb = l.map((v) => (v * y ** 0.2 * 1000) / WHITE);
  } else {
    rgb = [pq(r), pq(g), pq(b)].map((v) => v / WHITE);
  }
  const wide = [
    1.660491 * rgb[0] - 0.587641 * rgb[1] - 0.07285 * rgb[2],
    -0.12455 * rgb[0] + 1.1329 * rgb[1] - 0.008349 * rgb[2],
    -0.018151 * rgb[0] - 0.100579 * rgb[1] + 1.11873 * rgb[2],
  ];
  const top = Math.max(1e-6, ...wide);
  const scale = shoulder(top, 1000 / WHITE) / top;
  // Very bright colours lose a little saturation instead of turning flat.
  const y = 0.2126 * wide[0] + 0.7152 * wide[1] + 0.0722 * wide[2];
  const wash = Math.min(0.55, Math.max(0, (top - 1) * 0.18));
  return wide.map((v) => {
    const c = Math.max(0, (v + (y - v) * wash) * scale);
    return Math.min(1, c) ** (1 / 2.2);
  }) as [number, number, number];
}

export function hdrTable(kind: 'hlg' | 'pq'): string {
  const file = path.join(dirs.cache, `${kind}-v1.cube`);
  if (existsSync(file)) return file;
  mkdirSync(dirs.cache, { recursive: true });
  const lines = [`LUT_3D_SIZE ${SIZE}`];
  const top = SIZE - 1;
  for (let b = 0; b < SIZE; b++) for (let g = 0; g < SIZE; g++) for (let r = 0; r < SIZE; r++) {
    lines.push(toneMap(kind, r / top, g / top, b / top).map((v) => v.toFixed(6)).join(' '));
  }
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${lines.join('\n')}\n`);
  renameSync(temp, file);
  return file;
}
