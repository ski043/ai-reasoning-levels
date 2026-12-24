// Files made from an upload: PCM audio and waveform, preview copy, thumbnails.
import { createReadStream } from 'node:fs';
import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { commit, exists, ffmpeg, SAFE } from './util.ts';
import { pictureFilters } from './color.ts';
import type { SourceInfo } from './probe.ts';
import { PEAK_RATE, RATE } from '../shared/audio.ts';

export const pcmName = (speed: number) => (speed === 1 ? 'audio.pcm' : `audio@${Number(speed.toFixed(4))}.pcm`);

function tempoChain(speed: number): string[] {
  const out: string[] = [];
  let s = speed;
  while (s < 0.5) { out.push('atempo=0.5'); s /= 0.5; }
  while (s > 2) { out.push('atempo=2.0'); s /= 2; }
  if (Math.abs(s - 1) > 1e-6) out.push(`atempo=${s.toFixed(6)}`);
  return out;
}

/** 48 kHz stereo 16-bit PCM of the whole file. */
export async function makePcm(input: string, src: SourceInfo, dir: string, speed = 1, signal?: AbortSignal): Promise<string> {
  const final = join(dir, pcmName(speed));
  if (await exists(final)) return final;
  const tmp = final + '.' + process.pid + '.part';
  // A mono source goes to both sides at full level.
  const layout = src.channels === 1 ? ['pan=stereo|c0=c0|c1=c0'] : ['aformat=channel_layouts=stereo'];
  const filters = [`aresample=${RATE}:async=1:first_pts=0`, ...layout, ...tempoChain(speed)];
  await ffmpeg([...SAFE, '-i', input, '-map', `0:${src.audioIndex}`, '-vn', '-af', filters.join(','), '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_s16le', '-f', 's16le', tmp], { signal });
  await commit(tmp, final);
  return final;
}

export async function makePeaks(dir: string): Promise<void> {
  const final = join(dir, 'peaks.bin');
  const step = RATE / PEAK_RATE;
  const peaks: number[] = [];
  let max = 0;
  let n = 0;
  let rest: Buffer | null = null;
  for await (const chunk of createReadStream(join(dir, 'audio.pcm'))) {
    const buf: Buffer = rest ? Buffer.concat([rest, chunk as Buffer]) : (chunk as Buffer);
    const usable = buf.length - (buf.length % 4);
    for (let i = 0; i < usable; i += 4) {
      const v = Math.max(Math.abs(buf.readInt16LE(i)), Math.abs(buf.readInt16LE(i + 2)));
      if (v > max) max = v;
      if (++n === step) {
        peaks.push(Math.min(255, Math.round((max / 32767) * 255)));
        max = 0;
        n = 0;
      }
    }
    rest = usable < buf.length ? buf.subarray(usable) : null;
  }
  if (n) peaks.push(Math.min(255, Math.round((max / 32767) * 255)));
  const tmp = final + '.part';
  await writeFile(tmp, Buffer.from(peaks));
  await commit(tmp, final);
}

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

export async function makeVideoProxy(input: string, src: SourceInfo, dir: string, fps: number, duration: number, onProgress: (p: number) => void): Promise<void> {
  const final = join(dir, 'proxy.mp4');
  if (await exists(final)) return;
  const k = Math.min(1, 1280 / Math.max(src.width, src.height), 720 / Math.min(src.width, src.height));
  const tmp = final + '.part';
  const filters = [`fps=${fps}:start_time=0`, ...pictureFilters(src, even(src.width * k), even(src.height * k), 'yuv')];
  await ffmpeg(
    [...SAFE, '-i', input, '-map', `0:${src.videoIndex}`, '-an', '-sn', '-vf', filters.join(','),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-g', '12', '-bf', '0', '-threads', '4',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
      '-movflags', '+faststart', '-f', 'mp4', tmp],
    { onTime: (t) => onProgress(Math.min(0.99, t / Math.max(0.1, duration))) },
  );
  await commit(tmp, final);
}

export function imageProxyName(src: SourceInfo) {
  return src.alpha ? 'proxy.png' : 'proxy.jpg';
}

/** Upright, at most 4096 px; used by both the preview and the export. */
export async function makeImageProxy(input: string, src: SourceInfo, dir: string): Promise<void> {
  const final = join(dir, imageProxyName(src));
  if (await exists(final)) return;
  const k = Math.min(1, 4096 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k));
  const h = Math.max(1, Math.round(src.height * k));
  const tmp = join(dir, 'tmp-' + imageProxyName(src));
  const codec = src.alpha ? ['-c:v', 'png', '-pix_fmt', 'rgba'] : ['-c:v', 'mjpeg', '-q:v', '2', '-pix_fmt', 'yuvj444p'];
  await ffmpeg([...SAFE, '-i', input, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=lanczos,setsar=1`, ...codec, '-f', 'image2', '-update', '1', tmp]);
  await commit(tmp, final);
}

export interface Thumbs {
  interval: number;
  width: number;
  height: number;
  cols: number;
  count: number;
}

export async function makeThumbs(dir: string, input: string, src: SourceInfo, type: 'video' | 'image', duration: number | null): Promise<Thumbs> {
  const height = 90;
  const width = even(Math.min(320, Math.max(24, (height * src.width) / src.height)));
  const count = type === 'image' ? 1 : Math.min(240, Math.max(1, Math.ceil((duration ?? 1) / 0.5)));
  const interval = type === 'image' ? 1 : (duration ?? 1) / count;
  const cols = Math.min(10, count);
  const rows = Math.ceil(count / cols);
  const final = join(dir, 'thumbs.jpg');
  const info = { interval, width, height, cols, count };
  if (await exists(final)) return info;
  const tmp = join(dir, 'tmp-thumbs.jpg');
  const pick = type === 'image' ? [] : [`fps=${(1 / interval).toFixed(8)}:start_time=0:round=up`, `tpad=stop_mode=clone:stop_duration=${Math.ceil(interval * cols)}`];
  await ffmpeg([...SAFE, '-i', input, '-an', '-vf', [...pick, `scale=${width}:${height}`, `tile=${cols}x${rows}`].join(','), '-frames:v', '1', '-q:v', '5', '-f', 'image2', '-update', '1', tmp]);
  await commit(tmp, final);
  return info;
}

export async function cleanup(path: string) {
  await unlink(path).catch(() => {});
}
