/**
 * Tunes for the room, rendered to buffers: an original waltz for the
 * gramophone, its music-box memory, and Auld Lang Syne (traditional) sung by
 * a small crowd.
 */

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** Melody of "Five to Twelve", a waltz in F written for this room: [note, beats]. */
const WALTZ: [number, number][] = [
  [72, 2], [69, 1], [77, 2], [76, 1], [76, 1], [74, 1], [72, 1], [74, 2], [70, 1],
  [70, 2], [67, 1], [76, 2], [74, 1], [72, 3], [69, 1], [70, 1], [72, 1],
  [74, 2], [72, 1], [75, 2], [72, 1], [74, 2], [77, 1], [73, 2], [77, 1],
  [72, 2], [69, 1], [74, 1], [77, 1], [81, 1], [79, 2], [76, 1], [77, 3],
  [69, 1], [74, 1], [77, 1], [81, 2], [79, 1], [79, 1], [77, 1], [76, 1], [76, 2], [73, 1],
  [74, 1], [79, 1], [82, 1], [82, 2], [81, 1], [81, 3], [73, 1], [76, 1], [79, 1],
  [77, 2], [74, 1], [72, 2], [69, 1], [70, 1], [74, 1], [79, 1], [76, 2], [70, 1],
  [69, 1], [72, 1], [77, 1], [81, 2], [77, 1], [79, 1], [76, 1], [72, 1], [77, 2], [0, 1],
];

const CHORDS: Record<string, { bass: number; tones: number[] }> = {
  F: { bass: 41, tones: [57, 60, 65] },
  F7: { bass: 41, tones: [57, 60, 63] },
  C7: { bass: 48, tones: [58, 60, 64] },
  Bb: { bass: 46, tones: [58, 62, 65] },
  Bbm: { bass: 46, tones: [58, 61, 65] },
  Dm: { bass: 50, tones: [57, 62, 65] },
  A7: { bass: 45, tones: [55, 57, 61] },
  Gm: { bass: 43, tones: [55, 58, 62] },
};

const BARS = (
  "F F C7 C7 C7 C7 F F F F7 Bb Bbm F Dm C7 F " + "Dm Dm A7 A7 Gm Gm Dm A7 Bb F Gm C7 F Dm C7 F"
).split(" ");

export const WALTZ_BEAT = 60 / 162;

function envelope(ctx: BaseAudioContext, out: AudioNode, at: number, peak: number, attack: number, decay: number) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.setTargetAtTime(0.0001, at + attack, decay / 3);
  g.connect(out);
  return g;
}

function voice(ctx: BaseAudioContext, out: AudioNode, at: number, freq: number, type: OscillatorType, length: number) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(out);
  o.start(at);
  o.stop(at + length);
  return o;
}

/** A small felt-hammered piano. */
function piano(ctx: BaseAudioContext, out: AudioNode, at: number, midi: number, seconds: number, level: number) {
  const f = hz(midi);
  const ring = seconds + 0.9;
  for (const [mult, gain, decay, type] of [
    [1, 1, ring, "triangle"],
    [2.001, 0.28, ring * 0.55, "sine"],
    [3.004, 0.09, ring * 0.3, "sine"],
    [1.003, 0.35, ring * 0.8, "sine"],
  ] as const) {
    const g = envelope(ctx, out, at, level * gain, 0.006, decay);
    voice(ctx, g, at, f * mult, type, ring + 0.3);
  }
}

function scheduleWaltz(ctx: BaseAudioContext, out: AudioNode, beat: number) {
  let t = 0.05;
  for (const [note, beats] of WALTZ) {
    if (note) {
      piano(ctx, out, t, note, beats * beat, 0.17);
      if (beats > 1) piano(ctx, out, t + 0.012, note - 12, beats * beat, 0.035);
    }
    t += beats * beat;
  }
  BARS.forEach((name, bar) => {
    const chord = CHORDS[name];
    const start = 0.05 + bar * 3 * beat;
    piano(ctx, out, start, bar % 2 ? chord.bass + 7 - (chord.bass > 45 ? 12 : 0) : chord.bass, beat * 1.2, 0.2);
    // the Viennese lilt: the second beat leans early
    for (const [offset, level] of [
      [0.94, 0.06],
      [2, 0.045],
    ]) {
      for (const tone of chord.tones) piano(ctx, out, start + offset * beat, tone, beat * 0.4, level);
    }
  });
}

async function render(seconds: number, build: (ctx: OfflineAudioContext, out: AudioNode) => void) {
  const rate = 32000;
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * rate), rate);
  const out = ctx.createGain();
  out.connect(ctx.destination);
  build(ctx, out);
  return ctx.startRendering();
}

