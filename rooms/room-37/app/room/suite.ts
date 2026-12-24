import * as T from "three";
import { wallpaper, carpet } from "./art";
import { Studio, pi, tau, P, vec, Finish } from "./studio";

export function suite(s: Studio) {
  const {
    root,
    rand,
    block,
    group,
    plane,
    finish,
    texture,
    beam,
    brass,
    bronze,
    gold,
    ebony,
    walnut,
    oak,
    wood,
    ring,
    tube,
    ball,
    mesh,
    cylinder,
    glow,
    garland,
  } = s;
  const paper = wallpaper();
  const wall = finish("#ffffff", texture(paper, 4, 6));
  const panel = finish("#31504a", wood);
  const boards = Array.from({ length: 7 }, (_, i) =>
    finish(new T.Color("#c89675").multiplyScalar(0.64 + i * 0.079).getStyle(), wood, 11),
  );
  block(root, ebony, [0, -0.09, 5.8], [10.5, 0.12, 11.7]);
  for (let i = 0; i < 33; i++) {
    let start = -5.2;
    while (start < 5.2) {
      const w = Math.min(5.2 - start, 1.2 + rand() * 2.8);
      block(
        root,
        boards[Math.floor(rand() * 7)],
        [start + w / 2, -0.02, i * 0.36 + 0.18],
        [w - 0.005, 0.04, 0.356],
      );
      start += w;
    }
  }
  const rug = plane(
    root,
    new T.MeshLambertMaterial({ map: carpet(), alphaTest: 0.48 }),
    [0, 0.008, 3.05],
    5.53,
    5.53,
  );
  rug.rotation.x = -pi / 2;
  block(root, walnut, [0, 5.24, 5.8], [10.5, 0.16, 11.7]);
  for (let j = 0; j < 26; j++) block(root, oak, [0, 5.152, j * 0.45], [10.4, 0.035, 0.439]);
  for (let j = 0; j < 6; j++) {
    block(root, ebony, [0, 5.01, 0.25 + j * 2.19], [10.4, 0.28, 0.24], 0.022);
    block(root, bronze, [0, 4.862, 0.25 + j * 2.19], [10.4, 0.02, 0.095]);
  }
  for (const side of [-1, 1]) block(root, ebony, [side * 2.55, 5, 5.83], [0.19, 0.26, 11.62]);

  function section(p: P, width: number, turn: number) {
    const g = group(root, p, turn);
    const n = Math.max(1, Math.round(width / 1.09)),
      spacing = width / n;
    block(g, walnut, [0, 2.6, -0.13], [width, 5.2, 0.22]);
    const wallpaper = width < 4 ? wall : finish("#ffffff", texture(paper, Math.round(width * 1.5), 6));
    plane(g, wallpaper, [0, 3.06, -0.008], width, 4.07);
    block(g, ebony, [0, 0.56, 0.008], [width, 1.12, 0.06]);
    for (let j = 0; j < n; j++) {
      const x = (j + 0.5) * spacing - width / 2;
      block(g, walnut, [x, 0.58, 0.04], [spacing - 0.08, 0.94, 0.05]);
      block(g, oak, [x, 0.58, 0.065], [spacing - 0.14, 0.82, 0.02]);
      block(g, walnut, [x, 0.58, 0.08], [spacing - 0.19, 0.77, 0.02]);
      for (const a of [-1, 1]) {
        block(g, bronze, [x + (a * (spacing - 0.25)) / 2, 0.58, 0.095], [0.014, 0.676, 0.012]);
        block(g, bronze, [x, 0.58 + a * 0.338, 0.095], [spacing - 0.25, 0.014, 0.012]);
      }
      if (j % 3 === 0 && j > 0) {
        const x1 = x - spacing / 2;
        block(g, ebony, [x1, 3, 0.043], [0.19, 4, 0.112]);
        block(g, brass, [x1, 3, 0.102], [0.022, 4, 0.022]);
        for (const k of [1.32, 4.66]) block(g, oak, [x1, k, 0.08], [0.3, 0.24, 0.17], 0.018);
      }
    }
    for (const [y, h, d, mat] of [
      [0.08, 0.16, 0.16, ebony],
      [0.17, 0.026, 0.17, bronze],
      [1.09, 0.13, 0.16, oak],
      [1.17, 0.035, 0.178, brass],
      [1.205, 0.055, 0.19, walnut],
      [4.8, 0.032, 0.14, brass],
      [4.88, 0.123, 0.18, walnut],
      [4.976, 0.065, 0.24, oak],
      [5.056, 0.095, 0.32, ebony],
    ] as [number, number, number, Finish][])
      block(g, mat, [0, y, d / 2], [width, h, d]);
    return g;
  }
  for (const k of [-1, 1]) {
    for (const z of [0, 11.6]) block(root, walnut, [k * 5.152, 2.6, z], [0.258, 5.2, 0.294]);
    section([k * 3.71, 0, 0], 2.98, 0);
    section([k * 5.2, 0, 5.8], 11.6, (-pi / 2) * k);
  }
  section([0, 0, 11.6], 10.4, pi);
  // The aperture is a real opening through the back wall.
  const top = new T.Shape();
  top.moveTo(-2.22, 2.4);
  top.absarc(0, 2.4, 2.22, pi, 0, true);
  top.lineTo(2.22, 5.2);
  top.lineTo(-2.22, 5.2);
  top.closePath();
  mesh(root, meshArch(), panel, [0, 0, -0.17]);
  function meshArch() {
    return new T.ExtrudeGeometry(top, { depth: 0.17, bevelEnabled: false, curveSegments: 48 });
  }
  block(root, walnut, [0, 0.28, -0.08], [4.45, 0.56, 0.38]);
  for (const [r, thick, z, m] of [
    [2.33, 0.112, 0.052, ebony],
    [2.345, 0.049, 0.16, oak],
    [2.275, 0.031, 0.17, brass],
    [2.203, 0.084, 0.08, walnut],
    [2.139, 0.02, 0.15, gold],
    [2.088, 0.029, 0.07, bronze],
    [1.066, 0.044, 0.067, walnut],
    [1.026, 0.013, 0.109, brass],
  ] as [number, number, number, Finish][]) {
    ring(root, m, [0, 2.4, z], r, thick, false, pi);
    if (r > 2) for (const k of [-1, 1]) block(root, m, [k * r, 1.46, z], [2 * thick, 1.9, thick * 1.9]);
  }
  for (let j = 1; j <= 6; j++) {
    const a = (j * pi) / 7;
    beam(
      root,
      walnut,
      [Math.cos(a) * 1.06, 2.4 + Math.sin(a) * 1.06, 0.046],
      [Math.cos(a) * 2.15, 2.4 + Math.sin(a) * 2.15, 0.046],
      0.034,
    );
    beam(
      root,
      brass,
      [Math.cos(a) * 1.06, 2.4 + Math.sin(a) * 1.06, 0.081],
      [Math.cos(a) * 2.15, 2.4 + Math.sin(a) * 2.15, 0.081],
      0.009,
    );
  }
  for (const x of [-1.69, -0.8, 0.8, 1.69]) {
    block(root, ebony, [x, 1.45, 0.044], [0.07, 1.9, 0.125]);
    block(root, brass, [x, 1.45, 0.11], [0.018, 1.9, 0.014]);
  }
  block(root, ebony, [0, 2.4, 0.07], [4.37, 0.091, 0.155]);
  block(root, brass, [0, 2.412, 0.156], [4.36, 0.017, 0.018]);
  block(root, walnut, [0, 1.05, 0.042], [4.37, 0.051, 0.088]);
  block(root, oak, [0, 0.58, 0.12], [4.78, 0.129, 0.54], 0.025);
  block(root, brass, [0, 0.598, 0.39], [4.73, 0.028, 0.021]);
  const landscape = s.basic("white", s.garden);
  plane(root, landscape, [0, 1.99, -13], 32, 16);
  for (const k of [-1, 1])
    plane(root, landscape, [k * 16, 1.99, -6.5], 13, 16).rotation.y = (-k * pi) / 2;
  plane(root, s.basic("#050c26"), [0, 9.986, -6.5], 32, 13).rotation.x = pi / 2;
  plane(root, s.basic("#496282"), [0, -6, -6.5], 32, 13).rotation.x = -pi / 2;
  // Snow banks and pines just outside the glass.
  const snow = s.basic("#90b5d7");
  for (let k = 0; k < 23; k++) {
    const x = rand() * 14 - 7,
      z = -1.7 - rand() * 5;
    const height = 0.55 + Math.min(1, Math.abs(x) / 4) * rand() * 2.2;
    const g = group(root, [x, -1.6, z]);
    cylinder(g, "#182944", [0, height * 0.5, 0], 0.09, height);
    for (let j = 0; j < 8; j++) {
      const w = height * (0.29 - j * 0.03);
      cylinder(g, s.basic("#152d45"), [0, height * (0.35 + j * 0.105), 0], w, height * 0.35, 0, 9);
      cylinder(g, snow, [0, height * (0.39 + j * 0.105), 0], w * 0.87, height * 0.31, 0, 9);
    }
  }
  for (const k of [-1, 1]) {
    // Pleated velvet curtains narrow at their gold tiebacks.
    const samples = 70,
      rows = 50;
    const geo = new T.PlaneGeometry(1, 1, samples, rows);
    const attr = geo.attributes.position;
    function drape(u: number, v: number): P {
      const pinch = Math.exp(-(((v - 0.646) * 6) ** 2));
      const fold = Math.sin(u * 35 + v * 2.7) + 0.2 * Math.sin(70 * u);
      const x = 1.82 + 0.29 * pinch - 0.2 * (1 - v) ** 4 + (0.99 - 0.57 * pinch) * u;
      const y = 4.94 - 4.88 * v + 0.032 * Math.sin(u * 35) * v ** 4;
      return [k * x, y, 0.365 + fold * (0.092 - 0.047 * pinch) + 0.07 * v + 0.062 * Math.sin(5 * v)];
    }
    for (let y = 0; y <= rows; y++)
      for (let x = 0; x <= samples; x++)
        attr.setXYZ(y * (samples + 1) + x, ...drape(x / samples, y / rows));
    geo.computeVertexNormals();
    mesh(root, geo, finish("#981727", s.fabric, 0, true), [0, 0, 0]);
    for (const u of [0.01, 0.047])
      tube(
        root,
        brass,
        Array.from({ length: 30 }, (_, i) => drape(u, i / 29)),
        0.012,
      );
    for (let i = 0; i < 4; i++)
      tube(
        root,
        gold,
        [
          [2.08 * k, 1.8 + i * 0.02, 0.32],
          [2.11 * k, 1.71 + i * 0.02, 0.51],
          [2.39 * k, 1.65 + i * 0.02, 0.54],
          [2.62 * k, 1.78 + i * 0.02, 0.41],
        ],
        0.017,
      );
    tube(
      root,
      brass,
      [
        [k * 2.25, 1.71, 0.54],
        [k * 2.23, 1.48, 0.56],
        [k * 2.19, 1.38, 0.58],
      ],
      0.016,
    );
    ball(root, gold, [k * 2.19, 1.36, 0.58], 0.047);
    cylinder(root, brass, [k * 2.19, 1.24, 0.58], 0.062, 0.19, 0.019);
  }
  // Brass star pendants at different depths.
  for (const [x, y, r] of [
    [-1.6, 2.95, 0.126],
    [1.74, 3.2, 0.107],
    [1.27, 3.64, 0.156],
    [-1.04, 3.79, 0.128],
    [-0.49, 4.296, 0.081],
  ]) {
    beam(root, brass, [x, 4.85, 0.25], [x, y, 0.25], 0.005);
    jewel(s, root, [x, y, 0.25], r, 4);
    glow(root, [x, y, 0.275], r * 3.1, "#ffc85a", 0.79);
  }
  for (const k of [-1, 1]) {
    garland(
      root,
      [
        [0, 4.96, 0.34],
        [k * 1.29, 4.735, 0.35],
        [k * 2.35, 4.8, 0.4],
        [k * 3.97, 4.54, 0.31],
        [k * 5.06, 4.855, 0.3],
      ],
      0.147,
      51,
    );
  }
}

