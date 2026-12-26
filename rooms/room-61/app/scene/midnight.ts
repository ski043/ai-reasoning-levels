import * as T from "three"
import {
  bake,
  constant,
  cord,
  Effects,
  fabric,
  group,
  mat,
  orb,
  paint,
  Parent,
  pi,
  randomSequence,
  tau,
  v,
} from "./craft"
import { star } from "./patterns"
import { Music } from "./music"

function whale(parent: Parent, fx: Effects) {
  const g = group(parent)
  const rnd = randomSequence(1984)
  const skin = paint(2048, 1024, (c, w, h) => {
    const grad = c.createLinearGradient(0, 0, 0, h)
    for (const [p, s] of [
      [0, "#ffcfa0"],
      [0.061, "#a7fcff"],
      [0.15, "#3eabc5"],
      [0.233, "#1e4786"],
      [0.326, "#1260a0"],
      [0.5, "#89faff"],
      [0.65, "#1260a0"],
      [0.763, "#1e4786"],
      [0.865, "#5bc7e2"],
      [0.945, "#a7fcff"],
      [1, "#ffcfa0"],
    ] as const)
      grad.addColorStop(p, s)
    c.fillStyle = grad
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 6500; i++) {
      c.fillStyle = i % 3 ? "#dbffe980" : "#fff4be"
      const x = rnd() * w,
        y = rnd() * h
      if (i % 37) c.fillRect(x, y, 1 + rnd() * 4, 1 + rnd() * 4)
      else star(c, x, y, 5 + rnd() * 16)
    }
    c.lineWidth = 3
    c.strokeStyle = "#ffea9f"
    for (let i = 0; i < 23; i++) {
      let x = rnd() * w,
        y = 300 + rnd() * 373
      c.beginPath()
      c.moveTo(x, y)
      for (let j = 0; j < 5; j++) {
        x += rnd() * 70
        y += rnd() * 94 - 47
        c.lineTo(x, y)
        c.fillStyle = "#fff4b4"
        c.fillRect(x - 4, y - 4, 8, 8)
      }
      c.stroke()
    }
  })
  const gold = mat(0xffebae, constant),
    teal = mat(0x59d5eb, constant),
    pearl = mat(0xd2f9f0, constant)
  const body = mat(0xffffff, constant, skin)
  const shape = new T.CatmullRomCurve3([
    v(-4, 0.11, 0.23),
    v(-3, 0.015, 0.262),
    v(-2, 0.046, 0.501),
    v(-1, 0.021, 0.78),
    v(0.23, 0.06, 1.078),
    v(1.27, 0.061, 1.19),
    v(2.37, 0.13, 1.039),
    v(3.22, 0.152, 0.754),
    v(3.68, 0.166, 0.335),
    v(3.73, 0.161, 0.003),
  ])
  // Along the spine y is the centreline and z is the local radius.
  function hull(u: number, t: number, offset = 0) {
    const p = shape.getPointAt(u),
      a = t * tau
    return v(p.x, p.y - Math.cos(a) * (p.z + offset), Math.sin(a) * (p.z + offset) * 0.87)
  }
  fabric(g, body, 96, 56, (u, t) => hull(u, t))
  for (const sign of [-1, 1]) {
    function stripe(start: number, p: number, curve: number, color = gold, r = 0.019) {
      cord(
        g,
        color,
        Array.from({ length: 34 }, (_, i) =>
          hull(
            start + ((1 - start) * i) / 33,
            sign * (p + curve * Math.sin((i / 33) * pi) + 0.065 * (i / 33) ** 3),
            0.015,
          ),
        ),
        r,
        42,
      )
    }
    stripe(0.012, 0.159, -0.073)
    stripe(0.02, 0.432, 0.014, pearl, 0.012)
    for (let j = 0; j < 7; j++) stripe(0.41, 0.021 + j * 0.021, -0.014, mat(0x488ba4, constant), 0.008)
    stripe(0.737, 0.177, -0.015, mat(0x123558, constant), 0.027)
    const eye = hull(0.763, 0.216 * sign)
    orb(g, gold, eye.x, eye.y, eye.z, 0.155, 0.148, 0.106)
    orb(g, mat(0x121839, constant), eye.x + 0.016, eye.y, eye.z + sign * 0.045, 0.12, 0.113, 0.098)
    orb(g, pearl, eye.x + 0.063, eye.y + 0.036, eye.z + sign * 0.132, 0.035)
    fx.glow(g, eye.x, eye.y, eye.z + sign * 0.13, 0.7, 0x67cfff, 0.53, false)
    const wing = (u: number, t: number) => {
      const width = Math.sin(pi * (u * 0.94 + 0.06)) ** 0.7
      return v(
        1.33 - u * 2.47 + t * width * 0.8,
        -0.39 - 0.88 * u - 0.36 * Math.sin(u * pi) + 0.11 * t,
        0.78 * sign + sign * (u * 2.03 + Math.sin(u * pi) * 0.56 - 0.14 * t),
      )
    }
    fabric(g, body, 40, 14, wing)
    const tail = (u: number, t: number) =>
      v(
        -3.78 - u * 1.06 + Math.sin(u * pi) * 0.47 - t * 0.9 * Math.sin((u + 0.103) * pi * 0.906),
        0.19 + u * 0.59 + 0.08 * t,
        sign * u * 1.61,
      )
    fabric(g, body, 34, 12, tail)
    for (const t of [0, 1]) {
      cord(
        g,
        t ? gold : teal,
        Array.from({ length: 20 }, (_, i) => wing(i / 19, t)),
        0.026,
      )
      cord(
        g,
        t ? gold : teal,
        Array.from({ length: 20 }, (_, i) => tail(i / 19, t)),
        0.025,
      )
    }
  }
  fabric(g, teal, 18, 3, (u, t) =>
    v(-0.56 - u * 1.09, 0.68 + t * (0.18 + 0.52 * Math.sin(u * pi)) - 0.14 * u, 0.036 * Math.sin(u * pi)),
  )
  bake(g, { value: 1 })
  const clock = { value: 0 }
  // Articulate the tail progressively along the body, keeping the eyes,
  // pleats, fins, and the luminous markings attached to the same surface.
  g.traverse((obj) => {
    if (!(obj instanceof T.Mesh)) return
    const material = obj.material as T.ShaderMaterial
    material.uniforms.swim = clock
    material.vertexShader =
      "uniform float swim;\n" +
      material.vertexShader.replace(
        "p=(modelMatrix*vec4(position,1.)).xyz;",
        `
      vec3 q=position;
      float tail=1.-smoothstep(-4.,1.5,q.x);
      q.y+=.77*tail*sin(swim*2.25+q.x*.74);
      q.z+=.19*tail*cos(swim*2.25+q.x*.74);
      q.y+=max(abs(q.z)-1.,0.)*.37*cos(swim*2.);
      p=(modelMatrix*vec4(q,1.)).xyz;`,
      )
  })
  fx.glow(g, 0, 0, -0.3, 13, 0x4fefff, 0.38, false)
  fx.glow(g, -3, 0.1, 0.21, 4, 0x3feeff, 0.32, false)
  return (t: number) => {
    clock.value = t
    g.position.set((t - 5.75) * 2.47, 4.31 + Math.sin(t * 0.88) * 0.65, -15.6 + Math.cos(t * 0.9) * 1.28)
    g.rotation.set(0.31 * Math.sin(t * 1.23), 0.25 * Math.cos(t * 0.9), 0.19 * Math.cos(t * 0.88))
  }
}

