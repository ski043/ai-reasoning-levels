import * as T from "three";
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
  ring,
  rod,
} from "./craft";
import { candle } from "./hearth";

function fir() {
  const r = random(49);
  return canvas(256, 128, (c) => {
    const branch = (x: number, y: number, len: number, angle: number) => {
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      c.strokeStyle = "#6a5629";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(len, 0);
      c.stroke();
      for (let j = 0; j < len * 1.3; j++) {
        const u = j / 1.3,
          d = (10 + r() * 14) * (1 - (u / len) * 0.39);
        c.beginPath();
        c.moveTo(u, 0);
        c.lineTo(u + d, d * (j % 2 ? -1 : 1) * r());
        c.strokeStyle = ["#133c24", "#336232", "#234324", "#638146", "#284324", "#53754a"][Math.floor(r() * 6)];
        c.lineWidth = 1.7 + r();
        c.stroke();
      }
      c.restore();
    };
    branch(0, 64, 230, 0);
    for (let i = 0; i < 15; i++) {
      const x = i * 13;
      branch(x, 64, 83 - x * 0.19, (i % 2 ? 1 : -1) * (0.33 + 0.28 * r()));
    }
  });
}
export function yuletide(c: Craft, p: T.Group) {
  const g = group(p, -3.41, 0, -3.02);
  const r = random(1812);
  const pine = new T.MeshPhongMaterial({
    map: fir(),
    alphaTest: 0.39,
    side: T.DoubleSide,
    shininess: 3,
    specular: 0x090901,
  });
  const red = new T.MeshPhongMaterial({
    color: 0xe3090f,
    specular: 0xffb696,
    shininess: 64,
    envMap: c.env,
    combine: T.AddOperation,
    reflectivity: 0.075,
  });
  cyl(g, c.dark, 0, 1.53, 0, 0.034, 3.03, 0.105);
  cyl(g, c.solid(0x132a1d), 0, 1.8, 0, 0.02, 2.5, 0.83, 16);
  c.shadow(g, 0, 0.01, 0, 3.39, 3.31);
  for (let i = 0; i < 23; i++) {
    const t = i / 23,
      h = 0.6 + t * 2.57,
      rad = (1 - t) * 1.02 + 0.055;
    const n = Math.floor(23 * (1 - t) + 8);
    for (let j = 0; j < n; j++) {
      const a = (j / n + r() * 0.032) * PI * 2 + i * 0.57;
      const b = group(g, 0, h, 0, a);
      const len = rad * (0.81 + 0.4 * r());
      const pitch = 0.22 + r() * 0.42 - t * 0.86;
      const branch = group(b, 0, 0, 0);
      branch.rotation.x = pitch;
      for (let k = 0; k < 4; k++) {
        const twig = group(branch, 0, 0, len * (k === 0 ? 0.19 : 0.54), k === 0 ? 0 : (k - 2) * 0.57);
        twig.rotation.x = k === 0 ? 0 : -0.11 - r() * 0.45;
        const o = plane(twig, pine, 0, 0, len * 0.275, len * 0.75, 0.22 + len * 0.15);
        o.rotation.order = "YXZ";
        o.rotation.y = -PI / 2;
        o.rotation.x = r() * PI;
      }
      if (r() < 0.25 && t < 0.94) {
        const rr = 0.045 + r() * 0.057;
        const y = -Math.sin(pitch) * len * 0.86;
        const z = Math.cos(pitch) * len * 0.9;
        orb(b, [red, c.brass, c.brass, red, c.solid(0xe5d6bf)][Math.floor(r() * 5)], 0, y, z, rr, rr, rr, 14);
        cyl(b, c.brass, 0, y + rr, z, 0.022, 0.028, 0.022, 7);
      }
    }
  }
  for (let i = 0; i < 240; i++) {
    const t = i / 240;
    const a = t * PI * 17;
    const radius = (1 - t) * 1.07 + r() * 0.087;
    const x = radius * Math.cos(a),
      z = radius * Math.sin(a),
      y = 0.42 + t * 2.72 + r() * 0.095;
    orb(g, i % 5 === 1 ? c.warm : c.lamp, x, y, z, 0.021, 0.021, 0.021, 6);
    c.glow(g, x, y, z, 0.24 + r() * 0.35);
  }
  const outline = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i * PI) / 5,
      rad = i % 2 ? 0.101 : 0.23;
    if (i) outline.lineTo(Math.sin(a) * rad, Math.cos(a) * rad);
    else outline.moveTo(0, rad);
  }
  outline.closePath();
  mesh(
    g,
    new T.ExtrudeGeometry(outline, { depth: 0.036, bevelSize: 0.015, bevelThickness: 0.025, bevelSegments: 1 }),
    c.lamp,
    0,
    3.28,
    0,
  );
  c.glow(g, 0, 3.28, 0, 1.49);
  for (let i = 0; i < 10; i++) {
    const a = i * 0.73 - 1;
    const w = 0.23 + r() * 0.41,
      h = 0.18 + r() * 0.32;
    const pack = group(g, Math.cos(a) * 1.06, 0, Math.sin(a) * 0.93, r());
    const band = i % 3 === 2 ? red : c.brass;
    c.shadow(pack, 0, 0.005, 0, w * 2.25, w * 2.25);
    box(pack, [c.solid(0x971b1d), c.solid(0x16483c), c.solid(0xe9cfad)][i % 3], 0, h / 2, 0, w, h, w * 0.8, 0.013);
    box(pack, band, 0, h / 2, 0, 0.075, h + 0.009, w * 0.8 + 0.005);
    box(pack, band, 0, h / 2, 0, w + 0.006, h + 0.01, 0.067);
    for (const s of [-1, 1]) {
      const bow = ring(pack, band, s * 0.051, h + 0.033, 0, 0.045, 0.011);
      bow.scale.set(1.21, 0.59, 1);
      bow.rotation.z = s * 0.38;
    }
  }
  return light(g, 0xffad4c, 0.26, 1.69, 1.09, 3.44, 4.5);
}

