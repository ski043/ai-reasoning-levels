import * as T from "three";
import { Craft, cos, sin, tau, pi, random, painted, surface, type Point, type Surface } from "./craft";
import { gold, honey, red, pine, ivory } from "./carriage";
import type { Fabrics } from "./textiles";

function spruce() {
  const rand = random(476);
  return painted(
    256,
    384,
    (c) => {
      function twig(x: number, y: number, x1: number, y1: number, size: number, tone: number) {
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x1, y1);
        c.lineWidth = 3.4 * size;
        c.strokeStyle = "#394228";
        c.stroke();
        const dx = x1 - x,
          dy = y1 - y,
          angle = Math.atan2(dy, dx);
        for (let i = 0; i < 92 * size; i++) {
          const t = rand(),
            ax = x + t * dx,
            ay = y + t * dy;
          const a = angle + (0.27 + rand() * 0.95) * (i % 2 ? 1 : -1);
          const d = size * (0.34 + 0.82 * rand()) * 57 * (1.08 - 0.66 * t);
          const m = (0.36 + rand() * 0.65) * (0.58 + t * 0.42) * tone;
          c.fillStyle = "rgb(" + 62 * m + "," + 125 * m + "," + 83 * m + ")";
          c.beginPath();
          c.moveTo(ax - 2.35 * size, ay);
          c.lineTo(ax + 2.35 * size, ay + 3);
          c.lineTo(ax + cos(a) * d, ay + sin(a) * d);
          c.closePath();
          c.fill();
        }
      }
      for (let i = 0; i < 10; i++) {
        const side = i % 2 ? 1 : -1,
          k = Math.floor(i / 2);
        twig(128, 355 - k * 57, 128 + side * (85 - k * 11), 226 - k * 43, 0.97 - k * 0.05, 1.02);
      }
      twig(128, 377, 128, 22, 1.27, 1.25);
      twig(132, 319, 131, 53, 0.82, 1.35);
    },
    "leaf",
  );
}

function starTop(b: Craft, at: Point, rad: number) {
  b.group(...at, -0.318, () => {
    const outer: Point[] = [];
    for (let i = 0; i < 10; i++) {
      const t = (tau * i) / 10,
        r = i % 2 ? rad * 0.427 : rad;
      outer.push([sin(t) * r, cos(t) * r, 0]);
    }
    for (let i = 0; i < 10; i++)
      for (const s of [-1, 1]) {
        const g = new T.BufferGeometry();
        g.setAttribute(
          "position",
          new T.Float32BufferAttribute([0, 0, rad * 0.33 * s, ...outer[i], ...outer[(i + 1) % 10]], 3),
        );
        g.computeVertexNormals();
        b.put(g, i % 2 === 0 ? 0xffe094 : 0xffb136, i % 2 === 0 ? "light" : "gold");
        if (s > 0) b.rail(outer[i], outer[(i + 1) % 10], 0.009, 0xffed9a, "light");
      }
    b.glow(0, 0.006, 0.108, 1.22, 0xff921d);
    b.glow(0, 0, 0.126, 0.43, 0xffdb69);
  });
}
function bulb(b: Craft, x: number, y: number, z: number, rad: number, c: number) {
  b.ball(x, y, z, rad, 1.33 * rad, rad, 0xffefab, "light");
  b.glow(x, y, z, rad * 14, c);
  b.glow(x, y, z, rad * 5, 0xffdb6b);
}
function bow(b: Craft, x: number, y: number, z: number, scale: number, c: number, m: Surface) {
  b.group(x, y, z, 0, () => {
    for (const s of [-1, 1]) {
      b.put(
        surface(24, 5, (u, v) => {
          const a = u * tau;
          return [
            s * (1 - cos(a)) * 0.314 * scale,
            (sin(a) * 0.187 + 0.062 * (1 - cos(a))) * scale,
            ((v - 0.5) * 0.26 + sin(a) * 0.072) * scale,
          ];
        }),
        c,
        m,
      );
    }
    b.ball(0, 0.051 * scale, 0, 0.127 * scale, 0.11 * scale, 0.151 * scale, c, m);
  });
}
export function gift(
  b: Craft,
  x: number,
  z: number,
  w: number,
  h: number,
  d: number,
  yaw: number,
  c: number,
  ribbon: number,
  wrap: Surface,
  base = 0.023,
) {
  b.group(x, base, z, yaw, () => {
    b.shadow(0, 0.001, 0, w * 1.94, d * 1.9);
    b.box(0, h * 0.48, 0, w, h * 0.96, d, c, wrap, 0.009);
    b.box(0, h * 0.912, 0, w + 0.018, h * 0.187, d + 0.018, c, wrap, 0.009);
    const m = ribbon === red ? "polish" : "gold";
    b.box(0, h * 0.502, 0, w * 0.153, h + 0.016, d + 0.024, ribbon, m, 0.006);
    b.box(0, h * 0.502, 0, w + 0.026, h + 0.018, d * 0.161, ribbon, m, 0.006);
    bow(b, 0, h + 0.024, 0, w * 0.586, ribbon, m);
  });
}

