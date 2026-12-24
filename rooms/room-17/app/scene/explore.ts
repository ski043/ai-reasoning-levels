import * as T from "three";
import { interior } from "./interior";
import { ocean } from "./ocean";
import { halo } from "./kit";

export function explore(canvas: HTMLCanvasElement, interact: (action: number) => void) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance",
    alpha: false,
  });
  renderer.setClearColor(0x052230);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(55, 1, 0.045, 140);
  const soft = halo();
  const room = interior(scene, soft),
    updateSea = ocean(scene, soft);
  const keys = new Set<string>();
  let yaw = 0,
    pitch = 0,
    clock = 0,
    last = performance.now(),
    show = -100;
  const reset = () => {
    camera.position.set(1.62, 1.92, 4.23);
    yaw = 0.271;
    pitch = -0.094;
  };
  reset();
  room.illuminate(true);
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6, Math.sqrt(3200000 / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = Math.min(88, Math.max(52, (2 * Math.atan(0.93 / camera.aspect) * 180) / Math.PI));
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  const abort = new AbortController(),
    opts = { signal: abort.signal };
  const ray = new T.Raycaster();
  function target(e: PointerEvent) {
    ray.setFromCamera(
      new T.Vector2((e.clientX / canvas.clientWidth) * 2 - 1, 1 - (e.clientY / canvas.clientHeight) * 2),
      camera,
    );
    const hit = ray.intersectObjects(room.actions, false)[0]?.object;
    return room.actions.findIndex((action) => action === hit);
  }
  let drag: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null;
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, pitch, yaw, moved: false };
      canvas.style.cursor = "grabbing";
    },
    opts,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (!drag) {
        canvas.style.cursor = target(e) < 0 ? "grab" : "pointer";
        return;
      }
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      yaw = drag.yaw + dx * 0.004;
      pitch = T.MathUtils.clamp(drag.pitch + dy * 0.004, -1.36, 1.36);
    },
    opts,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      const hit = target(e);
      if (drag && !drag.moved && hit >= 0) interact(hit);
      drag = null;
      canvas.style.cursor = hit >= 0 ? "pointer" : "grab";
    },
    opts,
  );
  canvas.addEventListener(
    "pointercancel",
    () => {
      drag = null;
    },
    opts,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector("dialog[open]")) return;
      if (
        ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)
      ) {
        e.preventDefault();
        keys.add(e.code);
      }
      if (e.code === "KeyR") reset();
    },
    opts,
  );
  window.addEventListener("keyup", (e) => keys.delete(e.code), opts);
  window.addEventListener("blur", () => keys.clear(), opts);
  const canStand = (x: number, z: number) => {
    if (x < -5.14 || x > 5.14 || z > 4.27 || z < -4.04) return false;
    if ((x < -1.03 && Math.abs(z - 0.08) < 2.02) || (x < -3.95 && Math.abs(z) < 3.12)) return false;
    if (Math.abs(x - 0.22) < 0.86 && Math.abs(z + 3.58) < 0.52) return false;
    return ![
      [3.26, -1.9, 1.24],
      [3.89, 2.77, 1.23],
      [2.01, -0.38, 0.92],
      [4.23, -3.42, 1.14],
      [-4.26, -3.53, 0.94],
    ].some(([u, v, r]) => Math.hypot(x - u, z - v) < r);
  };
  const down = (code: string) => Number(keys.has(code));
  let frame = 0;
  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const dt = Math.min(0.067, (now - last) / 1000);
    last = now;
    clock += dt;
    if (document.querySelector("dialog[open]")) keys.clear();
    yaw += (down("ArrowLeft") - down("ArrowRight")) * dt * 1.67;
    const forward = down("KeyW") + down("ArrowUp") - down("KeyS") - down("ArrowDown");
    const right = down("KeyD") - down("KeyA");
    const pace = (dt * 2.32) / Math.max(1, Math.hypot(forward, right));
    const pos = camera.position;
    const x = pos.x + pace * (right * Math.cos(yaw) - forward * Math.sin(yaw));
    const z = pos.z - pace * (forward * Math.cos(yaw) + right * Math.sin(yaw));
    if (canStand(x, pos.z)) pos.x = x;
    if (canStand(pos.x, z)) pos.z = z;
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    room.phase.value = clock;
    updateSea(clock, clock - show);
    room.press(clock - show);
    renderer.render(scene, camera);
  }
  draw(last);
  return {
    reset,
    lights: room.illuminate,
    surprise() {
      show = clock;
    },
    destroy() {
      abort.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      const materials = new Set<T.Material>();
      scene.traverse((obj) => {
        if (
          obj instanceof T.Mesh ||
          obj instanceof T.Points ||
          obj instanceof T.Line ||
          obj instanceof T.Sprite
        ) {
          obj.geometry.dispose();
          materials.add(obj.material);
          if (obj instanceof T.InstancedMesh) obj.dispose();
        }
      });
      for (const mat of materials) {
        for (const item of Object.values(mat)) if (item instanceof T.Texture) item.dispose();
        mat.dispose();
      }
      room.map.dispose();
      renderer.dispose();
    },
  };
}
