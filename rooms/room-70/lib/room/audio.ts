import { Ambience } from "./audio/ambienceMix";
import type { SoundName } from "./audio/catalogue";
import { Gramophone } from "./audio/gramophone";
import { Mixer } from "./audio/mixer";
import { Player, type PlayOptions } from "./audio/player";
import { SoundBank } from "./audio/soundBank";
import { Surprise, type Burst } from "./audio/surprise";
import { WallClock } from "./audio/wallClock";

export { BONG_INTERVAL } from "./audio/music/auldLangSyne";
export type { PlayOptions, Burst };

/** Sounds that the engine or the interface may play at any time. */
export type SfxName = Extract<
  SoundName,
  | "switchOn" | "switchOff" | "doorOpen" | "doorClose" | "stepWood" | "stepRug" | "stepSnow" | "buttonPress"
  | "serviceBell" | "clockStuck" | "telescope" | "glassTap" | "pageTurn" | "penScratch" | "stamp" | "keyJingle"
  | "coin" | "cancelTear" | "corkPop" | "champagneFizz" | "paperRustle" | "meow" | "purr" | "drawer" | "miniGlobe"
>;

export interface Space {
  /** 0 in the room .. 1 on the balcony. */
  outside: number;
  /** 0 shut .. 1 open. */
  door: number;
  catAwake: number;
  catNear: number;
  /** Brightness of the room lamps, 0..1; a flickering value makes them buzz. */
  lamps: number;
}

/** Order in which the sounds are rendered: first what the guest can cause within seconds. */
const FIRST: readonly SoundName[] = ["roomEcho", "globeEcho", "stepWood", "tick", "tock", "switchOn", "switchOff", "roomTone", "stoveLoop", "stepRug"];
const SOON: readonly SoundName[] = ["doorOpen", "stillness", "giantFire", "purrLoop", "giantClock", "lampHum", "doorClose", "stepSnow", "buttonPress", "serviceBell", "clockStuck", "glassTap", "pageTurn", "paperRustle"];
const LATER: readonly SoundName[] = [
  "anticipation", "pawThump", "blizzardLoop", "rattleLoop", "settle", "midnightBell", "rocketLaunch", "burstPeony", "burstWillow", "burstCrackle", "burstRing", "auldLangSyne",
  "meow", "needleDrop", "needleScratch", "recordNoise", "waltz", "telescope", "keyJingle", "penScratch", "stamp", "coin", "cancelTear", "drawer", "miniGlobe", "corkPop", "champagneFizz", "purr", "clockRewind", "farewell",
];

/** All sounds are rendered at this rate; the browser converts to the rate of the device if they differ. */
const SAMPLE_RATE = 48000;

/** The whole sound studio, connected to one audio context. */
interface Session {
  context: BaseAudioContext;
  bank: SoundBank;
  mixer: Mixer;
  player: Player;
  ambience: Ambience;
  clock: WallClock;
  gramophone: Gramophone;
}

/**
 * All sound of the room. Nothing is loaded; every sound is computed when the page runs.
 * Until unlock() has been called from a click or key press, all methods do nothing (but settings are remembered).
 */
export class RoomAudio {
  /** The cat, the blizzard and midnight. */
  readonly surprise = new Surprise();
  /** Built by prepare() or unlock(), but only used by the other methods once the guest has allowed sound. */
  private studio: Session | null = null;
  private session: Session | null = null;
  private isMuted = false;
  private isDisposed = false;
  private tickEnabled = true;
  private gramophoneOn = false;
  private lastSpaceUpdate = -1;

  /**
   * Optional, best during the loading screen: opens the audio device (which can stall the page for up to 0.2 seconds
   * in a freshly started browser) and renders the sounds in the background. Makes no sound, needs no gesture.
   */
  prepare() {
    if (this.studio || this.isDisposed || typeof AudioContext === "undefined") return;
    const bank = new SoundBank(SAMPLE_RATE);
    void bank.loadAll([...FIRST, ...SOON, ...LATER]);
    this.studio = this.build(new AudioContext({ latencyHint: "interactive", sampleRate: SAMPLE_RATE }), bank);
  }

