/** Every single noise in the room. Each recipe gets the number of the variant it should make. */
import { Tape, glide, puff, swell, type Partial } from "./tape.ts";

type Recipe = { loud: number; variants?: number; make: (variant: number) => Tape };

const wood = (t: Tape, at: number, pitch: number, loud: number) => {
  t.ring(at, [[pitch, 1, 0.035], [pitch * 1.83, 0.55, 0.022], [pitch * 2.91, 0.32, 0.014], [pitch * 4.6, 0.16, 0.008]], loud);
  t.breath(at, 0.02, pitch * 6, 0.8, (s) => (1 - s) ** 3 * loud * 0.5);
};
const glass = (t: Tape, at: number, pitch: number, loud: number, fade = 0.5) => {
  const partials: Partial[] = [[pitch, 1, fade], [pitch * 1.004, 0.6, fade * 0.9], [pitch * 2.32, 0.55, fade * 0.6], [pitch * 4.25, 0.32, fade * 0.35], [pitch * 6.63, 0.16, fade * 0.2]];
  t.ring(at, partials, loud);
};
const click = (t: Tape, at: number, loud: number, pitch = 2600) => {
  t.ring(at, [[pitch, 1, 0.004], [pitch * 1.7, 0.7, 0.003], [pitch * 0.36, 0.5, 0.009]], loud);
};
/** Bells of a church: the partials bell founders tune, each beating slightly against itself. */
const bell = (t: Tape, at: number, pitch: number, loud: number, fade: number) => {
  const tuned: Partial[] = [[0.5, 0.55, 1.4], [1, 0.75, 1], [1.19, 0.62, 0.72], [1.5, 0.30, 0.5], [2, 1, 0.55], [2.51, 0.36, 0.3], [2.66, 0.32, 0.28], [3.01, 0.42, 0.26], [4.1, 0.30, 0.16], [5.4, 0.18, 0.1], [6.8, 0.12, 0.07]];
  t.ring(at, tuned.flatMap(([p, l, f]): Partial[] => [[p * pitch, l, f * fade], [p * pitch * 1.0017, l * 0.5, f * fade]]), loud);
  t.breath(at, 0.05, pitch * 5, 0.7, (s) => (1 - s) ** 4 * loud * 0.8);
};
/** Many little things that rattle. */
const rattle = (t: Tape, from: number, to: number, count: number, loud: number) => {
  for (let k = 0; k < count; k++) {
    const at = t.between(from, to), much = loud * t.between(0.2, 1);
    if (t.chance() < 0.55) glass(t, at, t.between(1500, 4300), much * 0.5, t.between(0.05, 0.25));
    else wood(t, at, t.between(240, 900), much);
  }
};
const crackle = (t: Tape, from: number, to: number, count: number, loud: number) => {
  for (let k = 0; k < count; k++) {
    const at = t.between(from, to), much = loud * t.chance() ** 3;
    t.breath(at, t.between(0.002, 0.012), t.between(900, 5200), 0.9, (s) => (1 - s) ** 2 * much);
  }
};

