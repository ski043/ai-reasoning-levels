import * as T from "three"
import {
  Effects,
  Parent,
  bake,
  box,
  constant,
  group,
  mat,
  orb,
  paint,
  pi,
  put,
  randomSequence,
  ring,
  rod,
  tau,
  v,
  piece,
} from "./craft"
import { star } from "./patterns"

function firmament(scene: Parent) {
  const random = randomSequence(1285)
  const sky = paint(4096, 2048, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, h * 0.04, 0, h * 0.7)
    for (const [i, c] of [
      [0, "#080c29"],
      [0.35, "#0a1640"],
      [0.47, "#142963"],
      [0.575, "#183671"],
      [0.645, "#474a8c"],
      [0.71, "#d07e92"],
      [0.78, "#f6ad77"],
      [1, "#131938"],
    ] as const)
      grad.addColorStop(i, c)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 5300; i++) {
      const x = random() * w,
        y = random() * (h * 0.498),
        s = random() ** 4 * 1.75 + 0.33
      ctx.fillStyle = `rgba(255,249,224,${random() * 0.8 + 0.2})`
      if (i % 26 === 0) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, s * 7)
        g.addColorStop(0, "#fffbc8ba")
        g.addColorStop(1, "#addfff00")
        ctx.fillStyle = g
        ctx.fillRect(x - s * 7, y - s * 7, s * 14, s * 14)
        ctx.fillStyle = "#ffeac3"
        star(ctx, x, y, s * 3.7)
      }
      ctx.beginPath()
      ctx.arc(x, y, s, 0, tau)
      ctx.fill()
    }
    // Wisps of twilight cloud, painted from overlapping translucent streaks.
    for (let i = 0; i < 95; i++) {
      const x = random() * w,
        y = 835 + random() * 245
      ctx.fillStyle = "rgba(251,168,184,0.043)"
      for (let j = 0; j < 18; j++) {
        ctx.beginPath()
        ctx.ellipse(x + random() * 145, y + random() * 8, random() * 100, random() * 6, -0.055, 0, tau)
        ctx.fill()
      }
    }
  })
  sky.wrapS = T.RepeatWrapping
  const moon = paint(512, 512, (c) => {
    c.fillStyle = "#fff8d7"
    c.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 80; i++) {
      const x = random() * 512,
        y = random() * 512
      for (let j = 0; j < 18; j++) {
        c.fillStyle = `rgba(219,167,97,${random() * 0.082})`
        c.beginPath()
        c.arc(x + random() * 85, y + random() * 80, random() * 20, 0, tau)
        c.fill()
      }
    }
  })
  const sphere = new T.Mesh(
    new T.SphereGeometry(250, 56, 36),
    new T.ShaderMaterial({
      uniforms: { sky: { value: sky }, moon: { value: moon } },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}`,
      fragmentShader: `uniform sampler2D sky,moon;varying vec3 dir;
      void main(){
        vec3 d=normalize(dir);
        float a=atan(d.x,-d.z);
        float h=asin(d.y);
        vec3 color=texture2D(sky,vec2(.48+a*.53,.5+h*.67)).rgb;
        vec2 xy=vec2(a-.039,h-.174);
        float dist=length(xy);
        color+=vec3(.6,.52,.35)*exp(-dist*11.)+vec3(.27,.29,.30)*exp(-dist*4.);
        color+=vec3(.28,.23,.15)*exp(-abs(dist-.089)*45.);
        vec3 m=texture2D(moon,xy*5.55+.5).rgb;
        color=mix(color,m,1.-smoothstep(.088,.089,dist));
        gl_FragColor=vec4(color,1.);
      }`,
    }),
  )
  sphere.renderOrder = -10
  scene.add(sphere)
}

function metropolis(scene: Parent, fx: Effects) {
  const rand = randomSequence(726)
  const towers = group(scene)
  const towerMap = paint(1024, 2048, (c, w, h) => {
    c.fillStyle = "#11132b"
    c.fillRect(0, 0, w, h)
    for (let j = 0; j < 64; j++)
      for (let i = 0; i < 32; i++) {
        const x = 32 * i,
          y = j * 32
        c.fillStyle = "#282543"
        c.fillRect(x, y, 3, 32)
        c.fillStyle =
          rand() < 0.56 ? "#161c38" : rand() < 0.36 ? "#ffda88" : rand() < 0.72 ? "#c47a55" : "#92b8e6"
        c.fillRect(x + 9, y + 7, 15, 15)
        c.fillStyle = "#19193077"
        c.fillRect(x + 15, y + 7, 2, 16)
      }
    for (let i = 0; i < 32; i++) {
      c.fillStyle = `rgba(6,8,27,${rand() * 0.39})`
      c.fillRect(i * 32, 0, 32, h)
    }
  })
  towerMap.wrapS = towerMap.wrapT = T.RepeatWrapping
  const vertices: number[] = [],
    uvs: number[] = [],
    roofs: number[] = [],
    facets: number[] = []
  function block(x: number, z: number, y: number, w: number, h: number) {
    const k = vertices.length / 3
    const u = rand(),
      t = rand()
    for (let i = 0; i < 4; i++) {
      const a = i * pi * 0.5
      for (let j = 0; j < 4; j++) {
        const dx = (j === 0 || j === 3 ? -0.5 : 0.5) * w,
          dy = j >= 2 ? 0 : -h
        vertices.push(
          x + dx * Math.cos(a) + w * 0.5 * Math.sin(a),
          y + dy,
          z - dx * Math.sin(a) + w * 0.5 * Math.cos(a),
        )
        uvs.push(u + (dx + w * 0.5) * 0.087, t + dy * 0.0435)
        roofs.push(i % 2 ? 0.62 : 1)
      }
      const o = k + i * 4
      facets.push(o, o + 1, o + 2, o, o + 2, o + 3)
    }
    facets.push(k + 2, k + 6, k + 10, k + 2, k + 10, k + 14)
  }
  const lit = mat(0xffd788, constant),
    dim = mat(0xeba76a, constant),
    dark = mat(0x222038, constant)
  function tower(x: number, z: number, top: number, w: number, crown: boolean) {
    block(x, z, top, w, top + 57)
    if (crown) {
      for (let j = 0; j < 4; j++) {
        const y = top + j * w * 0.24,
          r = w * (1 - j * 0.183)
        block(x, z, y + 0.24 * w, r, 0.24 * w)
        box(towers, j < 2 ? dim : lit, x, y + 0.21 * w, z, r * 1.02, 0.046 * w, r * 1.02)
        for (let i = -1; i <= 1; i++)
          box(towers, dim, x + i * r * 0.28, y + 0.115 * w, z + r * 0.507, 0.025 * w, 0.23 * w, 0.01)
      }
      rod(towers, dark, v(x, top + w * 0.96, z), v(x, top + 1.7 * w, z), w * 0.2, 0.012)
      rod(towers, lit, v(x, top + w * 1.1, z), v(x, top + 1.86 * w, z), 0.029)
      orb(towers, lit, x, top + 1.86 * w, z, 0.075)
      if (z > -48) fx.glow(towers, x, top + w * 0.76, z + 0.55 * w, 2 * w, 0xffaa46, 0.45, false)
    } else if (rand() < 0.35) {
      box(towers, dim, x, top - 0.06, z, w * 1.005, 0.044, w * 1.005)
    }
  }
  for (let j = 0; j < 9; j++) {
    const z = -101 + j * 10.25
    for (let x = -113; x < 115;) {
      const w = 1 + rand() * 3.5
      x += w + 0.3 + rand() * 1.4
      const y = j < 5 ? -2 + rand() * 6 : -11 + rand() * 10
      tower(x, z - rand() * 5, y, w, j >= 4 && rand() < 0.11)
    }
  }
  tower(-12, -28, 1.12, 2.24, true)
  tower(10, -25, 1, 1.74, true)
  tower(5.6, -43, -0.9, 2.18, true)
  for (const sign of [-1, 1])
    for (let i = 0; i < 82; i++)
      tower(sign * (11 + rand() * 50), -14 + rand() * 25, -12 + rand() * 15, 1 + rand() * 2, i % 13 === 0)
  bake(towers, { value: 1 })
  const geo = new T.BufferGeometry()
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3))
  geo.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2))
  geo.setAttribute("side", new T.Float32BufferAttribute(roofs, 1))
  geo.setIndex(facets)
  scene.add(
    new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms: { image: { value: towerMap } },
        side: T.DoubleSide,
        vertexShader: `attribute float side;varying vec2 tex; varying vec3 p;varying float tint;
      void main(){tex=uv;tint=side;p=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform sampler2D image;varying vec2 tex; varying vec3 p;varying float tint;
      void main(){
        float fade=smoothstep(16.,115.,length(p.xz-cameraPosition.xz));
        vec3 col=texture2D(image,tex).rgb*tint*1.15;
        col=mix(col,vec3(.55,.39,.56),fade*.79);
        col=mix(col,vec3(.15,.14,.28),smoothstep(2.,35.,-p.y));
        gl_FragColor=vec4(col,1.);
      }`,
      }),
    ),
  )
  const cloud = paint(512, 256, (c) => {
    for (let i = 0; i < 135; i++) {
      const x = 50 + rand() * 410,
        y = 100 + rand() * 42 + Math.abs(x - 256) * 0.18,
        r = (24 + rand() * 83) * (1 - Math.abs(x - 256) / 360)
      const g = c.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, "#b9aeeca1")
      g.addColorStop(0.64, "#c6abe645")
      g.addColorStop(1, "#8278cf00")
      c.fillStyle = g
      c.fillRect(x - r, y - r, r * 2, r * 2)
    }
  })
  const clouds: T.Sprite[] = []
  for (let i = 0; i < 80; i++) {
    const x = rand() * 126 - 63,
      z = -rand() * 43 - 8
    const sprite = put(
      scene,
      new T.Sprite(
        new T.SpriteMaterial({
          map: cloud,
          transparent: true,
          opacity: 0.16 + rand() * 0.48,
          depthWrite: false,
          color: i % 3 ? 0xd6bbee : 0xfdc0a0,
        }),
      ),
      x,
      -5 - rand() * 8,
      z,
    )
    sprite.scale.set(24, 9, 1)
    clouds.push(sprite)
  }
  return clouds
}
function airship(root: Parent, fx: Effects, x: number, y: number, z: number, size: number) {
  const ship = group(root, x, y, z, -0.24)
  ship.scale.setScalar(size)
  const leather = mat(0x211c30, constant),
    gold = mat(0xfbc066, constant),
    lit = mat(0xfff0b1, constant)
  const canvas = paint(1024, 512, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h)
    for (const [p, s] of [
      [0, "#fff3ca"],
      [0.2, "#f8bf79"],
      [0.48, "#c4794a"],
      [0.68, "#79444a"],
      [1, "#241c34"],
    ] as const)
      g.addColorStop(p, s)
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    for (let j = 0; j < 20; j++) {
      c.fillStyle = "#311f329e"
      c.fillRect(0, (j * h) / 20, w, 2.3)
      c.fillStyle = "#ffd69a8f"
      c.fillRect(0, (j * h) / 20 + 2, w, 2)
    }
    for (let i = 0; i < 32; i++) {
      c.fillStyle = i % 8 === 0 ? "#331e2f" : "#fff2bf80"
      c.fillRect(i * 32, 0, i % 8 === 0 ? 6 : 1, h)
    }
  })
  orb(ship, mat(0xffffff, constant, canvas), 0, 0, 0, 3.68, 1.01, 1.01, 48)
  for (const x of [-2.96, -2.8, 1.98, 2.12, 3.45]) {
    ring(ship, leather, x, 0, 0, Math.sqrt(1 - (x * x) / 3.68 ** 2) + 0.004, 0.035, false).rotation.y = pi / 2
  }
  for (let i = 0; i < 4; i++) {
    const fin = group(ship, -2.75)
    fin.rotation.x = pi * 0.5 * i
    const shape = new T.Shape()
    shape.moveTo(-1.26, 0.18)
    shape.lineTo(-1.22, 1.16)
    shape.lineTo(-0.62, 1.16)
    shape.lineTo(0.43, 0.5)
    piece(fin, new T.ExtrudeGeometry(shape, { depth: 0.045, bevelEnabled: false }), leather)
    box(fin, gold, -0.97, 1.06, 0.022, 0.52, 0.047, 0.061)
  }
  box(ship, leather, 0.1, -1.05, 0, 2.7, 0.47, 0.62, 0.17)
  box(ship, gold, 0.1, -1.28, 0, 2.46, 0.048, 0.52)
  for (let i = 0; i < 13; i++) box(ship, lit, -1 + i * 0.18, -1.064, 0.31, 0.112, 0.138, 0.042)
  for (let i = 0; i < 19; i++) {
    const x = -2.7 + i * 0.3
    orb(ship, lit, x, -0.55, Math.sqrt(Math.max(0.07, 0.73 - (x / 3.68) ** 2)), 0.044, 0.044, 0.044, 8)
  }
  orb(ship, lit, 3.7, 0, 0, 0.1)
  fx.glow(ship, 3.71, 0, 0, 1.56, 0xffc880, 0.76, false)
  fx.glow(ship, 0.25, -1.17, 0.4, 2.2, 0xff8a39, 0.38, false)
  bake(ship, { value: 1 })
  return ship
}
export function outside(scene: Parent, fx: Effects) {
  firmament(scene)
  const clouds = metropolis(scene, fx)
  const cloudOrigins = clouds.map((c) => c.position.x)
  const ships = [
    airship(scene, fx, -4.62, 6.45, -28, 0.846),
    airship(scene, fx, 22, 10, -57, 0.92),
    airship(scene, fx, -35, 9, -39, 0.68),
  ]
  const start = ships.map((s) => s.position.clone())
  return (t: number) => {
    ships.forEach((obj, i) => {
      obj.position.y = start[i].y + Math.sin(t * 0.43 + i) * 0.19
      obj.position.x = ((start[i].x + 55 + t * (0.334 - i * 0.083)) % 110) - 55
      obj.rotation.z = 0.035 * Math.cos(t * 0.41 + i)
    })
    clouds.forEach((c, i) => (c.position.x = cloudOrigins[i] + 5 * Math.sin(t * (0.01 + 0.005 * (i % 6)))))
  }
}
