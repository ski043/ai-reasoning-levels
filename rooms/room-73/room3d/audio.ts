/* Every sound in the room is made here from oscillators and noise. */

type Note = [number | null, number]; // midi note (null is a rest), length in beats

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

// "Auld Lang Syne" (traditional)
const AULD: Note[] = [
  [60, 1], [65, 1.5], [64, 0.5], [65, 1], [69, 1], [67, 1.5], [65, 0.5], [67, 1], [69, 1],
  [65, 1.5], [65, 0.5], [69, 1], [72, 1], [74, 3], [74, 1], [72, 1.5], [69, 0.5], [69, 1], [65, 1],
  [67, 1.5], [65, 0.5], [67, 1], [69, 1], [65, 1.5], [62, 0.5], [62, 1], [60, 1], [65, 4],
];

// "The Waltz of Room 73", written for this room: one bar of three beats per line
const WALTZ: { bass: number; chord: number[]; tune: Note[] }[] = [
  { bass: 41, chord: [57, 60, 65], tune: [[69, 2], [72, 1]] },
  { bass: 48, chord: [57, 60, 65], tune: [[77, 2], [76, 1]] },
  { bass: 38, chord: [57, 62, 65], tune: [[74, 2], [69, 1]] },
  { bass: 45, chord: [57, 62, 65], tune: [[65, 3]] },
  { bass: 43, chord: [58, 62, 67], tune: [[70, 2], [74, 1]] },
  { bass: 36, chord: [58, 60, 64], tune: [[76, 2], [79, 1]] },
  { bass: 41, chord: [57, 60, 65], tune: [[77, 1], [76, 1], [74, 1]] },
  { bass: 36, chord: [58, 60, 64], tune: [[72, 3]] },
  { bass: 41, chord: [57, 60, 65], tune: [[69, 2], [72, 1]] },
  { bass: 45, chord: [57, 60, 63], tune: [[75, 2], [72, 1]] },
  { bass: 46, chord: [58, 62, 65], tune: [[74, 2], [77, 1]] },
  { bass: 46, chord: [58, 61, 65], tune: [[73, 3]] },
  { bass: 48, chord: [57, 60, 65], tune: [[72, 1], [69, 1], [65, 1]] },
  { bass: 43, chord: [58, 62, 67], tune: [[67, 2], [70, 1]] },
  { bass: 36, chord: [58, 60, 64], tune: [[69, 1], [67, 1], [64, 1]] },
  { bass: 41, chord: [57, 60, 65], tune: [[65, 2], [null, 1]] },
];

