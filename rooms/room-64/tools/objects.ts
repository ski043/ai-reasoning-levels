import {
  PI,
  tau,
  at,
  group,
  grid,
  box,
  ball,
  rod,
  ring,
  tube,
  cylinder,
  panel,
  lathe,
  dim,
  pick,
  light,
  shine,
  range,
  cedar,
  walnut,
  brass,
  bronze,
  gold,
  vermilion,
  ebony,
  paper,
  porcelain,
  ink,
  wave,
  silk,
  hemp,
  cos,
  sin,
  type Surface,
  type V,
  type V2,
} from "./forge";
import { floorLamp, pendant } from "./furniture";

const red: Surface = { ...vermilion, tint: "#cb433c" };
const redSilk = { ...silk, tint: "#c82c2a" };
const dark: Surface = { ...walnut, tint: "#70514b" };
const blue: Surface = { ...porcelain, tint: "#193c4c", metal: 0.18, gloss: 0.88 };
const bronzeLacquer = { ...cedar, tint: "#8c4935", gloss: 0.76 };
const cloud: Surface = { map: "clouds", tint: "#425865", tile: [1.16, 1.16], gloss: 0.16 };
const tinyGold = dim(gold, 0.25);
const edge = dim(bronze, 0.4);
const screen = { ...paper, glow: 0.68, tint: "#ffdc9d" };

// Thrown ceramic forms. Profiles include a hollow neck with a rolled lip.
function vessel(p: V, r: number, h: number, m: Surface, style = 0) {
  const forms: V2[][] = [
    [
      [0, 0],
      [0.57, 0],
      [0.57, 0.044],
      [0.75, 0.11],
      [0.92, 0.24],
      [1, 0.38],
      [0.95, 0.5],
      [0.78, 0.62],
      [0.5, 0.741],
      [0.33, 0.87],
      [0.32, 0.946],
      [0.47, 0.985],
      [0.458, 1],
      [0.31, 1],
      [0.253, 0.95],
      [0.25, 0.846],
      [0.47, 0.71],
      [0.83, 0.51],
      [0, 0.42],
    ],
    [
      [0, 0],
      [0.56, 0],
      [0.61, 0.034],
      [0.63, 0.22],
      [0.81, 0.61],
      [0.94, 0.876],
      [1, 0.965],
      [1, 0.99],
      [0.95, 1],
      [0.91, 0.976],
      [0.72, 0.62],
      [0.5, 0.18],
      [0, 0.16],
    ],
    [
      [0, 0],
      [0.63, 0],
      [0.754, 0.04],
      [0.867, 0.079],
      [0.99, 0.2],
      [1, 0.306],
      [0.92, 0.398],
      [0.44, 0.49],
      [0.284, 0.56],
      [0.24, 0.78],
      [0.32, 0.92],
      [0.43, 0.98],
      [0.386, 1],
      [0.31, 1],
      [0.18, 0.812],
      [0, 0.5],
    ],
  ];
  lathe(
    p,
    forms[style].map(([u, v]) => [u * r, v * h]),
    m,
    42
  );
  const k = [0.452, 0.98, 0.405][style];
  ring([p[0], p[1] + h * 0.985, p[2]], r * k, 0.0045, brass);
  ring([p[0], p[1] + h * 0.041, p[2]], r * [0.593, 0.644, 0.731][style], 0.004, bronze);
  if (style === 0) {
    for (const dy of [-1, 0, 1]) ring([p[0], p[1] + h * 0.378 + dy * 0.015, p[2]], r, 0.0036, dim(gold));
  }
}

