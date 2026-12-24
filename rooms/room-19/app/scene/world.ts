import * as T from "three";
import { uniforms, type XYZ } from "./blocks";
import { cabin } from "./cabin";
import { ocean } from "./ocean";
import { screen } from "./render";

export type Action = "light" | "button" | "cat" | "desk" | "music";
type Point = { at: XYZ; size: number; action: Action };
const targets: Point[] = [
  { at: [-2.701, 1.396, 3.255], size: 0.769, action: "music" },
  { at: [-2.44, 1.339, -1.326], size: 0.295, action: "light" },
  { at: [-3.17, 1.748, -1.82], size: 0.47, action: "light" },
  { at: [2.015, 1.112, -0.09], size: 0.434, action: "button" },
  { at: [-1.729, 1.121, 0.155], size: 0.443, action: "cat" },
  { at: [2.29, 1.502, -1.459], size: 0.57, action: "desk" },
];
const obstacles = [
  [-4.53, -0.45, -1.61, 1.269],
  [-3.99, -1.958, -2.58, -1.2],
  [1.51, 4.43, -2.47, -0.824],
  [1.445, 2.591, -0.721, 0.51],
  [3.131, 4.5, 1.322, 3.174],
  [-4.5, -3.131, 1.322, 3.174],
];
function walkable(x: number, z: number) {
  return (
    Math.abs(x) < 4.08 && z > -2.132 && z < 2.783 && !obstacles.some(([a, b, c, d]) => x > a && x < b && z > c && z < d)
  );
}

