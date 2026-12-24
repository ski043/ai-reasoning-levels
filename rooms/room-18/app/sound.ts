// A filtered noise bed, slow beating partials and glass tones, all synthesized locally.
export function soundscape() {
  const ctx = new AudioContext();
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(ctx.destination);
  const water = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
  const data = water.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const wave = ctx.createBufferSource();
  wave.buffer = water;
  wave.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.frequency.value = 225;
  filter.Q.value = 0.7;
  wave.connect(filter);
  filter.connect(gain);
  wave.start();
  function swell(f: number, level: number, speed: number) {
    const osc = ctx.createOscillator(),
      g = ctx.createGain(),
      lfo = ctx.createOscillator(),
      depth = ctx.createGain();
    osc.frequency.value = f;
    g.gain.value = level;
    lfo.frequency.value = speed;
    depth.gain.value = level * 0.8;
    lfo.connect(depth);
    depth.connect(g.gain);
    osc.connect(g);
    g.connect(gain);
    osc.start();
    lfo.start();
  }
  swell(73.42, 0.073, 0.088);
  swell(110, 0.036, 0.13);
  swell(146.84, 0.028, 0.063);
  swell(220.2, 0.011, 0.09);
  function note(freq: number, delay: number, len: number, level: number, slide = 1) {
    const osc = ctx.createOscillator(),
      g = ctx.createGain(),
      t = ctx.currentTime + delay;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * slide, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + Math.min(0.03, len * 0.16));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(g);
    g.connect(gain);
    osc.start(t);
    osc.stop(t + len);
  }
  return {
    enabled(value: boolean) {
      if (value) void ctx.resume();
      gain.gain.setTargetAtTime(value ? 0.54 : 0, ctx.currentTime, 0.08);
    },
    click() {
      note(664, 0, 0.066, 0.19, 0.33);
      note(237, 0.032, 0.09, 0.12, 0.71);
    },
    bloom() {
      note(147, 0, 3, 0.22, 0.502);
      const chord = [293.66, 440, 587.33, 659.26, 880, 987.77, 1174.66];
      for (let i = 0; i < 30; i++) {
        const f = chord[(i * 3 + Math.floor(i / 4)) % 7];
        note(f, i * 0.392, 2.64, 0.078, 1.007);
        note(f * 2.004, i * 0.392, 1.66, 0.018, 0.997);
      }
    },
    dispose() {
      void ctx.close();
    },
  };
}
