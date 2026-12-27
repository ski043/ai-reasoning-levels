/**
 * The ears of the visitor. Every noise has its place, glass and doors muffle what lies behind them, and what the
 * visitor does is heard once more from outside, deep and late, because the giant is doing it too.
 */
import { GLOBE, LARGER, SCALE, Vector3, clamp, mix, type Quaternion } from "../engine/space";
import { recipe, type Noise } from "./noises";
import { PIECES } from "./pieces";
import { RATE } from "./tape";

type How = { at?: Vector3; far?: boolean; loud?: number };
type Voice = { at?: Vector3; loud: number; rate?: number; delay?: number; near?: number; fall?: number };
/** What the ears have to know about the world, told with every picture. */
export type Around = { eye: Vector3; turn: Quaternion; doors: number; storm: number; fire: number; dive: number; playing: boolean };
type Bus = { input: GainNode; filter: BiquadFilterNode };

export const LATE = 0.62; // seconds that the giant is behind
const DEEP = 0.42; // how much slower and deeper everything is up there
const HEARTH = new Vector3(-3.7, 0.4, -0.6), HORN = new Vector3(-3.05, 1.3, 2.1);
/** How strongly the giant repeats something. What the hands around the globe do comes from up there in the first place. */
const REPEATS: Partial<Record<Noise, number>> = { tick: 0, dive: 0, rise: 0, grip: 0, lift: 0, swing: 0, land: 0, launch: 0, stamp: 0, stroke: 0.3, burst: 0.55, pen: 0, telephone: 0.25, step: 0.65, "step outside": 0.6, "door opens": 0.4 };
const OUTDOORS = new Set<Noise>(["stroke", "launch", "burst"]);
/** These can also be heard from the little world on the table. */
const TINY = new Set<Noise>(["burst", "stroke", "bell"]);
const MOST = 44; // voices at the same time
const LEVEL = 0.55; // takes back what the compressor adds by itself

export class Sound {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private self!: GainNode;
  private indoors!: Bus;
  private outdoors!: Bus;
  private giant!: Bus;
  private room!: ConvolverNode;
  private valley!: ConvolverNode;
  private wind: { filter: BiquadFilterNode; level: GainNode } | null = null;
  private flames: GainNode | null = null;
  private waltz: { source: AudioBufferSourceNode; level: GainNode } | null = null;
  private song: { source: AudioBufferSourceNode; level: GainNode } | null = null;
  private readonly strips = new Map<string, Float32Array<ArrayBuffer>>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private worker: Worker | null = null;
  private watch = 0;
  private heard = 0; // when `update` was called last
  private voices = 0;
  private silent = false;
  private over = false;
  private time = 0;

  constructor() {
    this.write();
  }

  // --- the sounds are made ------------------------------------------------------------

  private write() {
    try {
      this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = ({ data }: MessageEvent<{ name: string; strip: Float32Array<ArrayBuffer> }>) => this.receive(data.name, data.strip);
      this.worker.onerror = (event) => {
        event.preventDefault();
        this.writeHere();
      };
    } catch {
      this.writeHere(); // some frames may not start workers
    }
  }

  /** One piece at a time, with pauses for everything else that is going on. */
  private writeHere() {
    this.worker?.terminate();
    this.worker = null;
    const rest = PIECES.filter(([name]) => !this.strips.has(name) && !this.buffers.has(name));
    const next = () => {
      const piece = rest.shift();
      if (!piece || this.over) return;
      this.receive(piece[0], piece[1]());
      setTimeout(next, 60);
    };
    setTimeout(next, 60);
  }

  private receive(name: string, strip: Float32Array<ArrayBuffer>) {
    this.strips.set(name, strip);
    if (this.context) this.settle();
    if (name === PIECES.at(-1)![0]) {
      this.worker?.terminate();
      this.worker = null;
    }
  }

  private buffer(name: string) {
    const strip = this.strips.get(name);
    if (strip && this.context) {
      const made = this.context.createBuffer(1, strip.length, RATE);
      made.copyToChannel(strip, 0);
      this.buffers.set(name, made);
      this.strips.delete(name);
    }
    return this.buffers.get(name);
  }

  // --- the loudspeakers are wired --------------------------------------------------------

