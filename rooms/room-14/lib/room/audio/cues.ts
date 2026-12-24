/* One-shot sounds: the tactile things in the room and the surprise cues. */
import * as make from "./buffers";
import type { Graph, Voice } from "./graph";
import { clamp, midiHz, rand } from "./util";

const now = (graph: Graph) => graph.ctx.currentTime + 0.004;
const pick = (n: number) => Math.floor(Math.random() * n);

/** Buffers worth rendering shortly after unlock, so the first use is instant. */
export const warmUp: [string, make.Builder][] = [
  ["switchOn", make.switchOn],
  ["switchOff", make.switchOff],
  ["tick", make.tick],
  ["button", make.button],
  ["bell", make.bell],
  ["glass", make.glass],
  ["door", make.door],
  ["page0", make.page(0)],
  ["page1", make.page(1)],
  ["bubbles0", make.bubbleCluster(0)],
  ["bubbles1", make.bubbleCluster(1)],
  ["creak0", make.creak(0)],
  ["creak1", make.creak(1)],
  ["creak2", make.creak(2)],
  ["heart", make.heart],
  ["thunk", make.thunk],
  ["glint", make.glint],
  ["ping", make.ping],
  ["needle", make.needle],
  ["crackle", make.crackle],
];

/** Celesta notes used by the chime, the gift and the farewell. */
export const chimeNotes = [69, 74, 76, 78, 79, 81, 83, 86, 88, 90, 91, 93, 95, 98];

/* ------------------------------------------------------------------ tactile */

export function switchClick(graph: Graph, on: boolean): void {
  const t = now(graph);
  const buffer = graph.sample(on ? "switchOn" : "switchOff", on ? make.switchOn : make.switchOff);
  const voice = graph.voice({ room: 0.16 });
  voice.play(buffer, t, { gain: on ? 0.34 : 0.3, rate: rand(0.98, 1.02) });
  voice.end(t + buffer.duration * 1.1);
}

export function buttonPress(graph: Graph): void {
  const t = now(graph);
  const voice = graph.voice({ room: 0.2 });
  voice.play(graph.sample("button", make.button), t, { gain: 0.5, rate: rand(0.98, 1.02) });
  voice.end(t + 1);
}

/** Struck in pairs, as ship's bells are. */
export function brassBell(graph: Graph, strokes: number): void {
  const count = clamp(Math.round(strokes) || 1, 1, 16);
  const buffer = graph.sample("bell", make.bell);
  const t = now(graph);
  const voice = graph.voice({ room: 0.3, ocean: 0.1 });
  let last = t;
  for (let i = 0; i < count; i++) {
    last = t + Math.floor(i / 2) * 1.12 + (i % 2) * 0.4;
    voice.play(buffer, last, { gain: (i % 2 ? 0.3 : 0.36) * rand(0.93, 1.05), rate: rand(0.999, 1.001) });
  }
  voice.end(last + buffer.duration + 0.2);
}

export function glassTap(graph: Graph): void {
  const t = now(graph);
  const voice = graph.voice({ room: 0.3, ocean: 0.14 });
  voice.play(graph.sample("glass", make.glass), t, { gain: 0.5, rate: rand(0.95, 1.05) });
  voice.end(t + 1.2);
}

export function doorKnock(graph: Graph): void {
  const t = now(graph);
  const voice = graph.voice({ room: 0.34 });
  voice.play(graph.sample("door", make.door), t, { gain: 0.55, rate: rand(0.97, 1.03) });
  voice.end(t + 2.6);
}

export function uiTick(graph: Graph): void {
  const t = now(graph);
  const voice = graph.voice();
  voice.play(graph.sample("tick", make.tick), t, { gain: 0.11, rate: rand(0.97, 1.03) });
  voice.end(t + 0.15);
}

export function pageTurn(graph: Graph): void {
  const t = now(graph);
  const i = pick(2);
  const voice = graph.voice({ room: 0.14 });
  voice.play(graph.sample(`page${i}`, make.page(i)), t, { gain: 0.24, rate: rand(0.93, 1.08) });
  voice.end(t + 1.1);
}

