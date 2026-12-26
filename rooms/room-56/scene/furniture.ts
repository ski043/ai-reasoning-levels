import * as THREE from "three";

import {
  createBalconyStoneTexture,
  createCeilingStarChartTexture,
  createCelestialArtTexture,
  createClockFaceTexture,
  createGlowSpriteTexture,
  createMarbleTexture,
  createParquetTextures,
  createPlaqueTexture,
  createRugTexture,
  createWallpaperTexture,
} from "./textures";

export type InteractiveId =
  | "light-switch"
  | "red-button"
  | "balcony-doors"
  | "booking-ledger"
  | "telescope";

export interface SuiteArchitecture {
  group: THREE.Group;
  interactables: THREE.Object3D[];
  chandelierLight: THREE.PointLight;
  chandelierFillLight: THREE.PointLight;
  chandelierBulbsMat: THREE.MeshStandardMaterial;
  sconceLights: THREE.PointLight[];
  fireplaceLight: THREE.PointLight;
  orreryLight: THREE.PointLight;
  starChartMat: THREE.MeshBasicMaterial;
  switchLeverPivot: THREE.Group;
  switchJewelMat: THREE.MeshStandardMaterial;
  redButtonCap: THREE.Mesh;
  redButtonMat: THREE.MeshStandardMaterial;
  redButtonGuardPivot: THREE.Group;
  leftDoorPivot: THREE.Group;
  rightDoorPivot: THREE.Group;
  orreryGroup: THREE.Group;
  orreryRing1: THREE.Mesh;
  orreryRing2: THREE.Mesh;
  orreryRing3: THREE.Mesh;
  clockPendulum: THREE.Group;
  clockHourHand: THREE.Group;
  clockMinuteHand: THREE.Group;
  clockSecondHand: THREE.Group;
  clockGear1: THREE.Mesh;
  clockGear2: THREE.Mesh;
  champagneCork: THREE.Mesh;
  confettiSystem: {
    points: THREE.Points;
    trigger: () => void;
    update: (dt: number) => void;
  };
  updateAnimations: (
    dt: number,
    elapsed: number,
    state: {
      lightsOn: boolean;
      doorsOpen: boolean;
      celebrating: boolean;
      celebrationTime: number;
      secondsUntilMidnight: number;
    }
  ) => void;
}

function tagInteractive(obj: THREE.Object3D, id: InteractiveId, label: string): void {
  obj.userData.interactiveId = id;
  obj.userData.interactiveLabel = label;
  obj.traverse((child) => {
    child.userData.interactiveId = id;
    child.userData.interactiveLabel = label;
  });
}