export function mount(canvas: HTMLCanvasElement, label: HTMLElement, onAction: (a: Action) => void) {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(57, 1, 0.038, 95);
  camera.rotation.order = "YXZ";
  const display = screen(canvas, camera);
  const u = uniforms();
  const animateCabin = cabin(scene, u);
  const animateOcean = ocean(scene, u);
  let x = 0,
    z = 2.69,
    yaw = 0,
    pitch = -0.072,
    dir = 0,
    tilt = pitch;
  let vx = 0,
    vz = 0,
    step = 0,
    intensity = 0;
  let duration = 0,
    last = performance.now(),
    raf = 0;
  let playing = false;
  let paused = false,
    lit = true,
    visitor = -40,
    pet = -40;
  let width = 1,
    height = 1;
  let sampleStart = performance.now(),
    frames = 0,
    resolution = 1;
  let pointer: { x: number; y: number } | undefined;
  let drag: { x: number; y: number; yaw: number; pitch: number; id: number } | null = null;
  let moved = false,
    hot: Point | undefined;
  const down = new Set<string>(),
    ctrl = new AbortController();
  const opts = { signal: ctrl.signal };

  function resize() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    camera.aspect = width / height;
    camera.fov = T.MathUtils.clamp((2 * Math.atan(1.038 / camera.aspect) * 180) / Math.PI, 62, 80);
    camera.updateProjectionMatrix();
    resolution = 1;
    frames = 0;
    sampleStart = performance.now();
    display.resize(width, height, resolution);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  function home() {
    clear();
    x = 0;
    z = 2.69;
    dir = 0;
    tilt = -0.072;
    yaw = 0;
    pitch = tilt;
    vx = vz = 0;
    intensity = 0;
  }
  function trigger(action: Action) {
    if (paused) return;
    if (action === "music") playing = !playing;
    if (action === "light") lit = !lit;
    if (action === "button") {
      if (duration - visitor < 10) return;
      visitor = duration;
      // Face the observation glass for the visitor, even from behind the button.
      if (z < 0.82 || Math.abs(x) > 1.88) {
        x = 0;
        z = 1.36;
      }
      const facing = Math.round(dir / (Math.PI * 2)) * Math.PI * 2 + Math.atan2(x, 5.5 + z);
      if (Math.abs(dir - facing) > 0.26 || Math.abs(tilt) > 0.13) {
        pointer = undefined;
        dir = facing;
        tilt = -0.018;
      }
    }
    if (action === "cat") pet = duration;
    onAction(action);
  }
  const project = new T.Vector3();
  function locate() {
    hot = undefined;
    let score = 1;
    let tx = 0,
      ty = 0;
    if (!drag && !paused)
      for (const target of targets) {
        project.set(...target.at);
        const dist = project.distanceTo(camera.position);
        project.project(camera);
        if (project.z > 1 || project.z < 0 || Math.abs(project.x) > 1.24 || Math.abs(project.y) > 1.24) continue;
        const px = ((project.x + 1) * width) / 2,
          py = ((1 - project.y) * height) / 2;
        const radius = Math.max(25, (height * target.size) / (2 * dist * Math.tan((camera.fov * Math.PI) / 360)));
        const mouseDistance = pointer ? Math.hypot(pointer.x - px, pointer.y - py) : Infinity;
        const centerDistance = Math.hypot(width * 0.5 - px, height * 0.5 - py);
        const rank = pointer ? mouseDistance / radius : centerDistance / radius;
        if (rank < score) {
          hot = target;
          score = rank;
          tx = px;
          ty = py - radius - 11;
        }
      }
    const cursor = drag ? "grabbing" : hot ? "pointer" : "grab";
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    const hide = !hot || (hot.action === "cat" && duration - pet < 2.9);
    if (label.hidden !== hide) label.hidden = hide;
    if (hot && !hide) {
      const text = {
        light: lit ? "Lights off" : "Lights on",
        button: duration - visitor < 10 ? "Signal sent" : "Press button",
        cat: "Pet Miso",
        desk: "Reservations",
        music: playing ? "Stop record" : "Play record",
      }[hot.action];
      const hint = pointer ? text : "[E] " + text;
      if (label.textContent !== hint) label.textContent = hint;
      label.style.left = T.MathUtils.clamp(tx, 86, width - 86) + "px";
      label.style.top = T.MathUtils.clamp(ty, 48, height - 30) + "px";
    }
  }
  function clear() {
    pointer = undefined;
    drag = null;
    down.clear();
  }
  window.addEventListener("blur", clear, opts);
  document.addEventListener(
    "visibilitychange",
    () => {
      clear();
      sampleStart = performance.now();
      frames = 0;
    },
    opts,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (paused || e.metaKey || e.altKey || e.ctrlKey) return;
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "KeyW",
          "KeyS",
          "KeyD",
          "KeyA",
          "KeyE",
          "KeyR",
          "KeyL",
        ].includes(e.code)
      ) {
        e.preventDefault();
        down.add(e.code);
        if (e.code !== "KeyE") pointer = undefined;
        if (e.repeat) return;
        if (e.code === "KeyE" && hot) trigger(hot.action);
        if (e.code === "KeyR") home();
        if (e.code === "KeyL") trigger("light");
      }
    },
    opts,
  );
  window.addEventListener("keyup", (e) => down.delete(e.code), opts);
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (paused || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, yaw: dir, pitch: tilt, id: e.pointerId };
      moved = false;
    },
    opts,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      pointer = { x: e.clientX, y: e.clientY };
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 4) moved = true;
      if (!moved) return;
      dir = drag.yaw - (dx * 3.35) / width;
      tilt = T.MathUtils.clamp(drag.pitch - (dy * 2.24) / height, -1.32, 1.28);
    },
    opts,
  );
  canvas.addEventListener(
    "pointerleave",
    () => {
      pointer = undefined;
    },
    opts,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      if (moved) pointer = undefined;
      if (!moved) {
        pointer = { x: e.clientX, y: e.clientY };
        locate();
        if (hot) trigger(hot.action);
      }
      if (e.pointerType === "touch") pointer = undefined;
    },
    opts,
  );
  canvas.addEventListener("pointercancel", clear, opts);
  const pressed = (code: string) => Number(down.has(code));
  function updateCamera(dt: number) {
    if (!paused) {
      dir += (pressed("ArrowLeft") - pressed("ArrowRight")) * dt * 1.55;
      tilt = T.MathUtils.clamp(tilt + (pressed("ArrowUp") - pressed("ArrowDown")) * dt * 1.28, -1.32, 1.28);
      const forward = pressed("KeyW") - pressed("KeyS");
      const right = pressed("KeyD") - pressed("KeyA");
      const speed = 2.36 / Math.max(1, Math.hypot(forward, right));
      vx = T.MathUtils.damp(vx, (right * Math.cos(yaw) - forward * Math.sin(yaw)) * speed, 16, dt);
      vz = T.MathUtils.damp(vz, (-right * Math.sin(yaw) - forward * Math.cos(yaw)) * speed, 16, dt);
      const px = x,
        pz = z;
      if (walkable(x + vx * dt, z)) x += vx * dt;
      if (walkable(x, z + vz * dt)) z += vz * dt;
      const travel = Math.hypot(x - px, z - pz);
      intensity = T.MathUtils.damp(intensity, travel > 0.001 ? 1 : 0, 12, dt);
      step += travel * 4.25;
    }
    yaw = T.MathUtils.damp(yaw, dir, drag ? 36 : 11, dt);
    pitch = T.MathUtils.damp(pitch, tilt, drag ? 36 : 11, dt);
    camera.position.set(x, 1.85 + intensity * 0.027 * Math.sin(step), z);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    camera.updateMatrixWorld();
  }
  function frame(now: number) {
    // A blurred background doesn't need to render at the monitor refresh rate.
    if (paused && now - last < 40) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const dt = Math.max(0.00001, Math.min(0.08, (now - last) / 1000));
    last = now;
    // Reduce fill cost only after sustained slow frames. Keep input coordinates
    // in CSS pixels and scale the drawing buffer independently.
    frames++;
    if (now - sampleStart > 2400) {
      const fps = (frames * 1000) / (now - sampleStart);
      const next =
        fps < 30 && fps > 2 ? Math.max(0.64, resolution * 0.8) : fps > 50 ? Math.min(1, resolution / 0.8) : resolution;
      if (!paused && next !== resolution) {
        resolution = next;
        display.resize(width, height, resolution);
      }
      frames = 0;
      sampleStart = now;
    }
    duration += dt;
    const surprise = duration - visitor;
    u.clock.value = duration;
    u.power.value = T.MathUtils.damp(u.power.value, lit ? 1 : 0, 16, dt);
    u.party.value = T.MathUtils.smoothstep(surprise, 0, 1.5) - T.MathUtils.smoothstep(surprise, 8, 10);
    updateCamera(dt);
    animateCabin(duration, surprise, duration - pet, playing);
    animateOcean(duration, surprise);
    locate();
    display.render(scene);
    raf = requestAnimationFrame(frame);
  }
  frame(performance.now());
  return {
    pause(value: boolean) {
      paused = value;
      sampleStart = performance.now();
      frames = 0;
      clear();
    },
    home,
    trigger,
    stopMusic() {
      playing = false;
    },
    destroy() {
      cancelAnimationFrame(raf);
      ctrl.abort();
      observer.disconnect();
      const materials = new Set<T.Material>();
      scene.traverse((item) => {
        if (item instanceof T.Mesh || item instanceof T.Points) {
          item.geometry.dispose();
          materials.add(item.material);
        }
      });
      materials.forEach((m) => m.dispose());
      display.dispose();
    },
  };
}
