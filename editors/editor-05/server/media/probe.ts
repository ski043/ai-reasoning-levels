import type { MediaDetails, MediaType } from '../../shared/model/types.ts';
import { run, SAFE } from '../ffmpeg.ts';
import { prepareImage } from './image.ts';

/** Finds out what an uploaded file is, and whether it really can be played. */

export interface VideoSource {
  index: number;
  codec: string;
  /** Decoder to use instead of the usual one. */
  decoder?: string;
  hdr: 'hlg' | 'pq' | null;
  alpha: boolean;
  interlaced: boolean;
  /** Matrix for files that do not say which one they use. */
  matrix: string | null;
  /** Pixels of a picture, for videos of a kind that graphics chips can decode. */
  chip?: number;
}

export interface SourceInfo {
  video: VideoSource | null;
  audio: { index: number; channels: number; rate: number } | null;
  /** The container has no reliable index, so a clean copy is made for reading. */
  copy: boolean;
  /** A photo that is stored in pieces. */
  tiled?: boolean;
}

export interface Probed {
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  details: MediaDetails;
  source: SourceInfo;
}

export class UnusableFile extends Error {}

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
  duration?: string;
  nb_frames?: string;
  channels?: number;
  sample_rate?: string;
  field_order?: string;
  color_transfer?: string;
  color_space?: string;
  disposition?: Record<string, number>;
  side_data_list?: { rotation?: number }[];
  tags?: Record<string, string>;
}

interface ProbeOutput {
  streams?: Stream[];
  stream_groups?: { type?: string; width?: number; height?: number }[];
  format?: { format_name?: string; duration?: string; tags?: Record<string, string> };
}

const STILL_FORMATS = /^(image2|[a-z0-9]+_pipe|ico)$/;
const STILL_BRANDS = /^(heic|heix|heim|heis|mif1|avif|jpeg|j2ki)$/;
const NO_INDEX = /^(mpegts|mpeg|mpegvideo|flv|asf|avi|h264|hevc|m4v|av1|obu|ivf|dv|rm|ogg|mjpeg)$/;

export const ratio = (text: string | undefined): { num: number; den: number } | null => {
  const m = /^(\d+)[/:](\d+)$/.exec(text ?? '');
  if (!m || !Number(m[1]) || !Number(m[2])) return null;
  return { num: Number(m[1]), den: Number(m[2]) };
};

