// Turns finished chunks into an animated GIF: first the best 256 colours for the whole of it, then the pictures.
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { run } from '../ffmpeg';
import { ffmpegIn, giveName, tempName, writeList } from './final';

export interface GifJob {
  folder: string;
  /** Names of the chunks and of the finished file, in that folder. */
  chunks: string[];
  out: string;
  frames: number;
  /** Seconds. */
  duration: number;
}

/** From the colours of the video to those of a screen, without blurring colour edges more than they are already. */
const TO_RGB = 'scale=flags=bicubic+accurate_rnd+full_chroma_int:in_color_matrix=bt709:in_range=tv:out_range=pc,format=bgra';
/** Every third pixel or so is enough to choose the colours, and takes a fifth of the time. */
const SAMPLE = 'scale=-1:min(ih\\,160):flags=neighbor';

/** false: the result is not what it should be, so nothing was kept. */
export async function makeGif(j: GifJob, signal: AbortSignal, onPart: (part: number) => void): Promise<boolean> {
  const input = await writeList(j.folder, j.chunks), colours = tempName(), temp = tempName(), part = (seconds: number) => Math.min(1, seconds / j.duration);
  // In two steps, because in one ffmpeg would keep all pictures in memory until it knows the colours.
  await ffmpegIn(j.folder, [...input, '-vf', `${TO_RGB},${SAMPLE},palettegen=stats_mode=full`, '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', colours], signal, () => {});
  onPart(0.2);
  // This kind of dither stays where it is from picture to picture instead of flickering.
  await ffmpegIn(j.folder, [
    ...input, '-f', 'png_pipe', '-i', colours, '-lavfi', `[0:v]${TO_RGB}[v];[v][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
    '-fps_mode', 'passthrough', '-loop', '0', '-f', 'gif', temp,
  ], signal, (seconds) => onPart(0.2 + 0.8 * part(seconds)));
  if (await picturesOf(join(j.folder, temp)) !== j.frames) { await rm(join(j.folder, temp), { force: true }); return false; }
  await giveName(j.folder, temp, j.out, signal);
  return true;
}

async function picturesOf(path: string): Promise<number> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-f', 'gif', '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', path], { timeout: 120_000 });
  return parseInt(stdout.toString());
}
