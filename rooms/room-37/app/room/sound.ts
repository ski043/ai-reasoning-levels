// Synthesized fire, clockwork chimes and a little two-note steam whistle.
export function soundscape() {
  const ctx = new AudioContext();
  const volume = ctx.createGain();
  volume.gain.value = 0.36;
  volume.connect(ctx.destination);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  function rustle(time: number, duration: number, frequency: number, gain: number, loop = false) {
    const source = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      envelope = ctx.createGain();
    source.buffer = noise;
    source.loop = loop;
    filter.frequency.value = frequency;
    envelope.gain.setValueAtTime(gain, time);
    if (!loop) envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter).connect(envelope).connect(volume);
    source.start(time);
    if (!loop) source.stop(time + duration);
  }
  rustle(ctx.currentTime, 0, 264, 0.48, true);
  const timer = setInterval(() => {
    if (Math.random() > 0.26)
      rustle(
        ctx.currentTime,
        0.025 + Math.random() * 0.127,
        1205 + Math.random() * 6803,
        0.029 + Math.random() * 0.132,
      );
  }, 104);
  function tone(time: number, freq: number, gain: number, len: number, whistle = false) {
    const note = ctx.createOscillator(),
      env = ctx.createGain();
    note.frequency.setValueAtTime(freq, time);
    if (whistle) note.frequency.linearRampToValueAtTime(freq * 0.91, time + len);
    env.gain.setValueAtTime(0.00001, time);
    env.gain.linearRampToValueAtTime(gain, time + (whistle ? 0.082 : 0.014));
    env.gain.exponentialRampToValueAtTime(0.00001, time + len);
    note.connect(env).connect(volume);
    note.start(time);
    note.stop(time + len);
  }
  return {
    click() {
      rustle(ctx.currentTime, 0.063, 3146, 0.357);
    },
    train() {
      const now = ctx.currentTime;
      for (const beat of [0.16, 0.59, 6.57, 7])
        for (const f of [527, 661, 796]) tone(now + beat, f, 0.124, 0.72, true);
      for (let i = 0; i < 52; i++) {
        rustle(now + i * 0.235, 0.194, 653, i % 2 ? 0.25 : 0.19);
        const n = [0, 4, 7, 12, 11, 7, 4, 2, -3, 0, 4, 7, 9, 7, 4, 2][i % 16];
        const hz = 392 * 2 ** (n / 12);
        tone(now + i * 0.235, hz, 0.102, 1.5);
        tone(now + i * 0.235, hz * 2.003, 0.035, 1);
      }
    },
    dispose() {
      clearInterval(timer);
      void ctx.close();
    },
  };
}
