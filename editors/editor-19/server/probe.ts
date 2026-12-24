// Looks at an uploaded file and decides what it is and whether it can be used.
import { spawn } from 'node:child_process';
import { open, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { run, SAFE, track } from './util.ts';
import type { MediaType } from '../shared/types.ts';

export interface SourceInfo {
  /** Size as seen, after rotation and pixel aspect. */
  width: number;
  height: number;
  videoIndex: number;
  audioIndex: number;
  channels: number;
  matrix?: string;
  transfer?: string;
  range?: string;
  alpha: boolean;
}

export interface Probe {
  type: MediaType;
  duration: number | null;
  hasAudio: boolean;
  fps: number | null;
  source: SourceInfo;
  /** For images: the decoded, upright picture as a temporary PNG. */
  decoded?: string;
}

export class Unusable extends Error {}

const BAD_FORMATS = ['hls', 'applehttp', 'dash', 'concat', 'tty', 'lavfi', 'ffmetadata', 'sdp', 'rtsp', 'imf'];
const STILL_BRANDS = ['heic', 'heix', 'heif', 'mif1', 'msf1', 'avif'];
const IMAGE_CODECS = ['png', 'mjpeg', 'webp', 'bmp', 'tiff', 'gif', 'jpeg2000', 'jpegls', 'qoi', 'targa', 'ppm', 'psd', 'av1', 'hevc'];

async function decodes(file: string, map: string, extra: string[]): Promise<boolean> {
  const r = await run('ffmpeg', ['-v', 'error', ...SAFE, '-i', file, '-map', map, ...extra, '-f', 'framecrc', '-']);
  return r.code === 0 && r.stdout.split('\n').some((l) => l && !l.startsWith('#'));
}

/** Real length, read from the packets (container headers may be missing or wrong). */
function measure(file: string, streams: number[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = track(spawn('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_entries', 'packet=stream_index,pts_time,dts_time,duration_time', '-of', 'compact=p=0', file], { stdio: ['ignore', 'pipe', 'ignore'] }));
    let min = Infinity;
    let max = -Infinity;
    createInterface({ input: child.stdout! }).on('line', (line) => {
      const f: Record<string, string> = {};
      for (const part of line.split('|')) {
        const i = part.indexOf('=');
        f[part.slice(0, i)] = part.slice(i + 1);
      }
      if (!streams.includes(Number(f.stream_index))) return;
      let t = Number(f.pts_time);
      if (!Number.isFinite(t)) t = Number(f.dts_time);
      if (!Number.isFinite(t)) return;
      const d = Number(f.duration_time);
      if (t < min) min = t;
      const end = t + (Number.isFinite(d) ? d : 0);
      if (end > max) max = end;
    });
    child.on('error', reject);
    child.on('close', () => resolve(max > min ? max - Math.max(0, Math.min(min, max)) : 0));
  });
}

async function pngSize(path: string) {
  const h = await open(path, 'r').catch(() => null);
  if (!h) return null;
  const b = Buffer.alloc(24);
  await h.read(b, 0, 24, 0);
  await h.close();
  const width = b.readUInt32BE(16), height = b.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

const ratio = (s?: string) => {
  const [a, b] = String(s ?? '').split(/[/:]/).map(Number);
  return a > 0 && b > 0 ? a / b : 0;
};

export async function probe(file: string): Promise<Probe> {
  const r = await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-print_format', 'json', '-show_format', '-show_streams', file]);
  if (r.code !== 0) throw new Unusable('This file is damaged or is not a video, sound or image');
  let info: any;
  try {
    info = JSON.parse(r.stdout);
  } catch {
    throw new Unusable('This file could not be read');
  }
  const format = String(info.format?.format_name ?? '');
  if (format.split(',').some((f) => BAD_FORMATS.includes(f))) throw new Unusable('This kind of file cannot be used');
  const streams: any[] = info.streams ?? [];
  let video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.width > 0 && s.height > 0);
  let audio = streams.find((s) => s.codec_type === 'audio' && s.channels > 0);
  const still = STILL_BRANDS.includes(String(info.format?.tags?.major_brand ?? '').trim());
  if (video && !still && !(await decodes(file, `0:${video.index}`, ['-frames:v', '1']))) {
    if (!audio) throw new Unusable('The picture in this file cannot be decoded; it may be damaged');
    video = undefined;
  }
  if (audio && !(await decodes(file, `0:${audio.index}`, ['-t', '0.5']))) {
    if (!video) throw new Unusable('The sound in this file cannot be decoded; it may be damaged');
    audio = undefined;
  }
  if (!video && !audio) throw new Unusable('This file has no picture or sound that can be used');

  const source: SourceInfo = { width: 0, height: 0, videoIndex: video?.index ?? -1, audioIndex: audio?.index ?? -1, channels: audio?.channels ?? 0, alpha: false };
  if (video) {
    const sar = ratio(video.sample_aspect_ratio) || 1;
    let w = Math.max(1, Math.round(video.width * sar));
    let h = video.height;
    const rotation = Number(video.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0);
    if (Math.abs(Math.round(rotation / 90)) % 2 === 1) [w, h] = [h, w];
    if (w > 16384 || h > 16384) throw new Unusable('This picture is too large');
    Object.assign(source, {
      width: w, height: h, matrix: video.color_space, transfer: video.color_transfer, range: video.color_range,
      alpha: /rgba|bgra|argb|abgr|yuva|ya8|ya16|gbrap|pal8/.test(video.pix_fmt ?? ''),
    });
  }

  const imageFormat = /(^|,)(image2|gif|webp|[a-z0-9]+_pipe)(,|$)/.test(format);
  if (video && (still || (imageFormat && IMAGE_CODECS.includes(video.codec_name)))) {
    const moving = video.codec_name === 'gif' && (Number(video.nb_frames) > 1 || Number(info.format?.duration) > 0.2);
    if (!moving) {
      // Decode it once: this applies camera rotation and joins tiled photos.
      const decoded = file + '.decoded.png';
      const d = await run('ffmpeg', ['-v', 'error', '-y', ...SAFE, '-i', file, '-frames:v', '1', '-f', 'image2', '-update', '1', '-c:v', 'png', decoded]);
      const head = d.code === 0 ? await pngSize(decoded) : null;
      if (!head || head.width > 16384 || head.height > 16384) {
        await rm(decoded, { force: true });
        throw new Unusable('This image cannot be decoded; it may be damaged or too large');
      }
      return { type: 'image', duration: null, hasAudio: false, fps: null, decoded, source: { ...source, ...head, videoIndex: 0, audioIndex: -1 } };
    }
  }

  const used = [video?.index, audio?.index].filter((x) => x !== undefined) as number[];
  let duration = await measure(file, used);
  if (!(duration > 0)) duration = Number(info.format?.duration) || 0;
  if (!(duration > 0)) throw new Unusable('This file has no playable length');
  if (duration > 24 * 3600) throw new Unusable('This file is longer than 24 hours');
  duration = Math.round(duration * 1e6) / 1e6;

  let fps: number | null = null;
  if (video) {
    let f = ratio(video.avg_frame_rate) || ratio(video.r_frame_rate) || 30;
    const near = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60].sort((a, b) => Math.abs(f - a) - Math.abs(f - b))[0];
    if (Math.abs(f - near) / near < 0.004) f = near;
    fps = Math.min(60, Math.max(1, f));
  }
  return { type: video ? 'video' : 'audio', duration, hasAudio: !!audio, fps, source };
}
