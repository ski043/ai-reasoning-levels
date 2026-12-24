import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { ffmpeg, run, SAFE } from '../ffmpeg.ts';

/** Stills are decoded once: upright, in sRGB and not larger than useful. */

const LARGEST = 6144;
const VIEW = 2560;

export interface PreparedImage {
  /** Size of the original as people see it. */
  width: number;
  height: number;
}

/** Colour profile that a PNG carries, if any. */
function profileOf(png: Buffer): Buffer | null {
  let at = 8;
  while (at + 8 < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    if (type === 'iCCP') {
      const data = png.subarray(at + 8, at + 8 + length);
      try { return inflateSync(data.subarray(data.indexOf(0) + 2)); } catch { return null; }
    }
    if (type === 'IDAT') return null;
    at += 12 + length;
  }
  return null;
}

const SRGB_D50 = [[3.1338561, -1.6168667, -0.4906146], [-0.9787684, 1.9161415, 0.033454], [0.0719453, -0.2289914, 1.4052427]];

/** Table that brings a simple RGB profile (Display P3, Adobe RGB …) to sRGB. */
export function profileTable(icc: Buffer): string | null {
  if (icc.length < 132 || icc.toString('latin1', 16, 20) !== 'RGB ') return null;
  const tags = new Map<string, Buffer>();
  for (let i = 0; i < icc.readUInt32BE(128); i++) {
    const o = 132 + i * 12;
    if (o + 12 > icc.length) return null;
    tags.set(icc.toString('latin1', o, o + 4), icc.subarray(icc.readUInt32BE(o + 4), icc.readUInt32BE(o + 4) + icc.readUInt32BE(o + 8)));
  }
  const fixed = (b: Buffer, o: number) => b.readInt32BE(o) / 65536;
  const xyz = ['rXYZ', 'gXYZ', 'bXYZ'].map((t) => tags.get(t)).map((b) => (b && b.length >= 20 ? [fixed(b, 8), fixed(b, 12), fixed(b, 16)] : null));
  const curve = tags.get('rTRC');
  if (xyz.some((v) => !v) || !curve) return null;
  const kind = curve.toString('latin1', 0, 4);
  let decode: (x: number) => number;
  if (kind === 'curv') {
    const n = curve.readUInt32BE(8);
    if (n === 0) decode = (x) => x;
    else if (n === 1) { const g = curve.readUInt16BE(12) / 256; decode = (x) => x ** g; }
    else decode = (x) => { const p = x * (n - 1); const i = Math.min(n - 2, Math.floor(p)); const a = curve.readUInt16BE(12 + i * 2); const b = curve.readUInt16BE(14 + i * 2); return (a + (b - a) * (p - i)) / 65535; };
  } else if (kind === 'para') {
    const type = curve.readUInt16BE(8);
    const p = Array.from({ length: [1, 3, 4, 5, 7][type] ?? 1 }, (_, i) => fixed(curve, 12 + i * 4));
    const [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = p;
    if (type === 0) decode = (x) => x ** g;
    else if (type <= 2) decode = (x) => (x >= -b / a ? (a * x + b) ** g : 0) + (type === 2 ? c : 0);
    else decode = (x) => (x >= d ? (a * x + b) ** g + e : c * x + f);
  } else return null;
  const encode = (v: number) => { const c = Math.min(1, Math.max(0, v)); return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055; };
  const convert = (r: number, g: number, b: number) => {
    const linear = [decode(r), decode(g), decode(b)];
    const pcs = [0, 1, 2].map((k) => xyz[0]![k] * linear[0] + xyz[1]![k] * linear[1] + xyz[2]![k] * linear[2]);
    return SRGB_D50.map((row) => encode(row[0] * pcs[0] + row[1] * pcs[1] + row[2] * pcs[2]));
  };
  // Most files are sRGB already and stay untouched.
  const probes = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0.5], [0.8, 0.4, 0.2]];
  if (probes.every((p) => convert(p[0], p[1], p[2]).every((v, k) => Math.abs(v - p[k]) < 0.02))) return null;
  const size = 33;
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    lines.push(convert(r / (size - 1), g / (size - 1), b / (size - 1)).map((v) => v.toFixed(6)).join(' '));
  }
  return `${lines.join('\n')}\n`;
}

export const imageFile = (dir: string, alpha: boolean): string => path.join(dir, alpha ? 'image.png' : 'image.jpg');
export const viewFile = (dir: string, alpha: boolean): string => path.join(dir, alpha ? 'view.png' : 'view.jpg');

export async function prepareImage(file: string, dir: string, alpha: boolean, tiled: boolean): Promise<PreparedImage> {
  const raw = path.join(dir, 'raw.tmp.png');
  const table = path.join(dir, 'profile.tmp.cube');
  const format = alpha ? 'rgba' : 'rgb24';
  try {
    // Photos made of tiles cannot be filtered in the same step.
    const convert = tiled ? ['-pix_fmt', format] : ['-vf', `scale=out_range=pc:flags=bicubic+accurate_rnd+full_chroma_int,format=${format}`];
    await ffmpeg([...SAFE, '-i', file, '-frames:v', '1', ...convert, '-c:v', 'png', '-compression_level', '1', '-pred', 'sub', '-update', '1', '-y', raw], { timeout: 120000 });
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', raw], { timeout: 30000 });
    const [width, height] = stdout.toString().trim().split(',').map(Number);
    if (!width || !height) throw new Error('The picture is empty');
    const filters: string[] = [];
    const icc = profileOf(readFileSync(raw));
    const cube = icc ? profileTable(icc) : null;
    if (cube) {
      writeFileSync(table, cube);
      filters.push(`lut3d=file='${table.replaceAll("'", "'\\''").replaceAll(':', '\\:')}':interp=tetrahedral`);
    }
    const fit = (limit: number) => { const k = Math.min(1, limit / Math.max(width, height)); return `scale=${Math.max(1, Math.round(width * k))}:${Math.max(1, Math.round(height * k))}:flags=lanczos+accurate_rnd+full_chroma_int`; };
    // The step through 10 bits keeps the colours exact.
    const colours = alpha ? ['format=rgba'] : ['scale=out_color_matrix=bt601:out_range=pc:flags=accurate_rnd+full_chroma_int', 'format=yuv444p10le', 'format=yuvj444p'];
    const write = (limit: number, target: string) => [
      '-vf', [...filters, fit(limit), ...colours].join(','), '-frames:v', '1', '-update', '1', '-map_metadata', '-1', '-bitexact',
      ...(alpha ? ['-c:v', 'png', '-compression_level', '4'] : ['-c:v', 'mjpeg', '-q:v', '2']), '-f', 'image2', '-y', `${target}.tmp`,
    ];
    const targets = [imageFile(dir, alpha), viewFile(dir, alpha)];
    await ffmpeg(['-i', raw, ...write(LARGEST, targets[0]), ...write(VIEW, targets[1])], { timeout: 120000 });
    for (const target of targets) renameSync(`${target}.tmp`, target);
    return { width, height };
  } finally {
    rmSync(raw, { force: true });
    rmSync(table, { force: true });
  }
}
