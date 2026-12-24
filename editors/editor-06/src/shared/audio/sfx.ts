// Sound effects made in code: always the same, free to use, and nothing to download.
import { SAMPLE_RATE } from './base';
import { Biquad } from './biquad';
import { Dice, Sketch, Sweep, TAU, bump, glideTo, knock, ramp, saw, square, strike, struck, tone, wind } from './sfx-tools';

export type SfxCategory = 'Whooshes' | 'Clicks and pops' | 'Alerts' | 'Impacts' | 'Tension' | 'Record and tape' | 'Atmosphere' | 'Fun';
export interface SfxInfo { id: string; name: string; category: SfxCategory; seconds: number }
export interface Sound { left: Float32Array; right: Float32Array }

interface Recipe extends SfxInfo { make(s: Sketch, dice: Dice): Sound }

const note = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Air rushing past: filtered noise that rises, passes from one side to the other, and falls. */
function whoosh(s: Sketch, dice: Dice, o: { low: number; high: number; end: number; peak: number; q: number; air: number; from: number; to: number }): Sketch {
  const T = s.seconds, a = 2.2, b = (a * (1 - o.peak)) / o.peak;
  const freq = (t: number) => { const x = t / T; return x < o.peak ? glideTo(o.low, o.high, (x / o.peak) ** 0.8) : glideTo(o.high, o.end, (x - o.peak) / (1 - o.peak)); };
  const level = (t: number) => bump(t / T, a, b);
  const pan = (t: number) => o.from + (o.to - o.from) * ramp((t / T - o.peak) * 1.6 + 0.5);
  s.add(0, T, wind(dice, freq, o.q, level), pan);
  s.add(0, T, wind(dice, (t) => freq(t) * 0.45, 0.8, (t) => level(t) * 0.7), (t) => pan(t) * 0.5);
  s.addWide(0, T, () => wind(dice, (t) => freq(t) * 2.6, 0.7, (t) => level(t) ** 1.6 * o.air));
  return s;
}

const BELL: [number, number, number][] = [[1, 1, 0.62], [2.0, 0.55, 0.42], [2.76, 0.32, 0.26], [5.4, 0.2, 0.12], [8.93, 0.1, 0.05]];
const MALLET: [number, number, number][] = [[1, 1, 0.22], [3.93, 0.28, 0.06], [9.2, 0.1, 0.02]];

/** Two seconds of a made-up record, for sounds that stop, scratch or rewind it. */
function record(dice: Dice): Float32Array {
  const s = new Sketch(2);
  for (let bar = 0; bar < 4; bar++) {
    const chord = [[57, 60, 64, 67], [53, 57, 60, 64]][bar % 2];
    for (const m of chord) { const f = note(m); s.add(bar * 0.5, 0.5, tone(() => f, saw(f, 14))); }
    s.add(bar * 0.5, 0.25, (t) => 2.4 * Math.sin(TAU * (52 * t + 3 * (1 - Math.exp(-t * 35)))) * strike(t, 0.09));
    s.add(bar * 0.5 + 0.25, 0.2, knock(dice, 2400, 0.7, 0.05));
    for (let h = 0; h < 4; h++) s.add(bar * 0.5 + h * 0.125, 0.06, wind(dice, () => 8000, 0.7, (t) => 0.7 * strike(t, 0.018), 'high'));
  }
  return s.map((x) => Math.tanh(x * 0.5)).left;
}
/** Plays a record with a needle that moves at `speed(t)`. */
function needle(content: Float32Array, start: number, speed: (t: number) => number): (t: number) => number {
  let at = start * SAMPLE_RATE;
  const smooth = new Sweep(), n = content.length;
  return (t) => {
    const v = speed(t);
    at += v;
    const p = ((at % n) + n) % n, i = Math.floor(p), f = p - i;
    const x = content[i] * (1 - f) + content[(i + 1) % n] * f;
    return smooth.tick(x, Math.max(60, Math.min(15000, 15000 * Math.min(1, Math.abs(v)))), 0.7).low;
  };
}

