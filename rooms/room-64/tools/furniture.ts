import {
  PI,
  tau,
  at,
  group,
  grid,
  cedar,
  box,
  brass,
  walnut,
  bronze,
  porcelain,
  ink,
  silk,
  wave,
  paper,
  charcoal,
  ebony,
  ball,
  dim,
  plum,
  hemp,
  ring,
  gold,
  panel,
  lathe,
  cylinder,
  light,
  shine,
  rod,
  tube,
  sin,
  cos,
  ease,
  max,
  abs,
  pow,
  range,
  cloth,
  type V,
  type V2,
  type Surface,
} from "./forge";
const { exp, sqrt } = Math;
const accent: Surface = { ...silk, tint: "#b72c22" };
const satin: Surface = { ...silk, tint: "#edbc65", gloss: 0.32, metal: 0.28 };
const redwood: Surface = { ...walnut, tint: "#9d6648", gloss: 0.62 };
const charcoalSilk: Surface = { ...silk, tint: "#183446" };
const softWhite = { ...silk, tint: "#fff7e7" };
const blackVase: Surface = { ...porcelain, tint: "#192831", gloss: 0.79, metal: 0.25 };
const zag = (v: number) => exp(-v * v);

export function pendant(x: number, y: number, z: number, r: number, h: number, ruby = false) {
  // A fluted washi shade, lacquer collars, brass caps and a silk tassel
  const shade: Surface = {
    map: "lantern",
    tint: ruby ? "#ff6336" : "#fff4d1",
    glow: ruby ? -2.8 : 2.05,
    shadow: false,
    density: 0.3,
  };
  at([x, y, z], 0, () => {
    const top = h * 0.5;
    cylinder([0, 3.944 - y, 0], r * 0.29, 0.069, ebony);
    rod([0, top, 0], [0, 3.91 - y, 0], 0.012, dim(ebony));
    for (const [dy, rr] of [
      [0, 0.1],
      [0.04, 0.086],
      [0.067, 0.058],
      [0.084, 0.038],
    ])
      cylinder([0, top + dy, 0], rr, 0.029, brass, 16);
    const points: V2[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      points.push([r * (0.462 + 0.538 * pow(max(0, sin(t * PI)), 0.55)), (t - 0.5) * h]);
    }
    lathe([0, 0, 0], points, shade, 44);
    for (const s of [-1, 1]) {
      cylinder([0, s * (top - 0.006), 0], r * 0.53, 0.048, ebony, 32, 0.007);
      cylinder([0, s * (top + 0.021), 0], r * 0.48, 0.009, brass, 32);
      ring([0, s * (top - 0.034), 0], r * 0.65, 0.006, dim(bronze));
    }
    // Outer ribs bending around the shade
    for (let i = 0; i < 8; i++) {
      const a = (tau * i) / 8;
      const pts = points.map(([radius, y]) => [radius * sin(a), y, radius * cos(a)] as V);
      tube(pts, 0.003, dim(ebony), 18, 4);
    }
    rod([0, -top, 0], [0, -top - 0.143, 0], 0.005, gold);
    ball([0, -top - 0.069, 0], 0.028, brass);
    ball([0, -top - 0.131, 0], [0.028, 0.041, 0.028], accent);
    cylinder([0, -top - 0.153, 0], 0.027, 0.013, gold, 16);
    for (let i = 0; i < 12; i++) {
      const a = (tau * i) / 12;
      rod(
        [0.014 * sin(a), -top - 0.16, 0.014 * cos(a)],
        [0.03 * sin(a), -top - range(0.345, 0.365), 0.03 * cos(a)],
        0.005,
        dim(accent),
        5,
        0.008
      );
    }
    light([0, 0, 0], ruby ? 0.86 : 1.52, [r * 0.63, h * 0.31, r * 0.63]);
  });
}

