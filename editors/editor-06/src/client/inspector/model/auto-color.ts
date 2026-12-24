import type { Picture } from '@shared/render';
import type { ColorAdjust } from '@shared/types';

const W = 64, H = 36;

/** Brings a flat, dark or tinted picture to a normal range. Careful on purpose: it should never look like an effect. */
export function autoColor(picture: Picture): ColorAdjust {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(picture.image as CanvasImageSource, 0, 0, W, H);
  return autoFrom(ctx.getImageData(0, 0, W, H).data);
}

/** `rgba` as from getImageData. */
export function autoFrom(rgba: Uint8ClampedArray | number[]): ColorAdjust {
  const luma: number[] = [], sum = [0, 0, 0];
  let greys = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const [r, g, b] = [rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255], top = Math.max(r, g, b), low = Math.min(r, g, b);
    luma.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
    // Only nearly grey parts say something about the light; a green meadow is not a mistake.
    if (top > 0.12 && top < 0.95 && (top - low) / top < 0.35) { greys++; sum[0] += r; sum[1] += g; sum[2] += b; }
  }
  luma.sort((a, b) => a - b);
  const at = (share: number) => luma[Math.min(luma.length - 1, Math.floor(share * luma.length))];
  const dark = at(0.02), middle = at(0.5), bright = at(0.98), limit = (v: number, most: number) => Math.round(Math.max(-most, Math.min(most, v)));
  const out: ColorAdjust = {
    exposure: limit(Math.log2(0.44 / Math.max(0.05, middle)) * 16, 30),
    contrast: limit((0.86 - (bright - dark)) * 55, 30),
    blacks: limit((0.03 - dark) * 220, 40), whites: limit((0.95 - bright) * 120, 40), vibrance: 12,
  };
  if (greys > luma.length * 0.08) {
    const [r, g, b] = sum;
    out.temperature = limit(-Math.log2(r / b) * 50, 35);
    out.tint = limit((Math.log2(g / Math.sqrt(r * b))) * 60, 25);
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => Math.abs(v as number) >= 3));
}