  /** Has to be called while a key or a button is being pressed: browsers allow no sound before that. */
  wake() {
    if (this.over) return;
    if (!this.context) {
      try {
        this.build();
      } catch {
        return void (this.over = true); // no sound on this computer
      }
    }
    if (!this.silent && this.context!.state === "suspended") void this.context!.resume().catch(() => {});
  }

  private build() {
    const context = (this.context = new AudioContext({ latencyHint: "interactive", sampleRate: RATE }));
    const gain = (value: number, to?: AudioNode) => {
      const node = context.createGain();
      node.gain.value = value;
      if (to) node.connect(to);
      return node;
    };
    // always with two sides: a filter that changes between one and two, as sounds come and go, may click
    const filter = (type: BiquadFilterType, frequency: number, to: AudioNode) => {
      const node = new BiquadFilterNode(context, { type, frequency, channelCount: 2, channelCountMode: "explicit" });
      node.connect(to);
      return node;
    };
    const limit = context.createDynamicsCompressor();
    Object.assign(limit.threshold, { value: -15 });
    Object.assign(limit.knee, { value: 18 });
    Object.assign(limit.ratio, { value: 6 });
    Object.assign(limit.attack, { value: 0.004 });
    Object.assign(limit.release, { value: 0.22 });
    limit.connect(gain(LEVEL, context.destination));
    this.master = gain(0, filter("highpass", 32, limit)); // what no loudspeaker can play only takes room away from the rest
    this.master.gain.setTargetAtTime(this.silent ? 0 : 1, context.currentTime, 0.15);

    const bus = (cutoff: number, level: number, to: AudioNode): Bus => {
      const low = filter("lowpass", cutoff, to);
      low.Q.value = 0.3;
      return { input: gain(level, low), filter: low };
    };
    this.indoors = bus(18_000, 1, this.master);
    this.outdoors = bus(700, 0.5, this.master);
    // the giant is so deep that small loudspeakers would leave them out, so a little distortion adds some overtones
    const warm = context.createWaveShaper(), bent = (x: number) => Math.tanh(x * 5 + 0.4) - Math.tanh(0.4);
    warm.curve = Float32Array.from({ length: 1025 }, (_, k) => bent(k / 512 - 1) / 4);
    warm.connect(this.master);
    this.giant = bus(320, 1, warm);
    this.self = gain(1, this.master);

    this.room = context.createConvolver();
    this.valley = context.createConvolver();
    this.room.connect(gain(0.35, this.master));
    this.valley.connect(gain(0.6, this.outdoors.filter));
    this.self.connect(gain(0.35, this.room));
    this.indoors.input.connect(gain(0.5, this.room));
    this.outdoors.input.connect(gain(0.45, this.valley));
    this.giant.filter.connect(gain(0.8, this.valley));

    this.heard = performance.now();
    this.watch = window.setInterval(() => this.rest(), 500);
    this.settle();
  }

  /** What is always there starts as soon as it has been written: echoes, wind and fire. */
  private settle() {
    const context = this.context!;
    for (const [node, name] of [[this.room, "room"], [this.valley, "valley"]] as const) {
      const left = this.strips.get(`${name} left`), right = this.strips.get(`${name} right`);
      if (node.buffer || !left || !right) continue;
      const both = context.createBuffer(2, left.length, RATE);
      both.copyToChannel(left, 0);
      both.copyToChannel(right, 1);
      node.buffer = both;
    }
    if (!this.wind && this.buffer("air")) {
      const low = context.createBiquadFilter(), filter = context.createBiquadFilter(), level = context.createGain();
      low.type = "highpass";
      low.frequency.value = 130;
      filter.type = "bandpass";
      filter.Q.value = 1.3;
      level.gain.value = 0;
      this.loop("air").connect(low).connect(filter).connect(level).connect(this.outdoors.filter);
      this.wind = { filter, level };
    }
    if (!this.flames && this.buffer("fire")) {
      this.flames = context.createGain();
      this.flames.gain.value = 0;
      this.loop("fire").connect(this.flames).connect(this.panner(HEARTH, 1.3, 1.1)).connect(this.indoors.input);
    }
  }

  private loop(name: string) {
    const source = this.context!.createBufferSource();
    source.buffer = this.buffer(name)!;
    source.loop = true;
    source.start();
    return source;
  }