export function floorLamp(p: V, h: number, w: number, outside = false) {
  at(p, 0, () => {
    const m = outside ? redwood : walnut;
    box([0, h * 0.525, 0], [w * 0.9, h * 0.75, w * 0.9], {
      ...paper,
      tint: "#ffe0a7",
      glow: outside ? -2.25 : 2.23,
      shadow: false,
    });
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        box([x * w * 0.47, h * 0.47, z * w * 0.47], [0.032, h * 0.94, 0.032], dim(m), 0.006);
    for (const y of [0.13, 0.912]) {
      box([0, h * y, 0], [w * 1.09, 0.045, w * 1.09], m, 0.007);
      box([0, h * y + 0.021, 0], [w * 1.08, 0.01, w * 1.08], bronze);
    }
    for (const y of [0.23, 0.27, 0.75, 0.79]) box([0, h * y, 0], [w * 0.954, 0.011, w * 0.954], dim(m));
    box([0, h * 0.964, 0], [w, 0.044, w], ebony, 0.008);
    box([0, h * 0.99, 0], [w * 0.812, 0.012, w * 0.812], dim(hemp));
    light([0, h * 0.5, 0], 0.83, [w * 0.29, h * 0.29, w * 0.29]);
  });
}

function bedside(x: number, z: number) {
  at([x, 0, z], 0, () => {
    for (const a of [-1, 1])
      for (const b of [-1, 1]) box([0.295 * a, 0.199, 0.244 * b], [0.062, 0.36, 0.06], dim(walnut), 0.006);
    box([0, 0.325, 0], [0.711, 0.342, 0.579], redwood, 0.015);
    box([0.36, 0.322, 0], [0.021, 0.253, 0.505], walnut);
    for (const y of [0.259, 0.389]) {
      box([0.379, y, 0], [0.029, 0.11, 0.482], cedar, 0.008);
      box([0.402, y, 0], [0.023, 0.032, 0.094], brass, 0.007);
    }
    box([0, 0.509, 0], [0.775, 0.071, 0.662], walnut, 0.014);
    box([0, 0.543, 0], [0.79, 0.009, 0.672], brass);
    box([0, 0.562, 0], [0.792, 0.036, 0.675], redwood, 0.009);
    if (z > 0) floorLamp([-0.089, 0.58, 0.057], 0.69, 0.32);
    else {
      // Lacquered box for personal keepsakes
      box([0.071, 0.647, -0.01], [0.29, 0.129, 0.36], charcoal, 0.015);
      box([0.071, 0.706, -0.01], [0.303, 0.011, 0.378], brass);
      box([0.071, 0.729, -0.01], [0.304, 0.042, 0.383], redwood, 0.009);
      box([0.071, 0.751, -0.01], [0.252, 0.006, 0.303], plum);
    }
  });
}

