// Every sound in the room is synthesised here; there are no audio files.

type Wave = OscillatorType;

export function createAudio() {
  let ctx: AudioContext | null = null;
  let master: GainNode;
  let dry: GainNode;
  let wet: GainNode;
  let music: GainNode;
  let noise: AudioBuffer;
  let brown: AudioBuffer;
  let muted = false;
  let musicOn = false;
  let musicTimer = 0;
  let ambientTimer = 0;

  const now = () => ctx!.currentTime;

  function buffer(seconds: number, fill: (i: number) => number, channels = 1) {
    const b = ctx!.createBuffer(channels, Math.floor(ctx!.sampleRate * seconds), ctx!.sampleRate);
    for (let c = 0; c < channels; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = fill(i);
    }
    return b;
  }

  function gain(value: number, to: AudioNode) {
    const g = ctx!.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  }

  /** A tone with a quick attack and exponential tail. */
  function tone(freq: number, at: number, length: number, volume: number, type: Wave = "sine", to: AudioNode = dry, glide?: number, attack = 0.008) {
    const o = ctx!.createOscillator();
    const g = gain(0, to);
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (glide) o.frequency.exponentialRampToValueAtTime(glide, at + length);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(volume, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    o.connect(g);
    o.start(at);
    o.stop(at + length + 0.05);
  }

  /** A burst of filtered noise. */
  function hiss(at: number, length: number, volume: number, freq: number, q = 1, type: BiquadFilterType = "bandpass", to: AudioNode = dry, sweep?: number, attack = 0.005, source = noise) {
    const s = ctx!.createBufferSource();
    s.buffer = source;
    s.loop = true;
    const f = ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, at);
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, at + length);
    f.Q.value = q;
    const g = gain(0, to);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(volume, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    s.connect(f);
    f.connect(g);
    s.start(at, Math.random() * 1.5);
    s.stop(at + length + 0.05);
  }

  function build() {
    ctx = new AudioContext();
    master = gain(muted ? 0 : 0.8, ctx.destination);
    const limiter = ctx.createDynamicsCompressor();
    limiter.connect(master);
    dry = gain(1, limiter);
    const reverb = ctx.createConvolver();
    const length = 3.2;
    reverb.buffer = buffer(length, (i) => (Math.random() * 2 - 1) * Math.pow(1 - i / (ctx!.sampleRate * length), 3.2), 2);
    reverb.connect(limiter);
    wet = gain(0.55, reverb);
    music = gain(0, limiter);
    music.connect(gain(0.35, wet));
    noise = buffer(2, () => Math.random() * 2 - 1);
    let last = 0;
    brown = buffer(4, () => (last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02) * 3.5);

    // the weight of the water
    const rumble = ctx.createBufferSource();
    rumble.buffer = brown;
    rumble.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 170;
    rumble.connect(low);
    low.connect(gain(0.3, dry));
    rumble.start();
    for (const [freq, vol, rate] of [[48, 0.05, 0.07], [72.3, 0.028, 0.11], [96.8, 0.009, 0.05]]) {
      const o = ctx.createOscillator();
      o.frequency.value = freq;
      const g = gain(vol, dry);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.value = vol * 0.6;
      lfo.connect(depth);
      depth.connect(g.gain);
      o.connect(g);
      o.start();
      lfo.start();
    }
    ambientTimer = window.setInterval(() => {
      if (ctx!.state !== "running") return;
      const r = Math.random();
      if (r < 0.16) sfx.creak();
      else if (r < 0.23) sfx.whale();
      else if (r < 0.42) sfx.bubbles();
    }, 3800);
  }

  const sfx = {
    creak() {
      const t = now();
      const f = 120 + Math.random() * 180;
      for (let i = 0; i < 14; i++) hiss(t + i * 0.055 + Math.random() * 0.03, 0.09, 0.05, f * (1 + i * 0.025), 18, "bandpass", wet);
    },
    whale() {
      const t = now();
      const base = 150 + Math.random() * 90;
      tone(base, t, 2.6, 0.045, "sine", wet, base * 1.7, 0.8);
      tone(base * 2.01, t + 0.1, 2.2, 0.012, "sine", wet, base * 3.1, 0.9);
      tone(base * 1.6, t + 2.4, 2.8, 0.035, "sine", wet, base * 0.8, 0.6);
    },
    bubbles() {
      const t = now();
      for (let i = 0; i < 9; i++) {
        const f = 350 + Math.random() * 700;
        tone(f, t + i * 0.07 + Math.random() * 0.05, 0.09, 0.022, "sine", wet, f * 1.8);
      }
    },
    switchThrow(on: boolean) {
      const t = now();
      hiss(t, 0.07, 0.6, 1800, 2);
      tone(on ? 150 : 110, t, 0.16, 0.35, "triangle", dry, 60);
      hiss(t + 0.09, 0.05, 0.35, 3200, 4);
      if (on) tone(100, t + 0.1, 0.7, 0.03, "sawtooth", wet);
    },
    button() {
      const t = now();
      hiss(t, 0.09, 0.5, 700, 1.4);
      tone(95, t, 0.22, 0.4, "triangle", dry, 45);
      for (const [ratio, vol] of [[1, 0.2], [2.76, 0.1], [5.4, 0.05], [8.93, 0.025]]) {
        tone(660 * ratio, t + 0.14, 3.4 / Math.sqrt(ratio), vol, "sine", wet);
        tone(660 * ratio, t + 0.14, 1.8 / Math.sqrt(ratio), vol * 0.7, "sine", dry);
      }
    },
    rumble() {
      const t = now();
      hiss(t + 0.4, 11, 0.9, 85, 0.7, "lowpass", dry, 130, 3.5, brown);
      tone(31, t + 1, 10, 0.2, "sine", dry, 44, 4);
      tone(62, t + 3, 8, 0.05, "triangle", wet, 41, 3);
    },
    /** Something leaning on glass. */
    squeak() {
      const t = now();
      const f = 260 + Math.random() * 340;
      tone(f, t, 0.35, 0.045, "triangle", wet, f * (Math.random() < 0.5 ? 1.5 : 0.65), 0.05);
      hiss(t, 0.25, 0.06, f * 3, 14, "bandpass", dry, f * 4);
      tone(70, t + 0.02, 0.3, 0.16, "sine", dry, 45);
    },
    hello() {
      const t = now();
      for (const [f, start, len, to] of [[110, 0, 1.7, 147], [147, 1.4, 2.4, 123], [220, 0.2, 1.4, 294], [294, 1.6, 2.2, 246]]) {
        tone(f, t + start, len, f < 200 ? 0.11 : 0.035, "sine", wet, to, 0.35);
        tone(f * 1.005, t + start, len, 0.02, "triangle", dry, to * 1.005, 0.4);
      }
    },
    knock() {
      const t = now();
      tone(78, t, 0.9, 0.95, "sine", dry, 32, 0.003);
      tone(156, t, 0.35, 0.3, "triangle", dry, 90, 0.002);
      hiss(t, 0.5, 0.7, 300, 0.8, "lowpass", wet);
      hiss(t, 0.05, 0.35, 2600, 3);
      tone(523, t + 0.01, 1.3, 0.03, "sine", wet);
      tone(1370, t + 0.01, 0.8, 0.012, "sine", wet);
    },
    tube() {
      const t = now();
      for (let i = 0; i < 18; i++) {
        hiss(t + i * 0.066, 0.05, 0.2 - i * 0.004, 900 + Math.random() * 1600, 9);
        tone(300 - i * 7 + Math.random() * 40, t + i * 0.066, 0.07, 0.04, "square", wet);
      }
      hiss(t, 1.3, 0.12, 500, 2, "bandpass", dry, 2200);
    },
    pearl() {
      const t = now();
      [1568, 2093, 2637].forEach((f, i) => tone(f, t + i * 0.09, 1.6, 0.07, "sine", wet));
      tone(3136, t, 0.12, 0.08);
      tone(2400, t + 0.16, 0.1, 0.05);
    },
    whoosh() {
      hiss(now(), 2.6, 0.45, 180, 0.8, "bandpass", dry, 1100, 1.0, brown);
    },
    farewell() {
      const t = now();
      tone(196, t, 2.2, 0.08, "sine", wet, 98, 0.3);
      tone(294, t + 0.5, 2.6, 0.035, "sine", wet, 147, 0.4);
    },
    chime() {
      const t = now();
      [659, 880, 1109].forEach((f, i) => {
        tone(f, t + i * 0.13, 1.5, 0.09, "sine", wet);
        tone(f * 2, t + i * 0.13, 0.5, 0.02, "sine", dry);
      });
    },
    decline() {
      const t = now();
      tone(220, t, 0.25, 0.1, "triangle", wet);
      tone(185, t + 0.16, 0.45, 0.1, "triangle", wet);
    },
    page() {
      hiss(now(), 0.32, 0.18, 1800, 0.6, "bandpass", dry, 5200, 0.08);
    },
    tap() {
      const t = now();
      tone(620, t, 0.14, 0.14, "sine", wet, 420);
      tone(180, t, 0.2, 0.2, "sine", dry, 90);
      hiss(t, 0.03, 0.14, 3000, 4);
    },
  };

  // ---- the gramophone: a slow waltz, forever -----------------------------
  const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
  const CHORDS = [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [43, 55, 59, 62], [45, 57, 60, 64], [38, 57, 62, 65], [40, 56, 59, 64], [45, 57, 60, 64]];
  const TUNE = [
    [76, 0, 72, 0], [77, 76, 72, 0], [79, 0, 76, 72], [74, 0, 71, 0],
    [76, 81, 79, 76], [77, 0, 74, 77], [76, 0, 80, 83], [81, 0, 0, 0],
  ];
  let bar = 0;
  let nextBar = 0;
  function playBar() {
    const t = nextBar;
    const beat = 0.62;
    const [bass, ...upper] = CHORDS[bar % 8];
    tone(midi(bass), t, beat * 1.7, 0.16, "triangle", music, undefined, 0.02);
    for (const b of [1, 2]) for (const n of upper) tone(midi(n), t + b * beat, beat * 0.75, 0.035, "triangle", music, undefined, 0.015);
    const line = TUNE[bar % 8];
    const times = [0, 1.5, 2, 2.5];
    line.forEach((n, i) => {
      if (!n) return;
      let j = i + 1;
      while (j < 4 && !line[j]) j++;
      const len = ((j < 4 ? times[j] : 3) - times[i]) * beat;
      const wobble = 1 + (Math.random() - 0.5) * 0.006;
      tone(midi(n) * wobble, t + times[i] * beat, len + 0.35, 0.085, "sine", music, undefined, 0.03);
      tone(midi(n) * wobble * 2.003, t + times[i] * beat, len * 0.6, 0.014, "sine", music);
    });
    for (let i = 0; i < 9; i++) hiss(t + Math.random() * beat * 3, 0.012, 0.08 * Math.random(), 3500, 1, "highpass", music);
    bar++;
    nextBar += beat * 3;
  }

  return {
    /** Must be called from a click or key press. */
    unlock() {
      if (!ctx) build();
      void ctx!.resume();
    },
    play(name: keyof typeof sfx, arg?: boolean) {
      if (!ctx || ctx.state !== "running") return;
      (sfx[name] as (a?: boolean) => void)(arg);
    },
    get musicOn() {
      return musicOn;
    },
    toggleMusic() {
      if (!ctx) return false;
      musicOn = !musicOn;
      music.gain.cancelScheduledValues(now());
      music.gain.setTargetAtTime(musicOn ? 0.8 : 0, now(), musicOn ? 0.1 : 0.15);
      window.clearInterval(musicTimer);
      if (musicOn) {
        bar = 0;
        nextBar = now() + 0.3;
        const schedule = () => {
          while (nextBar < now() + 1.5) playBar();
        };
        schedule();
        musicTimer = window.setInterval(schedule, 400);
      }
      return musicOn;
    },
    setMuted(value: boolean) {
      muted = value;
      if (ctx) master.gain.setTargetAtTime(value ? 0 : 0.8, now(), 0.05);
    },
    dispose() {
      window.clearInterval(musicTimer);
      window.clearInterval(ambientTimer);
      void ctx?.close();
      ctx = null;
    },
  };
}
export type Audio = ReturnType<typeof createAudio>;
