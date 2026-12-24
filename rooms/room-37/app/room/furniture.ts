import * as T from "three";
import { Studio, P, Finish, vec, pi, tau } from "./studio";
import { candle } from "./christmas";
import { sconce, jewel } from "./suite";

function cushion(
  s: Studio,
  g: T.Object3D,
  p: P,
  size: P,
  m: Finish,
  turn: number,
  tilt: number,
  edging: Finish,
) {
  const pack = s.group(g, p, turn);
  pack.rotation.z = tilt;
  pack.rotation.x = -0.168;
  const [w, h, d] = size;
  const shape = (x: number, y: number, side: number): P => {
    const loft = Math.max(0, (1 - x * x) * (1 - y * y));
    const fold = 0.023 * Math.cos(17 * x + y * 7) * Math.sin(y * 8 - x * 5) * Math.abs(x * y) ** 0.65;
    return [
      w * x * 0.5 * (0.94 + 0.06 * y * y),
      h * y * 0.5 * (0.96 + 0.04 * x * x),
      side * d * (loft ** 0.43 * 0.55 + fold),
    ];
  };
  const geo = new T.PlaneGeometry(1, 1, 26, 24);
  for (const side of [1, -1]) {
    const geo2 = geo.clone(),
      points = geo2.attributes.position;
    for (let i = 0; i < points.count; i++)
      points.setXYZ(i, ...shape(points.getX(i) * 2 * side, points.getY(i) * 2, side));
    geo2.computeVertexNormals();
    s.mesh(pack, geo2, m, [0, 0, 0]);
  }
  const points: P[] = [];
  for (let i = 0; i < 12; i++) points.push(shape(i / 6 - 1, -1, 1));
  for (let i = 0; i < 12; i++) points.push(shape(1, i / 6 - 1, 1));
  for (let i = 0; i < 12; i++) points.push(shape(1 - i / 6, 1, 1));
  for (let i = 0; i < 12; i++) points.push(shape(-1, 1 - i / 6, 1));
  s.tube(pack, edging, points, 0.009, 68, true);
}
function seat(s: Studio) {
  const { root, block, walnut, oak, brass, spruce, wool, shadow, knit, velvet } = s;
  const g = s.group(root, [0, 0, 0.58]);
  shadow(g, 0, 0.23, 5.1, 1.49);
  for (const k of [-1, 1])
    for (const j of [-1, 1]) {
      s.cylinder(g, walnut, [k * 1.781, 0.133, j * 0.31], 0.057, 0.27, 0.084);
      s.ball(g, brass, [k * 1.781, 0.058, j * 0.31], 0.066);
    }
  block(g, walnut, [0, 0.339, 0], [3.985, 0.342, 0.91], 0.05);
  block(g, oak, [0, 0.348, 0.454], [3.887, 0.2, 0.024], 0.017);
  block(g, brass, [0, 0.453, 0.473], [3.946, 0.018, 0.02]);
  for (let i = -2; i <= 2; i++) {
    block(g, walnut, [i * 0.749, 0.332, 0.47], [0.703, 0.174, 0.018], 0.014);
    s.ball(g, brass, [i * 0.749, 0.338, 0.493], 0.041, 10);
  }
  block(g, spruce, [0, 0.571, 0.052], [4.042, 0.222, 0.895], 0.092);
  for (const k of [-1, 1]) block(g, brass, [0, 0.576 + k * 0.068, 0.488], [3.891, 0.012, 0.014]);
  for (const k of [-1, 1]) {
    cushion(s, g, [k * 1.533, 0.98, -0.091], [0.764, 0.698, 0.33], velvet, -k * 0.276, k * 0.169, brass);
    cushion(s, g, [k * 1.079, 0.926, 0.139], [0.645, 0.587, 0.339], knit, -k * 0.232, -k * 0.146, wool);
  }
  // A brass music box with a ruby plunger on the window bench.
  const box = s.group(g, [0, 0.685, 0.14]);
  shadow(g, 0, 0.15, 0.939, 0.638, 0.685);
  block(box, walnut, [0, 0.079, 0], [0.538, 0.144, 0.369], 0.028);
  for (const y of [0.021, 0.142]) block(box, brass, [0, y, 0], [0.558, 0.029, 0.38], 0.009);
  for (let i = -2; i <= 2; i++) jewel(s, box, [i * 0.098, 0.081, 0.191], i ? 0.022 : 0.042, 4);
  s.cylinder(box, s.bronze, [0, 0.171, 0], 0.161, 0.054);
  s.ring(box, s.gold, [0, 0.202, 0], 0.142, 0.019, true);
  s.glow(box, [0, 0.257, 0.108], 0.53, "#ff1407", 0.756);
  const plunger = s.group(s.scene, box.localToWorld(new T.Vector3(0, 0.217, 0)).toArray());
  const candy = new T.MeshPhongMaterial({
    color: "#fb1a1c",
    emissive: "#990000",
    specular: "#ffaea3",
    shininess: 56,
  });
  s.ball(plunger, candy, [0, 0, 0], [0.129, 0.089, 0.129], 28);
  s.ball(plunger, s.basic("#ffddc3"), [-0.048, 0.07, 0.053], [0.036, 0.011, 0.015]);
  return plunger;
}
function slipperChair(s: Studio) {
  const { root, group, block, brass, walnut, shadow, ball, beam, spruce, wool } = s;
  const chair = group(root, [-3.317, 0, 4.027], 1.13);
  shadow(chair, 0, 0, 2.51, 2.115, 0.022);
  const leather = s.finish("#23615b", s.fabric, 14);
  for (const k of [-1, 1])
    for (const j of [-1, 1]) {
      beam(chair, walnut, [k * 0.599, 0.037, j * 0.525], [k * 0.493, 0.36, j * 0.49], 0.05, 0.096, 10);
      ball(chair, brass, [k * 0.594, 0.064, j * 0.523], 0.06);
    }
  block(chair, walnut, [0, 0.329, 0], [1.416, 0.21, 1.274], 0.08);
  block(chair, leather, [0, 0.464, 0], [1.498, 0.283, 1.355], 0.12);
  block(chair, spruce, [0, 0.648, 0.09], [1.169, 0.247, 1.126], 0.107);
  const back = group(chair, [0, 1.17, -0.492]);
  back.rotation.x = -0.163;
  block(back, leather, [0, 0, 0], [1.395, 1.675, 0.39], 0.19);
  s.tube(
    back,
    brass,
    [
      [-0.633, -0.15, 0.141],
      [-0.63, 0.607, 0.136],
      [-0.55, 0.756, 0.144],
      [0, 0.799, 0.14],
      [0.55, 0.756, 0.144],
      [0.63, 0.607, 0.136],
      [0.633, -0.15, 0.141],
    ],
    0.014,
    50,
  );
  for (let j = 0; j < 3; j++)
    for (let i = -2; i <= 2; i++) {
      ball(back, brass, [i * 0.226, j * 0.249 + 0.046, 0.193], 0.024, 9);
    }
  for (const k of [-1, 1]) {
    const wing = group(chair, [k * 0.656, 1.474, -0.322], k * -0.157);
    block(wing, leather, [0, 0, 0], [0.218, 0.957, 0.708], 0.101);
    block(chair, leather, [k * 0.695, 0.788, 0.058], [0.265, 0.631, 1.245], 0.118);
    beam(chair, leather, [k * 0.676, 1.089, -0.613], [k * 0.676, 1.058, 0.661], 0.152, 0.16, 24);
    ball(chair, spruce, [k * 0.676, 1.058, 0.659], [0.161, 0.16, 0.061]);
    s.ring(chair, brass, [k * 0.676, 1.058, 0.695], 0.127, 0.012);
    for (let j = 0; j < 8; j++) ball(chair, brass, [k * 0.69, 0.474 + j * 0.058, 0.692], 0.015, 8);
  }
  cushion(s, chair, [0, 1.044, -0.064], [0.777, 0.642, 0.312], s.knit, 0.015, 0.131, wool);
}

