import { SAMPLE_RATE, clamp, type PcmReader } from './base';
import { readSamples, type Mapping } from './source';

/** Length of one splice. Two pieces of the original always overlap over this whole stretch. */
const HOP = 960;
/** The search first runs on sound reduced by this factor. */
const COARSE = 8;
const COARSE_HOP = HOP / COARSE;
/** Room for what the resampler still wants to see again. */
const RING = 32768;
/** Below this likeness (hiss, breath, pauses) no place is better than another. */
const UNRELATED = 0.45;
/** Summed power of a stretch at -50 dBFS, as the search sees it. */
const QUIET = COARSE_HOP * (2 * COARSE * 0.003) ** 2;

/** Slow motion magnifies every shift, so allow less of it; 6 ms still finds the period of a deep voice. */
const reachAt = (tempo: number) => Math.round(clamp(0.015 * tempo, 0.006, 0.012) * 1000) * (SAMPLE_RATE / 1000);

/** The file position that belongs to output sample q, and the tempo there. */
export interface Course { at(q: number): number; speedAt(q: number): number }

/**
 * Changes the tempo without changing the pitch (WSOLA). Output sample q belongs to file position `course.at(q)`. The
 * output is made of pieces of the original around these positions; each piece may move by up to `reach` samples so
 * that its wave continues the one before. Positions never drift, wherever playback starts.
 */
export class Stretcher {
  /** The most a piece may move. */
  private readonly reach: number;
  /** Next piece to make: piece j ends up at output samples [j * HOP, (j + 1) * HOP). */
  private piece = NaN;
  /** Where the piece playing at the start of that stretch is taken from. */
  private centre = 0;
  private readonly ringL = new Float32Array(RING);
  private readonly ringR = new Float32Array(RING);
  private oldest = 0;

  private readonly tailL = new Float32Array(HOP);
  private readonly tailR = new Float32Array(HOP);
  private readonly headL: Float32Array;
  private readonly headR: Float32Array;
  private readonly tailMono = new Float64Array(COARSE_HOP);
  private readonly headMono: Float64Array;

  constructor(private readonly map: Mapping, private readonly course: Course, fastest: number) {
    this.reach = reachAt(fastest);
    this.headL = new Float32Array(HOP + 2 * this.reach);
    this.headR = new Float32Array(HOP + 2 * this.reach);
    this.headMono = new Float64Array(this.headL.length / COARSE);
  }

  private target(piece: number): number { return Math.round(this.course.at(piece * HOP)); }

  /** Output samples [from, from + count). Going forward is cheap; anything else starts afresh. */
  read(pcm: PcmReader, from: number, count: number, left: Float32Array, right: Float32Array): void {
    const first = Math.floor(from / HOP), last = Math.floor((from + count - 1) / HOP);
    if (!(from >= this.oldest && first <= this.piece)) {
      this.piece = first;
      this.oldest = first * HOP;
      this.centre = this.target(first);
    }
    while (this.piece <= last) this.make(pcm);
    for (let i = 0; i < count; i++) {
      const at = (from + i) & (RING - 1);
      left[i] = this.ringL[at]; right[i] = this.ringR[at];
    }
  }

  /** File samples touched when output samples [q0, q1) are made from a fresh start. */
  range(q0: number, q1: number): [number, number] {
    const first = Math.floor(q0 / HOP), last = Math.floor((q1 - 1) / HOP);
    return [this.target(first) - HOP - this.reach, this.target(last + 1) + HOP + this.reach];
  }

  private make(pcm: PcmReader): void {
    const { map, tailL, tailR, headL, headR, ringL, ringR } = this;
    const j = this.piece;
    const target = this.target(j + 1), reach = reachAt(this.course.speedAt((j + 1) * HOP));
    readSamples(pcm, map, this.centre, HOP, tailL, tailR);
    readSamples(pcm, map, target - HOP - reach, HOP + 2 * reach, headL, headR);
    const { shift, likeness } = this.search(reach);
    const base = shift + reach;
    for (let i = 0, at = (j * HOP) & (RING - 1); i < HOP; i++, at = (at + 1) & (RING - 1)) {
      const b = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / HOP), a = 1 - b;
      // Unrelated sounds get quieter in the middle of a cross-fade; make up for exactly as much as they are unrelated.
      const g = 1 / Math.sqrt(a * a + b * b + 2 * a * b * likeness);
      ringL[at] = (tailL[i] * a + headL[base + i] * b) * g;
      ringR[at] = (tailR[i] * a + headR[base + i] * b) * g;
    }
    this.centre = target + shift;
    this.piece = j + 1;
    this.oldest = Math.max(this.oldest, (j + 1) * HOP - RING);
  }

  /** Finds the shift within `reach` at which the next piece fits best, and how alike the two are (0..1). */
  private search(reach: number): { shift: number; likeness: number } {
    const { tailL, tailR, headL, headR, tailMono, headMono } = this;
    let tailEnergy = 1e-9;
    for (let i = 0; i < COARSE_HOP; i++) {
      let s = 0;
      for (let k = i * COARSE; k < (i + 1) * COARSE; k++) s += tailL[k] + tailR[k];
      tailMono[i] = s; tailEnergy += s * s;
    }
    for (let i = 0; i < (HOP + 2 * reach) / COARSE; i++) {
      let s = 0;
      for (let k = i * COARSE; k < (i + 1) * COARSE; k++) s += headL[k] + headR[k];
      headMono[i] = s;
    }

    const steps = (2 * reach) / COARSE;
    let energy = 0;
    for (let i = 0; i < COARSE_HOP; i++) energy += headMono[i] * headMono[i];
    let best = -Infinity, bestStep = steps / 2;
    for (let s = 0; s <= steps; s++) {
      let dot = 0;
      for (let i = 0; i < COARSE_HOP; i++) dot += tailMono[i] * headMono[s + i];
      const off = (s * COARSE - reach) / reach;
      // When several places fit equally well, stay close to the true position.
      const score = dot / Math.sqrt(tailEnergy * Math.max(energy, 1e-9)) - 0.04 * off * off;
      if (score > best) { best = score; bestStep = s; }
      if (s < steps) energy += headMono[s + COARSE_HOP] ** 2 - headMono[s] ** 2;
    }

    // Going back to the true position whenever nothing is lost by it lets playback from any point find the same pieces.
    if (best < UNRELATED || tailEnergy < QUIET) return { shift: 0, likeness: Math.max(0, this.compare(reach)) };

    const middle = bestStep * COARSE;
    let likeness = -Infinity, exact = middle;
    for (let c = Math.max(0, middle - COARSE); c <= Math.min(2 * reach, middle + COARSE); c++) {
      const l = this.compare(c);
      if (l > likeness) { likeness = l; exact = c; }
    }
    return { shift: exact - reach, likeness: Math.max(0, likeness) };
  }

  /** Likeness of the end of the last piece and the part of `head` at `c`. */
  private compare(c: number): number {
    const { tailL, tailR, headL, headR } = this;
    let dot = 0, a = 1e-9, b = 1e-9;
    for (let i = 0; i < HOP; i += 3) {
      const x = tailL[i] + tailR[i], y = headL[c + i] + headR[c + i];
      dot += x * y; a += x * x; b += y * y;
    }
    return Math.min(1, dot / Math.sqrt(a * b));
  }
}
