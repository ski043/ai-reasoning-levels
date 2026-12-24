import * as T from "three";
import {
  Studio,
  PI,
  tau,
  brass,
  walnut,
  dark,
  pine,
  red,
  cream,
  wood,
  gold,
  cloth,
  lit,
  lamp,
  fire,
  lacquer,
  ruby,
  type XYZ,
} from "./studio";

const wall = "#165056",
  deep = "#0b333d",
  green = "#195936",
  horizontal: XYZ = [PI / 2, 0, 0];
function star(s: Studio, pos: XYZ, r: number, c: string, mode: number, n = 5) {
  const points: number[] = [];
  for (let j = 0; j < 2 * n; j++) {
    const a = (j * PI) / n,
      b = ((j + 1) * PI) / n;
    const x = j % 2 ? r * 0.44 : r,
      y = j % 2 ? r : r * 0.44;
    points.push(0, 0, r * 0.34, -Math.sin(a) * x, Math.cos(a) * x, 0, -Math.sin(b) * y, Math.cos(b) * y, 0);
    points.push(
      0,
      0,
      -r * 0.34,
      -Math.sin(b) * y,
      Math.cos(b) * y,
      0,
      -Math.sin(a) * x,
      Math.cos(a) * x,
      0,
    );
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array((points.length * 2) / 3), 2));
  geo.computeVertexNormals();
  s.add(geo, pos, c, mode);
}

