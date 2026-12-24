// A small synthesiser for the built-in sound effects and music loops.

const RATE = 48000;
const TAU = Math.PI * 2;
type Stereo = [Float32Array, Float32Array];

let seed = 1;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const noise = () => random() * 2 - 1;

const buffer = (seconds: number): Stereo => [new Float32Array(Math.round(seconds * RATE)), new Float32Array(Math.round(seconds * RATE))];

/** Add a voice computed by fn(t) at time `at`, wrapping around for seamless loops. */
function add(out: Stereo, at: number, length: number, fn: (t: number) => number, gain = 1, pan = 0, wrap = false): void {
  const start = Math.round(at * RATE);
  const n = Math.round(length * RATE);
  const gl = gain * Math.min(1, 1 - pan);
  const gr = gain * Math.min(1, 1 + pan);
  const total = out[0].length;
  for (let i = 0; i < n; i++) {
    let j = start + i;
    if (j >= total) {
      if (!wrap) break;
      j %= total;
    }
    // A few milliseconds of fade at both ends avoids clicks.
    const edge = Math.min(1, i / 96, (n - i) / 240);
    const v = fn(i / RATE) * edge;
    out[0][j]! += v * gl;
    out[1][j]! += v * gr;
  }
}

function lowpass(cutoff: number | ((t: number) => number)) {
  let y = 0;
  return (x: number, t = 0) => {
    const f = typeof cutoff === 'number' ? cutoff : cutoff(t);
    const a = 1 - Math.exp((-TAU * f) / RATE);
    y += a * (x - y);
    return y;
  };
}

function bandpass(freq: (t: number) => number, q: number) {
  let low = 0;
  let band = 0;
  return (x: number, t: number) => {
    const f = 2 * Math.sin((Math.PI * Math.min(freq(t), RATE / 6)) / RATE);
    low += f * band;
    const high = x - low - band / q;
    band += f * high;
    return band;
  };
}

function reverb(out: Stereo, mix: number, wrap: boolean): void {
  const delays = [1557, 1617, 1491, 1422, 1277, 1356];
  for (let ch = 0; ch < 2; ch++) {
    const dry = out[ch]!.slice();
    const wet = new Float32Array(dry.length);
    delays.forEach((d0, k) => {
      const d = d0 + ch * 23 + k;
      const line = new Float32Array(d);
      let at = 0;
      let damp = 0;
      // A second pass lets the tail of a loop ring into its start.
      for (let pass = wrap ? 0 : 1; pass < 2; pass++) {
        for (let i = 0; i < dry.length; i++) {
          const y = line[at]!;
          damp = y * 0.6 + damp * 0.4;
          line[at] = dry[i]! + damp * 0.8;
          at = (at + 1) % d;
          if (pass === 1) wet[i]! += y / delays.length;
        }
      }
    });
    for (let i = 0; i < dry.length; i++) out[ch]![i] = dry[i]! * (1 - mix * 0.4) + wet[i]! * mix;
  }
}

// ---- effects ---------------------------------------------------------------

function whoosh(length: number, low: number, high: number): Stereo {
  const out = buffer(length);
  for (const side of [-1, 1]) {
    const f = bandpass((t) => low + (high - low) * Math.sin((Math.PI * t) / length) ** 2, 1.6);
    add(out, 0, length, (t) => f(noise(), t) * Math.sin((Math.PI * t) / length) ** 2, 0.8, side * 0.6);
  }
  return out;
}

function bell(out: Stereo, at: number, freq: number, decay: number, gain: number, pan = 0): void {
  for (const [ratio, amp] of [[1, 1], [2, 0.45], [3.01, 0.22], [4.2, 0.1]] as const) {
    add(out, at, decay * 2.2, (t) => Math.sin(TAU * freq * ratio * t) * Math.exp((-t * 3 * ratio ** 0.5) / decay), gain * amp, pan);
  }
}

