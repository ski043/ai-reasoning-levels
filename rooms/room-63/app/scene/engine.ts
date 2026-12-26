import * as T from "three";
import { Craft, batch, group, light, PI } from "./craft";
import { createVista } from "./vista";
import { createBed } from "./bed";
import { hearth } from "./hearth";
import { lodge } from "./lodge";
import { salon, yuletide } from "./salon";
import { railway } from "./railway";
import { softwareLighting } from "./software";
import { midnight } from "./midnight";

type UI = {
  canvas: HTMLCanvasElement;
  lightBtn: HTMLButtonElement;
  redBtn: HTMLButtonElement;
  onLight: (lit: boolean) => void;
  onReady: () => void;
  onOutside: (out: boolean) => void;
};

const clamp = T.MathUtils.clamp;
export function explore(ui: UI) {
  const canvas = ui.canvas;
  // Some browsers run WebGL on a CPU. Avoid multisampling and shadow maps
  // there, and retain the same scene, camera, interactions and lighting.
  const probe = document.createElement("canvas").getContext("webgl2", { powerPreference: "high-performance" });
  const info = probe?.getExtension("WEBGL_debug_renderer_info");
  const software =
    !!info &&
    !!probe &&
    /swiftshader|llvmpipe|software rasterizer/i.test(probe.getParameter(info.UNMASKED_RENDERER_WEBGL));
  probe?.getExtension("WEBGL_lose_context")?.loseContext();
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: !software,
    alpha: false,
    powerPreference: "high-performance",
  });
  const camera = new T.PerspectiveCamera(64, 1, 0.044, 396);
  camera.position.set(0, 1.78, 5.35);
  camera.rotation.order = "YXZ";
  const scene = new T.Scene();
  const world = group(scene);
  const c = new Craft();
  const vista = createVista(scene);
  const car = railway(scene);
  const back = lodge(c, world);
  const setBed = createBed(group(world, -5.415, 0.006, 0.3, PI / 2));
  const fire = hearth(c, world);
  const tree = yuletide(c, world);
  const { button, push } = salon(c, world);
  const key = light(world, 0xffc284, -1.28, 3.02, 0.43, 20, 9, 1.8);
  const side = light(world, 0xffb867, 2.17, 3.21, 1.88, 11, 6.5);
  const hem = new T.HemisphereLight(0xdbe8ff, 0xb78668, 0.86);
  const moon = new T.DirectionalLight(0xa7ccff, 0.55);
  moon.position.set(1, 3, -6);
  scene.add(hem, moon);
  const glows = c.buildGlows(scene);
  batch(world);
  // A static key shadow avoids redrawing six depth maps as the visitor walks.
  renderer.shadowMap.enabled = !software;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  key.castShadow = !software;
  key.shadow.mapSize.set(768, 768);
  key.shadow.camera.near = 0.18;
  key.shadow.bias = -0.001;
  key.shadow.normalBias = 0.018;
  key.shadow.radius = 3;
  world.traverse((item) => {
    if (item instanceof T.Mesh && !item.material.transparent && !item.material.isMeshBasicMaterial) {
      if (software && item.material.map) item.material.map.anisotropy = 1;
      item.castShadow = true;
      item.receiveShadow = true;
    }
  });
  const show = midnight(scene);
  const updateLighting = software ? softwareLighting(scene, world, hem, c.env) : null;
  let lit = true;
  function lights() {
    fire.set(lit);
    setBed(lit);
    tree.intensity = lit ? 3.44 : 1.35;
    glows.dim.value = lit ? 1 : 0.58;
    ui.onLight(lit);
  }
  lights();
  let suspended = false;
  let yaw = 0,
    pitch = -0.09,
    step = 0,
    walk = 0,
    outside = false;
  let dragging = false,
    prevX = 0,
    prevY = 0,
    travel = 0,
    goal: T.Vector3 | null = null;
  let start = -1e6,
    follow = false;
  const keys = new Set<string>();
  const eye = camera.position;
  const home = () => {
    eye.set(0, 1.78, 5.35);
    yaw = 0;
    pitch = -0.09;
    goal = null;
    follow = false;
  };
  function press() {
    start = performance.now() / 1000;
    follow = true;
    goal = null;
    show.start();
  }
  function toggleLight() {
    lit = !lit;
    lights();
    show.click();
  }
  const aborter = new AbortController();
  const opts = { signal: aborter.signal };
  const clear = () => {
    keys.clear();
    dragging = false;
    goal = null;
    walk = 0;
  };
  window.addEventListener("blur", clear, opts);
  window.addEventListener(
    "keydown",
    (e) => {
      if (suspended || e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        [
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "KeyQ",
          "KeyE",
          "ShiftLeft",
          "ShiftRight",
        ].includes(e.code)
      ) {
        keys.add(e.code);
        goal = null;
        follow = false;
        e.preventDefault();
      }
      if (!e.repeat) {
        if (e.code === "KeyL") toggleLight();
        if (e.code === "KeyR") press();
        if (e.code === "Home") home();
      }
    },
    opts,
  );
  window.addEventListener("keyup", (e) => keys.delete(e.code), opts);
  const ray = new T.Raycaster();
  const floor = new T.Plane(new T.Vector3(0, 1, 0), 0);
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (suspended || e.button !== 0) return;
      prevX = e.clientX;
      prevY = e.clientY;
      travel = 0;
      dragging = true;
      canvas.setPointerCapture(e.pointerId);
      follow = false;
      goal = null;
    },
    opts,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (suspended || !dragging) return;
      const dx = e.clientX - prevX,
        dy = e.clientY - prevY;
      const speed = 2.8 / Math.max(canvas.clientWidth, 770);
      yaw -= dx * speed;
      pitch = clamp(pitch - dy * speed, -1.39, 1.36);
      travel += Math.abs(dx) + Math.abs(dy);
      prevX = e.clientX;
      prevY = e.clientY;
    },
    opts,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (!dragging) return;
      dragging = false;
      if (travel > 5 || suspended) return;
      const ndc = new T.Vector2(
        (2 * e.clientX) / canvas.clientWidth - 1,
        1 - (2 * e.clientY) / canvas.clientHeight,
      );
      ray.setFromCamera(ndc, camera);
      if (!ui.redBtn.hidden && ray.intersectObject(push).length) {
        press();
        return;
      }
      if (!ui.lightBtn.hidden && ray.intersectObject(fire.rocker).length) {
        toggleLight();
        return;
      }
      // Clicking through the open doorway takes a full step over the threshold.
      const crossing = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 0, 1), 4.68), new T.Vector3());
      if (crossing && Math.abs(crossing.x) < 1.18 && crossing.y >= -0.03 && crossing.y < 2.9) {
        goal = new T.Vector3(0, 0, outside ? -2.55 : -5.65);
        return;
      }
      goal = ray.ray.intersectPlane(floor, new T.Vector3());
      if (goal) {
        goal.x = clamp(goal.x, -5.2, 5.2);
        goal.z = clamp(goal.z, -6.74, 6.02);
      }
    },
    opts,
  );
  canvas.addEventListener("pointercancel", clear, opts);
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (suspended || e.ctrlKey) return;
      goal = null;
      move(0, clamp(-e.deltaY * 0.003, -0.4, 0.4));
    },
    { ...opts, passive: true },
  );
  const obstacles = [
    [0.32, 1.18, 1.26],
    [3.72, 2.03, 1.18],
    [-3.41, -3.02, 1.28],
    [4.04, -1.41, 1.97],
    [4.7, -2.63, 1.12],
    [-5.02, -1.82, 0.69],
    [-5.02, 2.4, 0.68],
  ];
  function move(right: number, forward: number) {
    const x = eye.x,
      z = eye.z;
    eye.x = clamp(x + right * Math.cos(yaw) - forward * Math.sin(yaw), -5.22, 5.22);
    eye.z = clamp(z - right * Math.sin(yaw) - forward * Math.cos(yaw), -6.85, 6);
    for (const [cx, cz, r] of obstacles) {
      const dx = eye.x - cx,
        dz = eye.z - cz,
        d = Math.hypot(dx, dz);
      if (d < r && d > 0) {
        eye.x = cx + (dx * r) / d;
        eye.z = cz + (dz * r) / d;
      }
    }
    if (eye.x < -2.35 && eye.z < 2.05 && eye.z > -1.47) {
      if (x >= -2.35) eye.x = -2.35;
      else eye.z = z > 0 ? 2.05 : -1.47;
    }
    if (eye.z > 5.38 && Math.abs(eye.x) > 1.86) {
      if (Math.abs(x) <= 1.86) eye.x = Math.sign(eye.x) * 1.86;
      else eye.z = 5.38;
    }
    if (Math.abs(eye.x) > 1.01 && eye.z < -4.36 && eye.z > -5.03) {
      if (z >= -4.36) eye.z = -4.36;
      else if (z <= -5.03) eye.z = -5.03;
      else eye.x = Math.sign(eye.x) * 1.01;
    }
    eye.x = clamp(eye.x, -5.22, 5.22);
    eye.z = clamp(eye.z, -6.85, 6);
    return Math.hypot(x - eye.x, z - eye.z);
  }
  function advance(dt: number) {
    const key = (name: string) => (keys.has(name) ? 1 : 0);
    yaw += (key("ArrowLeft") - key("ArrowRight") + key("KeyQ") - key("KeyE")) * dt * 1.86;
    let right = key("KeyD") - key("KeyA");
    let forward = key("KeyW") - key("KeyS") + key("ArrowUp") - key("ArrowDown");
    let speed = dt * (key("ShiftLeft") || key("ShiftRight") ? 4.8 : 2.78);
    if (goal) {
      let dx = goal.x - eye.x,
        dz = goal.z - eye.z;
      if ((eye.z + 4.68) * (goal.z + 4.68) < 0 && Math.abs(eye.x) > 0.82) {
        dx = -eye.x;
        dz = (outside ? -5.36 : -4.06) - eye.z;
      }
      const d = Math.hypot(dx, dz);
      if (d < 0.055) goal = null;
      else {
        right = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d;
        forward = (-dz * Math.cos(yaw) - dx * Math.sin(yaw)) / d;
        speed = Math.min(speed, d);
      }
    }
    speed /= Math.max(1, Math.hypot(right, forward));
    const distance = move(right * speed, forward * speed);
    if (distance < speed * 0.08) goal = null;
    walk += (Math.min(1, distance * 55) - walk) * Math.min(1, dt * 9);
    step += distance * 4.18;
    eye.y = 1.78 + Math.sin(step) * 0.022 * walk;
    if (outside !== eye.z < -4.68) {
      outside = !outside;
      ui.onOutside(outside);
    }
  }

  const proj = new T.Vector3();
  function anchor(el: HTMLButtonElement, target: T.Object3D, y: number) {
    target.getWorldPosition(proj);
    if (target === fire.switchGroup && (eye.z - proj.z) * 0.66 - (eye.x - proj.x) * 0.75 < 0) {
      el.hidden = true;
      return;
    }
    proj.y += y;
    proj.project(camera);
    const visible = proj.z < 1 && proj.z > 0 && Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1 && !suspended;
    el.hidden = !visible;
    if (visible)
      el.style.transform =
        "translate3d(" +
        (proj.x + 1) * canvas.clientWidth * 0.5 +
        "px," +
        (1 - proj.y) * canvas.clientHeight * 0.5 +
        "px,0) translate(-50%, -50%)";
  }

  let w = 0,
    h = 0,
    ratio = 1,
    lowResolution = false;
  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    camera.aspect = w / h;
    camera.fov = clamp(66 * Math.pow(1.54 / camera.aspect, 0.45), 58, 82);
    camera.updateProjectionMatrix();
    ratio = Math.min(window.devicePixelRatio, 1.66, Math.sqrt((software ? 425000 : 2600000) / (w * h)));
    lowResolution = false;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    glows.resolution.value = h * ratio * 0.91;
  }
  resize();
  let raf = 0,
    last = performance.now() / 1000,
    frames = 0,
    frameTime = 0,
    lastMove = last;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const t = now / 1000,
      dt = clamp(t - last, 0, 0.075);
    last = t;
    if (document.hidden) return;
    if (w !== canvas.clientWidth || h !== canvas.clientHeight) resize();
    if (software) {
      const moving = dragging || keys.size > 0 || !!goal;
      if (moving !== lowResolution) {
        lowResolution = moving;
        const scale = moving ? ratio * 0.73 : ratio;
        renderer.setPixelRatio(scale);
        glows.resolution.value = h * scale * 0.91;
      }
    }
    if (!suspended) {
      // Simulate long frames in small steps so the camera cannot cross walls.
      const elapsed = clamp(t - lastMove, 0, 0.25);
      const steps = Math.max(1, Math.ceil(elapsed / 0.036));
      for (let i = 0; i < steps; i++) advance(elapsed / steps);
    }
    lastMove = t;
    if (follow) {
      const dest = -Math.atan2(-eye.x, Math.max(eye.z + 9, 3));
      yaw += Math.atan2(Math.sin(dest - yaw), Math.cos(dest - yaw)) * Math.min(1, dt * 6);
      pitch += (0.038 - pitch) * Math.min(1, dt * 6);
      if (t - start > 1.5) follow = false;
    }
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    const celebration =
      T.MathUtils.smoothstep(t - start, 0, 0.94) * (1 - T.MathUtils.smoothstep(t - start, 8, 10.5));
    key.intensity = lit ? 20 * (1 - 0.73 * celebration) : 0;
    side.intensity = lit ? 11 * (1 - 0.84 * celebration) : 0;
    back.intensity = lit ? 8 * (1 - 0.74 * celebration) : 0;
    hem.intensity = lit ? 0.86 - 0.48 * celebration : 0.24;
    fire.update(t, celebration);
    vista(t, dt);
    car(t);
    show.update(t - start, outside);
    push.position.y = 0.206 - 0.066 * clamp(1 - (t - start) * 3, 0, 1);
    updateLighting?.();
    renderer.render(scene, camera);
    anchor(ui.lightBtn, fire.switchGroup, 0);
    anchor(ui.redBtn, button, 0.24);
    frames++;
    if (frames === 2) ui.onReady();
    if (frames > 12 && frames < 65) frameTime += dt;
    if (!software && frames === 65 && frameTime > 1.4) {
      ratio *= frameTime > 2.2 ? 0.69 : 0.83;
      renderer.setPixelRatio(ratio);
      glows.resolution.value = h * ratio * 0.91;
    }
  }
  raf = requestAnimationFrame(frame);
  return {
    press,
    toggleLight,
    home,
    sound: (value: boolean) => show.sound(value),
    pause: (v: boolean) => {
      clear();
      suspended = v;
    },
    dispose: () => {
      cancelAnimationFrame(raf);
      aborter.abort();
      show.dispose();
      const textures = new Set<T.Texture>();
      scene.traverse((o) => {
        if ("geometry" in o && o.geometry instanceof T.BufferGeometry) o.geometry.dispose();
        if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite || o instanceof T.Line)
          for (const m of [o.material].flat()) {
            for (const key in m) if (m[key] instanceof T.Texture) textures.add(m[key]);
            if (m.uniforms)
              for (const u of Object.values(m.uniforms) as T.Uniform[])
                if (u.value instanceof T.Texture) textures.add(u.value);
            m.dispose();
          }
      });
      for (const tex of textures) tex.dispose();
      key.shadow.dispose();
      renderer.dispose();
    },
  };
}
