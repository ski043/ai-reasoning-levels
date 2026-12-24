/** In-place complex FFT of a fixed power-of-two size. */
export class Fft {
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly swaps: Uint32Array;

  constructor(readonly size: number) {
    if (size < 4 || (size & (size - 1)) !== 0) throw new Error('FFT size must be a power of two');
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
    const swaps: number[] = [];
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      if (r > i) swaps.push(i, r);
    }
    this.swaps = Uint32Array.from(swaps);
  }

  forward(re: Float64Array, im: Float64Array): void {
    const { size, cos, sin, swaps } = this;
    for (let i = 0; i < swaps.length; i += 2) {
      const a = swaps[i], b = swaps[i + 1];
      const tr = re[a]; re[a] = re[b]; re[b] = tr;
      const ti = im[a]; im[a] = im[b]; im[b] = ti;
    }
    // First stage without multiplications.
    for (let i = 0; i < size; i += 2) {
      const ar = re[i], ai = im[i], br = re[i + 1], bi = im[i + 1];
      re[i] = ar + br; im[i] = ai + bi;
      re[i + 1] = ar - br; im[i + 1] = ai - bi;
    }
    for (let half = 2; half < size; half <<= 1) {
      const step = size / (half * 2);
      for (let j = 0, t = 0; j < half; j++, t += step) {
        const wr = cos[t], wi = sin[t];
        for (let a = j; a < size; a += half * 2) {
          const b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          const ar = re[a], ai = im[a];
          re[a] = ar + xr; im[a] = ai + xi;
          re[b] = ar - xr; im[b] = ai - xi;
        }
      }
    }
  }

  /** Inverse, scaled by 1/size, so inverse(forward(x)) = x. */
  inverse(re: Float64Array, im: Float64Array): void {
    this.forward(im, re);
    const s = 1 / this.size;
    for (let i = 0; i < this.size; i++) { re[i] *= s; im[i] *= s; }
  }
}
