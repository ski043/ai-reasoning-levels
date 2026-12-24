// One stretch of playback: turns the seconds that have passed into the frame to show.

export interface Limits { /** Frames, end exclusive. */ start: number; end: number; loop: boolean }

export class Run {
  /** `hold`: waiting for pictures or sound, the clock stands still. */
  phase: 'hold' | 'run' = 'hold';
  /** Whether the clock is the sound. */
  audible: boolean;
  /** performance.now() when the present phase began. */
  since: number;
  /** The first start waits for less than going on after a hitch. */
  begun = false;
  /** Frame on screen. */
  shown = -1;
  /** performance.now() since when the frame that is due is not ready, or 0. */
  lateSince = 0;
  /** Only key frames are decoded, because everything was too much. */
  coarse = false;
  #from: number;
  /** Seconds that had passed at #from. */
  #origin = 0;
  /** Page clock, used without sound. */
  #seconds = 0;
  #startedAt = 0;

  constructor(from: number, readonly rate: number, readonly fps: number, public limits: Limits, audible: boolean, now: number) {
    this.#from = from;
    this.audible = audible;
    this.since = now;
    this.coarse = Math.abs(rate) >= 8;
  }

  /** Every so many project frames one is shown. */
  get stride(): number { const r = Math.abs(this.rate); return r <= 2 ? 1 : Math.max(1, Math.ceil((r * this.fps) / 30)); }

  // -------------------------------------------------------------- the page clock

  startClock(now: number): void { this.#startedAt = now; }
  stopClock(now: number): void { this.#seconds = this.clock(now); this.#startedAt = 0; }
  clock(now: number): number { return this.#seconds + (this.#startedAt ? Math.max(0, now - this.#startedAt) / 1000 : 0); }
  /** From now on `clock` counts, which goes on where the sound stopped. */
  leaveSound(seconds: number): void { this.audible = false; this.#seconds = seconds; this.#startedAt = 0; }

  // -------------------------------------------------------------- where playback is

  /** Position in frames, with fraction. */
  positionAt(seconds: number): number {
    const p = this.#from + (seconds - this.#origin) * this.rate * this.fps, { start, end, loop } = this.limits, length = end - start;
    if (!loop || length <= 0 || (p >= start && p < end)) return p;
    return start + ((((p - start) % length) + length) % length);
  }

  /** Other limits from here on. */
  setLimits(limits: Limits, seconds: number): void {
    this.#from = this.positionAt(seconds);
    this.#origin = seconds;
    this.limits = limits;
  }

  isOver(position: number): boolean {
    const { start, end, loop } = this.limits;
    return end <= start || (!loop && (this.rate > 0 ? position >= end : position <= start - 1));
  }

  /** The frame to show at a position. */
  frameAt(position: number): number {
    const { start, end } = this.limits, { stride } = this;
    let n = this.rate > 0 ? Math.floor(position + 1e-3) : Math.ceil(position - 1e-3);
    // Screen refreshes do not hit the middle of a frame. One that comes a little late is still shown, not skipped.
    if (stride === 1 && this.shown >= 0) {
      const step = Math.sign(this.rate), into = this.rate > 0 ? position - n : n - position;
      if (n === this.shown + 2 * step && into < 0.4) n = this.shown + step;
    }
    n -= n % stride;
    return Math.min(end - 1, Math.max(start, n));
  }

  /** The next `count` frames that will be shown, beginning with `n`. */
  following(n: number, count: number, step = this.stride): number[] {
    const { start, end, loop } = this.limits, out: number[] = [], by = step * Math.sign(this.rate);
    for (let i = 0, at = n; i < count; i++, at += by) {
      if (at >= end || at < start) {
        if (!loop) break;
        at = this.rate > 0 ? start : end - 1;
        at = Math.max(start, at - (at % this.stride));
        if (out.includes(at)) break;
      }
      if (i && at === n) break;
      out.push(at);
    }
    return out;
  }
}