function shell(s: Studio) {
  const { box, ring, ball, line, glow, cyl } = s;
  const floor = ["#965732", "#86492e", "#88462c", "#aa6641", "#a15b38"];
  for (let i = 0; i < 34; i++) {
    for (let j = 0; j < 5; j++) {
      const x = -5 + j * 2.75 - (i % 3) * 0.89;
      box(
        [x + 1.375, -0.061, -4.85 + i * 0.3],
        [2.742, 0.12, 0.294],
        floor[Math.floor(s.rand() * 5)],
        wood,
      );
    }
  }
  box([0, -0.18, 0], [10, 0.2, 10], dark);
  for (let i = 0; i < 20; i++) {
    box([i * 0.5 - 4.75, 5.13, 0], [0.492, 0.22, 10], i % 2 ? walnut : "#663527", wood);
  }
  for (let j = -4; j <= 4; j += 2) {
    box([0, 4.94, j], [10, 0.27, 0.22], dark, wood);
    box([0, 4.81, j], [10, 0.035, 0.06], brass, gold);
    for (const side of [-1, 1]) {
      box([side * 4.51, 4.47, j], [1.44, 0.23, 0.22], dark, wood, 0, [0, 0, (side * PI) / 4]);
      box([side * 4.44, 4.39, j + 0.114], [1.4, 0.032, 0.028], brass, gold, 0, [0, 0, (side * PI) / 4]);
    }
  }
  const outline = new T.Shape();
  outline.moveTo(-5, 0);
  outline.lineTo(5, 0);
  outline.lineTo(5, 5.2);
  outline.lineTo(-5, 5.2);
  outline.closePath();
  const hole = new T.Path();
  hole.absarc(0, 2.56, 2.04, 0, tau, true);
  outline.holes.push(hole);
  s.add(new T.ShapeGeometry(outline, 96), [0, 0, -5], wall);
  for (let side = 0; side < 4; side++) {
    s.group([0, 0, 0], [0, (side * PI) / 2, 0], () => {
      if (side !== 0) box([0, 2.5, -5.09], [10, 5, 0.18], wall);
      for (let i = 0; i < 10; i++) {
        const x = i - 4.5;
        if (side === 0 && Math.abs(x) < 2.4) continue;
        box([x, 0.68, -4.963], [0.95, 1.34, 0.1], dark, wood);
        box([x, 0.68, -4.9], [0.77, 0.96, 0.04], walnut, wood);
        box([x, 3.04, -4.98], [0.89, 3.12, 0.035], deep);
        box([x, 3.04, -4.955], [0.81, 3.02, 0.03], wall);
        box([x - 0.5, 2.5, -4.92], [0.075, 5, 0.13], walnut, wood);
        box([x - 0.5, 2.8, -4.85], [0.015, 4, 0.016], brass, gold);
        for (const y of [1.35, 1.42]) {
          box([x, y, -4.86], [1, 0.075, 0.18], y > 1.4 ? brass : walnut, y > 1.4 ? gold : wood);
        }
      }
      for (const [y, h, d, c] of [
        [0.14, 0.28, 0.28, dark],
        [0.29, 0.036, 0.29, brass],
        [4.77, 0.2, 0.32, dark],
        [4.66, 0.046, 0.33, brass],
      ] as const)
        box([0, y, -4.91], [10, h, d], c, c === brass ? gold : wood);
    });
  }
  for (const [r, t, z, color, mat] of [
    [2.2, 0.16, -4.99, dark, wood],
    [2.32, 0.038, -4.86, brass, gold],
    [2.18, 0.105, -4.82, walnut, wood],
    [2.07, 0.063, -4.81, brass, gold],
    [2.012, 0.025, -4.86, "#ffd985", lit],
    [2.03, 0.065, -5.01, dark, wood],
  ] as const) {
    ring([0, 2.56, z], r, t, color, mat, [0, 0, 0], 128);
  }
  for (let i = 0; i < 80; i++) {
    const a = (i * tau) / 80;
    ball(
      [2.2 * Math.cos(a), 2.56 + 2.2 * Math.sin(a), -4.709],
      [0.027, 0.027, 0.023],
      brass,
      gold,
      undefined,
      8,
    );
    if (i % 10 === 0) {
      s.group([2.2 * Math.cos(a), 2.56 + 2.2 * Math.sin(a), -4.685], [0, 0, a], () =>
        star(s, [0, 0, 0], 0.126, "#ffce71", gold, 4),
      );
    }
  }
  // Window seat
  box([0, 0.37, -4.44], [3.36, 0.67, 0.98], dark, wood, 0.085);
  box([0, 0.64, -4.42], [3.46, 0.06, 1.02], brass, gold, 0.026);
  box([0, 0.754, -4.42], [3.44, 0.2, 1.03], "#983032", cloth, 0.085);
  for (let i = -2; i <= 2; i++) {
    box([i * 0.633, 0.379, -3.939], [0.579, 0.424, 0.03], walnut, wood, 0.014);
    box([i * 0.633, 0.379, -3.917], [0.512, 0.36, 0.025], dark, wood);
    star(s, [i * 0.633, 0.379, -3.887], 0.083, brass, gold, 4);
  }
  for (const a of [-1, 1]) {
    box([1.32 * a, 1.064, -4.58], [0.59, 0.52, 0.28], cream, cloth, 0.139, [-0.26, 0, 0.15 * a]);
    s.pattern("cushion", () =>
      box([1.04 * a, 1.037, -4.385], [0.55, 0.53, 0.207], "#ffffff", cloth, 0.086, [
        -0.26,
        -a * 0.13,
        a * 0.23,
      ]),
    );
  }
  s.shadow([0, 0.009, -4.02], 4.96, 2.59);
  // Woven round carpet
  cyl([0, 0.012, -0.58], 2.17, 2.175, 0.027, "#5a1820", cloth, undefined, 112);
  s.pattern("rug", () =>
    s.add(new T.CircleGeometry(2.16, 128), [0, 0.027, -0.58], "#ffffff", cloth, [-PI / 2, 0, 0]),
  );
  for (let i = 0; i < 236; i++) {
    const a = (i * tau) / 236;
    line(
      [2.15 * Math.cos(a), 0.02, 2.15 * Math.sin(a) - 0.58],
      [2.23 * Math.cos(a), 0.012, 2.23 * Math.sin(a) - 0.58],
      0.013,
      "#cc975a",
      cloth,
      0.009,
    );
  }
  // Garland along the rafters
  for (let j = -2; j < 2; j++) {
    const pts: XYZ[] = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32,
        x = (j + t) * 2.5,
        y = 4.76 - 0.51 * Math.sin(t * PI),
        z = -3.99;
      pts.push([x, y, z]);
      for (let k = 0; k < 3; k++) {
        const dy = s.rand() - 0.59;
        line(
          [x, y, z],
          [x + 0.18, y + dy * 0.37, z + 0.12 * s.rand()],
          0.075,
          k % 2 ? pine : green,
          0,
          0.004,
          6,
        );
      }
      if (i % 3 === 1) {
        ball([x, y - 0.075, z + 0.138], [0.037, 0.039, 0.037], "#ffe195", lit, undefined, 8);
        glow([x, y - 0.07, z + 0.15], 0.46, "#ff9b2c", 0.67);
      }
      if (i % 8 === 4) {
        ball(
          [x, y - 0.143, z + 0.081],
          [0.078, 0.088, 0.078],
          i === 12 ? brass : red,
          i === 12 ? gold : lacquer,
        );
      }
    }
    s.path(pts, 0.036, pine);
  }
}

