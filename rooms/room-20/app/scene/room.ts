import * as T from "three";
import { group, batch, V, pi } from "./craft";
import { finishes, roomReflections } from "./finishes";
import { architecture, pendants, globes } from "./suite";
import { furniture, controls } from "./furniture";
import { createMarine } from "./marine";
import { shading } from "./shading";
import { lanterns } from "./bloom";
import { ocean } from "./ocean";

type Action = "light" | "red";
type Seat = "bed" | "sofa";
type Target = Action | Seat;

const clamp = T.MathUtils.clamp;

export function initRoom(
  canvas: HTMLCanvasElement,
  onAction: (a: Action) => void,
  onSeat: (active: boolean) => void,
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "high-performance",
    alpha: false,
  });
  const camera = new T.PerspectiveCamera(57, 1, 0.05, 110);
  const post = shading(renderer, camera);
  const scene = new T.Scene();
  scene.environment = roomReflections();
  scene.environmentIntensity = 0.52;
  const f = finishes();
  const water = ocean(scene);
  const animals = createMarine(scene);
  const room = group(scene);
  architecture(room, f);
  pendants(room, f);
  furniture(room, f);
  batch(room);
  const panel = controls(scene, f);
  const amb = new T.HemisphereLight(0xffdfbf, 0xc27c54, 1.06);
  const beam = new T.DirectionalLight(0x97eaff, 1.46);
  beam.position.set(-3, 6, -8);
  scene.add(amb, beam);
  const warm: T.PointLight[] = [];
  function lamp(x: number, y: number, z: number, color: number, intensity: number, reach: number) {
    const lamp = new T.PointLight(color, intensity, reach, 1.8);
    lamp.position.set(x, y, z);
    scene.add(lamp);
    lamp.userData.intensity = intensity;
    warm.push(lamp);
  }
  lamp(-4.25, 2.77, -1.74, 0xffab56, 13.7, 6);
  lamp(-4.73, 1.996, 2.867, 0xffa95a, 8.7, 5.5);
  lamp(4.13, 2.93, -1.97, 0xffaa59, 14.1, 6);
  lamp(2.5, 1.61, 1.31, 0xffba6a, 2.2, 3.2);
  lamp(0, 3.64, 5.67, 0xffbd78, 11.4, 6.7);
  let time = 0,
    surprise = -1,
    lights = true,
    lit = 1,
    stopped = false,
    paused = false,
    zoom = 0;
  let yaw = 0,
    pitch = -0.088,
    lookX = yaw,
    lookY = pitch;
  const start = V(-0.06, 2.045, 5.82);
  const pos = start.clone();
  const move = V();
  camera.position.copy(start);
  const keys = new Set<string>();
  const abort = new AbortController();
  const signal = abort.signal;
  let drag: { x: number; y: number; lx: number; ly: number; id: number; active: boolean } | null = null;
  // A small set of proxy volumes avoids raycasting thousands of reef triangles.
  const pointer = new T.Vector2(),
    pick = new T.Raycaster(),
    point = V();
  const seats = {
    bed: { eye: V(-4.02, 2.03, 0.73), angle: -0.66, exit: V(-0.18, start.y, 0.6) },
    sofa: { eye: V(4.19, 1.75, 1.08), angle: 0.695, exit: V(1.76, start.y, -0.28) },
  };
  let seat: Seat | null = null;
  let easing = 0;
  const targets: Array<[Target, T.Sphere | T.Box3]> = [
    ["light", new T.Sphere(V(-4.99, 1.682, -1.853), 0.288)],
    ["light", new T.Sphere(V(-4.99, 1.682, 2.833), 0.288)],
    ["bed", new T.Box3(V(-5.52, 0.23, -1.38), V(-0.93, 1.24, 2.41))],
    ["bed", new T.Box3(V(-5.41, 0.9, -1.23), V(-4.34, 1.8, 2.15))],
    ["sofa", new T.Box3(V(3.18, 0.25, -1.77), V(5.17, 1.21, 2.53))],
  ];
  for (const [x, z, y, r] of globes) targets.push(["light", new T.Sphere(V(x, y, z), r)]);
  function hover(x: number, y: number): Target | null {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    pointer.set((2 * x) / w - 1, 1 - (2 * y) / h);
    pick.setFromCamera(pointer, camera);
    const hits = pick
      .intersectObjects([panel.button, panel.toggle])
      .filter((hit) => hit.object !== panel.light);
    if (hits.length) return hits[0].object.parent === panel.button ? "red" : "light";
    // Allow a small margin on projected controls when viewed across the room.
    let result: Target | null = null,
      nearest = Infinity;
    for (const kind of ["light", "red"] as const) {
      const object = kind === "light" ? panel.toggle : panel.button;
      object.getWorldPosition(point);
      point.y += 0.052;
      const dist = point.distanceTo(camera.position);
      point.project(camera);
      if (point.z > 1 || point.z < 0) continue;
      const offset = Math.hypot((point.x + 1) * 0.5 * w - x, (1 - point.y) * 0.5 * h - y);
      if (offset < Math.max(16, (h * 0.16) / dist) && offset < nearest) {
        nearest = offset;
        result = kind;
      }
    }
    if (result) return result;
    nearest = Infinity;
    for (const [name, bounds] of targets) {
      const hit =
        bounds instanceof T.Sphere
          ? pick.ray.intersectSphere(bounds, point)
          : pick.ray.intersectBox(bounds, point);
      if (!hit) continue;
      const distance = point.distanceTo(camera.position);
      if (distance < nearest) {
        nearest = distance;
        result = name;
      }
    }
    return result;
  }
  function sit(next: Seat | null) {
    if (next === seat) next = null;
    if (next) {
      pos.copy(seats[next].eye);
      lookX = seats[next].angle + Math.round((yaw - seats[next].angle) / (2 * pi)) * 2 * pi;
      lookY = -0.063;
      zoom = 0;
    } else if (seat) pos.copy(seats[seat].exit);
    seat = next;
    move.set(0, 0, 0);
    easing = 0.91;
    onSeat(!!next);
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || paused) return;
      drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, id: e.pointerId, active: false };
      canvas.setPointerCapture(e.pointerId);
      canvas.focus({ preventScroll: true });
    },
    { signal },
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (paused) return;
      if (!drag) {
        const target = hover(e.clientX, e.clientY);
        canvas.style.cursor = target ? "pointer" : "grab";
        canvas.title =
          target === "light"
            ? "Switch lights"
            : target === "red"
              ? "Press the red button"
              : target && seat === target
                ? "Stand up"
                : target === "bed"
                  ? "Rest on the bed"
                  : target === "sofa"
                    ? "Sit on the sofa"
                    : "";
        return;
      }
      if (!drag.active && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
      drag.active = true;
      canvas.style.cursor = "grabbing";
      const d = 1.94 / canvas.clientHeight;
      lookX += (e.clientX - drag.lx) * d;
      lookY = clamp(lookY + (e.clientY - drag.ly) * d, -1.33, 1.37);
      drag.lx = e.clientX;
      drag.ly = e.clientY;
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (drag && !drag.active) {
        const action = hover(e.clientX, e.clientY);
        if (action === "bed" || action === "sofa") sit(action);
        else if (action) onAction(action);
        canvas.title = "";
      }
      drag = null;
      canvas.style.cursor = "grab";
    },
    { signal },
  );
  canvas.addEventListener(
    "lostpointercapture",
    () => {
      drag = null;
    },
    { signal },
  );
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (paused) return;
      e.preventDefault();
      zoom = clamp(zoom + e.deltaY * 0.023, -19, 12);
    },
    { signal, passive: false },
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (paused || e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "KeyW",
          "KeyS",
          "KeyA",
          "KeyD",
          "KeyQ",
          "KeyE",
        ].includes(e.code)
      ) {
        e.preventDefault();
        keys.add(e.code);
      }
      if (e.repeat) return;
      if (e.code === "Escape" && seat) sit(null);
      if (e.code === "KeyL") onAction("light");
      if (e.code === "KeyR") onAction("red");
      if (e.code === "Home" || e.code === "Digit0") reset();
    },
    { signal },
  );
  window.addEventListener("keyup", (e) => keys.delete(e.code), { signal });
  window.addEventListener(
    "blur",
    () => {
      keys.clear();
      drag = null;
    },
    { signal },
  );
  function reset() {
    seat = null;
    onSeat(false);
    easing = 0.77;
    keys.clear();
    move.set(0, 0, 0);
    pos.copy(start);
    lookY = -0.088;
    lookX = Math.round(yaw / (pi * 2)) * pi * 2;
    zoom = 0;
  }
  let fov = 57,
    pixels = 2200000;
  const size = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!(w * h)) return;
    camera.aspect = w / h;
    fov = clamp(56.2 + (1.72 - camera.aspect) * 14, 48, 79);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.65, Math.sqrt(pixels / (w * h))));
    renderer.setSize(w, h, false);
    post.resize();
    camera.fov = fov + zoom;
    camera.updateProjectionMatrix();
  };
  const resize = new ResizeObserver(size);
  resize.observe(canvas);
  size();
  const axis = (positive: string, negative: string) => Number(keys.has(positive)) - Number(keys.has(negative));
  function collides(x: number, z: number) {
    if (x < -0.66 && z > -1.697 && z < 2.694) return true;
    if (x < -4.09 && z > -2.58 && z < 3.569) return true;
    if (x > 2.89 + 0.24 * (z - 0.3) && z > -2.53 && z < 3.18) return true;
    if (Math.hypot(x - 2.214, z - 1.376) < 1.115) return true;
    if (Math.abs(x) > 4.38 && (z < -2.21 || z > 5.12)) return true;
    return false;
  }
  const step = V();
  function motion(dt: number) {
    lookX += dt * 1.39 * (axis("ArrowLeft", "ArrowRight") + axis("KeyQ", "KeyE"));
    lookY = clamp(lookY + dt * axis("ArrowUp", "ArrowDown"), -1.33, 1.37);
    if (seat && ["KeyW", "KeyA", "KeyS", "KeyD"].some((k) => keys.has(k))) sit(null);
    easing = Math.max(0, easing - dt);
    const f = 1 - Math.exp(-dt * (easing > 0 ? 5.36 : 18));
    yaw += (lookX - yaw) * f;
    pitch += (lookY - pitch) * f;
    step.set(axis("KeyD", "KeyA"), 0, axis("KeyS", "KeyW")).normalize().multiplyScalar(2.39);
    step.applyAxisAngle(T.Object3D.DEFAULT_UP, yaw);
    move.lerp(step, 1 - Math.exp(-dt * 13));
    const x = clamp(pos.x + move.x * dt, -5.23, 5.23),
      z = clamp(pos.z + move.z * dt, -3.46, 6.14);
    if (!seat) {
      if (!collides(x, pos.z)) pos.x = x;
      if (!collides(pos.x, z)) pos.z = z;
    }
    camera.position.lerp(pos, f);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    camera.fov += (fov + zoom - camera.fov) * f;
    camera.updateProjectionMatrix();
  }
  const glows: T.Sprite[] = [];
  scene.traverse((o) => {
    if (o instanceof T.Sprite && o !== panel.light) {
      o.userData.op = o.material.opacity;
      glows.push(o);
    }
  });
  const jelly = lanterns(scene, f.halo);
  const onBulb = new T.Color(0xffebbf),
    offBulb = new T.Color(0x58757a),
    offStrip = new T.Color(0x46372b),
    onStrip = new T.Color(0xffbd67);
  function lighting(dt: number, bloom: number) {
    const desired = lights ? 1 : 0;
    lit += (desired - lit) * (1 - Math.exp(-dt * 9));
    const amount = lit * (1 - bloom * 0.83);
    f.bulb.color.copy(offBulb).lerp(onBulb, amount);
    f.led.color.copy(offStrip).lerp(onStrip, amount);
    panel.toggle.rotation.x = (lit - 0.5) * 0.79;
    for (const s of glows) s.material.opacity = s.userData.op * amount;
    for (const light of warm) light.intensity = light.userData.intensity * amount;
    amb.intensity = 0.074 + 0.86 * amount;
    scene.environmentIntensity = 0.086 + 0.42 * amount;
    beam.intensity = (0.91 + 0.36 * lit) * (1 - 0.57 * bloom);
  }
  let last = performance.now(),
    frame = 0,
    samples = 0,
    duration = 0;
  // Let the first shaders warm up, then reduce resolution on slower GPUs.
  function adapt(delta: number) {
    if (delta <= 0 || delta > 1 || document.hidden || paused || pixels <= 850000 || time < 1) return;
    samples++;
    duration += delta;
    if (samples >= 90 || (samples >= 12 && duration > 2.5)) {
      if (duration > 2.48) {
        pixels = Math.max(850000, Math.min(pixels * 0.7, canvas.width * canvas.height * 0.72));
        size();
      }
      samples = 0;
      duration = 0;
    }
  }
  function tick(now: number) {
    if (stopped) return;
    const elapsed = Math.max(0, (now - last) * 0.001);
    adapt(elapsed);
    const dt = Math.min(0.075, elapsed);
    last = now;
    time += dt;
    if (surprise >= 0) {
      surprise += elapsed;
      if (surprise >= 16) surprise = -1;
    }
    const bloom = surprise < 0 ? 0 : Math.min(1, surprise * 0.61, (16 - surprise) * 0.48);
    motion(dt);
    lighting(dt, bloom);
    jelly(surprise, bloom);
    water(time, bloom);
    animals(time, surprise);
    panel.button.position.y =
      0.241 - (surprise >= 0 && surprise < 0.38 ? 0.047 * Math.sin((pi * surprise) / 0.38) : 0);
    post.draw(scene, time, lit * (1 - bloom));
    frame = requestAnimationFrame(tick);
  }
  tick(last);
  return {
    setLights(on: boolean) {
      lights = on;
    },
    press() {
      surprise = 0;
    },
    pause(value: boolean) {
      paused = value;
      keys.clear();
      drag = null;
    },
    reset,
    dispose() {
      stopped = true;
      cancelAnimationFrame(frame);
      abort.abort();
      resize.disconnect();
      const resources = new Set<T.Texture | T.Material | T.BufferGeometry>();
      function collect(m: T.Material) {
        resources.add(m);
        for (const value of Object.values(m)) if (value instanceof T.Texture) resources.add(value);
        if (m instanceof T.ShaderMaterial)
          for (const { value } of Object.values(m.uniforms))
            if (value instanceof T.Texture) resources.add(value);
      }
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite) {
          resources.add(o.geometry);
          if (Array.isArray(o.material)) o.material.forEach(collect);
          else collect(o.material);
        }
        if (o instanceof T.InstancedMesh) o.dispose();
      });
      for (const obj of resources) obj.dispose();
      scene.environment?.dispose();
      post.dispose();
      renderer.dispose();
    },
  };
}
