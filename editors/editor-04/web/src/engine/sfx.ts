// Sound effects made from scratch, so they work offline and belong to nobody.

export interface Sfx { id: string; name: string; dur: number; make: (c: OfflineAudioContext, out: AudioNode) => void }

const noise = (c: BaseAudioContext, dur: number) => { const b = c.createBuffer(2, Math.ceil(dur * c.sampleRate), c.sampleRate); for (let k = 0; k < 2; k++) { const d = b.getChannelData(k); let s = 22222 + k * 77; for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; d[i] = (s / 0x7fffffff) * 2 - 1 } } const n = c.createBufferSource(); n.buffer = b; return n }
const env = (c: BaseAudioContext, out: AudioNode, pts: [number, number][]) => { const g = c.createGain(); g.gain.setValueAtTime(pts[0][1], pts[0][0]); for (const [t, v] of pts.slice(1)) g.gain.linearRampToValueAtTime(v, t); g.connect(out); return g }
const tone = (c: BaseAudioContext, out: AudioNode, type: OscillatorType, f: [number, number][], a: number, b: number) => { const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f[0][1], f[0][0]); for (const [t, v] of f.slice(1)) o.frequency.exponentialRampToValueAtTime(v, t); o.connect(out); o.start(a); o.stop(b) }
const filter = (c: BaseAudioContext, out: AudioNode, type: BiquadFilterType, f: [number, number][], q = 1) => { const x = c.createBiquadFilter(); x.type = type; x.Q.value = q; x.frequency.setValueAtTime(f[0][1], f[0][0]); for (const [t, v] of f.slice(1)) x.frequency.exponentialRampToValueAtTime(v, t); x.connect(out); return x }
const bell = (c: BaseAudioContext, out: AudioNode, at: number, f: number, len: number, vol = 0.3) => { for (const [m, v] of [[1, 1], [2.76, 0.4], [5.4, 0.18]]) tone(c, env(c, out, [[at, 0], [at + 0.004, vol * v], [at + len / m ** 0.5, 0]]), 'sine', [[at, f * m]], at, at + len) }

