import * as T from "three"
import { routeTo, valid } from "./walk"
import { midnight } from "./midnight"
import { Music } from "./music"
import { Effects, bake, group, selectDetail, v } from "./craft"
import { outside } from "./sky"
import { shell } from "./suite"
import { clock, controls, plinth, redPosition } from "./objects"

export type Action = "lights" | "midnight" | "sound" | "book" | "balcony" | "suite"
export type Controls = {
  action: (name: Action) => void
  pause: (paused: boolean) => void
  destroy: () => void
}
type Events = {
  state: (key: "lights" | "outdoors" | "sound" | "show", value: boolean) => void
  book: () => void
  hover: (name: Action | null, x: number, y: number) => void
}

export function explore(canvas: HTMLCanvasElement, events: Events): Controls {
  const test = document.createElement("canvas").getContext("webgl2")
  const info = test?.getExtension("WEBGL_debug_renderer_info")
  const software = !!(
    test &&
    info &&
    /swiftshader|llvmpipe|software/i.test(test.getParameter(info.UNMASKED_RENDERER_WEBGL))
  )
  test?.getExtension("WEBGL_lose_context")?.loseContext()
  selectDetail(software)
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: !software,
    alpha: false,
    powerPreference: "high-performance",
  })
  const scene = new T.Scene()
  scene.background = new T.Color(0x182249)
  const camera = new T.PerspectiveCamera(61, 1, 0.035, 300)
  camera.rotation.order = "YXZ"
  const power = { value: 1 }
  const fx = new Effects()
  const room = group(scene)
  const sky = outside(scene, fx)
  shell(room, fx)
  const button = plinth(scene, fx)
  const { rocker, switchPos } = controls(scene, fx)
  const hands = clock(scene)
  bake(hands, power)
  bake(room, power)
  bake(rocker, power)
  bake(button, power)
  bake(scene, power)
  const music = new Music()
  const show = midnight(scene, fx, music, camera)
  let celebrating = false,
    framing = false
  const start = v(0.45, 1.63, 4.93)
  let yaw = 0.093,
    pitch = -0.044
  camera.position.copy(start)
  camera.rotation.set(pitch, yaw, 0)
  let down = false,
    drag = false,
    paused = false,
    outdoors = false,
    lights = true,
    sound = false
  let px = 0,
    py = 0,
    x0 = 0,
    y0 = 0
  const keys = new Set<string>()
  const ray = new T.Raycaster()
  const picks: { action: Action; bounds: T.Box3 }[] = []
  function hit(action: Action, pos: T.Vector3, w: number, h: number, d: number) {
    picks.push({ action, bounds: new T.Box3().setFromCenterAndSize(pos, v(w, h, d)) })
  }
  hit("midnight", redPosition.clone().setY(0.86), 0.656, 0.88, 0.656)
  hit("lights", switchPos, 0.31, 0.67, 0.36)
  hit("sound", v(4.412, 1.649, 1.625), 1, 1.5, 1.136)
  hit("book", v(0, 1.65, 6.5), 2.5, 3.15, 0.33)
  for (const z of [-1.58, 2.5]) hit("lights", v(-4.27, 1.22, z), 0.764, 1.021, 0.751)
  for (const x of [-4.04, 2.62]) hit("lights", v(x, 1.47, 6.21), 0.797, 1.078, 0.825)
  hit("lights", v(3.88, 1.84, -2.224), 0.908, 1.051, 0.91)
  hit("lights", v(0, 3.6, 0.03), 1.714, 1.19, 1.714)
  const clamp = T.MathUtils.clamp
  let moving = false,
    dirty = true
  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (!width || !height) return
    camera.aspect = width / height
    camera.fov = clamp((61 * 1.55) / camera.aspect, 60, 82)
    camera.updateProjectionMatrix()
    // Reduce pixel workload while navigating on a software-only WebGL device.
    const pixelBudget = software ? (moving ? 340000 : 1200000) : 3100000
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6, Math.sqrt(pixelBudget / (width * height))))
    renderer.setSize(width, height, false)
    dirty = true
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  const dest = v()
  let walking = false,
    touring = false,
    leg = 0
  let route: T.Vector3[] = []
  let originalYaw = yaw,
    originalPitch = pitch
  function travel(x: number, z: number, tour = false) {
    route = routeTo(camera.position, x, z)
    if (!route.length) return
    dest.copy(route.shift()!)
    walking = true
    touring = tour
    framing = false
  }
  let pressTime = -100
  const action = (name: Action) => {
    if (name === "lights") events.state("lights", (lights = !lights))
    if (name === "book") events.book()
    if (name === "sound") {
      events.state("sound", (sound = !sound))
      music.toggle(sound)
    }
    if (name === "balcony") travel(0, -4.8, true)
    if (name === "suite") travel(start.x, start.z, true)
    if (name === "midnight" && time - pressTime > 0.46) {
      if (!framing) {
        originalYaw = yaw
        originalPitch = pitch
      }
      pressTime = time
      celebrating = framing = true
      events.state("show", true)
      music.chime()
    }
  }
  function point(x: number, y: number) {
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new T.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2),
      camera,
    )
    let clicked: Action | null = null,
      nearest = Infinity
    const temp = v()
    for (const pick of picks) {
      if (ray.ray.intersectBox(pick.bounds, temp)) {
        const d = temp.distanceTo(camera.position)
        if (d < nearest) {
          clicked = pick.action
          nearest = d
        }
      }
    }
    return clicked
  }
  function dragStart(e: PointerEvent) {
    if (paused || e.button !== 0) return
    down = true
    drag = false
    px = x0 = e.clientX
    py = y0 = e.clientY
    canvas.setPointerCapture(e.pointerId)
  }
  function dragMove(e: PointerEvent) {
    if (paused) return
    if (down) {
      if (Math.hypot(e.clientX - x0, e.clientY - y0) > 4) drag = true
      if (drag) {
        yaw += (e.clientX - px) * 0.004
        pitch = clamp(pitch + (e.clientY - py) * 0.004, -1.31, 1.24)
        touring = framing = false
        canvas.style.cursor = "grabbing"
        events.hover(null, 0, 0)
      }
    } else {
      const name = point(e.clientX, e.clientY)
      canvas.style.cursor = name ? "pointer" : "grab"
      events.hover(name, e.clientX, e.clientY)
    }
    px = e.clientX
    py = e.clientY
  }
  function dragEnd(e: PointerEvent) {
    if (!down) return
    down = false
    canvas.style.cursor = "grab"
    if (paused || drag) {
      drag = false
      return
    }
    const name = point(e.clientX, e.clientY)
    if (name) {
      action(name)
      events.hover(null, 0, 0)
      return
    }
    const target = ray.ray.intersectPlane(new T.Plane(v(0, 1, 0)), v())
    if (target && target.z >= -6.04 && target.z < 6.69 && Math.abs(target.x) < 5.1) travel(target.x, target.z)
  }
  function clear() {
    down = drag = false
    keys.clear()
    events.hover(null, 0, 0)
  }
  function keydown(e: KeyboardEvent) {
    if (paused || e.ctrlKey || e.altKey || e.metaKey) return
    if (
      [
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "KeyL",
        "KeyB",
        "KeyE",
        "KeyM",
        "KeyR",
      ].includes(e.code)
    ) {
      e.preventDefault()
      keys.add(e.code)
      if (e.repeat) return
      if (e.code === "KeyL") action("lights")
      if (e.code === "KeyB") action("book")
      if (e.code === "KeyM") action("sound")
      if (e.code === "KeyR") action("suite")
      if (e.code === "KeyE") {
        const name = point(canvas.clientWidth / 2, canvas.clientHeight / 2)
        if (name) action(name)
      }
    }
  }
  function keyup(e: KeyboardEvent) {
    keys.delete(e.code)
  }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  canvas.addEventListener("pointerdown", dragStart, options)
  canvas.addEventListener("pointermove", dragMove, options)
  canvas.addEventListener("pointerup", dragEnd, options)
  canvas.addEventListener("pointercancel", clear, options)
  canvas.addEventListener("pointerleave", () => events.hover(null, 0, 0), options)
  window.addEventListener("blur", clear, options)
  window.addEventListener("keydown", keydown, options)
  window.addEventListener("keyup", keyup, options)
  const axis = (a: string, b: string) => +keys.has(a) - +keys.has(b)
  function move(dt: number) {
    const p = camera.position,
      prior = p.clone()
    const f = clamp(axis("KeyW", "KeyS") + axis("ArrowUp", "ArrowDown"), -1, 1)
    const s = axis("KeyD", "KeyA"),
      turn = axis("ArrowLeft", "ArrowRight")
    if (f || s || turn) walking = touring = framing = false
    yaw += turn * dt * 1.72
    const step = v(s, 0, -f)
      .normalize()
      .applyAxisAngle(v(0, 1, 0), yaw)
      .multiplyScalar(dt * 2.99)
    if (walking) {
      step.set(dest.x - p.x, 0, dest.z - p.z)
      step.clampLength(0, dt * (touring ? 5.14 : 3.27))
    }
    if (valid(p.x + step.x, p.z + step.z)) p.add(step)
    else if (valid(p.x + step.x, p.z)) p.x += step.x
    else if (valid(p.x, p.z + step.z)) p.z += step.z
    if (touring) {
      const rotation = (dest.z < 0 ? 0 : 0.093) - yaw
      yaw += Math.atan2(Math.sin(rotation), Math.cos(rotation)) * (1 - Math.exp(-dt * 5))
      pitch += ((dest.z < 0 ? 0.029 : -0.044) - pitch) * (1 - Math.exp(-dt * 5))
    }
    if (framing) {
      const restoring = time - pressTime > 10.05
      const angle = (restoring ? originalYaw : Math.atan2(p.x, p.z + 12)) - yaw
      yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-dt * 4.1))
      pitch += ((restoring ? originalPitch : 0.04) - pitch) * (1 - Math.exp(-dt * 4.1))
      if (time - pressTime > 11.39) {
        yaw = originalYaw
        pitch = originalPitch
        framing = false
      }
    }
    const moved = Math.hypot(p.x - prior.x, p.z - prior.z)
    if (walking && (moved < 1e-5 || Math.hypot(p.x - dest.x, p.z - dest.z) < 0.001)) {
      if (route.length) dest.copy(route.shift()!)
      else walking = touring = false
    }
    leg += moved * 3.26
    p.y += (1.63 + (moved > 0.001 ? 0.022 * Math.sin(leg * 2) : 0) - p.y) * (1 - Math.exp(-dt * 12))
    camera.rotation.set(pitch, yaw, 0, "YXZ")
    if (outdoors !== p.z < -3.39) events.state("outdoors", (outdoors = !outdoors))
  }

  let last = performance.now(),
    time = 0
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.31, Math.max(0, (now - last) / 1000))
    last = now
    time += dt
    if (!paused) {
      const steps = Math.max(1, Math.ceil(dt / 0.05))
      for (let i = 0; i < steps; i++) move(dt / steps)
    }
    sky(time)
    const age = time - pressTime
    if (celebrating && age > 11.4) {
      celebrating = false
      events.state("show", false)
    }
    music.play()
    show(age)
    const glow = celebrating ? 0.19 + 0.09 * Math.sin(3 * age) ** 2 : 1
    power.value += ((lights ? glow : 0) - power.value) * (1 - Math.exp(-dt * (celebrating ? 4 : 9)))
    hands.rotation.z += ((celebrating ? 0 : 0.10472) - hands.rotation.z) * (1 - Math.exp(-dt * 7))
    rocker.rotation.x = 0.31 - power.value * 0.62
    button.position.y = 1.088 - 0.065 * Math.max(0, 1 - (time - pressTime) * 2)
    fx.lamps.forEach((m) => (m.opacity = m.userData.strength * power.value))
    const navigating = walking || drag || keys.size > 0 || celebrating
    if (software && navigating !== moving) {
      moving = navigating
      resize()
    }
    if (!paused || celebrating || dirty) {
      renderer.render(scene, camera)
      dirty = false
    }
  })
  return {
    action,
    pause(value) {
      paused = value
      clear()
    },
    destroy() {
      music.close()
      observer.disconnect()
      listeners.abort()
      renderer.setAnimationLoop(null)
      const textures = new Set<T.Texture>()
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Sprite || o instanceof T.Points) {
          o.geometry?.dispose()
          const m = o.material
          if (m.map) textures.add(m.map)
          if (m.uniforms)
            for (const k in m.uniforms)
              if (m.uniforms[k].value instanceof T.Texture) textures.add(m.uniforms[k].value)
          m.dispose()
        }
      })
      textures.forEach((t) => t.dispose())
      renderer.dispose()
    },
  }
}
