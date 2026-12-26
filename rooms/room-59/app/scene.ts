import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  rand,
  tau,
  paint,
  landscape,
  surface,
  waves,
  glow,
  scroll,
} from './art'

export function suite(
  host: HTMLDivElement,
  onLight: () => void,
  onParty: () => void,
) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
  host.appendChild(renderer.domElement)
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(63, 1, 0.035, 130)
  const root = new T.Group()
  scene.add(root)
  const resize = () => {
    camera.aspect = innerWidth / innerHeight
    camera.fov = Math.min(85, Math.max(65, 94 / camera.aspect))
    camera.updateProjectionMatrix()
    renderer.setSize(innerWidth, innerHeight)
  }
  resize()
  window.addEventListener('resize', resize)
  const mat = (color: string, map: T.Texture | null = null) =>
    new T.MeshLambertMaterial({ color, map, side: T.DoubleSide })
  const flat = (color: string, map: T.Texture | null = null) =>
    new T.MeshBasicMaterial({ color, map, side: T.DoubleSide })
  type M = T.Material
  function mesh(
    g: T.BufferGeometry,
    m: M,
    x: number,
    y: number,
    z: number,
    parent: T.Object3D = root,
  ) {
    const obj = new T.Mesh(g, m)
    obj.position.set(x, y, z)
    parent.add(obj)
    return obj
  }
  function box(
    m: M,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
  ) {
    return mesh(
      r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d),
      m,
      x,
      y,
      z,
    )
  }
  function cyl(
    m: M,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    r2 = r,
  ) {
    return mesh(new T.CylinderGeometry(r, r2, h, 40), m, x, y, z)
  }
  function ball(
    m: M,
    x: number,
    y: number,
    z: number,
    w: number,
    h = w,
    d = w,
    parent: T.Object3D = root,
  ) {
    const o = mesh(new T.SphereGeometry(1, 24, 16), m, x, y, z, parent)
    o.scale.set(w, h, d)
    return o
  }
  function rod(m: M, a: T.Vector3, b: T.Vector3, r: number, r2 = r) {
    const mid = a.clone().lerp(b, 0.5)
    const o = cyl(m, mid.x, mid.y, mid.z, r2, a.distanceTo(b), r)
    o.quaternion.setFromUnitVectors(
      new T.Vector3(0, 1, 0),
      b.clone().sub(a).normalize(),
    )
    return o
  }
  const V = T.Vector3
  const grain = surface('#ffffff', true),
    cloth = surface('#ffffff')
  const cedar = mat('#83452c', grain),
    oak = mat('#48251e', grain),
    black = mat('#201418', grain),
    gold = mat('#eba34f'),
    brass = flat('#d08a45'),
    wall = mat('#be7944', cloth),
    ivory = mat('#fff0d6', cloth),
    rust = mat('#bc3920', cloth),
    navy = mat('#223344', cloth)
  const lightPaper = flat('#ffbf66'),
    bulb = flat('#fff2bc'),
    shade = glow()
  function sprite(
    x: number,
    y: number,
    z: number,
    size: number,
    color: string,
    opacity: number,
  ) {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: shade,
        transparent: true,
        opacity,
        color,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    s.position.set(x, y, z)
    s.scale.setScalar(size)
    scene.add(s)
    return s
  }
  const shadowMat = new T.MeshBasicMaterial({
    map: shade,
    color: 0x100614,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  })
  function shadow(x: number, y: number, z: number, w: number, d: number) {
    mesh(new T.PlaneGeometry(w, d), shadowMat, x, y, z, scene).rotation.x =
      -Math.PI / 2
  }
  const sky = landscape()
  sky.repeat.x = -1
  mesh(
    new T.CylinderGeometry(70, 70, 110, 160, 1, true),
    flat('#ffffff', sky),
    0,
    1.6,
    0,
    scene,
  )
  scene.background = new T.Color('#08122c')
  const pool = new T.MeshBasicMaterial({
    color: 0xff8d32,
    map: shade,
    transparent: true,
    opacity: 0.24,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  for (const [x, z] of [
    [-4, -2],
    [-4, 3],
    [3.42, -3],
    [3.6, 3.5],
  ]) {
    mesh(new T.PlaneGeometry(4, 4), pool, x, 0.016, z, scene).rotation.x =
      -Math.PI / 2
  }
  const ambient = new T.HemisphereLight(0xffe1c9, 0xdd9c87, 1.12)
  const moon = new T.DirectionalLight(0xa4c7ff, 1.13)
  moon.position.set(1, 5, -6)
  scene.add(ambient, moon)
  const lights: T.PointLight[] = [],
    halos: T.Sprite[] = []
  function lamp(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    hanging = false,
  ) {
    const l = new T.PointLight(0xff923b, 8, 6, 1.65)
    l.position.set(x, y, z)
    scene.add(l)
    lights.push(l)
    cyl(lightPaper, x, y, z, r, h)
    for (let j = -6; j <= 6; j++)
      cyl(
        j === 6 || j === -6 ? black : gold,
        x,
        y + (j * h) / 12,
        z,
        r + 0.008,
        j % 6 === 0 ? 0.034 : 0.009,
      )
    for (let j = 0; j < 6; j++)
      cyl(
        oak,
        x + r * Math.sin((j * tau) / 6),
        y,
        z + r * Math.cos((j * tau) / 6),
        0.009,
        h,
      )
    cyl(black, x, y - h / 2 - 0.035, z, r * 0.71, 0.07)
    if (hanging) cyl(black, x, (4.3 + y + h / 2) / 2, z, 0.012, 4.3 - y - h / 2)
    halos.push(sprite(x, y, z + r, 2.4, '#ff8025', 0.43))
  }
  // Timber shell and recessed paper screens
  box(black, 0, -0.11, 0.5, 10.4, 0.2, 9.3)
  for (let i = 0; i < 35; i++)
    box(cedar, 0, -0.041, -3.88 + i * 0.264, 10, 0.08, 0.259)
  box(oak, 0, 4.36, 0.5, 10.2, 0.16, 9.2)
  for (let i = -15; i <= 15; i++)
    box(black, i * 0.33, 4.24, 0.5, 0.058, 0.12, 9.1)
  for (let z = -4; z <= 5; z += 1.5) box(oak, 0, 4.12, z, 10, 0.22, 0.17)
  for (let x of [-5, 5]) {
    box(wall, x, 2.1, 0.5, 0.12, 4.3, 9)
    for (let z = -4; z <= 5; z += 1.5)
      box(oak, x * 0.975, 2.1, z, 0.2, 4.3, 0.18)
    for (let y of [0.13, 1, 3.6, 4]) box(oak, x * 0.976, y, 0.5, 0.2, 0.13, 9)
  }
  box(wall, 0, 2.1, 5, 10, 4.3, 0.12)
  for (let x = -5; x <= 5; x += 1.25) box(oak, x, 2.1, 4.9, 0.15, 4.3, 0.15)
  for (let y of [0.2, 3.75]) box(oak, 0, y, 4.85, 10, 0.18, 0.15)
  const paper = flat(
    '#ffac54',
    paint(256, 512, (c) => {
      const g = c.createRadialGradient(128, 260, 20, 128, 260, 300)
      g.addColorStop(0, '#fffbea')
      g.addColorStop(1, '#935343')
      c.fillStyle = g
      c.fillRect(0, 0, 256, 512)
    }),
  )
  function screen(x: number, z: number, w: number) {
    box(paper, x, 2, z, w, 3.7, 0.08)
    for (let j = -3; j <= 3; j++)
      box(
        oak,
        x + (j * w) / 6,
        2,
        z + 0.06,
        j % 3 === 0 ? 0.067 : 0.026,
        3.8,
        0.05,
      )
    for (let j = -5; j <= 5; j++)
      box(oak, x, 2 + j * 0.36, z + 0.065, w, 0.034, 0.05)
    for (let y of [0.13, 3.9]) box(black, x, y, z + 0.08, w, 0.17, 0.12)
  }
  screen(-3.98, -4, 2)
  screen(4.53, -4, 1)
  screen(-2.9, 4.66, 2.4)
  screen(2.9, 4.66, 2.4)
  const cx = -1,
    cy = 2.05
  const panel = new T.Shape()
  panel.moveTo(-2.18, -2.06)
  panel.lineTo(2.18, -2.06)
  panel.lineTo(2.18, 2.26)
  panel.lineTo(-2.18, 2.26)
  panel.closePath()
  const hole = new T.Path()
  hole.absarc(0, 0, 1.91, 0, tau, true)
  panel.holes.push(hole)
  mesh(new T.ShapeGeometry(panel, 96), mat('#743123', grain), cx, cy, -3.94)
  for (let [r, t, m] of [
    [1.94, 0.135, black],
    [1.825, 0.025, brass],
    [2.09, 0.012, brass],
  ] as const)
    mesh(new T.TorusGeometry(r, t, 12, 128), m, cx, cy, -3.91)
  for (let x of [-3.18, 1.18, 4.05]) box(black, x, 2.1, -3.9, 0.19, 4.3, 0.24)
  box(oak, 0, 4, -3.9, 10, 0.45, 0.25)
  box(brass, 0, 3.79, -3.76, 10, 0.018, 0.02)
  for (let i = 0; i < 14; i++)
    box(oak, 0, -0.07, -4.12 - i * 0.21, 10, 0.12, 0.203)
  for (let i = -20; i <= 20; i++) {
    const x = i * 0.245
    box(black, x, 0.45, -6.88, i % 5 === 0 ? 0.106 : 0.033, 0.91, 0.07)
  }
  for (let y of [0.14, 0.82, 0.95]) box(oak, 0, y, -6.88, 10, 0.085, 0.14)
  for (let x of [-4.9, 4.9]) {
    box(oak, x, 0.92, -5.42, 0.13, 0.14, 3)
    for (let i = 0; i < 12; i++)
      box(black, x, 0.45, -4 - i * 0.25, 0.07, 0.9, 0.07)
  }
  // Bed with layered linen and a seigaiha runner
  shadow(-2.63, 0.009, 0.64, 10, 8)
  shadow(-0.7, 0.01, 0.64, 2.3, 6.8)
  shadow(1.15, 0.009, -3.28, 2.3, 1.95)
  shadow(4.42, 0.012, -2.46, 2, 2)
  shadow(2.94, 0.699, 0.3, 2.52, 2)
  shadow(3.66, 0.701, 0.38, 0.93, 0.92)
  shadow(2.87, 0.738, 0.24, 1.14, 0.94)
  for (let z of [-0.09, 0.63]) shadow(2.52, 0.74, z, 0.54, 0.5)
  const artwork = mat('#ffffff', scroll())
  box(black, 0, 2.23, 4.71, 1.97, 2.78, 0.08)
  box(gold, 0, 2.23, 4.64, 1.89, 2.7, 0.06)
  mesh(new T.PlaneGeometry(1.85, 2.66), artwork, 0, 2.23, 4.59).rotation.y =
    Math.PI
  box(oak, 0, 0.4, 4.64, 3.64, 0.8, 0.52, 0.04)
  for (let x of [-1.46, 1.46]) lamp(x, 1.16, 4.61, 0.17, 0.57)

  box(black, -2.78, 0.17, 0.65, 4.28, 0.32, 3.32, 0.065)
  box(cedar, -2.78, 0.345, 0.65, 4.45, 0.14, 3.52, 0.05)
  box(gold, -2.78, 0.36, 0.65, 4.46, 0.02, 3.53)
  box(ivory, -2.79, 0.57, 0.65, 4.05, 0.43, 3.11, 0.18)
  box(ivory, -2.32, 0.79, 0.65, 3.24, 0.33, 3.25, 0.16)
  box(ivory, -3.57, 0.922, 0.65, 0.55, 0.18, 3.26, 0.09)
  box(oak, -4.73, 0.92, 0.65, 0.18, 1.53, 3.68, 0.08)
  box(navy, -4.59, 1, 0.65, 0.14, 1.18, 3.45, 0.07)
  for (let z of [-0.13, 1.43]) {
    box(ivory, -4.23, 1.12, z, 0.77, 0.34, 1.43, 0.165).rotation.z = -0.76
    box(rust, -3.88, 1.11, z, 0.42, 0.3, 1.16, 0.14).rotation.z = -0.45
  }
  const pattern = waves()
  pattern.repeat.set(2, 5)
  const throwM = mat('#ffffff', pattern)
  box(throwM, -1.43, 0.966, 0.65, 1.04, 0.075, 3.32, 0.035)
  for (let z of [-1, 2.3]) box(throwM, -1.43, 0.744, z, 1.04, 0.48, 0.048, 0.02)
  for (let x of [-1.91, -0.95]) box(gold, x, 1.006, 0.65, 0.03, 0.012, 3.3)
  for (let z of [-1.68, 2.99]) {
    box(oak, -4.26, 0.319, z, 1.14, 0.63, 1.01, 0.04)
    box(gold, -4.26, 0.61, z, 1.15, 0.024, 1.02)
    lamp(-4.25, 1.105, z, 0.26, 0.78)
  }
  lamp(-3.62, 3.02, -2.95, 0.35, 0.88, true)
  lamp(3.64, 3.05, -3.28, 0.32, 0.82, true)
  lamp(3.72, 3.25, 3.55, 0.36, 0.94, true)
  // Tea setting
  const rug = mat('#bd8957', cloth)
  box(navy, 2.86, 0.018, 0.3, 3.74, 0.035, 4.3)
  box(rug, 2.86, 0.038, 0.3, 3.59, 0.012, 4.15)
  for (let z of [-1.2, 1.8]) {
    shadow(2.95, 0.048, z, 2.6, 1.8)
    box(navy, 2.95, 0.19, z, 1.37, 0.29, 0.88, 0.14)
    box(rust, 2.95, 0.3, z, 1.32, 0.12, 0.82, 0.06)
  }
  shadow(2.9, 0.05, 0.3, 3.85, 3.21)
  cyl(black, 2.9, 0.31, 0.3, 0.62, 0.52, 0.54)
  cyl(gold, 2.9, 0.56, 0.3, 1.16, 0.06)
  cyl(oak, 2.9, 0.635, 0.3, 1.18, 0.12)
  cyl(black, 2.75, 0.71, 0.26, 0.65, 0.044)
  ball(navy, 2.87, 0.92, 0.24, 0.23, 0.23, 0.23)
  cyl(gold, 2.87, 1.11, 0.24, 0.14, 0.05)
  ball(black, 2.87, 1.16, 0.24, 0.05)
  rod(navy, new V(2.74, 0.88, 0.24), new V(2.49, 1.09, 0.24), 0.104, 0.045)
  mesh(new T.TorusGeometry(0.195, 0.021, 8, 32), black, 2.87, 1.16, 0.24)
  for (let z of [-0.09, 0.63]) {
    cyl(ivory, 2.52, 0.821, z, 0.115, 0.17, 0.079)
    cyl(oak, 2.52, 0.909, z, 0.103, 0.005)
  }
  lamp(3.66, 1.07, 0.38, 0.18, 0.6)
  // Potted maple
  const leafM = ['#ec4616', '#ff7b1f', '#af1618', '#ffac24'].map((v) => mat(v))
  function maple(x: number, z: number, s: number, dir: number) {
    const point = (a: number, b: number, d: number) =>
      new V(x + dir * a * s, b * s, z + d * s)
    const trunk = point(0.12, 1.76, 0)
    rod(black, point(0, 0, 0), point(-0.12, 1, 0), 0.115 * s, 0.09 * s)
    rod(black, point(-0.12, 1, 0), trunk, 0.093 * s, 0.075 * s)
    for (let j = 0; j < 11; j++) {
      const end = point(
        rand() * 2.6 - 0.75,
        1.8 + rand() * 1.85,
        rand() * 1.5 - 0.75,
      )
      const mid = trunk.clone().lerp(end, 0.57)
      mid.y -= 0.15 * s
      rod(black, trunk, mid, 0.052 * s, 0.029 * s)
      rod(black, mid, end, 0.03 * s, 0.01 * s)
      for (let k = 0; k < 74; k++) {
        let o = mesh(
          new T.OctahedronGeometry(1),
          leafM[Math.floor(rand() * 4)],
          end.x + (rand() - 0.5) * 1.14 * s,
          end.y + (rand() - 0.5) * 0.55 * s,
          end.z + (rand() - 0.5) * s,
        )
        o.scale.set(0.131 * s, 0.022 * s, 0.067 * s)
        o.rotation.set(rand(), rand() * 6, rand() * 1.6 - 0.8)
      }
    }
  }
  maple(-4.25, -6.39, 0.94, 1)
  maple(4.88, -6.25, 1.05, -1)
  cyl(navy, 4.42, 0.38, -2.46, 0.38, 0.76, 0.21)
  cyl(gold, 4.42, 0.72, -2.46, 0.387, 0.032)
  maple(4.42, -2.46, 0.62, -1)
  // Lacquer control pedestal
  box(oak, 1.15, 0.54, -3.28, 0.59, 1.08, 0.62, 0.045)
  box(gold, 1.15, 1.085, -3.28, 0.62, 0.05, 0.65)
  cyl(black, 1.15, 1.144, -3.28, 0.199, 0.088)
  const button = ball(
    flat('#ff2010'),
    1.15,
    1.2,
    -3.28,
    0.153,
    0.105,
    0.153,
    scene,
  )
  sprite(1.15, 1.28, -3.23, 0.65, '#ff1000', 0.7)
  box(gold, 1.17, 1.65, -3.75, 0.17, 0.3, 0.05)
  const toggle = mesh(
    new T.BoxGeometry(0.112, 0.18, 0.07),
    bulb,
    1.17,
    1.65,
    -3.69,
    scene,
  )
  // Merge the static architecture by finish to keep draw calls low.
  const groups = new Map<M, T.BufferGeometry[]>()
  for (const child of [...root.children] as T.Mesh<T.BufferGeometry, M>[]) {
    child.updateMatrix()
    const g = child.geometry.index
      ? child.geometry.toNonIndexed()
      : child.geometry
    g.applyMatrix4(child.matrix)
    if (!groups.has(child.material)) groups.set(child.material, [])
    groups.get(child.material)!.push(g)
  }
  root.clear()
  for (const [m, geos] of groups) mesh(mergeGeometries(geos), m, 0, 0, 0)
  groups.clear()
  const lanternFinish = flat('#ffad47')
  const floats = Array.from({ length: 48 }, () => {
    const x = (rand() - 0.5) * 38,
      y = 0.5 + rand() * 8,
      z = -10 - rand() * 22
    const s = 0.07 + rand() * 0.105
    const lantern = mesh(
      new T.CylinderGeometry(s, s * 0.79, s * 1.64, 8),
      lanternFinish,
      x,
      y,
      z,
      scene,
    )
    return { lantern, y, shine: sprite(x, y, z, s * 6, '#ff7e28', 0.84) }
  })
  const fish = new T.Group()
  scene.add(fish)
  const orange = flat('#ff5326'),
    pearl = flat('#fff2c2')
  ball(pearl, 0, 0, 0, 1.53, 0.47, 0.49, fish)
  for (const [x, y, z, r] of [
    [0.94, 0.19, 0.11, 0.285],
    [0.1, 0.21, 0.17, 0.34],
    [-0.5, 0.01, 0.24, 0.27],
    [0.5, -0.05, -0.3, 0.24],
  ]) {
    ball(orange, x, y, z, r, r * 0.85, r, fish)
  }
  for (const sign of [-1, 1]) {
    ball(black, 1.14, 0.07, sign * 0.32, 0.06, 0.06, 0.06, fish)
    ball(orange, -1.62, sign * 0.23, 0, 0.68, 0.19, 0.08, fish).rotation.z =
      -sign * 0.53
    ball(pearl, 0.13, -0.14, sign * 0.6, 0.55, 0.065, 0.235, fish).rotation.y =
      sign * 0.62
  }
  ball(orange, -0.22, 0.4, 0, 0.69, 0.15, 0.035, fish)
  const tail = fish.children.filter((_, i) => i === 6 || i === 9)
  const sparks = new T.BufferGeometry()
  const count = 2304,
    coords = new Float32Array(count * 3),
    colors = new Float32Array(count * 3)
  const particles = Array.from({ length: count }, (_, i) => {
    const j = i % 12,
      t = rand() * tau,
      v = rand() * 3.2 + 0.6
    new T.Color(['#ffd55c', '#ff6448', '#95ffff', '#fff3bf'][j % 4]).toArray(
      colors,
      i * 3,
    )
    return [
      Math.sin(j * 17) * 8,
      3.3 + Math.cos(j * 9) * 1.6,
      -15 - (j % 5),
      t,
      v,
      j * 0.68,
    ]
  })
  sparks.setAttribute('position', new T.BufferAttribute(coords, 3))
  sparks.setAttribute('color', new T.BufferAttribute(colors, 3))
  const fireworks = new T.Points(
    sparks,
    new T.PointsMaterial({
      size: 0.093,
      vertexColors: true,
      blending: T.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  )
  fireworks.frustumCulled = false
  scene.add(fireworks)
  let yaw = 0,
    pitch = -0.045,
    drag = false,
    moved = 0,
    last = 0,
    party = -100,
    frame = 0
  const keys = new Set<string>()
  const pos = camera.position
  pos.set(0, 1.71, 4.08)
  const el = renderer.domElement
  function down(e: PointerEvent) {
    drag = true
    moved = 0
    el.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (!drag) return
    moved += Math.abs(e.movementX) + Math.abs(e.movementY)
    yaw -= e.movementX * 0.004
    pitch = T.MathUtils.clamp(pitch - e.movementY * 0.004, -1.39, 1.39)
  }
  function up(e: PointerEvent) {
    drag = false
    if (moved > 5) return
    const ray = new T.Raycaster()
    ray.setFromCamera(
      new T.Vector2(
        (2 * e.clientX) / innerWidth - 1,
        1 - (2 * e.clientY) / innerHeight,
      ),
      camera,
    )
    const hit = ray.intersectObjects([toggle, button, root])[0]
    if (hit?.object === toggle) onLight()
    if (hit?.object === button) onParty()
  }
  function key(e: KeyboardEvent) {
    if (!(e.target instanceof HTMLInputElement)) keys.add(e.code)
  }
  function release(e: KeyboardEvent) {
    keys.delete(e.code)
  }
  function blur() {
    keys.clear()
    drag = false
  }
  el.onpointerdown = down
  el.onpointermove = move
  el.onpointerup = up
  window.addEventListener('keydown', key)
  window.addEventListener('keyup', release)
  window.addEventListener('blur', blur)
  function free(x: number, z: number) {
    return (
      Math.abs(x) < 4.61 &&
      z < (Math.abs(x) < 2 ? 4.13 : 4.4) &&
      z > -6.46 &&
      !(Math.abs(z + 3.92) < 0.27 && (x < 1.55 || x > 3.75)) &&
      !(x < -0.36 && z > -1.31 && z < 2.64) &&
      !(x < -3.45 && z > -2.44 && z < 3.8) &&
      !(x > 0.6 && x < 1.62 && z < -2.66 && z > -3.9) &&
      !(x > 3.52 && z < -1.8 && z > -3.2) &&
      !(Math.hypot(x - 2.9, z - 0.3) < 1.38) &&
      !(x > 2 && x < 3.91 && Math.abs(z - 0.3) < 2.1)
    )
  }
  let paused = false
  function tick(ms: number) {
    const t = ms * 0.001,
      dt = Math.min(0.05, t - last)
    last = t
    const k = (a: string, b = '') =>
      Number(!paused && (keys.has(a) || keys.has(b)))
    yaw += (k('ArrowLeft') - k('ArrowRight')) * dt * 1.5
    pitch = T.MathUtils.clamp(
      pitch + (k('PageUp') - k('PageDown')) * dt,
      -1.4,
      1.4,
    )
    const step = new V(
      k('KeyD') - k('KeyA'),
      0,
      k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp'),
    )
      .normalize()
      .applyAxisAngle(new V(0, 1, 0), yaw)
      .multiplyScalar(dt * 2.65)
    if (free(pos.x + step.x, pos.z)) pos.x += step.x
    if (free(pos.x, pos.z + step.z)) pos.z += step.z
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    floats.forEach(({ lantern, y, shine }, i) => {
      lantern.position.y = y + 0.38 * Math.sin(0.54 * t + i)
      shine.position.copy(lantern.position)
    })
    const p = t - party
    fireworks.visible = fish.visible = p >= 0 && p < 10
    if (fish.visible) {
      fish.position.set(
        -9 + p * 2,
        2.63 + 0.69 * Math.sin(p * 1.75),
        -7.9 + 2.37 * Math.sin(p * 0.64),
      )
      fish.rotation.set(0, -0.5 * Math.cos(p * 0.64), 0.39 * Math.cos(p * 1.75))
      for (const fin of tail) {
        fin.rotation.y = Math.sin(p * 5) * 0.48
        fin.position.z = Math.sin(p * 5) * 0.21
      }
      particles.forEach(([x, y, z, a, v, start], i) => {
        const f = p - start,
          r = v * (1 - Math.exp(-f * 1.54))
        coords[i * 3] = x + Math.cos(a) * r
        coords[i * 3 + 1] =
          f < 0 || f > 1.85 ? 150 : y + Math.sin(a) * r - f * f * 0.52
        coords[i * 3 + 2] = z
      })
      sparks.attributes.position.needsUpdate = true
    }
    renderer.render(scene, camera)
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
  return {
    pause(v: boolean) {
      paused = v
      blur()
    },
    light(v: boolean) {
      pool.visible = v
      ambient.intensity = v ? 1.12 : 0.28
      ambient.color.set(v ? '#ffe1c9' : '#627ad8')
      lights.forEach((l) => (l.visible = v))
      halos.forEach((s) => (s.visible = v))
      lightPaper.color.set(v ? '#ffbf66' : '#524048')
      paper.color.set(v ? '#ffac54' : '#574965')
      toggle.rotation.x = v ? 0.25 : -0.25
    },
    party() {
      party = performance.now() / 1000
    },
    dispose() {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', blur)
      scene.traverse((o) => {
        if (
          o instanceof T.Mesh ||
          o instanceof T.Points ||
          o instanceof T.Sprite
        ) {
          o.geometry.dispose()
          o.material.map?.dispose()
          o.material.dispose()
        }
      })
      renderer.dispose()
      el.remove()
    },
  }
}
