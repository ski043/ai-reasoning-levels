// Decides what an uploaded file is (video, sound or picture), proves that it can really be
// decoded, and fills in the MediaMeta that preview and export are built on (see conform.ts).
import { createInterface } from 'node:readline';
import { run, spawnTracked } from '../ffmpeg.ts';
import { HttpError } from '../http.ts';
import { conformRate } from './conform.ts';
import type { AudioMeta, MediaMeta, VideoMeta } from './conform.ts';
import { frameTiming } from './rate.ts';
import type { Timing } from './rate.ts';
import type { Sniffed } from './probe-sniff.ts';

export class MediaError extends HttpError {
  constructor(message: string) {
    super(400, message);
  }
}

const UNUSABLE = 'This file is not a video, sound or image that can be used.';
const DAMAGED = 'This file is damaged and cannot be decoded.';
const CUT_OFF = 'This file is incomplete: it looks cut off. Try copying or downloading it again.';
const MAX_SIDE = 16384;
const DECODE_TIMEOUT = 90_000;

/** how to turn a picture ffmpeg cannot read in one go into a plain PNG */
export interface StillSource {
  /** tile grid index, for the big pictures of phone cameras (HEIC, AVIF) */
  group: number | null;
  stream: number;
  alpha: boolean;
}

export interface Probed {
  type: 'video' | 'audio' | 'image';
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  fps: number | null;
  meta: MediaMeta;
  ext: string;
  mime: string;
  /** set when conform.ts must be given a decoded copy instead of the original */
  still: StillSource | null;
  /** stream of an embedded cover picture, used as the thumbnail of sounds */
  cover: number | null;
}

interface Stream {
  index: number;
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  sample_aspect_ratio?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  color_space?: string;
  color_range?: string;
  color_transfer?: string;
  duration?: string;
  channels?: number;
  disposition?: Record<string, number>;
  side_data_list?: { rotation?: number }[];
  tags?: Record<string, string>;
}

interface Info {
  streams: Stream[];
  format: { format_name?: string; duration?: string; start_time?: string };
  stream_groups?: { index: number; type?: string; disposition?: Record<string, number>; components?: { width?: number; height?: number }[]; streams?: Stream[] }[];
}

// ---------------------------------------------------------------- ffprobe

const num = (s: string | undefined): number | null => {
  const n = s === undefined ? NaN : Number(s);
  return Number.isFinite(n) ? n : null;
};

function ratio(s: string | undefined): number {
  const [a, b] = (s ?? '').split(/[/:]/).map(Number);
  const v = b === undefined ? a : a / b;
  return Number.isFinite(v) && v > 0 ? v : 0;
}

async function ffprobe(file: string, heif: boolean, signal?: AbortSignal): Promise<Info> {
  const r = await run('ffprobe', [
    '-v', 'error', '-protocol_whitelist', 'file,pipe', '-of', 'json', '-show_format', '-show_streams',
    ...(heif ? ['-show_stream_groups'] : []), file,
  ], { signal, timeoutMs: DECODE_TIMEOUT });
  if (r.code !== 0) throw new MediaError(/moov atom not found/.test(r.stderr) ? 'This file is incomplete: it looks cut off.' : UNUSABLE);
  try {
    const info = JSON.parse(r.stdout.toString()) as Info;
    if (!info.streams?.length || !info.format) throw new Error('empty');
    return info;
  } catch {
    throw new MediaError(UNUSABLE);
  }
}

export interface Scan {
  packets: number;
  /** total size of the packets */
  bytes: number;
  first: number;
  /** end of the last packet */
  end: number;
  /** timestamps of the packets (up to a million: hours of film), for the frame rate */
  times: number[];
}

