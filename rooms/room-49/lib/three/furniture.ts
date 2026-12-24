import * as THREE from "three";
import type { SuiteTextureSet } from "./textures";

export interface FurnitureHandle {
  group: THREE.Group;
  chandelierLight: THREE.PointLight;
  bedsideLightA: THREE.PointLight;
  bedsideLightB: THREE.PointLight;
  deskLampLight: THREE.PointLight;
  lampBulbMats: THREE.MeshStandardMaterial[];
  chandelierRingLights: THREE.PointLight;
  interactiveMeshes: THREE.Object3D[];
  update: (
    elapsed: number,
    dt: number,
    lightLevel: number,
    miracleIntensity: number,
    audioActive: boolean
  ) => void;
}

export function buildFurniture(textures: SuiteTextureSet): FurnitureHandle {
  const group = new THREE.Group();
  group.name = "SuiteFurniture";

  const interactiveMeshes: THREE.Object3D[] = [];
  const lampBulbMats: THREE.MeshStandardMaterial[] = [];

  const walnutMat = new THREE.MeshStandardMaterial({
    map: textures.walnutMap,
    bumpMap: textures.walnutBump,
    bumpScale: 0.02,
    roughness: 0.44,
    metalness: 0.08,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xdcb054,
    roughness: 0.24,
    metalness: 0.88,
  });

  const ivoryFabricMat = new THREE.MeshStandardMaterial({
    color: 0xf1e7d5,
    roughness: 0.88,
    metalness: 0.02,
  });

  const crimsonVelvetMat = new THREE.MeshStandardMaterial({
    color: 0x7c1822,
    roughness: 0.82,
    metalness: 0.05,
  });

  const emeraldVelvetMat = new THREE.MeshStandardMaterial({
    color: 0x194732,
    roughness: 0.82,
    metalness: 0.05,
  });

  const tartanMat = new THREE.MeshStandardMaterial({
    map: textures.tartanMap,
    roughness: 0.86,
  });

  // 1. WOVEN NORDIC-PERSIAN CRIMSON & GOLD RUG
  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(3.85, 0.018, 2.95),
    new THREE.MeshStandardMaterial({
      map: textures.rugMap,
      roughness: 0.94,
    })
  );
  rug.position.set(-0.72, 0.009, 0.12);
  rug.receiveShadow = true;
  group.add(rug);

  // 2. CARVED WALNUT FOUR-POSTER CANOPY BED (East Wall, X = +2.85, Z = +0.45, facing -X)
  const bedGroup = new THREE.Group();
  bedGroup.position.set(2.85, 0, 0.45);

  // Bed frame platform + headboard
  const bedBase = new THREE.Mesh(
    new THREE.BoxGeometry(2.15, 0.34, 1.98),
    walnutMat
  );
  bedBase.position.set(0, 0.26, 0);
  bedBase.castShadow = true;
  bedBase.receiveShadow = true;
  bedGroup.add(bedBase);

  const headboard = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 1.38, 2.02),
    walnutMat
  );
  headboard.position.set(1.06, 0.88, 0);
  headboard.castShadow = true;
  bedGroup.add(headboard);

  // Tufted velvet headboard inset
  const hbPanel = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.94, 1.72),
    crimsonVelvetMat
  );
  hbPanel.position.set(0.98, 0.92, 0);
  bedGroup.add(hbPanel);

  // Four turned walnut canopy posts
  for (const px of [-1.04, 1.04]) {
    for (const pz of [-0.96, 0.96]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052, 0.062, 2.42, 12),
        walnutMat
      );
      post.position.set(px, 1.21, pz);
      post.castShadow = true;
      bedGroup.add(post);

      const finial = new THREE.Mesh(
        new THREE.SphereGeometry(0.072, 12, 12),
        brassMat
      );
      finial.position.set(px, 2.46, pz);
      bedGroup.add(finial);
    }
  }

  // Canopy tester top frame rails
  for (const pz of [-0.96, 0.96]) {
    const railX = new THREE.Mesh(
      new THREE.BoxGeometry(2.14, 0.08, 0.08),
      walnutMat
    );
    railX.position.set(0, 2.38, pz);
    bedGroup.add(railX);
  }
  for (const px of [-1.04, 1.04]) {
    const railZ = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.08, 1.98),
      walnutMat
    );
    railZ.position.set(px, 2.38, 0);
    bedGroup.add(railZ);
  }

  // Ivory linen corner canopy drapes tied back with crimson accents
  const drapeMat = new THREE.MeshStandardMaterial({
    color: 0xf4ecdc,
    roughness: 0.9,
    transparent: true,
    opacity: 0.92,
  });
  for (const px of [-0.98, 0.98]) {
    for (const pz of [-0.9, 0.9]) {
      const drape = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.13, 2.05, 10),
        drapeMat
      );
      drape.position.set(px, 1.32, pz);
      bedGroup.add(drape);
    }
  }

  // Plush Mattress + Quilted Ivory Duvet + Tartan Throw Blanket
  const mattress = new THREE.Mesh(
    new THREE.BoxGeometry(2.02, 0.28, 1.86),
    ivoryFabricMat
  );
  mattress.position.set(0, 0.56, 0);
  mattress.receiveShadow = true;
  bedGroup.add(mattress);

  const duvet = new THREE.Mesh(
    new THREE.BoxGeometry(1.62, 0.16, 1.92),
    ivoryFabricMat
  );
  duvet.position.set(-0.22, 0.67, 0);
  duvet.castShadow = true;
  duvet.receiveShadow = true;
  bedGroup.add(duvet);

  const throwBlanket = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.19, 1.96),
    tartanMat
  );
  throwBlanket.position.set(-0.68, 0.675, 0);
  throwBlanket.castShadow = true;
  bedGroup.add(throwBlanket);

  // Plump Pillows (2 large ivory + 2 crimson velvet bolster cushions)
  for (const pz of [-0.46, 0.46]) {
    const p1 = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), ivoryFabricMat);
    p1.scale.set(0.65, 0.52, 1.25);
    p1.position.set(0.72, 0.82, pz);
    p1.rotation.z = 0.28;
    bedGroup.add(p1);

    const p2 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), crimsonVelvetMat);
    p2.scale.set(0.6, 0.55, 1.15);
    p2.position.set(0.48, 0.8, pz);
    p2.rotation.z = 0.22;
    bedGroup.add(p2);
  }

  group.add(bedGroup);

  // 3. TWIN BEDSIDE NIGHTSTANDS + PLEATED AMBER LAMPS + STEAMING COCOA MUG
  const createBedsideLamp = (x: number, y: number, z: number): THREE.PointLight => {
    const lg = new THREE.Group();
    lg.position.set(x, y, z);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.085, 0.22, 12),
      brassMat
    );
    base.position.y = 0.11;
    lg.add(base);

    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0xf7dfad,
      emissive: new THREE.Color(0xffb452),
      emissiveIntensity: 0.95,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    lampBulbMats.push(shadeMat);

    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.165, 0.21, 16, 1, true),
      shadeMat
    );
    shade.position.y = 0.31;
    lg.add(shade);

    const light = new THREE.PointLight(0xffb962, 1.4, 4.2, 1.7);
    light.position.set(0, 0.3, 0);
    lg.add(light);

    group.add(lg);
    return light;
  };

  for (const nz of [-0.95, 1.85]) {
    const stand = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.62, 0.56),
      walnutMat
    );
    stand.position.set(3.64, 0.31, nz);
    stand.castShadow = true;
    stand.receiveShadow = true;
    group.add(stand);

    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), brassMat);
    knob.position.set(3.35, 0.44, nz);
    group.add(knob);
  }

  const bedsideLightA = createBedsideLamp(3.68, 0.62, -0.98);
  const bedsideLightB = createBedsideLamp(3.68, 0.62, 1.88);

  // Steaming ceramic mug of hot cocoa + storybook on the north nightstand
  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.042, 0.1, 12),
    new THREE.MeshStandardMaterial({ color: 0x991c24, roughness: 0.35 })
  );
  mug.position.set(3.48, 0.67, -0.82);
  group.add(mug);

  const cocoaTop = new THREE.Mesh(
    new THREE.CircleGeometry(0.042, 12),
    new THREE.MeshStandardMaterial({ color: 0x3b1f12, roughness: 0.4 })
  );
  cocoaTop.rotation.x = -Math.PI / 2;
  cocoaTop.position.set(3.48, 0.716, -0.82);
  group.add(cocoaTop);

  // Animated rising cocoa steam wisps
  const steamWisps: THREE.Sprite[] = [];
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.snowflakeMap,
        color: 0xfff5e6,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      })
    );
    sp.scale.set(0.09, 0.09, 1);
    sp.position.set(3.48, 0.76 + i * 0.08, -0.82);
    group.add(sp);
    steamWisps.push(sp);
  }

  // 4. COZY VELVET WINGBACK ARMCHAIR & BRASS MUSIC BOX SIDE TABLE (near fireplace)
  const chairGroup = new THREE.Group();
  chairGroup.position.set(-1.68, 0, 2.25);
  chairGroup.rotation.y = -2.28; // Angled warmly toward fireplace & tree!

  const cSeat = new THREE.Mesh(
    new THREE.BoxGeometry(0.78, 0.22, 0.74),
    emeraldVelvetMat
  );
  cSeat.position.y = 0.44;
  cSeat.castShadow = true;
  chairGroup.add(cSeat);

  const cBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.78, 0.88, 0.18),
    emeraldVelvetMat
  );
  cBack.position.set(0, 0.88, -0.3);
  cBack.rotation.x = -0.14;
  cBack.castShadow = true;
  chairGroup.add(cBack);

  for (const sx of [-0.36, 0.36]) {
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.34, 0.72),
      emeraldVelvetMat
    );
    arm.position.set(sx, 0.62, -0.02);
    chairGroup.add(arm);

    const wing = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.48, 0.28),
      emeraldVelvetMat
    );
    wing.position.set(sx, 1.02, -0.18);
    chairGroup.add(wing);

    for (const sz of [-0.3, 0.3]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.028, 0.018, 0.34, 8),
        walnutMat
      );
      leg.position.set(sx * 0.9, 0.17, sz);
      chairGroup.add(leg);
    }
  }
  group.add(chairGroup);

  // Small turned walnut side table + INTERACTIVE BRASS MUSIC BOX / GRAMOPHONE
  const sideTable = new THREE.Group();
  sideTable.position.set(-2.32, 0, 1.82);

  const stTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.045, 20),
    walnutMat
  );
  stTop.position.y = 0.64;
  stTop.castShadow = true;
  sideTable.add(stTop);

  const stCol = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.06, 0.6, 12),
    walnutMat
  );
  stCol.position.y = 0.32;
  sideTable.add(stCol);

  const stFoot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 0.05, 16),
    walnutMat
  );
  stFoot.position.y = 0.025;
  sideTable.add(stFoot);

  // Vintage Brass Gramophone / Music Box sitting on the side table!
  const gramGroup = new THREE.Group();
  gramGroup.position.set(0, 0.665, 0);
  const gramBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.12, 0.24),
    walnutMat
  );
  gramBox.position.y = 0.06;
  gramGroup.add(gramBox);

  const gramPlatter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.095, 0.016, 18),
    new THREE.MeshStandardMaterial({ color: 0x161618, roughness: 0.25, metalness: 0.3 })
  );
  gramPlatter.position.y = 0.13;
  gramGroup.add(gramPlatter);

  const gramHorn = new THREE.Mesh(
    new THREE.ConeGeometry(0.13, 0.28, 16, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0xe3b652,
      roughness: 0.22,
      metalness: 0.9,
      side: THREE.DoubleSide,
    })
  );
  gramHorn.position.set(-0.04, 0.29, -0.04);
  gramHorn.rotation.set(0.65, 0.5, -0.35);
  gramGroup.add(gramHorn);

  const gramHit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.44, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  gramHit.position.y = 0.22;
  gramHit.userData = {
    interactiveId: "musicbox",
    label: "Brass Music Box · Click to toggle cozy room audio",
  };
  gramGroup.add(gramHit);
  interactiveMeshes.push(gramHit);

  sideTable.add(gramGroup);
  group.add(sideTable);

  // 5. ANTIQUE CONCIERGE WRITING DESK & INTERACTIVE HOTEL BOOKING LEDGER (South-East, X = +1.9, Z = +3.35)
  const deskGroup = new THREE.Group();
  deskGroup.position.set(1.92, 0, 3.35);

  const deskTop = new THREE.Mesh(
    new THREE.BoxGeometry(1.68, 0.075, 0.78),
    walnutMat
  );
  deskTop.position.y = 0.76;
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  deskGroup.add(deskTop);

  // Emerald leather desk blotter
  const blotter = new THREE.Mesh(
    new THREE.BoxGeometry(0.88, 0.012, 0.48),
    emeraldVelvetMat
  );
  blotter.position.set(0, 0.804, 0.02);
  deskGroup.add(blotter);

  // Side drawer pedestals
  for (const dx of [-0.62, 0.62]) {
    const ped = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.72, 0.68),
      walnutMat
    );
    ped.position.set(dx, 0.36, 0);
    ped.castShadow = true;
    deskGroup.add(ped);
    for (const dy of [0.22, 0.44, 0.62]) {
      const pull = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.022, 0.03),
        brassMat
      );
      pull.position.set(dx, dy, -0.35);
      deskGroup.add(pull);
    }
  }

  // Classic Emerald-Glass Banker's Desk Lamp (wired to Light Switch!)
  const bankerGroup = new THREE.Group();
  bankerGroup.position.set(-0.56, 0.8, 0.14);
  const bBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.09, 0.04, 14),
    brassMat
  );
  bBase.position.y = 0.02;
  bankerGroup.add(bBase);
  const bStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.018, 0.32, 8),
    brassMat
  );
  bStem.position.y = 0.18;
  bankerGroup.add(bStem);

  const bankerShadeMat = new THREE.MeshStandardMaterial({
    color: 0x1b7c46,
    emissive: new THREE.Color(0x28b865),
    emissiveIntensity: 0.75,
    roughness: 0.18,
    metalness: 0.15,
  });
  lampBulbMats.push(bankerShadeMat);

  const bShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.085, 0.22, 12, 1, false, 0, Math.PI),
    bankerShadeMat
  );
  bShade.rotation.z = Math.PI / 2;
  bShade.rotation.x = 0.45;
  bShade.position.set(0, 0.35, -0.02);
  bankerGroup.add(bShade);

  const deskLampLight = new THREE.PointLight(0xffcf7a, 1.35, 3.6, 1.7);
  deskLampLight.position.set(0, 0.28, -0.06);
  bankerGroup.add(deskLampLight);
  deskGroup.add(bankerGroup);

  // Interactive Open Leather Hotel Booking Ledger on the Desk!
  const ledgerGroup = new THREE.Group();
  ledgerGroup.position.set(0.04, 0.822, 0.0);
  ledgerGroup.rotation.y = Math.PI + 0.08;

  const ledgerCover = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.022, 0.36),
    crimsonVelvetMat
  );
  ledgerGroup.add(ledgerCover);

  const ledgerPages = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.33),
    new THREE.MeshStandardMaterial({
      map: textures.ledgerMap,
      roughness: 0.65,
      emissive: new THREE.Color(0x4a3820),
      emissiveIntensity: 0.25,
    })
  );
  ledgerPages.rotation.x = -Math.PI / 2;
  ledgerPages.position.y = 0.014;
  ledgerGroup.add(ledgerPages);

  // Brass fountain quill beside ledger
  const quill = new THREE.Mesh(
    new THREE.CylinderGeometry(0.004, 0.008, 0.22, 6),
    brassMat
  );
  quill.rotation.z = Math.PI / 2 - 0.15;
  quill.rotation.y = 0.4;
  quill.position.set(0.32, 0.02, 0.04);
  ledgerGroup.add(quill);

  const ledgerHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.24, 0.52),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  ledgerHit.position.y = 0.1;
  ledgerHit.userData = {
    interactiveId: "ledger",
    label: "Suite 49 Guest Ledger · Click to check availability & book stay",
  };
  ledgerGroup.add(ledgerHit);
  interactiveMeshes.push(ledgerHit);
  deskGroup.add(ledgerGroup);

  // Vintage Brass Desk Chair tucked in front of desk
  const deskChair = new THREE.Group();
  deskChair.position.set(0, 0, -0.62);
  const dcSeat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.22, 0.07, 16),
    crimsonVelvetMat
  );
  dcSeat.position.y = 0.48;
  deskChair.add(dcSeat);
  const dcBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.44, 0.42, 0.06),
    walnutMat
  );
  dcBack.position.set(0, 0.72, -0.2);
  deskChair.add(dcBack);
  for (const lx of [-0.16, 0.16]) {
    for (const lz of [-0.16, 0.16]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.014, 0.46, 8),
        walnutMat
      );
      leg.position.set(lx, 0.23, lz);
      deskChair.add(leg);
    }
  }
  deskGroup.add(deskChair);

  // Vintage Brass Rotary Hotel Phone on right side of desk
  const phoneBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.09, 0.16),
    brassMat
  );
  phoneBase.position.set(0.56, 0.84, 0.12);
  deskGroup.add(phoneBase);
  const phoneHandset = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 0.22, 10),
    brassMat
  );
  phoneHandset.rotation.z = Math.PI / 2;
  phoneHandset.position.set(0.56, 0.92, 0.12);
  deskGroup.add(phoneHandset);

  group.add(deskGroup);

  // 6. BRASS OBSERVATORY TELESCOPE BY THE BAY WINDOW (X = +1.96, Z = -3.05)
  const scopeGroup = new THREE.Group();
  scopeGroup.position.set(1.96, 0, -3.05);
  scopeGroup.rotation.y = 0.36;

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.012, 1.32, 8),
      walnutMat
    );
    leg.position.set(Math.cos(a) * 0.22, 0.62, Math.sin(a) * 0.22);
    leg.rotation.z = Math.cos(a) * 0.28;
    leg.rotation.x = -Math.sin(a) * 0.28;
    scopeGroup.add(leg);
  }
  const scopeMount = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 10), brassMat);
  scopeMount.position.y = 1.24;
  scopeGroup.add(scopeMount);

  const scopeTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.032, 0.96, 16),
    brassMat
  );
  scopeTube.rotation.x = Math.PI / 2 + 0.28;
  scopeTube.position.set(0, 1.34, -0.08);
  scopeGroup.add(scopeTube);

  const scopeHit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.38, 1.55, 10),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  scopeHit.position.y = 0.8;
  scopeHit.userData = {
    interactiveId: "telescope",
    label: "Brass Observatory Telescope · Click to admire the Alpine window view",
  };
  scopeGroup.add(scopeHit);
  interactiveMeshes.push(scopeHit);
  group.add(scopeGroup);

  // 7. GRAND FORGED-BRASS & CRYSTAL ASTROLABE CHANDELIER (Center Vaulted Ceiling)
  const chandelierPivot = new THREE.Group();
  chandelierPivot.position.set(0, 3.38, -0.25);

  // Suspension chain up to ridge beam (Y = 4.6)
  const chain = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 1.25, 8),
    brassMat
  );
  chain.position.y = 0.62;
  chandelierPivot.add(chain);

  // Outer fixed brass crown ring with 8 frosted warm globes
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.66, 0.026, 10, 36),
    brassMat
  );
  outerRing.rotation.x = Math.PI / 2;
  chandelierPivot.add(outerRing);

  const globeMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d4,
    emissive: new THREE.Color(0xffc96d),
    emissiveIntensity: 1.45,
    roughness: 0.25,
  });
  lampBulbMats.push(globeMat);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.66, 6),
      brassMat
    );
    arm.rotation.z = Math.PI / 2;
    arm.rotation.y = -a;
    arm.position.set(Math.cos(a) * 0.33, 0, Math.sin(a) * 0.33);
    chandelierPivot.add(arm);

    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.026, 0.045, 10),
      brassMat
    );
    cup.position.set(Math.cos(a) * 0.66, 0.04, Math.sin(a) * 0.66);
    chandelierPivot.add(cup);

    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 12), globeMat);
    globe.position.set(Math.cos(a) * 0.66, 0.115, Math.sin(a) * 0.66);
    chandelierPivot.add(globe);
  }

  // Three Concentric Rotating Astrolabe Celestial Rings (whirl into an orrery during Red Button miracle!)
  const astroRingA = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.018, 8, 32),
    brassMat
  );
  chandelierPivot.add(astroRingA);

  const astroRingB = new THREE.Mesh(
    new THREE.TorusGeometry(0.35, 0.015, 8, 28),
    brassMat
  );
  astroRingB.rotation.y = Math.PI / 3;
  chandelierPivot.add(astroRingB);

  const astroRingC = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.013, 8, 24),
    brassMat
  );
  astroRingC.rotation.x = Math.PI / 4;
  chandelierPivot.add(astroRingC);

  // Central faceted crystal sunburst core
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0xfff6dd,
    emissive: new THREE.Color(0xffd274),
    emissiveIntensity: 0.7,
    roughness: 0.08,
    metalness: 0.35,
  });
  const crystalCore = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.12, 0),
    crystalMat
  );
  chandelierPivot.add(crystalCore);

  // Main warm chandelier room PointLight
  const chandelierLight = new THREE.PointLight(0xffd494, 5.2, 14.5, 1.4);
  chandelierLight.position.set(0, -0.25, 0);
  chandelierPivot.add(chandelierLight);

  // Extra golden miracle shimmer light radiating from the astrolabe core
  const chandelierRingLights = new THREE.PointLight(0xffe184, 0, 12, 1.5);
  chandelierRingLights.position.set(0, -0.1, 0);
  chandelierPivot.add(chandelierRingLights);

  group.add(chandelierPivot);

  const update = (
    elapsed: number,
    dt: number,
    lightLevel: number,
    miracleIntensity: number,
    audioActive: boolean
  ) => {
    // 1. Update lamp emissive glow smoothly with Light Switch level
    lampBulbMats.forEach((mat, idx) => {
      const base = idx === lampBulbMats.length - 1 ? 1.45 : 0.9;
      mat.emissiveIntensity = base * lightLevel + miracleIntensity * 0.65;
    });

    chandelierLight.intensity = 5.2 * lightLevel;
    bedsideLightA.intensity = 1.45 * lightLevel;
    bedsideLightB.intensity = 1.45 * lightLevel;
    deskLampLight.intensity = 1.4 * lightLevel;

    // 2. Astrolabe Chandelier lowers slightly and spins into a celestial orrery during Red Button miracle!
    const targetY = 3.38 - miracleIntensity * 0.38;
    chandelierPivot.position.y += (targetY - chandelierPivot.position.y) * Math.min(1, dt * 4);
    const spinRate = 0.14 + miracleIntensity * 2.8;
    astroRingA.rotation.x += dt * spinRate * 0.85;
    astroRingA.rotation.y += dt * spinRate * 0.5;
    astroRingB.rotation.y -= dt * spinRate * 1.15;
    astroRingB.rotation.z += dt * spinRate * 0.4;
    astroRingC.rotation.x -= dt * spinRate * 1.45;
    astroRingC.rotation.z -= dt * spinRate * 0.9;
    crystalCore.rotation.y = elapsed * (0.4 + miracleIntensity * 3.0);
    crystalMat.emissiveIntensity = 0.55 * lightLevel + 0.3 + miracleIntensity * 2.6;
    chandelierRingLights.intensity = miracleIntensity * 4.5;

    // 3. Spin music box turntable gently when audio is active
    if (audioActive) {
      gramPlatter.rotation.y += dt * 1.4;
    }

    // 4. Steaming hot cocoa wisps rising softly above the nightstand mug
    steamWisps.forEach((sp, i) => {
      const phase = (elapsed * 0.38 + i * 0.25) % 1;
      sp.position.y = 0.74 + phase * 0.34;
      sp.position.x = 3.48 + Math.sin(elapsed * 1.8 + i * 1.5) * 0.025 * phase;
      const sc = 0.06 + phase * 0.11;
      sp.scale.set(sc, sc, 1);
      (sp.material as THREE.SpriteMaterial).opacity =
        Math.sin(phase * Math.PI) * 0.28;
    });
  };

  return {
    group,
    chandelierLight,
    bedsideLightA,
    bedsideLightB,
    deskLampLight,
    lampBulbMats,
    chandelierRingLights,
    interactiveMeshes,
    update,
  };
}