export const SFX: Sfx[] = [
  { id: 'whoosh', name: 'Whoosh', dur: 0.7, make: (c, o) => { const n = noise(c, 0.7); n.connect(filter(c, env(c, o, [[0, 0], [0.28, 0.9], [0.7, 0]]), 'bandpass', [[0, 300], [0.3, 2600], [0.7, 400]], 1.1)); n.start() } },
  { id: 'swish', name: 'Swish', dur: 0.3, make: (c, o) => { const n = noise(c, 0.3); n.connect(filter(c, env(c, o, [[0, 0], [0.1, 0.7], [0.3, 0]]), 'bandpass', [[0, 1500], [0.15, 6000], [0.3, 2500]], 1.4)); n.start() } },
  { id: 'pop', name: 'Pop', dur: 0.14, make: (c, o) => tone(c, env(c, o, [[0, 0], [0.004, 0.8], [0.13, 0]]), 'sine', [[0, 260], [0.05, 900], [0.13, 500]], 0, 0.14) },
  { id: 'click', name: 'Click', dur: 0.06, make: (c, o) => { const n = noise(c, 0.02); n.connect(filter(c, env(c, o, [[0, 0.9], [0.012, 0]]), 'highpass', [[0, 2200]])); n.start(); tone(c, env(c, o, [[0, 0.4], [0.02, 0]]), 'triangle', [[0, 1900]], 0, 0.03) } },
  { id: 'ding', name: 'Ding', dur: 1.6, make: (c, o) => bell(c, o, 0, 1318, 1.6, 0.4) },
  { id: 'right', name: 'Correct', dur: 0.9, make: (c, o) => { bell(c, o, 0, 880, 0.5); bell(c, o, 0.12, 1318, 0.75) } },
  { id: 'wrong', name: 'Wrong', dur: 0.6, make: (c, o) => { for (const t of [0, 0.22]) tone(c, filter(c, env(c, o, [[t, 0], [t + 0.01, 0.4], [t + 0.17, 0.35], [t + 0.2, 0]]), 'lowpass', [[0, 1400]]), 'sawtooth', [[t, 155]], t, t + 0.2) } },
  { id: 'boom', name: 'Boom', dur: 1.8, make: (c, o) => { tone(c, env(c, o, [[0, 0], [0.006, 1], [0.35, 0.5], [1.8, 0]]), 'sine', [[0, 130], [0.25, 42], [1.8, 30]], 0, 1.8); const n = noise(c, 0.5); n.connect(filter(c, env(c, o, [[0, 0.6], [0.45, 0]]), 'lowpass', [[0, 900], [0.4, 90]])); n.start() } },
  { id: 'riser', name: 'Riser', dur: 2.5, make: (c, o) => { const n = noise(c, 2.5); n.connect(filter(c, env(c, o, [[0, 0], [2.4, 0.6], [2.5, 0]]), 'bandpass', [[0, 200], [2.45, 7000]], 2)); n.start(); tone(c, env(c, o, [[0, 0], [2.4, 0.18], [2.5, 0]]), 'sawtooth', [[0, 110], [2.45, 880]], 0, 2.5) } },
  { id: 'down', name: 'Drop', dur: 1.2, make: (c, o) => tone(c, env(c, o, [[0, 0], [0.02, 0.5], [1.2, 0]]), 'triangle', [[0, 900], [1.1, 60]], 0, 1.2) },
  { id: 'coin', name: 'Coin', dur: 0.6, make: (c, o) => { const g = env(c, o, [[0, 0], [0.004, 0.25], [0.08, 0.25], [0.6, 0]]); tone(c, g, 'square', [[0, 988]], 0, 0.08); tone(c, g, 'square', [[0.08, 1319]], 0.08, 0.6) } },
  { id: 'camera', name: 'Camera', dur: 0.32, make: (c, o) => { for (const [t, f] of [[0, 3200], [0.14, 2100]] as const) { const n = noise(c, 0.05); n.connect(filter(c, env(c, o, [[t, 0.9], [t + 0.045, 0]]), 'bandpass', [[0, f]], 0.8)); n.start(t) } } },
  { id: 'tick', name: 'Clock', dur: 2, make: (c, o) => { for (let i = 0; i < 4; i++) { const t = i * 0.5, n = noise(c, 0.02); n.connect(filter(c, env(c, o, [[t, i % 2 ? 0.5 : 0.8], [t + 0.02, 0]]), 'bandpass', [[0, i % 2 ? 2600 : 3400]], 6)); n.start(t) } } },
  { id: 'scratch', name: 'Record stop', dur: 0.7, make: (c, o) => { const n = noise(c, 0.7); n.connect(filter(c, env(c, o, [[0, 0], [0.05, 0.8], [0.2, 0.2], [0.35, 0.7], [0.7, 0]]), 'bandpass', [[0, 600], [0.15, 3800], [0.3, 900], [0.7, 150]], 4)); n.start() } },
  { id: 'heart', name: 'Heartbeat', dur: 1, make: (c, o) => { for (const [t, v] of [[0, 0.9], [0.24, 0.6]] as const) tone(c, env(c, o, [[t, 0], [t + 0.01, v], [t + 0.2, 0]]), 'sine', [[t, 85], [t + 0.18, 40]], t, t + 0.22) } },
  { id: 'glitch', name: 'Glitch', dur: 0.45, make: (c, o) => { for (let i = 0; i < 9; i++) { const t = i * 0.05; if (i % 3 === 2) continue; tone(c, env(c, o, [[t, 0.22], [t + 0.035, 0.22], [t + 0.04, 0]]), 'square', [[t, 90 + ((i * 733) % 1700)]], t, t + 0.045) } } },
]

