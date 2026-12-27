// The mixing desk: buses, two generated reverbs, indoor/outdoor filtering,
// HRTF panners and the master chain.

import { impulse, softClipCurve, toBuffer, clamp } from './dsp';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const db = (v: number) => Math.pow(10, v / 20);

export function gain(ctx: BaseAudioContext, value: number, to?: AudioNode | null): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  if (to) g.connect(to);
  return g;
}

export function filter(
  ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q: number, to?: AudioNode | null, gainDb = 0,
): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.gain.value = gainDb;
  if (to) f.connect(to);
  return f;
}

export function stereoPan(ctx: BaseAudioContext, pan: number, to: AudioNode): StereoPannerNode {
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  p.connect(to);
  return p;
}

export function hrtfPanner(ctx: BaseAudioContext, ref: number, rolloff: number, to: AudioNode): PannerNode {
  const p = ctx.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = ref;
  p.rolloffFactor = rolloff;
  p.maxDistance = 10000;
  p.connect(to);
  return p;
}

export function place(p: PannerNode, v: Vec3): void {
  if (p.positionX) {
    p.positionX.value = v.x;
    p.positionY.value = v.y;
    p.positionZ.value = v.z;
  } else {
    (p as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(v.x, v.y, v.z);
  }
}

/** A fixed set of panners shared by one-off world events. */
export class PannerPool {
  private slots: { node: PannerNode; free: number }[] = [];

  constructor(private ctx: BaseAudioContext, count: number, to: AudioNode) {
    for (let i = 0; i < count; i++) this.slots.push({ node: hrtfPanner(ctx, 1, 0, to), free: 0 });
  }

  /** The panner that has been quiet longest, moved to the position. */
  at(position: Vec3, start: number, duration: number): PannerNode {
    let best = this.slots[0];
    for (const s of this.slots) if (s.free < best.free) best = s;
    best.free = start + duration;
    place(best.node, position);
    return best.node;
  }
}

export interface Openness {
  outside: number;
  doors: number;
  unwrap: number;
}

export class Mixer {
  readonly sfx: GainNode;
  readonly amb: GainNode;
  readonly music: GainNode;
  /** Short room reverb send. */
  readonly room: GainNode;
  /** Long hall reverb send. */
  readonly hall: GainNode;
  readonly wind: GainNode;
  readonly outdoorAmb: GainNode;
  readonly outdoorFx: GainNode;
  readonly indoorAmb: GainNode;
  readonly indoorMusic: GainNode;
  readonly output: GainNode;

  private mute: GainNode;
  private windLp: BiquadFilterNode;
  private windG: GainNode;
  private outLp: BiquadFilterNode;
  private outG: GainNode;
  private fxLp: BiquadFilterNode;
  private fxG: GainNode;
  private inLp: BiquadFilterNode;
  private inG: GainNode;
  private musLp: BiquadFilterNode;
  private musG: GainNode;
  private last = { open: -1, muffle: -1 };
  private nodes: AudioNode[] = [];

  constructor(readonly ctx: BaseAudioContext) {
    this.output = gain(ctx, 1, ctx.destination);
    this.mute = gain(ctx, 1, this.output);

    const clip = ctx.createWaveShaper();
    clip.curve = softClipCurve();
    clip.connect(this.mute);

    // Chrome's compressor adds automatic make-up gain; the trims take it out
    // again so that quiet material passes at unity.
    const limitTrim = gain(ctx, db(-0.5), clip);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.16;
    limiter.connect(limitTrim);
    const glueTrim = gain(ctx, db(-4.25), limiter);
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -13;
    glue.knee.value = 8;
    glue.ratio.value = 2.2;
    glue.attack.value = 0.018;
    glue.release.value = 0.28;
    glue.connect(glueTrim);
    const mix = gain(ctx, 1, glue);
    const tidy = filter(ctx, 'highpass', 28, 0.6, mix);

    this.sfx = gain(ctx, 1, tidy);
    this.amb = gain(ctx, 1, tidy);
    this.music = gain(ctx, 1, tidy);

    const sr = ctx.sampleRate;
    const verb = (ir: Float32Array[], level: number): GainNode => {
      const conv = ctx.createConvolver();
      conv.buffer = toBuffer(ctx, ir, sr);
      const ret = gain(ctx, level, mix);
      conv.connect(ret);
      const send = gain(ctx, 1);
      const hp = filter(ctx, 'highpass', 180, 0.6, conv);
      send.connect(hp);
      this.nodes.push(conv, ret, send, hp);
      return send;
    };
    this.room = verb(impulse(sr, { length: 1.5, t60: 1.25, preDelay: 0.006, bright: 0.75, dark: 0.22, seed: 5 }), 0.85);
    this.hall = verb(impulse(sr, { length: 5.6, t60: 4.6, preDelay: 0.032, bright: 0.6, dark: 0.1, seed: 9 }), 0.85);

    this.windG = gain(ctx, 0.32, this.amb);
    this.windLp = filter(ctx, 'lowpass', 520, 0.5, this.windG);
    this.wind = gain(ctx, 1, this.windLp);

    this.outG = gain(ctx, 0.36, this.amb);
    this.outLp = filter(ctx, 'lowpass', 750, 0.5, this.outG);
    this.outdoorAmb = gain(ctx, 1, this.outLp);

    this.fxG = gain(ctx, 0.66, this.sfx);
    const fxVerb = gain(ctx, 0.2, this.hall);
    this.fxG.connect(fxVerb);
    this.fxLp = filter(ctx, 'lowpass', 1500, 0.5, this.fxG);
    this.outdoorFx = gain(ctx, 1, this.fxLp);

    this.inG = gain(ctx, 1, this.amb);
    this.inLp = filter(ctx, 'lowpass', 19000, 0.5, this.inG);
    this.indoorAmb = gain(ctx, 1, this.inLp);

    this.musG = gain(ctx, 1, this.music);
    this.musLp = filter(ctx, 'lowpass', 19000, 0.5, this.musG);
    this.indoorMusic = gain(ctx, 1, this.musLp);

    this.nodes.push(
      this.output, this.mute, clip, limitTrim, limiter, glueTrim, glue, mix, tidy, this.sfx, this.amb, this.music,
      this.windG, this.windLp, this.wind, this.outG, this.outLp, this.outdoorAmb, this.fxG, fxVerb, this.fxLp,
      this.outdoorFx, this.inG, this.inLp, this.indoorAmb, this.musG, this.musLp, this.indoorMusic,
    );
  }

  /** Opens or muffles the windows. Cheap to call every frame. */
  setOpenness(o: Openness, immediate = false): void {
    const open = clamp(Math.max(o.outside, o.doors * 0.68, o.unwrap), 0, 1);
    const muffle = clamp(o.outside * (1 - 0.6 * o.doors) * (1 - o.unwrap), 0, 1);
    if (!immediate && Math.abs(open - this.last.open) < 0.006 && Math.abs(muffle - this.last.muffle) < 0.006) return;
    this.last.open = open;
    this.last.muffle = muffle;
    const now = this.ctx.currentTime;
    const set = (p: AudioParam, v: number) => {
      if (immediate) p.value = v;
      else p.setTargetAtTime(v, now, 0.14);
    };
    const hz = (lo: number, hi: number, x: number) => lo * Math.pow(hi / lo, x);
    set(this.windLp.frequency, hz(520, 13000, open));
    set(this.windG.gain, 0.32 + 0.68 * open);
    set(this.outLp.frequency, hz(750, 18000, open));
    set(this.outG.gain, 0.36 + 0.64 * open);
    set(this.fxLp.frequency, hz(1500, 19000, open));
    set(this.fxG.gain, 0.66 + 0.34 * open);
    set(this.inLp.frequency, hz(19000, 1500, muffle));
    set(this.inG.gain, 1 - 0.45 * muffle);
    set(this.musLp.frequency, hz(19000, 1900, muffle));
    set(this.musG.gain, 1 - 0.3 * muffle);
  }

  setMuted(muted: boolean, immediate = false): void {
    const g = this.mute.gain;
    if (immediate) g.value = muted ? 0 : 1;
    else g.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02);
  }

  dispose(): void {
    for (const n of this.nodes) n.disconnect();
    this.nodes = [];
  }
}
