import * as THREE from "three";
import type { Cat } from "./cat";
import { REST } from "./cat";
import { plateau, ramp } from "./noise";
import type { Sound } from "./audio";

/** How long the neighbour needs, from the press to being fast asleep again. */
export const LENGTH = 40;
const TAPS = [11.4, 12.7, 13.6];
const MIDNIGHT = 15.4;

/** The one surprise: the red button wakes the neighbour, who has always wondered about that little globe. */
export class Show {
  /** Seconds since the press; negative while nothing is happening. */
  t = -1;
  storm = 0;
  lift = 0;
  rumble = 0;
  shake = 0;
  fog = 0;
  tap = 0;
  awake = 0;
  front = 0;
  windowShow = 0;
  village = false;
  /** Rotation of the living room as seen from inside the tipping globe. */
  tip = new THREE.Euler();
  lampFactor = 1;
  pawTilt = 0;
  private done = new Set<string>();

  get running() {
    return this.t >= 0;
  }
  press() {
    if (this.running) return false;
    this.t = 0;
    this.done.clear();
    return true;
  }
  private once(key: string, at: number, act: () => void) {
    if (this.t >= at && !this.done.has(key)) {
      this.done.add(key);
      act();
    }
  }

  update(dt: number, cat: Cat, sound: Sound, time: number) {
    if (this.running) this.t += dt;
    const t = this.t;
    if (t > LENGTH) this.t = -1;
    const on = this.running;
    const T = on ? t : 999;

    this.once("sniff", 7.6, () => sound.sniff());
    this.once("mrrp", 9.6, () => sound.mrrp());
    TAPS.forEach((at, i) => this.once(`tap${i}`, at, () => sound.thud([0.55, 0.7, 1.25][i])));
    for (let i = 0; i < 12; i++) this.once(`bell${i}`, MIDNIGHT + i * 0.95, () => sound.bell());
    this.once("music", MIDNIGHT + 1.2, () => {
      sound.beat = 0;
      sound.playing = true;
    });

    // The head: out of sleep, up to the glass, back a little for the fireworks, home to bed.
    const near = on ? ramp(3.4, 7.4, t) * (1 - ramp(30, 36.5, t)) : 0;
    const back = plateau(14.2, 17, 29, 33, T);
    this.awake = on ? ramp(1.4, 4, t) * (1 - ramp(33, 37, t)) : 0;
    const sway = near * (Math.sin(time * 0.55) * 0.05 + Math.sin(time * 0.31) * 0.04);
    const peer = plateau(7.2, 8.4, 10.2, 11.2, T);
    cat.group.position.set(REST.x, REST.y, REST.z + 24 * near);
    cat.offset.set(-0.17 * near + peer * 0.13 + sway, -0.02 * near + back * 0.13, near * 0.76 - back * 0.2 + Math.sin(time * 1.15) * 0.006);
    cat.roll = near * (Math.sin(time * 0.43) * 0.05 + 0.02) + peer * -0.2 + plateau(18, 20, 27, 30, T) * 0.09;
    cat.pitch = 0.1 * (1 - this.awake) - back * 0.12 + near * 0.05;
    cat.yaw = 0.18 * (1 - near) + plateau(19, 20.5, 24, 26, T) * 0.12;
    const blink = on ? Math.max(plateau(9.0, 9.18, 9.24, 9.46, t), plateau(20.4, 20.55, 20.6, 20.8, t), plateau(27.6, 28.2, 28.5, 29.2, t) * 0.8) : 0;
    cat.open = on ? (0.3 * ramp(1.5, 2.6, t) + 0.62 * ramp(3.2, 4.4, t)) * (1 - 0.92 * blink) * (1 - 0.35 * ramp(30, 33, t)) * (1 - ramp(33, 36.5, t)) : 0;
    cat.pupil = 0.55 - plateau(2.2, 5, 9, 11, T) * 0.4 + back * 0.35;
    cat.glow = on ? 0.5 * plateau(1.6, 2.6, 5, 8, t) : 0;
    const idle = Math.max(0, Math.sin(time * 0.7 + 2) * Math.sin(time * 0.23) - 0.72) * 3;
    cat.twitch = (idle + plateau(0.6, 0.8, 1.1, 1.3, T) + plateau(10.4, 10.8, 13.8, 14.6, T) * (0.5 + 0.5 * Math.sin(time * 9))) * Math.sin(time * 22) * 0.6;
    this.front = near;

    // The paw.
    const raised = plateau(10.1, 11.0, 14.3, 15.4, T);
    let push = 0;
    for (const at of TAPS) push = Math.max(push, plateau(at - 0.22, at, at + 0.12, at + 0.42, T));
    cat.paw.visible = raised > 0.001;
    cat.paw.position.set(-14 - (1 - raised) * 12, -112 + raised * 118 - push * 2, -88 + raised * 6 + push * 12.6);
    cat.paw.rotation.set(-0.25 * (1 - push) * raised, 0, 0.12 + push * 0.05);

    // What it does to us: a jolt for each tap, then the whole world leans over and rocks back.
    this.shake = 0;
    this.tap = 0;
    TAPS.forEach((at, i) => {
      const s = T - at;
      if (s > 0 && s < 3) {
        this.shake += [0.5, 0.65, 1][i] * Math.exp(-s * 3.4);
        this.tap = Math.max(this.tap, Math.exp(-s * 1.5));
      }
    });
    const s = T - TAPS[2];
    const rock = s > 0 && s < 14 ? Math.sin(s * 1.75) * Math.exp(-s * 0.34) * ramp(0, 0.5, s) : 0;
    this.tip.set(rock * -0.1, 0, rock * 0.3);
    this.pawTilt = rock;
    this.storm = Math.min(1, plateau(11.4, 11.7, 12, 13.4, T) * 0.35 + plateau(13.6, 14.3, 22, 36, T));
    this.lift = plateau(13.7, 15.4, 22.5, 29, T);
    this.rumble = plateau(1, 2.4, 6, 8, T) * 0.5 + this.shake * 0.8 + Math.abs(rock) * 0.5;
    this.fog = plateau(7.5, 8.3, 9.6, 14, T) * 0.6 + plateau(8.9, 9.6, 10.4, 15, T) * 0.35;
    this.windowShow = plateau(MIDNIGHT - 0.2, MIDNIGHT + 0.6, 31, 35, T);
    this.village = on && t > MIDNIGHT + 1.6 && t < 31;
    const flick = on && t < 2.2 ? (Math.sin(t * 47) * Math.sin(t * 31) > 0.1 ? 0.35 : 1) : 1;
    this.lampFactor = flick * (1 - 0.55 * plateau(2, 3.4, 33, 37, T)) * (1 - 0.4 * Math.min(1, this.shake));
  }

  /** Minutes shown by the clocks. It is always nearly midnight, until it is. */
  minutes(time: number) {
    const calm = 712 + ((time / 60) % 7);
    if (!this.running) return calm;
    return calm + (720 - calm) * ramp(4, MIDNIGHT, this.t) + ramp(MIDNIGHT + 1, 32, this.t) * 2 - ramp(32.5, 38.5, this.t) * (722 - calm);
  }
}
