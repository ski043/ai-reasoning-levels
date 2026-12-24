// The last step before the loudspeaker: plays mixed blocks back to back. Runs in the audio thread (sound-worklet.ts),
// or on the page where browsers offer no audio thread.
//
// A "run" is one uninterrupted playback. Runs are numbered; blocks and orders of older runs are ignored.

export interface Block { type: 'block'; run: number; left: Float32Array; right: Float32Array; /** Nothing comes after it. */ last: boolean }
/** A short sound of its own, for scrubbing. */
interface Snippet { type: 'snippet'; left: Float32Array; right: Float32Array }
export type Delivery = Block | Snippet;

export type Order = { type: 'go' | 'hold' | 'stop'; run: number };

export type News =
  /** Enough is there to begin. */
  | { type: 'ready'; run: number }
  /** Sample `played` of the run is heard at `time` of the audio context. */
  | { type: 'started'; run: number; played: number; time: number }
  /** Ran dry and stopped; `ready` follows when it can go on. */
  | { type: 'starved'; run: number };

export const RATE = 48000;
/** Every start and stop is softened over this many samples (2 ms). */
const RAMP = 96;
/** Samples that have to be there to begin (60 ms). */
const ENOUGH = 2880;
/** How often the mixer hears how far playback is, in samples. */
const REPORT = 1024;

interface Tail { left: Float32Array; right: Float32Array; at: number }

export class SoundQueue {
  #run = 0;
  #stopped = 0;
  #blocks: Block[] = [];
  /** Samples of the first block that are already played. */
  #offset = 0;
  #waiting = 0;
  #played = 0;
  #reported = 0;
  #complete = false;
  #announced = false;
  #running = false;
  #started = false;
  /** Samples since the last start, up to RAMP. */
  #risen = 0;
  /** Sounds that go on by themselves: snippets, and the last 2 ms of whatever was cut off. */
  #tails: Tail[] = [];
  #snippet: Tail | null = null;

  /** `consumed`: tells the mixer how many samples of a run are played. */
  constructor(private readonly tell: (n: News) => void, private readonly consumed: (run: number, played: number) => void) {}

  deliver(d: Delivery): void {
    if (d.type === 'snippet') { this.#playSnippet(d); return; }
    if (d.run <= this.#stopped || d.run < this.#run) return;
    if (d.run > this.#run) this.#reset(d.run);
    this.#blocks.push(d);
    this.#waiting += d.left.length;
    this.#complete = d.last;
    if (!this.#running && !this.#announced && (d.last || this.#waiting >= ENOUGH)) { this.#announced = true; this.tell({ type: 'ready', run: d.run }); }
  }

  order(o: Order): void {
    if (o.type === 'stop') {
      this.#stopped = Math.max(this.#stopped, o.run);
      if (o.run >= this.#run) this.#reset(this.#run);
    } else if (o.run === this.#run && o.run > this.#stopped) {
      if (o.type === 'hold') this.#halt();
      else if (!this.#running) { this.#running = true; this.#started = false; this.#risen = 0; }
    }
  }

  /** Fills one buffer. `time`: when its first sample is played, in the time of the audio context. */
  pull(left: Float32Array, right: Float32Array, time: number): void {
    left.fill(0); right.fill(0);
    if (this.#running) this.#play(left, right, time);
    for (const t of this.#tails) mixIn(t, left, right);
    if (this.#tails.length) this.#tails = this.#tails.filter((t) => t.at < t.left.length);
    if (this.#snippet && this.#snippet.at >= this.#snippet.left.length) this.#snippet = null;
  }

  #play(left: Float32Array, right: Float32Array, time: number): void {
    // The end must be known early enough to fade out in front of it.
    if (!this.#complete && this.#waiting < left.length + RAMP) { this.#halt(); this.tell({ type: 'starved', run: this.#run }); return; }
    if (!this.#started) { this.#started = true; this.tell({ type: 'started', run: this.#run, played: this.#played, time }); }
    const count = this.#take(left, right, left.length);
    for (let i = 0; i < count && this.#risen < RAMP; i++, this.#risen++) { const g = this.#risen / RAMP; left[i] *= g; right[i] *= g; }
    if (count < left.length) this.#running = false;
    if (this.#played - this.#reported >= REPORT) { this.#reported = this.#played; this.consumed(this.#run, this.#played); }
  }

  /** Moves samples out of the blocks. Returns how many there were. */
  #take(left: Float32Array, right: Float32Array, count: number): number {
    let done = 0;
    while (done < count && this.#blocks.length) {
      const b = this.#blocks[0], size = Math.min(count - done, b.left.length - this.#offset);
      left.set(b.left.subarray(this.#offset, this.#offset + size), done);
      right.set(b.right.subarray(this.#offset, this.#offset + size), done);
      done += size;
      this.#offset += size;
      if (this.#offset >= b.left.length) { this.#blocks.shift(); this.#offset = 0; }
    }
    this.#waiting -= done;
    this.#played += done;
    return done;
  }

  /** Stops with a short fade. Playback can go on right after the samples used for it. */
  #halt(): void {
    this.#announced = false;
    if (!this.#running) { this.#announce(); return; }
    this.#running = false;
    const left = new Float32Array(RAMP), right = new Float32Array(RAMP), risen = this.#risen / RAMP;
    const count = this.#take(left, right, RAMP);
    for (let i = 0; i < count; i++) { const g = risen * (1 - (i + 1) / RAMP); left[i] *= g; right[i] *= g; }
    this.#tails.push({ left, right, at: 0 });
    this.consumed(this.#run, this.#played);
    this.#announce();
  }
  #announce(): void {
    if (this.#announced || !(this.#complete || this.#waiting >= ENOUGH)) return;
    this.#announced = true;
    this.tell({ type: 'ready', run: this.#run });
  }

  #reset(run: number): void {
    if (this.#running) this.#halt();
    this.#run = run;
    this.#blocks = [];
    this.#offset = this.#waiting = this.#played = this.#reported = this.#risen = 0;
    this.#complete = this.#announced = this.#running = false;
  }

  #playSnippet(s: Snippet): void {
    const old = this.#snippet;
    if (old) {
      // The one before makes room within 2 ms.
      const end = Math.min(old.left.length, old.at + RAMP);
      for (let i = old.at; i < end; i++) { const g = 1 - (i - old.at + 1) / RAMP; old.left[i] *= g; old.right[i] *= g; }
      old.left = old.left.subarray(0, end); old.right = old.right.subarray(0, end);
    }
    this.#snippet = { left: s.left, right: s.right, at: 0 };
    this.#tails.push(this.#snippet);
  }
}

function mixIn(t: Tail, left: Float32Array, right: Float32Array): void {
  const count = Math.min(left.length, t.left.length - t.at);
  for (let i = 0; i < count; i++) { left[i] += t.left[t.at + i]; right[i] += t.right[t.at + i]; }
  t.at += count;
}
