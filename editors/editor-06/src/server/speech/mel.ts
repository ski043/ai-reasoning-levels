// The picture of a sound that Whisper looks at: loudness (log) in 80 bands of pitch, one column every 10 ms.
// It has to be computed exactly as it was for the training: Hann windows of 25 ms, the "Slaney" mel scale.

export const RATE = 16_000;
export const BANDS = 80;
/** Whisper always looks at 30 seconds. */
export const COLUMNS = 3000;
const SIZE = 400, HOP = 160, BINS = SIZE / 2 + 1;
/** The spectrum is made of 16 small ones of 25 points. */
const PARTS = 16, PART = SIZE / PARTS;

const table = <T extends Float64Array>(out: T, value: (i: number) => number): T => { for (let i = 0; i < out.length; i++) out[i] = value(i); return out; };
const COS = table(new Float64Array(SIZE), (i) => Math.cos((2 * Math.PI * i) / SIZE));
const SIN = table(new Float64Array(SIZE), (i) => -Math.sin((2 * Math.PI * i) / SIZE));
const HANN = table(new Float64Array(SIZE), (i) => 0.5 - 0.5 * COS[i]);
/** 0..15 with its four bits in reverse order. */
const reversed = (i: number) => ((i & 1) << 3) | ((i & 2) << 1) | ((i & 4) >> 1) | ((i & 8) >> 3);

/** Fourier transform of 400 complex numbers. */
function transform(re: Float64Array, im: Float64Array, outRe: Float64Array, outIm: Float64Array): void {
  for (let p = 0; p < PARTS; p++) {
    const first = reversed(p);
    for (let k = 0; k < PART; k++) {
      let r = 0, i = 0;
      for (let n = 0, t = 0; n < PART; n++, t = (t + k * PARTS) % SIZE) {
        const a = re[first + n * PARTS], b = im[first + n * PARTS];
        r += a * COS[t] - b * SIN[t];
        i += a * SIN[t] + b * COS[t];
      }
      outRe[p * PART + k] = r;
      outIm[p * PART + k] = i;
    }
  }
  for (let half = PART; half < SIZE; half *= 2) {
    const step = SIZE / (2 * half);
    for (let start = 0; start < SIZE; start += 2 * half) {
      for (let k = 0; k < half; k++) {
        const a = start + k, b = a + half, c = COS[k * step], s = SIN[k * step];
        const r = outRe[b] * c - outIm[b] * s, i = outRe[b] * s + outIm[b] * c;
        outRe[b] = outRe[a] - r; outIm[b] = outIm[a] - i;
        outRe[a] += r; outIm[a] += i;
      }
    }
  }
}

/** Per band: the first spectrum bin and the weight of each bin from there. */
const FILTERS = (() => {
  const LINEAR = 200 / 3, KNEE = 1000, STEP = Math.log(6.4) / 27;
  const toMel = (hz: number) => (hz < KNEE ? hz / LINEAR : KNEE / LINEAR + Math.log(hz / KNEE) / STEP);
  const toHz = (mel: number) => (mel < KNEE / LINEAR ? mel * LINEAR : KNEE * Math.exp((mel - KNEE / LINEAR) * STEP));
  const top = toMel(RATE / 2), edge = (i: number) => toHz((top * i) / (BANDS + 1));
  return Array.from({ length: BANDS }, (_, band) => {
    const [low, mid, high] = [edge(band), edge(band + 1), edge(band + 2)];
    const weights: number[] = [];
    let first = 0;
    for (let bin = 0; bin < BINS; bin++) {
      const hz = (bin * RATE) / SIZE, w = Math.min((hz - low) / (mid - low), (high - hz) / (high - mid));
      if (w <= 0) continue;
      if (!weights.length) first = bin;
      weights.push((w * 2) / (high - low));
    }
    return { first, weights: Float64Array.from(weights) };
  });
})();

/** At most 30 seconds of sound at 16 kHz, -1..1. Returns BANDS rows of COLUMNS values. */
export function melPicture(sound: Float32Array): Float32Array {
  const out = new Float32Array(BANDS * COLUMNS).fill(-10);
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), specRe = new Float64Array(SIZE), specIm = new Float64Array(SIZE);
  // The windows are centred on their column. Before the start the sound is mirrored; after its end there is silence.
  const at = (i: number) => { const x = sound[i < 0 ? -i : i]; return x === undefined ? 0 : x; };
  const columns = Math.min(COLUMNS, Math.ceil((sound.length + SIZE / 2) / HOP));
  const write = (column: number, power: (bin: number) => number) => {
    for (let band = 0; band < BANDS; band++) {
      const { first, weights } = FILTERS[band];
      let sum = 0;
      for (let i = 0; i < weights.length; i++) sum += weights[i] * power(first + i);
      out[band * COLUMNS + column] = Math.log10(Math.max(1e-10, sum));
    }
  };
  // Two columns of real numbers fit into one complex transform.
  for (let c = 0; c < columns; c += 2) {
    const start = c * HOP - SIZE / 2;
    for (let i = 0; i < SIZE; i++) { re[i] = at(start + i) * HANN[i]; im[i] = at(start + HOP + i) * HANN[i]; }
    transform(re, im, specRe, specIm);
    const part = (sign: 1 | -1) => (bin: number) => {
      const o = (SIZE - bin) % SIZE;
      const a = specRe[bin] + sign * specRe[o], b = specIm[bin] - sign * specIm[o];
      return (a * a + b * b) / 4;
    };
    write(c, part(1));
    if (c + 1 < COLUMNS) write(c + 1, part(-1));
  }
  let max = -10;
  for (const v of out) if (v > max) max = v;
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], max - 8) + 4) / 4;
  return out;
}