  private panner(at: Vector3, near: number, fall: number) {
    return new PannerNode(this.context!, { panningModel: "equalpower", distanceModel: "inverse", refDistance: near, rolloffFactor: fall, positionX: at.x, positionY: at.y, positionZ: at.z });
  }

  // --- noises ------------------------------------------------------------------------------

  get muted() {
    return this.silent;
  }
  set muted(silent: boolean) {
    this.silent = silent;
    if (!this.context) return;
    if (!silent) this.wake();
    this.master.gain.setTargetAtTime(silent ? 0 : 1, this.context.currentTime, 0.06);
  }

  /** `at` is the place it comes from, `far` leaves only what the giant does. */
  play(name: Noise, { at, far = false, loud = 1 }: How = {}) {
    if (!this.context || this.silent) return;
    const { loud: own, variants = 1 } = recipe(name);
    const strip = `${name} ${Math.floor(Math.random() * variants)}`;
    const outside = OUTDOORS.has(name) || (at !== undefined && at.z > 3.3);
    const rate = variants > 1 ? mix(0.96, 1.05, Math.random()) : 1;
    if (!far) {
      const to = outside ? this.outdoors.input : at ? this.indoors.input : this.self;
      this.voice(strip, to, { at, loud: own * loud, rate, near: outside ? 5 : 1.6, fall: outside ? 0.5 : 0.8 });
      if (TINY.has(name)) this.voice(strip, this.indoors.input, { at: GLOBE, loud: own * loud * 0.05, rate: rate * 3.1, near: 0.5, fall: 1.2 });
    }
    const again = REPEATS[name] ?? 0.55;
    if (again) this.voice(strip, this.giant.input, { at: at && this.above(at), loud: own * loud * again * (far ? 1.8 : 1.1), rate: rate * (name === "burst" ? 0.55 : DEEP), delay: far ? 0 : LATE, near: 10, fall: 0 });
  }

  /** The direction in which the giant's copy of a thing lies. Only the direction counts. */
  private above(at: Vector3) {
    const far = at.clone().applyMatrix4(LARGER).sub(this.ear);
    return far.multiplyScalar(10 / Math.max(SCALE * 0.1, far.length())).add(this.ear);
  }
  private readonly ear = new Vector3();

  private voice(name: string, to: AudioNode, { at, loud, rate = 1, delay = 0, near = 1.6, fall = 0.8 }: Voice) {
    const context = this.context!, buffer = this.buffer(name);
    if (!buffer || this.voices >= MOST) return;
    const source = context.createBufferSource(), level = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    level.gain.value = loud;
    source.connect(level);
    const last = at ? level.connect(this.panner(at, near, fall)) : level;
    last.connect(to);
    this.voices++;
    source.onended = () => {
      this.voices--;
      last.disconnect();
    };
    source.start(context.currentTime + delay);
  }

  // --- music --------------------------------------------------------------------------------

  /** The gramophone: all the music has to come through a tin horn. */
  private playWaltz(on: boolean) {
    const context = this.context!;
    if (on && !this.waltz && this.buffer("waltz")) {
      const low = context.createBiquadFilter(), high = context.createBiquadFilter(), tin = context.createBiquadFilter(), level = context.createGain();
      Object.assign(low, { type: "highpass" }).frequency.value = 260;
      Object.assign(high, { type: "lowpass" }).frequency.value = 3400;
      Object.assign(tin, { type: "peaking" }).frequency.value = 950;
      tin.gain.value = 6;
      level.gain.value = 0;
      level.gain.setTargetAtTime(0.5, context.currentTime + 0.45, 0.05);
      const source = this.loop("waltz");
      source.connect(low).connect(high).connect(tin).connect(level).connect(this.panner(HORN, 1.4, 0.75)).connect(this.indoors.input);
      this.waltz = { source, level };
    } else if (!on && this.waltz) {
      this.fade(this.waltz, 0.05);
      this.waltz = null;
    }
  }

