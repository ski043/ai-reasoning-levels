/*
 * Where everything on the sea floor stands. Flora is placed first so that the
 * sand and rocks can be lit by the glow of whatever grows on them.
 */
import * as THREE from "three";
import { rng, terrainHeight, type Quality } from "./common";

export interface Plant {
  x: number;
  y: number;
  z: number;
  size: number;
  color: THREE.Color;
  seed: number;
  yaw: number;
}

export interface Rock {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  seed: number;
}

export interface Glow {
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
  radius: number;
  power: number;
}

export interface Layout {
  anemones: Plant[];
  fans: Plant[][];
  whips: Plant[];
  pens: Plant[];
  worms: Plant[];
  sponges: Plant[];
  starfish: Plant[];
  rocks: Rock[];
  chimneys: Plant[];
  arches: { x: number; y: number; z: number; radius: number; yaw: number }[];
  glows: Glow[];
}

const c = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

export const PALETTE = {
  cyan: c(0.04, 0.85, 1.0),
  aqua: c(0.05, 1.0, 0.55),
  blue: c(0.08, 0.32, 1.0),
  violet: c(0.42, 0.14, 1.0),
  magenta: c(1.0, 0.08, 0.55),
  coral: c(1.0, 0.24, 0.09),
  amber: c(1.0, 0.55, 0.07),
  lime: c(0.45, 1.0, 0.12),
};

/** Is this inside the space kept free for whatever comes to the window? */
export function inReservedBox(x: number, z: number): boolean {
  return Math.abs(x) < 5.2 && z > -11.3;
}