export function christmas(b: Craft, f: Fabrics) {
  const rand = random(38294);
  const green = [0xccebb8, 0x94b793, 0xc4dbaa, 0x96bcb7, 0xe1f9de];
  const leaf = spruce();
  const branch = new T.PlaneGeometry();
  function spray(at: Point, yaw: number, tilt: number, roll: number, w: number, h: number, tint = 0xffffff) {
    const mat = new T.Matrix4().makeRotationFromEuler(new T.Euler(tilt, yaw, 0, "YXZ"));
    mat.multiply(new T.Matrix4().makeRotationY(roll));
    mat.setPosition(...at);
    b.add(branch, tint, leaf, mat.scale(new T.Vector3(w, h, 1)));
  }

  b.group(1.903, 0, -1.391, 0, () => {
    b.shadow(0, 0.021, 0, 3.69, 3.74, 0.98);
    b.shadow(0, 0.022, 0, 2.46, 2.76);
    b.cyl(0, 0.412, 0, 0.165, 0.182, 0.823, 0x49241a);
    const rad = (y: number) => 0.065 + (2.956 - y) * 0.369;
    // Individual sprays are placed in staggered whorls with upturned tips.
    for (let j = 0; j < 20; j++) {
      const h = 0.454 + j * 0.123,
        w = rad(h);
      const count = Math.ceil(10 + w * 21);
      b.cyl(0, h + 0.093, 0, 0.28 * w, 0.83 * w, 0.423, 0x0c3228, "leaf", 18);
      for (let i = 0; i < count; i++) {
        const a = ((i + rand() * 0.48) * tau) / count + j * 0.7;
        const length = 0.18 + w * (0.24 + rand() * 0.173);
        const r = w - length * 0.212 + 0.078 * (rand() - 0.52);
        const y = h + rand() * 0.155;
        const tilt = 1.9 - (0.63 * j) / 21 + rand() * 0.27;
        const x = sin(a) * r,
          z = cos(a) * r;
        spray([x, y, z], a, tilt, rand() - 0.5, length * 0.855, length * 1.17, green[(i + j) % 5]);
        for (const side of [-1, 1]) {
          spray(
            [x + cos(a) * side * 0.077, y + 0.06, z - sin(a) * side * 0.077],
            a + 0.54 * side,
            tilt - rand() * 0.6,
            side * (0.51 + rand() * 0.82),
            length * 0.611,
            length * 0.86,
            green[Math.floor(rand() * 5)],
          );
        }
      }
    }
    starTop(b, [0, 3.19, 0], 0.225);
    const bead = (v: number): Point => {
      const y = 0.548 + v * 2.207,
        a = tau * 6.66 * v + 0.61;
      const r = rad(y) + 0.117 + 0.026 * cos(a * 8);
      return [r * sin(a), y + sin(a * 5) * 0.038, r * cos(a)];
    };
    b.pipe(
      Array.from({ length: 411 }, (_, i) => bead(i / 410)),
      0.008,
      0x6f5831,
      "gold",
      false,
      610,
    );
    for (let i = 0; i < 182; i++) {
      const t = 1 - Math.pow(1 - i / 182, 1.34);
      bulb(b, ...bead(t), 0.018 + rand() * 0.01, i % 4 ? 0xff922a : 0xffb840);
    }
    const ornaments = [0xbf0715, 0xffbd5b, 0xcf081a, 0xffd889, 0xf5ead8, 0xe39735, 0x971226];
    for (let layer = 0; layer < 8; layer++) {
      const number = 16 - layer * 1.46;
      for (let i = 0; i < number; i++) {
        const a = ((i + 0.47 * rand()) * tau) / number + layer * 0.61;
        const y = 0.567 + layer * 0.292 + rand() * 0.138;
        const r = rad(y) + 0.122;
        const x = r * sin(a),
          z = r * cos(a);
        const size = (0.061 + rand() * 0.052) * (1 - layer * 0.047);
        if (y < 1.01 && z > 0.53 && x > -0.26) continue;
        const color = ornaments[Math.floor(rand() * ornaments.length)];
        const mat = color === 0xffbd5b || color === 0xe39735 ? "gold" : "glass";
        b.rail([x, y + size, z], [x * 0.843, y + size + 0.08, z * 0.843], 0.004, gold, "gold");
        b.cyl(x, y + size, z, size * 0.25, size * 0.32, size * 0.279, gold, "gold", 9);
        b.ball(x, y, z, size, size * 1.06, size, color, mat);
        if (i % 4 === 1)
          for (const yy of [-0.15, 0, 0.15])
            b.ring(x, y + size * yy, z, size * (1 - yy * yy * 0.45), size * 0.041, honey);
        b.ball(
          x - size * 0.4,
          y + size * 0.55,
          z + size * 0.731,
          size * 0.118,
          size * 0.114,
          size * 0.088,
          0xfff9d1,
          "light",
        );
      }
    }
    for (let i = 0; i < 11; i++) {
      const a = i * 2.31,
        y = 1.082 + i * 0.141,
        r = rad(y) + 0.166;
      b.group(
        sin(a) * r,
        y,
        cos(a) * r,
        a - 0.27,
        () => {
          const pt = (t: number): Point =>
            t < 1 ? [0, t * 0.21, 0] : [0.044 * (1 - cos((t - 1) * pi)), 0.21 + 0.044 * sin((t - 1) * pi), 0];
          b.pipe(
            Array.from({ length: 31 }, (_, i) => pt(i / 15)),
            0.016,
            0xfff5da,
          );
          for (let j = 0; j < 20; j += 2) b.rail(pt(j * 0.1), pt((j + 1) * 0.1), 0.017, red);
        },
        0,
        -0.34,
      );
    }
  });
  gift(b, 1.134, -0.563, 0.626, 0.558, 0.48, 0.33, 0xa3091d, honey, f.velvet);
  gift(b, 1.683, -0.126, 0.522, 0.356, 0.47, -0.18, 0xffffff, red, f.jacquard);
  gift(b, 2.075, -0.358, 0.68, 0.703, 0.591, -0.15, pine, gold, f.velvet);
  gift(b, 2.085, -0.356, 0.489, 0.241, 0.362, 0.14, red, honey, f.plaid, 0.725);
  gift(b, 0.975, -0.078, 0.358, 0.294, 0.337, 0.12, 0x22625d, honey, f.silk);
  gift(b, 2.444, -0.061, 0.442, 0.265, 0.325, 0.28, 0xcd151b, honey, f.velvet);
  gift(b, 1.145, -0.557, 0.432, 0.176, 0.35, 0.062, ivory, red, f.silk, 0.588);
  // A pair of cedar swags on the rail over the observation window.
  const swag = (v: number): Point => [
    -2.84 + 5.68 * v,
    3.759 - 0.279 * Math.abs(sin(tau * v)),
    -3.075 - 0.108 * Math.abs(sin(tau * v)),
  ];
  b.pipe(
    Array.from({ length: 72 }, (_, i) => swag(i / 71)),
    0.101,
    0x102f22,
  );
  for (let i = 0; i < 292; i++) {
    const t = i / 292,
      [x, y, z] = swag(t);
    const roll = rand() * tau;
    spray(
      [x, y + cos(roll) * 0.091, z + sin(roll) * 0.104],
      ((t % 0.5 > 0.25 ? 1 : -1) * pi) / 2,
      1.41 + rand() * 0.8,
      roll,
      0.211 + rand() * 0.127,
      0.24 + rand() * 0.188,
      green[i % 5],
    );
  }
  for (let i = 0; i <= 40; i++) {
    const [x, y, z] = swag(i / 40);
    if (i > 37) continue;
    bulb(b, x, y + sin(i * 42) * 0.094, z + 0.193, 0.021, 0xff951a);
    if (i % 2)
      b.ball(
        x + 0.047,
        y - 0.117,
        z + 0.141,
        0.059,
        0.062,
        0.059,
        i % 4 === 1 ? 0xbb0610 : honey,
        i % 4 === 1 ? "glass" : "gold",
      );
  }
  for (const t of [0.026, 0.5]) {
    const [x, y, z] = swag(t);
    b.group(
      x,
      y - 0.068,
      z + 0.169,
      0,
      () => {
        for (const s of [-1, 1])
          b.put(
            surface(7, 18, (u, v) => [
              s * (u * 0.126 + v * 0.145 - 0.054),
              -0.36 * v + 0.061 * (u - 0.5) * v,
              0.012 + 0.076 * sin(v * pi),
            ]),
            red,
            f.velvet,
          );
        bow(b, 0, 0, 0, 0.468, 0xc8091b, "polish");
        b.ball(0, 0.01, 0.043, 0.072, 0.065, 0.076, gold, "gold");
      },
      0.746,
    );
  }

  // A lit wreath on the inner face of the cabin door.
  b.group(0, 1.535, 5.384, pi, () => {
    b.ring(0, 0, 0, 0.391, 0.089, pine, "leaf", true);
    const seed = random(571);
    for (let i = 0; i < 137; i++) {
      const a = (tau * i) / 137;
      const r = 0.33 + seed() * 0.134;
      spray(
        [sin(a) * r, cos(a) * r, 0.043 + seed() * 0.062],
        a,
        1.6 + seed(),
        0.53 * seed(),
        0.177,
        0.231,
        green[i % 5],
      );
      if (i % 7 === 3) bulb(b, 0.37 * sin(a), 0.37 * cos(a), 0.171, 0.014, 0xf7a434);
      if (i % 11 === 0)
        b.ball(
          0.421 * sin(a),
          0.421 * cos(a),
          0.138,
          0.049,
          0.05,
          0.049,
          i % 2 ? red : gold,
          i % 2 ? "glass" : "gold",
        );
    }
    b.group(0, -0.35, 0.125, 0, () => bow(b, 0, 0, 0, 0.495, red, "polish"), 0.621);
    for (const s of [-1, 1])
      b.group(
        s * 0.048,
        -0.346,
        0.121,
        0,
        () => {
          b.cyl(0, -0.106, 0, 0.049, 0.092, 0.166, honey, "gold");
          b.ball(0, -0.193, 0, 0.028, 0.037, 0.028, gold, "gold");
        },
        0,
        s * 0.412,
      );
  });
}