const COMMON_RATES = [[24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [48, 1], [50, 1], [60000, 1001], [60, 1], [120, 1], [240, 1]];

/** A steady frame rate that shows every picture of the file. */
export function gridRate(real: string | undefined, average: string | undefined): { num: number; den: number } {
  const r = ratio(real);
  const a = ratio(average);
  const rv = r ? r.num / r.den : 0;
  const av = a ? a.num / a.den : 0;
  const tidy = (rate: { num: number; den: number }) => {
    const v = rate.num / rate.den;
    const known = COMMON_RATES.find(([n, d]) => Math.abs(n / d - v) < 0.004);
    if (known) return { num: known[0], den: known[1] };
    return Math.abs(v - Math.round(v)) < 0.004 ? { num: Math.round(v), den: 1 } : { num: Math.round(v * 1000), den: 1000 };
  };
  if (!rv && !av) return { num: 30, den: 1 };
  if (rv >= 1 && rv <= 500 && (!av || Math.abs(rv - av) / rv < 0.03)) return tidy(r!);
  if (rv >= 1 && rv <= 61 && rv >= av) return tidy(r!);
  if (!av) return { num: 30, den: 1 };
  const next = COMMON_RATES.find(([n, d]) => n / d >= av * 0.985) ?? [240, 1];
  return { num: next[0], den: next[1] };
}

async function inspect(file: string): Promise<ProbeOutput & { guessed: boolean }> {
  const result = await run('ffprobe', ['-v', 'warning', ...SAFE, '-show_format', '-show_streams', '-show_stream_groups', '-of', 'json', file], { timeout: 60000 });
  if (result.code !== 0) throw new UnusableFile('This file is damaged, or it is not a video, sound or image.');
  return { ...(JSON.parse(result.stdout.toString()) as ProbeOutput), guessed: /Estimating duration/i.test(result.stderr) };
}

const inputOf = (file: string, video: VideoSource | null): string[] => [...SAFE, ...(video?.decoder ? ['-c:v', video.decoder] : []), '-i', file];

/** Number of bytes that come out when a small piece is decoded. */
async function decodes(file: string, args: string[], before: string[] = []): Promise<number> {
  let bytes = 0;
  await run('ffmpeg', ['-nostdin', '-v', 'error', ...before, ...SAFE, '-i', file, ...args, 'pipe:1'], { timeout: 60000, onStdout: (c) => { bytes += c.length; } });
  return bytes;
}

/** Where the last readable packet ends. Used when a file has no length, or a wrong one. */
async function measuredEnd(file: string, stream: number): Promise<number> {
  let tail = '';
  let end = 0;
  const read = (text: string) => {
    for (const line of text.split('\n')) {
      const [pts, duration] = line.split(',').map(Number);
      if (Number.isFinite(pts)) end = Math.max(end, pts + (Number.isFinite(duration) ? duration : 0));
    }
  };
  await run('ffprobe', ['-v', 'error', ...SAFE, '-select_streams', String(stream), '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', file], {
    timeout: 300000,
    onStdout: (chunk) => {
      tail += chunk.toString();
      const cut = tail.lastIndexOf('\n');
      if (cut < 0) return;
      read(tail.slice(0, cut));
      tail = tail.slice(cut + 1);
    },
  });
  read(tail);
  const start = await run('ffprobe', ['-v', 'error', ...SAFE, '-show_entries', 'format=start_time', '-of', 'csv=p=0', file], { timeout: 60000 });
  return Math.max(0, end - (Number.parseFloat(start.stdout.toString()) || 0));
}

/**
 * Files without a colour matrix: cameras use BT.709 for HD, but ffmpeg writes
 * BT.601 at any size when it is fed with RGB, and that is how such files arise.
 */
function missingMatrix(s: Stream): string | null {
  if (s.color_space && s.color_space !== 'unknown') return null;
  if (/^Lavc/.test(s.tags?.encoder ?? s.tags?.ENCODER ?? '')) return 'smpte170m';
  return s.width! >= 1280 || s.height! > 576 ? 'bt709' : 'smpte170m';
}

/** Pixels of a picture if graphics chips can decode this kind of video. */
function chipSize(s: Stream, video: VideoSource): number | undefined {
  const kinds: Record<string, RegExp> = { h264: /^yuvj?420p$/, hevc: /^yuvj?420p(10le)?$/ };
  const suits = !video.interlaced && !video.decoder && !!kinds[s.codec_name ?? '']?.test(s.pix_fmt ?? '');
  return suits ? s.width! * s.height! : undefined;
}

const seconds = (text: string | undefined): number => {
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : 0;
};
const tidyTime = (t: number): number => Math.round(t * 1e6) / 1e6;

export async function probeFile(file: string, size: number, imageDir: string): Promise<Probed> {
  if (size === 0) throw new UnusableFile('The file is empty.');
  const info = await inspect(file);
  const streams = info.streams ?? [];
  const names = (info.format?.format_name ?? '').split(',');
  const format = names[0] ?? '';
  const brand = (info.format?.tags?.major_brand ?? '').trim();
  const pictures = streams.filter((s) => s.codec_type === 'video' && !s.disposition?.attached_pic && !s.disposition?.timed_thumbnails && (s.width ?? 0) > 0);
  const picture = pictures.sort((a, b) => (b.disposition?.default ?? 0) - (a.disposition?.default ?? 0) || b.width! * b.height! - a.width! * a.height!)[0];
  const sounds = streams.filter((s) => s.codec_type === 'audio' && (s.channels ?? 0) > 0);
  const sound = sounds.find((s) => s.disposition?.default) ?? sounds[0];
  const details: MediaDetails = { size, createdAt: Date.now(), container: format || undefined };

  const tiled = (info.stream_groups ?? []).some((g) => /tile/i.test(g.type ?? ''));
  const oneFrame = Number(picture?.nb_frames) === 1;
  const isStill = !!picture && !sound && (STILL_FORMATS.test(format) || STILL_BRANDS.test(brand) || tiled || ((format === 'gif' || format === 'apng') && oneFrame));
  if (isStill) return probeImage(file, details, picture, tiled, imageDir);

  let video: VideoSource | null = null;
  if (picture) {
    const alphaTag = picture.tags?.alpha_mode === '1' || picture.tags?.ALPHA_MODE === '1';
    const decoder = alphaTag && picture.codec_name === 'vp9' ? 'libvpx-vp9' : alphaTag && picture.codec_name === 'vp8' ? 'libvpx' : undefined;
    video = {
      index: picture.index,
      codec: picture.codec_name ?? '',
      ...(decoder ? { decoder } : {}),
      hdr: picture.color_transfer === 'arib-std-b67' ? 'hlg' : picture.color_transfer === 'smpte2084' ? 'pq' : null,
      alpha: alphaTag || /^(yuva|rgba|bgra|argb|abgr|gbrap|ya8|ya16)/.test(picture.pix_fmt ?? ''),
      interlaced: /^(tt|bb|tb|bt)$/.test(picture.field_order ?? ''),
      matrix: missingMatrix(picture),
    };
    video.chip = chipSize(picture, video);
    // One real picture has to come out, whatever the file claims.
    const bytes = await decodes(file, ['-map', `0:${picture.index}`, '-frames:v', '1', '-vf', 'scale=16:16', '-f', 'rawvideo', '-pix_fmt', 'gray']);
    if (bytes < 256) video = null;
  }
  let audio: SourceInfo['audio'] = null;
  if (sound) {
    const bytes = await decodes(file, ['-map', `0:${sound.index}`, '-t', '2', '-ac', '1', '-ar', '8000', '-f', 's16le']);
    if (bytes > 0) audio = { index: sound.index, channels: sound.channels!, rate: Number(sound.sample_rate) || 48000 };
  }
  if (!video && !audio) {
    if (streams.some((s) => s.codec_type === 'subtitle')) throw new UnusableFile('This is a subtitle file. Import it in the Captions panel instead.');
    throw new UnusableFile('Nothing in this file can be played. It may be damaged or incomplete.');
  }

  const main = video ? picture! : sound!;
  const rawStream = info.guessed || !info.format?.duration || format === 'aac' || format === 'h264' || format === 'hevc' || format === 'm4v';
  let duration = seconds(info.format?.duration) || seconds(main.duration);
  if (rawStream || !duration) duration = (await measuredEnd(file, main.index)) || duration;
  if (video && duration > 0 && !(await reaches(file, video, duration))) {
    // The end is missing, for example after an interrupted copy. Keep what is there.
    const real = await measuredEnd(file, main.index);
    if (real > 0) duration = Math.min(duration, real);
  }
  details.audioCodec = audio ? sound!.codec_name : undefined;
  details.channels = audio?.channels;
  details.sampleRate = audio?.rate;
  const source: SourceInfo = { video, audio, copy: names.some((n) => NO_INDEX.test(n)) || !seconds(info.format?.duration) };

  if (!video) {
    if (!(duration > 0.0005)) throw new UnusableFile('This sound has no length.');
    return { type: 'audio', duration: tidyTime(duration), width: null, height: null, hasAudio: true, details, source };
  }

  const rate = gridRate(picture!.r_frame_rate, picture!.avg_frame_rate);
  const fps = rate.num / rate.den;
  if (!(duration > 0)) duration = 1 / fps;
  const { width, height, rotation } = shownSize(picture!);
  details.videoCodec = picture!.codec_name;
  details.fpsNum = rate.num;
  details.fpsDen = rate.den;
  details.frames = Math.max(1, Math.round((seconds(picture!.duration) && seconds(picture!.duration) < duration ? seconds(picture!.duration) : duration) * fps));
  details.alpha = video.alpha || undefined;
  details.hdr = video.hdr;
  details.rotation = rotation || undefined;
  details.animated = format === 'gif' || format === 'apng' || undefined;
  return { type: 'video', duration: tidyTime(duration), width, height, hasAudio: !!audio, details, source };
}

/** Size as people see it: pixel shape first, then the stored rotation. */
function shownSize(s: Stream): { width: number; height: number; rotation: number } {
  const sar = ratio(s.sample_aspect_ratio);
  const wide = Math.max(1, Math.round(s.width! * (sar ? sar.num / sar.den : 1)));
  const rotation = Math.round(s.side_data_list?.find((d) => typeof d.rotation === 'number')?.rotation ?? 0);
  const turned = Math.abs(rotation) % 180 === 90;
  return { width: turned ? s.height! : wide, height: turned ? wide : s.height!, rotation };
}

async function reaches(file: string, video: VideoSource, duration: number): Promise<boolean> {
  const from = Math.max(0, duration - 2.5);
  const bytes = await decodes(file, ['-map', `0:${video.index}`, '-frames:v', '1', '-vf', 'scale=16:16', '-f', 'rawvideo', '-pix_fmt', 'gray'], ['-noaccurate_seek', '-ss', from.toFixed(3)]);
  return bytes >= 256;
}

async function probeImage(file: string, details: MediaDetails, picture: Stream, tiled: boolean, dir: string): Promise<Probed> {
  const alpha = /^(yuva|rgba|bgra|argb|abgr|gbrap|ya8|ya16|pal8)/.test(picture.pix_fmt ?? '');
  let size: { width: number; height: number };
  try {
    size = await prepareImage(file, dir, alpha, tiled);
  } catch {
    throw new UnusableFile('This image cannot be read. It may be damaged, or use a format we do not know.');
  }
  details.videoCodec = picture.codec_name;
  details.alpha = alpha || undefined;
  return {
    type: 'image', duration: null, ...size, hasAudio: false, details,
    source: { video: { index: picture.index, codec: picture.codec_name ?? '', hdr: null, alpha, interlaced: false, matrix: null }, audio: null, copy: false, tiled: tiled || undefined },
  };
}

export { inputOf };
