import { Color } from "three";
import type { Cue, SeaState } from "./audio";
import { CLIMB } from "./ocean";
import { clamp, lerp, smooth, SUN_AZIMUTH, world } from "./world";

/** Where the floor of the room floats: the swell laps at the lowest panes. */
const FLOAT_LEVEL = 0.3;
const SURFACED = 24;
const DIVE = 64;
const TOUCHDOWN = DIVE + 16;
const END = TOUCHDOWN + 3.2;
const BREACH = 21.8;
const DEPTH = 3800;

const CUES: [at: number, cue: Cue, gain?: number][] = [
  [0, "button"],
  [0.95, "clamp"],
  [1.75, "clamp", 0.9],
  [2.4, "clamp", 0.85],
  [2.95, "clamp"],
  [3.45, "lurch"],
  [12.5, "whale", 0.8],
  [BREACH - 0.25, "breach"],
  [50.5, "foghorn"],
  [DIVE - 1.6, "clamp", 0.7],
  [DIVE + 1.4, "submerge"],
  [TOUCHDOWN - 0.1, "touchdown"],
];

type Stop = [at: number, top: string, mid: string, low: string, density: number];
const c = (r: number, g: number, b: number) => `${r},${g},${b}`;
/** Water on the way up, by fraction of the climb. */
const COLUMN: Stop[] = [
  [0, c(0.0016, 0.0085, 0.0165), c(0.0042, 0.0225, 0.0335), c(0.0022, 0.0115, 0.0155), 0.05],
  [0.28, c(0.007, 0.034, 0.1), c(0.0045, 0.026, 0.068), c(0.002, 0.011, 0.03), 0.05],
  [0.6, c(0.032, 0.17, 0.32), c(0.011, 0.075, 0.15), c(0.003, 0.024, 0.06), 0.042],
  [0.86, c(0.12, 0.42, 0.52), c(0.03, 0.18, 0.25), c(0.005, 0.045, 0.085), 0.034],
  [1, c(0.07, 0.24, 0.32), c(0.016, 0.085, 0.12), c(0.003, 0.022, 0.036), 0.05],
];
const parsed = COLUMN.map(([at, ...rest]) => [at, ...rest.slice(0, 3).map((s) => new Color(...(String(s).split(",").map(Number) as [number, number, number]))), rest[3]] as [number, Color, Color, Color, number]);

/** Distance covered while speeding up from rest over one unit of time. */
const easeIn = (x: number) => x * x * x - (x * x * x * x) / 2;

function height(t: number, sky: number): number {
  const top = CLIMB;
  if (t < 4) return 0;
  if (t < 9) return 17 * 5 * easeIn((t - 4) / 5);
  if (t < BREACH) return 42.5 + 17 * (t - 9);
  // She leaps, falls back, and settles on the swell.
  const leap = 7.6 * Math.exp(-0.95 * (sky - BREACH)) * Math.sin(2.05 * (sky - BREACH));
  if (t < DIVE) return top + leap;
  const s = t - DIVE, scale = top / 264;
  let down: number;
  if (s < 4) down = 88 * easeIn(s / 4);
  else if (s < 12) down = 44 + 22 * (s - 4);
  else if (s < 16) down = 220 + 44 - 88 * easeIn((16 - s) / 4);
  else down = 264;
  return Math.max(0, top + leap - down * scale);
}

export interface VoyageState {
  /** Seconds since the button was pressed, or -1 at rest. */
  t: number;
  /** The same clock for sky, sun and whale. It does not skip ahead when the guest dives early. */
  sky: number;
  rise: number;
  speed: number;
  shake: number;
  roll: number;
  depth: number;
  bubbles: number;
  sound: SeaState;
  phase: "deep" | "rising" | "surface" | "sinking";
}

const pulse = (t: number, at: number, fall: number) => (t < at ? 0 : Math.exp(-(t - at) * fall));

/** What the red button does. */
export class Voyage {
  private t = -1;
  private nextCue = 0;
  private lastRise = 0;
  /** How far an early dive jumped ahead. */
  private skipped = 0;
  readonly state: VoyageState = { t: -1, sky: -1, rise: 0, speed: 0, shake: 0, roll: 0, depth: DEPTH, bubbles: 0, sound: { motion: 0, above: 0, light: 0 }, phase: "deep" };

  constructor(private readonly play: (cue: Cue, gain?: number) => void) {}

  /** True if the press did something: up from the bottom, or early down from the surface. */
  press(): boolean {
    if (this.t < 0) {
      this.t = 0;
      this.skipped = 0;
      this.nextCue = 0;
      return true;
    }
    if (this.t > SURFACED && this.t < DIVE - 2) {
      this.skipped = DIVE - 1.7 - this.t;
      this.t = DIVE - 1.7;
      this.nextCue = CUES.findIndex(([at]) => at >= DIVE - 1.7);
      this.play("button");
      return true;
    }
    return false;
  }

  /** For testing: jump to a moment of the voyage. */
  seek(t: number) {
    this.t = t;
    this.skipped = 0;
    this.nextCue = CUES.findIndex(([at]) => at >= t);
    this.lastRise = height(t, t);
  }