function tree(s: Studio) {
  const { ball, cyl, glow, box, line } = s;
  s.group([-3.02, 0, -2.59], [0, 0, 0], () => {
    s.parent.scale(new T.Vector3(1, 0.9, 1));
    s.shadow([0, 0.009, 0], 3.71, 3.67, 0.95);
    cyl([0, 0.31, 0], 0.46, 0.35, 0.61, walnut, wood);
    cyl([0, 0.55, 0], 0.477, 0.47, 0.07, brass, gold);
    const shades = ["#09503e", "#146044", "#167055", "#08503e", "#175840"];
    const radius = (y: number) => 1.33 - 0.34 * y;
    for (let k = 0; k < 9; k++) {
      const y = 0.53 + k * 0.31,
        r = radius(y);
      cyl([0, y + 0.32, 0], Math.max(0, r - 0.5), r * 0.89, 0.85, shades[k % 5], 0, undefined, 24);
      const num = Math.floor(r * 23 + 6);
      for (let j = 0; j < num; j++) {
        const a = (j / num + k * 0.017) * tau;
        const len = r * (0.91 + s.rand() * 0.12);
        const p: XYZ = [len * Math.sin(a), y + s.rand() * 0.147, len * Math.cos(a)];
        const origin: XYZ = [len * 0.43 * Math.sin(a), y + 0.515, len * 0.43 * Math.cos(a)];
        line(origin, p, 0.21 * r + 0.042, shades[Math.floor(s.rand() * 5)], 0, 0.005, 7);
        for (let h = 0; h < 4; h++) {
          const offset = (h - 1.5) * 0.089;
          line(
            [
              origin[0] * 0.58 + p[0] * 0.42,
              origin[1] * 0.58 + p[1] * 0.42,
              origin[2] * 0.58 + p[2] * 0.42,
            ],
            [
              len * 0.973 * Math.sin(a + offset),
              p[1] - 0.06 + s.rand() * 0.16,
              len * 0.973 * Math.cos(a + offset),
            ],
            0.086 * r + 0.032,
            shades[Math.floor(s.rand() * 5)],
            0,
            0.004,
            5,
          );
        }
      }
    }
    const string: XYZ[] = [];
    for (let i = 0; i <= 440; i++) {
      const t = i / 440,
        a = t * tau * 7.25,
        y = 0.58 + 2.76 * t + 0.066 * Math.sin(a * 3),
        r = radius(y) + 0.054;
      const x = r * Math.sin(a),
        z = r * Math.cos(a);
      string.push([x, y, z]);
      if (i % 2 === 0) {
        ball([x, y, z], [0.027, 0.032, 0.027], i % 8 ? "#ffdb73" : "#fff8bc", lit, undefined, 8);
        glow([x, y, z], 0.28 + s.rand() * 0.21, "#ff9922", 0.65);
      }
    }
    s.path(string, 0.009, brass, gold);
    for (let i = 0; i < 105; i++) {
      const y = 0.59 + (i / 105) * 2.78,
        a = i * 2.3999,
        r = radius(y) + 0.035;
      const x = Math.sin(a) * r,
        z = Math.cos(a) * r,
        b = 0.054 + s.rand() * 0.052;
      cyl([x, y + b, z], 0.026, 0.02, 0.042, brass, gold, undefined, 8);
      ball(
        [x, y, z],
        [b, b, b],
        i % 4 === 0 ? "#ffcf65" : i % 4 === 1 ? "#dc1626" : i % 4 === 2 ? "#ffebbe" : "#b31020",
        i % 4 === 0 ? gold : lacquer,
      );
      if (i % 8 === 0) s.ring([x, y, z], b, 0.007, brass, gold, horizontal, 16);
    }
    s.group([0.087, 3.726, 0.201], [0, 0.43, 0], () => {
      star(s, [0, 0, 0], 0.354, "#ffc555", gold);
      star(s, [0, 0, 0.059], 0.252, "#ffe38c", lit);
      glow([0, 0, 0.15], 1.34, "#ffc457", 0.71);
    });
    const gifts: [number, number, number, number, string, string][] = [
      [-0.8, 0.58, 0.57, 0.54, cream, red],
      [-0.35, 1.04, 0.6, 0.42, red, brass],
      [0.27, 1.07, 0.47, 0.57, pine, brass],
      [0.84, 0.54, 0.53, 0.38, "#e4a456", red],
      [1.01, 0.1, 0.43, 0.54, red, cream],
      [0.64, 1.24, 0.35, 0.26, red, cream],
      [-0.81, 1.27, 0.32, 0.24, pine, cream],
    ];
    for (const [x, z, w, h, color, ribbon] of gifts) {
      s.group([x, 0, z], [0, s.rand() - 0.5, 0], () => {
        s.shadow([0, 0.012, 0], w * 1.92, w * 1.83);
        box([0, h / 2, 0], [w, h, w], color, cloth, 0.018);
        box([0, h - 0.047, 0], [w + 0.026, 0.09, w + 0.026], color, cloth, 0.012);
        for (let i = 0; i < 2; i++) {
          box(
            [0, h / 2, 0],
            i ? [w + 0.031, h + 0.015, w * 0.166] : [w * 0.166, h + 0.016, w + 0.031],
            ribbon,
            gold,
          );
          const v = i ? 1 : -1;
          s.path(
            [
              [0, h, 0],
              [w * 0.21 * v, h + 0.138, 0],
              [w * 0.29 * v, h + 0.062, 0.021],
              [0, h, 0.016],
            ],
            0.019,
            ribbon,
            gold,
          );
        }
      });
    }
  });
}

