// Everything that talks to ffmpeg and ffprobe about *source* files: probing, and decoding to normalised frames.
//
// Frame identity: every video has a normalised constant frame rate `fps`. Normalised frame k is the last source frame
// whose timestamp, rounded to the nearest 1/fps, is <= k. Preview segments and exports both decode through
// `decodeArgs`, so frame k is the same picture in both, wherever decoding starts.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { rateString, rateValue } from '@shared/timing';

export class UnusableFile extends Error {}

export interface VideoInfo {
  index: number;
  codec: string;
  /** Display size after rotation and pixel aspect ratio. */
  width: number; height: number;
  /** Normalised constant rate, see above. Snapped to a common rate, at most 240. */
  fps: number;
  matrix: 'bt709' | 'bt601' | 'bt2020';
  range: 'tv' | 'pc';
  hdr: 'hlg' | 'pq' | null;
  alpha: boolean;
  interlaced: boolean;
  /** Seconds from the start of the file, ascending. Thinned to at least half a second apart. */
  keyframes: number[];
  /** Timestamp of the last picture, seconds from the start of the file. It is held up to the end of the file. */
  last: number;
  /** Timestamp at which the file itself starts; not 0 in transport streams. Times above are already relative to it. */
  start: number;
  /** Decode with the hardware decoder when there is one (large HEVC/H.264). */
  heavy: boolean;
}
export interface AudioTrack { index: number; channels: number }
export interface AudioInfo extends AudioTrack {
  codec: string; sampleRate: number;
  /** See VideoInfo.start */
  start: number;
  /** Further tracks that may belong to the sound, such as microphone and game apart. tracks.ts finds out which are mixed in. */
  more?: AudioTrack[];
}
export interface SourceInfo {
  type: 'video' | 'audio' | 'image';
  duration: number | null;
  width: number | null; height: number | null;
  video: VideoInfo | null;
  audio: AudioInfo | null;
  /** Name of the file next to the original that is decoded in its place, because ffmpeg cannot read the original. */
  decode?: string;
}

// ---------------------------------------------------------------- processes

const running = new Set<ChildProcess>();
/** Kill every ffmpeg/ffprobe this process started. */
export function killAll() { for (const c of running) c.kill('SIGKILL'); }
export function track<T extends ChildProcess>(c: T): T {
  running.add(c);
  c.once('close', () => running.delete(c));
  c.once('error', () => running.delete(c));
  return c;
}

export interface RunResult { code: number | null; stdout: Buffer; stderr: string }
export function run(cmd: string, args: string[], opts: { timeout?: number; signal?: AbortSignal; maxStdout?: number; maxStderr?: number } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const c = track(spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], signal: opts.signal, killSignal: 'SIGKILL' }));
    const out: Buffer[] = []; let size = 0; let err = '';
    const timer = opts.timeout ? setTimeout(() => c.kill('SIGKILL'), opts.timeout) : undefined;
    c.stdout.on('data', (b: Buffer) => { size += b.length; if (size <= (opts.maxStdout ?? 512e6)) out.push(b); });
    c.stderr.on('data', (b: Buffer) => { if (err.length < (opts.maxStderr ?? 200_000)) err += b.toString(); });
    c.once('error', (e) => { clearTimeout(timer); reject(e); });
    c.once('close', (code) => { clearTimeout(timer); resolve({ code, stdout: Buffer.concat(out), stderr: err }); });
  });
}

/** Runs a command and hands over its output line by line, so that long output never blocks the event loop. */
function runLines(cmd: string, args: string[], onLine: (line: string) => void, timeout: number): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const c = track(spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] }));
    const timer = setTimeout(() => c.kill('SIGKILL'), timeout);
    let rest = '';
    c.stdout.setEncoding('latin1');
    c.stdout.on('data', (text: string) => {
      const lines = (rest + text).split('\n');
      rest = lines.pop()!;
      for (const line of lines) onLine(line);
    });
    c.once('error', (e) => { clearTimeout(timer); reject(e); });
    c.once('close', (code) => { clearTimeout(timer); if (rest) onLine(rest); resolve(code); });
  });
}

