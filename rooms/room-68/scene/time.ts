/**
 * Story time, in seconds after midnight.
 *
 * Everything that moves in the room is a pure function of this one number:
 * confetti, champagne, fireworks, people. That is what makes it possible to
 * stop the world one second early, let it run, and take it all back exactly.
 */
export const REST = -1;
export const END = 26;
const SLOWING = 3;
const FULL_SPEED = END - SLOWING / 2 - REST;
const RETURN = 5.4;

export type Mode = "still" | "running" | "returning";

/** Twelve strokes, starting exactly at midnight. */
export const STROKES = Array.from({ length: 12 }, (_, i) => i * 1.62);

export const RUN_SECONDS = FULL_SPEED + SLOWING;
export const RETURN_SECONDS = RETURN;

export function easeInOut(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function smooth(from: number, to: number, x: number): number {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
}

export class StoryTime {
  mode: Mode = "still";
  t = REST;
  /** Seconds since the current mode began. */
  age = 0;
  /** Without the faint trembling, for people who prefer less motion. */
  calm = false;
  onChange: (mode: Mode) => void = () => {};

  release(): boolean {
    if (this.mode !== "still") return false;
    this.enter("running");
    return true;
  }

  update(dt: number, now: number): void {
    this.age += dt;
    if (this.mode === "running") {
      if (this.age < FULL_SPEED) {
        this.t = REST + this.age;
      } else {
        const x = clamp01((this.age - FULL_SPEED) / SLOWING);
        this.t = END - (SLOWING / 2) * (1 - x) ** 2;
        if (x >= 1) this.enter("returning");
      }
    } else if (this.mode === "returning") {
      const x = clamp01(this.age / RETURN);
      this.t = END + (REST - END) * easeInOut(x);
      if (x >= 1) this.enter("still");
    } else {
      // Once a second the world tries to go on, and cannot.
      const beat = now % 1;
      this.t = this.calm ? REST : REST + 0.016 * Math.exp(-beat * 6) * Math.sin(beat * 30);
    }
  }

  private enter(mode: Mode): void {
    this.mode = mode;
    this.age = 0;
    if (mode === "still") this.t = REST;
    this.onChange(mode);
  }
}
