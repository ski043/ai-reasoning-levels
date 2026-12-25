// The built-in sound effects (see shared/sfx.ts), synthesised from scratch.
import {
  SR, TAU, clamp, glide, hit, mixInto, noise, osc, peakOf, reverb, scale, smooth, stereo, svf, voice,
  blockDc, dbToGain, fades, trimTail,
} from './generate-dsp.ts';
import type { Stereo } from './generate-dsp.ts';

/** bring a finished effect to its peak level with clean edges */
function finish(buf: Stereo, peakDb: number, fadeOut = 0.012): Stereo {
  blockDc(buf);
  const out = trimTail(buf);
  fades(out, 0.0015, fadeOut);
  scale(out, dbToGain(peakDb) / Math.max(1e-6, peakOf(out)));
  return out;
}

/**
 * Moving air: filtered noise whose colour follows the movement, decorrelated left
 * and right for width, travelling across the picture.
 */
function swipe(o: {
  length: number; peak: number; low: number; high: number; end: number; q: number;
  panFrom: number; panTo: number; body: number; air: number; seed: number;
}): Stereo {
  const out = stereo(o.length + 0.6);
  const n = Math.round(o.length * SR);
  for (const side of [0, 1] as const) {
    const shared = noise(o.seed);
    const own = noise(o.seed + 11 + side);
    const band = svf(), band2 = svf(), low = svf(), high = svf();
    const data = side === 0 ? out.l : out.r;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const x = t / o.length;
      const rise = t < o.peak;
      const amp = rise ? smooth(t / o.peak) ** 1.8 : smooth((o.length - t) / (o.length - o.peak)) ** 1.6;
      const fc = rise ? glide(o.low, o.high, (t / o.peak) ** 1.4) : glide(o.high, o.end, (t - o.peak) / (o.length - o.peak));
      const src = shared() * 0.6 + own() * 0.6;
      // a little flutter keeps it from sounding like a plain filter sweep
      const flutter = 1 + 0.12 * Math.sin(TAU * (11 + 9 * x) * t + side * 1.7);
      let v = band.bp(src, fc * (side === 0 ? 0.96 : 1.04) * flutter, o.q);
      v = v * 0.75 + band2.bp(v, fc * 1.02, o.q) * 0.55;
      v += low.lp(src, 260 + 300 * amp, 0.8) * o.body * amp;
      v += high.hp(own(), 6500) * o.air * amp * amp;
      const pan = o.panFrom + (o.panTo - o.panFrom) * smooth(x);
      data[i] = v * amp * Math.cos(((pan + 1) * Math.PI) / 4 - (side * Math.PI) / 2);
    }
  }
  return out;
}

function whoosh(): Stereo {
  const out = swipe({ length: 1.15, peak: 0.62, low: 220, high: 2600, end: 350, q: 1.1, panFrom: -0.75, panTo: 0.75, body: 0.65, air: 0.12, seed: 101 });
  reverb(out, { decay: 0.7, wet: 0.16, damping: 0.45 });
  return finish(out, -3, 0.08);
}

function swooshFast(): Stereo {
  const out = swipe({ length: 0.42, peak: 0.2, low: 900, high: 6800, end: 1800, q: 1.7, panFrom: 0.85, panTo: -0.85, body: 0.25, air: 0.25, seed: 202 });
  reverb(out, { decay: 0.35, wet: 0.1 });
  return finish(out, -3, 0.05);
}

