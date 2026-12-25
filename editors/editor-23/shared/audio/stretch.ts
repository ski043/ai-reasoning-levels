// Pitch-preserving time stretching (WSOLA) that is deterministic and random access.
//
// Output is built from 40 ms Hann grains every 20 ms. Grain j is centred on output sample
// j*HOP and read near source position in + j*HOP*speed, moved by up to SEARCH samples so
// that it continues the previous grain's waveform. That chain of choices is restarted
// every `perBlock` grains, so any position can be computed from at most two blocks. So
// that blocks still join in phase, a block's first grain is aligned to the end of the
// block before it, and that extra shift fades to zero across the block.

export type StereoRead = (from: number, count: number, l: Float32Array, r: Float32Array) => void;

export const HOP = 960;
const GRAIN = HOP * 2;
const SEARCH = 480;
const DECIMATE = 4;
/** how strongly a smaller shift is preferred (keeps transients in place) */
const BIAS = 0.04;

const WINDOW = (() => {
  const w = new Float32Array(GRAIN);
  for (let i = 0; i < HOP; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((Math.PI * i) / HOP);
    w[i + HOP] = 1 - w[i];
  }
  return w;
})();

/** working buffers; one set per stretcher, because a source may itself contain stretchers */
class Workspace {
  l = new Float32Array(HOP + 2 * SEARCH + GRAIN);
  r = new Float32Array(HOP + 2 * SEARCH + GRAIN);
  template = new Float32Array(HOP);
  region = new Float32Array(HOP + 2 * SEARCH);
  templateDec = new Float32Array(HOP / DECIMATE);
  regionDec = new Float32Array((HOP + 2 * SEARCH) / DECIMATE);

  readMono(read: StereoRead, from: number, out: Float32Array): void {
    const n = out.length;
    read(from, n, this.l, this.r);
    for (let i = 0; i < n; i++) out[i] = (this.l[i] + this.r[i]) * 0.5;
  }

  /** shift in [-SEARCH, SEARCH] at which `region` (around the nominal position) best continues `template` */
  bestShift(): number {
    const { template, region, templateDec, regionDec } = this;
    let et = 0;
    for (let i = 0; i < HOP; i++) et += template[i] * template[i];
    if (et < HOP * 1e-8) return 0;
    // coarse search on a decimated copy
    for (let i = 0; i < templateDec.length; i++) {
      const k = i * DECIMATE;
      templateDec[i] = template[k] + template[k + 1] + template[k + 2] + template[k + 3];
    }
    for (let i = 0; i < regionDec.length; i++) {
      const k = i * DECIMATE;
      regionDec[i] = region[k] + region[k + 1] + region[k + 2] + region[k + 3];
    }
    const len = templateDec.length;
    let etd = 0;
    let energy = 0;
    for (let i = 0; i < len; i++) {
      etd += templateDec[i] * templateDec[i];
      energy += regionDec[i] * regionDec[i];
    }
    const lags = (2 * SEARCH) / DECIMATE;
    let best = -Infinity;
    let bestLag = lags / 2;
    for (let m = 0; m <= lags; m++) {
      let c = 0;
      for (let i = 0; i < len; i++) c += regionDec[m + i] * templateDec[i];
      const score = c / Math.sqrt(etd * Math.max(energy, 0) + 1e-12) - BIAS * Math.abs((m * DECIMATE - SEARCH) / SEARCH);
      if (score > best) {
        best = score;
        bestLag = m;
      }
      if (m < lags) energy += regionDec[m + len] * regionDec[m + len] - regionDec[m] * regionDec[m];
    }
    // refine at full rate
    const centre = bestLag * DECIMATE;
    let fine = centre;
    best = -Infinity;
    for (let k = Math.max(0, centre - DECIMATE); k <= Math.min(2 * SEARCH, centre + DECIMATE); k++) {
      let c = 0;
      let e = 0;
      for (let i = 0; i < HOP; i++) {
        const v = region[k + i];
        c += v * template[i];
        e += v * v;
      }
      const score = c / Math.sqrt(et * e + 1e-12) - BIAS * Math.abs((k - SEARCH) / SEARCH);
      if (score > best) {
        best = score;
        fine = k;
      }
    }
    return fine - SEARCH;
  }
}

