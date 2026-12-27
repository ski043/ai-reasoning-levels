import type { SoundName } from "./catalogue";
import { clamp } from "./dsp";
import type { Mixer } from "./mixer";
import { Loop } from "./player";
import type { SoundBank } from "./soundBank";

interface Surroundings {
  catAwake: number;
  catNear: number;
  lamps: number;
}

const LOOPS = {
  roomTone: { wide: true },
  stoveLoop: {},
  lampHum: { smoothing: 0.06 },
  stillness: { wide: true },
  giantFire: { wide: true },
  giantClock: {},
  purrLoop: { smoothing: 0.5 },
} satisfies Partial<Record<SoundName, { wide?: boolean; smoothing?: number }>>;

type LoopName = keyof typeof LOOPS;

/** The background: starts each loop as soon as it has been rendered and keeps the levels up to date. */
export class Ambience {
  /** The cat stops purring the moment something interesting happens. */
  purring = true;
  private hush = 1;
  private hushSeconds = 0.6;
  private readonly loops: Partial<Record<LoopName, Loop>> = {};

  constructor(private readonly context: BaseAudioContext) {}

  start(mixer: Mixer, bank: SoundBank) {
    for (const name of Object.keys(LOOPS) as LoopName[]) {
      void bank.load(name).then((buffer) => {
        this.loops[name] = new Loop(this.context, mixer, name, buffer, LOOPS[name]);
      });
    }
  }

  /** Lowers the whole background, so that the big moment has silence around it. 1 = normal. */
  setHush(level: number, seconds: number) {
    this.hush = level;
    this.hushSeconds = seconds;
  }

  update({ catAwake, catNear, lamps }: Surroundings) {
    const now = this.context.currentTime;
    const { hush, hushSeconds, loops } = this;
    for (const name of ["roomTone", "stoveLoop", "stillness", "giantFire", "giantClock"] as const) {
      loops[name]?.setLevel(hush, now, Math.max(0.4, hushSeconds));
    }
    loops.lampHum?.setLevel(clamp(lamps, 0, 1.3), now);
    // Asleep and far away it is a tremor in the floor; awake and close it fills the globe.
    const purr = 0.13 + 0.12 * clamp(catAwake) + 0.5 * clamp(catNear) + 0.25 * clamp(catAwake) * clamp(catNear);
    loops.purrLoop?.setLevel(this.purring ? purr : 0, now, this.purring ? 1.6 : 0.25);
  }
}