  /** The music box in the foot of the globe plays at midnight, until the clock is wound back. */
  sing(on: boolean) {
    if (!this.context) return;
    if (on && !this.silent && !this.song && this.buffer("song")) {
      const source = this.context.createBufferSource(), level = this.context.createGain();
      source.buffer = this.buffer("song")!;
      level.gain.value = 0.62;
      source.connect(level).connect(this.panner(GLOBE, 1.6, 0.5)).connect(this.indoors.input);
      source.start(this.context.currentTime + 1.1);
      this.song = { source, level };
    } else if (!on && this.song) {
      this.fade(this.song, 0.12);
      this.song = null;
    }
  }

  private fade({ source, level }: { source: AudioBufferSourceNode; level: GainNode }, pace: number) {
    const now = this.context!.currentTime;
    level.gain.cancelScheduledValues(now);
    level.gain.setTargetAtTime(0, now, pace);
    source.stop(now + pace * 8);
  }

  // --- with every picture ------------------------------------------------------------------------

  update(dt: number, { eye, turn, doors, storm, fire, dive, playing }: Around) {
    this.heard = performance.now();
    this.time += dt;
    this.ear.copy(eye);
    const { context } = this;
    if (!context) return;
    if (context.state === "suspended" && !this.silent && this.slept) {
      this.slept = false;
      void context.resume().catch(() => {});
    }
    const { listener, currentTime: now } = context;
    const ahead = new Vector3(0, 0, -1).applyQuaternion(turn), up = new Vector3(0, 1, 0).applyQuaternion(turn);
    if (listener.positionX) {
      const set = (param: AudioParam, value: number) => param.setTargetAtTime(value, now, 0.02);
      set(listener.positionX, eye.x); set(listener.positionY, eye.y); set(listener.positionZ, eye.z);
      set(listener.forwardX, ahead.x); set(listener.forwardY, ahead.y); set(listener.forwardZ, ahead.z);
      set(listener.upX, up.x); set(listener.upY, up.y); set(listener.upZ, up.z);
    } else {
      listener.setPosition(eye.x, eye.y, eye.z);
      listener.setOrientation(ahead.x, ahead.y, ahead.z, up.x, up.y, up.z);
    }

    // how much of the outside comes in, and of the inside goes out
    const outside = Math.abs(eye.x) > 3.8 || Math.abs(eye.z) > 3.2 || eye.y > 5;
    const gap = clamp(doors) * clamp(1.15 - Math.hypot(eye.x, eye.z - 3.1) / 6);
    const open = outside ? 1 : gap * 0.8, inner = outside ? gap : 1;
    const to = (param: AudioParam, value: number, pace = 0.12) => param.setTargetAtTime(value, now, pace);
    const quiet = 1 - 0.75 * Math.sin(Math.PI * clamp(dive));
    to(this.outdoors.filter.frequency, 520 * (15_000 / 520) ** open);
    to(this.outdoors.input.gain, mix(0.55, 1, open) * quiet);
    to(this.indoors.filter.frequency, 480 * (18_000 / 480) ** inner);
    to(this.indoors.input.gain, mix(0.35, 1, inner) * quiet);
    to(this.giant.filter.frequency, outside ? 700 : 380);
    if (this.wind) {
      const gust = 0.55 + 0.3 * Math.sin(this.time * 0.37) * Math.sin(this.time * 0.23 + 1) + 0.15 * Math.sin(this.time * 0.9);
      to(this.wind.level.gain, (0.16 + 0.24 * gust) * mix(0.55, 1, open) * (1 + 2.5 * storm), 0.3);
      to(this.wind.filter.frequency, 260 + 320 * gust + 420 * storm, 0.3);
    }
    if (this.flames) to(this.flames.gain, 0.5 + 0.5 * clamp(fire));
    this.playWaltz(playing);
  }

  // --- rest ----------------------------------------------------------------------------------------

  private slept = false;
  /** Nobody should hear a room they cannot see: when no pictures are drawn any more, the sound goes to sleep as well. */
  private rest() {
    const { context } = this;
    if (!context || context.state !== "running") return;
    if (performance.now() - this.heard > 1600 || (this.silent && this.voices === 0)) {
      this.slept = true;
      void context.suspend().catch(() => {});
    }
  }

  stop() {
    this.over = true;
    this.worker?.terminate();
    window.clearInterval(this.watch);
    void this.context?.close().catch(() => {});
    this.context = null;
  }
}
