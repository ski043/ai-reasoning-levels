// Every pre-rendered buffer, made on first use or ahead of time in idle slices.

import { toBuffer } from './dsp';
import * as F from './foley';
import * as N from './notes';
import * as C from './creatures';

type Make = (arg: number) => F.Render;

// name -> [renderer, sample rate]. Dull or huge sounds use a lower rate.
const TABLE: Record<string, [Make, number]> = {
  switch: [(_) => F.switchClick(44100), 44100],
  creakOpen: [(_) => F.creakOpen(32000), 32000],
  creakClose: [(_) => F.creakClose(32000), 32000],
  rush: [(_) => F.coldRush(32000), 32000],
  footWood: [(v) => F.footWood(32000, v), 32000],
  footRug: [(v) => F.footRug(24000, v), 24000],
  footSnow: [(v) => F.footSnow(32000, v), 32000],
  cork: [(_) => F.corkPop(44100), 44100],
  fizz: [(_) => F.fizz(32000), 32000],
  rocket: [(v) => F.rocket(32000, v), 32000],
  boom: [(v) => F.boom(24000, v), 24000],
  crackle: [(v) => F.crackle(32000, v), 32000],
  sizzle: [(_) => F.sizzle(32000), 32000],
  button: [(_) => F.buttonClunk(32000), 32000],
  unwrap: [(_) => F.unwrapSound(32000), 32000],
  rewrap: [(_) => F.rewrapSound(32000), 32000],
  spout: [(_) => F.spoutSound(32000), 32000],
  bell: [(_) => F.towerBell(32000), 32000],
  tick: [(n) => F.countdownTick(32000, n), 32000],
  horn: [(v) => F.partyHorn(24000, v), 24000],
  confetti: [(_) => F.confettiSound(32000), 32000],
  stamp: [(_) => F.stampSound(32000), 32000],
  sparkle: [(v) => F.sparkleSound(32000, v), 32000],
  poke: [(_) => F.pokeSound(32000), 32000],
  fireRoar: [(_) => F.fireRoar(24000), 24000],
  fireCrackle: [(_) => F.fireCrackle(32000), 32000],
  clockTick: [(v) => F.clockTick(32000, v), 32000],
  vinyl: [(_) => F.vinyl(24000), 24000],
  needleDrop: [(_) => F.needleDrop(24000), 24000],
  needleLift: [(_) => F.needleLift(24000), 24000],
  sweep: [(v) => F.brushSweep(32000, v), 32000],
  tap: [(v) => F.brushTap(32000, v), 32000],
  ride: [(_) => F.rideTick(32000), 32000],
  kick: [(_) => F.softKick(16000), 16000],
  cymbal: [(swell) => F.cymbal(32000, swell), 32000],
  piano: [(m) => N.pianoNote(32000, m), 32000],
  bass: [(m) => N.bassNote(16000, m), 16000],
  vibe: [(m) => N.vibeNote(32000, m), 32000],
  harp: [(m) => N.harpNote(32000, m), 32000],
  chime: [(m) => N.chimeNote(32000, m), 32000],
  timpani: [(m) => N.timpaniNote(16000, m), 16000],
  whale: [(_) => C.whaleSong(24000), 24000],
  cheer: [(v) => C.cheer(22050, v), 22050],
  murmur: [(_) => C.murmur(22050), 22050],
  crowdBells: [(_) => C.crowdBells(32000), 32000],
};

export type SoundName = keyof typeof TABLE;

export class Bank {
  private cache = new Map<string, AudioBuffer>();
  private queue: [string, number][] = [];
  private running: { key: string; gen: F.Render } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dead = false;
  private waiting = new Map<string, ((buffer: AudioBuffer) => void)[]>();

  constructor(private ctx: BaseAudioContext) {}

  private store(key: string, r: F.Rendered): AudioBuffer {
    const buf = toBuffer(this.ctx, r.ch, r.sr);
    this.cache.set(key, buf);
    const users = this.waiting.get(key);
    if (users) {
      this.waiting.delete(key);
      for (const use of users) use(buf);
    }
    return buf;
  }

  private generator(name: string, arg: number): F.Render {
    const entry = TABLE[name];
    if (!entry) throw new Error(`unknown sound ${name}`);
    return entry[0](arg);
  }

  /** The buffer, rendering it right now if it is not ready yet. */
  get(name: SoundName, arg = 0): AudioBuffer {
    const key = `${name}:${arg}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const run = this.running?.key === key ? this.running.gen : this.generator(name, arg);
    if (this.running?.key === key) this.running = null;
    for (;;) {
      const step = run.next();
      if (step.done) return this.store(key, step.value);
    }
  }

  /** Hands over the buffer once it exists, without blocking to make it. */
  whenReady(name: SoundName, arg: number, use: (buffer: AudioBuffer) => void): void {
    const key = `${name}:${arg}`;
    const hit = this.cache.get(key);
    if (hit) {
      use(hit);
      return;
    }
    const list = this.waiting.get(key);
    if (list) list.push(use);
    else {
      this.waiting.set(key, [use]);
      this.queue.unshift([name, arg]);
      this.schedule();
    }
  }

  has(name: SoundName, arg = 0): boolean {
    return this.cache.has(`${name}:${arg}`);
  }

  /** Render these in the background, a few milliseconds at a time. */
  prepare(list: [SoundName, number?][]): void {
    for (const [n, a] of list) this.queue.push([n, a ?? 0]);
    this.schedule();
  }

  private schedule(): void {
    if (this.timer !== null || this.dead) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.work(7);
      if (this.running || this.queue.length) this.schedule();
    }, 12);
  }

  private work(budgetMs: number): void {
    const end = performance.now() + budgetMs;
    while (performance.now() < end) {
      if (!this.running) {
        const next = this.queue.shift();
        if (!next) return;
        const [name, arg] = next;
        const key = `${name}:${arg}`;
        if (this.cache.has(key)) continue;
        this.running = { key, gen: this.generator(name, arg) };
      }
      const step = this.running.gen.next();
      if (step.done) {
        this.store(this.running.key, step.value);
        this.running = null;
      }
    }
  }

  get pending(): number {
    return this.queue.length + (this.running ? 1 : 0);
  }

  dispose(): void {
    this.dead = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.queue = [];
    this.running = null;
    this.waiting.clear();
    this.cache.clear();
  }
}
