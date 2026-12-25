import * as THREE from "three";
import { installControls, addSteam } from "./console";
import { nightFlight } from "./sleigh";
import { kindle } from "./fire";
import { furnish } from "./interior";
import { landscape } from "./landscape";
import { destinations, hotspots, Navigation, smooth } from "./navigation";
import type { RoomAction, ViewName } from "./views";

type Events = {
  action: (action: RoomAction) => void;
  cursor: (text: string, x: number, y: number) => void;
  explore: () => void;
  flying: (state: boolean) => void;
};

function release(scene: THREE.Scene) {
  const used = new Set<THREE.Texture>();
  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line)) return;
    obj.geometry.dispose();
    for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (m instanceof THREE.ShaderMaterial)
        for (const { value } of Object.values(m.uniforms))
          if (value instanceof THREE.Texture) used.add(value);
      m.dispose();
    }
  });
  for (const image of used) image.dispose();
}

export async function createRoom(canvas: HTMLCanvasElement, events: Events) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.035, 230);
  const uniforms = { clockTime: { value: 0 }, lights: { value: 1 }, flight: { value: 0 } };
  let quality = 1;
  const resize = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const resolution = Math.min(devicePixelRatio, 1.6, Math.sqrt(3050000 / (w * h))) * quality;
    renderer.setPixelRatio(resolution);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = THREE.MathUtils.clamp(
      THREE.MathUtils.radToDeg(2 * Math.atan(0.956 / camera.aspect)),
      54,
      78,
    );
    camera.updateProjectionMatrix();
  };
  resize();
  let info: Awaited<ReturnType<typeof furnish>>;
  let updateLand: ReturnType<typeof landscape>;
  try {
    const interior = furnish(scene, uniforms, renderer);
    updateLand = landscape(scene, uniforms);
    info = await interior;
  } catch (error) {
    release(scene);
    renderer.dispose();
    throw error;
  }
  const controls = installControls(scene, uniforms);
  addSteam(scene, info.steam, uniforms);
  kindle(scene, uniforms);
  const updateSleigh = nightFlight(scene);
  const navigation = new Navigation(canvas, camera, hotspots(controls.button, controls.toggle), events);
  const size = new ResizeObserver(resize);
  size.observe(canvas);

  let busy = false,
    flying = false,
    elapsed = 0;
  let previous = performance.now(),
    sample = 0,
    frames = 0;
  let lightLevel = 1;
  const finishFlight = () => {
    if (!flying) return;
    flying = false;
    uniforms.flight.value = 0;
    navigation.lock(busy);
    navigation.transition(destinations.suite, 1.381);
    controls.update(0);
    events.flying(false);
  };
  const draw = () => {
    const now = performance.now();
    const gap = now - previous;
    if (document.hidden) {
      previous = now;
      return;
    }
    // Keep the scenery moving gently under the reservation form without
    // competing with keyboard input and scrolling for a full frame budget.
    if (busy && gap < 36) return;
    const dt = THREE.MathUtils.clamp(gap * 0.001, 0, 0.089);
    previous = now;
    uniforms.clockTime.value += dt;
    if (flying) {
      elapsed += dt;
      uniforms.flight.value = smooth(0.97, 4.71, elapsed) * (1 - smooth(11.7, 15.6, elapsed));
      if (elapsed > 15.71) finishFlight();
    }
    const travel = uniforms.flight.value;
    const target = navigation.lights ? 1 : 0;
    lightLevel = THREE.MathUtils.damp(lightLevel, target, 15, dt);
    uniforms.lights.value = lightLevel * (1 - 0.88 * travel);
    controls.update(flying ? smooth(0, 0.08, elapsed) * (1 - smooth(0.19, 0.419, elapsed)) : 0);
    navigation.update(busy ? 0 : dt);
    updateLand(travel);
    updateSleigh(flying ? elapsed : 0, camera.aspect);
    renderer.render(scene, camera);
    // Settle at a smaller pixel budget on integrated GPUs. This does not
    // change the amount of scenery, the antialiasing or the interaction speed.
    if (!busy && gap > 0.5) {
      frames++;
      sample += Math.min(250, gap);
    }
    if (sample > 2300) {
      const fps = (frames * 1000) / sample;
      const before = quality;
      if (fps < 35) quality = Math.max(0.53, quality * 0.84);
      else if (fps > 55) quality = Math.min(1, quality * 1.096);
      if (quality !== before) resize();
      frames = 0;
      sample = 0;
    }
  };
  draw();
  renderer.setAnimationLoop(draw);
  return {
    displayPass: info.displayPass,
    goTo(name: ViewName) {
      navigation.goto(name);
    },
    switchLights(on: boolean) {
      navigation.lights = on;
    },
    setSound(on: boolean) {
      navigation.sound = on;
    },
    pause(value: boolean) {
      busy = value;
      navigation.lock(busy || flying);
    },
    press() {
      if (flying || busy) return;
      flying = true;
      elapsed = 0;
      navigation.lock(true);
      navigation.transition({ ...destinations.window, z: -2.68, pitch: 0.051 }, 2.666);
      events.flying(true);
    },
    finishFlight,
    dispose() {
      size.disconnect();
      renderer.setAnimationLoop(null);
      navigation.dispose();
      info.displayPass();
      release(scene);
      renderer.resetState();
      renderer.dispose();
    },
  };
}

export type Room = Awaited<ReturnType<typeof createRoom>>;
