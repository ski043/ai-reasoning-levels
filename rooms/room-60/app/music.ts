export function music() {
  const audio = new AudioContext();
  const master = audio.createGain();
  master.gain.value = 0.5;
  master.connect(audio.destination);
  function note(frequency: number, duration: number, amplitude: number, delay = 0, attack = 0.025) {
    const oscillator = audio.createOscillator(),
      volume = audio.createGain();
    const start = audio.currentTime + delay;
    oscillator.frequency.value = frequency;
    oscillator.connect(volume);
    volume.connect(master);
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(amplitude, start + attack);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.1);
  }
  function chime(hz: number, delay: number) {
    for (const [ratio, vol] of [
      [1, 0.14],
      [2.01, 0.048],
      [2.99, 0.02],
      [4.1, 0.012],
    ])
      note(hz * ratio, 4.2 / Math.sqrt(ratio), vol, delay);
  }
  const tones = [392, 440, 587.33, 659.25, 880, 987.77, 1174.66];
  let beat = 0;
  const ambient = () => {
    const low = [146.83, 130.81, 98, 110][beat++ % 4];
    note(low, 9, 0.073, 0, 2.4);
    note(low * 1.5, 9, 0.04, 0.2, 2.7);
    chime(tones[Math.floor(Math.random() * 5)], 0.3);
    chime(tones[Math.floor(Math.random() * 7)], 1.93);
  };
  ambient();
  const interval = setInterval(ambient, 5200);
  return {
    celebrate() {
      note(73.42, 8, 0.27);
      note(147.14, 7, 0.2);
      [0, 1, 2, 4, 3, 2, 1, 2, 3, 4, 6].forEach((n, i) =>
        chime(tones[n], 0.27 * i + 1.62 + (i > 4 ? 0.83 : 0)),
      );
    },
    toggle() {
      note(961, 0.06, 0.094);
      note(550, 0.045, 0.12, 0.031);
    },
    stop() {
      clearInterval(interval);
      audio.close();
    },
  };
}