function upholstery() {
  return canvas(256, 256, (c) => {
    c.fillStyle = "#faf4ed";
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = "#54361426";
    for (let i = 0; i < 256; i += 3) c.fillRect(i, 0, 1, 256);
    for (let i = 0; i < 256; i += 4) c.fillRect(0, i, 256, 1);
    grain(c, 24);
  });
}
function chair(c: Craft, p: T.Group, x: number, z: number, a: number) {
  const g = group(p, x, 0.005, z, a);
  const mat = new T.MeshPhongMaterial({ color: 0x2e7468, map: upholstery(), specular: 0x38342b, shininess: 10 });
  const edge = c.solid(0x608472);
  const pillow = new T.MeshPhongMaterial({
    color: 0xd49949,
    map: upholstery(),
    specular: 0x22130a,
    shininess: 12,
  });
  c.shadow(g, 0, 0.003, 0, 2.98, 2.57);
  for (const s of [-1, 1])
    for (const front of [-1, 1]) {
      rod(g, c.dark, [0.708 * s, 0, 0.56 * front], [0.635 * s, 0.48, 0.5 * front], 0.047, 10, 0.09);
      cyl(g, c.brass, 0.708 * s, 0.048, 0.56 * front, 0.058, 0.095);
    }
  box(g, c.dark, 0, 0.32, 0, 1.56, 0.185, 1.28, 0.064);
  box(g, mat, 0, 0.47, 0, 1.57, 0.33, 1.34, 0.126);
  box(g, mat, 0, 0.685, 0.094, 1.33, 0.31, 1.32, 0.14);
  const back = group(g, 0, 1.065, -0.505);
  back.rotation.x = -0.225;
  box(back, mat, 0, 0, 0, 1.67, 1.38, 0.363, 0.178);
  for (let i = 0; i < 7; i++) box(back, mat, (i - 3) * 0.195, 0.04, 0.163, 0.23, 1.24, 0.17, 0.08);
  for (const s of [-1, 1]) {
    box(g, mat, 0.738 * s, 0.75, -0.028, 0.276, 0.678, 1.44, 0.132);
    box(g, mat, 0.755 * s, 1.028, -0.055, 0.335, 0.237, 1.535, 0.114);
    curve(
      g,
      edge,
      [
        [0.74 * s, 0.8, 0.657],
        [0.74 * s, 0.992, 0.71],
        [0.74 * s, 1.142, 0.54],
        [0.74 * s, 1.141, -0.52],
      ],
      0.009,
    );
    for (let j = 0; j < 5; j++) orb(g, c.brass, 0.744 * s, 0.506 + j * 0.083, 0.696, 0.018);
    rod(g, c.dark, [s * 0.731, 0.33, 0.68], [s * 0.73, 0.998, 0.68], 0.048, 12);
    rod(g, c.brass, [s * 0.731, 0.36, 0.68], [s * 0.73, 0.452, 0.68], 0.047, 12);
  }
  const cushion = group(g, -0.1, 1.09, -0.09, 0.15);
  cushion.rotation.x = -0.33;
  cushion.rotation.z = -0.19;
  box(cushion, pillow, 0, 0, 0, 0.69, 0.63, 0.282, 0.139);
  orb(cushion, c.solid(0xbf8140), 0, 0, 0.138, 0.029, 0.029, 0.016);
}

