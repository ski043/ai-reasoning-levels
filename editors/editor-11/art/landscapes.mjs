// Draw five original layered landscapes. Run from the repository root to regenerate the stock media.
import { createCanvas } from '@napi-rs/canvas'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
const W = 1920,
  H = 1080,
  TAU = Math.PI * 2
let seed, ctx
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
const rnd = (a, b) => a + rand() * (b - a)
const g = (y, h, ...cols) => {
  let grad = ctx.createLinearGradient(0, y, 0, h)
  cols.forEach((c, i) => grad.addColorStop(i / (cols.length - 1), c))
  return grad
}
const box = (x, y, w, h, c) => {
  ctx.fillStyle = c
  ctx.fillRect(x, y, w, h)
}
function poly(c, pts) {
  ctx.fillStyle = c
  ctx.beginPath()
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  ctx.fill()
}
function ellipse(c, x, y, rx, ry = rx) {
  ctx.beginPath()
  ctx.fillStyle = c
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU)
  ctx.fill()
}
function line(c, w, ...ps) {
  ctx.beginPath()
  ps.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.strokeStyle = c
  ctx.lineWidth = w
  ctx.stroke()
}
function noise() {
  let a = Array.from({ length: 4096 }, () => rnd(-1, 1))
  return (x) => {
    let i = Math.floor(x)
    let u = x - i
    u = u * u * (3 - 2 * u)
    return a[i & 4095] * (1 - u) + a[(i + 1) & 4095] * u
  }
}
function fbm(s, h, n = 8) {
  let parts = Array.from({ length: n }, () => noise())
  return (x) => parts.reduce((v, p, i) => v + h * Math.pow(0.56, i) * p((x / s) * 2 ** i), 0)
}
function pine(x, y, h, c) {
  const w = h * rnd(0.09, 0.19),
    tilt = rnd(-0.05, 0.05) * h
  poly(c, [
    [x - w * 0.082, y],
    [x + tilt, y - h],
    [x + w * 0.082, y],
  ])
  for (let side of [-1, 1]) {
    const pts = [[x + tilt, y - h]]
    for (let d = 0.055; d < 0.94; d += rnd(0.014, 0.043)) {
      const base = x + tilt * (1 - d),
        len = w * (d + 0.15) * rnd(0.52, 1.25) * side,
        py = y - (1 - d) * h
      pts.push(
        [base + len * 0.25, py - h * 0.052],
        [base + len * 0.8, py + h * 0.014],
        [base + len, py + h * rnd(0.016, 0.068)],
        [base + len * 0.8, py + h * 0.031],
        [base + len * 0.68, py + h * rnd(0.02, 0.063)],
        [base + len * 0.48, py + h * 0.01],
      )
    }
    pts.push([x - side * w * 0.028, y - h * 0.1])
    poly(c, pts)
  }
}
function trees(fn, c, h, lo = -40, hi = W + 40) {
  for (let x = lo; x < hi; x += h * rnd(0.05, 0.16)) {
    pine(x, fn(x) + h * 0.13, h * rnd(0.4, 1.2), c)
  }
}
function ridge(fn, c, lo = -100, hi = W + 100, bottom = H + 50) {
  const pts = [[lo, bottom]]
  for (let x = lo; x <= hi; x++) pts.push([x, fn(x)])
  pts.push([hi, bottom])
  poly(c, pts)
}
function peak(points, c, lit, snow, amount) {
  let r = fbm(90, 20, 8)
  const y = (x) => {
    let i = 1
    while (x > points[i][0] && i < points.length - 1) i++
    const [a, b] = points[i - 1],
      [d, e] = points[i]
    return b + ((e - b) * (x - a)) / (d - a) + r(x)
  }
  ridge(y, c)
  for (let i = 0; i < points.length - 1; i++) {
    let [x1, y1] = points[i],
      [x2, y2] = points[i + 1]
    const left = y2 > y1
    for (let k = 0; k < 2; k++) {
      for (let x = x1; x < x2; x += rnd(2, 16)) {
        const top = y(x),
          len = rnd(20, 170) * (left ? 0.73 : 1.18) * (k ? 0.58 : 1) * amount
        if (k && top > 550) continue
        let dir = left ? rnd(-0.6, -0.1) : rnd(-1.65, -0.6)
        let p = [[x, top]],
          q = [],
          off = 0,
          w = rnd(4, 37)
        for (let a = 0; a < len; a += 4) {
          off += rnd(-5, 5)
          let z = x + a * dir + off
          p.push([z, Math.max(y(z), top + a)])
          z += w * (1 - a / len) * rnd(0.2, 1.2)
          q.unshift([z, Math.max(y(z), top + a)])
        }
        ctx.globalAlpha = rnd(0.28, 1) * (left ? 0.29 : 0.97)
        poly(k ? snow : lit, [...p, ...q])
        ctx.globalAlpha = 1
      }
    }
  }
}
function tower(x, y, c, bright) {
  let b = y - 167
  for (let k = -1; k <= 1; k += 2) {
    line(c, 12, [x + k * 63, y + 25], [x + k * 41, b])
    line(c, 4, [x + k * 61, y], [x - k * 46, b + 82])
    line(c, 4, [x + k * 51, b + 82], [x - k * 45, b + 4])
  }
  box(x - 54, b + 78, 108, 7, c)
  box(x - 90, b - 9, 180, 12, c)
  box(x - 57, b - 68, 114, 59, c)
  box(x - 51, b - 62, 102, 30, bright)
  for (let i = -3; i <= 3; i++) box(x - 2 + i * 13, b - 62, 4, 30, c)
  box(x + 13, b - 65, 29, 42, c)
  poly(c, [
    [x - 79, b - 64],
    [x + 2, b - 100],
    [x + 75, b - 64],
  ])
  for (let i = -9; i <= 9; i++) box(x + i * 9, b - 33, 2, 29, c)
  box(x - 84, b - 33, 168, 3, c)
  box(x + 36, b - 134, 3, 60, c)
  box(x + 26, b - 127, 22, 3, c)
  line(c, 5, [x + 73, b], [x + 150, y + 5])
  for (let i = 0; i < 19; i++) box(x + 68 + 4 * i, b + 8 * i, 14, 3, c)
}
function cloud(x, y, w, h, color) {
  const fn = fbm(w / 8, h * 0.29, 7)
  let pts = []
  for (let i = -w / 2; i <= w / 2; i += 1)
    pts.push([x + i, y - (h + fn(i)) * Math.max(0, 1 - 4 * (i / w) ** 2) ** 1.1])
  for (let i = w / 2; i >= -w / 2; i -= 3) pts.push([x + i, y + fn(i + 500) * 0.2])
  poly(color, pts)
}
const scenes = [
  {
    name: 'Lookout',
    sky: ['#bd5f69', '#ff9766', '#ffd080', '#ffe0a3'],
    light: '#fff4bf',
    cloud: '#ffdb95',
    sun: [1340, 420, 131],
    haze: ['#ed8961', '#cd5b52', '#a74049', '#782c45', '#48203c', '#211a31', '#131627'],
    lake: '#ef8c69',
  },
  {
    name: 'High Sierra',
    sky: ['#275868', '#75aaa3', '#e7d7a1', '#ffe1b0'],
    light: '#fff3d0',
    cloud: '#ffe6b6',
    sun: [583, 400, 100],
    haze: ['#9da995', '#75998e', '#3d7776', '#245660', '#163f4c', '#102d3b', '#081e2c'],
    lake: '#b1c5ac',
  },
  {
    name: 'Red Valley',
    sky: ['#e46945', '#ffa451', '#ffd17b', '#ffd289'],
    light: '#fff3b4',
    cloud: '#ffdb93',
    sun: [1025, 438, 248],
    haze: ['#eb8240', '#da5831', '#b74327', '#85252b', '#5d1824', '#341a2a', '#271322'],
  },
  {
    name: 'Blue Hour',
    sky: ['#17153b', '#3d3d8a', '#93659b', '#fd9d87'],
    light: '#ffe9ce',
    cloud: '#da82aa',
    sun: [1200, 330, 82],
    haze: ['#c8768b', '#995285', '#624078', '#3b2b66', '#272055', '#151840', '#0d1031'],
    lake: '#72468d',
  },
  {
    name: 'Golden Coast',
    sky: ['#3982a2', '#94c0c0', '#ffd7a0', '#ffbd78'],
    light: '#fff0b6',
    cloud: '#fff0c1',
    sun: [1255, 414, 142],
    haze: ['#cf9881', '#a57868', '#77516a', '#464663', '#20374b', '#162638', '#0f2031'],
    lake: '#5e9caa',
  },
]
async function draw(n) {
  const s = scenes[n],
    [sx, sy, sr] = s.sun,
    c = s.haze
  seed = 82776 + n * 2125
  let layers = []
  function layer(z, fn) {
    let l = createCanvas(W, H)
    ctx = l.getContext('2d')
    fn()
    layers.push([l, z])
  }
  layer(0, () => {
    box(0, 0, W, H, g(0, 715, ...s.sky))
    let a = ctx.createRadialGradient(sx, sy, 0, sx, sy, 720)
    a.addColorStop(0, s.light + '88')
    a.addColorStop(1, s.light + '00')
    box(0, 0, W, H, a)
    if (n === 3)
      for (let i = 0; i < 2400; i++)
        ellipse('#fee8ff' + (~~rnd(30, 245)).toString(16), rnd(0, W), rnd(0, 560), rnd(0.3, 1.7))
    ellipse(s.light, sx, sy, sr)
  })
  layer(-0.8, () => {
    for (let i = 0; i < 50; i++) {
      const y = rnd(80, 510),
        x = rnd(-100, 1950)
      ctx.globalAlpha = rnd(0.15, 0.72)
      cloud(x, y, rnd(60, 540), rnd(3, 25), s.cloud)
    }
    for (let i = 0; i < 12; i++) {
      let x = rand() < 0.5 ? rnd(0, 363) : rnd(1630, 1920),
        y = rnd(140, 411)
      ctx.globalAlpha = rnd(0.26, 0.89)
      cloud(x, y, rnd(340, 870), rnd(30, 114), g(y - 80, y, s.cloud, s.cloud + '25'))
    }
    ctx.globalAlpha = 1
  })
  layer(0.15, () => {
    for (let i = 0; i < 3; i++) {
      let f = fbm(205, 74)
      ridge((x) => 523 + i * 72 + f(x), g(415 + i * 62, 690 + i * 42, c[i], c[i] + '59'))
    }
    if (n === 1 || n === 3 || !n)
      peak(
        n === 1
          ? [
              [-30, 590],
              [290, 367],
              [417, 501],
              [750, 217],
              [789, 242],
              [845, 184],
              [1260, 523],
              [1464, 335],
              [1960, 641],
            ]
          : [
              [0, 423],
              [270, 309],
              [365, 424],
              [425, 401],
              [701, 575],
              [770, 520],
              [1000, 600],
              [1350, 523],
              [1477, 381],
              [1765, 506],
              [1930, 412],
            ],
        g(320, 730, c[2], c[0]),
        n === 1 ? '#bdc0aa' : c[0],
        n === 1 ? '#fff1ce' : s.cloud,
        n === 1 ? 1.55 : 0.66,
      )
    if (n === 2) {
      for (let [x, y, w, h] of [
        [1520, 706, 145, 319],
        [1305, 706, 69, 220],
        [381, 707, 312, 411],
        [643, 707, 47, 316],
        [768, 707, 56, 182],
      ]) {
        let f = fbm(27, 6)
        for (let i = -w; i < w; i++) {
          let u = Math.abs(i) / w
          let z =
            h * (u > 0.7 ? 0.1 : u > 0.57 ? 0.21 : u > 0.41 ? 0.28 : 0.9 + Math.floor(f(i * 0.04) * 0.9) * 0.03)
          box(x + i, y - z + f(i), 1, 700, i < 0 || f(i) > 2 ? c[2] : c[1])
        }
      }
    }
  })
  layer(0.4, () => {
    let f = fbm(219, 42),
      q = (x) => 765 - Math.abs(x - 1050) * 0.28 + f(x)
    ridge(q, g(415, 795, c[3], c[1]))
    if (n !== 2 && n !== 4) trees(q, c[3] + 'c8', 21)
    if (s.lake) {
      let water = 758
      box(0, water, W, H - water, g(water, H, s.lake, c[3]))
      for (let i = 0; i < 4300; i++) {
        let x = rnd(0, W),
          y = rnd(water, H),
          b = (y - water) / 400
        box(
          x,
          y,
          rnd(0.5, 53),
          rnd(1, 2.5),
          Math.abs(x - sx) < rnd(-70, 110 + 258 * b)
            ? s.light + '9a'
            : rand() < 0.5
              ? c[5] + '30'
              : s.cloud + '53',
        )
      }
      for (let i = 0; i < 4; i++) {
        let f = fbm(100, 7)
        ridge(
          (x) => Math.min(792 + i * 36, 714 + i * 48 + f(x) + (i % 2 ? x : W - x) * 0.12),
          c[2 + i],
          0,
          W,
          792 + i * 36,
        )
      }
    }
  })
  layer(0.66, () => {
    let f = fbm(157, 39),
      q = (x) => 950 - Math.abs(x - 1250) * 0.29 + f(x)
    if (n === 4) q = (x) => 1010 - Math.abs(x - 1350) * 0.17 + f(x)
    ridge(q, g(614, 981, c[4], c[3]))
    if (n !== 2 && n !== 4) trees(q, c[4], 58)
  })
  layer(1, () => {
    let f = fbm(163, 27),
      q = (x) => 960 - Math.abs(x - 955) * 0.38 + f(x)
    if (n === 0)
      q = (x) => 1020 - 332 * Math.exp(-(((x - 1660) / 292) ** 2)) - 0.32 * Math.max(0, 950 - x) + f(x) * 0.66
    if (n === 4) q = (x) => 1138 - 370 * Math.exp(-(((x - 555) / 358) ** 2)) + f(x)
    ridge(q, c[5])
    if (n === 0) tower(1648, q(1650) + 3, c[5], s.light)
    if (n === 4) {
      poly('#ffcf9a', [
        [521, 801],
        [540, 524],
        [583, 524],
        [609, 807],
      ])
      box(521, 518, 85, 10, c[5])
      box(533, 470, 62, 48, c[5])
      box(542, 480, 42, 30, s.light)
      poly(c[6], [
        [520, 470],
        [564, 434],
        [607, 470],
      ])
      for (let i = 0; i < 4; i++) box(554, 568 + i * 56, 12, 26, c[5])
      box(425, 684, 109, 89, '#feb488')
      poly(c[5], [
        [394, 691],
        [488, 629],
        [541, 691],
      ])
    }
    if (n !== 2 && n !== 4) {
      trees(q, c[5], 95, -50, n === 0 ? 1430 : 1960)
      if (!n) trees(q, c[5], 96, 1810)
    }
  })
  layer(1.62, () => {
    let f = fbm(147, 31),
      q = (x) => 1170 - Math.abs(x - 965) * 0.4 + f(x)
    ridge(q, c[6])
    if (n !== 2) {
      trees(q, c[6], 119)
      for (let [x, h] of [
        [45, 560],
        [197, 421],
        [289, 352],
        [408, 192],
        [1770, 212],
        [1887, 589],
        [1825, 431],
        [1620, 147],
        [651, 160],
      ]) {
        if (n !== 4) pine(x, q(x) + 60, h * rnd(0.8, 1.21), c[6])
      }
    } else {
      for (let [x, h] of [
        [230, 345],
        [386, 142],
        [1655, 250],
        [1729, 119],
      ]) {
        ctx.lineCap = 'round'
        let y = q(x) + 20
        line(c[6], h * 0.095, [x, y], [x, y - h])
        for (let d of [-1, 1])
          line(
            c[6],
            h * 0.068,
            [x, y - h * 0.36],
            [x + d * h * 0.19, y - h * 0.42],
            [x + d * h * 0.19, y - h * (d === 1 ? 0.81 : 0.64)],
          )
      }
    }
  })
  let out = createCanvas(W, H),
    o = out.getContext('2d'),
    noiseLayer = createCanvas(W, H),
    nx = noiseLayer.getContext('2d'),
    im = nx.createImageData(W, H)
  for (let i = 0; i < im.data.length; i += 4) {
    let v = rand() * 255
    im.data[i] = im.data[i + 1] = im.data[i + 2] = v
    im.data[i + 3] = 16
  }
  nx.putImageData(im, 0, 0)
  const file = 'public/studio/' + s.name
  let video
  if (n !== 4)
    video = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        '1920x1080',
        '-r',
        '24',
        '-i',
        '-',
        '-vf',
        'scale=1280:720:out_color_matrix=bt709',
        '-colorspace',
        'bt709',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-g',
        '24',
        '-crf',
        '18',
        '-threads',
        '4',
        '-preset',
        'veryfast',
        '-movflags',
        '+faststart',
        file + '.mp4',
      ],
      { stdio: ['pipe', 'ignore', 'inherit'] },
    )
  for (let i = 0; i < (video ? 168 : 1); i++) {
    let t = i / 168
    ctx = o
    for (let [l, z] of layers) {
      let m = 1.025 + Math.abs(z) * 0.052 + t * (0.028 + z * 0.04)
      o.drawImage(l, (1 - m) * 960 + (n % 2 ? 1 : -1) * z * 116 * (t - 0.5), (1 - m) * 540, W * m, H * m)
    }
    for (let j = 0; j < 8; j++) {
      const x = (n === 1 ? 1170 : 504) + Math.sin(j * 9) * 153 + t * 287 + j * 14,
        y = 287 + Math.sin(j * 7) * 56 - t * 43 + Math.cos(j + 13 * t) * 6,
        w = ((j % 3) + 2) * 4,
        k = Math.cos(t * 37 + j) * 0.3 - 0.22
      poly(c[5], [
        [x - w, y + w * k],
        [x - w * 0.28, y - 1],
        [x, y + 2],
        [x + w * 0.57, y + w * k],
        [x + w, y + w * (k + 0.12)],
        [x + w * 0.57, y + w * (k + 0.12)],
        [x, y + 5],
        [x - w * 0.39, y + 1],
      ])
    }
    o.drawImage(noiseLayer, 0, 0)
    if (video) {
      if (!video.stdin.write(out.data())) await once(video.stdin, 'drain')
    } else fs.writeFileSync(file + '.jpg', out.toBuffer('image/jpeg', 94))
  }
  if (video) {
    video.stdin.end()
    await once(video, 'exit')
  }
  console.log(s.name)
}
for (let i = 0; i < 5; i++) await draw(i)