function riser(): Stereo {
  const length = 3;
  const out = stereo(length + 1);
  const n = Math.round(length * SR);
  for (const side of [0, 1] as const) {
    const rnd = noise(303 + side);
    const band = svf(), tone = svf();
    const saws = [osc(0.1 + side * 0.3), osc(0.55 + side * 0.2), osc(0.8)];
    const sub = osc();
    let tremolo = 0;
    const data = side === 0 ? out.l : out.r;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const x = t / length;
      tremolo += (TAU * glide(3.5, 20, x)) / SR;
      const pulse = 1 - 0.45 * x * (0.5 - 0.5 * Math.cos(tremolo + side * 0.9));
      const pitch = glide(98, 784, x ** 1.3);
      const saw = saws[0].saw(pitch * (side === 0 ? 0.994 : 1.006)) + saws[1].saw(pitch * 1.498) * 0.6 + saws[2].saw(pitch * 2.003) * 0.35;
      let v = tone.lp(saw, glide(300, 7000, x), 1.6) * 0.22 * x;
      v += band.bp(rnd(), glide(250, 9500, x ** 1.2), 1.4) * 0.8 * x * x;
      v += sub.sine(glide(49, 196, x)) * 0.18 * x;
      const release = t > length - 0.035 ? smooth((length - t) / 0.035) : 1;
      data[i] = v * pulse * (0.04 + 0.96 * x ** 1.6) * release;
    }
  }
  reverb(out, { decay: 0.9, wet: 0.22, damping: 0.3 });
  return finish(out, -3, 0.15);
}

function impact(): Stereo {
  const out = stereo(2.2);
  const body = osc(), second = osc();
  voice(out, 0, 1.4, 0, 1, (t) => {
    const f = 46 + 130 * Math.exp(-t / 0.035);
    return Math.tanh(2.2 * body.sine(f) * hit(t, 0.002, 0.32)) * 0.85 + second.sine(f * 1.5) * hit(t, 0.002, 0.1) * 0.25;
  });
  for (const side of [-1, 1]) {
    const rnd = noise(404 + side), crack = svf(), crunch = svf(), thud = svf();
    voice(out, 0, 0.6, side * 0.8, 0.5, (t) => {
      const x = rnd();
      return (
        crack.lp(x, 7500) * hit(t, 0.0008, 0.016) * 0.9 +
        Math.tanh(3 * crunch.bp(x, glide(1500, 500, t / 0.2), 0.8)) * hit(t, 0.003, 0.07) * 0.5 +
        thud.lp(x, 320, 0.9) * hit(t, 0.002, 0.16) * 1.4
      );
    });
  }
  reverb(out, { decay: 1.3, wet: 0.3, damping: 0.55, lowCut: 300 });
  return finish(out, -2, 0.2);
}

function boom(): Stereo {
  const out = stereo(3.4);
  const body = osc(), over = osc();
  voice(out, 0, 3, 0, 1, (t) => {
    const f = 33 + 62 * Math.exp(-t / 0.13);
    const s = body.sine(f) * hit(t, 0.006, 0.85);
    // saturation and an octave on top make it audible on small speakers
    return Math.tanh(2.6 * s) * 0.8 + over.sine(f * 2.01) * hit(t, 0.004, 0.35) * 0.3;
  });
  for (const side of [-1, 1]) {
    const rnd = noise(505 + side), rumble = svf(), rumble2 = svf(), click = svf();
    voice(out, 0, 2.6, side * 0.9, 0.7, (t) => {
      const x = rnd();
      const wobble = 1 + 0.35 * Math.sin(TAU * (5 + side) * t);
      return rumble2.lp(rumble.lp(x, 140), 220) * hit(t, 0.02, 0.7) * 3.2 * wobble + click.lp(x, 2200) * hit(t, 0.001, 0.022) * 0.55;
    });
  }
  reverb(out, { decay: 2, wet: 0.25, damping: 0.7, lowCut: 260 });
  return finish(out, -2, 0.3);
}

function pop(): Stereo {
  const out = stereo(0.35);
  for (const side of [-1, 1]) {
    const tone = osc(), harmonic = osc();
    voice(out, side > 0 ? 0.0004 : 0, 0.2, side * 0.25, 0.5, (t) => {
      const f = glide(290, 980, smooth(t / 0.05));
      return (tone.sine(f) + 0.12 * harmonic.sine(f * 2)) * hit(t, 0.003, 0.038);
    });
  }
  const rnd = noise(606), tick = svf();
  voice(out, 0, 0.02, 0, 0.25, (t) => tick.bp(rnd(), 2600, 1.2) * hit(t, 0.0005, 0.004));
  reverb(out, { decay: 0.25, wet: 0.08 });
  return finish(out, -4, 0.02);
}

