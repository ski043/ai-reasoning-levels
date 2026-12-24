import { BLOCK, SAMPLE_RATE, clamp, type PcmReader } from './base';
import { Inserts, type FxPlan } from './fx/chain';
import { DENOISE_LISTEN } from './fx/denoise';
import { Source, fileRange, readSamples, sampleAt, type Mapping } from './source';

export type AddNeed = (mediaId: string, start: number, count: number) => void;

/** The sound of an item with its effects, before volume, fades and reverb. Remembers its state from block to block. */
export class Stream {
  readonly left = new Float32Array(BLOCK);
  readonly right = new Float32Array(BLOCK);
  /** Blocks it should run before its first block is heard. */
  readonly lead: number;
  private source: Source;
  private inserts: Inserts;
  /** The block that follows the last one. */
  private next = NaN;

  constructor(readonly map: Mapping, private plan: FxPlan) {
    this.source = new Source(map);
    this.inserts = new Inserts(plan);
    this.lead = Math.ceil((this.source.warmUp + this.inserts.settle * SAMPLE_RATE) / BLOCK) + (this.source.warmUp || this.inserts.settle ? this.inserts.delay : 0);
  }

  set(plan: FxPlan): void { this.plan = plan; this.inserts.set(plan); }
  reset(): void { this.next = NaN; }

  /** Puts block `k` into left and right. If it does not follow the last one, it warms up first, but not before `begin`. */
  render(k: number, begin: number, pcm: PcmReader): void {
    if (this.next !== k && this.lead > 0) {
      this.source = new Source(this.map);
      this.inserts = new Inserts(this.plan);
      const start = Math.max(begin, k - this.lead);
      this.listen(start, pcm);
      for (let b = start; b < start + this.inserts.delay; b++) this.advance(b, pcm);
      for (let b = start; b < k; b++) this.advance(b + this.inserts.delay, pcm);
    }
    this.advance(k + this.inserts.delay, pcm);
    this.next = k + 1;
  }

  private advance(input: number, pcm: PcmReader): void {
    this.source.render(input * BLOCK, pcm, this.left, this.right);
    if (!this.inserts.empty) this.inserts.process(this.left, this.right, input);
  }

  /** Where the noise reduction listens for the noise: just before the start, or as near to it as the file allows. */
  private listenFrom(start: number): number {
    const { map } = this;
    const at = Math.floor(sampleAt(map, start * BLOCK)) - DENOISE_LISTEN;
    const last = Number.isFinite(map.end) ? map.end - DENOISE_LISTEN : Infinity;
    const first = Number.isFinite(map.first) ? map.first : -Infinity;
    return Math.ceil(clamp(at, first, Math.max(first, last)));
  }

  private listen(start: number, pcm: PcmReader): void {
    const listener = this.inserts.listener;
    if (!listener) return;
    const from = this.listenFrom(start);
    for (let i = 0; i < DENOISE_LISTEN; i += BLOCK) {
      readSamples(pcm, this.map, from + i, BLOCK, this.left, this.right);
      listener.listen(this.left, this.right);
    }
    listener.start();
  }

  /** Reports the file samples that render() will read for blocks k0..k1. */
  needs(k0: number, k1: number, begin: number, fresh: boolean, add: AddNeed): void {
    const { map } = this;
    const report = (from: number, to: number) => {
      const [start, count] = fileRange(map, from, to - from);
      if (count > 0) add(map.mediaId, start, count);
    };
    let first = k0 + this.inserts.delay;
    if ((fresh || this.next !== k0) && this.lead > 0) {
      first = Math.max(begin, k0 - this.lead);
      if (this.inserts.listener) { const from = this.listenFrom(first); report(from, from + DENOISE_LISTEN); }
    }
    report(...this.source.range(first * BLOCK, (k1 + this.inserts.delay + 1) * BLOCK));
  }
}
