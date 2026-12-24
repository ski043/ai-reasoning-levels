import * as T from "three";
import { studio } from "./studio";
import { express, duration, snowfall } from "./wonder";
import { furniture } from "./furniture";
import { suite } from "./suite";
import { firTree, hearth } from "./christmas";

export function start(canvas: HTMLCanvasElement, activate: (item: "lamp" | "train" | "book") => void) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const scene = new T.Scene();
  scene.background = new T.Color("#0b1e38");
  const camera = new T.PerspectiveCamera(52, 1, 0.035, 60);
  camera.position.set(0, 1.79, 8.38);
  camera.rotation.order = "YXZ";
  camera.rotation.x = 0.003;
  const s = studio(scene);
  suite(s);
  firTree(s);
  const { plunger, switchArm } = furniture(s);
  const tickFire = hearth(s);
  const fill = new T.HemisphereLight("#fff4ee", "#ffc491", 0.77);
  scene.add(fill);
  const windowLight = s.point([0, 2.7, 0.78], "#9acbff", 4.22, 6.6);
  const interior = [
    s.point([-2.62, 2, 2.48], "#ffab45", 3.4, 5.2),
    s.point([-2.92, 3.58, 1.95], "#ffb852", 1.94, 4.31),
    s.point([3.05, 2.7, 1.66], "#ffb454", 3.14, 4.13),
    s.point([0, 3.72, 4.75], "#ffe0ad", 5.28, 7.5),
    s.point([0, 3.13, 9.5], "#ffbc75", 6.52, 6.87),
  ];
  const roomLights = scene.children
    .filter(
      (o): o is T.PointLight => o instanceof T.PointLight && (o.position.z > 3 || interior.includes(o)),
    )
    .map((light) => ({ light, power: light.intensity }));
  const shades = [s.basic("#ffcd80"), s.basic("#ffdb8c")].map((m) => ({
    mat: m as T.MeshBasicMaterial,
    color: (m as T.MeshBasicMaterial).color.clone(),
  }));
  const snow = snowfall(s),
    train = express(s);
  const halos = s.halos();
  s.batch(s.root);
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(1.75, devicePixelRatio, 1720 / w));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = Math.max(52, Math.min(84, (Math.atan(0.785 / camera.aspect) * 360) / Math.PI));
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  const initial = new T.Vector3(0, 1.79, 8.38);
  let lit = true,
    brightness = 1;
  let frame = 0,
    last = 0,
    paused = false;
  const keys = new Set<string>();
  const target = initial.clone();
  let yaw = 0,
    pitch = 0.003,
    walk = 0;
  const tripStart = new T.Vector3();
  let trip = -1,
    startYaw = 0,
    startPitch = 0;
  const front = new T.Vector3(0, 1.218, 6.79);
  let onDone = () => {};
  const events = new AbortController(),
    opts = { signal: events.signal };
  const stop = () => {
    keys.clear();
    pointer = null;
  };
  const targets = [
    { action: "train", point: plunger.position, radius: 0.252, title: "Press the red button" },
    { action: "lamp", point: switchArm.position, radius: 0.183, title: "Switch the lights" },
    { action: "book", point: new T.Vector3(-4.141, 1.133, 7.93), radius: 0.34, title: "Book a stay" },
    ...[
      [-4.514, 1.765, 8.816],
      [4.556, 1.69, 3.685],
      [4.556, 1.69, 7.569],
      [-4.7, 2.6, 1.268],
      [4.7, 2.6, 1.268],
      [-4.7, 2.6, 8.847],
      [4.7, 2.6, 8.847],
      [4.621, 2.884, 3.685],
      [4.621, 2.884, 7.569],
      [-1.325, 2.676, 11],
      [1.325, 2.676, 11],
    ].map(([x, y, z]) => ({
      action: "lamp" as const,
      point: new T.Vector3(x, y, z),
      radius: 0.316,
      title: "Switch the lights",
    })),
  ] as const;
  const ray = new T.Raycaster();
  function pick(e: PointerEvent) {
    ray.setFromCamera(
      new T.Vector2((2 * e.clientX) / canvas.clientWidth - 1, 1 - (2 * e.clientY) / canvas.clientHeight),
      camera,
    );
    return targets.find((o) => ray.ray.distanceToPoint(o.point) < o.radius);
  }
  let pointer: { x: number; y: number; id: number; distance: number } | null = null;
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (trip >= 0 || paused || e.button !== 0) return;
      pointer = { x: e.clientX, y: e.clientY, id: e.pointerId, distance: 0 };
      canvas.setPointerCapture(e.pointerId);
    },
    opts,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (paused || trip >= 0) return;
      if (!pointer) {
        const item = pick(e);
        canvas.style.cursor = item ? "pointer" : "";
        canvas.title = item?.title ?? "";
        return;
      }
      if (pointer.id !== e.pointerId) return;
      pointer.distance += Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y);
      yaw += ((e.clientX - pointer.x) * 2.17) / canvas.clientWidth;
      pitch = T.MathUtils.clamp(
        pitch + ((e.clientY - pointer.y) * 1.7) / canvas.clientHeight,
        -1.39,
        1.39,
      );
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    },
    opts,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (pointer && pointer.id === e.pointerId && pointer.distance < 5) {
        const item = pick(e);
        if (item) activate(item.action);
      }
      pointer = null;
    },
    opts,
  );
  canvas.addEventListener(
    "lostpointercapture",
    () => {
      pointer = null;
    },
    opts,
  );
  const codes = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
  window.addEventListener(
    "keydown",
    (e) => {
      if (paused || trip >= 0 || e.ctrlKey || e.metaKey || e.altKey || !codes.includes(e.code)) return;
      e.preventDefault();
      keys.add(e.code);
    },
    opts,
  );
  window.addEventListener("keyup", (e) => keys.delete(e.code), opts);
  window.addEventListener("blur", stop, opts);
  // Walk around the furniture with separate axes so edges allow sliding.
  const free = (x: number, z: number) => {
    if (Math.abs(x) > 4.72 || z < 1.284 || z > 10.581) return false;
    if (x > 1.678 && z > 3.958 && z < 7.267) return false;
    if (x > 3.76 && z > 3.003 && z < 8.322) return false;
    if (x > 1.79 && z < 1.957) return false;
    if (x < -3.405 && z > 6.303 && z < 9.55) return false;
    if (x < -1.471 && z < 2.696) return false;
    return Math.hypot(x + 3.317, z - 4.027) > 1.188 && Math.hypot(x + 1.882, z - 4.232) > 0.776;
  };
  const axis = (positive: string, negative: string) =>
    Number(keys.has(positive)) - Number(keys.has(negative));
  function move(t: number, dt: number) {
    if (trip >= 0) {
      const u = t - trip;
      const mix = Math.min(
        T.MathUtils.smoothstep(u, 0, 1.62),
        T.MathUtils.smoothstep(duration - u, 0, 1.4),
      );
      camera.position.lerpVectors(tripStart, front, mix);
      camera.rotation.y = startYaw * (1 - mix);
      camera.rotation.x = startPitch * (1 - mix) - 0.195 * mix;
      train(u);
      if (u >= duration) {
        trip = -1;
        yaw = startYaw;
        pitch = startPitch;
        onDone();
      }
      return;
    }
    const forward = axis("KeyW", "KeyS"),
      side = axis("KeyD", "KeyA");
    yaw += axis("ArrowLeft", "ArrowRight") * dt * 1.6;
    pitch = T.MathUtils.clamp(pitch + axis("ArrowUp", "ArrowDown") * dt * 1.27, -1.39, 1.39);
    const speed = (dt * 2.27) / Math.max(1, Math.hypot(side, forward));
    const dx = (side * Math.cos(yaw) - forward * Math.sin(yaw)) * speed;
    const dz = (-forward * Math.cos(yaw) - side * Math.sin(yaw)) * speed;
    if (free(target.x + dx, target.z)) target.x += dx;
    if (free(target.x, target.z + dz)) target.z += dz;
    const lerp = 1 - Math.exp(-dt * 17);
    if (side || forward) walk += dt * 9;
    target.y = initial.y + (side || forward ? 0.027 * Math.sin(walk) : 0);
    camera.position.lerp(target, lerp);
    camera.rotation.y += (yaw - camera.rotation.y) * lerp;
    camera.rotation.x += (pitch - camera.rotation.x) * lerp;
  }
  function lighting(dt: number) {
    switchArm.rotation.x = lit ? -0.68 : 0.68;
    plunger.scale.y = trip >= 0 ? 0.42 : 1;
    brightness += ((lit ? 1 : 0) - brightness) * (1 - Math.exp(-dt * 7));
    for (const { light, power } of roomLights) light.intensity = power * brightness;
    for (const { mat, color } of shades) mat.color.copy(color).multiplyScalar(0.077 + 0.923 * brightness);
    fill.color.copy(night).lerp(day, brightness);
    fill.intensity = 0.375 + 0.396 * brightness;
    windowLight.intensity = 7.851 - 3.63 * brightness;
  }
  const night = new T.Color("#759ae2"),
    day = new T.Color("#fff4ee");

  function render(ms: number) {
    const t = ms / 1000;
    if (paused && trip < 0 && t - last < 0.1) {
      frame = requestAnimationFrame(render);
      return;
    }

    const dt = Math.min(0.075, t - last);
    last = t;
    move(t, dt);
    lighting(dt);
    tickFire(t);
    halos.time.value = t;
    halos.light.value = brightness;
    snow(t, 0.81);
    renderer.render(scene, camera);
    frame = requestAnimationFrame(render);
  }
  render(0);
  return {
    light(on: boolean) {
      lit = on;
    },
    pause(on: boolean) {
      paused = on;
      stop();
    },
    reset() {
      if (trip >= 0) return;
      stop();
      target.copy(initial);
      pitch = 0.003;
      yaw = 0;
      camera.rotation.y = T.MathUtils.euclideanModulo(camera.rotation.y + Math.PI, 2 * Math.PI) - Math.PI;
    },
    surprise(done: () => void) {
      if (trip >= 0) return;
      stop();
      trip = performance.now() / 1000;
      tripStart.copy(camera.position);
      startYaw = T.MathUtils.euclideanModulo(camera.rotation.y + Math.PI, 2 * Math.PI) - Math.PI;
      startPitch = camera.rotation.x;
      onDone = done;
    },
    dispose() {
      events.abort();
      cancelAnimationFrame(frame);
      observer.disconnect();
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite) {
          o.geometry.dispose();
          o.material.map?.dispose();
          o.material.dispose();
        }
      });
      renderer.dispose();
    },
  };
}