function drinks(c: Craft, g: T.Group) {
  const bottle = group(g, -0.41, 0, -0.076, 0.3);
  c.shadow(bottle, 0, 0.003, 0, 0.53, 0.51);
  const glass = new T.MeshPhongMaterial({
    color: 0x0b2119,
    envMap: c.env,
    reflectivity: 0.094,
    combine: T.AddOperation,
    specular: 0xaaa391,
    shininess: 85,
  });
  const label = canvas(512, 160, (c) => {
    c.fillStyle = "#ecddb0";
    c.fillRect(0, 0, 512, 160);
    c.strokeStyle = "#986027";
    c.lineWidth = 6;
    c.strokeRect(9, 7, 494, 146);
    c.fillStyle = "#29251a";
    c.font = "italic 43px Georgia";
    c.textAlign = "center";
    c.fillText("Lumière", 256, 78);
    c.font = "17px Georgia";
    c.fillText("B R U T    •    1 9 9 9", 256, 115);
  });
  cyl(bottle, glass, 0, 0.232, 0, 0.11, 0.45, 0.11);
  orb(bottle, glass, 0, 0.444, 0, 0.11, 0.131, 0.11, 22);
  cyl(bottle, glass, 0, 0.566, 0, 0.038, 0.174, 0.061);
  cyl(bottle, c.brass, 0, 0.679, 0, 0.037, 0.186, 0.051);
  cyl(bottle, c.brass, 0, 0.767, 0, 0.048, 0.033);
  const wrap = mesh(
    bottle,
    new T.CylinderGeometry(0.111, 0.111, 0.197, 40, 1, true),
    new T.MeshLambertMaterial({ map: label }),
    0,
    0.228,
    0,
  );
  wrap.rotation.y = PI;
  const crystal = new T.MeshPhongMaterial({
    transparent: true,
    opacity: 0.3,
    color: 0xfff7d6,
    envMap: c.env,
    reflectivity: 0.4,
    shininess: 90,
    specular: 0xffffff,
    side: T.DoubleSide,
    depthWrite: false,
  });
  const wine = new T.MeshPhongMaterial({
    color: 0xefad40,
    specular: 0xffffbd,
    shininess: 32,
    transparent: true,
    opacity: 0.83,
  });
  for (const [x, z] of [
    [-0.19, 0.29],
    [0.017, 0.139],
  ]) {
    c.shadow(g, x, 0.004, z, 0.27, 0.23);
    cyl(g, crystal, x, 0.01, z, 0.076, 0.013, 0.088);
    cyl(g, crystal, x, 0.116, z, 0.009, 0.213, 0.011);
    cyl(g, crystal, x, 0.32, z, 0.072, 0.244, 0.038);
    cyl(g, wine, x, 0.282, z, 0.061, 0.155, 0.034);
    ring(g, c.brass, x, 0.443, z, 0.07, 0.004).rotation.x = PI / 2;
    for (let j = 0; j < 13; j++)
      orb(g, c.lamp, x + c.rnd() * 0.08 - 0.04, 0.26 + c.rnd() * 0.1, z + c.rnd() * 0.067 - 0.034, 0.003);
  }
}

export function salon(c: Craft, root: T.Group) {
  chair(c, root, 3.72, 2.03, -1.96);
  const g = group(root, 0.32, 0.028, 1.18);
  c.shadow(g, 0, 0.002, 0, 3.36, 3);
  cyl(g, c.dark, 0, 0.077, 0, 0.639, 0.111, 0.74, 64);
  cyl(g, c.brass, 0, 0.142, 0, 0.616, 0.047, 0.622, 64);
  cyl(g, c.walnut, 0, 0.334, 0, 0.45, 0.39, 0.526, 48);
  for (let i = 0; i < 40; i++) {
    const t = (i * PI) / 20;
    rod(
      g,
      c.dark,
      [0.51 * Math.sin(t), 0.124, 0.51 * Math.cos(t)],
      [0.446 * Math.sin(t), 0.51, 0.446 * Math.cos(t)],
      0.03,
    );
  }
  cyl(g, c.brass, 0, 0.51, 0, 1.048, 0.038, 1.02, 72);
  cyl(g, c.walnut, 0, 0.58, 0, 1.064, 0.11, 1.054, 80);
  ring(g, c.brass, 0, 0.634, 0, 0.99, 0.008).rotation.x = PI / 2;
  const top = group(g, 0, 0.636, 0);
  drinks(c, top);
  for (let i = 0; i < 3; i++)
    candle(c, top, 0.031 + i * 0.164, 0, -0.483 + (i % 2) * 0.144, 0.135 + c.rnd() * 0.105, 0.064);
  const button = group(top, 0.478, 0, 0.312, -0.29);
  c.shadow(button, 0, 0.001, 0, 0.84, 0.796);
  cyl(button, c.dark, 0, 0.06, 0, 0.273, 0.11, 0.281, 48);
  cyl(button, c.brass, 0, 0.115, 0, 0.263, 0.032, 0.27, 48);
  cyl(button, c.black, 0, 0.16, 0, 0.223, 0.068, 0.237, 48);
  ring(button, c.brass, 0, 0.197, 0, 0.202, 0.014).rotation.x = PI / 2;
  const red = new T.MeshPhongMaterial({ color: 0xff0a08, specular: 0xffac91, shininess: 83, emissive: 0xcc0200 });
  const push = orb(button, red, 0, 0.206, 0, 0.176, 0.113, 0.176, 36);
  push.userData.mobile = true;
  c.glow(button, 0, 0.247, 0, 0.86, 0xff1000);
  light(top, 0xffb555, 0.046, 0.45, -0.404, 0.65, 1.95);
  return { button, push };
}
