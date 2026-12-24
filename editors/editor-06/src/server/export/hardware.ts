// The video encoder that is built into Macs. It needs almost no work from the processor, and at these settings its
// pictures are as good as those of x264 (measured with VMAF and PSNR, see docs/ARCHITECTURE.md).
import { setTimeout as sleep } from 'node:timers/promises';
import { run } from '../ffmpeg';
import type { Quality } from './protocol';

const QUALITY: Record<Quality, number> = { draft: 67, standard: 80, high: 87 };

/** H.264 levels: blocks of 16 x 16 pixels in a second and in a picture. The encoder itself does not look at the frame rate. */
const LEVELS: [level: string, second: number, picture: number][] = [
  ['3.0', 40_500, 1620], ['3.1', 108_000, 3600], ['3.2', 216_000, 5120], ['4.0', 245_760, 8192], ['4.2', 522_240, 8704], ['5.0', 589_824, 22_080], ['5.1', 983_040, 36_864], ['5.2', 2_073_600, 36_864],
];

interface Shape { width: number; height: number; fps: number }

function levelFor({ width, height, fps }: Shape): string | undefined {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  return LEVELS.find(([, second, picture]) => blocks <= picture && blocks * fps <= second)?.[0];
}

/** What to give ffmpeg. */
export const hardwareArgs = (quality: Quality, shape: Shape): string[] =>
  ['-c:v', 'h264_videotoolbox', '-profile:v', 'high', '-level', levelFor(shape) ?? '5.2', '-q:v', String(QUALITY[quality]), '-bf', '0'];

const known = new Set<string>();

/** Tries it with a few black pictures of that size. */
export async function hardwareWorks(shape: Shape): Promise<boolean> {
  const { width, height, fps } = shape, key = `${width}x${height}@${fps}`;
  if (process.platform !== 'darwin' || process.env.VIDEO_ENCODER === 'x264' || !levelFor(shape)) return false;
  // A second try, because all of them may be in use right now.
  for (let tries = 0; !known.has(key) && tries < 2; tries++) {
    if (tries) await sleep(1000);
    const { code } = await run('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', `color=black:s=${width}x${height}:r=${fps},format=yuv420p`, '-frames:v', '3', ...hardwareArgs('standard', shape), '-f', 'null', '-'], { timeout: 60_000 }).catch(() => ({ code: null }));
    if (code === 0) known.add(key);
  }
  return known.has(key);
}