function phone(p: V) {
  at(p, 0.22, () => {
    // Vintage rotary phone, including finger stop, coil, pivots and handset.
    box([0, 0.037, 0], [0.426, 0.074, 0.307], ebony, 0.032, 2);
    box([0, 0.079, 0], [0.411, 0.016, 0.295], brass, 0.007);
    box([0, 0.124, -0.055], [0.374, 0.107, 0.176], ebony, 0.031, 2);
    group([0, 0.11, 0.04], [0.262, 0, 0], () => {
      box([0, 0, 0], [0.38, 0.064, 0.241], ebony, 0.023, 2);
      cylinder([0, 0.04, 0], 0.101, 0.022, brass, 44, 0.007);
      cylinder([0, 0.054, 0], 0.088, 0.011, ebony, 44);
      cylinder([0, 0.064, 0], 0.045, 0.01, paper, 36);
      ring([0, 0.071, 0], 0.045, 0.003, brass);
      for (let j = 0; j < 10; j++) {
        const t = 0.63 + j * 0.51;
        cylinder([0.067 * cos(t), 0.066, 0.067 * sin(t)], 0.014, 0.006, gold, 12);
        cylinder([0.067 * cos(t), 0.069, 0.067 * sin(t)], 0.0105, 0.006, ebony, 12);
      }
      box([0.082, 0.081, -0.012], [0.044, 0.01, 0.017], brass);
    });
    for (const s of [-1, 1]) {
      for (const j of [-1, 1])
        rod([s * 0.126, 0.14, -0.08], [s * 0.126, 0.233, -0.069 + j * 0.041], 0.014, brass, 10, 0.019);
      ball([s * 0.173, 0.204, -0.06], [0.072, 0.057, 0.068], ebony, 20, 12);
      cylinder([s * 0.173, 0.164, -0.06], 0.069, 0.023, bronze, 28);
      cylinder([s * 0.173, 0.151, -0.06], 0.068, 0.014, ebony, 28);
    }
    tube(
      [
        [-0.17, 0.214, -0.06],
        [-0.128, 0.236, -0.06],
        [0, 0.24, -0.06],
        [0.128, 0.236, -0.06],
        [0.17, 0.214, -0.06],
      ],
      0.034,
      ebony,
      18,
      12
    );
    const coil: V[] = [];
    for (let i = 0; i < 100; i++) {
      const t = i / 99;
      coil.push([
        0.19 + 0.118 * sin(t * PI) + 0.01 * sin(t * PI * 25),
        0.05 + 0.146 * (1 - t) + 0.009 * cos(t * PI * 25),
        -0.057 + 0.09 * sin(t * PI),
      ]);
    }
    tube(coil, 0.006, dim(ebony), 100, 6);
  });
}
function bookStack(p: V, n: number, w = 0.27) {
  at(p, 0.04, () => {
    let y = 0;
    for (let j = 0; j < n; j++) {
      const h = range(0.027, 0.044);
      const surface = pick([ink, wave, hemp, { ...silk, tint: "#687363" }, redSilk]);
      at([0, y, 0], range(-0.13, 0.13), () => {
        box([0, h * 0.5, 0], [w - 0.01, h - 0.005, w * 0.716], paper, 0.003);
        for (const a of [0.002, h - 0.002]) box([0, a, 0], [w, 0.005, w * 0.75], surface, 0.001);
        box([0, h * 0.5, w * 0.365], [w, h, 0.014], surface, 0.006);
        for (const a of [-0.37, 0.37]) box([w * a, h * 0.5, w * 0.395], [0.005, h, 0.004], tinyGold);
      });
      y += h;
    }
  });
}

