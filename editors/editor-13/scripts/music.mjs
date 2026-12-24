// Original, deterministic instrumental cues and sound effects. All samples are
// synthesized here from oscillators and filtered noise. No network or samples.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { sounds } from '../src/shared/sounds.ts'
const sr = 44100,
  tau = Math.PI * 2
let state = 354
const random = () => ((state = (Math.imul(1664525, state) + 1013904223) | 0) >>> 0) / 4294967296
const noise = () => random() * 2 - 1,
  sin = n => Math.sin(tau * n),
  hz = n => 440 * 2 ** ((n - 69) / 12)
const clamp = t => Math.min(1, Math.max(0, t))
mkdirSync('starter/sounds', { recursive: true })
for (const sound of sounds) {
  const frames = Math.floor(sr * sound.seconds)
  const out = new Float32Array(frames * 2)
  function event(start, len, gain, pan, fn) {
    const offset = Math.round(start * sr)
    const n = Math.min(frames - offset, Math.ceil(len * sr))
    for (let i = 0; i < n; i++) {
      const t = i / sr,
        s = fn(t, t / len) * gain * clamp((len - t) * 80)
      out[(offset + i) * 2] += s * (1 - Math.max(0, pan))
      out[(offset + i) * 2 + 1] += s * (1 + Math.min(0, pan))
    }
  }
  if (sound.group === 'Music') {
    const mode = ['alpenglow', 'afterhours', 'openroad'].indexOf(sound.id)
    const beat = 60 / [96, 80, 120][mode]
    const chords = [
      [
        [38, 45, 50, 54, 57, 64],
        [33, 40, 49, 52, 59, 61],
        [40, 47, 52, 56, 59, 66],
        [42, 49, 52, 57, 61, 64],
      ],
      [
        [41, 48, 52, 57, 60, 64],
        [40, 47, 50, 55, 59, 62],
        [38, 45, 48, 53, 57, 60],
        [36, 43, 47, 52, 55, 62],
      ],
      [
        [36, 43, 48, 52, 55, 62],
        [40, 47, 52, 55, 59, 64],
        [33, 40, 48, 52, 57, 60],
        [41, 48, 53, 57, 60, 67],
      ],
    ][mode]
    for (let bar = 0; bar < Math.round(sound.seconds / (beat * 4)); bar++) {
      const notes = chords[bar % 4],
        s = bar * beat * 4
      const lift = 0.78 + 0.2 * Math.cos(((bar - 2) * Math.PI) / 4)
      for (let j = 0; j < 6; j++) {
        const f = hz(notes[j])
        event(
          s,
          beat * 6,
          (j < 2 ? 0.13 : 0.072) * lift,
          ((j % 3) - 1) * 0.24,
          (t, u) =>
            (sin(t * f) + 0.6 * sin(t * f * 1.003) + 0.28 * sin(t * f * 0.997) + 0.15 * sin(t * f * 2)) *
            clamp(t * 3) *
            Math.cos((u * Math.PI) / 2) ** 1.6,
        )
      }
      for (let n = 0; n < 8; n++) {
        if (mode === 0 && n % 4 === 3) continue
        const j = (bar % 4 === 3 ? [3, 5, 4, 2, 3, 4, 2, 1] : [2, 4, 5, 3, 1, 3, 4, 5])[n]
        const f = hz(notes[j] + 12 + (bar % 8 === 6 ? 12 : 0))
        const pos = s + (n * beat) / 2 + (mode === 1 && n % 2 ? 0.052 : 0)
        event(
          pos,
          beat * 3,
          (n % 4 ? 0.077 : 0.15) * (mode === 0 ? 1 : 0.8),
          ((n % 3) - 1) * 0.3,
          (t, u) =>
            (sin(t * f) +
              0.42 * sin(2.002 * t * f) * Math.exp(-t * 6) +
              0.17 * sin(t * f * 3.98) * Math.exp(-t * 9)) *
            clamp(80 * t) *
            Math.exp(-u * 4.8),
        )
      }
      for (let i = 0; i < 4; i++) {
        const p = s + i * beat
        if (mode !== 0 || bar > 1) {
          if (i % 2 === 0 || mode === 2)
            event(
              p,
              0.52,
              0.5,
              0,
              t => sin(46 * t + 2.1 * (1 - Math.exp(-t * 40))) * Math.exp(-t * 9) * clamp(300 * t),
            )
          if (i % 2 === 1) {
            let prev = 0
            event(p, 0.35, mode === 0 ? 0.07 : 0.22, 0.12, t => {
              const h = noise()
              prev += 0.45 * (h - prev)
              return (prev + 0.18 * sin(191 * t)) * Math.exp(-t * 19)
            })
          }
          let prev = 0
          event(p + beat * (mode === 1 ? 0.565 : 0.5), 0.14, mode === 0 ? 0.022 : 0.067, -0.25, t => {
            const h = noise(),
              v = h - prev
            prev = h
            return v * Math.exp(-t * 38)
          })
        }
        if (mode === 2 || i === 0) {
          const f = hz(notes[0])
          event(
            p + 0.04,
            beat * 0.89,
            0.17,
            0,
            (t, u) => sin(f * t) * clamp(t * 15) * Math.sin(Math.PI * u),
          )
        }
      }
    }
    for (const [seconds, g] of [
      [beat * 0.75, 0.2],
      [beat * 1.5, 0.11],
      [0.101, 0.11],
      [0.187, 0.08],
    ]) {
      const delay = 2 * Math.floor(seconds * sr)
      for (let i = delay; i < out.length; i++) out[i] += out[(i - delay) ^ 1] * g
    }
  } else {
    const len = sound.seconds
    for (let ch = 0; ch < 2; ch++) {
      let a = 0,
        b = 0,
        c = 0,
        p = 0
      event(0, len, 1, ch === 0 ? -1 : 1, (t, u) => {
        const z = noise()
        a += 0.025 * (z - a)
        b += 0.22 * (z - b)
        c += 0.004 * (z - c)
        switch (sound.id) {
          case 'sweep':
            return ((b - a) * 0.85 + 2 * a) * Math.exp(-((u - 0.43) ** 2) * 33)
          case 'camera':
            return (
              (b + z * 0.28 + sin(900 * t) * 0.3) *
              [0.04, 0.126, 0.196].reduce((g, x) => g + (t > x ? Math.exp(-(t - x) * 86) : 0), 0)
            )
          case 'chime':
            return (
              (0.36 * sin(880 * t) + 0.23 * sin(1320 * t) + 0.16 * sin(1762 * t)) *
              clamp(t * 220) *
              Math.exp(-2.6 * t)
            )
          case 'pop':
            return sin(292 * t + 1400 * t * t) * Math.exp(-17 * t) * clamp(t * 210) * 0.7
          case 'impact':
            return (
              (0.64 * sin(47 * t + 4.6 * (1 - Math.exp(-t * 25))) + 0.54 * b * Math.exp(-6 * t) + a) *
              Math.exp(-2 * t) *
              clamp(t * 110)
            )
          case 'rise':
            p += (110 + Math.pow(u, 3) * 650) / sr
            return (0.21 * sin(p) + 0.21 * sin(p * 1.008) + 0.66 * b) * u ** 1.9
          case 'wind':
            return (c * 3.7 + (a - c) * 0.6) * (0.65 + 0.17 * sin(t * 0.3) + 0.15 * sin(t * 0.73))
          case 'rain':
            return (z * 0.07 + b * 0.33 + a * 0.49) * (0.7 + 0.18 * sin(0.094 * t))
        }
      })
    }
  }
  let peak = 0
  for (const x of out) peak = Math.max(peak, Math.abs(x))
  const music = sound.group === 'Music'
  for (let i = 0; i < out.length; i++) {
    const t = i / (2 * sr)
    out[i] =
      Math.tanh((out[i] / peak) * 1.4) *
      0.86 *
      clamp(t * (music ? 3 : 80)) *
      clamp((sound.seconds - t) * (music ? 0.72 : 18))
  }
  const result = spawnSync(
    'ffmpeg',
    [
      '-nostdin',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'f32le',
      '-ar',
      String(sr),
      '-ac',
      '2',
      '-i',
      'pipe:0',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      'starter/sounds/' + sound.id + '.m4a',
    ],
    { input: Buffer.from(out.buffer) },
  )
  if (result.status) throw Error(String(result.stderr))
  console.log(sound.name)
}
