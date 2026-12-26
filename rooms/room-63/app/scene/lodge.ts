import * as T from "three";
import { entry } from "./entry";
import {
  Craft,
  PI,
  box,
  canvas,
  curve,
  cyl,
  grain,
  group,
  light,
  mesh,
  orb,
  plane,
  random,
  rod,
  type XYZ,
} from "./craft";

function wallPrint() {
  return canvas(768, 960, (c) => {
    const rand = random(32);
    c.fillStyle = "#d0b895";
    c.fillRect(0, 0, 768, 960);
    c.save();
    c.beginPath();
    c.rect(38, 38, 692, 884);
    c.clip();
    const g = c.createLinearGradient(0, 0, 0, 740);
    g.addColorStop(0, "#0b252f");
    g.addColorStop(0.56, "#486e71");
    g.addColorStop(0.85, "#efb378");
    c.fillStyle = g;
    c.fillRect(0, 0, 768, 960);
    c.fillStyle = "#ffe0a0";
    c.beginPath();
    c.arc(490, 369, 133, 0, PI * 2);
    c.fill();
    for (let i = 0; i < 70; i++) c.fillRect(rand() * 760, rand() * 440, 2, 2);
    for (let layer = 0; layer < 4; layer++) {
      for (let i = 0; i < 7; i++) {
        const x = 135 * i - 35,
          y = 350 + rand() * 167 + layer * 95;
        c.fillStyle = ["#87a3a1", "#527578", "#244855", "#102833"][layer];
        c.beginPath();
        c.moveTo(x - 370, y + 385);
        c.lineTo(x, y);
        c.lineTo(x + 390, y + 385);
        c.fill();
        c.fillStyle = "#ffe9c6";
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x - 180, y + 188);
        c.lineTo(x - 69, y + 114);
        c.lineTo(x - 62, y + 119);
        c.lineTo(x - 33, y + 84);
        c.lineTo(x - 24, y + 98);
        c.lineTo(x - 6, y + 44);
        c.lineTo(x + 37, y + 52);
        c.fill();
      }
    }
    for (let i = 0; i < 170; i++) {
      const x = rand() * 788,
        h = rand() * 160 + 45 + Math.abs(x - 370) * 0.36;
      c.fillStyle = "#0c2629";
      for (let j = 0; j < 6; j++) {
        const y = 942 - h + (j * h) / 7;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x - 8 - j * 6, y + 94);
        c.lineTo(x + 8 + j * 6, y + 94);
        c.fill();
      }
    }
    c.restore();
    grain(c, 23);
  });
}

