// Complex FFT with precomputed tables (noise reduction and noise profile). Decimation in
// time; after the first two stages, stages are done in fused pairs (about radix 4 speed).

export class FFT {
  readonly n: number;
  private cos: Float64Array;
  private sin: Float64Array;
  private rev: Uint32Array;

  constructor(n: number) {
    if (n < 4 || (n & (n - 1)) !== 0) throw new Error('FFT size must be a power of two');
    this.n = n;
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
  }

  /** transform in place; the inverse is scaled by 1/n */
  transform(re: Float64Array, im: Float64Array, inverse = false): void {
    const { n, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    const sign = inverse ? -1 : 1;
    // first two stages have trivial twiddles
    for (let i = 0; i < n; i += 4) {
      const r0 = re[i] + re[i + 1], i0 = im[i] + im[i + 1];
      const r1 = re[i] - re[i + 1], i1 = im[i] - im[i + 1];
      const r2 = re[i + 2] + re[i + 3], i2 = im[i + 2] + im[i + 3];
      const r3 = re[i + 2] - re[i + 3], i3 = im[i + 2] - im[i + 3];
      re[i] = r0 + r2; im[i] = i0 + i2;
      re[i + 2] = r0 - r2; im[i + 2] = i0 - i2;
      // multiply (r3, i3) by -i (forward) or +i (inverse)
      const tr = sign * i3, ti = -sign * r3;
      re[i + 1] = r1 + tr; im[i + 1] = i1 + ti;
      re[i + 3] = r1 - tr; im[i + 3] = i1 - ti;
    }
    // two stages at a time: blocks of 4q from four quarters of q
    let q = 4;
    for (; q * 4 <= n; q *= 4) {
      const size = q * 4;
      const inner = n / (q * 2);
      const outer = n / size;
      for (let k = 0; k < q; k++) {
        const w1r = cos[k * inner], w1i = sign * sin[k * inner];
        const w2r = cos[k * outer], w2i = sign * sin[k * outer];
        const w3r = cos[(k + q) * outer], w3i = sign * sin[(k + q) * outer];
        for (let a = k; a < n; a += size) {
          const b = a + q, c = b + q, d = c + q;
          const br = re[b] * w1r - im[b] * w1i, bi = re[b] * w1i + im[b] * w1r;
          const dr = re[d] * w1r - im[d] * w1i, di = re[d] * w1i + im[d] * w1r;
          const a0r = re[a] + br, a0i = im[a] + bi, a1r = re[a] - br, a1i = im[a] - bi;
          const c0r = re[c] + dr, c0i = im[c] + di, c1r = re[c] - dr, c1i = im[c] - di;
          const t0r = c0r * w2r - c0i * w2i, t0i = c0r * w2i + c0i * w2r;
          const t1r = c1r * w3r - c1i * w3i, t1i = c1r * w3i + c1i * w3r;
          re[a] = a0r + t0r; im[a] = a0i + t0i;
          re[c] = a0r - t0r; im[c] = a0i - t0i;
          re[b] = a1r + t1r; im[b] = a1i + t1i;
          re[d] = a1r - t1r; im[d] = a1i - t1i;
        }
      }
    }
    // an odd number of remaining stages leaves one
    if (q < n) {
      for (let k = 0; k < q; k++) {
        const wr = cos[k], wi = sign * sin[k];
        const a = k, b = k + q;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
    if (inverse) {
      for (let i = 0; i < n; i++) {
        re[i] /= n;
        im[i] /= n;
      }
    }
  }
}

/** periodic Hann window */
export function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}
