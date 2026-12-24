import * as THREE from "three";
import { BLOOM_LENGTH, moonrise } from "./bloom";
import { cabinMirror, lampGlows, instruments } from "./instruments";
import { school } from "./schools";
import { whaleShark } from "./animals";
import { createOcean, marineSnow, createGarden } from "./water";
import { loadInterior } from "./interior";
import { home, walking, windowView, type Seat } from "./walk";
import { oceanAudio } from "./sound";

export type Action =
  "lights" | "surprise" | "window" | "reset" | "sound" | "book" | "help" | Seat | "stand";
export type SuiteState = {
  lights: boolean;
  sound: boolean;
  active: boolean;
  atWindow: boolean;
  seat: Seat | null;
};
type ControllerEvents = {
  change: (status: SuiteState) => void;
  open: (panel: "book" | "help") => void;
  notify: (message: string) => void;
};

const shortcuts: Record<string, Action> = {
  KeyL: "lights",
  KeyR: "surprise",
  KeyV: "window",
  KeyH: "reset",
  Home: "reset",
  KeyB: "book",
  KeyM: "sound",
  Slash: "help",
  Digit1: "bed",
  Digit2: "chair",
  Escape: "stand",
};
const motionKeys = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ShiftLeft",
  "ShiftRight",
]);
const lamps = [
  [-3.379, 1.23, -2.194],
  [-3.379, 1.23, 1.664],
  [2.422, 2.03, -1.797],
  [3.47, 1.35, 0.84],
];

