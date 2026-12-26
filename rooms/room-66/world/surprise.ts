import * as THREE from "three";
import { Glass } from "./effects";
import { at, damp, lerp, pulse, smooth } from "./util";
import type { World } from "./world";

const END = 42;
const YEAR = () => {
  const d = new Date();
  return String(d.getMonth() > 5 ? d.getFullYear() + 1 : d.getFullYear());
};

/**
 * What the red button does. The village is a snow globe on a chest of drawers,
 * the moon is a clock, and the mountain is the cat. It wakes, taps the glass,
 * and tips the globe; the clock strikes twelve; then it goes back to sleep and
 * the hands return to five to midnight, so it can all happen again.
 */
export class Surprise {
  running = false;
  jolt = 0;
  private t = 0;
  private cue = 0;
  private lampsBefore = true;
  private musicBefore = true;
  private creep = -5;
  private startedAt = 0;

  constructor(private w: World) {}

  private score: [number, () => void][] = [
    [0.15, () => this.w.sound.bell(0.3)],
    [0.7, () => { this.w.sound.scratch(); this.w.sound.playing = false; this.w.toggleLamps(false); }],
    [1.5, () => this.w.sound.rumble(4, 0.55)],
    [1.7, () => this.lead(1.25, 1.15, -0.08, 0.07)],
    [3.2, () => this.w.openDoors(true)],
    [4.6, () => this.w.sound.meow()],
    [5.2, () => this.w.say("The mountain is awake.")],
    [6.4, () => this.w.sound.rumble(3.4, 0.7)],
    [7.0, () => this.lead(1.3, 4.25, -0.06, 0.15)],
    [13.0, () => this.tap(0.75)],
    [14.4, () => this.tap(0.9)],
    [15.9, () => this.tap(1.3)],
    // the third tap throws the guest back through the open doors
    [16.0, () => { this.lead(0.3, -1.65, -0.16, 0.03); this.w.sound.rumble(6, 0.6); this.w.sound.playing = true; this.w.sound.tempo = 1.9; }],
    // a loose contact: the lamps come back on while everything flies
    ...[16.3, 16.45, 16.7, 16.8, 17.0].map((t, i): [number, () => void] => [t, () => this.w.toggleLamps(i % 2 === 0)]),
    [17.6, () => this.w.sound.rattle(0.2)],
    [19.4, () => this.w.sound.rattle(0.2)],
    [21.9, () => { this.lead(1.3, 4.25, 0.10, 0.20); this.w.toggleLamps(false); }],
    ...Array.from({ length: 12 }, (_, i): [number, () => void] => [22.6 + i * 0.62, () => this.strike(i)]),
    [26.2, () => this.w.say(`Happy New Year. Welcome to ${YEAR()}.`)],
    [30.0, () => { this.w.sound.tempo = 1; this.w.lampsOn = this.lampsBefore; this.w.sound.click(); }],
    [33.0, () => this.w.sound.meow()],
    [39.5, () => this.w.say("Five to midnight again. It must like you: it went back to sleep.")],
  ];

  start() {
    if (this.running) return;
    this.running = true;
    this.startedAt = performance.now() + 400;
    this.t = 0;
    this.cue = 0;
    this.lampsBefore = this.w.lampsOn;
    this.musicBefore = this.w.sound.playing;
  }

  /** Moves the guest to where the view is, unless they have started walking themselves. */
  private lead(x: number, y: number, yaw: number, pitch: number) {
    const c = this.w.controls;
    if (c.lastMove > this.startedAt) return;
    if (x === 1.25 && y > 0 && c.outside) {
      c.leavePose();
      c.lookAt(yaw, 0.15, 1.6);
    } else c.glideTo(x, y, yaw, pitch);
  }

  private tap(strength: number) {
    this.jolt = strength;
    this.w.sound.thump(Math.min(1, strength));
  }

  private strike(i: number) {
    const f = this.w.fireworks;
    this.w.sound.chime();
    const shots = i === 0 ? 3 : i > 9 ? 2 : 1;
    for (let k = 0; k < shots; k++) {
      // to both sides of the cat, high enough to clear the roofs
      const n = i * 2 + k, left = n % 3 !== 1;
      const x = left ? -46 + ((n * 17) % 34) : 34 + ((n * 7) % 12), y = 36 + ((n * 11) % 18), z = 15 + ((n * 7) % 17);
      f.burst(at(x, y, z), 7 + ((i * 5) % 6));
      this.w.sound.firework((y - 30) / 40);
    }
    if (i === 4) f.spell(YEAR(), at(-23, 44, 21), 15);
  }