/**
 * One stretched view of a source. Output sample o corresponds to source sample
 * about in + o*speed; output 0 is exactly source `inSample`.
 */
export class Stretcher {
  private read: StereoRead;
  private inSample: number;
  private speed: number;
  private perBlock: number;
  /** index of the first grain; output before first*HOP is never asked for */
  private first: number;
  /** length of the source, so that grains are not taken from beyond its end */
  private length: number;
  private work = new Workspace();
  private chains = new Map<number, Int32Array>();
  private positions = new Map<number, Float64Array>();

  constructor(read: StereoRead, inSample: number, speed: number, firstOutput = 0, perBlock = 50, length = Infinity) {
    this.read = read;
    this.inSample = inSample;
    this.speed = speed;
    this.perBlock = perBlock;
    this.first = Math.floor(firstOutput / HOP);
    this.length = length;
  }

  /**
   * Source position of grain j. All but the first stay inside the file: the first one's
   * audible half starts exactly at `inSample`, the others would only fetch silence.
   */
  private nominal(j: number): number {
    const at = this.inSample + Math.round(this.speed * j * HOP) - HOP;
    if (j <= this.first) return at;
    return Math.max(0, Math.min(at, this.length - GRAIN));
  }

  private blockOf(j: number): number {
    return Math.max(0, Math.floor((j - this.first) / this.perBlock));
  }

  /** source samples that rendering output [o0, o1) may read */
  span(o0: number, o1: number): { from: number; to: number } {
    const j0 = Math.floor(o0 / HOP);
    const j1 = Math.floor((o1 - 1) / HOP) + 1;
    const b0 = Math.max(0, this.blockOf(j0) - 1);
    const b1 = this.blockOf(j1);
    return {
      from: this.nominal(this.first + b0 * this.perBlock) - 2 * SEARCH,
      to: this.nominal(this.first + (b1 + 1) * this.perBlock - 1) + 2 * SEARCH + GRAIN,
    };
  }

  /** shift of the grain starting at nominal position `at` that continues the grain at `prev` */
  private align(prev: number, at: number): number {
    const w = this.work;
    w.readMono(this.read, prev + HOP, w.template);
    w.readMono(this.read, at - SEARCH, w.region);
    return w.bestShift();
  }

  private chain(b: number): Int32Array {
    let c = this.chains.get(b);
    if (c) return c;
    c = new Int32Array(this.perBlock);
    const a = this.first + b * this.perBlock;
    for (let i = 1; i < this.perBlock; i++) c[i] = this.align(this.nominal(a + i - 1) + c[i - 1], this.nominal(a + i));
    this.chains.set(b, c);
    return c;
  }

  private block(b: number): Float64Array {
    let p = this.positions.get(b);
    if (p) return p;
    const n = this.perBlock;
    const a = this.first + b * n;
    const chain = this.chain(b);
    let join = 0;
    if (b > 0) {
      const prev = this.chain(b - 1);
      join = this.align(this.nominal(a - 1) + prev[n - 1], this.nominal(a));
    }
    p = new Float64Array(n);
    for (let i = 0; i < n; i++) p[i] = this.nominal(a + i) + chain[i] + Math.round(join * (1 - i / (n - 1)));
    this.positions.set(b, p);
    return p;
  }

  /** overwrite l, r with output samples [o0, o0 + count) */
  render(o0: number, count: number, l: Float32Array, r: Float32Array): void {
    const { l: scratchL, r: scratchR } = this.work;
    l.fill(0, 0, count);
    r.fill(0, 0, count);
    const end = o0 + count;
    const j1 = Math.floor((end - 1) / HOP) + 1;
    for (let j = Math.floor(o0 / HOP); j <= j1; j++) {
      const g0 = (j - 1) * HOP;
      const from = Math.max(o0, g0);
      const n = Math.min(end, g0 + GRAIN) - from;
      if (n <= 0) continue;
      const b = this.blockOf(j);
      const i = Math.max(0, j - this.first - b * this.perBlock);
      const src = this.block(b)[i] + (from - g0);
      this.read(src, n, scratchL, scratchR);
      const out = from - o0;
      const w = from - g0;
      for (let k = 0; k < n; k++) {
        const g = WINDOW[w + k];
        l[out + k] += scratchL[k] * g;
        r[out + k] += scratchR[k] * g;
      }
    }
  }
}
