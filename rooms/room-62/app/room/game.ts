import * as T from "three";
import { Studio, lighting, type V } from "./studio";
import { horn } from "./furniture";
import { suite, switchPoint, buttonPoint } from "./suite";
import { midnight } from "./midnight";
import { ocean } from "./ocean";
import { fits, pathTo, type Point } from "./walk";
import { Soundscape } from "./sound";

export type Action = "switch" | "button" | "balcony" | "music";
export interface Controls {
  act: (a: Action) => void;
  sound: (enabled: boolean) => void;
  pause: (paused: boolean) => void;
  dispose: () => void;
}
export type Screen = {
  host: HTMLDivElement;
  points: Record<Action, HTMLButtonElement>;
  onLight: (on: boolean) => void;
  onDeck: (on: boolean) => void;
  onSound: (on: boolean) => void;
  clock: HTMLTimeElement;
  day: HTMLSpanElement;
};

const clamp = T.MathUtils.clamp;
const home = new T.Vector3(-0.07, 1.59, 3.26);

export function explore(screen: Screen): Controls {
  const { host, points } = screen;
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance", alpha: false });
  const canvas = renderer.domElement;
  canvas.setAttribute(
    "aria-label",
    "The Blue Hour, an underwater hotel suite. Drag to look, use WASD to walk.",
  );
  canvas.tabIndex = 0;
  host.append(canvas);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(60, 1, 0.035, 141);
  camera.position.copy(home);
  camera.rotation.order = "YXZ";
  const lights = lighting(),
    studio = new Studio(scene, lights);
  const room = suite(studio);
  const sea = ocean(scene, lights);
  const celebrate = midnight(scene, lights);
  const audio = new Soundscape();

  let yaw = 0,
    pitch = -0.083,
    lit = true,
    deck = false,
    paused = false,
    time = 0;
  let goal: { route: Point[]; pitch?: number } | undefined;
  function walkTo(x: number, z: number, angle?: number) {
    const route = pathTo(camera.position, { x, z });
    if (route.length) goal = { route, pitch: angle };
  }
  let showStart = -99,
    prior = performance.now(),
    frame = 0;
  const keys = new Set<string>();
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const scale = Math.min(1.65, Math.max(window.devicePixelRatio, innerWidth <= 1550 ? 1.22 : 1));
  let resolution = scale;
  const resize = () => {
    const w = host.clientWidth || 1,
      h = host.clientHeight || 1;
    renderer.setPixelRatio(resolution);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = clamp(60 + Math.max(0, 1.57 - w / h) * 17, 55, 80);
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  const position = camera.position;
  function move(dx: number, dz: number) {
    if (fits(position.x + dx, position.z)) position.x += dx;
    if (fits(position.x, position.z + dz)) position.z += dz;
  }
  const targets: Record<Action, V> = {
    switch: [...switchPoint],
    button: [...buttonPoint],
    balcony: [0, 0.19, -4.48],
    music: horn,
  };
  const marker = new T.Vector3();
  const ray = new T.Raycaster();
  function act(action: Action) {
    if (paused) return;
    if (action === "music") {
      audio.set(!audio.enabled);
      screen.onSound(audio.enabled);
    }
    if (action === "switch") {
      lit = !lit;
      screen.onLight(lit);
      audio.click();
    }
    if (action === "button" && time - showStart >= 13) {
      showStart = time;
      audio.midnight();
      walkTo(0, 1.99, 0.073);
    }
    if (action === "balcony") {
      if (deck) walkTo(home.x, home.z, -0.083);
      else walkTo(0, -4.355, 0.041);
    }
    canvas.focus({ preventScroll: true });
  }
  const actions = Object.keys(targets) as Action[];
  function project() {
    const width = host.clientWidth,
      height = host.clientHeight;
    for (const id of actions) {
      const el = points[id];
      marker.set(...targets[id]);
      if (id === "balcony" && deck) {
        el.hidden = !!goal;
        el.style.transform = "translate(-50%,-50%)";
        continue;
      }
      const distance = marker.distanceTo(position);
      marker.project(camera);
      const x = (marker.x * 0.5 + 0.5) * width;
      const y = (0.5 - 0.5 * marker.y) * height;
      const hidden =
        marker.z > 1 ||
        marker.z < -1 ||
        x < 20 ||
        x > width - 20 ||
        y < 36 ||
        y > height - 30 ||
        (id === "button" && time - showStart < 13) ||
        (id === "balcony" && (goal || time - showStart < 13)) ||
        (id === "music" && (distance > 5.5 || Math.abs(marker.x) > 0.86)) ||
        (id === "switch" && position.z < -3.08);
      el.hidden = !!hidden;
      if (!hidden) {
        const rise = id === "balcony" ? 0 : Math.min(88, 33 + 72 / distance);
        el.style.transform =
          "translate3d(" + Math.round(x) + "px," + Math.round(y - rise) + "px,0) translate(-50%,-50%)";
        el.style.setProperty("--stem", Math.max(0, rise - 23 - distance ** -1 * 22) + "px");
      }
    }
  }
  const pointer = { x: 0, y: 0, distance: 0, down: false };
  function hit(x: number, y: number) {
    ray.setFromCamera(new T.Vector2((2 * x) / host.clientWidth - 1, 1 - (2 * y) / host.clientHeight), camera);
    for (const id of ["button", "switch", "music"] as const) {
      marker.set(...targets[id]);
      const max = id === "button" ? 0.266 : id === "music" ? 0.322 : 0.231;
      if (ray.ray.distanceToPoint(marker) < max) return id;
    }
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (paused || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      Object.assign(pointer, { x: e.clientX, y: e.clientY, distance: 0, down: true });
    },
    options,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (paused) return;
      if (!pointer.down) {
        canvas.style.cursor = hit(e.clientX, e.clientY) ? "pointer" : "grab";
        return;
      }
      const dx = e.clientX - pointer.x,
        dy = e.clientY - pointer.y;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.distance += Math.abs(dx) + Math.abs(dy);
      if (pointer.distance > 3) {
        canvas.style.cursor = "grabbing";
        yaw -= dx * 0.00365;
        pitch = clamp(pitch - dy * 0.00365, -1.35, 1.39);
        goal = undefined;
      }
    },
    options,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      const click = pointer.down && pointer.distance <= 4;
      pointer.down = false;
      canvas.style.cursor = "grab";
      if (paused || !click) return;
      const item = hit(e.clientX, e.clientY);
      if (item) act(item);
      else {
        const hitFloor = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), marker);
        if (hitFloor && fits(marker.x, marker.z)) walkTo(marker.x, marker.z);
      }
    },
    options,
  );
  canvas.addEventListener("pointercancel", () => (pointer.down = false), options);
  window.addEventListener(
    "keydown",
    (e) => {
      if (paused || e.altKey || e.ctrlKey || e.metaKey) return;
      const key = e.code;
      if (key.startsWith("Arrow") || ["KeyW", "KeyS", "KeyA", "KeyD", "KeyQ", "KeyE"].includes(key)) {
        keys.add(key);
        goal = undefined;
        e.preventDefault();
      }
      if (key === "KeyR") walkTo(home.x, home.z, -0.083);
      if (key === "KeyL" && !e.repeat) act("switch");
    },
    options,
  );
  window.addEventListener("keyup", (e) => keys.delete(e.code), options);
  window.addEventListener(
    "blur",
    () => {
      keys.clear();
      pointer.down = false;
    },
    options,
  );

  let movingTime = 0,
    bob = 0;
  function step(dt: number) {
    const oldX = position.x,
      oldZ = position.z;
    if (goal) {
      const { x, z } = goal.route[0];
      const last = goal.route.length === 1;
      const dx = x - position.x,
        dz = z - position.z,
        d = Math.hypot(dx, dz);
      const speed = Math.min(1, last ? dt * 6 : 1, (dt * 4.3) / Math.max(0.001, d));
      if (fits(position.x + dx * speed, position.z + dz * speed)) {
        position.x += dx * speed;
        position.z += dz * speed;
      } else move(dx * speed, dz * speed);
      if (goal.pitch !== undefined) {
        yaw += Math.atan2(Math.sin(-yaw), Math.cos(-yaw)) * (1 - Math.exp(-dt * 4.9));
        pitch = T.MathUtils.damp(pitch, goal.pitch, 4.9, dt);
      }
      if (d < 0.014 || Math.hypot(position.x - oldX, position.z - oldZ) < 0.000001) {
        if (!last) goal.route.shift();
        else if (
          goal.pitch === undefined ||
          (Math.abs(Math.sin(yaw / 2)) < 0.01 && Math.abs(pitch - goal.pitch) < 0.004)
        )
          goal = undefined;
      }
    } else {
      const key = (c: string) => Number(keys.has(c));
      yaw += (key("ArrowLeft") + key("KeyQ") - key("ArrowRight") - key("KeyE")) * dt * 1.66;
      const forward = key("KeyW") + key("ArrowUp") - key("KeyS") - key("ArrowDown");
      const right = key("KeyD") - key("KeyA");
      const d = (dt * 2.52) / Math.max(1, Math.hypot(forward, right));
      move(
        (Math.cos(yaw) * right - Math.sin(yaw) * forward) * d,
        (-Math.cos(yaw) * forward - Math.sin(yaw) * right) * d,
      );
    }
    const step = Math.hypot(position.x - oldX, position.z - oldZ);
    movingTime += step;
    bob = T.MathUtils.damp(bob, step > 0 ? 1 : 0, 7, dt);
    position.y = home.y + Math.sin(movingTime * 5.2) * 0.022 * bob;
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    camera.updateMatrixWorld();
    if (deck !== position.z < -3.33) {
      deck = !deck;
      screen.onDeck(deck);
    }
    project();
  }

  let fpsSum = 0,
    fpsCount = 0;
  function draw(now: number) {
    const delta = (now - prior) / 1000;
    prior = now;
    const dt = clamp(delta, 0, 0.09);
    time += dt;
    if (!paused) step(dt);
    lights.time.value = time;
    lights.light.value = T.MathUtils.damp(lights.light.value, lit ? 1 : 0, 12, dt);
    const age = time - showStart;
    const seconds = age < 13 ? 86397 + age : 86280 + (time % 117);
    const stamp = [3600, 60, 1]
      .map((d, i) => String(Math.floor(seconds / d) % (i === 0 ? 24 : 60)).padStart(2, "0"))
      .join(":");
    if (screen.clock.textContent !== stamp) {
      screen.clock.textContent = stamp;
      screen.day.textContent = seconds >= 86400 ? "01 Jan" : "31 Dec";
    }
    sea(time);
    celebrate(age);
    room(seconds, age < 0.31 ? Math.sin((age / 0.31) * Math.PI) : 0);
    renderer.render(scene, camera);
    if (time > 1 && delta < 0.3) {
      fpsSum += delta;
      fpsCount++;
      if (fpsCount >= 65) {
        if (fpsSum > 2.18 && resolution > 0.74) {
          resolution = Math.max(0.72, resolution * 0.8);
          resize();
        }
        fpsSum = 0;
        fpsCount = 0;
      }
    }
    frame = requestAnimationFrame(draw);
  }
  draw(performance.now());
  return {
    act,
    sound: (enabled) => audio.set(enabled),
    pause: (value) => {
      paused = value;
      keys.clear();
      pointer.down = false;
    },
    dispose() {
      cancelAnimationFrame(frame);
      controller.abort();
      observer.disconnect();
      audio.close();
      const textures = new Set<T.Texture>();
      scene.traverse((object) => {
        if (object instanceof T.Mesh || object instanceof T.Sprite || object instanceof T.Points) {
          object.geometry.dispose();
          if (object instanceof T.InstancedMesh) object.dispose();
          const mat = object.material;
          if (mat.map) textures.add(mat.map);
          if (mat instanceof T.ShaderMaterial)
            for (const u of Object.values(mat.uniforms))
              if (u.value instanceof T.Texture) textures.add(u.value);
          mat.dispose();
        }
      });
      textures.forEach((t) => t.dispose());
      renderer.dispose();
      canvas.remove();
    },
  };
}