// ---------------------------------------------------------------- probing

const COMMON_RATES = [10, 12, 12.5, 15, 24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60, 100, 120000 / 1001, 120, 240];
const TEXT_CODECS = new Set(['ansi', 'bintext', 'xbin', 'idf']);
const parseRate = (s: string | undefined) => { const [a, b] = (s ?? '').split('/').map(Number); return a > 0 && b > 0 ? a / b : 0; };

/** Pictures that follow each other faster than this do not count as two. */
const CLOSEST = 1 / 250;

/**
 * How fast the pictures follow each other where something moves, from their times. Screen recordings leave out pictures
 * while nothing changes, and phones do in the dark, so an average says little about them. This looks for the short gap
 * that at least a tenth of the pictures have, and takes the mean of all gaps like it, so that jitter evens out.
 */
export function movingRate(times: number[]): number {
  const gaps: number[] = [];
  let last = -Infinity;
  for (const t of Float64Array.from(times).sort()) {
    if (t - last < CLOSEST) continue;
    if (last !== -Infinity) gaps.push(t - last);
    last = t;
  }
  if (!gaps.length) return 0;
  let gap = Float64Array.from(gaps).sort()[Math.floor(gaps.length / 10)];
  for (let round = 0; round < 10; round++) {
    const like = gaps.filter((g) => g > 0.6 * gap && g < 1.6 * gap), mean = like.reduce((sum, g) => sum + g, 0) / like.length;
    if (Math.abs(mean - gap) < 1e-9) break;
    gap = mean;
  }
  return 1 / gap;
}

/**
 * The constant rate a file is brought to. `moving` (see movingRate) counts when it is higher than the average. What is
 * near no common rate gets the next one above.
 */
export function normalRate(avg: number, real: number, moving = 0): number {
  if (moving > avg * 1.02) {
    const near = COMMON_RATES.reduce((a, b) => (Math.abs(b - moving) < Math.abs(a - moving) ? b : a));
    return Math.abs(near - moving) / near < 0.025 ? near : COMMON_RATES.find((c) => c >= moving) ?? 240;
  }
  let r = avg > 0 ? avg : real;
  if (!(r > 0)) return 30;
  if (r > 240) r = 240;
  const nearest = (x: number) => {
    const best = COMMON_RATES.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
    return Math.abs(best - x) / best < 0.004 ? best : undefined;
  };
  const near = nearest(r);
  if (near) return near;
  if (real > r && real <= 60) { const n = nearest(real); if (n) return n; }
  return COMMON_RATES.find((c) => c >= r) ?? Math.min(240, Math.ceil(r));
}

interface FFStream {
  index: number; codec_type?: string; codec_name?: string; width?: number; height?: number; pix_fmt?: string;
  sample_aspect_ratio?: string; avg_frame_rate?: string; r_frame_rate?: string; color_space?: string; color_range?: string; color_transfer?: string;
  field_order?: string; channels?: number; sample_rate?: string; duration?: string; tags?: Record<string, string>;
  disposition?: Record<string, number>; side_data_list?: { side_data_type?: string; rotation?: number }[];
}
interface FFProbe { format?: { format_name?: string; duration?: string; start_time?: string; nb_streams?: number }; streams?: FFStream[]; stream_groups?: unknown[] }

/** How many sound tracks of a file are looked at. Cameras write up to 16 mono ones. */
const MOST_TRACKS = 16;
/** A track in another language, or with a commentary, is there instead of the first one and not in addition to it. */
function belongsTo(first: FFStream, other: FFStream): boolean {
  const language = (s: FFStream) => { const l = s.tags?.language?.toLowerCase(); return !l || l === 'und' ? null : l; };
  const [a, b] = [language(first), language(other)], d = other.disposition ?? {};
  return !(a && b && a !== b) && !d.dub && !d.comment && !d.hearing_impaired && !d.visual_impaired;
}

const hasAlpha = (pix: string, s?: FFStream) => /^(rgba|bgra|argb|abgr|ya8|ya16|yuva|gbrap|rgba64|bgra64|pal8)/.test(pix) || s?.tags?.alpha_mode === '1' || s?.tags?.ALPHA_MODE === '1';