const bellNote = (graph: Graph, note: number) => graph.sample(`celesta${note}`, make.celesta(note));

export function confirmChime(graph: Graph): void {
  const t = now(graph);
  const voice = graph.voice({ room: 0.3, ocean: 0.12 });
  const notes: [number, number, number][] = [
    [79, 0, 0.1],
    [83, 0.1, 0.1],
    [86, 0.2, 0.12],
    [91, 0.33, 0.055],
  ];
  for (const [note, at, gain] of notes) voice.play(bellNote(graph, note), t + at, { gain });
  voice.end(t + 4.6);
}

export function errorTone(graph: Graph): void {
  const t = now(graph);
  const voice = graph.voice({ room: 0.18 });
  const soft = voice.filter("lowpass", 1100, 0.6);
  soft.connect(voice.input);
  [64, 60].forEach((note, i) => {
    const start = t + i * 0.17;
    const env = voice.gain(0);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(0.068, start + 0.015);
    env.gain.setTargetAtTime(0, start + 0.08, i ? 0.09 : 0.05);
    env.connect(soft);
    voice.osc("triangle", midiHz(note), start, start + 0.65).connect(env);
    voice.osc("sine", midiHz(note) * 1.006, start, start + 0.65).connect(env);
  });
  voice.end(t + 0.9);
}

export function bubbles(graph: Graph): void {
  const t = now(graph);
  const i = pick(2);
  const voice = graph.voice({ room: 0.22, ocean: 0.14 });
  voice.play(graph.sample(`bubbles${i}`, make.bubbleCluster(i)), t, { gain: 0.2, rate: rand(0.85, 1.15) });
  voice.end(t + 2.3);
}

/** `distance` 0 = right behind the panelling, 1 = somewhere far down the hull. */
export function hullCreak(graph: Graph, distance = 0): void {
  const t = now(graph);
  const i = pick(3);
  const buffer = graph.sample(`creak${i}`, make.creak(i));
  const voice = graph.voice({
    bus: distance > 0.5 ? "ambience" : "sfx",
    gain: 1 - distance * 0.88,
    pan: rand(-0.75, 0.75),
    room: 0.18,
    ocean: 0.3 + distance,
  });
  const rate = rand(0.82, 1.15);
  const tone = voice.filter("lowpass", 4200 - distance * 3100, 0.5);
  tone.connect(voice.input);
  voice.play(buffer, t, { gain: 0.36, rate, to: tone });
  voice.end(t + buffer.duration / rate + 0.3);
}

export function sonar(graph: Graph): void {
  const t = now(graph);
  const buffer = graph.sample("ping", make.ping);
  const voice = graph.voice({ bus: "ambience", ocean: 1.7, pan: rand(-0.7, 0.7) });
  const rate = rand(0.94, 1.04);
  voice.play(buffer, t, { gain: 0.021, rate });
  voice.play(buffer, t + 1.5, { gain: 0.008, rate: rate * 0.997 });
  voice.end(t + 1.5 + buffer.duration / rate + 0.2);
}

export function driftingBubbles(graph: Graph): void {
  const t = now(graph);
  const i = pick(2);
  const voice = graph.voice({ bus: "ambience", ocean: 0.5, pan: rand(-0.8, 0.8) });
  const tone = voice.filter("lowpass", 1400, 0.5);
  tone.connect(voice.input);
  voice.play(graph.sample(`bubbles${i}`, make.bubbleCluster(i)), t, {
    gain: 0.05,
    rate: rand(0.6, 1),
    to: tone,
  });
  voice.end(t + 3.2);
}

