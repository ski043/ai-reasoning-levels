import { CATALOGUE, SOUND_NAMES, type SoundName } from "./catalogue";
import { Rng, type Channels } from "./dsp";

export interface RenderJob {
  name: SoundName;
  take: number;
  rate: number;
}

export interface Recording {
  channels: Channels;
  rate: number;
}

/** Starts rendering one take. Call next() until it is done; every step is a short piece of work. */
export function* renderSteps({ name, take, rate }: RenderJob): Generator<undefined, Recording> {
  const sound = CATALOGUE[name];
  const ownRate = sound.rate ?? rate;
  const rng = new Rng((SOUND_NAMES.indexOf(name) + 1) * 7919 + take * 104729);
  const result = sound.recipe(ownRate, rng);
  const channels = Array.isArray(result) ? result : yield* result;
  return { channels, rate: ownRate };
}

export function renderNow(job: RenderJob): Recording {
  const steps = renderSteps(job);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
