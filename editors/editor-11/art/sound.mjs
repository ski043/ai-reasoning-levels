// Short instrumental cues for the local audio library
import { execFileSync } from 'node:child_process'
const sr = 44100,
  tau = Math.PI * 2
let seed = 91
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5
for (let kit = 0; kit < 3; kit++) {
  const beat = [0.625, 0.5, 0.75][kit],
    duration = 48 * beat
  const l = new Float32Array(duration * sr),
    r = l.slice()
  function sound(start, len, gain, fn, pan = 0.5) {
    const from = Math.round(start * sr)
    for (let j = 0; j < Math.min(len * sr, l.length - from); j++) {
      const t = j / sr,
        v = fn(t) * gain * Math.min(1, t * 600, (len - t) * 24)
      l[from + j] += v * (1 - pan)
      r[from + j] += v * pan
    }
  }
  function note(t, n, g, pad = false) {
    const w = tau * 440 * 2 ** ((n - 69) / 12)
    sound(
      t,
      pad ? 5 : 3,
      g,
      pad
        ? (x) =>
            (Math.sin(x * w) + Math.sin(x * w * 1.003) + 0.38 * Math.sin(x * w * 2)) *
            Math.min(0.85, x * 1.75) *
            Math.exp(-x * 0.74)
        : (x) =>
            (Math.sin(x * w) +
              0.35 * Math.sin(x * w * 2.002) +
              0.22 * Math.sin(x * w * 3.01) * Math.exp(-x * 5)) *
            Math.exp(-x * 2.6),
      0.5 + rand() * 0.83,
    )
  }
  const chords = [
    [38, 57, 62, 66, 69],
    [45, 57, 61, 64, 71],
    [40, 55, 59, 64, 66],
    [43, 55, 59, 62, 69],
  ]
  for (let m = 0; m < 12; m++) {
    let [bass, ...tri] = chords[(m + kit) % 4].map((n) => n - kit * 2)
    const t = m * 4 * beat
    tri.forEach((n, i) => note(t + i * 0.037, n, 0.058, true))
    note(t, bass, 0.26, true)
    for (let j = 0; j < 8; j++) {
      const at = t + j * 0.5 * beat
      if (j % 2 === 0 || rand() > 0.09)
        note(
          at,
          tri[[0, 1, 2, 1, 3, 2, 1, 2][j]] + (m % 3 === 2 || j === 4 ? 12 : 0),
          (0.14 + rand() * 0.1) * (j % 2 ? 0.57 : 1),
        )
      if (kit === 2 || m === 0 || m === 11) continue
      if (j === 0 || j === 4 || (j === 7 && m % 2))
        sound(at, 0.5, 0.6, (x) => Math.sin(tau * (48 * x - 2.2 * Math.exp(-x * 34))) * Math.exp(-x * 10))
      if (j === 2 || j === 6)
        sound(at, 0.25, 0.27, (x) => (rand() * 2 + Math.sin(1150 * x) * 0.36) * Math.exp(-x * 20))
      sound(at, 0.11, 0.07 + rand() * 0.04, (x) => rand() * Math.exp(-x * 49))
    }
  }
  const stereo = new Float32Array(l.length * 2)
  let offset = ~~(beat * sr * 0.75)
  for (let i = 0; i < l.length; i++) {
    if (i > offset) {
      l[i] += 0.26 * r[i - offset]
      r[i] += 0.29 * l[i - offset]
    }
    let fade = Math.min(1, (l.length - i) / (1.6 * sr))
    stereo[i * 2] = Math.tanh(l[i] * 1.27) * fade
    stereo[i * 2 + 1] = Math.tanh(r[i] * 1.27) * fade
  }
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'f32le',
      '-ac',
      '2',
      '-ar',
      sr,
      '-i',
      '-',
      '-b:a',
      '192k',
      'public/studio/' + ['Daybreak', 'In Transit', 'Drifting'][kit] + '.m4a',
    ],
    { input: Buffer.from(stereo.buffer) },
  )
}
