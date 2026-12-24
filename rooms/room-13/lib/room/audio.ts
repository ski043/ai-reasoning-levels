/** Every sound in the room, made from oscillators and noise. */
import { random } from "./shared";

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// "The Sleeper's Waltz": D minor, sixteen bars of three beats, written for this room.
// Melody as [note, beats]; harmony as one chord a bar.
const MELODY: [number, number][] = [
  [69, 2], [65, 1], [62, 2], [64, 1], [65, 1], [67, 1], [69, 1], [64, 3],
  [67, 2], [64, 1], [60, 2], [62, 1], [64, 1], [65, 1], [67, 1], [69, 3],
  [74, 2], [72, 1], [69, 2], [65, 1], [67, 1], [69, 1], [70, 1], [69, 2], [67, 1],
  [65, 2], [64, 1], [62, 2], [65, 1], [64, 2], [61, 1], [62, 3],
];
const CHORDS: Record<string, [number, number[]]> = {
  Dm: [38, [57, 62, 65]],
  A: [33, [57, 61, 64]],
  C: [36, [55, 60, 64]],
  F: [41, [57, 60, 65]],
  Bb: [34, [58, 62, 65]],
  Gm: [31, [55, 58, 62]],
};
const HARMONY = ["Dm", "Dm", "Dm", "A", "C", "C", "C", "F", "Bb", "F", "Gm", "Dm", "Dm", "Bb", "A", "Dm"];
const BEAT = 0.43;