function displayCabinet() {
  // Local +Z points into the room. The phone opens the same desk as the booking control.
  at([-2.727, 0, 4.938], PI, () => {
    box([0, 1.71, -0.329], [2.605, 3.156, 0.085], ink);
    for (const s of [-1, 1]) {
      box([s * 1.325, 1.743, -0.061], [0.106, 3.324, 0.704], dark, 0.013);
      box([s * 1.325, 1.731, 0.303], [0.049, 3.24, 0.016], edge);
    }
    box([0, 0.486, -0.022], [2.673, 0.809, 0.668], walnut);
    box([0, 0.91, 0.027], [2.822, 0.082, 0.785], bronzeLacquer, 0.013);
    box([0, 0.871, 0.032], [2.838, 0.016, 0.794], bronze);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.618;
      box([x, 0.459, 0.326], [0.564, 0.617, 0.031], dark, 0.006);
      box([x, 0.457, 0.347], [0.502, 0.551, 0.019], cedar);
      for (const j of [-1, 1]) box([x + 0.216 * j, 0.454, 0.36], [0.006, 0.508, 0.012], edge);
      box([x, 0.567, 0.369], [0.129, 0.029, 0.041], bronze, 0.009);
    }
    for (const y of [1.599, 2.249, 2.963, 3.23]) {
      box([0, y, -0.027], [2.651, 0.071, 0.555], walnut, 0.009);
      box([0, y - 0.034, 0.151], [2.42, 0.009, 0.058], shine("#ffba64", 0.98));
      if (y < 3) light([0, y - 0.117, 0.13], 0.63, [0.751, 0.033, 0.072], [0, -1, -0.33], -0.3);
    }
    for (const x of [-0.49, 0.42]) box([x, 2.263, -0.03], [0.083, 1.326, 0.554], dark, 0.008);
    phone([0.466, 0.95, 0.041]);
    floorLamp([-0.935, 0.95, 0.031], 0.57, 0.291);
    bookStack([-0.4, 0.951, 0.009], 3, 0.284);
    vessel([0.954, 0.95, 0], 0.12, 0.294, porcelain, 2);
    // Bottles with rice paper labels and tiny square seals
    for (let i = 0; i < 4; i++) {
      const x = -1.092 + i * 0.189,
        h = range(0.322, 0.486);
      const tint = pick(["#426059", "#4b4132", "#34474c", "#827653"]);
      const mat = { ...porcelain, tint, gloss: 0.85 };
      at([x, 1.635, 0.02], range(-0.22, 0.22), () => {
        lathe(
          [0, 0, 0],
          [
            [0, 0],
            [0.064, 0],
            [0.074, 0.018],
            [0.074, h * 0.64],
            [0.071, h * 0.69],
            [0.037, h * 0.77],
            [0.029, h * 0.83],
            [0.029, h],
            [0, h],
          ],
          mat,
          22
        );
        cylinder([0, h * 0.37, 0], 0.075, h * 0.334, paper, 24);
        cylinder([0, h, 0], 0.035, 0.048, i % 2 === 0 ? bronze : red, 22);
        box([0.012, h * 0.4, 0.075], [0.035, h * 0.206, 0.005], ink);
        box([-0.019, h * 0.28, 0.075], [0.02, 0.023, 0.006], red);
      });
    }
    for (let i = 0; i < 3; i++) {
      const x = 0.578 + i * 0.226;
      vessel([x, 1.636, 0.109], 0.092, 0.144, porcelain, 1);
      vessel([x + 0.047, 1.636, -0.104], 0.088, 0.149, blue, 1);
    }
    vessel([-0.031, 1.636, 0], 0.186, 0.456, blue);
    vessel([-0.885, 2.286, -0.028], 0.18, 0.403, porcelain, 2);
    for (const x of [-0.23, 0.189]) vessel([x, 2.286, 0.021], 0.121, 0.262, x < 0 ? porcelain : blue, 1);
    bookStack([0.779, 2.285, 0.014], 6, 0.393);
    // Intricate upper screen
    box([0, 3.104, -0.163], [2.616, 0.257, 0.034], screen);
    for (let i = -14; i <= 14; i++) box([i * 0.091, 3.1, -0.071], [0.026, 0.242, 0.028], dim(cedar));
  });
}
function offering() {
  // A New Year kagami mochi offering in a recessed tokonoma alcove.
  at([-4.308, 0, 3.726], PI / 2, () => {
    box([0, 1.839, -0.123], [2.842, 3.357, 0.102], walnut);
    box([0, 1.912, -0.066], [2.679, 2.943, 0.038], { ...paper, tint: "#8e6c45" });
    for (const s of [-1, 1])
      for (let i = 0; i < 7; i++) box([s * (0.886 + i * 0.062), 1.86, -0.018], [0.034, 3.043, 0.069], dim(dark));
    box([0, 0.239, 0.25], [2.683, 0.358, 0.767], walnut, 0.029);
    box([0, 0.422, 0.252], [2.769, 0.048, 0.836], bronze, 0.006);
    box([0, 0.461, 0.25], [2.786, 0.059, 0.841], bronzeLacquer, 0.009);
    box([0, 2.097, 0.001], [0.889, 2.195, 0.037], hemp);
    panel([0, 2.055, 0.021], [0.613, 1.828], { tint: "#ffffff", map: "scroll" });
    for (const y of [1.001, 3.202]) rod([-0.497, y, 0.018], [0.497, y, 0.018], 0.024, bronze, 12, 0.024, true);
    for (const z of [-1, 1]) ball([0.515 * z, 1.001, 0.018], 0.035, ebony);
    box([0, 0.507, 0.312], [0.973, 0.031, 0.557], redSilk);
    box([0, 0.564, 0.312], [0.347, 0.102, 0.33], cedar, 0.012);
    box([0, 0.633, 0.312], [0.514, 0.054, 0.446], cedar, 0.007);
    box([0, 0.659, 0.312], [0.524, 0.012, 0.456], bronze);
    at([0, 0.668, 0.312], 0.785, () => box([0, 0, 0], [0.389, 0.012, 0.389], silk));
    ball([0, 0.732, 0.319], [0.204, 0.095, 0.191], porcelain, 32, 15);
    ball([0, 0.842, 0.318], [0.147, 0.084, 0.139], porcelain, 32, 14);
    ball([0, 0.963, 0.32], [0.072, 0.062, 0.071], { ...porcelain, tint: "#ff8524" }, 24);
    group([0.06, 1.021, 0.325], [0, 0, -0.317], () =>
      ball([0, 0, 0], [0.071, 0.013, 0.036], { ...silk, tint: "#356445" })
    );
    for (const s of [-1, 1]) floorLamp([0.933 * s, 0.492, 0.292], 0.664, 0.281);
    light([0, 3.287, 0.5], 1.2, 0.127, [0, -1, -0.385], 0.48);
  });
}

