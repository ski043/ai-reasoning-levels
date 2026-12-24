/** Looks at an uploaded file and decides whether the editor can use it. */
import { open, rm } from 'node:fs/promises';
import { ffmpeg, run } from './ffmpeg.ts';
import type { MediaInfo } from './db.ts';

export class BadFile extends Error {}

export interface Probed {
  type: 'video' | 'audio' | 'image';
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  fps: number | null;
  info: MediaInfo;
}

const IMAGE_CODECS = new Set(['png', 'mjpeg', 'bmp', 'webp', 'tiff', 'gif', 'jpeg2000', 'jpegxl', 'hevc', 'av1', 'ppm', 'targa', 'qoi']);
const FORMAT_DENY = /(^|,)(tty|lavfi|concat|hls|dash|ffmetadata|srt|ass|webvtt|subviewer|lrc)(,|$)/;

/** Orientation stored by cameras in JPEG photos (1..8). */
export async function jpegOrientation(path: string): Promise<number> {
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.alloc(256 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    if (bytesRead < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return 1;
    let p = 2;
    while (p + 4 < bytesRead && buf[p] === 0xff) {
      const marker = buf[p + 1], len = buf.readUInt16BE(p + 2);
      if (marker === 0xe1 && buf.toString('latin1', p + 4, p + 10) === 'Exif\0\0') {
        const t = p + 10;
        const le = buf.toString('latin1', t, t + 2) === 'II';
        const u16 = (o: number) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
        const u32 = (o: number) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
        const ifd = t + u32(t + 4);
        const n = u16(ifd);
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12;
          if (u16(e) === 0x112) return u16(e + 8) || 1;
        }
        return 1;
      }
      if (marker === 0xda) break;
      p += 2 + len;
    }
    return 1;
  } catch {
    return 1;
  } finally {
    await fh.close();
  }
}

async function packetDuration(path: string): Promise<number> {
  const out = await run('ffprobe', ['-v', 'error', '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', path]);
  let end = 0;
  for (const line of out.split('\n')) {
    const [pts, dur] = line.split(',').map(Number);
    if (Number.isFinite(pts)) end = Math.max(end, pts + (Number.isFinite(dur) ? dur : 0));
  }
  return end;
}

function ratio(s: string | undefined): number {
  const [a, b] = String(s ?? '').split(/[/:]/).map(Number);
  return a > 0 && b > 0 ? a / b : 0;
}

const unusable = () => new BadFile('This file is not a video, sound or image the editor can use. It may be damaged or in an unsupported format.');

export async function probe(path: string, ext: string): Promise<Probed> {
  let j: any;
  try {
    j = JSON.parse(await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', '-print_format', 'json', '-show_format', '-show_streams', '-show_stream_groups', path], undefined, 120_000));
  } catch {
    throw unusable();
  }
  const format: string = j.format?.format_name ?? '';
  if (!format || FORMAT_DENY.test(format)) throw unusable();
  const streams: any[] = j.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.width > 0 && s.height > 0 && s.codec_name !== 'ansi');
  const audio = streams.find((s) => s.codec_type === 'audio' && Number(s.sample_rate) > 0 && s.channels > 0);
  if (!video && !audio) throw unusable();

  // phone photos (HEIC) are stored as a grid of tiles, which ffmpeg puts together by itself
  const grid = (j.stream_groups ?? []).find((g: any) => g.type === 'Tile Grid')?.components?.[0];

  const brand = String(j.format?.tags?.major_brand ?? '').trim();
  let isImage = false;
  if (video) {
    const still = /_pipe$|^image2$/.test(format) || (format === 'gif' && Number(video.nb_frames || 1) <= 1) || /^(heic|heix|mif1|avif)$/.test(brand);
    isImage = !!grid || (still && IMAGE_CODECS.has(video.codec_name));
  }

  let duration = Number(j.format?.duration);
  if (!(duration > 0)) duration = Math.max(0, ...streams.map((s) => Number(s.duration) || 0));

  const info: MediaInfo = {
    ext, rotation: 0, hdr: null, channels: audio?.channels ?? 0,
    codedWidth: video?.width ?? 0, codedHeight: video?.height ?? 0, grid: !!grid,
  };
  let width: number | null = null, height: number | null = null, fps: number | null = null;

  if (video) {
    const rot = Number(video.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0);
    info.rotation = ((Math.round(rot / 90) * 90) % 360 + 360) % 360;
    const sar = ratio(video.sample_aspect_ratio) || 1;
    width = Math.max(1, Math.round(video.width * sar));
    height = video.height;
    if (info.rotation % 180 === 90) [width, height] = [height!, width];
    if (isImage) {
      if ((await jpegOrientation(path)) >= 5) [width, height] = [height!, width];
    }
    if (video.color_transfer === 'smpte2084') info.hdr = 'pq';
    else if (video.color_transfer === 'arib-std-b67') info.hdr = 'hlg';
  }

  if (grid) {
    const png = `${path}.grid.png`;
    try {
      await ffmpeg(['-protocol_whitelist', 'file,pipe', '-i', path, '-frames:v', '1', '-update', '1', png], undefined, 120_000);
      [width, height] = (await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', png])).trim().split(',').map(Number);
    } catch {
      throw unusable();
    } finally {
      await rm(png, { force: true });
    }
    return { type: 'image', duration: null, width, height, hasAudio: false, fps: null, info };
  }

  // make sure that the start of the file really decodes
  try {
    if (video) await ffmpeg(['-protocol_whitelist', 'file,pipe', '-xerror', '-i', path, '-map', `0:${video.index}`, '-frames:v', '1', '-f', 'null', '-'], undefined, 120_000);
    else await ffmpeg(['-protocol_whitelist', 'file,pipe', '-i', path, '-map', `0:${audio.index}`, '-t', '2', '-f', 'null', '-'], undefined, 120_000);
  } catch {
    throw unusable();
  }

  if (isImage) return { type: 'image', duration: null, width, height, hasAudio: false, fps: null, info };

  if (!(duration > 0)) duration = await packetDuration(path).catch(() => 0);
  if (!(duration > 0.01)) throw unusable();

  if (video) {
    let r = ratio(video.avg_frame_rate);
    if (!(r >= 1 && r <= 120)) r = ratio(video.r_frame_rate);
    if (!(r >= 1 && r <= 120)) r = 30;
    r = Math.min(60, r);
    for (const std of [23.976024, 24, 25, 29.97003, 30, 50, 59.94006, 60]) {
      if (Math.abs(r - std) < 0.012) { r = std; break; }
    }
    fps = Math.round(r * 1e6) / 1e6;
  }
  return { type: video ? 'video' : 'audio', duration: Math.round(duration * 1e6) / 1e6, width, height, hasAudio: !!audio, fps, info };
}