function fireworks(root: Parent, music: Music) {
  const rnd = randomSequence(731)
  const particles: number[] = [],
    direction: number[] = [],
    phase: number[] = [],
    shade: number[] = []
  const show = [
    [-4.3, 5.8, -26, 0.64, 0],
    [10, 6.5, -24, 1.11, 1],
    [-12, 6, -29, 1.46, 2],
    [0.5, 7.3, -27, 2.24, 3],
    [-8, 6, -20, 3.13, 1],
    [6.8, 5, -23, 3.62, 0],
    [-1, 6.8, -31, 4.06, 2],
    [11, 5.9, -21, 5.16, 3],
    [-13, 6.4, -23, 5.46, 0],
    [4.6, 8, -29, 6.47, 1],
    [-6, 6.6, -27, 7.4, 2],
    [8.3, 6, -20, 7.67, 0],
    [0, 6.9, -21, 8.44, 0],
    [-9, 7.77, -26, 8.64, 1],
    [11, 8.08, -24, 8.92, 2],
    [-3, 5.44, -23, 9.13, 3],
    [4, 6.9, -22, 9.46, 0],
  ]
  const colors = [
    [1, 0.57, 0.13],
    [1, 0.16, 0.37],
    [0.17, 0.72, 1],
    [0.66, 0.38, 1],
  ]
  for (const [x, y, z, time, color] of show) {
    for (let i = 0; i < 136; i++) {
      const a = tau * rnd(),
        d = 2 * rnd() - 1,
        f = Math.sqrt(1 - d * d)
      const size = 1.6 + 1.82 * rnd()
      const delay = rnd() * 0.052,
        lifetime = 0.93 + rnd() * 0.87
      for (let j = 0; j < 12; j++) {
        particles.push(x, y, z)
        direction.push(size * f * Math.cos(a), size * d, size * f * Math.sin(a))
        phase.push(time + delay, j / 12, lifetime)
        shade.push(...(i % 6 === 0 ? colors[0] : colors[color]))
      }
    }
  }
  const geo = new T.BufferGeometry()
  for (const [key, data] of Object.entries({ position: particles, direction, phase, shade }))
    geo.setAttribute(key, new T.Float32BufferAttribute(data, 3))
  const time = { value: 0 }
  const material = new T.ShaderMaterial({
    uniforms: { time },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `uniform float time;attribute vec3 direction,phase,shade;varying vec3 light;
      void main(){
        float age=time-phase.x;
        float t=max(age-phase.y*.27,0.);
        vec3 p=position+direction*(1.-exp(-2.8*t));
        p.y-=t*t*1.36;
        light=shade*pow(1.-phase.y,1.24)*(1.-smoothstep(phase.z*.47,phase.z,age));
        light+=vec3(.37,.35,.21)*max(0.,.18-phase.y)*5.;
        if(age<0.||age>phase.z)light=vec3(0.);
        if(age<0. && age>-.6 && phase.y==0.){
          p.y+=age*13.;light=vec3(.29,.14,.026);
        }
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        gl_PointSize=(2.1+5.2*(1.-phase.y))*30./gl_Position.w;
      }`,
    fragmentShader: `varying vec3 light;void main(){
      float a=max(0.,1.-length(gl_PointCoord-.5)*2.);
      gl_FragColor=vec4(light*a*a,1.);
    }`,
  })
  const sparkle = new T.Points(geo, material)
  sparkle.frustumCulled = false
  root.add(sparkle)
  return (t: number) => {
    if (time.value < t) for (const burst of show) if (burst[3] > time.value && t >= burst[3]) music.boom()
    time.value = t
  }
}

