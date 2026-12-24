import type { Picture } from '@shared/render';
import { hexToHsv } from '../../ui';

const SIZE = 48;

/** The colour of a green or blue screen, read from the left, right and upper edge of the picture. null when there is none. */
export function screenColor(picture: Picture): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(picture.image as CanvasImageSource, 0, 0, SIZE, SIZE);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  return dominantScreen((x, y) => { const i = (y * SIZE + x) * 4; return [data[i], data[i + 1], data[i + 2]]; }, SIZE);
}

const EDGE = 5, STRONG = 0.3, SPREAD = 26, ENOUGH = 0.45;
/** `at` gives the colour of a pixel, 0..255 each. */
export function dominantScreen(at: (x: number, y: number) => [number, number, number], size: number): string | null {
  const strong: { h: number; c: [number, number, number] }[] = [];
  let seen = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (x >= EDGE && x < size - EDGE && y >= EDGE) continue;
    seen++;
    const c = at(x, y), { h, s, v } = hexToHsv(hex(c));
    if (s > STRONG && v > 0.15 && h > 70 && h < 260) strong.push({ h, c });
  }
  const hues = strong.map((x) => x.h).sort((a, b) => a - b), middle = hues[hues.length >> 1];
  const near = strong.filter((x) => Math.abs(x.h - middle) < SPREAD);
  if (near.length < seen * ENOUGH) return null;
  const channel = (i: 0 | 1 | 2) => near.map((x) => x.c[i]).sort((a, b) => a - b)[near.length >> 1];
  return hex([channel(0), channel(1), channel(2)]);
}
const hex = (c: readonly number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