  update(dt: number) {
    const m = this.w.mood, cat = this.w.cat;
    this.jolt = damp(this.jolt, 0, 3.2, dt);
    if (!this.running) {
      // Time creeps towards midnight, but never gets there by itself.
      this.creep = Math.min(-1, this.creep + dt / 60);
      m.clock = this.creep + (this.creep === -1 ? Math.max(0, Math.sin(performance.now() / 500)) * 0.12 : 0);
      return;
    }
    this.t += dt;
    const t = this.t;
    while (this.cue < this.score.length && this.score[this.cue][0] <= t) this.score[this.cue++][1]();

    const back = smooth(35, 40, t); // everything returns
    m.village = 1 - pulse(0.8, 1.6, 22.4, 23, t) * 0.93;
    m.fairy = 1 - pulse(0.8, 1.4, 16.3, 17, t) * 0.88;
    m.backdrop = 0.30 + pulse(7, 12, 35, 40, t) * 0.45 - pulse(0.8, 2, 4, 7, t) * 0.12;
    m.purr = pulse(6, 9, 15.6, 16, t) * 0.5 + pulse(28, 31, 38, 41.5, t) * 0.6;

    // the cat
    const p = cat.pose, u = cat.u;
    p.rise = smooth(6.2, 10.2, t) * (1 - smooth(34.5, 40, t));
    p.tilt = pulse(9.5, 10.6, 12, 12.8, t) * 0.24 + pulse(18, 20, 26, 28, t) * -0.20;
    p.nod = pulse(16, 17, 19, 21, t) * 0.10 + pulse(35, 37, 39, 41, t) * 0.08;
    p.paw = pulse(11.4, 12.2, 17.0, 17.8, t);
    p.push = Math.max(pulse(12.85, 13, 13.3, 13.7, t), pulse(14.25, 14.4, 14.7, 15.1, t), pulse(15.7, 15.9, 16.8, 17.3, t));
    // slow blinks: once when it has seen you, twice when it forgives you
    const blink = Math.max(pulse(10.7, 10.85, 10.9, 11.1, t), pulse(30.4, 31.0, 31.5, 32.2, t), pulse(33.4, 33.9, 34.1, 34.6, t) * 0.8);
    u.uOpen.value = Math.max(0, smooth(3.6, 5.4, t) * (t < 6 ? 0.72 : 1) * (1 - blink) * (1 - smooth(36.5, 39.2, t)));
    u.uPupil.value = lerp(0.06, 0.24, smooth(7, 9, t)) + pulse(10.8, 12.4, 27, 30, t) * 0.62;
    u.uGlow.value = pulse(3.6, 4.6, 36.5, 39, t) * lerp(1.2, 0.12, smooth(8, 11, t));
    u.uLook.value.set(-0.25 + 0.35 * pulse(11.6, 12.4, 16, 17, t) - 0.9 * pulse(23, 23.6, 27, 28, t), -0.35 * smooth(6, 10, t) + pulse(22.8, 23.6, 27, 28, t) * 0.7);
    u.uWarm.value.setRGB(0.95, 0.62, 0.36).multiplyScalar(smooth(6, 11, t) * (1 - back) * (0.55 + 0.6 * m.village));
    u.uHaze.value = 1 - smooth(5.5, 10, t) * (1 - back);

    // breath and paw print on the glass
    const g = this.w.glass.u;
    g.uFogAt.value.copy(Glass.toward(at(12, 76, 17)));
    g.uFog.value = pulse(10.4, 11.4, 12.4, 16, t) * 0.9 + pulse(29.5, 30.6, 32, 35, t) * 0.7;
    g.uPrintAt.value.copy(Glass.toward(at(-6.5, 76, 21)));
    g.uPrint.value = pulse(13, 13.2, 28, 38, t);

    // the globe is tipped, and tipped back
    const tip = pulse(15.9, 17.4, 20.6, 23.4, t);
    m.storm = pulse(15.9, 17.0, 23, 35, t);
    m.float = pulse(16.0, 17.6, 20.8, 23.4, t);
    m.roll = tip * (0.52 * Math.sin((t - 15.9) * 1.15) + 0.10 * Math.sin((t - 15.9) * 2.7)) + this.jolt * 0.03 * Math.sin(t * 20);
    m.pitch = tip * 0.26 * Math.sin((t - 15.9) * 0.85 + 0.4) - tip * 0.05;
    m.gold = pulse(22.5, 23.1, 28, 34, t) * 0.8;

    // the hands race to twelve, then wind back
    m.clock = t < 16 ? this.creep : t < 32 ? lerp(this.creep, 0, smooth(16.5, 22.5, t)) : lerp(0, -5, smooth(33, 38.5, t));

    if (t > END) {
      this.running = false;
      this.creep = -5;
      this.w.sound.playing = this.musicBefore;
      m.storm = m.float = m.roll = m.pitch = m.gold = m.purr = 0;
      m.village = m.fairy = 1;
      m.backdrop = 0.30;
      u.uOpen.value = u.uGlow.value = 0;
    }
  }
}
