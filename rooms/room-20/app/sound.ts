// The wash, distant calls and glassy button tones are synthesized in the browser.
export function soundscape() {
  const audio = new AudioContext();
  const master = audio.createGain();
  master.gain.value = 0;
  master.connect(audio.destination);
  const echoes = audio.createDelay(2),
    send = audio.createGain(),
    muffle = audio.createBiquadFilter();
  muffle.frequency.value = 1630;
  send.gain.value = 0.34;
  echoes.delayTime.value = 0.48;
  echoes.connect(muffle).connect(send);
  send.connect(echoes);
  send.connect(master);
  function note(
    at: number,
    from: number,
    to: number,
    duration: number,
    amplitude: number,
    attack: number,
    pan = 0,
  ) {
    const osc = audio.createOscillator(),
      gain = audio.createGain(),
      position = audio.createStereoPanner();
    const t = audio.currentTime + at;
    osc.type = "sine";
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(amplitude, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    position.pan.value = pan;
    osc.connect(gain).connect(position);
    position.connect(master);
    position.connect(echoes);
    osc.start(t);
    osc.stop(t + duration + 0.01);
  }
  const buffer = audio.createBuffer(2, audio.sampleRate * 6, audio.sampleRate);
  for (let j = 0; j < 2; j++) {
    const data = buffer.getChannelData(j);
    for (let i = 0; i < data.length; i++) data[i] = 2 * Math.random() - 1;
  }
  const filter = audio.createBiquadFilter(),
    source = audio.createBufferSource();
  filter.type = "lowpass";
  filter.frequency.value = 330;
  const ebb = audio.createOscillator(),
    depth = audio.createGain();
  ebb.frequency.value = 0.093;
  depth.gain.value = 135;
  ebb.connect(depth).connect(filter.frequency);
  ebb.start();
  source.buffer = buffer;
  source.loop = true;
  source.connect(filter).connect(master);
  source.start();
  let enabled = false,
    tick = 0;
  const loop = window.setInterval(() => {
    if (!enabled) return;
    if (++tick % 19 === 1) {
      note(0, 143, 211, 5, 0.059, 0.91, -0.43);
      note(0.55, 198, 113, 6.3, 0.036, 2.4, 0.3);
    }
    if (Math.random() < 0.55) {
      const f = 289 + Math.random() * 570;
      note(0, f, f * 1.77, 0.195, 0.021, 0.026, Math.random() * 2 - 1);
    }
  }, 690);
  return {
    play(value: boolean) {
      enabled = value;
      void audio.resume();
      master.gain.setTargetAtTime(value ? 0.44 : 0, audio.currentTime, 0.118);
    },
    light() {
      if (enabled) {
        note(0, 1060, 247, 0.056, 0.11, 0.004);
        note(0.048, 516, 194, 0.067, 0.075, 0.005);
      }
    },
    red() {
      if (!enabled) return;
      note(0, 108, 48, 2, 0.36, 0.052);
      const melody = [293.66, 440, 587.33, 659.26, 880, 1108.73, 987.77, 880, 659.26, 587.33];
      melody.forEach((hz, i) =>
        note(0.14 + i * 0.56 + i * i * 0.059, hz, hz * 1.0012, 3.68, 0.12, 0.053, Math.sin(i * 1.25) * 0.68),
      );
    },
    dispose() {
      window.clearInterval(loop);
      void audio.close();
    },
  };
}
