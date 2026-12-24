import * as T from "three";
import { basic, batch, canvas, group, Kit, PI, rng, stroke, TAU, V } from "./craft";

function sky() {
  const random = rng(821);
  const width = 4096,
    height = 1536;
  const tex = canvas(width, height, (c) => {
    const gradient = c.createLinearGradient(0, 0, 0, height);
    for (const [stop, color] of Object.entries({
      0: "#070c26",
      0.3: "#091635",
      0.45: "#102659",
      0.56: "#245396",
      0.638: "#6685cc",
      0.67: "#e7b6d2",
      0.72: "#89a0c8",
      1: "#394776",
    })) {
      gradient.addColorStop(+stop, color);
    }
    c.fillStyle = gradient;
    c.fillRect(0, 0, width, height);
    c.globalCompositeOperation = "lighter";
    for (let j = 0; j < 4; j++) {
      let phase = 0;
      for (let i = 0; i < width; i++) {
        const u = ((i - width / 2) / width) * 3.6;
        phase += random() * 0.26;
        const amp = Math.sin(u * 5 + j * 7.7) * 0.25 + 0.57 + 0.16 * Math.sin(phase * 0.1) + random() * 0.08;
        const y =
          806 -
          j * 69 +
          Math.sin(u * 5.8 + j * 2.5 + 2) * 83 +
          Math.sin(u * 12 + j * 2.12) * 37 +
          Math.sin(u * 25 + j * 3) * 12 +
          Math.sin(u * 66 + j) * 3;
        const h =
          (200 + 110 * Math.sin(u * 8 + 1 + j) + 22 * Math.sin(phase) + random() * 25) * (1 + j * 0.15);
        const g = c.createLinearGradient(0, y + 40, 0, y - h);
        const color = ["21,227,167", "12,184,224", "29,135,185", "82,62,164"][j];
        const a = Math.max(0.002, amp) * (0.97 - j * 0.13);
        g.addColorStop(0, "rgba(" + color + ",0)");
        g.addColorStop(0.12, "rgba(" + color + "," + a * 0.84 + ")");
        g.addColorStop(0.35, "rgba(" + color + "," + a * 0.48 + ")");
        g.addColorStop(0.82, "rgba(68,42,138," + a * 0.16 + ")");
        g.addColorStop(1, "rgba(41,45,139,0)");
        c.fillStyle = g;
        c.setTransform(1, 0, -0.32, 1, 0.32 * y, 0);
        c.fillRect(i, y - h, 1.12, h + 40);
      }
      c.resetTransform();
    }
    for (let i = 0; i < 8800; i++) {
      const x = random() * width,
        y = random() * 950,
        r = random() ** 6 * 1.65 + 0.35;
      c.fillStyle = "rgba(200,238,255," + (0.3 + random() * 0.7) + ")";
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
      if (r > 1.75) {
        const g = c.createRadialGradient(x, y, 0, x, y, 10);
        g.addColorStop(0, "#ccfaff77");
        g.addColorStop(1, "#80def800");
        c.fillStyle = g;
        c.fillRect(x - 10, y - 10, 20, 20);
        if (random() > 0.39)
          for (const a of [0, PI / 2]) {
            c.save();
            c.translate(x, y);
            c.rotate(a);
            stroke(
              c,
              [
                [0, -r * 5],
                [r * 0.5, 0],
                [0, r * 5],
                [-r * 0.5, 0],
              ],
              "#e1fcff99",
              1,
              true,
            );
            c.restore();
          }
      }
    }
    c.globalCompositeOperation = "source-over";
    c.save();
    c.translate(2108, 790);
    const halo = c.createRadialGradient(0, 0, 30, 0, 0, 274);
    halo.addColorStop(0, "#fffbdfdd");
    halo.addColorStop(0.22, "#c8faff50");
    halo.addColorStop(1, "#85cfff00");
    c.fillStyle = halo;
    c.fillRect(-275, -275, 550, 550);
    c.fillStyle = "#fffde8";
    c.beginPath();
    c.arc(0, 0, 49, 0, TAU);
    c.fill();
    c.clip();
    for (let i = 0; i < 130; i++) {
      c.fillStyle = "rgba(209,214,218," + random() * 0.22 + ")";
      c.beginPath();
      c.arc(random() * 100 - 50, random() * 100 - 50, random() * 10, 0, TAU);
      c.fill();
    }
    c.restore();
  });
  const m = basic(0xffffff, tex);
  m.side = T.DoubleSide;
  const shell = new T.Mesh(new T.CylinderGeometry(90, 90, 121.5, 160, 1, true, PI - 1.8, 3.6), m);
  shell.position.y = 22;
  // Inside the cylinder the panorama faces outwards.
  tex.repeat.x = -1;
  tex.offset.x = 1;
  return shell;
}

