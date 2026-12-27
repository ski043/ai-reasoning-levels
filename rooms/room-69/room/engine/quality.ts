/** Keeps the pictures coming fast enough: slow computers draw fewer pixels, fast ones as many as the screen has. */

/** Pixels of one picture and samples taken for each of them, from the finest to the coarsest. */
const STEPS = [
  { pixels: 2_700_000, samples: 4 },
  { pixels: 2_000_000, samples: 4 },
  { pixels: 1_450_000, samples: 4 },
  { pixels: 1_050_000, samples: 4 },
  { pixels: 760_000, samples: 2 },
  { pixels: 540_000, samples: 2 },
  { pixels: 380_000, samples: 0 },
  { pixels: 240_000, samples: 0 },
];
const SLOW = 1 / 47, FAST = 1 / 57; // seconds for one picture
const WINDOW = 40; // pictures that are looked at together

export class Quality {
  /** There is no graphics card, the processor has to draw everything. */
  readonly weak: boolean;
  private step: number;
  private count = 0;
  private sum = 0;
  private rest = 2; // seconds before the next judgement
  private before = 0; // how long a picture took on the finer step, while the coarser one is on trial
  private calm = 0; // good windows in a row
  private climbs = 2; // how often it may still try a finer step

  constructor(gl: WebGL2RenderingContext) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    this.weak = /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    this.step = this.weak ? STEPS.length - 1 : 0;
  }

  get samples() {
    return STEPS[this.step].samples;
  }

  /** Pixels to draw for every pixel of the page. */
  sharpness(width: number, height: number) {
    return Math.min(2, window.devicePixelRatio, Math.sqrt(STEPS[this.step].pixels / Math.max(1, width * height)));
  }

  /** To be told how long every picture took, in seconds. */
  frame(took: number) {
    if (this.weak || took > 0.4) return; // longer pauses have other reasons
    if ((this.rest -= took) > 0) return;
    this.sum += took;
    if (++this.count < WINDOW) return;
    const pace = this.sum / this.count;
    this.count = this.sum = 0;
    if (this.before && pace > this.before * 0.93) {
      // fewer pixels did not help, so something else sets the pace: a slow screen, or other work
      this.step--;
      this.before = 0;
      this.rest = 30;
    } else if (pace > SLOW && this.step < STEPS.length - 1) {
      this.before = pace;
      this.step++;
      this.rest = 0.5;
      if (this.calm < 0) this.climbs--;
      this.calm = 0;
    } else {
      this.before = 0;
      this.calm = pace < FAST ? this.calm + 1 : 0;
      if (this.calm > 14 && this.step > 0 && this.climbs > 0) {
        this.step--;
        this.calm = -3; // being slow again right now would mean that this climb was a mistake
        this.rest = 0.5;
      }
    }
  }
}
