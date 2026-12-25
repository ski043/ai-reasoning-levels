// Every one-shot sound in the room, from the brass switch to the long pull-out
// of the snow globe. Percussive and ringing things are rendered sample by sample
// (modal synthesis); moving textures are built from filtered noise and oscillators.

import type { Ambience } from "./ambience.ts";
import { biquad, burst, fadeEdges, glide, irand, lerp, mode, mtof, normalise, pick, rand } from "./dsp.ts";
import type { Rig } from "./rig.ts";

const MAJOR_PENTATONIC_D = [74, 76, 78, 81, 83, 86, 88, 90, 93, 95, 98];

export type Effects = ReturnType<typeof createEffects>;

export function createEffects(rig: Rig, ambience: Ambience) {
  const { ctx, gain, filter, chain, voice, play, oneShot, oscillator } = rig;
  const now = () => ctx.currentTime + 0.005;

  const memo = new Map<string, AudioBuffer>();
  const cached = (key: string, make: () => AudioBuffer): AudioBuffer => {
    let buffer = memo.get(key);
    if (!buffer) memo.set(key, (buffer = make()));
    return buffer;
  };
  const bank = (key: string, size: number, make: () => AudioBuffer): AudioBuffer =>
    cached(`${key}:${irand(size)}`, make);

  // ---- little instruments ------------------------------------------------

  /** A tiny glass bell. */
  const ping = (midi: number) =>
    cached(`ping:${midi}`, () =>
      oneShot(1.5, (d, sr) => {
        const f = mtof(midi);
        mode(d, sr, 0, f, 0.3, 1, 0.002);
        mode(d, sr, 0, f * 1.005, 0.26, 0.3, 0.002);
        mode(d, sr, 0, f * 2.76, 0.09, 0.25, 0.001);
        mode(d, sr, 0, f * 5.4, 0.03, 0.1, 0.001);
        normalise(d, 0.8);
      }),
    );

  /** A warm handbell for the arrival chord. */
  const handbell = (midi: number) =>
    cached(`bell:${midi}`, () =>
      oneShot(5.5, (d, sr) => {
        const f = mtof(midi);
        const long = 1.3 * Math.min(1.3, (440 / f) ** 0.4);
        mode(d, sr, 0, f, long, 1, 0.004);
        mode(d, sr, 0, f * 1.0028, long * 0.8, 0.38, 0.004);
        mode(d, sr, 0, f * 2, long * 0.5, 0.24, 0.003);
        mode(d, sr, 0, f * 3.01, long * 0.25, 0.11, 0.002);
        mode(d, sr, 0, f * 4.17, long * 0.13, 0.08, 0.001);
        mode(d, sr, 0, f * 6.8, 0.07, 0.035, 0.001);
        burst(d, sr, 0, { amp: 0.16, tau: 0.0015, hp: 2000, lp: 6000 });
        normalise(d, 0.8);
        fadeEdges(d, sr, 0, 2.2); // still ringing here: let it go gently
      }),
    );

  const creakSound = () => {
    const length = rand(0.35, 0.85);
    return oneShot(length + 0.12, (d, sr) => {
      // Stick and slip: an irregular train of tiny releases whose rate bends,
      // ringing three resonances of an old wooden joint.
      const excite = new Float32Array(d.length);
      const from = rand(26, 70);
      const to = rand(70, 190);
      for (let t = 0.004; t < length; ) {
        const x = t / length;
        excite[Math.floor(t * sr)] = rand(0.45, 1) * Math.sin(Math.PI * x) ** 0.6;
        t += (1 / lerp(from, to, Math.sin(Math.PI * x * 0.8))) * rand(0.86, 1.14);
      }
      for (const [freq, q, amp] of [
        [rand(300, 560), 16, 1],
        [rand(780, 1300), 20, 0.7],
        [rand(1600, 2500), 18, 0.3],
      ]) {
        const band = excite.slice();
        biquad(band, sr, "bandpass", freq, q);
        for (let i = 0; i < d.length; i++) d[i] += band[i] * amp;
      }
      normalise(d, 0.85);
    });
  };
  const creak = () => bank("creak", 7, creakSound);

  /** Something on a shelf knocking against its neighbour. */
  const rattleSound = () =>
    oneShot(0.5, (d, sr) => {
      const kind = irand(4);
      const f =
        kind === 0 ? rand(1500, 2300) : kind === 1 ? rand(180, 310) : kind === 2 ? rand(2100, 3100) : rand(800, 1350);
      let at = 0.001;
      // It lands, then chatters once or twice.
      for (let amp = 1, n = 1 + irand(3); n > 0; n--, amp *= rand(0.35, 0.6)) {
        if (kind === 0) {
          // china
          burst(d, sr, at, { amp: amp * 0.5, tau: 0.0012, hp: 2000, lp: 8000 });
          mode(d, sr, at, f, 0.03, amp);
          mode(d, sr, at, f * 1.68, 0.02, amp * 0.55);
          mode(d, sr, at, f * 2.67, 0.011, amp * 0.35);
        } else if (kind === 1) {
          // wood
          burst(d, sr, at, { amp: amp * 1.2, tau: 0.004, hp: 150, lp: 2600 });
          mode(d, sr, at, f, 0.03, amp);
          mode(d, sr, at, f * 2.7, 0.015, amp * 0.5);
        } else if (kind === 2) {
          // glass
          mode(d, sr, at, f, 0.085, amp * 0.7);
          mode(d, sr, at, f * 1.007, 0.07, amp * 0.35);
          mode(d, sr, at, f * 2.32, 0.035, amp * 0.25);
          burst(d, sr, at, { amp: amp * 0.25, tau: 0.0008, hp: 3000, lp: 9000 });
        } else {
          // tin and brass
          burst(d, sr, at, { amp: amp * 0.4, tau: 0.002, hp: 700, lp: 5000 });
          mode(d, sr, at, f, 0.065, amp * 0.6);
          mode(d, sr, at, f * 1.51, 0.048, amp * 0.5);
          mode(d, sr, at, f * 2.67, 0.03, amp * 0.3);
        }
        at += rand(0.025, 0.075);
      }
      normalise(d, 0.8);
      fadeEdges(d, sr, 0, 0.1);
    });
  const rattle = () => bank("rattle", 14, rattleSound);

  /** One shake of a strap of sleigh bells: many small pellets in small bells. */
  const jingleSound = () =>
    oneShot(0.55, (d, sr) => {
      const bells = [2390, 2710, 3180, 3620, 4090, 4870];
      for (let i = 0; i < 34; i++) {
        const main = i < 22;
        const at = main ? rand(0, 0.055) : rand(0.085, 0.18);
        const f = pick(bells) * rand(0.985, 1.015);
        const a = rand(0.2, 1) * (main ? 1 : 0.5);
        mode(d, sr, at, f, rand(0.018, 0.075), a);
        mode(d, sr, at, f * 1.53, rand(0.012, 0.04), a * 0.45);
        if (i % 4 === 0) burst(d, sr, at, { amp: a * 0.5, tau: 0.0014, hp: 4500, lp: 10000 });
      }
      normalise(d, 0.8);
    });
  const jingle = () => bank("jingle", 5, jingleSound);

  const bubble = () =>
    bank("bubble", 8, () =>
      oneShot(0.12, (d, sr) => {
        const f = rand(300, 700);
        glide(d, sr, 0, { dur: 0.1, f0: f, f1: f * rand(1.7, 2.5), amp: 0.8, attack: 0.007, tau: 0.022 });
      }),
    );

  // ---- helpers for moving textures ----------------------------------------

  /** Noise source that starts and stops by itself. */
  const hiss = (color: "white" | "pink" | "brown", at: number, until: number) => {
    const src = rig.loop(rig.noise[color], at);
    src.stop(until);
    return src;
  };

  const tone = (type: OscillatorType, freq: number, at: number, until: number) => {
    const o = oscillator(type, freq);
    o.start(at);
    o.stop(until);
    return o;
  };

  /** A gain node following straight lines between [time, value] points. */
  const envelope = (points: readonly (readonly [number, number])[]) => {
    const g = gain(0);
    g.gain.setValueAtTime(points[0][1], points[0][0]);
    for (let i = 1; i < points.length; i++) g.gain.linearRampToValueAtTime(points[i][1], points[i][0]);
    return g;
  };

  // ---- rendered one-offs ----------------------------------------------------

  const buttonSound = () =>
    cached("button", () =>
      oneShot(0.9, (d, sr) => {
        // palm meets the cap
        burst(d, sr, 0.001, { amp: 1, tau: 0.004, hp: 500, lp: 3800 });
        // the plunger bottoms out in its walnut box
        const hit = 0.03;
        burst(d, sr, hit, { amp: 1.3, tau: 0.01, hp: 80, lp: 1100 });
        glide(d, sr, 0.004, { dur: 0.5, f0: 135, f1: 46, amp: 1, attack: 0.008, tau: 0.1, harmonics: [1, 0.3, 0.1] });
        mode(d, sr, hit, 158, 0.085, 0.65, 0.002);
        mode(d, sr, hit, 268, 0.06, 0.45, 0.001);
        mode(d, sr, hit, 590, 0.03, 0.28);
        mode(d, sr, hit, 1190, 0.018, 0.2);
        // the spring under it
        mode(d, sr, hit, 912, 0.12, 0.06, 0.004);
        mode(d, sr, hit, 1371, 0.09, 0.04, 0.004);
        // and it comes back up
        burst(d, sr, 0.22, { amp: 0.4, tau: 0.0022, hp: 700, lp: 5000 });
        mode(d, sr, 0.22, 720, 0.022, 0.22);
        mode(d, sr, 0.22, 1630, 0.012, 0.14);
        normalise(d, 0.95);
      }),
    );

  const thudSound = () =>
    cached("thud", () =>
      oneShot(1, (d, sr) => {
        burst(d, sr, 0.001, { amp: 1.6, tau: 0.03, hp: 40, lp: 420, attack: 0.004 });
        glide(d, sr, 0, { dur: 0.7, f0: 96, f1: 38, amp: 0.8, attack: 0.012, tau: 0.16, harmonics: [1, 0.4, 0.15] });
        mode(d, sr, 0.004, 121, 0.1, 0.5, 0.004);
        mode(d, sr, 0.004, 197, 0.07, 0.35, 0.003);
        mode(d, sr, 0.004, 433, 0.03, 0.15);
        normalise(d, 0.9);
      }),
    );

  const purrSound = () =>
    cached("purr", () =>
      oneShot(3.4, (d, sr) => {
        // breaths: [start, length, pulses per second, strength]
        for (const [start, length, rate, strength] of [
          [0.2, 1.05, 24.5, 1],
          [1.34, 0.72, 28, 0.62],
          [2.14, 1.2, 23.5, 0.88],
        ]) {
          for (let t = 0; t < length; t += (1 / rate) * rand(0.95, 1.05)) {
            const a = strength * Math.sin((Math.PI * (t + 0.02)) / (length + 0.04)) ** 0.7 * rand(0.8, 1);
            const at = start + t;
            burst(d, sr, at, { amp: a * 1.8, tau: 0.0075, hp: 160, lp: 1200, attack: 0.004 });
            mode(d, sr, at, 92, 0.013, a * 0.24, 0.003);
            mode(d, sr, at, 196, 0.01, a * 0.4, 0.002);
            mode(d, sr, at, 390, 0.007, a * 0.3, 0.001);
          }
        }
        normalise(d, 0.6);
        // "prrrp?"
        glide(d, sr, 0.04, { dur: 0.24, f0: 430, f1: 830, amp: 0.3, attack: 0.04, tau: 0.3, harmonics: [1, 0.45, 0.2, 0.08], trill: 29 });
        normalise(d, 0.9);
      }),
    );

  const logSound = () =>
    cached("log", () =>
      oneShot(0.9, (d, sr) => {
        burst(d, sr, 0.001, { amp: 1.4, tau: 0.022, hp: 60, lp: 750, attack: 0.002 });
        mode(d, sr, 0.001, 92, 0.11, 0.9, 0.003);
        mode(d, sr, 0.001, 178, 0.07, 0.6, 0.002);
        mode(d, sr, 0.001, 335, 0.04, 0.35);
        mode(d, sr, 0.001, 612, 0.02, 0.22);
        // it rolls and settles
        burst(d, sr, 0.12, { amp: 0.7, tau: 0.01, hp: 100, lp: 1300 });
        mode(d, sr, 0.12, 141, 0.05, 0.45, 0.002);
        mode(d, sr, 0.12, 418, 0.025, 0.22);
        for (let i = 0; i < 40; i++) {
          burst(d, sr, rand(0.02, 0.6), { amp: rand(0.05, 0.35), tau: rand(0.0005, 0.002), hp: 1200, lp: 7000 });
        }
        normalise(d, 0.9);
      }),
    );

  const stampSound = () =>
    cached("stamp", () =>
      oneShot(0.6, (d, sr) => {
        glide(d, sr, 0, { dur: 0.3, f0: 165, f1: 54, amp: 0.9, attack: 0.004, tau: 0.05 });
        burst(d, sr, 0.001, { amp: 1.3, tau: 0.018, hp: 80, lp: 780, attack: 0.002 });
        mode(d, sr, 0.002, 116, 0.07, 0.7, 0.002);
        mode(d, sr, 0.002, 233, 0.04, 0.42, 0.001);
        mode(d, sr, 0.002, 417, 0.022, 0.26);
        burst(d, sr, 0.002, { amp: 0.4, tau: 0.005, hp: 2400, lp: 7000 });
        // the rubber peels off the paper
        burst(d, sr, 0.2, { amp: 0.16, tau: 0.018, hp: 900, lp: 4500, attack: 0.035 });
        normalise(d, 0.92);
      }),
    );

  const serviceBell = () =>
    cached("service", () =>
      oneShot(3, (d, sr) => {
        const f = 2217.5;
        mode(d, sr, 0, f, 0.7, 1, 0.001);
        mode(d, sr, 0, f * 1.0017, 0.62, 0.45, 0.001);
        mode(d, sr, 0, f * 2.74, 0.28, 0.32);
        mode(d, sr, 0, f * 4.1, 0.08, 0.1);
        burst(d, sr, 0, { amp: 0.4, tau: 0.0015, hp: 3500, lp: 9000 });
        normalise(d, 0.8);
        fadeEdges(d, sr, 0, 1.2);
      }),
    );

  // ---- the sounds -----------------------------------------------------------

  const switchClick = (on: boolean): void => {
    const p = on ? 1 : 0.83;
    const click = cached(`switch:${on}`, () =>
      oneShot(0.3, (d, sr) => {
        // the lever leaves its rest
        burst(d, sr, 0.001, { amp: 0.3, tau: 0.0009, hp: 2400, lp: 9000 });
        mode(d, sr, 0.001, 2900 * p, 0.004, 0.12);
        // the contact snaps over
        const snap = 0.026;
        burst(d, sr, snap, { amp: 1.5, tau: 0.0017, hp: 900, lp: 8000 });
        mode(d, sr, snap, 1840 * p, 0.012, 0.36);
        mode(d, sr, snap, 2710 * p, 0.026, 0.25);
        mode(d, sr, snap, 4230 * p, 0.017, 0.14);
        mode(d, sr, snap, 6650 * p, 0.006, 0.1);
        // the brass plate and the wall behind it
        mode(d, sr, snap, 205 * p, 0.022, 0.6, 0.001);
        mode(d, sr, snap, 490 * p, 0.014, 0.35);
        // the spring settles
        burst(d, sr, snap + 0.02, { amp: 0.25, tau: 0.001, hp: 1500, lp: 6000 });
        mode(d, sr, snap + 0.02, 3420 * p, 0.032, 0.05);
        normalise(d, 0.9);
      }),
    );
    play(click, now(), voice(on ? 0.74 : 0.66, { room: 0.3 }));
  };

  const buttonPress = (): void => {
    const t = now();
    rig.duck(0.5, t, t + 1.3);
    play(buttonSound(), t, voice(1.25, { room: 0.22 }));

    // A tense little climb of sparks: something is about to happen.
    const sparks = voice(0.15, { room: 0.2, hall: 0.4 });
    const climb = [86, 88, 90, 92, 94, 96, 98];
    const times = [0.32, 0.45, 0.566, 0.67, 0.762, 0.844, 0.916];
    climb.forEach((midi, i) => {
      play(ping(midi), t + times[i], sparks, { gain: 0.35 + i * 0.09, pan: i % 2 ? 0.35 : -0.35 });
    });
    play(ping(102), t + 1.02, sparks, { gain: 0.95 });

    const from = t + 0.26;
    const to = t + 1.12;
    const whine = tone("sine", 520, from, to + 0.1);
    whine.frequency.setValueAtTime(520, from);
    whine.frequency.exponentialRampToValueAtTime(1580, to);
    const tremble = gain(0.6);
    rig.modulate(tone("sine", 14, from, to + 0.1), tremble.gain, 0.4);
    const whineEnv = envelope([[from, 0], [to - 0.1, 0.045], [to + 0.08, 0]]);
    chain(whine, tremble, whineEnv, sparks);

    const air = filter("bandpass", 700, 4);
    air.frequency.setValueAtTime(700, from);
    air.frequency.exponentialRampToValueAtTime(5200, to);
    const airEnv = envelope([[from, 0], [to - 0.05, 0.34], [to + 0.09, 0]]);
    chain(hiss("white", from, to + 0.1), air, airEnv, sparks);
  };

  const shake = (seconds: number): void => {
    const t = now();
    const D = Math.min(30, Math.max(0.9, seconds));
    const end = t + D;
    rig.duck(0.4, t, end - 0.2);
    /** How hard the room is moving at time `at`, 0..1. */
    const force = (at: number) => Math.max(0, Math.min(1, (at - t) / 0.3, (end + 0.1 - at) / 0.8));

    const room = voice(1, { room: 0.22 });

    // the deep rumble, shuddering
    const quake = envelope([[t, 0], [t + 0.3, 1], [end - 0.7, 0.9], [end + 0.1, 0]]);
    quake.connect(room);
    const shudder = gain(0.7);
    shudder.connect(quake);
    rig.modulate(tone("sine", 7.2, t, end + 0.2), shudder.gain, 0.3);
    const jolts = rig.loop(rig.control(3, 9), t);
    jolts.stop(end + 0.2);
    rig.modulate(jolts, shudder.gain, 0.25);
    chain(hiss("brown", t, end + 0.2), filter("lowpass", 150, 0.9), gain(0.27), shudder);
    chain(hiss("pink", t, end + 0.2), filter("bandpass", 160, 1.0), gain(0.48), shudder);
    const wobble = tone("sine", 5.3, t, end + 0.2);
    for (const [type, freq, level] of [
      ["sine", 52, 0.07],
      ["triangle", 103, 0.06],
    ] as const) {
      const o = tone(type, freq, t, end + 0.2);
      rig.modulate(wobble, o.frequency, freq * 0.11);
      chain(o, gain(level), shudder);
    }

    // lifted with a lurch, set down with a thud
    play(thudSound(), t, room, { gain: 0.45 });
    play(thudSound(), end - 0.12, room, { gain: 0.36, rate: 1.12 });

    // timber complaining
    for (let at = t + 0.1; at < end - 0.45; at += rand(0.26, 0.58)) {
      play(creak(), at, room, { gain: rand(0.28, 0.55) * force(at + 0.2), rate: rand(0.78, 1.2), pan: rand(-0.75, 0.75) });
    }
    // everything on the shelves
    for (let at = t + 0.08; at < end - 0.12; at += 0.02 - Math.log(1 - Math.random()) * 0.085) {
      play(rattle(), at, room, { gain: rand(0.06, 0.25) * force(at), rate: rand(0.85, 1.18), pan: rand(-0.85, 0.85) });
    }

    // water sloshing round inside the glass, one side and then the other
    const water = voice(1, { room: 0.3 });
    let side = 1;
    for (let at = t + 0.15; at < end - 0.45; side = -side) {
      const swing = rand(0.55, 0.72);
      const strength = force(at + swing / 2);
      const band = filter("bandpass", 380, 2.8);
      band.frequency.setValueAtTime(320, at);
      band.frequency.exponentialRampToValueAtTime(rand(950, 1350), at + swing * 0.55);
      band.frequency.exponentialRampToValueAtTime(430, at + swing);
      const wave = envelope([[at, 0], [at + swing * 0.55, 0.5 * strength], [at + swing, 0]]);
      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(-0.5 * side, at);
      pan.pan.linearRampToValueAtTime(0.5 * side, at + swing);
      chain(hiss("white", at, at + swing + 0.02), band, wave, pan, water);
      for (let i = 3 + irand(5); i > 0; i--) {
        play(bubble(), at + swing * rand(0.4, 0.95), water, { gain: rand(0.05, 0.17) * strength, pan: 0.4 * side });
      }
      at += swing;
    }

    // sleigh bells, shaken along
    const sleigh = voice(1, { room: 0.25, hall: 0.2 });
    for (let at = t + 0.18; at < end - 0.15; at += rand(0.25, 0.37)) {
      play(jingle(), at, sleigh, { gain: rand(0.13, 0.22) * force(at), pan: rand(-0.45, 0.45) });
    }
  };

  const whoosh = (seconds: number): void => {
    const t = now();
    const D = Math.min(30, Math.max(1.5, seconds));
    const end = t + D;
    rig.duck(0.25, t, end - 0.2);
    const at = (x: number) => t + D * x;

    const out = voice(1.45, { hall: 0.5 });
    // Air and shimmer stop as we arrive; the hall reverb carries the tail.
    const gate = envelope([[t, 1], [end - 0.15, 1], [end + 0.2, 0]]);
    gate.connect(out);

    // rushing air, climbing
    const rush = filter("bandpass", 220, 1.2);
    rush.frequency.setValueAtTime(220, t);
    rush.frequency.exponentialRampToValueAtTime(3600, at(0.97));
    const rushPan = ctx.createStereoPanner();
    for (let i = 0; i <= 8; i++) rushPan.pan.linearRampToValueAtTime(Math.sin(i * 1.9) * 0.6 * (1 - i / 9), at(i / 8));
    const rushEnv = envelope([[t, 0], [at(0.3), 0.16], [at(0.65), 0.24], [at(0.92), 0.46], [end + 0.15, 0]]);
    chain(hiss("pink", t, end + 0.3), rush, rushPan, rushEnv, gate);

    const sheen = filter("highpass", 2600, 0.8);
    sheen.frequency.setValueAtTime(2600, t);
    sheen.frequency.exponentialRampToValueAtTime(6500, end);
    const sheenEnv = envelope([[t, 0], [at(0.5), 0.008], [at(0.93), 0.05], [end + 0.1, 0]]);
    chain(hiss("white", t, end + 0.3), sheen, sheenEnv, gate);

    // the feeling of being lifted: slow glides up two octaves
    const riseEnv = envelope([[t, 0], [at(0.3), 0.007], [at(0.9), 0.02], [end + 0.1, 0]]);
    riseEnv.connect(gate);
    for (const midi of [50, 57]) {
      const o = tone("sine", mtof(midi), t, end + 0.3);
      o.frequency.setValueAtTime(mtof(midi), t);
      o.frequency.exponentialRampToValueAtTime(mtof(midi + 24), end);
      o.connect(riseEnv);
    }

    // a choir opening from "ooh" to "aah": Asus4 resolving to A, ready for D
    const throat = gain(1);
    const choir = envelope([[t, 0], [at(0.2), 0.2], [at(0.55), 0.46], [at(0.92), 0.95], [end + 0.45, 0]]);
    choir.connect(out);
    for (const [from, to, q, level] of [
      [420, 760, 5, 1.1],
      [820, 1180, 7, 0.8],
      [2500, 2850, 9, 0.35],
    ]) {
      const formant = filter("bandpass", from, q);
      formant.frequency.setValueAtTime(from, t);
      formant.frequency.linearRampToValueAtTime(to, at(0.85));
      chain(throat, formant, gain(level), choir);
    }
    chain(throat, filter("lowpass", 420, 0.7), gain(0.22), choir);
    const vibrato = tone("sine", 5.1, t, end + 0.6);
    const sing = (midi: number, enter: number, level: number, resolveTo?: number) => {
      const start = at(enter);
      const singer = envelope([[start, 0], [start + Math.min(1.2, D * 0.25), level], [end + 0.5, level]]);
      singer.connect(throat);
      for (const detune of [-8, 7]) {
        const o = tone("sawtooth", mtof(midi), start, end + 0.6);
        o.detune.value = detune + rand(-2, 2);
        rig.modulate(vibrato, o.detune, rand(7, 11));
        if (resolveTo !== undefined) {
          o.frequency.setValueAtTime(mtof(midi), at(0.64));
          o.frequency.exponentialRampToValueAtTime(mtof(resolveTo), at(0.7));
        }
        o.connect(singer);
      }
    };
    sing(45, 0, 0.11);
    sing(52, 0, 0.08);
    sing(57, 0.04, 0.085);
    sing(62, 0.1, 0.075, 61);
    sing(64, 0.16, 0.07);
    sing(69, 0.42, 0.06);
    sing(74, 0.55, 0.045, 73);
    sing(76, 0.68, 0.04);

    // shimmer: sparks that rise and crowd together
    const sparks = gain(0.13);
    sparks.connect(gate);
    for (let s = t + 0.15; s < end - 0.1; ) {
      const x = (s - t) / D;
      const midi = MAJOR_PENTATONIC_D[Math.min(10, Math.floor(x * 7 + Math.random() * 4.5))];
      play(ping(midi), s, sparks, { gain: (0.25 + 0.75 * x) * rand(0.45, 1), pan: Math.sin(x * 17) * 0.75 });
      s += lerp(0.26, 0.055, x) * rand(0.7, 1.3);
    }
    for (let s = t + D * 0.45; s < end - 0.35; s += rand(0.3, 0.55)) {
      play(jingle(), s, sparks, { gain: 0.3 * ((s - t) / D), pan: rand(-0.6, 0.6) });
    }
  };

  const arrive = (): void => {
    const t = now();
    const bells = voice(0.26, { room: 0.15, hall: 0.55 });
    // D major, rolled from the bottom up
    for (const [midi, delay, level, pan] of [
      [50, 0, 0.5, 0],
      [62, 0.02, 0.85, -0.25],
      [69, 0.085, 0.65, 0.2],
      [74, 0.15, 0.8, -0.1],
      [78, 0.22, 0.6, 0.3],
      [81, 0.3, 0.5, -0.3],
      [86, 0.39, 0.4, 0.1],
    ]) {
      play(handbell(midi), t + delay, bells, { gain: level, pan });
    }
    // a warm floor under the bells
    const warm = voice(1, { hall: 0.4 });
    const bloom = envelope([[t, 0], [t + 0.35, 1], [t + 1.2, 0.75], [t + 3.8, 0]]);
    chain(bloom, filter("lowpass", 1100), warm);
    for (const [midi, level] of [
      [38, 0.07],
      [50, 0.055],
      [57, 0.034],
      [66, 0.022],
    ]) {
      // One voice down low (two would beat into holes), a detuned pair above.
      for (const cents of midi < 55 ? [0] : [-4, 4]) {
        const o = tone("triangle", mtof(midi), t, t + 4);
        o.detune.value = cents;
        chain(o, gain(level * (midi < 55 ? 1 : 0.6)), bloom);
      }
    }
    const after = voice(0.07, { hall: 0.7 });
    [90, 93, 98].forEach((midi, i) => play(ping(midi), t + 0.85 + i * 0.13, after, { pan: i * 0.4 - 0.4 }));
  };

  const purr = (): void => {
    play(purrSound(), now(), voice(0.5, { room: 0.18, pan: -0.15 }));
  };

  const fireFlare = (): void => {
    const t = now();
    play(logSound(), t, voice(0.8, { room: 0.3, pan: -0.2 }));
    ambience.flare(t + 0.15);

    const flurry = voice(1.35, { room: 0.25, pan: -0.15 });
    for (let at = t + 0.12; at < t + 3; ) {
      const x = (at - t) / 3;
      const r = Math.random();
      ambience.crackle(
        r < 0.14 ? "pop" : r < 0.62 ? "snap" : "tick",
        at,
        rand(0.06, 0.34) * (1 - 0.7 * x),
        flurry,
      );
      at += 0.012 - Math.log(1 - Math.random()) * (0.028 + 0.2 * x * x);
    }

    // the flames catch
    const flame = filter("lowpass", 130, 1);
    flame.frequency.setValueAtTime(130, t);
    flame.frequency.exponentialRampToValueAtTime(750, t + 0.55);
    flame.frequency.exponentialRampToValueAtTime(220, t + 2.6);
    const whump = envelope([[t + 0.08, 0], [t + 0.5, 0.24], [t + 2.7, 0]]);
    chain(hiss("brown", t, t + 2.8), flame, whump, flurry);
  };

  const pageTurn = (): void => {
    const page = () =>
      oneShot(1, (d, sr) => {
        // the leather cover lifts
        burst(d, sr, 0.001, { amp: 0.35, tau: 0.012, hp: 100, lp: 900, attack: 0.008 });
        // paper sliding over paper: a band that sweeps up as the leaf swings
        let low = 0;
        let band = 0;
        for (let i = 0; i < d.length; i++) {
          const x = i / sr;
          const swing = x > 0.1 && x < 0.6 ? Math.sin((Math.PI * (x - 0.1)) / 0.5) ** 2 : 0;
          const lift = x < 0.2 ? Math.sin((Math.PI * x) / 0.2) * 0.16 : 0;
          const f = 2 * Math.sin((Math.PI * (800 + 2400 * swing)) / sr);
          low += f * band;
          const high = Math.random() * 2 - 1 - low - 1.1 * band;
          band += f * high;
          d[i] += band * (swing * 0.3 + lift);
        }
        for (let i = 0; i < 38; i++) {
          burst(d, sr, rand(0.08, 0.6), { amp: rand(0.05, 0.55), tau: rand(0.0007, 0.0035), hp: 1200, lp: 5200 });
        }
        // and the leaf lands
        burst(d, sr, 0.58, { amp: 0.75, tau: 0.02, hp: 90, lp: 1500, attack: 0.004 });
        mode(d, sr, 0.58, 128, 0.03, 0.25, 0.004);
        biquad(d, sr, "lowpass", 5500, 0.7);
        normalise(d, 0.85);
      });
    const t = now();
    const book = voice(0.36, { room: 0.25 });
    play(bank("page", 3, page), t, book, { rate: rand(0.95, 1.05) });
    play(creak(), t, book, { gain: 0.12, rate: 1.7 });
  };

  const stamp = (): void => {
    const t = now();
    play(stampSound(), t, voice(1.15, { room: 0.2 }));
    play(serviceBell(), t + 0.46, voice(0.27, { room: 0.3, hall: 0.22, pan: 0.15 }));
  };

  const sparkle = (): void => {
    const t = now();
    const out = voice(0.2, { room: 0.2, hall: 0.45 });
    [86, 90, 93, 98].forEach((midi, i) => {
      play(ping(midi), t + i * 0.07, out, { gain: 0.65 + i * 0.1, pan: i * 0.25 - 0.35 });
    });
  };

  const deny = (): void => {
    const t = now();
    const wood = (midi: number) =>
      cached(`wood:${midi}`, () =>
        oneShot(0.8, (d, sr) => {
          const f = mtof(midi);
          mode(d, sr, 0, f, 0.13, 1, 0.005);
          mode(d, sr, 0, f * 0.5, 0.1, 0.3, 0.008);
          mode(d, sr, 0, f * 3.93, 0.022, 0.14, 0.002);
          burst(d, sr, 0, { amp: 0.14, tau: 0.003, hp: 250, lp: 1500, attack: 0.002 });
          normalise(d, 0.85);
        }),
      );
    const out = voice(0.27, { room: 0.3 });
    play(wood(67), t, out);
    play(wood(63), t + 0.17, out, { gain: 0.85 });
  };

  /** Buffers worth rendering before they are first needed, soonest first. */
  const warmups = (): (() => void)[] => {
    const all = (key: string, size: number, make: () => AudioBuffer) =>
      Array.from({ length: size }, (_, i) => () => void cached(`${key}:${i}`, make));
    return [
      buttonSound,
      thudSound,
      ...all("creak", 7, creakSound),
      ...all("rattle", 14, rattleSound),
      ...all("jingle", 5, jingleSound),
      ...[...MAJOR_PENTATONIC_D, 92, 94, 96, 102].map((midi) => () => ping(midi)),
      ...[50, 62, 69, 74, 78, 81, 86].map((midi) => () => handbell(midi)),
      purrSound,
      logSound,
      stampSound,
      serviceBell,
    ];
  };

  return {
    warmups,
    switchClick,
    buttonPress,
    shake,
    whoosh,
    arrive,
    purr,
    fireFlare,
    pageTurn,
    stamp,
    sparkle,
    deny,
  };
}
