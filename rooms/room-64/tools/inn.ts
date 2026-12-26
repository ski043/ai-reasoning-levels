import {
  ball,
  box,
  brass,
  bronze,
  cedar,
  charcoal,
  cylinder,
  dim,
  ebony,
  exportRoom,
  gold,
  hemp,
  light,
  paper,
  path,
  pick,
  random,
  range,
  shine,
  vermilion,
  walnut,
  type Surface,
} from "./forge";
import { bedroom, sittingRoom } from "./furniture";
import { foyer, decorations } from "./objects";

const wood: Surface = { ...cedar, tint: "#d5ae87", gloss: 0.35 };
const dark: Surface = { ...walnut, tint: "#754b39" };
const plaster: Surface = { ...paper, tint: "#bda585" };
const lacquer: Surface = { ...walnut, tint: "#9b5441", gloss: 0.64 };
const goldLine = dim(brass, 0.34);
const grain = (surface: Surface) => ({ ...surface, phase: [random(), random()] as [number, number] });

function floor() {
  // Continuous floorboards, pocketed woven tatami and an inlaid edge.
  box([0, -0.164, 1.36], [9.36, 0.22, 8.2], charcoal);
  const color = ["#987a6c", "#ab9378", "#b59984", "#a98576", "#a78679"];
  for (let i = 0; i < 36; i++) {
    const x = (i - 17.5) * 0.25;
    const breakAt = range(-0.85, 3.6);
    for (const [a, b] of [
      [-2.6, breakAt],
      [breakAt, 5.36],
    ]) {
      box(
        [x, -0.034, (a + b) / 2],
        [0.2487, 0.067, b - a - 0.003],
        grain({ ...wood, tint: pick(color), gloss: 0.65 })
      );
    }
  }
  for (const s of [-1, 1]) {
    // Tatami sheets with two woven selvages.
    const w = 2.96,
      depth = 4.1;
    const mid = s * 2.865;
    const z = s < 0 ? 0.095 : 1.16;
    box([mid, 0.009, z], [w + 0.075, 0.021, depth + 0.075], walnut);
    for (let i = 0; i < 3; i++) {
      const tz = z + ((i - 1) * depth) / 3;
      box([mid, 0.025, tz], [w, 0.027, depth / 3 - 0.003], {
        map: "reed",
        tint: s < 0 ? "#b1987e" : "#e8d3ac",
        turn: true,
        tile: [1, 1],
        phase: [0, random()],
      });
      for (const side of [-1, 1]) {
        box([mid, 0.04, tz + side * (depth / 6 - 0.027)], [w, 0.004, 0.049], dim(hemp));
        box([mid, 0.042, tz + side * (depth / 6 - 0.051)], [w, 0.003, 0.004], goldLine);
      }
    }
    for (const x of [mid - w / 2 - 0.016, mid + w / 2 + 0.016]) {
      box([x, 0.022, z], [0.03, 0.046, depth + 0.07], dark, 0.005);
      box([x, 0.044, z], [0.006, 0.005, depth + 0.05], goldLine);
    }
  }
  // Glazed track and brass inlay at the balcony threshold.
  for (const z of [-2.4, -2.53]) {
    box([0, 0.013, z], [8.96, 0.034, 0.122], dark, 0.006);
    for (const j of [-1, 1]) box([0, 0.031, z + j * 0.037], [8.74, 0.005, 0.008], goldLine);
  }
}

function shell() {
  for (const s of [-1, 1]) {
    box([s * 4.54, 2.1, 1.36], [0.12, 4.24, 8.12], plaster);
    box([s * 4.41, 0.14, 1.4], [0.16, 0.27, 7.9], walnut);
    box([s * 4.32, 0.277, 1.4], [0.028, 0.02, 7.94], goldLine);
    box([s * 4.46, 3.71, 1.4], [0.23, 0.29, 7.9], dark);
    for (const z of [-2.39, 2.24, 5.26]) {
      box([s * 4.36, 1.91, z], [0.24, 3.84, 0.24], grain(walnut), 0.014);
      for (const y of [0.38, 3.45]) {
        box([s * 4.36, y, z], [0.255, 0.066, 0.255], bronze);
        box([s * 4.36, y + 0.038, z], [0.26, 0.01, 0.26], goldLine);
      }
    }
    for (const y of [3.38, 3.57]) {
      box([s * 4.375, y, 1.4], [0.15, 0.09, 7.86], walnut, 0.008);
      box([s * 4.29, y - 0.044, 1.4], [0.018, 0.017, 7.85], goldLine);
    }
    // Ceiling cove
    box([s * 4.11, 3.79, 1.39], [0.65, 0.25, 7.95], walnut);
    box([s * 3.78, 3.884, 1.39], [0.035, 0.064, 7.95], shine("#ffbd67", 1.92));
    box([s * 3.72, 3.72, 1.39], [0.13, 0.17, 7.95], dark, 0.016);
    for (const z of [-1, 0.82, 2.64, 4.42]) light([s * 3.71, 3.88, z], 0.48, [0.12, 0.06, 0.65]);
  }
  box([0, 2.07, 5.428], [9.02, 4.2, 0.138], plaster);
  box([0, 0.14, 5.28], [9, 0.27, 0.16], walnut);
  box([0, 3.65, 5.31], [9, 0.3, 0.2], walnut);
  box([0, 4.14, 1.31], [9.2, 0.16, 8.2], dark);
  for (let i = -29; i <= 29; i++) {
    box([i * 0.13, 4.025, 1.31], [0.109, 0.072, 8.24], grain(dim(wood, 0.56)));
  }
  for (const z of [-2.42, 0.13, 2.72, 5.23]) {
    box([0, 3.909, z], [8.93, 0.175, 0.255], walnut, 0.009);
    box([0, 3.81, z], [8.94, 0.048, 0.297], dark);
    for (const s of [-1, 1]) box([0, 3.783, z + s * 0.116], [8.64, 0.011, 0.015], goldLine);
  }
}

