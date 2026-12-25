// The one definition of how source files turn into frames and samples.
// The preview proxy and the export both use it, so frame number N and audio sample M
// are the same picture and sound in both.
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CACHE_DIR } from '../config.ts';
import { FF_QUIET } from '../ffmpeg.ts';
import { lutToCube } from '../../shared/color.ts';
import { SAMPLE_RATE } from '../../shared/types.ts';

export interface VideoMeta {
  /** ffprobe stream index */
  index: number;
  codec: string;
  /** size as people see it (after rotation and pixel aspect), even numbers not guaranteed */
  width: number;
  height: number;
  /** conform rate as an ffmpeg rational, e.g. "30000/1001" */
  rate: string;
  fps: number;
  /** matrix used to read the source */
  matrix: 'bt709' | 'bt601' | 'bt2020';
  fullRange: boolean;
  hdr: 'hlg' | 'pq' | null;
  hasAlpha: boolean;
  /** evens out timestamps before they are put on the grid (see rate.ts) */
  shift?: [number, number][];
}

export interface MediaMeta {
  /** container start time in seconds; timestamps are measured from here */
  startTime: number;
  duration: number | null;
  video: VideoMeta | null;
  audio: AudioMeta | null;
  /** every sound track, the first being `audio`; only for files with more than one */
  tracks?: AudioMeta[];
}

export interface AudioMeta {
  /** ffprobe stream index */
  index: number;
  codec: string;
  channels?: number;
  /** the track's own name, if the file gives it one */
  title?: string;
}

const RATES: [string, number][] = [
  ['24000/1001', 24000 / 1001], ['24', 24], ['25', 25], ['30000/1001', 30000 / 1001],
  ['30', 30], ['48', 48], ['50', 50], ['60000/1001', 60000 / 1001], ['60', 60],
  ['100', 100], ['120000/1001', 120000 / 1001], ['120', 120], ['200', 200],
  ['240000/1001', 240000 / 1001], ['240', 240],
];

/** high frame rates are kept for slow motion, up to this */
export const MAX_RATE = 240;

/** frame grid for a video whose measured frame rate is `fps` */
export function conformRate(fps: number): { rate: string; fps: number } {
  if (!Number.isFinite(fps) || fps <= 0 || fps > 1000) return { rate: '30', fps: 30 };
  if (fps > MAX_RATE + 2) return { rate: String(MAX_RATE), fps: MAX_RATE };
  let best: [string, number] | null = null;
  for (const r of RATES) if (!best || Math.abs(r[1] - fps) < Math.abs(best[1] - fps)) best = r;
  if (best && Math.abs(best[1] - fps) / fps < 0.006) return { rate: best[0], fps: best[1] };
  const milli = Math.max(1000, Math.round(fps * 1000));
  return { rate: `${milli}/1000`, fps: milli / 1000 };
}

/** ffmpeg rational for a project frame rate */
export function rateString(fps: number): string {
  for (const [s, v] of RATES) if (Math.abs(v - fps) < 0.002) return s;
  return Number.isInteger(fps) ? String(fps) : `${Math.round(fps * 1000)}/1000`;
}

// ---------------------------------------------------------------- HDR to SDR

function hdrToSdr(kind: 'hlg' | 'pq', r: number, g: number, b: number): [number, number, number] {
  let lin: number[];
  if (kind === 'hlg') {
    const a = 0.17883277, bb = 0.28466892, c = 0.55991073;
    const inv = (v: number) => (v <= 0.5 ? (v * v) / 3 : (Math.exp((v - c) / a) + bb) / 12);
    const e = [inv(r), inv(g), inv(b)];
    const y = 0.2627 * e[0] + 0.678 * e[1] + 0.0593 * e[2];
    const gain = 1000 * Math.max(y, 0) ** 0.2;
    lin = e.map((v) => (v * gain) / 203);
  } else {
    const m1 = 2610 / 16384, m2 = (2523 / 4096) * 128, c1 = 3424 / 4096, c2 = (2413 / 4096) * 32, c3 = (2392 / 4096) * 32;
    lin = [r, g, b].map((v) => {
      const p = Math.max(v, 0) ** (1 / m2);
      return (10000 * (Math.max(p - c1, 0) / (c2 - c3 * p)) ** (1 / m1)) / 203;
    });
  }
  const [R, G, B] = lin;
  let out = [
    1.6605 * R - 0.5876 * G - 0.0728 * B,
    -0.1246 * R + 1.1329 * G - 0.0083 * B,
    -0.0182 * R - 0.1006 * G + 1.1187 * B,
  ].map((v) => Math.max(0, v));
  const peak = Math.max(...out);
  const knee = 0.7;
  if (peak > knee) {
    const mapped = knee + (1 - knee) * (1 - Math.exp(-(peak - knee) / (1 - knee)));
    out = out.map((v) => (v * mapped) / peak);
  }
  const enc = (v: number) => Math.min(1, v) ** (1 / 2.2);
  return [enc(out[0]), enc(out[1]), enc(out[2])];
}