function gardenGate() {
  // The entry doors and their inlaid moon pulls
  at([0.524, 0, 5.2], PI, () => {
    for (const s of [-1, 1]) {
      box([s * 0.612, 1.637, 0], [1.226, 3.278, 0.131], dark);
      box([s * 0.605, 1.419, 0.071], [1.076, 2.503, 0.034], cloud);
      box([s * 0.606, 2.941, 0.073], [1.063, 0.362, 0.035], screen);
      for (let i = -5; i <= 5; i++) box([s * 0.606 + i * 0.093, 2.94, 0.113], [0.028, 0.406, 0.067], dim(cedar));
      for (const y of [0.131, 0.207, 2.614, 2.691]) box([s * 0.603, y, 0.113], [1.071, 0.014, 0.014], edge);
      for (const x of [0.119, 1.084]) box([s * x, 1.407, 0.116], [0.013, 2.476, 0.013], edge);
      box([s * 1.259, 1.683, 0.01], [0.171, 3.407, 0.231], walnut, 0.009);
      box([s * 0.074, 1.441, 0.132], [0.047, 2.533, 0.05], dark);
    }
    box([0, 3.319, 0.036], [2.739, 0.142, 0.239], walnut, 0.016);
    box([0, 0.051, 0.086], [2.594, 0.09, 0.343], walnut, 0.012);
    group([0, 1.336, 0.134], [PI / 2, 0, 0], () => {
      cylinder([0, 0, 0], 0.243, 0.047, ebony, 64, 0.016);
      ring([0, 0.027, 0], 0.223, 0.011, brass, [-PI / 2, 0, 0], 64);
      cylinder([0, 0.028, 0], 0.19, 0.013, bronze, 54);
      box([0, 0.038, 0], [0.019, 0.036, 0.487], ebony);
      for (const a of [0.067, -0.067]) {
        box([a, 0.052, 0], [0.053, 0.035, 0.203], ebony, 0.014);
        box([a, 0.075, 0], [0.031, 0.029, 0.164], brass, 0.01);
      }
    });
    for (const s of [-1, 1]) {
      at([s * 0.269, 0, 0.564], 0.197 * s, () => {
        for (const i of [-1, 1]) {
          const cx = 0.071 * i;
          box([cx, 0.027, 0], [0.119, 0.038, 0.286], cedar, 0.015);
          box([cx, 0.048, 0], [0.107, 0.009, 0.271], silk);
          tube(
            [
              [cx - 0.05, 0.061, -0.04],
              [cx, 0.098, -0.069],
              [cx + 0.05, 0.061, -0.04],
            ],
            0.018,
            ink,
            12
          );
        }
      });
    }
  });
}

