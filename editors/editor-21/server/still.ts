// A single frame of a video as PNG, the same picture the preview and the export show at that time.

import { colorFilters, even, fpsArg, rebase } from './filters.ts';
import { HttpError, notFound } from './http.ts';
import { type MediaRow, originalPath, storedInfo } from './media-db.ts';
import { ffmpeg } from './proc.ts';

export async function still(row: MediaRow, at: number): Promise<Buffer> {
  const video = storedInfo(row).video;
  if (row.type !== 'video' || !video || !row.width || !row.height) throw notFound('A video frame');
  const rate = video.fps[0] / video.fps[1];
  const frames = video.frames ?? Math.floor((row.duration ?? 0) * rate);
  let n = Math.max(0, Math.min(Math.max(0, frames - 1), Math.floor(at * rate + 1e-3)));
  for (let attempt = 0; attempt < 2; attempt++) {
    const time = n / rate;
    const seek = time - Math.max(1, video.maxGap + 0.5);
    const png = await ffmpeg([
      '-copyts',
      ...(seek > 0 ? ['-ss', seek.toFixed(6)] : []),
      '-i', originalPath(row),
      '-map', `0:${video.index}`,
      '-vf', [`${rebase(video.origin)}fps=fps=${fpsArg(video.fps)}:start_time=${time.toFixed(9)}`, ...colorFilters(video, even(row.width), even(row.height), 'rgba')].join(','),
      '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1',
    ]);
    if (png.length) return png;
    n = Math.max(0, n - Math.ceil(rate));
  }
  throw new HttpError(400, 'That frame could not be read.');
}
