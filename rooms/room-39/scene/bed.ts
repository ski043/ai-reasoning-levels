import * as T from "three";
import { basic, canvas, group, Kit, matte, Paint, Parent, PI, rng, stroke, TAU, V } from "./craft";
import type { Textiles } from "./textiles";
import { swag } from "./shell";

export function pillow(
  k: Kit,
  p: Parent,
  cloth: Paint,
  trim: Paint,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  rx = 0,
  ry = 0,
  rz = 0,
) {
  const g = group(p, x, y, z);
  g.rotation.set(rx, ry, rz, "YXZ");
  const coord = (u: number, v: number, sign: number) => {
    const a = Math.abs(u),
      b = Math.abs(v);
    const q = (1 - u * u) * (1 - v * v);
    return V(
      u * w * 0.5 * (1 + 0.05 * v * v - 0.05 * (a * b) ** 6),
      v * h * 0.5 * (1 + 0.035 * u * u - 0.047 * (a * b) ** 6),
      d *
        (sign * (0.03 + 0.5 * Math.pow(Math.max(0, q), 0.54)) +
          0.036 * Math.sin(16 * u + v * 5) * b ** 6 +
          0.043 * Math.sin(12 * v) * a ** 7),
    );
  };
  for (const s of [1, -1]) {
    const geo = new T.PlaneGeometry(2, 2, 32, 24),
      pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const v = coord(pos.getX(i) * s, pos.getY(i), s);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    k.mesh(g, geo, cloth);
  }
  const edge = [];
  for (let i = 0; i < 80; i++) {
    const a = i / 20,
      b = (i % 20) / 10 - 1;
    edge.push(a < 1 ? coord(b, -1, 0) : a < 2 ? coord(1, b, 0) : a < 3 ? coord(-b, 1, 0) : coord(-1, -b, 0));
  }
  k.mesh(g, new T.TubeGeometry(new T.CatmullRomCurve3(edge, true), 88, d * 0.05, 6, true), trim);
  return g;
}
function plumage(k: Kit, p: Parent, f: Textiles) {
  // A duvet draped over the mattress, with folds concentrated round the corners.
  function sheet(a: number, b: number, height: number, paint: T.Material, throwRug = false) {
    const geo = new T.PlaneGeometry(1, 1, 94, 96),
      pos = geo.attributes.position;
    const at = (u: number, v: number) => {
      const x = a + (b - a) * u;
      const rx = Math.min(0, x - 1.39),
        rz = Math.max(0, Math.abs(v) - 1.19);
      const r = Math.hypot(rx, rz);
      const edge = Math.min(1, r * 6);
      const theta = x * 12 + v * 3.5;
      const corner = (Math.max(0, Math.min(1, 1.3 - Math.abs(x - 1.35))) * Math.abs(v)) / 1.6;
      const fold =
        (0.019 * Math.sin(theta) +
          0.017 * Math.sin(x * 21.5 - v * 5) +
          0.012 * Math.sin(x * 31 + v * 15 + Math.sin(v * 6))) *
        (0.39 + edge * 2.1 + corner);
      const puff =
        0.026 * Math.sin(x * 5 + v * 4) +
        0.026 * Math.cos(x * 9 - v * 6) * Math.sin(v * 9.5) +
        0.014 * Math.sin(x * 15 + v * 3);
      return V(
        Math.max(1.39, x) +
          Math.tanh(rx * 8) * (0.18 + fold + (throwRug ? 0.05 : 0)) +
          0.03 * Math.sin(v * 6.5 + x) +
          0.014 * Math.cos(v * 14.2),
        height + (0.1 + puff) * (1 - edge * 0.72) - r * 0.88 + fold * 0.6 + Math.sin(u * 5 + v * 2.2) * 0.022,
        Math.sign(v) *
          (Math.min(1.19, Math.abs(v)) + Math.tanh(rz * 9) * (0.17 + fold + (throwRug ? 0.04 : 0))) +
          0.011 * Math.sin(x * 12),
      );
    };
    const half = throwRug ? 1.74 : 1.66;
    for (let i = 0; i < pos.count; i++) {
      const v = at(pos.getX(i) + 0.5, -pos.getY(i) * 2 * half);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    paint.side = T.DoubleSide;
    geo.computeVertexNormals();
    k.mesh(p, geo, paint);
    for (const u of [0, 1])
      k.tube(
        p,
        throwRug ? k.bone : f.linen,
        Array.from({ length: 90 }, (_, i) => at(u, ((i / 89) * 2 - 1) * half)),
        throwRug ? 0.012 : 0.027,
        100,
      );
    for (const side of [-1, 1]) {
      k.tube(
        p,
        throwRug ? f.velvet : f.linen,
        Array.from({ length: 70 }, (_, i) => at(i / 69, half * side)),
        0.017,
        72,
      );
      if (throwRug)
        for (let i = 0; i < 77; i++) {
          const q = at(i / 76, half * side);
          k.rod(
            p,
            i % 3 ? f.velvet : f.linen,
            q,
            q.clone().add(V(Math.sin(i * 0.26) * 0.019, -0.114 + 0.023 * Math.sin(i), 0.031 * side)),
            0.007,
            0.005,
            5,
          );
        }
    }
  }
  sheet(0.91, 3.56, 0.807, f.knit);
  sheet(0.96, 2.12, 0.862, f.tartan, true);
}
function embroidery() {
  return matte(
    0xffffff,
    canvas(512, 512, (c) => {
      c.fillStyle = "#a41221";
      c.fillRect(0, 0, 512, 512);
      c.translate(256, 256);
      c.strokeStyle = "#efbb72";
      c.lineWidth = 6;
      c.strokeRect(-224, -224, 448, 448);
      c.strokeStyle = "#f1ce98";
      c.lineWidth = 2;
      c.strokeRect(-212, -212, 424, 424);
      c.lineCap = "round";
      c.lineJoin = "round";
      for (let i = 0; i < 6; i++) {
        c.rotate(TAU / 6);
        const ivory = "#ffe8b7";
        stroke(
          c,
          [
            [0, 0],
            [0, -171],
          ],
          ivory,
          11,
        );
        for (let j = 0; j < 3; j++) {
          const y = 58 + 36 * j;
          stroke(
            c,
            [
              [-30, -y - 32],
              [0, -y],
              [30, -y - 32],
            ],
            ivory,
            10,
          );
        }
        stroke(
          c,
          [
            [0, -44],
            [47, -77],
            [38, -22],
          ],
          ivory,
          6,
        );
        stroke(
          c,
          [
            [58, -100],
            [81, -115],
            [79, -136],
            [54, -123],
          ],
          "#edba5b",
          1,
          true,
        );
      }
      for (let x = -256; x < 256; x += 4)
        stroke(
          c,
          [
            [x, -256],
            [x, 256],
          ],
          "#3d101020",
          1,
        );
    }),
  );
}

export function nightStand(
  k: Kit,
  p: Parent,
  f: Textiles,
  x: number,
  z: number,
  ry: number,
  shade: T.MeshPhongMaterial,
) {
  const g = group(p, x, 0, z, ry);
  k.shadow(g, 0, 0.023, 0, 1.62, 1.33);
  for (const dx of [-0.39, 0.39])
    for (const dz of [-0.27, 0.27]) k.cyl(g, f.walnut, dx, 0.12, dz, 0.054, 0.24, 0.077);
  k.box(g, f.trim, 0, 0.45, 0, 0.94, 0.54, 0.69, 0.033);
  for (const y of [0.315, 0.57]) {
    k.box(g, f.walnut, 0, y, 0.344, 0.87, 0.214, 0.063, 0.021);
    k.box(g, f.oak, 0, y, 0.38, 0.69, 0.144, 0.014);
    for (const xx of [-0.22, 0.22]) k.ball(g, k.gold, xx, y, 0.423, 0.035);
  }
  k.box(g, k.brass, 0, 0.703, 0, 0.99, 0.052, 0.76, 0.02);
  k.box(g, f.oak, 0, 0.743, 0, 1.019, 0.07, 0.79, 0.025);
  k.cyl(g, k.brass, 0, 0.809, 0, 0.176, 0.067, 0.136);
  k.ball(g, k.gold, 0, 0.93, 0, 0.123, 0.141, 0.123);
  k.cyl(g, k.gold, 0, 1.124, 0, 0.042, 0.33, 0.025);
  const geo = new T.CylinderGeometry(0.175, 0.316, 0.413, 96, 1, true),
    pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 2) {
    pos.setX(i, pos.getX(i) * 1.075);
    pos.setZ(i, pos.getZ(i) * 1.075);
  }
  geo.computeVertexNormals();
  k.mesh(g, geo, shade, 0, 1.412);
  k.ring(g, k.gold, 0, 1.208, 0, 0.328, 0.015);
  k.ring(g, k.gold, 0, 1.613, 0, 0.184, 0.013);
  k.cyl(g, k.gold, 0, 1.552, 0, 0.012, 0.22);
  k.ball(g, k.gold, 0, 1.68, 0, 0.036, 0.053, 0.036);
  const glow = k.halo(g, 0, 1.399, 0.23, 0xffb347, 1.68, 0.44);
  k.rod(g, k.gold, V(0.17, 1.223, 0.03), V(0.17, 1.02, 0.03), 0.005);
  k.ball(g, k.brass, 0.17, 1.013, 0.03, 0.024, 0.033, 0.024);
  return { g, glow };
}