function comforter() {
  // A rounded rectangular duvet. Its draped sides compress in X/Z and ripple toward the hem.
  const drape = (u: number, v: number, extra = 0): V => {
    const edgeV = abs(v - 0.5) * 2;
    const end = ease(0.804, 1.02, u),
      side = ease(0.81, 1.034, edgeV);
    const roll = max(end, side);
    const a = u * 15 + v * 36 + sin(u * 16) * 1.32;
    const b = sin(u * 17 + v * 7 + 0.5);
    const wrinkle = 0.012 * sin(a + 0.8 * sin(a * 1.15)) + 0.008 * sin(a * 0.59 + sin(v * 31) * 0.7) + 0.009 * b;
    const bulge = sin(v * 18 + sin(u * 12) * 1.58) * 0.014 + 0.018 * sin(v * 7 + u * 9);
    const ripples = 0.025 * sin(v * 51 + 1.25 * sin(v * 26)) + 0.013 * cos(v * 103) + 0.019 * sin(15 * v);
    let x = -3.582 + 2.53 * u - 0.317 * end;
    let z = (0.5 - v) * (2.92 - 0.491 * side) + 0.076;
    let y = 0.789 - 0.372 * roll + 0.035 * sin(PI * u) + wrinkle * (0.45 + roll) + bulge;
    // gathered top sheet
    y += 0.079 * zag((u - 0.038) / 0.043) - 0.032 * zag((u - 0.14) / 0.055);
    y += 0.024 * zag((u - 0.163 + 0.05 * (v - 0.5)) / 0.019) + 0.022 * zag((u - 0.3 - 0.04 * sin(v * 8)) / 0.043);
    y -= 0.043 * zag((v - 0.19 - 0.083 * sin(u * 7)) / 0.029) * zag((u - 0.27) / 0.26);
    y -= 0.046 * zag((v - 0.76 + 0.053 * sin(u * 12)) / 0.032) * zag((u - 0.42) / 0.32);
    x += end * (ripples + 0.048 * sin(v * 13.6)) + 0.014 * sin(v * 28) * zag(u / 0.078);
    z += side * (0.032 * sin(u * 39 - 0.52) + 0.016 * sin(u * 71)) * (v < 0.5 ? 1 : -1);
    if (extra) {
      const s = ease(0.77, 0.956, edgeV);
      y += extra * (1 - 0.97 * s);
      z += extra * s * (v < 0.5 ? 1 : -1);
    }
    return [x, y, z];
  };
  grid(silk, [2.51, 2.94], [99, 95], (u, v) => drape(u, v));
  // Padded return hem at the head and foot
  for (const u of [0, 1]) {
    const points: V[] = [];
    for (let i = 0; i <= 90; i++) points.push(drape(u, i / 90));
    tube(points, 0.018, softWhite, 90, 7);
  }
  grid(softWhite, [2.92, 0.19], [86, 6], (u, v) => {
    const [x, y, z] = drape(0, u);
    return [x - 0.044 * sin(v * PI), y - 0.17 * v, z];
  });
  // Obi, gold welting and slim brocade borders.
  for (const [a, b, mat] of [
    [0.512, 0.823, accent],
    [0.528, 0.806, wave],
    [0.522, 0.528, satin],
    [0.808, 0.814, satin],
    [0.542, 0.559, hemp],
    [0.776, 0.793, hemp],
    [0.558, 0.563, satin],
    [0.772, 0.777, satin],
  ] as [number, number, Surface][]) {
    grid(mat, [2.52 * (b - a), 2.94], [max(2, Math.round((b - a) * 120)), 105], (u, v) => {
      const amount = mat === accent ? 0.014 : mat === wave ? 0.021 : 0.029;
      const offset = 0.004 * sin(v * 10) + 0.0015 * sin(v * 22);
      return drape(a + u * (b - a) + offset, v, amount);
    });
  }
}
function pillow(p: V, d: V, rotation: V, m: Surface, edge: Surface) {
  group(p, rotation, () => {
    // Depth is local Y. Z becomes vertical after tilting up against the headboard.
    const warp = (x: number, y: number, z: number): V => {
      const rim = max(abs(x), abs(z));
      const fold = (sin(x * 18 + z * 22 + 0.86) + 0.45 * cos(z * 37 - 4 * x)) * ease(0.48, 1, rim);
      const w = 1 - 0.09 * zag(y / 0.245);
      return [
        x * (1 + 0.012 * fold),
        y * (1 + 0.135 * fold) * w + 0.066 * sin(z * 4 - x * 3),
        z * (1 + 0.023 * fold),
      ];
    };
    cloth([0, 0, 0], d, m, 0.43, warp, [48, 22]);
    const pts: V[] = [];
    for (let i = 0; i < 56; i++) {
      const q = (i * tau) / 56;
      const x = Math.sign(sin(q)) * pow(abs(sin(q)), 0.43);
      const z = Math.sign(cos(q)) * pow(abs(cos(q)), 0.43);
      const point = warp(x, 0, z);
      pts.push(point.map((val, i) => val * d[i] * 0.501) as V);
    }
    tube(pts, 0.006, dim(edge), 62, 5, true);
  });
}
export function bedroom() {
  // Wainscot, headboard and gilded folding screen
  box([-4.398, 1.902, -0.009], [0.137, 3.15, 4.23], walnut, 0.012);
  box([-4.308, 2.252, -0.008], [0.037, 2.216, 4.135], bronze);
  panel([-4.28, 2.25, 0], [4.048, 2.084], { tint: "#ffffff", map: "cranes", gloss: 0.19, metal: 0.11 }, [
    0,
    PI / 2,
    0,
  ]);
  for (let i = -3; i <= 3; i++) {
    box([-4.269, 2.25, i * 0.677], [0.012, 2.104, i % 3 === 0 ? 0.031 : 0.013], dim(walnut));
    box([-4.26, 2.25, i * 0.677 + 0.007], [0.007, 2.102, 0.004], dim(gold));
  }
  for (const y of [1.185, 3.312]) box([-4.257, y, 0], [0.053, 0.058, 4.205], walnut, 0.006);
  box([-4.237, 0.657, 0.063], [0.216, 1.044, 3.011], redwood, 0.036, 2);
  for (let i = -10; i <= 10; i++) {
    box([-4.106, 0.862, 0.07 + i * 0.135], [0.08, 0.53, 0.121], charcoalSilk, 0.034, 2);
  }
  box([-4.11, 1.161, 0.06], [0.112, 0.022, 2.988], brass, 0.008);
  box([-4.21, 1.194, 0.08], [0.308, 0.059, 3.144], walnut, 0.014);
  box([-4.287, 1.224, 0.01], [0.034, 0.006, 3.03], shine("#ffb563", 1.64));
  for (const z of [-1.089, 0, 1.089]) light([-4.205, 1.289, z], 0.24, [0.012, 0.017, 0.34], [0, 1, -0.18], -0.5);

  const center: V = [-2.836, 0.25, 0.076];
  box([-2.89, 0.156, 0.076], [2.55, 0.207, 2.324], charcoal, 0.031);
  box(center, [2.966, 0.179, 2.781], walnut, 0.034, 2);
  box([-2.836, 0.28, 0.076], [2.977, 0.018, 2.788], brass, 0.005);
  box([-2.836, 0.338, 0.076], [3.095, 0.083, 2.857], redwood, 0.022);
  box([-2.858, 0.531, 0.076], [2.64, 0.323, 2.301], softWhite, 0.115, 3);
  box([-1.399, 0.166, 0.076], [0.026, 0.021, 2.49], shine("#ff9a45", 1.6));
  for (const z of [-0.88, 0.08, 1.03]) light([-1.46, 0.124, z], 0.077, [0.035, 0.016, 0.39], [0.44, -1, 0], -0.24);
  for (const z of [-1.208, 1.316]) {
    for (const x of [-3.51, -2.56, -1.68]) light([x, 0.136, z], 0.072, [0.36, 0.014, 0.051], [0, -1, z], -0.22);
  }
  comforter();
  for (const i of [-1, 1]) {
    pillow(
      [-3.851, 1.002, 0.076 + i * 0.534],
      [1.107, 0.326, 0.819],
      [-1.18, PI / 2, i * 0.051],
      softWhite,
      softWhite
    );
    pillow(
      [-3.551, 0.962, 0.076 + i * 0.54],
      [0.923, 0.308, 0.665],
      [-1.12, PI / 2 + i * 0.11, i * 0.051],
      silk,
      satin
    );
    pillow(
      [-3.263, 0.983, 0.076 + i * 0.523],
      [0.567, 0.238, 0.538],
      [-1.13, PI / 2 + i * 0.192, i * 0.116],
      plum,
      satin
    );
  }
  pillow([-3.165, 0.953, 0.097], [0.762, 0.237, 0.391], [-1.12, PI / 2 - 0.02, 0.042], hemp, satin);
  bedside(-3.68, -1.754);
  bedside(-3.68, 1.863);
  pendant(-3.337, 2.255, -1.664, 0.321, 0.746);
}