/** A few tiny lights answering each other outside. Only D, E and A. */
export function glimmer(graph: Graph): void {
  const t = now(graph);
  const buffer = graph.sample("glint", make.glint);
  const voice = graph.voice({ bus: "ambience", ocean: 1.3, pan: rand(-0.8, 0.8) });
  const steps = [0.669, 0.75, 1, 1.335, 1.498];
  const count = 2 + pick(3);
  let step = pick(2);
  let at = 0;
  for (let i = 0; i < count; i++) {
    voice.play(buffer, t + at, { gain: 0.012 * (1 - i * 0.17) * rand(0.7, 1), rate: steps[step] });
    step = Math.min(steps.length - 1, step + 1);
    at += rand(0.12, 0.32);
  }
  voice.end(t + at + 1.6);
}

/* ----------------------------------------------------------------- surprise */

/** Stuttering mains, arcing, then the hum of the generator dying away. */
export function powerFailure(graph: Graph): void {
  const t = now(graph);
  const voice = graph.voice({ room: 0.22 });
  const stop = t + 3.7;

  const buzz = voice.filter("bandpass", 850, 0.55);
  const gate = voice.gain(0);
  voice.chain(buzz, gate, voice.input);
  voice.osc("sawtooth", 100, t, t + 1.1).connect(buzz);
  voice.osc("square", 50.2, t, t + 1.1).connect(buzz);
  const arc = voice.filter("highpass", 3600, 0.8);
  const arcGate = voice.gain(0);
  voice.chain(voice.noise(graph.white, t, t + 1.1), arc, arcGate, voice.input);

  // [on, off, level]: the lamps fighting to stay alive.
  const stutter: [number, number, number][] = [
    [0, 0.09, 0.5],
    [0.15, 0.18, 0.35],
    [0.24, 0.43, 0.55],
    [0.52, 0.55, 0.3],
    [0.62, 0.66, 0.45],
    [0.71, 0.96, 0.4],
  ];
  const snap = graph.sample("switchOff", make.switchOff);
  for (const [on, off, level] of stutter) {
    gate.gain.setValueAtTime(0, t + on);
    gate.gain.linearRampToValueAtTime(level, t + on + 0.004);
    gate.gain.setValueAtTime(level * 0.8, t + off);
    gate.gain.linearRampToValueAtTime(0, t + off + 0.008);
    arcGate.gain.setValueAtTime(level * 0.55, t + on);
    arcGate.gain.setTargetAtTime(0, t + on + 0.002, 0.012);
    arcGate.gain.setValueAtTime(level * 0.3, t + off);
    arcGate.gain.setTargetAtTime(0, t + off + 0.002, 0.008);
    voice.play(snap, t + on, { gain: level * 0.34, rate: rand(1.1, 1.7) });
  }

  const thunk = graph.sample("thunk", make.thunk);
  voice.play(thunk, t + 0.96, { gain: 0.5, rate: 1.1 });

  // The generator winding down.
  const dying = voice.filter("lowpass", 1500, 2);
  dying.frequency.setValueAtTime(1500, t + 0.96);
  dying.frequency.exponentialRampToValueAtTime(120, t + 3.3);
  const fade = voice.gain(0);
  fade.gain.setValueAtTime(0, t + 0.96);
  fade.gain.linearRampToValueAtTime(0.3, t + 1.02);
  fade.gain.exponentialRampToValueAtTime(0.001, t + 3.5);
  voice.chain(dying, fade, voice.input);
  for (const [type, f] of [
    ["sawtooth", 100],
    ["sawtooth", 100.7],
    ["sine", 50],
  ] as const) {
    const osc = voice.osc(type, f, t + 0.96, stop);
    osc.frequency.setValueAtTime(f, t + 0.96);
    osc.frequency.exponentialRampToValueAtTime(f * 0.22, t + 3.4);
    osc.connect(dying);
  }

  const fan = voice.filter("bandpass", 1100, 1.6);
  fan.frequency.setValueAtTime(1100, t + 0.96);
  fan.frequency.exponentialRampToValueAtTime(90, t + 3.6);
  const fanGain = voice.gain(0);
  fanGain.gain.setValueAtTime(0, t + 0.9);
  fanGain.gain.linearRampToValueAtTime(0.32, t + 1.05);
  fanGain.gain.linearRampToValueAtTime(0, t + 3.6);
  voice.chain(voice.noise(graph.pink, t + 0.9, stop), fan, fanGain, voice.input);

  voice.play(thunk, t + 3.35, { gain: 0.24, rate: 0.72 });
  voice.end(t + 4.6);
}

