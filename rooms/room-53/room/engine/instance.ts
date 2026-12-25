// One copy of the room. The same room is shown up to three times at once:
// life size, tiny inside its own snow globe, and huge around it.

import * as THREE from "three";
import { createSleepingCat } from "../characters/cat.ts";
import { createGuestFigure } from "../characters/guest.ts";
import { CAT, HALF_D, HALF_W, HEIGHT } from "../layout.ts";
import { createBulbs, createCabinShell, createDarkSecrets, createFire, createFlames, createGlass, createGlobeGround, createWindowPane } from "./effects.ts";
import type { RoomModel } from "./model.ts";

export type Instance = {
  root: THREE.Group;
  /** Separately animated objects by name, each positioned at its pivot. */
  parts: Map<string, THREE.Group>;
  /** Things hidden when this copy is looked at from outside. */
  cutaway: THREE.Object3D[];
  pane: ReturnType<typeof createWindowPane>;
  cat: ReturnType<typeof createSleepingCat>;
  guest: ReturnType<typeof createGuestFigure>;
  glass: THREE.Mesh;
  flames: THREE.InstancedMesh[];
};

export function createInstance(model: RoomModel, lifted?: THREE.IUniform<number>): Instance {
  const root = new THREE.Group();
  const parts = new Map<string, THREE.Group>();
  const cutaway: THREE.Object3D[] = [];

  for (const part of model.parts) {
    const group = new THREE.Group();
    group.name = part.name;
    group.position.copy(part.pivot);
    for (const mesh of part.meshes) {
      const object = new THREE.Mesh(mesh.geometry, lifted ? model.liftable(mesh.material, lifted) : mesh.material);
      object.name = mesh.name;
      group.add(object);
    }
    root.add(group);
    if (part.movable) parts.set(part.name, group);
    if (part.name.startsWith("cutaway_")) cutaway.push(group);
  }

  // fairy lights (those on the beams belong to the ceiling)
  const top = model.anchors.bulbs.filter((b) => b.p[1] > 2.86);
  const rest = model.anchors.bulbs.filter((b) => b.p[1] <= 2.86);
  const topBulbs = createBulbs(top);
  root.add(topBulbs, createBulbs(rest));
  cutaway.push(topBulbs);

  const flames = [createFlames(model.anchors.flames.filter((f) => !f.electric), false)];
  root.add(flames[0]);
  // the chandelier's flames swing with it
  const chandelier = parts.get("chandelier");
  if (chandelier) {
    const electric = createFlames(model.anchors.flames.filter((f) => f.electric), true, chandelier.position.clone());
    chandelier.add(electric);
    flames.push(electric);
  }

  root.add(createFire(-HALF_W + 0.26, 0.2, -0.45));

  const pane = createWindowPane(model.envMap);
  root.add(pane.mesh);

  const secrets = createDarkSecrets();
  root.add(secrets);
  cutaway.push(secrets.getObjectByName("ceiling-stars")!);

  const cat = createSleepingCat();
  cat.object.position.set(CAT.x, 0.012, CAT.z);
  // curled towards the middle of the room, where people come from
  cat.object.rotation.y = Math.PI * 0.3;
  root.add(cat.object);
  parts.set("cat", cat.object);

  const guest = createGuestFigure();
  guest.object.visible = false;
  root.add(guest.object);

  // every copy carries its own snow globe
  const glass = createGlass(model.envMap);
  root.add(createGlobeGround(), glass);
  // seen only from outside: a little log house around the room
  root.add(createCabinShell());

  return { root, parts, cutaway, pane, cat, guest, glass, flames };
}

const local = new THREE.Vector3();

/** Removes ceiling and door-side furniture when the camera is outside. */
export function updateCutaway(instance: Instance, camera: THREE.Camera): void {
  instance.root.updateWorldMatrix(true, false);
  local.setFromMatrixPosition(camera.matrixWorld);
  instance.root.worldToLocal(local);
  const outside = Math.abs(local.x) > HALF_W + 0.05 || Math.abs(local.z) > HALF_D + 0.05 || local.y > HEIGHT;
  for (const object of instance.cutaway) object.visible = !outside;
}
