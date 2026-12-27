/** The fireplace, its mantel, the wingback chairs and the champagne. */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { buildBubbles, buildCandles, buildHearthFire } from "../fire";
import { Batch, box, compound, cushion, cyl, extrude, lathe, rbox, sphere, torus } from "../geom";
import { photograph } from "../textures";
import { mulberry32, range } from "../util/random";

const X = -5;
const CZ = -0.9;

export function buildFireplace(ctx: BuildContext, onStoke: () => void) {
  const { scene, mats } = ctx;
  const b = new Batch();

  // Chimney breast, pillars, lintel, mantel shelf.
  b.add(mats.stone, box(0.3, 2.72, 1.66), { p: [X + 0.15, 1.45 + 1.36, CZ], uv: 1.4 });
  for (const s of [-1, 1]) {
    const z = CZ + s * 0.79;
    b.add(mats.stone, box(0.46, 1.16, 0.3), { p: [X + 0.23, 0.58, z], uv: 1.1 });
    b.add(mats.stoneDark, box(0.52, 0.14, 0.38), { p: [X + 0.26, 0.07, z], uv: 1 });
    b.add(mats.stoneDark, box(0.52, 0.08, 0.36), { p: [X + 0.26, 1.12, z], uv: 1 });
    b.add(mats.brass, sphere(0.04, 16, 12), { p: [X + 0.47, 0.98, z] });
  }
  const arch = new THREE.Shape();
  arch.moveTo(-0.66, 0.86);
  arch.quadraticCurveTo(0, 1.22, 0.66, 0.86);
  arch.lineTo(0.66, 1.2);
  arch.lineTo(-0.66, 1.2);
  arch.closePath();
  b.add(mats.stone, extrude(arch, 0.1), { p: [X + 0.4, 0, CZ], r: [0, Math.PI / 2, 0], uv: 1 });
  b.add(mats.stone, box(0.46, 0.2, 1.88), { p: [X + 0.23, 1.29, CZ], uv: 1.1 });
  b.add(mats.walnutDark, box(0.56, 0.05, 1.98), { p: [X + 0.28, 1.41, CZ], uv: 1 });
  b.add(mats.walnut, box(0.66, 0.07, 2.1), { p: [X + 0.33, 1.47, CZ], uv: 1 });

  // Firebox and hearth.
  b.add(mats.soot, box(0.02, 1.2, 1.28), { p: [X + 0.02, 0.6, CZ] });
  for (const s of [-1, 1]) b.add(mats.soot, box(0.42, 1.2, 0.02), { p: [X + 0.22, 0.6, CZ + s * 0.635] });
  b.add(mats.soot, box(0.34, 0.02, 1.28), { p: [X + 0.18, 1.15, CZ] });
  b.add(mats.stoneDark, box(1.02, 0.05, 2.02), { p: [X + 0.51, 0.025, CZ], uv: 1 });

  // Grate, andirons and logs.
  for (let i = -3; i <= 3; i++) b.add(mats.iron, box(0.34, 0.018, 0.018), { p: [X + 0.24, 0.1, CZ + i * 0.11] });
  for (const s of [-1, 1]) {
    b.add(mats.iron, box(0.03, 0.34, 0.03), { p: [X + 0.42, 0.2, CZ + s * 0.42] });
    b.add(mats.brass, sphere(0.035, 14, 10), { p: [X + 0.42, 0.39, CZ + s * 0.42] });
  }
  const log = new THREE.MeshStandardMaterial({
    color: 0x2a1b10,
    roughness: 1,
    emissive: 0xff3c05,
    emissiveIntensity: 0.22,
    normalMap: mats.walnut.normalMap,
    normalScale: new THREE.Vector2(3, 3),
  });
  b.add(log, cyl(0.065, 0.07, 0.72, 12), { p: [X + 0.16, 0.175, CZ], r: [Math.PI / 2, 0, 0.05] });
  b.add(log, cyl(0.055, 0.062, 0.68, 12), { p: [X + 0.31, 0.165, CZ + 0.02], r: [Math.PI / 2, 0, -0.08] });
  b.add(log, cyl(0.05, 0.055, 0.56, 12), { p: [X + 0.23, 0.27, CZ - 0.03], r: [Math.PI / 2, 0.35, 0] });
  b.build(scene);

  const fire = buildHearthFire(ctx, [X + 0.24, 0.17, CZ]);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.0, 1.3), new THREE.MeshBasicMaterial());
  hit.position.set(X + 0.3, 0.55, CZ);
  hit.visible = false;
  scene.add(hit);
  ctx.interactables.push({
    id: "fire",
    label: () => "Stir the fire",
    hit,
    act: () => {
      fire.stoke();
      onStoke();
    },
  });
  ctx.obstacles.push({ x0: X, x1: X + 1.05, z0: CZ - 1.05, z1: CZ + 1.05 });

  buildMantel(ctx);
  return fire;
}