export function createLayout(quality: Quality): Layout {
  const r = rng(1403);
  const low = quality === "low";
  const range = (a: number, b: number) => a + (b - a) * r();
  const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)];
  const layout: Layout = {
    anemones: [],
    fans: [[], []],
    whips: [],
    pens: [],
    worms: [],
    sponges: [],
    starfish: [],
    rocks: [],
    chimneys: [],
    arches: [],
    glows: [],
  };

  const scatter = (cx: number, cz: number, rx: number, rz: number): [number, number] => {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    return [cx + Math.cos(a) * d * rx, cz + Math.sin(a) * d * rz];
  };

  const addRock = (x: number, z: number, s: number, tall = 1, lift = 0.25) => {
    const rock: Rock = {
      x,
      z,
      y: terrainHeight(x, z) + s * tall * lift,
      sx: s * range(0.8, 1.35),
      sy: s * tall * range(0.55, 0.85),
      sz: s * range(0.8, 1.2),
      yaw: r() * Math.PI * 2,
      seed: r() * 100,
    };
    layout.rocks.push(rock);
    return rock;
  };
  const onRock = (rock: Rock) => {
    const a = r() * Math.PI * 2;
    const d = r() * 0.55;
    const x = rock.x + Math.cos(a) * d * rock.sx;
    const z = rock.z + Math.sin(a) * d * rock.sz;
    return { x, z, y: rock.y + rock.sy * Math.sqrt(1 - d * d) * 0.82 };
  };

  const plant = (
    list: Plant[],
    x: number,
    z: number,
    size: number,
    color: THREE.Color,
    y = terrainHeight(x, z),
    glow = 0.8,
    glowRadius = 0.9,
    glowLift = 0.25,
  ) => {
    list.push({ x, y, z, size, color, seed: r() * 100, yaw: r() * Math.PI * 2 });
    if (glow > 0) {
      layout.glows.push({ x, y: y + glowLift, z, color, radius: glowRadius, power: glow });
    }
  };

  // --- rocks that frame the view -------------------------------------------
  const left = addRock(-6.4, -12.6, 1.55, 1.25);
  const right = addRock(6.3, -13.4, 1.35, 1.1);
  const spire = addRock(-3.3, -19.5, 1.05, 2.4, 0.55);
  const mound = addRock(2.6, -17.2, 1.2, 0.8);
  const farLeft = addRock(-10.5, -23, 2.2, 1.9, 0.4);
  const farRight = addRock(12.5, -27, 2.6, 2.0, 0.4);
  addRock(-7.6, -8.2, 1.0, 1.1);
  addRock(7.4, -8.6, 1.15, 1.0);
  for (let i = 0; i < 5; i++) addRock(range(-22, 22), range(-48, -58), range(2.5, 5), range(1.2, 2.6), 0.4);
  for (let i = 0; i < (low ? 40 : 75); i++) {
    const x = range(-16, 16);
    const z = range(-6, -34);
    let s = Math.pow(r(), 2.2) * 0.7 + 0.08;
    if (inReservedBox(x, z)) s = Math.min(s, 0.3);
    addRock(x, z, s, 1, 0.15);
  }

  // --- low garden right below the glass (seen when you lean close) -----------
  const nearColors = [PALETTE.cyan, PALETTE.magenta, PALETTE.aqua, PALETTE.violet];
  const nearSpots: [number, number, number][] = [
    [-2.5, -8.9, 0.95], [-1.9, -9.6, 0.65], [-3.3, -9.9, 0.8], [2.2, -9.4, 0.9],
    [3.0, -8.6, 0.6], [0.7, -10.7, 0.75], [-0.8, -11.1, 0.55], [4.1, -10.2, 0.85],
    [-4.3, -7.6, 0.7], [3.9, -6.9, 0.6],
  ];
  nearSpots.forEach(([x, z, s], i) =>
    plant(layout.anemones, x, z, s, nearColors[i % nearColors.length], undefined, 0.75, 0.8),
  );
  // tufts of sea grass, several blades from one holdfast
  for (let t = 0; t < (low ? 7 : 12); t++) {
    const [cx, cz] = scatter(pick([-2.8, 2.9, 0]), -8.6, 2.2, 2.8);
    const color = pick([PALETTE.aqua, PALETTE.cyan, PALETTE.lime]);
    for (let j = 0; j < 6; j++) {
      plant(layout.whips, cx + range(-0.06, 0.06), cz + range(-0.06, 0.06), range(0.1, 0.36), color, undefined, 0, 0.5);
    }
  }
  // feathery sea pens in little colonies, each with one elder
  const penColors = [PALETTE.amber, PALETTE.coral, PALETTE.cyan, PALETTE.magenta, PALETTE.aqua];
  const colonies: [number, number, number][] = [
    [-3.5, -7.4, 4], [-1.0, -10.3, 4], [2.2, -7.9, 4], [3.6, -11.0, 4], [-4.0, -10.9, 3], [1.4, -12.6, 3],
    [-6.9, -6.6, 4], [7.0, -6.4, 4], [-8.8, -8.9, 3], [9.4, -8.2, 4],
  ];
  colonies.forEach(([cx, cz, n], i) => {
    for (let j = 0; j < n; j++) {
      const [x, z] = scatter(cx, cz, 0.8, 0.55);
      let size = j === 0 ? range(0.55, 0.75) : range(0.24, 0.46);
      if (inReservedBox(x, z)) size = Math.min(size, 0.5);
      plant(layout.pens, x, z, size, penColors[i % penColors.length], undefined, j === 0 ? 0.35 : 0, 0.6);
      layout.pens[layout.pens.length - 1].yaw = range(-0.6, 0.6);
    }
  });
  // glass sponges grow in little families
  for (let i = 0; i < 7; i++) {
    const [x, z] = scatter(pick([-3.6, 3.4]), -8.4, 1.4, 1.6);
    const color = pick([PALETTE.blue, PALETTE.cyan, PALETTE.violet]);
    const size = range(0.34, 0.5);
    plant(layout.sponges, x, z, size, color, undefined, 0.45, 0.6);
    for (let j = 0; j < 2; j++) {
      plant(layout.sponges, x + range(-0.22, 0.22), z + range(-0.14, 0.14), size * range(0.42, 0.7), color, undefined, 0, 0.5);
    }
  }
  plant(layout.worms, -3.9, -9.1, 0.55, PALETTE.coral, undefined, 0.5, 0.8);
  plant(layout.worms, 3.4, -10.4, 0.5, PALETTE.magenta, undefined, 0.5, 0.8);

  // --- starfish and pebbles right under the window ----------------------------
  for (let i = 0; i < (low ? 9 : 16); i++) {
    const x = range(-3.6, 3.6);
    const z = range(-5.3, -9.2);
    plant(layout.starfish, x, z, range(0.55, 1.25), pick([PALETTE.coral, PALETTE.amber, PALETTE.magenta, PALETTE.violet]), undefined, i % 3 === 0 ? 0.3 : 0, 0.45, 0.05);
  }
  for (let i = 0; i < (low ? 14 : 30); i++) addRock(range(-4.5, 4.5), range(-5, -9.5), range(0.035, 0.12), 1, 0.2);

  // --- the reefs on the rocks ------------------------------------------------
  const reef = (rock: Rock, colors: THREE.Color[], fans: number, anemones: number) => {
    for (let i = 0; i < fans; i++) {
      const p = onRock(rock);
      const v = i % 2;
      plant(layout.fans[v], p.x, p.z, range(0.6, 1.25) * Math.min(1.3, rock.sx), pick(colors), p.y - 0.08, 0.7, 1.4, 0.7);
      layout.fans[v][layout.fans[v].length - 1].yaw = range(-0.6, 0.6);
    }
    for (let i = 0; i < anemones; i++) {
      const p = onRock(rock);
      plant(layout.anemones, p.x, p.z, range(0.5, 1.15), pick(colors), p.y - 0.06, 0.7, 1.0);
    }
  };
  reef(left, [PALETTE.magenta, PALETTE.violet, PALETTE.coral], 7, 8);
  reef(right, [PALETTE.cyan, PALETTE.aqua, PALETTE.blue], 6, 7);
  reef(spire, [PALETTE.cyan, PALETTE.violet], 4, 5);
  reef(mound, [PALETTE.amber, PALETTE.magenta, PALETTE.coral], 4, 8);
  reef(farLeft, [PALETTE.blue, PALETTE.aqua], 4, 4);
  reef(farRight, [PALETTE.violet, PALETTE.magenta], 4, 4);

  // --- gardens on the open sand ----------------------------------------------
  const garden = (cx: number, cz: number, colors: THREE.Color[], n: number) => {
    for (let i = 0; i < n; i++) {
      const [x, z] = scatter(cx, cz, 2.6, 2.4);
      const k = r();
      if (k < 0.45) plant(layout.anemones, x, z, range(0.55, 1.3), pick(colors), undefined, 0.75, 1.0);
      else if (k < 0.75) plant(layout.sponges, x, z, range(0.35, 0.9), pick(colors), undefined, 0.6, 1.0);
      else {
        plant(layout.fans[i % 2], x, z, range(0.5, 1.0), pick(colors), undefined, 0.6, 1.2, 0.5);
      }
    }
  };
  garden(1.2, -14.2, [PALETTE.aqua, PALETTE.cyan, PALETTE.lime], 11);
  garden(-3.6, -14.8, [PALETTE.magenta, PALETTE.violet], 9);
  garden(5.0, -19, [PALETTE.coral, PALETTE.amber], 8);
  garden(-6.5, -19.5, [PALETTE.cyan, PALETTE.blue], 8);
  garden(0.2, -24, [PALETTE.violet, PALETTE.blue, PALETTE.cyan], 10);

  // --- forests of sea whips --------------------------------------------------
  const forest = (cx: number, cz: number, rx: number, n: number, h0: number, h1: number, colors: THREE.Color[]) => {
    // bushes rather than a fence: several stems share a root
    const roots = Array.from({ length: Math.ceil(n / 5) }, () => ({ at: scatter(cx, cz, rx, rx * 0.9), color: pick(colors) }));
    for (let i = 0; i < n; i++) {
      const root = roots[i % roots.length];
      const x = root.at[0] + range(-0.12, 0.12);
      const z = root.at[1] + range(-0.12, 0.12);
      let size = range(h0, h1);
      if (inReservedBox(x, z)) size = Math.min(size, 0.46);
      plant(layout.whips, x, z, size, root.color, undefined, i % 6 === 0 ? 0.35 : 0, 0.8);
    }
  };
  const k = low ? 0.55 : 1;
  forest(-7.0, -9.6, 1.3, Math.round(26 * k), 1.0, 2.9, [PALETTE.aqua, PALETTE.cyan]);
  forest(7.2, -10.4, 1.4, Math.round(28 * k), 1.0, 3.3, [PALETTE.cyan, PALETTE.lime, PALETTE.aqua]);
  forest(-5.9, -16.5, 1.7, Math.round(24 * k), 0.8, 2.6, [PALETTE.violet, PALETTE.blue]);
  forest(8.6, -17, 2.0, Math.round(20 * k), 1.2, 3.6, [PALETTE.aqua, PALETTE.blue]);
  forest(3.6, -23, 2.4, Math.round(22 * k), 0.8, 2.4, [PALETTE.magenta, PALETTE.violet]);
  forest(-1.8, -16.6, 1.0, Math.round(10 * k), 0.5, 1.4, [PALETTE.amber, PALETTE.lime]);
  forest(-11.8, -10.8, 1.6, Math.round(16 * k), 0.9, 2.7, [PALETTE.cyan, PALETTE.violet]);

  // --- a lava arch off to the left, overgrown ---------------------------------
  {
    const arch = { x: -10.6, z: -16.5, y: terrainHeight(-10.6, -16.5) - 0.2, radius: 2.5, yaw: 0.55 };
    layout.arches.push(arch);
    for (let i = 0; i < 15; i++) {
      const a = range(0.18, Math.PI - 0.18);
      const along = Math.cos(a) * arch.radius;
      const x = arch.x + Math.cos(arch.yaw) * along;
      const z = arch.z - Math.sin(arch.yaw) * along;
      const y = arch.y + Math.sin(a) * arch.radius * 1.1 + arch.radius * 0.24;
      const color = pick([PALETTE.cyan, PALETTE.aqua, PALETTE.violet, PALETTE.magenta]);
      if (i % 3 === 0) {
        plant(layout.fans[i % 2], x, z, range(0.5, 0.9), color, y - 0.1, 0.7, 1.3, 0.5);
        layout.fans[i % 2][layout.fans[i % 2].length - 1].yaw = range(-0.6, 0.6);
      } else plant(layout.anemones, x, z, range(0.5, 0.9), color, y - 0.05, 0.6, 1.0);
    }
    addRock(-13.2, -15.2, 1.0, 1.0);
    addRock(-8.1, -17.9, 0.7, 0.9);
  }
  garden(-10.4, -12.6, [PALETTE.cyan, PALETTE.lime, PALETTE.aqua], 8);
  garden(-11.5, -21, [PALETTE.magenta, PALETTE.amber], 7);
  garden(11.6, -15.5, [PALETTE.violet, PALETTE.cyan], 7);

  // --- the flanks: what you find with your face against the glass -------------
  for (const [x, z, s, color] of [
    [-9.6, -6.3, 0.95, PALETTE.violet], [10.3, -6.6, 1.1, PALETTE.cyan],
    [13.4, -11.5, 1.4, PALETTE.magenta], [-14.0, -8.6, 1.3, PALETTE.aqua],
  ] as const) {
    const rock = addRock(x, z, s, 1.15);
    const a = onRock(rock);
    plant(layout.fans[0], a.x, a.z, range(0.7, 1.0), color, a.y - 0.08, 0.8, 1.4, 0.6);
    layout.fans[0][layout.fans[0].length - 1].yaw = range(-0.6, 0.6);
    const b = onRock(rock);
    plant(layout.anemones, b.x, b.z, range(0.7, 1.1), color, b.y - 0.06, 0.8, 1.1);
    for (let i = 0; i < 4; i++) {
      addRock(x + range(-2.2, 2.2), z + range(-1.2, 1.6), range(0.1, 0.3), 1, 0.1);
    }
  }

  // --- hydrothermal chimneys with their tube worms ---------------------------
  for (const [x, z, s] of [[8.4, -21.5, 1.5], [9.7, -22.6, 1.05], [7.6, -23.2, 0.75]] as const) {
    layout.chimneys.push({ x, y: terrainHeight(x, z), z, size: s, color: PALETTE.amber, seed: r() * 100, yaw: r() * 6 });
    layout.glows.push({ x, y: terrainHeight(x, z) + s * 1.7, z, color: PALETTE.coral, radius: 1.8, power: 0.9 });
  }
  for (const [x, z, s] of [
    [7.3, -20.7, 1.0], [9.3, -20.9, 0.85], [8.1, -23.0, 0.9], [-6.0, -11.0, 0.8], [5.9, -11.8, 0.75],
    [-8.4, -13.8, 1.0], [1.9, -20.0, 0.8],
  ] as const) {
    plant(layout.worms, x, z, s, PALETTE.coral, undefined, 0.6, 1.2, s * 0.8);
  }

  // --- lonely things sprinkled far out ---------------------------------------
  for (let i = 0; i < (low ? 20 : 40); i++) {
    const x = range(-20, 20);
    const z = range(-20, -38);
    plant(
      r() < 0.5 ? layout.sponges : layout.anemones,
      x, z, range(0.5, 1.1),
      pick([PALETTE.cyan, PALETTE.aqua, PALETTE.blue, PALETTE.violet, PALETTE.magenta]),
      undefined, 0.7, 1.2,
    );
  }

  return layout;
}
