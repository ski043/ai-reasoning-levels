import type { Rational } from '../../shared/timeline/time.ts';
import { LABEL } from '../media/decode.ts';
import type { RenderJob } from './protocol.ts';

/** How finished pictures and sound are compressed. */

const TAGS = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];

/** H.264 stores colour at half size, which needs even numbers. */
export const isPlanar = (job: RenderJob): boolean => job.format !== 'prores' && job.width % 2 === 0 && job.height % 2 === 0;

/** Ticks per second in which every picture starts exactly on time. */
export const timescale = (fps: Rational): number => {
  let k = 1;
  while (fps.num * k < 10000) k++;
  return fps.num * k;
};

export function videoArgs(job: RenderJob, fps: Rational, target: string): string[] {
  const planar = isPlanar(job);
  const input = ['-f', 'rawvideo', '-pix_fmt', planar ? 'yuv420p' : 'rgba', '-s', `${job.width}x${job.height}`, '-framerate', `${fps.num}/${fps.den}`, '-i', 'pipe:0'];
  // Raw pictures carry no colour information. Without a label ffmpeg would convert them a second time.
  const convert = ['-vf', planar
    ? LABEL
    : `scale=out_color_matrix=bt709:out_range=tv:flags=bicubic+accurate_rnd+full_chroma_int,${LABEL}`];
  const group = String(Math.max(1, Math.round((fps.num / fps.den) * 2)));
  const scale = ['-video_track_timescale', String(timescale(fps))];
  const step = { draft: 0, standard: 1, high: 2 }[job.quality];
  if (job.format === 'prores') {
    return [...input, ...convert, '-c:v', 'prores_ks', '-profile:v', ['0', '2', '3'][step], '-vendor', 'apl0', '-pix_fmt', 'yuv422p10le', ...TAGS, ...scale, '-y', target];
  }
  if (job.format === 'hevc') {
    return [...input, ...convert, '-c:v', 'libx265', '-preset', ['superfast', 'fast', 'medium'][step], '-crf', ['27', '21', '17'][step], '-pix_fmt', planar ? 'yuv420p' : 'yuv444p', '-tag:v', 'hvc1', '-g', group,
      '-x265-params', 'log-level=error', ...TAGS, ...scale, '-y', target];
  }
  // A GIF is made from very good pieces in the last step.
  const [preset, crf] = job.format === 'gif' ? ['veryfast', '8'] : [['superfast', '26'], ['faster', '19'], ['medium', '16']][step];
  return [...input, ...convert, '-c:v', 'libx264', '-preset', preset, '-crf', crf, '-pix_fmt', planar ? 'yuv420p' : 'yuv444p', '-g', group, '-bf', '2', ...TAGS, ...scale, '-y', target];
}

export function soundArgs(job: RenderJob, target: string): string[] {
  const input = ['-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0'];
  const rate = { draft: '192k', standard: '320k', high: '320k' }[job.quality];
  if (job.format === 'mp3') return [...input, '-c:a', 'libmp3lame', '-b:a', rate, '-y', target];
  if (job.format === 'wav' || job.format === 'prores') return [...input, '-c:a', job.format === 'wav' ? 'pcm_s16le' : 'pcm_s24le', '-y', target];
  return [...input, '-c:a', 'aac', '-b:a', rate, '-y', target];
}

const escapeMeta = (text: string): string => text.replace(/[=;#\\\n]/g, (c) => `\\${c}`);

/** Title and chapters, which many players show. */
export function metadata(job: RenderJob, seconds: number, from: number): string {
  const lines = [';FFMETADATA1', `title=${escapeMeta(job.project.name)}`];
  const chapters = (job.project.markers ?? []).filter((m) => m.chapter && m.t - from >= 0 && m.t - from < seconds - 0.05).sort((a, b) => a.t - b.t);
  chapters.forEach((m, i) => {
    const start = Math.round((m.t - from) * 1000);
    const end = Math.round((i + 1 < chapters.length ? chapters[i + 1].t - from : seconds) * 1000);
    if (end > start) lines.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${start}`, `END=${end}`, `title=${escapeMeta(m.name)}`);
  });
  return `${lines.join('\n')}\n`;
}
