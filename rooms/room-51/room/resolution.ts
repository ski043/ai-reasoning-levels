const WINDOW = 45;
const SLOW = 21.5;
const FAST = 17.6;
const LOWEST = 0.7;

/**
 * Chooses how many pixels to draw so that the room moves smoothly on slow machines.
 * Fewer pixels only stay if they helped: a browser that caps the page at 30 frames a second is not a slow graphics card.
 */
export class Resolution {
  ratio: number;
  #screen: number;
  #ceiling = Infinity;
  #frames = -60;
  #sum = 0;
  #trial: { ratio: number; average: number } | null = null;
  #capped = false;
  #calm = 0;

  constructor(private readonly most: number) {
    this.#screen = window.devicePixelRatio || 1;
    this.ratio = Math.min(this.#screen, most);
  }

  /** The window moved to another screen, or the guest zoomed the page. */
  screenChanged(): boolean {
    const now = window.devicePixelRatio || 1;
    if (now === this.#screen) return false;
    this.#screen = now;
    this.#ceiling = Infinity;
    this.ratio = Math.min(now, this.most);
    this.#restart();
    return true;
  }

  #restart() {
    this.#frames = -20;
    this.#sum = 0;
    this.#trial = null;
    this.#calm = 0;
  }

  /** Counts one frame. Returns true when `ratio` has changed. */
  frame(milliseconds: number): boolean {
    if (milliseconds > 250) return false; // the tab was hidden
    if (++this.#frames <= 0) return false;
    this.#sum += milliseconds;
    if (this.#frames < WINDOW) return false;
    const average = this.#sum / WINDOW;
    const trial = this.#trial;
    this.#frames = 0;
    this.#sum = 0;
    if (trial) {
      this.#trial = null;
      if (average > trial.average * 0.92) {
        this.#capped = true;
        this.ratio = trial.ratio;
        this.#frames = -20;
        return true;
      }
      this.#ceiling = trial.ratio;
    }
    if (average < SLOW) this.#capped = false;
    if (average > SLOW && !this.#capped && this.ratio > LOWEST) {
      this.#trial = { ratio: this.ratio, average };
      this.ratio = Math.max(LOWEST, this.ratio * 0.84);
      this.#calm = 0;
      this.#frames = -20;
      return true;
    }
    // One step back up after a while of smooth frames, but never to a size that was too slow before.
    this.#calm = average < FAST ? this.#calm + 1 : 0;
    const next = Math.min(this.ratio / 0.84, this.#screen, this.most);
    if (this.#calm >= 8 && next > this.ratio + 0.01 && next < this.#ceiling - 0.01) {
      this.ratio = next;
      this.#calm = 0;
      this.#frames = -20;
      return true;
    }
    return false;
  }
}
