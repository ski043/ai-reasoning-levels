// The playback clock. While sound plays, the audio engine's position is the truth; the
// wall clock only smooths the steps in which that position advances. Without sound
// (reverse, or no usable audio device) the wall clock runs alone.

/** how long the sound clock may stand still before playback goes on without it */
const STALL_MS = 3000;

export class Clock {
  /** 'hold': not running yet */
  mode: 'hold' | 'wall' | 'audio' = 'hold';
  /** true when the sound clock has not moved for a moment */
  waiting = false;
  private rate: number;
  /** timeline position at wall time `at` */
  private pos: number;
  private at = 0;
  private last: number;
  private heard = NaN;
  private heardAt = 0;
  private source: () => number;

  constructor(time: number, rate: number, source: () => number) {
    this.pos = time;
    this.last = time;
    this.rate = rate;
    this.source = source;
  }

  start(mode: 'wall' | 'audio', now: number) {
    this.mode = mode;
    this.at = now;
    this.heard = NaN;
    this.heardAt = now;
    this.waiting = false;
  }

  read(now: number): number {
    if (this.mode === 'hold') return this.pos;
    let time = this.pos + ((now - this.at) / 1000) * this.rate;
    if (this.mode === 'audio') {
      const audio = this.source();
      if (audio !== this.heard) {
        this.heard = audio;
        this.heardAt = now;
        this.waiting = false;
      } else if (now - this.heardAt > STALL_MS) {
        this.mode = 'wall';
        this.waiting = false;
        this.pos = this.last;
        this.at = now;
        return this.last;
      } else if (now - this.heardAt > 300) this.waiting = true;
      const error = audio - time;
      if (!Number.isFinite(error)) return this.last;
      if (Math.abs(error) > 0.05 * Math.max(1, this.rate)) {
        this.pos = audio;
        this.at = now;
        time = audio;
      } else {
        this.pos += error * 0.1;
        time += error * 0.1;
        // small corrections must not run the picture backwards
        if (time < this.last) time = this.last;
      }
    }
    this.last = time;
    return time;
  }
}
