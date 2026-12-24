// Layout of preview segments and filmstrips, shared by the server that makes them and the player that reads them.
import { rateValue } from './timing';

export const SEGMENT_SECONDS = 2;
export const segmentFrames = (previewFps: number) => Math.max(1, Math.round(previewFps * SEGMENT_SECONDS));
export const gopFrames = (previewFps: number) => Math.max(1, Math.round(previewFps / 2));

/** How many frames a video of `duration` seconds has at `fps` (media.fps or media.previewFps). Later frame numbers show the last one. */
export const mediaFrames = (duration: number, fps: number) => Math.max(1, Math.ceil(duration * rateValue(fps) - 0.02));
/** How many preview segments a video has. */
export const segmentCount = (duration: number, previewFps: number) => Math.ceil(mediaFrames(duration, previewFps) / segmentFrames(previewFps));

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
/** Size of one preview picture (without the alpha half). */
export function previewSize(width: number, height: number, codec: 'h264' | 'mjpeg'): { width: number; height: number } {
  const limit = codec === 'h264' ? 720 : 480;
  const s = Math.min(1, limit / Math.min(width, height), (limit * 2.4) / Math.max(width, height));
  return { width: even(width * s), height: even(height * s) };
}

export const STRIP_FRAMES = 10;
export const STRIP_HEIGHT = 90;
/** A JPEG is at most 65500 wide. The pictures of a wider video are squeezed. */
const STRIP_FRAME_MOST = 65_500 / STRIP_FRAMES;
export const stripFrameWidth = (width: number, height: number) => Math.min(STRIP_FRAME_MOST, Math.max(8, Math.round((STRIP_HEIGHT * width) / height / 2) * 2));

export const stripCount = (duration: number) => Math.max(1, Math.ceil(duration / STRIP_FRAMES - 1e-4));

export const PEAKS_PER_SECOND = 100;