export function bed(root: T.Group, scene: T.Scene, k: Kit, f: Textiles) {
  const g = group(root, 0, 0, -0.76);
  const shade = new T.MeshPhongMaterial({
    color: 0xffdfa0,
    emissive: 0xffb345,
    side: T.DoubleSide,
    flatShading: true,
  });
  const lights = [
    nightStand(k, g, f, 3.91, -1.92, -PI / 2, shade),
    nightStand(k, g, f, 3.91, 1.98, -PI / 2, shade),
  ];
  k.shadow(g, 2.86, 0.023, 0, 5.98, 4.63, 0.99);
  k.shadow(g, 2.85, 0.026, 0, 4.86, 3.8, 0.99);
  for (const x of [1.45, 4.14])
    for (const z of [-1.1, 1.1]) {
      k.cyl(g, f.walnut, x, 0.211, z, 0.071, 0.39, 0.095);
      k.cyl(g, k.gold, x, 0.071, z, 0.074, 0.12, 0.078);
    }
  k.box(g, f.trim, 2.82, 0.33, 0, 3.14, 0.27, 2.46, 0.053);
  k.box(g, k.gold, 2.82, 0.22, 0, 3.14, 0.036, 2.471, 0.014);
  k.box(g, f.linen, 2.82, 0.59, 0, 3.05, 0.363, 2.44, 0.127);
  const head = group(g, 4.332, 0, 0, -PI / 2);
  k.box(head, f.walnut, 0, 1.067, 0, 2.67, 1.85, 0.23, 0.11);
  k.box(head, k.gold, 0, 1.233, 0.09, 2.541, 1.36, 0.115, 0.055);
  k.box(head, f.emerald, 0, 1.234, 0.136, 2.5, 1.315, 0.18, 0.087);
  for (const side of [-1, 1]) {
    k.cyl(head, f.walnut, side * 1.32, 1.023, 0, 0.096, 2.039);
    for (const y of [0.16, 0.45, 1.88, 1.98, 2.05]) k.cyl(head, k.brass, side * 1.32, y, 0, 0.113, 0.047);
    k.ball(head, k.gold, 1.32 * side, 2.165, 0, 0.104, 0.136, 0.104);
  }
  for (let i = -4; i <= 4; i++)
    for (let j = 0; j < 4; j++) {
      if ((i + j) % 2 === 0) k.ball(head, k.brass, i * 0.27, 0.98 + j * 0.242, 0.231, 0.026, 0.026, 0.012);
    }
  k.tube(
    head,
    k.gold,
    [V(-1.33, 1.92, 0.03), V(-0.69, 2.03, 0.03), V(0, 2.132, 0.03), V(0.69, 2.03, 0.03), V(1.33, 1.92, 0.03)],
    0.042,
  );
  k.ball(head, k.gold, 0, 2.13, 0.04, 0.115);
  plumage(k, g, f);
  const r = rng(63);
  for (const side of [-1, 1]) {
    pillow(
      k,
      g,
      f.linen,
      k.bone,
      3.83,
      1.122,
      side * 0.622,
      1.236,
      0.94,
      0.38,
      -0.377,
      -PI / 2,
      side * 0.043,
    );
    pillow(
      k,
      g,
      f.knit,
      f.linen,
      3.49,
      1.074,
      side * 0.549,
      1.08,
      0.79,
      0.33,
      -0.47,
      -PI / 2 + (r() - 0.5) * 0.16,
      side * 0.07,
    );
    pillow(
      k,
      g,
      f.emerald,
      k.gold,
      3.2,
      0.992,
      side * 0.824,
      0.656,
      0.614,
      0.292,
      -0.48,
      -PI / 2 + side * 0.26,
      -side * 0.12,
    );
  }
  pillow(k, g, embroidery(), k.bone, 3.085, 1.094, -0.003, 0.697, 0.644, 0.264, -0.41, -PI / 2 + 0.13, 0.086);
  // A gilded clock above the headboard, set to the guest’s local time.
  const clock = group(g, 4.442, 2.904, 0, -PI / 2);
  k.cyl(clock, f.walnut, 0, 0, 0, 0.681, 0.097, 0.681, 64).rotation.x = PI / 2;
  const clockFace = canvas(768, 768, (c) => {
    c.translate(384, 384);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 384);
    g.addColorStop(0, "#30554d");
    g.addColorStop(0.9, "#13312c");
    g.addColorStop(1, "#031515");
    c.fillStyle = g;
    c.fillRect(-384, -384, 768, 768);
    const gold = "#edc27e";
    c.strokeStyle = gold;
    c.fillStyle = "#fff0c6";
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (let j = 0; j < 60; j++) {
      c.rotate(PI / 30);
      stroke(
        c,
        [
          [0, -368],
          [0, j % 5 ? -349 : -334],
        ],
        gold,
        j % 5 ? 3 : 6,
      );
      if (j % 5 === 4) {
        c.font = "57px Georgia";
        c.fillText(
          ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"][Math.floor(j / 5)],
          0,
          -293,
        );
      }
    }
    for (const r of [226, 239, 343]) {
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.stroke();
    }
    for (let j = 0; j < 16; j++) {
      c.rotate(PI / 8);
      stroke(
        c,
        [
          [-24, 0],
          [0, j % 2 ? 183 : 137],
          [24, 0],
        ],
        "#cba46b77",
        1,
        true,
      );
    }
  });
  k.mesh(clock, new T.CircleGeometry(0.59, 72), matte("#ffffff", clockFace), 0, 0, 0.081);
  const pivots = group(scene, 4.323, 2.904, -0.76, -PI / 2);
  const hands = [0.301, 0.43, 0.493].map((len, i) => {
    const hand = group(pivots, 0, 0, i * 0.014);
    k.box(hand, i === 2 ? f.velvet : k.bone, 0, len * 0.4, 0, i === 2 ? 0.007 : 0.019, len * 1.18, 0.009);
    return hand;
  });
  k.ball(pivots, k.gold, 0, 0, 0.044, 0.043);
  k.ring(clock, k.gold, 0, 0, 0.07, 0.616, 0.048, 0, TAU, 64);
  k.ring(clock, k.brass, 0, 0, 0.07, 0.688, 0.017, 0, TAU, 64);
  swag(
    k,
    clock,
    [V(-1.46, 0.82, 0.13), V(-0.8, 0.62, 0.13), V(0, 0.776, 0.13), V(0.8, 0.62, 0.13), V(1.46, 0.82, 0.13)],
    0.096,
  );
  return {
    lamps: lights.map((l) => V(l.g.position.x, 1.4, l.g.position.z - 0.76)),
    update(level: number) {
      const now = new Date();
      const seconds = now.getSeconds() + now.getMilliseconds() / 1000;
      const minutes = now.getMinutes() + seconds / 60;
      hands[0].rotation.z = (-TAU * (now.getHours() + minutes / 60)) / 12;
      hands[1].rotation.z = (-TAU * minutes) / 60;
      hands[2].rotation.z = (-TAU * seconds) / 60;
      shade.emissiveIntensity = level * 1.64;
      for (const { glow } of lights) glow.material.opacity = level * 0.6;
    },
  };
}
