import type { Ambience } from "./ambienceMix";
import { clamp } from "./dsp";
import type { Gramophone } from "./gramophone";
import type { Mixer } from "./mixer";
import { AULD_LANG_SYNE_PICKUP, BONG_INTERVAL } from "./music/auldLangSyne";
import { Loop, type Player, type Voice } from "./player";
import type { SoundBank } from "./soundBank";

export interface Burst {
  /** -1 left .. 1 right. */
  pan: number;
  /** Metres from the guest. */
  distance: number;
  /** 1 = normal; bigger shells sound lower and louder. */
  size: number;
  kind: "peony" | "willow" | "crackle" | "ring";
}

interface Studio {
  context: BaseAudioContext;
  mixer: Mixer;
  player: Player;
  bank: SoundBank;
  ambience: Ambience;
  gramophone: Gramophone;
}

const BURST_SOUNDS = { peony: "burstPeony", willow: "burstWillow", crackle: "burstCrackle", ring: "burstRing" } as const;
const SPEED_OF_SOUND = 343;

/** Largest difference between a call and the musical beat that is silently corrected. */
const SNAP_SECONDS = 0.16;

/**
 * The sound of the big moment, one method per event. The engine decides when things happen;
 * this class only makes bell strokes and music share one beat, because frames are never exact.
 */
export class Surprise {
  private studio: Studio | null = null;
  private storm: Loop[] = [];
  private music: Voice | null = null;
  private bells: Voice[] = [];
  /** Context time of any stroke of the bell; the others are multiples of BONG_INTERVAL away. */
  private beat: number | null = null;

  attach(studio: Studio) {
    this.studio = studio;
  }

  detach() {
    this.studio = null;
  }

  /** The bell was heard: the world holds its breath and the purring stops. */
  begin() {
    if (!this.studio) return;
    const { ambience, gramophone, player } = this.studio;
    this.fadeMusic(0.5);
    this.beat = null;
    ambience.purring = false;
    ambience.setHush(0.3, 1.2);
    gramophone.duck(0.5);
    player.play("anticipation");
  }

  /** The paw hits the glass: thump, resonance of the whole globe, rattling windows. */
  paw() {
    if (!this.studio) return;
    const { ambience, gramophone, player } = this.studio;
    ambience.purring = false;
    ambience.setHush(0.12, 0.2);
    gramophone.interrupt();
    player.play("pawThump", { exact: true, patience: 0.4 });
  }

  /** Blizzard and rattling furniture for the given time; the last third dies away. */
  shake(seconds: number) {
    const studio = this.studio;
    if (!studio) return;
    this.stopStorm(0.3);
    const { context, mixer, bank } = studio;
    const until = context.currentTime + seconds;
    for (const name of ["blizzardLoop", "rattleLoop"] as const) {
      void bank.load(name, 0, true).then((buffer) => {
        const now = context.currentTime;
        if (this.studio !== studio || now > until - 0.5) return;
        const loop = new Loop(context, mixer, name, buffer, { envelope: { rise: 0.35, hold: (until - now) * 0.62, fall: (until - now) * 0.38 } });
        this.storm.push(loop);
      });
    }
  }

  /** Everything comes to rest: glitter sinks, the roof creaks once. */
  settle() {
    if (!this.studio) return;
    this.stopStorm(1.6);
    this.studio.ambience.setHush(0.5, 2);
    this.studio.player.play("settle", { patience: 1 });
  }

  /** Stroke n of twelve. */
  bong(n: number) {
    if (!this.studio) return;
    const { player, context, ambience } = this.studio;
    ambience.setHush(0.3, 1);
    const when = this.onTheBeat(context.currentTime + 0.01);
    this.beat = when;
    // No two strokes of a real clock are equally strong; the last one is meant to be.
    // Once the song has started, the bell steps back and becomes a part of it.
    const strength = (n >= 12 ? 1.18 : 0.94 + 0.08 * Math.sin(n * 2.4)) * (this.music ? 0.75 : 1);
    const voice = player.play("midnightBell", { when, gain: strength, exact: true, patience: 0.6 });
    if (voice) this.bells = [...this.bells.slice(-11), voice];
  }

  launch(pan: number) {
    this.studio?.player.play("rocketLaunch", { pan: 0.8 * pan });
  }

  burst({ pan, distance, size, kind }: Burst) {
    if (!this.studio) return;
    const far = Math.max(0, distance);
    this.studio.player.play(BURST_SOUNDS[kind], {
      pan: 0.8 * pan,
      delay: Math.min(0.12, far / SPEED_OF_SOUND),
      gain: clamp(size, 0.3, 2) ** 0.6 / (1 + far / 26),
      rate: clamp(1.12 - 0.12 * size, 0.75, 1.2),
      lowpass: Math.max(1500, 16000 / (1 + far / 14)),
      echo: Math.min(0.75, 0.3 + far / 90),
    });
  }

  /** Starts the song so that its first strong beat falls on the next stroke of the bell. */
  auldLangSyne() {
    const studio = this.studio;
    if (!studio) return;
    const { bank, context, player } = studio;
    studio.ambience.setHush(0.25, 1.5);
    const begin = () => {
      const now = context.currentTime + 0.02;
      if (this.studio !== studio || this.music) return;
      if (this.beat === null || now - this.beat > 4 * BONG_INTERVAL) this.beat = now + AULD_LANG_SYNE_PICKUP;
      const strokes = Math.ceil((now + AULD_LANG_SYNE_PICKUP - this.beat) / BONG_INTERVAL - 0.03);
      const when = Math.max(now, this.beat + strokes * BONG_INTERVAL - AULD_LANG_SYNE_PICKUP);
      this.music = player.play("auldLangSyne", { when, exact: true });
    };
    if (bank.get("auldLangSyne")) begin();
    else void bank.load("auldLangSyne", 0, true).then(begin);
  }

  /** The clock slips back to a few minutes to midnight; what still rings is taken away softly. */
  rewind() {
    if (!this.studio) return;
    this.fadeMusic(1.6);
    this.studio.ambience.setHush(0.6, 1.5);
    this.studio.player.play("clockRewind", { patience: 0.6 });
  }

  /** Back to the quiet evening. Also safe to call when the surprise was cut short. */
  end() {
    if (!this.studio) return;
    const { ambience, gramophone, player } = this.studio;
    this.stopStorm(0.8);
    this.fadeMusic(1.2);
    this.beat = null;
    ambience.purring = true;
    ambience.setHush(1, 3);
    gramophone.duck(1);
    gramophone.resume();
    player.play("farewell", { patience: 1 });
  }

  private onTheBeat(now: number) {
    if (this.beat === null) return now;
    const nearest = this.beat + Math.round((now - this.beat) / BONG_INTERVAL) * BONG_INTERVAL;
    return Math.abs(nearest - now) < SNAP_SECONDS ? Math.max(now, nearest) : now;
  }

  private stopStorm(fade: number) {
    for (const loop of this.storm) loop.stop(fade);
    this.storm = [];
  }

  private fadeMusic(seconds: number) {
    this.music?.release(seconds);
    this.music = null;
    for (const bell of this.bells) bell.release(seconds);
    this.bells = [];
  }
}
