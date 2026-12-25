// A loop of filtered wheel noise under a small three-part bell instrument.
// Everything is synthesized locally, after the guest enables sound.
export class Soundscape {
  private audio = new AudioContext();
  private master = this.audio.createGain();
  private on = false;
  private performance: GainNode | null = null;
  constructor() {
    const ctx = this.audio;
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    const count = ctx.sampleRate * 6;
    const buffer = ctx.createBuffer(1, count, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < count; i++) {
      const t = i / ctx.sampleRate,
        beat = t % 0.75;
      const white = 2 * Math.random() - 1;
      brown = brown * 0.983 + white * 0.017;
      const hit = (phase: number) => Math.exp(-phase * 19) * Math.sin(phase * 231);
      const wheels = hit(beat) + 0.53 * hit((beat + 0.573) % 0.75);
      samples[i] =
        brown * 0.57 + white * 0.013 + wheels * (0.031 + 0.095 * white) + 0.007 * Math.sin(t * Math.PI * 104);
    }
    const loop = ctx.createBufferSource(),
      low = ctx.createBiquadFilter();
    loop.buffer = buffer;
    loop.loop = true;
    low.frequency.value = 720;
    loop.connect(low).connect(this.master);
    loop.start();
  }
  toggle() {
    this.on = !this.on;
    if (this.on) this.audio.resume();
    this.master.gain.setTargetAtTime(this.on ? 0.73 : 0, this.audio.currentTime, 0.056);
    if (this.on)
      [0, 7, 14].forEach((n, i) => this.bell(n, this.audio.currentTime + i * 0.116, 0.055, this.master));
    return this.on;
  }
  private note(
    hz: number,
    start: number,
    duration: number,
    strength: number,
    bus: GainNode,
    shape: OscillatorType = "sine",
  ) {
    const tone = this.audio.createOscillator();
    const level = this.audio.createGain();
    tone.type = shape;
    tone.frequency.value = hz;
    level.gain.setValueAtTime(0.00001, start);
    level.gain.exponentialRampToValueAtTime(strength, start + 0.007);
    level.gain.exponentialRampToValueAtTime(0.00001, start + duration);
    tone.connect(level).connect(bus);
    tone.start(start);
    tone.stop(start + duration + 0.01);
  }
  private bell(step: number, start: number, volume: number, bus: GainNode) {
    const pitch = 523.251 * Math.pow(2, step / 12);
    this.note(pitch, start, 2.24, volume, bus);
    this.note(pitch * 2.006, start, 1.05, volume * 0.37, bus);
    this.note(pitch * 4.106, start, 0.51, volume * 0.12, bus);
  }
  play(action: "lights" | "surprise" | "reset") {
    const now = this.audio.currentTime;
    if (action !== "lights" && this.performance) this.performance.gain.setTargetAtTime(0, now, 0.066);
    if (!this.on || action === "reset") return;
    this.note(412, now, 0.042, 0.126, this.master, "triangle");
    this.note(232, now + 0.042, 0.063, 0.112, this.master, "triangle");
    if (action === "lights") return;
    const chimes = this.audio.createGain();
    this.performance = chimes;
    chimes.connect(this.master);
    const motif = [
      0, 4, 7, 11, 14, 16, 19, 23, 24, 19, 16, 14, 12, 7, 9, 12, 14, 9, 11, 14, 16, 12, 7, 4, 5, 9, 12, 17,
      16, 14, 12, 7, 11, 14, 16, 19, 24,
    ];
    motif.forEach((step, i) => this.bell(step, now + 0.185 + i * 0.221, i % 4 === 0 ? 0.087 : 0.049, chimes));
    [0, 4, 0, -3, -5, -8, -7, -5, 0].forEach((step, i) => {
      const t = now + 0.191 + i * 0.884;
      this.note(130.81 * 2 ** (step / 12), t, 2.419, 0.081, chimes, "triangle");
      this.bell(step - 5, t + 0.44, 0.038, chimes);
    });
  }
  dispose() {
    this.audio.close();
  }
}
