/*
 * The room tone 3,812 m down: pressure drone, slow water, faint ventilation,
 * a warm layer for lamps on, a wide cold one for lamps off, and now and then
 * something happening outside. Everything pitched sits on D, A and E, so it
 * never clashes with the gramophone or the whale.
 */
import { driftingBubbles, glimmer, hullCreak, sonar } from "./cues";
import type { Graph, Voice } from "./graph";
import { distantWhale } from "./whale";
import { lerp, rand } from "./util";

type Timers = Record<"creak" | "bubbles" | "ping" | "whale" | "glimmer", number>;

export class Ambience {
  private readonly voice: Voice;
  private readonly drone: GainNode;
  private readonly water: GainNode;
  private readonly vent: GainNode;
  private readonly warm: GainNode;
  private readonly open: GainNode;
  private readonly send: GainNode;
  private darkness = -1;
  private readonly timers: Timers = {
    creak: rand(9, 18),
    bubbles: rand(4, 9),
    ping: rand(17, 30),
    whale: rand(22, 40),
    glimmer: 1.5,
  };

  constructor(private readonly graph: Graph, darkness: number) {
    const voice = graph.voice({ bus: "ambience" });
    this.voice = voice;
    const t = graph.ctx.currentTime;
    const { pink, brown, white } = graph;

    const master = voice.gain(0);
    master.gain.setValueAtTime(0, t);
    master.gain.linearRampToValueAtTime(1, t + 2.5);
    master.connect(voice.input);
    this.send = voice.gain(0.2);
    voice.chain(master, this.send, graph.buses.ambience.ocean);

    const layer = () => {
      const g = voice.gain(1);
      g.connect(master);
      return g;
    };
    this.drone = layer();
    this.water = layer();
    this.vent = layer();
    this.warm = layer();
    this.open = layer();

    const tone = (to: AudioNode, f: number, level: number, type: OscillatorType = "sine", pan = 0) => {
      const g = voice.gain(level);
      voice.osc(type, f, t).connect(g);
      if (pan) voice.chain(g, voice.panner(pan), to);
      else g.connect(to);
      return g;
    };
    /** A breathing chord note: two close sines that shimmer, not a test tone. */
    const note = (to: AudioNode, f: number, level: number, pan: number, rate: number, depth: number) => {
      const g = voice.gain(level);
      voice.chain(voice.osc("sine", f, t), voice.gain(0.64), g);
      voice.chain(voice.osc("sine", f * 1.0033, t), voice.gain(0.36), g);
      voice.chain(g, voice.panner(pan), to);
      voice.lfo(rate, level * depth, g.gain, t);
    };
    /** Filtered looping noise with a slow swell. */
    const bed = (
      to: AudioNode,
      buffer: AudioBuffer,
      type: BiquadFilterType,
      f: number,
      q: number,
      level: number,
      pan: number,
      sweep?: [number, number],
      swell?: [number, number],
    ) => {
      const filter = voice.filter(type, f, q);
      const g = voice.gain(level);
      voice.chain(voice.noise(buffer, t, undefined, rand(0.9, 1.1)), filter, g, voice.panner(pan), to);
      if (sweep) voice.lfo(sweep[0], sweep[1], filter.frequency, t);
      if (swell) voice.lfo(swell[0], level * swell[1], g.gain, t);
    };

    // Pressure: two nearly equal sines that beat slowly, and harmonics for small speakers.
    tone(this.drone, 36.71, 0.016);
    tone(this.drone, 37.02, 0.01);
    tone(this.drone, 55, 0.007);
    const second = tone(this.drone, 73.5, 0.0075, "triangle", -0.3);
    voice.lfo(0.061, 0.004, second.gain, t);
    const third = tone(this.drone, 110.2, 0.0034, "sine", 0.3);
    voice.lfo(0.043, 0.0024, third.gain, t);
    bed(this.drone, brown, "lowpass", 115, 0.7, 0.05, 0);

    // Water moving around the hull.
    bed(this.water, pink, "bandpass", 310, 0.7, 0.03, -0.55, [0.071, 130], [0.113, 0.7]);
    bed(this.water, pink, "bandpass", 640, 1.4, 0.019, 0.6, [0.053, 260], [0.087, 0.8]);
    bed(this.water, brown, "lowpass", 390, 0.6, 0.035, 0.25, [0.039, 140], [0.067, 0.6]);

    // Ventilation: a breath of air and the faint note of the duct.
    bed(this.vent, white, "bandpass", 1500, 0.8, 0.0046, 0.4, undefined, [0.21, 0.12]);
    bed(this.vent, white, "bandpass", 220, 14, 0.016, 0.45, undefined, [0.17, 0.2]);

    // Lamps on: a soft, close chord and the filaments.
    const warm = voice.filter("lowpass", 700, 0.5);
    warm.connect(this.warm);
    const chord: [number, number, number, number][] = [
      [146.83, 0.0062, -0.4, 0.049],
      [220, 0.0042, 0.4, 0.037],
      [329.63, 0.0024, 0, 0.059],
    ];
    for (const [f, level, pan, rate] of chord) note(warm, f, level, pan, rate, 0.6);
    tone(this.warm, 100, 0.0018);
    tone(this.warm, 200.3, 0.0007);

    // Lamps off: deeper below, wider above.
    tone(this.open, 27.5, 0.012);
    const open: [number, number, number, number][] = [
      [220, 0.0036, -0.7, 0.031],
      [329.63, 0.0026, 0.7, 0.047],
      [440, 0.0012, -0.2, 0.023],
    ];
    for (const [f, level, pan, rate] of open) note(this.open, f, level, pan, rate, 0.85);
    bed(this.open, pink, "bandpass", 2450, 9, 0.011, -0.8, [0.029, 420], [0.073, 0.85]);
    bed(this.open, pink, "bandpass", 3700, 11, 0.008, 0.8, [0.041, 600], [0.059, 0.85]);

    this.setDarkness(darkness, true);
  }

