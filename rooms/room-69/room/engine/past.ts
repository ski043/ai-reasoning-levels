/** Large worlds are slow. This remembers the last seconds, so that the giant can do everything a little later than you. */
import { Matrix4, SMALLER } from "./space";
import type { Moment, Mood } from "./stage";

type Memory = Moment & { time: number; globe: Matrix4 };

const LENGTH = 2.4, APART = 1 / 80;

export class Past {
  private readonly ring: Memory[];
  private newest = -1;

  constructor(bones: number) {
    this.ring = Array.from({ length: Math.ceil(LENGTH / APART) }, () => ({ time: -Infinity, bones: new Float32Array(bones), mood: { time: 0, lamp: 1, stars: 0, fire: 1, flash: [0, 0, 0], cool: 1 }, globe: SMALLER.clone() }));
  }

  remember(time: number, mood: Mood, bones: Float32Array, globe: Matrix4) {
    if (this.newest >= 0 && time - this.ring[this.newest].time < APART) return;
    this.newest = (this.newest + 1) % this.ring.length;
    const memory = this.ring[this.newest];
    memory.time = time;
    memory.bones.set(bones);
    Object.assign(memory.mood, mood, { flash: [...mood.flash] });
    memory.globe.copy(globe);
  }

  /** The world as it was at a time, or as far back as anybody remembers. */
  at(time: number): Memory | null {
    let found: Memory | null = null;
    for (let k = 0; k < this.ring.length; k++) {
      const memory = this.ring[(this.newest - k + this.ring.length) % this.ring.length];
      if (memory.time === -Infinity) break;
      found = memory;
      if (memory.time <= time) break;
    }
    return found;
  }
}
