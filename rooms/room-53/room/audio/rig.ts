// The shared audio graph: buses, two synthesised reverbs, the master chain and
// a few helpers that ambience, effects and the music box are built from.

import { fadeEdges, loopNoise, smoothRandom, type NoiseColor } from "./dsp.ts";

// Chrome's compressor adds its own make-up gain; this brings the chain back to
// roughly unity for quiet material (measured in the audio test harness).
const MASTER_TRIM = 0.7;

export type VoiceOptions = {
  /** Send to the small room reverb. */
  room?: number;
  /** Send to the long hall reverb. */
  hall?: number;
  pan?: number;
  bus?: AudioNode;
};

export type PlayOptions = {
  gain?: number;
  rate?: number;
  pan?: number;
};

export type Rig = ReturnType<typeof createRig>;

export function createRig(ctx: BaseAudioContext) {
  const sr = ctx.sampleRate;

  const gain = (value = 1): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    return g;
  };

  const filter = (type: BiquadFilterType, freq: number, q = 0.707): BiquadFilterNode => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    // For low/highpass Web Audio reads Q in decibels.
    f.Q.value = type === "lowpass" || type === "highpass" ? 20 * Math.log10(q) : q;
    return f;
  };

  const chain = (...nodes: AudioNode[]): void => {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  };

  /** Render a mono (or stereo) buffer by filling its channels. */
  const render = (
    seconds: number,
    fill: (d: Float32Array, sr: number, channel: number) => void,
    channels = 1,
  ): AudioBuffer => {
    const buffer = ctx.createBuffer(channels, Math.max(1, Math.ceil(seconds * sr)), sr);
    for (let c = 0; c < channels; c++) fill(buffer.getChannelData(c), sr, c);
    return buffer;
  };

  // ---- master chain: mix -> highpass -> compressor -> soft limiter -> mute

  const output = gain(1);
  output.connect(ctx.destination);

  const limiter = ctx.createWaveShaper();
  limiter.curve = softLimitCurve();
  limiter.oversample = "2x";
  limiter.connect(output);

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.22;

  const mix = gain(1);
  chain(mix, filter("highpass", 28, 0.6), comp, gain(MASTER_TRIM), limiter);

  // ---- reverbs, from generated impulse responses

  const reverb = (seconds: number, predelay: number, bright: number, dark: number, level: number) => {
    const convolver = ctx.createConvolver();
    convolver.normalize = false; // the impulse is already unit energy
    convolver.buffer = render(
      seconds,
      (d) => impulse(d, sr, seconds, predelay, bright, dark),
      2,
    );
    const input = gain(1);
    chain(input, filter("highpass", 140), convolver, gain(level), mix);
    return input;
  };
  const room = reverb(1.2, 0.008, 6500, 1800, 0.9);
  const hall = reverb(3.6, 0.025, 7500, 1400, 0.8);

  // ---- buses

  const sfx = gain(1);
  sfx.connect(mix);

  const music = gain(1);
  const musicDuck = gain(1);
  chain(music, musicDuck, mix);

  const ambience = gain(1);
  const ambienceDuck = gain(1);
  chain(ambience, ambienceDuck, mix);
  chain(ambienceDuck, gain(0.1), room);

  /** A level/pan/reverb-send strip that sounds are connected into. */
  const voice = (level: number, o: VoiceOptions = {}): GainNode => {
    const input = gain(level);
    let tail: AudioNode = input;
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      tail.connect(p);
      tail = p;
    }
    tail.connect(o.bus ?? sfx);
    if (o.room) chain(tail, gain(o.room), room);
    if (o.hall) chain(tail, gain(o.hall), hall);
    return input;
  };

  /** Start a one-shot buffer at time `at`. */
  const play = (buffer: AudioBuffer, at: number, dest: AudioNode, o: PlayOptions = {}) => {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (o.rate !== undefined) src.playbackRate.value = o.rate;
    let tail: AudioNode = src;
    if (o.gain !== undefined) {
      const g = gain(o.gain);
      tail.connect(g);
      tail = g;
    }
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      tail.connect(p);
      tail = p;
    }
    tail.connect(dest);
    src.start(Math.max(0, at));
    return src;
  };

  /** Start a looping source (noise bed or control curve) from a random point. */
  const loop = (buffer: AudioBuffer, at = ctx.currentTime, rate = 1) => {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = rate;
    src.start(at, Math.random() * buffer.duration * 0.9);
    return src;
  };

  const oscillator = (type: OscillatorType, freq: number) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    return o;
  };

  /** Feed `source` (-1..1 or 0..1) into an AudioParam, scaled by `depth`. */
  const modulate = (source: AudioNode, param: AudioParam, depth: number): void => {
    const scaled = gain(depth);
    source.connect(scaled);
    scaled.connect(param);
  };

  const noiseBuffer = (color: NoiseColor, seconds: number) =>
    render(seconds, (d) => loopNoise(d, sr, color));

  const noise = {
    white: noiseBuffer("white", 4.3),
    pink: noiseBuffer("pink", 7.1),
    brown: noiseBuffer("brown", 8.9),
  };

  /** A slow random control signal, 0..1, stored at a low sample rate. */
  const control = (seconds: number, hz: number, shape = 1): AudioBuffer => {
    const rate = 8000;
    const buffer = ctx.createBuffer(1, Math.ceil(seconds * rate), rate);
    smoothRandom(buffer.getChannelData(0), rate, hz, shape);
    return buffer;
  };

  /** Pull the ambience and music down for a big moment, then let them return. */
  const duck = (depth: number, at: number, until: number): void => {
    for (const [node, amount] of [
      [ambienceDuck, depth],
      [musicDuck, Math.min(1, depth * 1.3)],
    ] as const) {
      node.gain.cancelScheduledValues(at);
      node.gain.setTargetAtTime(amount, at, 0.18);
      node.gain.setTargetAtTime(1, until, 0.6);
    }
  };

  return {
    ctx,
    sr,
    gain,
    filter,
    chain,
    render,
    output,
    mix,
    room,
    hall,
    sfx,
    music,
    ambience,
    voice,
    play,
    loop,
    oscillator,
    modulate,
    control,
    noise,
    duck,
    /** Render a short sound, fading the edges so it cannot click. */
    oneShot(seconds: number, fill: (d: Float32Array, sr: number) => void): AudioBuffer {
      return render(seconds, (d) => {
        fill(d, sr);
        fadeEdges(d, sr);
      });
    },
  };
}