export const NOISES = {
  switch: { loud: 0.5, make: () => { const t = new Tape(0.2, 3); click(t, 0, 0.7, 2300); wood(t, 0.001, 620, 0.35); click(t, 0.034, 1, 3100); t.ring(0.034, [[4700, 0.3, 0.03]]); return t; } },
  button: { loud: 0.9, make: () => { const t = new Tape(1.1, 4); wood(t, 0, 130, 1); t.ring(0, [[72, 1.4, 0.09]]); click(t, 0.05, 0.5, 1500); t.sing(0.06, 0.9, (s) => 310 + 26 * Math.sin(s * 90) * (1 - s), puff(0.01, 5), [0.12, 0.07, 0.05]); return t; } },
  grip: { loud: 0.7, make: () => { const t = new Tape(1.4, 5); t.ring(0, [[48, 1, 0.22], [81, 0.5, 0.12]]); t.breath(0, 0.4, glide(700, 260), 0.7, puff(0.08, 3)); t.sing(0.16, 0.5, (s) => 830 + 90 * Math.sin(s * 9), (s) => swell(s) * 0.05, [1, 0.5, 0.3]); return t; } },
  lift: { loud: 0.85, make: () => { const t = new Tape(2.2, 6); t.breath(0, 2.1, glide(70, 330), 1.1, (s) => swell(s) * 2.4); t.sing(0, 1.8, glide(34, 62), (s) => swell(s) * 0.7, [1, 0.4]); rattle(t, 0.15, 1.5, 26, 0.20); return t; } },
  swing: { loud: 0.75, variants: 3, make: (v) => { const t = new Tape(1.0, 20 + v); t.breath(0, 0.62, (s) => 190 + 620 * swell(s), 1.3, (s) => swell(s) * 2.4); rattle(t, 0.1, 0.75, 16, 0.32); t.ring(0.24, [[41, 1.0, 0.16]]); return t; } },
  land: { loud: 1, make: () => { const t = new Tape(3.0, 7); t.sing(0, 1.5, glide(78, 27), puff(0.004, 3), [1.5, 0.3]); t.breath(0, 0.5, glide(900, 90), 0.7, puff(0.01, 3), "low"); rattle(t, 0.02, 1.15, 46, 0.34); glass(t, 0.1, 1250, 0.25, 0.8); return t; } },
  tick: { loud: 0.4, variants: 2, make: (v) => { const t = new Tape(0.16, 9 + v); click(t, 0, 1, v ? 2050 : 2450); wood(t, 0.0006, v ? 760 : 900, 0.55); click(t, 0.021, 0.3, 3300); return t; } },
  midnight: { loud: 0.9, make: () => {
    const t = new Tape(3.4, 12);
    for (const at of [0, 0.35, 0.41, 0.52, 0.6]) { t.breath(at, 0.16, glide(5200, 900), 0.5, puff(0.004, 5)); t.ring(at, [[170, 0.6, 0.03]]); }
    t.breath(0.2, 3, 3800, 0.6, (s) => 0.13 * (1 - s) * (0.4 + 0.6 * Math.abs(Math.sin(s * 140) * Math.sin(s * 61))));
    return t;
  } },
  stroke: { loud: 0.8, make: () => { const t = new Tape(9, 13); bell(t, 0, 233, 1, 2.6); return t; } },
  launch: { loud: 0.34, variants: 3, make: (v) => { const t = new Tape(1.25, 30 + v); const up = 640 + v * 130; t.sing(0, 1.0, (s) => up * (1 + 1.5 * s) * (1 + 0.012 * Math.sin(s * 210)), (s) => 0.34 * Math.min(1, s * 14) * (1 - s) ** 0.8, [1, 0.35, 0.2]); t.breath(0, 1.1, glide(1700, 4200), 0.8, (s) => Math.min(1, s * 20) * (1 - s) * 0.9); return t; } },
  burst: { loud: 0.95, variants: 4, make: (v) => {
    const t = new Tape(2.6, 40 + v);
    t.sing(0, 0.8, glide(120 - v * 9, 32), puff(0.003, 4), [1.3, 0.3]);
    t.breath(0, 1.5, glide(3600, 160), 0.6, puff(0.002, 5), "low");
    t.breath(0, 0.09, 3000, 0.5, puff(0.02, 4));
    crackle(t, 0.35, 2.3, v % 2 ? 150 : 60, 0.42);
    return t;
  } },
  "wind back": { loud: 0.7, make: () => {
    const t = new Tape(3.6, 15);
    let at = 0;
    for (let k = 0; at < 2.7; k++) { click(t, at, 0.5 + 0.3 * t.chance(), 1500 + 500 * (k % 2)); wood(t, at, 520, 0.22); at += 0.13 * 0.955 ** k + 0.022 + (at > 2 ? (at - 2) * 0.12 : 0); }
    t.sing(0, 2.8, glide(160, 640), (s) => 0.07 * swell(s), [1, 0.5, 0.3, 0.2]);
    t.breath(0, 2.8, glide(260, 1500), 1.6, (s) => 0.5 * s * (1 - s) * 4);
    glass(t, 2.85, 1480, 0.4, 0.7);
    return t;
  } },
  "door opens": { loud: 0.55, make: () => { const t = new Tape(1.7, 16); click(t, 0, 0.8, 1300); wood(t, 0.015, 340, 0.7); t.sing(0.12, 0.8, (s) => 175 + 60 * s + 14 * Math.sin(s * 70), (s) => 0.045 * swell(s) * (0.6 + 0.4 * Math.sin(s * 160)), [1, 0.8, 0.7, 0.5, 0.4, 0.3]); t.breath(0.1, 1.5, glide(420, 820), 0.8, (s) => swell(s) * 0.7); return t; } },
  "door closes": { loud: 0.6, make: () => { const t = new Tape(0.9, 17); wood(t, 0.05, 150, 1); t.ring(0.05, [[86, 1, 0.07]]); t.breath(0.05, 0.12, 700, 0.6, puff(0.02, 4)); click(t, 0.13, 0.5, 1500); return t; } },
  step: { loud: 0.30, variants: 5, make: (v) => { const t = new Tape(0.3, 60 + v); wood(t, 0, t.between(105, 135), 1); t.ring(0, [[t.between(62, 76), 1.1, 0.05]]); t.breath(0.002, 0.05, t.between(700, 1300), 0.7, puff(0.05, 3)); wood(t, t.between(0.07, 0.09), t.between(150, 190), 0.4); return t; } },
  "step outside": { loud: 0.42, variants: 5, make: (v) => { const t = new Tape(0.42, 80 + v); for (let k = 0; k < 42; k++) { const at = t.between(0, 0.24); t.breath(at, t.between(0.006, 0.03), t.between(900, 3400), 1.2, puff(0.1, 2)); } t.ring(0, [[84, 1.2, 0.04]]); return t; } },
  dive: { loud: 0.75, make: () => journey(false) },
  rise: { loud: 0.75, make: () => journey(true) },
  needle: { loud: 0.4, make: () => { const t = new Tape(1.2, 18); wood(t, 0, 190, 0.7); click(t, 0.12, 0.7, 1900); crackle(t, 0.12, 1.15, 90, 0.5); t.breath(0.1, 1.0, 2800, 0.5, (s) => 0.05 * (1 - s)); return t; } },
  embers: { loud: 0.7, make: () => { const t = new Tape(2.4, 19); wood(t, 0, 260, 0.6); wood(t, 0.16, 210, 0.5); crackle(t, 0, 1.9, 190, 1.1); t.breath(0, 2.2, glide(300, 900), 0.6, puff(0.2, 1.6), "low"); return t; } },
  bell: { loud: 0.55, make: () => { const t = new Tape(3.2, 21); t.ring(0, [[2093, 1, 0.9], [2098, 0.6, 0.8], [4310, 0.5, 0.4], [6720, 0.32, 0.2], [9400, 0.2, 0.1]]); click(t, 0, 0.6, 1700); return t; } },
  telephone: { loud: 0.45, make: () => { const t = new Tape(1.4, 22); wood(t, 0, 430, 0.8); click(t, 0.05, 0.6, 1600); wood(t, 0.10, 360, 0.5); t.ring(0.03, [[1180, 0.2, 0.3], [1570, 0.2, 0.3]]); t.sing(0.35, 0.95, 425, (s) => 0.12 * Math.min(1, s * 20, (1 - s) * 20), [1, 0.3, 0.2]); return t; } },
  knock: { loud: 0.7, make: () => { const t = new Tape(0.9, 23); [0, 0.19, 0.38].forEach((at, k) => { wood(t, at, 205 + k * 6, 1); t.ring(at, [[96, 0.9, 0.05]]); }); return t; } },
  squeak: { loud: 0.4, make: () => { const t = new Tape(0.5, 24); t.sing(0, 0.17, (s) => 760 + 620 * Math.sin(s * 2.4), puff(0.1, 1), [1, 0.5, 0.35, 0.2]); t.sing(0.2, 0.22, (s) => 1050 - 420 * s, puff(0.1, 1.4), [0.8, 0.4, 0.3, 0.15]); return t; } },
  clink: { loud: 0.42, variants: 3, make: (v) => { const t = new Tape(2.2, 25 + v); glass(t, 0, 1720 + v * 210, 1, 0.55); glass(t, 0.004, 2230 + v * 160, 0.7, 0.42); return t; } },
  keys: { loud: 0.35, make: () => { const t = new Tape(0.9, 26); for (let k = 0; k < 7; k++) t.ring(t.between(0, 0.4), [[t.between(3100, 6400), 0.7, 0.05], [t.between(5200, 9100), 0.5, 0.03]], t.between(0.3, 1)); return t; } },
  chime: { loud: 0.4, make: () => { const t = new Tape(5, 27); [[0, 784], [0.55, 622]].forEach(([at, pitch]) => t.ring(at, [[pitch, 1, 1.3], [pitch * 1.002, 0.5, 1.2], [pitch * 2.76, 0.4, 0.5], [pitch * 5.4, 0.2, 0.2]])); return t; } },
  rustle: { loud: 0.35, make: () => { const t = new Tape(1.1, 28); for (let k = 0; k < 4; k++) t.breath(k * 0.19, 0.42, t.between(900, 2100), 0.6, (s) => swell(s) * t.between(0.4, 1)); return t; } },
  rubber: { loud: 0.4, make: () => { const t = new Tape(0.6, 29); t.sing(0, 0.4, (s) => 230 * (1 - 0.35 * s), puff(0.01, 4), [1, 0.4, 0.3, 0.1]); t.breath(0, 0.06, 900, 0.8, puff(0.05, 3)); t.sing(0.08, 0.2, (s) => 940 + 260 * Math.sin(s * 5), (s) => swell(s) * 0.10, [1, 0.6, 0.4]); return t; } },
  paper: { loud: 0.35, variants: 2, make: (v) => { const t = new Tape(0.6, 31 + v); t.breath(0, 0.42, glide(2100, 4600), 0.6, (s) => swell(s) * (0.5 + 0.5 * Math.abs(Math.sin(s * 23 + v)))); t.breath(0.33, 0.16, 1500, 0.7, puff(0.05, 3)); return t; } },
  pen: { loud: 0.3, make: () => { const t = new Tape(1.3, 33); let at = 0; while (at < 1.05) { const long = t.between(0.05, 0.13); t.breath(at, long, t.between(2600, 4300), 1.2, (s) => swell(s) * 0.8); at += long + t.between(0.01, 0.05); } click(t, 1.12, 0.5, 2400); return t; } },
  stamp: { loud: 0.7, make: () => { const t = new Tape(0.5, 34); wood(t, 0, 150, 1); t.ring(0, [[66, 1.3, 0.07]]); t.breath(0, 0.09, 520, 0.7, puff(0.03, 4)); wood(t, 0.17, 270, 0.22); return t; } },
} satisfies Record<string, Recipe>;

