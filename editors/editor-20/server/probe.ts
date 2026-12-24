/** Find out what an uploaded file really is. */
import fsp from 'node:fs/promises';
import { run, spawnTracked } from './ffmpeg.ts';
import { bad } from './util.ts';
import type { PictureInfo } from './video.ts';
import type { MediaType } from '../shared/types.ts';

export interface Probe {
  type: MediaType;
  duration: number | null;
  maxDuration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  fps: number | null;
  picture: PictureInfo | null;
  /** For images: how to read them. */
  imageKind?: 'sharp' | 'heic' | 'ffmpeg';
}

const BAD_FORMATS = /^(tty|ansi|srt|ass|webvtt|ffmetadata|concat|data|bin|lrc|microdvd|subviewer)/;
const IMAGE_FORMATS = /(_pipe$|^image2)/;
const SHARP_CODECS = new Set(['png', 'mjpeg', 'webp', 'tiff', 'gif']);
const unusable = () => bad('This file is not a video, sound, or image that can be used. It may be damaged.');

async function head(file: string): Promise<Buffer> {
  const handle = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(1024);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** First and last timestamps actually present in a stream (headers of damaged files can lie). */
function scan(file: string, stream: string): Promise<{ first: number; end: number; count: number }> {
  return new Promise((resolve) => {
    const child = spawnTracked('ffprobe', ['-v', 'error', '-select_streams', stream, '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', file], { stdio: ['ignore', 'pipe', 'ignore'] });
    let first = Infinity;
    let end = 0;
    let count = 0;
    let rest = '';
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (chunk: string) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop()!;
      for (const line of lines) {
        const [pts, dur] = line.split(',');
        const t = Number(pts);
        if (!line || !Number.isFinite(t)) continue;
        count++;
        if (t < first) first = t;
        const e = t + (Number(dur) || 0);
        if (e > end) end = e;
      }
    });
    child.on('error', () => resolve({ first: 0, end: 0, count: 0 }));
    child.on('close', () => resolve({ first: Number.isFinite(first) ? first : 0, end, count }));
  });
}

async function decodes(file: string, map: string, extra: string[]): Promise<boolean> {
  const r = await run('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, '-map', map, ...extra, '-f', 'framecrc', '-']);
  return r.code === 0 && r.stdout.split('\n').some((l) => l && !l.startsWith('#'));
}

function image(width: number | null, height: number | null, kind: Probe['imageKind']): Probe {
  return { type: 'image', duration: null, maxDuration: null, width, height, hasAudio: false, fps: null, picture: null, imageKind: kind };
}

export async function probeFile(file: string): Promise<Probe> {
  const stat = await fsp.stat(file);
  if (stat.size === 0) throw bad('The file is empty');
  const start = await head(file);
  const brand = start.subarray(4, 12).toString('latin1');
  if (/^ftyp(heic|heix|hevc|mif1|msf1|heim|heis)/.test(brand)) return image(null, null, 'heic');
  if (/^ftyp(avif|avis)/.test(brand)) return image(null, null, 'sharp');
  const text = start.toString('utf8').trimStart();
  if (text.startsWith('<svg') || (text.startsWith('<?xml') && text.includes('<svg'))) return image(null, null, 'sharp');

  const r = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  if (r.code !== 0) throw unusable();
  let meta: any;
  try { meta = JSON.parse(r.stdout); } catch { throw unusable(); }
  const format = String(meta.format?.format_name ?? '');
  if (!format || BAD_FORMATS.test(format)) throw unusable();
  const streams: any[] = meta.streams ?? [];
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && s.width > 0 && s.height > 0);
  const a = streams.find((s) => s.codec_type === 'audio' && Number(s.channels) > 0);

  let videoScan = { first: 0, end: 0, count: 0 };
  if (v) videoScan = await scan(file, String(v.index));
  const still = v && !a && (IMAGE_FORMATS.test(format) || (format === 'gif' && videoScan.count <= 1));
  if (still) {
    if (!(await decodes(file, `0:${v.index}`, ['-frames:v', '1']))) throw unusable();
    return image(v.width, v.height, SHARP_CODECS.has(v.codec_name) ? 'sharp' : 'ffmpeg');
  }

  const videoOk = !!v && videoScan.count > 0 && (await decodes(file, `0:${v.index}`, ['-frames:v', '2']));
  const audioOk = !!a && (await decodes(file, `0:${a.index}`, ['-t', '1']));
  if (!videoOk && !audioOk) throw unusable();

  const origin = Number(meta.format?.start_time) || 0;
  const header = Number(meta.format?.duration) || 0;
  const audioScan = audioOk ? await scan(file, String(a.index)) : { first: 0, end: 0, count: 0 };
  const videoEnd = videoOk ? videoScan.end - origin : 0;
  const audioEnd = audioOk ? audioScan.end - origin : 0;
  const round = (x: number) => Math.round(x * 1000) / 1000;

  if (!videoOk) {
    const duration = audioEnd > 0 ? audioEnd : header;
    if (!(duration > 0)) throw unusable();
    return { type: 'audio', duration: round(duration), maxDuration: round(Math.max(duration, Math.min(header, duration + 0.1))), width: null, height: null, hasAudio: true, fps: null, picture: null };
  }

  const longest = Math.max(videoEnd, audioEnd);
  // Trust the packets over a header that promises more than the file holds.
  let duration = videoEnd > 0 ? (longest - videoEnd > 0.1 ? longest : videoEnd) : header;
  if (!(duration > 0)) duration = 0.04;

  const [sn, sd] = String(v.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  const sar = sn && sd ? sn / sd : 1;
  let width = Math.max(1, Math.round(v.width * sar));
  let height = v.height as number;
  const rotation = Number(v.side_data_list?.find((s: any) => s.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0);
  if (Math.abs(Math.round(rotation / 90)) % 2 === 1) [width, height] = [height, width];

  const [num, den] = String(v.avg_frame_rate ?? '0/0').split('/').map(Number);
  let fps = num && den ? num / den : 0;
  if (!(fps > 0 && fps < 1000)) {
    const [rn, rd] = String(v.r_frame_rate ?? '0/0').split('/').map(Number);
    fps = rn && rd ? rn / rd : 30;
  }

  const pix = String(v.pix_fmt ?? '');
  const rgb = /^(rgb|bgr|gbr|argb|abgr|rgba|bgra|pal8|monob|monow)/.test(pix);
  const trc = String(v.color_transfer ?? '');
  const hdr = trc === 'arib-std-b67' ? 'hlg' : trc === 'smpte2084' ? 'pq' : null;
  const space = String(v.color_space ?? '');
  let matrix: PictureInfo['matrix'] = null;
  if (!rgb) {
    if (space.startsWith('bt2020') || hdr) matrix = 'bt2020';
    else if (space === 'bt709') matrix = 'bt709';
    else if (space === 'bt470bg' || space === 'smpte170m') matrix = 'bt601';
    else matrix = v.width >= 1280 || v.height >= 720 ? 'bt709' : 'bt601';
  }
  const range = v.color_range === 'pc' || pix.startsWith('yuvj') ? 'pc' : 'tv';

  return {
    type: 'video',
    duration: round(duration),
    maxDuration: round(Math.max(duration, longest, Math.min(header, longest + 0.1))),
    width,
    height,
    hasAudio: audioOk,
    fps: Math.round(fps * 1000) / 1000,
    picture: { hdr, matrix, range, alpha: /^(yuva|rgba|bgra|argb|abgr|gbrap|ya|pal8)/.test(pix) },
  };
}
