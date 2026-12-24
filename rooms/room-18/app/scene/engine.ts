import * as T from "three";
import { refraction } from "./refraction";
import { shading } from "./shading";
import { createOcean } from "./ocean";
import { cabin } from "./cabin";
import { furniture } from "./furniture";
import { controls } from "./console";
import { finishes, reflection } from "./finishes";
import { batch, group, softDisc, vec } from "./forms";
import { SHOW_SECONDS } from "./bloom";

export type Target = "light" | "red";
type Hooks = {
  ready: () => void;
  trigger: (t: Target) => void;
  hover: (t: Target | null, x: number, y: number) => void;
  moved: (value: boolean) => void;
  showEnd: () => void;
};

function lightAt(
  parent: T.Scene,
  color: number,
  x: number,
  y: number,
  z: number,
  power: number,
  radius: number,
) {
  const light = new T.PointLight(color, power, radius, 1.55);
  light.position.set(x, y, z);
  parent.add(light);
  return light;
}

export function start(canvas: HTMLCanvasElement, hooks: Hooks) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.autoClear = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  const camera = new T.PerspectiveCamera(58, 1, 0.035, 100);
  const scene = new T.Scene();
  const map = softDisc();
  const ocean = createOcean(map);
  const m = finishes(),
    stationary = group(scene);
  scene.environment = reflection();
  cabin(stationary, m, map);
  furniture(stationary, m, map);
  batch(stationary);
  const panel = controls(scene, m, map);
  const amb = new T.HemisphereLight(0xffe0bc, 0x7eafda, 0.81);
  const blue = new T.DirectionalLight(0x80e6ff, 1.26);
  blue.position.set(1, 3, -5);
  scene.add(blue, amb);
  const lights = [
    lightAt(scene, 0xff9a47, -3.78, 1.8, -1.84, 6.9, 5.65),
    lightAt(scene, 0xffa054, -3.73, 1.78, 2.15, 6.4, 5.5),
    lightAt(scene, 0xffad54, 1.58, 1.48, -1.1, 3.97, 4.8),
    lightAt(scene, 0xffac61, 2.7, 1.67, 2.77, 5.5, 5.9),
    lightAt(scene, 0xffc779, 0, 3.62, 3.95, 10, 7),
  ];
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  blue.castShadow = true;
  blue.position.set(2, 7, -12);
  blue.shadow.mapSize.set(2048, 2048);
  Object.assign(blue.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 27 });
  blue.shadow.normalBias = 0.014;
  blue.shadow.bias = -0.0003;
  blue.shadow.radius = 5;
  blue.shadow.autoUpdate = false;
  blue.shadow.needsUpdate = true;
  scene.traverse((o) => {
    if (o instanceof T.Mesh && !o.material.transparent) {
      o.receiveShadow = true;
      o.castShadow = true;
    }
  });
  const waterLight = refraction(scene);
  const shadows = shading(scene, camera, renderer);
  const powers = lights.map((l) => l.intensity);
  const lamps: T.Sprite[] = [];
  stationary.traverse((obj) => {
    if (obj instanceof T.Sprite) lamps.push(obj);
  });
  const lampColor = m.lamps.color.clone(),
    stripColor = m.strip.color.clone();

  let yaw = 0,
    pitch = -0.032,
    goalYaw = yaw,
    goalPitch = pitch;
  let on = 1,
    lampsOn = true,
    show = -1,
    paused = false;
  let moved = false,
    first = true,
    returning = false;
  const home = vec(0, 1.845, 3.99);
  let quality = 1;
  const eye = home.clone();
  const keys = new Set<string>();
  const ray = new T.Raycaster();
  let resized = false;
  function size() {
    resized = true;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = w / h;
    camera.aspect = ratio;
    camera.fov = T.MathUtils.radToDeg(2 * Math.atan(0.536 * Math.max(1, 1.69 / Math.max(0.92, ratio))));
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.65, Math.sqrt(2700000 / (w * h))) * quality);
    renderer.setSize(w, h, false);
  }
  const observer = new ResizeObserver(size);
  observer.observe(canvas);
  size();

  function reset() {
    keys.clear();
    goalYaw = Math.round(yaw / (Math.PI * 2)) * Math.PI * 2;
    goalPitch = -0.032;
    returning = true;
  }
  function move(dx: number, dz: number) {
    function blocked(x: number, z: number) {
      if (Math.abs(x) > 4.48 || z > 5.36 || z < -2.38) return true;
      if (x < -0.61 && z > -1.655 && z < 1.907) return true;
      if (x < -3.43 && Math.abs(z) < 2.81) return true;
      for (const [a, b, r] of [
        [1.58, 0.995, 0.76],
        [2.827, -0.85, 1.08],
        [3.5, 3.44, 1.14],
        [2.52, 2.55, 0.81],
        [1.446, -0.981, 0.676],
        [4.04, -1.88, 0.85],
        [-4.12, 4.79, 0.87],
      ]) {
        if ((x - a) ** 2 + (z - b) ** 2 < r * r) return true;
      }
      return false;
    }
    const x = eye.x + Math.cos(yaw) * dx + Math.sin(yaw) * dz;
    const z = eye.z - Math.sin(yaw) * dx + Math.cos(yaw) * dz;
    if (!blocked(x, eye.z)) eye.x = x;
    if (!blocked(eye.x, z)) eye.z = z;
  }
  let dragging = false,
    dist = 0,
    lastX = 0,
    lastY = 0;
  const input = new AbortController();
  const options = { signal: input.signal };
  function hit(x: number, y: number): Target | null {
    const mouse = new T.Vector2((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2);
    ray.setFromCamera(mouse, camera);
    const closest = ray
      .intersectObjects([panel.light, panel.red], true)
      .find((h) => !(h.object instanceof T.Sprite));
    if (!closest) return null;
    if (ray.ray.direction.dot(vec(-0.31, 0.8, 0.5)) > -0.14) return null;
    for (let o: T.Object3D | null = closest.object; o; o = o.parent) {
      if (o === panel.light) return "light";
      if (o === panel.red) return "red";
    }
    return null;
  }
  function unhover() {
    hooks.hover(null, 0, 0);
    canvas.style.cursor = "grab";
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || paused) return;
      canvas.setPointerCapture(e.pointerId);
      dragging = true;
      dist = 0;
      lastX = e.clientX;
      lastY = e.clientY;
    },
    options,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (paused) return;
      if (dragging) {
        const dx = e.clientX - lastX,
          dy = e.clientY - lastY;
        dist += Math.abs(dx) + Math.abs(dy);
        lastX = e.clientX;
        lastY = e.clientY;
        if (dist > 4) {
          returning = false;
          goalYaw += dx * 0.0043;
          goalPitch = T.MathUtils.clamp(goalPitch + dy * 0.0043, -1.44, 1.44);
          hooks.hover(null, 0, 0);
          canvas.style.cursor = "grabbing";
        }
      } else {
        const name = hit(e.clientX, e.clientY);
        canvas.style.cursor = name ? "pointer" : "grab";
        hooks.hover(name, e.clientX, e.clientY);
      }
    },
    options,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (dragging && dist <= 4 && !paused) {
        const t = hit(e.clientX, e.clientY);
        if (t) hooks.trigger(t);
      }
      dragging = false;
      unhover();
    },
    options,
  );
  canvas.addEventListener(
    "pointercancel",
    () => {
      dragging = false;
      unhover();
    },
    options,
  );
  canvas.addEventListener("pointerleave", unhover, options);
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!paused) {
        returning = false;
        move(0, T.MathUtils.clamp(e.deltaY * 0.003, -0.34, 0.34));
        unhover();
      }
    },
    options,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (paused || e.altKey || e.metaKey || e.ctrlKey) return;
      if (
        ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(e.code)
      ) {
        keys.add(e.code);
        returning = false;
        unhover();
        e.preventDefault();
      } else if (!e.repeat) {
        if (e.code === "KeyL") hooks.trigger("light");
        if (e.code === "KeyR") hooks.trigger("red");
        if (e.code === "KeyH" || e.code === "Home") reset();
      }
    },
    options,
  );
  window.addEventListener("keyup", (e) => keys.delete(e.code), options);
  window.addEventListener(
    "blur",
    () => {
      keys.clear();
      dragging = false;
      unhover();
    },
    options,
  );
  function amount(a: string, b: string) {
    return Number(keys.has(a)) - Number(keys.has(b));
  }
  let frame = 0,
    last = performance.now(),
    time = 0,
    elapsed = 0,
    samples = 0;
  const purple = new T.Color(0xe368ff);
  function animate(now: number) {
    frame = requestAnimationFrame(animate);
    const dt = Math.min(Math.max((now - last) * 0.001, 0), 0.084);
    last = now;
    if (document.hidden) return;
    if (paused && !first && show < 0 && Math.abs(on - Number(lampsOn)) < 0.001 && !returning && !resized)
      return;
    resized = false;
    time += dt;
    if (show >= 0) {
      show += dt;
      if (show >= SHOW_SECONDS) {
        show = -1;
        hooks.showEnd();
      }
    }
    if (!paused) {
      const dx = amount("KeyD", "KeyA"),
        dz = amount("KeyS", "KeyW"),
        speed = (dt * 2.11) / Math.max(1, Math.hypot(dx, dz));
      if (dx || dz) move(dx * speed, dz * speed);
      goalYaw += amount("ArrowLeft", "ArrowRight") * dt * 1.53;
      goalPitch = T.MathUtils.clamp(goalPitch + amount("ArrowUp", "ArrowDown") * dt * 1.31, -1.44, 1.44);
    }
    const smooth = 1 - Math.exp(-(returning ? 6 : 15) * dt);
    if (returning) {
      eye.lerp(home, smooth);
      if (eye.distanceTo(home) < 0.001 && Math.abs(yaw - goalYaw) < 0.001) returning = false;
    }
    yaw += smooth * (goalYaw - yaw);
    pitch += smooth * (goalPitch - pitch);
    const away =
      Math.abs(Math.sin(yaw * 0.5)) > 0.055 || Math.abs(pitch + 0.032) > 0.074 || eye.distanceTo(home) > 0.17;
    if (moved !== away) {
      moved = away;
      hooks.moved(away);
    }
    camera.position.copy(eye);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    camera.updateMatrixWorld();
    const strength = ocean.update(time, show);
    const fade = 1 - 0.74 * strength;
    on += ((lampsOn ? 1 : 0) * fade - on) * (1 - Math.exp(-dt * 9));
    lights.forEach((l, i) => (l.intensity = powers[i] * on));
    lamps.forEach((l) => (l.material.opacity = on * 0.72));
    m.lamps.color.copy(lampColor).multiplyScalar(0.035 + 0.965 * on);
    m.strip.color.copy(stripColor).multiplyScalar(0.078 + 0.922 * on);
    scene.environmentIntensity = 0.17 + 0.38 * on;
    amb.intensity = 0.16 + 0.335 * on;
    blue.color.setHex(0x80e6ff).lerp(purple, strength);
    blue.intensity = 0.74 + on * 0.86 + strength * 0.42;
    panel.update(on, show);
    waterLight.update(time, on);
    renderer.clear();
    renderer.render(ocean.scene, camera);
    renderer.clearDepth();
    renderer.render(scene, camera);
    shadows.render();
    if (first) {
      hooks.ready();
      first = false;
    }
    if (time > 1.5) {
      elapsed += dt;
      samples++;
      if (elapsed > 2.15) {
        if (samples / elapsed < 33 && quality > 0.65) {
          quality *= 0.83;
          size();
        }
        elapsed = 0;
        samples = 0;
      }
    }
  }
  frame = requestAnimationFrame(animate);
  return {
    reset,
    pause(value: boolean) {
      paused = value;
      keys.clear();
      unhover();
    },
    light(value: boolean) {
      lampsOn = value;
    },
    surprise() {
      if (show < 0) {
        show = 0;
        reset();
      }
    },
    dispose() {
      input.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      const materials = new Set<T.Material>();
      for (const s of [scene, ocean.scene])
        s.traverse((o) => {
          if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Line || o instanceof T.Sprite) {
            if (!(o instanceof T.Sprite)) o.geometry.dispose();
            if (o instanceof T.InstancedMesh) o.dispose();
            materials.add(o.material);
          }
        });
      for (const material of materials) {
        for (const v of Object.values(material)) if (v instanceof T.Texture) v.dispose();
        if (material instanceof T.ShaderMaterial)
          for (const u of Object.values(material.uniforms))
            if (u.value instanceof T.Texture) u.value.dispose();
        material.dispose();
      }
      waterLight.dispose();
      shadows.dispose();
      blue.shadow.dispose();
      scene.environment?.dispose();
      renderer.dispose();
    },
  };
}