function storage() {
  at([4.327, 0, 3.747], -PI / 2, () => {
    box([0, 1.765, -0.056], [2.794, 3.101, 0.137], dark);
    box([0, 1.819, 0.02], [2.71, 2.716, 0.031], ink);
    for (const x of [-1.25, -0.183, 1.25]) box([x, 1.719, 0.256], [0.129, 3.384, 0.56], walnut, 0.012);
    for (const y of [0.335, 2.948, 3.355]) box([0, y, 0.244], [2.764, 0.133, 0.648], walnut, 0.012);
    for (let i = -4; i <= 4; i++) box([-0.717 + i * 0.105, 1.656, 0.491], [0.081, 2.54, 0.1], cedar, 0.009);
    for (const y of [0.514, 2.81]) box([-0.714, y, 0.542], [0.982, 0.027, 0.017], edge);
    box([-0.411, 1.431, 0.574], [0.042, 0.378, 0.092], brass, 0.008);
    rod([-0.159, 2.736, 0.301], [1.183, 2.736, 0.301], 0.028, brass);
    light([0.457, 2.753, 0.292], 0.97, [0.39, 0.061, 0.188], [0, -1, 0.1], -0.36);
    // Indigo yukata hanging on the wardrobe rail, with crossed collar and sash
    at([0.469, 2.539, 0.325], 0.03, () => {
      ring([0, 0.127, 0], 0.078, 0.01, brass, [0, 0, 0], 24);
      rod([0, 0.056, 0], [0, -0.014, 0], 0.012, brass);
      for (const side of [-1, 1]) {
        rod([0, -0.009, 0.01], [side * 0.362, -0.112, 0.01], 0.035, cedar, 14);
        group([side * 0.394, -0.441, 0.005], [0, 0, side * 0.229], () => {
          box([0, 0, 0], [0.244, 0.759, 0.164], cloud, 0.051, 2);
          box([0, -0.305, 0.003], [0.252, 0.071, 0.177], hemp, 0.016);
        });
      }
      grid(cloud, [1.685, 1.733], [48, 36], (u, v) => {
        const theta = u * tau;
        const fold = 0.031 * sin(theta * 11 + v * 3) + 0.023 * sin(theta * 6 + v * 2.7);
        const r = 0.281 + 0.099 * (1 - v) + fold;
        return [
          r * sin(theta),
          -1.789 + v * 1.709 + 0.047 * sin(theta * 4 + 1) * (1 - v) ** 2,
          (0.129 + fold * 0.87) * cos(theta),
        ];
      });
      for (const s of [-1, 1])
        tube(
          [
            [s * 0.129, -0.069, 0.015],
            [s * 0.109, -0.175, 0.136],
            [-s * 0.108, -0.565, 0.154],
            [-s * 0.141, -0.776, 0.142],
          ],
          0.038,
          hemp
        );
      box([0, -0.773, 0], [0.72, 0.201, 0.342], wave, 0.05, 2);
      box([0, -0.77, 0.018], [0.729, 0.019, 0.358], satinEdge, 0.009);
      ball([0.031, -0.78, 0.202], [0.055, 0.042, 0.037], gold, 15);
    });
    for (let i = 0; i < 4; i++)
      box([0.419, 0.464 + i * 0.088, 0.295], [0.763, 0.086, 0.346], i % 2 === 0 ? silk : ink, 0.04, 2);
  });
}