function table(s: Studio, x: number, z: number, r: number, h: number) {
  const { group, root, shadow, cylinder, walnut, brass, ring, oak } = s;
  const g = group(root, [x, 0, z]);
  shadow(g, 0, 0, r * 2.9, r * 2.41, 0.02);
  cylinder(g, walnut, [0, 0.079, 0], r * 0.658, 0.115, r * 0.536, 42);
  cylinder(g, brass, [0, 0.143, 0], r * 0.504, 0.053, r * 0.449);
  cylinder(g, walnut, [0, h * 0.508, 0], r * 0.25, h * 0.785, r * 0.117);
  for (const y of [0.209, 0.274, h - 0.157]) cylinder(g, brass, [0, y, 0], r * 0.254, 0.032);
  s.ball(g, oak, [0, h - 0.226, 0], [r * 0.312, 0.107, r * 0.312]);
  cylinder(g, walnut, [0, h - 0.076, 0], r * 0.937, 0.071, r, 48);
  cylinder(g, oak, [0, h - 0.026, 0], r, 0.052, r, 56);
  ring(g, brass, [0, h - 0.049, 0], r, 0.014, true);
  ring(g, brass, [0, h, 0], r * 0.896, 0.007, true);
  return group(g, [0, h, 0]);
}
function cocoa(s: Studio) {
  const { group, brass, block, walnut, wool, ring, cylinder, ball } = s;
  const g = table(s, -1.882, 4.232, 0.567, 0.731);
  s.shadow(g, 0.195, 0.168, 0.493, 0.514, 0.008);
  s.shadow(g, -0.175, -0.043, 0.845, 0.565, 0.007);
  const cup = group(g, [0.195, 0, 0.168], -0.351);
  cylinder(cup, wool, [0, 0.021, 0], 0.186, 0.027, 0.217);
  ring(cup, brass, [0, 0.036, 0], 0.212, 0.007, true);
  const rouge = s.finish("#ac1420", undefined, 28);
  cylinder(cup, rouge, [0, 0.151, 0], 0.107, 0.231, 0.143);
  ring(cup, brass, [0, 0.266, 0], 0.142, 0.009, true);
  cylinder(cup, "#32100b", [0, 0.261, 0], 0.133, 0.008);
  ring(cup, rouge, [0.157, 0.156, 0], 0.075, 0.02);
  for (let i = 0; i < 5; i++)
    block(
      cup,
      wool,
      [Math.sin(i * 4) * 0.074, 0.273, Math.cos(i * 4) * 0.071],
      [0.047, 0.044, 0.05],
      0.009,
    ).rotation.y = i;
  jewel(s, cup, [0, 0.156, 0.129], 0.061, 6);
  const books = group(g, [-0.187, 0, -0.036], 0.198);
  for (let i = 0; i < 2; i++) {
    const book = group(books, [0, i * 0.101 + 0.053, 0], -i * 0.444);
    const cover = i ? s.spruce : walnut;
    block(book, wool, [0, 0, 0], [0.49, 0.082, 0.299]);
    for (const k of [-1, 1]) block(book, cover, [0, k * 0.044, 0], [0.517, 0.016, 0.322], 0.006);
    block(book, cover, [0, 0, 0.151], [0.516, 0.096, 0.045], 0.019);
    for (const k of [-1, 1]) block(book, brass, [k * 0.197, 0, 0.174], [0.016, 0.086, 0.003]);
  }
  candle(s, books, [0.03, 0.212, -0.008], 0.172, 0.086);
  candle(s, g, [0.166, 0, -0.261], 0.364, 0.057);
  s.point([-1.974, 1.273, 4.199], "#ffa941", 0.924, 2.722);
}