function click(): Stereo {
  const out = stereo(0.09);
  const rnd = noise(707), tick = svf();
  const high = osc(), low = osc();
  voice(out, 0.001, 0.07, 0, 1, (t) => tick.hp(rnd(), 2400) * hit(t, 0.0002, 0.0022) * 0.8 + high.sine(2350) * hit(t, 0.0004, 0.007) * 0.55 + low.sine(940) * hit(t, 0.0006, 0.011) * 0.35);
  reverb(out, { decay: 0.12, wet: 0.06, preDelay: 0.002 });
  return finish(out, -5, 0.01);
}

/** struck metal or wood: a few decaying partials */
function struck(out: Stereo, at: number, freq: number, partials: [ratio: number, level: number, decay: number][], pan: number, gain: number): void {
  for (const side of [-1, 1]) {
    const detune = 1 + side * 0.0003;
    for (const [ratio, level, decay] of partials) {
      const o = osc(ratio * 0.13);
      voice(out, at, Math.min(3, decay * 6), pan + side * 0.35, gain * level * 0.5, (t) => o.sine(freq * ratio * detune) * hit(t, 0.0025, decay));
    }
  }
}

function ding(): Stereo {
  const out = stereo(2.8);
  struck(out, 0.002, 1318.5, [[1, 1, 0.55], [2.004, 0.28, 0.33], [2.76, 0.2, 0.2], [5.4, 0.08, 0.07], [0.5, 0.12, 0.4]], 0, 1);
  const rnd = noise(808), mallet = svf();
  voice(out, 0, 0.02, 0, 0.18, (t) => mallet.bp(rnd(), 5200, 1.5) * hit(t, 0.0005, 0.003));
  reverb(out, { decay: 1.4, wet: 0.2, damping: 0.25 });
  return finish(out, -4, 0.2);
}

function notification(): Stereo {
  const out = stereo(1.8);
  const marimba: [number, number, number][] = [[1, 1, 0.24], [3.98, 0.18, 0.05], [2, 0.2, 0.12], [9.2, 0.04, 0.015]];
  struck(out, 0.002, midi2(79), marimba, -0.2, 0.9);
  struck(out, 0.115, midi2(84), [[1, 1, 0.36], [3.98, 0.16, 0.06], [2, 0.22, 0.18]], 0.2, 1);
  reverb(out, { decay: 0.9, wet: 0.18 });
  return finish(out, -4, 0.15);
}

const midi2 = (note: number) => 440 * 2 ** ((note - 69) / 12);

function keyboard(): Stereo {
  const out = stereo(3);
  const rnd = noise(909);
  const unit = () => (rnd() + 1) / 2;
  let t = 0.05;
  for (let key = 0; t < 2.55; key++) {
    const space = key === 6 || key === 13;
    const level = 0.6 + 0.4 * unit();
    const pan = rnd() * 0.35;
    const pitch = space ? 0.62 : 0.85 + 0.4 * unit();
    const stroke = (at: number, gain: number) => {
      const n = noise(1000 + key * 7 + Math.round(gain * 10));
      const snap = svf(), case_ = svf();
      const thock = osc();
      voice(out, at, 0.09, pan, gain, (u) => {
        const x = n();
        return (
          snap.bp(x, 3400 * pitch, 1.3) * hit(u, 0.0004, 0.0035) * 1.1 +
          case_.bp(x, 1100 * pitch, 3) * hit(u, 0.001, 0.012) * 0.6 +
          thock.sine((space ? 130 : 215) * pitch) * hit(u, 0.0012, space ? 0.022 : 0.012) * 0.55
        );
      });
    };
    stroke(t, level);
    stroke(t + 0.055 + 0.035 * unit(), level * 0.3); // the key coming back up
    // people type in bursts
    t += key === 9 ? 0.34 : space ? 0.2 : 0.085 + 0.095 * unit() ** 1.5;
  }
  reverb(out, { decay: 0.25, wet: 0.09, preDelay: 0.003 });
  return finish(out, -4, 0.05);
}

