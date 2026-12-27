import * as THREE from "three";
import { BONG_INTERVAL, type RoomAudio } from "./audio";
import type { Cat } from "./cat";
import { MIDNIGHT, START, type SuiteClock } from "./clock";
import type { Confetti } from "./confetti";
import type { Fireworks } from "./fireworks";
import type { GlassDome } from "./glass";
import { BALCONY, GLOBE, ROOM } from "./layout";
import { LooseThings } from "./looseThings";
import type { Player } from "./player";
import type { GlobeSnow, RoomSnow } from "./snow";
import type { Suite } from "./suite";
import type { Village } from "./village";
import type { GiantWorld } from "./world";

/**
 * What happens after the red button has been pressed: the service bell wakes the cat, the cat bats the globe,
 * everything whirls, the jolt frees the clock, and midnight comes after all. Then the evening starts again.
 */

export interface Stage {
  suite: Suite;
  cat: Cat;
  world: GiantWorld;
  village: Village;
  snow: GlobeSnow;
  roomSnow: RoomSnow;
  glass: GlassDome;
  fireworks: Fireworks;
  confetti: Confetti;
  audio: RoomAudio;
  clock: SuiteClock;
  player: Player;
  caption(text: string, seconds?: number): void;
  openDoors(): void;
  popChampagne(): void;
  /** The same with a bang. */
  burstDoors(): void;
}

/** Close to the open door, where the frame does not cut off what is coming. */
export const FRONT_ROW = { x: 0.12, z: -2.8 } as const;
const SHAKE_SECONDS = 8.2;
const PAUSE_BEFORE_MIDNIGHT = 1.9;
const SONG_STARTS_AFTER_BONG = 8;
const SHOW_SECONDS = 33;

type Phase = "idle" | "called" | "shaking" | "waiting" | "midnight" | "ending";
interface Cue {
  at: number;
  run(): void;
}

const CENTRE = new THREE.Vector3(GLOBE.x, GLOBE.y, GLOBE.z);
const DOWN = new THREE.Vector3(0, -1, 0);
const { clamp, smoothstep } = THREE.MathUtils;

/** Quick rise, long decay, zero at both ends. */
const swell = (t: number, rise: number, end: number) => (t <= 0 || t >= end ? 0 : smoothstep(t, 0, rise) * (1 - smoothstep(t, end * 0.45, end)));

export class Midnight {
  phase: Phase = "idle";
  /** Multiplies the brightness of the lamps: flickering, power cut, dimmed for the fireworks. */
  lamps = 1;
  /** Tilt of the head and offset of the eyes. */
  roll = 0;
  readonly shake = new THREE.Vector3();
  /** Direction of "down" as felt inside the globe. */
  readonly gravity = new THREE.Vector3(0, -1, 0);
  /** 0..1, how wild it is. */
  storm = 0;
  /** What the cat is interested in, if not the guest. */
  readonly attention = new THREE.Vector3();
  attentive = false;
  /** The guest has moved on their own since the button was pressed, so they are not led anywhere. */
  independent = false;
  onChange?: (phase: Phase) => void;

  private time = 0;
  private cues: Cue[] = [];
  private sinceBlow = -1;
  private readonly loose: LooseThings;
  private readonly tilt = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly scratch = new THREE.Vector3();
  private readonly pendulum = { x: 0, z: 0, vx: 0, vz: 0 };
  private buttonDepth = 0;
  private buttonPush = 0;
  private bellRing = 0;
  private dimmed = 1;
  private readonly buttonHome: number;

  constructor(private readonly s: Stage) {
    this.loose = new LooseThings(s.suite.loose);
    this.buttonHome = s.suite.node("button").position.z;
  }

  get busy() {
    return this.phase !== "idle";
  }

  private to(phase: Phase, cues: Cue[] = []) {
    this.phase = phase;
    this.time = 0;
    this.cues = cues;
    this.onChange?.(phase);
  }