/** walks every packet without decoding: real frame counts and durations */
export function scanPackets(file: string, signal?: AbortSignal): Promise<Map<number, Scan>> {
  return new Promise((resolve, reject) => {
    const child = spawnTracked('ffprobe', [
      '-v', 'error', '-protocol_whitelist', 'file,pipe', '-of', 'compact=p=0',
      '-show_entries', 'packet=stream_index,pts_time,dts_time,duration_time,size,flags', file,
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    const scans = new Map<number, Scan & { step: number; last: number; maxStart: number }>();
    const kill = () => child.kill('SIGKILL');
    const timer = setTimeout(kill, 180_000);
    signal?.addEventListener('abort', kill, { once: true });
    createInterface({ input: child.stdout!, crlfDelay: Infinity }).on('line', (line) => {
      const f: Record<string, string> = {};
      for (const part of line.split('|')) {
        const eq = part.indexOf('=');
        if (eq > 0) f[part.slice(0, eq)] = part.slice(eq + 1);
      }
      if (f.stream_index === undefined || f.flags?.includes('D')) return;
      const index = Number(f.stream_index);
      let s = scans.get(index);
      if (!s) scans.set(index, (s = { packets: 0, bytes: 0, first: Infinity, end: -Infinity, times: [], step: 0, last: NaN, maxStart: -Infinity }));
      s.packets++;
      s.bytes += num(f.size) ?? 0;
      const t = num(f.pts_time) ?? num(f.dts_time);
      const d = num(f.duration_time) ?? 0;
      // a packet without a time of its own (the last of an MPEG stream) follows the one before
      if (t === null) {
        if (Number.isFinite(s.end)) s.end += d;
        return;
      }
      s.first = Math.min(s.first, t);
      s.maxStart = Math.max(s.maxStart, t);
      s.end = Math.max(s.end, t + d);
      if (t > s.last) s.step = t - s.last;
      s.last = t;
      if (s.times.length < 1_000_000) s.times.push(t);
    });
    child.on('error', reject);
    child.on('close', () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', kill);
      if (signal?.aborted) return reject(new Error('aborted'));
      for (const s of scans.values()) {
        // the last packet often has no duration of its own
        if (s.end <= s.maxStart) s.end = s.maxStart + Math.min(s.step, 1);
        if (!Number.isFinite(s.first)) s.first = 0;
        if (!Number.isFinite(s.end)) s.end = 0;
      }
      resolve(scans);
    });
  });
}

// ---------------------------------------------------------------- decoding

interface Decoded {
  code: number;
  frames: number;
  width: number;
  height: number;
  /** time of the first picture, measured from the seek point */
  firstTime: number;
  /** lines in which a decoder complains */
  complaints: number;
  /** ffmpeg itself gave up: most of what it was fed could not be decoded */
  failed: boolean;
  colorRange?: string;
  colorSpace?: string;
  log: string;
}

/** decodes `count` pictures and reports their size after ffmpeg has turned them upright */
async function decodePictures(file: string, o: { stream: number; group?: number | null; count: number; seek?: number; strict?: boolean; signal?: AbortSignal }): Promise<Decoded> {
  let log = '';
  const select = o.group !== undefined && o.group !== null
    ? ['-filter_complex', `[0:g:${o.group}]showinfo[o]`, '-map', '[o]']
    : ['-map', `0:${o.stream}`, '-vf', 'showinfo'];
  const r = await run('ffmpeg', [
    '-hide_banner', '-nostdin', '-nostats', '-loglevel', 'info', '-protocol_whitelist', 'file,pipe',
    ...(o.strict ? ['-err_detect', 'explode'] : []), ...(o.seek ? ['-ss', o.seek.toFixed(3)] : []), '-i', file,
    ...select, '-an', '-sn', '-dn', '-frames:v', String(o.count), '-f', 'null', '-',
  ], {
    signal: o.signal, timeoutMs: DECODE_TIMEOUT,
    onStderr: (s) => {
      if (log.length < 400_000) log += s;
    },
  });
  const shown = [...log.matchAll(/Parsed_showinfo[^\]]*\] n:\s*\d+ .*? s:(\d+)x(\d+)/g)];
  const color = log.match(/Parsed_showinfo[^\]]*\] color_range:(\S+) color_space:(\S+)/);
  const firstTime = Number(log.match(/Parsed_showinfo[^\]]*\] n:\s*0 pts:\s*\S+ pts_time:(\S+)/)?.[1] ?? 0);
  const complaints = log.split('\n').filter((l) => l.startsWith('[') && !l.startsWith('[Parsed_') && /invalid|error|corrupt|partial file|concealing/i.test(l)).length;
  return {
    code: r.code, frames: shown.length, width: Number(shown[0]?.[1] ?? 0), height: Number(shown[0]?.[2] ?? 0),
    colorRange: color?.[1], colorSpace: color?.[2], log, firstTime, complaints,
    failed: /Decode error rate \S+ exceeds maximum/.test(r.stderr),
  };
}