function buildMantel(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const b = new Batch();

  // The photograph of the dancers.
  const photo = new THREE.Mesh(
    new THREE.PlaneGeometry(0.54, 0.72),
    new THREE.MeshStandardMaterial({ map: photograph(), roughness: 0.6, emissive: 0x120c06 }),
  );
  photo.position.set(X + 0.315, 2.34, CZ);
  photo.rotation.y = Math.PI / 2;
  scene.add(photo);
  for (const s of [-1, 1]) {
    b.add(mats.brassAged, box(0.04, 0.82, 0.05), { p: [X + 0.32, 2.34, CZ + s * 0.295] });
    b.add(mats.brassAged, box(0.04, 0.05, 0.64), { p: [X + 0.32, 2.34 + s * 0.385, CZ] });
    b.add(mats.gold, box(0.018, 0.74, 0.012), { p: [X + 0.335, 2.34, CZ + s * 0.273] });
    b.add(mats.gold, box(0.018, 0.012, 0.56), { p: [X + 0.335, 2.34 + s * 0.363, CZ] });
  }

  // Candlesticks.
  const wicks: [number, number, number][] = [];
  const stick = lathe(
    [
      [0, 0],
      [0.07, 0],
      [0.068, 0.012],
      [0.022, 0.03],
      [0.012, 0.09],
      [0.026, 0.11],
      [0.012, 0.14],
      [0.014, 0.2],
      [0.036, 0.215],
      [0, 0.215],
    ],
    20,
  );
  for (const [z, h] of [
    [CZ - 0.86, 0.2],
    [CZ - 0.68, 0.13],
    [CZ + 0.82, 0.17],
  ]) {
    b.add(mats.brass, stick, { p: [X + 0.44, 1.505, z] });
    b.add(mats.wax, cyl(0.022, 0.022, h, 14), { p: [X + 0.44, 1.72 + h / 2, z] });
    wicks.push([X + 0.44, 1.72 + h + 0.02, z]);
  }
  // A little bracket clock that stopped long ago.
  b.add(mats.walnut, rbox(0.14, 0.26, 0.24, 0.02), { p: [X + 0.42, 1.635, CZ + 0.44], uv: 1 });
  b.add(mats.walnut, cyl(0.12, 0.12, 0.14, 28), { p: [X + 0.42, 1.765, CZ + 0.44], r: [0, 0, Math.PI / 2] });
  b.add(mats.ceramic, cyl(0.082, 0.082, 0.01, 32), { p: [X + 0.496, 1.745, CZ + 0.44], r: [0, 0, Math.PI / 2] });
  b.add(mats.brass, torus(0.086, 0.008), { p: [X + 0.5, 1.745, CZ + 0.44], r: [0, Math.PI / 2, 0] });
  b.add(mats.iron, box(0.004, 0.055, 0.008), { p: [X + 0.505, 1.77, CZ + 0.444], r: [0.18, 0, 0] });
  b.add(mats.iron, box(0.004, 0.038, 0.01), { p: [X + 0.506, 1.76, CZ + 0.434], r: [-0.55, 0, 0] });
  // Two old books leaning on each other.
  b.add(mats.leather, box(0.14, 0.22, 0.045), { p: [X + 0.4, 1.615, CZ - 0.42] });
  b.add(mats.velvet, box(0.14, 0.2, 0.035), { p: [X + 0.4, 1.603, CZ - 0.37], r: [-0.14, 0, 0] });
  b.build(scene);
  buildCandles(ctx, wicks);
}