/** Sub-bass for `seconds`, with enough harmonics to be felt on a laptop. */
export function rumble(graph: Graph, seconds: number, intensity: number): void {
  const length = clamp(seconds || 0, 0.3, 120);
  const level = clamp(intensity || 0, 0, 1.4);
  if (level <= 0) return;
  const t = now(graph);
  const end = t + length;
  const attack = Math.min(1.1, length * 0.25);
  const release = Math.min(2.5, length * 0.4);

  const voice = graph.voice({ ocean: 0.12 });
  const env = voice.gain(0);
  env.gain.setValueAtTime(0, t);
  // Steeper than linear, so a distant rumble stays distant and the big one lands.
  const top = 0.47 * Math.pow(level, 1.4);
  env.gain.linearRampToValueAtTime(top, t + attack);
  env.gain.setValueAtTime(top, Math.max(t + attack, end - release));
  env.gain.linearRampToValueAtTime(0, end);
  env.connect(voice.input);
  const stop = end + 0.1;

  const layer = (source: AudioNode, gain: number, ...filters: AudioNode[]) => {
    voice.chain(source, ...filters, voice.gain(gain), env);
  };
  layer(voice.osc("sine", 31, t, stop), 0.26);
  layer(voice.osc("sine", 36.7, t, stop), 0.2);
  // Harmonics of the same notes: the ear fills in the missing fundamental.
  layer(voice.osc("sawtooth", 31.15, t, stop), 0.26, voice.filter("lowpass", 260, 0.8));
  layer(voice.osc("sawtooth", 55, t, stop), 0.14, voice.filter("lowpass", 320, 0.8));
  layer(voice.noise(graph.brown, t, stop), 0.9, voice.filter("lowpass", 80, 0.9));

  // Odd harmonics up to a few hundred hertz, for laptop speakers.
  const drive = new Float32Array(1025);
  for (let i = 0; i < drive.length; i++) drive[i] = Math.tanh((i / 512 - 1) * 7);
  layer(voice.osc("sine", 36.7, t, stop), 0.17, voice.shaper(drive), voice.filter("highpass", 100, 0.7), voice.filter("lowpass", 420, 0.7));

  const grind = voice.gain(0.8);
  grind.connect(env);
  voice.lfo(6.3, 0.35, grind.gain, t, stop);
  voice.lfo(9.7, 0.25, grind.gain, t, stop);
  voice.chain(voice.noise(graph.pink, t, stop), voice.filter("bandpass", 185, 0.8), voice.gain(1.5), grind);
  voice.chain(voice.noise(graph.pink, t, stop), voice.filter("bandpass", 390, 1.2), voice.gain(0.55), grind);

  // Loose brass and glassware starting to chatter.
  if (level > 0.35) {
    const clink = graph.sample("switchOn", make.switchOn);
    const glass = graph.sample("glint", make.glint);
    const count = Math.min(90, Math.floor(length * 7 * level));
    for (let i = 0; i < count; i++) {
      const at = t + attack * 0.6 + Math.random() * Math.max(0.1, length - attack - release * 0.6);
      voice.play(Math.random() < 0.7 ? clink : glass, at, {
        gain: level * rand(0.008, 0.035),
        rate: rand(0.45, 1.1),
        pan: rand(-0.9, 0.9),
      });
    }
  }
  voice.end(end + 1.2);
}

/** Slow, huge heartbeat. */
export function heartbeat(graph: Graph, beats: number): void {
  const count = clamp(Math.round(beats) || 0, 0, 64);
  if (!count) return;
  const buffer = graph.sample("heart", make.heart);
  const t = now(graph);
  const voice = graph.voice({ ocean: 0.14 });
  const interval = 1.55;
  for (let i = 0; i < count; i++) voice.play(buffer, t + i * interval, { gain: 0.66 });
  voice.end(t + count * interval + 1.5);
}

