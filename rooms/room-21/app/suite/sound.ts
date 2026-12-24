// The ocean, resonant hull, bell and jellyfish chord are synthesized entirely
// in the browser. No context is created until the guest turns on sound.
export function oceanAudio() {
  let context: AudioContext | undefined;
  let output: GainNode;
  let noise: AudioBuffer;
  let nextCall = 0;
  let active = false;
  let chime: GainNode | undefined;

  function note(
    at: number,
    from: number,
    to: number,
    duration: number,
    volume: number,
    attack = 0.019,
    pan = 0,
    destination = output,
  ) {
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const stereo = context.createStereoPanner();
    oscillator.frequency.setValueAtTime(from, at);
    oscillator.frequency.exponentialRampToValueAtTime(to, at + duration);
    gain.gain.setValueAtTime(0.00001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.00001, at + duration);
    stereo.pan.value = pan;
    oscillator.connect(gain).connect(stereo).connect(destination);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.04);
  }
  function init() {
    context = new AudioContext();
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -13;
    compressor.ratio.value = 4;
    compressor.connect(context.destination);
    output = context.createGain();
    output.gain.value = 0;
    output.connect(compressor);
    const sampleRate = context.sampleRate;
    noise = context.createBuffer(2, sampleRate * 7, sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const buffer = noise.getChannelData(channel);
      let brown = 0;
      for (let i = 0; i < buffer.length; i++) {
        brown = brown * 0.987 + (Math.random() - 0.5) * 0.141;
        buffer[i] = brown;
      }
    }
    const waves = context.createBufferSource();
    waves.buffer = noise;
    waves.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 232;
    filter.Q.value = 0.62;
    const modulator = context.createOscillator();
    const variation = context.createGain();
    variation.gain.value = 126;
    modulator.frequency.value = 0.103;
    modulator.connect(variation).connect(filter.frequency);
    modulator.start();
    const level = context.createGain();
    level.gain.value = 0.22;
    waves.connect(filter).connect(level).connect(output);
    waves.start();
    // A pair of softly beating, near-unison glass resonances.
    for (const frequency of [73.416, 73.58, 110, 146.83]) {
      const oscillator = context.createOscillator(),
        down = context.createGain();
      oscillator.frequency.value = frequency;
      down.gain.value = frequency > 100 ? 0.012 : 0.029;
      oscillator.connect(down).connect(output);
      oscillator.start();
    }
  }
  function click() {
    if (!context || !active) return;
    const t = context.currentTime;
    note(t, 820, 181, 0.059, 0.165, 0.002);
    note(t + 0.035, 416, 210, 0.085, 0.105, 0.003);
  }
  function ping() {
    if (!context || !active) return;
    const t = context.currentTime;
    note(t, 987.77, 987.02, 1.621, 0.095, 0.004);
    note(t, 1981, 1976, 0.734, 0.039, 0.003);
    note(t, 2966, 2946, 0.52, 0.029, 0.003);
  }
  function bloom() {
    if (!context || !active) return;
    const t = context.currentTime;
    if (chime) chime.gain.setTargetAtTime(0, t, 0.1);
    chime = context.createGain();
    chime.connect(output);
    note(t, 152, 45, 1.88, 0.31, 0.021, 0, chime);
    // The first phrase ascends with the bloom, the second resolves as it recedes.
    const score = [
      [0, 293.66],
      [0.62, 440],
      [1.28, 587.33],
      [1.92, 659.25],
      [2.77, 880],
      [3.68, 739.99],
      [4.29, 493.88],
      [5.12, 440],
      [6.58, 587.33],
      [7.24, 739.99],
      [7.83, 880],
      [8.77, 1174.66],
      [9.61, 987.77],
      [10.28, 739.99],
      [11.14, 659.25],
      [12.02, 440],
      [12.41, 293.66],
    ];
    for (const [i, [delay, hz]] of score.entries()) {
      const pan = 0.53 * Math.sin(i * 1.683);
      note(t + delay, hz * 1.005, hz, 2.86, 0.093, 0.041, pan, chime);
      note(t + delay + 0.19, hz, hz, 2.49, 0.031, 0.081, -pan, chime);
      note(t + delay, hz * 2.003, hz * 2, 0.87, 0.029, 0.009, pan, chime);
    }
    for (let i = 0; i < 4; i++)
      note(t + 1.17 + i * 2.49, 110 * 2 ** (i / 12), 165, 4.19, 0.073, 1.026, -0.52 + i * 0.26, chime);
  }
  function update() {
    if (!active || !context || context.currentTime < nextCall) return;
    const t = context.currentTime;
    nextCall = t + 7 + Math.random() * 9;
    const side = Math.random() - 0.5;
    note(t, 181, 243, 4.31, 0.042, 1.71, side);
    note(t + 1.44, 217, 124, 4.93, 0.039, 1.51, side + 0.16);
    for (let i = 0; i < 7; i++) {
      const hz = 350 + Math.random() * 583;
      note(
        t + Math.random() * 5,
        hz,
        hz * (1.1 + Math.random() * 0.42),
        0.173,
        0.02,
        0.026,
        Math.random() * 1.6 - 0.8,
      );
    }
  }
  return {
    async toggle() {
      if (!context) init();
      if (!context) return false;
      if (active) {
        active = false;
        output.gain.setTargetAtTime(0, context.currentTime, 0.021);
        return false;
      }
      await context.resume();
      active = true;
      output.gain.setTargetAtTime(0.612, context.currentTime, 0.138);
      note(context.currentTime + 0.048, 527, 584, 0.726, 0.079);
      return true;
    },
    visibility(hidden: boolean) {
      if (context && active) {
        if (hidden) void context.suspend().catch(() => {});
        else void context.resume().catch(() => {});
      }
    },
    click,
    ping,
    bloom,
    update,
    dispose() {
      if (context) void context.close().catch(() => {});
    },
  };
}
