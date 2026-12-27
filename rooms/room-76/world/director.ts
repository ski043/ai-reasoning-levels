// The story: the wall clock running towards midnight, the party, and the red button.
import * as THREE from 'three';
import type { AudioEngine, Celebration, Exterior, Room, YearWhale } from './types';

export const STORY_START = -180;

interface Cue {
  at: number;
  run: () => void;
}

const smooth = (x: number) => {
  const k = THREE.MathUtils.clamp(x, 0, 1);
  return k * k * (3 - 2 * k);
};

/**
 * A spot far out over the city that the guest sees through the open balcony
 * doors, with a lettering height that fits between the arch and the rooftops.
 */
function framedByDoors(eye: THREE.Vector3) {
  let { x, z } = eye;
  // from far off to one side the doorway shows little sky: frame it for the middle
  if (Math.abs(x) > (z + 4.1) * 0.6) [x, z] = [0, 2.9];
  const away = 200;
  const d = Math.hypot(x, z + 4.1);
  const position = new THREE.Vector3(x - (x / d) * away, 1.65 + away * 0.142, z - ((z + 4.1) / d) * away);
  return { position, size: away * Math.min(0.08, (0.56 * (z + 4.1)) / (d * d)) };
}

export class Director {
  storySeconds = STORY_START;
  unwrap = 0;
  gravity = 0;
  /** 0..1, how much the surprise is dimming the electric lights. */
  dim = 0;
  countdown: number | null = null;
  banner = false;
  /** Seconds since the red button was pressed, or null. */
  surpriseTime: number | null = null;
  onNotice: (text: string) => void = () => {};
  /** Where the guest is while still indoors, or null once they are out on the balcony. */
  indoorEye: () => THREE.Vector3 | null = () => null;

  private partyTime: number | null = null;
  private partyCues: Cue[] = [];
  private surpriseCues: Cue[] = [];
  private lastClock = -1;
  private fireworkLevel: 0 | 1 | 2 | 3 = 0;

  constructor(
    private room: Room,
    private exterior: Exterior,
    private whale: YearWhale,
    private party: Celebration,
    private audio: AudioEngine & { stopAnthem?(): void },
    readonly year: number,
  ) {
    whale.onSing((p) => audio.whaleSong(p));
    whale.onSpout((p) => {
      audio.spout(p);
      party.sparkle(p, 0xffd27a);
    });
  }

  get surpriseActive() {
    return this.surpriseTime !== null;
  }

  private get rewrapAt() {
    return 3.5 + this.whale.duration - 3.2;
  }

  /** Seconds since the party began at midnight, or null. */
  get partySeconds() {
    return this.partyTime;
  }

  begin(start = STORY_START) {
    this.jumpTo(start);
  }

  private level(level: 0 | 1 | 2 | 3) {
    if (this.fireworkLevel === level) return;
    this.fireworkLevel = level;
    this.exterior.setFireworks(level);
  }

  private jumpTo(seconds: number) {
    this.storySeconds = seconds;
    this.partyTime = null;
    this.partyCues = [];
    this.countdown = null;
    this.banner = false;
    this.lastClock = -1;
    // back before midnight, the old year's last song has not been sung yet
    if (seconds < 0) this.audio.stopAnthem?.();
    this.level(seconds >= 0 ? 2 : 1);
  }

  /** The grandfather clock: skip to the last seconds of the year, or wind back and relive it. */
  windClock() {
    this.audio.sparkle();
    this.party.sparkle(this.room.anchors.clock, 0xffe2a0);
    if (this.storySeconds < -16) {
      this.jumpTo(-14);
      this.onNotice('You wind the clock forward. Fourteen seconds to midnight…');
    } else {
      this.jumpTo(-75);
      this.onNotice('You wind the clock back. The old year gets another minute.');
    }
  }