export function createAudio() {
  let context: AudioContext | null = null;
  let master: GainNode;
  let dry: GainNode;
  let wet: GainNode;
  let ambience: GainNode;
  let records: GainNode;
  let white: AudioBuffer;
  let brown: AudioBuffer;
  let muted = false;
  let playing = false;
  let nextBeat = 0;
  let beat = 0;
  let note = 0;
  let noteBeatsLeft = 0;
  let nextEvent = 0;
  const rand = random(2024);

  function noiseBuffer(ctx: AudioContext, seconds: number, colour: "white" | "brown") {
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const n = Math.random() * 2 - 1;
      if (colour === "white") data[i] = n;
      else {
        last = (last + 0.02 * n) / 1.02;
        data[i] = last * 3.5;
      }
    }
    return buffer;
  }

  /** An envelope that rises to `peak` and dies away. */
  function envelope(time: number, peak: number, attack: number, decay: number, out: AudioNode, reverb = 0) {
    const ctx = context!;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
    gain.connect(out);
    if (reverb) {
      const send = ctx.createGain();
      send.gain.value = reverb;
      gain.connect(send).connect(wet);
    }
    return gain;
  }

  function tone(
    frequency: number,
    time: number,
    { type = "sine", peak = 0.1, attack = 0.005, decay = 0.4, to = 0, out = dry as AudioNode, reverb = 0.2, detune = 0 } = {},
  ) {
    const ctx = context!;
    const osc = ctx.createOscillator();
    osc.type = type as OscillatorType;
    osc.frequency.setValueAtTime(frequency, time);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, time + attack + decay);
    osc.detune.value = detune;
    osc.connect(envelope(time, peak, attack, decay, out, reverb));
    osc.start(time);
    osc.stop(time + attack + decay + 0.05);
  }

  function burst(
    time: number,
    { peak = 0.2, attack = 0.002, decay = 0.05, filter = "bandpass", frequency = 2000, q = 1, to = 0, buffer = white, out = dry as AudioNode, reverb = 0.1 } = {},
  ) {
    const ctx = context!;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filter as BiquadFilterType;
    f.frequency.setValueAtTime(frequency, time);
    if (to) f.frequency.exponentialRampToValueAtTime(to, time + attack + decay);
    f.Q.value = q;
    source.connect(f).connect(envelope(time, peak, attack, decay, out, reverb));
    source.start(time, rand() * 1.5);
    source.stop(time + attack + decay + 0.05);
  }

  function start() {
    if (context) {
      void context.resume();
      return;
    }
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    context = new Context();
    const ctx = context;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 5;
    compressor.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(compressor);
    dry = ctx.createGain();
    dry.connect(master);

    // a large, soft room: decaying noise as its impulse response
    const impulse = ctx.createBuffer(2, ctx.sampleRate * 3.2, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      let smooth = 0;
      for (let i = 0; i < data.length; i++) {
        smooth += (Math.random() * 2 - 1 - smooth) * 0.35;
        data[i] = smooth * Math.pow(1 - i / data.length, 3.2);
      }
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse;
    wet = ctx.createGain();
    wet.gain.value = 0.9;
    wet.connect(reverb).connect(master);

    white = noiseBuffer(ctx, 2, "white");
    brown = noiseBuffer(ctx, 5, "brown");

    ambience = ctx.createGain();
    ambience.gain.setValueAtTime(0.0001, ctx.currentTime);
    ambience.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 5);
    ambience.connect(dry);
    const pressure = ctx.createBufferSource();
    pressure.buffer = brown;
    pressure.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 240;
    const level = ctx.createGain();
    level.gain.value = 0.2;
    pressure.connect(low).connect(level).connect(ambience);
    pressure.start();
    for (const [frequency, volume, rate] of [
      [55, 0.028, 0.063],
      [82.4, 0.017, 0.047],
      [110.3, 0.008, 0.031],
    ]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = volume;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.value = volume * 0.7;
      lfo.connect(depth).connect(gain.gain);
      osc.connect(gain).connect(ambience);
      osc.start();
      lfo.start();
    }

    records = ctx.createGain();
    records.gain.value = 0;
    const thin = ctx.createBiquadFilter();
    thin.type = "highpass";
    thin.frequency.value = 180;
    const dull = ctx.createBiquadFilter();
    dull.type = "lowpass";
    dull.frequency.value = 4200;
    records.connect(thin).connect(dull).connect(dry);
    const air = ctx.createGain();
    air.gain.value = 0.35;
    dull.connect(air).connect(wet);
    nextEvent = ctx.currentTime + 4;
  }

  const ready = () => context !== null && context.state === "running";
  const now = () => context!.currentTime;

  /** Creaks, bubbles and calls from a long way off. */
  function occasional(time: number) {
    const pick = rand();
    if (pick < 0.36) {
      // the hull settling
      const base = 70 + rand() * 70;
      for (let i = 0; i < 3; i++) {
        tone(base * (1 + i * 0.013), time + i * 0.09, { type: "sawtooth", peak: 0.006, attack: 0.15, decay: 0.7, to: base * 0.8, reverb: 0.9 });
      }
      burst(time, { peak: 0.02, attack: 0.1, decay: 0.5, frequency: 420 + rand() * 300, q: 14, reverb: 0.8 });
    } else if (pick < 0.7) {
      const count = 4 + Math.floor(rand() * 8);
      let at = time;
      for (let i = 0; i < count; i++) {
        const f = 300 + rand() * 500;
        tone(f, at, { peak: 0.012 + rand() * 0.012, attack: 0.008, decay: 0.07, to: f * 1.9, reverb: 0.5 });
        at += 0.04 + rand() * 0.14;
      }
    } else {
      const f = 150 + rand() * 90;
      tone(f, time, { peak: 0.018, attack: 1.1, decay: 2.4, to: f * 0.62, reverb: 1.4 });
      tone(f * 1.5, time + 0.3, { peak: 0.007, attack: 0.9, decay: 2, to: f * 1.12, reverb: 1.4 });
    }
  }

  function musicBox(frequency: number, time: number, length: number) {
    const wow = Math.sin(time * 3.4) * 7;
    tone(frequency * 2, time, { peak: 0.085, decay: Math.max(0.5, length * 1.7), out: records, reverb: 0, detune: wow });
    tone(frequency * 4, time, { peak: 0.018, decay: 0.45, out: records, reverb: 0, detune: wow });
    tone(frequency * 6.02, time, { peak: 0.008, decay: 0.18, out: records, reverb: 0, detune: wow });
    tone(frequency, time, { type: "triangle", peak: 0.035, attack: 0.02, decay: length, out: records, reverb: 0, detune: wow });
  }

  function schedule() {
    const ctx = context!;
    // the page was asleep: pick the tune up here rather than play everything that was missed at once
    if (nextBeat < ctx.currentTime - 0.2) nextBeat = ctx.currentTime + 0.05;
    while (nextBeat < ctx.currentTime + 0.3) {
      const [bass, chord] = CHORDS[HARMONY[Math.floor(beat / 3) % HARMONY.length]];
      if (beat % 3 === 0) tone(midi(bass), nextBeat, { type: "triangle", peak: 0.13, decay: 0.55, out: records, reverb: 0 });
      else for (const n of chord) tone(midi(n), nextBeat, { type: "triangle", peak: 0.028, decay: 0.24, out: records, reverb: 0 });
      if (noteBeatsLeft === 0) {
        const [pitch, beats] = MELODY[note % MELODY.length];
        musicBox(midi(pitch), nextBeat, beats * BEAT);
        noteBeatsLeft = beats;
        note++;
      }
      noteBeatsLeft--;
      // needle noise
      for (let i = 0; i < 4; i++) {
        if (rand() < 0.5) burst(nextBeat + rand() * BEAT, { peak: 0.012 * rand() + 0.002, decay: 0.006, filter: "highpass", frequency: 3000, out: records, reverb: 0 });
      }
      nextBeat += BEAT;
      beat++;
      if (beat % (HARMONY.length * 3) === 0) note = 0;
    }
  }

  return {
    start,
    get muted() {
      return muted;
    },
    get music() {
      return playing;
    },
    setMuted(value: boolean) {
      muted = value;
      if (context) master.gain.setTargetAtTime(value ? 0 : 0.9, now(), 0.05);
    },
    toggleMusic() {
      start();
      playing = !playing;
      if (!context) return playing;
      burst(now(), { peak: 0.14, decay: 0.09, frequency: 1500, q: 0.7 });
      records.gain.cancelScheduledValues(now());
      records.gain.setTargetAtTime(playing ? 1 : 0, now() + (playing ? 0.3 : 0), playing ? 0.3 : 0.08);
      if (playing) {
        nextBeat = now() + 0.6;
        beat = 0;
        note = 0;
        noteBeatsLeft = 0;
      }
      return playing;
    },
    update() {
      if (!ready()) return;
      if (playing) schedule();
      if (now() > nextEvent) {
        occasional(now() + 0.05);
        nextEvent = now() + 7 + rand() * 13;
      }
    },
    /** Holds the background back, 1 = normal, 0 = dead silence. */
    hush(level: number, seconds = 1) {
      if (!context) return;
      ambience.gain.setTargetAtTime(Math.max(0.0001, level), now(), seconds / 3);
      if (playing) records.gain.setTargetAtTime(level < 0.99 ? 0 : 1, now(), seconds / 3);
    },

    lampSwitch(on: boolean) {
      if (!ready()) return;
      const t = now();
      burst(t, { peak: 0.4, decay: 0.018, frequency: on ? 3200 : 2300, q: 2 });
      tone(on ? 170 : 130, t + 0.004, { peak: 0.22, decay: 0.06, to: 70 });
      if (on) for (const [d, f] of [[0.1, 100], [0.21, 100], [0.3, 200]]) tone(f, t + d, { type: "square", peak: 0.012, decay: 0.05 });
    },
    button() {
      if (!ready()) return;
      const t = now();
      burst(t, { peak: 0.4, decay: 0.03, frequency: 1400, q: 1.5 });
      tone(96, t, { peak: 0.55, decay: 0.3, to: 42 });
      tone(430, t + 0.02, { type: "triangle", peak: 0.05, decay: 0.2, to: 210 });
    },
    dome(open: boolean) {
      if (!ready()) return;
      const t = now();
      burst(t, { peak: 0.04, attack: 0.08, decay: 0.3, frequency: open ? 2400 : 3600, to: open ? 4200 : 1900, q: 7 });
      for (const [f, p] of [[2093, 0.04], [3136, 0.022], [4699, 0.012]]) tone(f, t + (open ? 0 : 0.34), { peak: p, decay: 0.8, reverb: 0.7 });
    },
    bell() {
      start();
      if (!ready()) return;
      const t = now();
      for (const [ratio, peak, decay] of [[1, 0.2, 2.2], [2.76, 0.09, 1.3], [5.4, 0.05, 0.7], [8.93, 0.025, 0.4]]) {
        tone(1175 * ratio, t, { peak, decay, reverb: 0.5 });
      }
    },
    chime(good: boolean) {
      if (!ready()) return;
      const t = now();
      (good ? [81, 86, 93] : [62, 56]).forEach((n, i) => tone(midi(n), t + i * 0.11, { peak: good ? 0.07 : 0.09, decay: good ? 1.1 : 0.35, reverb: 0.5 }));
    },
    page() {
      if (!ready()) return;
      burst(now(), { peak: 0.09, attack: 0.05, decay: 0.16, frequency: 2600, to: 5200, q: 0.8 });
    },
    step() {
      if (!ready()) return;
      burst(now(), { peak: 0.09 + rand() * 0.05, decay: 0.07, filter: "lowpass", frequency: 240 + rand() * 120, reverb: 0.15 });
    },
    bubbles(amount = 14) {
      if (!ready()) return;
      let at = now();
      for (let i = 0; i < amount; i++) {
        const f = 150 + rand() * 420;
        tone(f, at, { peak: 0.04, attack: 0.01, decay: 0.09, to: f * 2.2, reverb: 0.6 });
        at += 0.03 + rand() * 0.16;
      }
    },

    // --- the neighbour -----------------------------------------------------
    sonar() {
      if (!ready()) return;
      const t = now();
      for (let i = 0; i < 4; i++) {
        tone(1180, t + i * 0.62, { peak: 0.19 * Math.pow(0.42, i), decay: 1.5, to: 1160, reverb: 1.1 });
      }
    },
    rumble(seconds: number) {
      if (!ready()) return;
      const t = now();
      burst(t, { peak: 0.9, attack: seconds * 0.4, decay: seconds * 0.6, filter: "lowpass", frequency: 70, to: 150, buffer: brown, reverb: 0.3 });
      tone(31, t, { peak: 0.4, attack: seconds * 0.45, decay: seconds * 0.55, to: 44 });
      tone(46.5, t + 0.4, { type: "triangle", peak: 0.11, attack: seconds * 0.4, decay: seconds * 0.5, to: 38 });
      for (let i = 0; i < seconds * 5; i++) {
        burst(t + rand() * seconds, { peak: 0.02 + rand() * 0.03, decay: 0.05, frequency: 800 + rand() * 2500, q: 5, reverb: 0.4 });
      }
    },
    groan() {
      if (!ready()) return;
      const t = now();
      const ctx = context!;
      for (const [f, to] of [[55, 41], [55.6, 41.4], [82.5, 61]]) {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.exponentialRampToValueAtTime(to, t + 5);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.Q.value = 9;
        filter.frequency.setValueAtTime(90, t);
        filter.frequency.exponentialRampToValueAtTime(420, t + 2);
        filter.frequency.exponentialRampToValueAtTime(80, t + 5.5);
        osc.connect(filter).connect(envelope(t, 0.085, 1.6, 4, dry, 0.7));
        osc.start(t);
        osc.stop(t + 6);
      }
    },
    /** The moment the lid lifts: a chord from very deep. */
    reveal() {
      if (!ready()) return;
      const t = now();
      [26, 38, 45, 50, 53, 57, 64].forEach((n, i) => {
        tone(midi(n), t + i * 0.07, { peak: n < 40 ? 0.22 : 0.055, attack: 1.3, decay: 6, reverb: 0.9 });
        tone(midi(n), t + i * 0.07, { type: "sawtooth", peak: 0.007, attack: 2.2, decay: 5, reverb: 1.2, detune: 7 });
      });
      for (let i = 0; i < 16; i++) tone(midi([74, 77, 81, 86, 88][i % 5]), t + 0.9 + i * 0.13, { peak: 0.02, decay: 1.6, reverb: 1.3 });
    },
    /** She sings the first eight bars back, very slowly, two octaves down. */
    hum(seconds: number) {
      if (!ready()) return;
      const ctx = context!;
      const t = now() + 0.1;
      const phrase = MELODY.slice(0, 16);
      const beats = phrase.reduce((sum, [, b]) => sum + b, 0);
      const length = seconds / beats;
      const voice = ctx.createGain();
      voice.gain.setValueAtTime(0.0001, t);
      voice.gain.exponentialRampToValueAtTime(1, t + 0.9);
      voice.gain.setValueAtTime(1, t + seconds - 1.6);
      voice.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.6);
      voice.connect(dry);
      const send = ctx.createGain();
      send.gain.value = 1.1;
      voice.connect(send).connect(wet);
      // two formants give a closed-mouth "mmm-oh"
      const formants = [
        [320, 3, 0.55],
        [760, 6, 0.2],
      ].map(([f, q, g]) => {
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = f;
        filter.Q.value = q;
        const gain = ctx.createGain();
        gain.gain.value = g;
        filter.connect(gain).connect(voice);
        return filter;
      });
      const vibrato = ctx.createOscillator();
      vibrato.frequency.value = 4.6;
      const depth = ctx.createGain();
      depth.gain.value = 11;
      vibrato.connect(depth);
      vibrato.start(t);
      vibrato.stop(t + seconds + 1);
      for (const [type, ratio, level] of [["sawtooth", 1, 0.55], ["sine", 0.5, 0.2], ["sine", 1, 0.14]] as const) {
        const osc = ctx.createOscillator();
        osc.type = type;
        let at = t;
        phrase.forEach(([n, b], i) => {
          const f = midi(n - 24) * ratio;
          if (i === 0) osc.frequency.setValueAtTime(f, at);
          else osc.frequency.setTargetAtTime(f, at, 0.09);
          at += b * length;
        });
        depth.connect(osc.detune);
        const gain = ctx.createGain();
        gain.gain.value = level;
        osc.connect(gain);
        if (type === "sawtooth") formants.forEach((f) => gain.connect(f));
        else gain.connect(voice);
        osc.start(t);
        osc.stop(t + seconds + 1);
      }
    },
    blink() {
      if (!ready()) return;
      const t = now();
      burst(t, { peak: 0.26, attack: 0.12, decay: 0.5, filter: "lowpass", frequency: 180, buffer: brown, reverb: 0.6 });
      tone(58, t, { peak: 0.16, attack: 0.08, decay: 0.6, to: 40, reverb: 0.5 });
    },
    dispose() {
      void context?.close();
      context = null;
    },
  };
}

export type Audio = ReturnType<typeof createAudio>;