export const switchAt: XYZ = [2.13, 1.82, -3.22];
export const buttonAt: XYZ = [-1.25, 0.926, -0.24];

function shade(s: Studio, x: number, y: number, z: number, r: number) {
  const { ball, cyl, line, ring, glow } = s;
  cyl([x, y, z], r * 0.56, r, r * 1.29, "#ffce7c", lamp, undefined, 48);
  for (const k of [-1, 1]) {
    const a = k === 1 ? r * 0.56 : r;
    ring([x, y + k * r * 0.645, z], a, 0.025, brass, gold, horizontal);
    ring([x, y + k * r * 0.536, z], a - 0.036 * k, 0.011, "#a65621", gold, horizontal);
  }
  for (let i = 0; i < 32; i++) {
    const a = (i * tau) / 32;
    line(
      [x + r * Math.sin(a), y - r * 0.645, z + r * Math.cos(a)],
      [x + r * 0.56 * Math.sin(a), y + r * 0.645, z + r * 0.56 * Math.cos(a)],
      0.0065,
      "#da883c",
      lamp,
    );
  }
  ball([x, y - r * 0.53, z], [0.12, 0.15, 0.12], "#fff0b5", lamp);
  glow([x, y, z], r * 6.2, "#ff9424", 0.53, 1);
}
function bed(s: Studio) {
  const { ball, cyl, box, line, ring, glow } = s;
  s.group([3.11, 0, -1.49], [0, 0, 0], () => {
    s.shadow([0, 0.031, 0], 5.67, 4.05, 0.94);
    box([0.02, 0.32, 0], [3.38, 0.52, 2.58], dark, wood, 0.09);
    box([0.02, 0.53, 0], [3.46, 0.068, 2.643], brass, gold, 0.024);
    box([0.02, 0.722, 0], [3.32, 0.38, 2.56], cream, cloth, 0.15);
    // Carved end posts and upholstered headboard
    box([1.555, 1.34, 0], [0.2, 1.88, 2.67], walnut, wood, 0.075);
    box([1.43, 1.49, 0], [0.1, 1.435, 2.6], brass, gold, 0.045);
    for (let k = -4; k <= 4; k++) box([1.362, 1.469, k * 0.268], [0.19, 1.39, 0.291], pine, cloth, 0.092);
    for (const a of [-1, 1]) {
      for (const end of [-1, 1]) {
        const x = end * 1.637,
          h = end === 1 ? 2.42 : 0.94,
          z = a * 1.28;
        cyl([x, h / 2, z], 0.078, 0.09, h, walnut, wood);
        for (const y of [0.16, 0.47, h - 0.088, h]) cyl([x, y, z], 0.104, 0.103, 0.063, brass, gold);
        ball([x, h + 0.094, z], [0.11, 0.136, 0.11], brass, gold);
      }
      box([0.988, 1.169, a * 0.594], [0.392, 0.775, 1.187], cream, cloth, 0.184, [a * 0.036, 0, -0.34]);
      box([0.685, 1.12, a * 0.596], [0.346, 0.538, 1.066], "#f2d8a4", cloth, 0.157, [a * 0.074, 0, -0.18]);
      s.pattern("cushion", () =>
        box([0.44, 1.159, a * 0.514], [0.21, 0.59, 0.583], "#ffffff", cloth, 0.096, [
          a * 0.16,
          -a * 0.15,
          -0.16,
        ]),
      );
    }
    box([-0.22, 1.002, 0], [2.91, 0.322, 2.66], "#98202b", cloth, 0.142);
    for (let i = -5; i <= 5; i++) {
      box([-0.226, 1.079, i * 0.238], [2.82, 0.198, 0.275], i % 2 ? "#b52332" : "#ab1d2a", cloth, 0.099);
    }
    box([0.219, 1.177, 0], [0.38, 0.172, 2.65], cream, cloth, 0.083, [0, 0, -0.056]);
    for (const a of [-1, 1]) {
      box([-0.3, 0.85, a * 1.295], [2.602, 0.477, 0.12], "#aa212c", cloth, 0.059);
      box([-0.3, 0.681, a * 1.36], [2.59, 0.03, 0.009], "#edb65c", gold);
    }
    // Knit runner, with a curved drape over the foot
    const blanket = new T.PlaneGeometry(1, 1, 50, 60);
    const attr = blanket.attributes.position;
    for (let i = 0; i < attr.count; i++) {
      const u = attr.getX(i) + 0.5,
        v = attr.getY(i) * 3.76;
      const a = Math.max(0, Math.abs(v) - 1.213);
      attr.setXYZ(
        i,
        -1.61 + u * 1.08 + 0.027 * Math.cos(v * 5),
        1.226 + 0.02 * Math.sin(27 * u + v * 2) + 0.008 * Math.cos(v * 11) - a * 0.95,
        -Math.sign(v) * (Math.min(Math.abs(v), 1.213) + 0.19 * (1 - Math.exp(-a * 8))),
      );
    }
    blanket.computeVertexNormals();
    s.pattern("throw", () => s.add(blanket, [0, 0, 0], "#ffffff", cloth));
    for (let k = 0; k < 29; k++)
      line(
        [-1.609 + k * 0.038, 0.619, 1.401],
        [-1.617 + k * 0.038, 0.529 - s.rand() * 0.061, 1.398],
        0.012,
        cream,
        cloth,
      );
  });
  box([4.182, 0.48, 0.523], [1, 0.93, 0.903], walnut, wood, 0.045);
  box([4.182, 0.963, 0.523], [1.07, 0.091, 0.975], dark, wood, 0.045);
  for (let k = 0; k < 2; k++) {
    box([3.669, 0.287 + k * 0.41, 0.523], [0.057, 0.33, 0.796], dark, wood, 0.025);
    ball([3.61, 0.287 + k * 0.41, 0.523], [0.065, 0.047, 0.047], brass, gold);
  }
  cyl([4.1, 1.066, 0.48], 0.125, 0.24, 0.104, brass, gold);
  cyl([4.1, 1.336, 0.48], 0.036, 0.057, 0.52, brass, gold);
  shade(s, 4.1, 1.759, 0.48, 0.38);
  cyl([2.72, 4, -3.44], 0.024, 0.024, 2.02, brass, gold);
  cyl([2.72, 3.156, -3.44], 0.111, 0.218, 0.169, brass, gold);
  shade(s, 2.72, 2.76, -3.44, 0.514);
  // Pull chain
  line([2.72, 2.56, -3.44], [2.13, 2.397, -3.22], 0.019, brass, gold);
  for (let i = 0; i < 19; i++)
    ball([2.13, 2.397 - i * 0.03, -3.22], [0.016, 0.016, 0.016], brass, gold, undefined, 8);
  ring(switchAt, 0.083, 0.019, "#ffce61", gold);
  ball([2.13, 1.913, -3.22], [0.051, 0.051, 0.051], brass, gold);
  glow(switchAt, 0.42, "#ffb43e", 0.28, 1);
  for (const x of [2.68, 3.56, 4.363]) {
    const l = (x - 2.62) * 0.77;
    line([x, 4.7, -4.584], [x, 3.78 - l, -4.584], 0.009, brass, gold);
    star(s, [x, 3.78 - l, -4.584], 0.194, "#ffd77a", gold);
    glow([x, 3.78 - l, -4.5], 0.798, "#ffa737", 0.42, 1);
  }
}

