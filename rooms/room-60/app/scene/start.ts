import * as T from "three";
import { toolkit } from "./kit";
import { valley } from "./valley";
import { buttonAt, suite, switchAt } from "./suite";
import { moonKoi } from "./koi";
import { effects } from "./effects";

export function start(
  canvas: HTMLCanvasElement,
  markers: HTMLElement[],
  onEvent: (name: string, value: boolean) => void,
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  const scene = new T.Scene();
  scene.background = new T.Color("#0b1235");
  const camera = new T.PerspectiveCamera(54, 1, 0.035, 190);
  camera.rotation.order = "YXZ";
  const kit = toolkit(scene);
  valley(kit);
  const button = suite(kit);
  kit.finish();
  const snow = effects(kit),
    koi = moonKoi(kit);
  let width = 0,
    height = 0;
  function resize() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(1.75, devicePixelRatio, Math.sqrt(3200000 / (width * height))));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = Math.min(83, Math.max(53, (2 * Math.atan(0.815 / camera.aspect) * 180) / Math.PI));
    camera.updateProjectionMatrix();
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  const home = new T.Vector3(0, 1.64, 3.16),
    look = -0.09;
  camera.position.copy(home);
  let yaw = 0,
    pitch = look,
    paused = false,
    lights = true,
    show = 100,
    balcony = false,
    time = 0;
  const pressed = new Set<string>();
  const targets = [new T.Vector3(...switchAt), new T.Vector3(...buttonAt)];
  const projected = [new T.Vector3(), new T.Vector3()];
  const temp = new T.Vector3();
  function updateMarkers() {
    camera.updateMatrixWorld();
    targets.forEach((target, i) => {
      const v = projected[i].copy(target).project(camera);
      const label = temp.copy(target);
      label.y += i ? 0.31 : 0.385;
      label.project(camera);
      const x = ((label.x + 1) * width) / 2,
        y = ((1 - label.y) * height) / 2;
      const hidden =
        v.z > 1 ||
        v.z < 0 ||
        x < 19 ||
        y < 84 ||
        x > width - 19 ||
        y > height - 55 ||
        show < 10 ||
        (i === 0 && camera.position.z < -3.74);
      markers[i].style.display = hidden ? "none" : "";
      if (!hidden) markers[i].style.transform = "translate3d(" + x + "px," + y + "px,0) translate(-50%,-50%)";
    });
  }

  const obstacles = [
    [-4.85, -0.91, -1.61, 1.8],
    [0.25, 2.76, -1.34, 0.47],
    [3.35, 4.84, -1.13, 1.99],
    [-4.85, -3.39, -2.6, -1.39],
    [3.51, 4.85, -2.54, -1.17],
    [-4.9, -3.41, 1.32, 2.42],
    [-2.96, -1.74, 3.84, 5.2],
    [3.27, 4.82, 3.19, 4.54],
  ];
  function legal(x: number, z: number) {
    if (Math.abs(x) > 4.38 || z > 5.07 || z < -6.18 || (Math.abs(x) > 3.21 && z < -3.43 && z > -4.28))
      return false;
    return !obstacles.some(([a, b, c, d]) => x > a && x < b && z > c && z < d);
  }
  function act(i: number) {
    if (paused || show < 10) return;
    if (!i) {
      lights = !lights;
      onEvent("light", lights);
    } else {
      show = 0;
      pressed.clear();
      onEvent("show", true);
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    }
  }
  function homeView() {
    camera.position.copy(home);
    yaw = 0;
    pitch = look;
  }
  function key(e: KeyboardEvent) {
    if (paused || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code.startsWith("Arrow")) e.preventDefault();
    if (e.repeat) return;
    pressed.add(e.code);
    if (e.code === "KeyL") act(0);
    if (e.code === "KeyR") act(1);
    if (e.code === "KeyH") homeView();
    if (e.code === "Escape" && show < 10) {
      show = 12;
      onEvent("show", false);
    }
  }
  const up = (e: KeyboardEvent) => pressed.delete(e.code);
  let drag = false,
    moved = 0,
    lastX = 0,
    lastY = 0;
  function clear() {
    pressed.clear();
    drag = false;
    canvas.style.cursor = "grab";
  }
  function down(e: PointerEvent) {
    if (paused) return;
    canvas.setPointerCapture(e.pointerId);
    drag = true;
    moved = 0;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.style.cursor = "grabbing";
  }
  function hover(e: PointerEvent) {
    return projected.findIndex(
      (v, i) =>
        v.z > 0 &&
        v.z < 1 &&
        Math.hypot(((v.x + 1) * width) / 2 - e.clientX, ((1 - v.y) * height) / 2 - e.clientY) <
          Math.max(23, (height * 0.19) / camera.position.distanceTo(targets[i])),
    );
  }
  function move(e: PointerEvent) {
    if (!drag) {
      canvas.style.cursor = hover(e) >= 0 ? "pointer" : "grab";
      return;
    }
    const x = e.clientX - lastX,
      y = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    moved += Math.abs(x) + Math.abs(y);
    yaw -= x * 0.004;
    pitch = T.MathUtils.clamp(pitch - y * 0.004, -1.43, 1.42);
  }
  function end(e: PointerEvent) {
    const i = hover(e);
    if (drag && moved < 6 && i >= 0) act(i);
    drag = false;
    canvas.style.cursor = "grab";
  }
  window.addEventListener("keydown", key);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", clear);
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", clear);
  let prev = performance.now(),
    frame = 0,
    walk = 0;
  function draw() {
    const now = performance.now(),
      dt = Math.min(0.066, (now - prev) / 1000);
    prev = now;
    time += dt;
    if (show < 10) {
      show += dt;
      if (show >= 10) onEvent("show", false);
      if (show < 1.62) {
        const ease = 1 - Math.exp(-dt * 4.6);
        camera.position.lerp(home, ease);
        yaw *= 1 - ease;
        pitch += (-0.015 - pitch) * ease;
      }
    }
    const held = (a: string, b: string) => Number(pressed.has(a) || pressed.has(b));
    if (!paused && show >= 1.62) {
      const f = held("KeyW", "ArrowUp") - held("KeyS", "ArrowDown"),
        r = held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft");
      yaw += dt * (held("KeyQ", "") - held("KeyE", "")) * 1.64;
      const speed = (2.36 * dt) / Math.max(1, Math.hypot(f, r));
      const p = camera.position;
      const x = p.x + speed * (Math.cos(yaw) * r - Math.sin(yaw) * f),
        z = p.z - speed * (Math.cos(yaw) * f + Math.sin(yaw) * r);
      if (legal(x, p.z)) p.x = x;
      if (legal(p.x, z)) p.z = z;
      if (f || r) walk += dt * 9;
      p.y += dt * 9 * ((f || r ? 0.025 * Math.sin(walk) : 0) + home.y - p.y);
    }
    if (balcony !== camera.position.z < -4.03) {
      balcony = !balcony;
      onEvent("balcony", balcony);
    }
    camera.rotation.set(pitch, yaw, 0);
    button.position.y = buttonAt[1] - (show < 0.32 ? 0.035 : 0);
    kit.power.value += ((lights ? 1 : 0) - kit.power.value) * (1 - Math.exp(-dt * 8));
    kit.halos.forEach((s) => (s.material.opacity = s.userData.opacity * kit.power.value));
    snow(dt, time, show < 10);
    koi(show);
    updateMarkers();
    renderer.render(scene, camera);
    frame = requestAnimationFrame(draw);
  }
  draw();
  return {
    act,
    homeView,
    pause(value: boolean) {
      clear();
      paused = value;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", end);
      canvas.removeEventListener("pointercancel", clear);
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points || o instanceof T.Sprite) {
          o.geometry.dispose();
          o.material.map?.dispose();
          o.material.uniforms?.surface?.value?.dispose();
          o.material.dispose();
        }
      });
      renderer.dispose();
    },
  };
}