function mountains(p: T.Group) {
  const random = rng(284);
  for (let layer = 0; layer < 3; layer++) {
    const positions: number[] = [],
      colors: number[] = [];
    const peaks = [
      [9, 12, 11, 18, 11, 14, 9, 12, 7, 6, 8, 14, 10, 13, 9, 15, 10],
      [9, 11, 8, 7, 12, 8, 6, 4, 3, 3, 6, 8, 5, 7, 10, 7, 9],
      [6, 3, 6, 4, 3, 4, 3, 1, 1, 1, 2, 3, 3, 6, 3, 5, 8],
    ][layer];
    const grid: T.Vector3[][] = [];
    const N = 16 * 16;
    const base = 68 - layer * 15;
    for (let i = 0; i <= N; i++) {
      const u = (i / N) * 16,
        f = u % 1,
        ix = Math.floor(u);
      const h =
        peaks[ix] * (1 - f) +
        (peaks[ix + 1] || 0) * f +
        Math.sin(u * 13) * 0.39 +
        Math.sin(u * 32) * 0.25 +
        (random() - 0.5) * 0.62;
      const row = [];
      for (let j = 0; j <= 16; j++) {
        const a = (u - 8) * 0.153 + random() * 0.009;
        const r = base - j * 0.86 + Math.sin(u * 10) * 1.6 + random() * 0.97;
        row.push(V(Math.sin(a) * r, h - j * 1.16 + (random() - 0.5) * 0.72, -Math.cos(a) * r));
      }
      grid.push(row);
    }
    const rock = ["#526d9e", "#384e7c", "#1d365f"][layer],
      ice = ["#afc9ed", "#84a6d1", "#4974a7"][layer];
    function face(a: T.Vector3, b: T.Vector3, d: T.Vector3) {
      const normal = new T.Triangle(a, b, d).getNormal(V());
      if (normal.z < 0) normal.negate();
      const tint = Math.min(1, Math.max(0, 0.28 + normal.y * 1.32 - normal.x * 0.31 + (a.y - 6) * 0.045));
      const col = new T.Color(rock).lerp(new T.Color(ice), tint).multiplyScalar(0.86 + random() * 0.18);
      for (const v of [a, b, d]) {
        positions.push(v.x, v.y, v.z);
        colors.push(col.r, col.g, col.b);
      }
    }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < 16; j++) {
        const a = grid[i][j],
          b = grid[i + 1][j],
          d = grid[i + 1][j + 1],
          e = grid[i][j + 1];
        face(a, b, d);
        face(d, e, a);
      }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    p.add(new T.Mesh(geo, new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true })));
  }
}
export function winter(scene: T.Scene, k: Kit) {
  scene.background = new T.Color("#14284c");
  scene.add(sky());
  const heavens = canvas(2048, 2048, (c) => {
    const rand = rng(492),
      g = c.createLinearGradient(0, 0, 0, 2048);
    g.addColorStop(0, "#06142d");
    g.addColorStop(0.52, "#103161");
    g.addColorStop(1, "#090b25");
    c.fillStyle = g;
    c.fillRect(0, 0, 2048, 2048);
    for (let i = 0; i < 2048; i++) {
      const y = 1005 + Math.sin(i * 0.003) * 235 + Math.sin(i * 0.01) * 97;
      const curtain = c.createLinearGradient(0, y - 420, 0, y + 99);
      curtain.addColorStop(0, "#0a337300");
      curtain.addColorStop(0.75, "#24dcbc99");
      curtain.addColorStop(1, "#19b6cb00");
      c.fillStyle = curtain;
      c.globalAlpha = 0.37 + 0.18 * Math.sin(i * 0.03) + rand() * 0.31;
      c.fillRect(i, y - 420, 1, 519);
    }
    for (let i = 0; i < 6400; i++) {
      const x = rand() * 2048,
        y = rand() * 2048,
        r = rand() ** 10 * 2 + 0.47;
      c.globalAlpha = 0.42 + rand() * 0.57;
      c.fillStyle = "#fffadc";
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
      if (r > 2.2) {
        stroke(
          c,
          [
            [x - r * 4, y],
            [x + r * 4, y],
          ],
          "#deedff99",
          1.5,
        );
        stroke(
          c,
          [
            [x, y - r * 5],
            [x, y + r * 5],
          ],
          "#deedff99",
          1.4,
        );
      }
    }
  });
  k.plane(scene, basic(0xffffff, heavens), 0, 56, 0, 165, 165, PI / 2);
  const outside = group(scene);
  mountains(outside);
  const random = rng(2245);
  const snow = basic("#a8c8ed"),
    blue = basic("#7396c8"),
    dark = basic("#192946"),
    windowGlow = basic("#ffdb88");
  const clapboards = canvas(128, 128, (c) => {
    c.fillStyle = "#eadfff";
    c.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 8) {
      c.fillStyle = "#241b3352";
      c.fillRect(0, y, 128, 1);
    }
    const shade = c.createLinearGradient(0, 0, 0, 128);
    shade.addColorStop(0, "#07173d86");
    shade.addColorStop(0.26, "#141d3700");
    shade.addColorStop(1, "#0717424c");
    c.fillStyle = shade;
    c.fillRect(0, 0, 128, 128);
  });
  const walls = ["#856379", "#505178", "#915360", "#465681", "#885774"].map((c) => basic(c, clapboards));
  const eaves = basic("#44324c"),
    frost = basic("#dceeff");
  const gable = new T.Shape();
  gable.moveTo(-0.93, 0);
  gable.lineTo(0.93, 0);
  gable.lineTo(0, 0.57);
  gable.closePath();
  const gableGeo = new T.ExtrudeGeometry(gable, { depth: 1.38, bevelEnabled: false });
  function cabin(x: number, y: number, z: number, scale: number, tower = false) {
    const g = group(outside, x, y, z, (random() - 0.5) * 0.66);
    g.scale.setScalar(scale);
    const h = tower ? 3 : 1.25,
      w = tower ? 0.88 : 1.85;
    k.box(g, walls[~~(random() * walls.length)], 0, h / 2, 0, w, h, 1.38);
    if (tower) {
      k.cyl(g, dark, 0, h + 1.01, 0, 0.89, 2.18, 0.01, 4).rotation.y = PI / 4;
      k.cyl(g, snow, 0, h + 1.14, 0, 0.83, 2.08, 0, 4).rotation.y = PI / 4;
      k.rod(g, windowGlow, V(0, h + 2.13, 0), V(0, h + 2.54, 0), 0.022);
      k.box(g, windowGlow, 0, h + 2.4, 0, 0.29, 0.04, 0.04);
      k.ball(g, windowGlow, 0, h - 0.46, 0.7, 0.22, 0.22, 0.026);
      k.ring(g, dark, 0, h - 0.46, 0.722, 0.22, 0.025, 0);
      k.box(g, dark, 0, h - 0.41, 0.735, 0.025, 0.12, 0.02);
      k.box(g, dark, 0.048, h - 0.45, 0.735, 0.1, 0.02, 0.02);
    } else {
      k.mesh(g, gableGeo, eaves, 0, h - 0.01, -0.69);
      k.box(g, dark, 0, h - 0.085, 0.712, w, 0.08, 0.092);
      for (const sign of [-1, 1]) {
        k.box(g, dark, 0.519 * sign, h + 0.253, 0, 1.35, 0.119, 1.724).rotation.z = -sign * 0.55;
        k.box(g, snow, 0.523 * sign, h + 0.359, 0, 1.354, 0.127, 1.76).rotation.z = -sign * 0.55;
        k.box(g, dark, 0.864 * sign, 0.61, 0.712, 0.093, 1.22, 0.074);
        for (let j = 1; j < 7; j++) {
          k.box(g, windowGlow, 0.151 * j * sign, h + 0.493 - j * 0.093, 0.875, 0.05, 0.051, 0.045);
        }
        k.box(g, snow, sign * 0.562, 0.579, 0.773, 0.398, 0.046, 0.114);
      }
      k.box(g, dark, -0.49, h + 0.62, -0.16, 0.19, 0.75, 0.27);
      k.box(g, snow, -0.49, h + 1, -0.16, 0.24, 0.1, 0.32);
      k.box(g, windowGlow, 0, h + 0.24, 0.722, 0.17, 0.19, 0.017);
    }
    for (const a of [-1, 0, 1]) {
      if (tower && a !== 0) continue;
      k.box(g, dark, a * 0.56, 0.775, 0.711, 0.343, 0.475, 0.074);
      k.box(g, windowGlow, a * 0.56, 0.79, 0.748, 0.25, 0.4, 0.015);
      k.box(g, dark, a * 0.56, 0.79, 0.761, 0.024, 0.4, 0.018);
      k.box(g, dark, a * 0.56, 0.8, 0.761, 0.26, 0.023, 0.018);
      if (a !== 0) k.box(g, windowGlow, a * w * 0.505, 0.74, 0, 0.022, 0.31, 0.25);
    }
    k.box(g, dark, 0, 0.271, 0.72, 0.336, 0.542, 0.107);
    k.box(g, eaves, 0, 0.239, 0.782, 0.28, 0.478, 0.023);
    k.box(g, snow, 0, 0.046, 0.891, 0.48, 0.091, 0.213);
    if (tower) k.halo(g, 0, h - 0.46, 0.79, 0xffb440, 1.761, 0.55);
    k.halo(g, 0, 0.86, 0.96, 0xffad46, 2.95, 0.59, 1.9);
    k.box(g, walls[0], 0, -0.824, 0, w, 1.65, 1.38);
    k.ball(g, blue, 0, -0.308, 0, 1.723, 0.43, 1.19);
  }
  for (let j = 0; j < 3; j++) {
    for (let i = -7; i <= 7; i++) {
      const x = i * (2.38 + j * 0.7) + (random() - 0.5) * 1.15;
      if ((Math.abs(x) < 1.1 && j > 0) || (j === 0 && i % 3 === 0)) continue;
      cabin(x, -1.21 - j * 0.09 + Math.abs(i) * 0.35, -13.4 - j * 5 - random() * 1.8, 1 + random() * 0.63);
    }
  }
  cabin(0.47, -1.25, -17, 0.91, true);
  for (const s of [-1, 1])
    for (let j = 0; j < 3; j++) {
      const x = s * (1.71 - 0.42 * j),
        z = -9.83 - 2.06 * j,
        y = -1.25;
      k.cyl(outside, dark, x, y + 0.813, z, 0.035, 1.625, 0.024, 8);
      k.cyl(outside, windowGlow, x, y + 1.741, z, 0.087, 0.248, 0.125, 6);
      k.cyl(outside, dark, x, y + 1.917, z, 0.181, 0.124, 0.02, 6);
      k.halo(outside, x, y + 1.791, z + 0.083, 0xffcd6c, 1.124, 0.91);
      k.halo(outside, x, y + 0.032, z + 0.33, 0xffaa6d, 2.356, 0.39, 0.348);
    }
  k.box(outside, blue, 0, -2.55, -18, 60, 2.6, 30);
  for (let i = 0; i < 46; i++) {
    const x = (random() - 0.5) * 54;
    k.ball(
      outside,
      i % 2 ? blue : snow,
      x,
      Math.min(-2.5 + Math.abs(x) * 0.11, -1.2) - 0.85,
      -9 - random() * 21,
      3 + random() * 4,
      1.11,
      5,
    );
  }
  // A forest of alternating, scalloped layers of pine and fresh snow.
  const vtx: number[] = [],
    rgb: number[] = [];
  function pine(x: number, y: number, z: number, h: number, near: boolean) {
    const scale = h / 5;
    const top = new T.Color(near ? "#dbeaff" : "#7c99bf"),
      shade = new T.Color(near ? "#6e94bd" : "#344f72"),
      leaves = new T.Color(near ? "#152d43" : "#243859");
    const N = near ? 20 : 7;
    for (let layer = 0; layer < (near ? 6 : 4); layer++) {
      const u = layer / (near ? 6 : 4);
      const Y = y + h * (0.12 + u * 0.85),
        R = (1 - u * 0.84) * scale * 1.18,
        H = h * (0.37 - u * 0.19);
      const offset = random() * TAU;
      function face(a: T.Vector3, b: T.Vector3, d: T.Vector3, c: T.Color) {
        for (const v of [a, b, d]) {
          vtx.push(v.x, v.y, v.z);
          rgb.push(c.r, c.g, c.b);
        }
      }
      const ring = [];
      for (let i = 0; i < N; i++) {
        const a = offset + (i / N) * TAU;
        const width = (0.75 + random() * 0.27 + (near ? 0.088 : 0) * Math.cos(i * PI)) * R;
        ring.push(V(x + Math.cos(a) * width, Y + random() * 0.24 * scale, z + Math.sin(a) * width));
      }
      for (let i = 0; i < N; i++) {
        const a = ring[i],
          b = ring[(i + 1) % N],
          apex = V(x, Y + H, z);
        face(a, b, apex, leaves);
        const axis = V(x, Y, z);
        const lift = (v: T.Vector3) =>
          v
            .clone()
            .sub(axis)
            .multiplyScalar(0.94)
            .add(axis)
            .add(V(0, 0.144 * scale, 0));
        const col = shade.clone().lerp(top, random() * 0.21 + 0.296 + ((a.x - x) / R) * 0.25);
        face(lift(a), lift(b), apex.add(V(0, 0.17 * scale, 0)), col);
      }
    }
  }
  for (let i = 0; i < 350; i++) {
    const x = (random() - 0.5) * 70;
    pine(x, -2 + Math.abs(x) * 0.065, -25 - random() * 9, 1.4 + random() * 4, false);
  }
  for (let i = 0; i < 60; i++) {
    const x = (random() - 0.5) * 31;
    pine(
      x,
      -2.43 + Math.abs(x) * 0.07,
      -10 - random() * 10,
      Math.abs(x) < 4 ? 1.1 + random() * 1.3 : 2 + random() * 4,
      true,
    );
  }
  for (const [x, z, h] of [
    [-5.5, -7, 5.9],
    [5.6, -7.9, 6.8],
    [3.84, -10.75, 4.86],
    [-3.65, -10.5, 4.4],
    [2.81, -8, 2.4],
    [-2.3, -8, 2.7],
  ])
    pine(x, -1.9, z, h, true);
  const forest = new T.BufferGeometry();
  forest.setAttribute("position", new T.Float32BufferAttribute(vtx, 3));
  forest.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
  outside.add(new T.Mesh(forest, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })));
  for (let i = -4; i <= 4; i++)
    k.ball(outside, snow, i * 1.38, -0.69, -6.5, 1.64, 0.98 + random() * 0.18, 1.17);
  batch(outside);
  const flakes = new Float32Array(3100 * 3);
  for (let i = 0; i < flakes.length; i += 3) {
    flakes[i] = random() * 34 - 17;
    flakes[i + 1] = random() * 14 - 4;
    flakes[i + 2] = -5.63 - random() * 20;
  }
  const flakeGeo = new T.BufferGeometry();
  flakeGeo.setAttribute("position", new T.BufferAttribute(flakes, 3));
  const flakeMat = new T.PointsMaterial({
    color: 0xf3fbff,
    size: 0.066,
    opacity: 0.84,
    transparent: true,
    depthWrite: false,
    map: canvas(32, 32, (c) => {
      c.fillStyle = "white";
      c.beginPath();
      c.arc(16, 16, 13, 0, TAU);
      c.fill();
    }),
  });
  const points = new T.Points(flakeGeo, flakeMat);
  scene.add(points);
  return (t: number, dt: number) => {
    for (let i = 0; i < flakes.length; i += 3) {
      flakes[i + 1] -= dt * (0.37 + (i % 17) * 0.022);
      if (flakes[i + 1] < -4) flakes[i + 1] += 14;
    }
    points.position.x = Math.sin(t * 0.36) * 0.67;
    flakeGeo.attributes.position.needsUpdate = true;
  };
}
