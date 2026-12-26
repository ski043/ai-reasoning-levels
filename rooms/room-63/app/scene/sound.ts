// All sound is synthesized. Filtered noise provides the fire, wind and
// firework tails. The bell is a bank of independently decaying partials.
export function soundscape() {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = 0.55;
  const limiter = ctx.createDynamicsCompressor();
  master.connect(limiter).connect(ctx.destination);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const bed = (cutoff: number) => {
    const node = ctx.createBufferSource();
    node.buffer = noise;
    node.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.value = 0;
    node.connect(filter).connect(g).connect(master);
    node.start();
    return g.gain;
  };
  const fire = bed(290),
    wind = bed(760);
  function noiseHit(start: number, duration: number, gain: number, cutoff: number) {
    const node = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      env = ctx.createGain();
    node.buffer = noise;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoff, start);
    filter.frequency.exponentialRampToValueAtTime(cutoff * 0.22, start + duration);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(gain, start + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    node.connect(filter).connect(env).connect(master);
    node.start(start, Math.random());
    node.stop(start + duration);
  }
  function note(start: number, freq: number, amplitude: number, duration: number, endFreq = freq) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
    env.gain.setValueAtTime(0.00001, start);
    env.gain.exponentialRampToValueAtTime(amplitude, start + 0.009);
    env.gain.exponentialRampToValueAtTime(0.00001, start + duration);
    osc.connect(env).connect(master);
    osc.start(start);
    osc.stop(start + duration);
  }
  let next = 0,
    outside: boolean | undefined;
  return {
    enable(value: boolean) {
      if (value) void ctx.resume();
      master.gain.setTargetAtTime(value ? 0.55 : 0, ctx.currentTime, 0.05);
    },
    update(isOutside: boolean) {
      if (isOutside !== outside) {
        outside = isOutside;
        fire.setTargetAtTime(outside ? 0.035 : 0.17, ctx.currentTime, 0.34);
        wind.setTargetAtTime(outside ? 0.15 : 0.015, ctx.currentTime, 0.47);
      }
      if (ctx.currentTime > next) {
        next = ctx.currentTime + 0.08 + Math.random() ** 2 * 0.59;
        noiseHit(
          next,
          0.025 + Math.random() * 0.08,
          (outside ? 0.008 : 0.085) * Math.random(),
          2900 + Math.random() * 3100,
        );
      }
    },
    click() {
      noiseHit(ctx.currentTime, 0.061, 0.41, 2100);
      note(ctx.currentTime, 760, 0.068, 0.045, 180);
    },
    bell(frequency: number) {
      for (const [p, g, d] of [
        [1, 0.16, 4],
        [2.007, 0.054, 2.6],
        [2.695, 0.022, 2],
        [4.01, 0.018, 1.4],
        [5.42, 0.006, 0.8],
      ]) {
        note(ctx.currentTime, frequency * p, g, d);
      }
    },
    burst() {
      const t = ctx.currentTime + 0.11;
      noiseHit(t, 1.7, 0.81, 415);
      noiseHit(t, 0.67, 0.26, 4200);
      note(t, 105, 0.21, 0.78, 30);
      for (let i = 0; i < 18; i++) noiseHit(t + 0.11 + Math.random() * 0.88, 0.17, Math.random() * 0.085, 4100);
    },
    dispose() {
      void ctx.close();
    },
  };
}
