// What the room sounds like when nobody is doing anything: the fire, the winter
// wind outside, a breath of room tone and, now and then, a far-off church bell.
//
// Continuous beds are loops whose movement comes from looped control signals, so
// they need no timers at all. Only crackles and bells are scheduled, a little
// ahead of time; if the timer is held back we skip ahead instead of catching up.

import { burst, clamp01, fadeEdges, irand, mode, normalise, pick, rand } from "./dsp.ts";
import type { Rig } from "./rig.ts";

type CrackleKind = "tick" | "snap" | "pop";

export type Ambience = ReturnType<typeof createAmbience>;

export function createAmbience(rig: Rig) {
  const { ctx } = rig;

  // fire -> tone (opens as you come closer) -> level -> flare -> ambience bus
  const fireIn = rig.gain(1);
  const fireTone = rig.filter("lowpass", 5000);
  const fireLevel = rig.gain(0.5);
  const fireFlare = rig.gain(1);
  rig.chain(fireIn, fireTone, fireLevel, fireFlare, rig.ambience);

  const windIn = rig.gain(1);
  const windTone = rig.filter("lowpass", 1500);
  const windLevel = rig.gain(0.4);
  rig.chain(windIn, windTone, windLevel, rig.ambience);

  const bellIn = rig.gain(1);
  const bellLevel = rig.gain(1);
  rig.chain(bellIn, rig.filter("lowpass", 1700), bellLevel);
  rig.chain(bellLevel, rig.gain(0.35), rig.ambience);
  rig.chain(bellLevel, rig.gain(0.9), rig.hall);

  const crackleSound = (kind: CrackleKind): AudioBuffer =>
    rig.render(kind === "pop" ? 0.2 : kind === "snap" ? 0.09 : 0.025, (d, sr) => {
      if (kind === "tick") {
        burst(d, sr, 0.001, { amp: 1, tau: rand(0.0005, 0.0018), hp: rand(1800, 3500), lp: 9000 });
        mode(d, sr, 0.001, rand(2500, 6000), 0.0015, rand(0.1, 0.4));
      } else if (kind === "snap") {
        burst(d, sr, 0.001, { amp: 1, tau: rand(0.0015, 0.005), hp: rand(700, 1600), lp: 7500 });
        mode(d, sr, 0.001, rand(1100, 3400), rand(0.003, 0.009), rand(0.3, 0.7));
        if (Math.random() < 0.6) {
          burst(d, sr, rand(0.004, 0.018), { amp: rand(0.2, 0.7), tau: 0.001, hp: 2000, lp: 8000 });
        }
      } else {
        burst(d, sr, 0.001, { amp: 1, tau: rand(0.004, 0.01), hp: 180, lp: rand(1800, 3200) });
        mode(d, sr, 0.001, rand(170, 380), rand(0.015, 0.03), rand(0.4, 0.8), 0.001);
        mode(d, sr, 0.002, rand(600, 1400), rand(0.006, 0.014), 0.3);
        burst(d, sr, rand(0.02, 0.05), { amp: 0.25, tau: 0.002, hp: 1500, lp: 6000 });
      }
      normalise(d, 0.9);
      fadeEdges(d, sr, 0.0003, 0.004);
    });

  const many = (kind: CrackleKind, n: number) => Array.from({ length: n }, () => crackleSound(kind));
  const crackles: Record<CrackleKind, AudioBuffer[]> = {
    tick: many("tick", 10),
    snap: many("snap", 14),
    pop: many("pop", 7),
  };

  /** One crackle from the bank, placed in the fire. Also used by the log flare. */
  const crackle = (kind: CrackleKind, at: number, level: number, dest: AudioNode = fireIn) => {
    rig.play(pick(crackles[kind]), at, dest, {
      gain: level,
      rate: rand(0.8, 1.22),
      pan: rand(-0.3, 0.3),
    });
  };

  /** Sap boiling out of a log. */
  const sizzle = (at: number) => {
    const length = rand(0.4, 1.3);
    const src = rig.loop(rig.noise.white, at);
    const band = rig.filter("bandpass", rand(3800, 6500), 2.2);
    const g = rig.gain(0);
    rig.chain(src, band, g, fireIn);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(rand(0.012, 0.03), at + length * 0.4);
    g.gain.linearRampToValueAtTime(0, at + length);
    band.frequency.setValueAtTime(band.frequency.value, at);
    band.frequency.linearRampToValueAtTime(band.frequency.value * rand(1.1, 1.5), at + length);
    src.stop(at + length + 0.02);
  };

  const fireEvent = (at: number) => {
    const r = Math.random();
    if (r < 0.14) {
      let t = at;
      for (let i = 3 + irand(6); i > 0; i--) {
        crackle(Math.random() < 0.55 ? "tick" : "snap", t, rand(0.05, 0.22));
        t += rand(0.012, 0.075);
      }
    } else if (r < 0.24) {
      crackle("pop", at, rand(0.14, 0.35));
    } else if (r < 0.58) {
      crackle("snap", at, 0.04 + 0.28 * Math.random() ** 2.4);
    } else {
      crackle("tick", at, rand(0.03, 0.14));
    }
    if (Math.random() < 0.022) sizzle(at + 0.05);
  };

  // A distant church bell (D4), rendered once.
  let churchBell: AudioBuffer | null = null;
  const renderChurchBell = () =>
    rig.render(8, (d, sr) => {
      const f = 293.66;
      const partials: [number, number, number][] = [
        [0.5, 4.2, 0.34],
        [0.502, 3.8, 0.18],
        [1, 2.4, 0.5],
        [1.183, 2.1, 0.42],
        [1.506, 1.5, 0.22],
        [2, 1.9, 0.66],
        [2.006, 1.7, 0.3],
        [2.51, 1.05, 0.2],
        [2.66, 0.85, 0.15],
        [3.01, 0.7, 0.15],
        [4.1, 0.42, 0.09],
        [5.4, 0.28, 0.05],
      ];
      for (const [ratio, tau, amp] of partials) mode(d, sr, 0, f * ratio, tau, amp, 0.008);
      burst(d, sr, 0, { amp: 0.5, tau: 0.012, hp: 600, lp: 3000, attack: 0.003 });
      normalise(d, 0.8);
      fadeEdges(d, sr, 0.002, 1.5);
    });

  const toll = (at: number) => {
    churchBell ??= renderChurchBell();
    const strikes = pick([1, 2, 3, 3, 4]);
    for (let i = 0; i < strikes; i++) {
      rig.play(churchBell, at + i * 2.35 + rand(-0.04, 0.04), bellIn, { gain: rand(0.09, 0.11) });
    }
    return strikes * 2.35;
  };

  let running = false;
  let nextCrackle = 0;
  let nextBell = 0;
  const beds: AudioScheduledSourceNode[] = [];

  const bed = (buffer: AudioBuffer, rate = 1) => {
    const src = rig.loop(buffer, ctx.currentTime, rate);
    beds.push(src);
    return src;
  };

  /** noise -> filters -> gain (at `level`) -> dest; returns the gain to modulate. */
  const layer = (noise: AudioBuffer, filters: BiquadFilterNode[], level: number, dest: AudioNode) => {
    const g = rig.gain(level);
    rig.chain(bed(noise), ...filters, g, dest);
    return g;
  };

  const startFire = () => {
    const roar = layer(
      rig.noise.brown,
      [rig.filter("highpass", 75), rig.filter("lowpass", 430)],
      0.085,
      fireIn,
    );
    rig.modulate(bed(rig.control(11.3, 5)), roar.gain, 0.09);

    const flutter = layer(rig.noise.pink, [rig.filter("bandpass", 330, 0.9)], 0.012, fireIn);
    rig.modulate(bed(rig.control(7.7, 11, 2.2)), flutter.gain, 0.085);

    const hiss = layer(
      rig.noise.white,
      [rig.filter("highpass", 3800), rig.filter("lowpass", 8500)],
      0.0015,
      fireIn,
    );
    rig.modulate(bed(rig.control(13.1, 3, 3)), hiss.gain, 0.007);

    // Two loops of fine ticking with unrelated lengths, so it never repeats audibly.
    for (const seconds of [8.3, 11.9]) {
      const ticks = rig.render(seconds, (d, sr) => {
        for (let t = 0.05; t < seconds - 0.05; t += -Math.log(1 - Math.random()) * 0.11) {
          burst(d, sr, t, {
            amp: 0.9 * Math.random() ** 3 + 0.04,
            tau: rand(0.0003, 0.0012),
            hp: rand(1500, 4000),
            lp: 9000,
          });
        }
      });
      const g = rig.gain(0.11);
      rig.chain(bed(ticks), g, fireIn);
    }
  };

  const startWind = () => {
    const gust = bed(rig.control(47, 0.32, 2));
    const bodyBand = rig.filter("bandpass", 300, 1.2);
    const body = layer(rig.noise.pink, [bodyBand], 0.05, windIn);
    rig.modulate(gust, body.gain, 0.46);
    rig.modulate(gust, bodyBand.frequency, 360);

    // Two narrow resonances: the whistle round the window frame.
    for (const [freq, q, depth, seconds, sway] of [
      [620, 22, 1.15, 31, 200],
      [930, 34, 0.7, 23, 150],
    ]) {
      const band = rig.filter("bandpass", freq, q);
      // The whistle only really sings when a gust is pushing at the frame.
      const push = rig.gain(0.2);
      push.connect(windIn);
      rig.modulate(gust, push.gain, 1.4);
      const whistle = layer(rig.noise.white, [band], 0.004, push);
      rig.modulate(bed(rig.control(seconds, 0.3, 4)), whistle.gain, depth);
      rig.modulate(bed(rig.control(seconds * 0.61, 0.7)), band.frequency, sway);
    }

    const howl = layer(
      rig.noise.brown,
      [rig.filter("highpass", 60), rig.filter("lowpass", 260)],
      0.05,
      windIn,
    );
    rig.modulate(bed(rig.control(29, 0.25, 2)), howl.gain, 0.16);
  };

  const startRoomTone = () => {
    layer(
      rig.noise.brown,
      [rig.filter("highpass", 40), rig.filter("lowpass", 170)],
      0.022,
      rig.ambience,
    );
  };

  return {
    crackle,
    toll,

    /** Heavy rendering that can be done a little later, one job at a time. */
    warmups: (): (() => void)[] => [() => void (churchBell ??= renderChurchBell())],

    /** Begin the beds and fade the whole ambience in. */
    start(): void {
      if (running) return;
      running = true;
      const t = ctx.currentTime;
      rig.ambience.gain.setValueAtTime(0, t);
      rig.ambience.gain.linearRampToValueAtTime(1, t + 2.5);
      startFire();
      startWind();
      startRoomTone();
      nextCrackle = t + 0.1;
      nextBell = t + rand(13, 22);
    },

    /** Schedule everything that falls before `horizon`. */
    tick(horizon: number): void {
      if (!running) return;
      const now = ctx.currentTime;
      // Behind schedule (throttled tab, sleeping laptop): skip, never burst.
      if (nextCrackle < now) nextCrackle = now + rand(0.02, 0.2);
      while (nextCrackle < horizon) {
        fireEvent(nextCrackle);
        nextCrackle += 0.035 - Math.log(1 - Math.random()) * 0.27;
      }
      if (nextBell < now - 0.5) nextBell = now + rand(8, 30);
      if (nextBell < horizon) {
        const length = toll(Math.max(now, nextBell));
        nextBell += length + rand(45, 100);
      }
    },

    setProximity(fire: number, window: number): void {
      const t = ctx.currentTime;
      const f = clamp01(fire);
      const w = clamp01(window);
      const set = (p: AudioParam, v: number) => {
        p.cancelScheduledValues(t);
        p.setTargetAtTime(v, t, 0.2);
      };
      set(fireLevel.gain, 0.34 + 0.92 * f ** 1.4);
      set(fireTone.frequency, 2400 * (12000 / 2400) ** f);
      set(windLevel.gain, 0.2 + 0.95 * w ** 1.4);
      set(windTone.frequency, 650 * (6500 / 650) ** w);
      set(bellLevel.gain, 0.75 + 0.45 * w);
    },

    /** The fire leaps when a log lands on it. */
    flare(at: number): void {
      fireFlare.gain.cancelScheduledValues(at);
      fireFlare.gain.setTargetAtTime(1.9, at, 0.15);
      fireFlare.gain.setTargetAtTime(1, at + 2.4, 1.3);
    },

    stop(at: number): void {
      running = false;
      for (const src of beds.splice(0)) src.stop(at);
    },
  };
}
