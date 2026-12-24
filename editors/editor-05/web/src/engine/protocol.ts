import type { MediaItem, Project } from '../../../shared/model/types.ts';
import type { LayerBox, RenderOptions } from '../../../shared/render/compositor.ts';

/** Messages between the editor and its two background workers. */

export interface Clock {
  playing: boolean;
  /** Seconds of the project that pass in one second. Negative plays backwards. */
  rate: number;
  /** Project time that is (or will be) reached at `wall`. */
  at: number;
  /** Milliseconds, `performance.timeOrigin + performance.now()`. */
  wall: number;
  /** Playing begins here once enough is prepared: a few pictures, or a few seconds after it had to stop. */
  start?: 'soon' | 'safe';
}

export const wallNow = (): number => performance.timeOrigin + performance.now();

export function clockTime(clock: Clock, wall = wallNow()): number {
  if (!clock.playing) return clock.at;
  return clock.at + (Math.max(0, wall - clock.wall) / 1000) * clock.rate;
}

/** Milliseconds until a picture that is drawn now can be seen. */
const SCREEN_DELAY = 24;

/** The project time of the picture that has to be drawn now, so that it is seen together with its sound. */
export const pictureTime = (clock: Clock): number => clockTime(clock, wallNow() + SCREEN_DELAY);

export type Quality = 'auto' | 'best' | 'fast';

/** A small picture for a panel, drawn with the real renderer. */
export interface Scene {
  /** Uses the sample pictures `@a` and `@b`, or `@now` for what the viewer shows. */
  project: Project;
  time: number;
  width: number;
  height: number;
}

/** Built-in pictures scenes can use as media. */
export const SAMPLES: MediaItem[] = ['@a', '@b', '@now'].map((id) => ({
  id, name: id, type: 'image', duration: null, width: 640, height: 360, hasAudio: false,
}));

/** Small moving pictures of all cameras of a scene, side by side. Sizes are in pixels of the screen. */
export interface Tiles {
  width: number;
  height: number;
  gap: number;
  columns: number;
  /** The part of the scene that is meant, if it is not the one on the main track. */
  part: string | null;
}

export type ToPicture =
  | { type: 'start'; canvas: OffscreenCanvas; tiles: OffscreenCanvas }
  | { type: 'tiles'; tiles: Tiles | null }
  | { type: 'project'; project: Project }
  | { type: 'media'; media: MediaItem[] }
  | { type: 'view'; width: number; height: number; quality: Quality }
  | { type: 'clock'; clock: Clock }
  | { type: 'options'; options: RenderOptions }
  /** How the camera moved in a part of a video, for stabilised shots. */
  | { type: 'motion'; id: string; piece: number; data: Float32Array }
  | { type: 'scene'; id: number; scene: Scene }
  | { type: 'drop'; id: number }
  | { type: 'still'; id: number; time: number; height: number; mime: 'image/jpeg' | 'image/png' }
  | { type: 'font'; font: string | undefined; text: string };

export type FromPicture =
  | { type: 'ready'; renderer: string; decoder: string }
  /** What is on screen now. Boxes are in parts of the picture's size. */
  | { type: 'shown'; frame: number; boxes: LayerBox[]; exact: boolean }
  /** The next pictures are not there yet, or are again. */
  | { type: 'stalled'; stalled: boolean }
  /** Enough is prepared to start playing from the last position. */
  | { type: 'primed'; at: number }
  | { type: 'scene'; id: number; image: ImageBitmap | null }
  | { type: 'still'; id: number; blob: Blob | null }
  | { type: 'stats'; dropped: number; drawn: number; level: number }
  | { type: 'lost' }
  | { type: 'failed'; message: string };

export type ToSound =
  | { type: 'media'; media: MediaItem[] }
  | { type: 'project'; project: Project }
  /** Mixes from this project sample on. Later blocks of older runs are dropped. */
  | { type: 'play'; run: number; from: number; rate: number; until: number }
  /** How many samples of the run are wanted by now. */
  | { type: 'more'; run: number; until: number }
  | { type: 'stop' }
  /** Loads what is heard next, so playing can start at once. */
  | { type: 'near'; from: number }
  /** A very short piece of sound for moving through the timeline. */
  | { type: 'peek'; id: number; from: number; count: number };

export type FromSound =
  /** `offset` counts the samples that are heard since the start of the run. */
  | { type: 'block'; run: number; offset: number; l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer>; last: boolean }
  | { type: 'peek'; id: number; l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> };
