// The night itself: wind and city outside, a festive crowd far below, the fire
// and the grandfather clock inside.

import type { Band } from './instruments';
import type { SoundName } from './bank';
import { makeLoop, noise, range, rng, toBuffer, type NoiseColour, type Rand } from './dsp';
import { filter, gain, hrtfPanner, place, stereoPan, type Mixer, type Vec3 } from './graph';
import { repeat, type Scheduler } from './scheduler';

export class Ambience {
  private readonly firePanner: PannerNode;
  private readonly clockPanner: PannerNode;
  /** Point sources at the hearth, for the poke. */
  readonly hearth: GainNode;
  private readonly clock: GainNode;
  private readonly flame: GainNode;
  private sources: AudioScheduledSourceNode[] = [];
  private cancels: (() => void)[] = [];
  private nodes: AudioNode[] = [];
  private rand: Rand = rng(365);
  private started = false;
  private partyUntil = 0;
  private unwrap = 0;
  private tock = 0;
  private disposed = false;

  /** `immediate` renders everything up front, for offline use. */
  constructor(private band: Band, private mixer: Mixer, private sched: Scheduler, private immediate = false) {
    const { ctx } = band;
    this.firePanner = hrtfPanner(ctx, 1.7, 0.9, mixer.indoorAmb);
    this.clockPanner = hrtfPanner(ctx, 1.3, 1.15, mixer.indoorAmb);
    this.hearth = gain(ctx, 1, this.firePanner);
    this.flame = gain(ctx, 1, this.hearth);
    this.clock = gain(ctx, 1, this.clockPanner);
    const fireRoom = gain(ctx, 0.07, mixer.room);
    this.hearth.connect(fireRoom);
    const clockRoom = gain(ctx, 0.16, mixer.room);
    this.clock.connect(clockRoom);
    this.nodes.push(this.firePanner, this.clockPanner, this.hearth, this.flame, this.clock, fireRoom, clockRoom);
  }

  setPositions(fire: Vec3, clock: Vec3): void {
    place(this.firePanner, fire);
    place(this.clockPanner, clock);
  }

  setUnwrap(u: number): void {
    this.unwrap = u;
  }

  /** The street gets louder and livelier for a while. */
  party(seconds: number): void {
    this.partyUntil = Math.max(this.partyUntil, this.band.ctx.currentTime + seconds);
  }

  /** The party has not happened yet after all. */
  calm(): void {
    this.partyUntil = 0;
  }

  /** The fire leaps after being poked. */
  flare(): void {
    const g = this.flame.gain;
    const now = this.band.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(1.9, now + 0.1, 0.12);
    g.setTargetAtTime(1, now + 1.1, 1.3);
  }

  /** A loop of a long rendered sound, joining as soon as it has been made. */
  private bed(name: SoundName, level: number, to: AudioNode, offset = 0, rate = 1): void {
    if (this.immediate) {
      this.loop(this.band.bank.get(name), level, to, offset, rate);
      return;
    }
    this.band.bank.whenReady(name, 0, (buffer) => {
      if (this.disposed) return;
      const g = this.loop(buffer, 0, to, offset, rate);
      g.gain.setTargetAtTime(level, this.band.ctx.currentTime, 0.7);
    });
  }

  private loop(
    buffer: AudioBuffer, level: number, to: AudioNode, offset = 0, rate = 1,
  ): GainNode {
    const src = this.band.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = rate;
    const g = gain(this.band.ctx, level, to);
    src.connect(g);
    src.start(this.band.ctx.currentTime, offset % buffer.duration);
    this.sources.push(src);
    this.nodes.push(src, g);
    return g;
  }

  private noiseBuffer(colour: NoiseColour, secs: number, seed: number): AudioBuffer {
    const sr = 24000;
    const n = Math.round(secs * sr);
    return toBuffer(this.band.ctx, [makeLoop(noise(colour, n + sr, rng(seed)), n)], sr);
  }

