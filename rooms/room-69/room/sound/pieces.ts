/** Everything that can be heard, in the order in which it is likely to be needed. */
import { song, waltz } from "./music.ts";
import { NOISES, air, echo, fire, recipe, type Noise } from "./noises.ts";

type Strip = Float32Array<ArrayBuffer>;

const FIRST: Noise[] = ["dive", "step", "door opens", "door closes", "switch"];
const names = [...FIRST, ...(Object.keys(NOISES) as Noise[]).filter((name) => !FIRST.includes(name))];

export const PIECES: [name: string, make: () => Strip][] = [
  ...names.slice(0, 1).flatMap(variants),
  ["air", air],
  ["fire", fire],
  ["room left", () => echo(0.9, 0.35, 1)],
  ["room right", () => echo(0.9, 0.35, 2)],
  ["valley left", () => echo(4.5, 0.10, 3)],
  ["valley right", () => echo(4.5, 0.10, 4)],
  ...names.slice(1).flatMap(variants),
  ["waltz", waltz],
  ["song", song],
];

function variants(name: Noise): [string, () => Strip][] {
  const { variants: count = 1, make } = recipe(name);
  return Array.from({ length: count }, (_, k) => [`${name} ${k}`, () => make(k).finish()]);
}
