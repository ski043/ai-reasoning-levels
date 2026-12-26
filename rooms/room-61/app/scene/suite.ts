import * as T from "three"
import {
  Effects,
  Parent,
  Surface,
  box,
  brass,
  cord,
  cyl,
  ebony,
  fabric,
  gold,
  group,
  ink,
  ivory,
  lacquer,
  light,
  luminous,
  mat,
  metal,
  orb,
  pi,
  plane,
  randomSequence,
  ring,
  rod,
  satin,
  tau,
  teak,
  v,
  velvet,
} from "./craft"
import { carpet, label, mural, parquet, textile } from "./patterns"

const wall = mat(0x204054),
  wainscot = mat(0x11212c, lacquer),
  trim = mat(0xcd8b45, metal),
  deep = mat(0x053941, velvet),
  silk = mat(0x09626a, velvet)
const wine = mat(0x9e2935, velvet),
  lining = mat(0xe4a043, satin),
  marble = mat(0x2c3642, lacquer)

function diamond(root: Parent, x: number, y: number, z: number, w: number, h: number, m = gold, r = 0.012) {
  const pts = [v(x - w, y, z), v(x, y + h, z), v(x + w, y, z), v(x, y - h, z)]
  pts.forEach((p, i) => rod(root, m, p, pts[(i + 1) % 4], r))
}
function wallPanel(g: Parent, width: number, count: number) {
  box(g, wall, 0, 2.32, -0.084, width, 4.64, 0.16)
  box(g, wainscot, 0, 0.51, 0.04, width, 1.02, 0.083)
  for (const [y, h] of [
    [0.08, 0.16],
    [1.03, 0.12],
    [4.22, 0.08],
    [4.4, 0.2],
  ])
    box(g, ebony, 0, y, 0.076, width, h, 0.125)
  for (const y of [0.165, 0.976, 1.09, 4.16, 4.29, 4.5]) box(g, brass, 0, y, 0.137, width, 0.022, 0.02)
  for (let i = 0; i < count; i++) {
    const span = width / count,
      x = span * (i + 0.5) - width / 2
    for (const y of [0.27, 0.87, 1.25, 4.01]) box(g, trim, x, y, 0.098, span - 0.13, 0.017, 0.02)
    for (const s of [-1, 1]) {
      const xx = x + s * (span - 0.144) * 0.5
      box(g, trim, xx, 0.57, 0.1, 0.016, 0.617, 0.018)
      box(g, trim, xx, 2.63, 0.1, 0.016, 2.77, 0.018)
      rod(g, trim, v(xx, 3.72, 0.1), v(xx - s * 0.28, 4.01, 0.1), 0.012)
      rod(g, trim, v(xx, 1.53, 0.1), v(xx - s * 0.28, 1.25, 0.1), 0.012)
    }
    diamond(g, x, 0.56, 0.107, 0.24, 0.25, brass)
    diamond(g, x, 2.63, 0.034, span * 0.27, 1.26, mat(0x46505a))
    diamond(g, x, 2.63, 0.04, span * 0.235, 1.12, mat(0x475260))
    diamond(g, x, 2.63, 0.055, 0.1, 0.23)
  }
}

function drape(root: Parent, x: number, sign: number) {
  const g = group(root, x, 0, -3.03)
  // The waist gathers the folds into a braided gold tieback.
  function point(u: number, t: number) {
    const tight = Math.exp(-((t - 0.35) ** 2) * 15)
    const folds = Math.sin(u * tau * 7 + 0.55 * t)
    return v(
      sign * ((u - 0.47) * (1.54 - 0.85 * tight) + 0.48 * tight - 0.3 * t),
      0.018 + t * 4.36 + 0.045 * folds * (1 - t),
      0.086 * folds + 0.16 * Math.sin(u * pi) + 0.05 * tight,
    )
  }
  fabric(g, silk, 112, 32, point)
  for (const u of [0.01, 0.033]) {
    cord(
      g,
      gold,
      Array.from({ length: 30 }, (_, i) => point(u, i / 29).add(v(0, 0, 0.017))),
      0.016,
    )
  }
  for (let i = 0; i < 3; i++)
    cord(
      g,
      lining,
      [
        v(-0.08 * sign, 1.65 + i * 0.036, 0),
        v(0.34 * sign, 1.5 + i * 0.036, 0.38),
        v(0.85 * sign, 1.57 + i * 0.036, 0.1),
      ],
      0.025,
    )
  cord(g, gold, [v(0.35 * sign, 1.57, 0.35), v(0.14 * sign, 1.35, 0.4), v(0.14 * sign, 1.12, 0.41)], 0.017)
  orb(g, gold, 0.14 * sign, 1.13, 0.41, 0.07)
  cyl(g, lining, 0.14 * sign, 0.967, 0.41, 0.037, 0.26, 0.095)
}