async function decodeSound(file: string, stream: number, signal?: AbortSignal): Promise<boolean> {
  const r = await run('ffmpeg', [
    '-hide_banner', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-i', file,
    '-map', `0:${stream}`, '-vn', '-sn', '-dn', '-frames:a', '120', '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1',
  ], { signal, timeoutMs: DECODE_TIMEOUT });
  return r.code === 0 && r.stdout.length > 0;
}

/** a still picture must decode without a single broken block */
async function decodeStill(file: string, stream: number, group: number | null, signal?: AbortSignal): Promise<Decoded> {
  const o = { stream, group, count: 1, signal };
  let d = await decodePictures(file, { ...o, strict: true });
  if (d.code !== 0 || d.frames < 1) {
    // strict mode also trips over harmless oddities in camera metadata
    d = await decodePictures(file, o);
    if (/error y=\d+|bad vlc|error dc|Decode error rate|decode_slice_header error|concealing \d+/i.test(d.log)) throw new MediaError(DAMAGED);
  }
  if (d.code !== 0 || d.frames < 1 || !d.width) throw new MediaError(DAMAGED);
  checkSize(d.width, d.height);
  return d;
}

function checkSize(width: number, height: number): void {
  if (!(width >= 1 && height >= 1)) throw new MediaError(UNUSABLE);
  if (width > MAX_SIDE || height > MAX_SIDE) throw new MediaError(`This picture is too large (${width} × ${height}). The limit is ${MAX_SIDE} pixels per side.`);
}

// ---------------------------------------------------------------- metadata

const RGB = /^(rgb|bgr|gbr|argb|abgr|0rgb|0bgr|pal8|mono|gray|ya8|ya16|xyz)/;
const ALPHA = /^(rgba|bgra|argb|abgr|yuva|gbrap|ya8|ya16|ayuv|vuya|pal8)/;

function videoMeta(s: Stream, decoded: Decoded, rate: { rate: string; fps: number; shift?: [number, number][] }): VideoMeta {
  const codedW = s.width || decoded.width, codedH = s.height || decoded.height;
  const rotation = s.side_data_list?.find((d) => typeof d.rotation === 'number')?.rotation;
  const turned = rotation !== undefined
    ? Math.abs((((rotation % 180) + 180) % 180) - 90) < 1
    : decoded.width === codedH && decoded.height === codedW && codedW !== codedH;
  let sar = ratio(s.sample_aspect_ratio) || 1;
  if (sar < 0.1 || sar > 10) sar = 1;
  let width = Math.max(1, Math.round(codedW * sar)), height = codedH;
  if (turned) [width, height] = [height, width];
  checkSize(width, height);
  const pix = s.pix_fmt ?? '';
  const space = s.color_space && s.color_space !== 'unknown' ? s.color_space : decoded.colorSpace;
  const range = s.color_range && s.color_range !== 'unknown' ? s.color_range : decoded.colorRange;
  const hdr = s.color_transfer === 'arib-std-b67' ? 'hlg' : s.color_transfer === 'smpte2084' ? 'pq' : null;
  const matrix = space?.startsWith('bt2020') ? 'bt2020'
    : space === 'bt709' ? 'bt709'
      : space === 'bt470bg' || space === 'smpte170m' ? 'bt601'
        : hdr ? 'bt2020' : codedW >= 1280 || codedH >= 720 ? 'bt709' : 'bt601';
  return {
    index: s.index, codec: s.codec_name ?? 'unknown', width, height, rate: rate.rate, fps: rate.fps, matrix,
    // RGB sources have no "TV range" to expand
    fullRange: range === 'pc' || pix.startsWith('yuvj') || (range !== 'tv' && RGB.test(pix)),
    hdr, hasAlpha: ALPHA.test(pix),
    ...(rate.shift?.length ? { shift: rate.shift } : {}),
  };
}

function frameRate(s: Stream, scan: Scan, startTime: number): Timing {
  const usable = (v: number) => v > 0.2 && v <= 240;
  const span = scan.end - scan.first;
  const measured = span > 0 ? scan.packets / span : 0;
  const avg = ratio(s.avg_frame_rate), real = ratio(s.r_frame_rate);
  const average = usable(avg) ? avg : usable(measured) ? measured : usable(real) ? real : 30;
  return frameTiming(scan.times, average, startTime);
}