/** The waltz as it sounds through a brass horn, ready to loop. */
export function renderWaltz() {
  const length = BARS.length * 3 * WALTZ_BEAT;
  return render(length + 0.05, (ctx, out) => {
    const high = ctx.createBiquadFilter();
    high.type = "highpass";
    high.frequency.value = 230;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 3400;
    const horn = ctx.createBiquadFilter();
    horn.type = "peaking";
    horn.frequency.value = 1300;
    horn.gain.value = 5;
    horn.Q.value = 0.8;
    const drive = ctx.createWaveShaper();
    drive.curve = Float32Array.from({ length: 512 }, (_, i) => Math.tanh((i / 255.5 - 1) * 1.6) / Math.tanh(1.6));
    const input = ctx.createGain();
    input.gain.value = 0.9;
    input.connect(drive).connect(high).connect(horn).connect(low).connect(out);
    scheduleWaltz(ctx, input, WALTZ_BEAT);

    // surface noise of an old record
    const crackle = ctx.createBuffer(1, Math.ceil((length + 0.05) * ctx.sampleRate), ctx.sampleRate);
    const data = crackle.getChannelData(0);
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < data.length; i++) {
      data[i] = (rand() - 0.5) * 0.006;
      if (rand() > 0.99985) data[i] += (rand() - 0.5) * 0.22;
    }
    const source = ctx.createBufferSource();
    source.buffer = crackle;
    source.connect(out);
    source.start(0);
  });
}

/** The same tune, slow and high on steel teeth. */
export function renderMusicBox() {
  const beat = WALTZ_BEAT * 1.75;
  const bars = 16;
  return render(bars * 3 * beat + 2.5, (ctx, out) => {
    let t = 0.1;
    let beats = 0;
    for (const [note, length] of WALTZ) {
      if (beats >= bars * 3) break;
      if (note) {
        for (const [mult, gain, decay] of [
          [1, 1, 2.4],
          [2.76, 0.22, 0.5],
          [5.4, 0.07, 0.2],
        ]) {
          const g = envelope(ctx, out, t, 0.11 * gain, 0.003, decay);
          voice(ctx, g, t, hz(note + 12) * mult, "sine", decay + 0.6);
        }
      }
      t += length * beat;
      beats += length;
    }
    for (let bar = 0; bar < bars; bar++) {
      const chord = CHORDS[BARS[bar]];
      chord.tones.forEach((tone, i) => {
        const at = 0.1 + (bar * 3 + i) * beat;
        const g = envelope(ctx, out, at, 0.028, 0.003, 1.8);
        voice(ctx, g, at, hz(tone + 12), "sine", 2.4);
      });
    }
  });
}

const AULD: [number, number][] = [
  [60, 1], [65, 1.5], [64, 0.5], [65, 1], [69, 1], [67, 1.5], [65, 0.5], [67, 1], [69, 1],
  [65, 1.5], [65, 0.5], [69, 1], [72, 1], [74, 3], [74, 1], [72, 1.5], [69, 0.5], [69, 1], [65, 1],
  [67, 1.5], [65, 0.5], [67, 1], [69, 1], [65, 1.5], [62, 0.5], [62, 1], [60, 1], [65, 4],
];
const AULD_BARS = ["F", "C7", "F", "Bb", "F", "C7", "Bb", "F"];

/** Auld Lang Syne from the square below: voices, strings and a little bell. */
export function renderAuldLangSyne() {
  const beat = 60 / 84;
  const total = AULD.reduce((s, [, b]) => s + b, 0) * beat + 3;
  return render(total, (ctx, out) => {
    // "aah": two formants in parallel
    const mouth = ctx.createGain();
    for (const [freq, q, gain] of [
      [730, 5, 1],
      [1150, 7, 0.55],
      [2600, 9, 0.14],
    ]) {
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      mouth.connect(f).connect(g).connect(out);
    }
    let t = 0.15;
    for (const [note, beats] of AULD) {
      const len = beats * beat;
      // a handful of singers, none quite together
      for (const [detune, late, octave] of [
        [-9, 0.0, 0],
        [7, 0.035, 0],
        [2, 0.06, -12],
        [-4, 0.02, -12],
        [13, 0.05, 0],
      ]) {
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t + late);
        g.gain.linearRampToValueAtTime(0.085, t + late + 0.12);
        g.gain.setValueAtTime(0.085, t + late + len * 0.8);
        g.gain.linearRampToValueAtTime(0, t + late + len + 0.16);
        g.connect(mouth);
        const o = voice(ctx, g, t + late, hz(note + octave), "sawtooth", len + 0.3);
        o.detune.value = detune;
        const lfo = ctx.createOscillator();
        const depth = ctx.createGain();
        lfo.frequency.value = 4.6 + detune * 0.04;
        depth.gain.value = 9;
        lfo.connect(depth).connect(o.detune);
        lfo.start(t + late);
        lfo.stop(t + late + len + 0.3);
      }
      const bell = envelope(ctx, out, t, 0.075, 0.004, 1.6);
      voice(ctx, bell, t, hz(note + 12), "sine", 2);
      t += len;
    }
    let bar = 0.15 + beat; // after the pickup
    for (const name of AULD_BARS) {
      const chord = CHORDS[name];
      for (const tone of [chord.bass, ...chord.tones]) {
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, bar);
        g.gain.linearRampToValueAtTime(0.035, bar + 0.7);
        g.gain.setValueAtTime(0.035, bar + beat * 4 - 0.4);
        g.gain.linearRampToValueAtTime(0, bar + beat * 4 + 0.3);
        const soft = ctx.createBiquadFilter();
        soft.type = "lowpass";
        soft.frequency.value = 900;
        g.connect(soft).connect(out);
        voice(ctx, g, bar, hz(tone), "sawtooth", beat * 4 + 0.5);
        voice(ctx, g, bar, hz(tone) * 1.004, "sawtooth", beat * 4 + 0.5);
      }
      bar += beat * 4;
    }
  });
}