  press() {
    const { s } = this;
    this.buttonPush = 1;
    s.audio.play("buttonPress");
    if (this.busy) return;
    const button = s.suite.node("button").position;
    s.suite.buttonGlow.value = 0;
    this.independent = false;
    this.attention.copy(button);
    this.to("called", [
      { at: 0.35, run: () => { this.bellRing = 1; s.audio.play("serviceBell"); } },
      { at: 0.5, run: () => s.audio.surprise.begin() },
      { at: 0.7, run: () => { this.attentive = true; s.cat.excitement = 1; } },
      { at: 0.75, run: () => s.openDoors() }, // as if by a draught, so that nothing is in the way of what is coming
      { at: 0.9, run: () => s.player.attend(new THREE.Vector3(1.5, 6.5, -40), 0.8) },
      { at: 1.1, run: () => s.caption("Thank you. Somebody has been told.", 3) },
      { at: 2.5, run: () => s.cat.bat(() => this.blow()) },
      // If the paw should ever miss, midnight must not.
      { at: 6, run: () => this.blow() },
    ]);
  }

  /** The paw hits the glass. */
  private blow() {
    if (this.phase !== "called") return;
    const { s } = this;
    this.sinceBlow = 0;
    s.audio.surprise.paw();
    s.audio.surprise.shake(SHAKE_SECONDS);
    s.clock.hold();
    s.audio.setTickEnabled(false);
    this.to("shaking", [
      { at: 0.35, run: () => s.burstDoors() },
      { at: 1.05, run: () => this.throwBack() },
      { at: SHAKE_SECONDS - 2.1, run: () => this.leadOut() },
      { at: SHAKE_SECONDS - 0.4, run: () => s.audio.surprise.settle() },
      { at: SHAKE_SECONDS, run: () => this.settle() },
    ]);
  }

  /** Whoever stood at the door finds themselves in the middle of the room, where everything is flying about. */
  private throwBack() {
    const { player } = this.s;
    if (this.independent || player.outside || player.calm || Math.hypot(player.position.x - FRONT_ROW.x, player.position.z - FRONT_ROW.z) > 0.8) return;
    const view = [0, 1.75, -6] as const;
    player.stagger(0.1, 1.8, view, 1.6);
    player.attend(new THREE.Vector3(...view), 0.8);
  }

  /** The best place for midnight is the balcony, and the first rocket will not wait. */
  private leadOut() {
    const { player } = this.s;
    if (this.independent) return;
    player.attend(null);
    player.walkTo(0, -4.95, undefined, [0, 4.6, -30]);
  }

  private settle() {
    const { s } = this;
    this.sinceBlow = -1;
    this.loose.reset();
    if (this.independent) s.player.attend(new THREE.Vector3(0, 5.5, -30), 0.5);
    s.clock.moveTo(MIDNIGHT, PAUSE_BEFORE_MIDNIGHT - 0.25);
    this.to("waiting", [{ at: PAUSE_BEFORE_MIDNIGHT, run: () => this.strike() }]);
  }

  private strike() {
    const { s } = this;
    const cues: Cue[] = [];
    for (let n = 1; n <= 12; n++) cues.push({ at: (n - 1) * BONG_INTERVAL, run: () => s.audio.surprise.bong(n) });
    cues.push(
      { at: 0, run: () => s.fireworks.show(SHOW_SECONDS, s.village.launchPoints) },
      { at: 0.1, run: () => s.caption("Midnight, with the compliments of the house.", 4) },
      { at: SONG_STARTS_AFTER_BONG * BONG_INTERVAL + 0.1, run: () => s.audio.surprise.auldLangSyne() },
      { at: 11 * BONG_INTERVAL, run: () => this.celebrate() },
      { at: 11 * BONG_INTERVAL + 0.6, run: () => s.caption("Happy New Year.", 5) },
      { at: SHOW_SECONDS, run: () => { s.cat.excitement = 0.2; this.attentive = false; } },
      { at: SHOW_SECONDS + 1.6, run: () => s.cat.slowBlink() },
      { at: SHOW_SECONDS + 3.4, run: () => this.rewind() },
    );
    this.to("midnight", cues.sort((a, b) => a.at - b.at));
  }

