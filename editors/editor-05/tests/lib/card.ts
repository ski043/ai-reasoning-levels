import type { Thing } from '../../shared/model/types.ts';
import { pathOf, ratioOf, type Film, type Mark } from '../../web/src/edit/things.ts';
import type { App } from './app.ts';
import { rgbFrames, type Pictures } from './look.ts';

/** The orange card in card.mp4: where it really is, where it was found, and where it is seen in a finished video. */

/** Its middle in parts of the picture, and its height as a part of the picture's. */
export const cardAt = (t: number): { x: number; y: number; h: number; ratio: number } => ({ x: 0.24 + 0.085 * t, y: 0.5 + 0.17 * Math.sin((2 * Math.PI * t) / 4), h: 0.22 * (1 + t / 15), ratio: 4 / 3 });
export const FILM: Film = { width: 640, height: 360, frames: 180, fps: 30 };

/** A box around the card in one of the pictures. */
export function cardMark(frame: number): Mark {
  const { x, y, h, ratio } = cardAt(frame / 30);
  return { frame, x, y, w: (h * ratio * FILM.height) / FILM.width, h };
}

export async function ask(app: App, id: string, m: Mark, count: number, back = false): Promise<Float32Array> {
  const query = new URLSearchParams({ x: `${m.x}`, y: `${m.y}`, w: `${m.w}`, h: `${m.h}`, from: `${m.frame}`, count: `${count}`, ...(back ? { back: '1' } : {}) });
  const { status, data } = await app.bytes(`/api/media/${id}/follow?${query}`);
  if (status !== 200) throw new Error(`${status} ${data.toString()}`);
  return new Float32Array(new Uint8Array(data).buffer);
}

/** The card as the editor stores it after somebody drew a box around it. */
export async function followed(app: App, mediaId: string, frame = 60): Promise<Thing> {
  const mark = cardMark(frame);
  const [after, before] = await Promise.all([ask(app, mediaId, mark, 999), ask(app, mediaId, mark, frame + 1, true)]);
  return { id: 'o1', mediaId, name: 'Card', path: pathOf(mark, FILM, before, after), marks: [frame], ratio: ratioOf(mark, FILM) };
}

export interface Spot { x: number; y: number; w: number; h: number; count: number }
type Rgb = readonly [number, number, number];
export const orange = ([r, g, b]: Rgb): boolean => r > 90 && r - b > 75 && r - g > 40 && g - b > 15;
export const magenta = ([r, g, b]: Rgb): boolean => r > 170 && b > 170 && g < 90;

/** Middle and size of everything that has a colour, in parts of the picture. */
export function spotIn({ width, height, frames }: Pictures, frame: number, is: (color: Rgb) => boolean): Spot {
  const data = frames[frame];
  let [n, sx, sy, l, r, t, b] = [0, 0, 0, width, 0, height, 0];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 3;
    if (!is([data[i], data[i + 1], data[i + 2]])) continue;
    n++; sx += x; sy += y;
    [l, r, t, b] = [Math.min(l, x), Math.max(r, x), Math.min(t, y), Math.max(b, y)];
  }
  return { x: (sx / n + 0.5) / width, y: (sy / n + 0.5) / height, w: (r - l + 1) / width, h: (b - t + 1) / height, count: n };
}
export const colours = (file: string, width = 640, height = 360): Promise<Pictures> => rgbFrames(file, width, height);
