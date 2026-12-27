// All sounds of the room in one table: how each is made, how loud it is and where it sounds.
import type { Channels, Rng } from "./dsp";
import { auldLangSyne } from "./music/auldLangSyne";
import { waltz } from "./music/waltz";
import * as ambience from "./sounds/ambience";
import { midnightBell, miniGlobe, serviceBell } from "./sounds/bells";
import { meow, purr, purrLoop } from "./sounds/cat";
import * as fireworks from "./sounds/fireworks";
import * as foley from "./sounds/foley";
import * as globe from "./sounds/globe";
import * as paper from "./sounds/paper";
import { globeEcho, roomEcho } from "./sounds/reverb";

/**
 * Paints a sound. Long ones are generators that pause now and then, so that they can be rendered
 * in small slices without holding up the page.
 */
export type Recipe = (rate: number, rng: Rng) => Channels | Generator<undefined, Channels>;

/**
 * Where a sound happens. It decides which walls and which echo it passes:
 * guest = in the guest's hands, room = somewhere in the hotel room, outdoors = in the snow globe,
 * giant = beyond the glass, score = everywhere (music, midnight, the blow of the paw).
 */
export type Place = "guest" | "room" | "outdoors" | "giant" | "score";

export interface Sound {
  recipe: Recipe;
  place: Place;
  /** Level in decibels. The recipes themselves all deliver full level. */
  gain: number;
  /** Share that is sent to the echo, 0..1. */
  echo?: number;
  /** Number of different takes. */
  takes?: number;
  /** Random change of pitch between two plays, as a fraction. */
  vary?: number;
  /** Sample rate for dull sounds that do not need the full one; saves memory. */
  rate?: number;
}

