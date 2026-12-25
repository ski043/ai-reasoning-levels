import { randomStream } from "./random";

// Original score and foley. The only sources are oscillators and noise.
export class CarriageAudio {
  private context?: AudioContext;
  private master?: GainNode;
  private dry?: GainNode;
  private noise?: AudioBuffer;
  private timer?: number;
  private muteTimer?: number;
  private nextBeat = 0;
  private beat = 0;
  private wind?: GainNode;
  private flying = false;
  private on = false;
  private melody = [
    76, 0, 79, 81, 79, 0, 76, 0, 74, 0, 71, 74, 76, 0, 0, 0, 72, 0, 76, 79, 84, 0, 81, 0, 79, 0, 76, 74, 71,
    0, 0, 0, 69, 72, 76, 0, 81, 0, 79, 76, 74, 0, 78, 81, 83, 0, 81, 0, 79, 0, 76, 79, 74, 0, 71, 74, 72, 0,
    0, 0, 0, 0, 0, 0,
  ];
  private chords = [
    [48, 55, 64],
    [43, 50, 59],
    [45, 52, 60],
    [40, 47, 55],
    [41, 48, 57],
    [43, 50, 62],
    [43, 50, 59],
    [48, 55, 60],
  ];

  private syncPlayback = () => {
    const ctx = this.context;
    if (!ctx || ctx.state === "closed") return;
    const play = this.on && !document.hidden;
    if (play && ctx.state !== "running") void ctx.resume();
    else if (!play && ctx.state === "running") void ctx.suspend();
  };

  private init() {
    const ctx = new AudioContext();
    this.context = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    const random = randomStream(751);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = random(-1, 1);
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.784), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const channel = ir.getChannelData(c);
      for (let j = 0; j < channel.length; j++)
        channel[j] = random(-1, 1) * (1 - j / channel.length) ** 3.12;
    }
    const echo = ctx.createConvolver();
    echo.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.244;
    echo.connect(wet).connect(this.master);
    this.dry = ctx.createGain();
    this.dry.connect(echo);
    this.dry.connect(this.master);
    // Wheel noise and a quiet continuous draft through the carriage.
    this.rumble(113, 0.626, "lowpass");
    this.wind = this.rumble(423, 0.081, "bandpass");
    this.nextBeat = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 91);
    document.addEventListener("visibilitychange", this.syncPlayback);
  }
  private rumble(hz: number, amount: number, type: BiquadFilterType) {
    const ctx = this.context!;
    const source = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      out = ctx.createGain();
    source.buffer = this.noise!;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = 0.62;
    out.gain.value = amount;
    source.connect(filter).connect(out).connect(this.master!);
    source.start();
    return out;
  }
  private tone(
    frequency: number,
    when: number,
    duration: number,
    volume: number,
    attack = 0.007,
    type: OscillatorType = "sine",
    bend = 0,
  ) {
    const ctx = this.context!;
    const osc = ctx.createOscillator(),
      envelope = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    if (bend) osc.frequency.exponentialRampToValueAtTime(frequency * bend, when + duration);
    envelope.gain.setValueAtTime(0, when);
    envelope.gain.linearRampToValueAtTime(volume, when + attack);
    envelope.gain.exponentialRampToValueAtTime(0.00001, when + duration);
    osc.connect(envelope).connect(this.dry!);
    osc.start(when);
    osc.stop(when + duration + 0.02);
  }
  private bell(midi: number, t: number, amount: number) {
    const hz = 440 * 2 ** ((midi - 69) / 12);
    this.tone(hz, t, 2.882, 0.067 * amount);
    this.tone(hz * 2.004, t, 0.89, 0.019 * amount);
    this.tone(hz * 3.008, t, 0.25, 0.011 * amount);
    this.tone(hz * 4.11, t, 1.116, 0.004 * amount);
  }
  private schedule() {
    const ctx = this.context!;
    if (!this.on || ctx.state !== "running") return;
    if (this.nextBeat < ctx.currentTime - 0.5) this.nextBeat = ctx.currentTime + 0.086;
    while (this.nextBeat < ctx.currentTime + 0.28) {
      const b = this.beat % 64,
        t = this.nextBeat;
      if (!this.flying) {
        if (this.melody[b]) this.bell(this.melody[b], t, 0.616);
        const chord = this.chords[Math.floor(b / 8)];
        if (b % 8 === 0)
          for (const pitch of chord)
            this.tone(440 * 2 ** ((pitch - 69) / 12), t, 4.69, 0.027, 0.594, "triangle");
        if (b % 2 === 0) {
          this.tone(91, t, 0.115, 0.067, 0.009, "sine", 0.48);
          this.tone(144, t + 0.113, 0.096, 0.031, 0.006, "triangle", 0.58);
        }
      }
      this.beat++;
      this.nextBeat += 0.342;
    }
  }
  toggle(enabled: boolean) {
    if (!this.context && enabled) this.init();
    const ctx = this.context;
    if (!ctx) return;
    this.on = enabled;
    clearTimeout(this.muteTimer);
    if (enabled) this.syncPlayback();
    else this.muteTimer = window.setTimeout(this.syncPlayback, 650);
    this.master!.gain.setTargetAtTime(enabled ? 0.684 : 0, ctx.currentTime, 0.069);
    if (enabled) this.bell(76, ctx.currentTime + 0.02, 0.59);
  }
  click(high: boolean) {
    if (!this.on) return;
    const t = this.context!.currentTime;
    this.tone(high ? 731 : 585, t, 0.059, 0.082, 0.001, "triangle", 0.38);
    this.tone(high ? 214 : 164, t + 0.029, 0.046, 0.079, 0.002, "sine", 0.62);
  }
  flight(start: boolean) {
    this.flying = start;
    if (!this.on) return;
    const t = this.context!.currentTime;
    this.wind!.gain.setTargetAtTime(start ? 0.225 : 0.081, t, 1.286);
    if (start) {
      this.click(false);
      for (const [i, p] of [60, 67, 72, 76, 79, 83, 84, 88, 91, 96].entries())
        this.bell(p, t + 0.346 + i * 0.136, 1.014);
      for (const hz of [293.66, 369.99, 440]) this.tone(hz, t + 0.45, 2.88, 0.031, 0.586, "triangle", 1.05);
    } else this.bell(72, t, 0.6);
  }
  dispose() {
    document.removeEventListener("visibilitychange", this.syncPlayback);
    clearTimeout(this.muteTimer);
    if (this.timer) clearInterval(this.timer);
    if (this.context) void this.context.close();
  }
}
