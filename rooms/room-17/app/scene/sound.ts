// All sounds are synthesized locally, starting only on a user gesture.
export function sound() {
  const ctx = new AudioContext(),
    master = ctx.createGain();
  master.connect(ctx.destination);
  master.gain.value = 0.33;
  const noise = ctx.createBuffer(1, ctx.sampleRate * 8, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const wash = ctx.createBufferSource(),
    filter = ctx.createBiquadFilter();
  wash.buffer = noise;
  wash.loop = true;
  filter.frequency.value = 320;
  filter.Q.value = 0.25;
  wash.connect(filter).connect(master);
  wash.start();
  const swell = ctx.createOscillator(),
    depth = ctx.createGain();
  swell.frequency.value = 0.11;
  depth.gain.value = 175;
  swell.connect(depth).connect(filter.frequency);
  swell.start();
  function tone(hz: number, delay: number, length: number, volume: number) {
    const wave = ctx.createOscillator(),
      gain = ctx.createGain(),
      at = ctx.currentTime + delay;
    wave.frequency.value = hz;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.12, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    wave.connect(gain).connect(master);
    wave.start(at);
    wave.stop(at + length);
  }
  function call() {
    tone(98, 0, 7, 0.09);
    tone(147, 1.8, 6, 0.06);
    tone(196.8, 2, 7, 0.028);
  }
  call();
  const timer = setInterval(call, 13700);
  return {
    click() {
      tone(660, 0, 0.11, 0.23);
      tone(270, 0.02, 0.16, 0.22);
    },
    bloom() {
      for (let i = 0; i < 23; i++)
        tone([293.66, 440, 587.33, 659.25, 880, 1174.66, 1320][(i * 3) % 7], i * 0.5, 3.7, 0.084);
    },
    stop() {
      clearInterval(timer);
      void ctx.close();
    },
  };
}
