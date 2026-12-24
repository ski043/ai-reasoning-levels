import { Biquad } from '../biquad';

export interface EqGains { bass: number; mid: number; treble: number }

/** Bass and treble shelves and a wide bell in the middle, all in dB. */
export class Eq {
  private readonly bass = new Biquad();
  private readonly mid = new Biquad();
  private readonly treble = new Biquad();
  private now: EqGains;
  private target: EqGains;

  constructor(gains: EqGains) { this.now = this.target = gains; this.tune(); }

  set(gains: EqGains): void { this.target = gains; }

  private tune(): void {
    this.bass.set('lowShelf', 130, 0.7, this.now.bass);
    this.mid.set('bell', 1100, 0.6, this.now.mid);
    this.treble.set('highShelf', 5500, 0.7, this.now.treble);
  }

  process(left: Float32Array, right: Float32Array): void {
    const { now, target } = this;
    if (now !== target) {
      const step = (a: number, b: number) => (Math.abs(b - a) < 0.05 ? b : a + (b - a) * 0.4);
      const next = { bass: step(now.bass, target.bass), mid: step(now.mid, target.mid), treble: step(now.treble, target.treble) };
      this.now = next.bass === target.bass && next.mid === target.mid && next.treble === target.treble ? target : next;
      this.tune();
    }
    this.bass.run(left, right);
    this.mid.run(left, right);
    this.treble.run(left, right);
  }
}