function rugTexture() {
  const rand = random(76);
  return canvas(1536, 1280, (c) => {
    const red = "#8f2820",
      cream = "#e5bd89",
      gold = "#cd8852",
      teal = "#153e42",
      ink = "#111f25",
      pine = "#42615a";
    function band(offset: number, col: string) {
      c.fillStyle = col;
      c.fillRect(offset, offset, 1536 - offset * 2, 1280 - offset * 2);
    }
    [ink, cream, red, gold, teal, cream, red, ink, cream, teal, red, gold, ink, red].forEach((col, i) =>
      band([0, 6, 10, 35, 40, 49, 54, 62, 68, 76, 162, 167, 188, 192][i], col),
    );
    function diamond(x: number, y: number, w: number, h: number, col: string) {
      c.beginPath();
      c.moveTo(x - w, y);
      c.lineTo(x, y - h);
      c.lineTo(x + w, y);
      c.lineTo(x, y + h);
      c.fillStyle = col;
      c.fill();
    }
    function star(x: number, y: number, r: number, main: string, bg: string) {
      c.save();
      c.translate(x, y);
      for (let j = 0; j < 2; j++) {
        c.fillStyle = main;
        c.fillRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
        c.rotate(PI * 0.25);
      }
      diamond(0, 0, 0.68 * r, 0.68 * r, bg);
      diamond(0, 0, 0.35 * r, 0.35 * r, cream);
      c.restore();
    }
    for (let a = 0; a < 4; a++) {
      c.save();
      c.translate(768, 640);
      c.rotate(PI * 0.5 * a);
      const w = a % 2 ? 640 : 768,
        h = a % 2 ? 768 : 640;
      for (let j = -w + 28; j < w; j += 26) diamond(j, -h + 22, 9, 7, cream);
      for (let j = -w + 94; j < w - 88; j += 65) {
        diamond(j, -h + 118, 38, 39, gold);
        star(j, -h + 118, 30, cream, red);
        diamond(j + 32, -h + 93, 6, 9, red);
        diamond(j + 32, -h + 143, 6, 9, red);
      }
      c.restore();
    }
    for (let y = 225; y < 1085; y += 69)
      for (let x = 235; x < 1310; x += 67) {
        star(x, y, 19, rand() > 0.45 ? gold : cream, teal);
        diamond(x + 32, y + 31, 9, 16, ink);
      }
    for (let a = 0; a < 3; a++) {
      const x = 395 + a * 373;
      [ink, cream, red, gold, teal, ink, pine, red].forEach((col, i) =>
        diamond(x, 640, 221 - i * 16, 403 - i * 28, col),
      );
      star(x, 640, 118, gold, teal);
      star(x, 640, 74, cream, red);
      for (const s of [-1, 1]) {
        star(x, 640 + s * 145, 32, cream, ink);
        star(x, 640 + s * 240, 21, gold, ink);
        star(x, 640 + s * 302, 18, cream, teal);
      }
    }
    c.fillStyle = "#42251534";
    for (let i = 0; i < 1280; i += 3) c.fillRect(0, i, 1536, 1);
    for (let i = 0; i < 1536; i += 3) c.fillRect(i, 0, 1, 1280);
    grain(c, 52);
  });
}

export function stringLights(c: Craft, g: T.Group, from: XYZ, to: XYZ, sag: number, count: number) {
  function at(t: number): XYZ {
    return [
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t - 4 * t * (1 - t) * sag,
      from[2] + (to[2] - from[2]) * t,
    ];
  }
  curve(
    g,
    c.black,
    Array.from({ length: 9 }, (_, i) => at(i / 8)),
    0.009,
  );
  for (let i = 0; i < count; i++) {
    const [x, y, z] = at((i + 0.5) / count);
    cyl(g, c.black, x, y - 0.026, z, 0.023, 0.065, 0.023, 8);
    orb(g, c.lamp, x, y - 0.079, z, 0.033, 0.052, 0.033, 8);
    c.glow(g, x, y - 0.08, z, 0.52);
  }
}

function starPendant(c: Craft, p: T.Group, x: number, y: number, z: number, r: number, top: number) {
  const g = group(p, x, y, z);
  rod(g, c.brass, [0, 0, 0], [0, top - y, 0], 0.006);
  const honey = new T.MeshBasicMaterial({ color: 0xf7a23f, side: T.DoubleSide });
  const lit = new T.MeshBasicMaterial({ color: 0xffdf8b, side: T.DoubleSide });
  const shape = (i: number): XYZ => [
    Math.sin((i * PI) / 8) * (i % 2 ? 0.32 : 1) * r,
    Math.cos((i * PI) / 8) * (i % 2 ? 0.32 : 1) * r,
    0,
  ];
  for (let i = 0; i < 16; i++) {
    const a = shape(i),
      b = shape(i + 1);
    rod(g, c.brass, a, b, 0.008);
    for (const side of [1, -1]) {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute([...a, ...b, 0, 0, side * 0.29 * r], 3));
      mesh(g, geo, i % 2 ? lit : honey);
    }
  }
  c.glow(g, 0, 0, 0.12, r * 4);
}

