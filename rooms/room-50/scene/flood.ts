import * as THREE from "three";
import { damp, smooth, type makeSchool, type makeStar, type makeWhale } from "./creatures";
import type { Thing } from "./engine";
import type { Uniforms } from "./light";
import type { Post } from "./post";
import type { Guest, Spot } from "./walk";
import type { makeBubble, makeWater } from "./water";

export type Cue = "button" | "klaxon" | "fizz" | "burst" | "under" | "song" | "fish" | "whale" | "star" | "landed" | "drain" | "up" | "pop" | "lamps" | "end" | "hurry";

/** What happens when, in seconds after somebody pressed the button that nobody was supposed to press. */
const FISH = 12.6;
const SONG = 13.5;
const WHALE = 14;
const STAR = 24.3;
const LANDS = 33.3; // on the highest note of the song
const HOME = 37.6; // everybody back to their places
const DRAIN = 38.5;
const DRY = 47.5;
const LAMPS = 47.9;
const END = 52;
const CUES: [number, Cue][] = [
  [0, "button"],
  [0.45, "klaxon"],
  [1.35, "klaxon"],
  [0.95, "fizz"],
  [2.1, "burst"],
  [FISH, "fish"],
  [SONG, "song"],
  [WHALE + 1, "whale"],
  [STAR, "star"],
  [LANDS, "landed"],
  [DRAIN, "drain"],
  [46.1, "pop"],
  [LAMPS, "lamps"],
  [END, "end"],
];

const FULL = 4.2;
const levelAt = (t: number) => {
  if (t < 2.4 || t >= DRY) return -1;
  if (t < 13) {
    const x = (t - 2.4) / 10.6;
    return -0.03 + (FULL + 0.03) * (0.78 * x + 0.22 * x ** 3);
  }
  return t < DRAIN ? FULL : -0.03 + (FULL + 0.03) * (1 - smooth(DRAIN, DRY, t));
};

/** Where things drift to while there is water to drift in; `spin` is how much they tumble. */
const DRIFT: Record<string, { to: [x: number, y: number, z: number]; spin: number }> = {
  gift0: { to: [1.15, 1.15, -0.9], spin: 0.7 },
  gift1: { to: [1.75, 2.35, -0.6], spin: 0.9 },
  gift2: { to: [0.72, 0.8, -2.55], spin: 0.6 },
  gift3: { to: [2.35, 2.75, 0.5], spin: 0.8 },
  gift4: { to: [0.55, 2.6, -1.5], spin: 1 },
  gift5: { to: [1.6, 1.75, 0.9], spin: 0.8 },
  gift6: { to: [-0.55, 2.9, -2.35], spin: 0.9 },
  gift7: { to: [-1.05, 1.25, -1.95], spin: 0.7 },
  hat: { to: [-1.65, 2.6, -1.95], spin: 0.8 },
  mug: { to: [0.95, 1.55, 0.3], spin: 0.9 },
  biscuits: { to: [0.85, 1.2, 1.0], spin: 0.35 },
  suitcase: { to: [-1.35, 1.45, 1.75], spin: 0.5 },
};

/** Where the water carries the guest: far enough back to see the window, the tree and the lamp at once. */
export const VIEW: Spot = { at: [-0.25, 1.45], eye: 1.86, look: [0.3, 1.82, -3.6], glide: 0.62 };

export type Stage = {
  U: Uniforms;
  things: Map<string, Thing>;
  guest: Guest;
  post: Post;
  water: ReturnType<typeof makeWater>;
  bubble: ReturnType<typeof makeBubble>;
  whale: ReturnType<typeof makeWhale>;
  school: ReturnType<typeof makeSchool>;
  star: ReturnType<typeof makeStar>;
};

export class Flood {
  /** Seconds since the button went down; null while the room is dry and quiet. */
  t: number | null = null;
  /** How much electricity is left for the lamps. */
  power = 1;
  /** 0: dry, 1: the eyes of the guest are under water. */
  under = 0;
  onCue: (cue: Cue) => void = () => {};
  /** The guest chose to look around by themselves. */
  steered = false;
  private rate = 1;
  private done = 0;
  private dryness = 1;
  private pushed = -10;
  private lens = 0;
  private jellyAt = new THREE.Vector3();
  private jellyWas = new THREE.Vector3();
  private drag = new THREE.Vector3();