function opening(root: Parent, fx: Effects) {
  const g = group(root, 0, 0, -3.4)
  box(g, wall, 0, 4.44, 0, 10.56, 0.46, 0.24)
  for (const y of [4.2, 4.36, 4.57]) box(g, gold, 0, y, 0.142, 10.44, 0.036, 0.064)
  for (const s of [-1, 1]) {
    box(g, wainscot, s * 4.97, 2.12, 0, 0.48, 4.24, 0.3)
    for (const x of [1.85, 4.69]) {
      box(g, ink, x * s, 2.13, 0, 0.128, 4.26, 0.22)
      for (const dx of [-0.051, 0.051]) box(g, gold, x * s + dx, 2.13, 0.11, 0.021, 4.26, 0.026)
      for (const y of [0.14, 0.33, 3.56, 3.79, 4.14]) box(g, brass, x * s, y, 0, 0.2, 0.06, 0.274)
    }
    box(g, wainscot, 3.26 * s, 0.25, 0, 2.8, 0.5, 0.22)
    box(g, gold, 3.26 * s, 0.516, 0, 2.9, 0.04, 0.3)
    box(g, ebony, 3.26 * s, 0.56, 0.012, 2.87, 0.065, 0.31)
    for (const y of [3.61, 3.67]) box(g, gold, 3.27 * s, y, 0, 2.88, 0.027, 0.068)
    for (let i = 0; i < 5; i++) diamond(g, (2.17 + i * 0.55) * s, 3.934, 0.01, 0.27, 0.26)
    for (let i = 0; i < 3; i++) {
      const r = 0.53 + i * 0.11
      cord(
        g,
        gold,
        Array.from({ length: 14 }, (_, j) => {
          const angle = (pi * 0.5 * j) / 13
          return v(s * (1.02 + r * Math.cos(angle)), 3.367 + r * Math.sin(angle), 0)
        }),
        0.015,
      )
      box(g, gold, (1.02 + r) * s, 3.641, 0, 0.025, 0.55, 0.027)
      box(g, gold, s * 1.436, 3.367 + r, 0, 0.832, 0.025, 0.027)
    }
    // This glass stays either side of the open central passage.
    const glazing = new T.Mesh(
      new T.PlaneGeometry(2.76, 3.59),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        vertexShader: `varying vec2 coord; varying vec3 world;
        void main(){coord=uv;world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
        fragmentShader: `varying vec2 coord; varying vec3 world;
        void main(){
          vec3 sight=normalize(cameraPosition-world);
          float diagonal=coord.x-.51*coord.y+sight.x*.25;
          float gloss=pow(1.-abs(sight.z),3.);
          float beam=1.-smoothstep(.0,.12,abs(diagonal-.22));
          float line=1.-smoothstep(.01,.018,abs(diagonal-.364));
          gl_FragColor=vec4(.65,.83,1.,.034+.34*gloss+.068*beam+.035*line);
        }`,
      }),
    )
    glazing.position.set(s * 3.27, 2.39, 0)
    g.add(glazing)
    drape(root, s * 4.21, s)
    box(g, marble, s * 4.84, 0.52, -1.24, 0.2, 1.04, 2.54)
    box(g, gold, s * 4.84, 1.054, -1.24, 0.24, 0.04, 2.54)
  }
  box(g, gold, 0, 0.016, 0, 3.72, 0.03, 0.2)
  box(g, marble, 0, -0.11, -1.235, 9.88, 0.22, 2.65)
  for (let i = -8; i <= 8; i++) box(g, brass, 0.53 * i, 0.006, -1.25, 0.012, 0.01, 2.5)
  for (const y of [0.11, 0.2, 0.87, 0.955])
    box(g, y < 0.2 || y > 0.9 ? gold : ink, 0, y, -2.48, 9.75, 0.041, 0.06)
  box(g, ebony, 0, 0.91, -2.48, 9.85, 0.067, 0.096, 0.018)
  for (let j = -6; j < 6; j++) {
    const x = 0.8 * j
    box(g, ink, x, 0.48, -2.48, 0.055, 0.88, 0.055)
    diamond(g, x + 0.4, 0.53, -2.48, 0.315, 0.334, brass, 0.016)
    diamond(g, x + 0.4, 0.53, -2.48, 0.193, 0.31, brass, 0.011)
    if (j === -5 || j === -2 || j === 2 || j === 5) {
      cyl(g, brass, x, 0.617, -2.48, 0.066, 1.09)
      cyl(g, gold, x, 1.113, -2.48, 0.124, 0.09)
      orb(g, mat(0xffde91, 4), x, 1.23, -2.48, 0.125)
      fx.glow(g, x, 1.24, -2.45, 0.97, 0xffae3c, 0.58, false)
    }
  }
}

function lamp(root: Parent, fx: Effects, x: number, y: number, z: number, floor = false) {
  const g = group(root, x, y, z)
  const h = floor ? 1.97 : 0.719,
    r = floor ? 0.43 : 0.314
  cyl(g, ebony, 0, 0.042, 0, r * 0.72, 0.084)
  cyl(g, gold, 0, 0.085, 0, r * 0.64, 0.034)
  cyl(g, brass, 0, h * 0.5, 0, 0.046, h)
  if (!floor) {
    orb(g, gold, 0, 0.29, 0, 0.148, 0.2, 0.148)
    for (let i = 0; i < 14; i++) {
      const a = (tau * i) / 14
      orb(g, deep, Math.cos(a) * 0.119, 0.285, Math.sin(a) * 0.119, 0.041, 0.174, 0.041, 10)
    }
  }
  orb(g, gold, 0, h + 0.29, 0, 0.047, 0.085, 0.047)
  const height = floor ? 0.57 : 0.446
  fabric(g, mat(0xffd489, luminous), 120, 1, (u, t) => {
    const a = u * tau,
      radius = r * (1.11 - 0.24 * t + 0.025 * Math.cos(a * 60))
    return v(Math.cos(a) * radius, h + height * (t - 0.5), -Math.sin(a) * radius)
  })
  for (const s of [-1, 1]) {
    ring(g, brass, 0, h + s * height * 0.5, 0, (0.99 - 0.12 * s) * r, 0.017)
    ring(g, lining, 0, h + s * (height * 0.5 - 0.036), 0, (0.99 - 0.12 * s) * r, 0.008)
  }
  cyl(g, light, 0, h - height * 0.5, 0, r * 1.1, 0.008)
  fx.glow(g, 0, h, 0.12, r * 6.6, 0xff9228, 0.55)
  fx.glow(g, 0, h - 0.15, 0.04, r * 3.8, 0xffcc65, 0.32)
}

function overhead(root: Parent, fx: Effects) {
  const g = group(root, 0, 0, 0.03)
  for (const r of [0.52, 1.18, 1.25, 1.9, 1.94, 2.62]) ring(g, brass, 0, 4.581, 0, r, 0.018)
  for (let i = 0; i < 40; i++) {
    const a = (i * tau) / 40
    rod(
      g,
      brass,
      v(Math.cos(a) * 0.55, 4.574, Math.sin(a) * 0.55),
      v(Math.cos(a) * 1.9, 4.574, Math.sin(a) * 1.9),
      0.012,
    )
  }
  cyl(g, gold, 0, 4.31, 0, 0.06, 0.57)
  cyl(g, ebony, 0, 4.515, 0, 0.33, 0.15)
  for (let j = 0; j < 3; j++) {
    const r = 0.29 + 0.244 * j,
      y = 3.31 + j * 0.237,
      n = 18 + 12 * j
    cyl(g, light, 0, y, 0, r * 0.88, 0.317)
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n,
        x = r * Math.cos(a),
        z = r * Math.sin(a)
      cyl(g, i % 4 ? mat(0xffdfaa, luminous) : gold, x, y, z, 0.043, 0.403, 0.043, 7)
      orb(g, gold, x, y - 0.214, z, 0.039, 0.053, 0.039, 8)
      if (i % 7 === 0) fx.glow(g, x, y, z, 1, 0xffbf5a, 0.27)
    }
    for (const offset of [-0.17, 0.13, 0.186]) ring(g, gold, 0, y + offset, 0, r + 0.04, 0.03)
  }
  orb(g, gold, 0, 3.032, 0, 0.11, 0.16, 0.11)
  fx.glow(g, 0, 3.4, 0.6, 4, 0xff9529, 0.22)
}

function nightstand(g: Parent, fx: Effects, z: number) {
  const table = group(g, 0.88, 0, z)
  fx.shadow(table, 0, 0, 1.8, 1.8)
  box(table, teak, 0, 0.38, 0, 0.91, 0.59, 0.866, 0.07)
  for (const y of [0.149, 0.409, 0.67]) box(table, brass, 0, y, 0, 0.917, 0.021, 0.875, 0.008)
  box(table, marble, 0, 0.721, 0, 0.987, 0.091, 0.935, 0.044)
  for (const y of [0.276, 0.531]) {
    cyl(table, gold, 0.473, y, 0, 0.052, 0.061).rotation.z = pi / 2
  }
  for (const x of [-0.33, 0.33]) for (const dz of [-0.33, 0.33]) cyl(table, gold, x, 0.095, dz, 0.038, 0.19)
  lamp(table, fx, 0.059, 0.768, 0)
}

function bed(root: Parent, fx: Effects) {
  const g = group(root, -5.2, 0, 0.46)
  nightstand(g, fx, -2.04)
  nightstand(g, fx, 2.04)
  fx.shadow(g, 1.91, 0, 5.06, 4.9)
  fx.shadow(g, 2.86, 0, 3.36, 4.38)
  fx.shadow(g, 1.77, 1.38, 4.95, 1.65)
  fx.shadow(g, 3.29, 0, 1.53, 4.19)
  const head = group(g, 0.21, 0, 0, pi / 2)
  box(head, ebony, 0, 0.91, -0.016, 3.48, 1.78, 0.163, 0.073)
  for (let i = -7; i <= 7; i++) {
    const h = 2.75 - Math.pow(Math.abs(i / 8), 1.55) * 1.05
    box(head, gold, i * 0.221, h / 2, 0, 0.23, h, 0.25, 0.109)
    box(head, silk, i * 0.221, h / 2 - 0.03, 0.064, 0.214, h - 0.02, 0.244, 0.103)
  }
  for (const r of [0.29, 0.32, 1.63, 1.73]) {
    ring(head, gold, 0, 2.07, -0.01, r, 0.02, false, pi)
  }
  for (let j = 0; j < 35; j++) {
    const angle = (pi * j) / 34
    rod(
      head,
      brass,
      v(0.3 * Math.cos(angle), 2.07 + 0.3 * Math.sin(angle), 0.01),
      v(1.64 * Math.cos(angle), 2.07 + 1.64 * Math.sin(angle), 0.01),
      0.013,
    )
  }
  box(g, ebony, 1.868, 0.313, 0, 3.215, 0.51, 2.896, 0.14)
  box(g, brass, 1.868, 0.268, 0, 3.224, 0.036, 2.912, 0.014)
  box(g, deep, 1.868, 0.47, 0, 3.216, 0.337, 2.817, 0.115)
  box(g, ivory, 1.87, 0.748, 0, 3.222, 0.374, 2.899, 0.163)
  const spread = (m: Surface, x0: number, x1: number, wide: number, y: number, edge: number) => {
    fabric(g, m, 58, 84, (u, t) => {
      const b = 2 * t - 1,
        z = b * wide,
        dx = x0 + u * (x1 - x0),
        dz = Math.max(0, Math.abs(z) - 1.29),
        ex = Math.max(0, dx - 3.274)
      const xx = dx - ex + Math.sin(ex * 4.89) * 0.248
      const zz = z - Math.sign(z) * (dz - Math.sin(dz * 4.14) * 0.244)
      const fold =
        0.011 * Math.sin(z * 17 + dx * 2) +
        0.005 * Math.sin(dx * 17 - z * 7) +
        0.009 * Math.cos(z * 9 + dx * 5)
      const yy =
        y +
        fold -
        0.021 * Math.cos(u * tau * 1.5) -
        edge * (Math.max(dz, ex) ** 2 * 2.52) +
        0.031 * Math.sin(t * pi)
      return v(xx, yy, zz)
    })
  }
  spread(ivory, 1.04, 3.718, 1.738, 0.997, 0.86)
  spread(mat(0xf9eed6, satin), 1.12, 1.66, 1.73, 1.046, 0.91)
  spread(silk, 2.565, 3.336, 1.765, 1.058, 0.845)
  for (const x of [2.592, 2.66, 3.236, 3.302]) spread(lining, x, x + 0.021, 1.772, 1.074, 0.861)
  for (const s of [-1, 1]) {
    const pillow = box(g, ivory, 0.636, 1.27, s * 0.697, 0.333, 0.914, 1.326, 0.152)
    pillow.rotation.z = 0.258
    const front = box(g, mat(0xffe5be, satin), 0.949, 1.286, s * 0.685, 0.346, 0.754, 1.217, 0.156)
    front.rotation.z = 0.345
    const cushion = group(g, 1.223, 1.294, s * 0.598, pi * 0.5)
    cushion.rotation.order = "YXZ"
    cushion.rotation.x = -0.213
    cushion.rotation.z = s * 0.097
    box(cushion, silk, 0, 0, 0, 0.727, 0.698, 0.25, 0.116)
    plane(cushion, textile(), 0, 0, 0.129, 0.59, 0.56)
  }
  fx.shadow(g, 1.53, 0, 0.781, 1.66, 1.084, 0.42)
  const bolster = cyl(g, lining, 1.52, 1.175, 0, 0.156, 1.04)
  bolster.rotation.x = pi / 2
  for (const z of [-0.476, 0.476]) ring(g, deep, 1.52, 1.175, z, 0.158, 0.021, false)
}

function chair(root: Parent, fx: Effects, x: number, z: number, angle: number) {
  const g = group(root, x, 0, z, angle)
  fx.shadow(g, 0, 0, 2.65, 2.3)
  cyl(g, gold, 0, 0.142, 0, 0.623, 0.18)
  cyl(g, wine, 0, 0.292, 0, 0.747, 0.284, 0.67)
  orb(g, wine, 0, 0.46, 0.05, 0.757, 0.206, 0.759)
  ring(g, lining, 0, 0.467, 0.05, 0.755, 0.008)
  for (let i = -5; i <= 5; i++) {
    const a = i * 0.362
    const h = 1.404 - 0.541 * (Math.abs(i) / 5) ** 1.62
    const piece = group(g, 0.725 * Math.sin(a), 0.12, -0.725 * Math.cos(a), -a)
    box(piece, wine, 0, h * 0.5, 0, 0.313, h, 0.282, 0.138).rotation.x = -0.135
    rod(piece, brass, v(-0.128, 0.149, -0.115), v(-0.128, h - 0.095, -0.135 * h), 0.01)
  }
  const pillow = group(g, 0.062, 0.865, -0.302, -0.19)
  pillow.rotation.x = -0.34
  pillow.rotation.z = -0.165
  box(pillow, deep, 0, 0, 0, 0.578, 0.533, 0.236, 0.104)
  plane(pillow, textile("#124759"), 0, 0, 0.124, 0.464, 0.425)
}

function palm(root: Parent, fx: Effects, x: number, z: number, scale = 1) {
  const g = group(root, x, 0, z)
  g.scale.setScalar(scale)
  fx.shadow(g, 0, 0, 1.8, 1.65)
  cyl(g, brass, 0, 0.336, 0, 0.36, 0.62, 0.254)
  for (const y of [0.056, 0.136, 0.58, 0.64]) ring(g, gold, 0, y, 0, 0.25 + y * 0.178, 0.022)
  cyl(g, ebony, 0, 0.647, 0, 0.348, 0.018)
  const rand = randomSequence(639)
  for (let i = 0; i < 18; i++) {
    const leaf = group(g, 0, 0.612, 0, i * 2.399)
    const h = 1 + rand() * 1.38,
      length = (2.446 - h) * 0.575 + 0.47
    const stalk = (u: number) => v(length * u ** 1.73, u * h + Math.sin(u * pi) * 0.427, 0)
    cord(leaf, mat(0x7d8544), [stalk(0), stalk(0.36), stalk(0.72), stalk(1)], 0.012)
    for (const sign of [-1, 1]) {
      const color = mat([0x29704a, 0x195e41, 0x347947, 0x4f904f][i % 4], satin)
      for (let j = 0; j < 14; j++) {
        const u = 0.305 + j * 0.047
        fabric(leaf, color, 3, 1, (a, t) => {
          const p = stalk(u + t * 0.054)
          const k = Math.sin((u - 0.3) * pi * 1.45) ** 0.7
          return p.add(v(a * k * 0.24, -a * a * k * 0.216 + a * 0.045, sign * a * k * 0.216))
        })
      }
    }
  }
}

function drinks(root: Parent, fx: Effects) {
  const g = group(root, 2.293, 0, -0.087)
  fx.shadow(g, 0, 0, 2.89, 2.78)
  cyl(g, marble, 0, 0.068, 0, 0.486, 0.084)
  cyl(g, brass, 0, 0.124, 0, 0.373, 0.07)
  cyl(g, ebony, 0, 0.38, 0, 0.162, 0.563, 0.207)
  for (let i = 0; i < 18; i++)
    cyl(g, gold, 0.162 * Math.sin((i * tau) / 18), 0.39, 0.162 * Math.cos((i * tau) / 18), 0.016, 0.47)
  cyl(g, gold, 0, 0.659, 0, 0.74, 0.07, 0.678, 64)
  cyl(g, marble, 0, 0.725, 0, 0.74, 0.074, 0.74, 64)
  ring(g, gold, 0, 0.757, 0, 0.739, 0.016)
  ring(g, brass, 0, 0.767, 0, 0.645, 0.007)
  fx.shadow(g, 0.194, -0.13, 0.676, 0.6, 0.768, 0.93)
  cyl(g, gold, 0.194, 0.975, -0.13, 0.234, 0.43, 0.159)
  ring(g, gold, 0.194, 1.192, -0.13, 0.236, 0.019)
  cyl(g, ink, 0.194, 1.192, -0.13, 0.23, 0.016)
  for (let i = 0; i < 11; i++) {
    const a = (i * tau) / 11
    box(
      g,
      ivory,
      0.19 + Math.sin(a) * 0.168,
      1.211,
      -0.13 + Math.cos(a) * 0.169,
      0.062,
      0.06,
      0.08,
      0.018,
    ).rotation.z = i
  }
  const bottle = group(g, 0.162, 1.1, -0.124)
  bottle.rotation.z = 0.39
  bottle.rotation.x = -0.26
  const glass = mat(0x0c3121, lacquer)
  cyl(bottle, glass, 0, 0.174, 0, 0.092, 0.346)
  cyl(bottle, glass, 0, 0.395, 0, 0.036, 0.104, 0.092)
  cyl(bottle, gold, 0, 0.51, 0, 0.036, 0.19)
  cyl(bottle, brass, 0, 0.61, 0, 0.042, 0.042)
  cyl(bottle, ivory, 0, 0.239, 0, 0.094, 0.112)
  for (const s of [-1, 1]) {
    const flute = group(g, -0.288, 0.77, 0.056 + s * 0.204)
    fx.shadow(flute, 0, 0, 0.28, 0.32, 0.001, 0.86)
    cyl(flute, gold, 0, 0.009, 0, 0.077, 0.018)
    cyl(flute, ivory, 0, 0.109, 0, 0.01, 0.207)
    cyl(flute, mat(0xffbb58, satin), 0, 0.253, 0, 0.081, 0.163, 0.026)
    for (const sign of [-1, 1])
      rod(flute, ivory, v(sign * 0.024, 0.181, 0.012), v(sign * 0.08, 0.334, 0.014), 0.004)
    ring(flute, ivory, 0, 0.334, 0, 0.082, 0.005)
    for (let j = 0; j < 3; j++) orb(flute, ivory, -0.046 + 0.025 * j, 0.28 + 0.017 * j, 0.057, 0.007)
  }
}

function back(root: Parent, fx: Effects) {
  const g = group(root, 0, 0, 6.8, pi)
  box(g, ebony, 0, 1.54, 0.145, 2.451, 3.08, 0.185, 0.039)
  for (const s of [-1, 1]) {
    box(g, teak, s * 0.573, 1.483, 0.252, 1.126, 2.913, 0.086)
    for (const x of [0.1, 1.039]) box(g, gold, x * s, 1.49, 0.308, 0.022, 2.676, 0.025)
    for (const y of [0.156, 2.826]) box(g, gold, s * 0.573, y, 0.308, 0.94, 0.025, 0.025)
    diamond(g, s * 0.574, 1.51, 0.33, 0.41, 1.261, brass, 0.023)
    rod(g, gold, v(0.174 * s, 0.95, 0.4), v(0.174 * s, 1.38, 0.4), 0.038)
    for (const y of [1, 1.33]) rod(g, gold, v(0.174 * s, y, 0.296), v(0.174 * s, y, 0.4), 0.026)
  }
  plane(g, label("6 1", "#14131b", "#f5d390", 149), 0, 2.28, 0.38, 0.72, 0.232)
  const art = mural(),
    dusk = mural(true)
  for (const s of [-1, 1]) {
    const x = s * 3.33
    box(g, teak, x, 0.54, 0.487, 2.371, 0.741, 0.743, 0.07)
    for (const y of [0.23, 0.56, 0.894]) box(g, brass, x, y, 0.495, 2.38, 0.031, 0.765)
    box(g, marble, x, 0.952, 0.482, 2.43, 0.083, 0.804, 0.03)
    for (const dx of [-0.956, 0.956]) {
      cyl(g, gold, x + dx, 0.119, 0.754, 0.046, 0.238)
      box(g, brass, x + dx, 0.53, 0.871, 0.027, 0.702, 0.023)
    }
    fx.shadow(g, x, 0.553, 3.59, 2.5)
    box(g, brass, x, 2.491, 0.151, 1.962, 1.962, 0.105)
    plane(g, s > 0 ? art : dusk, x, 2.49, 0.213, 1.856, 1.856)
    lamp(g, fx, x + 0.71, 1.003, 0.59)
    for (let i = 0; i < 3; i++) {
      const book = group(g, x - 0.448, 1.037 + i * 0.074, 0.54, 0.147 * i)
      box(book, i % 2 ? wine : deep, 0, 0, 0, 0.52, 0.073, 0.363, 0.014)
      box(book, ivory, 0, 0, 0.016, 0.499, 0.05, 0.344)
    }
  }
}

export function shell(root: Parent, fx: Effects) {
  plane(root, parquet(), 0, 0, 1.7, 10.4, 10.2, true)
  plane(root, carpet(), -0.125, 0.019, 0.66, 5.61, 5.61, true)
  box(root, mat(0x343041), 0, 4.71, 1.7, 10.44, 0.22, 10.24)
  for (const s of [-1, 1]) wallPanel(group(root, 5.2 * s, 0, 1.7, (-s * pi) / 2), 10.28, 6)
  wallPanel(group(root, 0, 0, 6.8, pi), 10.4, 6)
  opening(root, fx)
  back(root, fx)
  bed(root, fx)
  overhead(root, fx)
  chair(root, fx, 2.655, -1.506, -0.57)
  palm(root, fx, 4.482, -0.355, 0.923)
  palm(root, fx, -3.298, -2.39, 0.77)
  lamp(root, fx, 3.88, 0, -2.224, true)
  drinks(root, fx)
  const rand = randomSequence(91)
  for (let i = 0; i < 147; i++) {
    const a = rand() * tau,
      r = rand() * 2.97
    box(
      root,
      i % 5 ? gold : wine,
      Math.sin(a) * r,
      0.0219,
      0.5 + Math.cos(a) * r,
      0.021 + rand() * 0.022,
      0.003,
      0.066,
    ).rotation.y = a * 7
  }
}
