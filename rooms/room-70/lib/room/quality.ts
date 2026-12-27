import type * as THREE from "three";
import type { Quality } from "./layout";

/** First guess from the name of the graphics chip; the resolution then follows the measured speed. */
export function guessQuality(renderer: THREE.WebGLRenderer): Quality {
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return "low";
  if (/apple m\d+ (pro|max|ultra)|rtx|radeon (rx|pro w?[67])|arc\W+a7/i.test(name)) return "high";
  if (/intel|uhd|iris|adreno|mali|powervr/i.test(name)) return /arc|iris.*xe/i.test(name) ? "medium" : "low";
  return "medium";
}

/** Keeps the picture smooth by drawing fewer pixels when the computer cannot keep up. */
export class Resolution {
  scale: number;
  private frames = 0;
  private spent = 0;
  private calmFor = 0;
  private slowFor = 0;
  private ceiling: number;
  private gap = false;
  /** What there was before the last reduction, until it is known whether that has helped. */
  private before: { scale: number; ceiling: number; average: number } | null = null;
  /** Time between two pictures that fewer pixels do not shorten: the screen's own rhythm, or a slow processor. */
  private rhythm = 0;
  private rhythmFor = 0;

  constructor(private readonly max: number, private readonly min: number) {
    this.scale = this.ceiling = max;
  }

  /** Feed with the time between two frames; returns true when `scale` has changed. */
  frame(dt: number) {
    // one long gap is a hidden tab, several in a row are a slow computer
    const first = dt > 0.25 && !this.gap;
    this.gap = dt > 0.25;
    if (first) return false;
    this.frames++;
    this.spent += Math.min(dt, 0.6);
    if (this.spent < 0.75) return false;
    const average = this.spent / this.frames;
    const span = this.spent;
    this.frames = this.spent = 0;

    if (this.before) {
      const { scale, ceiling, average: old } = this.before;
      this.before = null;
      if (average > old * 0.94) {
        [this.scale, this.ceiling, this.rhythm, this.rhythmFor, this.slowFor] = [scale, ceiling, average, 0, 0];
        return true;
      }
    }
    // the computer may only have been busy with something else, so the question is asked again from time to time
    this.rhythmFor += span;
    if (this.rhythm && (average < this.rhythm * 0.8 || this.rhythmFor > 120)) this.rhythm = 0;

    if (average > Math.max(1 / 50, this.rhythm * 1.1)) {
      this.calmFor = 0;
      this.slowFor += span;
      if (this.slowFor < 1.4 || this.scale <= this.min) return false;
      this.slowFor = 0;
      this.before = { scale: this.scale, ceiling: this.ceiling, average };
      if (this.scale < this.max) this.ceiling = Math.max(this.min, this.scale * 0.97);
      this.scale = Math.max(this.min, this.scale * Math.max(0.72, Math.sqrt(1 / 60 / average)));
      return true;
    }
    this.slowFor = 0;
    this.calmFor += span;
    // what was too much once may have been somebody else's fault
    if (this.calmFor > 45 && this.scale >= this.ceiling && this.ceiling < this.max) this.ceiling = Math.min(this.max, this.ceiling * 1.12);
    if (average < Math.max(1 / 57, this.rhythm * 1.05) && this.calmFor > 6 && this.scale < this.ceiling) {
      this.calmFor = 0;
      this.scale = Math.min(this.ceiling, this.scale * 1.12);
      return true;
    }
    return false;
  }
}