  private celebrate() {
    const { confetti, audio, player } = this.s;
    const share = player.outside ? 0.7 : 0.35; // most of it where the guest is
    confetti.rain(new THREE.Box3(new THREE.Vector3(ROOM.minX + 0.4, 0, ROOM.minZ + 0.3), new THREE.Vector3(ROOM.maxX - 0.4, ROOM.height - 0.05, ROOM.maxZ - 0.4)), 7, 1 - share);
    confetti.rain(new THREE.Box3(new THREE.Vector3(BALCONY.minX, 0, BALCONY.minZ - 0.9), new THREE.Vector3(BALCONY.maxX, 3.5, BALCONY.maxZ - 0.1)), 7, share);
    this.s.popChampagne();
    confetti.burst(new THREE.Vector3(-1.6, 0.95, -2.7), 90);
    confetti.burst(new THREE.Vector3(2.9, 1.0, -0.7), 90);
    audio.play("corkPop", { gain: 0.8 });
  }

  private rewind() {
    const { s } = this;
    s.player.attend(null);
    s.clock.moveTo(START, 2.6);
    s.audio.surprise.rewind();
    this.to("ending", [
      { at: 2.7, run: () => { s.clock.run(); s.audio.setTickEnabled(true); } },
      { at: 3.4, run: () => s.audio.surprise.end() },
      { at: 3.6, run: () => s.caption("It is a few minutes to midnight again. The button has been reset.", 6) },
      { at: 4, run: () => { s.cat.excitement = 0; this.to("idle"); } },
    ]);
  }

  update(dt: number, time: number) {
    const { s } = this;
    this.time += dt;
    while (this.cues.length && this.time >= this.cues[0].at) {
      const { cues } = this;
      cues.shift()!.run();
      if (this.cues !== cues) break; // a new phase has begun
    }
    if (this.sinceBlow >= 0) this.sinceBlow += dt;
    const t = this.sinceBlow;
    const calm = s.player.calm;

    this.storm = swell(t, 0.25, SHAKE_SECONDS);
    // The globe rolls away from the paw and rocks back, less and less.
    const rock = t < 0 ? 0 : (1 - smoothstep(t, SHAKE_SECONDS * 0.6, SHAKE_SECONDS)) * Math.exp(-t * 0.24);
    const z = rock * 0.4 * Math.sin(t * 1.95), x = rock * 0.2 * Math.sin(t * 1.45), y = rock * 0.12 * Math.sin(t * 1.1);
    this.tilt.setFromEuler(this.euler.set(x, y, z));
    for (const group of [s.world.group, s.cat.group]) {
      group.quaternion.copy(this.tilt);
      group.position.copy(CENTRE).sub(this.scratch.copy(CENTRE).applyQuaternion(this.tilt));
    }
    this.gravity.copy(DOWN).applyQuaternion(this.tilt);
    s.glass.tilt.copy(this.gravity);
    s.glass.paw.position.copy(s.cat.paw.position);
    s.glass.paw.press = s.cat.paw.press;

    // The guest holds on to something, but not very well.
    const strength = calm ? 0.12 : 1;
    const tremble = t < 0 ? 0 : (Math.exp(-t * 3.2) * 1.1 + this.storm * 0.3) * strength;
    this.roll = (z * 0.34 + tremble * 0.012 * Math.sin(time * 31)) * strength;
    this.shake.set(
      tremble * 0.02 * Math.sin(time * 37 + 1) - z * 0.12 * strength,
      tremble * 0.03 * Math.sin(time * 43) + (t >= 0 ? 0.07 * Math.exp(-t * 4) * Math.sin(t * 22) * strength : 0),
      tremble * 0.02 * Math.sin(time * 29 + 2) + x * 0.12 * strength,
    );

    this.loose.update(t, SHAKE_SECONDS, this.gravity, s.player.position, calm);
    s.snow.stir = this.storm;
    s.snow.spin = rock * 1.4 * Math.cos(t * 1.95);
    s.snow.gravity.copy(this.gravity).multiplyScalar(1 - 0.85 * this.storm);
    s.snow.glitter = Math.max(this.storm, this.phase === "midnight" ? 0.7 : 0);
    s.roomSnow.amount = t < 0.3 ? 0 : swell(t - 0.3, 0.5, SHAKE_SECONDS + 1);
    s.village.jolt = this.storm;

    this.moveChandelier(dt);
    this.moveButton(dt);
    this.moveLamps(dt, t, calm);
    // The giants' living room gets darker for the fireworks, too.
    const show = this.phase === "midnight" && this.time < SHOW_SECONDS;
    const k = 1 - Math.exp(-dt * 1.2), { levels } = s.world;
    levels.night += ((show ? 0.38 : 1) - levels.night) * k;
    levels.tree += ((show ? 0.62 : 1) - levels.tree) * k;
    levels.fire += ((show ? 0.62 : 1) - levels.fire) * k;

    if (this.phase === "midnight" && this.time < SHOW_SECONDS) {
      this.attentive = true;
      this.attention.copy(s.fireworks.focus);
      s.cat.excitement = 0.75;
    }
  }