const table = {
  // Hands and feet
  stepWood: { recipe: foley.stepWood, place: "guest", gain: -5, echo: 0.3, takes: 6, vary: 0.05 },
  stepRug: { recipe: foley.stepRug, place: "guest", gain: -7, echo: 0.15, takes: 5, vary: 0.06 },
  stepSnow: { recipe: foley.stepSnow, place: "guest", gain: -9, echo: 0.12, takes: 6, vary: 0.05 },
  switchOn: { recipe: foley.switchOn, place: "guest", gain: 1, echo: 0.3, takes: 2, vary: 0.03 },
  switchOff: { recipe: foley.switchOff, place: "guest", gain: 0, echo: 0.3, takes: 2, vary: 0.03 },
  doorOpen: { recipe: foley.doorOpen, place: "guest", gain: -2, echo: 0.3, takes: 2, vary: 0.03 },
  doorClose: { recipe: foley.doorClose, place: "guest", gain: -3, echo: 0.35, takes: 2, vary: 0.03 },
  buttonPress: { recipe: foley.buttonPress, place: "guest", gain: -4, echo: 0.25, takes: 2, vary: 0.02 },
  serviceBell: { recipe: serviceBell, place: "guest", gain: -11, echo: 0.4 },
  clockStuck: { recipe: foley.clockStuck, place: "room", gain: -3, echo: 0.3, takes: 3, vary: 0.02 },
  telescope: { recipe: foley.telescope, place: "guest", gain: -5, echo: 0.2, takes: 2, vary: 0.03 },
  glassTap: { recipe: foley.glassTap, place: "guest", gain: -5, echo: 0.5, takes: 3, vary: 0.03 },
  keyJingle: { recipe: foley.keyJingle, place: "guest", gain: -10, echo: 0.2, takes: 2, vary: 0.03 },
  coin: { recipe: foley.coin, place: "guest", gain: -9, echo: 0.25, takes: 2, vary: 0.03 },
  corkPop: { recipe: foley.corkPop, place: "guest", gain: -1, echo: 0.5, takes: 2, vary: 0.04 },
  champagneFizz: { recipe: foley.champagneFizz, place: "guest", gain: -11, echo: 0.1 },
  drawer: { recipe: foley.drawer, place: "guest", gain: -6, echo: 0.25, takes: 2, vary: 0.04 },
  pageTurn: { recipe: paper.pageTurn, place: "guest", gain: -6, echo: 0.15, takes: 3, vary: 0.05 },
  penScratch: { recipe: paper.penScratch, place: "guest", gain: -13, echo: 0.12, takes: 3, vary: 0.05 },
  stamp: { recipe: paper.stamp, place: "guest", gain: -3, echo: 0.3, takes: 2, vary: 0.03 },
  cancelTear: { recipe: paper.cancelTear, place: "guest", gain: -6, echo: 0.2, takes: 2, vary: 0.04 },
  paperRustle: { recipe: paper.paperRustle, place: "guest", gain: -7, echo: 0.15, takes: 3, vary: 0.06 },
  miniGlobe: { recipe: miniGlobe, place: "guest", gain: -13, echo: 0.4, takes: 2, vary: 0.02 },

  // The cat
  meow: { recipe: meow, place: "giant", gain: -2, echo: 0.55, takes: 2, vary: 0.03 },
  purr: { recipe: purr, place: "giant", gain: -7, echo: 0.2, vary: 0.03 },

  // Always there. The loops in the globe bring their own echo or need none; that way the big echo can rest
  // while nothing happens, which saves a lot of work.
  tick: { recipe: ambience.tick, place: "room", gain: -18, echo: 0.35 },
  tock: { recipe: ambience.tock, place: "room", gain: -18, echo: 0.35 },
  roomTone: { recipe: ambience.roomTone, place: "room", gain: -32, rate: 24000 },
  lampHum: { recipe: ambience.lampHum, place: "room", gain: -50, rate: 8000 },
  stoveLoop: { recipe: ambience.stoveLoop, place: "room", gain: -16, echo: 0.15 },
  stillness: { recipe: ambience.stillness, place: "outdoors", gain: -22, rate: 16000 },
  giantFire: { recipe: ambience.giantFire, place: "giant", gain: -18, rate: 16000 },
  giantClock: { recipe: ambience.giantClock, place: "giant", gain: -26, rate: 16000 },
  purrLoop: { recipe: purrLoop, place: "giant", gain: -10, rate: 16000 },

  // Gramophone
  waltz: { recipe: waltz, place: "room", gain: -14, echo: 0.3, rate: 24000 },
  recordNoise: { recipe: ambience.recordNoise, place: "room", gain: -25, echo: 0.1, rate: 24000 },
  needleDrop: { recipe: ambience.needleDrop, place: "room", gain: -18, echo: 0.2 },
  needleScratch: { recipe: ambience.needleScratch, place: "room", gain: -12, echo: 0.2 },

  // The surprise
  anticipation: { recipe: globe.anticipation, place: "score", gain: -25, echo: 0.4 },
  pawThump: { recipe: globe.pawThump, place: "score", gain: 5, echo: 0.3 },
  blizzardLoop: { recipe: globe.blizzardLoop, place: "outdoors", gain: -9, echo: 0.15 },
  rattleLoop: { recipe: globe.rattleLoop, place: "room", gain: -10, echo: 0.3 },
  settle: { recipe: globe.settle, place: "score", gain: -14, echo: 0.4 },
  midnightBell: { recipe: midnightBell, place: "score", gain: -4, echo: 0.4 },
  auldLangSyne: { recipe: auldLangSyne, place: "score", gain: -7, echo: 0.3 },
  rocketLaunch: { recipe: fireworks.rocketLaunch, place: "outdoors", gain: -13, echo: 0.3, takes: 4, vary: 0.08 },
  burstPeony: { recipe: fireworks.burstPeony, place: "outdoors", gain: -1, echo: 0.45, takes: 3, vary: 0.05 },
  burstWillow: { recipe: fireworks.burstWillow, place: "outdoors", gain: -5, echo: 0.45, takes: 2, vary: 0.05 },
  burstCrackle: { recipe: fireworks.burstCrackle, place: "outdoors", gain: -2, echo: 0.4, takes: 2, vary: 0.05 },
  burstRing: { recipe: fireworks.burstRing, place: "outdoors", gain: 0, echo: 0.45, takes: 2, vary: 0.05 },
  clockRewind: { recipe: globe.clockRewind, place: "room", gain: -11, echo: 0.3 },
  farewell: { recipe: globe.farewell, place: "score", gain: -25, echo: 0.5 },

  // Impulse responses for the two echoes; never played directly.
  roomEcho: { recipe: roomEcho, place: "room", gain: 0 },
  globeEcho: { recipe: globeEcho, place: "room", gain: 0 },
} satisfies Record<string, Sound>;

export type SoundName = keyof typeof table;
export const CATALOGUE: Readonly<Record<SoundName, Sound>> = table;
export const SOUND_NAMES = Object.keys(table) as SoundName[];
