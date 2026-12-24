// Works out what an uploaded file really is, and refuses files that cannot be used.

import { createInterface } from 'node:readline';
import { run, start } from './proc.ts';

export class Unusable extends Error {}

export interface VideoInfo {
  index: number;
  /** The file's own start time: the zero point for every timestamp read from it. */
  origin: number;
  fps: [number, number];
  frames: number;
  matrix: 'bt709' | 'smpte170m' | 'bt2020';
  range: 'tv' | 'pc';
  hdr: 'hlg' | 'pq' | null;
  alpha: boolean;
  /** Longest time one frame stays on screen (variable frame rate). */
  maxGap: number;
}

export interface Probe {
  type: 'video' | 'audio' | 'image';
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  audioIndex: number | null;
  origin: number;
  video: VideoInfo | null;
  alpha: boolean;
}

interface Stream {
  index: number;
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  sample_aspect_ratio?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  color_space?: string;
  color_transfer?: string;
  color_range?: string;
  channels?: number;
  disposition?: Record<string, number>;
  side_data_list?: { rotation?: number }[];
  tags?: Record<string, string>;
}

const IMAGE_FORMATS = /(^|,)(image2|[a-z0-9]+_pipe|gif|apng)(,|$)/;
const IMAGE_BRANDS = ['heic', 'heix', 'mif1', 'msf1', 'avif', 'avis', 'hevc', 'jpeg'];
const NOT_MEDIA = /(^|,)(tty|lrc|srt|ass|webvtt|subviewer|microdvd|mpsub|sami|ffmetadata|concat|hls|dash)(,|$)/;

function rate(s: string | undefined): number {
  if (!s) return 0;
  const [n, d] = s.split('/').map(Number);
  return d ? n! / d : n || 0;
}

export function chooseFps(avg: number, real: number): [number, number] {
  let f = avg > 0.5 && avg <= 240 ? avg : real;
  if (!(f > 0) || f > 1000) f = 30;
  for (const [n, d] of [[24000, 1001], [30000, 1001], [60000, 1001]] as const) {
    if (Math.abs(f - n / d) < 0.006) return [n, d];
  }
  let best = 0;
  for (const s of [24, 25, 30, 48, 50, 60]) {
    if (Math.abs(f - s) / s < 0.02 && (!best || Math.abs(f - s) < Math.abs(f - best))) best = s;
  }
  if (best) return [best, 1];
  if (f >= 60) return [60, 1];
  if (f < 1) return [1, 1];
  return Math.abs(f - Math.round(f)) < 0.01 ? [Math.round(f), 1] : [Math.round(f * 1000), 1000];
}

async function ffprobeJson(file: string): Promise<{ format: { format_name?: string; duration?: string; start_time?: string; probe_score?: number; tags?: Record<string, string> }; streams: Stream[] }> {
  const r = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], 120_000);
  if (r.code !== 0) throw new Unusable('This file is damaged or not a video, sound or image.');
  try {
    const j = JSON.parse(r.stdout.toString('utf8'));
    return { format: j.format ?? {}, streams: j.streams ?? [] };
  } catch {
    throw new Unusable('This file could not be read.');
  }
}

/** Read every packet header: the real length of the data, even if the file header lies. */
function scanPackets(file: string, videoIndex: number | null, audioIndex: number | null): Promise<{ end: number; maxGap: number }> {
  return new Promise((resolve, reject) => {
    const child = start('ffprobe', ['-v', 'error', '-show_entries', 'packet=stream_index,pts_time,dts_time,duration_time', '-of', 'compact=p=0', file], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let end = -Infinity;
    let durationSum = 0;
    const videoTimes: number[] = [];
    const lines = createInterface({ input: child.stdout! });
    lines.on('line', (line) => {
      const f: Record<string, string> = {};
      for (const part of line.split('|')) {
        const eq = part.indexOf('=');
        if (eq > 0) f[part.slice(0, eq)] = part.slice(eq + 1);
      }
      const index = Number(f.stream_index);
      if (index !== videoIndex && index !== audioIndex) return;
      let t = parseFloat(f.pts_time ?? '');
      if (!Number.isFinite(t)) t = parseFloat(f.dts_time ?? '');
      const d = parseFloat(f.duration_time ?? '') || 0;
      if (index === videoIndex || videoIndex === null) durationSum += d;
      if (Number.isFinite(t)) {
        end = Math.max(end, t + d);
        if (index === videoIndex) videoTimes.push(t);
      }
    });
    child.once('error', reject);
    lines.once('close', () => {
      videoTimes.sort((a, b) => a - b);
      let maxGap = 0;
      for (let i = 1; i < videoTimes.length; i++) maxGap = Math.max(maxGap, videoTimes[i]! - videoTimes[i - 1]!);
      resolve({ end: Number.isFinite(end) ? end : durationSum, maxGap });
    });
  });
}

/** Size, alpha and decodability of a still picture: decode it and look. */
async function decodeStill(file: string): Promise<{ width: number; height: number; alpha: boolean }> {
  const r = await run('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], 120_000);
  const png = r.stdout;
  if (r.code !== 0 || png.length < 33 || png.readUInt32BE(0) !== 0x89504e47) throw new Unusable('This image is damaged or in a format that cannot be read.');
  const colorType = png[25]!;
  const alpha = colorType === 4 || colorType === 6 || (colorType === 3 && png.includes('tRNS'));
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), alpha };
}