export type Noise = keyof typeof NOISES;
export const recipe = (name: Noise): Recipe => NOISES[name];

/** The fall into the globe: wind, a chord of glass that climbs as you shrink, and the pop of passing through the dome. */
function journey(outwards: boolean) {
  const long = 7.6;
  const t = new Tape(long + 1.6, outwards ? 51 : 50);
  const time = (share: number) => (outwards ? 1 - share : share);
  for (const [k, pitch] of [146.8, 220, 293.7, 440, 554.4, 659.3].entries()) {
    t.sing(0, long, (s) => pitch * 2 ** (1.0 * time(s) ** 1.6) * (1 + 0.0025 * Math.sin(s * long * (2.1 + k * 0.37))), (s) => (swell(s ** 0.8) * (0.55 + 0.45 * Math.sin(s * long * (0.7 + k * 0.23) + k * 2)) * 0.10) / (1 + k * 0.25), [1, 0.18, 0.08]);
  }
  t.breath(0, long, (s) => 170 + 900 * swell(Math.min(1, time(s) * 1.25)), 0.9, (s) => swell(s) ** 0.7 * 0.55);
  const pop = outwards ? long * 0.62 : long * 0.40;
  t.breath(pop - 0.5, 1.0, glide(400, 2600), 1.2, (s) => swell(s) * 0.5);
  t.ring(pop, [[880, 0.24, 0.9], [1318, 0.18, 0.7], [1976, 0.12, 0.5], [2637, 0.08, 0.4]]);
  t.ring(pop, [[58, 0.7, 0.16]]);
  t.sing(long - 0.5, 1.6, outwards ? glide(52, 38) : glide(88, 70), puff(0.05, 3), [0.5, 0.15]);
  return t;
}

