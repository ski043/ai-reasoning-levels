// ffmpeg arguments of the export: one H.264 stream per segment, then the join with sound.
import { BT709_TAGS, rateString, TO_BT709_YUV } from '../media/conform.ts';
import { FF_QUIET } from '../ffmpeg.ts';
import { SAMPLE_RATE } from '../../shared/types.ts';
import { timescale } from './job.ts';
import type { Quality } from './job.ts';

const VIDEO: Record<Quality, { preset: string; crf: number }> = {
  high: { preset: 'veryfast', crf: 17 },
  standard: { preset: 'veryfast', crf: 21 },
  small: { preset: 'medium', crf: 27 },
};
const AUDIO_BITRATE: Record<Quality, string> = { high: '256k', standard: '192k', small: '128k' };

export function segmentArgs(o: { width: number; height: number; fps: number; quality: Quality; threads: number; out: string }): string[] {
  const odd = o.width % 2 === 1 || o.height % 2 === 1;
  const pixels = odd ? 'yuv444p' : 'yuv420p';
  const { preset, crf } = VIDEO[o.quality];
  return [
    ...FF_QUIET, '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-video_size', `${o.width}x${o.height}`, '-framerate', rateString(o.fps),
    '-i', 'pipe:0',
    // ffmpeg 8 takes primaries and transfer from the frames, not from the output options
    '-vf', `${TO_BT709_YUV},format=${pixels},setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709`, '-fps_mode', 'passthrough',
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', pixels, '-profile:v', odd ? 'high444' : 'high',
    '-g', String(Math.max(1, Math.round(o.fps * 2))), '-bf', '2', '-threads', String(o.threads),
    ...BT709_TAGS, '-video_track_timescale', String(timescale(o.fps)), '-f', 'mp4', o.out,
  ];
}

/** the list file of ffmpeg's concat demuxer; exact durations keep every frame on the grid */
export function concatList(files: { file: string; frames: number }[], fps: number): string {
  const [num, den] = rateString(fps).split('/').map(Number);
  const rate = num / (den || 1);
  return files.map((s) => `file '${s.file.replace(/'/g, "'\\''")}'\nduration ${(s.frames / rate).toFixed(9)}\n`).join('');
}

/**
 * Every frame exactly one step long. Segments are joined by copying, and the decode times of
 * a very short last segment (no room for B-frames) would leave one frame several steps long.
 * x264 with two B-frames decodes at most two frames ahead of showing them.
 */
function evenTimes(fps: number): string {
  const [num, den = 1] = rateString(fps).split('/').map(Number);
  // seconds of `n` frames in the units of the stream
  const ticks = (n: string) => `round((${n})*${den}/(${num}*TB))`;
  return `setts=pts='${ticks(`round(PTS*TB*${num}/${den})`)}':dts='${ticks('N-2')}':duration='${ticks('1')}'`;
}

export function muxArgs(o: { list: string; audio: string; fps: number; quality: Quality; out: string }): string[] {
  return [
    ...FF_QUIET, '-y', '-f', 'concat', '-safe', '0', '-i', o.list,
    '-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ac', '2', '-i', o.audio,
    '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-bsf:v', evenTimes(o.fps),
    '-c:a', 'aac', '-b:a', AUDIO_BITRATE[o.quality], '-ar', String(SAMPLE_RATE), '-ac', '2',
    '-video_track_timescale', String(timescale(o.fps)), '-movflags', '+faststart', '-f', 'mp4', o.out,
  ];
}
