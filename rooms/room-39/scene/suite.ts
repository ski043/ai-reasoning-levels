import * as T from "three";
import { batch, bulb, group, Kit, PI, V } from "./craft";
import { express, duration } from "./express";
import { score } from "./sound";
import { makeTree } from "./tree";
import { shell } from "./shell";
import { textiles } from "./textiles";
import { hearth, presents } from "./hearth";
import { lounge, table } from "./objects";
import { bed } from "./bed";
import { winter } from "./winter";

type Hooks = {
  setLight: (v: boolean) => void;
  setMoved: (v: boolean) => void;
  setPlaying: (v: boolean) => void;
};
export type Suite = ReturnType<typeof build>;

export function build(canvas: HTMLCanvasElement, marker: HTMLButtonElement, hooks: Hooks) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(54, 1, 0.035, 155);
  camera.rotation.order = "YXZ";
  const eye = V(0, 1.72, 4.27);
  const startPitch = -0.085;
  const resize = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.55, Math.sqrt(3200000 / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = T.MathUtils.clamp((2 * Math.atan(0.874 / camera.aspect) * 180) / PI, 49, 78);
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  const k = new Kit(),
    f = textiles();
  const snow = winter(scene, k);
  const room = group(scene);
  shell(room, k, f);
  const bedding = bed(room, scene, k, f);
  const fire = hearth(room, scene, k, f);
  presents(k, room, f);
  const back = lounge(k, room, scene, f);
  const button = table(k, room, scene, f);
  const train = express(scene, k, button.center);
  const tree = makeTree();
  scene.add(tree.group);
  tree.group.position.set(-2.27, 0, -2.56);
  k.shadow(room, -2.27, 0.021, -2.56, 3.62, 3.12, 0.96);
  k.halo(room, -2.27, 3.4, -2.4, 0xffc862, 1.25, 0.6);
  batch(room);
  const hemi = new T.HemisphereLight(0xffebda, 0xf8ad75, 1.18);
  const moon = new T.DirectionalLight(0xa0cfff, 1.26);
  moon.position.set(2, 5, -6);
  scene.add(hemi, moon);
  const lights = [
    bulb(scene, 0xff9e3b, 6.6, 6, -3.06, 0.71, -0.21),
    bulb(scene, 0xffbe60, 3, 5, -1.63, 1.9, -1.17),
    bulb(scene, 0xffb654, 6, 5, 3.47, 1.4, -2.7),
    bulb(scene, 0xffc376, 11, 9, 0.4, 3.43, 1.34),
    bulb(scene, 0xffb661, 8, 7, -1.9, 2.53, 3.25),
    bulb(scene, 0xffab49, 5, 5, 3.52, 1.49, 1.07),
    bulb(scene, 0xffb250, 3.2, 4, 3.46, 1.71, 3.55),
  ];
  const powers = lights.map((l) => l.intensity);
  let audio: ReturnType<typeof score> | undefined;
  let yaw = 0,
    pitch = startPitch,
    lit = true,
    moved = false,
    paused = false,
    pressed = -30;
  let audible = false;
  let t = 0,
    prev = performance.now(),
    frame = 0,
    level = 1;
  const down = new Set<string>();
  const change = (value = true) => {
    if (value !== moved) hooks.setMoved((moved = value));
  };
  function reset() {
    pitch = startPitch;
    yaw = 0;
    camera.position.copy(eye);
    change(false);
  }
  reset();
  function switchLight() {
    lit = !lit;
    hooks.setLight(lit);
    audio?.click();
  }
  function press() {
    if (t - pressed < duration) return;
    if (moved) reset();
    pressed = t;
    audio?.express();
    hooks.setPlaying(true);
  }
  const events = new AbortController(),
    options = { signal: events.signal };
  window.addEventListener(
    "keydown",
    (e) => {
      if (paused || e.ctrlKey || e.metaKey || e.altKey) return;
      if (
        [
          "KeyW",
          "KeyS",
          "KeyA",
          "KeyD",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "ShiftLeft",
          "ShiftRight",
        ].includes(e.code)
      ) {
        e.preventDefault();
        down.add(e.code);
      }
      if (!e.repeat && e.code === "KeyL") switchLight();
      if (!e.repeat && e.code === "Home") reset();
    },
    options,
  );
  window.addEventListener("keyup", (e) => down.delete(e.code), options);
  const picker = new T.Raycaster(),
    cursor = new T.Vector2();
  const hits = [
    { point: button.center, radius: 0.205, run: press },
    { point: back.toggle, radius: 0.213, run: switchLight },
    ...bedding.lamps.map((point) => ({ point, radius: 0.367, run: switchLight })),
  ];
  function pick(e: PointerEvent) {
    cursor.set((e.clientX / canvas.clientWidth) * 2 - 1, 1 - (e.clientY / canvas.clientHeight) * 2);
    picker.setFromCamera(cursor, camera);
    return hits.find((hit) => picker.ray.distanceToPoint(hit.point) < hit.radius);
  }
  let dragging = false,
    lastX = 0,
    lastY = 0,
    distance = 0;
  const release = () => {
    dragging = false;
    down.clear();
  };
  window.addEventListener("blur", release, options);
  document.addEventListener(
    "visibilitychange",
    () => {
      audio?.enable(audible && !paused && !document.hidden);
    },
    options,
  );
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (paused || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      lastX = e.clientX;
      lastY = e.clientY;
      dragging = true;
      distance = 0;
      canvas.style.cursor = "grabbing";
    },
    options,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (paused) return;
      if (!dragging) {
        canvas.style.cursor = pick(e) ? "pointer" : "grab";
        return;
      }
      const dx = e.clientX - lastX,
        dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      distance += Math.abs(dx) + Math.abs(dy);
      const sensitivity = 1.58 / Math.max(360, canvas.clientHeight);
      yaw += dx * sensitivity;
      pitch = T.MathUtils.clamp(pitch + dy * sensitivity, -1.4, 1.42);
      if (Math.abs(dx) + Math.abs(dy) > 0) change();
    },
    options,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (dragging && distance < 5 && !paused) pick(e)?.run();
      canvas.style.cursor = pick(e) ? "pointer" : "grab";
    },
    options,
  );
  canvas.addEventListener(
    "lostpointercapture",
    () => {
      dragging = false;
    },
    options,
  );
  const plunger = button.center;
  const pos = V(),
    delta = V();
  const warm = new T.Color(0xffe3cc),
    cool = new T.Color(0x9acbff);
  function valid(x: number, z: number) {
    if (Math.abs(x) > 4.15 || Math.abs(z) > 4.61) return false;
    if ((x + 2.27) ** 2 + (z + 2.56) ** 2 < 1.48) return false;
    if ((x + 1.15) ** 2 + (z - 1.88) ** 2 < 0.675) return false;
    if (x < -0.04 && x > -3.98 && z > 4.32) return false;
    if (x < -2.14 && z > 1.41 && z < 3.83) return false;
    if (x > 3.17 && z > 0.71) return false;
    if (x > 3.18 && z < -2.41 && z > -3.54) return false;
    if (x > 1.01 && z > -2.48 && z < 0.98) return false;
    if (x < -3.07 && z > -2.25 && z < 1.27) return false;
    if (x < -2.48 && z > -2.11 && z < -0.83) return false;
    if (Math.abs(x) > 2.37 && z < -4.06) return false;
    return true;
  }
  function walk() {
    delta.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw);
    const c = camera.position;
    if (valid(c.x + delta.x, c.z)) c.x += delta.x;
    if (valid(c.x, c.z + delta.z)) c.z += delta.z;
    change();
  }
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (paused || e.ctrlKey) return;
      e.preventDefault();
      const step = e.deltaY * (e.deltaMode === 1 ? 0.096 : 0.0027);
      delta.set(0, 0, T.MathUtils.clamp(step, -0.34, 0.34));
      walk();
    },
    { ...options, passive: false },
  );
  function updateCamera(dt: number) {
    const key = (code: string) => Number(down.has(code));
    delta.set(
      key("KeyD") + key("ArrowRight") - key("KeyA") - key("ArrowLeft"),
      0,
      key("KeyS") + key("ArrowDown") - key("KeyW") - key("ArrowUp"),
    );
    if (delta.lengthSq()) {
      delta.normalize().multiplyScalar((key("ShiftLeft") || key("ShiftRight") ? 3.25 : 1.94) * dt);
      walk();
    }
    camera.rotation.set(pitch, yaw, 0);
    camera.updateMatrixWorld();
    pos.copy(plunger).project(camera);
    const show = pos.z > 0 && pos.z < 1 && Math.abs(pos.x) < 0.96 && Math.abs(pos.y) < 0.94;
    marker.style.display = show ? "flex" : "none";
    if (show) {
      marker.style.left = (pos.x + 1) * 50 + "%";
      marker.style.top = (1 - pos.y) * 50 + "%";
    }
  }
  function draw(now: number) {
    const dt = Math.min(0.06, Math.max(0, (now - prev) * 0.001));
    prev = now;
    frame = requestAnimationFrame(draw);
    if (paused) return;
    t += dt;
    updateCamera(dt);
    const surprise = Math.min(1, Math.max(0, (duration - t + pressed) * 0.8), Math.max(0, t - pressed));
    if (t - pressed >= duration && pressed >= 0) {
      hooks.setPlaying(false);
      pressed = -30;
    }
    level += ((lit ? 1 : 0) - level) * (1 - Math.exp(-dt * 6));
    hemi.color.set(0xa8c8ff).lerp(warm, level);
    hemi.intensity = 0.17 + level * 0.61;
    moon.intensity = 0.69 + level * 0.57;
    moon.color.set(0x70a1ff).lerp(cool, level);
    lights.forEach(
      (light, i) =>
        (light.intensity =
          powers[i] *
          (i === 0
            ? 0.83 + 0.065 * Math.sin(t * 13) + Math.sin(t * 24) * 0.055
            : i === 1
              ? 0.55 + 0.45 * level
              : level)),
    );
    fire(t);
    button.update(t, t - pressed);
    back.update(level);
    bedding.update(level);
    tree.update(t, surprise);
    train(t - pressed, surprise);
    snow(t, dt);
    renderer.render(scene, camera);
  }
  draw(prev);
  return {
    press,
    reset,
    switchLight,
    sound(value: boolean) {
      audible = value;
      if (value) audio ??= score();
      audio?.enable(value && !paused);
    },
    pause(value: boolean) {
      paused = value;
      release();
      audio?.enable(audible && !value);
    },
    dispose() {
      audio?.dispose();
      cancelAnimationFrame(frame);
      events.abort();
      observer.disconnect();
      const dispose = new Set<T.BufferGeometry | T.Material | T.Texture>();
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite) {
          dispose.add(o.geometry);
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            dispose.add(m);
            for (const val of Object.values(m)) if (val instanceof T.Texture) dispose.add(val);
          }
          if (o instanceof T.InstancedMesh) o.dispose();
        }
      });
      dispose.forEach((obj) => obj.dispose());
      renderer.dispose();
    },
  };
}
