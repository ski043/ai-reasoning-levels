// All sound is synthesised live with Web Audio.
export function createAudio() {
  const ctx = new AudioContext(), t0 = () => ctx.currentTime;
  const master = ctx.createGain(); master.gain.value = 0.8; const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; master.connect(comp).connect(ctx.destination);
  const buf = (sec: number, f: (i: number, n: number, ch: number) => number, ch = 1) => { const n = Math.floor(sec * ctx.sampleRate), b = ctx.createBuffer(ch, n, ctx.sampleRate); for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = f(i, n, c); } return b; };
  const white = buf(3, () => Math.random() * 2 - 1); let bl = 0; const brown = buf(8, (i, n) => { bl = (bl + 0.02 * (Math.random() * 2 - 1)) / 1.02; return bl * 3.5 * Math.min(1, i / 9000, (n - i) / 9000); });
  const rev = (sec: number, dec: number) => { const c = ctx.createConvolver(); let lp = 0; c.buffer = buf(sec, (i, n) => { const k = i / n; lp += (Math.random() * 2 - 1 - lp) * (0.5 - 0.42 * k); return lp * Math.pow(1 - k, dec); }, 2); return c; };
  const sea = rev(6, 2.4), seaIn = ctx.createGain(), seaOut = ctx.createGain(); seaIn.connect(sea).connect(seaOut).connect(master); seaOut.gain.value = 1.1;
  const room = rev(1.1, 3), roomIn = ctx.createGain(); roomIn.gain.value = 0.5; roomIn.connect(room).connect(master);
  const env = (g: AudioParam, at: number, pts: [number, number][]) => { g.setValueAtTime(0.0001, at); for (const [t, v] of pts) g.linearRampToValueAtTime(Math.max(v, 0.0001), at + t); };
  const src = (b: AudioBuffer, at: number, dur: number, o: { f?: number; type?: BiquadFilterType; q?: number; g: [number, number][]; to?: AudioNode[]; rate?: number }) => { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; s.loop = true; s.playbackRate.value = o.rate ?? 1; f.type = o.type ?? "lowpass"; f.frequency.value = o.f ?? 800; f.Q.value = o.q ?? 0.7; env(g.gain, at, o.g); s.connect(f).connect(g); for (const d of o.to ?? [master]) g.connect(d); s.start(at, Math.random() * 2); s.stop(at + dur); return { s, f, g }; };
  const osc = (type: OscillatorType, fr: [number, number][], at: number, dur: number, g: [number, number][], to: AudioNode[] = [master], lp = 0) => { const o = ctx.createOscillator(), a = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(fr[0][1], at); for (const [t, f] of fr.slice(1)) o.frequency.linearRampToValueAtTime(f, at + t); env(a.gain, at, g); let n: AudioNode = o; if (lp) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lp; o.connect(f); n = f; } n.connect(a); for (const d of to) a.connect(d); o.start(at); o.stop(at + dur); return o; };

  // the sea, always
  const amb = ctx.createGain(); amb.gain.value = 0; amb.connect(master);
  for (const [f, g, r] of [[190, 0.55, 1], [420, 0.12, 0.7]]) { const s = ctx.createBufferSource(); s.buffer = brown; s.loop = true; s.playbackRate.value = r; const q = ctx.createBiquadFilter(); q.frequency.value = f; const v = ctx.createGain(); v.gain.value = g; const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 0.06 * r; lg.gain.value = g * 0.4; l.connect(lg).connect(v.gain); l.start(); s.connect(q).connect(v).connect(amb); s.start(); }
  const hum = ctx.createGain(); hum.gain.value = 0; hum.connect(amb); for (const [f, g] of [[60, 0.05], [120, 0.02], [181, 0.006]]) { const o = ctx.createOscillator(), v = ctx.createGain(); o.frequency.value = f; v.gain.value = g; o.connect(v).connect(hum); o.start(); }

  const whale = () => { const t = t0() + 0.1, b = 170 + Math.random() * 120; osc("sine", [[0, b], [0.9, b * 1.6], [2.2, b * 1.25], [3.4, b * 0.7]], t, 3.6, [[0.5, 0.05], [2.4, 0.035], [3.5, 0]], [seaIn]); osc("triangle", [[0, b * 2], [0.9, b * 3.2], [2.2, b * 2.5], [3.4, b * 1.4]], t, 3.6, [[0.5, 0.008], [3.4, 0]], [seaIn]); };
  const creak = () => { const t = t0() + 0.05, f = 90 + Math.random() * 90; for (let i = 0, x = 0; i < 14; i++) { x += 0.03 + Math.random() * 0.07; src(white, t + x, 0.06, { type: "bandpass", f: f * (1 + i * 0.03), q: 14, g: [[0.004, 0.12], [0.05, 0]], to: [roomIn, seaIn] }); } };
  const bubbles = () => { const t = t0(); for (let i = 0; i < 9; i++) { const x = Math.random() * 1.2, f = 300 + Math.random() * 700; osc("sine", [[0, f], [0.07, f * 1.9]], t + x, 0.09, [[0.01, 0.022], [0.08, 0]], [master, roomIn]); } };
  let timer: ReturnType<typeof setTimeout>; const life = () => { timer = setTimeout(() => { if (ctx.state === "running") [whale, creak, bubbles, creak][Math.floor(Math.random() * 4)](); life(); }, 7000 + Math.random() * 14000); }; life();

  // gramophone: a slow waltz that writes itself, through a horn and dust
  const horn = ctx.createBiquadFilter(); horn.type = "bandpass"; horn.frequency.value = 1100; horn.Q.value = 0.55; const gram = ctx.createGain(); gram.gain.value = 0; horn.connect(gram); gram.connect(master); gram.connect(roomIn);
  let playing = false, next = 0, bar = 0, gt: ReturnType<typeof setInterval> | undefined, crackle: AudioBufferSourceNode | undefined;
  const mid = (n: number) => 440 * Math.pow(2, (n - 69) / 12), chords = [[45, 60, 64], [50, 57, 65], [43, 59, 65], [48, 60, 64], [41, 57, 60], [47, 57, 62], [40, 56, 62], [45, 57, 60]], tune = [[76, 0, 74], [77, 76, 74], [74, 0, 71], [72, 0, 0], [69, 72, 77], [74, 0, 72], [71, 68, 71], [69, 0, 0]], tune2 = [[81, 80, 81], [77, 0, 74], [79, 77, 74], [76, 0, 0], [77, 76, 72], [74, 71, 65], [68, 71, 76], [69, 0, 0]];
  const note = (f: number, at: number, d: number, g: number, ty: OscillatorType = "triangle") => { const o = osc(ty, [[0, f]], at, d, [[0.02, g], [d * 0.4, g * 0.5], [d, 0]], [horn]); const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 0.55; lg.gain.value = f * 0.006; l.connect(lg).connect(o.frequency); l.start(at); l.stop(at + d); };
  const sched = () => { while (next < t0() + 0.6) { const b = bar % 8, c = chords[b], beat = 0.52, m = (Math.floor(bar / 8) % 2 ? tune2 : tune)[b]; note(mid(c[0]), next, 0.7, 0.3); for (const k of [1, 2]) for (const n of c.slice(1)) note(mid(n), next + beat * k, 0.34, 0.08); m.forEach((n, i) => { if (n) { const len = m[i + 1] === 0 ? 1.4 : 0.62; note(mid(n), next + beat * i, len, 0.2, "sine"); note(mid(n) * 2, next + beat * i, len * 0.6, 0.05); } }); next += beat * 3; bar++; } };
  const gramophone = (on: boolean) => { if (on === playing) return; playing = on; gram.gain.setTargetAtTime(on ? 0.75 : 0, t0(), on ? 0.3 : 0.12); if (on) { next = t0() + 0.7; const c = buf(4, () => (Math.random() < 0.0006 ? (Math.random() - 0.5) * 1.6 : (Math.random() - 0.5) * 0.02)); crackle = ctx.createBufferSource(); crackle.buffer = c; crackle.loop = true; crackle.connect(horn); crackle.start(); gt = setInterval(sched, 150); sched(); } else { clearInterval(gt); crackle?.stop(); } };

  return {
    ctx, whale, bubbles, gramophone,
    start() { void ctx.resume(); amb.gain.setTargetAtTime(1, t0(), 1.5); hum.gain.setTargetAtTime(1, t0(), 1); },
    mute(m: boolean) { master.gain.setTargetAtTime(m ? 0 : 0.8, t0(), 0.05); },
    lamp(on: boolean) { const t = t0(); src(white, t, 0.12, { type: "bandpass", f: 1500, q: 1.2, g: [[0.002, 0.5], [0.05, 0.05], [0.1, 0]], to: [master, roomIn] }); osc("square", [[0, 140], [0.08, 60]], t, 0.12, [[0.003, 0.25], [0.1, 0]], [master, roomIn], 500); hum.gain.setTargetAtTime(on ? 1 : 0, t, 0.15); if (on) osc("sine", [[0, 40], [0.7, 60]], t, 1.3, [[0.2, 0.14], [1.2, 0]]); },
    power(on: number) { hum.gain.setTargetAtTime(on, t0(), 0.05); }, spark() { src(white, t0(), 0.1, { type: "highpass", f: 2600, g: [[0.002, 0.14], [0.03, 0.02], [0.09, 0]], to: [master, roomIn] }); },
    page() { src(white, t0(), 0.35, { type: "bandpass", f: 3200, q: 0.8, g: [[0.05, 0.05], [0.12, 0.015], [0.2, 0.05], [0.33, 0]] }); },
    bell(n = 3) { for (let i = 0; i < n; i++) for (const [m, g] of [[1, 0.09], [2.76, 0.04], [5.4, 0.018]]) osc("sine", [[0, 1250 * m]], t0() + i * 0.16, 1.4, [[0.002, g], [0.3, g * 0.3], [1.3, 0]], [master, roomIn]); },
    knock() { for (let i = 0; i < 3; i++) for (const f of [310, 517, 893]) osc("sine", [[0, f]], t0() + i * 0.22, 0.5, [[0.002, 0.1], [0.08, 0.03], [0.45, 0]], [master, roomIn, seaIn]); },
    step(i: number) { src(brown, t0(), 0.14, { f: 260 + (i % 2) * 60, g: [[0.012, 0.55], [0.12, 0]] }); },
    foghorn() { const t = t0(); for (const [f, g] of [[73, 0.32], [73.8, 0.3], [110.2, 0.16], [146.5, 0.1], [36.6, 0.3]]) osc("sawtooth", [[0, f * 0.86], [0.35, f], [2.7, f], [3.4, f * 0.8]], t, 3.6, [[0.25, g], [2.8, g * 0.9], [3.5, 0]], [master, seaIn], 520); src(white, t, 3.5, { type: "bandpass", f: 300, q: 0.6, g: [[0.2, 0.05], [2.8, 0.05], [3.4, 0]], to: [seaIn, master] }); },
    dread(d: number) { const t = t0(); osc("sine", [[0, 26], [d * 0.6, 38], [d, 30]], t, d, [[2, 0.5], [d * 0.8, 0.6], [d, 0]]); osc("sawtooth", [[0, 41], [d, 44]], t, d, [[3, 0.09], [d * 0.8, 0.12], [d, 0]], [master, seaIn], 120); src(brown, t, d, { f: 130, g: [[2, 1.1], [d * 0.8, 1.3], [d, 0]] }); },
    heart(k = 1) { for (const [x, g] of [[0, 0.8], [0.34, 0.5]]) osc("sine", [[0, 58], [0.16, 30]], t0() + x, 0.3, [[0.012, g * k], [0.28, 0]]); },
    lid() { src(brown, t0(), 0.9, { f: 500, g: [[0.2, 1.1], [0.8, 0]], to: [seaIn, master] }); src(white, t0(), 0.5, { type: "bandpass", f: 700, q: 2, g: [[0.1, 0.05], [0.4, 0]], to: [roomIn] }); },
    call() { const t = t0(); for (const [m, g, ty] of [[1, 0.42, "sine"], [1.005, 0.2, "sawtooth"], [2.01, 0.1, "sawtooth"], [0.5, 0.42, "sine"]] as const) osc(ty, [[0, 58 * m], [1.1, 92 * m], [2.2, 74 * m], [4.4, 38 * m]], t, 4.7, [[0.6, g], [3, g * 0.8], [4.6, 0]], [master, seaIn], 380); },
    ambience(v: number) { amb.gain.setTargetAtTime(v, t0(), 0.4); },
    dispose() { clearTimeout(timer); clearInterval(gt); void ctx.close(); },
  };
}
export type RoomAudio = ReturnType<typeof createAudio>;
