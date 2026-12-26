// All sounds are generated locally from oscillators and filtered noise.
export class Soundscape {
  private audio?: AudioContext;
  private bus?: GainNode;
  private loop = 0;
  private noise?: AudioBuffer;
  enabled = false;

  set(on: boolean) {
    if (!this.audio && on) this.start();
    this.enabled = on;
    if (this.audio && this.bus) {
      if (on) void this.audio.resume();
      this.bus.gain.setTargetAtTime(on ? 0.36 : 0, this.audio.currentTime, 0.09);
    }
  }
  private start() {
    const a = (this.audio = new AudioContext());
    const bus = (this.bus = a.createGain());
    bus.gain.value = 0;
    bus.connect(a.destination);
    const buffer = (this.noise = a.createBuffer(1, a.sampleRate * 4, a.sampleRate));
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const hiss = a.createBufferSource();
    hiss.buffer = buffer;
    hiss.loop = true;
    const filter = a.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 360;
    const lfo = a.createOscillator(),
      gain = a.createGain();
    lfo.frequency.value = 0.096;
    gain.gain.value = 87;
    lfo.connect(gain).connect(filter.frequency);
    lfo.start();
    hiss.connect(filter).connect(bus);
    hiss.start();
    let measure = 0;
    const phrase = () => {
      const notes = [146.83, 220, 293.66, 369.99, 440, 554.37, 659.25, 880];
      const root = [73.42, 61.74, 55, 82.41][measure % 4];
      this.note(root, 6, 0.065, 0, root, 1.3);
      this.note(root * 1.5, 5.9, 0.032, 0.3, root * 1.5, 1.8);
      for (let j = 0; j < 3; j++) {
        const n = notes[Math.floor(Math.random() * notes.length)];
        this.note(n, 3.8, 0.047, 0.31 + j * 1.19, n, 0.067);
        this.note(2 * n + 0.7, 2.8, 0.019, 0.31 + j * 1.19, n * 2, 0.061);
      }
      if (measure % 3 === 0) {
        this.note(268, 3.1, 0.038, 1.4, 93, 0.8);
        this.note(543, 2.6, 0.012, 1.7, 189, 0.57);
      }
      measure++;
    };
    phrase();
    this.loop = window.setInterval(phrase, 5100);
  }
  private note(freq: number, duration: number, power: number, delay = 0, to = freq, attack = 0.006) {
    const a = this.audio;
    if (!a || !this.bus) return;
    const o = a.createOscillator(),
      g = a.createGain(),
      t = a.currentTime + delay;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + duration);
    g.gain.setValueAtTime(0.00001, t);
    g.gain.exponentialRampToValueAtTime(power, t + attack);
    g.gain.exponentialRampToValueAtTime(0.00001, t + duration);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + duration + 0.05);
  }
  click() {
    this.note(670, 0.066, 0.48, 0, 119);
    this.note(328, 0.14, 0.32, 0.044, 119);
  }
  midnight() {
    this.click();
    for (let i = 0; i < 3; i++) {
      this.note(523.25, 0.88, 0.26, i + 0.05);
      this.note(1047, 0.67, 0.11, i + 0.05);
    }
    [261.63, 392, 523.25, 659.25, 784, 1046.5, 1318.5, 1568].forEach((n, i) => {
      this.note(n, 5.2, 0.17, 3 + i * 0.109);
      this.note(n * 1.002, 4.4, 0.1, 3 + i * 0.109);
    });
    for (let i = 0; i < 9; i++) {
      const a = this.audio;
      if (!a || !this.bus || !this.noise) break;
      const d = 3 + i * 0.81;
      this.note(115, 1.61, 0.37, d, 31);
      const boom = a.createBufferSource(),
        f = a.createBiquadFilter(),
        g = a.createGain(),
        t = a.currentTime + d;
      boom.buffer = this.noise;
      f.type = "lowpass";
      f.frequency.setValueAtTime(1700, t);
      f.frequency.exponentialRampToValueAtTime(66, t + 1.4);
      g.gain.setValueAtTime(0.53, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
      boom.connect(f).connect(g).connect(this.bus);
      boom.start(t);
      boom.stop(t + 1.5);
    }
  }
  close() {
    window.clearInterval(this.loop);
    void this.audio?.close();
  }
}
