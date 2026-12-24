// What the scopes count in a picture. Plain arrays of numbers in, plain arrays out.

/** Brightness as the eye sees it, for the colours of HD video. */
const brightness = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export interface Histogram {
  /** How many pixels have each value, 256 per colour. */
  r: Uint32Array; g: Uint32Array; b: Uint32Array;
  /** Parts of the picture 0..1 in which nothing can be seen any more: completely black, completely white. */
  black: number; white: number;
}
export function histogram(data: Uint8ClampedArray): Histogram {
  const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256);
  let black = 0, white = 0;
  for (let i = 0; i < data.length; i += 4) {
    const x = data[i], y = data[i + 1], z = data[i + 2];
    r[x]++; g[y]++; b[z]++;
    if (x + y + z <= 6) black++; else if (x + y + z >= 759) white++;
  }
  const n = data.length / 4 || 1;
  return { r, g, b, black: black / n, white: white / n };
}
/** The count that reaches the top. Full black and full white would press everything else flat. */
export function topOf(h: Histogram): number {
  let most = 1;
  for (const c of [h.r, h.g, h.b]) for (let i = 2; i < 254; i++) most = Math.max(most, (c[i - 1] + c[i] + c[i + 1]) / 3);
  return most;
}

/** A field of counted red, green and blue, `width` x `height`, first row on top. */
export interface Plot { width: number; height: number; counts: Float32Array }

/** From left to right as in the picture, from dark at the bottom to bright at the top. */
export function waveform(data: Uint8ClampedArray, width: number, height = 128): Plot {
  const counts = new Float32Array(width * height * 3), scale = (height - 1) / 255;
  for (let i = 0, x = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c++) counts[3 * ((height - 1 - Math.round(data[i + c] * scale)) * width + x) + c]++;
    if (++x === width) x = 0;
  }
  return { width, height, counts };
}

/** Where a colour lies on the vectorscope, -1..1 with y up: the direction is the hue, the distance how colourful it is. */
export function colourPlace(r: number, g: number, b: number): [x: number, y: number] {
  const l = brightness(r, g, b);
  return [((b - l) / 1.8556 / 255) * 2, ((r - l) / 1.5748 / 255) * 2];
}
/** Every pixel by hue and saturation, drawn in a colour of its own kind. */
export function vectorscope(data: Uint8ClampedArray, size = 160): Plot {
  const counts = new Float32Array(size * size * 3);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2], [x, y] = colourPlace(r, g, b);
    const k = 3 * (Math.round(((1 - y) / 2) * (size - 1)) * size + Math.round(((x + 1) / 2) * (size - 1))), most = Math.max(r, g, b, 1);
    counts[k] += 0.35 + (0.65 * r) / most; counts[k + 1] += 0.35 + (0.65 * g) / most; counts[k + 2] += 0.35 + (0.65 * b) / most;
  }
  return { width: size, height: size, counts };
}

/** The counts as light: a single pixel can just be seen, many are bright. `full`: the count that is nearly white. */
export function light({ width, height, counts }: Plot, full: number): ImageData {
  const out = new ImageData(width, height);
  for (let i = 0, k = 0; i < counts.length; i += 3, k += 4) {
    const r = 1 - Math.exp((-2.2 * counts[i]) / full), g = 1 - Math.exp((-2.2 * counts[i + 1]) / full), b = 1 - Math.exp((-2.2 * counts[i + 2]) / full), a = Math.max(r, g, b);
    if (!a) continue;
    out.data[k] = (r / a) * 255; out.data[k + 1] = (g / a) * 255; out.data[k + 2] = (b / a) * 255; out.data[k + 3] = Math.sqrt(a) * 255;
  }
  return out;
}