export function createSuiteArchitecture(): SuiteArchitecture {
  const group = new THREE.Group();
  const interactables: THREE.Object3D[] = [];

  // Shared high-craft PBR materials
  const parquet = createParquetTextures();
  const floorMat = new THREE.MeshStandardMaterial({
    map: parquet.map,
    bumpMap: parquet.bumpMap,
    bumpScale: 0.015,
    roughness: 0.42,
    metalness: 0.06,
  });

  const wallpaperMat = new THREE.MeshStandardMaterial({
    map: createWallpaperTexture(),
    roughness: 0.78,
    metalness: 0.08,
  });

  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0x3b2416,
    roughness: 0.46,
    metalness: 0.08,
  });

  const darkMahoganyMat = new THREE.MeshStandardMaterial({
    color: 0x2b160d,
    roughness: 0.38,
    metalness: 0.12,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9b263,
    roughness: 0.24,
    metalness: 0.88,
  });

  const antiqueBrassMat = new THREE.MeshStandardMaterial({
    color: 0xaa8745,
    roughness: 0.38,
    metalness: 0.8,
  });

  const marbleMat = new THREE.MeshStandardMaterial({
    map: createMarbleTexture(),
    roughness: 0.22,
    metalness: 0.05,
  });

  const velvetEmeraldMat = new THREE.MeshStandardMaterial({
    color: 0x104a3d,
    roughness: 0.88,
    metalness: 0.04,
  });

  const velvetCurtainMat = new THREE.MeshStandardMaterial({
    color: 0x123b38,
    roughness: 0.9,
    metalness: 0.02,
  });

  const linenCreamMat = new THREE.MeshStandardMaterial({
    color: 0xf3ece0,
    roughness: 0.92,
    metalness: 0.0,
  });

  const champagneFabricMat = new THREE.MeshStandardMaterial({
    color: 0xcab082,
    roughness: 0.76,
    metalness: 0.12,
  });

  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0x1d2333,
    roughness: 0.85,
    metalness: 0.04,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xcce4ff,
    transparent: true,
    opacity: 0.18,
    roughness: 0.06,
    metalness: 0.1,
    transmission: 0.35,
  });

  const wroughtIronMat = new THREE.MeshStandardMaterial({
    color: 0x1c2028,
    roughness: 0.42,
    metalness: 0.78,
  });

  // =========================================================================
  // 1. SUITE SHELL: FLOOR, WALLS, WAINSCOTING, COFFERED CEILING
  // =========================================================================
  const roomW = 8.8; // X: -4.4 to +4.4
  const roomD = 8.2; // Z: -4.2 to +4.0
  const roomH = 4.2;

  // Interior Parquet Floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.16, roomD), floorMat);
  floor.position.set(0, -0.08, -0.1);
  floor.receiveShadow = true;
  group.add(floor);

  // Coffered Ceiling + Moldings
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(roomW + 0.2, 0.2, roomD + 0.2), ceilingMat);
  ceiling.position.set(0, roomH + 0.1, -0.1);
  group.add(ceiling);

  // Ceiling coffer beams with brass inlay
  for (const bx of [-4.15, -1.7, 1.7, 4.15]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, roomD), walnutMat);
    beam.position.set(bx, roomH - 0.09, -0.1);
    group.add(beam);
  }
  for (const bz of [-3.95, -1.35, 1.35, 3.75]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.18, 0.26), walnutMat);
    beam.position.set(0, roomH - 0.09, bz);
    group.add(beam);
  }

  // Luminous Celestial Star-Chart projected on the central ceiling coffer (visible when lights OFF!)
  const starChartMat = new THREE.MeshBasicMaterial({
    map: createCeilingStarChartTexture(),
    transparent: true,
    opacity: 0.08,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const starChartPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), starChartMat);
  starChartPlane.rotation.x = Math.PI / 2;
  starChartPlane.position.set(0, roomH - 0.015, -0.35);
  group.add(starChartPlane);

  // Helper to add a solid wall with wainscoting and brass dado rail
  const addSolidWall = (
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    rotY: number
  ) => {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(x, y, z);
    wallGroup.rotation.y = rotY;

    const upper = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.18), wallpaperMat);
    upper.receiveShadow = true;
    wallGroup.add(upper);

    // Lower walnut wainscot
    const wainscotH = 1.08;
    const wainscot = new THREE.Mesh(
      new THREE.BoxGeometry(w, wainscotH, 0.22),
      walnutMat
    );
    wainscot.position.y = -h / 2 + wainscotH / 2;
    wallGroup.add(wainscot);

    // Brass dado rail & baseboard
    const dado = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.26), brassMat);
    dado.position.y = -h / 2 + wainscotH;
    wallGroup.add(dado);

    const crown = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, 0.26), brassMat);
    crown.position.y = h / 2 - 0.08;
    wallGroup.add(crown);

    group.add(wallGroup);
  };

  // West Wall (X = -4.4)
  addSolidWall(roomD, roomH, -4.4, roomH / 2, -0.1, Math.PI / 2);
  // East Wall (X = +4.4)
  addSolidWall(roomD, roomH, 4.4, roomH / 2, -0.1, -Math.PI / 2);
  // South Entry Wall (Z = +4.0)
  addSolidWall(roomW, roomH, 0, roomH / 2, 4.0, Math.PI);

  // Suite 56 Entry Door on South Wall (decorative)
  const entryDoor = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.45, 0.12), darkMahoganyMat);
  entryDoor.position.set(-1.3, 1.225, 3.88);
  group.add(entryDoor);
  const entryTrim = new THREE.Mesh(new THREE.BoxGeometry(1.32, 2.55, 0.08), brassMat);
  entryTrim.position.set(-1.3, 1.275, 3.9);
  group.add(entryTrim);
  const doorPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.18),
    new THREE.MeshBasicMaterial({ map: createPlaqueTexture("SUITE 56", "OBSERVATORY") })
  );
  doorPlaque.position.set(-1.3, 1.92, 3.81);
  doorPlaque.rotation.y = Math.PI;
  group.add(doorPlaque);

  // =========================================================================
  // 2. NORTH PANORAMIC WALL (Z = -4.2): FRENCH BALCONY DOORS + WINDOWS
  // =========================================================================
  // Structural piers framing the center doors (-1.35..+1.35) and flanking windows (-3.85..-1.65, +1.65..+3.85)
  const addNorthPier = (x: number, w: number) => {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(w, roomH, 0.28), walnutMat);
    pier.position.set(x, roomH / 2, -4.2);
    group.add(pier);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.08, 0.32), brassMat);
    trim.position.set(x, 1.08, -4.2);
    group.add(trim);
  };
  addNorthPier(-4.15, 0.6);
  addNorthPier(-1.5, 0.32);
  addNorthPier(1.5, 0.32);
  addNorthPier(4.15, 0.6);

  // Header beam above doors & windows (Y = 3.35..4.2)
  const northHeader = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.85, 0.28), walnutMat);
  northHeader.position.set(0, 3.775, -4.2);
  group.add(northHeader);
  const headerBrass = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.07, 0.32), brassMat);
  headerBrass.position.set(0, 3.35, -4.2);
  group.add(headerBrass);

  // Window sills under left & right panoramic windows (Y = 0..0.68)
  for (const wx of [-2.75, 2.75]) {
    const apron = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.66, 0.28), walnutMat);
    apron.position.set(wx, 0.33, -4.2);
    group.add(apron);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.07, 0.42), marbleMat);
    sill.position.set(wx, 0.68, -4.16);
    group.add(sill);

    // Panoramic window glass & subtle Art Deco brass mullions
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.15, 2.65), glassMat);
    pane.position.set(wx, 2.02, -4.2);
    group.add(pane);

    // Vertical + horizontal brass mullions
    const vMullion = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.65, 0.05), brassMat);
    vMullion.position.set(wx, 2.02, -4.2);
    group.add(vMullion);
    const hMullion = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.035, 0.05), brassMat);
    hMullion.position.set(wx, 2.65, -4.2);
    group.add(hMullion);
  }

  // Draped Velvet Curtains framing the windows & French doors
  const curtainRod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 8.2, 12),
    brassMat
  );
  curtainRod.rotation.z = Math.PI / 2;
  curtainRod.position.set(0, 3.44, -3.96);
  group.add(curtainRod);

  for (const cx of [-3.98, -1.78, 1.78, 3.98]) {
    const drape = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.18, 3.42, 12),
      velvetCurtainMat
    );
    drape.scale.set(1.05, 1, 0.52);
    drape.position.set(cx, 1.72, -3.98);
    group.add(drape);
  }

  // Animated Double French Balcony Doors (X = -1.34..+1.34, Y = 0..3.32)
  const buildFrenchDoorLeaf = (width: number, isLeft: boolean): THREE.Group => {
    const pivot = new THREE.Group();
    const dir = isLeft ? 1 : -1;
    const leaf = new THREE.Group();
    leaf.position.x = dir * (width / 2);

    // Outer brass & mahogany stiles
    const frameW = 0.09;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.14, 0.08), darkMahoganyMat);
    topRail.position.y = 3.24;
    leaf.add(topRail);

    const botRail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.42, 0.08), darkMahoganyMat);
    botRail.position.y = 0.21;
    leaf.add(botRail);

    const leftStile = new THREE.Mesh(new THREE.BoxGeometry(frameW, 3.31, 0.08), darkMahoganyMat);
    leftStile.position.set(-width / 2 + frameW / 2, 1.655, 0);
    leaf.add(leftStile);

    const rightStile = new THREE.Mesh(new THREE.BoxGeometry(frameW, 3.31, 0.08), darkMahoganyMat);
    rightStile.position.set(width / 2 - frameW / 2, 1.655, 0);
    leaf.add(rightStile);

    // Clear glass panel + brass Art Deco grid
    const doorGlass = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.16, 2.78), glassMat);
    doorGlass.position.y = 1.81;
    leaf.add(doorGlass);

    for (const gy of [1.12, 1.88, 2.64]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(width - 0.14, 0.03, 0.05), brassMat);
      bar.position.y = gy;
      leaf.add(bar);
    }
    const midV = new THREE.Mesh(new THREE.BoxGeometry(0.03, 2.78, 0.05), brassMat);
    midV.position.y = 1.81;
    leaf.add(midV);

    // Brass handle
    const handleX = isLeft ? width / 2 - 0.12 : -width / 2 + 0.12;
    const handlePlate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.11), brassMat);
    handlePlate.position.set(handleX, 1.08, 0);
    leaf.add(handlePlate);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.16), brassMat);
    lever.position.set(handleX - dir * 0.04, 1.08, 0.04);
    leaf.add(lever);

    pivot.add(leaf);
    return pivot;
  };

  const leftDoorPivot = buildFrenchDoorLeaf(1.32, true);
  leftDoorPivot.position.set(-1.34, 0, -4.2);
  tagInteractive(leftDoorPivot, "balcony-doors", "Open / Close Balcony French Doors");
  group.add(leftDoorPivot);
  interactables.push(leftDoorPivot);

  const rightDoorPivot = buildFrenchDoorLeaf(1.32, false);
  rightDoorPivot.position.set(1.34, 0, -4.2);
  tagInteractive(rightDoorPivot, "balcony-doors", "Open / Close Balcony French Doors");
  group.add(rightDoorPivot);
  interactables.push(rightDoorPivot);

  // Brass floor threshold strip leading out to the balcony
  const threshold = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.03, 0.34), antiqueBrassMat);
  threshold.position.set(0, 0.015, -4.2);
  group.add(threshold);

  // =========================================================================
  // 3. WORKING BRASS WALL LIGHT SWITCH (right pier next to French doors)
  // =========================================================================
  const lightSwitchGroup = new THREE.Group();
  lightSwitchGroup.position.set(1.5, 1.4, -4.04);

  const switchPlate = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.03), brassMat);
  lightSwitchGroup.add(switchPlate);

  const switchBezel = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.24, 0.038), darkMahoganyMat);
  lightSwitchGroup.add(switchBezel);

  // Engraved "LIGHTS" mini-label above lever
  const switchLabel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.14, 0.055),
    new THREE.MeshBasicMaterial({ map: createPlaqueTexture("LIGHTS", "SUITE 56") })
  );
  switchLabel.position.set(0, 0.085, 0.021);
  lightSwitchGroup.add(switchLabel);

  // Glowing pilot jewel (warm amber when ON, soft sapphire when OFF)
  const switchJewelMat = new THREE.MeshStandardMaterial({
    color: 0xffd26a,
    emissive: 0xffb838,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });
  const switchJewel = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 12), switchJewelMat);
  switchJewel.position.set(0, -0.085, 0.022);
  lightSwitchGroup.add(switchJewel);

  // Physical animated brass toggle lever
  const switchLeverPivot = new THREE.Group();
  switchLeverPivot.position.set(0, -0.005, 0.024);
  const leverStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.085, 10), brassMat);
  leverStem.rotation.x = Math.PI / 2;
  leverStem.position.z = 0.035;
  switchLeverPivot.add(leverStem);
  const leverTip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 12), brassMat);
  leverTip.position.z = 0.075;
  switchLeverPivot.add(leverTip);
  lightSwitchGroup.add(switchLeverPivot);

  // Invisible generous hit-box so clicking the light switch feels effortless
  const switchHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.44, 0.2),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  lightSwitchGroup.add(switchHitbox);

  tagInteractive(lightSwitchGroup, "light-switch", "Flip Light Switch (L)");
  group.add(lightSwitchGroup);
  interactables.push(lightSwitchGroup);

  // =========================================================================
  // 4. THE RED BUTTON PEDESTAL ("MIDNIGHT PROTOCOL")
  // =========================================================================
  const pedestalGroup = new THREE.Group();
  pedestalGroup.position.set(-1.72, 0, -2.9);
  pedestalGroup.rotation.y = 0.38;

  // Stepped marble & brass base
  const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.14, 16), marbleMat);
  pedBase.position.y = 0.07;
  pedestalGroup.add(pedBase);

  const pedBaseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.06, 16), brassMat);
  pedBaseRing.position.y = 0.17;
  pedestalGroup.add(pedBaseRing);

  // Fluted mahogany column
  const pedColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.78, 16), darkMahoganyMat);
  pedColumn.position.y = 0.58;
  pedestalGroup.add(pedColumn);

  // Top console housing (slanted slightly toward the guest!)
  const consoleTop = new THREE.Group();
  consoleTop.position.set(0, 1.02, 0);
  consoleTop.rotation.x = 0.22;

  const consoleBox = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.21, 0.12, 20), brassMat);
  consoleTop.add(consoleBox);

  const consoleDeck = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 20), wroughtIronMat);
  consoleDeck.position.y = 0.065;
  consoleTop.add(consoleDeck);

  // Glowing Ruby Red Button Dome
  const redButtonMat = new THREE.MeshStandardMaterial({
    color: 0xe0182d,
    emissive: 0xd9142a,
    emissiveIntensity: 1.5,
    roughness: 0.16,
    metalness: 0.12,
  });
  const redButtonCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55),
    redButtonMat
  );
  redButtonCap.position.y = 0.085;
  consoleTop.add(redButtonCap);

  // Subtle ruby glow light right above button
  const btnGlow = new THREE.PointLight(0xff2840, 1.1, 2.6, 2);
  btnGlow.position.set(0, 0.26, 0);
  consoleTop.add(btnGlow);

  // Hinged Brass Safety Ring Guard around the button
  const redButtonGuardPivot = new THREE.Group();
  redButtonGuardPivot.position.set(0, 0.09, -0.14);
  const guardRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.135, 0.014, 10, 24),
    brassMat
  );
  guardRing.rotation.x = Math.PI / 2;
  guardRing.position.set(0, 0.03, 0.14);
  redButtonGuardPivot.add(guardRing);
  consoleTop.add(redButtonGuardPivot);

  pedestalGroup.add(consoleTop);

  // Front engraved plaque
  const pedPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 0.12),
    new THREE.MeshBasicMaterial({
      map: createPlaqueTexture("MIDNIGHT", "PRESS FOR SURPRISE", "#240c10", "#ffcf7a"),
    })
  );
  pedPlaque.position.set(0, 0.72, 0.175);
  pedestalGroup.add(pedPlaque);

  const btnHitbox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.34, 1.25, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  btnHitbox.position.y = 0.65;
  pedestalGroup.add(btnHitbox);

  tagInteractive(pedestalGroup, "red-button", "Press Red Midnight Button (R)");
  group.add(pedestalGroup);
  interactables.push(pedestalGroup);

  // =========================================================================
  // 5. OPEN-AIR OBSERVATORY BALCONY (Z = -4.2 to -7.2)
  // =========================================================================
  const balconyGroup = new THREE.Group();
  const stoneTex = createBalconyStoneTexture();
  const stoneMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    roughness: 0.72,
    metalness: 0.08,
  });

  // Balcony slab
  const balcFloor = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.24, 3.1), stoneMat);
  balcFloor.position.set(0, -0.12, -5.72);
  balcFloor.receiveShadow = true;
  balconyGroup.add(balcFloor);

  // Stone perimeter curb
  const curbNorth = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.16, 0.22), stoneMat);
  curbNorth.position.set(0, 0.08, -7.16);
  balconyGroup.add(curbNorth);

  for (const sx of [-4.19, 4.19]) {
    const sideCurb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 3.0), stoneMat);
    sideCurb.position.set(sx, 0.08, -5.7);
    balconyGroup.add(sideCurb);
  }

  // Ornate Wrought-Iron & Brass Handrail Balustrade (height 1.06m)
  const addBalustradeRun = (x1: number, z1: number, x2: number, z2: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);

    const run = new THREE.Group();
    run.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
    run.rotation.y = angle;

    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.055, len), brassMat);
    topRail.position.y = 1.06;
    run.add(topRail);

    const subRail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, len), wroughtIronMat);
    subRail.position.y = 0.94;
    run.add(subRail);

    const count = Math.max(4, Math.floor(len / 0.22));
    for (let i = 0; i <= count; i++) {
      const bz = -len / 2 + (len * i) / count;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.94, 6), wroughtIronMat);
      bar.position.set(0, 0.52, bz);
      run.add(bar);

      // Art Deco brass diamond accent every 3rd baluster
      if (i % 3 === 1) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.009, 6, 8), antiqueBrassMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.set(0, 0.72, bz);
        run.add(ring);
      }
    }
    balconyGroup.add(run);
  };

  addBalustradeRun(-4.18, -7.16, 4.18, -7.16);
  addBalustradeRun(-4.18, -4.2, -4.18, -7.16);
  addBalustradeRun(4.18, -4.2, 4.18, -7.16);

  // Corner Stone Piers with Warm Glowing Brass Lanterns
  const lanternBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffefc6,
    emissive: 0xffbe55,
    emissiveIntensity: 2.2,
  });
  for (const px of [-4.16, 4.16]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.15, 0.38), stoneMat);
    pier.position.set(px, 0.575, -7.14);
    balconyGroup.add(pier);

    const lanternGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, 0.26, 8), lanternBulbMat);
    lanternGlass.position.set(px, 1.32, -7.14);
    balconyGroup.add(lanternGlass);

    const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.12, 8), brassMat);
    lanternCap.position.set(px, 1.5, -7.14);
    balconyGroup.add(lanternCap);

    const pLight = new THREE.PointLight(0xffbd63, 2.2, 7.5, 1.8);
    pLight.position.set(px, 1.38, -7.0);
    balconyGroup.add(pLight);
  }

  // Balcony Bistro Table, Two Chairs & Storm Lantern (left side of balcony)
  const bistroGroup = new THREE.Group();
  bistroGroup.position.set(-2.45, 0, -5.85);
  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 24), marbleMat);
  tableTop.position.y = 0.74;
  bistroGroup.add(tableTop);
  const tableRim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.015, 8, 24), brassMat);
  tableRim.rotation.x = Math.PI / 2;
  tableRim.position.y = 0.74;
  bistroGroup.add(tableRim);
  const tableStem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.72, 10), wroughtIronMat);
  tableStem.position.y = 0.36;
  bistroGroup.add(tableStem);
  const tableFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.04, 16), wroughtIronMat);
  tableFoot.position.y = 0.02;
  bistroGroup.add(tableFoot);

  // Glowing storm lantern on bistro table
  const stormGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 10), lanternBulbMat);
  stormGlow.position.set(0, 0.86, 0);
  bistroGroup.add(stormGlow);
  const stormTop = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.07, 10), brassMat);
  stormTop.position.set(0, 0.98, 0);
  bistroGroup.add(stormTop);

  // Two bistro chairs
  for (const [cx, cz, ry] of [
    [-0.7, 0.15, 1.3],
    [0.68, -0.15, -1.7],
  ]) {
    const chair = new THREE.Group();
    chair.position.set(cx, 0, cz);
    chair.rotation.y = ry;
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.035, 16), velvetEmeraldMat);
    seat.position.y = 0.45;
    chair.add(seat);
    for (const [lx, lz] of [
      [-0.16, -0.16],
      [0.16, -0.16],
      [-0.16, 0.16],
      [0.16, 0.16],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 6), wroughtIronMat);
      leg.position.set(lx, 0.225, lz);
      chair.add(leg);
    }
    const back = new THREE.Mesh(
      new THREE.TorusGeometry(0.21, 0.015, 8, 16, Math.PI),
      wroughtIronMat
    );
    back.position.set(0, 0.68, -0.18);
    chair.add(back);
    bistroGroup.add(chair);
  }
  balconyGroup.add(bistroGroup);

  // Frosted Evergreen Planters on the right side of balcony
  for (const [ux, uz] of [
    [2.7, -6.55],
    [3.45, -5.05],
  ]) {
    const urn = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.18, 0.48, 14), stoneMat);
    urn.position.set(ux, 0.24, uz);
    balconyGroup.add(urn);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x1c4234, roughness: 0.9 });
    const tree1 = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.85, 10), treeMat);
    tree1.position.set(ux, 0.86, uz);
    balconyGroup.add(tree1);
    const tree2 = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.65, 10), treeMat);
    tree2.position.set(ux, 1.24, uz);
    balconyGroup.add(tree2);
  }

  // Inlaid brass compass rose on the balcony stone floor
  const compassRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.62, 32), brassMat);
  compassRing.rotation.x = -Math.PI / 2;
  compassRing.position.set(0, 0.012, -5.75);
  balconyGroup.add(compassRing);

  group.add(balconyGroup);

  // =========================================================================
  // 6. TIERED ART DECO CHANDELIER + CELESTIAL GOLDEN ORRERY (RED BUTTON)
  // =========================================================================
  const chandelierGroup = new THREE.Group();
  chandelierGroup.position.set(0, roomH, -0.35);

  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.18, 0.12, 16), brassMat);
  canopy.position.y = -0.06;
  chandelierGroup.add(canopy);

  const downRod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.68, 10), brassMat);
  downRod.position.y = -0.4;
  chandelierGroup.add(downRod);

  const chandelierBulbsMat = new THREE.MeshStandardMaterial({
    color: 0xfff5dc,
    emissive: 0xffcf7a,
    emissiveIntensity: 2.0,
    roughness: 0.25,
  });

  // Two concentric Art Deco brass tiers with opal glass cylinders
  const tiers = [
    { y: -0.78, r: 0.72, count: 10, bulbH: 0.26 },
    { y: -1.02, r: 0.44, count: 6, bulbH: 0.22 },
  ];
  for (const t of tiers) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(t.r, 0.026, 10, 32), brassMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = t.y;
    chandelierGroup.add(ring);

    for (let i = 0; i < t.count; i++) {
      const a = (i / t.count) * Math.PI * 2;
      const bulb = new THREE.Mesh(
        new THREE.CylinderGeometry(0.048, 0.036, t.bulbH, 10),
        chandelierBulbsMat
      );
      bulb.position.set(Math.cos(a) * t.r, t.y + 0.03, Math.sin(a) * t.r);
      chandelierGroup.add(bulb);
    }
  }

  // Primary chandelier lights (toggled by wall light switch!)
  const chandelierLight = new THREE.PointLight(0xffdfb0, 26, 18, 1.55);
  chandelierLight.position.set(0, -1.15, 0);
  chandelierGroup.add(chandelierLight);

  const chandelierFillLight = new THREE.PointLight(0xffead0, 10, 16, 1.4);
  chandelierFillLight.position.set(0, -2.0, 0.6);
  chandelierGroup.add(chandelierFillLight);

  // Descending Celestial Golden Orrery Rings (awakens during Red Button Midnight Surprise!)
  const orreryGroup = new THREE.Group();
  orreryGroup.position.set(0, -1.12, 0);

  const orreryRingMat = new THREE.MeshStandardMaterial({
    color: 0xffdc80,
    emissive: 0xffb830,
    emissiveIntensity: 0.25,
    metalness: 0.92,
    roughness: 0.15,
  });
  const orreryRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.015, 10, 36), orreryRingMat);
  const orreryRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.013, 10, 32), orreryRingMat);
  const orreryRing3 = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.012, 10, 28), orreryRingMat);
  orreryRing2.rotation.x = Math.PI / 3;
  orreryRing3.rotation.y = Math.PI / 3;
  orreryGroup.add(orreryRing1, orreryRing2, orreryRing3);

  const orreryCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.09, 1),
    new THREE.MeshStandardMaterial({
      color: 0xfff6d4,
      emissive: 0xffc845,
      emissiveIntensity: 1.4,
    })
  );
  orreryGroup.add(orreryCore);

  const orreryLight = new THREE.PointLight(0xffcf5a, 0, 18, 1.4);
  orreryGroup.add(orreryLight);

  chandelierGroup.add(orreryGroup);
  group.add(chandelierGroup);

  // =========================================================================
  // 7. VEINED MARBLE FIREPLACE WITH ANIMATED VOLUMETRIC FIRE (East Wall)
  // =========================================================================
  const fireplaceGroup = new THREE.Group();
  fireplaceGroup.position.set(4.12, 0, -0.8);
  fireplaceGroup.rotation.y = -Math.PI / 2;

  // Hearth slab
  const hearth = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.1, 0.72), marbleMat);
  hearth.position.set(0, 0.05, 0.12);
  fireplaceGroup.add(hearth);

  // Surround piers + header
  for (const sx of [-0.84, 0.84]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.38, 0.44), marbleMat);
    leg.position.set(sx, 0.74, -0.02);
    fireplaceGroup.add(leg);
  }
  const mantelTop = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.18, 0.56), marbleMat);
  mantelTop.position.set(0, 1.48, 0.02);
  fireplaceGroup.add(mantelTop);
  const mantelBrass = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.04, 0.48), brassMat);
  mantelBrass.position.set(0, 1.37, 0.02);
  fireplaceGroup.add(mantelBrass);

  // Dark firebox recess
  const firebox = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 1.15, 0.34),
    new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 0.95 })
  );
  firebox.position.set(0, 0.65, -0.14);
  fireplaceGroup.add(firebox);

  // Charred logs & glowing ember bed
  const logMat = new THREE.MeshStandardMaterial({ color: 0x26160e, roughness: 0.95 });
  for (const [lx, ly, lz, rz] of [
    [-0.18, 0.22, -0.04, 0.28],
    [0.18, 0.22, -0.02, -0.32],
    [0, 0.28, -0.08, 0.05],
  ]) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.58, 8), logMat);
    log.rotation.z = Math.PI / 2 + rz;
    log.position.set(lx, ly, lz);
    fireplaceGroup.add(log);
  }

  const emberMat = new THREE.MeshBasicMaterial({ color: 0xff5a18 });
  const embers = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.09, 0.24), emberMat);
  embers.position.set(0, 0.14, -0.04);
  fireplaceGroup.add(embers);

  // Multi-tongue animated flame meshes
  const flames: THREE.Mesh[] = [];
  const flameSpecs = [
    { x: -0.22, h: 0.44, r: 0.11, col: 0xff6b1a },
    { x: 0.0, h: 0.58, r: 0.14, col: 0xff9d24 },
    { x: 0.22, h: 0.42, r: 0.11, col: 0xff7018 },
    { x: -0.08, h: 0.36, r: 0.09, col: 0xffd15c },
    { x: 0.1, h: 0.34, r: 0.08, col: 0xffe07d },
  ];
  for (const f of flameSpecs) {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(f.r, f.h, 8),
      new THREE.MeshBasicMaterial({
        color: f.col,
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    cone.position.set(f.x, 0.24 + f.h / 2, -0.04);
    fireplaceGroup.add(cone);
    flames.push(cone);
  }

  // Warm flickering hearth light!
  const fireplaceLight = new THREE.PointLight(0xff8a36, 11.5, 11, 1.6);
  fireplaceLight.position.set(0, 0.7, 0.55);
  fireplaceGroup.add(fireplaceLight);

  // Grand Art Deco Sunburst Mirror above Fireplace Mantel
  const mirrorDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.56, 32),
    new THREE.MeshStandardMaterial({ color: 0x8ea2ba, metalness: 0.96, roughness: 0.06 })
  );
  mirrorDisc.position.set(0, 2.48, -0.15);
  fireplaceGroup.add(mirrorDisc);

  const mirrorRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.032, 10, 32), brassMat);
  mirrorRing.position.set(0, 2.48, -0.14);
  fireplaceGroup.add(mirrorRing);

  for (let r = 0; r < 24; r++) {
    const a = (r / 24) * Math.PI * 2;
    const rayLen = r % 2 === 0 ? 0.32 : 0.2;
    const ray = new THREE.Mesh(new THREE.BoxGeometry(0.018, rayLen, 0.02), brassMat);
    ray.position.set(
      Math.cos(a) * (0.62 + rayLen / 2),
      2.48 + Math.sin(a) * (0.62 + rayLen / 2),
      -0.15
    );
    ray.rotation.z = a - Math.PI / 2;
    fireplaceGroup.add(ray);
  }

  // Brass candlesticks on mantel
  for (const cx of [-0.78, 0.78]) {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.055, 0.28, 10), brassMat);
    stick.position.set(cx, 1.71, 0.04);
    fireplaceGroup.add(stick);
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.18, 8), linenCreamMat);
    candle.position.set(cx, 1.93, 0.04);
    fireplaceGroup.add(candle);
    const cFlame = new THREE.Mesh(
      new THREE.SphereGeometry(0.02, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffd369 })
    );
    cFlame.scale.set(0.7, 1.5, 0.7);
    cFlame.position.set(cx, 2.04, 0.04);
    fireplaceGroup.add(cFlame);
  }

  group.add(fireplaceGroup);

  // =========================================================================
  // 8. GRAND ASTRONOMICAL TALLCASE COUNTDOWN CLOCK (West-North Corner)
  // =========================================================================
  const clockGroup = new THREE.Group();
  clockGroup.position.set(-3.82, 0, -2.05);
  clockGroup.rotation.y = Math.PI / 2 - 0.32;

  const clockBase = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.62, 0.44), darkMahoganyMat);
  clockBase.position.y = 0.31;
  clockGroup.add(clockBase);

  const clockTrunk = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.38, 0.36), darkMahoganyMat);
  clockTrunk.position.y = 1.31;
  clockGroup.add(clockTrunk);

  // Glass window showing brass pendulum & spinning horological gears
  const clockWindow = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 1.1), glassMat);
  clockWindow.position.set(0, 1.31, 0.185);
  clockGroup.add(clockWindow);

  const clockPendulum = new THREE.Group();
  clockPendulum.position.set(0, 1.82, 0.16);
  const pendRod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.85, 6), brassMat);
  pendRod.position.y = -0.425;
  clockPendulum.add(pendRod);
  const pendBob = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.03, 20), brassMat);
  pendBob.rotation.x = Math.PI / 2;
  pendBob.position.y = -0.84;
  clockPendulum.add(pendBob);
  clockGroup.add(clockPendulum);

  // Visible interlocking brass gears
  const clockGear1 = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.02, 6, 12), brassMat);
  clockGear1.position.set(-0.08, 1.62, 0.17);
  clockGroup.add(clockGear1);
  const clockGear2 = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.018, 6, 10), antiqueBrassMat);
  clockGear2.position.set(0.09, 1.54, 0.17);
  clockGroup.add(clockGear2);

  // Clock hood & illuminated astronomical dial
  const clockHood = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.72, 0.42), darkMahoganyMat);
  clockHood.position.y = 2.34;
  clockGroup.add(clockHood);
  const clockArch = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.38, 0.42, 20, 1, false, 0, Math.PI),
    brassMat
  );
  clockArch.rotation.z = Math.PI / 2;
  clockArch.rotation.y = Math.PI / 2;
  clockArch.position.y = 2.7;
  clockGroup.add(clockArch);

  const dial = new THREE.Mesh(
    new THREE.CircleGeometry(0.28, 32),
    new THREE.MeshBasicMaterial({ map: createClockFaceTexture() })
  );
  dial.position.set(0, 2.34, 0.215);
  clockGroup.add(dial);

  const clockHourHand = new THREE.Group();
  clockHourHand.position.set(0, 2.34, 0.222);
  const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.14, 0.008), wroughtIronMat);
  hBar.position.y = 0.06;
  clockHourHand.add(hBar);
  clockGroup.add(clockHourHand);

  const clockMinuteHand = new THREE.Group();
  clockMinuteHand.position.set(0, 2.34, 0.226);
  const mBar = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.21, 0.008), wroughtIronMat);
  mBar.position.y = 0.095;
  clockMinuteHand.add(mBar);
  clockGroup.add(clockMinuteHand);

  const clockSecondHand = new THREE.Group();
  clockSecondHand.position.set(0, 2.34, 0.23);
  const sBar = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.23, 0.006), redButtonMat);
  sBar.position.y = 0.1;
  clockSecondHand.add(sBar);
  clockGroup.add(clockSecondHand);

  group.add(clockGroup);

  // =========================================================================
  // 9. KING VELVET CANOPY BED + NIGHTSTANDS + ARTWORK (West Wall)
  // =========================================================================
  const bedGroup = new THREE.Group();
  bedGroup.position.set(-3.0, 0, 0.85);
  bedGroup.rotation.y = Math.PI / 2;

  // Bed frame
  const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.36, 2.26), walnutMat);
  bedFrame.position.y = 0.24;
  bedGroup.add(bedFrame);

  // Mattress & crisp layered ivory duvet
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.32, 2.12), linenCreamMat);
  mattress.position.y = 0.56;
  bedGroup.add(mattress);

  // Folded champagne throw blanket across foot of bed
  const throwBlanket = new THREE.Mesh(
    new THREE.BoxGeometry(2.02, 0.34, 0.72),
    champagneFabricMat
  );
  throwBlanket.position.set(0, 0.565, 0.65);
  bedGroup.add(throwBlanket);

  // Channeled emerald velvet Art Deco headboard with brass arch trim
  const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.56, 0.16), velvetEmeraldMat);
  headboard.position.set(0, 1.12, -1.16);
  bedGroup.add(headboard);
  const headBrass = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.055, 0.19), brassMat);
  headBrass.position.set(0, 1.9, -1.16);
  bedGroup.add(headBrass);

  // Four plump pillows
  for (const [px, pz, mat] of [
    [-0.48, -0.82, linenCreamMat],
    [0.48, -0.82, linenCreamMat],
    [-0.42, -0.58, velvetEmeraldMat],
    [0.42, -0.58, champagneFabricMat],
  ] as const) {
    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.36), mat);
    pillow.position.set(px, 0.8, pz);
    pillow.rotation.x = -0.22;
    bedGroup.add(pillow);
  }

  // Twin walnut nightstands & warm glowing Art Deco opal lamps
  const sconceLights: THREE.PointLight[] = [];
  const lampShadeMat = new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: 0xffb958,
    emissiveIntensity: 1.55,
    roughness: 0.35,
  });

  for (const nx of [-1.45, 1.45]) {
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.48), walnutMat);
    stand.position.set(nx, 0.31, -0.92);
    bedGroup.add(stand);

    const standTop = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.035, 0.5), marbleMat);
    standTop.position.set(nx, 0.635, -0.92);
    bedGroup.add(standTop);

    const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.075, 0.32, 12), brassMat);
    lampStem.position.set(nx, 0.81, -0.92);
    bedGroup.add(lampStem);

    const shade = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), lampShadeMat);
    shade.position.set(nx, 1.02, -0.92);
    bedGroup.add(shade);

    const l = new THREE.PointLight(0xffb964, 4.2, 6.5, 1.8);
    l.position.set(nx, 1.05, -0.78);
    bedGroup.add(l);
    sconceLights.push(l);
  }

  // Framed Astronomical Star-Map Artwork hanging above headboard
  const artFrame = new THREE.Mesh(new THREE.BoxGeometry(1.66, 1.06, 0.06), brassMat);
  artFrame.position.set(0, 2.75, -1.27);
  bedGroup.add(artFrame);
  const artCanvas = new THREE.Mesh(
    new THREE.PlaneGeometry(1.54, 0.94),
    new THREE.MeshBasicMaterial({ map: createCelestialArtTexture() })
  );
  artCanvas.position.set(0, 2.75, -1.235);
  bedGroup.add(artCanvas);

  group.add(bedGroup);

  // =========================================================================
  // 10. LOUNGE AREA: ART DECO RUG, VELVET SOFA, MARBLE COFFEE TABLE & CHAMPAGNE
  // =========================================================================
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 2.55),
    new THREE.MeshStandardMaterial({ map: createRugTexture(), roughness: 0.94 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0.85, 0.008, -0.35);
  group.add(rug);

  // Curved Emerald Velvet Sofa facing North-East toward the Fireplace & Window View
  const sofaGroup = new THREE.Group();
  sofaGroup.position.set(0.85, 0, 0.65);
  sofaGroup.rotation.y = Math.PI; // Faces -Z (toward balcony & skyline!)

  const sofaSeat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.34, 0.88), velvetEmeraldMat);
  sofaSeat.position.y = 0.34;
  sofaGroup.add(sofaSeat);
  const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.56, 0.2), velvetEmeraldMat);
  sofaBack.position.set(0, 0.66, -0.36);
  sofaGroup.add(sofaBack);
  for (const ax of [-0.98, 0.98]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.44, 0.88), velvetEmeraldMat);
    arm.position.set(ax, 0.52, 0);
    sofaGroup.add(arm);
  }
  for (const [lx, lz] of [
    [-0.92, -0.34],
    [0.92, -0.34],
    [-0.92, 0.34],
    [0.92, 0.34],
  ]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.012, 0.18, 8), brassMat);
    leg.position.set(lx, 0.09, lz);
    sofaGroup.add(leg);
  }
  // Champagne throw cushions on sofa
  for (const cx of [-0.66, 0.66]) {
    const cush = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 0.14), champagneFabricMat);
    cush.position.set(cx, 0.64, -0.18);
    cush.rotation.z = cx < 0 ? 0.18 : -0.18;
    sofaGroup.add(cush);
  }
  group.add(sofaGroup);

  // Oval Marble & Brass Coffee Table with Champagne Ice Bucket & Two Flutes
  const coffeeGroup = new THREE.Group();
  coffeeGroup.position.set(0.85, 0, -0.58);

  const coffeeTop = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.05, 32), marbleMat);
  coffeeTop.scale.set(1.3, 1, 0.78);
  coffeeTop.position.y = 0.46;
  coffeeGroup.add(coffeeTop);

  const coffeeTrim = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.016, 8, 32), brassMat);
  coffeeTrim.rotation.x = Math.PI / 2;
  coffeeTrim.scale.set(1.3, 0.78, 1);
  coffeeTrim.position.y = 0.46;
  coffeeGroup.add(coffeeTrim);

  for (const [lx, lz] of [
    [-0.55, -0.28],
    [0.55, -0.28],
    [-0.55, 0.28],
    [0.55, 0.28],
  ]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.45, 8), brassMat);
    leg.position.set(lx, 0.225, lz);
    coffeeGroup.add(leg);
  }

  // Silver Champagne Ice Bucket + Chilled Bottle + Launchable Cork!
  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xdce2ea,
    metalness: 0.94,
    roughness: 0.14,
  });
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.088, 0.22, 18), silverMat);
  bucket.position.set(-0.22, 0.59, 0);
  coffeeGroup.add(bucket);

  const bottleMat = new THREE.MeshStandardMaterial({
    color: 0x163822,
    roughness: 0.12,
    metalness: 0.2,
  });
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.044, 0.28, 12), bottleMat);
  bottle.position.set(-0.21, 0.68, 0);
  bottle.rotation.z = -0.18;
  coffeeGroup.add(bottle);

  const foilNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.032, 0.12, 10), brassMat);
  foilNeck.position.set(-0.18, 0.85, 0);
  foilNeck.rotation.z = -0.18;
  coffeeGroup.add(foilNeck);

  const champagneCork = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.013, 0.045, 10),
    new THREE.MeshStandardMaterial({ color: 0xc29563, roughness: 0.85 })
  );
  champagneCork.position.set(-0.17, 0.92, 0);
  coffeeGroup.add(champagneCork);

  // Two crystal champagne flutes
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0xfff5d6,
    transparent: true,
    opacity: 0.55,
    roughness: 0.06,
    metalness: 0.1,
  });
  for (const [fx, fz] of [
    [0.18, 0.1],
    [0.34, -0.06],
  ]) {
    const fluteFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.008, 12), crystalMat);
    fluteFoot.position.set(fx, 0.49, fz);
    coffeeGroup.add(fluteFoot);
    const fluteStem = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.09, 8), crystalMat);
    fluteStem.position.set(fx, 0.54, fz);
    coffeeGroup.add(fluteStem);
    const fluteBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.01, 0.12, 12), crystalMat);
    fluteBowl.position.set(fx, 0.64, fz);
    coffeeGroup.add(fluteBowl);
  }

  group.add(coffeeGroup);

  // =========================================================================
  // 11. CONCIERGE WRITING DESK & INTERACTIVE "ROOM 56 GUEST LEDGER"
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(3.48, 0, 2.15);
  deskGroup.rotation.y = -Math.PI / 2;

  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.07, 0.74), walnutMat);
  deskTop.position.y = 0.76;
  deskGroup.add(deskTop);

  for (const dx of [-0.62, 0.62]) {
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.74, 0.64), darkMahoganyMat);
    pedestal.position.set(dx, 0.37, 0);
    deskGroup.add(pedestal);
  }

  // Open Gilded Leather "ROOM 56 GUEST LEDGER" (clicking opens the Booking System!)
  const ledgerCover = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.025, 0.32),
    new THREE.MeshStandardMaterial({ color: 0x5c1824, roughness: 0.6 })
  );
  ledgerCover.position.set(-0.04, 0.808, 0.05);
  deskGroup.add(ledgerCover);

  const ledgerPages = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.28),
    new THREE.MeshBasicMaterial({
      map: createPlaqueTexture("GUEST LEDGER", "BOOK SUITE 56", "#f4ead3", "#2b1d12"),
    })
  );
  ledgerPages.rotation.x = -Math.PI / 2;
  ledgerPages.position.set(-0.04, 0.822, 0.05);
  deskGroup.add(ledgerPages);

  // Classic Emerald Glass Banker's Lamp
  const bankerBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.03, 14), brassMat);
  bankerBase.position.set(0.44, 0.81, -0.14);
  deskGroup.add(bankerBase);
  const bankerArm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 8), brassMat);
  bankerArm.position.set(0.44, 0.98, -0.14);
  deskGroup.add(bankerArm);
  const bankerShade = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.09, 0.13),
    new THREE.MeshStandardMaterial({
      color: 0x168052,
      emissive: 0x1aa866,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    })
  );
  bankerShade.position.set(0.44, 1.15, -0.11);
  deskGroup.add(bankerShade);

  const deskLight = new THREE.PointLight(0xffd78a, 3.8, 4.5, 1.9);
  deskLight.position.set(0.32, 1.05, 0.0);
  deskGroup.add(deskLight);
  sconceLights.push(deskLight);

  // Desk chair
  const deskChair = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.46, 0.48), velvetEmeraldMat);
  deskChair.position.set(0, 0.42, 0.62);
  deskGroup.add(deskChair);

  tagInteractive(deskGroup, "booking-ledger", "Open Suite 56 Booking Ledger (B)");
  group.add(deskGroup);
  interactables.push(deskGroup);

  // =========================================================================
  // 12. VINTAGE BRASS OBSERVATORY TELESCOPE (Near West Panoramic Window)
  // =========================================================================
  const telescopeGroup = new THREE.Group();
  telescopeGroup.position.set(-2.78, 0, -3.15);
  telescopeGroup.rotation.y = -0.24; // Aimed right toward the Countdown Tower!

  // Mahogany tripod legs
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.012, 1.24, 8), darkMahoganyMat);
    leg.position.set(Math.cos(a) * 0.24, 0.58, Math.sin(a) * 0.24);
    leg.rotation.z = Math.cos(a) * 0.34;
    leg.rotation.x = -Math.sin(a) * 0.34;
    telescopeGroup.add(leg);
  }

  const mountHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.14, 12), brassMat);
  mountHub.position.y = 1.18;
  telescopeGroup.add(mountHub);

  // Brass refractor tube
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.036, 1.18, 16), brassMat);
  tube.rotation.x = Math.PI / 2 - 0.18;
  tube.position.set(0, 1.32, -0.05);
  telescopeGroup.add(tube);

  const lensRing = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.01, 8, 18), antiqueBrassMat);
  lensRing.position.set(0, 1.43, -0.63);
  telescopeGroup.add(lensRing);

  const scopeHitbox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.38, 1.55, 10),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  scopeHitbox.position.y = 0.8;
  telescopeGroup.add(scopeHitbox);

  tagInteractive(telescopeGroup, "telescope", "Peek Through Observatory Telescope");
  group.add(telescopeGroup);
  interactables.push(telescopeGroup);

  // =========================================================================
  // 13. INDOOR GOLDEN CONFETTI SHOWER (Triggered by the Red Button!)
  // =========================================================================
  const confettiCount = 280;
  const confPos = new Float32Array(confettiCount * 3);
  const confCol = new Float32Array(confettiCount * 3);
  const confVel = new Float32Array(confettiCount * 3);
  const confPalette = [
    new THREE.Color(0xffd764),
    new THREE.Color(0xfff4c4),
    new THREE.Color(0xff5b77),
    new THREE.Color(0x70d6ff),
    new THREE.Color(0x63f5b2),
  ];

  for (let i = 0; i < confettiCount; i++) {
    confPos[i * 3] = 0;
    confPos[i * 3 + 1] = -20; // Hidden below floor until triggered
    confPos[i * 3 + 2] = 0;
    const c = confPalette[i % confPalette.length];
    confCol[i * 3] = c.r;
    confCol[i * 3 + 1] = c.g;
    confCol[i * 3 + 2] = c.b;
  }

  const confGeo = new THREE.BufferGeometry();
  confGeo.setAttribute("position", new THREE.BufferAttribute(confPos, 3));
  confGeo.setAttribute("color", new THREE.BufferAttribute(confCol, 3));
  const confMat = new THREE.PointsMaterial({
    size: 0.14,
    map: createGlowSpriteTexture(),
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const confPoints = new THREE.Points(confGeo, confMat);
  group.add(confPoints);

  let confettiAge = 999;
  const confettiSystem = {
    points: confPoints,
    trigger: () => {
      confettiAge = 0;
      confMat.opacity = 1;
      const pAttr = confGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < confettiCount; i++) {
        pAttr.setXYZ(
          i,
          (Math.random() - 0.5) * 6.8,
          3.4 + Math.random() * 0.9,
          -0.6 + (Math.random() - 0.5) * 5.8
        );
        confVel[i * 3] = (Math.random() - 0.5) * 0.65;
        confVel[i * 3 + 1] = -(0.5 + Math.random() * 0.6);
        confVel[i * 3 + 2] = (Math.random() - 0.5) * 0.65;
      }
      pAttr.needsUpdate = true;
    },
    update: (dt: number) => {
      if (confettiAge > 11) return;
      confettiAge += dt;
      const pAttr = confGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < confettiCount; i++) {
        const y = pAttr.getY(i);
        if (y > 0.03) {
          pAttr.setXYZ(
            i,
            pAttr.getX(i) + (confVel[i * 3] + Math.sin(confettiAge * 3 + i) * 0.25) * dt,
            Math.max(0.03, y + confVel[i * 3 + 1] * dt),
            pAttr.getZ(i) + (confVel[i * 3 + 2] + Math.cos(confettiAge * 2.7 + i) * 0.25) * dt
          );
        }
      }
      pAttr.needsUpdate = true;
      if (confettiAge > 8.5) {
        confMat.opacity = Math.max(0, 1 - (confettiAge - 8.5) / 2.5);
      }
    },
  };

  // =========================================================================
  // 14. ANIMATION UPDATE HOOK
  // =========================================================================
  const updateAnimations: SuiteArchitecture["updateAnimations"] = (
    dt,
    elapsed,
    state
  ) => {
    const smooth = Math.min(1, dt * 11.0);

    // 1. Light switch lever & room chandelier lighting transition
    const targetLeverX = state.lightsOn ? -0.45 : 0.45;
    switchLeverPivot.rotation.x = THREE.MathUtils.lerp(
      switchLeverPivot.rotation.x,
      targetLeverX,
      Math.min(1, dt * 14)
    );

    const targetChandelier = state.lightsOn ? 26 : 0;
    const targetFill = state.lightsOn ? 10 : 0;
    chandelierLight.intensity = THREE.MathUtils.lerp(
      chandelierLight.intensity,
      targetChandelier,
      smooth
    );
    chandelierFillLight.intensity = THREE.MathUtils.lerp(
      chandelierFillLight.intensity,
      targetFill,
      smooth
    );
    chandelierBulbsMat.emissiveIntensity = THREE.MathUtils.lerp(
      chandelierBulbsMat.emissiveIntensity,
      state.lightsOn ? 2.1 : 0.04,
      smooth
    );

    // Pilot jewel color on light switch
    switchJewelMat.emissive.setHex(state.lightsOn ? 0xffc045 : 0x4ca6ff);

    // When chandelier is OFF, fade IN the luminous golden ceiling constellation star-chart!
    starChartMat.opacity = THREE.MathUtils.lerp(
      starChartMat.opacity,
      state.lightsOn ? 0.04 : 0.78,
      Math.min(1, dt * 3.2)
    );
    starChartPlane.rotation.z = elapsed * 0.02;

    // 2. French Balcony Doors smooth swing outward (-Z)
    const targetLeftAngle = state.doorsOpen ? -Math.PI * 0.58 : 0;
    const targetRightAngle = state.doorsOpen ? Math.PI * 0.58 : 0;
    leftDoorPivot.rotation.y = THREE.MathUtils.lerp(
      leftDoorPivot.rotation.y,
      targetLeftAngle,
      Math.min(1, dt * 5.0)
    );
    rightDoorPivot.rotation.y = THREE.MathUtils.lerp(
      rightDoorPivot.rotation.y,
      targetRightAngle,
      Math.min(1, dt * 5.0)
    );

    // 3. Fireplace organic flicker & rising flame tongues
    const flicker =
      Math.sin(elapsed * 11.3) * 0.8 +
      Math.sin(elapsed * 17.9) * 0.5 +
      Math.cos(elapsed * 6.7) * 0.4;
    fireplaceLight.intensity = (state.lightsOn ? 10.5 : 14.5) + flicker * 1.4;
    flames.forEach((f, idx) => {
      const s = 0.82 + Math.sin(elapsed * (9 + idx * 2.3) + idx) * 0.24;
      f.scale.set(0.9 + Math.cos(elapsed * 7 + idx) * 0.12, s, 0.9);
    });

    // 4. Astronomical Tallcase Clock pendulum, gears & real countdown hands
    clockPendulum.rotation.z = Math.sin(elapsed * Math.PI) * 0.14;
    const gearSpeed = state.celebrating ? 3.8 : 0.35;
    clockGear1.rotation.z += dt * gearSpeed;
    clockGear2.rotation.z -= dt * gearSpeed * 1.35;

    const secsToMid = state.celebrating ? 0 : state.secondsUntilMidnight;
    const minsRemaining = secsToMid / 60;
    const secPart = (60 - (secsToMid % 60)) % 60;
    // Hour hand right near 12, minute hand approaching 12
    clockHourHand.rotation.z = (minsRemaining / 720) * Math.PI * 2;
    clockMinuteHand.rotation.z = (minsRemaining / 60) * Math.PI * 2;
    clockSecondHand.rotation.z = -(secPart / 60) * Math.PI * 2;

    // 5. Red Button physical depression, safety guard, pulsing ruby glow & Celestial Orrery
    const pressedDip = state.celebrating && state.celebrationTime < 0.65 ? 0.05 : 0.085;
    redButtonCap.position.y = THREE.MathUtils.lerp(
      redButtonCap.position.y,
      pressedDip,
      Math.min(1, dt * 15)
    );
    redButtonGuardPivot.rotation.x = THREE.MathUtils.lerp(
      redButtonGuardPivot.rotation.x,
      state.celebrating ? -1.45 : 0,
      Math.min(1, dt * 8)
    );
    redButtonMat.emissiveIntensity = state.celebrating
      ? 2.6 + Math.sin(elapsed * 16) * 0.8
      : 1.2 + Math.sin(elapsed * 3.0) * 0.38;

    // Celestial Orrery descends, illuminates, and spins gracefully during Red Button surprise!
    const targetOrreryY = state.celebrating ? -1.68 : -1.12;
    orreryGroup.position.y = THREE.MathUtils.lerp(
      orreryGroup.position.y,
      targetOrreryY,
      Math.min(1, dt * 2.5)
    );
    const orrerySpin = state.celebrating ? 2.4 : 0.25;
    orreryRing1.rotation.y += dt * orrerySpin;
    orreryRing1.rotation.x += dt * orrerySpin * 0.5;
    orreryRing2.rotation.z -= dt * orrerySpin * 0.85;
    orreryRing3.rotation.x += dt * orrerySpin * 1.2;
    orreryRingMat.emissiveIntensity = THREE.MathUtils.lerp(
      orreryRingMat.emissiveIntensity,
      state.celebrating ? 2.4 : 0.2,
      Math.min(1, dt * 4)
    );
    orreryLight.intensity = THREE.MathUtils.lerp(
      orreryLight.intensity,
      state.celebrating ? 24 + Math.sin(elapsed * 10) * 5 : 0,
      Math.min(1, dt * 4)
    );

    // Champagne cork pop physics during Red Button surprise!
    if (state.celebrating && state.celebrationTime > 0.28 && state.celebrationTime < 3.0) {
      const t = state.celebrationTime - 0.28;
      champagneCork.position.set(
        -0.17 + t * 0.45,
        Math.max(0.49, 0.92 + t * 3.2 - 4.9 * t * t),
        t * 0.3
      );
      champagneCork.rotation.x += dt * 12;
    } else if (!state.celebrating) {
      champagneCork.position.set(-0.17, 0.92, 0);
      champagneCork.rotation.set(0, 0, 0);
    }

    // 6. Confetti particle physics
    confettiSystem.update(dt);
  };

  return {
    group,
    interactables,
    chandelierLight,
    chandelierFillLight,
    chandelierBulbsMat,
    sconceLights,
    fireplaceLight,
    orreryLight,
    starChartMat,
    switchLeverPivot,
    switchJewelMat,
    redButtonCap,
    redButtonMat,
    redButtonGuardPivot,
    leftDoorPivot,
    rightDoorPivot,
    orreryGroup,
    orreryRing1,
    orreryRing2,
    orreryRing3,
    clockPendulum,
    clockHourHand,
    clockMinuteHand,
    clockSecondHand,
    clockGear1,
    clockGear2,
    champagneCork,
    confettiSystem,
    updateAnimations,
  };
}