/** Playlists only point at other files, and ffmpeg would open whatever they name. */
async function isPlaylist(path: string): Promise<boolean> {
  const f = await open(path);
  try {
    const { buffer, bytesRead } = await f.read(Buffer.alloc(4096), 0, 4096, 0);
    const head = buffer.subarray(0, bytesRead).toString('latin1').replace(/^\xef\xbb\xbf/, '').trimStart();
    return /^(#EXTM3U|ffconcat|\[playlist\]|v=0\r?\n|<MPD|<\?xml[^>]*>\s*(<!--[\s\S]*?-->\s*)*<(MPD|smil|playlist))/i.test(head);
  } finally { await f.close(); }
}

/** Bytes per millisecond that even an old external disk can read. */
const SLOWEST_DISK = 20_000;

/** Look at an uploaded file. Throws UnusableFile with a message for people when it cannot be used. */
export async function probeFile(path: string): Promise<SourceInfo> {
  const bad = (why: string) => new UnusableFile(why);
  if (await isPlaylist(path)) throw bad('This file is a playlist. Upload the video or sound itself.');
  const p = await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file', '-show_format', '-show_streams', '-show_stream_groups', '-of', 'json', '-i', path], { timeout: 60_000 });
  let j: FFProbe;
  try { j = JSON.parse(p.stdout.toString()); } catch { throw bad('This file is damaged or is not a video, sound or picture.'); }
  const streams = j.streams ?? [];
  const format = j.format?.format_name ?? '';
  if (!streams.length || /^(tty|concat|hls|dash|sdp|rtsp|lavfi|ffmetadata|srt|webvtt|ass)/.test(format)) throw bad('This file is not a video, sound or picture that can be used.');

  const pictures = streams.filter((s) => s.codec_type === 'video' && (s.width ?? 0) > 0 && (s.height ?? 0) > 0 && !TEXT_CODECS.has(s.codec_name ?? '') && s.codec_name && s.codec_name !== 'none');
  const vs = pictures.find((s) => !s.disposition?.attached_pic && s.disposition?.default) ?? pictures.find((s) => !s.disposition?.attached_pic);
  const sounds = streams.filter((s) => s.codec_type === 'audio' && s.codec_name && s.codec_name !== 'none' && s.codec_name !== 'unknown' && (s.channels ?? 0) > 0)
    .sort((a, b) => (b.disposition?.default ?? 0) - (a.disposition?.default ?? 0)).slice(0, MOST_TRACKS);

  const headerDuration = Number(j.format?.duration);
  const stillFormat = /(^|,)(image2|[a-z0-9]+_pipe|ico)(,|$)/.test(format);
  const animatable = /^(gif|apng|webp)/.test(format);
  const heifStill = /mov|mp4/.test(format) && !!vs && !sounds.length && !(headerDuration > 0) && ['hevc', 'av1', 'mjpeg', 'h264'].includes(vs.codec_name ?? '');
  if (vs && (stillFormat || heifStill)) return { type: 'image', duration: null, width: null, height: null, video: null, audio: null };

  // Timestamps of every packet: the true length of damaged files, keyframes for exact seeking, and the real frame rate.
  const start = Number(j.format?.start_time) || 0;
  const keyframes: number[] = [], shown: number[] = [], decoded: number[] = [], soundEnds = new Map(sounds.map((s) => [s.index, 0]));
  let videoEnd = 0, videoPackets = 0;
  // The whole file is read for this, so a long one gets its time.
  const patience = 600_000 + (await stat(path)).size / SLOWEST_DISK;
  await runLines('ffprobe', ['-v', 'quiet', '-protocol_whitelist', 'file', '-show_entries', 'packet=stream_index,pts_time,dts_time,duration_time,flags', '-of', 'csv=p=0', '-i', path], (line) => {
    const [i, pts, dts, dur, flags] = line.split(',');
    const idx = Number(i);
    // AVI only stores decoding times.
    const at = Number(pts) - start, t = Number.isFinite(at) ? at : Number(dts) - start;
    if (vs && idx === vs.index) {
      videoPackets++;
      if (Number.isFinite(t)) {
        (Number.isFinite(at) ? shown : decoded).push(t);
        videoEnd = Math.max(videoEnd, t + (Number(dur) || 0));
        if (flags?.includes('K')) keyframes.push(Math.max(0, t));
      }
    } else if (Number.isFinite(t) && soundEnds.has(idx)) soundEnds.set(idx, Math.max(soundEnds.get(idx)!, t + (Number(dur) || 0)));
  }, patience);
  if (vs && animatable && videoPackets <= 1) return { type: 'image', duration: null, width: null, height: null, video: null, audio: null };

  const seekable = thinKeyframes(keyframes);
  const [last, decodable] = await Promise.all([
    vs && videoPackets > 0 ? lastPicture(path, vs.index, start, seekable) : null,
    Promise.all(sounds.map((s) => decodesAudio(path, s.index))),
  ]);
  const video = vs && last !== null ? vs : null, [audio, ...others] = sounds.filter((_, i) => decodable[i]);
  if (!video && !audio) throw bad(vs || sounds.length ? 'This file is damaged: nothing in it can be played.' : 'This file is not a video, sound or picture that can be used.');

  const tracks = audio ? [audio, ...others.filter((s) => belongsTo(audio, s))] : [];
  const seen = Math.max(video ? videoEnd : 0, ...tracks.map((s) => soundEnds.get(s.index)!));
  let duration = headerDuration;
  if (!(duration > 0) || (seen > 0 && (duration > seen + 0.5 || duration < seen - 0.5))) duration = seen;
  if (!(duration > 0)) throw bad('This file has no length, so it cannot be used.');
  duration = Math.max(1, Math.round(duration * 1000)) / 1000;

  const track = (s: FFStream): AudioTrack => ({ index: s.index, channels: s.channels ?? 2 });
  const audioInfo: AudioInfo | null = audio ? { ...track(audio), codec: audio.codec_name!, sampleRate: Number(audio.sample_rate) || 48000, start, ...(tracks.length > 1 ? { more: tracks.slice(1).map(track) } : {}) } : null;
  if (!video || last === null) return { type: 'audio', duration, width: null, height: null, video: null, audio: audioInfo };

  const rotation = Math.round(video.side_data_list?.find((d) => typeof d.rotation === 'number')?.rotation ?? 0);
  const [sn, sd] = (video.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  const sar = sn > 0 && sd > 0 ? sn / sd : 1;
  let width = Math.round(video.width! * sar), height = video.height!;
  if (Math.abs(rotation) % 180 === 90) [width, height] = [height, width];
  const transfer = video.color_transfer ?? '';
  const hdr = transfer === 'arib-std-b67' ? 'hlg' : transfer === 'smpte2084' ? 'pq' : null;
  const space = video.color_space ?? '';
  const matrix = /2020/.test(space) ? 'bt2020' : space === 'bt709' ? 'bt709' : /470|170|601|240/.test(space) ? 'bt601' : hdr ? 'bt2020' : Math.min(video.width!, video.height!) >= 720 ? 'bt709' : 'bt601';
  const avg = parseRate(video.avg_frame_rate), real = parseRate(video.r_frame_rate);
  const counted = videoPackets > 1 && videoEnd > 0 ? videoPackets / videoEnd : 0;
  const interlaced = /^(tt|bb|tb|bt)$/.test(video.field_order ?? '');
  const info: VideoInfo = {
    index: video.index, codec: video.codec_name!, width, height,
    // Interlaced files may store the two halves of a picture one after the other.
    fps: normalRate(avg > 0 && avg <= 1000 ? avg : counted, real, interlaced ? 0 : movingRate(shown.length ? shown : decoded)),
    matrix, hdr,
    range: video.color_range === 'pc' || /^yuvj/.test(video.pix_fmt ?? '') ? 'pc' : 'tv',
    alpha: hasAlpha(video.pix_fmt ?? '', video),
    interlaced,
    keyframes: seekable, last, start,
    heavy: video.width! * video.height! > 2_300_000 && ['hevc', 'h264'].includes(video.codec_name!),
  };
  return { type: 'video', duration, width, height, video: info, audio: audioInfo };
}

/** In all-intra files every frame is a keyframe; one per half second is enough to seek by. */
function thinKeyframes(all: number[]): number[] {
  const out: number[] = [];
  for (const t of all.sort((a, b) => a - b)) if (!out.length || t - out[out.length - 1] >= 0.499) out.push(t);
  return out;
}

/**
 * Time of the last picture that can really be decoded, or null when there is none. Broken files list pictures that are
 * not there; everything after this time shows it on.
 */
async function lastPicture(path: string, index: number, start: number, keyframes: number[]): Promise<number | null> {
  /** Times of the pictures from a keyframe on, or only the first one. */
  const decode = async (from: number, one: boolean) => {
    const r = await run('ffmpeg', ['-v', 'info', '-nostats', '-nostdin', '-max_error_rate', '1', '-copyts', ...(from > (keyframes[0] ?? 0) ? ['-noaccurate_seek', '-ss', from.toFixed(6)] : []), '-i', path,
      '-map', `0:${index}`, '-vf', 'showinfo=checksum=0', ...(one ? ['-frames:v', '1'] : []), '-fps_mode', 'passthrough', '-f', 'null', '-'], { timeout: 120_000, maxStderr: 50e6 });
    return [...r.stderr.matchAll(/ pts_time:([-\d.]+)/g)].map((m) => Number(m[1]) - start);
  };
  let good = 0;
  let times = await decode(keyframes.at(-1) ?? 0, false);
  if (!times.length) {
    // Look for the last keyframe that still works.
    if (!(await decode(0, true)).length) return null;
    for (let lo = 1, hi = keyframes.length - 2; lo <= hi;) { const m = (lo + hi) >> 1; if ((await decode(keyframes[m], true)).length) { good = m; lo = m + 1; } else hi = m - 1; }
    times = await decode(keyframes[good] ?? 0, false);
  }
  return times.length ? Math.max(0, ...times) : null;
}

async function decodesAudio(path: string, index: number): Promise<boolean> {
  const decode = (rate: string[]) => run('ffmpeg', ['-v', 'error', '-nostdin', '-t', '10', '-i', path, '-map', `0:${index}`, '-ac', '1', ...rate, '-f', 's16le', '-'], { timeout: 60_000, maxStdout: 4e6 });
  let r = await decode(['-ar', '8000']);
  // Of a few samples nothing is left at a low rate.
  if (!r.stdout.length) r = await decode([]);
  // Random bytes named .mp3 "decode" to scraps of noise with an error for nearly every packet.
  const errors = r.stderr.split('\n').filter((l) => /invalid|error|missing|corrupt/i.test(l)).length;
  // A click or a tick can be as short as it likes.
  if (r.stdout.length < 400 ? r.stdout.length > 0 && !errors : errors < 8 || errors < r.stdout.length / 16000 * 4) return true;
  // Damage at the start, or a late start, must not cost the whole track.
  const { count, runs } = await soundPackets(path, index);
  return runs.length > 0 && runs.reduce((sum, [from, to]) => sum + to - from, 0) >= count * ENOUGH_SOUND;
}

/** This much of a track must be sound, or it counts as no sound at all. */
const ENOUGH_SOUND = 0.1;
/** Random bytes decode to a packet of noise now and then, but never to this many one after the other. */
const SOUND_RUN = 20;

/** The number of packets in a sound track, and the stretches of them that really are sound: [first, one after the last]. */
async function soundPackets(path: string, index: number): Promise<{ count: number; runs: [number, number][] }> {
  const runs: [number, number][] = [];
  let count = 0, from = 0, decoded = false;
  const next = () => {
    if (decoded) return;
    // The latest packet gave nothing, so the stretch before it is over.
    if (count - 1 - from >= SOUND_RUN) runs.push([from, count - 1]);
    from = count;
  };
  await runLines('ffprobe', ['-v', 'quiet', '-select_streams', String(index), '-show_entries', 'packet=stream_index:frame=media_type', '-of', 'csv=p=0', path], (line) => {
    if (line.startsWith('audio')) decoded = true;
    else if (/^\d/.test(line)) { next(); count++; decoded = false; }
  }, 600_000);
  next();
  if (count - from >= SOUND_RUN) runs.push([from, count]);
  return { count, runs };
}

/** At the start of a file a few packets give no sound because they only lead in. */
const LEAD_IN = 4;

/**
 * ffmpeg arguments for the input that leave out the damaged packets of these tracks; none if there are none. After a
 * damaged packet ffmpeg's AAC decoder can stay silent or play noise up to the end of the file, though all that follows is fine.
 */
export async function skipDamage(path: string, tracks: AudioTrack[]): Promise<string[]> {
  const args: string[] = [];
  for (const { index } of tracks) {
    const { count, runs } = await soundPackets(path, index), damaged: string[] = [];
    let at = 0;
    for (const [from, to] of [...runs, [count, count]]) {
      if (from - at > (at ? 0 : LEAD_IN)) damaged.push(`between(n,${at},${from - 1})`);
      at = to;
    }
    // Far more than a file has that can still be used. The arguments of a program have a limit.
    if (runs.length && damaged.length) args.push(`-bsf:${index}`, `noise=drop='${anyOf(damaged.slice(0, 1000))}'`);
  }
  return args;
}

// ---------------------------------------------------------------- decoding

export interface DecodeRequest {
  /** First normalised frame, counted at `rate`. */
  from: number;
  /** How many frames; omit for "to the end". Frames after the last picture repeat it. */
  count?: number;
  /** Normalised rate to count in. Normally `video.fps` or the preview rate. */
  rate: number;
  /** Keep only every n-th frame (fast speeds). Default 1. */
  step?: number;
  /** Keep only these frames, counted from `from`, ascending; for uneven steps. `count` still covers all of them. */
  pick?: number[];
  width: number; height: number;
  /**
   * rgba: straight-alpha bytes for the compositor. yuv420p: BT.709 limited range for encoding.
   * With `stackAlpha` (yuv420p only) the picture is twice as high, alpha below.
   */
  format: 'rgba' | 'yuv420p';
  stackAlpha?: boolean;
  /** Folder for generated HDR tables (see hdrTable). Needed when video.hdr is set. */
  tables: string;
  /** Force software decoding (retry after a hardware failure). */
  software?: boolean;
}

/**
 * ffmpeg moves each stream of a transport stream to zero when it is decoded alone, so picture and sound would drift
 * apart. For files that do not start at 0 we keep the timestamps and subtract the start of the file ourselves.
 */
const keepTimes = (start: number) => (start > 0 ? ['-copyts'] : []);

/** ffmpeg arguments that decode the sound of a file, with these tracks mixed: `[...soundArgs(...), '-f', 's16le', 'pipe:1']`. */
export function soundArgs(path: string, a: AudioInfo, tracks: AudioTrack[]): string[] {
  const input = ['-v', 'error', '-nostdin', ...keepTimes(a.start), '-i', path], zero = zeroSound(a.start);
  if (tracks.length === 1) return [...input, '-map', `0:${tracks[0].index}`, '-vn', '-sn', '-dn', '-af', zero + soundFilter(tracks[0])];
  // Added up as they are, the way they were heard together. The limiter only acts where that would be too loud.
  const each = tracks.map((t, i) => `[0:${t.index}]${zero}${toStereo(t)},aformat=sample_fmts=flt[t${i}]`).join(';');
  const all = `${tracks.map((_, i) => `[t${i}]`).join('')}amix=inputs=${tracks.length}:normalize=0:dropout_transition=0,${LIMITED}[out]`;
  return [...input, '-filter_complex', `${each};${all}`, '-map', '[out]'];
}
/** For files that do not start at 0. */
export const zeroSound = (start: number) => (start > 0 ? `asetpts=PTS-${start}/TB,` : '');

/** ffmpeg arguments up to and including the filter: `[...decodeArgs(...), '-f', 'rawvideo', 'pipe:1']`. */
export function decodeArgs(path: string, v: VideoInfo, q: DecodeRequest): string[] {
  const rate = rateValue(q.rate);
  // From the last picture on, that picture is held. Then we start at its own time, wherever it lies between two frames.
  const held = q.from >= v.last * rate, from = held ? Math.floor(v.last * rate) : q.from;
  // Seek to the keyframe that covers the first frame. Seeking to the frame's own time is not enough: with a long
  // still stretch some demuxers land on the keyframe after it.
  const want = from / rate;
  let key = 0;
  for (let lo = 0, hi = v.keyframes.length - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (v.keyframes[m] <= want + 0.5 / rate) { key = v.keyframes[m]; lo = m + 1; } else hi = m - 1; }
  // There is nothing to seek to before the first keyframe: some demuxers then go to the second one.
  const base = key > (v.keyframes[0] ?? 0) ? Math.min(from, Math.floor(key * rate)) : 0;
  const filters: string[] = v.start > 0 ? [`setpts=PTS-${v.start}/TB`] : [];
  const zero = v.start > 0 ? 0 : base;
  if (v.interlaced) filters.push('bwdif=mode=send_frame:deint=interlaced');
  filters.push(`fps=fps=${rateString(q.rate)}:start_time=${((held ? v.last : from / rate) - zero / rate).toFixed(9)}${held ? ':round=zero:eof_action=pass' : ''}`);
  // With endless padding a filter that drops everything after its last pick would never come to an end.
  if (q.count != null) filters.push(`tpad=stop=${q.pick ? q.count : -1}:stop_mode=clone`);
  if (q.step && q.step > 1) filters.push(`framestep=${q.step}`);
  if (q.pick) filters.push(`select='${anyOf(q.pick.map((n) => `eq(n,${n})`))}'`);
  // Start at zero again, or the output stage repeats the first frame to fill the time before start_time.
  filters.push('setpts=PTS-STARTPTS');
  const size = `w=${q.width}:h=${q.height}:flags=bicubic+accurate_rnd+full_chroma_int`;
  const input = `in_color_matrix=${v.matrix}:in_range=${v.range}`;
  if (v.hdr) {
    filters.push(`scale=${size}:${input}:out_range=pc`, 'format=gbrp10le', `lut3d=file=${escapeFilterPath(hdrTable(q.tables, v.hdr))}:interp=tetrahedral`);
    if (q.format === 'yuv420p') filters.push('scale=out_color_matrix=bt709:out_range=tv', 'format=yuv420p');
    else filters.push('format=rgba');
  } else if (q.format === 'rgba') {
    filters.push(`scale=${size}:${input}:out_range=pc`, 'format=rgba');
  } else if (q.stackAlpha) {
    filters.push(`scale=${size}:${input}`, 'format=yuva444p', 'split[c][a];[a]alphaextract,format=gray,scale=out_range=tv,format=yuv444p[m];[c]scale=out_color_matrix=bt709:out_range=tv,format=yuv444p[k];[k][m]vstack,format=yuv420p');
  } else {
    filters.push(`scale=${size}:${input}:out_color_matrix=bt709:out_range=tv`, 'format=yuv420p');
  }
  filters.push('setsar=1');
  const args = ['-v', 'error', '-nostdin', ...keepTimes(v.start)];
  if (v.heavy && !q.software && process.platform === 'darwin') args.push('-hwaccel', 'videotoolbox');
  if (v.alpha && v.codec === 'vp9') args.push('-c:v', 'libvpx-vp9');
  if (v.alpha && v.codec === 'vp8') args.push('-c:v', 'libvpx');
  if (base > 0) args.push('-noaccurate_seek', '-ss', (base / rate).toFixed(6));
  args.push('-i', path, '-map', `0:${v.index}`, '-an', '-sn', '-dn', '-vf', filters.join(','), '-fps_mode', 'passthrough');
  if (q.pick) args.push('-frames:v', String(q.pick.length));
  else if (q.count != null) args.push('-frames:v', String(q.step && q.step > 1 ? Math.ceil(q.count / q.step) : q.count));
  return args;
}

/** ffmpeg expression for "one of these is true". Halved again and again, because ffmpeg limits how deep an expression may be. */
const anyOf = (list: string[]): string => (list.length === 1 ? list[0] : `(${anyOf(list.slice(0, list.length >> 1))}+${anyOf(list.slice(list.length >> 1))})`);

const escapeFilterPath = (p: string) => `'${p.replace(/\\/g, '\\\\').replace(/'/g, "'\\\\\\''").replace(/:/g, '\\:')}'`;

/**
 * Path of a .cube table that turns full-range BT.2020 HLG or PQ into BT.709 SDR. This ffmpeg has no zscale, so the
 * tone mapping is ours: diffuse white (203 nits) lands at about 87 %, highlights roll off softly.
 */
export function hdrTable(folder: string, kind: 'hlg' | 'pq'): string {
  const file = join(folder, `${kind}-sdr-v1.cube`);
  if (existsSync(file)) return file;
  const N = 33;
  const lines = [`TITLE "${kind} to SDR"`, `LUT_3D_SIZE ${N}`];
  const hlg = (e: number) => (e <= 0.5 ? (e * e) / 3 : (Math.exp((e - 0.55991073) / 0.17883277) + 0.28466892) / 12);
  const pq = (e: number) => { const m1 = 0.1593017578125, m2 = 78.84375, c1 = 0.8359375, c2 = 18.8515625, c3 = 18.6875; const p = e ** (1 / m2); return 10000 * (Math.max(p - c1, 0) / (c2 - c3 * p)) ** (1 / m1); };
  const encode = (l: number) => { const x = Math.min(1, Math.max(0, l)); return x ** (1 / 2.2); };
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    let rgb = [r, g, b].map((v) => v / (N - 1));
    if (kind === 'hlg') {
      const lin = rgb.map(hlg);
      const y = 0.2627 * lin[0] + 0.678 * lin[1] + 0.0593 * lin[2];
      const k = y > 0 ? 1000 * y ** 0.2 : 0;
      rgb = lin.map((v) => (v * k) / 203);
    } else rgb = rgb.map((v) => pq(v) / 203);
    const [R, G, B] = rgb;
    let out = [1.6605 * R - 0.5876 * G - 0.0728 * B, -0.1246 * R + 1.1329 * G - 0.0083 * B, -0.0182 * R - 0.1006 * G + 1.1187 * B];
    const top = Math.max(...out, 1e-6);
    const x = top * 0.8, knee = 0.5;
    const mapped = x <= knee ? x : knee + (1 - knee) * (1 - Math.exp(-(x - knee) / (1 - knee)));
    const s = mapped / top;
    out = out.map((v) => encode(v * s));
    lines.push(out.map((v) => v.toFixed(6)).join(' '));
  }
  mkdirSync(folder, { recursive: true });
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  writeFileSync(tmp, lines.join('\n') + '\n');
  renameSync(tmp, file);
  return file;
}

/** Peaks above full level are rounded off instead of cut off. Everything else stays exactly as it is. */
const LIMITED = 'alimiter=limit=0.99:level=0:latency=1,aformat=sample_fmts=s16:channel_layouts=stereo';
/**
 * 48 kHz stereo, aligned to the start of the file. Mono goes to both sides at full level. Surround keeps its levels too
 * (left = L + 0.71 centre + 0.71 left surround, like browsers); by default ffmpeg makes everything 8 dB quieter for that.
 */
const toStereo = (t: AudioTrack) => `${t.channels === 1 ? 'pan=stereo|c0=c0|c1=c0,' : ''}aresample=48000:async=1:min_hard_comp=0.05:first_pts=0:rematrix_maxval=1000,aformat=channel_layouts=stereo`;

/** Filter that brings one track to 48 kHz stereo with 16 bits. */
export const soundFilter = (t: AudioTrack) => (t.channels > 2 ? `${toStereo(t)}:sample_fmts=flt,${LIMITED}` : `${toStereo(t)}:sample_fmts=s16`);
