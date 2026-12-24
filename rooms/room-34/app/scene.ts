import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
export function build(el: HTMLDivElement, hint: (v: string) => void) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  const canvas = renderer.domElement;
  el.append(canvas);
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(62, 1, 0.035, 100);
  cam.position.set(0, 1.87, 4.72);
  let seed = 334;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gold = 0xd79843,
    bright = 0xffdb84,
    wood = 0x642e21,
    dark = 0x301621,
    teal = 0x105052,
    red = 0xb61b32,
    cream = 0xffdfae;
  const mat = (color: number) =>
    new T.MeshPhongMaterial({ color, shininess: 22, specular: 0x302422 });
  const lit = (color: number) => new T.MeshBasicMaterial({ color });
  type Paint = number | T.Material;
  let parent: T.Object3D = new T.Group();
  scene.add(parent);
  function put(g: T.BufferGeometry, m: Paint, x: number, y: number, z: number) {
    const o = new T.Mesh(g, typeof m === "number" ? mat(m) : m);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  }
  const cube = new T.BoxGeometry(),
    sphere = new T.SphereGeometry(1, 16, 10);
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    m: Paint,
    r = 0,
  ) {
    const o = put(r ? new RoundedBoxGeometry(w, h, d, 2, r) : cube, m, x, y, z);
    if (!r) o.scale.set(w, h, d);
    return o;
  }
  function ball(
    x: number,
    y: number,
    z: number,
    r: number,
    m: Paint,
    h = r,
    d = r,
  ) {
    const o = put(sphere, m, x, y, z);
    o.scale.set(r, h, d);
    return o;
  }
  function cyl(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    m: Paint,
    top = r,
    n = 32,
  ) {
    return put(new T.CylinderGeometry(top, r, h, n), m, x, y, z);
  }
  function rod(a: number[], b: number[], r: number, m: Paint) {
    const v = new T.Vector3(...b).sub(new T.Vector3(...a));
    const o = cyl(
      ...(a.map((x, i) => (x + b[i]) / 2) as [number, number, number]),
      r,
      v.length(),
      m,
      r,
      8,
    );
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize());
    return o;
  }
  function texture(
    w: number,
    h: number,
    draw: (c: CanvasRenderingContext2D) => void,
  ) {
    const a = document.createElement("canvas");
    a.width = w;
    a.height = h;
    draw(a.getContext("2d")!);
    const t = new T.CanvasTexture(a);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  const fade = texture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "white");
    g.addColorStop(0.32, "#ffffff66");
    g.addColorStop(1, "#ffffff00");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const glows: T.Sprite[] = [];
  function glow(
    x: number,
    y: number,
    z: number,
    s: number,
    color = 0xff922c,
    opacity = 0.42,
  ) {
    const o = new T.Sprite(
      new T.SpriteMaterial({
        map: fade,
        color,
        opacity,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    o.position.set(x, y, z);
    o.scale.setScalar(s);
    scene.add(o);
    glows.push(o);
    return o;
  }
  function shadow(x: number, z: number, w: number, d: number, y = 0.014) {
    const o = new T.Mesh(
      new T.PlaneGeometry(w, d),
      new T.MeshBasicMaterial({
        map: fade,
        color: 0x100309,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      }),
    );
    o.rotation.x = -Math.PI / 2;
    o.position.set(x, y, z);
    scene.add(o);
  }
  const sky = texture(4096, 1536, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 1200);
    g.addColorStop(0, "#05112f");
    g.addColorStop(0.48, "#183c80");
    g.addColorStop(0.78, "#ee9daf");
    g.addColorStop(1, "#88bfea");
    c.fillStyle = g;
    c.fillRect(0, 0, 4096, 1536);
    for (let i = 0; i < 3200; i++) {
      c.fillStyle = "rgba(255,255,255," + rand() + ")";
      c.beginPath();
      c.arc(rand() * 4096, rand() * 850, rand() * 2.1, 0, 7);
      c.fill();
    }
    function poly(col: string, ...p: number[]) {
      c.fillStyle = col;
      c.beginPath();
      for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.fill();
    }
    for (let j = 0; j < 3; j++) {
      for (let x = -200; x < 4400; x += 165 + rand() * 170) {
        const y = 620 + j * 130 + rand() * 145,
          w = 170 + rand() * 340;
        poly(
          ["#465a97", "#243f78", "#172f5e"][j],
          x - w,
          y + 340,
          x - 68,
          y + 50,
          x,
          y,
          x + 85,
          y + 85,
          x + w,
          y + 340,
          x + w,
          1536,
          x - w,
          1536,
        );
        poly(
          ["#d4e5ff", "#9acafa", "#5a8acc"][j],
          x,
          y,
          x - 68,
          y + 50,
          x - w * 0.52,
          y + 151,
          x - 83,
          y + 108,
          x - 130,
          y + 176,
          x - 16,
          y + 62,
          x + 28,
          y + 76,
        );
        poly(
          "#7296ce",
          x,
          y,
          x + 85,
          y + 85,
          x + 119,
          y + 101,
          x + 63,
          y + 84,
          x + 77,
          y + 117,
        );
      }
    }
    for (let i = 0; i < 190; i++) {
      const x = rand() * 4096,
        y = 950 + rand() * 140;
      c.fillStyle = "#192443";
      c.fillRect(x, y, 42, 36);
      poly("#cef0ff", x - 7, y, x + 16, y - 20, x + 48, y);
      c.fillStyle = "#ffcb75";
      for (let k = 0; k < 3; k++) c.fillRect(x + 4 + k * 13, y + 8, 6, 9);
    }
  });
  put(
    new T.PlaneGeometry(32, 12),
    new T.MeshBasicMaterial({ map: sky }),
    0,
    2,
    -12,
  );
  ball(-1.54, 4.52, -11.8, 0.58, lit(0xfff5da));
  glow(-1.54, 4.52, -11, 4, 0xbadfff, 0.65);
  const forest = texture(2048, 512, (c) => {
    for (let i = 0; i < 130; i++) {
      const x = rand() * 2048,
        h = 70 + rand() * 422;
      for (let k = 0; k < 8; k++) {
        const y = 512 - h + k * h * 0.1,
          w = h * (0.04 + k * 0.017);
        for (const col of ["#0b2142", "#749dd3"]) {
          c.fillStyle = col;
          c.beginPath();
          c.moveTo(x - w, y + h * 0.27);
          c.lineTo(x, y);
          c.lineTo(x + w, y + h * 0.27);
          c.lineTo(x - w * 0.26, y + h * (col === "#0b2142" ? 0.27 : 0.14));
          c.fill();
        }
      }
    }
  });
  forest.wrapS = T.RepeatWrapping;
  forest.repeat.x = 3;
  const trees = put(
    new T.PlaneGeometry(39, 3.25),
    new T.MeshBasicMaterial({
      map: forest,
      transparent: true,
      depthWrite: false,
    }),
    0,
    0.42,
    -6.4,
  );
  scene.attach(trees);
  const snow = new T.BufferGeometry(),
    flakes = new Float32Array(1700 * 3);
  for (let i = 0; i < flakes.length; i += 3) {
    flakes[i] = rand() * 18 - 9;
    flakes[i + 1] = rand() * 8 - 2;
    flakes[i + 2] = -4.3 - rand() * 5;
  }
  snow.setAttribute("position", new T.BufferAttribute(flakes, 3));
  scene.add(
    new T.Points(
      snow,
      new T.PointsMaterial({
        size: 0.033,
        color: 0xe0f7ff,
        transparent: true,
        opacity: 0.86,
      }),
    ),
  );
  // Carriage shell and brass inlay
  for (let i = 0; i < 28; i++)
    box(
      -3.375 + i * 0.25,
      -0.05,
      1,
      0.246,
      0.1,
      11,
      [0x6e3825, 0x85442a, 0x753521][i % 3],
    );
  box(0, 4.74, 1, 7, 0.1, 11, teal);
  for (let i = -7; i <= 7; i++) box(i * 0.45, 4.67, 1, 0.024, 0.04, 11, gold);
  for (const s of [-1, 1]) {
    box(s * 3.55, 2.35, 1, 0.12, 4.7, 11, teal);
    box(s * 3.13, 2.35, -4, 0.78, 4.7, 0.15, wood);
    for (const y of [0.1, 0.88, 1, 4.27, 4.54]) {
      box(s * 3.43, y, 1, 0.16, 0.14, 11, wood);
      box(s * 3.33, y + 0.04, 1, 0.04, 0.036, 11, gold);
    }
    for (let z = -4; z <= 6; z += 2) {
      box(s * 3.44, 2.35, z, 0.16, 4.7, 0.17, wood);
      box(s * 3.35, 2.35, z, 0.04, 4.7, 0.035, gold);
      box(0, 4.59, z, 7, 0.18, 0.18, wood);
      box(0, 4.49, z, 7, 0.025, 0.08, gold);
      rod([s * 3.4, 3.8, z], [s * 2.62, 4.6, z], 0.11, wood);
      for (const p of [-0.82, 0.82])
        box(s * 3.47, 2.64, z + 1 + p, 0.05, 2.9, 0.024, gold);
      for (const y of [1.19, 4.09])
        box(s * 3.47, y, z + 1, 0.05, 0.024, 1.66, gold);
    }
  }
  box(0, 2.35, 6.45, 7, 4.7, 0.2, teal);
  for (const y of [0.44, 4.38])
    box(0, y, -4, 7, y < 1 ? 0.88 : 0.68, 0.18, wood);
  for (const s of [-1, 1]) {
    box(s * 2.72, 2.48, -3.88, 0.14, 3.31, 0.24, gold);
    box(s * 2.64, 2.48, -3.82, 0.04, 3.31, 0.05, bright);
    for (let i = 0; i < 11; i++) {
      const x = s * (2.13 + i * 0.117);
      const drape = cyl(
        x,
        2.5,
        -3.58 + Math.cos(i * 3.14) * 0.08,
        0.109,
        3.55,
        i % 2 ? 0x821229 : 0xb72538,
        0.145,
      );
      drape.rotation.z = s * 0.08;
    }
    box(s * 2.73, 1.69, -3.36, 1.34, 0.115, 0.13, gold, 0.04);
  }
  for (const y of [0.88, 4.03]) box(0, y, -3.83, 5.55, 0.11, 0.24, gold);
  box(0, 0.82, -3.72, 6, 0.13, 0.62, wood, 0.05);
  for (let i = -2; i <= 2; i++)
    ball(i * 1.06, 4.12, -3.49, 0.72, red, 0.37, 0.22);
  for (let i = 0; i < 49; i++) {
    const x = (i - 24) * 0.119,
      y = 3.94 + 0.16 * Math.cos(x * 5.9 + 3.14);
    ball(x, y, -3.26, 0.13 + rand() * 0.07, 0x165439);
    if (i % 2 === 0) ball(x, y - 0.083, -3.1, 0.051, lit(0xffdc82));
    if (i % 4 === 0) ball(x, y - 0.18, -3.16, 0.087, i % 8 ? red : gold);
  }
  const lamp = lit(0xffdf97);
  const lights: T.PointLight[] = [];
  function light(x: number, y: number, z: number, p: number) {
    const l = new T.PointLight(0xffb56e, p, 9, 1.65);
    l.position.set(x, y, z);
    scene.add(l);
    lights.push(l);
  }
  for (const s of [-1, 1])
    for (const z of [-1, 3]) {
      box(s * 3.34, 2.68, z, 0.16, 0.82, 0.32, gold, 0.07);
      rod([s * 3.32, 2.5, z], [s * 3.01, 2.5, z], 0.048, gold);
      cyl(s * 3, 2.8, z, 0.205, 0.54, lamp, 0.145, 12);
      for (const y of [2.5, 3.09]) cyl(s * 3, y, z, 0.225, 0.065, gold);
      ball(s * 3, 2.37, z, 0.086, gold, 0.15);
      glow(s * 2.9, 2.8, z, 1.7);
      light(s * 2.67, 2.75, z, 4.8);
    }
  for (const z of [-2, 2, 5]) {
    cyl(0, 4.34, z, 0.44, 0.24, gold, 0.24);
    ball(0, 4.21, z, 0.39, lamp, 0.19);
    glow(0, 4.07, z, 2);
  }
  light(0, 3.78, 0.1, 9);
  const ambient = new T.HemisphereLight(0xfff1eb, 0xcb9587, 1.07);
  scene.add(ambient);
  const moon = new T.DirectionalLight(0x8cbcff, 0.82);
  moon.position.set(0, 5, -6);
  scene.add(moon);
  // Quilted berth
  shadow(-2, -0.4, 5.5, 5);
  box(-2.09, 0.38, -0.46, 2.64, 0.61, 3.32, wood, 0.1);
  box(-2.09, 0.66, -0.46, 2.71, 0.11, 3.4, gold, 0.04);
  box(-2.09, 0.88, -0.46, 2.6, 0.44, 3.3, cream, 0.15);
  box(-3.22, 1.34, -0.46, 0.22, 1.91, 3.55, gold, 0.1);
  box(-3.08, 1.36, -0.46, 0.2, 1.74, 3.35, 0x147069, 0.1);
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 3; j++)
      ball(-2.97, 1.34 + j * 0.31, -1.88 + i * 0.4, 0.039, gold);
  for (const z of [-1.22, 0.29]) {
    box(-2.68, 1.34, z, 0.42, 0.87, 1.38, 0xffedd1, 0.2).rotation.z = 0.34;
    box(-2.27, 1.35, z, 0.38, 0.67, 0.74, red, 0.15).rotation.z = 0.22;
    ball(-2.08, 1.35, z, 0.05, gold);
  }
  box(-1.45, 1.075, -0.46, 1.48, 0.28, 3.44, 0x911931, 0.13);
  box(-0.82, 0.855, -0.46, 0.27, 0.68, 3.44, red, 0.13);
  for (let i = 0; i < 16; i++)
    box(-1.44, 1.19, -2.04 + i * 0.21, 1.24, 0.062, 0.2, red, 0.031);
  for (const x of [-1.9, -1.82, -1, -0.94])
    box(x, 1.226, -0.46, 0.031, 0.014, 3.33, gold);
  for (let i = 0; i < 11; i++)
    box(-1.42, 1.226, -1.91 + i * 0.29, 0.135, 0.012, 0.135, cream).rotation.y =
      0.785;
  // Woven carpet
  box(0.19, 0.018, 0.86, 1.5, 0.032, 7.35, 0x971932);
  for (const s of [-1, 1])
    for (const x of [0.52, 0.65, 0.71])
      box(0.19 + s * x, 0.036, 0.86, 0.024, 0.007, 7.3, gold);
  for (let i = 0; i < 13; i++) {
    const z = -2.5 + i * 0.56;
    for (const [w, m] of [
      [0.386, gold],
      [0.34, teal],
      [0.21, gold],
      [0.17, red],
      [0.07, cream],
    ])
      box(0.19, 0.04 + (0.4 - w) * 0.016, z, w, 0.005, w, m).rotation.y =
        Math.PI / 4;
    for (const s of [-1, 1])
      box(0.19 + s * 0.41, 0.041, z, 0.106, 0.006, 0.106, bright).rotation.y =
        0.785;
  }
  // Christmas fir
  const tx = 2,
    tz = -1.46;
  shadow(tx, tz, 4, 4);
  cyl(tx, 0.32, tz, 0.29, 0.64, wood);
  for (let j = 0; j < 8; j++) {
    const r = 1.03 - j * 0.109,
      y = 0.5 + j * 0.342;
    cyl(tx, y + 0.445, tz, r, 0.94, j % 2 ? 0x0a513d : 0x093e33, 0.025, 22);
    for (let k = 0; k < 23; k++) {
      const a = (k * 2 * Math.PI) / 23 + j;
      const o = cyl(
        tx + Math.cos(a) * r * 0.78,
        y + 0.13 + rand() * 0.09,
        tz + Math.sin(a) * r * 0.78,
        r * 0.215,
        0.55,
        [0x12533b, 0x106047, 0x0a4439][k % 3],
        0.01,
        7,
      );
      o.quaternion.setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        new T.Vector3(-Math.cos(a), 1, -Math.sin(a)).normalize(),
      );
    }
  }
  let prev: number[] = [];
  for (let i = 0; i < 197; i++) {
    const a = i * 0.19,
      y = 0.59 + i * 0.0136,
      r = 1.136 - (y - 0.49) * 0.33,
      x = tx + r * Math.cos(a),
      z = tz + r * Math.sin(a);
    if (i) rod(prev, [x, y, z], 0.013, gold);
    prev = [x, y, z];
    ball(x, y, z, 0.037, lit(i % 4 ? 0xffe692 : 0xffab46));
    if (i % 3 === 0) glow(x, y, z, 0.41, 0xffac32, 0.72);
    if (i % 5 === 0)
      ball(x, y - 0.115, z, 0.094, i % 2 ? 0xe41c29 : gold, 0.11);
  }
  const star = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5,
      r = i % 2 ? 0.139 : 0.32;
    star.lineTo(r * Math.sin(a), r * Math.cos(a));
  }
  put(
    new T.ExtrudeGeometry(star, {
      depth: 0.055,
      bevelThickness: 0.018,
      bevelSize: 0.01,
    }),
    lit(0xffdf69),
    tx,
    3.64,
    tz + 0.18,
  );
  glow(tx, 3.64, tz + 0.35, 1.4);
  light(1.41, 1.8, -0.39, 2.6);
  function gift(x: number, z: number, w: number, h: number, m: number) {
    shadow(x, z, w * 2, w * 2);
    box(x, h / 2, z, w, h, w, m, 0.022);
    box(x, h, z, w + 0.04, 0.09, w + 0.04, m, 0.015);
    for (let i = 0; i < 2; i++) {
      box(x, h / 2 + 0.03, z, 0.077, h + 0.074, w + 0.05, gold).rotation.y =
        i * 1.571;
      ball(
        x + (i - 0.5) * 0.16,
        h + 0.103,
        z,
        0.108,
        gold,
        0.058,
        0.047,
      ).rotation.z = (i - 0.5) * 0.8;
    }
  }
  gift(1.08, -0.78, 0.53, 0.48, red);
  gift(1.61, -0.27, 0.47, 0.33, teal);
  gift(2.19, -0.32, 0.59, 0.64, red);
  gift(2.84, -0.61, 0.6, 0.41, cream);
  // Trunk and controls
  shadow(2.41, 1.42, 3.5, 2.5);
  box(2.49, 0.48, 1.47, 1.73, 0.89, 1.04, wood, 0.07);
  box(2.49, 0.93, 1.47, 1.79, 0.18, 1.09, 0x904429, 0.06);
  for (const x of [1.84, 3.13]) {
    box(x, 0.55, 1.47, 0.103, 0.97, 1.114, gold, 0.02);
    for (const y of [0.21, 0.76, 0.93]) ball(x, y, 2.04, 0.029, bright);
  }
  box(2.49, 0.66, 2.012, 0.29, 0.31, 0.053, gold, 0.022);
  cyl(1.945, 1.087, 1.35, 0.283, 0.127, dark);
  cyl(1.945, 1.168, 1.35, 0.26, 0.057, gold);
  const button = box(1.945, 1.245, 1.35, 0.37, 0.15, 0.37, 0xff0013, 0.07);
  const buttonGlow = glow(1.945, 1.34, 1.35, 0.7, 0xff1a14, 0.5);
  box(2.5, 1.152, 1.22, 0.41, 0.27, 0.48, gold, 0.045);
  box(2.5, 1.282, 1.22, 0.31, 0.07, 0.37, dark, 0.025);
  const toggle = box(2.5, 1.34, 1.22, 0.224, 0.105, 0.32, cream, 0.03);
  toggle.rotation.x = 0.35;
  // Reading nook opposite the bed
  for (const s of [-1, 1]) {
    box(s * 2.79, 0.49, 4.49, 1.35, 0.85, 2.68, wood, 0.12);
    box(s * 2.79, 0.93, 4.49, 1.35, 0.32, 2.68, red, 0.13);
    box(s * 3.26, 1.41, 4.49, 0.39, 1.27, 2.68, red, 0.17);
    for (const z of [3.42, 5.52])
      box(s * 2.81, 1.19, z, 1.39, 0.53, 0.32, teal, 0.11);
  }
  box(0, 1.89, 6.29, 2, 3.78, 0.18, wood);
  for (const s of [-1, 1]) box(s * 0.93, 1.91, 6.17, 0.053, 3.76, 0.08, gold);
  ball(-0.62, 1.54, 6.09, 0.115, gold);
  // Batch opaque furnishings by lighting model
  parent.updateMatrixWorld();
  const sets = [[], []] as T.BufferGeometry[][];
  for (const child of [...parent.children]) {
    const o = child as T.Mesh<
      T.BufferGeometry,
      T.MeshPhongMaterial | T.MeshBasicMaterial
    >;
    if (o.material.map || o === button || o === toggle || o.material === lamp) {
      scene.attach(o);
      continue;
    }
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    g.deleteAttribute("uv");
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3)
      o.material.color.toArray(colors, i);
    g.setAttribute("color", new T.BufferAttribute(colors, 3));
    sets[Number(o.material instanceof T.MeshBasicMaterial)].push(g);
    o.material.dispose();
  }
  scene.remove(parent);
  parent = scene;
  scene.add(
    new T.Mesh(
      mergeGeometries(sets[0]),
      new T.MeshPhongMaterial({
        vertexColors: true,
        shininess: 16,
        specular: 0x201716,
      }),
    ),
    new T.Mesh(
      mergeGeometries(sets[1]),
      new T.MeshBasicMaterial({ vertexColors: true }),
    ),
  );
  sets.length = 0;
  const targets = [button, toggle];
  let on = true,
    yaw = 0,
    pitch = -0.116,
    drag = false,
    moved = 0,
    last = 0,
    start = -100,
    auto = false;
  const keys = new Set<string>();
  const ray = new T.Raycaster();
  function target(e: PointerEvent) {
    ray.setFromCamera(
      new T.Vector2(
        (e.clientX / innerWidth) * 2 - 1,
        1 - (e.clientY / innerHeight) * 2,
      ),
      cam,
    );
    return ray.intersectObjects(targets)[0]?.object;
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = true;
    moved = 0;
    auto = false;
  };
  canvas.onpointermove = (e) => {
    if (drag) {
      yaw -= e.movementX * 0.003;
      pitch = Math.max(-1.3, Math.min(1.3, pitch - e.movementY * 0.003));
      moved += Math.abs(e.movementX) + Math.abs(e.movementY);
    }
    const o = target(e);
    canvas.style.cursor = o ? "pointer" : drag ? "grabbing" : "grab";
    hint(
      o === button
        ? "Press the red button"
        : o === toggle
          ? "Switch lights"
          : "",
    );
  };
  canvas.onpointerup = (e) => {
    drag = false;
    if (moved < 6) {
      const o = target(e);
      if (o === toggle) switchLights();
      if (o === button) surprise();
    }
  };
  let audio: AudioContext | undefined;
  function tone(freq: number, t: number, len: number) {
    try {
      audio ??= new AudioContext();
      const a = audio,
        o = a.createOscillator(),
        v = a.createGain(),
        at = a.currentTime + t;
      o.frequency.value = freq;
      v.gain.setValueAtTime(0.065, at);
      v.gain.exponentialRampToValueAtTime(0.0001, at + len);
      o.connect(v).connect(a.destination);
      o.start(at);
      o.stop(at + len);
    } catch {}
  }
  function switchLights() {
    on = !on;
    toggle.rotation.x = on ? 0.35 : -0.35;
    lights.forEach((l) => (l.visible = on));
    lamp.color.set(on ? 0xffdf97 : 0x584339);
    ambient.intensity = on ? 1.07 : 0.24;
    glows.forEach((g) => {
      if (g.scale.x === 1.7 || g.scale.x === 2) g.visible = on;
    });
    tone(220, 0, 0.075);
  }
  // A miniature golden express flies across the night sky
  const train = new T.Group();
  scene.add(train);
  parent = train;
  const fire = lit(0xffd05b),
    ink = lit(0x30132c),
    ruby = lit(0xe73239);
  for (let i = 0; i < 4; i++) {
    const x = -i * 1.42;
    box(x, 0, 0, 1.38, 0.09, 0.36, fire);
    box(x, 0.275, 0, 1.26, 0.46, 0.3, ruby);
    box(x - 0.028, 0.53, 0, 1.32, 0.062, 0.41, ink);
    for (let j = 0; j < 4; j++)
      box(x - 0.47 + j * 0.31, 0.32, 0.165, 0.2, 0.241, 0.032, fire);
    for (const s of [-1, 1]) {
      ball(x + s * 0.39, -0.08, 0, 0.17, ink, 0.17, 0.21);
      ball(x + s * 0.39, -0.08, 0.21, 0.086, fire);
    }
  }
  box(0.92, 0.21, 0, 0.73, 0.38, 0.3, ink);
  cyl(1.08, 0.54, 0, 0.083, 0.36, fire, 0.155);
  for (let i = 0; i < 33; i++)
    ball(
      1 - i * 0.24,
      0.84 + Math.sin(i * 0.21) * 0.24 + i * 0.033,
      0,
      0.04 + rand() * 0.074,
      fire,
    );
  parent = scene;
  function surprise() {
    start = last;
    auto = true;
    button.position.y = 1.18;
    [523, 659, 784, 1047, 988, 784, 659, 784, 1047, 1319, 1568].forEach(
      (f, i) => {
        tone(f, i * 0.235, 0.95);
        tone(f * 1.5, i * 0.235, 0.52);
      },
    );
  }
  function home() {
    cam.position.set(0, 1.87, 4.72);
    yaw = 0;
    pitch = -0.116;
    auto = false;
  }
  function down(e: KeyboardEvent) {
    if (document.querySelector("aside") || e.repeat) return;
    keys.add(e.code);
    if (e.code === "KeyL") switchLights();
    if (e.code === "KeyR") surprise();
    if (e.code === "KeyH") home();
  }
  function up(e: KeyboardEvent) {
    keys.delete(e.code);
  }
  function blur() {
    keys.clear();
    drag = false;
  }
  function resize() {
    cam.aspect = innerWidth / innerHeight;
    cam.fov = Math.max(56, Math.min(87, 96 / cam.aspect));
    cam.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
    renderer.setSize(innerWidth, innerHeight);
  }
  resize();
  window.addEventListener("resize", resize);
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", blur);
  renderer.setAnimationLoop((ms) => {
    const t = ms / 1000,
      dt = Math.min(0.06, t - last);
    last = t;
    const age = t - start;
    train.visible = age < 7;
    train.position.set(-9 + age * 3.3, 3.25 + 0.27 * Math.sin(age * 1.4), -7.5);
    train.rotation.z = 0.09 * Math.cos(age * 1.4);
    button.position.y = age < 0.32 ? 1.18 : 1.245;
    buttonGlow.material.opacity = 0.47 + 0.18 * Math.sin(t * 3);
    forest.offset.x = t * 0.042;
    for (let i = 0; i < flakes.length; i += 3) {
      flakes[i] += dt * 1.18;
      if (flakes[i] > 9) flakes[i] = -9;
      flakes[i + 1] -= dt * (0.4 + (i % 7) * 0.11);
      if (flakes[i + 1] < -2) flakes[i + 1] = 6;
    }
    snow.attributes.position.needsUpdate = true;
    const axis = (a: string, b: string) =>
      Number(keys.has(a)) - Number(keys.has(b));
    const x = axis("KeyD", "KeyA"),
      z = axis("KeyS", "KeyW");
    if (age > 6.8 || (keys.size && !keys.has("KeyR"))) auto = false;
    if (auto) {
      const k = 1 - Math.exp(-dt * 4);
      cam.position.lerp(new T.Vector3(0, 1.86, 0.48), k);
      yaw -= Math.atan2(Math.sin(yaw), Math.cos(yaw)) * k;
      pitch += (0.115 - pitch) * k;
    }
    yaw += axis("ArrowLeft", "ArrowRight") * dt * 1.6;
    pitch = T.MathUtils.clamp(
      pitch + axis("ArrowUp", "ArrowDown") * dt,
      -1.3,
      1.3,
    );
    cam.rotation.set(pitch, yaw, 0, "YXZ");
    const p = cam.position;
    function allowed(x: number, z: number) {
      return (
        Math.abs(x) < 3.1 &&
        z < 5.98 &&
        z > -3.26 &&
        !(x < -0.5 && z > -2.37 && z < 1.47) &&
        !(x > 1.35 && z > 0.68 && z < 2.32) &&
        !(Math.abs(x) > 1.8 && z > 2.86) &&
        Math.hypot(x - tx, z - tz) > 1.25
      );
    }
    const nx = p.x + (Math.cos(yaw) * x + Math.sin(yaw) * z) * dt * 2.5,
      nz = p.z + (Math.cos(yaw) * z - Math.sin(yaw) * x) * dt * 2.5;
    if (allowed(nx, p.z)) p.x = nx;
    if (allowed(p.x, nz)) p.z = nz;
    renderer.render(scene, cam);
  });
  return {
    home,
    switchLights,
    surprise,
    dispose() {
      renderer.setAnimationLoop(null);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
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
      canvas.remove();
      audio?.close();
    },
  };
}