function cup(p: V, tone: Surface) {
  at(p, 0, () => {
    lathe(
      [0, 0, 0],
      [
        [0, 0],
        [0.054, 0],
        [0.082, 0.01],
        [0.1, 0.021],
        [0.097, 0.025],
        [0.064, 0.015],
        [0, 0.014],
      ],
      ebony,
      34
    );
    ring([0, 0.022, 0], 0.095, 0.0025, dim(gold));
    lathe(
      [0, 0, 0],
      [
        [0, 0.014],
        [0.036, 0.014],
        [0.036, 0.026],
        [0.051, 0.034],
        [0.061, 0.065],
        [0.067, 0.114],
        [0.063, 0.118],
        [0.058, 0.112],
        [0.053, 0.072],
        [0.037, 0.042],
        [0, 0.038],
      ],
      tone,
      34
    );
    ring([0, 0.116, 0], 0.064, 0.0023, dim(gold));
    ring([0, 0.092, 0], 0.065, 0.0021, dim(bronze));
    cylinder([0, 0.099, 0], 0.059, 0.004, { tint: "#7e3e11", gloss: 0.88, metal: 0.25 }, 34);
  });
}

function tea() {
  const pot = { ...blackVase, tint: "#233940", gloss: 0.63 };
  at([2.104, 0.504, 0.554], -0.12, () => {
    // Carved wood tray and scalloped gold inlay.
    box([0, 0.018, 0], [0.814, 0.029, 0.6], ebony, 0.014);
    box([0, 0.034, 0], [0.769, 0.012, 0.549], redwood, 0.006);
    for (const side of [-1, 1]) {
      box([side * 0.391, 0.042, 0], [0.026, 0.034, 0.581], ebony, 0.008);
      box([0, 0.042, side * 0.282], [0.784, 0.034, 0.021], ebony, 0.008);
      box([side * 0.396, 0.056, 0], [0.006, 0.006, 0.558], gold);
      box([0, 0.057, side * 0.281], [0.774, 0.005, 0.005], gold);
    }
    at([0.021, 0.046, -0.065], 0.42, () => {
      lathe(
        [0, 0, 0],
        [
          [0, 0.0],
          [0.095, 0.0],
          [0.112, 0.012],
          [0.127, 0.033],
          [0.15, 0.07],
          [0.16, 0.107],
          [0.157, 0.142],
          [0.14, 0.169],
          [0.106, 0.193],
          [0.09, 0.194],
          [0.083, 0.175],
          [0, 0.175],
        ],
        pot,
        44
      );
      for (let j = 0; j < 4; j++) ring([0, 0.088 + j * 0.007, 0], 0.159, 0.0025, dim(j === 1 ? brass : pot));
      ring([0, 0.193, 0], 0.103, 0.005, brass);
      lathe(
        [0, 0, 0],
        [
          [0, 0.193],
          [0.096, 0.193],
          [0.099, 0.205],
          [0.089, 0.212],
          [0.059, 0.225],
          [0.019, 0.229],
          [0, 0.23],
        ],
        pot,
        38
      );
      ball([0, 0.237, 0], [0.024, 0.023, 0.024], brass);
      // Rising spout, open at the tip
      grid(pot, [0.26, 0.235], [16, 14], (u, v) => {
        const rad = 0.025 + 0.033 * (1 - v) ** 2 + 0.012 * v ** 6;
        return [
          -0.109 - 0.158 * v + 0.65 * rad * sin(u * tau),
          0.1 + 0.122 * v ** 1.52 + 0.72 * rad * sin(u * tau),
          rad * cos(u * tau),
        ];
      });
      group([-0.268, 0.222, 0], [0, 0, 0.671], () => {
        cylinder([0, 0.002, 0], 0.032, 0.005, ebony, 24);
        ring([0, 0.004, 0], 0.034, 0.0032, gold);
      });
      for (const x of [-0.122, 0.122]) {
        ball([x, 0.177, 0], 0.022, brass);
      }
      tube(
        [
          [-0.124, 0.174, 0],
          [-0.16, 0.29, 0],
          [-0.093, 0.373, 0],
          [0.003, 0.395, 0],
          [0.102, 0.37, 0],
          [0.158, 0.297, 0],
          [0.124, 0.171, 0],
        ],
        0.015,
        bronze,
        38
      );
      for (let i = 0; i < 16; i++) {
        const a = 0.52 + i * 0.139;
        rod(
          [-0.163 * cos(a), 0.287 + 0.105 * sin(a), 0],
          [-0.163 * cos(a + 0.126), 0.287 + 0.105 * sin(a + 0.126), 0],
          0.021,
          dim(i % 3 === 0 ? bronze : walnut),
          9
        );
      }
    });
    cup([-0.2, 0.042, 0.139], porcelain);
    cup([0.192, 0.042, 0.143], porcelain);
  });
  // A dish of wagashi
  at([2.223, 0.509, 1.077], 0.33, () => {
    lathe(
      [0, 0, 0],
      [
        [0, 0],
        [0.07, 0],
        [0.08, 0.014],
        [0.179, 0.03],
        [0.18, 0.037],
        [0.151, 0.033],
        [0.095, 0.017],
        [0, 0.016],
      ],
      porcelain
    );
    ring([0, 0.035, 0], 0.175, 0.0029, brass);
    for (const [x, z, color] of [
      [0.004, -0.064, "#fbc5b1"],
      [-0.066, 0.041, "#a6b465"],
      [0.062, 0.057, "#ffe6b7"],
    ] as [number, number, string][]) {
      ball([x, 0.059, z], [0.059, 0.048, 0.058], {
        ...paper,
        tint: color,
        density: 3.1,
        glow: 0.235,
        shadow: false,
      });
      for (let i = 0; i < 5; i++) {
        const a = (i * tau) / 5;
        ball(
          [x + 0.035 * sin(a), 0.067, z + 0.035 * cos(a)],
          [0.028, 0.038, 0.028],
          { ...paper, tint: color, density: 3.1, glow: 0.235, shadow: false },
          10,
          7
        );
      }
      ball([x, 0.105, z], 0.012, gold, 10, 7);
    }
  });
  for (const z of [1.282, 1.312]) rod([1.991, 0.507, z], [2.414, 0.517, z - 0.051], 0.006, bronze, 7, 0.004);
}
function teaTable() {
  at([1.95, 0, 0.761], 0, () => {
    for (let i = 0; i < 4; i++) {
      const a = PI * 0.25 + i * PI * 0.5;
      at([0.569 * sin(a), 0, 0.569 * cos(a)], a, () => {
        box([0, 0.235, 0], [0.128, 0.4, 0.112], redwood, 0.016);
        box([0, 0.075, 0], [0.139, 0.072, 0.126], bronze, 0.01);
        box([0, 0.369, 0], [0.188, 0.085, 0.155], ebony, 0.014);
      });
    }
    const rim: V2[] = [
      [0, 0.32],
      [0.618, 0.32],
      [0.65, 0.331],
      [0.663, 0.372],
      [0.729, 0.397],
      [0.805, 0.405],
      [0.84, 0.416],
      [0.852, 0.439],
      [0.85, 0.47],
      [0.838, 0.483],
      [0.824, 0.492],
      [0, 0.492],
    ];
    lathe([0, 0, 0], rim, redwood, 80);
    for (const y of [0.433, 0.47]) ring([0, y, 0], 0.851, 0.006, brass, [-PI / 2, 0, 0], 80);
    ring([0, 0.493, 0], 0.814, 0.006, gold, [-PI / 2, 0, 0], 80);
    ring([0, 0.494, 0], 0.779, 0.0029, brass, [-PI / 2, 0, 0], 80);
    // Flat top with planar UVs, below the lacquer rim.
    grid({ ...cedar, tint: "#96593b", gloss: 0.76 }, [1.644, 1.644], [42, 42], (u, v) => {
      const a = u * 2 - 1,
        b = v * 2 - 1;
      return [0.819 * a * sqrt(1 - (b * b) / 2), 0.497, -0.819 * b * sqrt(1 - (a * a) / 2)];
    });
    ring([0, 0.499, 0], 0.726, 0.0032, dim(bronze), [-PI / 2, 0, 0], 80);
  });
  // A brass-rimmed lacquer box housing the red push button. The cap itself moves.
  at([1.49, 0.504, 1.083], -0.436, () => {
    box([0, 0.045, 0], [0.374, 0.092, 0.354], ebony, 0.028, 2);
    box([0, 0.077, 0], [0.38, 0.018, 0.357], brass, 0.008);
    box([0, 0.107, 0], [0.367, 0.046, 0.345], redwood, 0.015, 2);
    box([0, 0.131, 0], [0.331, 0.006, 0.307], charcoal);
    for (const a of [-1, 1]) for (const b of [-1, 1]) ball([a * 0.146, 0.136, b * 0.129], 0.008, brass);
    cylinder([0, 0.136, 0], 0.147, 0.026, brass, 48, 0.005);
    cylinder([0, 0.156, 0], 0.13, 0.029, ebony, 48, 0.005);
    ring([0, 0.166, 0], 0.127, 0.008, gold);
    ring([0, 0.169, 0], 0.117, 0.005, shine("#ff4520", -2.75));
    // Gilded rays on the front of the box
    for (let i = 0; i < 13; i++) {
      const x = (i - 6) * 0.019;
      box([x, 0.038, 0.178], [0.004, 0.018 + 0.017 * cos(i * PI), 0.004], dim(gold));
    }
    light([0, 0.215, 0], 0.007, 0.08);
  });
  light([1.685, 1.99, 1.157], 0.84, 0.246, [0.35, -1, -0.15], 0.69);
  tea();
}
function seat(p: V, yaw: number, back: boolean) {
  at(p, yaw, () => {
    if (back) {
      box([0, 0.091, 0], [0.91, 0.085, 0.81], walnut, 0.033, 2);
      box([0, 0.115, 0], [0.915, 0.018, 0.818], bronze, 0.008);
      group([0, 0.434, -0.38], [-0.22, 0, 0], () => {
        box([0, 0.02, 0], [0.889, 0.649, 0.112], redwood, 0.048, 2);
        box([0, 0.039, 0.06], [0.811, 0.525, 0.064], charcoalSilk, 0.028);
        for (let i = -5; i <= 5; i++) box([i * 0.068, 0.038, 0.101], [0.045, 0.494, 0.027], dim(walnut), 0.009);
        box([0, 0.314, 0.058], [0.827, 0.045, 0.056], brass, 0.01);
      });
    }
    const top = back ? 0.231 : 0.154;
    cloth([0, top, 0], [0.889, 0.197, 0.749], ink, 0.39, (x, y, z) => [
      x,
      y - 0.164 * zag(x * 3) * zag(z * 3) + 0.064 * sin(x * 15 + z * 14),
      z,
    ]);
    cloth([0, top + 0.044, 0], [0.853, 0.158, 0.712], wave, 0.42, (x, y, z) => [
      x,
      y - 0.31 * zag(x * 3) * zag(z * 3) + 0.074 * sin(z * 19 + x * 12),
      z,
    ]);
    const contour: V[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (tau * i) / 48;
      contour.push([
        0.44 * Math.sign(sin(a)) * pow(abs(sin(a)), 0.38),
        top + 0.039,
        0.37 * Math.sign(cos(a)) * pow(abs(cos(a)), 0.38),
      ]);
    }
    tube(contour, 0.006, satin, 54, 6, true);
    ball([0, top + 0.096, 0], [0.021, 0.006, 0.02], satin, 10, 7);
    if (back) pillow([0.021, 0.483, -0.214], [0.632, 0.212, 0.373], [-1.25, 0.067, 0.012], hemp, satin);
  });
}

