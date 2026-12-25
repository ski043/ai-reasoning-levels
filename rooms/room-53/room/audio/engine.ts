// The whole soundscape on an injected audio context, so the same code runs live
// and inside an OfflineAudioContext for testing. No timers here: whoever owns
// the engine calls tick() a few times a second.

import { createAmbience } from "./ambience.ts";
import { createEffects } from "./effects.ts";
import { clamp01 } from "./dsp.ts";
import { createMusicBox } from "./musicbox.ts";
import { createRig } from "./rig.ts";

/** How far ahead crackles, bells and notes are scheduled, in seconds. */
export const LOOKAHEAD = 1.6;

export type SoundEngine = ReturnType<typeof createSoundEngine>;

export function createSoundEngine(ctx: BaseAudioContext) {
  const rig = createRig(ctx);
  const ambience = createAmbience(rig);
  const effects = createEffects(rig, ambience);
  const musicBox = createMusicBox(rig);

  const wanted = { fire: 0.5, window: 0.3 };
  const applied = { fire: -1, window: -1, at: -1 };

  // Called every frame: only touch the graph when something audibly changed.
  const applyProximity = (threshold: number) => {
    const change = Math.max(Math.abs(wanted.fire - applied.fire), Math.abs(wanted.window - applied.window));
    if (change <= threshold) return;
    ambience.setProximity(wanted.fire, wanted.window);
    applied.fire = wanted.fire;
    applied.window = wanted.window;
    applied.at = ctx.currentTime;
  };

  // Rendering done in slices after start-up, so no sound hitches a frame later.
  const jobs = [...effects.warmups(), ...musicBox.warmups(), ...ambience.warmups()];
  const prepare = (milliseconds: number) => {
    const until = performance.now() + milliseconds;
    while (jobs.length && performance.now() < until) jobs.shift()!();
  };

  const tick = (lookahead = LOOKAHEAD): void => {
    prepare(5);
    const horizon = ctx.currentTime + lookahead;
    applyProximity(0.001);
    ambience.tick(horizon);
    musicBox.tick(horizon);
  };

  return {
    ...effects,
    tick,

    start(): void {
      ambience.start();
      applyProximity(0);
      tick();
    },

    setMuted(muted: boolean): void {
      const t = ctx.currentTime;
      const g = rig.output.gain;
      // Before anything has played there is nothing to fade.
      if (t === 0) {
        g.value = muted ? 0 : 1;
        return;
      }
      g.cancelScheduledValues(t);
      g.setTargetAtTime(muted ? 0 : 1, t, 0.05);
    },

    setProximity(p: { fire: number; window: number }): void {
      wanted.fire = clamp01(p.fire);
      wanted.window = clamp01(p.window);
      if (ctx.currentTime - applied.at >= 0.08) applyProximity(0.02);
    },

    musicBox(play: boolean): void {
      if (play) {
        musicBox.start();
        tick();
      } else {
        musicBox.stop();
      }
    },

    get musicPlaying(): boolean {
      return musicBox.playing;
    },

    /** Fade to silence; the context can be closed shortly afterwards. */
    dispose(): void {
      const t = ctx.currentTime;
      musicBox.stop();
      rig.output.gain.cancelScheduledValues(t);
      rig.output.gain.setTargetAtTime(0, t, 0.04);
      ambience.stop(t + 0.3);
    },
  };
}