export function hdrLutPath(kind: 'hlg' | 'pq'): string {
  const file = path.join(CACHE_DIR, `hdr-${kind}.cube`);
  if (!existsSync(file)) {
    mkdirSync(CACHE_DIR, { recursive: true });
    const size = 33;
    const lut = new Float32Array(size ** 3 * 3);
    let o = 0;
    for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
      const v = hdrToSdr(kind, r / (size - 1), g / (size - 1), b / (size - 1));
      lut[o++] = v[0]; lut[o++] = v[1]; lut[o++] = v[2];
    }
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
    writeFileSync(tmp, lutToCube(lut, size));
    renameSync(tmp, file);
  }
  return file;
}

/** escape a path for use inside a filter graph */
export function filterPath(p: string): string {
  return `'${p.replace(/\\/g, '\\\\').replace(/'/g, "'\\\\\\''").replace(/:/g, '\\:')}'`;
}

// ---------------------------------------------------------------- video

const SWS = 'flags=bicubic+accurate_rnd+full_chroma_int';

/**
 * Timestamps counted from the file's time 0, evened out where rate.ts found it needed, and
 * counted in steps of the grid. The fps filter would otherwise round them from where a decode
 * starts, in the file's own units (often whole milliseconds): a picture half way between two
 * steps then lands on one in the preview proxy and on the other in an export that seeks.
 */
function timeFilters(meta: MediaMeta): string[] {
  const shift = meta.video!.shift ?? [];
  // halved again and again: ffmpeg's expressions may only be nested so deep
  const offset = (from: number, to: number): string => {
    if (to - from === 1) return (meta.startTime + shift[from][1]).toFixed(6);
    const half = (from + to) >> 1;
    return `if(lt(T\\,${shift[half][0].toFixed(6)})\\,${offset(from, half)}\\,${offset(half, to)})`;
  };
  const [num, den = '1'] = meta.video!.rate.split('/');
  // a fine time base first: the shift must not be cut to whole milliseconds
  return ['settb=1/1000000', `setpts=PTS-(${shift.length ? offset(0, shift.length) : meta.startTime.toFixed(6)})/TB`, `settb=${den}/${num}`];
}

/**
 * Filters from the decoded source picture to RGB at `width` x `height` on the conform grid,
 * starting with grid frame `startFrame`.
 */
function rgbChain(meta: MediaMeta, width: number, height: number, startFrame: number, lut?: string): string[] {
  const v = meta.video!;
  const chain = [
    ...timeFilters(meta),
    `fps=fps=${v.rate}:start_time=${(startFrame / v.fps).toFixed(6)}:round=near`,
    `scale=${width}:${height}:${SWS}:in_color_matrix=${v.matrix}:in_range=${v.fullRange ? 'pc' : 'tv'}:out_range=pc`,
    'setsar=1',
  ];
  if (v.hdr) chain.push('format=gbrp10le', `lut3d=file=${filterPath(hdrLutPath(v.hdr))}:interp=tetrahedral`);
  if (lut) chain.push(v.hasAlpha ? 'format=gbrap' : 'format=gbrp', `lut3d=file=${filterPath(lut)}:interp=tetrahedral`);
  return chain;
}

export interface DecodeOptions {
  /** first grid frame to output */
  startFrame: number;
  width: number;
  height: number;
  /** stop after this many frames */
  frames?: number;
  /** .cube file applied after conversion to RGB */
  lut?: string;
}

function seekArgs(meta: MediaMeta, startFrame: number): string[] {
  const seek = startFrame / meta.video!.fps - 1.5;
  return seek > 0 ? ['-ss', seek.toFixed(3)] : [];
}

/** ffmpeg arguments that write consecutive rgba frames to stdout */
export function rgbaDecodeArgs(input: string, meta: MediaMeta, o: DecodeOptions): string[] {
  const chain = [...rgbChain(meta, o.width, o.height, o.startFrame, o.lut), 'format=rgba'];
  return [
    ...FF_QUIET, ...seekArgs(meta, o.startFrame), '-copyts', '-i', input,
    '-map', `0:${meta.video!.index}`, '-an', '-sn', '-dn', '-vf', chain.join(','),
    ...(o.frames ? ['-frames:v', String(o.frames)] : []),
    '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
  ];
}

export const BT709_TAGS = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'];
export const TO_BT709_YUV = `scale=${SWS}:out_color_matrix=bt709:out_range=tv`;
/** ffmpeg 8 ignores some colour tag output options, so the frames are tagged in the graph */
export const TAG_BT709 = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';

/** half a second between key frames, at most 30 frames: seeking stays quick at high rates */
const keyInterval = (fps: number) => Math.max(1, Math.min(30, Math.round(fps / 2)));