const MIME: Record<string, [string, string]> = {
  // extension: [with picture, sound only]
  mp4: ['video/mp4', 'audio/mp4'], mov: ['video/quicktime', 'audio/mp4'], m4a: ['audio/mp4', 'audio/mp4'],
  '3gp': ['video/3gpp', 'audio/3gpp'], webm: ['video/webm', 'audio/webm'], mkv: ['video/x-matroska', 'audio/x-matroska'],
  avi: ['video/x-msvideo', 'audio/x-msvideo'], ts: ['video/mp2t', 'audio/mp2t'], mpg: ['video/mpeg', 'audio/mpeg'],
  flv: ['video/x-flv', 'audio/x-flv'], wmv: ['video/x-ms-wmv', 'audio/x-ms-wma'], wma: ['audio/x-ms-wma', 'audio/x-ms-wma'],
  ogg: ['video/ogg', 'audio/ogg'], opus: ['audio/ogg', 'audio/ogg'], wav: ['audio/wav', 'audio/wav'],
  aiff: ['audio/aiff', 'audio/aiff'], caf: ['audio/x-caf', 'audio/x-caf'], flac: ['audio/flac', 'audio/flac'],
  mp3: ['audio/mpeg', 'audio/mpeg'], aac: ['audio/aac', 'audio/aac'], amr: ['audio/amr', 'audio/amr'],
  jpg: ['image/jpeg', 'image/jpeg'], png: ['image/png', 'image/png'], apng: ['image/apng', 'image/apng'],
  gif: ['image/gif', 'image/gif'], webp: ['image/webp', 'image/webp'], bmp: ['image/bmp', 'image/bmp'],
  tiff: ['image/tiff', 'image/tiff'], heic: ['image/heic', 'image/heic'], avif: ['image/avif', 'image/avif'],
};

export const mimeFor = (ext: string, hasPicture: boolean): string => MIME[ext]?.[hasPicture ? 0 : 1] ?? 'application/octet-stream';

/** the extension the stored file gets, so that ffmpeg reads it the way it was probed */
export function extensionFor(s: Sniffed, head: string): string {
  if (s.kind === 'isobmff') {
    const major = s.brands[0] ?? '';
    if (major.startsWith('avi')) return 'avif';
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'msf1'].includes(major)) return 'heic';
    if (major === 'mif1') return s.brands.includes('avif') ? 'avif' : 'heic';
    if (major.startsWith('M4A') || major.startsWith('M4B')) return 'm4a';
    if (major.startsWith('3g')) return '3gp';
    if (major === 'qt  ' || !s.brands.length) return 'mov';
    return 'mp4';
  }
  const by: Partial<Record<Sniffed['kind'], string>> = { jpeg: 'jpg', mpegts: 'ts', mpegps: 'mpg', asf: 'wmv', matroska: head.includes('webm') ? 'webm' : 'mkv' };
  return by[s.kind] ?? s.kind;
}

// ---------------------------------------------------------------- the decision

const MAX_TRACKS = 16;

function trackMeta(s: Stream): AudioMeta {
  // containers fill in a handler name of their own when the track has none
  const name = s.tags?.title ?? (/handler|^iso |^core media|^bento4/i.test(s.tags?.handler_name ?? '') ? undefined : s.tags?.handler_name);
  return { index: s.index, codec: s.codec_name!, ...(s.channels ? { channels: s.channels } : {}), ...(name?.trim() ? { title: name.trim() } : {}) };
}

const isPicture = (s: Stream) => s.codec_type === 'video' && !s.disposition?.attached_pic && !s.disposition?.timed_thumbnails;
const area = (s: { width?: number; height?: number }) => (s.width ?? 0) * (s.height ?? 0);
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function still(base: { ext: string; meta: MediaMeta }, width: number, height: number, source: StillSource | null): Probed {
  return {
    type: 'image', duration: null, width, height, hasAudio: false, fps: null,
    meta: base.meta, ext: base.ext, mime: mimeFor(base.ext, true), still: source, cover: null,
  };
}

function stillMeta(s: Stream, decoded: Decoded, width: number, height: number): MediaMeta {
  const video = videoMeta({ ...s, side_data_list: undefined, sample_aspect_ratio: undefined, width, height }, decoded, conformRate(30));
  return { startTime: 0, duration: null, audio: null, video: { ...video, width, height } };
}

