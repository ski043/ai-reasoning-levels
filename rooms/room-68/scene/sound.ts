import type { Vector3 } from "three";
import type { Ground } from "./plan";
import { type Burst, type Player, type Tone, bell, hiss, pitch, pluck, roomEcho } from "./instruments";
import { type Cue, RATE } from "./score";
import { random } from "./random";
import { type Mode, END, REST, RETURN_SECONDS, easeInOut } from "./time";

/** The record, as far as anyone has ever pushed it: the start of a well-known song. */
const RECORD = [60, 65, 65, 65, 69, 67, 65, 67, 69, 65, 65, 69, 72, 74];

/** Plays instruments through the browser's own audio, at once. */
class Live implements Player {
  constructor(private readonly context: AudioContext, private readonly dry: AudioNode, private readonly wet: AudioNode, private readonly noise: AudioBuffer) {}

  tone(time: number, { frequency, to, glide = 1, level, attack, lasts, pan, wet }: Tone): void {
    const o = this.context.createOscillator();
    o.frequency.setValueAtTime(frequency, time);
    if (to) o.frequency.exponentialRampToValueAtTime(to, time + glide);
    this.shape(o, time, level, attack, lasts, pan, wet);
    o.start(time);
    o.stop(time + lasts + 0.05);
  }

  burst(time: number, { level, lasts, from, to, q = 0.7, pan = 0, kind = "bandpass", attack = 0.002, wet = 0 }: Burst): void {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    const filter = this.context.createBiquadFilter();
    filter.type = kind;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, time);
    filter.frequency.exponentialRampToValueAtTime(to, time + lasts);
    source.connect(filter);
    this.shape(filter, time, level, attack, lasts, pan, wet);
    source.start(time, (time * 7.31 + from * 0.001) % 1.5, lasts + 0.05);
  }

  private shape(source: AudioNode, time: number, level: number, attack: number, lasts: number, pan: number | undefined, wet: number): void {
    const g = this.context.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(level, time + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, time + lasts);
    source.connect(g);
    let end: AudioNode = g;
    if (pan !== undefined) {
      const p = this.context.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      end = p;
    }
    end.connect(this.dry);
    if (!wet) return;
    const send = this.context.createGain();
    send.gain.value = wet;
    end.connect(send);
    send.connect(this.wet);
  }
}

/** All sound in the room. Nothing is loaded; every sound is computed here. */
export class Sound {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private room!: GainNode;
  private wet!: ConvolverNode;
  private noise!: AudioBuffer;
  private hush!: GainNode;
  private wind!: GainNode;
  private live!: Player;
  private tape: Worker | null = null;
  private sides: Float32Array<ArrayBuffer>[] | null = null;
  private midnight: AudioBuffer | null = null;
  private undone: AudioBuffer | null = null;
  private playing: AudioBufferSourceNode | null = null;
  private state: Mode = "still";
  /** When the state began, by the audio clock. */
  private since = 0;
  private groove = 0;
  private beat = 0;
  private on = true;