function table(s: Studio) {
  const { cyl, box, ring, ball, glow } = s;
  s.group([-1.25, 0, -0.24], [0, 0, 0], () => {
    s.shadow([0, 0.034, 0], 1.95, 1.715);
    cyl([0, 0.081, 0], 0.322, 0.399, 0.103, dark, wood);
    cyl([0, 0.14, 0], 0.299, 0.341, 0.05, brass, gold);
    cyl([0, 0.384, 0], 0.076, 0.147, 0.481, walnut, wood);
    ball([0, 0.372, 0], [0.151, 0.166, 0.151], brass, gold);
    cyl([0, 0.644, 0], 0.502, 0.124, 0.143, walnut, wood);
    cyl([0, 0.71, 0], 0.569, 0.563, 0.09, dark, wood, undefined, 64);
    cyl([0, 0.764, 0], 0.558, 0.567, 0.033, walnut, wood, undefined, 64);
    ring([0, 0.748, 0], 0.566, 0.012, brass, gold, horizontal);
    ring([0, 0.782, 0], 0.523, 0.006, brass, gold, horizontal);
    cyl([0, 0.815, 0], 0.207, 0.223, 0.063, brass, gold);
    cyl([0, 0.862, 0], 0.161, 0.18, 0.046, dark, wood);
    cyl([0, 0.91, 0], 0.146, 0.146, 0.086, "#ff1020", ruby);
    ball([0, 0.951, 0], [0.145, 0.039, 0.145], "#ff1421", ruby);
    glow([0, 0.974, 0], 0.74, "#ff1911", 0.48);
    for (let i = 0; i < 2; i++) {
      s.group([-0.284, 0.84 + i * 0.1, -0.127], [0, 0.24 + i * 0.21, 0], () => {
        box([0, 0, 0], [0.227, 0.074, 0.334], cream, cloth, 0.012);
        for (const j of [-1, 1]) box([0, 0.04 * j, 0], [0.241, 0.016, 0.351], i ? pine : red, cloth, 0.007);
        box([-0.116, 0, 0], [0.024, 0.084, 0.351], i ? pine : red, cloth, 0.01);
        star(s, [0, 0.052, 0.17], 0.041, brass, gold, 4);
      });
    }
    cyl([0.24, 0.81, -0.238], 0.146, 0.111, 0.038, cream);
    cyl([0.24, 0.936, -0.238], 0.076, 0.097, 0.244, "#f5cf87", lamp);
    ball([0.24, 1.109, -0.238], [0.024, 0.063, 0.023], "#ffe080", fire);
    glow([0.24, 1.11, -0.238], 0.831, "#ff9832", 0.75);
  });
}