function shoji() {
  const screen: Surface = { ...paper, tint: "#ffddae", glow: 0.55, shadow: true };
  for (const s of [-1, 1]) {
    const x = s * 3.756;
    box([x, 1.795, -2.56], [1.49, 3.53, 0.07], screen);
    box([x, 0.294, -2.477], [1.39, 0.5, 0.08], cedar);
    box([x, 0.301, -2.427], [1.176, 0.355, 0.024], dark);
    box([x, 0.301, -2.412], [1.125, 0.305, 0.015], hemp);
    for (let j = -3; j <= 3; j++) {
      box([x + j * 0.18, 2.021, -2.492], [0.021, 2.94, 0.05], dim(cedar));
    }
    for (let i = 0; i <= 10; i++) {
      const y = 0.546 + i * 0.289;
      box([x, y, -2.47], [1.42, 0.026, 0.066], dim(cedar));
      if (i === 0 || i === 10 || i === 7) box([x, y - 0.056, -2.47], [1.42, 0.017, 0.064], dim(walnut));
    }
    for (const dx of [-0.655, 0.655]) box([x + dx, 1.79, -2.445], [0.093, 3.52, 0.089], walnut, 0.006);
    box([s * 3.02, 1.773, -2.447], [0.232, 3.53, 0.273], grain(walnut), 0.012);
    for (const delta of [-1, 1]) box([s * 3.02 + delta * 0.095, 1.735, -2.306], [0.009, 3.37, 0.009], bronze);
    for (const y of [0.21, 3.27]) {
      box([s * 3.02, y, -2.44], [0.257, 0.142, 0.3], dim(bronze), 0.008);
      for (const dy of [-0.053, 0.052]) box([s * 3.02, y + dy, -2.438], [0.264, 0.013, 0.309], goldLine);
      for (const dx of [-0.07, 0.07]) ball([s * 3.02 + dx, y, -2.283], 0.015, gold, 8, 6);
    }
    // Brass pull on the fixed side panel
    box([s * 3.218, 1.226, -2.39], [0.058, 0.24, 0.02], bronze, 0.009);
    box([s * 3.218, 1.226, -2.373], [0.038, 0.196, 0.015], ebony, 0.006);
  }
  box([0, 3.55, -2.459], [9.07, 0.181, 0.335], dark, 0.012);
  box([0, 3.437, -2.456], [9.12, 0.058, 0.38], walnut, 0.009);
  box([0, 3.399, -2.454], [8.99, 0.015, 0.339], bronze);
  box([0, 3.845, -2.57], [9.12, 0.45, 0.066], { ...paper, glow: 0.38 });
  // Kumiko transom
  for (let j = -13; j <= 13; j++) {
    const x = j * 0.326;
    for (const side of [-1, 1]) {
      path([x - 0.163, 3.74, -2.473], [x, 3.74 + 0.105 * side, -2.473], 0.034, 0.019, dim(wood));
      path([x + 0.163, 3.74, -2.473], [x, 3.74 + 0.105 * side, -2.473], 0.034, 0.019, dim(wood));
    }
    box([x, 3.754, -2.47], [0.014, 0.234, 0.053], dim(walnut));
  }
  // A brushed brass switch plate. Its moving ivory rocker is rendered separately.
  box([-3.02, 1.294, -2.288], [0.194, 0.326, 0.036], ebony, 0.017, 2);
  box([-3.02, 1.294, -2.262], [0.172, 0.305, 0.021], brass, 0.008);
  box([-3.02, 1.294, -2.249], [0.108, 0.193, 0.022], charcoal, 0.009);
  for (const y of [1.17, 1.419]) ball([-3.02, y, -2.246], [0.011, 0.011, 0.005], gold, 10, 6);
}

