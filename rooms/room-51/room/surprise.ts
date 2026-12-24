import * as THREE from "three";
import type { RoomAudio } from "./audio";
import type { NightPorter } from "./cat";
import type { Bulbs, Dust, PaperBurst } from "./effects";
import { roomLight } from "./light";
import type { Lobby } from "./lobby";
import { pose, type Walker } from "./walker";

const clamp = THREE.MathUtils.clamp;
const smooth = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);

/** Seconds after the button is pressed. */
const AWAKE = 1.9;
const DARK = 3.3;
const STEPS = [4.4, 5.5, 6.5, 7.4];
const ARRIVES = 8.1;
const PARTY = 19.6;
/** Height of the lid's origin when it lies on the floor. */
const LID_ON_FLOOR = 0.03;

export interface Cast {
  audio: RoomAudio;
  walker: Walker;
  lobby: Lobby;
  porter: NightPorter;
  bulbs: Bulbs;
  dust: Dust;
  stars: PaperBurst;
  snow: PaperBurst;
  gust: PaperBurst;
  scene: THREE.Scene;
  gift: { group: THREE.Group; lid: THREE.Object3D; base: THREE.Object3D; star: THREE.Object3D };
  /** 0 = shut, 1 = wide open. */
  setWindow: (open: number) => void;
  /** Turns the enamel sign: 0 = "ring once", 1 = "he is coming". */
  setSign: (turned: number) => void;
  setStarGlow: (level: number) => void;
  /** Pushes everything that hangs. */
  sway: (strength: number) => void;
  shake: (strength: number) => void;
  onStart: () => void;
  onFree: () => void;
  onEnd: () => void;
}

/**
 * The one surprise. You ring for the night porter, and the night porter is the hotel cat.
 * Everything is a function of the time since the button was pressed, so it can be played again from the start.
 */
export class Surprise {
  /** What the show does to the light. The engine multiplies this into the room. */
  readonly lampLevel = { value: 1 };
  readonly windowLevel = { value: 1 };
  readonly #cast: Cast;
  #time = -1;
  #last = -1;
  #partyLength = PARTY;

  constructor(cast: Cast) {
    this.#cast = cast;
    this.#reset();
  }

  get active() {
    return this.#time >= 0;
  }

  /** Once the gift is open the guest is free to walk around, and may ring again. */
  get ready() {
    return !this.active || this.#time > this.#opens + 4;
  }

  get time() {
    return this.#time;
  }

  get #cue() {
    return (this.#cast.porter.constructor as typeof NightPorter).cue;
  }

  get #leaves() {
    return ARRIVES + (this.#cast.porter.constructor as typeof NightPorter).duration;
  }