function library(s: Studio) {
  const { box, line, ball, cyl, glow } = s;
  s.group([0, 0, 2], [0, PI / 2, 0], () => {
    box([1, 1.02, -4.66], [2.73, 2.04, 0.486], dark, wood);
    box([1, 0.827, -4.331], [1.984, 1.34, 0.24], "#180f18");
    for (let i = 0; i < 2; i++) {
      box([1, 0.147 + i * 1.74, -4.411], [2.966, 0.182, 0.961], walnut, wood, 0.056);
      box([1, 0.236 + i * 1.74, -4.413], [2.97, 0.033, 0.95], brass, gold, 0.014);
      box([-0.166 + i * 2.332, 0.99, -4.32], [0.374, 1.451, 0.461], walnut, wood, 0.048);
      for (let k = 0; k < 3; k++)
        line(
          [-0.26 + i * 2.332 + k * 0.097, 0.327, -4.078],
          [-0.26 + i * 2.332 + k * 0.097, 1.685, -4.078],
          0.013,
          brass,
          gold,
        );
    }
    box([1, 1.617, -4.22], [2.03, 0.323, 0.26], walnut, wood, 0.037);
    for (let i = 0; i < 7; i++) star(s, [0.168 + i * 0.28, 1.617, -4.075], 0.093, brass, gold, 4);
    for (let i = 0; i < 38; i++) {
      const x = 0.26 + s.rand() * 1.48,
        z = -4.16 + s.rand() * 0.178,
        h = 0.066 + s.rand() * 0.38;
      ball(
        [x, 0.46 + h * 0.43, z],
        [0.083, h, 0.066],
        i % 2 ? "#ff6713" : "#ffb01c",
        fire,
        [0, 0, s.rand() - 0.5],
        8,
      );
    }
    for (let i = 0; i < 4; i++) {
      line([0.24, 0.329, -3.992 - i * 0.051], [1.642, 0.331 + i * 0.07, -4.16], 0.081, walnut, wood);
      glow([0.54 + i * 0.343, 0.585, -3.941], 2, "#ff6418", 0.71);
    }
    for (let i = 0; i < 3; i++) {
      cyl(
        [0.018 + i * 0.146, 2.131 + (i % 2) * 0.086, -4.24],
        0.063,
        0.063,
        0.283 + (i % 2) * 0.172,
        cream,
        cloth,
      );
      ball([0.018 + i * 0.146, 2.322 + (i % 2) * 0.172, -4.24], [0.021, 0.053, 0.021], "#fff773", fire);
      glow([0.018 + i * 0.146, 2.322 + (i % 2) * 0.172, -4.24], 0.675, "#ff9225", 0.63);
    }
    for (const x of [-1.29, 3.437]) {
      box([x, 1.94, -4.67], [1.75, 3.86, 0.46], dark, wood);
      for (let i = 0; i < 6; i++) {
        const y = 0.297 + i * 0.65;
        box([x, y, -4.472], [1.812, 0.077, 0.653], walnut, wood);
        for (let k = 0; k < 13; k++) {
          const h = 0.25 + s.rand() * 0.301,
            c = [red, pine, walnut, "#1c364d", "#aa6636"][Math.floor(s.rand() * 5)];
          box([x - 0.726 + k * 0.122, y + 0.037 + h * 0.5, -4.296], [0.115, h, 0.276], c, cloth, 0.009);
          box([x - 0.726 + k * 0.122, y + 0.098, -4.152], [0.106, 0.012, 0.012], brass, gold);
        }
      }
    }
    shade(s, -1.54, 2.95, -3.92, 0.35);
    cyl([-1.54, 4, -3.92], 0.021, 0.021, 1.92, brass, gold);
    box([1, 3.141, -4.715], [1.92, 1.92, 0.134], brass, gold);
    box([1, 3.141, -4.633], [1.84, 1.84, 0.034], dark, wood);
    s.pattern("print", () => s.add(new T.PlaneGeometry(1.719, 1.719), [1, 3.141, -4.599], "#ffffff"));
  });
  // Entrance and coat rail
  s.group([0, 0, 0], [0, PI, 0], () => {
    box([0, 1.719, -4.771], [2.073, 3.465, 0.216], dark, wood, 0.042);
    box([0, 1.68, -4.628], [1.838, 3.322, 0.131], walnut, wood);
    for (let i = 0; i < 2; i++) {
      box([0, 0.882 + 1.553 * i, -4.549], [1.59, 1.41, 0.05], brass, gold);
      box([0, 0.882 + 1.553 * i, -4.509], [1.513, 1.328, 0.042], dark, wood);
    }
    ball([0.735, 1.375, -4.388], [0.085, 0.085, 0.105], brass, gold);
    s.ring([0, 2.411, -4.351], 0.431, 0.137, pine, cloth);
    for (let i = 0; i < 58; i++) {
      const a = (i * tau) / 58;
      ball(
        [0.442 * Math.cos(a), 2.411 + 0.442 * Math.sin(a), -4.28],
        [0.113, 0.101, 0.116],
        i % 3 ? green : pine,
        0,
        undefined,
        8,
      );
      if (i % 2)
        ball(
          [0.442 * Math.cos(a), 2.411 + 0.442 * Math.sin(a), -4.158],
          [0.043, 0.043, 0.043],
          i % 3 ? red : brass,
          i % 3 ? lacquer : gold,
        );
    }
    for (const x of [-2.868, 2.868]) {
      box([x, 0.339, -4.184], [1.836, 0.478, 1.276], walnut, wood, 0.158);
      box([x, 0.611, -4.169], [1.886, 0.37, 1.353], pine, cloth, 0.175);
      box([x, 1.097, -4.591], [1.875, 1.265, 0.443], pine, cloth, 0.203, [-0.12, 0, 0]);
      for (const a of [-1, 1])
        box([x + a * 0.835, 0.845, -4.129], [0.297, 0.501, 1.245], pine, cloth, 0.145);
      s.pattern("cushion", () =>
        box([x + 0.193, 1.106, -4.157], [0.69, 0.671, 0.242], "#ffffff", cloth, 0.12, [-0.261, 0, 0.219]),
      );
      s.shadow([x, 0.018, -4.24], 3.18, 2.46);
      for (let i = -1; i <= 1; i++) {
        line(
          [x + i * 0.399, 4.65, -4.413],
          [x + i * 0.399, 2.87 + Math.abs(i) * 0.45, -4.413],
          0.01,
          brass,
          gold,
        );
        star(s, [x + i * 0.399, 2.87 + Math.abs(i) * 0.45, -4.413], 0.232, brass, gold);
      }
    }
  });
}
export function cabin(s: Studio) {
  shell(s);
  tree(s);
  bed(s);
  table(s);
  library(s);
  s.finish();
}
