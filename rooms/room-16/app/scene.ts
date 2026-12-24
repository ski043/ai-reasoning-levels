import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { canvasMap, ocean } from "./ocean";

export type Controls = {
  light: boolean;
  flash: number;
  reset: number;
  paused: boolean;
};
export function mount(el: HTMLDivElement, state: Controls) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  el.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(64, 1, 0.03, 100);
  scene.background = new T.Color(0x006688);
  const swim = ocean(scene);
  const cabin = new T.Group();
  scene.add(cabin);
  const mat = (color: number, roughness = 0.75, metalness = 0) =>
    new T.MeshStandardMaterial({ color, roughness, metalness });
  const basic = (color: number) => new T.MeshBasicMaterial({ color });
  const wood = mat(0x77442c),
    dark = mat(0x27191a),
    gold = mat(0xd8a35b, 0.31, 0.54),
    cream = mat(0xffefd3),
    teal = mat(0x116064),
    ink = mat(0x092a34),
    white = mat(0xfffaf2),
    glow = basic(0xffda89),
    shade = basic(0xffe5ad);
  function grain(color: string) {
    return canvasMap(512, 512, (c) => {
      c.fillStyle = color;
      c.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 6000; i++) {
        c.fillStyle = Math.random() < 0.5 ? "#ffdb9b0c" : "#230b0610";
        c.fillRect(
          Math.random() * 512,
          Math.random() * 512 - 250,
          Math.random() * 3,
          Math.random() * 420,
        );
      }
    });
  }
  wood.map = grain("#f6dabf");
  shade.map = canvasMap(512, 64, (c) => {
    c.fillStyle = "#fff7ea";
    c.fillRect(0, 0, 512, 64);
    for (let i = 0; i < 64; i++) {
      c.fillStyle = "#d18e4629";
      c.fillRect(i * 8, 0, 2, 64);
    }
  });
  const unit = new T.BoxGeometry(),
    ball = new T.SphereGeometry(1, 28, 18),
    cylinder = new T.CylinderGeometry(1, 1, 1, 48);
  function add(
    g: T.BufferGeometry,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    w = 1,
    h = 1,
    d = 1,
  ) {
    const o = new T.Mesh(g, m);
    o.scale.set(w, h, d);
    o.position.set(x, y, z);
    cabin.add(o);
    return o;
  }
  const box = (
    m: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
  ) =>
    r
      ? add(new RoundedBoxGeometry(w, h, d, 4, r), m, x, y, z)
      : add(unit, m, x, y, z, w, h, d);
  const cyl = (
    m: T.Material,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
  ) => add(cylinder, m, x, y, z, r, h, r);
  const oval = (
    m: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) => add(ball, m, x, y, z, w, h, d);
  const ring = (
    m: T.Material,
    x: number,
    y: number,
    z: number,
    r: number,
    t: number,
  ) => {
    const o = add(new T.TorusGeometry(r, t, 8, 100), m, x, y, z);
    o.rotation.x = Math.PI / 2;
    return o;
  };
  const ao = new T.MeshBasicMaterial({
    map: canvasMap(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "#090308ee");
      g.addColorStop(0.65, "#08031099");
      g.addColorStop(1, "#08031000");
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    }),
    transparent: true,
    depthWrite: false,
  });
  function shadow(x: number, z: number, w: number, d: number, y = 0.047) {
    add(new T.PlaneGeometry(w, d), ao, x, y, z).rotation.x = -Math.PI / 2;
  }
  const haze = new T.SpriteMaterial({
    map: canvasMap(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "#ffad4e99");
      g.addColorStop(0.32, "#ff952e44");
      g.addColorStop(1, "#ff600000");
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    }),
    blending: T.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const warm: T.PointLight[] = [];
  function point(
    x: number,
    y: number,
    z: number,
    intensity: number,
    range: number,
  ) {
    const l = new T.PointLight(0xffae58, intensity, range);
    l.position.set(x, y, z);
    scene.add(l);
    warm.push(l);
    l.userData.power = intensity;
  }
  const hemi = new T.HemisphereLight(0xfff0df, 0xb6a3a2, 1.35);
  scene.add(hemi);
  const sea = new T.DirectionalLight(0x76deff, 2.15);
  sea.position.set(1, 4, -6);
  scene.add(sea);
  const fill = new T.DirectionalLight(0xffe0bb, 1.05);
  fill.position.set(-3, 4, 4);
  scene.add(fill);
  const curve = (x: number) => -3.65 + 0.054 * x * x;
  for (let i = 0; i < 40; i++) {
    const x = i * 0.25 - 4.875,
      z = curve(x);
    box(dark, x, -0.09, (6 + z) / 2, 0.251, 0.14, 6 - z);
  }
  const planks = Array.from({ length: 6 }, (_, i) => {
    const m = mat(0xc9a182 - i * 0x060504, 0.42);
    m.map = grain("#915c40");
    return m;
  });
  for (let i = 0; i < 40; i++)
    for (let j = -1; j < 4; j++) {
      const x = i * 0.25 - 4.875,
        center = -3.7 + j * 3.6 + (i % 3) * 1.2;
      const from = Math.max(curve(x), center - 1.796),
        to = Math.min(6, center + 1.796);
      if (to > from)
        box(
          planks[(i * 7 + j + 6) % 6],
          x,
          -0.025,
          (from + to) / 2,
          0.248,
          0.05,
          to - from,
        );
    }
  box(dark, 0, 4.36, 1, 10.2, 0.2, 10);
  box(wood, 0, 4.23, 1.6, 9.9, 0.1, 8.6);
  for (let i = -21; i <= 21; i++)
    box(dark, i * 0.24, 4.165, 1.6, 0.029, 0.033, 8.6);
  for (const k of [-1, 1]) {
    box(dark, k * 5.08, 2.1, 1, 0.2, 4.4, 10);
    for (let i = 0; i < 84; i++)
      box(wood, k * 4.94, 2.13, i * 0.115 - 3.62, 0.11, 4.24, 0.082);
    for (const y of [0.13, 3.91, 4.11])
      box(y === 3.91 ? glow : gold, k * 4.84, y, 1, 0.11, 0.035, 10);
  }
  box(ink, 0, 2.1, 5.99, 10, 4.4, 0.16);
  for (let i = -6; i <= 6; i++) box(gold, i * 0.78, 2, 5.89, 0.02, 4, 0.025);
  box(wood, 0, 1.6, 5.78, 2.15, 3.2, 0.22, 0.09);
  box(dark, 0, 1.56, 5.64, 1.88, 3.04, 0.1, 0.04);
  box(gold, 0.71, 1.37, 5.53, 0.04, 0.51, 0.08, 0.018);
  const port = ring(gold, 0, 2.23, 5.51, 0.43, 0.045);
  port.rotation.x = 0;
  oval(teal, 0, 2.23, 5.53, 0.42, 0.42, 0.02);
  for (const k of [-1, 1]) {
    box(shade, k * 1.6, 2, 5.69, 0.11, 1, 0.1, 0.05);
    point(k * 1.6, 2, 5.35, 3, 3);
  }
  // Faceted panoramic glazing
  for (let i = -20; i < 20; i++) {
    const x = i * 0.25 + 0.125,
      z = curve(x),
      angle = -Math.atan(0.108 * x);
    for (const [y, h, d, m] of [
      [0.18, 0.36, 0.65, wood],
      [0.37, 0.07, 0.7, gold],
      [0.29, 0.033, 0.72, glow],
      [4, 0.62, 0.72, dark],
      [3.7, 0.06, 0.73, gold],
      [3.8, 0.036, 0.76, glow],
    ] as const) {
      box(m, x, y, z, 0.304, h, d).rotation.y = angle;
    }
  }
  for (const x of [-4.78, -3.25, 3.25, 4.78]) {
    const z = curve(x);
    box(dark, x, 2, z, 0.15, 3.6, 0.23);
    box(gold, x, 2, z + 0.123, 0.055, 3.6, 0.026);
    for (const y of [0.53, 3.55]) {
      cyl(gold, x, y, z, 0.16, 0.24);
      cyl(dark, x, y, z, 0.17, 0.035);
    }
  }
  // Woven carpet
  const rug = mat(0xffffff);
  rug.map = canvasMap(1024, 1024, (c) => {
    c.fillStyle = "#174449";
    c.fillRect(0, 0, 1024, 1024);
    c.translate(512, 512);
    for (let r = 2; r < 512; r += 3) {
      c.strokeStyle = r > 458 ? "#986e49" : "#285355";
      c.lineWidth = 1;
      c.beginPath();
      c.arc(0, 0, r, 0, 7);
      c.stroke();
    }
    for (const r of [350, 357, 426, 444, 452, 481, 493, 506]) {
      c.strokeStyle = "#d2ac74";
      c.lineWidth = 4;
      c.beginPath();
      c.arc(0, 0, r, 0, 7);
      c.stroke();
    }
    for (let i = 0; i < 96; i++) {
      c.rotate(Math.PI / 48);
      c.strokeStyle = "#b59969";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(-14, 390);
      c.lineTo(0, 362);
      c.lineTo(14, 390);
      c.lineTo(0, 421);
      c.closePath();
      c.stroke();
    }
    for (let i = 0; i < 130000; i++) {
      c.fillStyle = Math.random() < 0.5 ? "#fff2" : "#0002";
      c.fillRect(Math.random() * 1024 - 512, Math.random() * 1024 - 512, 2, 2);
    }
  });
  cyl(rug, 0.12, 0.02, 1.02, 2.53, 0.038);
  // Bed
  shadow(-2.93, 0.88, 5.85, 4.4);
  box(ink, -4.72, 1.34, 0.76, 0.34, 2.5, 4.65, 0.16);
  for (let i = -7; i <= 7; i++)
    box(teal, -4.5, 1.32, 0.76 + i * 0.288, 0.24, 2.24, 0.285, 0.115);
  box(gold, -4.5, 2.48, 0.76, 0.11, 0.045, 4.43);
  box(dark, -2.9, 0.24, 0.76, 3.58, 0.42, 3.17, 0.14);
  box(gold, -2.9, 0.415, 0.76, 3.62, 0.05, 3.2, 0.022);
  box(white, -2.88, 0.62, 0.76, 3.6, 0.4, 3.16, 0.18);
  box(cream, -2.61, 0.841, 0.76, 3.15, 0.35, 3.21, 0.165);
  for (let i = 0; i < 3; i++) {
    const z = -0.26 + i * 1.02;
    box(white, -4.014, 1.224, z, 0.39, 0.92, 1.07, 0.19).rotation.z = 0.32;
    box(cream, -3.67, 1.135, z, 0.48, 0.74, 1.04, 0.224).rotation.z = 0.42;
  }
  for (const z of [0.06, 1.46]) {
    box(teal, -3.32, 1.211, z, 0.32, 0.68, 0.82, 0.15).rotation.z = 0.27;
    oval(gold, -3.148, 1.22, z, 0.021, 0.043, 0.043);
  }
  box(white, -2.86, 1.02, 0.76, 0.61, 0.175, 3.24, 0.085);
  box(teal, -1.71, 1.026, 0.76, 0.98, 0.084, 3.29, 0.04);
  for (const x of [-2.11, -2.07, -1.35, -1.31])
    box(gold, x, 1.07, 0.76, 0.019, 0.012, 3.26);
  for (const k of [-1, 1]) {
    box(teal, -1.71, 0.753, 0.76 + k * 1.628, 0.98, 0.56, 0.058, 0.025);
    for (const x of [-2.11, -2.07, -1.35, -1.31])
      box(gold, x, 0.76, 0.76 + k * 1.66, 0.019, 0.54, 0.012);
  }
  function lamp(x: number, y: number, z: number) {
    const halo = new T.Sprite(haze);
    halo.scale.setScalar(1.98);
    halo.position.set(x, y + 0.76, z);
    scene.add(halo);
    cyl(gold, x, y + 0.035, z, 0.245, 0.07);
    cyl(gold, x, y + 0.36, z, 0.04, 0.69);
    add(new T.CylinderGeometry(0.245, 0.355, 0.46, 48), shade, x, y + 0.77, z);
    ring(gold, x, y + 0.54, z, 0.355, 0.014);
    ring(gold, x, y + 1, z, 0.25, 0.012);
    point(x, y + 0.59, z, 4.3, 3.7);
  }
  for (const z of [-1.45, 2.99]) {
    cyl(wood, -3.96, 0.38, z, 0.475, 0.76);
    cyl(gold, -3.96, 0.78, z, 0.49, 0.05);
    lamp(-3.96, 0.81, z);
  }
  // Lounge
  for (const z of [-0.86, 2.87]) {
    const x = 3.35;
    shadow(x, z, 3.3, 2.7);
    cyl(gold, x, 0.23, z, 0.64, 0.36);
    box(teal, x, 0.53, z, 1.67, 0.47, 1.76, 0.23);
    box(teal, x + 0.62, 1, z, 0.48, 1.35, 1.76, 0.23).rotation.z = -0.19;
    for (const k of [-1, 1])
      box(teal, x, 0.8, z + k * 0.78, 1.64, 0.6, 0.27, 0.134);
    box(cream, x - 0.11, 0.76, z, 1.24, 0.24, 1.33, 0.115);
    box(mat(0xc77538), x + 0.23, 1.118, z, 0.34, 0.67, 0.77, 0.155).rotation.z =
      -0.36;
  }
  shadow(2.7, 1, 2.5, 2);
  cyl(gold, 2.7, 0.085, 1, 0.51, 0.08);
  cyl(wood, 2.7, 0.45, 1, 0.123, 0.7);
  cyl(gold, 2.7, 0.812, 1, 0.816, 0.086);
  cyl(dark, 2.7, 0.872, 1, 0.82, 0.06);
  lamp(2.97, 0.903, 1);
  box(cream, 2.34, 0.952, 1.15, 0.37, 0.085, 0.53).rotation.y = 0.28;
  box(teal, 2.34, 1.003, 1.15, 0.39, 0.02, 0.55).rotation.y = 0.28;
  function plant(x: number, z: number) {
    cyl(gold, x, 0.44, z, 0.4, 0.82);
    cyl(dark, x, 0.855, z, 0.388, 0.025);
    for (let i = 0; i < 31; i++) {
      const a = i * 2.4,
        l = 0.65 + Math.random() * 0.72;
      const o = oval(
        i % 2 ? matLeaf : leaf,
        x + Math.sin(a) * 0.43,
        0.74 + l,
        z + Math.cos(a) * 0.43,
        0.136,
        l,
        0.041,
      );
      o.rotation.order = "YXZ";
      o.rotation.y = a;
      o.rotation.x = 0.24 + Math.random() * 0.55;
    }
  }
  const matLeaf = mat(0x185741),
    leaf = mat(0x46834c);
  plant(4.09, -2.05);
  plant(-4, 4.83);
  plant(4, 4.83);
  point(-2.5, 3, 1, 6, 6);
  point(3.6, 3, 2, 5, 6);
  // Batch static furniture by finish
  const batches = new Map<T.Material, T.BufferGeometry[]>();
  for (const child of cabin.children as T.Mesh<
    T.BufferGeometry,
    T.Material
  >[]) {
    child.updateMatrix();
    const g = child.geometry.index
      ? child.geometry.toNonIndexed()
      : child.geometry.clone();
    g.applyMatrix4(child.matrix);
    if (!batches.has(child.material)) batches.set(child.material, []);
    batches.get(child.material)!.push(g);
  }
  cabin.clear();
  for (const [m, gs] of batches) cabin.add(new T.Mesh(mergeGeometries(gs), m));
  const bloom = new T.Group();
  scene.add(bloom);
  const pink = new T.MeshBasicMaterial({
    map: canvasMap(256, 128, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, "#fffaff");
      g.addColorStop(0.12, "#ffccfc");
      g.addColorStop(0.23, "#e965ff77");
      g.addColorStop(1, "#ffbcea");
      c.fillStyle = g;
      c.fillRect(0, 0, 256, 128);
      for (let i = 0; i < 16; i++) {
        c.fillStyle = "#ffedff77";
        c.fillRect(i * 16, 0, 1, 128);
      }
    }),
    transparent: true,
    opacity: 0.88,
    side: T.DoubleSide,
    depthWrite: false,
  });
  const cap = new T.SphereGeometry(0.52, 28, 15, 0, Math.PI * 2, 0, 1.7);
  const jelly = new T.Group();
  jelly.add(new T.Mesh(cap, pink));
  const lines = [];
  for (let i = 0; i < 15; i++)
    for (let j = 0; j < 28; j++) {
      const a = i * 2.4;
      for (const n of [j, j + 1])
        lines.push(
          Math.sin(a) * 0.38 + 0.09 * Math.sin(n * 0.4 + a),
          -n * (0.039 + (i % 4) * 0.012),
          Math.cos(a) * 0.38 + 0.1 * Math.cos(n * 0.4),
        );
    }
  jelly.add(
    new T.LineSegments(
      new T.BufferGeometry().setAttribute(
        "position",
        new T.Float32BufferAttribute(lines, 3),
      ),
      new T.LineBasicMaterial({
        color: 0xff9fe8,
        transparent: true,
        opacity: 0.68,
      }),
    ),
  );
  for (let i = 0; i < 36; i++) {
    const j = jelly.clone();
    j.position.set(Math.random() * 19 - 9.5, 0, -4.8 - Math.random() * 8);
    j.scale.setScalar(0.4 + Math.random());
    bloom.add(j);
  }
  const flash = new T.PointLight(0xff248a, 0, 12);
  flash.position.set(0, 2, -2);
  scene.add(flash);
  const keys = new Set<string>();
  let yaw = 0,
    pitch = -0.101,
    drag = false,
    prev = performance.now(),
    lastReset = 0,
    lastLight = false;
  camera.rotation.order = "YXZ";
  camera.position.set(0, 1.73, 4.32);
  function resize() {
    camera.aspect = el.clientWidth / el.clientHeight;
    camera.fov = Math.max(
      62,
      Math.min(86, T.MathUtils.radToDeg(2 * Math.atan(0.85 / camera.aspect))),
    );
    camera.updateProjectionMatrix();
    renderer.setSize(el.clientWidth, el.clientHeight);
  }
  resize();
  const ac = new AbortController(),
    signal = ac.signal;
  window.addEventListener("resize", resize, { signal });
  window.addEventListener(
    "keydown",
    (e) => {
      if (!state.paused) keys.add(e.code);
    },
    { signal },
  );
  window.addEventListener("keyup", (e) => keys.delete(e.code), { signal });
  window.addEventListener(
    "blur",
    () => {
      keys.clear();
      drag = false;
    },
    { signal },
  );
  el.addEventListener(
    "pointerdown",
    (e) => {
      el.setPointerCapture(e.pointerId);
      drag = true;
    },
    { signal },
  );
  el.addEventListener("lostpointercapture", () => (drag = false), { signal });
  el.addEventListener(
    "pointermove",
    (e) => {
      if (drag && !state.paused) {
        yaw -= e.movementX * 0.004;
        pitch = T.MathUtils.clamp(pitch - e.movementY * 0.004, -1.29, 1.29);
      }
    },
    { signal },
  );
  function move(f: number, r: number) {
    const p = camera.position;
    const x = T.MathUtils.clamp(
      p.x + r * Math.cos(yaw) - f * Math.sin(yaw),
      -4.32,
      4.3,
    );
    const z = T.MathUtils.clamp(
      p.z - r * Math.sin(yaw) - f * Math.cos(yaw),
      curve(x) + 0.72,
      5.18,
    );
    const blocked = (x: number, z: number) =>
      (x < -0.84 && z > -1.13 && z < 2.62) ||
      (x > 1.64 && z > -1.99 && z < 3.99) ||
      Math.abs(x) > 3.28;
    if (!blocked(x, p.z)) p.x = x;
    if (!blocked(p.x, z)) p.z = z;
  }
  el.addEventListener(
    "wheel",
    (e) => {
      if (!state.paused)
        move(T.MathUtils.clamp(-e.deltaY * 0.004, -0.32, 0.32), 0);
    },
    { signal },
  );
  renderer.setAnimationLoop(() => {
    const now = performance.now(),
      t = now / 1000,
      dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    if (state.reset !== lastReset) {
      camera.position.set(0, 1.73, 4.32);
      yaw = 0;
      pitch = -0.101;
      lastReset = state.reset;
    }
    if (state.paused) keys.clear();
    const key = (a: string, b: string) => Number(keys.has(a) || keys.has(b));
    move(
      (key("KeyW", "ArrowUp") - key("KeyS", "ArrowDown")) * dt * 2,
      (key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft")) * dt * 2,
    );
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    if (lastLight !== state.light) {
      lastLight = state.light;
      haze.opacity = lastLight ? 1 : 0;
      warm.forEach((l) => (l.intensity = lastLight ? l.userData.power : 0));
      glow.color.set(lastLight ? 0xffda89 : 0x534329);
      shade.color.set(lastLight ? 0xffe5ad : 0x504539);
      hemi.intensity = lastLight ? 1.35 : 0.22;
      fill.intensity = lastLight ? 1.05 : 0.03;
      sea.intensity = lastLight ? 2.15 : 0.64;
    }
    swim(t);
    const elapsed = (now - state.flash) / 1000;
    bloom.visible = elapsed < 15;
    flash.intensity = bloom.visible
      ? Math.sin((elapsed * Math.PI) / 15) * 28
      : 0;
    if (bloom.visible)
      bloom.children.forEach((j, i) => {
        j.position.y = -2 - i * 0.24 + elapsed * (0.83 + (i % 5) * 0.13);
        j.rotation.y = t * 0.52 + i;
        j.scale.y = j.scale.x * (1 + Math.sin(t * 4 + i) * 0.17);
      });
    renderer.render(scene, camera);
  });
  return () => {
    ac.abort();
    renderer.setAnimationLoop(null);
    scene.traverse((o) => {
      if (o instanceof T.Sprite) {
        o.material.map?.dispose();
        o.material.dispose();
      } else if (
        o instanceof T.Mesh ||
        o instanceof T.Points ||
        o instanceof T.LineSegments
      ) {
        o.geometry.dispose();
        o.material.map?.dispose();
        o.material.dispose();
        if (o instanceof T.InstancedMesh) o.dispose();
      }
    });
    renderer.dispose();
    renderer.domElement.remove();
  };
}
