// The canvas the player draws into, for everything that reads colours from the picture as it is shown.
let source: HTMLCanvasElement | null = null;
export const setPicture = (canvas: HTMLCanvasElement | null): void => { source = canvas; };
export const pictureCanvas = (): HTMLCanvasElement | null => (source?.width ? source : null);

let small: CanvasRenderingContext2D | null = null;
/** The whole picture, this wide; null while there is none. The same canvas each time, so the pixels are only good until the next call. */
export function samplePicture(width: number): ImageData | null {
  const from = pictureCanvas();
  if (!from) return null;
  small ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true, alpha: false })!;
  const { canvas } = small, height = Math.max(1, Math.round((width * from.height) / from.width));
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  // Single pixels instead of averages: an average would hide the brightest and the darkest ones.
  small.imageSmoothingEnabled = false;
  small.drawImage(from, 0, 0, width, height);
  return small.getImageData(0, 0, width, height);
}