function bed(s: Studio) {
  const { root, group, block, ball, brass, walnut, oak, velvet, wool, spruce, knit, shadow } = s;
  const g = group(root, [4.983, 0, 5.627], -pi / 2);
  shadow(g, 0, 1.379, 4.028, 4.974);
  block(g, walnut, [0, 1.073, 0], [2.804, 2.198, 0.181], 0.081);
  block(g, brass, [0, 1.329, 0.111], [2.689, 1.482, 0.101], 0.044);
  block(g, spruce, [0, 1.329, 0.176], [2.626, 1.425, 0.172], 0.073);
  for (let j = 0; j < 5; j++)
    for (let i = -4; i <= 4; i++) {
      const x = i * 0.269 + (j % 2) * 0.118;
      ball(g, brass, [x, 0.914 + j * 0.232, 0.263], 0.022, 8);
    }
  for (const k of [-1, 1]) {
    for (const z of [0.05, 2.837]) {
      const h = z < 1 ? 2.29 : 0.766;
      s.cylinder(g, walnut, [k * 1.369, h / 2, z], 0.074, h);
      s.cylinder(g, brass, [k * 1.369, h - 0.019, z], 0.094, 0.074);
      ball(g, oak, [k * 1.369, h + 0.101, z], 0.121);
      ball(g, brass, [k * 1.369, h + 0.214, z], 0.045);
    }
    block(g, oak, [k * 1.312, 0.37, 1.424], [0.134, 0.318, 2.829], 0.04);
    cushion(s, g, [k * 0.609, 1.282, 0.479], [1.24, 0.886, 0.407], wool, k * -0.044, k * 0.063, wool);
    cushion(s, g, [k * 0.502, 1.19, 0.789], [0.911, 0.684, 0.36], velvet, -k * 0.128, k * 0.124, brass);
  }
  cushion(s, g, [0, 1.135, 0.986], [0.731, 0.504, 0.287], knit, 0, -0.024, wool);
  block(g, walnut, [0, 0.363, 1.45], [2.747, 0.334, 2.831], 0.047);
  block(g, wool, [0, 0.669, 1.444], [2.635, 0.447, 2.744], 0.151);
  block(g, wool, [0, 0.838, 1.804], [2.695, 0.323, 2.213], 0.144);
  block(g, wool, [0, 1, 1.145], [2.667, 0.144, 0.433], 0.067);
  block(g, oak, [0, 0.438, 2.867], [2.714, 0.539, 0.123], 0.052);
  block(g, brass, [0, 0.704, 2.873], [2.714, 0.017, 0.138]);
  const geo = new T.PlaneGeometry(1, 1, 64, 48);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) * 2,
      t = 0.5 - pos.getY(i);
    const side = Math.max(0, Math.abs(u) - 0.731) * 4.16,
      end = Math.max(0, t - 0.739) * 4.12;
    const x = 1.81 * u - Math.sign(u) * side * 0.376;
    const z = 1.813 + 1.467 * t - end * 0.297;
    const y = 1.063 - 0.68 * Math.max(side, end) ** 1.49 + Math.sin(31 * u + 3 * t) * (0.019 + t * 0.018);
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  s.mesh(
    g,
    geo,
    s.finish("white", s.texture((knit as T.MeshPhongMaterial).map!, 2, 1), 0, true),
    [0, 0, 0],
  );
  for (const k of [-1, 1]) {
    const night = group(g, [k * 1.942, 0, 0.427]);
    block(night, walnut, [0, 0.452, 0], [0.804, 0.898, 0.656], 0.06);
    for (let i = 0; i < 3; i++) {
      block(night, oak, [0, 0.212 + i * 0.245, 0.346], [0.727, 0.211, 0.041], 0.022);
      ball(night, brass, [0, 0.212 + i * 0.245, 0.381], 0.038, 10);
    }
    block(night, oak, [0, 0.935, 0], [0.873, 0.088, 0.719], 0.026);
    lamp(s, night, [0, 0.976, 0]);
  }
  const art = group(g, [0, 3.303, 0.026]);
  picture(s, art, 2.341, 1.495);
  for (const k of [-1, 1]) sconce(s, g, [k * 1.942, 2.634, 0.032]);
}

