// The world beyond the window: a snowed-in village on Christmas night, seen
// with real parallax. The engine renders `scene` with the player's own camera
// into an HDR target; every value here is linear light.

import * as THREE from "three";
import { createBranch } from "./branch.ts";
import { Bin, makeUniforms } from "./common.ts";
import { createMountains } from "./mountains.ts";
import { createGlows, createSmoke, createSnow } from "./particles.ts";
import { createPond, createSkaters, pondLanterns } from "./pond.ts";
import { buildViaduct, createTrain } from "./railway.ts";
import { createSanta } from "./santa.ts";
import { createSky } from "./sky.ts";
import { Builder, solidMaterial } from "./solid.ts";
import { createTerrain } from "./terrain.ts";
import { createForest } from "./trees.ts";
import { at, box, cyl } from "./shapes.ts";
import { buildVillage } from "./village.ts";

export type OutsideWorld = {
  scene: THREE.Scene;
  /** time and dt in seconds */
  update(time: number, dt: number): void;
  dispose(): void;
};

export function createOutsideWorld(): OutsideWorld {
  const scene = new THREE.Scene();
  const bin = new Bin();
  const u = makeUniforms();

  const builder = new Builder();
  const village = buildVillage(builder);
  for (const p of pondLanterns()) {
    builder.add(cyl(0.05, 0.08, 1.2, 5), at(p.x, p.y - 0.65, p.z), { color: 0x1b130d });
    builder.add(box(0.26, 0.32, 0.26), at(p.x, p.y, p.z), { color: 0x000000, emit: [5, 2.5, 0.7] });
    village.glows.push({ x: p.x, y: p.y, z: p.z, color: [0.9, 0.47, 0.15], size: 1.6, core: 0 });
    village.lights.push({ x: p.x, y: p.y, z: p.z, r: 2.2, g: 1.05, b: 0.32, size: 2.0, reach: 8 });
  }
  buildViaduct(builder, village.glows);

  const forest = createForest(u, bin, village.lights, village.taken);
  const terrain = createTerrain(u, bin, village.lights, village.casters.concat(forest.casters));

  const buildings = new THREE.Mesh(bin.add(builder.finish(village.lights)), bin.add(solidMaterial(u, THREE.DoubleSide)));

  const train = createTrain(u, bin);
  const santa = createSanta(u, bin);

  scene.add(
    createSky(u, bin),
    createMountains(u, bin),
    terrain.mesh,
    buildings,
    ...forest.meshes,
    createPond(u, bin, village.glows),
    createSkaters(u, bin),
    train.group,
    train.steam,
    santa.group,
    santa.dust,
    createSmoke(u, bin, village.chimneys),
    createGlows(u, bin, village.glows),
    createBranch(u, bin),
    createSnow(u, bin),
  );

  let start: number | null = null;
  const update = (time: number) => {
    start ??= time;
    const t = time - start;
    u.uTime.value = t;
    train.update(t);
    santa.update(t);
  };
  update(0);
  start = null;

  return {
    scene,
    update,
    dispose() {
      bin.dispose();
      scene.clear();
    },
  };
}
