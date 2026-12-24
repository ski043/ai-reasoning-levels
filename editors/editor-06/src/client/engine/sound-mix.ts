// Mixes ahead of playback. Runs in the worker (sound-worker.ts); kept apart from it so it can be tested without one.
import { Mixer, type PcmNeed } from '@shared/audio/index';
import { compileProject } from '@shared/timing';
import type { PcmStore } from './pcm-store';
import type { SoundProject } from './sound-project';
import { RATE, type Delivery } from './sound-queue';

/** Where playback may go, in samples of the timeline. */
export interface Bounds { start: number; end: number; loop: boolean }
export interface RunOrder extends Bounds { run: number; from: number; /** 0.5..2 */ rate: number }

/** Output samples per block (21 ms). */
const SIZE = 1024;
/** Finished sound waiting to be played: enough for a hiccup, short enough that a change is heard soon. */
const LEAD = 5760, MOST = 14_400;
const READ_AHEAD = 3 * RATE;
/** A scrubbing sound and its soft edges. */
const SNIPPET = 4320, EDGE = 240;
/** Input samples kept from the block before when the speed is not 1. */
const CARRY = 4;

interface Run extends RunOrder {
  /** Next sample of the timeline. */
  at: number;
  /** Output samples made and played. */
  made: number; played: number;
  /** Input samples read. */
  read: number;
  /** The last input samples, for speeds other than 1. */
  carry: { left: Float32Array; right: Float32Array };
  done: boolean;
}

export class SoundMix {
  #mixer: Mixer | null = null;
  #run: Run | null = null;
  #lead = LEAD;
  #working = false;
  #asked = false;
  #snippet: { at: number } | null = null;

  constructor(private readonly pcm: PcmStore, private readonly send: (d: Delivery, transfer: ArrayBuffer[]) => void) {}

