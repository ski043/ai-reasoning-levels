/**
 * Every sound in the room, synthesised with Web Audio. Nothing is recorded.
 *
 * Indoor sounds go straight to the mix. Outdoor sounds pass through a filter
 * that opens up as you open the doors and step outside.
 */

type Out = AudioNode;

export function createAudio() {
  let ctx: AudioContext | null = null;
  let master: GainNode;
  let indoor: GainNode;
  let outdoor: GainNode;
  let outdoorFilter: BiquadFilterNode;
  let verb: ConvolverNode;
  let verbSend: GainNode;
  let noise: AudioBuffer;
  let fireGain: GainNode;
  let windGain: GainNode;
  let tickGain = 0;
  let muted = false;
  let musicStop: (() => void) | null = null;

  const now = () => ctx!.currentTime;

  function gain(value: number, to: Out) {
    const g = ctx!.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }

  /** A burst of filtered noise. */
  function hiss(to: Out, opts: { at?: number; dur: number; type?: BiquadFilterType; freq: number; q?: number; level: number;
    attack?: number; sweepTo?: number }) {
    const t = opts.at ?? now();
    const src = ctx!.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const filter = ctx!.createBiquadFilter();
    filter.type = opts.type ?? "bandpass";
    filter.frequency.setValueAtTime(opts.freq, t);
    if (opts.sweepTo) filter.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + opts.dur);
    filter.Q.value = opts.q ?? 1;
    const g = gain(0, to);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.level, t + (opts.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    src.connect(filter).connect(g);
    src.start(t, Math.random() * 1.5);
    src.stop(t + opts.dur + 0.05);
  }

  /** A simple enveloped oscillator. */
  function tone(to: Out, opts: { at?: number; dur: number; freq: number; level: number; type?: OscillatorType;
    attack?: number; glideTo?: number; vibrato?: [number, number] }) {
    const t = opts.at ?? now();
    const osc = ctx!.createOscillator();
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(opts.freq, t);
    if (opts.glideTo) osc.frequency.exponentialRampToValueAtTime(opts.glideTo, t + opts.dur);
    if (opts.vibrato) {
      const lfo = ctx!.createOscillator();
      lfo.frequency.value = opts.vibrato[0];
      const depth = ctx!.createGain();
      depth.gain.value = opts.vibrato[1];
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + opts.dur);
    }
    const g = gain(0, to);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.level, t + (opts.attack ?? 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + opts.dur + 0.05);
  }

  /** Wet and dry at once, for anything that should ring across the city. */
  const spacious = (dry: number, wet: number, to: Out) => {
    const hub = gain(1, ctx!.destination);
    hub.disconnect();
    hub.connect(gain(dry, to));
    hub.connect(gain(wet, verbSend));
    return hub;
  };

  function impulse(seconds: number) {
    const buffer = ctx!.createBuffer(2, ctx!.sampleRate * seconds, ctx!.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let smooth = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        smooth += (Math.random() * 2 - 1 - smooth) * (0.75 - t * 0.55);
        data[i] = smooth * (1 - t) ** 3.2;
      }
    }
    return buffer;
  }

  function loopNoise(to: Out, type: BiquadFilterType, freq: number, q: number, level: number, lfoRate = 0, lfoDepth = 0) {
    const src = ctx!.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const filter = ctx!.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = gain(level, to);
    src.connect(filter).connect(g);
    src.start(0, Math.random());
    if (lfoRate) {
      const lfo = ctx!.createOscillator();
      lfo.frequency.value = lfoRate;
      const depth = ctx!.createGain();
      depth.gain.value = lfoDepth;
      lfo.connect(depth).connect(filter.frequency);
      lfo.start();
    }
    return g;
  }

  function start() {
    if (ctx) {
      void ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 6;
    limiter.connect(ctx.destination);
    master = gain(muted ? 0 : 0.85, limiter);
    indoor = gain(1, master);
    outdoorFilter = ctx.createBiquadFilter();
    outdoorFilter.type = "lowpass";
    outdoorFilter.frequency.value = 700;
    outdoor = gain(0.5, master);
    outdoorFilter.connect(outdoor);

    noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    verb = ctx.createConvolver();
    verb.buffer = impulse(4.5);
    verbSend = gain(1, verb);
    verb.connect(master);

    windGain = gain(1, outdoorFilter);
    loopNoise(windGain, "bandpass", 420, 0.7, 0.16, 0.11, 180);
    loopNoise(windGain, "bandpass", 950, 3, 0.03, 0.23, 320);
    loopNoise(outdoorFilter, "lowpass", 130, 0.5, 0.22); // the hum of a city
    fireGain = gain(0.5, indoor);
    loopNoise(fireGain, "lowpass", 260, 0.6, 0.12, 3.7, 60);

    // crackles and the mantel clock are scheduled a little ahead
    let nextCrackle = now() + 0.1;
    let nextTick = now() + 0.5;
    let tock = false;
    window.setInterval(() => {
      if (!ctx || ctx.state !== "running") return;
      while (nextCrackle < now() + 0.4) {
        const big = Math.random() < 0.08;
        hiss(fireGain, {
          at: Math.max(nextCrackle, now()),
          dur: big ? 0.07 : 0.012 + Math.random() * 0.02,
          freq: big ? 700 + Math.random() * 900 : 1800 + Math.random() * 4200,
          q: 1.5 + Math.random() * 3,
          level: (big ? 0.55 : 0.08 + Math.random() * 0.24),
          attack: 0.001,
        });
        nextCrackle += -Math.log(1 - Math.random()) / 11;
      }
      while (nextTick < now() + 0.4) {
        const at = Math.max(nextTick, now());
        if (tickGain > 0.001) hiss(indoor, { at, dur: 0.03, freq: tock ? 2100 : 2900, q: 9, level: tickGain, attack: 0.001 });
        tock = !tock;
        nextTick += 1;
      }
    }, 150);
  }

  const guard = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => {
    if (ctx) fn(...args);
  };

  const bellStrike = (at: number, level: number) => {
    const to = spacious(0.55, 0.55, outdoorFilter);
    const base = 164;
    for (const [ratio, amp, dur] of [
      [0.5, 0.5, 6.5], [1, 0.7, 5], [1.19, 0.45, 3.8], [1.5, 0.3, 3], [2, 0.42, 2.6], [2.51, 0.22, 2], [3.01, 0.18, 1.5],
      [4.1, 0.1, 1],
    ]) {
      tone(to, { at, dur, freq: base * ratio * (1 + (Math.random() - 0.5) * 0.002), level: amp * level, attack: 0.005 });
    }
    hiss(to, { at, dur: 0.08, freq: 1600, level: 0.12 * level });
  };

  return {
    start,
    get running() {
      return ctx?.state === "running";
    },
    setMuted(value: boolean) {
      muted = value;
      if (ctx) master.gain.setTargetAtTime(value ? 0 : 0.85, now(), 0.05);
    },
    /** `open` is 0 when shut indoors and 1 out on the balcony. */
    setEnvironment: guard((open: number, fireNear: number, clockNear: number) => {
      outdoorFilter.frequency.setTargetAtTime(520 + open * open * 15000, now(), 0.15);
      outdoor.gain.setTargetAtTime(0.35 + open * 0.75, now(), 0.15);
      fireGain.gain.setTargetAtTime(0.14 + fireNear * 0.55, now(), 0.2);
      tickGain = clockNear * 0.14;
    }),
    switchClick: guard(() => {
      hiss(indoor, { dur: 0.035, freq: 3200, q: 2, level: 0.55 });
      tone(indoor, { dur: 0.05, freq: 240, level: 0.3 });
    }),
    click: guard(() => hiss(indoor, { dur: 0.025, freq: 4200, q: 4, level: 0.16 })),
    button: guard(() => {
      tone(indoor, { dur: 0.22, freq: 150, glideTo: 60, level: 0.7 });
      hiss(indoor, { dur: 0.06, freq: 1100, q: 1, level: 0.35 });
      hiss(indoor, { at: now() + 0.17, dur: 0.04, freq: 2600, q: 3, level: 0.2 });
    }),
    creak: guard(() => {
      const t = now();
      const to = indoor;
      for (let i = 0; i < 16; i++) {
        hiss(to, { at: t + i * 0.035 + Math.random() * 0.02, dur: 0.05, freq: 500 + i * 34 + Math.random() * 90, q: 16, level: 0.14 });
      }
      hiss(to, { at: t + 0.68, dur: 0.09, freq: 190, q: 2, level: 0.35 });
    }),
    step: guard((surface: "wood" | "rug" | "snow") => {
      if (surface === "snow") {
        for (let i = 0; i < 5; i++) {
          hiss(indoor, { at: now() + i * 0.016, dur: 0.05, freq: 2600 + Math.random() * 3200, q: 0.8, level: 0.05 + Math.random() * 0.04 });
        }
        hiss(indoor, { dur: 0.13, freq: 700, q: 0.7, level: 0.1 });
      } else {
        const soft = surface === "rug" ? 0.4 : 1;
        hiss(indoor, { dur: 0.07, type: "lowpass", freq: 420 * (0.8 + Math.random() * 0.4), level: 0.22 * soft });
        if (surface === "wood") hiss(indoor, { dur: 0.02, freq: 1900 + Math.random() * 600, q: 5, level: 0.035 });
      }
    }),
    champagne: guard(() => {
      const t = now();
      tone(indoor, { at: t, dur: 0.09, freq: 520, glideTo: 90, level: 0.9, attack: 0.001 });
      hiss(indoor, { at: t, dur: 0.05, freq: 1500, q: 0.6, level: 0.8, attack: 0.001 });
      hiss(indoor, { at: t + 0.05, dur: 2.4, type: "highpass", freq: 4200, level: 0.11, attack: 0.08 });
      for (let i = 0; i < 40; i++) {
        hiss(indoor, { at: t + 0.1 + Math.random() * 1.8, dur: 0.012, freq: 3000 + Math.random() * 5000, q: 8, level: 0.07 });
      }
    }),
    chime: guard((notes: number[] = [1318, 1760, 2217]) => {
      const to = spacious(0.5, 0.4, indoor);
      notes.forEach((f, i) => tone(to, { at: now() + i * 0.09, dur: 1.4, freq: f, level: 0.09 }));
    }),
    bells: guard((strikes: number, spacing: number = 1.25) => {
      for (let i = 0; i < strikes; i++) bellStrike(now() + 0.05 + i * spacing, 0.34);
    }),
    launch: guard((delay: number, distance: number) => {
      const to = spacious(0.8, 0.25, outdoorFilter);
      const t = now() + delay;
      const level = Math.min(1, 55 / distance) * 0.1;
      tone(to, { at: t, dur: 1.1, freq: 620 + Math.random() * 200, glideTo: 1700 + Math.random() * 400, level: level * 0.35, attack: 0.15, vibrato: [28, 30] });
      hiss(to, { at: t, dur: 0.35, type: "lowpass", freq: 500, level: level * 2.4 });
    }),
    boom: guard((delay: number, distance: number, crackle: boolean) => {
      const to = spacious(0.75, 0.5, outdoorFilter);
      const t = now() + delay;
      const level = Math.min(1.1, 70 / distance);
      tone(to, { at: t, dur: 0.9, freq: 92, glideTo: 34, level: 0.5 * level, attack: 0.004 });
      hiss(to, { at: t, dur: 1.5, type: "lowpass", freq: 1400, sweepTo: 90, level: 0.7 * level });
      hiss(to, { at: t, dur: 0.11, freq: 1900, q: 0.5, level: 0.22 * level });
      if (crackle) {
        for (let i = 0; i < 70; i++) {
          hiss(to, { at: t + 0.35 + Math.random() * 1.3, dur: 0.018, freq: 2500 + Math.random() * 5000, q: 3, level: 0.09 * level });
        }
      }
    }),
    cheer: guard(() => {
      const t = now();
      const to = spacious(0.8, 0.4, outdoorFilter);
      // a crowd: a swell of voice-shaped noise with whoops over it
      for (const [f, q, level] of [[520, 2.5, 0.2], [900, 3, 0.16], [1500, 4, 0.09], [2600, 3, 0.05]]) {
        hiss(to, { at: t, dur: 9, freq: f, q, level, attack: 0.9 });
      }
      for (let i = 0; i < 46; i++) {
        const at = t + Math.random() * 6;
        const f = 320 + Math.random() * 520;
        tone(to, { at, dur: 0.4 + Math.random() * 0.7, freq: f, glideTo: f * (1.3 + Math.random() * 0.5), level: 0.012 + Math.random() * 0.02, type: "sawtooth", attack: 0.08, vibrato: [5 + Math.random() * 3, 14] });
      }
      for (let i = 0; i < 150; i++) {
        hiss(to, { at: t + 0.3 + Math.random() * 6, dur: 0.02, freq: 1200 + Math.random() * 1800, q: 4, level: 0.05 });
      }
    }),
    /** The deep brass call from the horn on the balcony. */
    hornCall: guard(() => {
      const t = now();
      const to = spacious(0.5, 0.8, outdoorFilter);
      const filter = ctx!.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = 3;
      filter.frequency.setValueAtTime(180, t);
      filter.frequency.linearRampToValueAtTime(950, t + 1.1);
      filter.frequency.linearRampToValueAtTime(240, t + 3.4);
      filter.connect(to);
      for (const [f, level] of [[65.4, 0.3], [65.9, 0.25], [98, 0.18], [130.8, 0.12], [196.2, 0.07]]) {
        tone(filter, { at: t, dur: 3.6, freq: f, level, type: "sawtooth", attack: 0.45 });
      }
    }),
    /** A whale phrase: slow, bending notes with a voice-like formant. */
    song: guard((level: number, seed: number = 0) => {
      const t = now() + 0.05;
      const to = spacious(0.45, 0.9, outdoorFilter);
      const phrases = [
        [[196, 294, 2.2], [294, 262, 0.9], [330, 494, 1.8], [494, 220, 2.6]],
        [[110, 147, 2.0], [440, 660, 0.7], [620, 370, 1.4], [147, 98, 2.8]],
        [[262, 392, 1.2], [392, 523, 1.0], [587, 392, 1.7], [330, 165, 2.4]],
      ];
      let at = t;
      for (const [from, toFreq, dur] of phrases[seed % phrases.length]) {
        tone(to, { at, dur, freq: from, glideTo: toFreq, level: 0.16 * level, attack: dur * 0.3, vibrato: [4.6, from * 0.012] });
        tone(to, { at, dur, freq: from * 2.01, glideTo: toFreq * 2.01, level: 0.05 * level, attack: dur * 0.4, vibrato: [5.1, from * 0.02] });
        tone(to, { at: at + 0.04, dur, freq: from * 0.5, glideTo: toFreq * 0.5, level: 0.13 * level, attack: dur * 0.35, type: "triangle" });
        at += dur * 0.86;
      }
    }),
    spout: guard(() => {
      const to = spacious(0.6, 0.6, outdoorFilter);
      hiss(to, { dur: 1.7, freq: 500, sweepTo: 3600, q: 0.8, level: 0.5, attack: 0.12 });
      const notes = [1047, 1319, 1568, 2093, 2637, 3136];
      for (let i = 0; i < 30; i++) {
        tone(to, { at: now() + 0.3 + i * 0.075 + Math.random() * 0.05, dur: 1.1, freq: notes[Math.floor(Math.random() * notes.length)], level: 0.022 });
      }
    }),
    sweep: guard((up: boolean) => {
      hiss(indoor, { dur: 0.9, freq: up ? 400 : 2400, sweepTo: up ? 2400 : 400, q: 2, level: 0.09, attack: 0.3 });
    }),
    whir: guard(() => {
      // winding the mantel clock
      for (let i = 0; i < 14; i++) hiss(indoor, { at: now() + i * 0.05, dur: 0.02, freq: 2400 - i * 70, q: 10, level: 0.22 });
    }),
    get musicPlaying() {
      return musicStop !== null;
    },
    /** "Auld Lang Syne" (a traditional tune) on a crackly old gramophone. */
    playMusic(onEnd: () => void) {
      if (!ctx) return;
      musicStop?.();
      const bus = gain(0.9, indoor);
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 1100;
      band.Q.value = 0.55;
      band.connect(bus);
      const wet = gain(0.25, verbSend);
      band.connect(wet);
      const beat = 0.56;
      // [midi note, beats]
      const tune: [number, number][] = [
        [60, 1], [65, 1.5], [65, 0.5], [65, 1], [69, 1], [67, 1.5], [65, 0.5], [67, 1], [69, 1], [65, 1.5], [65, 0.5],
        [69, 1], [72, 1], [74, 3], [74, 1], [72, 1.5], [69, 0.5], [69, 1], [65, 1], [67, 1.5], [65, 0.5], [67, 1],
        [69, 1], [65, 1.5], [62, 0.5], [62, 1], [60, 1], [65, 3], [74, 1], [72, 1.5], [69, 0.5], [69, 1], [65, 1],
        [67, 1.5], [65, 0.5], [67, 1], [74, 1], [72, 1.5], [69, 0.5], [69, 1], [72, 1], [74, 3], [74, 1], [72, 1.5],
        [69, 0.5], [69, 1], [65, 1], [67, 1.5], [65, 0.5], [67, 1], [69, 1], [65, 1.5], [62, 0.5], [62, 1], [60, 1],
        [65, 3],
      ];
      const bass = [41, 36, 41, 46, 41, 36, 46, 41, 41, 36, 41, 46, 41, 36, 46, 41];
      const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
      const t0 = now() + 0.5;
      let at = t0;
      for (const [note, beats] of tune) {
        const dur = beats * beat;
        tone(band, { at, dur: dur * 1.25, freq: hz(note), level: 0.2, type: "triangle", attack: 0.02, vibrato: [5.4, hz(note) * 0.006] });
        tone(band, { at, dur: dur * 0.9, freq: hz(note + 12), level: 0.05, attack: 0.01 });
        at += dur;
      }
      bass.forEach((note, bar) => {
        const t = t0 + beat * (1 + bar * 4);
        tone(band, { at: t, dur: beat * 1.6, freq: hz(note), level: 0.22, type: "triangle" });
        for (const k of [1, 2, 3]) {
          for (const above of [16, 19]) tone(band, { at: t + beat * k, dur: beat * 0.7, freq: hz(note + above), level: 0.035, type: "triangle" });
        }
      });
      // surface noise of the old record
      const crackle = window.setInterval(() => {
        if (!ctx) return;
        for (let i = 0; i < 4; i++) {
          hiss(bus, { at: now() + Math.random() * 0.25, dur: 0.006, freq: 2500 + Math.random() * 3000, q: 1, level: 0.05 });
        }
      }, 250);
      const end = window.setTimeout(() => stop(), (at - now() + 1.5) * 1000);
      const stop = () => {
        window.clearInterval(crackle);
        window.clearTimeout(end);
        bus.gain.setTargetAtTime(0, now(), 0.08);
        wet.gain.setTargetAtTime(0, now(), 0.08);
        window.setTimeout(() => bus.disconnect(), 600);
        musicStop = null;
        onEnd();
      };
      musicStop = stop;
    },
    stopMusic() {
      musicStop?.();
    },
    dispose() {
      musicStop?.();
      void ctx?.close();
      ctx = null;
    },
  };
}

export type Audio = ReturnType<typeof createAudio>;