function curtain(c: Craft, p: T.Group, s: number) {
  const mat = new T.MeshPhongMaterial({ color: 0x183b35, side: T.DoubleSide, specular: 0x654226, shininess: 8 });
  const geo = new T.PlaneGeometry(1, 1, 96, 18);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getX(i) + 0.5,
      h = pos.getY(i) + 0.5;
    const w = 0.62 + 0.84 * Math.abs((h - 0.37) * 1.8) ** 1.2;
    const z = Math.sin(t * PI * 16 + 0.5 * h) * 0.102 * (w + 0.15) + Math.sin(t * 28 + h) * 0.04;
    pos.setXYZ(i, s * (5.6 - t * w), h * (3.42 + t * 0.46) + 0.015, -4.26 + z);
  }
  geo.computeVertexNormals();
  mesh(p, geo, mat);
  const band = cyl(p, c.brass, s * 5.24, 1.35, -4.26, 0.36, 0.1, 0.36);
  band.scale.z = 0.5;
  curve(
    p,
    c.brass,
    [
      [s * 5, 1.34, -4.19],
      [s * 4.96, 1.1, -4.09],
      [s * 4.91, 1.12, -4.13],
      [s * 4.86, 1.22, -4.19],
    ],
    0.014,
  );
  cyl(p, c.brass, s * 4.95, 1.01, -4.1, 0.032, 0.15, 0.07);
}