// Faceted metal stars catch light on alternate faces.
export function jewel(s: Studio, g: T.Object3D, p: P, r: number, n = 5) {
  const coords: number[] = [],
    colors: number[] = [];
  const edge = (i: number) =>
    vec(
      Math.sin((i * pi) / n) * r * (i % 2 ? 0.42 : 1),
      Math.cos((i * pi) / n) * r * (i % 2 ? 0.42 : 1),
      0,
    );
  for (let i = 0; i < n * 2; i++) {
    coords.push(...edge(i + 1), ...edge(i), 0, 0, r * 0.29);
    const c = new T.Color(i % 2 ? "#ffb224" : "#fff5aa");
    for (let j = 0; j < 3; j++) colors.push(...c.toArray());
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array((coords.length / 3) * 2), 2));
  const mat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  s.mesh(g, geo, mat, p);
}

export function sconce(s: Studio, parent: T.Object3D, p: P, turn = 0) {
  const { group, block, brass, bronze, ball, glow, tube, cylinder, basic, ring } = s;
  const g = group(parent, p, turn);
  block(g, bronze, [0, 0, 0], [0.2, 0.5, 0.066], 0.04);
  ball(g, brass, [0, 0, 0.04], [0.08, 0.12, 0.044]);
  tube(
    g,
    brass,
    [
      [0, 0, 0.04],
      [0, -0.11, 0.205],
      [0, -0.05, 0.33],
      [0, 0.1, 0.33],
    ],
    0.027,
  );
  cylinder(g, brass, [0, 0.064, 0.33], 0.05, 0.085, 0.13);
  cylinder(g, basic("#ffdb8c"), [0, 0.25, 0.33], 0.19, 0.31, 0.126, 12);
  for (const k of [-1, 1]) ring(g, brass, [0, 0.25 + k * 0.154, 0.33], 0.158 - k * 0.032, 0.012, true);
  for (let i = 0; i < 12; i++) {
    const a = (i * tau) / 12;
    s.beam(
      g,
      brass,
      [0.19 * Math.cos(a), 0.1, 0.33 + 0.19 * Math.sin(a)],
      [0.126 * Math.cos(a), 0.402, 0.33 + 0.126 * Math.sin(a)],
      0.004,
    );
  }
  glow(g, [0, 0.23, 0.51], 1.37, "#ffb954", 0.69);
}
