import * as T from "three";
import { loadAssets, buildInn } from "./assets";
import { cachedFilm, film } from "./film";
import { SuiteSound } from "./audio";
import { DURATION } from "./koi";
import { threshold } from "./places";
import { fixtures } from "./fixtures";
import { landscape } from "./landscape";
import { walk, type WalkEvents } from "./walk";

export function launch(
  canvas: HTMLCanvasElement,
  events: WalkEvents,
  ready: () => void,
  fail: (error: unknown) => void
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: false,
    powerPreference: "high-performance",
  });
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const lowPower =
    !!info &&
    /swiftshader|llvmpipe|software|lavapipe|softpipe/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  const scene = new T.Scene();
  const inn = new T.Group();
  scene.add(inn);
  const camera = new T.PerspectiveCamera(60, 1, 0.034, 500);
  camera.layers.enable(1);
  camera.rotation.order = "YXZ";
  const uniforms = {
    dimensions: { value: new T.Vector2() },
    floorReflection: { value: null as T.Texture | null },
    lamps: { value: 1 },
    festival: { value: 0 },
    clock: { value: 0 },
    flash: { value: new T.Vector3() },
  };
  let optical: ReturnType<typeof film> | undefined;
  let outside: ReturnType<typeof landscape> | undefined;
  let details: ReturnType<typeof fixtures> | undefined;
  const ctrl = new AbortController();
  const options = { signal: ctrl.signal };
  const movement = walk(canvas, camera, events, ctrl.signal);
  let resolution = 1,
    frames = 0,
    sample = 0;
  let panelOpen = false,
    intersects = true,
    visible = !document.hidden,
    redraw = true;
  const size = () => {
    redraw = true;
    const w = canvas.clientWidth || 1,
      h = canvas.clientHeight || 1;
    camera.aspect = w / h;
    camera.fov = Math.max(60, Math.min(76, (2 * Math.atan(1.023 / camera.aspect) * 180) / Math.PI));
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(
      resolution * Math.min(1.6, window.devicePixelRatio, Math.sqrt((lowPower ? 1300000 : 3300000) / (w * h)))
    );
    renderer.setSize(w, h, false);
    optical?.resize();
  };
  size();
  window.addEventListener("resize", size, options);
  let audio: SuiteSound | undefined;
  let raf = 0,
    previous = 0,
    walked = 0,
    direction = 1;
  let lamp = 1,
    pressed = -100,
    fromDeck = false,
    show = false;
  const animate = (ms: number) => {
    if (visible) raf = requestAnimationFrame(animate);
    if (panelOpen && previous && ms - previous < 80) return;
    // On a software rasterizer, keep the last frame behind a dialog. This
    // leaves the CPU and graphics queue available for the reservation desk
    // and other rooms, while the real-time booking countdown keeps ticking.
    if (panelOpen && lowPower && !redraw) {
      previous = ms;
      audio?.frame(camera.position.z < threshold, -1);
      return;
    }
    const dt = previous ? Math.min(lowPower ? 0.28 : 0.1, Math.max(0, (ms - previous) / 1000)) : 0;
    previous = ms;
    // Keep the interface at native resolution. On slower GPUs reduce the
    // drawing buffer only after several seconds of sustained slow frames.
    if (!lowPower && !panelOpen && resolution > 0.67) {
      frames++;
      sample += dt;
      if (sample > 2.5) {
        if (frames / sample < 34) {
          resolution *= 0.84;
          size();
        }
        frames = sample = 0;
      }
    }
    const t = (uniforms.clock.value += dt);
    uniforms.lamps.value += (lamp - uniforms.lamps.value) * (1 - Math.exp(-dt * 12));
    const elapsed = t - pressed;
    const press = elapsed < 0.48 ? Math.sin(Math.min(1, elapsed / 0.48) * Math.PI) ** 0.52 : 0;
    const { x, z } = camera.position;
    movement.update(dt);
    walked += Math.hypot(x - camera.position.x, z - camera.position.z);
    if (walked > 0.722) {
      audio?.step(direction * 0.19);
      direction *= -1;
      walked = 0;
    }
    audio?.frame(camera.position.z < threshold, show ? elapsed : -1);
    if (show && elapsed >= DURATION) {
      show = false;
      events.onMidnight(false);
      movement.finishShow();
    }
    details?.(t, press, show ? elapsed : -1);
    outside?.update(renderer, camera, show ? elapsed : -100, fromDeck);
    optical?.render();
    redraw = false;
  };
  // The hotel can embed multiple rooms. An off-screen room should consume
  // neither frame time nor audio, even when its iframe remains mounted.
  const visibility = () => {
    const next = intersects && !document.hidden;
    if (visible === next) return;
    visible = next;
    audio?.visible(visible);
    previous = 0;
    if (!visible) cancelAnimationFrame(raf);
    else if (optical) raf = requestAnimationFrame(animate);
  };
  const observer = new IntersectionObserver(([entry]) => {
    intersects = entry.isIntersecting;
    visibility();
  });
  observer.observe(canvas);
  document.addEventListener("visibilitychange", visibility, options);
  loadAssets(lowPower)
    .then((assets) => {
      if (ctrl.signal.aborted) return;
      buildInn(inn, assets, uniforms, lowPower);
      details = fixtures(scene, uniforms);
      outside = landscape(scene, inn, assets, uniforms, (x, size) => audio?.firework(x, size), lowPower);
      if (lowPower) inn.traverse((o) => o.layers.set(2));
      optical = (lowPower ? cachedFilm : film)(renderer, scene, camera, uniforms);
      animate(performance.now());
      ready();
    })
    .catch((error) => {
      cancelAnimationFrame(raf);
      fail(error);
    });

  return {
    sound(on: boolean) {
      if (on && !audio) audio = new SuiteSound();
      audio?.enable(on);
    },
    lamp(on: boolean) {
      lamp = on ? 1 : 0;
      audio?.click();
    },
    press() {
      if (uniforms.clock.value - pressed < 0.65) return;
      audio?.click(true);
      pressed = uniforms.clock.value;
      fromDeck = movement.showWindow();
      show = true;
      events.onMidnight(true);
    },
    travel: movement.travel,
    pause(active: boolean) {
      panelOpen = active;
      movement.pause(active);
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      ctrl.abort();
      audio?.dispose();
      scene.traverse((m) => {
        if (m instanceof T.Mesh || m instanceof T.Points || m instanceof T.Line) {
          m.geometry.dispose();
          for (const mat of [m.material].flat()) {
            mat.map?.dispose();
            if (mat.uniforms)
              for (const u of Object.values(mat.uniforms) as { value: unknown }[])
                if (u.value instanceof T.Texture) u.value.dispose();
            mat.dispose();
          }
        }
      });
      outside?.dispose();
      optical?.dispose();
      renderer.dispose();
    },
  };
}
export type Engine = ReturnType<typeof launch>;