export interface Bed { id: string; name: string; bpm: number; chords: number[][]; style: 'calm' | 'bright' | 'drive' | 'lofi' }
const BARS = 8
export const BEDS: Bed[] = [
  { id: 'morning', name: 'Slow morning', bpm: 76, style: 'calm', chords: [[57, 60, 64, 67], [53, 57, 60, 64], [60, 64, 67, 71], [55, 59, 62, 69]] },
  { id: 'bright', name: 'Bright idea', bpm: 112, style: 'bright', chords: [[60, 64, 67, 72], [67, 71, 74, 79], [57, 60, 64, 69], [65, 69, 72, 77]] },
  { id: 'road', name: 'Night road', bpm: 124, style: 'drive', chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]] },
  { id: 'desk', name: 'Desk work', bpm: 84, style: 'lofi', chords: [[62, 65, 69, 72], [55, 59, 62, 65], [60, 64, 67, 71], [57, 61, 64, 67]] },
]
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12)
/** A simple piece of music that can be put under speech and repeated. */
export function bedSfx(b: Bed): Sfx {
  const beat = 60 / b.bpm, dur = BARS * 4 * beat
  return { id: b.id, name: b.name, dur, make(c, o) {
    const bus = c.createGain(); bus.gain.value = 0.55
    const warm = filter(c, o, 'lowpass', [[0, b.style === 'lofi' ? 2400 : b.style === 'calm' ? 3200 : 9000]]); bus.connect(warm)
    const kick = (t: number) => tone(c, env(c, bus, [[t, 0], [t + 0.004, 0.9], [t + 0.22, 0]]), 'sine', [[t, 120], [t + 0.12, 45]], t, t + 0.24)
    const hiss = (t: number, v: number, f: number, l: number) => { const n = noise(c, l); n.connect(filter(c, env(c, bus, [[t, v], [t + l, 0]]), f > 4000 ? 'highpass' : 'bandpass', [[0, f]], 0.8)); n.start(t) }
    for (let bar = 0; bar < BARS; bar++) {
      const ch = b.chords[bar % b.chords.length], t0 = bar * 4 * beat, len = 4 * beat
      if (b.style !== 'drive') for (const m of ch) for (const det of [-4, 4]) { const g = env(c, bus, [[t0, 0], [t0 + Math.min(0.6, len * 0.25), 0.05], [t0 + len * 0.8, 0.045], [t0 + len, 0.0]]), os = c.createOscillator(); os.type = b.style === 'bright' ? 'triangle' : 'sine'; os.detune.value = det; os.frequency.value = hz(m); os.connect(g); os.start(t0); os.stop(t0 + len) }
      const root = ch[0] - (ch[0] > 55 ? 24 : 12), steps = b.style === 'drive' ? 8 : b.style === 'lofi' ? 3 : 2
      for (let i = 0; i < steps; i++) { const t = t0 + (i * len) / steps; tone(c, filter(c, env(c, bus, [[t, 0], [t + 0.01, 0.26], [t + (len / steps) * 0.8, 0.12], [t + (len / steps) * 0.95, 0]]), 'lowpass', [[0, 500]]), b.style === 'drive' ? 'sawtooth' : 'triangle', [[t, hz(root)]], t, t + len / steps) }
      const n = b.style === 'calm' ? 4 : 8
      for (let i = 0; i < n; i++) { const t = t0 + (i * len) / n, m = ch[(i * (b.style === 'bright' ? 3 : 2) + bar) % ch.length] + (i % 4 === 3 ? 24 : 12); if (b.style === 'calm' && i === 0) continue; tone(c, env(c, bus, [[t, 0], [t + 0.008, 0.11], [t + beat * 1.3, 0]]), b.style === 'drive' ? 'square' : 'triangle', [[t, hz(m)]], t, Math.min(dur, t + beat * 1.3)) }
      if (b.style !== 'calm') for (let i = 0; i < 4; i++) { const t = t0 + i * beat; if (b.style === 'drive' || i % 2 === 0) kick(t); if (i % 2) hiss(t, b.style === 'lofi' ? 0.25 : 0.32, 1900, 0.13); for (const h of [0, 0.5]) hiss(t + h * beat, 0.08, 7000, 0.05) }
    }
  } }
}

/** Renders a sound to a WAV file. */
export async function renderSfx(s: Sfx): Promise<File> {
  const c = new OfflineAudioContext(2, Math.ceil(s.dur * 48000), 48000)
  s.make(c, c.destination)
  return new File([wav(await c.startRendering())], `${s.name}.wav`, { type: 'audio/wav' })
}
export function wav(b: AudioBuffer): Blob {
  const n = b.length, ch = b.numberOfChannels, v = new DataView(new ArrayBuffer(44 + n * ch * 2)), t = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  t(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); t(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, b.sampleRate, true); v.setUint32(28, b.sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); t(36, 'data'); v.setUint32(40, n * ch * 2, true)
  const d = Array.from({ length: ch }, (_, k) => b.getChannelData(k))
  let peak = 0
  for (const x of d) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[i]))
  const k = peak > 0.89 ? 0.89 / peak : 1
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) v.setInt16(44 + (i * ch + c) * 2, Math.max(-1, Math.min(1, d[c][i] * k)) * 32767, true)
  return new Blob([v], { type: 'audio/wav' })
}
let playing: AudioBufferSourceNode | null = null
export async function audition(ac: AudioContext, s: Sfx) {
  playing?.stop(); playing = null
  await ac.resume()
  const c = new OfflineAudioContext(2, Math.ceil(s.dur * 48000), 48000); s.make(c, c.destination)
  const n = ac.createBufferSource(); n.buffer = await c.startRendering(); n.connect(ac.destination); n.start(); playing = n
  n.onended = () => { if (playing === n) playing = null }
}
export const hush = () => { playing?.stop(); playing = null }
