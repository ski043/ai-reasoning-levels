// ffmpeg filters that turn a source into normalised frames. The preview proxy and the export
// both use these, so colours, HDR handling and frame timing are the same in both.

import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR } from './config.ts';
import { writeFileDurable } from './db.ts';
import type { VideoInfo } from './probe.ts';

/** A look-up table that maps HDR (HLG or PQ, BT.2020) to ordinary BT.709. */
export function hdrLut(kind: 'hlg' | 'pq'): string {
  const file = path.join(CACHE_DIR, `${kind}-to-sdr-v1.cube`);
  if (fs.existsSync(file)) return file;
  const N = 33;
  const lines = [`LUT_3D_SIZE ${N}`];
  const hlg = (e: number) => (e <= 0.5 ? (e * e) / 3 : (Math.exp((e - 0.55991073) / 0.17883277) + 0.28466892) / 12);
  const pq = (e: number) => {
    const m1 = 2610 / 16384;
    const m2 = (2523 / 4096) * 128;
    const c1 = 3424 / 4096;
    const c2 = (2413 / 4096) * 32;
    const c3 = (2392 / 4096) * 32;
    const p = Math.pow(e, 1 / m2);
    return 10000 * Math.pow(Math.max(p - c1, 0) / (c2 - c3 * p), 1 / m1);
  };
  for (let b = 0; b < N; b++) {
    for (let g = 0; g < N; g++) {
      for (let r = 0; r < N; r++) {
        let rgb = [r / (N - 1), g / (N - 1), b / (N - 1)];
        if (kind === 'hlg') {
          const s = rgb.map(hlg);
          const ys = 0.2627 * s[0]! + 0.678 * s[1]! + 0.0593 * s[2]!;
          const gain = Math.pow(Math.max(ys, 1e-6), 0.2) * 1000; // display light in nits
          rgb = s.map((v) => (v * gain) / 203);
        } else {
          rgb = rgb.map((v) => pq(v) / 203);
        }
        // BT.2020 to BT.709 primaries, in linear light.
        const [R, G, B] = rgb as [number, number, number];
        let c = [
          1.6605 * R - 0.5876 * G - 0.0728 * B,
          -0.1246 * R + 1.1329 * G - 0.0083 * B,
          -0.0182 * R - 0.1006 * G + 1.1187 * B,
        ].map((v) => Math.max(0, v));
        // Roll off the highlights without shifting hue.
        const max = Math.max(...c);
        const knee = 0.72;
        if (max > knee) {
          const mapped = knee + (1 - knee) * (1 - Math.exp(-(max - knee) / (1 - knee)));
          c = c.map((v) => (v * mapped) / max);
        }
        lines.push(c.map((v) => Math.pow(Math.min(1, v), 1 / 2.2).toFixed(5)).join(' '));
      }
    }
  }
  writeFileDurable(file, lines.join('\n') + '\n');
  return file;
}

const escapeFilterPath = (p: string) => p.replace(/\\/g, '/').replace(/([':,;[\]])/g, '\\$1');

/**
 * Filters after the frame-rate conversion: scale to width x height and convert colour.
 * 'rgba' is what the compositor takes; 'yuv420p' is the BT.709 preview proxy.
 */
export function colorFilters(video: VideoInfo, width: number, height: number, out: 'rgba' | 'yuv420p'): string[] {
  const filters: string[] = [];
  if (video.alpha) filters.push('format=rgba', 'premultiply=inplace=1');
  const toOut =
    out === 'rgba'
      ? ['format=rgba']
      : ['scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd', 'format=yuv420p', 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv'];
  if (video.hdr) {
    filters.push(
      `scale=${width}:${height}:flags=bicubic+accurate_rnd+full_chroma_int:in_color_matrix=bt2020:in_range=${video.range}:out_range=pc`,
      'format=rgb48le',
      `lut3d=file='${escapeFilterPath(hdrLut(video.hdr))}':interp=tetrahedral`,
      'setparams=color_primaries=bt709:color_trc=bt709',
      ...toOut,
    );
  } else {
    const matrix = video.matrix === 'bt2020' ? 'bt2020' : video.matrix;
    const base = `scale=${width}:${height}:flags=bicubic+accurate_rnd+full_chroma_int:in_color_matrix=${matrix}:in_range=${video.range}`;
    if (out === 'rgba') filters.push(`${base}:out_range=pc`, 'format=rgba');
    else filters.push(`${base}:out_color_matrix=bt709:out_range=tv`, 'format=yuv420p', 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv');
  }
  filters.push('setsar=1');
  return filters;
}

/**
 * Filter that counts timestamps from the file's start time. ffmpeg's -start_at_zero counts from
 * the streams it happens to read, which would put the preview and the export a frame apart.
 */
export const rebase = (origin: number | undefined, filter: 'setpts' | 'asetpts' = 'setpts') => (origin ? `${filter}=PTS-(${origin.toFixed(6)})/TB,` : '');

export const fpsArg = (fps: [number, number]) => (fps[1] === 1 ? String(fps[0]) : `${fps[0]}/${fps[1]}`);

export const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