  private moveChandelier(dt: number) {
    const p = this.pendulum, { gravity } = this;
    const goalX = -Math.asin(clamp(gravity.z, -0.9, 0.9)), goalZ = Math.asin(clamp(gravity.x, -0.9, 0.9));
    const step = Math.min(dt, 0.03), w2 = 9.5;
    p.vx += ((goalX - p.x) * w2 - p.vx * 0.55) * step;
    p.vz += ((goalZ - p.z) * w2 - p.vz * 0.55) * step;
    p.x += p.vx * step;
    p.z += p.vz * step;
    const node = this.s.suite.node("chandelier");
    node.rotation.set(p.x, 0, p.z);
  }

  /** A small push for the chandelier and the snow, when something else shakes the house. */
  nudge(strength: number) {
    this.pendulum.vx += 0.9 * strength;
    this.pendulum.vz -= 1.2 * strength;
  }

  private moveButton(dt: number) {
    const { suite } = this.s;
    this.buttonPush = Math.max(0, this.buttonPush - dt * 3);
    const goal = this.buttonPush > 0.3 || (this.busy && this.phase !== "ending") ? 1 : 0;
    this.buttonDepth += (goal - this.buttonDepth) * (1 - Math.exp(-dt * 26));
    suite.node("button").position.z = this.buttonHome - 0.013 * this.buttonDepth;
    this.bellRing = Math.max(0, this.bellRing - dt * 0.7);
    suite.node("button_bell").rotation.z = 0.05 * this.bellRing * Math.sin(this.time * 90);
  }

  /** The power fails and comes back. Fewer than three flashes in a second, for the sake of sensitive guests. */
  private moveLamps(dt: number, t: number, calm: boolean) {
    const goal = this.phase === "midnight" ? 0.42 : 1;
    this.dimmed += (goal - this.dimmed) * (1 - Math.exp(-dt * 0.9));
    let l = this.dimmed;
    if (t >= 0) {
      if (t < 1.3) l *= calm || (t > 0.12 && t < 0.3) || (t > 0.62 && t < 0.78) ? 0.3 : 1.1;
      else if (t < 4.6) l *= 0;
      else if (t < 6) l *= !calm && ((t > 4.7 && t < 4.85) || (t > 5.3 && t < 5.7)) ? 0.65 : 0.04;
    }
    // filaments glow up and cool down, they do not jump
    this.lamps += (l - this.lamps) * (1 - Math.exp(-dt * (l > this.lamps ? 22 : 14)));
  }
}