function keyPress(s: Sketch, dice: Dice, at: number, pan: number, heavy: boolean): void {
  const f = dice.between(0.85, 1.2) * (heavy ? 0.7 : 1), level = dice.between(0.7, 1);
  s.add(at, 0.05, knock(dice, 3100 * f, 2.5, 0.0045), pan);
  s.add(at + 0.002, 0.08, (t) => level * 0.4 * Math.sin(TAU * 210 * f * t) * strike(t, 0.012), pan);
  s.add(at, 0.03, knock(dice, 6500 * f, 1.5, 0.002), pan);
  const up = at + dice.between(0.06, 0.085), quiet = 0.35 * level;
  const release = knock(dice, 4200 * f, 2.2, 0.0035);
  s.add(up, 0.04, (t) => quiet * release(t), pan);
}

function snare(s: Sketch, dice: Dice, at: number, level: number, pan: number): void {
  const wires = wind(dice, () => 3800, 0.6, (t) => level * strike(t, 0.045));
  s.add(at, 0.16, wires, pan);
  s.add(at, 0.1, (t) => level * 0.45 * Math.sin(TAU * (195 * t + 0.6 * (1 - Math.exp(-t * 90)))) * strike(t, 0.03), pan * 0.5);
}

const RECIPES: Recipe[] = [
  {
    id: 'whoosh-soft', name: 'Soft whoosh', category: 'Whooshes', seconds: 0.8,
    make: (s, d) => whoosh(s, d, { low: 280, high: 1500, end: 420, peak: 0.52, q: 1.1, air: 0.25, from: -0.6, to: 0.6 }).finish(0.06),
  },
  {
    id: 'whoosh-fast', name: 'Fast whoosh', category: 'Whooshes', seconds: 0.4,
    make: (s, d) => whoosh(s, d, { low: 500, high: 3600, end: 900, peak: 0.46, q: 1.3, air: 0.5, from: -0.9, to: 0.9 }).finish(0.03),
  },
  {
    id: 'whoosh-deep', name: 'Deep whoosh', category: 'Whooshes', seconds: 1.3,
    make: (s, d) => {
      whoosh(s, d, { low: 90, high: 720, end: 110, peak: 0.55, q: 1.0, air: 0.2, from: -0.4, to: 0.4 });
      const hum = tone((t) => glideTo(48, 78, bump(t / 1.3, 2, 1.6)));
      return s.add(0, 1.3, (t) => 0.3 * hum(t) * bump(t / 1.3, 2, 1.6)).finish(0.1);
    },
  },
  {
    id: 'swoosh-up', name: 'Swoosh up', category: 'Whooshes', seconds: 0.55,
    make: (s, d) => {
      const level = (t: number) => bump(t / 0.55, 2.4, 0.9);
      s.add(0, 0.55, wind(d, (t) => glideTo(350, 5200, t / 0.5), 2.2, level), (t) => t * 0.8);
      s.addWide(0, 0.55, () => wind(d, (t) => glideTo(900, 9000, t / 0.5), 0.8, (t) => level(t) * 0.35));
      const sing = tone((t) => glideTo(260, 1300, t / 0.5));
      s.add(0, 0.55, (t) => 0.1 * level(t) * sing(t));
      return s.room(0.25).finish(0.05);
    },
  },
  {
    id: 'swoosh-down', name: 'Swoosh down', category: 'Whooshes', seconds: 0.6,
    make: (s, d) => {
      const level = (t: number) => bump(t / 0.6, 0.7, 2);
      s.add(0, 0.6, wind(d, (t) => glideTo(5200, 260, t / 0.5), 2, level), (t) => 0.5 - t);
      s.addWide(0, 0.6, () => wind(d, (t) => glideTo(9000, 700, t / 0.5), 0.8, (t) => level(t) * 0.35));
      const sing = tone((t) => glideTo(1200, 180, t / 0.5));
      s.add(0, 0.6, (t) => 0.12 * level(t) * sing(t));
      return s.room(0.25).finish(0.05);
    },
  },

  {
    id: 'pop', name: 'Pop', category: 'Clicks and pops', seconds: 0.16,
    make: (s, d) => {
      const body = tone((t) => 320 + 780 * (1 - Math.exp(-t * 55)));
      s.add(0, 0.16, (t) => body(t) * strike(t, 0.024, 0.0015));
      const lip = knock(d, 2600, 1, 0.0025);
      return s.add(0, 0.02, (t) => 0.25 * lip(t)).finish(0.02);
    },
  },
  {
    id: 'bubble', name: 'Bubbles', category: 'Clicks and pops', seconds: 0.7,
    make: (s, d) => {
      for (let i = 0; i < 6; i++) {
        const f = d.between(380, 900), up = d.between(1.5, 2.4), level = d.between(0.5, 1);
        const body = tone((t) => glideTo(f, f * up, t / 0.07));
        s.add(i * 0.085 + d.between(0, 0.03), 0.12, (t) => level * body(t) * strike(t, 0.022, 0.003), d.between(-0.5, 0.5));
      }
      return s.room(0.2).finish(0.05);
    },
  },
  {
    id: 'click', name: 'Mouse click', category: 'Clicks and pops', seconds: 0.14,
    make: (s, d) => {
      const press = struck(2300, [[1, 1, 0.0022], [1.93, 0.7, 0.0016], [3.1, 0.5, 0.0011]], 0.0002);
      const snap = knock(d, 4800, 1.2, 0.0016, 0.0001), body = struck(420, [[1, 0.35, 0.006]], 0.0004);
      s.add(0.002, 0.04, (t) => press(t) + 0.9 * snap(t) + body(t));
      const release = struck(2900, [[1, 0.5, 0.0018], [2.2, 0.35, 0.0011]], 0.0002), back = knock(d, 6000, 1.2, 0.0012, 0.0001);
      return s.add(0.082, 0.03, (t) => release(t) + 0.5 * back(t)).finish(0.01);
    },
  },
  {
    id: 'shutter', name: 'Camera shutter', category: 'Clicks and pops', seconds: 0.4,
    make: (s, d) => {
      const mirror = knock(d, 900, 0.8, 0.012), slap = struck(310, [[1, 0.6, 0.014], [2.3, 0.4, 0.008]]);
      s.add(0.003, 0.09, (t) => 1.3 * mirror(t) + slap(t), -0.1);
      s.add(0.045, 0.05, knock(d, 4200, 1.4, 0.005), 0.15);
      s.add(0.05, 0.09, wind(d, () => 5200, 1.6, (t) => 0.28 * bump(t / 0.09, 1, 1)), 0.1);
      const curtain = knock(d, 3300, 1.2, 0.006), back = knock(d, 1300, 0.9, 0.01);
      s.add(0.135, 0.07, (t) => 1.1 * curtain(t) + 0.8 * back(t), 0.1);
      return s.room(0.18).finish(0.08);
    },
  },
  {
    id: 'typing', name: 'Keyboard typing', category: 'Clicks and pops', seconds: 2.6,
    make: (s, d) => {
      for (let at = 0.01, i = 0; at < 2.42; i++) {
        const space = i % 6 === 5;
        keyPress(s, d, at, d.between(-0.45, 0.45), space);
        at += d.between(0.085, 0.16) + (space ? d.between(0.04, 0.14) : 0);
      }
      return s.room(0.12).finish(0.05);
    },
  },

  {
    id: 'ding', name: 'Ding', category: 'Alerts', seconds: 1.8,
    make: (s) => {
      const f = 1568;
      return s.add(0, 1.8, struck(f, BELL), -0.15).add(0, 1.8, struck(f * 1.0015, BELL), 0.15).room(0.25).finish(0.3);
    },
  },
  {
    id: 'success', name: 'Success', category: 'Alerts', seconds: 1.6,
    make: (s) => {
      [72, 76, 79, 84].forEach((m, i) => {
        const bell = struck(note(m), BELL), wood = struck(note(m - 12), MALLET), last = i === 3 ? 1.2 : 0.8;
        s.add(i * 0.095, 1.6, (t) => last * (0.6 * bell(t) + 0.8 * wood(t)), -0.3 + i * 0.2);
      });
      return s.room(0.35).finish(0.3);
    },
  },
  {
    id: 'error', name: 'Error', category: 'Alerts', seconds: 0.5,
    make: (s) => {
      for (const at of [0, 0.19]) {
        const long = at ? 0.24 : 0.13, a = tone(() => 138, square(138)), b = tone(() => 197, square(197));
        s.add(at, long + 0.03, (t) => (a(t) + b(t)) * ramp(t / 0.004) * ramp((long + 0.03 - t) / 0.03));
      }
      return s.filter(new Biquad('lowpass', 1700, 0.7)).finish(0.04);
    },
  },
  {
    id: 'notification', name: 'Notification', category: 'Alerts', seconds: 1.0,
    make: (s) => {
      const soft: [number, number, number][] = [[1, 1, 0.26], [2, 0.22, 0.14], [4.02, 0.12, 0.05]];
      return s.add(0, 1, struck(note(81), soft, 0.003), -0.2).add(0.13, 0.87, struck(note(88), soft, 0.003), 0.2).room(0.3).finish(0.2);
    },
  },
  {
    id: 'cash-register', name: 'Cash register', category: 'Alerts', seconds: 1.5,
    make: (s, d) => {
      const lever = knock(d, 1700, 0.9, 0.014), gear = knock(d, 3400, 1.5, 0.006), box = struck(170, [[1, 0.8, 0.03], [2.6, 0.4, 0.015]]);
      s.add(0.003, 0.12, (t) => lever(t) + 0.8 * box(t), -0.2);
      s.add(0.055, 0.06, gear, 0.1);
      const ring: [number, number, number][] = [[1, 1, 0.42], [1.51, 0.6, 0.34], [2.63, 0.5, 0.2], [4.1, 0.3, 0.1]];
      const drawer = wind(d, (t) => 900 + 1400 * t, 0.8, (t) => 0.5 * bump(t / 0.22, 1, 2));
      s.add(0.12, 0.22, drawer);
      const trill = (t: number) => 0.75 + 0.25 * Math.cos(TAU * 27 * t) * Math.exp(-t * 7);
      const bellA = struck(2350, ring), bellB = struck(2362, ring);
      s.add(0.13, 1.37, (t) => bellA(t) * trill(t), -0.25).add(0.13, 1.37, (t) => bellB(t) * trill(t), 0.25);
      s.add(0.3, 0.1, knock(d, 700, 0.8, 0.018), 0.1);
      return s.room(0.2).finish(0.3);
    },
  },
  {
    id: 'coin', name: 'Coin', category: 'Alerts', seconds: 0.85,
    make: (s) => {
      const a = tone(() => 988, square(988, 4)), b = tone(() => 1319, square(1319, 4));
      return s.add(0, 0.085, (t) => a(t) * ramp(t / 0.002) * ramp((0.085 - t) / 0.004))
        .add(0.08, 0.77, (t) => b(t) * strike(t, 0.2, 0.002)).filter(new Biquad('lowpass', 7000, 0.7)).finish(0.1);
    },
  },
  {
    id: 'bleep', name: 'Censor beep', category: 'Alerts', seconds: 1,
    make: (s) => s.add(0, 1, (t) => Math.sin(TAU * 1000 * t) * ramp(t / 0.004) * ramp((1 - t) / 0.004)).finish(0.004),
  },

  {
    id: 'boom', name: 'Boom', category: 'Impacts', seconds: 3,
    make: (s, d) => {
      const deep = tone((t) => 34 + 62 * Math.exp(-t * 9));
      s.add(0, 3, (t) => 1.5 * deep(t) * strike(t, 0.55, 0.002));
      s.add(0, 1.2, wind(d, (t) => glideTo(2600, 90, t / 0.5), 0.7, (t) => 1.3 * strike(t, 0.16), 'low'));
      s.addWide(0, 2.4, () => wind(d, (t) => glideTo(700, 60, t / 1.4), 0.7, (t) => 0.8 * strike(t, 0.5, 0.01), 'low'));
      s.add(0, 0.03, knock(d, 2200, 0.7, 0.004));
      return s.map((x) => Math.tanh(x * 1.5)).room(0.8).finish(0.6);
    },
  },
  {
    id: 'hit', name: 'Punch', category: 'Impacts', seconds: 0.6,
    make: (s, d) => {
      const thump = tone((t) => 55 + 130 * Math.exp(-t * 42)), crack = knock(d, 1500, 0.7, 0.018), slap = knock(d, 3600, 0.8, 0.006);
      s.add(0, 0.5, (t) => 1.6 * thump(t) * strike(t, 0.085, 0.0008) + 1.5 * crack(t) + 0.8 * slap(t));
      return s.map((x) => Math.tanh(x * 1.6)).room(0.25).finish(0.15);
    },
  },
  {
    id: 'sub-drop', name: 'Sub drop', category: 'Impacts', seconds: 2.4,
    make: (s) => {
      const deep = tone((t) => glideTo(120, 27, (t / 1.9) ** 0.75));
      // The added overtones keep it audible on phones.
      s.add(0, 2.4, (t) => deep(t) * ramp(t / 0.006) * (1 - ramp((t - 0.7) / 1.7)) ** 1.4);
      return s.map((x) => Math.tanh(x * 2.2)).finish(0.4);
    },
  },
  {
    id: 'drum-roll', name: 'Drum roll', category: 'Impacts', seconds: 3.6,
    make: (s, d) => {
      const end = 2.4;
      for (let at = 0, i = 0; at < end - 0.02; i++) {
        snare(s, d, at, (0.25 + 0.6 * (at / end) ** 1.6) * d.between(0.82, 1) * (i % 2 ? 0.9 : 1), i % 2 ? 0.12 : -0.12);
        at += 0.041 + d.between(-0.003, 0.003);
      }
      snare(s, d, end, 1.1, 0);
      s.add(end, 0.4, (t) => 1.1 * Math.sin(TAU * (50 * t + 3 * (1 - Math.exp(-t * 35)))) * strike(t, 0.12));
      s.addWide(end, 1.2, () => {
        const wash = wind(d, () => 5200, 0.5, (t) => 0.95 * strike(t, 0.36, 0.002), 'high');
        const metal = [3150, 4370, 5230, 6870, 8110].map((f) => f * d.between(0.99, 1.01));
        return (t) => wash(t) + 0.05 * strike(t, 0.45) * metal.reduce((sum, f) => sum + Math.sin(TAU * f * t), 0);
      });
      return s.dense(1.8).room(0.35).finish(0.4);
    },
  },

  {
    id: 'riser', name: 'Riser', category: 'Tension', seconds: 3,
    make: (s, d) => {
      const level = (t: number) => 0.06 + 0.94 * (t / 3) ** 2.2;
      s.addWide(0, 3, () => wind(d, (t) => glideTo(260, 9500, (t / 3) ** 1.3), 1.5, (t) => level(t)));
      for (const [semi, pan] of [[0, -0.5], [0.12, 0.5], [7, 0]]) {
        const f = (t: number) => note(45 + semi) * 2 ** ((t / 3) ** 1.5 * 2), wave = tone(f, saw(700, 12));
        const soft = new Sweep();
        s.add(0, 3, (t) => 0.3 * level(t) * soft.tick(wave(t), glideTo(300, 6000, t / 3), 0.9).low, pan);
      }
      let beat = 0;
      const pulse = (t: number) => { beat += (4 + 14 * (t / 3) ** 2) / SAMPLE_RATE; return 0.72 + 0.28 * Math.cos(TAU * beat); };
      const gate = new Float32Array(s.left.length);
      for (let i = 0; i < gate.length; i++) gate[i] = pulse(i / SAMPLE_RATE);
      return s.map((x, t) => x * gate[Math.min(gate.length - 1, Math.round(t * SAMPLE_RATE))]).dense(2.2).finish(0.015);
    },
  },
  {
    id: 'suspense', name: 'Suspense', category: 'Tension', seconds: 4,
    make: (s, d) => {
      const swell = (t: number) => ramp(t / 1.4) ** 1.5 * ramp((4 - t) / 1.6);
      for (const [m, pan] of [[33, 0], [33.1, -0.6], [40, 0.6], [45.15, -0.4], [46, 0.4]]) {
        const f = note(m), drift = d.between(0.2, 0.5), wave = tone((t) => f * (1 + 0.003 * Math.sin(TAU * drift * t)), saw(f, 18)), dark = new Sweep();
        s.add(0, 4, (t) => 0.4 * swell(t) * dark.tick(wave(t), 180 + 620 * swell(t), 0.8).low, pan);
      }
      s.addWide(0, 4, () => wind(d, () => 420, 3, (t) => 0.35 * swell(t)));
      return s.room(0.7).finish(0.5);
    },
  },
  {
    id: 'heartbeat', name: 'Heartbeat', category: 'Tension', seconds: 2.7,
    make: (s, d) => {
      const thud = (at: number, f: number, level: number) => {
        const body = tone((t) => f + 34 * Math.exp(-t * 40)), skin = wind(d, () => 190, 0.8, (t) => 0.6 * strike(t, 0.035, 0.004), 'low');
        s.add(at, 0.35, (t) => level * (body(t) * strike(t, 0.075, 0.006) + skin(t)));
      };
      for (const at of [0.02, 0.92, 1.82]) { thud(at, 48, 1); thud(at + 0.27, 56, 0.72); }
      return s.map((x) => Math.tanh(x * 1.7)).room(0.2).finish(0.2);
    },
  },
  {
    id: 'tick-tock', name: 'Clock ticking', category: 'Tension', seconds: 4,
    make: (s, d) => {
      for (let i = 0; i < 8; i++) {
        const f = i % 2 ? 0.76 : 1, at = 0.01 + i * 0.5;
        const wheel = knock(d, 3900 * f, 2.2, 0.004), wood = struck(520 * f, [[1, 0.5, 0.016], [2.7, 0.35, 0.009], [5.1, 0.3, 0.004]]), echo = knock(d, 2600 * f, 2, 0.003);
        s.add(at, 0.09, (t) => wheel(t) + wood(t), i % 2 ? 0.12 : -0.12);
        s.add(at + 0.021, 0.04, (t) => 0.3 * echo(t));
      }
      return s.room(0.22).finish(0.1);
    },
  },

  {
    id: 'record-scratch', name: 'Record scratch', category: 'Record and tape', seconds: 0.9,
    make: (s, d) => {
      // The hand pulls the record back, pushes it on, and pulls it to a stop.
      const speed = (t: number) => (t < 0.1 ? 1 : t < 0.25 ? -4.2 * bump((t - 0.1) / 0.15, 0.7, 0.9) : t < 0.42 ? 5.2 * bump((t - 0.25) / 0.17, 0.8, 0.8) : t < 0.74 ? -3.4 * bump((t - 0.42) / 0.32, 0.5, 1.3) : 0);
      const play = needle(record(d), 0.62, speed), groove = new Sweep();
      s.add(0, 0.78, (t) => {
        const v = Math.abs(speed(t));
        return play(t) * Math.min(1.3, 0.35 + v * 0.4) * (t > 0.7 ? ramp((0.78 - t) / 0.08) : 1) + 0.09 * v * groove.tick(d.noise(), 700 + 1100 * v, 1.6).band * (t < 0.1 ? 0.2 : 1);
      });
      return s.room(0.12).finish(0.1);
    },
  },
  {
    id: 'tape-stop', name: 'Tape stop', category: 'Record and tape', seconds: 1.5,
    make: (s, d) => {
      const speed = (t: number) => (t < 0.35 ? 1 : (1 - ramp((t - 0.35) / 1.05)) ** 1.25);
      const play = needle(record(d), 0, speed);
      s.add(0, 1.42, (t) => play(t) * Math.min(1, speed(t) * 3) ** 0.7);
      return s.finish(0.05);
    },
  },
  {
    id: 'rewind', name: 'Rewind', category: 'Record and tape', seconds: 1.3,
    make: (s, d) => {
      const speed = (t: number) => -(1 + 7 * ramp(t / 0.35) * (1 - ramp((t - 1.05) / 0.2)) + 0.5 * Math.sin(TAU * 7 * t) * ramp(t / 0.3) * ramp((1.1 - t) / 0.2));
      const play = needle(record(d), 1.9, speed);
      s.add(0.03, 1.24, (t) => play(t) * ramp(t / 0.01) * ramp((1.24 - t) / 0.03));
      const reel = wind(d, (t) => 1500 * -speed(t) / 4, 2, (t) => 0.12 * bump(t / 1.24, 0.6, 0.6));
      s.add(0.03, 1.24, reel);
      s.add(0.004, 0.06, knock(d, 1200, 0.9, 0.008)).add(1.23, 0.06, knock(d, 900, 0.9, 0.01));
      return s.filter(new Biquad('highpass', 220, 0.7)).finish(0.02);
    },
  },
  {
    id: 'glitch', name: 'Glitch', category: 'Record and tape', seconds: 0.7,
    make: (s, d) => {
      for (let at = 0; at < 0.6;) {
        const length = d.between(0.018, 0.075), kind = d.next(), pan = d.between(-0.8, 0.8), f = d.between(90, 2200), hold = Math.round(d.between(4, 22));
        const edge = (t: number) => ramp(t / 0.0008) * ramp((length - t) / 0.0008);
        let held = 0, count = 0;
        const crushed = (x: number) => { if (count++ % hold === 0) held = Math.round(x * 6) / 6; return held; };
        if (kind < 0.4) { const sq = tone(() => f, square(f, 6)); s.add(at, length, (t) => 0.7 * sq(t) * edge(t), pan); }
        else if (kind < 0.75) s.add(at, length, (t) => 0.75 * crushed(d.noise()) * edge(t), pan);
        else { const rate = d.between(35, 90), hum = tone(() => rate, saw(rate, 30)); s.add(at, length, (t) => crushed(hum(t)) * edge(t), pan); }
        at += length + (d.next() < 0.35 ? d.between(0.01, 0.04) : 0);
      }
      return s.filter(new Biquad('highpass', 60, 0.7)).finish(0.03);
    },
  },
  {
    id: 'vinyl-crackle', name: 'Vinyl crackle', category: 'Record and tape', seconds: 8,
    make: (s, d) => {
      s.addWide(0, 8, () => wind(d, () => 5200, 0.5, () => 0.011));
      s.add(0, 8, wind(d, () => 55, 0.9, (t) => 0.14 * (0.8 + 0.2 * Math.sin(TAU * 0.555 * t)), 'low'));
      for (let at = 0.02; at < 7.9; at += -Math.log(1 - d.next()) / 34) {
        // Many tiny ticks, few loud ones.
        const level = Math.min(1, 0.09 / (0.05 + d.next()) ** 1.05), tick = knock(d, d.between(1800, 6500), 1.1, d.between(0.0004, 0.0013), 0.0001);
        s.add(at, 0.012, (t) => level * tick(t), d.between(-0.8, 0.8));
      }
      return s.dense(2.5).finish(0.1);
    },
  },

  {
    id: 'applause', name: 'Applause', category: 'Atmosphere', seconds: 5,
    make: (s, d) => {
      const crowd = (t: number) => ramp(t / 0.7) ** 0.8 * ramp((5 - t) / 2) ** 1.2;
      for (let at = 0; at < 4.9; at += -Math.log(1 - d.next()) / 420) {
        if (d.next() > crowd(at)) continue;
        // Far claps are softer and duller than near ones.
        const near = d.next() ** 3, clap = knock(d, d.between(750, 1500) + 900 * near, 1.1, d.between(0.005, 0.012), 0.0008), level = 0.18 + 0.75 * near;
        s.add(at, 0.05, (t) => level * clap(t), d.between(-0.9, 0.9));
      }
      s.addWide(0, 5, () => wind(d, () => 1100, 0.5, (t) => 0.16 * crowd(t)));
      return s.dense(1.8).room(0.45).finish(0.4);
    },
  },
  {
    id: 'sparkle', name: 'Sparkle', category: 'Atmosphere', seconds: 1.8,
    make: (s, d) => {
      const scale = [84, 86, 88, 91, 93, 96, 98, 100, 103, 105, 108];
      for (let i = 0; i < 17; i++) {
        const m = scale[Math.min(scale.length - 1, Math.floor((i / 17) * 8 + d.between(0, 3.5)))], glass = struck(note(m), [[1, 1, 0.16], [2.76, 0.4, 0.07], [5.4, 0.15, 0.03]], 0.002);
        const level = d.between(0.35, 1) * (1 - 0.4 * (i / 17));
        s.add(i * 0.05 + d.between(0, 0.03), 0.9, (t) => level * glass(t), d.between(-0.9, 0.9));
      }
      return s.room(0.6).finish(0.4);
    },
  },

  {
    id: 'sad-trombone', name: 'Sad trombone', category: 'Fun', seconds: 2.9,
    make: (s) => {
      const notes: [number, number, number][] = [[0, 0.38, 58], [0.42, 0.38, 57], [0.84, 0.38, 56], [1.26, 1.4, 55]];
      for (const [at, length, m] of notes) {
        const last = length > 1, f = note(m);
        const horn = tone((t) => f * (1 - 0.045 * Math.exp(-t * 28)) * (last ? 1 - 0.035 * ramp((t - 0.5) / 0.9) + 0.022 * ramp((t - 0.15) / 0.3) * Math.sin(TAU * 5.6 * t) : 1), saw(f, 26));
        const mouth = new Sweep(), chest = new Sweep();
        const open = (t: number) => (last ? 0.75 + 0.25 * Math.sin(TAU * 5.6 * t - 1) * ramp(t / 0.3) : bump(t / length, 0.55, 0.8));
        const level = (t: number) => ramp(t / 0.03) * ramp((length - t) / (last ? 0.45 : 0.07));
        s.add(at, length, (t) => { const x = horn(t); return level(t) * (mouth.tick(x, 420 + 1150 * open(t), 1.5).low + 0.5 * chest.tick(x, 520, 1.2).band); });
      }
      return s.room(0.4).finish(0.3);
    },
  },
  {
    id: 'air-horn', name: 'Air horn', category: 'Fun', seconds: 1.9,
    make: (s, d) => {
      for (const [at, length] of [[0, 0.15], [0.2, 0.15], [0.4, 1.1]]) {
        const level = (t: number) => ramp(t / 0.008) * ramp((length - t) / 0.05);
        for (const [f, pan] of [[466, -0.4], [469, 0.4], [587, 0.2], [698, -0.2]]) {
          const horn = tone((t) => f * (1 - 0.05 * Math.exp(-t * 45) - 0.03 * ramp((t - length + 0.12) / 0.12)), saw(f, 22));
          s.add(at, length, (t) => horn(t) * level(t), pan);
        }
        s.add(at, length, wind(d, () => 2800, 0.7, (t) => 0.3 * level(t)));
      }
      return s.map((x) => Math.tanh(x * 0.9)).filter(new Biquad('bell', 1800, 0.8, 5)).filter(new Biquad('highpass', 250, 0.7)).room(0.35).finish(0.25);
    },
  },
];

/** The catalogue for the library. */
export const SFX: readonly SfxInfo[] = RECIPES.map(({ id, name, category, seconds }) => ({ id, name, category, seconds }));

/** Makes one sound at 48 kHz, peak -3 dBFS. The same id always gives exactly the same samples. */
export function synthSfx(id: string): Sound {
  const at = RECIPES.findIndex((r) => r.id === id);
  if (at < 0) throw new Error(`There is no sound effect "${id}".`);
  return RECIPES[at].make(new Sketch(RECIPES[at].seconds), new Dice([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)));
}

/** One sound as a 16 bit WAV file, ready to be added to a project like any other file. */
export function sfxToWav(id: string): Uint8Array<ArrayBuffer> {
  const { left, right } = synthSfx(id), n = left.length;
  const out = new Uint8Array(44 + n * 4), view = new DataView(out.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, 36 + n * 4, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { view.setInt16(44 + 4 * i, Math.round(left[i] * 32767), true); view.setInt16(46 + 4 * i, Math.round(right[i] * 32767), true); }
  return out;
}