  /** Call from a user gesture. May be called again, for example after a phone call has interrupted the sound. */
  async unlock() {
    this.prepare();
    if (!this.studio) return;
    const { context } = this.studio;
    if (!this.session) {
      document.addEventListener("visibilitychange", this.onVisibilityChange);
      this.goLive(this.studio);
    }
    if (context instanceof AudioContext && context.state !== "running") {
      // Without a gesture the browser keeps this promise open for ever, so do not wait for ever.
      await Promise.race([context.resume().catch(() => {}), new Promise((done) => setTimeout(done, 800))]);
    }
  }

  /** For tests: plays into any context, for example an offline one, without a user gesture. */
  attach(context: BaseAudioContext, bank: SoundBank, { background = true } = {}) {
    this.studio = this.build(context, bank, background);
    this.goLive(this.studio);
  }

  private build(context: BaseAudioContext, bank: SoundBank, background = true): Session {
    const mixer = new Mixer(context);
    const player = new Player(context, mixer, bank);
    const ambience = new Ambience(context);
    if (background) ambience.start(mixer, bank);
    void Promise.all([bank.load("roomEcho"), bank.load("globeEcho")]).then(([room, globe]) => mixer.setEchoes(room, globe));
    return { context, bank, mixer, player, ambience, clock: new WallClock(context, player), gramophone: new Gramophone(context, mixer, bank, player) };
  }

  private goLive(session: Session) {
    this.session = session;
    this.surprise.attach(session);
    session.clock.setEnabled(this.tickEnabled);
    session.mixer.setAudible(!this.isMuted, 0.6);
    if (this.gramophoneOn) session.gramophone.set(true);
  }

  get muted() {
    return this.isMuted;
  }

  set muted(muted: boolean) {
    this.isMuted = muted;
    this.session?.mixer.setAudible(!muted, 0.2);
  }

  /** Call every frame. */
  setSpace(space: Space) {
    const session = this.session;
    if (!session) return;
    const now = session.context.currentTime;
    session.clock.update(1);
    // Twenty updates per second are plenty, because every value is smoothed anyway.
    if (now - this.lastSpaceUpdate < 0.05) return;
    this.lastSpaceUpdate = now;
    session.mixer.setSpace(space.outside, space.door);
    session.ambience.update(space);
  }

  play(name: SfxName, options?: PlayOptions) {
    this.session?.player.play(name, options);
  }

  setGramophone(on: boolean) {
    this.gramophoneOn = on;
    this.session?.gramophone.set(on);
  }

  /** Stop the ticking while the clock on the wall is stuck. */
  setTickEnabled(enabled: boolean) {
    this.tickEnabled = enabled;
    this.session?.clock.setEnabled(enabled);
  }

  /** Numbers for tests and for the curious. */
  get stats() {
    return { voices: this.session?.player.voiceCount ?? 0, megabytes: (this.studio?.bank.bytes ?? 0) / 2 ** 20 };
  }

  dispose() {
    this.isDisposed = true;
    this.surprise.detach();
    this.session = null;
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    if (!this.studio) return;
    const { context, bank } = this.studio;
    this.studio = null;
    bank.dispose();
    if (context instanceof AudioContext) void context.close().catch(() => {});
  }

  /** A hidden page is silent. The animation stands still there too, so both stay in step. */
  private readonly onVisibilityChange = () => {
    const { session } = this;
    if (!session || !(session.context instanceof AudioContext)) return;
    const { context, mixer } = session;
    if (document.hidden) {
      mixer.setAudible(false, 0.2);
      setTimeout(() => document.hidden && context.state === "running" && void context.suspend(), 250);
    } else {
      void context.resume().catch(() => {});
      mixer.setAudible(!this.isMuted, 0.5);
    }
  };
}