  get #opens() {
    return this.#leaves + 1.7;
  }

  get length() {
    return this.#opens + this.#partyLength + 2;
  }

  start(): boolean {
    if (!this.ready) return false;
    this.#reset();
    this.#cast.audio.stopMusic();
    this.#time = 0;
    this.#last = -1;
    const { walker, onStart } = this.#cast;
    walker.enabled = false;
    walker.releaseKeys();
    onStart();
    return true;
  }

  /** Ends the show at once and puts everything back. */
  stop() {
    if (!this.active) return;
    this.#time = -1;
    this.#reset();
    this.#cast.audio.setPurr(0);
    this.#cast.audio.stopMusic();
    this.#cast.audio.duck(1);
    this.#cast.walker.enabled = true;
    this.#cast.onEnd();
  }

  /** For tests: jumps to a moment. */
  seek(time: number) {
    if (!this.active) this.start();
    this.#time = time;
    this.#last = time;
  }

  #reset() {
    const c = this.#cast;
    c.porter.root.visible = false;
    c.gift.group.visible = false;
    c.gift.lid.visible = true;
    c.gift.lid.position.set(0, 0.45, 0);
    c.gift.lid.rotation.set(0, 0, 0);
    c.gift.star.visible = false;
    c.gift.base.scale.setScalar(1);
    c.lobby.cat.x = 1;
    c.lobby.cat.y = 0;
    c.lobby.level.set(1, 1, 1);
    c.bulbs.show.value = 0;
    c.stars.setAge(-1, 1);
    c.snow.setAge(-1, 1);
    c.gust.setAge(-1, 1);
    c.setWindow(0);
    c.setSign(0);
    c.setStarGlow(0);
    c.walker.obstacles = [];
    roomLight.star.value.w = 0;
    this.lampLevel.value = 1;
    this.windowLevel.value = 1;
  }

  /** True exactly once, when the show passes `moment`. */
  #passed(moment: number) {
    return this.#last < moment && this.#time >= moment;
  }

  update(dt: number, camera: THREE.Vector3) {
    if (!this.active) return;
    const c = this.#cast;
    this.#time += dt;
    const t = this.#time;
    const cue = this.#cue;
    const catTime = t - ARRIVES;
    const leaves = this.#leaves;
    const opens = this.#opens;

    // --- ring -----------------------------------------------------------
    if (this.#passed(0)) c.audio.buttonPress();
    if (this.#passed(0.9)) {
      c.audio.duck(0, 1.2);
      c.walker.flyTo(pose(0.05, 1.62, 1.05, 0, 1.72, -3.4), 1.7);
    }
    c.setSign(smooth(t, 0.35, 0.8) - smooth(t, opens + 1, opens + 1.5));

    // --- the lobby: he hears it, he looks, he is gone -----------------------
    const awake = smooth(t, AWAKE, AWAKE + 0.22);
    const gone = t > DARK + 0.12;
    const back = t > leaves + 4;
    c.lobby.cat.x = back ? 1 : gone ? 0 : 1 - awake;
    c.lobby.cat.y = gone ? 0 : awake;
    const blink = (at: number, length: number) => (t > at && t < at + length ? 0.03 : 1);
    const flicker = blink(DARK, 0.42) * blink(DARK + 0.52, 0.09) * blink(DARK - 0.35, 0.07) * blink(leaves + 3.9, 0.3);
    c.lobby.level.set(flicker, 0.35 + 0.65 * flicker, 1);

    // --- steps ------------------------------------------------------------
    STEPS.forEach((at, i) => {
      if (!this.#passed(at)) return;
      const near = (i + 1) / STEPS.length;
      c.audio.thud(near);
      c.dust.fall();
      c.sway(0.25 + near * 0.6);
      c.shake(0.25 + near * 0.75);
    });
    const shocks = STEPS.reduce((sum, at, i) => sum + (t > at ? Math.exp(-(t - at) * 7) * Math.cos((t - at) * 42) * (0.12 + i * 0.07) : 0), 0);
    const approach = smooth(t, STEPS[0], ARRIVES + 0.7);
    const leaving = smooth(t, leaves - 1.4, leaves + 0.2);
    this.windowLevel.value = 1 - 0.86 * approach * (1 - leaving);

    // --- the porter ---------------------------------------------------------
    const here = catTime >= 0 && t < leaves;
    c.porter.root.visible = here;
    if (here) c.porter.perform(catTime, camera);
    if (this.#passed(ARRIVES)) c.audio.fur();
    if (this.#passed(ARRIVES + cue.eye + 0.6)) c.audio.setPurr(1.9);
    if (this.#passed(ARRIVES + cue.face)) {
      c.audio.fur();
      c.audio.setPurr(1.3);
    }
    if (this.#passed(ARRIVES + cue.meow)) c.audio.meow();
    if (this.#passed(ARRIVES + cue.windowOpens)) {
      c.audio.windowOpens(true);
      c.sway(0.5);
    }
    if (this.#passed(ARRIVES + cue.windowCloses)) c.audio.windowOpens(false);
    if (this.#passed(leaves - 0.6)) {
      c.audio.fur();
      c.audio.setPurr(0);
    }
    const open = smooth(catTime, cue.windowOpens, cue.windowOpens + 0.75) - smooth(catTime, cue.windowCloses, cue.windowCloses + 0.8);
    c.setWindow(open);
    c.gust.setAge(catTime - cue.windowOpens - 0.1, 9);

    // --- the gift -------------------------------------------------------------
    const { group, lid, base, star } = c.gift;
    group.visible = catTime >= cue.pawIn && t < this.length;
    if (this.#passed(ARRIVES + cue.pawIn)) {
      c.porter.gift.add(group);
      group.position.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      group.scale.setScalar(1);
    }
    if (this.#passed(ARRIVES + cue.giftDown - 1.7)) c.walker.flyTo(pose(0.05, 1.7, 1.3, 0, 1.12, -2.6), 1.7);
    if (this.#passed(ARRIVES + cue.pawOut + 0.2)) c.walker.flyTo(pose(0.05, 1.62, 1.05, 0, 1.6, -3.2), 1.5);
    if (this.#passed(leaves + 0.1)) c.walker.flyTo(pose(0.05, 1.62, 1.35, 0, 1.25, -2.6), 1.4);
    if (this.#passed(ARRIVES + cue.giftDown)) {
      c.audio.giftDown();
      c.shake(0.16);
    }
    if (group.parent !== c.scene && t >= leaves - 0.05) c.scene.attach(group);

    [0, 0.45, 0.85].forEach((d, i) => {
      if (this.#passed(leaves + 0.35 + d)) c.audio.giftShake(i);
    });
    const shaking = clamp((t - leaves - 0.3) / 1.35, 0, 1) * (t < opens ? 1 : 0);
    base.rotation.z = Math.sin(t * 39) * 0.035 * shaking;
    base.position.y = Math.abs(Math.sin(t * 13)) * 0.05 * shaking;
    const since = t - opens;
    if (since < 0) {
      lid.rotation.z = Math.sin(t * 39 + 0.6) * 0.06 * shaking;
      lid.position.y = 0.45 + base.position.y + Math.abs(Math.sin(t * 19)) * 0.05 * shaking;
    } else {
      // The lid flies off, turns a somersault, lands next to the box and settles.
      const u = Math.min(since / 1.15, 1);
      const settle = Math.max(0, since - 1.15);
      const wobble = Math.exp(-settle * 6) * Math.abs(Math.sin(settle * 13)) * (u === 1 ? 1 : 0);
      lid.position.set(-1.0 * u, 0.45 + 2.2 * u - (2.65 - LID_ON_FLOOR) * u * u + wobble * 0.09, 0.3 * u);
      lid.rotation.set(wobble * 0.12, 0.6 * u, Math.PI * 2 * u + wobble * 0.1);
      base.rotation.z = 0;
      base.position.y = 0;
    }
    if (this.#passed(opens)) {
      // Nobody should walk through the present or the star above it.
      c.walker.obstacles = [[group.position.x, group.position.z, 0.5], [0, -0.55, 0.62]];
      c.audio.giftOpens();
      c.sway(0.4);
      c.shake(0.12);
      c.walker.enabled = true;
      c.onFree();
    }
    if (this.#passed(opens + 0.9)) this.#partyLength = Math.max(8, c.audio.jingle() - 0.4);

    // --- the star rises, and it snows indoors ------------------------------------
    const end = opens + this.#partyLength;
    const party = smooth(t, opens, opens + 1.4) - smooth(t, end, end + 1.6);
    const rise = smooth(t, opens + 0.05, opens + 3.2);
    star.visible = since > 0 && t < end + 1.6;
    if (star.visible) {
      const from = group.position;
      star.position.set(THREE.MathUtils.lerp(from.x, 0, rise), 0.3 + rise * 1.42 + Math.sin(t * 1.3) * 0.04 * rise, THREE.MathUtils.lerp(from.z, -0.55, rise));
      star.rotation.set(Math.sin(t * 0.4) * 0.12, t * 0.55, Math.cos(t * 0.35) * 0.12);
      // At the end it draws itself together to a bright spark instead of going dark.
      const fold = smooth(t, end + 0.2, end + 1.6);
      star.scale.setScalar(Math.max(0.0001, (0.2 + 0.8 * smooth(t, opens, opens + 1.6)) * (1 - fold)));
      star.rotation.y += fold * fold * 7;
      roomLight.star.value.set(star.position.x, star.position.y, star.position.z, party * 2.1);
      c.setStarGlow(smooth(t, opens, opens + 1.4) + fold * 1.6);
    } else roomLight.star.value.w = 0;
    c.bulbs.show.value = party;
    this.lampLevel.value = (1 - 0.72 * party) * (t > 0.95 && t < 1.55 ? 0.35 + 0.65 * Math.abs(Math.sin(t * 31)) : 1) * (1 + shocks * 0.5) * (1 - 0.56 * approach * (1 - leaving));
    c.stars.setAge(since, this.#partyLength + 2);
    c.snow.setAge(since - 1.2, this.#partyLength + 1);
    const vanish = 1 - smooth(t, end + 0.6, end + 1.8);
    group.scale.setScalar(Math.max(0.001, vanish));
    if (this.#passed(end + 1.2)) c.walker.obstacles = [];
    if (this.#passed(end)) {
      c.audio.sparkle();
      c.audio.duck(1, 3);
    }

    this.#last = t;
    if (t >= this.length) this.stop();
  }
}