  update(dt: number, lamp: number): VoyageState {
    const s = this.state;
    if (this.t >= 0) {
      this.t += dt;
      while (this.nextCue >= 0 && this.nextCue < CUES.length && CUES[this.nextCue][0] <= this.t) {
        const [, cue, gain] = CUES[this.nextCue++];
        this.play(cue, gain);
      }
      if (this.t > END) this.t = -1;
    }
    const t = this.t, sailing = t >= 0;
    const sky = sailing ? t - this.skipped : -1;
    s.t = t;
    s.sky = sky;
    s.rise = sailing ? height(t, sky) : 0;
    s.speed = dt > 0 ? clamp((s.rise - this.lastRise) / dt, -30, 30) : s.speed;
    this.lastRise = s.rise;
    s.phase = !sailing ? "deep" : t < SURFACED - 1 ? "rising" : t < DIVE ? "surface" : "sinking";

    const f = clamp(s.rise / CLIMB);
    s.depth = DEPTH * (1 - f);
    const running = clamp(Math.abs(s.speed) / 17);
    const jolts = sailing ? pulse(t, 0.95, 5) + pulse(t, 1.75, 5) * 0.9 + pulse(t, 2.4, 5) * 0.9 + pulse(t, 2.95, 5) * 1.1 + pulse(t, 3.45, 1.6) * 1.1 + pulse(sky, BREACH - 0.1, 1.3) * 2 + pulse(t, DIVE - 1.6, 4) * 0.8 + pulse(t, TOUCHDOWN, 2.2) * 1.8 : 0;
    s.shake = jolts + running * (f < 0.98 ? 0.34 : 0.1);
    const afloat = sailing ? smooth(SURFACED, SURFACED + 3, sky) * smooth(DIVE + 3, DIVE, t) : 0;
    s.roll = afloat;
    s.bubbles = sailing ? clamp(pulse(t, 0.95, 0.35) * 0.8 + running * 1.1 * (t < DIVE ? 1 : 0.7) + pulse(t, TOUCHDOWN, 0.5) * 0.4) : 0;

    // The world outside.
    let i = 0;
    while (i < parsed.length - 2 && f > parsed[i + 1][0]) i++;
    const [a0, top0, mid0, low0, d0] = parsed[i], [a1, top1, mid1, low1, d1] = parsed[i + 1];
    const k = clamp((f - a0) / (a1 - a0));
    world.uWaterTop.value.lerpColors(top0, top1, k);
    world.uWaterMid.value.lerpColors(mid0, mid1, k);
    world.uWaterLow.value.lerpColors(low0, low1, k);
    const own = lerp(lerp(0.3, 1, lamp), 1, smooth(0.05, 0.4, f)); // on the bottom, the only light is the lamp's
    world.uWaterTop.value.multiplyScalar(own);
    world.uWaterMid.value.multiplyScalar(own);
    world.uWaterLow.value.multiplyScalar(own);
    const silt = sailing ? pulse(t, 0.95, 0.5) * 0.35 + pulse(t, 3.5, 0.45) * 0.5 + pulse(t, TOUCHDOWN, 0.6) : 0;
    world.uSilt.value = silt;
    world.uDensity.value = lerp(d0, d1, k) * (1 + silt * 1.1);
    world.uLevel.value = sailing ? CLIMB + FLOAT_LEVEL - s.rise : 400;
    world.uSwell.value = 1;
    world.uBeamDip.value = 1 - smooth(0.7, 1, f) * 0.75;

    // Before sunrise the sky is already paling; the sun itself is saved for last.
    const dawn = !sailing ? 0 : (0.1 + 0.32 * smooth(SURFACED - 2, 38, sky) + 0.58 * smooth(37, 58, sky)) * smooth(DIVE + 5, DIVE, t);
    world.uDawn.value = dawn;
    const elevation = lerp(-4.2, 6.2, sailing ? smooth(36, 63, sky) : 0) * (Math.PI / 180);
    world.uSunDir.value.set(Math.sin(SUN_AZIMUTH) * Math.cos(elevation), Math.sin(elevation), -Math.cos(SUN_AZIMUTH) * Math.cos(elevation));
    const sun = sailing ? smooth(43, 58, sky) * smooth(DIVE + 3.2, DIVE + 1, t) : 0;
    world.uSun.value.setRGB(2.5 * sun, 2.2 * sun, 1.95 * sun);
    world.uFoam.value = sailing ? clamp(pulse(sky, BREACH - 0.35, 1.15) * smooth(BREACH - 0.5, BREACH - 0.2, t) * 1.5 + smooth(DIVE + 0.6, DIVE + 1.5, t) * pulse(t, DIVE + 1.4, 0.9) * 0.5) : 0;
    world.uWet.value = sailing ? smooth(BREACH - 0.3, BREACH, t) * Math.exp(-(sky - BREACH) * 0.11) * smooth(DIVE + 1.6, DIVE + 0.4, t) : 0;

    s.sound.motion = running * (sailing && t > 3.4 && (t < SURFACED || t > DIVE) ? 1 : 0.15);
    s.sound.above = sailing ? smooth(BREACH - 0.2, BREACH + 1.2, t) * smooth(DIVE + 2.6, DIVE + 1.4, t) : 0;
    s.sound.light = sailing ? smooth(28, 58, sky) * smooth(DIVE + 5, DIVE, t) : 0;
    return s;
  }
}
