/**
 * The room's sound, all synthesised on the spot. Two buses: the world (which
 * stops with time) and the guest (footsteps, switches, clicks).
 */
import type * as THREE from "three";
import { renderAuldLangSyne, renderMusicBox, renderWaltz } from "./music";

export interface Listener {
  x: number;
  z: number;
  yaw: number;
}

export class RoomAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private world!: GainNode;
  private worldFilter!: BiquadFilterNode;
  private guest!: GainNode;
  private reverbSend!: GainNode;
  private guestReverb!: GainNode;
  private worldSend!: GainNode;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private listener: Listener = { x: 0, z: 3, yaw: 0 };
  private muted = false;
  private windGain!: GainNode;
  private crowdGain!: GainNode;
  private fireGain!: GainNode;
  private gramGain!: GainNode;
  private memoryGain!: GainNode;
  private shimmerGain!: GainNode;
  private waltz: AudioBuffer | null = null;
  private memory: AudioBuffer | null = null;
  private auld: AudioBuffer | null = null;
  private waltzSource: AudioBufferSourceNode | null = null;
  private waltzOffset = 0;
  private waltzStartedAt = 0;
  private memorySource: AudioBufferSourceNode | null = null;
  private auldSource: AudioBufferSourceNode | null = null;
  private wantWaltz = true;
  private frozen = false;
  private nextCrackle = 0;

  /** Must be called from a click: browsers require a gesture for sound. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    void ctx.resume();

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.knee.value = 12;
    limiter.ratio.value = 5;
    limiter.attack.value = 0.005;
    limiter.release.value = 0.28;
    this.master.connect(limiter).connect(ctx.destination);

    this.worldFilter = ctx.createBiquadFilter();
    this.worldFilter.type = "lowpass";
    this.worldFilter.frequency.value = 18000;
    this.world = ctx.createGain();
    this.world.connect(this.worldFilter).connect(this.master);
    this.guest = ctx.createGain();
    this.guest.connect(this.master);

    this.white = this.noise(3, false);
    this.brown = this.noise(6, true);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(2.6, 2.4);
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    reverb.connect(wet).connect(this.master);
    this.reverbSend = ctx.createGain();
    const worldSend = ctx.createGain();
    this.reverbSend.connect(worldSend).connect(reverb);
    this.guestReverb = ctx.createGain();
    this.guestReverb.connect(reverb);
    this.worldSend = worldSend;

    // wind about the tower
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    const wind = this.loop(this.brown);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 320;
    band.Q.value = 0.7;
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 0.09;
    depth.gain.value = 190;
    lfo.connect(depth).connect(band.frequency);
    lfo.start();
    wind.connect(band).connect(this.windGain).connect(this.world);

    // voices from the square
    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0;
    for (const [freq, rate, amount] of [
      [430, 0.31, 0.35],
      [800, 0.53, 0.22],
      [1350, 0.77, 0.08],
    ]) {
      const src = this.loop(this.white, rate * 2);
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = freq;
      f.Q.value = 2.4;
      const g = ctx.createGain();
      g.gain.value = amount;
      const sway = ctx.createOscillator();
      const swayDepth = ctx.createGain();
      sway.frequency.value = rate;
      swayDepth.gain.value = amount * 0.6;
      sway.connect(swayDepth).connect(g.gain);
      sway.start();
      src.connect(f).connect(g).connect(this.crowdGain);
    }
    this.crowdGain.connect(this.world);

    // the fire's low breathing
    this.fireGain = ctx.createGain();
    this.fireGain.gain.value = 0;
    const flame = this.loop(this.brown, 1.7);
    const fl = ctx.createBiquadFilter();
    fl.type = "lowpass";
    fl.frequency.value = 520;
    flame.connect(fl).connect(this.fireGain).connect(this.world);

    this.gramGain = ctx.createGain();
    this.gramGain.gain.value = 0;
    this.gramGain.connect(this.world);
    const gramSend = ctx.createGain();
    gramSend.gain.value = 0.22;
    this.gramGain.connect(gramSend).connect(this.reverbSend);

    this.memoryGain = ctx.createGain();
    this.memoryGain.gain.value = 0;
    this.memoryGain.connect(this.guest);
    const memorySend = ctx.createGain();
    memorySend.gain.value = 0.8;
    this.memoryGain.connect(memorySend).connect(this.guestReverb);

    // the held breath of a stopped moment
    this.shimmerGain = ctx.createGain();
    this.shimmerGain.gain.value = 0;
    for (const f of [587.3, 589.1, 880, 1318.5, 1321]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = 0.2;
      o.connect(g).connect(this.shimmerGain);
      o.start();
    }
    this.shimmerGain.connect(this.guest);
    this.shimmerGain.connect(this.guestReverb);

    void renderWaltz().then((buffer) => {
      this.waltz = buffer;
      if (this.wantWaltz && !this.frozen) this.startWaltz(2.5);
    });
    void renderMusicBox().then((b) => (this.memory = b));
    void renderAuldLangSyne().then((b) => (this.auld = b));
  }

  private noise(seconds: number, brown: boolean) {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, seconds * ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        data[i] = last * 3.2;
      } else {
        data[i] = w;
      }
    }
    return buffer;
  }

  private impulse(seconds: number, fall: number) {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(2, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        low += ((Math.random() * 2 - 1) - low) * (0.65 - t * 0.45);
        data[i] = low * Math.pow(1 - t, fall);
      }
    }
    return buffer;
  }

  private loop(buffer: AudioBuffer, rate = 1) {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = rate;
    src.start(0, Math.random() * buffer.duration);
    return src;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }

  suspend(hidden: boolean) {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  /** Levels that follow where the guest stands. */
  update(listener: Listener, outdoors: number, finale: boolean) {
    this.listener = listener;
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const set = (node: GainNode, value: number) => node.gain.setTargetAtTime(value, t, 0.25);
    set(this.windGain, 0.05 + outdoors * 0.34);
    set(this.crowdGain, 0.006 + outdoors * (finale ? 0.34 : 0.075));
    const fire = 1 / (1 + Math.hypot(listener.x + 4.6, listener.z + 0.9) * 0.55);
    set(this.fireGain, fire * 0.19 * (1 - outdoors * 0.8));
    const gram = 1 / (1 + Math.hypot(listener.x + 0.55, listener.z - 3.84) * 0.22);
    set(this.gramGain, this.wantWaltz && !finale ? gram * 0.42 * (1 - outdoors * 0.7) : 0);

    // crackles of the fire
    if (!this.frozen && t > this.nextCrackle) {
      this.nextCrackle = t + 0.03 + Math.random() * 0.24;
      if (Math.random() < 0.8) {
        this.burstNoise(this.world, t, 0.006 + Math.random() * 0.02, 900 + Math.random() * 4200, "bandpass", fire * (1 - outdoors * 0.85) * Math.random() * 0.34, 3, this.pan(-4.6, -0.9));
      }
    }
  }

  private pan(x: number, z: number) {
    const dx = x - this.listener.x;
    const dz = z - this.listener.z;
    const right = dx * Math.cos(this.listener.yaw) - dz * Math.sin(this.listener.yaw);
    return Math.max(-0.85, Math.min(0.85, right / (Math.hypot(dx, dz) + 0.6)));
  }

  private out(bus: AudioNode, pan: number, reverb = 0) {
    const ctx = this.ctx!;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(bus);
    if (reverb) {
      const send = ctx.createGain();
      send.gain.value = reverb;
      panner.connect(send).connect(bus === this.guest ? this.guestReverb : this.reverbSend);
    }
    return panner;
  }

  private burstNoise(
    bus: AudioNode,
    at: number,
    length: number,
    freq: number,
    type: BiquadFilterType,
    level: number,
    q = 0.8,
    pan = 0,
    reverb = 0,
    attack = 0.002,
  ) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + length);
    src.connect(f).connect(g).connect(this.out(bus, pan, reverb));
    src.start(at, Math.random() * 2);
    src.stop(at + attack + length + 0.05);
    return f;
  }

  private tone(
    bus: AudioNode,
    at: number,
    freq: number,
    length: number,
    level: number,
    opts: { type?: OscillatorType; to?: number; pan?: number; reverb?: number; attack?: number } = {},
  ) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = opts.type ?? "sine";
    o.frequency.setValueAtTime(freq, at);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, at + length);
    const g = ctx.createGain();
    const attack = opts.attack ?? 0.004;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + length);
    o.connect(g).connect(this.out(bus, opts.pan ?? 0, opts.reverb ?? 0));
    o.start(at);
    o.stop(at + attack + length + 0.05);
  }

  // ---- the guest's own sounds -------------------------------------------

  footstep(outside: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (outside) {
      for (let i = 0; i < 5; i++) {
        this.burstNoise(this.guest, t + i * 0.018 + Math.random() * 0.012, 0.035, 1800 + Math.random() * 2600, "bandpass", 0.07, 1.2);
      }
      this.tone(this.guest, t, 95, 0.09, 0.05);
    } else {
      this.tone(this.guest, t, 78 + Math.random() * 22, 0.09, 0.13, { to: 46 });
      this.burstNoise(this.guest, t, 0.045, 620 + Math.random() * 300, "lowpass", 0.075, 0.7, 0, 0.12);
    }
  }

  lightSwitch() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burstNoise(this.guest, t, 0.018, 3200, "bandpass", 0.6, 2, this.pan(5, -0.6), 0.25);
    this.burstNoise(this.guest, t + 0.05, 0.03, 1100, "bandpass", 0.3, 3, this.pan(5, -0.6), 0.2);
  }

  /** The heavy clunk of the red button. */
  button() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(this.guest, t, 160, 0.22, 0.45, { to: 52, type: "triangle" });
    this.burstNoise(this.guest, t, 0.05, 1500, "bandpass", 0.5, 1.5, 0, 0.3);
    this.burstNoise(this.guest, t + 0.11, 0.04, 900, "bandpass", 0.32, 2, 0, 0.3);
  }

  click() {
    if (!this.ctx) return;
    this.burstNoise(this.guest, this.ctx.currentTime, 0.012, 4200, "bandpass", 0.18, 3);
  }

  page() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = this.burstNoise(this.guest, t, 0.32, 900, "bandpass", 0.16, 0.9, 0, 0.1, 0.07);
    f.frequency.exponentialRampToValueAtTime(3800, t + 0.3);
  }

  bellDesk() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [f, l, d] of [
      [2093, 0.2, 1.6],
      [5604, 0.07, 0.7],
      [4186, 0.05, 0.9],
    ]) {
      this.tone(this.guest, t, f, d, l, { reverb: 0.4, pan: this.pan(4.2, 1.1) });
    }
  }

  success() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [72, 76, 79, 84].forEach((m, i) => this.tone(this.guest, t + i * 0.09, 440 * Math.pow(2, (m - 69) / 12), 1.1, 0.085, { reverb: 0.5 }));
  }

  refuse() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(this.guest, t, 220, 0.18, 0.16, { type: "triangle" });
    this.tone(this.guest, t + 0.13, 175, 0.3, 0.16, { type: "triangle" });
  }

  champagne() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(this.guest, t, 620, 0.07, 0.5, { to: 140 });
    this.burstNoise(this.guest, t, 0.06, 1400, "bandpass", 0.5, 1, this.pan(-3, -1), 0.3);
    this.burstNoise(this.guest, t + 0.08, 1.4, 6500, "highpass", 0.07, 0.7, this.pan(-3, -1), 0.1, 0.1);
  }

  stoke() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 26; i++) {
      this.burstNoise(this.guest, t + Math.random() * 0.8, 0.012, 1200 + Math.random() * 3800, "bandpass", Math.random() * 0.28, 4, this.pan(-4.6, -0.9));
    }
    this.burstNoise(this.guest, t, 0.9, 500, "lowpass", 0.22, 0.6, this.pan(-4.6, -0.9), 0.1, 0.12);
  }

  doors(opening: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const pan = this.pan(5.1, -2);
    this.burstNoise(this.guest, t, 0.04, 1800, "bandpass", 0.25, 3, pan, 0.2);
    this.tone(this.guest, t + 0.06, opening ? 180 : 250, 0.55, 0.035, { to: opening ? 270 : 150, type: "sawtooth", pan, attack: 0.12 });
    const f = this.burstNoise(this.guest, t + 0.1, 1.1, 260, "bandpass", opening ? 0.3 : 0.12, 0.6, pan, 0.2, 0.3);
    f.frequency.linearRampToValueAtTime(700, t + 0.7);
  }

  // ---- the clock ----------------------------------------------------------

  tick(odd: boolean, outdoors: number) {
    if (!this.ctx || this.frozen) return;
    const t = this.ctx.currentTime;
    const level = 0.12 * (1 - outdoors * 0.6);
    this.burstNoise(this.world, t, 0.016, odd ? 2500 : 1850, "bandpass", level, 6, 0, 0.35);
    this.tone(this.world, t, odd ? 1180 : 940, 0.035, level * 0.32, { reverb: 0.4 });
  }

  /** The great bell overhead. */
  bell(strength = 1) {
    if (!this.ctx || this.frozen) return;
    const t = this.ctx.currentTime;
    const f = 196;
    for (const [ratio, level, decay] of [
      [0.5, 0.22, 5.5],
      [1, 0.3, 3.8],
      [1.19, 0.2, 3.1],
      [1.5, 0.1, 2.4],
      [2, 0.17, 2.2],
      [2.51, 0.08, 1.5],
      [3.01, 0.06, 1.1],
      [4.17, 0.04, 0.7],
      [5.43, 0.025, 0.45],
    ]) {
      this.tone(this.world, t, f * ratio, decay, level * strength * 0.85, { reverb: 0.55 });
      this.tone(this.world, t, f * ratio * 1.004, decay * 0.8, level * strength * 0.3, { reverb: 0.3 });
    }
    this.burstNoise(this.world, t, 0.06, 2300, "bandpass", 0.3 * strength, 1, 0, 0.4);
  }

  // ---- outside ------------------------------------------------------------

  private distant(at: THREE.Vector3) {
    const dx = at.x - this.listener.x;
    const dz = at.z - this.listener.z;
    const d = Math.hypot(dx, at.y, dz);
    return { d, pan: this.pan(at.x, at.z), near: 1 / (1 + d / 75) };
  }

  launch(from: THREE.Vector3) {
    if (!this.ctx || this.frozen) return;
    const { d, pan, near } = this.distant(from);
    const t = this.ctx.currentTime + d / 343;
    this.tone(this.world, t, 520 + Math.random() * 220, 1.0, 0.012 * near, { to: 1500 + Math.random() * 500, pan, attack: 0.25 });
    this.burstNoise(this.world, t, 0.8, 3200, "bandpass", 0.03 * near, 2, pan, 0.2, 0.2);
  }

  boom(at: THREE.Vector3, kind: string, size: number, outdoors: number) {
    if (!this.ctx || this.frozen) return;
    const { d, pan, near } = this.distant(at);
    const t = this.ctx.currentTime + d / 343;
    const muffle = 0.45 + outdoors * 0.55;
    const level = Math.min(1.1, near * (0.45 + size / 22)) * muffle;
    const f = this.burstNoise(this.world, t, 1.1 + size * 0.05, 1900 * muffle * near + 380, "lowpass", level * 0.85, 0.7, pan, 0.55, 0.006);
    f.frequency.exponentialRampToValueAtTime(90, t + 1.2);
    this.tone(this.world, t, 88, 0.55, level * 0.55, { to: 34, pan });
    if (kind === "crackle" || kind === "willow" || kind === "text") {
      const n = kind === "text" ? 60 : 36;
      for (let i = 0; i < n; i++) {
        this.burstNoise(this.world, t + 0.5 + Math.random() * 1.6, 0.012, 2600 + Math.random() * 4200, "bandpass", level * 0.2 * Math.random(), 5, pan, 0.25);
      }
    }
  }

  cheer() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [freq, level] of [
      [520, 0.26],
      [950, 0.2],
      [1600, 0.09],
    ]) {
      this.burstNoise(this.world, t + Math.random() * 0.3, 5.5, freq, "bandpass", level, 1.6, (Math.random() - 0.5) * 0.8, 0.5, 0.9);
    }
    // whistles and whoops
    for (let i = 0; i < 14; i++) {
      const at = t + 0.2 + Math.random() * 4;
      this.tone(this.world, at, 700 + Math.random() * 900, 0.35, 0.018, { to: 900 + Math.random() * 1100, pan: Math.random() * 1.6 - 0.8, reverb: 0.6, attack: 0.06 });
    }
  }

  // ---- music --------------------------------------------------------------

  private startWaltz(delay = 0, rampIn = false) {
    if (!this.ctx || !this.waltz || this.waltzSource) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.waltz;
    src.loop = true;
    const at = this.ctx.currentTime + delay;
    if (rampIn) {
      src.playbackRate.setValueAtTime(0.05, at);
      src.playbackRate.exponentialRampToValueAtTime(1, at + 1.3);
    }
    src.connect(this.gramGain);
    src.start(at, this.waltzOffset % this.waltz.duration);
    this.waltzStartedAt = at;
    this.waltzSource = src;
  }

  /** Stops the record, winding down like a tired spring when `slow`. */
  private stopWaltz(slow: boolean) {
    const src = this.waltzSource;
    if (!src || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.waltzOffset += Math.max(0, t - this.waltzStartedAt);
    if (slow) {
      src.playbackRate.cancelScheduledValues(t);
      src.playbackRate.setValueAtTime(1, t);
      src.playbackRate.exponentialRampToValueAtTime(0.02, t + 1.1);
      src.stop(t + 1.15);
    } else {
      src.stop(t + 0.05);
    }
    this.waltzSource = null;
  }

  setGramophone(playing: boolean) {
    this.wantWaltz = playing;
    if (!this.ctx || this.frozen) return;
    this.burstNoise(this.guest, this.ctx.currentTime, 0.03, 1700, "bandpass", 0.3, 3, this.pan(-0.55, 3.84), 0.2);
    if (playing) this.startWaltz(0.15, true);
    else this.stopWaltz(true);
  }

  auldLangSyne() {
    if (!this.ctx || !this.auld) return;
    this.auldSource?.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = this.auld;
    const g = this.ctx.createGain();
    g.gain.value = 0.62;
    src.connect(g).connect(this.world);
    g.connect(this.reverbSend);
    src.start(this.ctx.currentTime + 0.1);
    this.auldSource = src;
  }

  stopAuld() {
    this.auldSource?.stop();
    this.auldSource = null;
  }

  // ---- time ---------------------------------------------------------------

  timeStop() {
    this.frozen = true;
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.stopWaltz(true);
    this.auldSource?.playbackRate.exponentialRampToValueAtTime(0.02, t + 1);
    this.auldSource?.stop(t + 1.05);
    this.auldSource = null;
    // the world winds down
    this.worldFilter.frequency.cancelScheduledValues(t);
    this.worldFilter.frequency.setValueAtTime(this.worldFilter.frequency.value, t);
    this.worldFilter.frequency.exponentialRampToValueAtTime(70, t + 0.85);
    this.world.gain.cancelScheduledValues(t);
    this.world.gain.setValueAtTime(this.world.gain.value, t);
    this.world.gain.linearRampToValueAtTime(0, t + 0.95);
    this.worldSend.gain.setTargetAtTime(0, t, 0.2);
    this.tone(this.guest, t, 140, 2.6, 0.6, { to: 27, reverb: 0.5, attack: 0.02 });
    this.burstNoise(this.guest, t, 1.3, 700, "lowpass", 0.35, 0.7, 0, 0.7, 0.02);
    this.shimmerGain.gain.cancelScheduledValues(t);
    this.shimmerGain.gain.setTargetAtTime(0.016, t + 1.2, 1.4);

    if (this.memory) {
      const src = ctx.createBufferSource();
      src.buffer = this.memory;
      src.loop = true;
      src.connect(this.memoryGain);
      src.start(t + 2.4);
      this.memorySource = src;
      this.memoryGain.gain.cancelScheduledValues(t);
      this.memoryGain.gain.setValueAtTime(0, t);
      this.memoryGain.gain.setValueAtTime(0, t + 2.4);
      this.memoryGain.gain.linearRampToValueAtTime(0.8, t + 5);
    }
  }

  timeResume() {
    this.frozen = false;
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    // a breath drawn backwards, then the world rushes in
    this.burstNoise(this.guest, t, 0.12, 2400, "bandpass", 0.42, 0.8, 0, 0.6, 0.7);
    this.tone(this.guest, t, 40, 0.5, 0.35, { to: 220, attack: 0.55, reverb: 0.4 });
    this.memoryGain.gain.cancelScheduledValues(t);
    this.memoryGain.gain.setTargetAtTime(0, t, 0.25);
    this.memorySource?.stop(t + 1.2);
    this.memorySource = null;
    this.shimmerGain.gain.cancelScheduledValues(t);
    this.shimmerGain.gain.setTargetAtTime(0, t, 0.2);
    this.worldFilter.frequency.cancelScheduledValues(t);
    this.worldFilter.frequency.setValueAtTime(70, t + 0.55);
    this.worldFilter.frequency.exponentialRampToValueAtTime(18000, t + 1.35);
    this.world.gain.cancelScheduledValues(t);
    this.world.gain.setValueAtTime(0, t + 0.55);
    this.world.gain.linearRampToValueAtTime(1, t + 1.1);
    this.worldSend.gain.setTargetAtTime(1, t + 0.6, 0.2);
    if (this.wantWaltz) this.startWaltz(0.65, true);
  }
}