function kick(out: Stereo, at: number, gain: number, wrap = true): void {
  add(out, at, 0.45, (t) => Math.sin(TAU * (48 * t + 90 * 0.03 * (1 - Math.exp(-t / 0.03)))) * Math.exp(-t * 9), gain, 0, wrap);
}
function snare(out: Stereo, at: number, gain: number): void {
  const lp = lowpass(6000);
  add(out, at, 0.22, (t) => (lp(noise()) * 0.8 + Math.sin(TAU * 190 * t) * 0.4) * Math.exp(-t * 22), gain, 0, true);
}
function hat(out: Stereo, at: number, gain: number, pan: number): void {
  const lp = lowpass(9000);
  add(out, at, 0.08, (t) => {
    const x = noise();
    return (x - lp(x)) * Math.exp(-t * 70);
  }, gain, pan, true);
}

const note = (semitonesFromA4: number) => 440 * 2 ** (semitonesFromA4 / 12);

export const sounds = [
  { id: 'sfx-whoosh', name: 'Whoosh', mood: 'transition', render: () => whoosh(0.8, 300, 3800) },
  { id: 'sfx-swipe', name: 'Quick swipe', mood: 'transition', render: () => whoosh(0.32, 900, 6500) },
  {
    id: 'sfx-pop',
    name: 'Pop',
    mood: 'ui',
    render: () => {
      const out = buffer(0.18);
      add(out, 0, 0.16, (t) => Math.sin(TAU * (220 * t + 700 * 0.025 * (1 - Math.exp(-t / 0.025)))) * Math.exp(-t * 26));
      return out;
    },
  },
  {
    id: 'sfx-click',
    name: 'Click',
    mood: 'ui',
    render: () => {
      const out = buffer(0.08);
      add(out, 0, 0.03, (t) => (noise() * 0.4 + Math.sin(TAU * 2400 * t)) * Math.exp(-t * 260));
      return out;
    },
  },
  {
    id: 'sfx-ding',
    name: 'Ding',
    mood: 'alert',
    render: () => {
      const out = buffer(1.6);
      bell(out, 0, note(12), 0.6, 0.8);
      reverb(out, 0.3, false);
      return out;
    },
  },
  {
    id: 'sfx-success',
    name: 'Level up',
    mood: 'alert',
    render: () => {
      const out = buffer(1.5);
      [3, 7, 10, 15].forEach((n, i) => bell(out, i * 0.09, note(n), 0.35, 0.6, i % 2 ? 0.3 : -0.3));
      reverb(out, 0.3, false);
      return out;
    },
  },
  {
    id: 'sfx-wrong',
    name: 'Wrong answer',
    mood: 'alert',
    render: () => {
      const out = buffer(0.65);
      const lp = lowpass(1500);
      for (const at of [0, 0.26]) add(out, at, 0.2, (t) => lp(Math.sign(Math.sin(TAU * 140 * t)) + Math.sign(Math.sin(TAU * 147 * t))) * 0.5);
      return out;
    },
  },
  {
    id: 'sfx-boom',
    name: 'Deep impact',
    mood: 'cinematic',
    render: () => {
      const out = buffer(2.2);
      add(out, 0, 2.2, (t) => Math.sin(TAU * (32 * t + 70 * 0.09 * (1 - Math.exp(-t / 0.09)))) * Math.exp(-t * 2.2));
      const lp = lowpass((t) => 3000 * Math.exp(-t * 6) + 80);
      add(out, 0, 1.2, (t) => lp(noise(), t) * Math.exp(-t * 4), 0.7);
      reverb(out, 0.35, false);
      return out;
    },
  },
  {
    id: 'sfx-riser',
    name: 'Riser',
    mood: 'cinematic',
    render: () => {
      const out = buffer(2.6);
      for (const side of [-1, 1]) {
        const f = bandpass((t) => 200 * 2 ** (t * 1.9), 3);
        add(out, 0, 2.5, (t) => (f(noise(), t) * 0.8 + Math.sin(TAU * (110 * t + 40 * t ** 3)) * 0.35) * (t / 2.5) ** 2, 0.7, side * 0.5);
      }
      return out;
    },
  },
  {
    id: 'sfx-shutter',
    name: 'Camera shutter',
    mood: 'ui',
    render: () => {
      const out = buffer(0.3);
      for (const [at, g] of [[0, 1], [0.09, 0.7]] as const) {
        const f = bandpass(() => 3200, 1.2);
        add(out, at, 0.07, (t) => f(noise(), t) * Math.exp(-t * 90), g);
      }
      return out;
    },
  },
  {
    id: 'sfx-typing',
    name: 'Keyboard typing',
    mood: 'ui',
    render: () => {
      seed = 7;
      const out = buffer(2.4);
      for (let at = 0.02; at < 2.25; at += 0.07 + random() * 0.09) {
        const freq = 1400 + random() * 1600;
        const f = bandpass(() => freq, 2);
        add(out, at, 0.05, (t) => f(noise(), t) * Math.exp(-t * 140), 0.5 + random() * 0.5, noise() * 0.3);
      }
      return out;
    },
  },
  {
    id: 'sfx-glitch',
    name: 'Glitch',
    mood: 'transition',
    render: () => {
      seed = 11;
      const out = buffer(0.55);
      for (let at = 0; at < 0.5; at += 0.035) {
        const freq = 100 + random() * 3000;
        const crush = 4 + Math.floor(random() * 40);
        let held = 0;
        let k = 0;
        add(out, at, 0.03, (t) => {
          if (k++ % crush === 0) held = Math.sign(Math.sin(TAU * freq * t)) * 0.6 + noise() * 0.4;
          return held;
        }, random(), noise() * 0.8);
      }
      return out;
    },
  },
];