/** A leather wingback facing its local +Z. */
function wingback(ctx: BuildContext, b: Batch, at: [number, number, number], yaw: number) {
  const { mats } = ctx;
  const add = compound(b, at, yaw);
  add(mats.leather, rbox(0.86, 0.2, 0.8, 0.07), { p: [0, 0.3, 0], uv: 0.7 });
  add(mats.leather, cushion(0.62, 0.17, 0.66, 0.2), { p: [0, 0.47, 0.04] });
  add(mats.leather, rbox(0.74, 0.92, 0.17, 0.08), { p: [0, 0.9, -0.36], r: [-0.13, 0, 0], uv: 0.7 });
  add(mats.leather, cushion(0.56, 0.14, 0.62, 0.24), { p: [0, 0.89, -0.25], r: [Math.PI / 2 - 0.13, 0, 0] });
  for (const s of [-1, 1]) {
    add(mats.leather, rbox(0.11, 0.58, 0.32, 0.055), { p: [s * 0.4, 1.05, -0.24], r: [-0.13, -s * 0.2, 0], uv: 0.7 });
    add(mats.leather, rbox(0.15, 0.34, 0.74, 0.06), { p: [s * 0.42, 0.47, 0.02], uv: 0.7 });
    add(mats.leather, cyl(0.092, 0.092, 0.72, 20), { p: [s * 0.435, 0.655, 0.03], r: [Math.PI / 2, 0, 0] });
    add(mats.brassAged, sphere(0.05, 16, 10), { p: [s * 0.435, 0.655, 0.39], s: [1, 1, 0.3] });
    for (const z of [-0.32, 0.33]) {
      add(
        mats.walnutDark,
        lathe(
          [
            [0, 0],
            [0.022, 0],
            [0.03, 0.04],
            [0.024, 0.07],
            [0.045, 0.19],
            [0, 0.19],
          ],
          14,
        ),
        { p: [s * 0.36, 0, z] },
      );
    }
  }
  // tufting studs on the back
  for (const [x, y] of [
    [-0.15, 0.82],
    [0.15, 0.82],
    [0, 0.98],
    [-0.15, 1.14],
    [0.15, 1.14],
  ]) {
    add(mats.brassAged, sphere(0.016, 10, 8), { p: [x, y, -0.185 - (y - 0.89) * 0.13] });
  }
  add(mats.walnut, box(0.76, 0.06, 0.04), { p: [0, 0.22, 0.385], uv: 1 });
  ctx.obstacles.push({ x0: at[0] - 0.48, x1: at[0] + 0.48, z0: at[2] - 0.48, z1: at[2] + 0.48 });
}

