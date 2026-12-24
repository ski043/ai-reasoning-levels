/*
 * The neighbour's voice. Each call is a small vocal synthesiser: a harmonically
 * rich source (two detuned oscillators), frequency modulation an octave below
 * for the throat growl, two gliding formants that move like vowels, a sub
 * octave, breath noise, and long echoes off the trench walls.
 */
import type { Graph, Voice } from "./graph";
import { curve, rand, valueAt, type Point } from "./util";

interface Call {
  /** Start, seconds after the song begins. */
  at: number;
  dur: number;
  /** All points are [seconds from the start of this call, value]. */
  pitch: Point[];
  amp: Point[];
  f1: Point[];
  f2: Point[];
  /** Cut-off of the final low-pass: how close and open it sounds. */
  bright: Point[];
  /** Depth of the throat modulation. */
  growl?: Point[];
  vibRate: number;
  /** Vibrato depth as a fraction of the pitch. */
  vib: Point[];
  sub: number;
  breath: number;
  level: number;
  pan: number;
}

const waves = new WeakMap<BaseAudioContext, PeriodicWave>();

function throat(ctx: BaseAudioContext): PeriodicWave {
  let wave = waves.get(ctx);
  if (!wave) {
    const real = new Float32Array(32);
    const imag = new Float32Array(32);
    for (let n = 1; n < 32; n++) {
      imag[n] = (1 / Math.pow(n, 1.25)) * (1 + 0.7 * Math.exp(-Math.pow(n - 3, 2) / 5));
    }
    wave = ctx.createPeriodicWave(real, imag);
    waves.set(ctx, wave);
  }
  return wave;
}

function sing(voice: Voice, call: Call, start: number): void {
  const ctx = voice.ctx;
  const t = start + call.at;
  const { dur } = call;
  const stop = t + dur + 0.05;
  // A little slow drift keeps the pitch alive.
  const p1 = rand(0, 6);
  const p2 = rand(0, 6);
  const pitch = (x: number) =>
    valueAt(call.pitch, x) * (1 + 0.006 * Math.sin(x * 5.3 + p1) + 0.004 * Math.sin(x * 11.7 + p2));
  const amp = (x: number) => (x >= dur - 0.02 ? 0 : valueAt(call.amp, x));
  const automate = (param: AudioParam, fn: (x: number) => number) => {
    // Setting `.value` left an event at "now". After a long frame "now" may lie
    // inside the curve, which would make setValueCurveAtTime throw.
    param.cancelScheduledValues(0);
    param.setValueCurveAtTime(curve(dur, fn), t, dur);
  };

  const source = voice.gain(0.5);
  const wave = throat(ctx);
  const oscillators = [-7, 8].map((cents) => {
    const osc = voice.osc(wave, pitch(0), t, stop);
    osc.detune.value = cents;
    automate(osc.frequency, pitch);
    osc.connect(source);
    return osc;
  });

  const vibrato = voice.osc("sine", call.vibRate, t, stop);
  const vibratoDepth = voice.gain(0);
  automate(vibratoDepth.gain, (x) => valueAt(call.vib, x) * pitch(x));
  vibrato.connect(vibratoDepth);
  for (const osc of oscillators) vibratoDepth.connect(osc.frequency);

  const growl = call.growl;
  if (growl) {
    const mod = voice.osc("sine", pitch(0) * 0.5, t, stop);
    automate(mod.frequency, (x) => pitch(x) * 0.502);
    const depth = voice.gain(0);
    automate(depth.gain, (x) => valueAt(growl, x) * pitch(x) * 0.55);
    mod.connect(depth);
    for (const osc of oscillators) depth.connect(osc.frequency);
    // The same throat also pulses in loudness.
    voice.lfo(rand(7, 9), 0.09, source.gain, t, stop);
  }

  const body = voice.gain(1);
  const formant = (points: Point[], q: number, level: number) => {
    const filter = voice.filter("bandpass", points[0][1], q);
    automate(filter.frequency, (x) => valueAt(points, x));
    voice.chain(source, filter, voice.gain(level), body);
  };
  formant(call.f1, 3.2, 1.5);
  formant(call.f2, 5, 1.1);
  formant([[0, 2500]], 6, 0.3);
  const chest = voice.filter("lowpass", pitch(0) * 2.2, 0.7);
  automate(chest.frequency, (x) => pitch(x) * 2.2);
  voice.chain(source, chest, voice.gain(0.55), body);

  const tone = voice.filter("lowpass", call.bright[0][1], 0.6);
  automate(tone.frequency, (x) => valueAt(call.bright, x));
  const envelope = voice.gain(0);
  automate(envelope.gain, (x) => amp(x) * call.level);
  const out = voice.panner(call.pan);
  voice.chain(body, tone, envelope, out, voice.input);

  if (call.sub > 0) {
    const sub = voice.osc("sine", pitch(0) * 0.5, t, stop);
    automate(sub.frequency, (x) => pitch(x) * 0.5);
    const g = voice.gain(0);
    automate(g.gain, (x) => amp(x) * call.sub * call.level);
    voice.chain(sub, g, out);
  }

  if (call.breath > 0) {
    const hiss = voice.filter("bandpass", pitch(0) * 5, 3.5);
    automate(hiss.frequency, (x) => pitch(x) * 5);
    const g = voice.gain(0);
    automate(g.gain, (x) => Math.pow(amp(x), 1.5) * call.breath * call.level);
    voice.chain(voice.noise(voice.graph.pink, t, stop), hiss, g, out);
  }
}

