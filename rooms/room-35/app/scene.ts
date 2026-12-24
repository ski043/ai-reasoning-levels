import { express } from "./train";
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fabrics, panorama, paint } from "./art";
type Mat = T.Material | string;
const pi = Math.PI,
  tau = pi * 2;
export function scene(
  canvas: HTMLCanvasElement,
  toggle: () => void,
  surprise: () => void,
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
  const world = new T.Scene(),
    camera = new T.PerspectiveCamera(64, 1, 0.035, 100);
  camera.rotation.order = "YXZ";
  camera.position.set(0, 1.74, 2.75);
  const { wood, plaid, rug } = fabrics();
  const plank = new T.MeshPhongMaterial({ map: wood }),
    tartan = new T.MeshPhongMaterial({ map: plaid }),
    carpet = new T.MeshLambertMaterial({ map: rug });
  const brass = new T.MeshPhongMaterial({
    color: 0xce9041,
    specular: 0xffdd92,
    shininess: 24,
  });
  const gold = new T.MeshPhongMaterial({
    color: 0xffbf47,
    specular: 0xffffb7,
    shininess: 15,
  });
  const berry = new T.MeshPhongMaterial({
    color: 0xb40920,
    specular: 0xffad99,
    shininess: 28,
  });
  const lit = new T.MeshBasicMaterial({ color: 0xffe69b }),
    bulb = new T.MeshBasicMaterial({ color: 0xfff7cb });
  const red = new T.MeshBasicMaterial({ color: 0xff1822 });
  const dark = "#341818",
    green = "#104039",
    trim = "#092926",
    cream = "#fff0cd",
    velvet = "#94152a";
  const flat = new T.MeshPhongMaterial({
    vertexColors: true,
    shininess: 9,
    specular: 0x151010,
  });
  const batches = new Map<T.Material, T.BufferGeometry[]>();
  const cube = new T.BoxGeometry(),
    sphere = new T.SphereGeometry(1, 16, 12),
    cylinders = new Map<number, T.CylinderGeometry>();
  function place(
    g: T.BufferGeometry,
    m: Mat,
    x: number,
    y: number,
    z: number,
    w = 1,
    h = 1,
    d = 1,
    rz = 0,
    ry = 0,
    rx = 0,
  ) {
    const mat = typeof m === "string" ? flat : m;
    const geo = g
      .clone()
      .scale(w, h, d)
      .rotateX(rx)
      .rotateZ(rz)
      .rotateY(ry)
      .translate(x, y, z);
    if (typeof m === "string") {
      const col = new T.Color(m),
        arr = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < arr.length; i += 3) col.toArray(arr, i);
      geo.setAttribute("color", new T.BufferAttribute(arr, 3));
    }
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat)!.push(geo);
  }
  const box = (
    m: Mat,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    rz = 0,
    ry = 0,
    rx = 0,
  ) =>
    r
      ? place(
          new RoundedBoxGeometry(w, h, d, 2, r),
          m,
          x,
          y,
          z,
          1,
          1,
          1,
          rz,
          ry,
          rx,
        )
      : place(cube, m, x, y, z, w, h, d, rz, ry, rx);
  const ball = (
    m: Mat,
    x: number,
    y: number,
    z: number,
    r: number,
    h = r,
    d = r,
  ) => place(sphere, m, x, y, z, r, h, d);
  function cyl(
    m: Mat,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    ratio = 1,
    rx = 0,
    rz = 0,
  ) {
    if (!cylinders.has(ratio))
      cylinders.set(ratio, new T.CylinderGeometry(ratio, 1, 1, 24));
    place(cylinders.get(ratio)!, m, x, y, z, r, h, r, rz, 0, rx);
  }
  function wire(m: Mat, points: T.Vector3[], r: number) {
    const curve = new T.CatmullRomCurve3(points);
    place(
      new T.TubeGeometry(curve, points.length * 2, r, 6, false),
      m,
      0,
      0,
      0,
    );
  }
  const glowTex = paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "white");
    g.addColorStop(0.18, "#ffffff70");
    g.addColorStop(0.55, "#ffffff18");
    g.addColorStop(1, "#ffffff00");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const halo = new T.SpriteMaterial({
    map: glowTex,
    color: 0xff9a2a,
    blending: T.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  function glow(x: number, y: number, z: number, r: number) {
    const s = new T.Sprite(halo);
    s.position.set(x, y, z);
    s.scale.setScalar(r);
    world.add(s);
  }
  const shadowMat = new T.MeshBasicMaterial({
    map: glowTex,
    color: 0x150509,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const shadow = (x: number, z: number, w: number, d: number) =>
    place(
      new T.PlaneGeometry(),
      shadowMat,
      x,
      0.026,
      z,
      w,
      d,
      1,
      0,
      0,
      -pi / 2,
    );
  const lamps: T.PointLight[] = [];
  function light(
    x: number,
    y: number,
    z: number,
    power: number,
    range: number,
    col = 0xffb661,
  ) {
    const l = new T.PointLight(col, power, range, 1.6);
    l.position.set(x, y, z);
    lamps.push(l);
    world.add(l);
  }
  world.add(new T.HemisphereLight(0xffebdf, 0xe5ac98, 0.79));
  const moonlight = new T.DirectionalLight(0x91c5ff, 1.12);
  moonlight.position.set(-2, 5, -4);
  world.add(moonlight);
  const sky = new T.Mesh(
    new T.CylinderGeometry(48, 48, 75, 128, 1, true),
    new T.MeshBasicMaterial({ map: panorama(), side: T.BackSide }),
  );
  sky.position.y = 1.65;
  world.add(sky);
  // Carriage shell
  for (let i = 0; i < 32; i++)
    box(plank, (i - 15.5) * 0.2, -0.052, 0, 0.196, 0.1, 11);
  box(carpet, 0, 0.009, -0.32, 2.25, 0.016, 5.5);
  box(dark, 0, 1.9, 5.51, 6.5, 4, 0.15);
  box(green, 0, 0.46, -5.5, 6.5, 0.92, 0.15);
  box(green, 0, 3.64, -5.5, 6.5, 0.72, 0.15);
  for (const s of [-1, 1]) {
    box(green, s * 2.91, 2, -5.5, 0.68, 4, 0.15);
    box(green, s * 3.22, 0.52, 0, 0.12, 1.04, 11);
    box(green, s * 3.22, 3.21, 0, 0.12, 0.86, 11);
    for (const z of [-4.25, -1.5, 1.5, 4.25]) {
      box(green, s * 3.22, 1.92, z, 0.12, 1.84, 0.65);
      box(trim, s * 3.14, 1.93, z, 0.085, 1.8, 0.54);
      for (const t of [-1, 1])
        box(brass, s * 3.08, 1.93, z + t * 0.255, 0.04, 1.82, 0.025);
    }
    for (const y of [0.12, 0.87, 1.03, 2.81, 3.01]) {
      box(
        y === 0.87 || y === 3.01 ? brass : dark,
        s * 3.1,
        y,
        0,
        0.23,
        0.115,
        11,
      );
      box(gold, s * 2.978, y + 0.04, 0, 0.025, 0.023, 11);
    }
    for (let i = 0; i < 14; i++)
      box(trim, s * 3.13, 0.48, i * 0.8 - 5.2, 0.13, 0.64, 0.73, 0.04);
    for (const z of [-5.32, -3.86, -1.88, -1.14, 1.14, 1.88, 3.86, 5.32]) {
      box(dark, s * 3.1, 1.93, z, 0.23, 1.83, 0.12);
      box(gold, s * 2.98, 1.93, z, 0.022, 1.8, 0.025);
    }
    for (let i = 0; i < 7; i++) {
      const x = s * (2.21 + i * 0.127);
      box(
        i % 2 ? "#671024" : "#a42132",
        x,
        2.1,
        -5.16 + Math.sin(i * 2) * 0.045,
        0.23,
        2.71,
        0.18,
        0.085,
      );
    }
    box(brass, s * 2.61, 1.47, -5, 0.91, 0.115, 0.085, 0.03);
    for (const z of [-4.25, -1.5, 1.5, 4.25]) {
      const x = s * 2.88;
      cyl(brass, s * 3.02, 2.06, z, 0.055, 0.4, 1, 0, pi / 2);
      cyl(brass, x, 2.11, z, 0.095, 0.36);
      ball(gold, x, 1.93, z, 0.093);
      cyl(lit, x, 2.43, z, 0.25, 0.43, 0.61);
      cyl(brass, x, 2.22, z, 0.255, 0.035);
      cyl(brass, x, 2.65, z, 0.163, 0.03);
      glow(x - s * 0.14, 2.4, z + 0.12, 1.33);
      if (z === -1.5 || z === 1.5) light(x - s * 0.39, 2.26, z, 4, 3.9);
    }
  }
  for (const y of [0.92, 3.29]) {
    box(dark, 0, y, -5.32, 6.4, 0.16, 0.23);
    box(gold, 0, y, -5.19, 6.3, 0.035, 0.04);
  }
  for (const x of [-1.38, 1.38]) {
    box(dark, x, 2.1, -5.35, 0.078, 2.32, 0.15);
    box(brass, x, 2.1, -5.26, 0.021, 2.32, 0.03);
  }

  // Arched lacquer ceiling with brass hoops
  for (let j = 0; j < 32; j++) {
    const a = -1.12 + (j + 0.5) * 0.07,
      x = 3.51 * Math.sin(a),
      y = 2.34 + 1.69 * Math.cos(a);
    const angle = -Math.atan(0.482 * Math.tan(a));
    box(j % 2 ? green : "#133d36", x, y, 0, 0.26, 0.115, 11.1, 0, angle);
    if (j % 4 === 0) box(brass, x, y - 0.067, 0, 0.026, 0.04, 11, 0, angle);
  }
  for (const z of [-5.32, -4.23, -1.5, 1.5, 4.23, 5.32]) {
    const points = Array.from({ length: 33 }, (_, i) => {
      const a = (i - 16) * 0.07;
      return new T.Vector3(3.49 * Math.sin(a), 2.24 + 1.69 * Math.cos(a), z);
    });
    wire(dark, points, 0.108);
    wire(
      brass,
      points.map((v) => v.add(new T.Vector3(0, -0.08, 0))),
      0.043,
    );
  }
  for (const z of [-2.87, 0, 2.87]) {
    cyl(brass, 0, 3.88, z, 0.38, 0.16);
    cyl(dark, 0, 3.75, z, 0.44, 0.11);
    ball(lit, 0, 3.7, z, 0.422, 0.19, 0.422);
    cyl(gold, 0, 3.72, z, 0.45, 0.043);
    ball(gold, 0, 3.51, z, 0.077);
    glow(0, 3.48, z, 1.55);
  }
  light(0, 3.26, -2.88, 6, 5);
  light(0, 3.3, 1, 5, 5);
  // Upholstered observation bench
  shadow(0, -4.26, 6, 3);
  box(dark, 0, 0.235, -4.47, 4.6, 0.41, 1.24, 0.1);
  box(brass, 0, 0.36, -4.47, 4.62, 0.044, 1.255, 0.02);
  for (let i = -8; i <= 8; i++)
    box(velvet, i * 0.25, 0.89, -4.97, 0.27, 0.93, 0.36, 0.13);
  for (const s of [-1, 1]) {
    box("#b22135", s * 1.065, 0.555, -4.43, 2.123, 0.28, 1.09, 0.118);
    box(velvet, s * 2.14, 0.775, -4.44, 0.33, 0.54, 1.2, 0.15);
    box(
      tartan,
      s * 1.52,
      0.995,
      -4.57,
      0.74,
      0.72,
      0.28,
      0.135,
      s * -0.16,
      0.15 * s,
      -0.12,
    );
    box(
      cream,
      s * 0.939,
      0.928,
      -4.5,
      0.56,
      0.53,
      0.235,
      0.117,
      s * 0.21,
      0,
      -0.18,
    );
  }
  // Bed and linen
  shadow(-2, -0.05, 4, 6);
  box(dark, -2.14, 0.287, -0.13, 1.86, 0.46, 3.46, 0.075);
  box(brass, -2.14, 0.4, -0.13, 1.88, 0.045, 3.49, 0.017);
  box(cream, -2.14, 0.683, -0.13, 1.85, 0.43, 3.42, 0.19);
  box(dark, -2.14, 0.94, 1.62, 1.97, 1.78, 0.16, 0.078);
  for (let i = 0; i < 8; i++)
    box(green, -2.942 + i * 0.229, 1.21, 1.5, 0.23, 1.06, 0.18, 0.083);
  for (const x of [-3.04, -1.24]) {
    cyl(brass, x, 1, 1.63, 0.057, 1.77);
    ball(gold, x, 1.917, 1.63, 0.091);
  }
  for (const x of [-2.58, -1.75]) {
    box(cream, x, 1.074, 1.127, 0.806, 0.52, 0.67, 0.225, 0, 0, 0.36);
    box(tartan, x, 1.127, 0.857, 0.61, 0.537, 0.276, 0.105, 0.12, 0, 0.32);
  }
  box("#f5ddbc", -2.14, 0.823, -0.55, 1.94, 0.32, 2.75, 0.15);
  box(tartan, -2.14, 0.85, -0.95, 1.99, 0.38, 1.89, 0.14);
  box(cream, -2.14, 1.012, 0.069, 1.969, 0.18, 0.33, 0.082);
  // Christmas tree
  const tx = 1.91,
    tz = -2.36;
  shadow(tx, tz, 4.55, 4.55);
  cyl(dark, tx, 0.25, tz, 0.23, 0.5);
  const pine = new T.ConeGeometry(1, 1, 8);
  for (let j = 0; j < 10; j++) {
    const y = 0.52 + j * 0.264,
      r = 1.005 - j * 0.098;
    cyl(j % 2 ? "#064031" : "#07503b", tx, y + 0.31, tz, r, 0.88, 0.06);
    for (let i = 0; i < 34; i++) {
      const a = (i * tau) / 34 + j * 1.53,
        k = r * (0.65 + Math.random() * 0.15);
      place(
        pine,
        ["#096048", "#07533e", "#103f36", "#137357"][i % 4],
        tx + k * Math.cos(a),
        y + 0.136 + Math.random() * 0.154,
        tz - k * Math.sin(a),
        0.139 * r + 0.018,
        0.715 * r + 0.095,
        0.146 * r + 0.019,
        -2.16,
        a,
      );
    }
  }
  const garland = [];
  for (let i = 0; i <= 320; i++) {
    const t = i / 320,
      a = t * tau * 5.6,
      r = 1.211 - t * 1.012,
      y = 0.53 + 2.5 * t;
    const x = tx + r * Math.cos(a),
      z = tz + r * Math.sin(a);
    garland.push(new T.Vector3(x, y, z));
    if (i % 3 === 0) {
      ball(bulb, x, y, z, 0.034);
      glow(x, y, z, 0.378);
    }
    if (i % 5 === 0) {
      const rad = 0.062 + Math.random() * 0.069;
      ball([berry, gold, cream, berry][(i / 5) % 4], x, y - 0.119, z, rad);
      cyl(brass, x, y - 0.12 + rad, z, 0.026, 0.041);
    }
  }
  wire(brass, garland, 0.014);
  const star = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * pi) / 5,
      r = i % 2 ? 0.117 : 0.276;
    star[i ? "lineTo" : "moveTo"](r * Math.sin(a), r * Math.cos(a));
  }
  place(
    new T.ExtrudeGeometry(star, {
      depth: 0.044,
      bevelThickness: 0.016,
      bevelSize: 0.012,
      bevelSegments: 2,
    }),
    lit,
    tx,
    3.312,
    tz,
    1,
    1,
    1,
    0,
    -0.28,
  );
  glow(tx, 3.31, tz + 0.1, 1.31);
  light(1.34, 1.56, -1.23, 2.45, 3.55);
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4,
      r = 0.71 + (i % 3) * 0.205,
      x = tx + r * Math.cos(a),
      z = tz + r * Math.sin(a),
      w = 0.35 + (i % 4) * 0.067,
      h = 0.23 + (i % 5) * 0.094;
    const m = [berry, "#e7b775", green, velvet][i % 4],
      band = i % 4 === 1 ? berry : gold;
    box(m, x, h / 2, z, w, h, w, 0.013);
    box(m, x, h, z, w + 0.033, 0.08, w + 0.033, 0.012);
    box(band, x, h / 2 + 0.025, z, w * 0.18, h + 0.054, w + 0.04);
    box(band, x, h / 2 + 0.025, z, w + 0.04, h + 0.057, w * 0.18);
    for (const s of [-1, 1])
      place(
        new T.TorusGeometry(0.063, 0.016, 6, 16),
        band,
        x + s * 0.064,
        h + 0.088,
        z,
        1.19,
        0.62,
        1,
        s * 0.37,
      );
  }
  // Boughs along windows
  for (let j = 0; j <= 120; j++) {
    const x = (j - 60) * 0.043,
      y = 3.39 - 0.202 * Math.abs(Math.sin(x * 2.36));
    ball(
      j % 2 ? "#0d5032" : "#063324",
      x,
      y,
      -5.03,
      0.125,
      0.12 + Math.random() * 0.08,
      0.132,
    );
    if (j % 4 === 0) {
      ball(bulb, x, y - 0.036, -4.888, 0.035);
      glow(x, y - 0.036, -4.85, 0.34);
    }
    if (j % 9 === 0) ball(j % 2 ? berry : gold, x, y - 0.137, -4.99, 0.088);
  }
  // Writing desk, switch and signal
  shadow(2.24, 0.772, 3.62, 4);
  box(dark, 2.383, 0.488, 0.842, 1.296, 0.932, 2.93, 0.048);
  for (let i = 0; i < 4; i++) {
    const z = -0.209 + i * 0.7;
    box(plank, 1.72, 0.5, z, 0.067, 0.728, 0.63, 0.029);
    ball(brass, 1.655, 0.711, z, 0.055);
  }
  box(plank, 2.36, 0.984, 0.851, 1.49, 0.123, 3.04, 0.048);
  box(gold, 2.36, 0.956, 0.851, 1.501, 0.021, 3.05);
  for (let i = 0; i < 4; i++) {
    box(
      [green, velvet, cream, dark][i],
      2.63,
      1.101 + i * 0.104,
      0.277,
      0.611,
      0.098,
      0.814,
      0.024,
      0,
      i * 0.12,
    );
  }
  const bx = 1.948,
    bz = -0.177;
  cyl(dark, bx, 1.114, bz, 0.273, 0.154);
  cyl(brass, bx, 1.185, bz, 0.251, 0.068);
  cyl("#2b100b", bx, 1.23, bz, 0.198, 0.052);
  cyl(berry, bx, 1.277, bz, 0.166, 0.095);
  ball(red, bx, 1.324, bz, 0.163, 0.061, 0.163);
  const switchX = 2.004;
  box(brass, switchX, 1.13, 0.628, 0.376, 0.166, 0.32, 0.04);
  box(dark, switchX, 1.226, 0.628, 0.261, 0.051, 0.207, 0.02);
  const lever = new T.Mesh(
    new RoundedBoxGeometry(0.176, 0.105, 0.163, 2, 0.019),
    new T.MeshPhongMaterial({ color: 0xffefcb }),
  );
  lever.position.set(switchX, 1.266, 0.628);
  world.add(lever);
  for (let i = 0; i < 3; i++) {
    const x = 2.41 + i * 0.205,
      z = 1.311 + (i % 2) * 0.213,
      h = 0.41 - i * 0.086;
    cyl(cream, x, 1.048 + h / 2, z, 0.09, h);
    ball(bulb, x, 1.12 + h, z, 0.025, 0.073, 0.026);
    glow(x, 1.13 + h, z, 0.605);
  }
  // Luggage against the rear wall
  box(dark, 0, 1.51, 5.38, 1.93, 3.04, 0.15, 0.068);
  box(green, 0, 1.5, 5.28, 1.75, 2.92, 0.087);
  for (const s of [-1, 1]) {
    box(brass, s * 0.796, 1.5, 5.224, 0.027, 2.74, 0.021);
    box(green, s * 2, 1.82, 5.36, 2.09, 3.68, 0.152);
    box(plank, s * 2, 0.48, 4.65, 1.47, 0.93, 0.951, 0.1);
    for (const x of [-0.46, 0.46])
      box(brass, s * 2 + x, 0.48, 4.65, 0.078, 0.944, 0.976, 0.027);
  }
  ball(gold, 0.61, 1.17, 5.11, 0.105);
  // Wreath, carriage number and paired railway prints
  light(0, 2.73, 3.58, 5, 4);
  for (let i = 0; i < 72; i++) {
    const a = (i * tau) / 72,
      x = Math.sin(a) * 0.468,
      y = 2.048 + Math.cos(a) * 0.468;
    ball(
      ["#125235", "#093824", "#1b6138"][i % 3],
      x,
      y,
      5.125,
      0.127,
      0.129,
      0.137,
    );
    if (i % 4 === 0) {
      ball(i % 8 === 0 ? berry : gold, x, y, 4.993, 0.063);
    }
    if (i % 3 === 0) {
      ball(bulb, x + 0.064, y + 0.03, 4.992, 0.019);
      glow(x + 0.064, y + 0.03, 4.95, 0.173);
    }
  }
  for (const s of [-1, 1]) {
    box(berry, 0.123 * s, 1.614, 4.951, 0.245, 0.167, 0.116, 0.045, 0.19 * s);
    box(berry, 0.104 * s, 1.437, 4.964, 0.113, 0.35, 0.046, 0.016, 0.33 * s);
    if (s === 1)
      for (const y of [0.24, 1.11, 2.84])
        box(brass, 0, y, 5.209, 1.615, 0.025, 0.021);
    box(brass, 2 * s, 2.196, 5.241, 1.38, 1.73, 0.089, 0.031);
    box(cream, 2 * s, 2.196, 5.184, 1.301, 1.654, 0.045);
    const print = paint(512, 672, (c) => {
      c.fillStyle = s === 1 ? "#273651" : "#155353";
      c.fillRect(0, 0, 512, 672);
      c.fillStyle = "#ffdda2";
      c.textAlign = "center";
      c.font = "54px Georgia";
      c.fillText(s === 1 ? "NOËL" : "ALPINE", 256, 93);
      c.font = "18px Georgia";
      c.fillText("M I D N I G H T    L I M I T E D", 256, 141);
      c.beginPath();
      c.arc(256 + s * 74, 303, 101, 0, tau);
      c.fill();
      for (let i = 0; i < 4; i++) {
        c.fillStyle = ["#f9dbb1", "#c36a50", "#28415a", "#101f2d"][i];
        c.beginPath();
        c.moveTo(0, 672);
        for (let j = 0; j <= 6; j++)
          c.lineTo(j * 88, 430 + i * 61 - Math.random() * 117);
        c.lineTo(512, 672);
        c.fill();
      }
      for (let i = 0; i < 26; i++) {
        const x = Math.random() * 512,
          h = 47 + Math.random() * 190;
        c.beginPath();
        c.moveTo(x - 32, 672);
        c.lineTo(x, 672 - h);
        c.lineTo(x + 32, 672);
        c.fill();
      }
    });
    place(
      new T.PlaneGeometry(),
      new T.MeshBasicMaterial({ map: print }),
      2 * s,
      2.196,
      5.154,
      1.146,
      1.5,
      1,
      0,
      pi,
    );
    box(dark, s * 2, 0.632, 4.65, 1.488, 0.047, 0.972, 0.018);
    box(brass, s * 2, 0.612, 4.135, 0.222, 0.214, 0.056, 0.026);
    box(dark, s * 2, 0.61, 4.098, 0.073, 0.093, 0.031);
    box("#673125", s * 2, 0.414, 4.068, 0.424, 0.072, 0.112, 0.031);
    for (const t of [-1, 1]) {
      box(brass, s * 2 + t * 0.207, 0.414, 4.118, 0.056, 0.073, 0.146);
      box(brass, s * 2 + t * 0.876, 1.711, 5.234, 0.021, 3.24, 0.022);
    }
  }
  ball(berry, 0, 1.607, 4.867, 0.087);
  const number = paint(384, 232, (c) => {
    c.fillStyle = "#172627";
    c.fillRect(0, 0, 384, 232);
    c.strokeStyle = c.fillStyle = "#f3c882";
    c.lineWidth = 5;
    c.strokeRect(10, 10, 364, 212);
    c.font = "122px Georgia";
    c.textAlign = "center";
    c.fillText("35", 192, 156);
  });
  place(
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({ map: number }),
    0,
    2.046,
    5.155,
    0.53,
    0.32,
    1,
    0,
    pi,
  );
  // Batch all the fixed furnishings by finish.
  for (const [mat, list] of batches) {
    const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
    if (
      mat instanceof T.MeshPhongMaterial ||
      mat instanceof T.MeshLambertMaterial
    ) {
      mat.onBeforeCompile = (shader) => {
        shader.vertexShader =
          "varying vec3 roomPos;\n" +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nroomPos=position;",
          );
        shader.fragmentShader =
          "varying vec3 roomPos;\n" +
          shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            `
 vec3 p=roomPos;
 float shade=.48+.52*smoothstep(0.,.65,p.y);
 float floorAO=smoothstep(.0,.54,min(min(abs(p.x+1.96)-.83+max(0.,abs(p.z)-1.65),abs(p.x-2.43)-.79+max(0.,abs(p.z-.85)-1.52)),min(p.z+3.86,length(p.xz-vec2(1.91,-2.36))-1.)));
 shade=mix(.29+.71*floorAO,shade,smoothstep(.026,.1,p.y));
 shade*=.58+.42*smoothstep(0.,.56,3.23-abs(p.x));
 shade*=.66+.34*smoothstep(0.,.56,5.47-abs(p.z));
 shade*=1.-.63*exp(-8.*abs(p.y-.69))*smoothstep(3.9,4.55,-p.z);
 shade*=1.-.62*exp(-7.*abs(p.y-.94))*smoothstep(.35,1.,p.z)*smoothstep(1.,1.5,-p.x);
 shade*=1.-.65*exp(-4.*max(0.,length(p.xz-vec2(1.948,-.177))-.24))*exp(-24.*abs(p.y-1.045));
 outgoingLight*=shade;
 #include <opaque_fragment>`,
          );
      };
    }
    const mesh = new T.Mesh(mergeGeometries(parts), mat);
    world.add(mesh);
    for (const p of parts) p.dispose();
  }
  batches.clear();
  const snowGeo = new T.BufferGeometry(),
    snow = new Float32Array(10500);
  for (let i = 0; i < snow.length; i += 3) {
    snow[i] = Math.random() * 32 - 16;
    snow[i + 1] = Math.random() * 14 - 5;
    snow[i + 2] = Math.random() * 24 - 16;
    if (Math.abs(snow[i]) < 3.5 && snow[i + 2] > -5.9) snow[i + 2] -= 14;
  }
  snowGeo.setAttribute("position", new T.BufferAttribute(snow, 3));
  const flakes = new T.Points(
    snowGeo,
    new T.PointsMaterial({
      color: 0xffffff,
      size: 0.047,
      transparent: true,
      opacity: 0.83,
      map: glowTex,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  world.add(flakes);
  const forest = new T.InstancedMesh(
    new T.ConeGeometry(1, 1, 9),
    new T.MeshBasicMaterial({ color: 0x112f56 }),
    240,
  );
  const trees = new T.Group();
  trees.add(forest);
  const dummy = new T.Object3D();
  for (let i = 0; i < 60; i++) {
    const x = (i % 2 ? 1 : -1) * (5 + Math.random() * 12),
      z = Math.random() * 44 - 30,
      h = 3 + Math.random() * 4.6;
    for (let k = 0; k < 4; k++) {
      const r = h * (0.21 - k * 0.034);
      dummy.position.set(x, h * (0.3 + k * 0.156) - 3, z);
      dummy.scale.set(r, h * 0.482, r);
      dummy.updateMatrix();
      forest.setMatrixAt(4 * i + k, dummy.matrix);
    }
  }
  const nextTrees = forest.clone();
  nextTrees.position.z = -44;
  trees.add(nextTrees);
  world.add(trees);
  const train = express(world);
  const confetti = new T.InstancedMesh(
    new T.BoxGeometry(0.039, 0.078, 0.012),
    new T.MeshBasicMaterial(),
    440,
  );
  const bits = Array.from({ length: 440 }, (_, i) => {
    confetti.setColorAt(
      i,
      new T.Color([0xff3035, 0xffd75d, 0xffffff, 0xffb637][i % 4]),
    );
    return [
      Math.random() * 6 - 3,
      Math.random() * 8,
      Math.random() * 9 - 5,
      Math.random() * 4 + 2,
    ];
  });
  confetti.visible = false;
  confetti.frustumCulled = false;
  world.add(confetti);
  let burst = -10000,
    yaw = 0,
    pitch = -0.075,
    active = true,
    drag = false,
    dist = 0,
    px = 0,
    py = 0;
  const keys = new Set<string>(),
    aborted = new AbortController(),
    opts = { signal: aborted.signal };
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.fov = Math.max(61, Math.min(83, 94 / camera.aspect));
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
  }
  resize();
  window.addEventListener("resize", resize, opts);
  window.addEventListener(
    "keydown",
    (e) => {
      if (active) keys.add(e.code);
    },
    opts,
  );
  window.addEventListener("keyup", (e) => keys.delete(e.code), opts);
  window.addEventListener("blur", () => keys.clear(), opts);
  function hit(e: PointerEvent) {
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        (e.clientX / innerWidth) * 2 - 1,
        1 - (e.clientY / innerHeight) * 2,
      ),
      camera,
    );
    return [
      [bx, 1.29, bz],
      [switchX, 1.25, 0.628],
    ].findIndex(
      ([x, y, z]) => ray.ray.distanceToPoint(new T.Vector3(x, y, z)) < 0.244,
    );
  }
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      drag = true;
      px = e.clientX;
      py = e.clientY;
      dist = 0;
      canvas.setPointerCapture(e.pointerId);
    },
    opts,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (!drag) {
        canvas.style.cursor = hit(e) >= 0 ? "pointer" : "grab";
        return;
      }
      const dx = e.clientX - px,
        dy = e.clientY - py;
      dist += Math.abs(dx) + Math.abs(dy);
      yaw -= dx * 0.0037;
      pitch = T.MathUtils.clamp(pitch - dy * 0.0037, -1.4, 1.4);
      px = e.clientX;
      py = e.clientY;
      canvas.style.cursor = "grabbing";
    },
    opts,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      drag = false;
      canvas.style.cursor = "grab";
      if (dist < 6) {
        const i = hit(e);
        if (i === 0) surprise();
        if (i === 1) toggle();
      }
    },
    opts,
  );
  let prev = performance.now(),
    frame = 0;
  function loop(now: number) {
    const dt = Math.min(0.055, (now - prev) / 1000);
    prev = now;
    const key = (k: string) => Number(keys.has(k));
    yaw += (key("ArrowLeft") - key("ArrowRight")) * dt * 1.7;
    const dz =
        (key("KeyS") - key("KeyW") + key("ArrowDown") - key("ArrowUp")) *
        dt *
        2.26,
      dx = (key("KeyD") - key("KeyA")) * dt * 2.26;
    const pos = camera.position,
      clamp = T.MathUtils.clamp;
    const free = (x: number, z: number) =>
      !(
        (x < -1 && z > -2.09 && z < 2) ||
        (x > 1.35 && z > -0.88 && z < 2.62) ||
        Math.hypot(x - tx, z - tz) < 1.27 ||
        (Math.abs(x) > 0.93 && z > 3.89)
      );
    const x = clamp(
        pos.x + dx * Math.cos(yaw) + dz * Math.sin(yaw),
        -2.72,
        2.72,
      ),
      z = clamp(pos.z + dz * Math.cos(yaw) - dx * Math.sin(yaw), -3.6, 4.8);
    if (free(x, pos.z)) pos.x = x;
    if (free(pos.x, z)) pos.z = z;
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    sky.position.x = pos.x;
    sky.position.z = pos.z;
    for (let i = 0; i < snow.length; i += 3) {
      snow[i + 1] -= dt * (0.64 + (i % 7) * 0.1);
      if (snow[i + 1] < -5) snow[i + 1] += 14;
      if (Math.abs(snow[i]) > 3.5) {
        snow[i + 2] += dt * 1.7;
        if (snow[i + 2] > 8) snow[i + 2] -= 24;
      }
    }
    snowGeo.attributes.position.needsUpdate = true;
    trees.position.z = (now * 0.0017) % 44;
    const age = (now - burst) / 1000;
    train(age);
    confetti.visible = age < 6;
    if (confetti.visible) {
      bits.forEach(([x, y, z, v], i) => {
        dummy.position.set(
          x + Math.sin(age * v + i) * 0.32,
          Math.max(0.063, 3.96 + y - age * v * 0.55),
          z,
        );
        dummy.rotation.set(age * v, i + age * 2, i + age * v);
        dummy.scale.setScalar(Math.min(1, (6 - age) * 2));
        dummy.updateMatrix();
        confetti.setMatrixAt(i, dummy.matrix);
      });
      confetti.instanceMatrix.needsUpdate = true;
    }
    renderer.render(world, camera);
    frame = requestAnimationFrame(loop);
  }
  loop(prev);
  return {
    pause(open: boolean) {
      active = !open;
      keys.clear();
    },
    lights(on: boolean) {
      lever.rotation.x = on ? 0.32 : -0.32;
      lamps.forEach((l) => (l.visible = on));
      lit.color.set(on ? 0xffe69b : 0x756047);
      halo.opacity = on ? 1 : 0.48;
      world.children.forEach((o) => {
        if (o instanceof T.HemisphereLight) o.intensity = on ? 0.79 : 0.19;
      });
    },
    show() {
      burst = performance.now();
    },
    destroy() {
      cancelAnimationFrame(frame);
      aborted.abort();
      world.traverse((o) => {
        if (
          o instanceof T.Mesh ||
          o instanceof T.Points ||
          o instanceof T.Sprite
        ) {
          o.geometry.dispose();
          o.material.map?.dispose();
          o.material.dispose();
          if (o instanceof T.InstancedMesh) o.dispose();
        }
      });
      renderer.dispose();
    },
  };
}
