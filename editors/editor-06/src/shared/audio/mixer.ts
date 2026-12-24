import type { CompiledProject, MediaLookup } from '../timing';
import { voicesOf } from '../timing';
import { BLOCK, clamp, type PcmReader } from './base';
import { LIMITER_MEMORY, Limiter } from './limiter';
import { RAMP, buildRuns, type Run } from './run';
import { sameMapping } from './source';

export interface PcmNeed { mediaId: string; start: number; count: number }

/** Ranges of one file closer together than this are loaded as one. */
const JOIN = 4800;

/**
 * Mixes the sound of a project. Positions are samples of the timeline at 48 kHz.
 * Consecutive render() calls are seamless whatever their sizes; after a jump, effects are brought up to date first.
 */
export class Mixer {
  private runs: Run[] = [];
  /** Sounds that were just removed or replaced and are fading out. */
  private leaving: Run[] = [];
  private master = 1;
  private masterFrom = 1;
  private masterRamp = NaN;
  private limiter = new Limiter();
  /** The sample after the last one delivered. */
  private position = NaN;
  /** The next block to mix. The limiter looks ahead, so this is one block further than what is heard. */
  private next = 0;
  /** The finished block. */
  private ready = -1;
  private readonly busL = new Float32Array(BLOCK);
  private readonly busR = new Float32Array(BLOCK);
  private readonly outL = new Float32Array(BLOCK);
  private readonly outR = new Float32Array(BLOCK);

  constructor(cp: CompiledProject, media: MediaLookup) {
    this.runs = buildRuns(voicesOf(cp, media), media);
    this.master = masterOf(cp);
  }

  /** Takes over a changed project. What did not change goes on undisturbed, everything else glides. */
  update(cp: CompiledProject, media: MediaLookup): void {
    const old = this.runs, k = this.next;
    this.runs = buildRuns(voicesOf(cp, media), media);
    const master = masterOf(cp);
    if (Number.isNaN(this.position)) { this.master = master; return; }
    if (master !== this.master) { this.masterFrom = this.masterAt(k * BLOCK); this.masterRamp = k * BLOCK; this.master = master; }

    const free = new Set(old);
    const byMember = new Map<string, Run[]>();
    for (const r of old) for (const m of r.members) { const list = byMember.get(m.voice.id); if (list) list.push(r); else byMember.set(m.voice.id, [r]); }
    const fits = (o: Run, r: Run) => free.has(o) && o.structure === r.structure && sameMapping(o.map, r.map);
    const adopt = (r: Run, o: Run) => { free.delete(o); r.inherit(o, k); };
    const open: Run[] = [];
    // First whatever is exactly the same, then what only had a slider moved.
    for (const r of this.runs) {
      const o = r.members.flatMap((m) => byMember.get(m.voice.id) ?? []).find((c) => c.key === r.key && fits(c, r));
      if (o) adopt(r, o); else open.push(r);
    }
    for (const r of open) {
      const o = r.members.flatMap((m) => byMember.get(m.voice.id) ?? []).find((c) => fits(c, r));
      if (o) adopt(r, o); else r.appear(k);
    }
    for (const o of free) if (o.vanish(k)) this.leaving.push(o);
  }

  private masterAt(n: number): number {
    const x = (n - this.masterRamp) / RAMP;
    return x < 1 ? this.masterFrom + (this.master - this.masterFrom) * Math.max(0, x) : this.master;
  }

  /** First block to mix for output from block k when playback jumps there. */
  private startFor(k: number): number { return Math.max(Math.min(0, k), k - LIMITER_MEMORY); }

  /** The file samples that render(from, count) will read. */
  needs(from: number, count: number): PcmNeed[] {
    if (count <= 0) return [];
    const jump = from !== this.position;
    const k0 = jump ? this.startFor(Math.floor(from / BLOCK)) : this.next;
    const k1 = Math.floor((from + count - 1) / BLOCK) + 1;
    if (k1 < k0) return [];
    const ranges = new Map<string, { start: number; end: number }[]>();
    const add = (mediaId: string, start: number, length: number) => {
      const list = ranges.get(mediaId), r = { start, end: start + length };
      if (list) list.push(r); else ranges.set(mediaId, [r]);
    };
    for (const r of this.runs) r.needs(k0, k1, jump, add);
    if (!jump) for (const r of this.leaving) r.needs(k0, Math.min(k1, k0 + RAMP / BLOCK), false, add);
    const out: PcmNeed[] = [];
    for (const [mediaId, list] of ranges) {
      list.sort((a, b) => a.start - b.start);
      let last = list[0];
      const push = () => out.push({ mediaId, start: last.start, count: last.end - last.start });
      for (const r of list.slice(1)) {
        if (r.start <= last.end + JOIN) last.end = Math.max(last.end, r.end); else { push(); last = r; }
      }
      push();
    }
    return out;
  }

  /** Writes the `count` samples from `from` on into left and right (from index 0). */
  render(from: number, count: number, pcm: PcmReader, left: Float32Array, right: Float32Array): void {
    if (count <= 0) return;
    if (from !== this.position) this.jump(from);
    for (let done = 0; done < count;) {
      const n = from + done, k = Math.floor(n / BLOCK);
      while (this.ready < k) this.step(pcm);
      const at = n - k * BLOCK, size = Math.min(BLOCK - at, count - done);
      left.set(at === 0 && size === BLOCK ? this.outL : this.outL.subarray(at, at + size), done);
      right.set(at === 0 && size === BLOCK ? this.outR : this.outR.subarray(at, at + size), done);
      done += size;
    }
    this.position = from + count;
  }

  private jump(from: number): void {
    this.limiter = new Limiter();
    this.leaving = [];
    this.masterRamp = NaN;
    for (const r of this.runs) r.reset();
    this.next = this.startFor(Math.floor(from / BLOCK));
    this.ready = this.next - 2;
  }

  /** Mixes one more block and finishes the one before it. */
  private step(pcm: PcmReader): void {
    const { busL, busR } = this, k = this.next;
    busL.fill(0); busR.fill(0);
    for (const r of this.runs) r.render(k, pcm, busL, busR);
    if (this.leaving.length) {
      for (const r of this.leaving) r.render(k, pcm, busL, busR);
      this.leaving = this.leaving.filter((r) => !r.finished(k + 1));
    }
    const a = this.masterAt(k * BLOCK), b = this.masterAt((k + 1) * BLOCK);
    if (a !== 1 || b !== 1) for (let i = 0; i < BLOCK; i++) { const g = a + ((b - a) * i) / BLOCK; busL[i] *= g; busR[i] *= g; }
    this.limiter.process(busL, busR, this.outL, this.outR);
    this.ready = k - 1;
    this.next = k + 1;
  }
}

const masterOf = (cp: CompiledProject) => clamp(cp.project.master?.volume ?? 1, 0, 2);