/** The call bouncing back and forth between the walls of the trench, until `end`. */
function echoes(voice: Voice, time: number, feedback: number, level: number, end: number): void {
  const bus = voice.graph.buses.sfx;
  const delay = voice.delay(time);
  const damp = voice.filter("lowpass", 1300, 0.5);
  const back = voice.gain(feedback);
  const out = voice.gain(level);
  // Die away before the voice is disconnected, and with it when it is replaced.
  out.gain.setValueAtTime(level, end - 1.2);
  out.gain.linearRampToValueAtTime(0, end);
  voice.outlet(out);
  voice.chain(voice.input, delay, damp, back, delay);
  voice.chain(damp, out, voice.panner(0.55), bus.dry);
  voice.chain(out, voice.gain(0.6), bus.ocean);
}

const songs: Call[][] = [
  // 0: far away, the first answer. Two rising questions.
  [
    {
      at: 0,
      dur: 2.9,
      pitch: [[0, 136], [0.5, 147], [1.7, 220], [2.3, 196], [2.9, 174.6]],
      amp: [[0, 0], [0.7, 0.6], [1.7, 0.85], [2.4, 0.5], [2.9, 0]],
      f1: [[0, 320], [1.7, 500], [2.9, 340]],
      f2: [[0, 720], [1.7, 1050], [2.9, 760]],
      bright: [[0, 600], [1.7, 1400], [2.9, 600]],
      vibRate: 4.4,
      vib: [[0, 0], [1.2, 0.004], [2.9, 0.016]],
      sub: 0.18,
      breath: 0.05,
      level: 0.85,
      pan: -0.15,
    },
    {
      at: 3.0,
      dur: 3.7,
      pitch: [[0, 185], [0.35, 196], [1.1, 330], [1.6, 293.7], [2.4, 220], [3.7, 146.8]],
      amp: [[0, 0], [0.35, 0.55], [1.15, 1], [2.1, 0.7], [3.7, 0]],
      f1: [[0, 340], [1.1, 640], [3.7, 300]],
      f2: [[0, 820], [1.1, 1250], [3.7, 680]],
      bright: [[0, 800], [1.1, 1800], [3.7, 500]],
      vibRate: 4.8,
      vib: [[0, 0.002], [1.4, 0.008], [2.6, 0.022], [3.7, 0.012]],
      sub: 0.18,
      breath: 0.05,
      level: 1,
      pan: 0.1,
    },
  ],
  // 1: right outside the glass. A groan from the floor of the sea that soars and falls.
  [
    {
      at: 0,
      dur: 7.4,
      pitch: [[0, 55], [0.7, 65.4], [1.4, 73.4], [1.9, 110], [2.7, 277], [3.1, 293.7], [3.8, 262], [4.6, 174.6], [5.7, 98], [7.4, 55]],
      amp: [[0, 0], [0.5, 0.16], [1.3, 0.3], [1.9, 0.28], [2.8, 1], [3.6, 0.92], [4.5, 0.45], [5.8, 0.24], [7.4, 0]],
      f1: [[0, 230], [1.4, 380], [2.7, 720], [3.8, 650], [5.4, 370], [7.4, 250]],
      f2: [[0, 560], [1.4, 800], [2.7, 1180], [3.8, 1080], [5.4, 800], [7.4, 560]],
      bright: [[0, 600], [1.4, 1100], [2.8, 4200], [4.2, 2600], [7.4, 500]],
      growl: [[0, 1], [1.4, 0.75], [2.4, 0.12], [4, 0.08], [5.6, 0.55], [7.4, 1]],
      vibRate: 5,
      vib: [[0, 0], [2.5, 0.003], [3.4, 0.022], [4.8, 0.014], [7.4, 0.004]],
      sub: 0.55,
      breath: 0.1,
      level: 1,
      pan: -0.12,
    },
    {
      // A second throat, a fifth above, joins at the summit.
      at: 2,
      dur: 3.6,
      pitch: [[0, 220], [0.7, 415], [1.1, 440], [1.9, 392], [2.7, 330], [3.6, 220]],
      amp: [[0, 0], [0.8, 0.6], [1.3, 0.75], [2.4, 0.35], [3.6, 0]],
      f1: [[0, 500], [1.1, 800], [3.6, 420]],
      f2: [[0, 900], [1.1, 1450], [3.6, 850]],
      bright: [[0, 1500], [1.1, 4000], [3.6, 900]],
      vibRate: 5.4,
      vib: [[0, 0], [1.1, 0.008], [2.3, 0.02], [3.6, 0.01]],
      sub: 0,
      breath: 0.12,
      level: 0.6,
      pan: 0.45,
    },
    {
      // Sub foundation.
      at: 0.15,
      dur: 3.6,
      pitch: [[0, 36.7], [1.6, 41.2], [3.6, 36.7]],
      amp: [[0, 0], [0.5, 1], [2.4, 0.7], [3.6, 0]],
      f1: [[0, 150], [3.6, 170]],
      f2: [[0, 340], [3.6, 300]],
      bright: [[0, 420], [3.6, 320]],
      growl: [[0, 1.3], [3.6, 1.1]],
      vibRate: 3,
      vib: [[0, 0], [3.6, 0.01]],
      sub: 0.3,
      breath: 0,
      level: 0.3,
      pan: 0.2,
    },
  ],
  // 2: the goodbye. Soft sighs that end on an upward, open note.
  [
    {
      at: 0,
      dur: 2.4,
      pitch: [[0, 294], [0.75, 392], [1.25, 396], [2.4, 330]],
      amp: [[0, 0], [0.7, 0.8], [1.4, 0.75], [2.4, 0]],
      f1: [[0, 380], [0.9, 560], [2.4, 400]],
      f2: [[0, 850], [0.9, 1100], [2.4, 800]],
      bright: [[0, 1100], [0.9, 2100], [2.4, 900]],
      vibRate: 4.3,
      vib: [[0, 0], [1, 0.005], [2.4, 0.014]],
      sub: 0.14,
      breath: 0.07,
      level: 0.85,
      pan: -0.2,
    },
    {
      at: 2.1,
      dur: 2.6,
      pitch: [[0, 330], [0.8, 440], [1.35, 440], [2.6, 294]],
      amp: [[0, 0], [0.8, 0.9], [1.6, 0.7], [2.6, 0]],
      f1: [[0, 400], [0.9, 620], [2.6, 360]],
      f2: [[0, 880], [0.9, 1200], [2.6, 780]],
      bright: [[0, 1100], [0.9, 2400], [2.6, 800]],
      vibRate: 4.6,
      vib: [[0, 0.002], [1.2, 0.01], [2.6, 0.016]],
      sub: 0.14,
      breath: 0.07,
      level: 0.95,
      pan: 0.2,
    },
    {
      at: 4.35,
      dur: 3.2,
      pitch: [[0, 220], [0.5, 220], [1.6, 329], [2.3, 328], [3.2, 330]],
      amp: [[0, 0], [0.6, 0.65], [1.7, 0.85], [3.2, 0]],
      f1: [[0, 340], [1.6, 520], [3.2, 380]],
      f2: [[0, 760], [1.6, 1000], [3.2, 800]],
      bright: [[0, 900], [1.6, 1900], [3.2, 700]],
      vibRate: 4.1,
      vib: [[0, 0], [1.6, 0.006], [3.2, 0.012]],
      sub: 0.16,
      breath: 0.05,
      level: 0.9,
      pan: 0,
    },
    {
      // A quiet lower voice under the last note.
      at: 4.9,
      dur: 2.8,
      pitch: [[0, 208], [0.8, 220], [2.8, 220]],
      amp: [[0, 0], [1.1, 0.5], [2.8, 0]],
      f1: [[0, 330], [2.8, 360]],
      f2: [[0, 700], [2.8, 720]],
      bright: [[0, 900], [2.8, 600]],
      vibRate: 3.8,
      vib: [[0, 0], [2.8, 0.008]],
      sub: 0.2,
      breath: 0,
      level: 0.55,
      pan: 0.35,
    },
  ],
];

