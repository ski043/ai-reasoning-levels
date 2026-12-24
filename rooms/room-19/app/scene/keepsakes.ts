import * as T from "three";
import { Blocks, GOLD, WOOD, LIT, LAMP, glow, type Shader, type Uniforms } from "./blocks";
const brass = 0xe6a348,
  bright = 0xffcd6d,
  copper = 0x8e472f,
  teal = 0x2b9488,
  ink = 0x0d1e34;

// Small treasures the resident naturalist brought down from the surface.
export function keepsakes(wall: Blocks, scene: T.Scene, shader: Shader, u: Uniforms) {
  const x = 2.68;
  // Give the horn room by replacing the lowest shelf above the gramophone.
  wall.add(x, 0.887, 0.558, 1.216, 0.219, 0.662, 0x67302b, WOOD);
  wall.add(x, 0.969, 0.558, 1.25, 0.052, 0.69, brass, GOLD);
  wall.add(x, 0.805, 0.558, 1.262, 0.064, 0.712, copper, WOOD);
  wall.add(x, 0.894, 0.897, 0.44, 0.096, 0.023, brass, GOLD);
  wall.add(x, 0.894, 0.91, 0.324, 0.039, 0.019, ink);
  for (const s of [-1, 1]) {
    wall.add(x + s * 0.461, 0.893, 0.891, 0.086, 0.083, 0.079, bright, GOLD);
  }
  // A flaring brass bell and its curved tube.
  for (let j = 0; j < 8; j++) {
    wall.add(x + 0.424 + j * 0.017, 1.04 + j * 0.059, 0.385, 0.088, 0.089, 0.098, brass, GOLD);
  }
  for (let j = 0; j < 5; j++) {
    wall.add(x + 0.55 - j * 0.061, 1.482 + Math.sin(0.67 * j) * 0.084, 0.385, 0.095, 0.084, 0.092, bright, GOLD);
  }
  for (let j = 0; j < 7; j++) {
    const width = 0.061 + 0.015 * j + 0.0042 * j * j;
    const X = x + 0.3 - j * 0.062,
      Y = 1.489 + j * 0.03,
      Z = 0.393 + j * 0.072;
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      const px = width * Math.cos(a),
        py = width * Math.sin(a);
      wall.add(
        X + px,
        Y + py,
        Z + 0.17 * px - 0.19 * py,
        0.108,
        0.107,
        0.108,
        j === 6 ? bright : j < 4 ? copper : brass,
        GOLD,
      );
    }
  }
  wall.add(x + 0.301, 1.526, 0.424, 0.126, 0.129, 0.056, ink);
  wall.add(x + 0.247, 1.096, 0.476, 0.069, 0.199, 0.072, bright, GOLD);
  wall.add(x + 0.146, 1.173, 0.541, 0.228, 0.043, 0.044, brass, GOLD);
  wall.add(x + 0.032, 1.111, 0.55, 0.064, 0.113, 0.067, ink);
  const vinyl = new Blocks();
  for (let i = 0; i < 9; i++) {
    const w = Math.sqrt(1 - ((i - 4) / 4.6) ** 2) * 0.591;
    vinyl.add(0, 0, (i - 4) * 0.063, w, 0.037, 0.066, ink);
  }
  vinyl.add(0, 0.022, 0, 0.176, 0.021, 0.166, 0xd65036);
  vinyl.add(0, 0.042, 0, 0.048, 0.042, 0.048, bright, GOLD);
  vinyl.add(0.181, 0.022, 0, 0.089, 0.007, 0.058, 0x447788);
  const disc = vinyl.build(scene, shader, -x + 0.152, 1.023, 3.395);
  // A patinaed brass diving helmet on a plinth.
  const h = -2.625;
  wall.add(h, 0.861, 0.514, 1.102, 0.16, 0.709, ink);
  wall.add(h, 0.955, 0.514, 0.941, 0.07, 0.651, brass, GOLD);
  wall.add(h, 1.021, 0.514, 0.681, 0.105, 0.528, copper, GOLD);
  for (let i = 0; i < 11; i++) {
    const size = 0.906 * Math.sqrt(1 - ((i - 4.6) / 5.86) ** 2);
    wall.add(h, 1.103 + i * 0.078, 0.503, size, 0.081, size * 0.736, i === 0 ? bright : brass, GOLD);
  }
  wall.add(h, 1.826, 0.509, 0.249, 0.079, 0.248, 0xe8a456, GOLD);
  for (const s of [-1, 1]) {
    wall.add(h + 0.423 * s, 1.45, 0.576, 0.167, 0.358, 0.279, copper, GOLD);
    wall.add(h + 0.503 * s, 1.45, 0.576, 0.076, 0.26, 0.226, ink);
    wall.add(h + 0.548 * s, 1.45, 0.576, 0.034, 0.042, 0.226, brass, GOLD);
  }
  wall.add(h, 1.418, 0.805, 0.634, 0.531, 0.175, copper, GOLD);
  wall.add(h, 1.418, 0.888, 0.524, 0.506, 0.141, bright, GOLD);
  wall.add(h, 1.418, 0.956, 0.41, 0.395, 0.069, 0x0f3045);
  wall.add(h, 1.418, 0.997, 0.391, 0.372, 0.032, 0x125263, LIT);
  for (let j = -1; j <= 1; j++) {
    wall.add(h + j * 0.147, 1.419, 1.027, 0.031, 0.427, 0.054, brass, GOLD);
    wall.add(h, 1.419 + j * 0.147, 1.027, 0.427, 0.031, 0.054, brass, GOLD);
  }
  wall.add(h, 0.859, 0.882, 0.296, 0.064, 0.034, bright, GOLD);
  for (const side of [-1, 1]) {
    const i = 3.662 * side;
    // Lanterns cast warm pools below the shelves.
    wall.add(i, 0.824, 0.552, 0.377, 0.078, 0.351, ink);
    wall.add(i, 1.034, 0.552, 0.263, 0.387, 0.244, 0xffc462, LAMP);
    wall.add(i, 1.254, 0.552, 0.382, 0.052, 0.366, brass, GOLD);
    wall.add(i, 1.318, 0.552, 0.194, 0.095, 0.197, copper);
    for (const j of [-1, 1]) wall.add(i + j * 0.139, 1.034, 0.681, 0.035, 0.423, 0.038, ink);
    glow(scene, u, [-i, 1.078, 3.24], 1.861, 0xff8d20, 0.57);
    for (let j = 0; j < 3; j++) {
      const xx = side * 3.675,
        yy = 3.154 + j * 0.097;
      wall.add(xx, yy, 0.291, 0.62, 0.087, 0.362, [0x92352e, teal, 0xdc7843][j]);
      wall.add(xx, yy, 0.477, 0.518, 0.049, 0.04, 0xffdfaa);
    }
    // Rope-bound travel cases.
    wall.add(side * 2.294, 3.363, 0.273, 0.824, 0.558, 0.445, side < 0 ? 0x287a75 : 0x99483a);
    wall.add(side * 2.294, 3.47, 0.273, 0.835, 0.038, 0.458, ink);
    wall.add(side * 2.294, 3.69, 0.273, 0.253, 0.076, 0.083, brass, GOLD);
    for (const j of [-1, 1]) {
      wall.add(side * 2.294 + j * 0.254, 3.363, 0.273, 0.078, 0.569, 0.465, 0x562824);
      wall.add(side * 2.294 + j * 0.254, 3.469, 0.521, 0.083, 0.087, 0.039, brass, GOLD);
    }
    wall.add(side * 2.294, 3.32, 0.509, 0.179, 0.122, 0.031, 0xffdead);
    wall.add(side * 2.294, 3.32, 0.526, 0.091, 0.054, 0.021, 0x249688);
    for (let j = 0; j < 9; j++)
      wall.add(side * 2.89 + (j - 4) * 0.231, 2.088, 0.484, 0.152, 0.03, 0.031, 0xffc67c, LAMP);
  }
  return (t: number, playing: boolean) => {
    if (playing) disc.rotation.y = -t * 3;
  };
}