  /** Has midnight written down, away from the page, while the visitor is still at the door. */
  score(cues: Cue[]): void {
    this.tape = new Worker(new URL("./score.worker.ts", import.meta.url), { type: "module" });
    this.tape.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>[]>) => {
      this.sides = data;
      this.tape?.terminate();
      this.tape = null;
      this.load();
    };
    this.tape.postMessage(cues);
  }

  private load(): void {
    const c = this.context;
    if (!this.sides || !c || this.midnight) return;
    const press = (sides: Float32Array<ArrayBuffer>[]) => {
      const buffer = c.createBuffer(2, sides[0].length, RATE);
      sides.forEach((side, i) => buffer.copyToChannel(side, i));
      return buffer;
    };
    this.midnight = press(this.sides);
    this.undone = press(this.sides.map((side) => side.reverse()));
    this.sides = null;
    // Somebody could not wait: join in where the story is.
    if (this.state === "running") this.play(this.midnight, 1, c.currentTime - this.since);
  }

  /** Must be called from a click or a key press; browsers insist. */
  start(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    try {
      this.context = new AudioContext({ latencyHint: "interactive" });
    } catch {
      return; // A room without sound is still a room.
    }
    const c = this.context;
    this.master = c.createGain();
    this.master.gain.value = this.on ? 0.9 : 0;
    const guard = c.createDynamicsCompressor();
    guard.threshold.value = -9;
    guard.ratio.value = 6;
    this.master.connect(guard);
    guard.connect(c.destination);
    this.room = c.createGain();
    this.room.connect(this.master);
    this.wet = c.createConvolver();
    const echo = [11, 12].map((seed) => roomEcho(c.sampleRate, 2.2, random(seed)));
    const hall = c.createBuffer(2, echo[0].length, c.sampleRate);
    echo.forEach((side, i) => hall.copyToChannel(side, i));
    this.wet.buffer = hall;
    const back = c.createGain();
    back.gain.value = 0.4;
    this.wet.connect(back);
    back.connect(this.master);
    const noise = hiss(c.sampleRate, 3.2, random(9));
    this.noise = c.createBuffer(1, noise.length, c.sampleRate);
    this.noise.copyToChannel(noise, 0);
    this.live = new Live(c, this.room, this.wet, this.noise);
    this.silence();
    void c.resume();
    this.load();
  }

  private get clock(): number {
    return this.context!.currentTime + 0.005;
  }

  audible(on: boolean): void {
    this.on = on;
    if (this.context) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.context.currentTime, 0.05);
  }

  /**
   * The sound of stopped time: one chord of a waltz, held for ever, which never
   * reaches the note it is waiting for.
   */
  private silence(): void {
    const c = this.context!;
    this.hush = c.createGain();
    this.hush.gain.value = 0;
    this.hush.gain.setTargetAtTime(1, c.currentTime, 2.2);
    this.hush.connect(this.room);
    this.hush.connect(this.wet);
    [48, 55, 58, 64, 72, 76].forEach((note, i) => {
      for (const side of [-1, 1]) {
        const o = c.createOscillator();
        const g = c.createGain();
        const p = c.createStereoPanner();
        const slow = c.createOscillator();
        const depth = c.createGain();
        o.type = i < 3 ? "triangle" : "sine";
        o.frequency.value = pitch(note) * (1 + side * 0.0009);
        g.gain.value = [0.016, 0.012, 0.010, 0.0075, 0.0042, 0.0030][i];
        slow.frequency.value = 0.05 + i * 0.017;
        depth.gain.value = g.gain.value * 0.55;
        slow.connect(depth);
        depth.connect(g.gain);
        p.pan.value = side * 0.6;
        o.connect(g);
        g.connect(p);
        p.connect(this.hush);
        o.start();
        slow.start();
      }
    });
    // Outside: hardly wind, more the memory of it.
    const air = c.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 420;
    filter.Q.value = 0.6;
    this.wind = c.createGain();
    this.wind.gain.value = 0;
    air.connect(filter);
    filter.connect(this.wind);
    this.wind.connect(this.room);
    air.start();
  }

  /** Called on every frame. */
  place(eye: Vector3, left: number, right: number): void {
    const c = this.context;
    if (!c) return;
    const out = eye.z < -4.7 ? 1 : 0.35 * Math.max(left * Math.exp(-Math.hypot(eye.x + 3.75, eye.z + 4.7) * 0.5), right * Math.exp(-Math.hypot(eye.x - 3.75, eye.z + 4.7) * 0.5));
    this.wind.gain.setTargetAtTime(0.016 * out + (this.state === "running" ? 0.012 * out : 0), c.currentTime, 0.25);
    // While time stands still, the clock tries once a second.
    if (this.state === "still" && c.currentTime > this.beat) {
      this.beat = Math.floor(c.currentTime) + 1;
      const near = 0.35 + 0.65 * Math.exp(-Math.hypot(eye.x, eye.z + 4) * 0.4);
      this.live.burst(c.currentTime + 0.01, { level: 0.030 * near, lasts: 0.016, from: 2900, to: 1900, q: 3, wet: 0.5 });
    }
  }

  mode(mode: Mode): void {
    this.state = mode;
    const c = this.context;
    if (!c) return;
    this.since = c.currentTime;
    this.hush.gain.cancelScheduledValues(c.currentTime);
    this.hush.gain.setTargetAtTime(mode === "still" ? 1 : 0, c.currentTime + (mode === "still" ? 0.25 : 0), mode === "still" ? 1.4 : 0.03);
    this.stop();
    if (mode === "running" && this.midnight) this.play(this.midnight);
    if (mode === "returning" && this.undone) {
      const source = this.play(this.undone, 0.75);
      // Follow the same curve as the picture.
      const n = 120;
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = i / (n - 1);
        const h = 0.002;
        const slope = (easeInOut(Math.min(1, x + h)) - easeInOut(Math.max(0, x - h))) / (Math.min(1, x + h) - Math.max(0, x - h));
        curve[i] = Math.max(0.02, (slope * (END - REST)) / RETURN_SECONDS);
      }
      source.playbackRate.setValueCurveAtTime(curve, c.currentTime + 0.001, RETURN_SECONDS);
    }
    if (mode === "still") {
      // Time closes with a click, like the lid of a watch.
      this.live.burst(this.clock, { level: 0.5, lasts: 0.05, from: 2600, to: 900, q: 1.5, wet: 0.8 });
      this.live.burst(this.clock + 0.03, { level: 0.4, lasts: 0.12, from: 330, to: 120, q: 1.2, wet: 0.6 });
      pluck(this.live, this.clock + 0.05, 76, 0.03, 3, "celesta");
    }
  }

  private play(buffer: AudioBuffer, level = 1, from = 0): AudioBufferSourceNode {
    const c = this.context!;
    const source = c.createBufferSource();
    const g = c.createGain();
    g.gain.value = level;
    source.buffer = buffer;
    source.connect(g);
    g.connect(this.master);
    source.start(0, from);
    this.playing = source;
    return source;
  }

  private stop(): void {
    try {
      this.playing?.stop(this.context!.currentTime + 0.01);
    } catch {
      // It had already ended.
    }
    this.playing = null;
  }

  press(): void {
    if (!this.context) return;
    this.live.burst(this.clock, { level: 0.7, lasts: 0.07, from: 420, to: 150, q: 1, wet: 0.6 });
    this.live.burst(this.clock + 0.012, { level: 0.35, lasts: 0.02, from: 2600, to: 1500, q: 1.6, wet: 0.4 });
  }

  click(on: boolean): void {
    if (!this.context) return;
    this.live.burst(this.clock, { level: 0.42, lasts: 0.018, from: on ? 3100 : 2300, to: 1300, q: 1.8, wet: 0.35 });
    this.live.burst(this.clock + 0.022, { level: 0.24, lasts: 0.04, from: 900, to: 420, q: 1.6 });
  }

  step(ground: Ground): void {
    if (!this.context) return;
    const wobble = 0.85 + Math.random() * 0.3;
    if (ground === "wood") {
      this.live.burst(this.clock, { level: 0.13, lasts: 0.09, from: 260 * wobble, to: 90, q: 1.1, wet: 0.35 });
      this.live.burst(this.clock, { level: 0.035, lasts: 0.02, from: 1900 * wobble, to: 1100, q: 1.2 });
    } else if (ground === "rug") {
      this.live.burst(this.clock, { level: 0.09, lasts: 0.10, from: 170 * wobble, to: 70, q: 0.8 });
    } else {
      for (let i = 0; i < 6; i++) this.live.burst(this.clock + i * 0.021 + Math.random() * 0.012, { level: 0.050, lasts: 0.05, from: 1700 * wobble + Math.random() * 900, to: 900, q: 0.9, attack: 0.010 });
    }
  }

  door(open: boolean): void {
    if (!this.context) return;
    this.live.burst(this.clock, { level: 0.28, lasts: 0.05, from: 1500, to: 600, q: 1.5, wet: 0.4 });
    this.live.burst(this.clock + 0.10, { level: 0.10, lasts: 0.75, from: open ? 240 : 420, to: open ? 520 : 190, q: 2.4, attack: 0.2, wet: 0.5 });
    if (!open) this.live.burst(this.clock + 0.85, { level: 0.45, lasts: 0.13, from: 260, to: 90, q: 0.9, wet: 0.6 });
  }

  purr(): void {
    const c = this.context;
    if (!c) return;
    // Twenty-five small breaths a second, in and out.
    const source = c.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 340;
    const g = c.createGain();
    g.gain.value = 0;
    const flutter = c.createOscillator();
    flutter.type = "sawtooth";
    flutter.frequency.value = 25;
    const depth = c.createGain();
    const breath = c.createGain();
    depth.gain.value = 0.5;
    flutter.connect(depth);
    depth.connect(g.gain);
    source.connect(filter);
    filter.connect(g);
    g.connect(breath);
    breath.connect(this.room);
    const t = this.clock;
    breath.gain.setValueAtTime(0, t);
    for (let i = 0; i < 4; i++) {
      breath.gain.linearRampToValueAtTime(i % 2 ? 0.30 : 0.42, t + i * 1.15 + 0.3);
      breath.gain.linearRampToValueAtTime(0.05, t + i * 1.15 + 1.12);
      flutter.frequency.setValueAtTime(i % 2 ? 23 : 26.5, t + i * 1.15);
    }
    breath.gain.linearRampToValueAtTime(0, t + 4.8);
    source.start(t);
    flutter.start(t);
    source.stop(t + 5);
    flutter.stop(t + 5);
  }

  /** Four notes, and the turntable stops again. */
  record(): void {
    if (!this.context) return;
    let t = this.clock;
    for (let i = 0; i < 4; i++) {
      const note = RECORD[(this.groove + i) % RECORD.length];
      const droop = i * i * 0.55;
      pluck(this.live, t, note - droop, 0.055, 0.75 + i * 0.25, "piano", 0.5);
      pluck(this.live, t, note + 12 - droop, 0.018, 0.5 + i * 0.2, "celesta", 0.5);
      this.live.burst(t + 0.05, { level: 0.018, lasts: 0.03, from: 2600, to: 2000, q: 3, pan: 0.5 });
      t += 0.40 + i * 0.16;
    }
    this.groove = (this.groove + 4) % RECORD.length;
  }

  /** The bell on the reception desk. */
  ding(): void {
    if (!this.context) return;
    bell(this.live, this.clock, 1244, 0.10, 2.4);
  }

  stamp(): void {
    if (!this.context) return;
    this.live.burst(this.clock, { level: 0.6, lasts: 0.08, from: 380, to: 110, q: 0.9, wet: 0.4 });
    this.live.burst(this.clock + 0.10, { level: 0.10, lasts: 0.06, from: 1500, to: 800, q: 1 });
  }

  dispose(): void {
    this.tape?.terminate();
    void this.context?.close();
    this.context = null;
  }
}