export function createAudio() {
  let ctx: AudioContext | null = null;
  let master: GainNode;
  let dry: GainNode;
  let verb: GainNode;
  let fireGain: GainNode;
  let windGain: GainNode;
  let windFilter: BiquadFilterNode;
  let droneGain: GainNode;
  let gramophone: { out: GainNode; next: number; bar: number; hiss: AudioBufferSourceNode } | null = null;
  let noise: AudioBuffer;
  let muted = false;
  let outside = 0;
  let nearFire = 0.5;
  let frozen = false;
  let crackleAt = 0;

  const ready = () => (ctx && ctx.state !== "closed" ? ctx : null);

  function noiseSource(loop = true) {
    const source = ctx!.createBufferSource();
    source.buffer = noise;
    source.loop = loop;
    return source;
  }

  function filter(type: BiquadFilterType, frequency: number, q = 0.7) {
    const f = ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  function gain(value: number, ...to: AudioNode[]) {
    const g = ctx!.createGain();
    g.gain.value = value;
    to.forEach((node) => g.connect(node));
    return g;
  }

  /** A gain that rises quickly to `peak` and dies away over `decay` seconds. */
  function pluck(t: number, peak: number, decay: number, to: AudioNode[], attack = 0.004) {
    const g = gain(0, ...to);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }

  function tone(t: number, frequency: number, length: number, to: AudioNode, type: OscillatorType = "sine") {
    const o = ctx!.createOscillator();
    o.type = type;
    o.frequency.value = frequency;
    o.connect(to);
    o.start(t);
    o.stop(t + length + 0.1);
    return o;
  }

  function burst(t: number, length: number, peak: number, type: BiquadFilterType, frequency: number, q: number, to: AudioNode[], attack = 0.002) {
    const source = noiseSource();
    const f = filter(type, frequency, q);
    source.connect(f);
    f.connect(pluck(t, peak, length, to, attack));
    source.start(t, Math.random() * 1.5);
    source.stop(t + length + attack + 0.05);
    return f;
  }

  function musicBoxNote(t: number, midi: number, length: number, level: number, to: AudioNode[]) {
    const f = hz(midi + 12);
    for (const [ratio, amount, decay] of [[1, 1, 1.6], [3.01, 0.22, 0.5], [6.8, 0.07, 0.15]]) {
      tone(t, f * ratio, length + decay, pluck(t, level * amount, decay, to));
    }
  }

  const api = {
    start() {
      if (ctx) {
        void ctx.resume();
        return;
      }
      ctx = new AudioContext();
      const rate = ctx.sampleRate;
      noise = ctx.createBuffer(1, rate * 2, rate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const compressor = ctx.createDynamicsCompressor();
      compressor.connect(ctx.destination);
      master = gain(muted ? 0 : 0.8, compressor);
      dry = gain(1, master);
      const impulse = ctx.createBuffer(2, rate * 3.2, rate);
      for (let channel = 0; channel < 2; channel++) {
        const d = impulse.getChannelData(channel);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      }
      const reverb = ctx.createConvolver();
      reverb.buffer = impulse;
      reverb.connect(master);
      verb = gain(0.5, reverb);

      // the fire: a low breath, with crackles added as it goes
      fireGain = gain(0.5, dry);
      const roar = noiseSource();
      const roarFilter = filter("lowpass", 240);
      roar.connect(roarFilter);
      roarFilter.connect(gain(0.09, fireGain));
      roar.start();
      // the wind
      const wind = noiseSource();
      windFilter = filter("bandpass", 420, 0.8);
      windGain = gain(0.03, dry);
      wind.connect(windFilter);
      windFilter.connect(windGain);
      wind.start(0, 0.7);
      // the hum of stopped time
      droneGain = gain(0, dry, verb);
      for (const [f, level] of [[55, 0.5], [82.6, 0.25], [110.5, 0.18], [164.3, 0.08]]) {
        const o = ctx.createOscillator();
        o.frequency.value = f;
        o.connect(gain(level, droneGain));
        o.start();
      }
    },

    setMuted(value: boolean) {
      muted = value;
      if (ready()) master.gain.setTargetAtTime(value ? 0 : 0.8, ctx!.currentTime, 0.05);
    },

    dispose() {
      void ctx?.close();
      ctx = null;
    },

    /** Called every frame. */
    update(state: { outside: number; fireDistance: number; frozen: boolean }) {
      outside = state.outside;
      nearFire = Math.min(1, 2.2 / (0.6 + state.fireDistance));
      if (!ready()) return;
      const t = ctx!.currentTime;
      if (state.frozen !== frozen) {
        frozen = state.frozen;
        droneGain.gain.setTargetAtTime(frozen ? 0.16 : 0, t, 1.2);
      }
      const fire = frozen ? 0 : nearFire * (1 - outside * 0.8);
      fireGain.gain.setTargetAtTime(fire, t, 0.3);
      const gust = 0.75 + 0.25 * Math.sin(t * 0.43) + 0.18 * Math.sin(t * 1.31);
      windGain.gain.setTargetAtTime(frozen ? 0.004 : (0.018 + outside * 0.16) * gust, t, 0.4);
      windFilter.frequency.setTargetAtTime(340 + gust * 260 * (0.4 + outside), t, 0.6);
      if (!frozen && t > crackleAt) {
        crackleAt = t + 0.02 + Math.random() * 0.22;
        const big = Math.random() < 0.06;
        burst(t + 0.01, big ? 0.05 : 0.012, (big ? 0.28 : 0.07 * Math.random() + 0.01), "bandpass", 900 + Math.random() * 4000, 1.4, [fireGain]);
      }
      if (gramophone) {
        while (gramophone.next < t + 0.6) {
          const beat = 0.56;
          const bar = WALTZ[gramophone.bar % WALTZ.length];
          const at = gramophone.next;
          const out = [gramophone.out];
          tone(at, hz(bar.bass), 0.6, pluck(at, 0.3, 0.6, out, 0.02), "triangle");
          for (const k of [1, 2]) {
            for (const n of bar.chord) tone(at + k * beat, hz(n), 0.3, pluck(at + k * beat, 0.07, 0.28, out, 0.02), "triangle");
          }
          let offset = 0;
          for (const [n, beats] of bar.tune) {
            if (n !== null) {
              const start = at + offset * beat;
              const length = beats * beat;
              const g = pluck(start, 0.2, length * 1.3, out, 0.05);
              const o = tone(start, hz(n), length * 1.3, g, "triangle");
              const vibrato = ctx!.createOscillator();
              vibrato.frequency.value = 5.5;
              const depth = ctx!.createGain();
              depth.gain.value = hz(n) * 0.007;
              vibrato.connect(depth);
              depth.connect(o.frequency);
              vibrato.start(start);
              vibrato.stop(start + length * 1.3);
            }
            offset += beats;
          }
          gramophone.next += beat * 3;
          gramophone.bar++;
        }
      }
    },

    toggleGramophone(on: boolean) {
      if (!ready()) return;
      const t = ctx!.currentTime;
      if (on && !gramophone) {
        // thin and warm, like a horn
        const band = filter("bandpass", 1100, 0.55);
        band.connect(dry);
        band.connect(gain(0.35, verb));
        const out = gain(1.1, band);
        const hiss = noiseSource();
        const hissFilter = filter("highpass", 3200);
        hiss.connect(hissFilter);
        hissFilter.connect(gain(0.018, out));
        hiss.start();
        gramophone = { out, next: t + 0.4, bar: 0, hiss };
      } else if (!on && gramophone) {
        gramophone.out.gain.setTargetAtTime(0, t, 0.08);
        gramophone.hiss.stop(t + 0.4);
        gramophone = null;
      }
    },

    tick(high: boolean) {
      if (!ready()) return;
      const t = ctx!.currentTime;
      burst(t, 0.025, outside > 0.5 ? 0.1 : 0.14, "bandpass", high ? 2600 : 1900, 9, [dry, verb]);
    },

    click() {
      if (!ready()) return;
      const t = ctx!.currentTime;
      burst(t, 0.03, 0.5, "bandpass", 3200, 3, [dry]);
      burst(t + 0.045, 0.02, 0.3, "bandpass", 1400, 3, [dry]);
    },

    clunk() {
      if (!ready()) return;
      const t = ctx!.currentTime;
      const o = tone(t, 150, 0.5, pluck(t, 0.6, 0.4, [dry, verb]));
      o.frequency.exponentialRampToValueAtTime(45, t + 0.35);
      burst(t, 0.08, 0.5, "lowpass", 900, 1, [dry, verb]);
    },

    rustle() {
      if (!ready()) return;
      const t = ctx!.currentTime;
      for (let i = 0; i < 3; i++) burst(t + i * 0.06, 0.09, 0.1, "highpass", 2500, 0.7, [dry], 0.03);
    },

    step(snowy: boolean) {
      if (!ready()) return;
      const t = ctx!.currentTime;
      if (snowy) burst(t, 0.12, 0.12, "bandpass", 1500 + Math.random() * 700, 1.2, [dry], 0.02);
      else burst(t, 0.07, 0.16, "lowpass", 260 + Math.random() * 120, 1, [dry, verb]);
    },

    chime() {
      if (!ready()) return;
      const t = ctx!.currentTime;
      [72, 76, 79, 84].forEach((n, i) => musicBoxNote(t + i * 0.11, n - 12, 0.6, 0.12, [dry, verb]));
    },

    /** One stroke of the tower bell, just above our heads. */
    bell(delay = 0, level = 1) {
      if (!ready()) return;
      const t = ctx!.currentTime + delay;
      const f = 196;
      for (const [ratio, amount, decay] of [
        [0.5, 0.5, 7], [1, 1, 5], [1.183, 0.6, 4], [1.506, 0.35, 3], [2, 0.6, 3], [2.514, 0.25, 2], [3.011, 0.2, 1.4], [4.166, 0.12, 0.8],
      ]) {
        tone(t, f * ratio * (1 + (Math.random() - 0.5) * 0.002), decay, pluck(t, 0.12 * amount * level, decay, [dry, verb]));
      }
      burst(t, 0.05, 0.2 * level, "bandpass", 1800, 2, [dry, verb]);
    },

    whistle() {
      if (!ready()) return;
      const t = ctx!.currentTime;
      const o = tone(t, 700, 1.1, pluck(t, 0.012 + outside * 0.02, 1.1, [dry, verb], 0.3));
      o.frequency.exponentialRampToValueAtTime(1900, t + 1.1);
    },

    boom(distance: number, crackle: boolean) {
      if (!ready()) return;
      const t = ctx!.currentTime + Math.min(0.5, distance / 340);
      const loud = (0.35 + outside * 0.65) * Math.min(1, 60 / distance);
      burst(t, 1.3, 0.8 * loud, "lowpass", 380 + outside * 500, 0.6, [dry, verb], 0.006);
      const o = tone(t, 90, 0.6, pluck(t, 0.55 * loud, 0.55, [dry]));
      o.frequency.exponentialRampToValueAtTime(35, t + 0.5);
      if (crackle) {
        for (let i = 0; i < 26; i++) burst(t + 0.2 + Math.random() * 1.1, 0.02, 0.12 * loud, "highpass", 3000, 1, [dry, verb]);
      }
    },

    cheer(seconds = 7) {
      if (!ready()) return;
      const t = ctx!.currentTime;
      const level = 0.1 + outside * 0.16;
      for (let i = 0; i < 5; i++) {
        const source = noiseSource();
        const f = filter("bandpass", 500 + i * 260, 2.5);
        const g = gain(0, dry, verb);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(level, t + 0.7 + i * 0.1);
        g.gain.linearRampToValueAtTime(0, t + seconds);
        source.connect(f);
        f.connect(g);
        for (let k = 0; k < seconds * 3; k++) f.frequency.linearRampToValueAtTime((500 + i * 260) * (0.85 + Math.random() * 0.4), t + k / 3);
        source.start(t, Math.random());
        source.stop(t + seconds);
      }
    },

    cork() {
      if (!ready()) return;
      const t = ctx!.currentTime;
      const o = tone(t, 420, 0.12, pluck(t, 0.7, 0.09, [dry, verb]));
      o.frequency.exponentialRampToValueAtTime(95, t + 0.09);
      burst(t + 0.02, 1.6, 0.09, "highpass", 4500, 0.7, [dry], 0.04);
    },

    auldLangSyne(delay = 0) {
      if (!ready()) return;
      let t = ctx!.currentTime + delay;
      const beat = 0.62;
      for (const [n, beats] of AULD) {
        if (n !== null) musicBoxNote(t, n, beats * beat, 0.085, [dry, verb]);
        t += beats * beat;
      }
    },

    /** Long, sliding calls, sung from very far inside something very large. */
    whaleSong() {
      if (!ready()) return;
      const t = ctx!.currentTime;
      const phrases = [
        [0, 2.8, 210, 150, 320],
        [4.2, 2.2, 340, 420, 250],
        [8.5, 3.6, 130, 260, 175],
        [14.5, 2.4, 300, 220, 380],
        [19, 4.5, 170, 250, 90],
      ];
      for (const [start, length, a, b, c] of phrases) {
        const g = gain(0, verb, gain(0.35, dry));
        g.gain.setValueAtTime(0, t + start);
        g.gain.linearRampToValueAtTime(0.22, t + start + length * 0.3);
        g.gain.linearRampToValueAtTime(0, t + start + length);
        const formant = filter("lowpass", 900, 5);
        formant.frequency.setValueAtTime(500, t + start);
        formant.frequency.linearRampToValueAtTime(1500, t + start + length * 0.5);
        formant.frequency.linearRampToValueAtTime(400, t + start + length);
        formant.connect(g);
        for (const [detune, type] of [[1, "sine"], [2.003, "sine"], [1.004, "sawtooth"]] as const) {
          const level = gain(type === "sawtooth" ? 0.18 : detune > 1.5 ? 0.3 : 0.8, formant);
          const o = tone(t + start, a * detune, length, level, type);
          o.frequency.setValueAtTime(a * detune, t + start);
          o.frequency.exponentialRampToValueAtTime(b * detune, t + start + length * 0.45);
          o.frequency.exponentialRampToValueAtTime(c * detune, t + start + length);
        }
      }
    },
  };
  return api;
}

export type Audio = ReturnType<typeof createAudio>;
