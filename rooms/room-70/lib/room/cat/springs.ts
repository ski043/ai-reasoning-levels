import * as THREE from "three";

/** A damped spring; everything on the cat that moves goes through one of these. */
export class Spring {
  velocity = 0;
  constructor(public value = 0, public target = value) {}

  /** `frequency` in rad/s: about 3/frequency seconds to arrive. `damping` 1 is without overshoot. */
  step(dt: number, frequency: number, damping = 1): number {
    // Exact enough and stable for large steps: implicit Euler.
    const f = 1 + 2 * dt * damping * frequency;
    const k = dt * frequency * frequency;
    const det = 1 / (f + dt * k);
    this.value = (f * this.value + dt * this.velocity + dt * k * this.target) * det;
    this.velocity = (this.velocity + k * (this.target - this.value)) / f;
    return this.value;
  }

  kick(velocity: number) {
    this.velocity += velocity;
  }
}

export class SpringVector {
  private readonly axes = [new Spring(), new Spring(), new Spring()];
  readonly target = new THREE.Vector3();
  constructor(readonly value: THREE.Vector3) {
    this.jump(value);
  }

  jump(to: THREE.Vector3) {
    this.value.copy(to);
    this.target.copy(to);
    this.axes.forEach((a, i) => {
      a.value = to.getComponent(i);
      a.velocity = 0;
    });
  }

  step(dt: number, frequency: number, damping = 1): THREE.Vector3 {
    for (let i = 0; i < 3; i++) {
      this.axes[i].target = this.target.getComponent(i);
      this.value.setComponent(i, this.axes[i].step(dt, frequency, damping));
    }
    return this.value;
  }
}

export const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Half a cosine wave from 0 to 1. */
export const easeInOut = (a: number, b: number, x: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01((x - a) / (b - a)));
/** Lets `x` pass while it is small and never more than `by`. */
export const limit = (x: number, by: number) => by * Math.tanh(x / by);
/** Quintic ease without a jerk at either end. */
export const easeSoft = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
