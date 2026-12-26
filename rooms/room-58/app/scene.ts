import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { sky, tower, halo, textile, paint } from "./art";

export function createRoom(
  canvas: HTMLCanvasElement,
  trigger: (action: string) => void,
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(65, 1, 0.025, 150);
  camera.position.set(0, 1.67, 4.7);
  camera.rotation.order = "YXZ";
  const mat = (color: string, metalness = 0) =>
    new T.MeshStandardMaterial({ color, metalness, roughness: 0.48 });
  const flat = (color: string) => new T.MeshBasicMaterial({ color });
  const gold = mat("#eda95a", 0.36),
    wood = mat("#552331"),
    dark = mat("#191529"),
    wall = mat("#154048"),
    teal = mat("#087077"),
    ivory = mat("#ffdfbd"),
    wine = mat("#992343"),
    trim = flat("#ffd28a"),
    lamp = flat("#ffe7a5"),
    red = flat("#ff1836");
  type M = T.Material;
  function mesh(g: T.BufferGeometry, m: M, x: number, y: number, z: number) {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    scene.add(o);
    return o;
  }
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    m: M,
    r = 0,
  ) =>
    mesh(
      r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d),
      m,
      x,
      y,
      z,
    );
  const cyl = (
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    m: M,
    top = r,
  ) => mesh(new T.CylinderGeometry(top, r, h, 32), m, x, y, z);
  function orb(x: number, y: number, z: number, r: number, m: M) {
    return mesh(new T.SphereGeometry(r, 32, 20), m, x, y, z);
  }
  function ring(
    x: number,
    y: number,
    z: number,
    r: number,
    t: number,
    m: M,
    start = 0,
    len = Math.PI * 2,
  ) {
    const o = mesh(new T.TorusGeometry(r, t, 8, 80, len), m, x, y, z);
    o.rotation.z = start;
    return o;
  }
  const glowMap = halo();
  function glow(
    x: number,
    y: number,
    z: number,
    size: number,
    color: string,
    opacity = 0.55,
  ) {
    const sprite = new T.Sprite(
      new T.SpriteMaterial({
        map: glowMap,
        color,
        transparent: true,
        opacity,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sprite.scale.setScalar(size);
    sprite.position.set(x, y, z);
    scene.add(sprite);
    return sprite;
  }
  const lights: T.PointLight[] = [];
  function light(x: number, y: number, z: number, p: number) {
    const l = new T.PointLight(0xffac61, p, 7, 1.65);
    l.position.set(x, y, z);
    scene.add(l);
    lights.push(l);
  }
  scene.add(new T.HemisphereLight(0xffe1ff, 0xb388c8, 1.02));
  const skyMat = new T.MeshBasicMaterial({ map: sky() });
  mesh(new T.PlaneGeometry(168, 84), skyMat, 0, 0, -54);
  scene.background = new T.Color("#161737");
  for (const side of [-1, 1]) {
    const horizon = mesh(
      new T.PlaneGeometry(138, 84),
      new T.MeshBasicMaterial({ map: sky(false) }),
      side * 53,
      0,
      0,
    );
    horizon.rotation.y = (-side * Math.PI) / 2;
  }
  box(0, -24, -15, 108, 0.2, 78, dark);
  const buildings = Array.from(
    { length: 5 },
    () => new T.MeshBasicMaterial({ map: tower() }),
  );
  for (let k = 0; k < 5; k++)
    for (let i = -25; i <= 25; i++) {
      const x = i * 2.25,
        z = -13 - k * 7 - Math.random() * 2,
        y = -5 + Math.random() * 6;
      const m = buildings[(i + 25 + k) % 5];
      box(x, y - 10, z, 2, 20, 2, m);
      box(x, y, z, 2.04, 0.07, 2.04, dark);
      if (Math.random() < 0.5) {
        box(x, y + 0.24, z, 1.3, 0.48, 1.3, dark);
        cyl(x, y + 0.8, z, 0.025, 1.2, gold);
        orb(x, y + 1.4, z, 0.055, red);
      }
    }
  for (const [x, y, z] of [
    [-10, 7, -26],
    [14, 5, -30],
    [-18, 4, -19],
    [7, 2, -18],
  ]) {
    for (let i = 0; i < 4; i++) {
      const w = 3.1 - i * 0.62;
      box(x, y - 10 + i * 0.8, z, w, 20, w, buildings[i]);
      box(x, y + i * 0.8, z, w + 0.08, 0.08, w + 0.08, trim);
    }
    cyl(x, y + 3.9, z, 0.34, 3, gold, 0.02);
    orb(x, y + 5.4, z, 0.11, trim);
    glow(x, y + 5.4, z, 1, "#ff9966");
  }
  // Walnut parquet and the inlaid ceiling
  const planks = ["#502433", "#642e33", "#753b37", "#592835"].map((s) =>
    mat(s),
  );
  for (let i = 0; i < 32; i++)
    box(-5.425 + i * 0.35, -0.075, 2, 0.346, 0.15, 9, planks[i % 4]);
  box(0, 4.65, 2, 11.2, 0.2, 9, wall);
  for (const r of [1.3, 1.4, 2.6, 2.66, 3.8])
    ring(0, 4.53, 2, r, 0.021, gold).rotation.x = Math.PI / 2;
  box(0, 2.3, 6.5, 11.2, 4.6, 0.15, wall);

  orb(0.75, 1.4, 6.22, 0.09, gold);
  for (const side of [-1, 1]) {
    box(side * 5.6, 2.3, 2, 0.2, 4.6, 9, wall);
    for (let j = 0; j < 10; j++)
      box(side * 5.48, 2.3, j - 2, 0.045, 4.6, 0.035, gold);
    for (const y of [0.18, 1, 4.25, 4.46])
      box(side * 5.46, y, 2, 0.1, 0.06, 9, gold);
    // Fluted curtains and three arched bays
    for (let j = 0; j < 13; j++) {
      const x = side * (4.15 + j * 0.115);
      cyl(
        x,
        2.28,
        -2.12 + 0.12 * Math.sin(j * 2),
        0.12,
        4.56,
        j % 2 ? wine : wood,
        0.17,
      );
    }
    for (const x of [1.72, 4.33]) {
      box(side * x, 2.27, -2.42, 0.16, 4.54, 0.22, dark);
      box(side * x, 2.27, -2.29, 0.04, 4.54, 0.04, gold);
      for (const y of [0.22, 2.93])
        box(side * x, y, -2.42, 0.26, 0.14, 0.31, gold);
    }
    for (const r of [1.26, 1.31])
      ring(side * 3.025, 3.02, -2.41, r, 0.026, gold, 0, Math.PI);
    box(side * 3.04, 0.14, -2.41, 2.65, 0.28, 0.22, wood);
    for (const y of [0.32, 3.03])
      box(side * 3.04, y, -2.41, 2.6, 0.045, 0.09, gold);
    box(side * 3.03, 1.68, -2.41, 0.04, 2.7, 0.08, gold);
    box(
      side * 3.03,
      1.66,
      -2.41,
      2.55,
      2.65,
      0.02,
      new T.MeshBasicMaterial({
        color: "#97cbff",
        transparent: true,
        opacity: 0.06,
      }),
    );
  }
  for (const r of [1.66, 1.72]) ring(0, 2.8, -2.41, r, 0.034, gold, 0, Math.PI);
  box(0, 4.47, -2.4, 11, 0.16, 0.38, wood);
  box(0, 4.37, -2.2, 11, 0.025, 0.04, trim);
  box(0, -0.1, -4.1, 10, 0.2, 3.2, dark);
  for (let i = -20; i <= 20; i++)
    cyl(i * 0.245, 0.49, -5.63, 0.018, 0.98, gold);
  for (const y of [0.16, 0.84, 1]) box(0, y, -5.63, 10, 0.04, 0.055, gold);
  for (const side of [-1, 1]) {
    box(side * 4.96, 1, -4.1, 0.06, 0.06, 3.2, gold);
    for (let i = 0; i <= 12; i++)
      cyl(side * 4.96, 0.49, -2.58 - i * 0.25, 0.02, 0.98, gold);
  }
  box(
    0,
    0.014,
    1.48,
    4.35,
    0.027,
    5.5,
    new T.MeshStandardMaterial({ map: textile() }),
  );
  // The clock is two minutes from midnight.
  const dial = paint(512, 512, (c) => {
    c.translate(256, 256);
    c.fillStyle = "#15162b";
    c.fillRect(-256, -256, 512, 512);
    c.strokeStyle = "#ffc877";
    c.fillStyle = "#ffe3b1";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "32px Georgia";
    for (let j = 0; j < 60; j++) {
      c.rotate(Math.PI / 30);
      c.fillRect(-1, 210, 2, j % 5 ? 10 : 24);
    }
    for (let j = 1; j <= 12; j++)
      c.fillText(
        String(j),
        177 * Math.sin((j * Math.PI) / 6),
        -177 * Math.cos((j * Math.PI) / 6),
      );
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(0, -118);
    c.lineTo(0, 0);
    c.lineTo(-41, -194);
    c.stroke();
    c.font = "italic 24px Georgia";
    c.fillText("December 31", 0, 76);
  });
  mesh(
    new T.CircleGeometry(0.8, 80),
    new T.MeshBasicMaterial({ map: dial }),
    0,
    3.41,
    6.21,
  ).rotation.y = Math.PI;
  for (const r of [0.8, 0.86]) ring(0, 3.41, 6.2, r, 0.022, gold);
  box(0, 1.24, 6.33, 2, 2.48, 0.11, wood);
  box(0, 2.95, 6.31, 2.04, 0.85, 0.15, wall);
  for (const side of [-1, 1]) {
    const x = side * 3.18;
    for (const dx of [-1.74, -1.63, 1.63, 1.74])
      box(x + dx, 2.26, 6.36, 0.034, 4.22, 0.05, gold);
    for (const y of [0.16, 0.26, 4.26, 4.36])
      box(x, y, 6.36, 3.48, 0.033, 0.05, gold);
    for (let j = 0; j < 19; j++) {
      const a = (j - 9) * 0.15;
      box(
        x + Math.sin(a) * 0.73,
        1.89 + Math.cos(a) * 0.73,
        6.32,
        0.027,
        1.98,
        0.03,
        gold,
      ).rotation.z = -a;
    }
    for (const r of [0.46, 0.57, 0.77]) ring(x, 1.89, 6.28, r, 0.018, gold);
    orb(x, 1.89, 6.16, 0.27, lamp);
    glow(x, 1.89, 5.9, 1.6, "#ffaf56");
    light(x, 1.9, 5.65, 4);
  }
  for (const [x, z, w, d] of [
    [-3.66, 1.12, 5.5, 5],
    [4.3, 1, 3.6, 6],
    [2.53, 1.05, 2.4, 2.4],
  ]) {
    const shadow = mesh(
      new T.PlaneGeometry(w, d),
      new T.MeshBasicMaterial({
        map: glowMap,
        color: 0x080213,
        transparent: true,
        opacity: 0.97,
        depthWrite: false,
      }),
      x,
      0.035,
      z,
    );
    shadow.rotation.x = -Math.PI / 2;
  }
  // Bed, channel tufting and silk throw
  box(-3.69, 0.32, 1.12, 3.53, 0.58, 3.25, wood, 0.12);
  box(-3.68, 0.56, 1.12, 3.55, 0.06, 3.27, gold);
  box(-3.68, 0.78, 1.12, 3.55, 0.42, 3.27, ivory, 0.16);
  for (let j = 0; j < 13; j++) {
    const z = -0.55 + j * 0.28,
      h = 1.83 + 0.52 * Math.sin((j * Math.PI) / 12);
    box(-5.23, h / 2, z, 0.32, h, 0.28, teal, 0.12);
  }
  for (const z of [0.36, 1.87]) {
    box(-4.72, 1.14, z, 0.85, 0.34, 1.36, ivory, 0.16).rotation.z = -0.32;
    box(-4.28, 1.23, z, 0.4, 0.66, 0.86, wine, 0.14).rotation.z = -0.32;
  }
  box(-2.91, 0.94, 1.12, 2.12, 0.24, 3.36, teal, 0.11);
  box(-2.32, 1.06, 1.12, 0.72, 0.05, 3.38, wine, 0.02);
  for (const x of [-2.6, -2.04]) box(x, 1.09, 1.12, 0.03, 0.012, 3.36, gold);
  function pendant(x: number, z: number, y: number) {
    cyl(x, (4.55 + y) / 2, z, 0.016, 4.55 - y, gold);
    cyl(x, y + 0.34, z, 0.14, 0.18, gold, 0.06);
    orb(x, y, z, 0.28, lamp).scale.y = 1.23;
    ring(x, y, z, 0.42, 0.019, gold);
    cyl(x, y - 0.35, z, 0.055, 0.11, gold);
    glow(x, y, z + 0.25, 1.8, "#ff9c42");
    light(x, y, z, 6);
  }
  pendant(-3.76, -1.25, 2.38);
  pendant(-4.48, 3.35, 2.38);
  pendant(3.65, -1.45, 2.75);
  pendant(4.33, -1.45, 2.26);
  // Curved lounge seating
  box(4.38, 0.35, 1, 1.8, 0.54, 3.85, wood, 0.2);
  box(4.38, 0.61, 1, 1.87, 0.08, 3.89, gold);
  box(4.38, 0.8, 1, 1.86, 0.39, 3.83, teal, 0.18);
  for (let i = 0; i < 12; i++)
    box(5, 1.16, -0.76 + i * 0.32, 0.53, 1.28, 0.32, teal, 0.15);
  for (const z of [-0.78, 2.78])
    box(4.25, 0.93, z, 1.72, 0.77, 0.37, teal, 0.17);
  for (const z of [-0.27, 2.21])
    box(4.45, 1.25, z, 0.41, 0.79, 0.81, wine, 0.17).rotation.x = 0.34;
  cyl(2.53, 0.4, 1.05, 0.44, 0.8, gold, 0.19);
  cyl(2.53, 0.84, 1.05, 0.89, 0.09, gold);
  cyl(2.53, 0.91, 1.05, 0.88, 0.065, dark);
  cyl(2.35, 1, 1.36, 0.31, 0.12, gold);
  cyl(2.35, 1.08, 1.36, 0.26, 0.09, wood);
  const button = cyl(2.35, 1.16, 1.36, 0.22, 0.15, red, 0.2);
  const pulse = glow(2.35, 1.26, 1.36, 1, "#ff1534", 0.62);
  light(2.35, 1.44, 1.36, 1.1);
  lights.at(-1)!.color.set("#ff213f");
  for (const x of [2.5, 2.84]) {
    cyl(x, 0.955, 0.66, 0.1, 0.02, gold);
    cyl(x, 1.09, 0.66, 0.014, 0.27, gold);
    cyl(x, 1.34, 0.66, 0.043, 0.24, trim, 0.089);
  }
  // Brass switch plate
  box(1.72, 1.43, -2.19, 0.24, 0.42, 0.09, gold, 0.035);
  const toggle = box(1.72, 1.43, -2.11, 0.12, 0.23, 0.09, ivory, 0.02);
  light(-2.2, 3.3, 2.5, 9);
  light(3, 3.3, 2.8, 8);
  // Batch stationary geometry by material.
  const batches = new Map<M, T.BufferGeometry[]>();
  for (const o of [...scene.children]) {
    if (!(o instanceof T.Mesh) || o === toggle || o === button) continue;
    o.updateMatrix();
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    g.applyMatrix4(o.matrix);
    if (!batches.has(o.material)) batches.set(o.material, []);
    batches.get(o.material)!.push(g);
    scene.remove(o);
  }
  for (const [m, gs] of batches) mesh(mergeGeometries(gs), m, 0, 0, 0);
  const keys = new Set<string>(),
    ray = new T.Raycaster();
  let yaw = 0,
    pitch = -0.085,
    drag = false,
    start = 0,
    last = 0,
    paused = false;
  const events = new AbortController(),
    opts = { signal: events.signal };
  window.addEventListener(
    "keydown",
    (e) => {
      if (!paused) keys.add(e.code);
    },
    opts,
  );
  window.addEventListener("keyup", (e) => keys.delete(e.code), opts);
  window.addEventListener("blur", () => keys.clear(), opts);
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      canvas.setPointerCapture(e.pointerId);
      drag = true;
      start = e.clientX;
      last = e.clientY;
    },
    opts,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (drag) {
        yaw -= e.movementX * 0.004;
        pitch = T.MathUtils.clamp(pitch - e.movementY * 0.004, -1.36, 1.36);
      }
    },
    opts,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      drag = false;
      if (Math.hypot(e.clientX - start, e.clientY - last) > 6) return;
      ray.setFromCamera(
        new T.Vector2(
          (e.clientX / innerWidth) * 2 - 1,
          1 - (e.clientY / innerHeight) * 2,
        ),
        camera,
      );
      for (const [o, r, a] of [
        [button, 0.32, "red"],
        [toggle, 0.24, "light"],
      ] as const)
        if (ray.ray.distanceToPoint(o.position) < r) trigger(a);
    },
    opts,
  );
  const sparks = Array.from({ length: 12 }, (_, i) => {
    const g = new T.BufferGeometry(),
      v = new Float32Array(540);
    for (let j = 0; j < v.length; j += 3)
      new T.Vector3()
        .randomDirection()
        .multiplyScalar(2 + Math.random() * 2)
        .toArray(v, j);
    g.setAttribute("position", new T.BufferAttribute(v, 3));
    const m = new T.PointsMaterial({
      map: glowMap,
      size: 0.46,
      color: ["#ff6688", "#ffe87c", "#5fffff", "#ffad4d"][i % 4],
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    const o = new T.Points(g, m);
    scene.add(o);
    o.visible = false;
    return o;
  });
  let begun = -1e5,
    audio: AudioContext | undefined;
  function party() {
    begun = performance.now();
    audio ??= new AudioContext();
    audio.resume();
    sparks.forEach((o, i) => {
      o.position.set(
        (Math.random() - 0.5) * 25,
        4 + Math.random() * 5,
        -14 - Math.random() * 9,
      );
      o.userData.y = o.position.y;
      const a = audio!,
        osc = a.createOscillator(),
        gain = a.createGain(),
        t = a.currentTime + i * 0.43;
      osc.frequency.value = [
        523, 659, 784, 1046, 784, 880, 659, 784, 1046, 1318, 1568, 2093,
      ][i];
      gain.gain.setValueAtTime(0.065, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
      osc.connect(gain).connect(a.destination);
      osc.start(t);
      osc.stop(t + 1.5);
    });
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  }
  resize();
  window.addEventListener("resize", resize, opts);
  const key = (k: string) => Number(keys.has(k));
  function frame(t: number) {
    const dt = Math.min(0.05, (t - lastTime) / 1000);
    lastTime = t;
    yaw += (key("ArrowLeft") - key("ArrowRight")) * dt * 1.55;
    const f = key("KeyW") - key("KeyS") + key("ArrowUp") - key("ArrowDown"),
      s = key("KeyD") - key("KeyA");
    const p = camera.position;
    function valid(x: number, z: number) {
      return (
        Math.abs(x) < (z < -2.25 ? 4.72 : 5.18) &&
        z > -5.38 &&
        z < 6.06 &&
        !(Math.abs(z + 2.42) < 0.32 && Math.abs(x) > 1.49) &&
        !(x < -1.73 && z > -0.72 && z < 2.96) &&
        !(x > 3.27 && z > -1.16 && z < 3.16) &&
        Math.hypot(x - 2.53, z - 1.05) > 1.02
      );
    }
    const x = p.x + dt * 3 * (s * Math.cos(yaw) - f * Math.sin(yaw)),
      z = p.z - dt * 3 * (f * Math.cos(yaw) + s * Math.sin(yaw));
    if (valid(x, p.z)) p.x = x;
    if (valid(p.x, z)) p.z = z;
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    pulse.material.opacity = 0.58 + 0.22 * Math.sin(t * 0.005);
    button.position.y = t - begun < 240 ? 1.1 : 1.16;
    sparks.forEach((o, i) => {
      const age = (t - begun) / 1000 - i * 0.43;
      o.visible = age >= 0 && age < 2;
      if (o.visible) {
        o.scale.setScalar(0.03 + 1 - Math.exp(-age * 2));
        o.position.y = o.userData.y - age * age * 0.68;
        o.material.opacity = Math.min(1, 1.6 - age * 0.8);
      }
    });
    renderer.render(scene, camera);
  }
  let lastTime = performance.now();
  renderer.setAnimationLoop(frame);
  return {
    party,
    pause: (v: boolean) => {
      paused = v;
      keys.clear();
      drag = false;
    },
    light: (on: boolean) => {
      lights.forEach((l) => (l.visible = on));
      lamp.color.set(on ? "#ffe7a5" : "#473448");
      toggle.rotation.x = on ? 0.35 : -0.35;
      scene.children.forEach((o) => {
        if (o instanceof T.Sprite && o !== pulse && o.position.z > -3)
          o.visible = on;
      });
    },
    dispose() {
      events.abort();
      renderer.setAnimationLoop(null);
      audio?.close();
      scene.traverse((o) => {
        if (
          o instanceof T.Mesh ||
          o instanceof T.Points ||
          o instanceof T.Sprite
        ) {
          o.geometry.dispose();
          o.material.map?.dispose();
          o.material.dispose();
        }
      });
      renderer.dispose();
    },
  };
}
