/**
 * When to start the picture again after the graphics card gave up. A browser may refuse for a while after that (Chrome
 * for two minutes), so this goes on for longer. A card that gives up again and again is left alone.
 */
const LONGEST = 240; // seconds after the last loss
const LOSSES = 4;

export class Patience {
  private tries = 0;
  private losses = 0;
  private since = 0;

  /** The card gave up. */
  lose() {
    this.losses++;
    this.since = performance.now();
  }
  /** Seconds until the next try, or nothing when it is no use any more. */
  next(): number | undefined {
    this.since ||= performance.now();
    if (this.losses > LOSSES || performance.now() - this.since > LONGEST * 1000) return undefined;
    return Math.min(0.4 * 2 ** this.tries++, 8);
  }
  /** It has lasted for more than a moment. */
  get long() {
    return this.tries > 3;
  }
  /** Has anything gone wrong lately? */
  get tried() {
    return this.tries > 0;
  }
  forget() {
    this.tries = this.losses = this.since = 0;
  }
}
