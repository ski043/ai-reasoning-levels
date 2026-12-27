/**
 * What happens when somebody presses the red button: hands take the globe, shake it and put it back, and in the
 * middle of all that snow it becomes midnight. Then the clock thinks better of it, and it can happen again.
 */
import type { Burst } from "./effects";
import { BURSTS } from "./shaders/effects";
import { GLOBE, Matrix4, Quaternion, SMALLER, Vector3, chance, clamp, mix, smooth } from "./space";

/** The moments of the story, in seconds after the button was pressed. */
export const STORY = { reach: 0.7, grip: 1.5, lift: 1.75, shake: 2.5, calm: 6.9, down: 8.1, release: 8.6, free: 9.3, hush: 10.2, midnight: 17.4, back: 49, end: 52 };

export type Cue = "press" | "grip" | "lift" | "swing" | "land" | "dark" | "tick" | "midnight" | "stroke" | "burst" | "launch" | "wind back" | "over";

const S = STORY;
const COLORS = [[1, 0.58, 0.18], [1, 0.13, 0.07], [0.16, 0.95, 0.42], [0.22, 0.42, 1], [0.72, 0.26, 1], [0.95, 0.92, 1], [0.12, 0.80, 0.95], [1, 0.36, 0.50]];
const ROCKET = 1; // seconds from the garden to the burst

type Rocket = { time: number; at: [number, number, number]; color: number[]; second: number[]; kind: Burst["kind"]; size: number; told: number };

function rocket(time: number, seed: number, kind?: Burst["kind"], size = 1): Rocket {
  const dice = (k: number) => chance(seed * 13 + k);
  const first = Math.floor(dice(1) * COLORS.length), other = (first + 1 + Math.floor(dice(2) * (COLORS.length - 1))) % COLORS.length;
  const x = (dice(3) * 2 - 1) * 4.7;
  return {
    time, kind: kind ?? (([0, 0, 0, 1, 1, 2] as const)[Math.floor(dice(4) * 6)]), size, told: 0,
    at: [x, 1.9 + dice(5) * 3.6, 7.0 - Math.abs(x) * 0.22 + dice(6) * 0.5],
    color: COLORS[first], second: COLORS[other],
  };
}

/** The whole display, from the first single rocket to the finale. */
function display() {
  const list: Rocket[] = [rocket(1.1, 1, 0, 1.15), rocket(2.2, 2, 1), rocket(2.9, 3, 0)];
  let t = 4, seed = 10;
  while (t < 27) {
    list.push(rocket(t, seed++));
    if (chance(seed + 500) > 0.55) list.push(rocket(t + 0.22, seed++));
    t += mix(1.2, 0.55, t / 27) * (0.6 + 0.8 * chance(seed + 900));
  }
  const heart = { ...rocket(15.2, 77, 3, 1.35), at: [2.0, 5.1, 6.7] as Rocket["at"], color: COLORS[1], second: COLORS[7] };
  list.push(heart);
  for (let k = 0; k < 9; k++) list.push(rocket(27.4 + k * 0.24, 40 + k, k % 3 === 2 ? 1 : 0, 1.1));
  for (let k = 0; k < 5; k++) list.push({ ...rocket(29.8 + k * 0.12, 60 + k, 2, 1.4), at: [-3.8 + k * 1.9, 4.2 + (k % 2) * 0.8, 6.8] });
  return list.sort((a, b) => a.time - b.time);
}

export class Storm {
  /** Seconds since the button was pressed, or -1. */
  age = -1;
  /** How the globe stands or is held. Only its copy one world further out moves the room itself. */
  readonly globe = SMALLER.clone();
  readonly bursts: Burst[] = [];
  readonly flash: [number, number, number] = [0, 0, 0];
  private rockets: Rocket[] = [];
  private lonely = 24; // seconds until somebody in the garden cannot wait any longer
  private count = 0;
  private told = -1;
  private clockwork = 0; // seconds since the beginning

  constructor(private readonly cue: (cue: Cue, at?: [number, number, number]) => void) {}

