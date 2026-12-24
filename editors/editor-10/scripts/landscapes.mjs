// Original artwork for the editable starter film. Rebuild with node scripts/landscapes.mjs.
import { createCanvas } from '@napi-rs/canvas'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
mkdirSync('.test', { recursive: true })
const W = 1920,
  H = 1080
let seed = 25
function rand() {
  return (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}
const { sin, cos, pow, PI, floor, abs, sqrt, max, min } = Math
const hash = Array.from({ length: 4096 }, () => rand() * 2 - 1)
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (t) => t * t * (3 - 2 * t)
function noise(x, y = 0) {
  const a = floor(x),
    b = floor(y),
    i = a + b * 157,
    u = smooth(x - a),
    v = smooth(y - b)
  return lerp(
    lerp(hash[i & 4095], hash[(i + 1) & 4095], u),
    lerp(hash[(i + 157) & 4095], hash[(i + 158) & 4095], u),
    v,
  )
}
function fb(x, y = 0, n = 7) {
  let a = 1,
    t = 0
  for (let i = 0; i < n; i++) {
    t += a * noise(x, y)
    x = x * 2.07 + 14.3
    y = y * 2.07 + 8.4
    a *= 0.55
  }
  return t
}
function mountain(x, y = 0) {
  let t = 0,
    a = 1
  for (let i = 0; i < 8; i++) {
    t += a * abs(noise(x, y))
    x = x * 2 + 23
    y = y * 2 + 13
    a *= 0.52
  }
  return t
}
function rgb(col) {
  return [0, 2, 4].map((i) => parseInt(col.substr(i, 2), 16))
}
function mix(a, b, t) {
  return a.map((x, i) => lerp(x, b[i], min(1, max(0, t))))
}
function landscape(n) {
  seed = 400 + n * 65431
  const canvas = createCanvas(W, H),
    ctx = canvas.getContext('2d')
  const palettes = [
    [
      '343c68',
      'bf6573',
      'ff8245',
      'ffda8c',
      'ffe8a9',
      'ce5c45',
      '773e50',
      '352e49',
      '18263b',
      '091829',
      '050f1d',
    ],
    [
      '17456b',
      '448998',
      'f9c9ae',
      'ffddbb',
      'fff5d9',
      '9e9398',
      '386383',
      '244c61',
      '173b4d',
      '0e2b38',
      '061524',
    ],
    [
      '2c426c',
      'bc6884',
      'ffb477',
      'ffeec1',
      'fff1cb',
      'e39b89',
      '9c6674',
      '625776',
      '394361',
      '1c2a45',
      '131932',
    ],
    [
      '133450',
      '778f9c',
      'afc2c3',
      'f4cda8',
      'ffefcb',
      'ae9b89',
      '628592',
      '3e676e',
      '20434c',
      '112f35',
      '061c23',
    ],
    [
      '472b57',
      'dc5767',
      'ff914e',
      'ffc16b',
      'ffe495',
      'd9764b',
      '923e4d',
      '522d48',
      '30233d',
      '1d1b30',
      '100e1f',
    ],
    [
      '041122',
      '123456',
      '375684',
      'e79f9b',
      'fdf3d7',
      '77779a',
      '49597b',
      '233856',
      '142741',
      '0c1b2e',
      '060f1b',
    ],
  ]
  const colors = palettes[n]
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.58)
  for (const [i, stop] of [0, 0.48, 0.78, 1].entries()) sky.addColorStop(stop, '#' + colors[i])
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, W, H)
  const sx = [1240, 440, 945, 1540, 620, 1420][n],
    sy = [356, 230, 280, 100, 390, 210][n],
    sr = [103, 45, 88, 60, 129, 75][n]
  function glow(x, y, r, stops) {
    const fill = ctx.createRadialGradient(x, y, 0, x, y, r)
    stops.forEach(([t, s]) => fill.addColorStop(t, s))
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, W, H)
  }
  glow(sx, sy, 900, [
    [0, '#' + colors[4] + 'ef'],
    [0.28, '#' + colors[3] + '80'],
    [1, '#' + colors[3] + '00'],
  ])
  const disc = (x, y, r, color) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, PI * 2)
    ctx.fill()
  }
  if (n === 5)
    for (let i = 0; i < 2500; i++) disc(rand() * W, rand() * H * 0.65, rand() ** 3 * 1.8, '#ffeedd99')
  if (n !== 3 && n !== 1) disc(sx, sy, sr, '#fff7cf')
  if (n === 5) disc(sx - 26, sy - 12, sr * 0.92, '#7890a2')
  // Fractal wisps, with light on their lower edges
  const cl = ctx.getImageData(0, 0, W, 670)
  const cloud = rgb(colors[1]),
    lit = rgb(colors[4])
  for (let y = 0; y < 630; y++)
    for (let x = 0; x < W; x++) {
      const v = fb(x / 390 + n * 6, y / 58 + x * 0.00035, 6) + noise(x / 1600, y / 350) * 0.65
      if (v < 0.32) continue
      const k = (y * W + x) * 4,
        alpha = min(0.83, (v - 0.32) * 0.83)
      const sun = max(0, 1 - abs(x - sx) / 1300)
      const color = mix(cloud, lit, (1.15 - v * 0.76) * sun + 0.17 + y * 0.00055)
      for (let i = 0; i < 3; i++) cl.data[k + i] = lerp(cl.data[k + i], color[i], alpha)
    }
  ctx.putImageData(cl, 0, 0)
  if (n !== 5)
    glow(sx, sy, 540, [
      [0, '#fffbc58f'],
      [0.32, '#ffbf525c'],
      [1, '#ff9a4000'],
    ])
  const lake = [695, 640, 847, 724, 630, 805][n]
  const peak = [0.28, 0.55, 0.81, 0.18, 0.78, 0.43][n]
  for (let layer = 0; layer < 3; layer++) {
    const pos = layer * 14 + n * 25
    const side = peak * W
    const top =
      [424, 370, 494][layer] -
      (layer === 1 && [1, 3, 5].includes(n) ? 155 : 0) +
      ([2, 5].includes(n) ? 70 : 0)
    const base = rgb(colors[5 + layer]),
      shade = rgb(colors[6 + layer]),
      sunlight = rgb(colors[4])
    const image = ctx.getImageData(0, 0, W, lake)
    const a = layer === 1 ? 1 : 0.65
    for (let x = 0; x < W; x++) {
      const d = abs(x - sx) / W
      const summit = top + min(1, abs(x - side) / 480) * 135 * a + (layer === 1 ? -100 : 0)
      const y0 = floor(summit + mountain(x / 510 + pos, 1.5) * 215 * a - 65 + noise(x / 450, pos) * 70)
      const sn = (layer === 1 ? 1 : 0) * ([1, 3, 5].includes(n) ? 1 : 0.42)
      for (let y = y0; y < lake; y++) {
        const z = (y - y0) / 160
        const face = (x - side) / (side < sx ? 300 : -300)
        const dx = (x + y * (x < side ? 0.47 : -0.49)) / 110 + pos
        const m = mountain(dx, y / 174)
        const normal = fb(dx / 2, y / 221, 5) * 0.55 + face * 0.27
        const light = max(0, min(1, 0.12 + normal * 1.2 + m * 0.24))
        let col = mix(shade, base, light * 0.92)
        if (sn && y < 540 && m + 0.17 * normal > (y - top) / 195 + 0.47 + z * 0.16)
          col = mix(col, mix(rgb('7292ac'), sunlight, 0.18 + light), sn * min(1, (540 - y) / 165))
        col = mix(
          col,
          rgb(colors[3]),
          (1 - min(1, d * 1.68)) ** 3 * 0.53 + max(0, (y - 455) / 330) * 0.35,
        )
        const k = (y * W + x) * 4
        for (let i = 0; i < 3; i++) image.data[k + i] = col[i]
      }
    }
    ctx.putImageData(image, 0, 0)
  }
  function pine(x, y, h, col) {
    ctx.fillStyle = col
    const r = h * (0.085 + rand() * 0.085),
      l = (rand() - 0.5) * h * 0.1
    ctx.beginPath()
    ctx.moveTo(x - h * 0.009, y)
    ctx.lineTo(x + l, y - h)
    ctx.lineTo(x + h * 0.009, y)
    ctx.fill()
    const count = max(8, floor(h * 0.26))
    const bare = rand() * 0.32
    for (const sign of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(x + l, y - h)
      for (let i = 0; i < count; i++) {
        const a = (i / count) * (1 - bare)
        const b = x + l * (1 - a),
          v = y - h * (1 - a)
        const w = sign * r * (0.24 + rand() * 0.9) * pow(a, 0.67)
        ctx.lineTo(b + w * 0.24, v - rand() * 0.022 * h)
        ctx.lineTo(b + w * 0.65, v + h * 0.014)
        ctx.lineTo(b + w * 0.77, v + rand() * 0.026 * h)
        ctx.lineTo(b + w, v + h * (0.01 + rand() * 0.038))
        ctx.lineTo(b, v + h * 0.012)
      }
      ctx.closePath()
      ctx.fill()
    }
  }
  function ridge(hei, depth, sz, col, idx, density = 1) {
    const getY = (x) =>
      hei -
      depth * pow(abs((x - W * 0.5) / (W * 0.5)), 1.35) +
      depth * 0.24 * fb(x / 590, idx, 6) +
      depth * 0.22 * sin(x / 228 + idx)
    ctx.fillStyle = col
    ctx.beginPath()
    ctx.moveTo(0, H)
    for (let x = 0; x <= W; x++) ctx.lineTo(x, getY(x))
    ctx.lineTo(W, H)
    ctx.fill()
    for (let j = 0; j < (density * W) / (sz * 0.09); j++) {
      const x = W * rand(),
        h = sz * (0.17 + rand() ** 2)
      pine(x, getY(x) + 0.1 * h, h, col)
    }
  }
  ridge(lake - 25, 150, 24, '#' + colors[7], n + 14)
  ridge(lake - 4, 102, 51, '#' + colors[8], n + 37)
  if (n !== 2) {
    const strip = ctx.getImageData(0, 0, W, lake)
    const water = ctx.getImageData(0, lake, W, H - lake)
    for (let y = 0; y < H - lake; y++)
      for (let x = 0; x < W; x++) {
        const f = y / (H - lake)
        const yy = floor(
          max(
            0,
            min(lake - 1, lake - 1 - y * (0.9 + rand() * 0.012) + fb(x / 120, y / 4, 3) * (3 + f * 9)),
          ),
        )
        const xx = floor(max(0, min(W - 1, x + noise(y / 4, x / 160) * 29)))
        const gx = pow(abs(x - sx) / (110 + f * 100), 1.5)
        const t = (y * W + x) * 4,
          p = (yy * W + xx) * 4
        const col = mix(rgb(colors[2]), rgb(colors[8]), 0.26 + f * 0.56)
        const g = (0.9 - f * 0.6) * max(0, 1 - gx) ** 2
        const val = (noise(x / 68, y * 0.43) + noise(x / 20, y)) * (0.02 + f * 0.068)
        for (let i = 0; i < 3; i++)
          water.data[t + i] = lerp(lerp(strip.data[p + i], col[i], 0.32 + val), lit[i], g + val)
        water.data[t + 3] = 255
      }
    ctx.putImageData(water, 0, lake)
    for (let i = 0; i < 4100; i++) {
      let y = rand() * (H - lake),
        x = sx + (rand() - 0.5) * (120 + y * 1.2)
      ctx.fillStyle = i % 6 ? '#ffe7be25' : '#fff3beae'
      ctx.fillRect(x, y + lake, rand() * 55, rand() * 2.8)
    }
  }
  ridge(n === 2 ? 895 : lake + 245, 300, 100, '#' + colors[9], n * 25 + 11)
  ridge(n === 2 ? 1060 : H + 160, 375, 268, '#' + colors[10], n * 24 + 75, 2.4)
  // Frame each shot with different silhouettes
  const dark = '#' + colors[10]
  for (let i = 0; i < 36; i++) {
    const x = (i % 2 ? W : 0) + (i % 2 ? -1 : 1) * rand() ** 1.45 * 370
    const dist = min(x, W - x)
    pine(x, H + 55, (1 - dist / 430) * (180 + rand() * 560), dark)
  }
  pine(104, H + 90, n === 0 ? 912 : 600, dark)
  pine(1809, H + 64, n === 0 ? 732 : 795, dark)
  for (let j = 0; j < 9; j++) {
    const x = 835 + rand() * 260,
      y = 165 + sin(x * 0.017) * 47 + rand() * 55,
      size = 5 + rand() * 13
    ctx.fillStyle = '#282337'
    ctx.beginPath()
    ctx.moveTo(x - size, y - size * 0.35)
    ctx.quadraticCurveTo(x - size * 0.4, y - size * 0.45, x, y)
    ctx.quadraticCurveTo(x + size * 0.55, y - size * 0.65, x + size, y - size * 0.5)
    ctx.quadraticCurveTo(x + size * 0.45, y - size * 0.31, x, y + size * 0.23)
    ctx.quadraticCurveTo(x - size * 0.6, y - size * 0.35, x - size, y - size * 0.35)
    ctx.fill()
  }
  glow(W / 2, H * 0.48, W * 0.63, [
    [0, '#08091800'],
    [0.6, '#08091800'],
    [1, '#0809188c'],
  ])
  const pixels = ctx.getImageData(0, 0, W, H)
  for (let j = 0; j < pixels.data.length; j += 4) {
    const grain = (rand() + rand() - 1) * 14
    for (let i = 0; i < 3; i++) pixels.data[j + i] += grain
  }
  ctx.putImageData(pixels, 0, 0)
  return canvas
}
const names = ['Golden Hour', 'Stillwater', 'Misty Peaks', 'Pine Valley', 'Last Light', 'Moonrise']
const durations = [6, 4, 5, 4, 5, 6]
const assets = [],
  clips = []