// ---- music -----------------------------------------------------------------

/** Chords as semitones from A4. */
function song(bpm: number, bars: number, chords: number[][], build: (out: Stereo, beat: number, bar: number, chord: number[], at: number) => void, wet: number): Stereo {
  seed = 3;
  const beat = 60 / bpm;
  const out = buffer(beat * 4 * bars);
  for (let bar = 0; bar < bars; bar++) build(out, beat, bar, chords[bar % chords.length]!, bar * beat * 4);
  reverb(out, wet, true);
  return out;
}

const keys = (freq: number) => (t: number) =>
  (Math.sin(TAU * freq * t + 0.9 * Math.sin(TAU * freq * t) * Math.exp(-t * 3)) + 0.18 * Math.sin(TAU * freq * 2 * t)) *
  Math.exp(-t * 1.3) *
  (1 + 0.12 * Math.sin(TAU * 4.6 * t));

const saw = (freq: number) => (t: number) => {
  const p = (t * freq) % 1;
  const p2 = (t * freq * 1.006 + 0.3) % 1;
  return p + p2 - 1;
};

export const music = [
  {
    id: 'music-soft-focus',
    name: 'Soft Focus',
    mood: 'lo-fi, calm',
    render: () =>
      song(78, 12, [[-16, -9, -5, -2], [-17, -10, -7, -3], [-19, -12, -9, -5], [-21, -14, -10, -7]], (out, beat, bar, chord, at) => {
        chord.forEach((n, i) => add(out, at + i * 0.014, beat * 4, keys(note(n + 12)), 0.16, (i - 1.5) * 0.25, true));
        chord.forEach((n, i) => add(out, at + beat * 2.5 + i * 0.01, beat * 1.4, keys(note(n + 12)), 0.09, (i - 1.5) * 0.25, true));
        const bass = note(chord[0]! - 12);
        for (const [b, len] of [[0, 1.4], [1.5, 0.5], [2.5, 1.2]] as const) add(out, at + beat * b, beat * len, (t) => Math.sin(TAU * bass * t) * Math.exp(-t * 2.2), 0.36, 0, true);
        kick(out, at, 0.55);
        kick(out, at + beat * 2.5, 0.42);
        snare(out, at + beat, 0.2);
        snare(out, at + beat * 3, 0.2);
        for (let h = 0; h < 8; h++) hat(out, at + beat * (h / 2 + (h % 2 ? 0.08 : 0)), h % 2 ? 0.07 : 0.12, h % 2 ? 0.35 : -0.2);
        if (bar % 4 === 3) [12, 10, 7].forEach((n, i) => add(out, at + beat * (2 + i * 0.5), beat, keys(note(chord[0]! + 24 + n)), 0.07, 0.4, true));
      }, 0.22),
  },
  {
    id: 'music-bright-start',
    name: 'Bright Start',
    mood: 'upbeat, happy',
    render: () =>
      song(116, 16, [[-9, -5, -2], [-14, -10, -7], [-12, -9, -5], [-16, -12, -9]], (out, beat, bar, chord, at) => {
        const full = bar >= 4;
        const pattern = [0, 1, 2, 1, 0, 2, 1, 2];
        pattern.forEach((p, i) => {
          const f = note(chord[p]! + 12 + (i === 5 ? 12 : 0));
          add(out, at + (beat * i) / 2, beat * 0.9, (t) => (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 3 * t) * Math.exp(-t * 14)) * Math.exp(-t * 7), 0.26, i % 2 ? 0.45 : -0.45, true);
        });
        const lp = chord.map(() => lowpass(1400));
        chord.forEach((n, i) => add(out, at, beat * 4, (t) => lp[i]!(saw(note(n))(t)), 0.07, (i - 1) * 0.4, true));
        for (let i = 0; i < 8; i++) {
          const f = note(chord[0]! - 12 + (i % 4 === 3 ? 12 : 0));
          add(out, at + (beat * i) / 2, beat * 0.42, (t) => (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 2 * t)) * Math.exp(-t * 4), 0.27, 0, true);
        }
        if (full) {
          for (let b = 0; b < 4; b++) kick(out, at + beat * b, 0.6);
          snare(out, at + beat, 0.26);
          snare(out, at + beat * 3, 0.26);
          for (let h = 0; h < 4; h++) hat(out, at + beat * (h + 0.5), 0.2, 0.25);
        } else for (let h = 0; h < 8; h++) hat(out, at + (beat * h) / 2, 0.08, -0.25);
      }, 0.18),
  },
  {
    id: 'music-late-drive',
    name: 'Late Drive',
    mood: 'synthwave, energy',
    render: () =>
      song(100, 16, [[-12, -9, -5], [-16, -12, -9], [-21, -17, -14], [-14, -10, -7]], (out, beat, bar, chord, at) => {
        const duck = (t: number) => Math.min(1, ((t / beat) % 1) * 2.2 + 0.15);
        chord.forEach((n, i) => {
          const f = lowpass(1100);
          add(out, at, beat * 4, (t) => f(saw(note(n))(t)) * duck(t), 0.17, (i - 1) * 0.6, true);
        });
        for (let i = 0; i < 16; i++) {
          const f = note(chord[i % 3]! + 12 + (i % 8 >= 4 ? 12 : 0));
          const lp = lowpass((t) => 4000 * Math.exp(-t * 12) + 500);
          if (bar >= 2) add(out, at + (beat * i) / 4, beat * 0.24, (t) => lp(saw(f)(t), t) * Math.exp(-t * 8), 0.14, i % 2 ? 0.5 : -0.5, true);
        }
        for (let i = 0; i < 8; i++) {
          const lp = lowpass(500);
          add(out, at + (beat * i) / 2, beat * 0.45, (t) => lp(saw(note(chord[0]! - 12))(t)), 0.34, 0, true);
        }
        if (bar >= 4) {
          for (let b = 0; b < 4; b++) kick(out, at + beat * b, 0.65);
          snare(out, at + beat, 0.34);
          snare(out, at + beat * 3, 0.34);
          for (let h = 0; h < 4; h++) hat(out, at + beat * (h + 0.5), 0.17, -0.3);
        }
      }, 0.25),
  },
  {
    id: 'music-open-sky',
    name: 'Open Sky',
    mood: 'ambient, documentary',
    render: () =>
      song(64, 8, [[-21, -14, -9, -5], [-17, -10, -5, -2], [-19, -12, -7, -3], [-14, -7, -2, 2]], (out, beat, bar, chord, at) => {
        chord.forEach((n, i) => {
          for (const detune of [-0.997, 1.003]) {
            const f = note(n + 12) * Math.abs(detune);
            const env = (t: number) => Math.min(1, t / 1.4) * Math.min(1, (beat * 5 - t) / 1.4);
            add(out, at, beat * 5, (t) => (Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * f * 2 * t) + 0.08 * Math.sin(TAU * f * 3 * t)) * env(t), 0.07, detune < 0 ? -0.6 : 0.6, true);
          }
          bell(out, at + beat * (i * 0.75 + (bar % 2) * 0.5), note(chord[(i + bar) % 4]! + 24), 0.8, 0.045, noise() * 0.6);
        });
        const root = note(chord[0]! - 12);
        add(out, at, beat * 4, (t) => Math.sin(TAU * root * t) * Math.min(1, t / 0.6) * Math.min(1, (beat * 4 - t) / 0.6), 0.2, 0, true);
      }, 0.5),
  },
];