function lamp(s: Studio, parent: T.Object3D, p: P) {
  const g = s.group(parent, p);
  s.cylinder(g, s.brass, [0, 0.046, 0], 0.176, 0.084, 0.151);
  s.ball(g, s.spruce, [0, 0.257, 0], [0.15, 0.228, 0.15]);
  s.cylinder(g, s.brass, [0, 0.473, 0], 0.054, 0.189, 0.027);
  s.cylinder(g, s.basic("#ffcd80"), [0, 0.71, 0], 0.339, 0.432, 0.205, 22);
  for (const [h, r] of [
    [0.498, 0.338],
    [0.918, 0.208],
  ])
    s.ring(g, s.brass, [0, h, 0], r, 0.014, true);
  for (let j = 0; j < 22; j++) {
    const a = (j * tau) / 22;
    s.beam(
      g,
      s.brass,
      [Math.sin(a) * 0.339, 0.5, Math.cos(a) * 0.339],
      [Math.sin(a) * 0.209, 0.92, Math.cos(a) * 0.209],
      0.004,
    );
  }
  s.ball(g, s.gold, [0, 0.953, 0], 0.046);
  s.glow(g, [0, 0.724, 0.316], 1.73, "#ffac44", 0.55);
  s.point(g.localToWorld(new T.Vector3(0, 0.732, 0.288)).toArray(), "#ffa84b", 2.116, 3.84);
}
function picture(s: Studio, g: T.Object3D, w: number, h: number) {
  for (const [r, m] of [
    [0.24, s.ebony],
    [0.192, s.brass],
    [0.161, s.walnut],
    [0.088, s.gold],
    [0.053, s.ebony],
  ] as [number, Finish][]) {
    s.block(g, m, [0, 0, 0.122 - r * 0.2], [w + r, h + r, 0.047], 0.014);
  }
  s.plane(g, s.finish("#f4c696", s.garden), [0, 0, 0.151], w, h);
}

