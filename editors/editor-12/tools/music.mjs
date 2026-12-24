import { spawnSync } from 'node:child_process'
const rate = 44100,
  seconds = 25,
  data = new Float32Array(rate * seconds * 2),
  tau = Math.PI * 2
function note(midi, start, duration, volume, pan = 0, attack = 0.05, decay = 1) {
  const hz = 440 * 2 ** ((midi - 69) / 12)
  for (let i = 0; i < duration * rate; i++) {
    const t = i / rate,
      b = t * tau * hz,
      j = 2 * (i + Math.round(start * rate))
    if (j >= data.length) break
    const env = volume * (1 - Math.exp(-t / attack)) * Math.exp(-t / decay) * Math.min(1, (duration - t) * 5)
    for (let c = 0; c < 2; c++) {
      const y = b * (1 + (c - 0.5) * 0.0018),
        v =
          Math.sin(y + 0.045 * Math.sin(t * 6)) +
          0.28 * Math.sin(y * 2.003) +
          0.1 * Math.cos(y * 3) * Math.exp(-t)
      data[j + c] += env * v * (1 + pan * (c - 0.5))
    }
  }
}
const sections = [
  [38, 54, 57, 61, 64, 69],
  [33, 52, 57, 59, 61, 68],
  [40, 52, 56, 59, 64, 71],
  [37, 52, 56, 61, 64, 68],
  [38, 54, 57, 61, 64, 69],
  [33, 52, 57, 59, 61, 68],
  [35, 54, 57, 59, 62, 66],
  [37, 52, 56, 61, 64, 68],
  [38, 54, 57, 61, 64, 69],
  [33, 52, 56, 57, 61, 64]
]
for (let [j, notes] of sections.entries()) {
  const start = j * 2.5
  note(notes[0], start, 3, 0.215, 0, 0.04, 1.55)
  for (let k = 1; k < 5; k++) note(notes[k], start, 4, 0.054, k % 2 ? 0.8 : -0.8, 0.47, 2.65)
  for (let [k, b] of [2, 4, 3, 5, 2, 4, 1, 3].entries())
    note(notes[b] + 12, start + k * 0.3125, 1.9, k % 4 ? 0.052 : 0.123, Math.sin(k + j) * 0.7, 0.01, 0.37)
  if (j % 2 === 0) note(notes[5], start, 3.5, 0.089, 0.5, 0.16, 1.48)
  if (j > 1 && j < 9)
    for (let a = 0; a < 4; a++) {
      const pos = Math.round((start + a * 0.625) * rate)
      for (let i = 0; i < rate * 0.38; i++) {
        const t = i / rate,
          kick = 0.35 * Math.sin(tau * (52 * t + 2.1 * (1 - Math.exp(-36 * t)))) * Math.exp(-15 * t)
        for (let c of [0, 1]) data[(pos + i) * 2 + c] += kick
      }
    }
}
for (let i = 0; i < data.length; i++) {
  const delay = i - Math.floor(0.46875 * rate) * 2
  if (delay >= 0) data[i] += 0.21 * data[delay ^ 1]
  data[i] = Math.tanh(data[i]) * Math.min(1, (data.length - i) / (rate * 2.6))
}
const result = spawnSync(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'f32le',
    '-ar',
    '44100',
    '-ac',
    '2',
    '-i',
    'pipe:0',
    '-c:a',
    'libmp3lame',
    '-b:a',
    '192k',
    'public/starter/Daybreak.mp3'
  ],
  { input: Buffer.from(data.buffer) }
)
if (result.status) throw Error(result.stderr.toString())
