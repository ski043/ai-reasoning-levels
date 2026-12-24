// How source files are turned into SDR BT.709 pictures. Preview copies and
// exports use the same filters, so their colours agree.
import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA } from './config.ts';
import type { SourceInfo } from './probe.ts';

function pqToNits(v: number) {
  const m1 = 0.1593017578125, m2 = 78.84375, c1 = 0.8359375, c2 = 18.8515625, c3 = 18.6875;
  const p = Math.pow(v, 1 / m2);
  return 10000 * Math.pow(Math.max(p - c1, 0) / (c2 - c3 * p), 1 / m1);
}

function hlgToScene(v: number) {
  const a = 0.17883277, b = 0.28466892, c = 0.55991073;
  return v <= 0.5 ? (v * v) / 3 : (Math.exp((v - c) / a) + b) / 12;
}

function cube(kind: 'hlg' | 'pq'): string {
  const N = 33;
  const lines = [`LUT_3D_SIZE ${N}`];
  const peak = 1000 / 203;
  const map = (x: number) => (x * (1 + x / (peak * peak))) / (1 + x);
  for (let bi = 0; bi < N; bi++) for (let gi = 0; gi < N; gi++) for (let ri = 0; ri < N; ri++) {
    const enc = [ri / (N - 1), gi / (N - 1), bi / (N - 1)];
    let lin: number[];
    if (kind === 'pq') lin = enc.map((v) => pqToNits(v) / 203);
    else {
      const s = enc.map(hlgToScene);
      const y = 0.2627 * s[0] + 0.678 * s[1] + 0.0593 * s[2];
      lin = s.map((v) => (1000 * v * Math.pow(Math.max(y, 1e-6), 0.2)) / 203);
    }
    const [r, g, b] = lin;
    let rgb = [1.6605 * r - 0.5876 * g - 0.0728 * b, -0.1246 * r + 1.1329 * g - 0.0083 * b, -0.0182 * r - 0.1006 * g + 1.1187 * b].map((v) => Math.max(0, v));
    const m = Math.max(...rgb, 1e-6);
    const k = (map(m) * 1.45) / m;
    rgb = rgb.map((v) => Math.pow(Math.min(1, v * k), 1 / 2.2));
    lines.push(rgb.map((v) => v.toFixed(6)).join(' '));
  }
  return lines.join('\n') + '\n';
}

export function lutPath(kind: 'hlg' | 'pq'): string {
  const path = join(DATA, `tonemap-${kind}.cube`);
  if (!existsSync(path)) {
    writeFileSync(path + '.' + process.pid, cube(kind));
    renameSync(path + '.' + process.pid, path);
  }
  return path;
}

const escapeFilterPath = (p: string) => p.replace(/\\/g, '\\\\\\\\').replace(/'/g, "\\\\\\'").replace(/([:,;\[\]])/g, '\\\\$1');

/** Filters that scale to w×h and convert to the wanted output. */
export function pictureFilters(src: SourceInfo, w: number, h: number, out: 'yuv' | 'rgba'): string[] {
  const matrix = src.matrix === 'bt709' ? 'bt709' : src.matrix?.startsWith('bt2020') ? 'bt2020' : src.matrix === 'smpte170m' || src.matrix === 'bt470bg' ? 'bt601' : src.height >= 720 ? 'bt709' : 'bt601';
  const range = src.range === 'pc' ? 'full' : 'auto';
  const scale = `scale=${w}:${h}:flags=bicubic+accurate_rnd:in_color_matrix=${matrix}:in_range=${range}`;
  const hdr = src.transfer === 'arib-std-b67' ? 'hlg' : src.transfer === 'smpte2084' ? 'pq' : null;
  const yuv = 'out_color_matrix=bt709:out_range=tv';
  if (hdr) {
    const lut = `lut3d=file=${escapeFilterPath(lutPath(hdr))}:interp=tetrahedral`;
    const head = [scale, 'format=rgb48le', lut];
    return out === 'rgba' ? [...head, 'format=rgba', 'setsar=1'] : [...head, `scale=${yuv}`, 'format=yuv420p', 'setsar=1'];
  }
  // Going through 4:2:0 in both cases keeps export pixels like the preview copy.
  return out === 'rgba'
    ? [scale, 'format=rgba', 'setsar=1']
    : [`${scale}:${yuv}`, 'format=yuv420p', 'setsar=1'];
}