const mixes = [
  // Distance = little direct sound, a lot of water.
  { gain: 0.1, ocean: 1.3, echoTime: 0.92, feedback: 0.4, echoLevel: 0.4 },
  { gain: 0.6, ocean: 0.26, echoTime: 0.74, feedback: 0.3, echoLevel: 0.17 },
  { gain: 0.4, ocean: 0.44, echoTime: 0.83, feedback: 0.34, echoLevel: 0.2 },
];

export function whaleSong(graph: Graph, variant: 0 | 1 | 2): void {
  const calls = songs[variant] ?? songs[0];
  const mix = mixes[variant] ?? mixes[0];
  const voice = graph.voice({ gain: mix.gain, ocean: mix.ocean });
  const start = graph.ctx.currentTime + 0.06;
  for (const call of calls) sing(voice, call, start);
  const end = start + Math.max(...calls.map((c) => c.at + c.dur)) + 5;
  echoes(voice, mix.echoTime, mix.feedback, mix.echoLevel, end);
  voice.end(end);
}

/** Now and then somebody very far away is singing. Part of the ambience. */
export function distantWhale(graph: Graph): void {
  const voice = graph.voice({ bus: "ambience", gain: 0.03, ocean: 1.6, pan: rand(-0.8, 0.8) });
  const start = graph.ctx.currentTime + 0.06;
  const base = rand(120, 230);
  const up = rand(1.2, 1.7);
  const dur = rand(2.6, 4.2);
  sing(
    voice,
    {
      at: 0,
      dur,
      pitch: [[0, base], [dur * rand(0.3, 0.55), base * up], [dur * 0.7, base * up * rand(0.85, 1)], [dur, base * rand(0.7, 1.1)]],
      amp: [[0, 0], [dur * 0.35, 1], [dur * 0.65, 0.6], [dur, 0]],
      f1: [[0, 330], [dur * 0.5, rand(450, 650)], [dur, 320]],
      f2: [[0, 750], [dur * 0.5, rand(950, 1250)], [dur, 750]],
      bright: [[0, 500], [dur * 0.5, 1100], [dur, 450]],
      vibRate: rand(3.8, 5.2),
      vib: [[0, 0], [dur, 0.018]],
      sub: 0.12,
      breath: 0,
      level: 1,
      pan: 0,
    },
    start,
  );
  voice.end(start + dur + 0.2);
}