async function decodesVideo(file: string, index: number): Promise<boolean> {
  const r = await run('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', `0:${index}`, '-frames:v', '2', '-f', 'framecrc', '-'], 120_000);
  return r.stdout.toString().split('\n').some((l) => l && !l.startsWith('#'));
}

async function decodesAudio(file: string, index: number): Promise<boolean> {
  const r = await run('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', `0:${index}`, '-t', '1', '-f', 's16le', '-ac', '1', '-ar', '8000', '-'], 120_000);
  return r.stdout.length > 0;
}

export async function probeFile(file: string): Promise<Probe> {
  const { format, streams } = await ffprobeJson(file);
  const name = format.format_name ?? '';
  if (NOT_MEDIA.test(name)) throw new Unusable('This is a text file, not a video, sound or image.');
  if (streams.some((s) => s.codec_name === 'ansi')) throw new Unusable('This is a text file, not a video, sound or image.');

  let videos = streams.filter((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && (s.width ?? 0) > 0);
  const audios = streams.filter((s) => s.codec_type === 'audio' && (s.channels ?? 0) > 0);
  const brand = (format.tags?.major_brand ?? '').trim().toLowerCase();
  const stillFamily = IMAGE_FORMATS.test(name) || IMAGE_BRANDS.includes(brand);

  if (stillFamily && videos.length && !audios.length) {
    let animated = false;
    if (/(^|,)(gif|apng|webp_pipe)(,|$)/.test(name)) {
      const r = await run('ffprobe', ['-v', 'error', '-count_packets', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file], 120_000);
      animated = parseInt(r.stdout.toString(), 10) > 1;
    }
    if (!animated) {
      const still = await decodeStill(file);
      return { type: 'image', duration: null, width: still.width, height: still.height, hasAudio: false, audioIndex: null, origin: 0, video: null, alpha: still.alpha };
    }
  }

  // Cover art that is not flagged as such.
  if (audios.length && videos.length && videos.every((v) => ['mjpeg', 'png', 'bmp', 'gif'].includes(v.codec_name ?? '') && rate(v.avg_frame_rate) === 0)) videos = [];

  const video = videos[0];
  let audio: Stream | undefined = audios[0];
  if (!video && !audio) throw new Unusable('There is no picture or sound in this file.');
  if (video && !(await decodesVideo(file, video.index))) throw new Unusable('The video in this file is damaged and cannot be decoded.');
  if (audio && !(await decodesAudio(file, audio.index))) {
    if (!video) throw new Unusable('The sound in this file is damaged and cannot be decoded.');
    audio = undefined;
  }
  if (!video && (format.probe_score ?? 100) < 25) throw new Unusable('This file is not a recognised sound or video format.');

  const start_ = parseFloat(format.start_time ?? '') || 0;
  const headerDuration = parseFloat(format.duration ?? '');
  const packets = await scanPackets(file, video?.index ?? null, audio?.index ?? null);
  const scanned = packets.end - start_;
  let duration = headerDuration;
  if (!(headerDuration > 0) || (scanned > 0 && Math.abs(headerDuration - scanned) > 0.6)) duration = scanned;
  if (!(duration > 0.001)) {
    if (!video) throw new Unusable('This file has no playable length.');
    duration = 1 / (rate(video.r_frame_rate) || 30);
  }
  duration = Math.round(duration * 1e6) / 1e6;

  if (!video) {
    return { type: 'audio', duration, width: null, height: null, hasAudio: true, audioIndex: audio!.index, origin: start_, video: null, alpha: false };
  }

  let width = video.width!;
  let height = video.height!;
  const sar = /^(\d+):(\d+)$/.exec(video.sample_aspect_ratio ?? '');
  if (sar && +sar[1]! > 0 && +sar[2]! > 0) width = Math.max(1, Math.round((width * +sar[1]!) / +sar[2]!));
  const rotation = video.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? Number(video.tags?.rotate ?? 0);
  if (Math.abs(Math.round(rotation / 90)) % 2 === 1) [width, height] = [height, width];

  // With a variable frame rate (screen recordings, some phones) the average would drop frames
  // from the fast passages, so take the fastest rate the file really uses.
  const average = rate(video.avg_frame_rate);
  const fastest = rate(video.r_frame_rate);
  const variable = average > 0 && packets.maxGap > 1.6 / average;
  const fps = variable && fastest > average * 1.05 && fastest <= 61 ? chooseFps(fastest, fastest) : chooseFps(average, fastest);
  const pix = video.pix_fmt ?? '';
  const transfer = video.color_transfer ?? '';
  const space = video.color_space ?? '';
  const matrix = space === 'bt709' ? 'bt709' : space.startsWith('bt2020') ? 'bt2020' : space === 'smpte170m' || space === 'bt470bg' || space === 'bt470m' ? 'smpte170m' : Math.min(video.width!, video.height!) >= 720 ? 'bt709' : 'smpte170m';
  const alpha = /^(rgba|bgra|argb|abgr|yuva|gbrap|pal8|ya)/.test(pix);
  return {
    type: 'video',
    duration,
    width,
    height,
    hasAudio: !!audio,
    audioIndex: audio?.index ?? null,
    origin: start_,
    alpha,
    video: {
      index: video.index,
      origin: start_,
      fps,
      frames: Math.max(1, Math.ceil((duration * fps[0]) / fps[1] - 0.05)),
      matrix,
      range: video.color_range === 'pc' || pix.startsWith('yuvj') ? 'pc' : 'tv',
      hdr: transfer === 'arib-std-b67' ? 'hlg' : transfer === 'smpte2084' ? 'pq' : null,
      alpha,
      maxGap: packets.maxGap,
    },
  };
}