export function lodge(c: Craft, g: T.Group) {
  const wall = c.timber(0x9a623e);
  const plank = [0xc18d60, 0xbd825a, 0xac7449, 0xb3784a, 0xb68152, 0xad7040].map((v) => c.timber(v));
  box(g, c.black, 0, -0.13, 0.9, 11.4, 0.21, 11.4);
  for (let i = 0; i < 40; i++) {
    let z = -4.72;
    while (z < 6.49) {
      const d = Math.min(6.51 - z, 2.1 + c.rnd() * 2.3);
      const o = box(
        g,
        plank[Math.floor(c.rnd() * plank.length)],
        -5.46 + i * 0.28,
        -0.04,
        z + d / 2,
        d - 0.006,
        0.08,
        0.277,
      );
      o.rotation.y = PI / 2;
      z += d;
    }
  }
  const carpet = new T.MeshPhongMaterial({ map: rugTexture(), shininess: 3, specular: 0x100506 });
  box(g, carpet, 0, 0.014, 0.93, 6.48, 0.026, 5.52, 0.012);
  for (let i = 0; i < 270; i++) {
    for (const side of [-1, 1])
      box(
        g,
        c.solid(0xe5c590),
        -3.22 + i * 0.024,
        0.017,
        0.93 + side * 2.79,
        0.012,
        0.006,
        0.085 + c.rnd() * 0.045,
      );
  }
  for (const s of [-1, 1]) {
    const side = group(g, s * 5.61, 0, 0.9, (-s * PI) / 2);
    box(side, c.dark, 0, 1.83, -0.09, 11.3, 3.69, 0.12);
    for (let i = 0; i < 15; i++) box(side, wall, 0, 0.126 + i * 0.25, 0, 11.23, 0.245, 0.13);
    box(side, c.dark, 0, 0.125, 0.08, 11.2, 0.25, 0.12);
    for (const z of [-5.45, -2.15, 1.5, 5.46]) box(side, c.dark, z, 1.86, 0.03, 0.24, 3.72, 0.38);
    box(side, c.walnut, 0, 3.38, 0.1, 11.2, 0.32, 0.32);
    const roof = group(g, 0, 5.96, 0.9);
    roof.rotation.z = -s * Math.atan(2.36 / 5.6);
    box(roof, c.dark, s * 3.06, 0.1, 0, 6.15, 0.1, 11.4);
    for (let i = 0; i < 24; i++)
      box(roof, c.timber(i % 3 ? 0x845435 : 0x905f3e), s * (0.128 + i * 0.256), 0, 0, 0.252, 0.13, 11.4);
    for (const z of [-5.47, -2.13, 1.53, 5.39]) box(roof, c.dark, s * 3.05, -0.17, z, 6.15, 0.36, 0.28);
    for (let i = 0; i < 3; i++) {
      const z = -4.58 + 3.64 * i;
      stringLights(c, g, [s * 5.25, 3.39, z], [s * 5.25, 3.39, z + 3.64], 0.33, 13);
    }
    curtain(c, g, s);
  }
  box(g, c.dark, 0, 5.75, 0.88, 0.34, 0.45, 11.27);
  for (const z of [-4.54, -1.23, 2.42, 6.3]) {
    for (const s of [-1, 1]) {
      rod(g, c.walnut, [s * 5.35, 2.92, z], [s * 4.1, 4.02, z], 0.17, 4);
      rod(g, c.brass, [s * 5.32, 3.29, z], [s * 5.06, 3.29, z], 0.054);
    }
  }
  const trim = c.timber(0x4b3128),
    z = -4.68;
  for (const s of [-1, 1]) {
    for (const x of [1.23, 3.43, 5.48]) {
      const h = 5.83 - x * 0.42;
      box(g, trim, x * s, h / 2, z, 0.15, h, 0.22);
      box(g, c.oak, x * s, h / 2, z + 0.116, 0.044, h, 0.014);
    }
    box(g, c.dark, s * 3.37, 0.142, z, 4.36, 0.29, 0.34);
    box(g, c.oak, s * 3.37, 0.308, z, 4.4, 0.072, 0.52);
    box(g, trim, s * 3.39, 2.93, z, 4.35, 0.11, 0.2);
    stringLights(c, g, [s * 5.45, 3.45, -4.01], [0, 5.48, -4.01], 1.06, 20);
    starPendant(c, g, s * 2.26, 3.61, -4.08, 0.27, 4.77);
    starPendant(c, g, s * 2.97, 3.24, -4.12, 0.16, 4.5);
  }
  box(g, trim, 0, 2.93, z, 2.5, 0.11, 0.2);
  box(g, trim, 0, 4.39, z, 0.13, 2.93, 0.2);
  starPendant(c, g, 0, 4.04, -4.06, 0.55, 5.8);
  // Snow-capped deck and wrought iron guard rail.
  const iron = c.solid(0x182331),
    snow = c.solid(0xa9caef);
  for (let i = 0; i < 14; i++)
    box(g, c.timber(i % 2 ? 0x736464 : 0x806960), 0, -0.093, -4.82 - 0.18 * i, 11.3, 0.15, 0.175);
  for (let i = -24; i <= 24; i++) {
    const x = i * 0.231,
      major = i % 8 === 0;
    box(g, iron, x, 0.5, -7.2, major ? 0.1 : 0.027, 1.03, major ? 0.1 : 0.027);
    if (major) {
      box(g, c.dark, x, 1.09, -7.2, 0.17, 0.12, 0.17, 0.012);
      orb(g, snow, x, 1.16, -7.2, 0.102, 0.04, 0.12);
    }
  }
  for (const s of [-1, 1]) {
    box(g, c.dark, 5.54 * s, 1, -5.94, 0.15, 0.12, 2.53);
    box(g, snow, 5.54 * s, 1.06, -5.94, 0.155, 0.05, 2.53, 0.02);
    for (let i = 0; i < 11; i++) box(g, iron, 5.54 * s, 0.5, -4.83 - i * 0.21, 0.034, 1, 0.034);
    stringLights(c, g, [5.54 * s, 1, -7.08], [0, 1, -7.08], 0.28, 21);
    for (let i = 0; i < 36; i++)
      orb(
        g,
        snow,
        s * c.rnd() * 5.54,
        0.004,
        -7.15,
        0.27 + c.rnd() * 0.47,
        0.07 + c.rnd() * 0.13,
        0.18 + c.rnd() * 0.24,
      );
  }
  box(g, c.dark, 0, 1, -7.2, 11.21, 0.105, 0.17);
  box(g, iron, 0, 0.16, -7.2, 11.2, 0.06, 0.065);
  box(g, snow, 0, 1.066, -7.2, 11.18, 0.044, 0.16, 0.02);
  const rear = group(g, 0, 0, 6.55, PI);
  box(rear, wall, 0, 1.8, 0, 11.2, 3.6, 0.2);
  const a = new T.Shape();
  a.moveTo(-5.6, 3.58);
  a.lineTo(0, 5.98);
  a.lineTo(5.6, 3.58);
  a.closePath();
  const geo = new T.ShapeGeometry(a);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.15, uv.getY(i) * 0.15);
  mesh(rear, geo, wall, 0, 0, 0.08);
  for (let i = -10; i <= 10; i++) box(rear, c.dark, i * 0.55, 1.78, 0.11, 0.034, 3.55, 0.04);
  for (const y of [0.15, 3.33]) box(rear, c.walnut, 0, y, 0.1, 11.1, 0.22, 0.15);
  box(rear, c.dark, 0, 1.48, 0.16, 2.05, 2.96, 0.25);
  box(rear, c.timber(0x31524a), 0, 1.39, 0.305, 1.74, 2.78, 0.1);
  for (const s of [-1, 1])
    for (let k = 0; k < 2; k++) {
      box(rear, c.timber(0x53796b), s * 0.39, 0.69 + k * 1.38, 0.37, 0.66, 1.15, 0.06, 0.025);
      box(rear, c.timber(0x385c55), s * 0.39, 0.69 + k * 1.38, 0.41, 0.58, 1.05, 0.04, 0.02);
    }
  box(rear, c.brass, 0.67, 1.11, 0.47, 0.14, 0.33, 0.05, 0.02);
  orb(rear, c.brass, 0.67, 1.18, 0.56, 0.075);
  const number = canvas(512, 256, (c) => {
    c.fillStyle = "#192e29";
    c.fillRect(0, 0, 512, 256);
    c.strokeStyle = "#cea660";
    c.lineWidth = 8;
    c.strokeRect(10, 10, 492, 236);
    c.textAlign = "center";
    c.fillStyle = "#ffdd99";
    c.font = "164px Georgia";
    c.fillText("63", 256, 182);
  });
  plane(rear, new T.MeshBasicMaterial({ map: number }), 0, 2.16, 0.46, 0.51, 0.255);
  const print = new T.MeshPhongMaterial({ map: wallPrint() });
  for (const sign of [-1, 1]) {
    const art = group(g, sign * 5.47, sign === 1 ? 2.19 : 2.47, sign === 1 ? 3.7 : 0.3, (-sign * PI) / 2);
    if (sign < 0) art.scale.setScalar(0.71);
    box(art, c.dark, 0, 0, 0, 1.43, 1.8, 0.095);
    box(art, c.brass, 0, 0, 0.05, 1.34, 1.71, 0.025);
    plane(art, print, 0, 0, 0.067, 1.29, 1.66);
    rod(art, c.brass, [-0.34, 0.9, 0.2], [0.34, 0.9, 0.2], 0.059);
    for (const x of [-0.22, 0.22]) rod(art, c.brass, [x, 0.81, 0], [x, 0.9, 0.2], 0.011);
  }
  for (const x of [-1.5, 1.5]) {
    cyl(rear, c.brass, x, 1.95, 0.35, 0.12, 0.54);
    cyl(rear, c.lamp, x, 1.97, 0.35, 0.126, 0.45);
    c.glow(rear, x, 1.95, 0.42, 1.25);
    box(rear, c.dark, x, 1.95, 0.25, 0.19, 0.7, 0.19, 0.04);
  }
  entry(c, rear);
  return light(g, 0xffb65c, 0, 2.2, 4.86, 8, 5);
}
