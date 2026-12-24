import type { Action } from "./scene/world";

export function soundtrack() {
  let audio: AudioContext | undefined, bus: GainNode, surf: BiquadFilterNode;
  let timer: number | undefined;
  let enabled = false;
  let musicTimer: number | undefined;
  const melody = [
    14, 16, 19, 23, 21, 19, 16, 12, 14, 16, 19, 26, 23, 19, 16, 14, 12, 16, 19, 21, 19, 16, 12, 9, 11, 14, 19, 21, 16,
    14, 11, 7,
  ];
  function stopMusic() {
    clearInterval(musicTimer);
    musicTimer = undefined;
  }
  function record() {
    if (musicTimer !== undefined) {
      stopMusic();
      return;
    }
    let i = 0;
    const next = () => {
      if (!enabled) return;
      const note = (n: number) => 130.8128 * Math.pow(2, n / 12);
      const f = note(melody[i]);
      tone(f, f, 0.018, 1.54, 0.122, "triangle");
      tone(f * 2, f * 2, 0.026, 0.535, 0.022);
      if (i % 4 === 0) {
        const bass = note([0, 0, -5, -5, -3, -3, -5, -5][i / 4]);
        tone(bass, bass, 0, 1.76, 0.139);
        tone(1.5 * bass, 1.5 * bass, 0.31, 1.1, 0.085);
      }
      i = (i + 1) % melody.length;
    };
    next();
    musicTimer = window.setInterval(next, 382);
  }
  function tone(hz: number, end: number, delay: number, length: number, volume: number, type: OscillatorType = "sine") {
    if (!enabled || !audio) return;
    const start = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, start);
    osc.frequency.exponentialRampToValueAtTime(end, start + length);
    gain.gain.setValueAtTime(0.00001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.04, length * 0.16));
    gain.gain.exponentialRampToValueAtTime(0.00001, start + length);
    osc.connect(gain).connect(bus);
    osc.start(start);
    osc.stop(start + length);
  }
  function start() {
    audio = new AudioContext();
    bus = audio.createGain();
    bus.gain.value = 0.5;
    bus.connect(audio.destination);
    // Filtered random pressure fluctuations with a slow tidal swell.
    const noise = audio.createBuffer(1, audio.sampleRate * 5, audio.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() - 0.5;
    const loop = audio.createBufferSource();
    loop.buffer = noise;
    loop.loop = true;
    surf = audio.createBiquadFilter();
    surf.type = "lowpass";
    surf.frequency.value = 310;
    surf.Q.value = 2;
    const swell = audio.createOscillator(),
      depth = audio.createGain();
    swell.frequency.value = 0.13;
    depth.gain.value = 166;
    swell.connect(depth).connect(surf.frequency);
    swell.start();
    loop.connect(surf).connect(bus);
    loop.start();
    timer = window.setInterval(() => {
      if (!enabled) return;
      const f = 300 + Math.random() * 430;
      tone(f, f * 1.72, 0, 0.235, 0.025);
      if (Math.random() > 0.54) tone(f * 1.3, f * 2, 0.1, 0.21, 0.018);
      if (Math.random() > 0.84) tone(146, 98, 0, 4.25, 0.061);
    }, 2450);
  }
  function toggle() {
    if (!audio) start();
    enabled = !enabled;
    if (enabled) {
      void audio!.resume();
      tone(523, 784, 0, 0.36, 0.14);
      tone(784, 1046, 0.11, 0.39, 0.1);
    } else {
      stopMusic();
      void audio!.suspend();
    }
    return enabled;
  }
  function play(action: Action) {
    if (!enabled) return;
    if (action === "music") record();
    if (action === "light") {
      tone(270, 91, 0, 0.083, 0.17, "square");
      tone(440, 330, 0.04, 0.055, 0.07, "triangle");
    }
    if (action === "desk") tone(587, 880, 0, 0.32, 0.11);
    if (action === "cat") {
      for (let i = 0; i < 42; i++) tone(86 + Math.sin(i * 0.22) * 16, 49, i * 0.047, 0.097, 0.123, "triangle");
    }
    if (action === "button") {
      tone(146, 56, 0, 0.4, 0.28, "triangle");
      const notes = [0, 4, 7, 11, 12, 16, 19, 24, 19, 16, 12, 7, 9, 11, 12, 16, 11, 12, 7, 4, 0];
      notes.forEach((n, i) => {
        const f = 196 * Math.pow(2, n / 12);
        const at = 0.52 + i * 0.29 + (i > 7 ? 0.59 : 0);
        tone(f, f, at, 1.15, 0.176, "triangle");
        tone(f * 1.5, f * 1.5, at + 0.12, 0.66, 0.039);
        if (i % 4 === 0) tone(f / 2, f / 2, at, 1.58, 0.083);
      });
      tone(740, 137, 8.42, 1.43, 0.14);
    }
  }
  return {
    toggle,
    play,
    isOn: () => enabled,
    dispose() {
      stopMusic();
      clearInterval(timer);
      void audio?.close();
    },
  };
}