function shower(parent: Parent, camera: T.Camera) {
  const rnd = randomSequence(186)
  const mesh = new T.InstancedMesh(
    new T.PlaneGeometry(0.032, 0.084),
    new T.MeshBasicMaterial({ side: T.DoubleSide }),
    680,
  )
  const bits = Array.from({ length: mesh.count }, (_, i) => {
    mesh.setColorAt(i, new T.Color([0xffd47c, 0xefa542, 0x82edf5, 0xfff3ad, 0xe25937][i % 5]))
    return {
      x: rnd() * 10 - 5,
      y: rnd() * 5,
      z: rnd() * 11.9 - 5.9,
      phase: rnd() * 8,
      speed: 0.61 + rnd() * 0.43,
    }
  })
  mesh.frustumCulled = false
  parent.add(mesh)
  const obj = new T.Object3D()
  return (t: number) => {
    bits.forEach((b, i) => {
      const y = b.y + 4.4 - t * b.speed
      obj.position.set(b.x + 0.4 * Math.cos(t * 2 + b.phase), y, b.z + 0.23 * Math.sin(t * 2.45 + b.phase))
      obj.rotation.set(b.phase + t * 4, t * 2.32, b.phase + t * 2.42)
      obj.scale.setScalar(
        y > 0.06 && y < 4.4
          ? Math.min(1, (11.4 - t) * 1.35, obj.position.distanceTo(camera.position) * 0.82)
          : 0,
      )
      obj.updateMatrix()
      mesh.setMatrixAt(i, obj.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
  }
}

export function midnight(scene: Parent, fx: Effects, music: Music, camera: T.Camera) {
  const show = group(scene)
  const swim = whale(show, fx),
    burst = fireworks(show, music),
    confetti = shower(show, camera)
  show.visible = false
  return (age: number) => {
    show.visible = age >= 0 && age < 11.4
    if (show.visible) {
      swim(age)
      burst(age)
      confetti(age)
    }
  }
}