function camera(): Stereo {
  const out = stereo(0.75);
  const snap = (at: number, pitch: number, gain: number, seed: number) => {
    const rnd = noise(seed), bright = svf(), ring = svf(), box = svf();
    const thump = osc();
    voice(out, at, 0.12, 0, gain, (t) => {
      const x = rnd();
      return (
        bright.bp(x, 4200 * pitch, 0.8) * hit(t, 0.0004, 0.006) * 1.2 +
        ring.bp(x, 2900 * pitch, 14) * hit(t, 0.001, 0.016) * 1.6 +
        box.bp(x, 850 * pitch, 4) * hit(t, 0.001, 0.022) * 1.1 +
        thump.sine(170 * pitch) * hit(t, 0.002, 0.018) * 0.5
      );
    });
  };
  snap(0.012, 1, 1, 1111); // mirror up
  snap(0.047, 1.3, 0.45, 1112);
  const rnd = noise(1113), gears = svf();
  voice(out, 0.07, 0.11, 0.1, 0.22, (t) => gears.bp(rnd(), 1700 + 900 * t * 8, 2.5) * (0.6 + 0.4 * Math.sign(Math.sin(TAU * 115 * t))) * smooth(t / 0.015) * smooth((0.11 - t) / 0.03));
  snap(0.19, 0.78, 0.9, 1114); // mirror down
  snap(0.215, 1.15, 0.35, 1115);
  reverb(out, { decay: 0.3, wet: 0.1, preDelay: 0.004 });
  return finish(out, -3, 0.04);
}

function glitch(): Stereo {
  const out = stereo(1.05);
  const rnd = noise(1212);
  const unit = () => (rnd() + 1) / 2;
  let t = 0.005;
  let previous: { kind: number; freq: number; hold: number; bits: number; seed: number } | null = null;
  for (let k = 0; t < 0.86; k++) {
    const length = 0.022 + 0.07 * unit() ** 2;
    const stutter = previous !== null && unit() < 0.3;
    const piece: { kind: number; freq: number; hold: number; bits: number; seed: number } = stutter
      ? previous!
      : { kind: Math.floor(unit() * 3), freq: 70 * 2 ** (unit() * 5), hold: 4 + Math.floor(unit() * 30), bits: 3 + Math.floor(unit() * 4), seed: 1300 + k };
    previous = piece;
    const gap = unit() < 0.18;
    if (!gap) {
      const n = noise(piece.seed);
      const a = osc(), b = osc();
      let held = 0;
      const step = 2 ** piece.bits;
      voice(out, t, length, rnd() * 0.85, 0.5 + 0.5 * unit(), (u, i) => {
        if (i % piece.hold === 0) {
          const raw =
            piece.kind === 0 ? a.square(piece.freq * piece.hold, 0.3)
            : piece.kind === 1 ? n()
            : a.saw(piece.freq * piece.hold) * b.square(piece.freq * piece.hold * 0.51);
          held = Math.round(raw * step) / step;
        }
        return held * smooth(u / 0.002) * smooth((length - u) / 0.002);
      });
    }
    t += length;
  }
  // soften the harshest top end
  for (const data of [out.l, out.r]) {
    const f = svf();
    for (let i = 0; i < data.length; i++) data[i] = f.lp(data[i], 9500, 0.8);
  }
  const room = stereo(1.05);
  mixInto(room, out);
  reverb(room, { decay: 0.3, wet: 0.14 });
  for (let i = 0; i < room.length; i++) {
    room.l[i] = clamp(room.l[i], -1.5, 1.5);
    room.r[i] = clamp(room.r[i], -1.5, 1.5);
  }
  return finish(room, -5, 0.03);
}

export const EFFECTS: Record<string, () => Stereo> = {
  whoosh,
  'swoosh-fast': swooshFast,
  riser,
  impact,
  boom,
  pop,
  click,
  ding,
  notification,
  keyboard,
  camera,
  glitch,
};