function deck() {
  // Cedar veranda, open at the center, supported below the floor.
  box([0, -0.278, -3.957], [9.26, 0.39, 2.766], walnut);
  for (let n = 0; n < 18; n++) box([0, -0.052, -2.687 - n * 0.148], [9.33, 0.092, 0.145], grain(walnut));
  for (const s of [-1, 1]) {
    box([s * 4.61, 0.37, -3.886], [0.067, 0.089, 2.76], dark);
    box([s * 4.61, 0.748, -3.886], [0.105, 0.09, 2.76], vermilion, 0.008);
    box([s * 4.61, 0.799, -3.886], [0.125, 0.025, 2.76], charcoal, 0.006);
    for (let n = 0; n < 12; n++) box([s * 4.61, 0.37, -2.7 - n * 0.217], [0.045, 0.727, 0.045], dim(walnut));
    box([s * 4.494, 2.117, -4.082], [0.244, 4.295, 0.25], walnut, 0.013);
    // Return walls keep the hotel solid from the outside.
    box([s * 4.554, 1.925, -2.434], [0.25, 3.92, 0.15], dark);
    for (const dx of [3.03, 4.41]) box([s * dx, 1.775, -2.639], [0.112, 3.55, 0.105], walnut);
    for (let j = 0; j <= 6; j++) box([s * (3.2 + j * 0.17), 1.785, -2.609], [0.024, 3.43, 0.046], dim(walnut));
    for (let j = 0; j < 12; j++) box([s * 3.74, 0.205 + j * 0.28, -2.652], [1.238, 0.027, 0.04], dim(walnut));
    for (const z of [-3.2, -4.08]) box([s * 4.49, 3.993, z], [0.46, 0.13, 0.44], walnut);
  }
  for (const x of [-4.61, -2.43, 0, 2.43, 4.61]) {
    box([x, 0.435, -5.213], [0.13, 0.915, 0.139], lacquer, 0.007);
    box([x, 0.887, -5.213], [0.154, 0.038, 0.153], bronze);
    box([x, 0.915, -5.213], [0.17, 0.031, 0.163], charcoal, 0.006);
    if (x !== 0) {
      cylinder([x, 0.96, -5.213], 0.06, 0.067, bronze, 14);
      ball([x, 1.023, -5.213], [0.072, 0.098, 0.072], gold, 16, 10);
    }
  }
  for (const y of [0.126, 0.548]) box([0, y, -5.219], [9.22, 0.062, 0.072], walnut);
  box([0, 0.755, -5.209], [9.33, 0.09, 0.113], vermilion, 0.008);
  box([0, 0.805, -5.209], [9.35, 0.016, 0.126], bronze);
  box([0, 0.836, -5.209], [9.378, 0.051, 0.152], charcoal, 0.012);
  for (let i = -21; i <= 21; i++) {
    if (!i || i % 11 === 0) continue;
    box([i * 0.217, 0.427, -5.211], [0.033, 0.573, 0.039], dim(dark));
  }
  // Overhanging eaves with exposed rafters
  box([0, 4.469, -3.53], [9.64, 0.17, 2.34], dark);
  for (let i = -16; i <= 16; i++) {
    box([i * 0.293, 4.323, -3.49], [0.095, 0.12, 2.713], dim(cedar));
    box([i * 0.293, 4.314, -4.865], [0.112, 0.132, 0.036], dim(bronze));
  }
  box([0, 4.145, -4.061], [9.54, 0.225, 0.18], walnut);
  box([0, 3.957, -2.653], [9.12, 1.04, 0.16], cedar);
}

function lighting() {
  // Broad pools from recessed spotlights with visible brass canopies.
  for (const [x, z, tx, tz, watts] of [
    [-2.97, 0.09, -4.32, 0.21, 2.9],
    [-2.83, 3.42, -4.3, 3.87, 3.1],
    [2.21, 1.02, 2.22, 1.17, 4.35],
    [2.75, 3.97, 3.7, 4.83, 2.8],
    [0.38, 4.3, 0.56, 5.2, 2.24],
    [-0.89, 1.3, -1.52, 0.45, 3.92],
    [2.95, -1.48, 4.1, -0.96, 2.87],
  ]) {
    cylinder([x, 3.96, z], 0.122, 0.053, dim(bronze));
    cylinder([x, 3.927, z], 0.093, 0.018, shine("#ffdf9f", 3.6));
    light([x, 3.83, z], watts, 0.113, [tx - x, -2.07, tz - z], 0.55);
  }
  // Spill from translucent panels
  for (const side of [-1, 1]) {
    light([side * 3.72, 1.78, -2.23], 0.84, [0.44, 0.8, 0.061], [0, 0, 1], -0.15);
  }
}
floor();
shell();
shoji();
deck();
lighting();
bedroom();
sittingRoom();
foyer();
decorations();
exportRoom(Number(process.argv[2]) || 48);