  start(fadeIn = 2.5): void {
    if (this.started) return;
    this.started = true;
    const { ctx, bank } = this.band;
    const now = ctx.currentTime;
    const { mixer, sched } = this;
    const r = this.rand;
    const keep = <T extends AudioNode>(n: T): T => {
      this.nodes.push(n);
      return n;
    };
    const fader = (to: AudioNode) => {
      const g = keep(gain(ctx, fadeIn > 0 ? 0 : 1, to));
      if (fadeIn > 0) g.gain.setTargetAtTime(1, now, fadeIn / 3);
      return g;
    };

    // ---- wind: a body on each side and two thin howls in the stonework
    const windIn = fader(mixer.wind);
    const brown = this.noiseBuffer('brown', 7.3, 1001);
    const pink = this.noiseBuffer('pink', 8.9, 1002);
    const bodies: GainNode[] = [];
    const howls: { f: BiquadFilterNode; g: GainNode; base: number }[] = [];
    [-0.75, 0.75].forEach((pan, i) => {
      const seat = keep(stereoPan(ctx, pan, windIn));
      const lp = keep(filter(ctx, 'lowpass', 430 + i * 110, 0.6, seat));
      bodies.push(this.loop(brown, 0.09, lp, i * 3.1, 1 + i * 0.07));
      const g = keep(gain(ctx, 0.12, seat));
      const bp = keep(filter(ctx, 'bandpass', i ? 870 : 540, 9, g));
      howls.push({ f: bp, g, base: i ? 800 : 480 });
      this.loop(pink, 1, bp, i * 4.7 + 1, 0.93 + i * 0.11);
    });
    this.cancels.push(sched.add(repeat(now, (t) => {
      const gust = r() ** 1.3;
      bodies.forEach((b, i) => b.gain.setTargetAtTime(0.045 + 0.13 * gust * (i ? 0.85 : 1), t, 0.9));
      for (const h of howls) {
        h.g.gain.setTargetAtTime(0.08 + 1.5 * gust * gust * range(r, 0.4, 1), t + 0.2, 1.1);
        h.f.frequency.setTargetAtTime(h.base * (0.82 + 0.55 * gust), t, 1.4);
      }
      return range(r, 1.5, 3.8);
    })));

    // ---- the city under snow
    const out = fader(mixer.outdoorAmb);
    const rumble = keep(filter(ctx, 'lowpass', 150, 0.7, out));
    this.loop(brown, 0.12, rumble, 2.2, 0.71);
    const trafficG = keep(gain(ctx, 0.05, out));
    const traffic = keep(filter(ctx, 'bandpass', 330, 0.7, trafficG));
    this.loop(pink, 1, traffic, 6.5, 0.63);
    for (const [hz, level] of [[58.3, 0.009], [87.6, 0.006]]) {
      const o = ctx.createOscillator();
      o.frequency.value = hz;
      const g = keep(gain(ctx, level, out));
      o.connect(g);
      o.start(now);
      this.sources.push(o);
      this.nodes.push(o);
    }

    // ---- the crowd in the square, far below
    const crowdG = keep(gain(ctx, 0.22, out));
    const crowdLp = keep(filter(ctx, 'lowpass', 2300, 0.6, crowdG));
    const crowdHp = keep(filter(ctx, 'highpass', 230, 0.6, crowdLp));
    this.bed('murmur', 1, crowdHp);
    let partying = false;
    this.cancels.push(sched.add(repeat(now + 0.5, (t) => {
      const party = t < this.partyUntil;
      if (party !== partying) {
        partying = party;
        crowdG.gain.setTargetAtTime(party ? 0.5 : 0.22, t, 2);
      }
      trafficG.gain.setTargetAtTime(range(r, 0.025, 0.075), t, 2.5);
      return 3;
    })));
    // sends shared by every distant noise from the street
    const far = keep(filter(ctx, 'lowpass', 2600, 0.6, out));
    const echo = keep(gain(ctx, 0.35, mixer.hall));
    far.connect(echo);
    const seats = [-0.8, -0.35, 0.3, 0.75].map((p) => keep(stereoPan(ctx, p, far)));
    const seat = () => seats[Math.floor(r() * seats.length)];
    this.cancels.push(sched.add(repeat(now + range(r, 3, 6), (t) => {
      const party = t < this.partyUntil;
      const pick = r();
      if (!this.immediate && !(bank.has('horn', 0) && bank.has('horn', 1) && bank.has('horn', 2)
        && bank.has('cheer', 0) && bank.has('cheer', 1) && bank.has('rocket', 0) && bank.has('rocket', 1) && bank.has('rocket', 2))) {
        return 2;
      }
      if (pick < 0.45) {
        const v = Math.floor(r() * 3);
        const rate = range(r, 0.92, 1.1);
        const where = seat();
        const level = range(r, 0.025, 0.06);
        this.band.play(bank.get('horn', v), t, level, where, { rate });
        if (r() < 0.4) this.band.play(bank.get('horn', v), t + range(r, 0.6, 1.2), level * 0.7, where, { rate: rate * 1.02 });
      } else if (pick < 0.85) {
        this.band.play(bank.get('cheer', r() < 0.5 ? 0 : 1), t, range(r, 0.05, 0.12), seat(), { rate: range(r, 0.92, 1.08) });
      } else {
        this.band.play(bank.get('rocket', Math.floor(r() * 3)), t, 0.025, seat(), { rate: range(r, 0.9, 1.3) });
      }
      return party ? range(r, 1.8, 4.5) : range(r, 7, 17);
    })));

    // ---- fire
    const fire = fader(this.flame);
    this.bed('fireRoar', 0.14, fire);
    this.bed('fireCrackle', 0.5, fire, 3);
    this.bed('fireCrackle', 0.17, fire, 11.3, 1.31);

    // ---- the grandfather clock
    this.cancels.push(sched.add(repeat(now + 0.35, (t) => {
      this.tock ^= 1;
      // time itself drags while the room is apart
      const slow = 1 + 1.1 * this.unwrap;
      this.band.play(bank.get('clockTick', this.tock), t, 0.3, this.clock, { rate: 1 - 0.22 * this.unwrap });
      return slow;
    })));
  }

  dispose(): void {
    this.disposed = true;
    for (const c of this.cancels) c();
    this.cancels = [];
    for (const s of this.sources) s.stop();
    this.sources = [];
    for (const n of this.nodes) n.disconnect();
    this.nodes = [];
  }
}