  get running() {
    return this.age >= 0;
  }
  /** While the hands hold the globe, nobody can walk away. */
  get holding() {
    return this.age >= 0 && this.age < S.free;
  }
  /** How hard the globe is shaken right now, 0 to 1. */
  get force() {
    return this.age < 0 ? 0 : smooth(S.shake - 0.2, S.shake + 0.5, this.age) * (1 - smooth(S.calm - 0.4, S.calm + 0.2, this.age));
  }
  /** How much snow is in the air. */
  get snow() {
    return this.age < 0 ? 0 : smooth(S.lift, S.shake + 1, this.age) * (1 - 0.72 * smooth(S.down, S.down + 6, this.age)) * (1 - smooth(S.midnight + 6, S.end, this.age));
  }
  get confetti() {
    return this.age < S.midnight ? -1 : this.age - S.midnight;
  }
  /** From midnight until the clock goes back, there is a lot to see in the sky. */
  get festive() {
    return this.age >= S.midnight && this.age < S.back;
  }
  /** Seconds before (-) or after midnight, if the story has taken over the clock. */
  clock(now: number) {
    const { age } = this;
    if (age < S.lift) return null;
    if (age < S.hush) {
      const t = smooth(S.lift, S.hush, age);
      return mix(now, -(S.midnight - S.hush), t) - Math.sin(t * Math.PI) * 5400;  // the hands race back and forth
    }
    if (age < S.back) return age - S.midnight;
    return mix(S.back - S.midnight, -300, smooth(S.back, S.end - 0.4, age));
  }
  /** 0 to 1: how firmly the hands are at the globe. */
  get grip() {
    return this.age < 0 ? 0 : smooth(S.reach, S.grip, this.age) * (1 - smooth(S.release, S.free, this.age));
  }

  press() {
    if (this.running) return false;
    this.age = 0;
    this.told = -1;
    this.count++;
    this.rockets = [];
    return true;
  }

  /** Where the globe is held at a time, seen from the one who holds it. */
  private hold(t: number) {
    const up = smooth(S.lift, S.shake, t) * (1 - clamp((t - S.calm - 0.1) / (S.down - S.calm - 0.1)) ** 2);
    const f = this.force, w = Math.PI * 2;
    const offset = new Vector3(0.050 * Math.sin(w * 1.45 * t) * f, 0.27 * up + 0.030 * Math.sin(w * 2.2 * t + 1) * f, -0.17 * up + 0.022 * Math.sin(w * 1.1 * t) * f);
    const roll = (0.27 * Math.sin(w * 1.45 * t + 0.5) + 0.06 * Math.sin(w * 3.1 * t)) * f, tip = -0.16 * up + 0.15 * Math.sin(w * 0.95 * t + 2) * f;
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tip));
    const middle = GLOBE.clone().setY(0.92);
    const about = new Matrix4().makeTranslation(middle.x + offset.x, middle.y + offset.y, middle.z + offset.z)
      .multiply(new Matrix4().makeRotationFromQuaternion(turn))
      .multiply(new Matrix4().makeTranslation(-middle.x, -middle.y, -middle.z));
    this.globe.multiplyMatrices(about, SMALLER);
  }

  update(dt: number) {
    const before = this.age;
    if (this.running) {
      this.age += dt;
      const passed = (time: number) => before < time && this.age >= time;
      if (before === 0) this.cue("press");
      if (passed(S.grip)) this.cue("grip");
      if (passed(S.lift)) this.cue("lift");
      for (let k = 0; k < 6; k++) if (passed(S.shake + 0.15 + k * 0.69)) this.cue("swing");
      if (passed(S.down)) this.cue("land");
      if (passed(S.down + 0.25)) this.cue("dark");
      const second = Math.floor(this.age - S.midnight);
      if (this.age > S.hush && second < 0 && second !== this.told) this.cue("tick");
      this.told = second;
      if (passed(S.midnight)) {
        this.cue("midnight");
        this.rockets = display();
      }
      for (let k = 0; k < 12; k++) if (passed(S.midnight + k * 1.75)) this.cue("stroke");
      if (passed(S.back)) this.cue("wind back");
      if (this.age >= S.end) {
        this.age = -1;
        this.lonely = 20;
        this.cue("over");
      }
    } else if ((this.lonely -= dt) < 0) {
      this.lonely = 22 + chance(this.count++ + 31) * 26;
      this.rockets = [rocket(this.clockwork + 1.2, 200 + this.count, 0, 0.8)];
    }
    this.clockwork += dt;
    this.hold(this.age);
    this.light();
  }

  private light() {
    const now = this.running ? this.age - S.midnight : this.clockwork;
    this.bursts.length = 0;
    this.flash.fill(0);
    this.rockets = this.rockets.filter((r) => now - r.time < 4.2);
    for (const r of this.rockets) {
      const age = now - r.time;
      if (age < -ROCKET) continue;
      if (r.told === 0) { r.told = 1; this.cue("launch", r.at); }
      if (age >= 0 && r.told === 1) { r.told = 2; this.cue("burst", r.at); }
      if (this.bursts.length < BURSTS) this.bursts.push({ at: r.at, age, color: r.color, second: r.second, kind: r.kind, size: r.size });
      if (age >= 0) {
        const glow = (Math.exp(-age * 6) * 1.7 + Math.exp(-age * 1.6) * 0.55) * r.size;
        for (let c = 0; c < 3; c++) this.flash[c] += (r.color[c] * 0.46 + r.second[c] * 0.18 + 0.14) * glow;
      }
    }
    for (let c = 0; c < 3; c++) this.flash[c] /= 1 + 0.45 * this.flash[c]; // many at once do not blind anybody
  }
}