function padTone(voice: Voice, to: AudioNode, note: number, start: number, peak: number, attack: number, hold: number, release: number): void {
  const env = voice.gain(0);
  env.gain.setValueAtTime(0, start);
  env.gain.linearRampToValueAtTime(peak, start + attack);
  env.gain.setValueAtTime(peak, start + attack + hold);
  env.gain.linearRampToValueAtTime(0, start + attack + hold + release);
  env.connect(to);
  for (const cents of [-6, 6]) {
    const osc = voice.osc("triangle", midiHz(note), start, start + attack + hold + release + 0.05);
    osc.detune.value = cents;
    osc.connect(env);
  }
}

/** The lid of an enormous eye sliding open: a swell of water, light and depth. */
export function eyeOpen(graph: Graph): void {
  const t = now(graph);
  const peak = t + 2.9;
  const end = t + 6.6;
  const voice = graph.voice({ ocean: 0.6 });

  const low = voice.gain(0);
  low.gain.setValueAtTime(0, t);
  low.gain.linearRampToValueAtTime(0.1, t + 1.2);
  low.gain.linearRampToValueAtTime(0.24, peak);
  low.gain.setTargetAtTime(0, peak + 0.4, 0.85);
  low.connect(voice.input);
  for (const [f, g] of [
    [36.7, 1],
    [55.1, 0.7],
    [73.4, 0.6],
    [110.3, 0.3],
  ]) {
    voice.chain(voice.osc("sine", f, t, end), voice.gain(g), low);
  }
  const bloom = voice.filter("lowpass", 120, 2.5);
  bloom.frequency.setValueAtTime(120, t);
  bloom.frequency.exponentialRampToValueAtTime(1100, peak);
  bloom.frequency.exponentialRampToValueAtTime(160, end);
  voice.chain(voice.osc("sawtooth", 73.6, t, end), bloom, voice.gain(0.55), low);
  voice.chain(voice.osc("sawtooth", 110, t, end), bloom);

  // Shimmer: a D chord with its ninth and eleventh, each partial flickering.
  const shimmer = [587.3, 880, 1174.7, 1318.5, 1568, 1760, 2349.3, 2637, 3520];
  shimmer.forEach((f, i) => {
    const env = voice.gain(0);
    const top = 0.034 / (1 + i * 0.16);
    const arrive = t + 0.5 + i * 0.2;
    env.gain.setValueAtTime(0, t);
    env.gain.setValueAtTime(0, arrive);
    env.gain.linearRampToValueAtTime(top, Math.max(arrive + 0.6, peak));
    env.gain.setTargetAtTime(0, peak + 0.5 + i * 0.08, 0.7);
    const flicker = voice.gain(0.6);
    voice.lfo(rand(3, 7.5), 0.4, flicker.gain, t, end);
    voice.chain(env, flicker, voice.panner(((i % 2 ? 1 : -1) * (i + 1)) / 11), voice.input);
    for (const spread of [0.998, 1.002]) {
      const osc = voice.osc("sine", f * spread, arrive, end);
      osc.frequency.setValueAtTime(f * spread * 0.982, arrive);
      osc.frequency.exponentialRampToValueAtTime(f * spread, peak + 0.3);
      osc.connect(env);
    }
  });

  const rush = voice.filter("bandpass", 180, 1.8);
  rush.frequency.setValueAtTime(180, t);
  rush.frequency.exponentialRampToValueAtTime(3200, peak);
  rush.frequency.exponentialRampToValueAtTime(500, end);
  const rushGain = voice.gain(0);
  rushGain.gain.setValueAtTime(0, t);
  rushGain.gain.linearRampToValueAtTime(0.32, peak);
  rushGain.gain.setTargetAtTime(0, peak + 0.05, 0.5);
  voice.chain(voice.noise(graph.pink, t, end), rush, rushGain, voice.input);

  voice.play(graph.sample("thunk", make.thunk), peak, { gain: 0.34, rate: 0.62 });
  voice.end(end + 0.3);
}

