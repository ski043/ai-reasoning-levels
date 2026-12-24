// Original scenery and score. The build renders them once, entirely offline.
import fs from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import { run, prepare, inspect } from './media.js'
import { blank } from '../shared/model.js'
const root = 'dist/studio/'
fs.mkdirSync(root, { recursive: true })
function scenery(i) {
  const canvas = createCanvas(1920, 1080),
    g = canvas.getContext('2d')
  let seed = 1337 + i
  const r = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const choice = (arr) => arr[Math.floor(r() * arr.length)]
  function fill(col) {
    g.fillStyle = col
    g.fill()
  }
  function rect(x, y, w, h, c) {
    g.fillStyle = c
    g.fillRect(x, y, w, h)
  }
  function oval(x, y, w, h, c) {
    g.beginPath()
    g.ellipse(x, y, w, h, 0, 0, Math.PI * 2)
    fill(c)
  }
  function poly(pts, c) {
    g.beginPath()
    for (const p of pts) g.lineTo(...p)
    g.closePath()
    fill(c)
  }
  function line(x1, y1, x2, y2, width, c) {
    g.beginPath()
    g.moveTo(x1, y1)
    g.lineTo(x2, y2)
    g.lineWidth = width
    g.strokeStyle = c
    g.stroke()
  }
  function grad(top, bottom, ...colors) {
    const v = g.createLinearGradient(0, top, 0, bottom)
    colors.forEach((c, j) => v.addColorStop(j / (colors.length - 1), c))
    return v
  }
  function use(x, y, s, fn) {
    g.save()
    g.translate(x, y)
    g.scale(s, s)
    fn()
    g.restore()
  }
  const night = i === 4
  const [sky, glow, horizon, light, far, mid, near, ink, red] = [
    ['#687998', '#ffa38b', '#ffd99a', '#fff3cc', '#b67982', '#785b79', '#364061', '#111e38', '#da5140'],
    ['#508a9a', '#a6d1ca', '#ffe7b2', '#fffade', '#8eaeaa', '#54828d', '#245061', '#102d3e', '#e54525'],
    ['#bc7891', '#ffc2b3', '#ffe8b1', '#fffadc', '#ca7e82', '#a16376', '#603957', '#2d203d', '#ef5842'],
    ['#e05c43', '#ff9747', '#ffda77', '#fff5bd', '#d66b38', '#994234', '#652537', '#291930', '#f9441d'],
    ['#0a1742', '#384d92', '#dc8196', '#ffebcf', '#685787', '#414582', '#202e60', '#0a122e', '#c82b4a'],
  ][i]
  rect(0, 0, 1920, 1080, grad(0, 720, sky, glow, horizon))
  const sx = [1335, 935, 545, 900, 1130][i],
    sy = [305, 322, 375, 380, 204][i],
    sr = [125, 205, 208, 154, 111][i]
  if (night) for (let j = 0; j < 600; j++) oval(r() * 1920, r() * 550, r() * 2, 1.2, light)
  const halo = g.createRadialGradient(sx, sy, sr, sx, sy, sr * 3)
  halo.addColorStop(0, light + '50')
  halo.addColorStop(1, light + '00')
  rect(0, 0, 1920, 750, halo)
  oval(sx, sy, sr, sr, light)
  function cloud(x, y, w, h) {
    const pts = [[x, y]]
    for (let j = 0; j < 28; j++) {
      const d = j / 28
      pts.push([x + w * d, y - h * Math.sin(Math.PI * d) * (0.7 + r() * 0.3)])
    }
    pts.push([x + w, y])
    poly(pts, grad(y - h, y, light + 'a0', horizon + '33'))
    for (let j = 0; j < 5; j++)
      rect(x + r() * w * 0.8 - w * 0.2, y + r() * h * 0.4, r() * w * 0.6, r() * 3, light + '60')
  }
  for (let j = 0; j < 38; j++) cloud(-250 + r() * 2120, 85 + r() * 565, 80 + r() * 510, 2 + r() * 26)
  function mountain(x, y, w, h, c, snow) {
    use(x, y, 1, () => {
      const profile = []
      for (let j = -160; j <= 160; j++) {
        const t = j / 160,
          d = Math.abs(t)
        profile.push([w * t, (1 - Math.pow(1 - d, 1.48)) * h + Math.sin(t * 29) * 5 + r() * 6])
      }
      poly(profile, grad(0, h, c, mid))
      for (let j = 0; j < 90; j++) {
        const d = r() * 2 - 1
        const [u, v] = profile[Math.round(160 + 140 * d)]
        poly(
          [
            [u, v],
            [u + w * d * 0.43, h],
            [u + w * d * 0.42 + w * r() * 0.14, h],
            [u + w * d * 0.14, v + (h - v) * 0.34],
          ],
          choice([near + '30', far + '44', near + '60']),
        )
      }
      if (snow) {
        const cap = profile.slice(121, 200)
        for (let j = 39; j >= -39; j--) {
          const x = j / 160,
            deep = Math.pow(r(), 3)
          cap.push([x * w * (1 + deep * 0.35), h * (0.19 + 0.14 * Math.abs(j / 39) + 0.23 * deep)])
        }
        poly(cap, grad(0, h * 0.6, light, '#efb9b4'))
        for (let j = 0; j < 46; j++) {
          const d = r() * 0.44 - 0.22
          const [u, v] = profile[Math.round(160 + 155 * d)]
          poly(
            [
              [u, v],
              [u * 1.5 - 35, v + h * (0.04 + r() * 0.35)],
              [u * 1.13 - 18, v + h * 0.08],
            ],
            d < 0 ? mid + 'b0' : mid + '60',
          )
        }
        poly(
          [
            [-52, 12],
            [-30, 0],
            [31, 1],
            [70, 21],
            [4, 11],
          ],
          light,
        )
      }
    })
  }
  function ridge(y, a, c, n = 1) {
    let pts = [[0, 1080]],
      z = r() * 10
    for (let x = 0; x <= 1922; x += 2) {
      z += (r() - 0.5) * 6
      pts.push([
        x,
        y +
          a * (0.62 * Math.sin(x / 194 + n) + 0.25 * Math.sin(x / 73 + n) + 0.09 * Math.sin(x / 34)) +
          z +
          r() * 7,
      ])
    }
    poly([...pts, [1922, 1080]], c)
  }
  const water = 719
  ridge(581, 102, far, 2)
  if (i === 0 || night) mountain(i === 0 ? 732 : 1345, i === 0 ? 260 : 325, 830, 426, near, true)
  if (i === 1) mountain(331, 240, 435, 510, mid, false)
  for (let j = 0; j < 18; j++) cloud(-200 + r() * 2020, 530 + r() * 178, 150 + r() * 580, 3 + r() * 14)
  ridge(647, 48, mid, 4)
  ridge(689, 32, near, 3)
  rect(0, water, 1920, 1080 - water, grad(water, 1080, horizon, mid, near))
  for (let j = 0; j < 4300; j++) {
    let y = r(),
      x = r() * 1920
    rect(
      x,
      water + 360 * y,
      r() * (18 + 65 * y),
      0.5 + r() * 3,
      choice([light + '51', near + '61', horizon + '50', ink + '44']),
    )
  }
  for (let j = 0; j < 480; j++) {
    let y = r()
    rect(
      sx + (r() - 0.5) * (100 + 610 * y) * r(),
      water + 360 * y,
      r() * (20 + y * 80),
      r() * 5,
      light + 'd0',
    )
  }
  function pine(x, y, h, c) {
    rect(x - h * 0.013, y - h, h * 0.026, h, c)
    for (let j = 0; j < 16; j++) {
      let d = (j + 1) / 18,
        v = y - h + d * h,
        w = h * d * 0.24 * (0.7 + r() * 0.4)
      for (let s of [-1, 1]) {
        poly(
          [
            [x, v - h * 0.14],
            [x + s * w * 0.64, v - h * 0.02],
            [x + s * w, v + h * 0.025],
            [x + s * w * 0.34, v + h * 0.009],
            [x, v + h * 0.04],
          ],
          c,
        )
        for (let n = 0; n < 5; n++) oval(x + s * r() * w, v + r() * h * 0.036, w * 0.19, h * 0.013, c)
      }
    }
  }
  function bank(x, y, dir, span, c) {
    const pts = []
    for (let j = 0; j < 100; j++) {
      let t = j / 100,
        u = x + dir * t * span,
        v = y - (1 - t) * 125 + Math.sin(t * 10) * 12 + r() * 18
      pts.push([u, v])
      pine(u, v, 10 + (1 - t) * r() * 165, c)
    }
    poly([...pts, [x, y + 19]], c)
  }
  bank(0, 769, 1, i === 1 ? 520 : 746, near)
  bank(1920, 807, -1, i === 1 ? 554 : 770, near)
  function boat(x, y, s) {
    use(x, y, s, () => {
      poly(
        [
          [-80, -8],
          [80, -8],
          [54, 4],
          [-61, 4],
        ],
        ink,
      )
      rect(-8, -48, 5, 44, ink)
      oval(-5, -55, 8, 8, ink)
      poly(
        [
          [-22, -56],
          [-5, -66],
          [14, -56],
        ],
        ink,
      )
      line(-37, -42, 41, 7, 3, ink)
      for (let j = 0; j < 8; j++) rect(-57 + r() * 80, 8 + r() * 27, 21, 3, ink + '80')
    })
  }
  boat(i === 1 ? 472 : 892, 855, 0.76)
  function pagoda(x, y, s) {
    use(x, y, s, () => {
      rect(-4, -620, 8, 177, ink)
      for (let j = 0; j < 11; j++) oval(0, -588 + j * 9, 4 + j * 0.74, 3, ink)
      oval(0, -607, 6, 9, ink)
      for (let j = 0; j < 5; j++) {
        const w = 110 + j * 14,
          b = -399 + j * 90
        rect(-w * 0.52, b - 22, w * 1.04, 101, ink)
        for (let k = -3; k <= 3; k++) rect(k * w * 0.144 - 6, b + 22, 11, 33, night ? light : red)
        for (let k = -6; k <= 6; k++) rect(k * w * 0.12, b + 12, 4, 51, ink)
        rect(-w * 0.75, b + 51, w * 1.5, 7, red)
        const pts = [
          [-w, b - 11],
          [-w * 0.77, b + 19],
          [w * 0.77, b + 19],
          [w, b - 11],
        ]
        for (let k = 50; k >= -50; k--) {
          let t = k / 50
          pts.push([
            t * w,
            b -
              12 -
              (j === 0 ? 74 : 52) * Math.pow(1 - Math.abs(t), 2) +
              14 * Math.sin(Math.PI * Math.abs(t)),
          ])
        }
        poly(pts, ink)
        for (let dir of [-1, 1]) {
          line(dir * w, b - 12, dir * w * 1.03, b - 25, 4, ink)
          line(dir * w * 0.88, b + 7, dir * w * 0.64, b + 23, 3, red)
          rect(dir * w * 0.82, b + 12, 3, 16, ink)
          oval(dir * w * 0.82, b + 30, 4, 6, ink)
        }
      }
      rect(-117, 26, 234, 68, ink)
    })
  }
  function gate(x, y, s) {
    use(x, y, s, () => {
      for (let side of [-1, 1]) {
        const t = side * 162
        poly(
          [
            [t - 21, -423],
            [t + 20, -423],
            [t + 30 + 18 * side, 0],
            [t - 29 + 18 * side, 0],
          ],
          red,
        )
        rect(t - 24 + side * 18, -62, 54, 62, ink)
        rect(t - 18, -395, 7, 319, ink + '80')
      }
      rect(-249, -334, 498, 27, red)
      rect(-23, -430, 46, 111, red)
      rect(-25, -403, 50, 65, ink)
      poly(
        [
          [-294, -458],
          [-216, -433],
          [211, -433],
          [294, -458],
          [267, -403],
          [-267, -403],
        ],
        red,
      )
      poly(
        [
          [-319, -484],
          [-201, -454],
          [206, -454],
          [319, -484],
          [298, -448],
          [214, -427],
          [-214, -427],
          [-298, -448],
        ],
        ink,
      )
      line(-143, -306, 0, -269, 5, ink)
      line(0, -269, 143, -306, 5, ink)
      for (let j = -3; j <= 3; j++)
        poly(
          [
            [j * 37, -270 - Math.abs(j) * 9],
            [j * 37 + 9, -270 - Math.abs(j) * 9],
            [j * 37 + 5, -246 - Math.abs(j) * 9],
          ],
          light,
        )
    })
  }
  if (i === 1) gate(949, 827, 1.06)
  if (i === 3) {
    for (let j = 0; j < 7; j++) gate(960, 712 + j * 74, 0.34 + j * j * 0.079)
  }
  if (i === 0 || i === 2 || night) {
    const x = i === 2 ? 1240 : 1580
    bank(1920, 1009, -1, i === 2 ? 1054 : 648, ink)
    pagoda(x, 914, i === 2 ? 1.39 : 1.11)
  }
  if (i !== 3) {
    bank(0, 1050, 1, 485, ink)
    pine(37, 1051, 605, ink)
    pine(263, 1028, 315, ink)
    pine(1896, 1035, 523, ink)
    pine(1764, 1008, 282, ink)
  }
  function branch(x, y, angle, len, w, n) {
    const u = x + len * Math.cos(angle),
      v = y + len * Math.sin(angle)
    line(x, y, u, v, w, ink)
    if (n > 0) {
      branch(u, v, angle - 0.34 + r() * 0.7, len * 0.78, w * 0.69, n - 1)
      branch(u, v, angle + 0.41 + r() * 0.67, len * 0.63, w * 0.61, n - 1)
      branch(u, v, angle - 0.86 + r() * 0.4, len * 0.74, w * 0.6, n - 1)
    } else {
      for (let j = 0; j < 15; j++) {
        const s = r() * 11
        oval(
          u + (r() - 0.5) * 97,
          v + (r() - 0.5) * 54,
          s,
          s * 0.7,
          choice(
            i === 2
              ? ['#ed7392', '#fbaaa5', '#ffd9c4', '#f67b91']
              : ['#862d40', '#bd3740', '#f95936', '#d33b2b', '#ff8c4b'],
          ),
        )
      }
    }
  }
  if (i === 0 || i === 2 || i === 3) branch(-80, 15, 0.22, i === 2 ? 268 : 198, 42, 5)
  if (i === 2 || i === 3) branch(1950, 5, 2.9, 235, 40, 5)
  for (let j = 0; j < 12; j++) {
    const x = 560 + r() * 670,
      y = 128 + r() * 155,
      s = 5 + r() * 13
    poly(
      [
        [x - s, y - 6],
        [x - s * 0.47, y - 6],
        [x, y],
        [x + s * 0.4, y - 8],
        [x + s, y - 11],
        [x, y + 4],
      ],
      ink,
    )
  }
  const pixels = g.getImageData(0, 0, 1920, 1080)
  for (let j = 0; j < pixels.data.length; j += 4) {
    let d = (r() - 0.5) * 19
    for (let k = 0; k < 3; k++) pixels.data[j + k] += d
  }
  g.putImageData(pixels, 0, 0)
  return canvas.toBuffer('image/png')
}
function music() {
  const hz = 44100,
    samples = new Float32Array(24 * hz)
  let seed = 5
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296 - 0.5
  function tone(start, note, amp, len, pad = false) {
    const w = 2 * Math.PI * 440 * 2 ** ((note - 69) / 12)
    for (let j = 0; j < hz * len; j++) {
      const t = j / hz,
        idx = j + Math.round(start * hz)
      if (idx >= samples.length) break
      const envelope =
        (1 - Math.exp(-t * (pad ? 3 : 130))) * Math.exp(-t * (pad ? 0.51 : 2.6)) * (1 - t / len)
      samples[idx] +=
        amp *
        envelope *
        (Math.sin(w * t) +
          0.4 * Math.sin(w * 1.002 * t) +
          0.24 * Math.sin(w * 2.001 * t) +
          0.14 * Math.sin(w * 3.01 * t))
    }
  }
  for (let j = 0; j < 8; j++) {
    const chord = [
      [50, 57, 61, 66],
      [45, 52, 59, 64],
      [47, 54, 57, 62],
      [43, 50, 57, 59],
    ][j % 4]
    chord.forEach((n) => tone(j * 3, n, 0.111, 5, true))
    for (let k = 0; k < 8; k++) {
      let n = chord[[0, 1, 2, 3, 1, 2, 3, 2][k]] + 12
      tone(j * 3 + 0.375 * k, n, 0.158, 2)
      tone(j * 3 + 0.375 * k + 0.5625, n, 0.05, 2)
    }
    for (let k = 0; k < 4; k++)
      for (let l = 0; l < 0.31 * hz; l++) {
        const t = l / hz
        samples[Math.round((j * 3 + k * 0.75) * hz) + l] +=
          (k % 2 ? 0.22 * rand() : 0.29 * Math.sin(350 * t - 2 * Math.exp(-56 * t))) *
          Math.exp(-t * (k % 2 ? 33 : 17))
      }
  }
  const buffer = Buffer.alloc(samples.length * 2)
  samples.forEach((v, j) =>
    buffer.writeInt16LE(Math.tanh(v * 1.4) * 31000 * Math.min(1, (samples.length - j) / hz / 2), j * 2),
  )
  return buffer
}
const names = [
  'Fuji at dusk.mp4',
  'Floating gate.mp4',
  'Spring bloom.mp4',
  'Vermilion path.mp4',
  'Blue hour.mp4',
  'Drifting home.m4a',
]
const records = []
for (const [i, name] of names.entries()) {
  const src = root + name
  if (i < 5) {
    fs.writeFileSync(root + 'art.png', scenery(i))
    const z = i % 2 ? '1.08-on*0.0004' : '1+on*0.0004'
    await run([
      '-i',
      root + 'art.png',
      '-vf',
      `scale=3840:2160,zoompan=z='${z}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=180:s=1280x720:fps=30,format=yuv420p`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '16',
      '-g',
      '15',
      '-movflags',
      '+faststart',
      src,
    ])
    fs.unlinkSync(root + 'art.png')
    fs.copyFileSync(src, src + '.mp4')
  } else {
    fs.writeFileSync(root + 'music.raw', music())
    await run([
      '-f',
      's16le',
      '-ar',
      '44100',
      '-i',
      root + 'music.raw',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      src,
    ])
    fs.unlinkSync(root + 'music.raw')
    fs.copyFileSync(src, src + '.m4a')
  }
  const record = await inspect(src, '' + i, name)
  records.push(record)
  await prepare(record, src)
}
const project = blank('Postcards from Japan')
let start = 0
project.clips = [5, 4, 5, 4, 6].map((out, i) => {
  const c = {
    id: 'scene' + i,
    mediaId: i,
    start,
    in: 0,
    out,
    volume: 1,
    fadeIn: 0,
    fadeOut: i === 4 ? 1 : 0,
  }
  start += out
  return c
})
project.audio = [
  { id: 'score', mediaId: 5, start: 0, in: 0, out: 24, volume: 0.8, fadeIn: 0.4, fadeOut: 1 },
]
project.titles = [
  {
    id: 'intro',
    text: 'JAPAN',
    x: 0.5,
    y: 0.463,
    size: 0.165,
    font: 'Heavy',
    color: '#ffffff',
    spacing: 0.135,
    shadow: true,
    start: 0,
    end: 4.5,
    fadeOut: 0.45,
  },
  {
    id: 'outro',
    text: 'FIN',
    x: 0.5,
    y: 0.5,
    size: 0.125,
    font: 'Heavy',
    color: '#ffffff',
    spacing: 0.14,
    shadow: true,
    start: 20,
    end: 23.8,
    fadeIn: 0.55,
    fadeOut: 0.55,
  },
]
fs.writeFileSync(root + 'manifest.json', JSON.stringify({ media: records, project }))