  constructor(private s: Stage) {
    this.jellyAt.copy(s.things.get("chandelier")!.home);
    this.jellyWas.copy(this.jellyAt);
  }

  get running() {
    return this.t !== null;
  }

  /** Down it goes. A second press while the room is full pulls the plug. */
  press(time: number) {
    this.pushed = time;
    if (this.t === null) {
      this.t = 0;
      this.done = 0;
      this.rate = 1;
      this.steered = false;
      this.advance(0);
      return "started" as const;
    }
    if (this.t > 12 && this.t < HOME - 1 && this.rate === 1) {
      this.rate = 7;
      this.onCue("hurry");
      return "hurry" as const;
    }
    return "busy" as const;
  }

  private advance(dt: number) {
    const before = this.t!;
    const now = before + dt * this.rate;
    for (const [at, cue] of CUES) if (at < now && at >= this.done) this.onCue(cue);
    this.done = now;
    this.t = now;
    if (now >= DRAIN) this.rate = 1;
    if (now >= 3.4 && before < 3.4 && !this.steered) this.s.guest.goTo(VIEW);
    if (now >= END) this.t = null;
  }

  update(dt: number, time: number) {
    const { U, things, guest, post, water, bubble, whale, school, star } = this.s;
    if (this.t !== null) this.advance(dt);
    const t = this.t ?? 1e6;
    const quick = dt * this.rate;

    // ---- the button itself
    const p = time - this.pushed;
    const button = things.get("button")!;
    button.group.position.y = button.home.y - 0.014 * (p < 0.09 ? p / 0.09 : p < 0.4 ? 1 : Math.exp(-(p - 0.4) * 9) * Math.cos((p - 0.4) * 30));

    // ---- lamps: two hoots, a fizz, darkness
    this.power = t < 0.95 || t > LAMPS ? 1 : t < 2.15 ? (Math.sin(t * 61) + Math.sin(t * 37) > 0.2 - (2.15 - t) ? 1 : 0.06) : 0;
    const hoot = smooth(0.45, 0.55, t) * smooth(1.15, 0.95, t) + smooth(1.35, 1.45, t) * smooth(2.15, 1.9, t);
    post.finish.uniforms.uPulse.value = hoot * 0.55 * (0.7 + 0.3 * Math.sin(time * 50));
    U.uMover.value[3].set(0, 3.2, 1.2, 0.6);
    U.uMoverColour.value[3].set(1, 0.05, 0.02).multiplyScalar(hoot * 7);

    // ---- water
    const level = this.t === null ? -1 : levelAt(t);
    U.uLevel.value = level;
    U.uWaves.value = damp(U.uWaves.value, t < 11 ? 0.045 : t > DRAIN && t < DRY ? 0.03 : 0.016, 1.5, dt);
    if (level > U.uWet.value) this.dryness = 0;
    U.uWet.value = level > U.uWet.value ? level + 0.04 : U.uWet.value;
    if (this.t === null && U.uWet.value > -1) {
      // the walls dry from the top down
      this.dryness += dt / 32;
      U.uWet.value = this.dryness >= 1 ? -1 : FULL * (1 - smooth(0, 1, this.dryness)) - 0.05;
    }
    const w = water.level;
    const full = smooth(12, 14, t) * smooth(DRY, DRAIN, t);
    w.jets.value = smooth(2.1, 2.6, t) * smooth(12.6, 11, t);
    w.foam.value = damp(w.foam.value, t < 11.5 ? 1 : t > DRAIN && t < DRY ? 0.75 : 0, 1.6, dt);
    w.bubbles.value = level < 0 ? 0 : 0.35 + 0.65 * smooth(3, 5, t) * smooth(16, 12, t) + 0.3 * smooth(DRAIN, 40, t);
    w.snow.value = smooth(13.5, 18, t) * smooth(39.5, 36.5, t);
    w.shafts.value = damp(w.shafts.value, level > 1.4 ? 0.35 + 0.9 * full : 0, 1.2, dt);
    U.uSway.value = damp(U.uSway.value, smooth(0.6, 2.6, level), 1.5, dt);

    // ---- the guest: lifted, gently
    const eye = guest.position;
    const line = level < 0 ? -9 : level + this.wave(eye.x, eye.z, time);
    this.under = smooth(eye.y - 0.02, eye.y + 0.06, line);
    guest.float = damp(guest.float, smooth(1.1, 2, level), 1.6, dt);
    if (line > eye.y) this.lens = 1;
    else this.lens = damp(this.lens, 0, 0.28, dt);
    const glass = post.finish.uniforms.uUnder.value as THREE.Vector4;
    if (line > eye.y && glass.x <= 0) this.onCue("under");
    if (line <= eye.y && glass.x > 0) this.onCue("up");
    glass.set(line - eye.y, Math.abs(line - eye.y) < 0.4 || line > eye.y ? 1 : 0, level > 0 && t < 13 && this.lens < 0.5 ? 0 : this.lens > 0.03 ? this.lens : 0, 0);
    (post.finish.uniforms.uRay.value as THREE.Matrix4).extractRotation(guest.camera.matrixWorld).multiply(guest.camera.projectionMatrixInverse);

    // ---- everything that was only lying there
    for (const [i, [name, d]] of Object.entries(DRIFT).entries()) {
      const thing = things.get(name);
      if (!thing) continue;
      const { home, group } = thing;
      const aside = smooth(home.y - 0.02, home.y + 0.75, level);
      const rise = smooth(home.y, home.y + 2.6, level);
      const own = t * 0.31 + i * 2.4;
      const ceiling = level > 0 ? Math.max(level - 0.12, home.y) : home.y;
      group.position.set(
        THREE.MathUtils.lerp(home.x, d.to[0] + 0.22 * Math.sin(own), aside),
        Math.min(THREE.MathUtils.lerp(home.y, d.to[1] + 0.16 * Math.sin(own * 1.7), rise), ceiling),
        THREE.MathUtils.lerp(home.z, d.to[2] + 0.22 * Math.cos(own * 0.8), aside),
      );
      this.makeWay(group.position, 0.8, rise);
      const turn = d.spin * rise;
      group.rotation.set(turn * 0.9 * Math.sin(own * 1.3), turn * 1.8 * Math.sin(own * 0.7 + 1), turn * 0.9 * Math.cos(own * 1.1 + i));
    }
    const duck = things.get("duck")!;
    {
      // a rubber duck knows its place: on top
      const on = smooth(duck.home.y - 0.05, duck.home.y + 0.5, level);
      const top = Math.min(level + (level < 0 ? 0 : this.wave(duck.group.position.x, duck.group.position.z, time)) - 0.03, 3.62);
      duck.group.position.set(
        THREE.MathUtils.lerp(duck.home.x, -0.35 + 0.55 * Math.sin(t * 0.21), on),
        Math.max(top, duck.home.y),
        THREE.MathUtils.lerp(duck.home.z, -1.35 + 0.7 * Math.cos(t * 0.17), on),
      );
      this.makeWay(duck.group.position, 0.9, on);
      duck.group.rotation.set(0.13 * on * Math.sin(time * 1.9), on * 2.4 * Math.sin(t * 0.13), 0.13 * on * Math.cos(time * 1.6));
    }

    // ---- the cat sleeps on, in a bubble of its own
    const cat = things.get("cat")!;
    const grown = smooth(3.0, 4.6, t) * (t < 46.1 ? 1 : 0);
    const away = smooth(6.5, 15, t) * smooth(43.2, 35, t);
    const round = t * 0.24;
    cat.group.position.set(
      THREE.MathUtils.lerp(cat.home.x, -0.95 + 0.5 * Math.sin(round), away),
      cat.home.y + away * (1.0 + 0.32 * Math.sin(round * 1.6 + 0.5)) + (t < 46.1 && level > 0.6 ? 0.012 * Math.sin(time * 1.4) : 0),
      THREE.MathUtils.lerp(cat.home.z, -0.35 + 0.55 * Math.cos(round * 1.1), away),
    );
    this.makeWay(cat.group.position, 1.35, away);
    cat.group.rotation.set(0.22 * away * Math.sin(round * 1.9), 0.9 * away * Math.sin(round * 0.9), 0.28 * away * Math.cos(round * 1.4));
    bubble.mesh.visible = grown > 0;
    if (grown > 0) {
      bubble.mesh.position.copy(cat.group.position).y += 0.06;
      bubble.mesh.scale.setScalar(0.47 * grown * (1 + 0.05 * Math.sin(grown * 9) * (1 - grown)));
    }

    // ---- the lamp was a jellyfish all along
    const lamp = things.get("chandelier")!;
    const free = smooth(12, 17, t) * smooth(41, 36, t);
    const swim = t * 0.42;
    U.uAlive.value = smooth(10.8, 14, t) * smooth(42.6, 40.2, t);
    const beat = Math.sin(time * 2.6);
    this.jellyAt.set(lamp.home.x + free * (-0.15 + 1.3 * Math.sin(swim + 2.4)), lamp.home.y - free * (0.6 - 0.32 * Math.sin(swim * 1.31 + 0.6)) - 0.05 * free * beat, lamp.home.z + free * (-1.05 + 0.75 * Math.cos(swim * 0.83)));
    this.makeWay(this.jellyAt, 1.25, free);
    if (quick > 0) {
      const v = this.jellyAt.clone().sub(this.jellyWas).divideScalar(quick);
      this.drag.lerp(v.multiplyScalar(-0.75), 1 - Math.exp(-1.6 * dt));
      this.jellyWas.copy(this.jellyAt);
    }
    U.uDrag.value.copy(this.drag).multiplyScalar(U.uAlive.value);
    for (const name of ["chandelier", "beads"]) things.get(name)!.group.position.copy(this.jellyAt);
    U.uMover.value[0].set(this.jellyAt.x, this.jellyAt.y - 0.12, this.jellyAt.z, 0.22);
    U.uMoverColour.value[0].set(0.62 + 0.28 * Math.sin(time * 0.9), 0.42, 1).multiplyScalar(0.85 * U.uAlive.value * (0.85 + 0.15 * beat));

    // ---- visitors
    const show = t > FISH && t < HOME ? t - FISH : null;
    const seen = school.update(dt, time, this.outsideDark, show, HOME - FISH);
    U.uMover.value[1].set(school.heart.x, school.heart.y, school.heart.z, 0.5);
    U.uMoverColour.value[1].set(0.45, 0.85, 1.1).multiplyScalar(show === null ? 0 : 1.15 * seen);
    whale.update(quick, this.t === null ? -1 : t - WHALE, eye);
    const way = t > STAR && t < LANDS ? (t - STAR) / (LANDS - STAR) : null;
    if (this.t !== null && t >= LANDS && this.landing) star.land(time);
    this.landing = t < LANDS;
    star.update(dt, time, way);
    const shine = star.root.visible ? (way === null ? 0.34 + 1.5 * star.flash(time) : 0.95) : 0;
    U.uMover.value[2].set(star.at.x, star.at.y, star.at.z + 0.1, 0.16);
    U.uMoverColour.value[2].set(1, 0.58, 0.2).multiplyScalar(shine);
  }

  /** Whatever drifts by keeps its distance from the guest. */
  private makeWay(p: THREE.Vector3, distance: number, much: number) {
    const eye = this.s.guest.position;
    const x = p.x - eye.x;
    const z = p.z - eye.z;
    const y = (p.y - eye.y) * 0.8;
    const d = Math.hypot(x, y, z);
    if (d > distance || !much) return;
    const flat = Math.hypot(x, z) || 1;
    const push = (distance - d) * much;
    p.x += (x / flat) * push;
    p.z += (z / flat) * push;
  }

  private landing = false;
  /** Set by the engine: whether it is dark enough for the neighbours to come to the window. */
  outsideDark = false;

  /** The same waves as in the shaders. */
  private wave(x: number, z: number, t: number) {
    return this.s.U.uWaves.value * (Math.sin(x * 2.1 + t * 1.5) * 0.5 + Math.sin(z * 2.9 - t * 1.9) * 0.3 + Math.sin((x + z) * 4.3 + t * 2.6) * 0.16 + Math.sin((x * 0.7 - z) * 7.1 - t * 3.3) * 0.07);
  }
}
