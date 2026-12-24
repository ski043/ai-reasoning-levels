// Finds the resolution at which this computer keeps up with a project.

const STEP = 0.7, LOWEST = 0.34;
/** Drawn frames between two decisions, and when it is obvious that drawing takes too long. */
const SAMPLE = 24, HURRY = 5;

export class AutoQuality {
  /** Part of the full size, along each side. */
  level = 1;
  #cost = 0;
  #lost = 0;
  #count = 0;
  #calm = 0;
  /** Going up again did not work above this. */
  #ceiling = 1;
  /** Share of lost frames that led to a lower resolution, and the one before it. */
  #tried: { lost: number; from: number } | null = null;
  /** Frames get lost for other reasons than drawing. */
  #inVain = false;

  /** `cost`: ms spent on drawing. `room`: ms until the next frame is due. `lost`: frames skipped although their pictures were ready. */
  note(cost: number, room: number, lost: number): void {
    this.#cost += cost / room;
    this.#lost += lost;
    if (++this.#count < (this.#cost > this.#count * 1.2 ? HURRY : SAMPLE)) return;
    const load = this.#cost / this.#count, lostShare = this.#lost / (this.#count + this.#lost);
    this.#cost = this.#lost = this.#count = 0;
    if (load > 0.6) this.#lower(load > 1.8 ? STEP ** 2 : STEP);
    else if (lostShare > 0.12 && !this.#inVain) {
      // The graphics card's work cannot be measured, only guessed from what gets lost.
      if (this.#tried && lostShare > this.#tried.lost * 0.7) { this.#inVain = true; this.level = this.#tried.from; return; }
      this.#tried ??= { lost: lostShare, from: this.level };
      this.#lower(STEP);
    } else if (this.level < this.#ceiling && lostShare === 0 && load / STEP ** 2 < 0.35 && ++this.#calm >= 5) {
      this.level = Math.min(this.#ceiling, this.level / STEP);
      if (this.level > 0.95) this.level = 1;
    }
  }

  #lower(step: number): void {
    if (this.#calm > 0) this.#ceiling = this.level * step;
    this.level = Math.max(LOWEST, this.level * step);
    this.#calm = 0;
  }

  /** Another project. */
  reset(): void {
    this.level = this.#ceiling = 1;
    this.#cost = this.#lost = this.#count = this.#calm = 0;
    this.#tried = null;
    this.#inVain = false;
  }
}
