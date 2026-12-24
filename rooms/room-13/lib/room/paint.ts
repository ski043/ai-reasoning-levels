/** Small helpers for painting every texture in the room from nothing. */
import * as THREE from "three";
import { random } from "./shared";

export type Ctx = CanvasRenderingContext2D;

export function canvas(width: number, height: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  // most canvases are read back to be grained, which is quick only if they live in memory
  return [c, c.getContext("2d", { willReadFrequently: true })!];
}

/** Tileable fractal value noise, 0..1, `cx` x `cy` cells across the image. */
export function noise(width: number, height: number, cx: number, cy: number, octaves = 4, seed = 1, gain = 0.55) {
  const out = new Float32Array(width * height);
  const rand = random(seed);
  let amplitude = 1;
  let total = 0;
  const x0 = new Int32Array(width);
  const x1 = new Int32Array(width);
  const wx = new Float32Array(width);
  for (let octave = 0; octave < octaves; octave++) {
    const nx = Math.max(1, cx << octave);
    const ny = Math.max(1, cy << octave);
    const lattice = new Float32Array(nx * ny);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
    for (let x = 0; x < width; x++) {
      const f = (x / width) * nx;
      const i = Math.floor(f);
      const t = f - i;
      x0[x] = i % nx;
      x1[x] = (i + 1) % nx;
      wx[x] = t * t * (3 - 2 * t);
    }
    for (let y = 0; y < height; y++) {
      const f = (y / height) * ny;
      const j = Math.floor(f);
      const t = f - j;
      const wy = t * t * (3 - 2 * t);
      const a = (j % ny) * nx;
      const b = ((j + 1) % ny) * nx;
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const top = lattice[a + x0[x]] + (lattice[a + x1[x]] - lattice[a + x0[x]]) * wx[x];
        const bottom = lattice[b + x0[x]] + (lattice[b + x1[x]] - lattice[b + x0[x]]) * wx[x];
        out[row + x] += (top + (bottom - top) * wy) * amplitude;
      }
    }
    total += amplitude;
    amplitude *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

export type RGB = [number, number, number];

export const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Fills a canvas pixel by pixel. `shade` writes r, g, b into `out`. */
export function pixels(width: number, height: number, shade: (x: number, y: number, i: number, out: RGB) => void) {
  const [c, ctx] = canvas(width, height);
  const image = ctx.createImageData(width, height);
  const data = image.data;
  const out: RGB = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      shade(x, y, i, out);
      data[i * 4] = out[0];
      data[i * 4 + 1] = out[1];
      data[i * 4 + 2] = out[2];
      data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return [c, ctx] as const;
}

/** A repeating or single colour texture. `metres` is the size one tile covers. */
export function texture(
  source: HTMLCanvasElement,
  { metres, color = true, rotation = 0 }: { metres?: number | [number, number]; color?: boolean; rotation?: number } = {},
) {
  const t = new THREE.CanvasTexture(source);
  t.flipY = false;
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (metres !== undefined) {
    const [w, h] = typeof metres === "number" ? [metres, metres] : metres;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / w, 1 / h);
    t.rotation = rotation;
  }
  return t;
}

/** Speckle of fine grain over whatever is already painted. */
export function grain(ctx: Ctx, amount: number, seed = 5) {
  const { width, height } = ctx.canvas;
  const image = ctx.getImageData(0, 0, width, height);
  const rand = random(seed);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(image, 0, 0);
}

/** Draws a shape on all nine neighbouring tiles so the image wraps seamlessly. */
export function wrapped(ctx: Ctx, draw: () => void) {
  const { width, height } = ctx.canvas;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      ctx.save();
      ctx.translate(dx * width, dy * height);
      draw();
      ctx.restore();
    }
  }
}

export const FONT_DISPLAY = `"Didot", "Bodoni 72", "Playfair Display", Georgia, "Times New Roman", serif`;
export const FONT_BOOK = `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`;
export const FONT_HAND = `"Snell Roundhand", "Apple Chancery", "Segoe Script", "Bradley Hand", cursive`;
export const FONT_CHALK = `"Chalkduster", "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive`;

/** Text centred on (x, y), shrunk until it fits `maxWidth`. */
export function fitText(ctx: Ctx, text: string, x: number, y: number, size: number, font: string, maxWidth: number, weight = "") {
  let px = size;
  do {
    ctx.font = `${weight} ${px}px ${font}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    px -= 2;
  } while (px > 8);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
}
