import { rng } from "./craft";

// All sounds start here, from oscillators and a little filtered noise.
export function score() {
  const c = new AudioContext();
  const master = c.createGain();
  master.gain.value = 0.54;
  master.connect(c.destination);
  const random = rng(125);
  const noise = c.createBuffer(1, Math.floor(c.sampleRate * 3), c.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1;

  function envelope(start: number, volume: number, attack: number, length: number) {
    const gain = c.createGain();
    gain.gain.setValueAtTime(0.00001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.00001, start + length);
    gain.connect(master);
    return gain;
  }
  function tone(
    start: number,
    hz: number,
    volume: number,
    attack: number,
    length: number,
    type: OscillatorType = "sine",
    bend = 1,
  ) {
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz * bend, start);
    osc.frequency.exponentialRampToValueAtTime(hz, start + attack);
    osc.connect(envelope(start, volume, attack, length));
    osc.start(start);
    osc.stop(start + length);
  }
  function hiss(start: number, hz: number, volume: number, length: number, attack = 0.003) {
    const source = c.createBufferSource();
    source.buffer = noise;
    const filter = c.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = hz;
    filter.Q.value = 0.96;
    source.connect(filter).connect(envelope(start, volume, attack, length));
    source.start(start, random());
    source.stop(start + length);
  }
  const embers = c.createBufferSource();
  embers.buffer = noise;
  embers.loop = true;
  const low = c.createBiquadFilter(),
    volume = c.createGain();
  low.type = "lowpass";
  low.frequency.value = 460;
  volume.gain.value = 0.169;
  embers.connect(low).connect(volume).connect(master);
  embers.start();
  const freq = (key: number) => 440 * 2 ** ((key - 69) / 12);
  function chime(time: number, note: number, v: number) {
    const h = freq(note);
    tone(time, h, v, 0.009, 2.64);
    tone(time + 0.004, h * 2.002, v * 0.32, 0.003, 0.991);
    tone(time, h * 4.18, v * 0.081, 0.002, 0.27);
    tone(time + 0.194, h, v * 0.089, 0.021, 2.28);
  }
  // A twelve-bar music box waltz with a soft bowed bass.
  const tune = [
    [74, 81, 78, 0, 76, 74],
    [73, 0, 69, 0, 76, 0],
    [71, 78, 74, 0, 73, 71],
    [69, 0, 0, 66, 0, 0],
    [67, 74, 78, 0, 79, 0],
    [76, 0, 73, 0, 69, 0],
    [74, 0, 78, 81, 83, 0],
    [81, 0, 0, 0, 0, 0],
    [83, 0, 79, 0, 74, 0],
    [78, 0, 74, 0, 71, 0],
    [73, 76, 69, 0, 73, 0],
    [74, 0, 0, 0, 0, 0],
  ];
  const bass = [50, 45, 47, 42, 43, 45, 50, 45, 43, 47, 45, 50];
  let beat = 0,
    nextBeat = c.currentTime + 0.08,
    nextSpark = c.currentTime,
    nextTrain = -20;
  function schedule() {
    const now = c.currentTime;
    if (c.state === "suspended") return;
    if (nextSpark < now) nextSpark = now;
    while (nextSpark < now + 0.48) {
      hiss(nextSpark, 420 + random() * 3000, 0.034 + random() * 0.12, 0.026 + random() * 0.144);
      nextSpark += 0.041 + random() ** 3 * 0.816;
    }
    if (nextBeat < now) nextBeat = now + 0.01;
    while (nextBeat < now + 0.41) {
      const bar = Math.floor(beat / 6) % tune.length,
        step = beat % 6;
      const note = tune[bar][step];
      const v = nextBeat - nextTrain < 13 ? 0.25 : 1;
      if (step === 0) {
        tone(nextBeat, freq(bass[bar]), v * 0.061, 0.247, 3.411, "triangle");
        tone(nextBeat, freq(bass[bar] + 7), v * 0.038, 0.328, 2.818);
      }
      if (note) chime(nextBeat, note, 0.089 * v);
      if (step === 2 || step === 4)
        tone(nextBeat, freq(bass[bar] + (step === 2 ? 19 : 12)), 0.027 * v, 0.022, 1.247);
      nextBeat += 0.395;
      beat++;
    }
  }
  const timer = setInterval(schedule, 139);
  let enabled = true;
  return {
    enable(value: boolean) {
      enabled = value;
      if (value) void c.resume();
      else void c.suspend();
    },
    click() {
      if (!enabled) return;
      hiss(c.currentTime, 1679, 0.341, 0.045);
      tone(c.currentTime, 314, 0.137, 0.003, 0.093, "triangle", 1.74);
    },
    express() {
      if (!enabled) return;
      const now = (nextTrain = c.currentTime);
      for (const [i, note] of [62, 69, 74, 78, 81, 86, 90].entries()) chime(now + i * 0.071, note, 0.11);
      for (const at of [0.49, 1.213, 5.01, 5.65]) {
        const h = at < 2 ? 1 : 0.8;
        for (const hz of [367, 464, 549]) {
          tone(
            now + at,
            hz,
            0.042 * h,
            0.092,
            at === 1.213 || at === 5.65 ? 1.529 : 0.724,
            "triangle",
            0.897,
          );
          tone(now + at, hz * 1.01, 0.018 * h, 0.097, 0.823, "sine", 0.912);
        }
        hiss(now + at, 2359, 0.05, 0.67, 0.084);
      }
      for (let i = 0; i < 47; i++) {
        const t = now + 0.63 + i * 0.216;
        hiss(t, i % 2 ? 571 : 409, i % 2 ? 0.14 : 0.222, 0.218, 0.013);
        if (i % 3 === 0) chime(t, [86, 81, 90, 93, 88, 85, 83, 81][~~(i / 3) % 8], 0.056);
      }
      for (const [i, note] of [78, 81, 86, 90, 93, 98].entries()) chime(now + 11.19 + i * 0.161, note, 0.083);
    },
    dispose() {
      clearInterval(timer);
      void c.close();
    },
  };
}