/** even preview size with the long side at most `maxSide` */
export function proxySize(width: number, height: number, maxSide = 1280): { width: number; height: number } {
  const s = Math.min(1, maxSide / Math.max(width, height));
  const even = (n: number) => Math.max(2, Math.round((n * s) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/**
 * The browser preview file: H.264 on the conform grid, short GOPs, no B-frames (so decode
 * order equals display order), tagged BT.709. Video only.
 */
export function proxyArgs(input: string, meta: MediaMeta, out: string): string[] {
  const v = meta.video!;
  const size = proxySize(v.width, v.height);
  const gop = keyInterval(v.fps);
  const chain = [...rgbChain(meta, size.width, size.height, 0), TO_BT709_YUV, 'format=yuv420p', TAG_BT709];
  return [
    ...FF_QUIET, '-y', '-copyts', '-i', input, '-map', `0:${v.index}`, '-an', '-sn', '-dn',
    '-vf', chain.join(','), '-fps_mode', 'passthrough',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0', '-bf', '0',
    ...BT709_TAGS, '-movflags', '+faststart', '-f', 'mp4', out,
  ];
}

/**
 * A video whose alpha channel ffmpeg reads but no browser can show (ProRes 4444, QuickTime
 * Animation, ...): the preview needs a transparent copy of it, the export keeps the alpha.
 * (Animated pictures and WebM with alpha are shown by the browser as they are.)
 */
export const needsAlphaCopy = (v: VideoMeta): boolean => v.hasAlpha && !/^(gif|apng|webp|vp8|vp9)$/.test(v.codec);

/** that copy: VP9 with alpha, on the conform grid and tagged like the preview proxy */
export function alphaProxyArgs(input: string, meta: MediaMeta, out: string): string[] {
  const v = meta.video!;
  const size = proxySize(v.width, v.height);
  const chain = [...rgbChain(meta, size.width, size.height, 0), 'format=rgba', TO_BT709_YUV, 'format=yuva420p', TAG_BT709];
  return [
    ...FF_QUIET, '-y', '-copyts', '-i', input, '-map', `0:${v.index}`, '-an', '-sn', '-dn',
    '-vf', chain.join(','), '-fps_mode', 'passthrough',
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '28', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1',
    '-auto-alt-ref', '0', '-g', String(keyInterval(v.fps)),
    ...BT709_TAGS, '-f', 'webm', out,
  ];
}

// ---------------------------------------------------------------- audio

/**
 * Filters that bring a sound stream to stereo 48 kHz with sample 0 at the file's time 0.
 * Levels stay what they are: a mono voice is put on both sides as loud as it was recorded
 * (ffmpeg would take 3 dB off), and surround sound is folded down the way players do it
 * (ffmpeg would turn the whole mix down to make clipping impossible), with a limiter for
 * the rare moment the sum does not fit.
 */
export function soundFilters(meta: MediaMeta, audio: AudioMeta): string {
  const chain = [`asetpts=PTS-${meta.startTime.toFixed(6)}/TB`];
  const channels = audio.channels ?? 0;
  // holes in the sound (lost packets, a stalled recorder) are filled from 30 ms on: left to
  // itself the resampler waits for 100 ms, three frames of sound running ahead of the picture
  const resample = `aresample=${SAMPLE_RATE}:async=1:min_hard_comp=0.03:first_pts=0`;
  if (channels > 2) {
    chain.push(`${resample}:ochl=stereo:center_mix_level=0.7071:surround_mix_level=0.7071:lfe_mix_level=0:rematrix_maxval=1000`);
    chain.push('alimiter=level=false:limit=0.98:latency=1');
  } else {
    chain.push(resample);
    if (channels === 1) chain.push('pan=stereo|c0=c0|c1=c0');
  }
  chain.push('aformat=sample_fmts=s16:channel_layouts=stereo');
  return chain.join(',');
}

/**
 * The file's sound as raw s16le stereo 48 kHz where sample 0 is the file's time 0:
 * a late audio stream is padded with silence, an early one trimmed.
 */
export function pcmArgs(input: string, meta: MediaMeta, out: string): string[] {
  return [
    ...FF_QUIET, '-y', '-copyts', '-i', input, '-map', `0:${meta.audio!.index}`, '-vn', '-sn', '-dn',
    '-af', soundFilters(meta, meta.audio!),
    '-ar', String(SAMPLE_RATE), '-ac', '2', '-c:a', 'pcm_s16le', '-f', 's16le', out,
  ];
}

// ---------------------------------------------------------------- still images

/** one rgba frame of a still picture (EXIF rotation is applied by ffmpeg) */
export function imageRgbaArgs(input: string, width: number, height: number, lut?: string): string[] {
  const chain = [`scale=${width}:${height}:${SWS}:out_range=pc`, 'setsar=1'];
  if (lut) chain.push('format=gbrap', `lut3d=file=${filterPath(lut)}:interp=tetrahedral`);
  chain.push('format=rgba');
  return [...FF_QUIET, '-i', input, '-map', '0:v:0', '-vf', chain.join(','), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'];
}