export function buildSitting(ctx: BuildContext) {
  const { scene, mats } = ctx;
  const b = new Batch();
  wingback(ctx, b, [-3.05, 0, -2.45], -0.74);
  wingback(ctx, b, [-3.05, 0, 0.62], -2.4);

  // A blanket thrown over one arm.
  const blanket = compound(b, [-3.05, 0, 0.62], -2.4);
  blanket(mats.wool, rbox(0.22, 0.045, 0.46, 0.02), { p: [0.44, 0.765, 0.05], uv: 0.4 });
  blanket(mats.wool, rbox(0.04, 0.38, 0.46, 0.015), { p: [0.545, 0.59, 0.05], uv: 0.4 });

  // Side table.
  const tx = -2.92;
  const tz = -0.92;
  b.add(mats.walnut, cyl(0.4, 0.4, 0.035, 48), { p: [tx, 0.6, tz], uv: 0.8 });
  b.add(mats.brass, torus(0.4, 0.01, 8, 72), { p: [tx, 0.61, tz], r: [Math.PI / 2, 0, 0] });
  b.add(
    mats.walnutDark,
    lathe(
      [
        [0, 0],
        [0.24, 0],
        [0.22, 0.03],
        [0.06, 0.08],
        [0.035, 0.3],
        [0.06, 0.38],
        [0.028, 0.52],
        [0.1, 0.585],
        [0, 0.585],
      ],
      28,
    ),
    { p: [tx, 0, tz] },
  );
  ctx.obstacles.push({ x0: tx - 0.4, x1: tx + 0.4, z0: tz - 0.4, z1: tz + 0.4 });

  // Ice bucket, bottle, two coupes.
  const top = 0.618;
  b.add(
    mats.silver,
    lathe(
      [
        [0, 0],
        [0.082, 0],
        [0.092, 0.015],
        [0.118, 0.2],
        [0.132, 0.215],
        [0.122, 0.222],
        [0.108, 0.2],
        [0.084, 0.03],
        [0, 0.03],
      ],
      40,
    ),
    { p: [tx - 0.1, top, tz - 0.1] },
  );
  const rand = mulberry32(12);
  for (let i = 0; i < 12; i++) {
    b.add(mats.crystal, rbox(0.04, 0.038, 0.042, 0.008), {
      p: [tx - 0.1 + range(rand, -0.06, 0.06), top + range(rand, 0.15, 0.2), tz - 0.1 + range(rand, -0.06, 0.06)],
      r: [rand(), rand(), rand()],
    });
  }
  const bottle: [number, number][] = [
    [0, 0],
    [0.046, 0],
    [0.049, 0.02],
    [0.049, 0.17],
    [0.044, 0.205],
    [0.02, 0.26],
    [0.016, 0.33],
    [0.019, 0.335],
    [0.019, 0.345],
    [0, 0.345],
  ];
  const tilt: [number, number, number] = [0.32, 0, -0.3];
  const place = { p: [tx - 0.135, top + 0.07, tz - 0.14] as [number, number, number], r: tilt };
  b.add(mats.bottle, lathe(bottle, 28), place);
  const foil = lathe(
    [
      [0.022, 0.255],
      [0.0175, 0.33],
      [0.0205, 0.336],
      [0.0205, 0.348],
      [0, 0.35],
    ],
    24,
  );
  b.add(mats.gold, foil, place);
  b.add(mats.paper, cyl(0.0495, 0.0495, 0.075, 28, true), {
    ...placeAlong(place.p, tilt, 0.11),
  });

  const coupe = lathe(
    [
      [0.036, 0],
      [0.034, 0.004],
      [0.004, 0.01],
      [0.0035, 0.09],
      [0.008, 0.1],
      [0.046, 0.12],
      [0.058, 0.155],
      [0.056, 0.156],
    ],
    32,
  );
  const wine = lathe(
    [
      [0, 0.104],
      [0.03, 0.115],
      [0.048, 0.132],
      [0.052, 0.14],
      [0, 0.14],
    ],
    32,
  );
  const cups: [number, number, number][] = [
    [tx + 0.17, top, tz + 0.04],
    [tx + 0.06, top, tz + 0.22],
  ];
  for (const p of cups) {
    b.add(mats.champagne, wine, { p });
    b.add(mats.crystal, coupe, { p });
  }
  b.build(scene);
  buildBubbles(
    ctx,
    cups.map((p) => [p[0], p[1] + 0.09, p[2]]),
  );
  return { champagneSpot: new THREE.Vector3(tx - 0.1, top + 0.4, tz - 0.1) };
}

/** A position `along` the tilted axis of the bottle. */
function placeAlong(base: [number, number, number], rot: [number, number, number], along: number) {
  const v = new THREE.Vector3(0, along, 0).applyEuler(new THREE.Euler(...rot));
  return { p: [base[0] + v.x, base[1] + v.y, base[2] + v.z] as [number, number, number], r: rot };
}
