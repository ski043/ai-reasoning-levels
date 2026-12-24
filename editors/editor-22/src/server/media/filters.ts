// The ffmpeg filters that turn any source picture into upright, square-pixel
// sRGB / BT.709 frames. Proxies (preview) and exports both use this chain.
import fs from 'node:fs';
import path from 'node:path';
import { dirs } from '../config.ts';
import type { SourceInfo } from '../db.ts';
import { fpsFraction } from './probe.ts';

/** HDR (HLG or PQ, BT.2020) to SDR tone mapping as a 3D LUT. */
function toneMapLut(kind: 'hlg' | 'pq'): string {
  const size = 33;
  const a = 0.17883277;
  const b = 1 - 4 * a;
  const c = 0.5 - a * Math.log(4 * a);
  const hlgInverse = (v: number) => (v <= 0.5 ? (v * v) / 3 : (Math.exp((v - c) / a) + b) / 12);
  const pqEotf = (v: number) => {
    const m1 = 0.1593017578125;
    const m2 = 78.84375;
    const c1 = 0.8359375;
    const c2 = 18.8515625;
    const c3 = 18.6875;
    const p = Math.pow(Math.max(v, 0), 1 / m2);
    return 10000 * Math.pow(Math.max(p - c1, 0) / (c2 - c3 * p), 1 / m1);
  };
  const white = 203; // nits that become SDR white
  const knee = 0.72;
  const toneMap = (x: number) => (x <= knee ? x : knee + (1 - knee) * (1 - Math.exp(-(x - knee) / (1 - knee))));
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        const e = [ri, gi, bi].map((i) => i / (size - 1));
        let nits: number[];
        if (kind === 'hlg') {
          const s = e.map(hlgInverse);
          const ys = 0.2627 * s[0] + 0.678 * s[1] + 0.0593 * s[2];
          const gain = 1000 * Math.pow(Math.max(ys, 1e-6), 0.2);
          nits = s.map((v) => v * gain);
        } else nits = e.map(pqEotf);
        const [r, g, bl] = nits.map((v) => v / white);
        let rgb = [
          1.6605 * r - 0.5876 * g - 0.0728 * bl,
          -0.1246 * r + 1.1329 * g - 0.0083 * bl,
          -0.0182 * r - 0.1006 * g + 1.1187 * bl,
        ].map((v) => Math.max(0, v));
        const peak = Math.max(...rgb);
        if (peak > 0) {
          const k = toneMap(peak) / peak;
          rgb = rgb.map((v) => v * k);
        }
        const out = rgb.map((v) => Math.pow(Math.min(1, v), 1 / 2.2));
        lines.push(out.map((v) => v.toFixed(5)).join(' '));
      }
    }
  }
  return lines.join('\n') + '\n';
}

const written = new Set<string>();

export function toneMapLutFile(kind: 'hlg' | 'pq'): string {
  const file = path.join(dirs.luts, `tonemap-${kind}-1.cube`);
  if (!written.has(file)) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, toneMapLut(kind));
    fs.renameSync(tmp, file);
    written.add(file);
  }
  return file;
}

/** Escapes a path for use inside a filter graph option. */
export function filterPath(p: string): string {
  return p.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/:/g, '\\:').replace(/,/g, '\\,');
}

/**
 * How to read a video from frame `k` of its `fps` grid: seek about a second early
 * and drop nothing while decoding, so that a picture which has been on screen
 * for a while (variable frame rate, GIF) is still there; the fps filter then
 * starts exactly at `k`. Frame `k` is the same as when decoding from the start.
 */
export function seekToFrame(k: number, fps: number): { input: string[]; start: number } {
  const lead = Math.min(k, Math.ceil(fps));
  const from = (k - lead) / fps;
  if (from <= 0) return { input: [], start: k / fps };
  return { input: ['-noaccurate_seek', '-ss', from.toFixed(6)], start: lead / fps };
}

/** Input options: ffmpeg's own VP8/VP9 decoders drop transparency, libvpx keeps it. */
export function decoderArgs(info: SourceInfo): string[] {
  if (info.alpha && info.vcodec === 'vp9') return ['-c:v', 'libvpx-vp9'];
  if (info.alpha && info.vcodec === 'vp8') return ['-c:v', 'libvpx'];
  return [];
}

/**
 * Filters for the preview proxy of a clip with transparency: H.264 has no alpha
 * channel, so the picture is stacked above its alpha mask.
 */
export function alphaProxyFilters(info: SourceInfo, width: number, height: number, fps: number): string {
  return (
    `[0:v:0]${sourceFilters(info, width, height, { fps, rgb: true })},split[c][a];` +
    '[c]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[top];' +
    '[a]alphaextract,scale=in_range=pc:out_range=tv,format=yuv420p[bottom];' +
    '[top][bottom]vstack[v]'
  );
}

/**
 * Filters from a decoded source frame to a `width`x`height` frame in BT.709.
 * With `rgb` the result is full-range RGB, otherwise limited-range YUV 4:2:0.
 */
export function sourceFilters(info: SourceInfo, width: number, height: number, opts: { fps?: number; start?: number; rgb: boolean; lut?: string }): string {
  const chain: string[] = [];
  if (opts.fps) chain.push(`fps=fps=${fpsFraction(opts.fps)}:start_time=${(opts.start ?? 0).toFixed(6)}:round=near`);
  if (info.matrix) {
    const m = info.matrix;
    chain.push(`setparams=colorspace=${m}:color_primaries=${m === 'bt709' ? 'bt709' : 'smpte170m'}:color_trc=bt709`);
  }
  const size = `${width}:${height}`;
  if (info.hdr) {
    chain.push(`scale=${size}:flags=bicubic:in_color_matrix=bt2020:out_range=full`, 'format=rgb48le');
    chain.push(`lut3d=file=${filterPath(toneMapLutFile(info.hdr))}:interp=trilinear`);
    chain.push('setparams=colorspace=gbr:color_primaries=bt709:color_trc=iec61966-2-1:range=pc');
  } else if (opts.rgb) {
    chain.push(`scale=${size}:flags=bicubic+accurate_rnd+full_chroma_int`);
  } else {
    chain.push(`scale=${size}:flags=bicubic:out_color_matrix=bt709:out_range=tv`);
  }
  chain.push('setsar=1');
  if (opts.rgb) {
    chain.push('format=rgba');
    if (opts.lut) chain.push(`lut3d=file=${filterPath(opts.lut)}:interp=trilinear`, 'format=rgba');
  } else {
    if (info.hdr) chain.push('scale=out_color_matrix=bt709:out_range=tv');
    chain.push('format=yuv420p');
  }
  return chain.join(',');
}
