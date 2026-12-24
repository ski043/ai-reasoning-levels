// Decides once, when an export is started, what will be made: size, frames, and the chunks they are rendered in.
import { compileProject, frameToTime, rateValue, sourceTimeAt, timeToFrame, type CompiledProject, type MediaLookup } from '@shared/timing';
import type { Clip, ExportFormat, ExportOptions, Project } from '@shared/types';
import { HttpError } from '../errors';
import type { FrameRange, Quality } from './protocol';

/**
 * Seconds of a chunk, roughly. Long enough that starting processes does not matter, short enough that a killed server
 * loses little. Short videos are cut finer, so that all workers have something to do until the end.
 */
const GRID = [{ upTo: 45, seconds: 2 }, { upTo: 180, seconds: 4 }, { upTo: Infinity, seconds: 6 }];
/** Limits for the length of a chunk, as parts of that. */
const LEAST = 1 / 3, MOST = 4 / 3;
/** A GIF gets large quickly, so it is made smaller than the video if nothing else was asked for. */
const GIF_LINES = 480, GIF_RATE = 15, GIF_SECONDS = 60;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Size of the finished picture. The layout is scaled as a whole. */
export function outputSize(p: Pick<Project, 'width' | 'height'>, wanted?: number, format: ExportFormat = 'mp4'): { width: number; height: number } {
  const height = wanted ?? (format === 'gif' ? Math.min(GIF_LINES, p.height) : p.height);
  if (height === p.height) return { width: p.width, height: p.height };
  return { width: even((p.width * height) / p.height), height: even(height) };
}

/** The frames to export. Throws a 400 when there are none. */
export function frameRange(project: Project, range: ExportOptions['range']): FrameRange {
  const { frames } = compileProject(project);
  if (!frames) throw new HttpError(400, 'This project is empty. Add something to the timeline first.');
  if (!range) return { f0: 0, f1: frames };
  const f0 = timeToFrame(range.start, project.fps);
  if (f0 >= frames) throw new HttpError(400, 'The chosen part lies after the end of the video.');
  return { f0, f1: Math.min(frames, Math.max(f0 + 1, timeToFrame(range.end, project.fps))) };
}

/** Only every so many frames of the project become pictures of the file. Throws a 400 when it would be too long. */
export function stepOf(format: ExportFormat, r: FrameRange, fps: number): number {
  if (format !== 'gif') return 1;
  const rate = rateValue(fps);
  if (r.f1 - r.f0 > Math.ceil(GIF_SECONDS * rate)) throw new HttpError(400, `A GIF can be at most ${GIF_SECONDS} seconds long. Choose a shorter part.`);
  return Math.ceil(rate / GIF_RATE - 1e-6);
}

/**
 * Cuts the range into chunks. Where one begins depends on what the main track shows there, not on the time: when
 * something before it gets longer or shorter, the chunks after it keep their content and can be used again.
 */
export function chunksOf(cp: CompiledProject, { f0, f1 }: FrameRange, media: MediaLookup, step = 1): FrameRange[] {
  const { fps } = cp, grid = GRID.find((g) => (f1 - f0) / fps <= g.upTo)!.seconds, least = grid * LEAST * fps, most = grid * MOST * fps;
  const place = placesIn(cp, media, grid), edges = [f0];
  let before = place(f0);
  for (let n = f0 + step; n < f1; n += step) {
    const at = place(n), length = n - edges.at(-1)!;
    if (length >= least && (length + step > most || at.item !== before.item || at.part !== before.part)) edges.push(n);
    before = at;
  }
  if (edges.length > 1 && f1 - edges.at(-1)! < least) edges.pop();
  return edges.map((edge, i) => ({ f0: edge, f1: edges[i + 1] ?? f1 }));
}

/** For ascending frames: what the main track shows, and in which piece of `grid` seconds of its file. */
function placesIn({ main, fps }: CompiledProject, media: MediaLookup, grid: number) {
  let next = 0;
  return (n: number): { item: Clip | null; part: number } => {
    while (next < main.length && main[next].f0 <= n) next++;
    const s = main[next - 1];
    if (!s || n >= s.f1) return { item: null, part: Math.floor((n - (s?.f1 ?? 0)) / fps / grid) };
    const m = media(s.item.mediaId), local = (n - s.f0) / fps;
    return { item: s.item, part: Math.floor((m?.type === 'video' ? sourceTimeAt(s.item, local, m.fps, m.duration) : local) / grid + 1e-6) };
  };
}

export const secondsOf = (r: FrameRange, fps: number) => frameToTime(r.f1 - r.f0, fps);

/** What to give x264. A lower crf means more detail and a larger file; YouTube encodes everything again anyway. */
export const PICTURE_QUALITY: Record<Quality, { preset: string; crf: number }> = {
  draft: { preset: 'superfast', crf: 26 },
  standard: { preset: 'veryfast', crf: 18 },
  high: { preset: 'faster', crf: 15 },
};
/** For the encoders of the sound. */
export const SOUND_QUALITY: Record<'m4a' | 'mp3' | 'wav', Record<Quality, string[]>> = {
  m4a: { draft: ['-b:a', '160k'], standard: ['-b:a', '320k'], high: ['-b:a', '320k'] },
  // About 130 and 190 kbit/s: quiet moments take less. Nobody hears a difference to the original from the second on.
  mp3: { draft: ['-q:a', '5'], standard: ['-q:a', '2'], high: ['-b:a', '320k'] },
  wav: { draft: [], standard: [], high: [] },
};