/** Linear up to the knee, then bends smoothly to a ceiling below full scale. */
function softLimitCurve(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const curve = new Float32Array(n);
  const knee = 0.68;
  const ceil = 0.93;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (ceil - knee) * Math.tanh((a - knee) / (ceil - knee));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

/** Decaying noise that darkens as it dies, with a few early reflections. */
function impulse(
  d: Float32Array,
  sr: number,
  seconds: number,
  predelay: number,
  bright: number,
  dark: number,
): void {
  const start = Math.floor(predelay * sr);
  let low = 0;
  let energy = 0;
  let smooth = 0;
  const fall = Math.exp(-6.2 / (seconds * sr));
  let decay = 1;
  for (let i = start; i < d.length; i++) {
    const t = (i - start) / sr;
    const x = t / seconds;
    // The cut-off only needs updating now and then.
    if (((i - start) & 127) === 0) smooth = 1 - Math.exp((-2 * Math.PI * bright * (dark / bright) ** x) / sr);
    low += smooth * (Math.random() * 2 - 1 - low);
    d[i] = low * decay * Math.min(1, t / 0.012) * (1 - x * x * x);
    decay *= fall;
  }
  for (let r = 0; r < 7; r++) {
    const at = start + Math.floor((0.004 + Math.random() * 0.06) * sr);
    if (at < d.length) d[at] += (Math.random() < 0.5 ? -1 : 1) * (0.55 - r * 0.06);
  }
  for (let i = 0; i < d.length; i++) energy += d[i] * d[i];
  const k = 1 / Math.sqrt(energy || 1);
  for (let i = 0; i < d.length; i++) d[i] *= k;
}