let start = 0
for (let n = 0; n < 6; n++) {
  const file = n + '.mp4',
    duration = durations[n]
  const canvas = landscape(n)
  writeFileSync('.test/' + n + '.jpg', canvas.toBuffer('image/jpeg', 92))
  console.log(n)
  if (process.argv[2] === 'preview') continue
  const frames = duration * 24
  const z = n % 2 ? '1.115-on*0.105/' + frames : '1+on*0.12/' + frames
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-i',
    '.test/' + n + '.jpg',
    '-vf',
    "scale=3840:2160,format=yuv444p,zoompan=z='" +
      z +
      "':x='(iw-iw/zoom)*0.5':y='(ih-ih/zoom)*0.5':d=" +
      frames +
      ':s=1280x720:fps=24,format=yuv420p',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-g',
    '24',
    '-crf',
    '17',
    '-threads',
    '4',
    '-movflags',
    'faststart',
    join('sample', file),
  ])
  assets.push({
    id: String(n),
    name: names[n] + '.mp4',
    file,
    type: 'video',
    width: 1280,
    height: 720,
    duration,
    hasAudio: false,
  })
  clips.push({
    id: 'scene-' + n,
    mediaId: String(n),
    start,
    in: 0,
    out: duration,
    volume: 1,
    fadeIn: 0,
    fadeOut: n === 5 ? 1 : 0,
  })
  start += duration
}
if (process.argv[2] === 'preview') process.exit()
const rate = 48000
const pcm = new Float32Array(rate * 30)
const chords = [
  [38, 45, 52, 53, 57, 64, 69],
  [34, 41, 50, 53, 57, 62, 65],
  [41, 48, 53, 57, 60, 64, 69],
  [36, 43, 52, 55, 60, 62, 67],
]
function note(time, key, length, gain, attack = 0.012) {
  const f = 440 * 2 ** ((key - 69) / 12)
  for (let i = 0; i < length * rate; i++) {
    const index = Math.round(time * rate) + i
    if (index >= pcm.length) break
    const s = i / rate,
      t = 2 * PI * s * f
    pcm[index] +=
      (sin(t) + 0.39 * sin(t * 1.002) + 0.24 * sin(2.005 * t) + 0.13 * sin(t * 2.997)) *
      min(1, s / attack) *
      Math.exp((-s * 4) / length) *
      gain
  }
}
for (let j = 0; j < 12; j++) {
  const chord = chords[j % 4]
  for (let i = 0; i < 5; i++) note(j * 2.5, chord[i], 5, 0.055, 0.49)
  for (let i = 0; i < 8; i++) {
    const key = chord[[1, 3, 4, 5, 2, 3, 6, 5][i]] + (j > 3 && i % 3 === 0 ? 12 : 0)
    const t = j * 2.5 + i * 0.3125
    note(t, key, 1.55, [0.09, 0.06, 0.1, 0.05, 0.075, 0.055, 0.086, 0.039][i], 0.005)
    note(t + 0.46875, key, 1.5, 0.027)
  }
  if (j > 1)
    for (let i = 0; i < 4; i++) {
      const k = (j * 2.5 + i * 0.625) * rate
      for (let v = 0; v < rate * 0.25; v++) {
        const s = v / rate
        pcm[k + v] +=
          (sin(2 * PI * (51 * s - 2 * Math.exp(-46 * s))) * 0.22 + rand() * 0.025) * Math.exp(-20 * s)
      }
    }
}
execFileSync(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'f32le',
    '-ar',
    String(rate),
    '-ac',
    '1',
    '-i',
    '-',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    'sample/music.m4a',
  ],
  { input: Buffer.from(pcm.buffer) },
)
assets.push({
  id: 'music',
  file: 'music.m4a',
  name: 'Wanderlust.m4a',
  duration: 30,
  hasAudio: true,
  width: null,
  height: null,
  type: 'audio',
})
const text = {
  font: 'Cinema',
  size: 0.18,
  x: 0.5,
  y: 0.5,
  color: '#ffffff',
  spacing: 0.04,
  shadow: true,
  fadeIn: 0.5,
  fadeOut: 0.55,
}
const project = {
  width: 1920,
  height: 1080,
  fps: 24,
  name: 'Into the Wild',
  clips,
  audio: [
    { id: 'score', mediaId: 'music', start: 0, in: 0, out: 30, fadeIn: 0.4, fadeOut: 2, volume: 0.78 },
  ],
  titles: [
    { ...text, id: 'opening', text: 'INTO THE WILD', start: 0.5, end: 5.5 },
    {
      ...text,
      id: 'credits',
      font: 'Modern',
      text: 'A FILM BY YOU',
      start: 25.5,
      end: 29.5,
      size: 0.053,
      spacing: 0.22,
    },
  ],
}
writeFileSync('sample/manifest.json', JSON.stringify({ assets, project }, null, 2))
await import('./sample-previews.mjs')