function library(s: Studio) {
  const { block, root, group, oak, brass, walnut, ebony, rand, wool } = s;
  const wall = group(root, [0, 0, 11.45], pi);
  const books = [s.velvet, s.spruce, s.bronze, walnut, s.cedar, s.finish("#6c373b"), s.finish("#45506a")];
  for (const k of [-1, 1]) {
    const shelf = group(wall, [k * 3.019, 0, 0.031]);
    block(shelf, ebony, [0, 2.108, 0], [2.588, 4.18, 0.17]);
    for (const x of [-1.269, 0, 1.269]) block(shelf, oak, [x, 2.09, 0.211], [0.108, 4.143, 0.482]);
    for (let j = 0; j < 7; j++) {
      const y = 0.824 + j * 0.532;
      block(shelf, walnut, [0, y, 0.202], [2.632, 0.091, 0.545]);
      block(shelf, brass, [0, y - 0.008, 0.479], [2.614, 0.016, 0.019]);
      if (j === 6) break;
      for (const side of [-1, 1]) {
        let x = 0;
        while (x < 1) {
          const w = 0.065 + rand() * 0.123,
            h = 0.252 + rand() * 0.185;
          const spine = group(shelf, [
            side * (x + w / 2 + 0.093),
            y + h / 2 + 0.05,
            0.282 + rand() * 0.03,
          ]);
          block(spine, books[Math.floor(rand() * books.length)], [0, 0, 0], [w, h, 0.246]);
          for (const z of [-1, 1])
            block(spine, brass, [0, z * h * 0.348, 0.124], [w * 0.91, 0.012, 0.008]);
          x += w + 0.01;
        }
      }
    }
    for (const x of [-0.635, 0.635]) {
      block(shelf, oak, [x, 0.428, 0.29], [1.162, 0.748, 0.361]);
      block(shelf, walnut, [x, 0.428, 0.489], [1.044, 0.632, 0.032]);
      s.ball(shelf, brass, [x * 0.316, 0.484, 0.548], 0.038, 10);
    }
    block(shelf, oak, [0, 4.168, 0.211], [2.72, 0.182, 0.591], 0.022);
    s.garland(
      shelf,
      [
        [-1.314, 4.164, 0.551],
        [0, 3.834, 0.505],
        [1.314, 4.164, 0.551],
      ],
      0.146,
      32,
    );
    sconce(s, wall, [k * 1.325, 2.426, 0.114]);
    sconce(s, root, [k * 5.032, 2.356, 1.268], (-k * pi) / 2);
    sconce(s, root, [k * 5.032, 2.356, 8.847], (-k * pi) / 2);
    s.point([k * 3.911, 2.546, 9.927], "#ffc272", 2.784, 4.585);
  }
  block(wall, ebony, [0, 1.641, 0.088], [1.976, 3.358, 0.213]);
  block(wall, brass, [0, 1.611, 0.218], [1.781, 3.241, 0.042]);
  block(wall, walnut, [0, 1.595, 0.257], [1.733, 3.197, 0.082]);
  for (const x of [-0.411, 0.411])
    for (const y of [0.711, 2.222]) {
      block(wall, oak, [x, y, 0.303], [0.704, y > 1 ? 1.617 : 1.148, 0.068], 0.026);
      block(wall, walnut, [x, y, 0.338], [0.621, y > 1 ? 1.532 : 1.059, 0.044]);
    }
  block(wall, brass, [0.721, 1.365, 0.379], [0.114, 0.326, 0.078], 0.031);
  s.ball(wall, s.gold, [0.721, 1.37, 0.505], 0.084);
  s.ring(wall, s.spruce, [0, 2.177, 0.441], 0.499, 0.12);
  const circle = Array.from({ length: 21 }, (_, i) =>
    vec(0.51 * Math.cos((i * pi) / 10), 2.177 + 0.51 * Math.sin((i * pi) / 10), 0.565),
  );
  s.garland(wall, circle, 0.162, 56);
  jewel(s, wall, [0, 2.169, 0.53], 0.282, 8);
  const desk = group(root, [-4.992, 0, 7.932], pi / 2);
  for (const k of [-1, 1])
    for (const j of [-1, 1])
      block(desk, walnut, [k * 1.166, 0.486, 0.625 + j * 0.387], [0.118, 0.97, 0.118]);
  block(desk, oak, [0, 0.98, 0.608], [2.689, 0.139, 1.138], 0.033);
  block(desk, brass, [0, 0.929, 0.621], [2.672, 0.028, 1.133]);
  const pages = s.finish("#edcf93", s.wood);
  for (const k of [-1, 1]) {
    const open = s.group(desk, [k * 0.166, 1.107, 0.854], 0);
    open.rotation.z = k * 0.106;
    block(open, s.velvet, [0, -0.028, 0], [0.331, 0.025, 0.354], 0.009);
    block(open, pages, [0, 0, 0], [0.324, 0.049, 0.339], 0.009);
    for (let i = 0; i < 11; i++)
      block(open, s.bronze, [0, 0.026, i * 0.021 - 0.098], [0.223, 0.001, 0.006]);
  }
  lamp(s, desk, [-0.884, 1.041, 0.486]);
  picture(s, group(desk, [0, 2.903, 0.094]), 2.443, 1.649);
  for (let i = 0; i < 4; i++)
    block(
      desk,
      i % 2 ? oak : s.velvet,
      [0.807, 1.103 + i * 0.1, 0.519],
      [0.627, 0.097, 0.417],
      0.018,
    ).rotation.y = i * 0.15;
  for (const k of [-1, 1]) candle(s, desk, [0.026 + k * 0.121, 1.046, 0.36], 0.333 + k * 0.092);
  const landscape = group(root, [-4.999, 2.923, 4.258], pi / 2);
  picture(s, landscape, 2.239, 1.518);
  const plate = group(wall, [1.331, 1.491, 0.189]);
  block(plate, brass, [0, 0, 0], [0.237, 0.376, 0.042], 0.017);
  block(plate, ebony, [0, 0, 0.024], [0.202, 0.333, 0.018], 0.006);
  for (const k of [-1, 1]) s.ball(plate, brass, [0, k * 0.134, 0.042], 0.015, 8);
  s.ring(plate, brass, [0, 0, 0.049], 0.074, 0.012);
  const switchArm = group(s.scene, plate.localToWorld(new T.Vector3(0, 0, 0.069)).toArray(), pi);
  s.beam(switchArm, brass, [0, 0, 0], [0, 0, 0.093], 0.024);
  s.ball(switchArm, wool, [0, 0, 0.112], [0.04, 0.04, 0.066]);
  return switchArm;
}

export function furniture(s: Studio) {
  const plunger = seat(s);
  slipperChair(s);
  cocoa(s);
  bed(s);
  const switchArm = library(s);
  return { plunger, switchArm };
}
