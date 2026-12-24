/**
 * How pictures are read from a video file. The preview copy and the export use
 * the same conversion, so colours, rotation and pixel shape agree.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.ts';

export interface PictureInfo {
  hdr: 'hlg' | 'pq' | null;
  matrix: 'bt709' | 'bt601' | 'bt2020' | null; // null for RGB sources
  range: 'tv' | 'pc';
  alpha?: boolean;
}

/** Lookup table that maps HDR phone video to the normal colours of a computer screen. */
export function hdrLut(kind: 'hlg' | 'pq'): string {
  const file = path.join(DATA_DIR, `hdr-${kind}-v1.cube`);
  if (fs.existsSync(file)) return file;
  const N = 33;
  const lines = [`LUT_3D_SIZE ${N}`];
  const a = 0.17883277, b = 0.28466892, c = 0.55991073;
  const linear = (v: number) => {
    if (kind === 'hlg') return v <= 0.5 ? (v * v) / 3 : (Math.exp((v - c) / a) + b) / 12;
    const m1 = 2610 / 16384, m2 = (2523 / 4096) * 128, c1 = 3424 / 4096, c2 = (2413 / 4096) * 32, c3 = (2392 / 4096) * 32;
    const p = v ** (1 / m2);
    return 10000 * (Math.max(p - c1, 0) / (c2 - c3 * p)) ** (1 / m1); // nits
  };
  for (let bi = 0; bi < N; bi++) {
    for (let gi = 0; gi < N; gi++) {
      for (let ri = 0; ri < N; ri++) {
        let rgb = [ri, gi, bi].map((i) => linear(i / (N - 1)));
        if (kind === 'hlg') {
          const y = 0.2627 * rgb[0]! + 0.678 * rgb[1]! + 0.0593 * rgb[2]!;
          const gain = 1000 * Math.max(y, 1e-6) ** 0.2;
          rgb = rgb.map((v) => v * gain);
        }
        const [r, g, bl] = rgb.map((v) => v / 203) as [number, number, number];
        let out = [
          1.6605 * r - 0.5876 * g - 0.0728 * bl,
          -0.1246 * r + 1.1329 * g - 0.0083 * bl,
          -0.0182 * r - 0.1006 * g + 1.1187 * bl,
        ].map((v) => Math.max(0, v));
        const peak = Math.max(...out);
        if (peak > 0.75) {
          const mapped = 0.75 + 0.25 * (1 - Math.exp(-(peak - 0.75) / 0.6));
          out = out.map((v) => (v * mapped) / peak);
        }
        lines.push(out.map((v) => Math.min(1, v ** (1 / 2.2)).toFixed(6)).join(' '));
      }
    }
  }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, lines.join('\n') + '\n');
  fs.renameSync(tmp, file);
  return file;
}

const escapeFilterPath = (p: string) => p.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\\\\\\'").replace(/([:,[\];])/g, '\\\\\\$1');

/** Filters that turn a decoded frame into an sRGB picture of w x h. */
export function toRgb(info: PictureInfo, w: number, h: number): string {
  // Plain bilinear keeps the fast code paths: several times quicker than accurate rounding.
  const size = `${w}:${h}:flags=bilinear`;
  // See-through areas are flattened, as they are in the preview copy.
  const rgba = info.alpha ? 'format=rgb24,format=rgba' : 'format=rgba';
  if (info.hdr) {
    return `scale=${size}:in_color_matrix=bt2020:in_range=${info.range},format=rgb48le,lut3d=file=${escapeFilterPath(hdrLut(info.hdr))}:interp=trilinear,format=rgba`;
  }
  if (!info.matrix) return `scale=${size},${rgba}`;
  return `scale=${size}:in_color_matrix=${info.matrix}:in_range=${info.range},${rgba}`;
}

/**
 * Labels the frames themselves as BT.709. ffmpeg lets a source's labels win over the output
 * options, and a browser tone-maps a converted HDR picture a second time if it still says HDR.
 */
export const BT709_FRAMES = 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv';

/** Filters for the preview copy: the same picture as BT.709 video. */
export function toProxy(info: PictureInfo, w: number, h: number): string {
  return `${proxyPixels(info, w, h)},${BT709_FRAMES}`;
}

function proxyPixels(info: PictureInfo, w: number, h: number): string {
  const size = `${w}:${h}:flags=bicubic+accurate_rnd`;
  const out = 'out_color_matrix=bt709:out_range=tv';
  if (info.hdr) return `${toRgb(info, w, h).replace(/,format=rgba$/, '')},scale=${out},format=yuv420p`;
  if (!info.matrix) return `format=rgb24,scale=${size}:${out},format=yuv420p`;
  return `scale=${size}:in_color_matrix=${info.matrix}:in_range=${info.range}:${out},format=yuv420p`;
}

export const BT709_TAGS = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'];
