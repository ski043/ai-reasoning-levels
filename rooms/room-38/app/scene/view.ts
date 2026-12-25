import { midnight } from "./midnight";
import { lens } from "./lens";
import { furnishings, button, toggle, switches } from "./cabinets";
import { christmas } from "./christmas";
import { bed } from "./bed";
import * as T from "three";
import { Craft, lighting, pi, cos, sin } from "./craft";
import { alps } from "./alps";
import { fabrics } from "./textiles";
import { carriage } from "./carriage";

export type Command = "lights" | "surprise" | "reset" | "sound";
export function createView(
  canvas: HTMLCanvasElement,
  activate: (action: Command) => void,
  hover: (hint: string) => void,
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "high-performance",
    alpha: false,
  });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(54, 1, 0.031, 110);
  const filter = lens(renderer, camera);
  const u = lighting(),
    b = new Craft(u);
  const f = fabrics();
  alps(scene, u);
  carriage(b, f);
  bed(b, f);
  christmas(b, f);
  furnishings(b, f);
  scene.add(b.finish());
  const moveSwitch = switches(b, scene);
  const flight = midnight(scene, u);

  const start = { x: 0, z: 3.04, pitch: -0.047, yaw: 0 };
  const at = { ...start },
    target = { ...start };
  let on = true,
    before = performance.now(),
    elapsed = 0,
    surprise = -12000;
  let drag: { x: number; y: number; distance: number } | null = null;
  let over: Command | null = null;
  let blocked = false;
  const keys = new Set<string>();
  // Leave a walking lane along the rug. Resolving each axis separately lets a
  // diagonal move slide past a corner without jumping through the furniture.
  function canWalk(x: number, z: number) {
    if (z < -1.66 || z > 5.21 || Math.abs(x) > 2.76) return false;
    if (x < -0.474 && z < 0.684) return false; // bed
    if (x < -1.743 && z > 1.076) return false; // reading nook
    if (x > 1.965 && z > 2.362) return false; // luggage
    if (x > 0.533 && z < 0.417) return false; // fir and parcels
    return (x - 1.305) ** 2 + (z - 1.189) ** 2 > 0.857 ** 2;
  }
  const showing = () => performance.now() - surprise < 10200;
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const aspect = w / h;
    camera.aspect = aspect;
    camera.fov = T.MathUtils.clamp((2 * Math.atan(0.931 / aspect) * 180) / pi, 49, 82);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(2700000 / (w * h))));
    renderer.setSize(w, h, false);
    filter.resize();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  const stop = new AbortController(),
    opt = { signal: stop.signal };
  const ray = new T.Raycaster();
  function point(e: PointerEvent) {
    if (showing()) {
      over = null;
      canvas.style.cursor = "default";
      hover("");
      return;
    }
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new T.Vector2(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (e.clientY - rect.top)) / rect.height,
      ),
      camera,
    );
    over = null;
    const hit = (x: number, y: number, z: number, r: number) =>
      ray.ray.intersectsSphere(new T.Sphere(new T.Vector3(x, y, z), r));
    if (hit(...button, 0.215)) over = "surprise";
    else if (
      hit(...toggle, 0.185) ||
      hit(-2.49, 1.79, -2.92, 0.36) ||
      hit(-2.98, 2.25, 0.816, 0.32) ||
      hit(-2.98, 2.25, 2.026, 0.32) ||
      hit(2.98, 2.25, -1.581, 0.32) ||
      hit(1.65, 2.2, 5.4, 0.32) ||
      hit(-1.65, 2.2, 5.4, 0.32)
    )
      over = "lights";
    canvas.style.cursor = over ? "pointer" : "grab";
    hover(
      over === "surprise"
        ? "Press the red button"
        : over === "lights"
          ? on
            ? "Turn lights off"
            : "Turn lights on"
          : "",
    );
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (blocked || drag || showing() || e.button !== 0) return;
      canvas.focus({ preventScroll: true });
      drag = { x: e.clientX, y: e.clientY, distance: 0 };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
      hover("");
    },
    opt,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (blocked) return;
      if (!drag) {
        point(e);
        return;
      }
      const speed = 1.45 / canvas.clientHeight;
      drag.distance += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
      target.yaw += (e.clientX - drag.x) * speed;
      target.pitch = T.MathUtils.clamp(target.pitch + (e.clientY - drag.y) * speed, -1.19, 1.16);
      drag.x = e.clientX;
      drag.y = e.clientY;
    },
    opt,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (!drag) return;
      point(e);
      if (drag.distance < 6 && over) activate(over);
      drag = null;
    },
    opt,
  );
  canvas.addEventListener(
    "lostpointercapture",
    () => {
      drag = null;
    },
    opt,
  );
  canvas.addEventListener(
    "pointerleave",
    () => {
      hover("");
    },
    opt,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (blocked || e.altKey || e.ctrlKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowleft", "arrowright", "arrowup", "arrowdown"].includes(k)) {
        keys.add(k);
        e.preventDefault();
      } else if (!e.repeat) {
        if (k === "l") activate("lights");
        if (k === "r") activate("reset");
        if (k === "b") activate("surprise");
        if (k === "m") activate("sound");
      }
    },
    opt,
  );
  window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()), opt);
  window.addEventListener(
    "blur",
    () => {
      keys.clear();
      drag = null;
    },
    opt,
  );
  function walk(forward: number, right: number) {
    const x = target.x - sin(target.yaw) * forward + cos(target.yaw) * right;
    const z = target.z - cos(target.yaw) * forward - sin(target.yaw) * right;
    if (showing()) return;
    if (canWalk(x, target.z)) target.x = x;
    if (canWalk(target.x, z)) target.z = z;
  }
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (blocked) return;
      e.preventDefault();
      walk(-T.MathUtils.clamp(e.deltaY * 0.003, -0.32, 0.32), 0);
    },
    { ...opt, passive: false },
  );

  let frame = 0;
  function render(ms: number) {
    frame = requestAnimationFrame(render);
    const dt = Math.min(Math.max((ms - before) / 1000, 0), 0.067);
    before = ms;
    elapsed += dt;
    u.time.value = elapsed;
    u.lights.value = T.MathUtils.damp(u.lights.value, on ? 1 : 0, 7, dt);
    const since = (performance.now() - surprise) / 1000;
    u.magic.value = T.MathUtils.smoothstep(since, 0.2, 2.3) * (1 - T.MathUtils.smoothstep(since, 7.6, 9.7));
    const held = (key: string, alt: string) => Number(keys.has(key) || keys.has(alt));
    const forward = held("w", "arrowup") - held("s", "arrowdown"),
      right = held("d", "arrowright") - held("a", "arrowleft");
    if (forward || right) {
      const step = (dt * 2.15) / Math.hypot(forward, right);
      walk(forward * step, right * step);
    }
    for (const k of ["x", "z", "yaw", "pitch"] as const)
      at[k] = T.MathUtils.damp(at[k], target[k], k === "x" || k === "z" ? 10 : 16, dt);
    camera.rotation.set(at.pitch, at.yaw, 0, "YXZ");
    camera.position.set(at.x, 1.64, at.z);
    if (since < 10.2) {
      const mix =
        T.MathUtils.smootherstep(since, 0.26, 2.66) * (1 - T.MathUtils.smootherstep(since, 7.83, 10.2));
      camera.position.lerp(new T.Vector3(0, 1.631, -0.71), mix);
      camera.rotation.set(
        at.pitch * (1 - mix) + 0.129 * mix,
        Math.atan2(sin(at.yaw), cos(at.yaw)) * (1 - mix),
        0,
        "YXZ",
      );
    }
    flight(since);
    moveSwitch(since);
    filter.draw(scene);
  }
  render(before);
  return {
    command(action: Command) {
      hover("");
      if (action === "lights") on = !on;
      if (action === "reset") {
        surprise = -12000;
        at.yaw = Math.atan2(sin(at.yaw), cos(at.yaw));
        Object.assign(target, start);
      }
      if (action === "surprise") {
        if (showing()) return false;
        surprise = performance.now();
        canvas.style.cursor = "default";
      }
      return true;
    },
    pause(value: boolean) {
      blocked = value;
      keys.clear();
      drag = null;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      stop.abort();
      scene.traverse((item) => {
        if (item instanceof T.Mesh || item instanceof T.Points || item instanceof T.Line) {
          item.geometry.dispose();
          const material = item.material;
          material.uniforms?.paint?.value?.dispose();
          material.uniforms?.panorama?.value?.dispose();
          material.uniforms?.luna?.value?.dispose();
          material.map?.dispose();
          material.dispose();
        }
      });
      filter.dispose();
      renderer.dispose();
    },
  };
}