export async function createSuite(canvas: HTMLCanvasElement, hint: HTMLElement, events: ControllerEvents) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, 1, 0.035, 130);
  const { cabin, garden, uniforms } = await loadInterior();
  const shark = whaleShark(uniforms);
  const bloom = moonrise(uniforms);
  const panel = instruments(uniforms);
  const mirror = cabinMirror();
  const sound = oceanAudio();
  const walk = walking(camera);
  const state: SuiteState = { lights: true, sound: false, active: false, atWindow: false, seat: null };
  let age = BLOOM_LENGTH,
    paused = false;
  scene.background = new THREE.Color(0x06364f);
  // The reef is only visible through the glass. Use the aperture as a
  // conservative bound for the underwater shaders in both camera passes,
  // including the reflected view from the bar mirror.
  const exterior = [
    bloom.mesh,
    school(uniforms, true),
    school(uniforms, false),
    createGarden(garden, uniforms),
    createOcean(uniforms),
    marineSnow(uniforms),
  ];
  const pane = new THREE.Sphere(new THREE.Vector3(0, 1.865, -3.29), 3.65);
  for (const mesh of exterior) mesh.geometry.boundingSphere = pane;
  scene.add(cabin, panel.panel, lampGlows(uniforms), mirror, shark.visitor, ...exterior);

  let pixelBudget = 3_000_000;
  const resize = () => {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65, Math.sqrt(pixelBudget / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    walk.move(0);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const changed = () => events.change({ ...state });
  function perform(action: Action) {
    if (paused) return;
    clearHint();
    if (action === "book" || action === "help") {
      if (action === "book") sound.ping();
      events.open(action);
      return;
    }
    if (action === "sound") {
      void sound
        .toggle()
        .then((value) => {
          state.sound = value;
          changed();
        })
        .catch(() => events.notify("Sound is unavailable in this browser."));
      return;
    }
    if (action === "lights") {
      state.lights = !state.lights;
      sound.click();
    }
    if (action === "surprise") {
      if (age < 0.45) return;
      age = 0;
      state.active = true;
      sound.click();
      sound.bloom();
      walk.aimAtWindow();
    }
    if (action === "window" || action === "reset") {
      walk.go(action === "reset" || walk.atGlass() ? home : windowView);
      state.atWindow = walk.atGlass();
    }
    if (action === "stand") walk.stand();
    if (action === "chair" || action === "bed") walk.sit(action);
    state.seat = walk.activeSeat();
    changed();
  }

  const temp = new THREE.Vector3();
  const aim = new THREE.Ray();
  const volumes: [Action | null, THREE.Box3][] = [
    [
      "lights",
      new THREE.Box3(new THREE.Vector3(-1.285, 1.466, 3.852), new THREE.Vector3(-1.055, 2.334, 4.052)),
    ],
    [
      "lights",
      new THREE.Box3(new THREE.Vector3(1.055, 1.466, 3.852), new THREE.Vector3(1.285, 2.334, 4.052)),
    ],
    [
      "lights",
      new THREE.Box3(new THREE.Vector3(-0.399, 3.337, 0.041), new THREE.Vector3(0.399, 3.602, 0.839)),
    ],
    ["book", new THREE.Box3(new THREE.Vector3(3.026, 0.87, 0.79), new THREE.Vector3(3.571, 1.016, 1.379))],
    [
      "bed",
      new THREE.Box3(new THREE.Vector3(-3.57, 0.315, -1.43), new THREE.Vector3(-0.735, 0.879, 0.925)),
    ],
    ["bed", new THREE.Box3(new THREE.Vector3(-3.56, 0.84, -1.32), new THREE.Vector3(-2.68, 1.362, 0.781))],
    [
      "chair",
      new THREE.Box3(new THREE.Vector3(1.935, 0.233, -1.963), new THREE.Vector3(2.93, 0.9, -0.996)),
    ],
    [
      "chair",
      new THREE.Box3(new THREE.Vector3(2.28, 0.854, -2.105), new THREE.Vector3(2.983, 1.338, -1.41)),
    ],
    [null, new THREE.Box3(new THREE.Vector3(0.811, 0.42, -0.63), new THREE.Vector3(1.841, 0.708, 0.412))],
  ];
  const intersection = new THREE.Vector3();
  const hit = (x: number, y: number): Action | null => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    const screenScale = (h * 0.5) / Math.tan((camera.fov * Math.PI) / 360);
    const distance = (p: THREE.Vector3, r: number, smallest: number) => {
      p.applyMatrix4(camera.matrixWorldInverse);
      if (p.z >= 0) return Infinity;
      const k = -screenScale / p.z;
      return Math.hypot(x - w * 0.5 - p.x * k, y - h * 0.5 + p.y * k) / Math.max(smallest, r * k);
    };
    const press = distance(panel.red.localToWorld(temp.set(0, 0.038, 0)), 0.105, 24);
    const toggle = distance(panel.knob.localToWorld(temp.set(0, 0.019, 0)), 0.112, 25);
    const base = distance(panel.knob.localToWorld(temp.set(0, -0.055, 0)), 0.085, 22);
    if (press < 1 || toggle < 1 || base < 1) return press < Math.min(toggle, base) ? "surprise" : "lights";
    if (distance(temp.set(3.35, 1.018, 1.675), 0.286, 24) < 1) return "book";
    for (const [i, [px, py, pz]] of lamps.entries()) {
      if (distance(temp.set(px, py, pz), i === 2 ? 0.356 : 0.235, 19) < 1) return "lights";
    }
    const ray = temp
      .set((2 * x) / w - 1, 1 - (2 * y) / h, 0.5)
      .unproject(camera)
      .sub(camera.position);
    aim.set(camera.position, ray.normalize());
    let closest = Infinity;
    let object: Action | null = null;
    for (const [name, box] of volumes) {
      if (name && name === walk.activeSeat()) continue;
      if (aim.intersectBox(box, intersection)) {
        const d = intersection.distanceTo(camera.position);
        if (d < closest) {
          closest = d;
          object = name;
        }
      }
    }
    if (closest < Infinity) return object;
    if (ray.z >= 0) return null;
    const p = ray.multiplyScalar((-3.288 - camera.position.z) / ray.z).add(camera.position);
    const dx = Math.max(0, Math.abs(p.x) - 2.111),
      dy = Math.max(0, Math.abs(p.y - 1.865) - 0.242);
    return dx * dx + dy * dy < 1.34 ? "window" : null;
  };
  let pointer: number | undefined;
  let startX = 0,
    startY = 0,
    lastX = 0,
    lastY = 0,
    dragged = false;
  let hintTimer = 0;
  function clearHint() {
    hint.hidden = true;
    canvas.style.cursor = "grab";
    clearTimeout(hintTimer);
  }
  function hover(e: PointerEvent) {
    const action = hit(e.clientX, e.clientY);
    clearHint();
    if (!action) return;
    canvas.style.cursor = action === "window" ? (state.atWindow ? "zoom-out" : "zoom-in") : "pointer";
    if (action === "window") return;
    hint.textContent =
      action === "lights"
        ? state.lights
          ? "Switch lights off"
          : "Switch lights on"
        : action === "book"
          ? "Book a stay"
          : action === "chair"
            ? "Sit in the armchair"
            : action === "bed"
              ? "Rest on the bed"
              : "Press red button";
    hint.hidden = false;
    hint.style.left = Math.max(88, Math.min(canvas.clientWidth - 88, e.clientX)) + "px";
    hint.style.top = Math.max(51, e.clientY - 18) + "px";
    hintTimer = window.setTimeout(clearHint, 2400);
  }
  function startDrag(e: PointerEvent) {
    if (paused || e.button !== 0 || !e.isPrimary) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    dragged = false;
    startX = lastX = e.clientX;
    startY = lastY = e.clientY;
    clearHint();
    canvas.style.cursor = "grabbing";
  }
  function drag(e: PointerEvent) {
    if (paused || !e.isPrimary) return;
    if (e.pointerId !== pointer) {
      hover(e);
      return;
    }
    if (Math.hypot(startX - e.clientX, startY - e.clientY) > 4) dragged = true;
    const k = (1.51 * camera.fov * Math.PI) / (180 * canvas.clientHeight);
    if (dragged) walk.look((e.clientX - lastX) * k, (e.clientY - lastY) * k);
    lastX = e.clientX;
    lastY = e.clientY;
  }
  function stopDrag(e: PointerEvent) {
    if (pointer !== e.pointerId) return;
    pointer = undefined;
    clearHint();
    if (paused || dragged || e.type !== "pointerup") return;
    const action = hit(e.clientX, e.clientY);
    if (action) perform(action);
  }
  function wheel(e: WheelEvent) {
    if (paused || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    clearHint();
    walk.zoom(THREE.MathUtils.clamp(e.deltaY * (e.deltaMode === 1 ? 0.82 : 0.031), -4, 4));
  }
  function down(e: KeyboardEvent) {
    if (paused || e.metaKey || e.ctrlKey || e.altKey) return;
    if (motionKeys.has(e.code)) {
      e.preventDefault();
      clearHint();
      walk.press(e.code);
    }
    if (e.code === "Escape" && !walk.activeSeat()) return;
    if (!e.repeat && shortcuts[e.code]) {
      e.preventDefault();
      perform(shortcuts[e.code]);
    }
  }
  function release() {
    pointer = undefined;
    clearHint();
    walk.release();
  }
  const abort = new AbortController();
  const opts = { signal: abort.signal };
  window.addEventListener("keydown", down, opts);
  window.addEventListener("keyup", (e) => walk.lift(e.code), opts);
  // An embedded frame can briefly blur during a click. The canvas still
  // owns the pointer until pointerup, pointercancel or lostpointercapture.
  window.addEventListener(
    "blur",
    () => {
      walk.release();
      if (pointer === undefined || !canvas.hasPointerCapture(pointer)) {
        pointer = undefined;
        clearHint();
      }
    },
    opts,
  );
  document.addEventListener(
    "visibilitychange",
    () => {
      release();
      sound.visibility(document.hidden);
    },
    opts,
  );
  canvas.addEventListener("pointerdown", startDrag, opts);
  canvas.addEventListener("pointermove", drag, opts);
  canvas.addEventListener("pointerup", stopDrag, opts);
  canvas.addEventListener("pointercancel", stopDrag, opts);
  canvas.addEventListener("lostpointercapture", stopDrag, opts);
  canvas.addEventListener("pointerleave", clearHint, opts);
  canvas.addEventListener("wheel", wheel, { ...opts, passive: false });

  let then = performance.now(),
    samples = 0,
    elapsed = 0;
  function frame(time: number) {
    if (document.hidden) {
      then = time;
      return;
    }
    if (paused && time - then < 62) return;
    const step = (time - then) / 1000;
    const dt = THREE.MathUtils.clamp(step, 0, 0.08);
    then = time;
    // Reduce the pixel cost on slower displays, ignoring background tabs,
    // long pauses and the intentionally lower cadence behind the reservation sheet.
    if (!paused && step > 0.003 && step < 0.15) {
      elapsed += step;
      samples++;
      if (elapsed > 2.6) {
        const rate = samples / elapsed;
        const old = pixelBudget;
        if (rate < 42) pixelBudget = Math.max(820_000, pixelBudget * 0.72);
        else if (rate > 58) pixelBudget = Math.min(3_000_000, pixelBudget * 1.12);
        if (old !== pixelBudget) resize();
        samples = elapsed = 0;
      }
    }
    if (!paused) walk.move(dt);
    if (state.seat !== walk.activeSeat()) {
      state.seat = walk.activeSeat();
      changed();
    }
    age += dt;
    if (state.active && age >= BLOOM_LENGTH) {
      state.active = false;
      changed();
    }
    if (state.atWindow !== walk.atGlass()) {
      state.atWindow = walk.atGlass();
      changed();
    }
    uniforms.clock.value += dt;
    uniforms.lights.value = THREE.MathUtils.damp(uniforms.lights.value, Number(state.lights), 11, dt);
    bloom.update(age);
    panel.update(uniforms.lights.value, 1 - THREE.MathUtils.smoothstep(age, 0.138, 0.39));
    shark.update(uniforms.clock.value);
    sound.update();
    renderer.render(scene, camera);
  }
  frame(then);
  renderer.setAnimationLoop(frame);
  return {
    perform,
    pause(p: boolean) {
      paused = p;
      release();
    },
    dispose() {
      renderer.setAnimationLoop(null);
      abort.abort();
      release();
      sound.dispose();
      observer.disconnect();
      mirror.dispose();
      scene.remove(mirror);
      mirror.geometry.dispose();
      const unique = new Set<THREE.BufferGeometry | THREE.Material>();
      scene.traverse((node) => {
        if (node instanceof THREE.Mesh || node instanceof THREE.Points) {
          unique.add(node.geometry);
          unique.add(node.material);
        }
      });
      for (const obj of unique) obj.dispose();
      for (const u of Object.values(uniforms)) if (u.value instanceof THREE.Texture) u.value.dispose();
      renderer.dispose();
    },
  };
}

export type Suite = Awaited<ReturnType<typeof createSuite>>;
