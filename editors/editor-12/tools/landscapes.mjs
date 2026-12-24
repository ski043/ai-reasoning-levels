// The short film bundled with Forma. Each plane is drawn from a seeded terrain
// profile, then photographed by a moving virtual camera at a different depth.
import { createCanvas } from '@napi-rs/canvas'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
fs.mkdirSync('.checks', { recursive: true })
const W = 1600,
  H = 900,
  pi = Math.PI,
  sin = Math.sin,
  cos = Math.cos
let seed = 4567,
  r = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
function grad(ctx, a, b, colors) {
  const gradient = ctx.createLinearGradient(0, a, 0, b)
  colors.forEach((c, i) => gradient.addColorStop(i / (colors.length - 1), c))
  return gradient
}
function circle(c, x, y, w, col, h = w) {
  c.fillStyle = col
  c.beginPath()
  c.ellipse(x, y, w, h, 0, 0, pi * 2)
  c.fill()
}
function shape(c, col, ps) {
  c.beginPath()
  for (const p of ps) c.lineTo(...p)
  c.closePath()
  c.fillStyle = col
  c.fill()
}
function terrain(pts, amp) {
  const ys = []
  function line(x, a, x2, b, v) {
    if (x2 <= x + 1) {
      ys[x] = a
      ys[x2] = b
      return
    }
    const m = (x + x2) >> 1,
      f = (m - x) / (x2 - x),
      mid = a + (b - a) * f + (r() - 0.5) * v
    line(x, a, m, mid, v * 0.626)
    line(m, mid, x2, b, v * 0.626)
  }
  for (let i = 1; i < pts.length; i++)
    line(...pts[i - 1], ...pts[i], amp * Math.pow((pts[i][0] - pts[i - 1][0]) / 200, 0.7))
  return ys
}
function pine(c, x, y, h, color) {
  const w = h * (0.1 + 0.07 * r()),
    s = (r() - 0.5) * 0.13
  c.save()
  c.translate(x, y)
  c.rotate(s)
  c.fillStyle = color
  c.fillRect(-w * 0.049, -h * 0.87, w * 0.098, h * 0.87)
  for (let i of [-1, 1]) {
    let v = [[0, -h]]
    for (let j = 0; j < 36; j++) {
      let m = j / 36,
        d = w * (m + 0.09) ** 0.8 * (0.5 + 0.68 * r()) * i
      v.push(
        [d * 0.3, -h + h * 0.9 * m],
        [d, -h + h * 0.92 * m + 0.045 * h * r()],
        [d * 0.6, -h + h * 0.92 * m + 0.013 * h],
        [d * 0.85, -h + h * 0.94 * m + 0.024 * h]
      )
    }
    shape(c, color, [...v, [0, -h * 0.13]])
  }
  c.restore()
}
const settings = [
  [
    'Summit glow',
    ['#5a5d9e', '#ba81b4', '#ffaf8c', '#ffd38a'],
    ['#d68188', '#a95878', '#783f6b', '#46295a', '#2c234a', '#191932', '#0d1125'],
    [1046, 291, 68],
    'river'
  ],
  [
    'Still waters',
    ['#285888', '#65a7c0', '#e1d5bb', '#fae1bb'],
    ['#85a1b7', '#6387a1', '#376b88', '#235375', '#123859', '#142b43', '#0c1829'],
    [600, 255, 52],
    'lake'
  ],
  [
    'Timberline',
    ['#dc654a', '#f7995c', '#ffca77', '#fff19a'],
    ['#eaa054', '#d47146', '#b75041', '#863846', '#5b293f', '#331b31', '#211423'],
    [964, 310, 114],
    'forest'
  ],
  [
    'Blue hour',
    ['#171d50', '#544c98', '#9e89db', '#ec9db9'],
    ['#9985bf', '#7263a8', '#564b91', '#3e357f', '#252456', '#171b44', '#080e2a'],
    [441, 239, 55],
    'alpine'
  ],
  [
    'Northern lights',
    ['#0c133e', '#126085', '#31bcaa', '#8ee0b6'],
    ['#487f99', '#3e748e', '#275177', '#22396b', '#142852', '#111b3a', '#091023'],
    [1177, 251, 34],
    'night'
  ]
]
for (let index = 0; index < settings.length; index++) {
  const [name, sky, p, [sunX, sunY, sunR], mode] = settings[index]
  const night = index > 2,
    lake = mode === 'lake' || mode === 'night',
    ylake = 572
  seed = 238 + index * 563
  const layers = []
  function layer(speed) {
    const cv = createCanvas(W, H)
    layers.push([cv, speed])
    return cv.getContext('2d')
  }
  const c = layer(0)
  c.fillStyle = grad(c, 0, 575, sky)
  c.fillRect(0, 0, W, H)
  let glow = c.createRadialGradient(sunX, sunY, 0, sunX, sunY, 540)
  glow.addColorStop(0, night ? '#b7edff30' : '#ffe1979c')
  glow.addColorStop(1, '#ffe49700')
  c.fillStyle = glow
  c.fillRect(0, 0, W, H)
  if (mode === 'night') {
    for (let i = 0; i < 3; i++)
      for (let x = 0; x < W; x += 1) {
        const y = 200 + 98 * sin(x * 0.005 + i) + 40 * sin(x * 0.0083 + i * 2) + 16 * sin(x * 0.014 + i * 2)
        c.globalAlpha = 0.25 + 0.2 * sin(x * 0.02) + r() * 0.095
        c.fillStyle = grad(c, y - 200, y + 70, [
          '#36f6cb00',
          '#36f6cb33',
          '#37ffc591',
          '#3efef9b3',
          '#36f6cb00'
        ])
        c.fillRect(x, y - 200, 1, 270)
      }
  }
  for (let i = 0; i < (night ? 1700 : 200); i++) {
    c.globalAlpha = r() * (night ? 0.94 : 0.35)
    circle(c, r() * W, r() * (night ? 500 : 240), r() ** 5 * 1.3 + 0.34, '#fffafa')
  }
  c.globalAlpha = 1
  circle(c, sunX, sunY, sunR, night ? '#eff8ff' : '#fff5cf')
  const clouds = layer(-0.28)
  for (let i = 0; i < 32; i++) {
    const x = r() * W,
      y = 60 + r() * 350,
      span = r() * 230 + 35
    for (let j = 0; j < 38; j++) {
      let dx = r() - 0.5
      clouds.globalAlpha = r() * (night ? 0.045 : 0.095)
      circle(clouds, x + span * dx, y + 9 * dx + r() * 6, span * r() * 0.35, '#ffe3ce', r() * 5 + 1)
    }
  }
  const mountains = (pts, l, amp, snow = false, pines = 0, bottom = H) => {
    const ctx = layer((l + 1) * 0.14),
      ys = terrain(pts, amp)
    const poly = ys.map((v, x) => [x, v])
    let top = Math.min(...ys)
    const base = grad(ctx, top, bottom, [p[l], p[l], p[Math.max(0, l - 1)]])
    shape(ctx, base, [[0, bottom], ...poly, [W, bottom]])
    ctx.save()
    ctx.clip()
    if (snow) {
      for (let side of [1, -1])
        for (let x = 10; x < W - 10; x += 2) {
          let slope = ys[x + 8] - ys[x - 8]
          if (slope * side < 1) continue
          const y = ys[x],
            h = (bottom - y) * (0.14 + 0.71 * r()),
            len = 10 + r() * h * 0.95
          ctx.globalAlpha = r() * 0.28 + 0.075
          const profile = terrain(
            [
              [0, x],
              [33, x - side * len * 0.55],
              [70, x - side * len]
            ],
            21
          ).map((a, i) => [a, y + (i * h) / 70])
          shape(ctx, side === 1 ? '#ffd6b0' : '#361350', [
            ...profile,
            [x - side * len * 0.43, y + h * 0.68],
            [x - side * 4, y]
          ])
        }
      for (let x = 6; x < W - 6; x++) {
        let slope = (ys[x + 6] - ys[x - 6]) * 0.1,
          y = ys[x],
          k = Math.max(0.06, 1 - (y - top) / 148)
        const h = (r() * 18 + 6 + 42 * Math.max(0, slope)) * k,
          d = h * (r() * 0.75 + 0.34)
        ctx.globalAlpha = (0.4 + r() * 0.52) * k
        shape(ctx, night ? '#dacdfc' : index === 1 ? '#fffcf5' : '#ffc399', [
          [x - 4, y - 3],
          [x + 5, y - 5],
          [x - d * 0.38, y + h * 0.55],
          [x - d * 0.36 + 2, y + h * 0.48],
          [x - d, y + h],
          [x - d * 0.45 - 2, y + h * 0.44]
        ])
      }
    }
    ctx.restore()
    if (pines)
      for (let i = 0; i < 4000; i++) {
        const x = Math.floor(r() * W),
          y = ys[x]
        if (y < bottom) pine(ctx, x, y + 6, pines * (r() ** 4 + 0.18), p[l])
      }
    return ctx
  }
  for (let l = 0; l < 2; l++) {
    const pts = [[0, 380 + 80 * r()]]
    for (let x = 63; x < W - 50; x += 53 + Math.floor(100 * r())) pts.push([x, 310 + l * 75 + 120 * r()])
    mountains([...pts, [W, 440]], l, 63)
  }
  if (mode === 'river') {
    mountains(
      [
        [0, 308],
        [153, 209],
        [204, 237],
        [326, 161],
        [367, 214],
        [418, 196],
        [542, 346],
        [584, 315],
        [735, 448],
        [917, 524],
        [1086, 400],
        [1200, 300],
        [1272, 319],
        [1406, 170],
        [1600, 225]
      ],
      2,
      43,
      true
    )
    mountains(
      [
        [0, 337],
        [243, 456],
        [359, 430],
        [616, 551],
        [850, 600],
        [1167, 521],
        [1401, 373],
        [1600, 335]
      ],
      3,
      50,
      false,
      10
    )
    const river = layer(0.6)
    let sz = (j) => j ** 1.75 * 190 + 5,
      cen = (j) => 808 + sin(j * 11 - 1) * j * 255
    let edges = [[], []]
    for (let j = 0; j <= 330; j++) {
      let u = j / 330
      edges[0].push([cen(u) - sz(u), 586 + j])
      edges[1].unshift([cen(u) + sz(u), 586 + j])
    }
    shape(river, grad(river, 585, 860, ['#ffd99d', '#e0908b', '#a95f8d']), edges.flat())
    for (let i = 0; i < 2000; i++) {
      const u = r()
      river.globalAlpha = r() * 0.45
      river.fillStyle = '#ffcd97'
      river.fillRect(cen(u) + sz(u) * (r() - 0.5) * 1.4, 586 + 330 * u, r() * 35, 1)
    }
  } else if (lake) {
    mountains(
      [
        [0, 314],
        [115, 248],
        [270, 373],
        [379, 299],
        [524, 457],
        [770, 506],
        [981, 384],
        [1122, 209],
        [1225, 273],
        [1305, 219],
        [1492, 385],
        [1600, 364]
      ],
      2,
      67,
      true
    )
    mountains(
      [
        [0, 427],
        [255, 476],
        [540, 576],
        [756, 578],
        [960, 548],
        [1392, 456],
        [1600, 413]
      ],
      3,
      26,
      false,
      18,
      ylake
    )
    const mirror = createCanvas(W, H),
      mc = mirror.getContext('2d')
    for (let [ly] of layers) mc.drawImage(ly, 0, 0)
    const water = layer(0.56)
    for (let y = 0; y < H - ylake; y++) {
      let offset = r() * y * 0.1
      water.drawImage(mirror, 0, ylake - y, 1600, 1, offset - 18, ylake + y, 1636, 1)
    }
    water.fillStyle = '#23547860'
    water.fillRect(0, ylake, W, H - ylake)
    for (let i = 0; i < 4300; i++) {
      water.globalAlpha = r() * 0.31
      water.fillStyle = '#d6ddff'
      water.fillRect(r() * W, ylake + r() * 330, r() * 42, 0.75)
    }
  } else {
    mountains(
      [
        [0, 282],
        [96, 260],
        [202, 306],
        [445, 437],
        [640, 386],
        [802, 275],
        [893, 149],
        [956, 234],
        [1012, 197],
        [1074, 287],
        [1309, 430],
        [1600, 252]
      ],
      2,
      67,
      true
    )
    mountains(
      [
        [0, 455],
        [334, 395],
        [769, 571],
        [1110, 467],
        [1438, 510],
        [1600, 520]
      ],
      3,
      35,
      false,
      19
    )
  }
  mountains(
    [
      [0, 402],
      [270, 547],
      [497, 630],
      [644, 705],
      [802, lake ? 930 : 759],
      [1086, 680],
      [1300, 602],
      [1600, 381]
    ],
    4,
    40,
    false,
    38
  )
  mountains(
    [
      [0, 443],
      [322, 661],
      [550, 735],
      [842, 937],
      [1126, 774],
      [1310, 681],
      [1600, 556]
    ],
    5,
    34,
    false,
    63
  )
  const near = layer(1.52)
  for (let side of [-1, 1])
    for (let i = 0; i < 290; i++) {
      const t = r() ** 1.3,
        x = 800 + side * (223 + t * 602),
        h = (0.3 + r() ** 3) * (110 + t ** 2 * 301)
      pine(near, x, 976 - 265 * t * t + 60 * r(), h, p[6])
    }
  const noise = layer(0)
  for (let j = 0; j < 145000; j++) {
    noise.fillStyle = j % 2 ? '#ffffff11' : '#0000000d'
    noise.fillRect(W * r(), H * r(), 1.5, 1.5)
  }
  const frame = createCanvas(1280, 720),
    out = frame.getContext('2d')
  const frames = 180
  let encoder
  if (!process.env.STILLS)
    encoder = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        '1280x720',
        '-r',
        '30',
        '-i',
        'pipe:0',
        '-c:v',
        'libx264',
        '-threads',
        '4',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'fast',
        '-crf',
        '18',
        '-movflags',
        '+faststart',
        'public/starter/' + name + '.mp4'
      ],
      { stdio: ['pipe', 'ignore', 'inherit'] }
    )
  for (let f = 0; f < (encoder ? frames : 1); f++) {
    let time = f / frames
    for (const [ly, s] of layers) {
      const z = 1.105 + s * 0.025 + time * (index % 2 ? -0.04 : 0.045) * (1 + s * 0.5)
      const x = 640 * (1 - z) + s * 35 * (time - 0.5) * (index % 2 ? -1 : 1)
      out.drawImage(ly, x, 360 * (1 - z), 1280 * z, 720 * z)
    }
    for (let i = 0; i < 8; i++) {
      let x = 548 + time * 265 + i * 18,
        y = 182 + Math.abs(i - 4) * 10 + 17 * sin(i * 3) + 13 * cos(time * 6),
        size = ((i % 3) + 2) * 1.6
      out.beginPath()
      out.moveTo(x - size, y - size * 0.5 * sin(time * 23 + i))
      out.quadraticCurveTo(x - size * 0.33, y - 1, x, y + 2)
      out.quadraticCurveTo(x + size * 0.3, y - 1, x + size, y - size * 0.5 * sin(time * 23 + i))
      out.lineWidth = 1.7
      out.strokeStyle = '#332442'
      out.stroke()
    }
    if (f === 0) fs.writeFileSync('.checks/scene' + index + '.jpg', frame.toBuffer('image/jpeg', 91))
    if (encoder && !encoder.stdin.write(frame.data())) await once(encoder.stdin, 'drain')
  }
  if (encoder) {
    encoder.stdin.end()
    await once(encoder, 'close')
  }
  console.log(name)
}