/** About four seconds of small, delicate light. */
export function gift(graph: Graph): void {
  const t = now(graph);
  const voice = graph.voice({ gain: 1.05, room: 0.3, ocean: 0.45 });
  // D major pentatonic, climbing unevenly, then a chord that hangs in the air.
  const run = [74, 78, 81, 83, 86, 88, 90, 93, 95, 98];
  let at = 0;
  run.forEach((note, i) => {
    voice.play(bellNote(graph, note), t + at, { gain: 0.07 + i * 0.005, pan: (i % 2 ? 0.45 : -0.45) * (i / 10) });
    at += rand(0.11, 0.19) + (i === 3 || i === 6 ? 0.16 : 0);
  });
  [86, 90, 93].forEach((note, i) => {
    voice.play(bellNote(graph, note), t + 2.35 + i * 0.035, { gain: 0.1, pan: (i - 1) * 0.35 });
  });
  const glint = graph.sample("glint", make.glint);
  const tones = [0.669, 0.75, 1, 1.122, 1.335, 1.498, 2];
  for (let i = 0; i < 34; i++) {
    const x = i / 34;
    voice.play(glint, t + 0.3 + x * 3.3 + rand(-0.06, 0.06), {
      gain: 0.028 * Math.sin(Math.PI * (0.1 + x * 0.85)) * rand(0.5, 1),
      rate: tones[pick(tones.length)],
      pan: rand(-0.9, 0.9),
    });
  }
  const halo = voice.gain(1);
  halo.connect(voice.input);
  padTone(voice, halo, 74, t + 0.4, 0.015, 1.6, 0.5, 1.6);
  padTone(voice, halo, 81, t + 0.8, 0.011, 1.4, 0.4, 1.6);
  voice.end(t + 6);
}

/** The goodbye: a warm resolution while something very large drifts off. */
export function farewell(graph: Graph): void {
  const t = now(graph);
  const voice = graph.voice({ gain: 0.62, room: 0.2, ocean: 0.55 });
  const warm = voice.filter("lowpass", 1000, 0.6);
  warm.connect(voice.input);
  // D add9, spread wide.
  const chord: [number, number][] = [
    [38, 0.085],
    [45, 0.06],
    [54, 0.045],
    [57, 0.035],
    [64, 0.032],
    [69, 0.024],
  ];
  chord.forEach(([note, level], i) => padTone(voice, warm, note, t + i * 0.16, level, 2, 2.2, 3.6));

  const notes: [number, number, number][] = [
    [81, 0.9, 0.11],
    [78, 1.95, 0.1],
    [76, 3.05, 0.095],
    [74, 4.4, 0.11],
    [69, 4.45, 0.07],
    [86, 5.9, 0.05],
  ];
  for (const [note, at, gain] of notes) voice.play(bellNote(graph, note), t + at, { gain });

  const wake = voice.filter("lowpass", 700, 0.8);
  wake.frequency.setValueAtTime(700, t);
  wake.frequency.exponentialRampToValueAtTime(110, t + 8);
  const wakeGain = voice.gain(0);
  wakeGain.gain.setValueAtTime(0, t);
  wakeGain.gain.linearRampToValueAtTime(0.19, t + 2.4);
  wakeGain.gain.linearRampToValueAtTime(0, t + 8.2);
  const away = voice.panner(0);
  away.pan.setValueAtTime(0, t + 1.5);
  away.pan.linearRampToValueAtTime(0.85, t + 8.2);
  voice.chain(voice.noise(graph.pink, t, t + 8.3), wake, wakeGain, away, voice.input);

  voice.play(graph.sample("bubbles1", make.bubbleCluster(1)), t + 4.9, { gain: 0.05, rate: 0.8, pan: 0.5 });
  voice.end(t + 10);
}
