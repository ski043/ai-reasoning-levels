// Reads the frame numbers that the barcode fixtures carry in their lower half (see fixtures.mjs).
import { decodeArgs, probeFile, run } from '../../src/server/ffmpeg';

const W = 320, H = 180;

function readCode(gray: Buffer, at: number): number {
  let n = 0;
  for (let i = 0; i < 16; i++) if (gray[at + Math.floor(H * 0.75) * W + Math.floor(((i + 0.5) * W) / 16)] > 128) n |= 1 << i;
  return n;
}
const codes = (gray: Buffer) => Array.from({ length: gray.length / (W * H) }, (_, i) => readCode(gray, i * W * H));

/** Frame numbers seen in any file or raw stream ffmpeg can read. */
export async function codesIn(input: string, args: string[] = []): Promise<number[]> {
  const r = await run('ffmpeg', ['-v', 'error', ...args, '-i', input, '-vf', `scale=${W}:${H},format=gray`, '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1']);
  if (r.stderr) throw new Error(r.stderr);
  return codes(r.stdout);
}

/** Frame numbers of the first `count` normalised frames of a source file at `rate`, decoded in one go from the start. */
export async function sourceCodes(file: string, rate: number, count: number): Promise<number[]> {
  const info = (await probeFile(file)).video!;
  const r = await run('ffmpeg', [...decodeArgs(file, info, { from: 0, count, rate, width: W, height: H, format: 'yuv420p', tables: '.tmp/tables' }), '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1']);
  return codes(r.stdout);
}

/** NAL unit types of a raw H.264 stream, one list per frame (split at access-unit delimiters). */
export function nalsPerFrame(stream: Buffer): number[][] {
  const frames: number[][] = [];
  for (let i = stream.indexOf('\0\0\x01', 0, 'latin1'); i >= 0; i = stream.indexOf('\0\0\x01', i + 3, 'latin1')) {
    const type = stream[i + 3] & 31;
    if (type === 9) frames.push([]);
    frames.at(-1)?.push(type);
  }
  return frames;
}