  setProject({ project, media }: SoundProject): void {
    const byId = new Map(media.map((m) => [m.id, m])), lookup = (id: string) => byId.get(id), cp = compileProject(project);
    this.pcm.setSilent(media.filter((m) => !m.ready).map((m) => m.id));
    if (this.#mixer) this.#mixer.update(cp, lookup); else this.#mixer = new Mixer(cp, lookup);
    void this.#work();
  }

  start(o: RunOrder): void {
    this.#run = { ...o, at: o.from, made: 0, played: 0, read: 0, carry: { left: new Float32Array(CARRY), right: new Float32Array(CARRY) }, done: false };
    this.#snippet = null;
    void this.#work();
  }
  stop(): void { this.#run = null; }
  /** The end moved, or looping was switched on or off. */
  setBounds(b: Bounds): void { if (this.#run) { Object.assign(this.#run, b); void this.#work(); } }

  played(run: number, samples: number): void {
    if (this.#run?.run !== run) return;
    // Played nearly everything there was: this computer needs more in reserve.
    if (this.#run.made - samples < 512 && !this.#run.done) this.#lead = Math.min(MOST, this.#lead * 1.5);
    this.#run.played = samples;
    void this.#work();
  }

  /** Playback may start here soon. */
  cue(at: number): void {
    if (this.#mixer && !this.#run) this.pcm.prefetch(this.#mixer.needs(at, RATE));
  }
  /** A short sound from this place. Of several in quick succession only the newest is made. */
  scrub(at: number): void {
    this.#snippet = { at };
    void this.#work();
  }

  /** Goes on until there is nothing left to do. A call while it works makes it look once more. */
  async #work(): Promise<void> {
    this.#asked = true;
    if (this.#working) return;
    this.#working = true;
    try {
      while (this.#asked) {
        this.#asked = false;
        while (await this.#step());
      }
    } finally { this.#working = false; }
  }

  /** One block. False when there is nothing to do for now. */
  async #step(): Promise<boolean> {
    const mixer = this.#mixer, run = this.#run;
    if (!mixer) return false;
    if (this.#snippet && !run) return this.#makeSnippet(mixer, this.#snippet);
    if (!run || run.done || run.made - run.played >= this.#lead) return false;
    // While loading, everything may change, so afterwards it starts over.
    const count = Math.floor((run.made + SIZE) * run.rate) - run.read, pieces = this.#pieces(run, run.at, count);
    const loading = this.pcm.prepare(pieces.flatMap((p) => mixer.needs(p.from, p.count)));
    if (loading) { await loading; return true; }
    this.#render(mixer, run, count);
    this.pcm.prefetch(this.#ahead(mixer, run));
    return true;
  }

  /** The stretches of the timeline that follow `at`. After the end there is nothing, or the start again. */
  #pieces(run: Bounds, at: number, count: number): { from: number; count: number }[] {
    const out: { from: number; count: number }[] = [];
    let from = at;
    for (let left = count; left > 0;) {
      if (from >= run.end) { if (!run.loop || run.end <= run.start) break; from = run.start; }
      const size = Math.min(left, run.end - from);
      out.push({ from, count: size });
      from += size; left -= size;
    }
    return out;
  }

  #ahead(mixer: Mixer, run: Run): PcmNeed[] {
    const [first, second] = this.#pieces(run, run.at, READ_AHEAD);
    return [...(first ? mixer.needs(first.from, first.count) : []), ...(second ? mixer.needs(second.from, Math.min(second.count, RATE)) : [])];
  }

  #render(mixer: Mixer, run: Run, count: number): void {
    const left = new Float32Array(count), right = new Float32Array(count);
    let at = 0;
    for (const p of this.#pieces(run, run.at, count)) {
      mixer.render(p.from, p.count, this.pcm, left.subarray(at, at + p.count), right.subarray(at, at + p.count));
      at += p.count;
      run.at = p.from + p.count;
    }
    run.done = at < count || (!run.loop && run.at >= run.end);
    const { carry } = run, phase = run.made * run.rate - run.read;
    const block = run.rate === 1 ? { left, right } : { left: resample(carry.left, left, run.rate, phase), right: resample(carry.right, right, run.rate, phase) };
    run.read += count;
    run.made += SIZE;
    this.send({ type: 'block', run: run.run, ...block, last: run.done }, [block.left.buffer, block.right.buffer]);
  }

  async #makeSnippet(mixer: Mixer, wanted: { at: number }): Promise<boolean> {
    const at = Math.max(0, wanted.at), loading = this.pcm.prepare(mixer.needs(at, SNIPPET));
    if (loading) await loading;
    if (this.#snippet !== wanted || this.#run || loading) return true;
    this.#snippet = null;
    const left = new Float32Array(SNIPPET), right = new Float32Array(SNIPPET);
    mixer.render(at, SNIPPET, this.pcm, left, right);
    for (let i = 0; i < EDGE; i++) {
      const g = i / EDGE, end = SNIPPET - 1 - i;
      left[i] *= g; right[i] *= g; left[end] *= g; right[end] *= g;
    }
    this.send({ type: 'snippet', left, right }, [left.buffer, right.buffer]);
    return true;
  }
}

/**
 * SIZE samples that are `rate` input samples apart, each the mean of what lies between. The input is preceded by the
 * CARRY samples before it, and the result is that much later, so blocks join without a seam. Renews `carry`.
 */
function resample(carry: Float32Array, input: Float32Array<ArrayBuffer>, rate: number, phase: number): Float32Array<ArrayBuffer> {
  const all = new Float32Array(CARRY + input.length), out = new Float32Array(SIZE), width = Math.max(1, Math.round(rate));
  all.set(carry); all.set(input, CARRY);
  for (let i = 0; i < SIZE; i++) {
    const x = phase + i * rate, k = Math.floor(x), f = x - k;
    let sum = 0;
    for (let j = k; j < k + width; j++) sum += all[j] + (all[j + 1] - all[j]) * f;
    out[i] = sum / width;
  }
  carry.set(all.subarray(all.length - CARRY));
  return out;
}