  setDarkness(darkness: number, immediate = false): void {
    // Called every frame during transitions: only schedule real changes.
    if (!immediate && Math.abs(darkness - this.darkness) < 0.01 && darkness !== 0 && darkness !== 1) return;
    if (!immediate && darkness === this.darkness) return;
    this.darkness = darkness;
    const now = this.graph.ctx.currentTime;
    const set = (node: GainNode, value: number) => {
      if (immediate) node.gain.value = value;
      else node.gain.setTargetAtTime(value, now, 0.8);
    };
    set(this.drone, lerp(0.85, 1.2, darkness));
    set(this.water, lerp(0.85, 1.2, darkness));
    set(this.vent, lerp(1, 0.3, darkness));
    set(this.warm, 1 - darkness);
    set(this.open, darkness);
    set(this.send, lerp(0.16, 0.6, darkness));
  }

  /** Random events. `dt` in seconds. */
  update(dt: number): void {
    const step = Math.min(0.25, Math.max(0, dt || 0));
    const dark = Math.max(0, this.darkness);
    const timers = this.timers;
    timers.creak -= step;
    timers.bubbles -= step;
    timers.ping -= step;
    timers.whale -= step * (1 + dark * 1.2);
    // With the lamps out the deep sparkles; the first one comes soon after.
    timers.glimmer = dark > 0.6 ? timers.glimmer - step : 1.5;
    if (timers.glimmer <= 0) {
      timers.glimmer = rand(3, 9);
      glimmer(this.graph);
    }
    if (timers.creak <= 0) {
      timers.creak = rand(20, 46);
      hullCreak(this.graph, rand(0.7, 0.95));
    } else if (timers.bubbles <= 0) {
      timers.bubbles = rand(13, 32);
      driftingBubbles(this.graph);
    } else if (timers.ping <= 0) {
      timers.ping = rand(36, 80);
      sonar(this.graph);
    } else if (timers.whale <= 0) {
      timers.whale = rand(55, 110);
      distantWhale(this.graph);
    }
  }

  dispose(): void {
    this.voice.dispose();
  }
}