/** Twelve seconds of fire that can be repeated without a seam. */
export function fire() {
  const long = 12, t = new Tape(long, 70);
  t.breath(0, long, (s) => 240 + 70 * Math.sin(s * 25), 0.6, (s) => 0.10 * (0.7 + 0.3 * Math.sin(s * 75.4)) , "low");
  crackle(t, 0.05, long - 0.1, 260, 0.9);
  for (let k = 0; k < 9; k++) crackle(t, t.between(0.1, long - 0.6), long - 0.1, 5, 1.2);
  return seamless(t);
}

/** Plain noise for the wind, which is shaped while it plays. */
export function air() {
  const t = new Tape(7, 71);
  for (let k = 0; k < t.data.length; k++) t.data[k] = t.chance() * 2 - 1;
  return seamless(t);
}

/** Blends the end into the beginning, and brings the loudest moment to 1. */
function seamless(t: Tape) {
  const { data } = t, blend = Math.floor(data.length * 0.05), rest = data.length - blend;
  for (let k = 0; k < blend; k++) {
    const share = k / blend;
    data[k] = data[k] * Math.sqrt(share) + data[rest + k] * Math.sqrt(1 - share);
  }
  const loop = data.slice(0, rest);
  const most = loop.reduce((most, sample) => Math.max(most, Math.abs(sample)), 1e-6);
  return loop.map((sample) => sample / most);
}

/** How a space answers: noise that dies away, darker towards the end. */
export function echo(seconds: number, dark: number, seed: number) {
  const t = new Tape(seconds, seed);
  let slow = 0;
  for (let k = 0; k < t.data.length; k++) {
    const share = k / t.data.length;
    slow += (t.chance() * 2 - 1 - slow) * (dark + (1 - dark) * Math.exp(-share * 6)) * 0.9;
    t.data[k] = slow * Math.exp(-share * 6.5) * Math.min(1, k / 60);
  }
  return t.data;
}