const satinEdge = { ...silk, tint: "#e4b96f" };
function clock() {
  // Brass dial and a simple weighted pendulum. Hands are animated in the browser.
  at([3.034, 0, 5.18], PI, () => {
    box([0, 1.794, -0.052], [1.843, 3.018, 0.156], cedar);
    for (let i = -9; i <= 9; i++) box([i * 0.097, 1.76, 0.056], [0.056, 3.082, 0.092], dim(walnut));
    box([0, 1.921, 0.134], [0.57, 1.744, 0.199], dark, 0.022);
    box([0, 1.739, 0.251], [0.446, 1.182, 0.056], ebony);
    rod([0, 1.993, 0.298], [0, 1.44, 0.298], 0.014, brass);
    group([0, 1.463, 0.323], [PI / 2, 0, 0], () => cylinder([0, 0, 0], 0.148, 0.066, brass, 32, 0.025));
    group([0, 2.291, 0.27], [PI / 2, 0, 0], () => {
      cylinder([0, 0, 0], 0.509, 0.223, ebony, 72, 0.027);
      ring([0, 0.113, 0], 0.466, 0.029, brass, [-PI / 2, 0, 0], 72);
      cylinder([0, 0.115, 0], 0.444, 0.025, { ...paper, glow: 0.36 }, 72);
      ring([0, 0.137, 0], 0.327, 0.007, bronze);
      for (let i = 0; i < 60; i++)
        at([0.386 * sin((i * tau) / 60), 0.137, 0.386 * cos((i * tau) / 60)], (i * tau) / 60, () => {
          box([0, 0, 0], [i % 5 ? 0.008 : 0.025, 0.015, i % 5 ? 0.028 : 0.073], i % 5 ? bronze : ebony);
        });
    });
    box([0, 0.47, 0.238], [1.793, 0.71, 0.566], walnut, 0.033);
    box([0, 0.848, 0.219], [1.944, 0.086, 0.664], cedar, 0.019);
    box([0, 0.787, 0.215], [1.941, 0.016, 0.689], brass);
    for (const s of [-1, 1]) {
      box([s * 0.428, 0.466, 0.538], [0.781, 0.572, 0.052], dark);
      box([s * 0.43, 0.47, 0.572], [0.64, 0.421, 0.018], hemp);
      box([s * 0.16, 0.479, 0.598], [0.032, 0.145, 0.037], gold, 0.007);
    }
    vessel([-0.56, 0.903, 0.244], 0.167, 0.481, blue, 2);
    bookStack([0.369, 0.891, 0.183], 4, 0.348);
    light([0.21, 3.131, 0.659], 0.95, 0.2, [0, -1, -0.381], 0.46);
  });
}
export function foyer() {
  displayCabinet();
  offering();
  gardenGate();
  storage();
  clock();
}
export function decorations() {
  // Plum branches and leaves are added in the live scene, with a little sway.
  vessel([3.914, 0.829, -0.275], 0.292, 0.684, blue);
  vessel([3.995, 0.823, 0.447], 0.141, 0.329, porcelain, 2);
  vessel([3.901, 0.825, 0.794], 0.111, 0.239, blue, 1);
  bookStack([3.927, 0.825, -1.359], 3, 0.311);
  floorLamp([3.96, 0.822, 1.495], 0.653, 0.312);
  floorLamp([-3.51, 0, -4.312], 0.844, 0.416, true);
  floorLamp([3.531, 0, -4.29], 0.844, 0.416, true);
  pendant(-3.897, 2.344, -4.041, 0.233, 0.573, true);
  pendant(3.902, 2.344, -4.04, 0.233, 0.573, true);
}