export async function probeMedia(file: string, sniffed: Sniffed, ext: string, signal?: AbortSignal): Promise<Probed> {
  if (sniffed.truncated) throw new MediaError(CUT_OFF);
  if (sniffed.damaged) throw new MediaError(DAMAGED);
  const heif = sniffed.kind === 'isobmff';
  const info = await ffprobe(file, heif, signal);
  const format = info.format.format_name ?? '';

  // ---- HEIC and AVIF photos: the primary picture, assembled from its tiles
  if (sniffed.heifStill) {
    const grids = (info.stream_groups ?? []).filter((g) => g.type === 'Tile Grid');
    const grid = grids.find((g) => g.disposition?.default) ?? grids.sort((a, b) => area(b.components?.[0] ?? {}) - area(a.components?.[0] ?? {}))[0];
    const pictures = info.streams.filter(isPicture);
    const s = grid?.streams?.[0] ?? pictures.find((p) => p.disposition?.default) ?? pictures.sort((a, b) => area(b) - area(a))[0];
    if (!s) throw new MediaError(UNUSABLE);
    const group = grid ? grid.index : null;
    const d = await decodeStill(file, s.index, group, signal);
    const alpha = ALPHA.test(s.pix_fmt ?? '');
    const meta = stillMeta({ ...s, index: 0, pix_fmt: alpha ? 'rgba' : 'rgb24', color_space: 'gbr', color_range: 'pc' }, d, d.width, d.height);
    return still({ ext, meta }, d.width, d.height, { group, stream: s.index, alpha });
  }

  const scans = await scanPackets(file, signal);
  const pictures = info.streams.filter((s) => isPicture(s) && s.codec_name && (scans.get(s.index)?.packets ?? 0) > 0);
  // a moving picture before a single one (an animated AVIF also holds a still), then the default
  const moving = (s: Stream) => (scans.get(s.index)!.packets > 1 ? 1 : 0);
  const video = [...pictures].sort((a, b) => moving(b) - moving(a) || (b.disposition?.default ?? 0) - (a.disposition?.default ?? 0) || area(b) - area(a))[0];
  const cover = info.streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic)?.index ?? null;
  const frames = video ? scans.get(video.index)!.packets : 0;

  // ---- pictures, unless they move
  if (['jpeg', 'png', 'gif', 'webp', 'bmp', 'tiff'].includes(sniffed.kind) && !(frames > 1 && (format === 'gif' || format === 'apng'))) {
    if (!video) throw new MediaError(UNUSABLE);
    const d = await decodeStill(file, video.index, null, signal);
    return still({ ext, meta: stillMeta(video, d, d.width, d.height) }, d.width, d.height, null);
  }

  // ---- films and sounds
  // Recordings can carry several sound tracks (OBS: microphone and desktop sound apart).
  // The default one is the item's sound; the others can be made items of their own.
  const tracks: Stream[] = [];
  const sounds = info.streams.filter((s) => s.codec_type === 'audio' && s.codec_name && (scans.get(s.index)?.packets ?? 0) > 0);
  sounds.sort((a, b) => (b.disposition?.default ?? 0) - (a.disposition?.default ?? 0));
  for (const s of sounds.slice(0, MAX_TRACKS)) {
    if (await decodeSound(file, s.index, signal)) tracks.push(s);
  }
  const audio: Stream | undefined = tracks[0];
  // the rest in the order of the file
  tracks.splice(1, tracks.length - 1, ...tracks.slice(1).sort((a, b) => a.index - b.index));
  const soundMeta: Pick<MediaMeta, 'audio' | 'tracks'> = {
    audio: audio ? trackMeta(audio) : null,
    ...(tracks.length > 1 ? { tracks: tracks.map(trackMeta) } : {}),
  };

  const startTime = num(info.format.start_time) ?? 0;
  const declared = num(info.format.duration);
  const used = [video, audio].filter((s): s is Stream => !!s).map((s) => scans.get(s.index)!);
  const measured = Math.max(0, ...used.map((s) => s.end - startTime));
  // headers lie for streamed recordings (none at all) and for raw sound (a guess from the bit rate)
  const trusted = declared !== null && declared > 0 && !/^(mp3|aac|mpegts|mpeg|flv)$/.test(format)
    && (measured === 0 || Math.abs(declared - measured) <= 0.5);
  const duration = round6(trusted ? declared! : measured);
  // the header promises far more than there is to read
  const everything = Math.max(0, ...[...scans.values()].map((s) => s.end - startTime));
  // Matroska declares where the file ends, not how long it is: with timestamps that do not
  // start at zero (a cut made with -copyts) only the end time can be compared with it
  const lastEnd = Math.max(0, ...[...scans.values()].map((s) => s.end));
  const missing = declared === null ? 0 : declared - Math.max(everything, format.startsWith('matroska') ? lastEnd : 0);
  if (format === 'flac' && declared !== null && declared - measured > Math.max(0.5, declared * 0.02)) throw new MediaError(CUT_OFF);
  if (/^(mov|matroska|avi)/.test(format) && declared !== null && missing > Math.max(1, declared * 0.25)) throw new MediaError(DAMAGED);
  // a raw sound stream is nothing but packets (and tags): most of the file must be some
  if (format === 'mp3' || format === 'aac') {
    const data = sniffed.fileSize - sniffed.tagSize - 4096;
    const used = audio ? scans.get(audio.index)!.bytes : 0;
    // (no MP3 or AAC stream comes near 150 kB for each second of sound)
    if (data > 4096 && (used < data * 0.6 || used > duration * 150_000)) throw new MediaError(DAMAGED);
  }

  if (video && frames > 1) {
    if (!(duration > 0)) throw new MediaError(UNUSABLE);
    const first = await decodePictures(file, { stream: video.index, count: 8, signal });
    if (first.frames < 1) throw new MediaError(DAMAGED);
    // and further in: a readable beginning is not enough
    const scan = scans.get(video.index)!;
    const span = scan.end - startTime;
    if (span > 2) {
      const at = (seek: number) => decodePictures(file, { stream: video.index, count: 2, seek, signal });
      const tail = async () => {
        const near = await at(span - 0.6);
        return near.frames ? near : at(span - 2);
      };
      let [middle, end] = await Promise.all([at(span * 0.55), tail()]);
      // a stretch of garbage: the decoder complains and finds nothing for a long while
      // (only for indexed containers: in streams a seek may land between key frames)
      // a stream with key frames far apart can give nothing at both places: from further back
      // it must, unless that is the beginning, which has been read already
      if (!/^(mov|matroska|avi)/.test(format) && !middle.frames && !end.frames) {
        const back = span * 0.55 - 12;
        middle = back > 0 ? await at(back) : first;
      }
      const garbage = /^(mov|matroska|avi)/.test(format) &&
        (middle.failed || end.failed || (middle.complaints >= 8 && (!middle.frames || middle.firstTime > 0.8)));
      if (garbage || (!middle.frames && !end.frames)) throw new MediaError(DAMAGED);
    }
    const rate = frameRate(video, scan, startTime);
    const meta: MediaMeta = { startTime, duration, video: videoMeta(video, first, rate), ...soundMeta };
    const v = meta.video!;
    if (ext === 'png') ext = 'apng';
    if (ext === 'm4a') ext = 'mp4';
    return {
      type: 'video', duration, width: v.width, height: v.height, hasAudio: !!audio, fps: v.fps,
      meta, ext, mime: mimeFor(ext, true), still: null, cover: null,
    };
  }

  if (audio) {
    if (!(duration > 0)) throw new MediaError(UNUSABLE);
    if (ext === 'ogg' && audio.codec_name === 'opus') ext = 'opus';
    if (ext === 'wmv') ext = 'wma';
    if (ext === 'mp4') ext = 'm4a';
    return {
      type: 'audio', duration, width: null, height: null, hasAudio: true, fps: null,
      meta: { startTime, duration, video: null, ...soundMeta },
      ext, mime: mimeFor(ext, false), still: null, cover,
    };
  }

  // a "film" of one single picture and no sound is a picture
  if (video && frames === 1) {
    const d = await decodeStill(file, video.index, null, signal);
    const v = videoMeta(video, d, conformRate(30));
    const alpha = v.hasAlpha;
    const meta: MediaMeta = { startTime: 0, duration: null, audio: null, video: { ...v, index: 0, width: d.width, height: d.height, matrix: 'bt709', fullRange: true, hdr: null } };
    return still({ ext, meta }, d.width, d.height, { group: null, stream: video.index, alpha });
  }

  // there were streams but none could be decoded, or only subtitles and the like
  if (pictures.length || info.streams.some((s) => s.codec_type === 'audio')) throw new MediaError(DAMAGED);
  throw new MediaError(UNUSABLE);
}