  private startParty() {
    const year = String(this.year);
    const gold = 0xffc861;
    const sky = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    // Indoors, the year is written small and far where the open doors frame it;
    // out on the balcony it fills the sky.
    let written = false;
    const spell = (color: number, open: THREE.Vector3 | null) => () => {
      const eye = this.indoorEye();
      if (eye) {
        const { position, size } = framedByDoors(eye);
        this.exterior.spell(year, position, color, size);
        written = true;
      } else if (open) {
        this.exterior.spell(year, open, color, 34);
        written = true;
      }
    };
    this.partyTime = 0;
    this.banner = true;
    this.level(3);
    this.audio.playAnthem();
    this.audio.cheer();
    const cues: Cue[] = [];
    for (let i = 0; i < 12; i++) cues.push({ at: 0.2 + i * 1.05, run: () => this.audio.bell(i) });
    const cannon = (x: number, z: number) => () => {
      this.audio.confetti();
      this.party.confetti(new THREE.Vector3(x, 0.15, z), new THREE.Vector3(-x * 0.14, 1, -z * 0.14).normalize());
    };
    cues.push(
      { at: 0.05, run: cannon(-4, 2.8) },
      { at: 0.35, run: cannon(4, 2.8) },
      { at: 1.1, run: cannon(-4, -3.2) },
      { at: 1.4, run: cannon(4, -3.2) },
      { at: 5.5, run: cannon(0, 2.8) },
      // (indoors the first one waits until the greeting has cleared the doorway)
      {
        at: 2.0,
        run: () => {
          if (!this.indoorEye()) spell(gold, sky(0, 34, -150))();
        },
      },
      {
        at: 7.6,
        run: () => {
          if (this.indoorEye() || !written) spell(gold, sky(0, 34, -150))();
        },
      },
      { at: 7.0, run: () => this.audio.cheer() },
      { at: 9.0, run: () => this.whale.cameo() },
      { at: 17.0, run: spell(0xff6f9c, sky(-18, 46, -165)) },
      { at: 26.0, run: spell(gold, null) },
      { at: 21.0, run: () => this.audio.cheer() },
      { at: 34.0, run: spell(0x7fd8ff, sky(14, 40, -150)) },
      { at: 38.0, run: cannon(3, 1) },
      // the greeting steps aside so the sky can have the stage
      { at: 8.5, run: () => (this.banner = false) },
      // the anthem has finished by now
      { at: 72.0, run: () => this.level(2) },
    );
    this.partyCues = cues.sort((a, b) => a.at - b.at);
  }

  /** The red button. Returns false while the previous surprise is still playing. */
  pressButton() {
    if (this.surpriseTime !== null) return false;
    this.surpriseTime = 0;
    this.room.pressButton();
    this.audio.button();
    this.surpriseCues = [
      { at: 0.7, run: () => this.audio.playWonderTheme(true) },
      { at: 1.1, run: () => this.audio.unwrap() },
      { at: 3.5, run: () => this.whale.fly() },
      { at: this.rewrapAt, run: () => this.audio.rewrap() },
      {
        at: this.rewrapAt + 4.1,
        run: () => {
          this.audio.sparkle();
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            this.party.sparkle(new THREE.Vector3(Math.cos(a) * 4.6, 0.3, Math.sin(a) * 3.6), 0xffd27a);
          }
        },
      },
      {
        at: this.rewrapAt + 5,
        run: () => {
          this.room.resetButton();
          this.audio.playWonderTheme(false);
          this.surpriseTime = null;
          this.onNotice('The button clicks back up. You may call him again.');
        },
      },
    ];
    return true;
  }

  update(dt: number) {
    const before = this.storySeconds;
    this.storySeconds += dt;
    const s = this.storySeconds;

    this.countdown = null;
    if (s < 0 && s >= -10) {
      this.countdown = Math.ceil(-s);
      if (Math.ceil(-before) !== this.countdown || before < -10) this.audio.countdown(this.countdown);
    }
    if (before < 0 && s >= 0) this.startParty();
    if (s < 0) this.level(s > -12 ? 2 : 1);

    if (this.partyTime !== null) {
      this.partyTime += dt;
      while (this.partyCues.length && this.partyCues[0].at <= this.partyTime) this.partyCues.shift()!.run();
    }

    if (this.surpriseTime !== null) {
      this.surpriseTime += dt;
      const t = this.surpriseTime;
      while (this.surpriseCues.length && this.surpriseCues[0].at <= t) this.surpriseCues.shift()!.run();
    }
    const t = this.surpriseTime;
    if (t === null) {
      this.unwrap = this.gravity = this.dim = 0;
    } else {
      const back = this.rewrapAt;
      this.unwrap = smooth((t - 1.2) / 4) * (1 - smooth((t - back) / 4));
      this.gravity = smooth((t - 0.9) / 3.2) * (1 - smooth((t - back - 0.3) / 3.7));
      this.dim = smooth(t / 1.2) * (1 - smooth((t - back - 2.5) / 2));
    }

    const clock = Math.floor(((s % 86400) + 86400) % 86400);
    if (clock !== this.lastClock) {
      this.lastClock = clock;
      const h = Math.floor(clock / 3600);
      const m = Math.floor((clock % 3600) / 60);
      this.room.setClock(h, m, clock % 60);
      this.exterior.setClock(h, m, clock % 60);
    }
  }
}