function circleWindow() {
  // A moon-shaped paper window sits inside the display alcove.
  const center: V = [4.31, 2.131, -0.17];
  group(center, [0, -PI / 2, 0], () => {
    const shade: Surface = { ...paper, tint: "#ffbb71", glow: 0.86, shadow: false };
    const r = 1.196;
    group([0, 0, 0], [PI / 2, 0, 0], () => cylinder([0, -0.028, 0], r, 0.05, shade, 96));
    ring([0, 0, 0.009], r, 0.079, walnut, [0, 0, 0], 96, 10);
    ring([0, 0, 0.064], r - 0.047, 0.019, brass, [0, 0, 0], 96);
    ring([0, 0, 0.055], r + 0.043, 0.012, bronze, [0, 0, 0], 96);
    for (let i = -5; i <= 5; i++) {
      const x = i * 0.201,
        h = sqrt((r - 0.036) ** 2 - x * x);
      box([x, 0, 0.027], [0.015, 2 * h, 0.032], dim(walnut));
    }
    for (const y of [-0.89, -0.81, -0.48, -0.439, 0.151, 0.614, 0.67, 0.927]) {
      const half = sqrt((r - 0.03) ** 2 - y * y);
      box([0, y, 0.038], [2 * half, 0.022, 0.035], dim(walnut));
    }
  });
  for (const z of [-1.82, 1.42])
    for (let j = 0; j < 10; j++) {
      box([4.396, 1.834, z + (j - 4.5) * 0.064], [0.101, 2.971, 0.034], dim(cedar));
    }
  light([4.055, 1.951, -0.16], 1.96, [0.075, 0.68, 0.59], [-1, 0, 0], -0.2);
  box([4.116, 0.412, -0.051], [0.691, 0.704, 3.731], walnut, 0.02);
  box([4.051, 0.775, -0.051], [0.866, 0.094, 3.962], redwood, 0.016);
  box([4.049, 0.734, -0.05], [0.875, 0.021, 3.97], bronze, 0.008);
  for (let i = 0; i < 4; i++) {
    const z = (i - 1.5) * 0.89 - 0.051;
    box([3.757, 0.416, z], [0.045, 0.513, 0.841], charcoal, 0.018);
    box([3.725, 0.413, z], [0.025, 0.424, 0.756], hemp);
    box([3.713, 0.427, z + 0.225], [0.023, 0.169, 0.042], bronze, 0.008);
  }
}

export function sittingRoom() {
  teaTable();
  seat([2.13, 0, -0.628], -0.21, true);
  seat([1.924, 0, 2.194], 3.23, false);
  circleWindow();
  floorLamp([3.156, 0.004, -1.673], 1.137, 0.465);
  pendant(3.22, 2.651, -1.832, 0.31, 0.639);
}
