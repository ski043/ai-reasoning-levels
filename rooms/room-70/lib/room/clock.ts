import type * as THREE from "three";

const TWELVE = 12 * 3600;
/** The evening always begins again here. */
export const START = TWELVE - 2 * 60 - 14;
const STICKS_AT = TWELVE - 3;

type Mode = "running" | "stuck" | "still" | "forward" | "back";

const smooth = (t: number) => t * t * (3 - 2 * t);

/** The clock on the wall. It never gets past three seconds to twelve without help. */
export class SuiteClock {
  /** Seconds on the 12-hour dial. */
  seconds = START;
  mode: Mode = "running";
  /** Each time the second hand tries and fails. */
  onStruggle?: () => void;
  onStuck?: () => void;

  private shown = START;
  private speed = 0;
  private lastTick = Math.floor(performance.now() / 1000);
  private struggle = 0;
  private attempts = 0;
  private travel = { from: 0, to: 0, t: 0, seconds: 1 };

  constructor(private hands: { hour: THREE.Object3D; minute: THREE.Object3D; second: THREE.Object3D }) {}

  /** Moves the hands within `seconds` to another time, forwards or backwards. */
  moveTo(time: number, seconds: number) {
    this.travel = { from: this.shown, to: time, t: 0, seconds };
    this.mode = time > this.shown ? "forward" : "back";
  }

  hold() {
    this.mode = "still";
  }

  run() {
    this.mode = "running";
    this.lastTick = Math.floor(performance.now() / 1000);
  }

  update(dt: number) {
    if (this.mode === "forward" || this.mode === "back") {
      const j = this.travel;
      j.t = Math.min(1, j.t + dt / j.seconds);
      this.shown = this.seconds = j.from + (j.to - j.from) * smooth(j.t);
      if (j.t === 1) this.mode = "still";
      this.show();
      return;
    }
    // The hand jumps with the audible tick, which falls on whole seconds of the page's own clock.
    const now = Math.floor(performance.now() / 1000);
    const ticks = now - this.lastTick;
    this.lastTick = now;
    if (ticks > 0 && this.mode === "running") {
      this.seconds = Math.min(this.seconds + ticks, STICKS_AT);
      if (this.seconds >= STICKS_AT) {
        this.mode = "stuck";
        this.attempts = 0;
        this.onStuck?.();
      }
    } else if (ticks > 0 && this.mode === "stuck") {
      this.struggle = 1;
      if (this.attempts++ % 5 === 0) this.onStruggle?.();
    }
    this.struggle = Math.max(0, this.struggle - dt * 3.4);
    const goal = this.seconds + (this.mode === "stuck" ? 0.75 * Math.sin(this.struggle * Math.PI) : 0);
    // a light, slightly springy hand
    const step = Math.min(dt, 0.03);
    this.speed += ((goal - this.shown) * 900 - this.speed * 34) * step;
    this.shown += this.speed * step;
    if (Math.abs(goal - this.shown) > 3) this.shown = goal;
    this.show();
  }

  private show() {
    const turn = Math.PI * 2;
    this.hands.second.rotation.x = ((this.shown % 60) / 60) * turn;
    this.hands.minute.rotation.x = ((this.shown % 3600) / 3600) * turn;
    this.hands.hour.rotation.x = ((this.shown % 43200) / 43200) * turn;
  }
}

export const MIDNIGHT = TWELVE;
