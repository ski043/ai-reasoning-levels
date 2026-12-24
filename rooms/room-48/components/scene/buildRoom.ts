import * as THREE from "three";
import {
  createAuroraMaterial,
  createMagicDomeMaterial,
  createStarfieldMaterial,
} from "./shaders";
import type { ProceduralTextures } from "./textures";

export interface RoomShellHandles {
  chandelierBulbs: THREE.MeshStandardMaterial[];
  chandelierLight: THREE.PointLight;
  ambientLight: THREE.HemisphereLight;
  fillLight: THREE.PointLight;
  moonlight: THREE.DirectionalLight;
  auroraMaterial: THREE.ShaderMaterial;
  starfieldMaterial: THREE.ShaderMaterial;
  magicDomeMaterial: THREE.ShaderMaterial;
  ceilingPanels: THREE.MeshStandardMaterial[];
  exteriorSnow: {
    points: THREE.Points;
    velocities: Float32Array;
  };
  cocoaSteam: THREE.Sprite[];
  flyingSleigh: THREE.Group;
  windowInteractables: THREE.Object3D[];
}

export function buildRoomShell(
  scene: THREE.Scene,
  textures: ProceduralTextures,
): RoomShellHandles {
  const roomGroup = new THREE.Group();
  roomGroup.name = "RoomShell";
  scene.add(roomGroup);

  // Shared materials
  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0x3f2414,
    roughness: 0.52,
    metalness: 0.08,
  });
  const darkTimberMat = new THREE.MeshStandardMaterial({
    color: 0x2c180c,
    roughness: 0.65,
    metalness: 0.06,
  });
  const wainscotMat = new THREE.MeshStandardMaterial({
    color: 0x173528,
    roughness: 0.58,
    metalness: 0.05,
  });
  const plasterMat = new THREE.MeshStandardMaterial({
    map: textures.wallPlasterMap,
    color: 0xf1e5cf,
    roughness: 0.88,
    metalness: 0.02,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9af5c,
    roughness: 0.28,
    metalness: 0.86,
  });
  const velvetGreenMat = new THREE.MeshStandardMaterial({
    color: 0x143b2a,
    roughness: 0.88,
    metalness: 0.04,
  });
  const creamFabricMat = new THREE.MeshStandardMaterial({
    color: 0xf2e7d3,
    roughness: 0.86,
    metalness: 0.02,
  });
  const crimsonVelvetMat = new THREE.MeshStandardMaterial({
    color: 0x821822,
    roughness: 0.84,
    metalness: 0.04,
  });

  // -------------------------------------------------------
  // 1. FLOOR & NORDIC RUG
  // -------------------------------------------------------
  const floorMat = new THREE.MeshStandardMaterial({
    map: textures.parquetMap,
    bumpMap: textures.parquetBump,
    bumpScale: 0.015,
    roughness: 0.42,
    metalness: 0.08,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 8.6), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  roomGroup.add(floor);

  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(3.9, 0.022, 3.1),
    new THREE.MeshStandardMaterial({
      map: textures.rugMap,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  rug.position.set(-0.45, 0.011, 0.15);
  rug.receiveShadow = true;
  roomGroup.add(rug);

  // -------------------------------------------------------
  // 2. WALLS WITH WAINSCOTING & MOLDINGS
  // -------------------------------------------------------
  const H = 4.2;
  const W = 8.4;
  const HALF = W / 2;

  const addSolidWall = (
    length: number,
    posX: number,
    posZ: number,
    rotY: number,
  ) => {
    const g = new THREE.Group();
    g.position.set(posX, 0, posZ);
    g.rotation.y = rotY;

    // Lower wainscot (0..1.18m)
    const lower = new THREE.Mesh(new THREE.BoxGeometry(length, 1.18, 0.14), wainscotMat);
    lower.position.set(0, 0.59, -0.07);
    lower.receiveShadow = true;
    g.add(lower);

    // Recessed wainscot trim panels
    const panelCount = Math.max(2, Math.floor(length / 1.15));
    const panelSpan = length / panelCount;
    for (let i = 0; i < panelCount; i++) {
      const px = -length / 2 + panelSpan * (i + 0.5);
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(panelSpan - 0.22, 0.72, 0.03),
        new THREE.MeshStandardMaterial({ color: 0x1d4232, roughness: 0.54 }),
      );
      trim.position.set(px, 0.62, 0.01);
      g.add(trim);
    }

    // Upper warm plaster (1.18..4.2m)
    const upper = new THREE.Mesh(new THREE.BoxGeometry(length, H - 1.18, 0.14), plasterMat);
    upper.position.set(0, 1.18 + (H - 1.18) / 2, -0.07);
    upper.receiveShadow = true;
    g.add(upper);

    // Baseboard, chair rail, crown molding
    const baseboard = new THREE.Mesh(new THREE.BoxGeometry(length, 0.16, 0.05), walnutMat);
    baseboard.position.set(0, 0.08, 0.02);
    g.add(baseboard);

    const chairRail = new THREE.Mesh(new THREE.BoxGeometry(length, 0.08, 0.06), walnutMat);
    chairRail.position.set(0, 1.19, 0.025);
    g.add(chairRail);

    const crown = new THREE.Mesh(new THREE.BoxGeometry(length, 0.14, 0.1), walnutMat);
    crown.position.set(0, H - 0.07, 0.04);
    g.add(crown);

    roomGroup.add(g);
  };

  // West wall (X = -4.2, facing +X)
  addSolidWall(W, -HALF, 0, Math.PI / 2);
  // East wall (X = +4.2, facing -X)
  addSolidWall(W, HALF, 0, -Math.PI / 2);
  // South wall (Z = +4.2, facing -Z)
  addSolidWall(W, 0, HALF, Math.PI);

  // North wall (Z = -4.2, facing +Z) with genuine open Arched Observatory Window!
  const northGroup = new THREE.Group();
  northGroup.position.set(0, 0, -HALF);
  roomGroup.add(northGroup);

  const winHalfW = 1.72;
  const sideW = HALF - winHalfW; // 2.48m each side

  const addNorthSideSegment = (centerX: number) => {
    const lower = new THREE.Mesh(new THREE.BoxGeometry(sideW, 1.18, 0.22), wainscotMat);
    lower.position.set(centerX, 0.59, -0.11);
    lower.receiveShadow = true;
    northGroup.add(lower);

    const upper = new THREE.Mesh(new THREE.BoxGeometry(sideW, H - 1.18, 0.22), plasterMat);
    upper.position.set(centerX, 1.18 + (H - 1.18) / 2, -0.11);
    upper.receiveShadow = true;
    northGroup.add(upper);

    const bb = new THREE.Mesh(new THREE.BoxGeometry(sideW, 0.16, 0.05), walnutMat);
    bb.position.set(centerX, 0.08, 0.02);
    northGroup.add(bb);

    const cr = new THREE.Mesh(new THREE.BoxGeometry(sideW, 0.08, 0.06), walnutMat);
    cr.position.set(centerX, 1.19, 0.025);
    northGroup.add(cr);

    const cw = new THREE.Mesh(new THREE.BoxGeometry(sideW, 0.14, 0.1), walnutMat);
    cw.position.set(centerX, H - 0.07, 0.04);
    northGroup.add(cw);
  };

  addNorthSideSegment(-HALF + sideW / 2);
  addNorthSideSegment(HALF - sideW / 2);

  // Below-window sill wall (Y: 0..0.72)
  const belowWin = new THREE.Mesh(new THREE.BoxGeometry(winHalfW * 2, 0.72, 0.22), wainscotMat);
  belowWin.position.set(0, 0.36, -0.11);
  northGroup.add(belowWin);

  // Arched spandrel header above window using ExtrudeGeometry (true arch opening!)
  const archSpringY = 2.68;
  const archRadius = winHalfW; // 1.72 -> peak at 4.4? Let's make elliptical arch peaking at 3.85!
  const archShape = new THREE.Shape();
  archShape.moveTo(-winHalfW, archSpringY);
  archShape.lineTo(-winHalfW, H);
  archShape.lineTo(winHalfW, H);
  archShape.lineTo(winHalfW, archSpringY);
  // Elliptical arch curve from +winHalfW to -winHalfW
  const archSteps = 32;
  for (let i = 0; i <= archSteps; i++) {
    const theta = (i / archSteps) * Math.PI;
    const ax = Math.cos(theta) * winHalfW;
    const ay = archSpringY + Math.sin(theta) * 1.15;
    archShape.lineTo(ax, ay);
  }
  const archHeaderGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: 0.22,
    bevelEnabled: false,
  });
  const archHeader = new THREE.Mesh(archHeaderGeo, plasterMat);
  archHeader.position.set(0, 0, -0.22);
  northGroup.add(archHeader);

  // Crown molding over center
  const centerCrown = new THREE.Mesh(new THREE.BoxGeometry(winHalfW * 2, 0.14, 0.1), walnutMat);
  centerCrown.position.set(0, H - 0.07, 0.04);
  northGroup.add(centerCrown);

  // Window frame, walnut jambs, mullions & arch tracery
  const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.0, 0.28), walnutMat);
  leftJamb.position.set(-winHalfW + 0.04, 1.7, -0.09);
  northGroup.add(leftJamb);

  const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.0, 0.28), walnutMat);
  rightJamb.position.set(winHalfW - 0.04, 1.7, -0.09);
  northGroup.add(rightJamb);

  const sillBoard = new THREE.Mesh(new THREE.BoxGeometry(winHalfW * 2 + 0.26, 0.09, 0.36), walnutMat);
  sillBoard.position.set(0, 0.72, -0.04);
  northGroup.add(sillBoard);

  // Curved walnut arch molding
  const archPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 32; i++) {
    const theta = (i / 32) * Math.PI;
    archPoints.push(
      new THREE.Vector3(Math.cos(theta) * (winHalfW - 0.03), archSpringY + Math.sin(theta) * 1.13, -0.04),
    );
  }
  const archCurve = new THREE.CatmullRomCurve3(archPoints);
  const archTrim = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 32, 0.065, 10, false), walnutMat);
  northGroup.add(archTrim);

  // Mullions (2 vertical, 2 horizontal)
  for (const mx of [-0.58, 0.58]) {
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 2.95, 0.06), walnutMat);
    vBar.position.set(mx, 2.18, -0.1);
    northGroup.add(vBar);
  }
  for (const my of [1.65, 2.66]) {
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(winHalfW * 2 - 0.08, 0.05, 0.06), walnutMat);
    hBar.position.set(0, my, -0.1);
    northGroup.add(hBar);
  }

  // Translucent window glass with subtle frosted corners (clickable to inspect view)
  const glassPane = new THREE.Mesh(
    new THREE.PlaneGeometry(winHalfW * 2 - 0.1, 3.12),
    new THREE.MeshPhysicalMaterial({
      map: textures.frostCornerMap,
      color: 0xdff0ff,
      transparent: true,
      opacity: 0.16,
      roughness: 0.12,
      metalness: 0.1,
      depthWrite: false,
    }),
  );
  glassPane.position.set(0, 2.28, -0.12);
  glassPane.userData = { interactable: "window", label: "Observatory Window — Alpine Aurora View" };
  northGroup.add(glassPane);

  // Brass curtain rod & sculpted velvet forest-green curtains
  const curtainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 4.45, 14), brassMat);
  curtainRod.rotation.z = Math.PI / 2;
  curtainRod.position.set(0, 3.98, 0.16);
  northGroup.add(curtainRod);

  for (const side of [-1, 1]) {
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), brassMat);
    finial.position.set(side * 2.26, 3.98, 0.16);
    northGroup.add(finial);

    // 4 soft pleated drapes per side
    for (let p = 0; p < 4; p++) {
      const drape = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.14, 3.85, 12),
        velvetGreenMat,
      );
      drape.position.set(side * (1.76 + p * 0.13), 2.02, 0.14 + (p % 2) * 0.04);
      drape.scale.set(0.85, 1, 0.65);
      drape.castShadow = true;
      northGroup.add(drape);
    }

    // Gold tie-back band & tassel
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 20), brassMat);
    tie.rotation.x = Math.PI / 2;
    tie.position.set(side * 1.96, 1.48, 0.15);
    northGroup.add(tie);
  }

  // Cushioned Window Seat + Pillows + Steaming Hot Cocoa Mug
  const seatBase = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.56, 0.72), wainscotMat);
  seatBase.position.set(0, 0.28, 0.36);
  seatBase.castShadow = true;
  seatBase.receiveShadow = true;
  northGroup.add(seatBase);

  const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(3.38, 0.13, 0.7), creamFabricMat);
  seatCushion.position.set(0, 0.625, 0.36);
  seatCushion.receiveShadow = true;
  northGroup.add(seatCushion);

  // Soft rounded throw pillows on window seat
  const pillow1 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), crimsonVelvetMat);
  pillow1.scale.set(1.05, 0.88, 0.45);
  pillow1.position.set(-1.32, 0.86, 0.24);
  pillow1.rotation.set(-0.22, 0.36, 0.08);
  northGroup.add(pillow1);

  const pillow2 = new THREE.Mesh(
    new THREE.SphereGeometry(0.23, 16, 14),
    new THREE.MeshStandardMaterial({ map: textures.plaidMap, roughness: 0.88 }),
  );
  pillow2.scale.set(1.05, 0.86, 0.45);
  pillow2.position.set(1.3, 0.85, 0.24);
  pillow2.rotation.set(-0.22, -0.36, -0.08);
  northGroup.add(pillow2);

  // Wooden tray & steaming mug of hot cocoa on window seat
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.025, 18), walnutMat);
  tray.position.set(0.35, 0.702, 0.4);
  northGroup.add(tray);

  const mug = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.048, 0.11, 14),
    new THREE.MeshStandardMaterial({ color: 0xa62029, roughness: 0.25 }),
  );
  mug.position.set(0.35, 0.77, 0.4);
  northGroup.add(mug);

  const cocoa = new THREE.Mesh(
    new THREE.CircleGeometry(0.05, 12),
    new THREE.MeshStandardMaterial({ color: 0x3b1f10, roughness: 0.2 }),
  );
  cocoa.rotation.x = -Math.PI / 2;
  cocoa.position.set(0.35, 0.822, 0.4);
  northGroup.add(cocoa);

  // Rising steam sprites above the hot cocoa
  const cocoaSteam: THREE.Sprite[] = [];
  for (let s = 0; s < 4; s++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.glowSprite,
        color: 0xfff3e6,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    );
    sp.position.set(0.35, 0.9 + s * 0.1, -HALF + 0.4);
    sp.scale.set(0.14, 0.14, 1);
    scene.add(sp);
    cocoaSteam.push(sp);
  }

  // -------------------------------------------------------
  // 3. ENTRY DOOR & CHRISTMAS WREATH (SOUTH WALL Z = +4.2)
  // -------------------------------------------------------
  const doorGroup = new THREE.Group();
  doorGroup.position.set(-1.35, 0, HALF - 0.05);
  roomGroup.add(doorGroup);

  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.24, 2.38, 0.14), darkTimberMat);
  doorFrame.position.set(0, 1.19, 0);
  doorGroup.add(doorFrame);

  const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.06, 2.26, 0.09), walnutMat);
  doorLeaf.position.set(0, 1.13, -0.04);
  doorGroup.add(doorLeaf);

  const doorKnob = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 12), brassMat);
  doorKnob.position.set(0.41, 1.02, -0.11);
  doorGroup.add(doorKnob);

  // Suite 48 brass crest on entry door
  const doorPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.38, 0.14),
    new THREE.MeshStandardMaterial({ map: textures.plaqueRoom48Map, metalness: 0.6, roughness: 0.3 }),
  );
  doorPlaque.rotation.y = Math.PI;
  doorPlaque.position.set(0, 1.98, -0.092);
  doorGroup.add(doorPlaque);

  // Festive pine Christmas wreath on the door
  const wreath = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.068, 10, 22),
    new THREE.MeshStandardMaterial({ color: 0x164a2d, roughness: 0.85 }),
  );
  wreath.position.set(0, 1.54, -0.11);
  doorGroup.add(wreath);

  // Red bow & holly berries on wreath
  const bow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.06), crimsonVelvetMat);
  bow.position.set(0, 1.3, -0.15);
  doorGroup.add(bow);

  // -------------------------------------------------------
  // 4. VAULTED TIMBER CEILING + CONSERVATORY STARLIGHT DOME + CHANDELIER
  // -------------------------------------------------------
  const ceilingPanels: THREE.MeshStandardMaterial[] = [];
  const ceilMat = new THREE.MeshStandardMaterial({
    color: 0x26170e,
    roughness: 0.78,
    metalness: 0.05,
    transparent: true,
    opacity: 1.0,
  });
  ceilingPanels.push(ceilMat);

  // Coffered ceiling perimeter (stays solid) + central skylight shutter (fades open during Red Button magic!)
  const solidCeilMat = new THREE.MeshStandardMaterial({
    color: 0x26170e,
    roughness: 0.78,
    metalness: 0.05,
  });
  const borderStrips: Array<[number, number, number, number]> = [
    [8.6, 1.8, 0, -3.4],
    [8.6, 1.8, 0, 3.4],
    [1.8, 5.2, -3.4, 0],
    [1.8, 5.2, 3.4, 0],
  ];
  for (const [bw, bd, bx, bz] of borderStrips) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(bw, bd), solidCeilMat);
    strip.rotation.x = Math.PI / 2;
    strip.position.set(bx, H, bz);
    roomGroup.add(strip);
  }

  const centerSkylight = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), ceilMat);
  centerSkylight.rotation.x = Math.PI / 2;
  centerSkylight.position.set(0, H, 0);
  roomGroup.add(centerSkylight);

  // Exposed dark alpine ceiling timber beams
  for (const bz of [-2.55, -0.85, 0.85, 2.55]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.22, 0.2), darkTimberMat);
    beam.position.set(0, H - 0.1, bz);
    roomGroup.add(beam);
  }
  for (const bx of [-2.55, 2.55]) {
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 8.4), darkTimberMat);
    crossBeam.position.set(bx, H - 0.09, 0);
    roomGroup.add(crossBeam);
  }

  // Magical Conservatory Starlight Dome strictly ABOVE ceiling skylight (never clips walls or window!)
  const magicDomeMaterial = createMagicDomeMaterial();
  const magicDome = new THREE.Mesh(
    new THREE.SphereGeometry(3.65, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.5),
    magicDomeMaterial,
  );
  magicDome.scale.set(1.0, 0.62, 1.0);
  magicDome.position.set(0, H + 0.02, 0);
  roomGroup.add(magicDome);

  // Grand Brass & Pine Chandelier hanging in center of room
  const chandelier = new THREE.Group();
  chandelier.position.set(0, 3.22, 0.05);
  roomGroup.add(chandelier);

  const chainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.0, 10), brassMat);
  chainRod.position.y = 0.52;
  chandelier.add(chainRod);

  const mainRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.032, 12, 36), brassMat);
  mainRing.rotation.x = Math.PI / 2;
  chandelier.add(mainRing);

  const pineRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.68, 0.048, 8, 28),
    new THREE.MeshStandardMaterial({ color: 0x16462b, roughness: 0.85 }),
  );
  pineRing.rotation.x = Math.PI / 2;
  pineRing.position.y = 0.04;
  chandelier.add(pineRing);

  const chandelierBulbs: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const bx = Math.cos(angle) * 0.68;
    const bz = Math.sin(angle) * 0.68;

    // Spokes
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.68, 8), brassMat);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = -angle;
    spoke.position.set(bx * 0.5, 0.06, bz * 0.5);
    chandelier.add(spoke);

    // Candle holder cup & warm frosted bulb
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.026, 0.06, 10), brassMat);
    cup.position.set(bx, 0.06, bz);
    chandelier.add(cup);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff5dc,
      emissive: 0xffc66e,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    chandelierBulbs.push(bulbMat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 12), bulbMat);
    bulb.scale.set(0.85, 1.35, 0.85);
    bulb.position.set(bx, 0.14, bz);
    chandelier.add(bulb);

    // Crystal prism drop under ring
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.036, 0),
      new THREE.MeshPhysicalMaterial({
        color: 0xfff8eb,
        roughness: 0.05,
        metalness: 0.1,
        transparent: true,
        opacity: 0.82,
      }),
    );
    crystal.scale.set(0.7, 1.5, 0.7);
    crystal.position.set(bx, -0.09, bz);
    chandelier.add(crystal);
  }

  // -------------------------------------------------------
  // 5. 3D EXTERIOR ALPINE WINTER DIORAMA (OUTSIDE NORTH WINDOW)
  // -------------------------------------------------------
  const exterior = new THREE.Group();
  exterior.name = "AlpineExterior";
  scene.add(exterior);

  // Deep indigo night sky backdrop dome behind window
  const skyBackdrop = new THREE.Mesh(
    new THREE.SphereGeometry(34, 32, 20),
    new THREE.MeshBasicMaterial({
      color: 0x091329,
      side: THREE.BackSide,
    }),
  );
  skyBackdrop.position.set(0, 4, -8);
  exterior.add(skyBackdrop);

  // Custom twinkling starfield outside window
  const starCount = 320;
  const starPos = new Float32Array(starCount * 3);
  const starScale = new Float32Array(starCount);
  const starPhase = new Float32Array(starCount);
  for (let i = 0; i < starCount; i++) {
    starPos[i * 3] = (Math.random() - 0.5) * 44;
    starPos[i * 3 + 1] = 2.2 + Math.random() * 19;
    starPos[i * 3 + 2] = -18 - Math.random() * 12;
    starScale[i] = 1.1 + Math.random() * 2.4;
    starPhase[i] = Math.random() * Math.PI * 2;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute("aScale", new THREE.BufferAttribute(starScale, 1));
  starGeo.setAttribute("aPhase", new THREE.BufferAttribute(starPhase, 1));
  const starfieldMaterial = createStarfieldMaterial();
  const stars = new THREE.Points(starGeo, starfieldMaterial);
  exterior.add(stars);

  // Glowing Moon & soft halo framed clearly in the upper-right of the arched window
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(0.88, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xfff5d8 }),
  );
  moon.position.set(2.55, 6.2, -22.5);
  exterior.add(moon);

  const moonHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glowSprite,
      color: 0xcbe0ff,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  moonHalo.position.copy(moon.position);
  moonHalo.scale.set(5.8, 5.8, 1);
  exterior.add(moonHalo);

  // Custom GLSL Aurora Borealis sky ribbon framed directly through the window arch!
  const auroraMaterial = createAuroraMaterial();
  const auroraMesh = new THREE.Mesh(new THREE.PlaneGeometry(28, 6.8, 48, 12), auroraMaterial);
  auroraMesh.position.set(-0.6, 6.1, -21.0);
  auroraMesh.rotation.y = 0.06;
  exterior.add(auroraMesh);

  // Snowy hillside ground strictly OUTSIDE the North Wall (front edge at Z = -4.5)
  const snowMat = new THREE.MeshStandardMaterial({
    color: 0xd9e6f7,
    roughness: 0.85,
    metalness: 0.04,
    emissive: 0x162845,
    emissiveIntensity: 0.35,
  });
  const snowHill = new THREE.Mesh(new THREE.PlaneGeometry(46, 30, 24, 16), snowMat);
  snowHill.rotation.x = -Math.PI / 2;
  snowHill.position.set(0, -0.35, -19.55);
  // Gently sculpt rolling hills
  const posAttr = snowHill.geometry.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const h = Math.sin(vx * 0.22) * 0.55 + Math.cos(vy * 0.28) * 0.45 + Math.max(0, -vy * 0.06);
    posAttr.setZ(i, h);
  }
  snowHill.geometry.computeVertexNormals();
  exterior.add(snowHill);

  // Layered 3D snow-capped Alpine mountain peaks
  const mountainData = [
    { x: -10.5, z: -23.5, r: 6.2, h: 10.5 },
    { x: -3.6, z: -25.0, r: 6.8, h: 11.4 },
    { x: 4.2, z: -24.5, r: 6.6, h: 10.8 },
    { x: 11.5, z: -22.8, r: 6.0, h: 10.2 },
    { x: -6.8, z: -19.8, r: 4.6, h: 6.8 },
    { x: 2.2, z: -19.8, r: 4.2, h: 6.2 },
  ];
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x22324d,
    roughness: 0.92,
    emissive: 0x0b1528,
    emissiveIntensity: 0.4,
  });
  const snowCapMat = new THREE.MeshStandardMaterial({
    color: 0xe3eefa,
    roughness: 0.8,
    emissive: 0x243b63,
    emissiveIntensity: 0.35,
  });

  for (const m of mountainData) {
    const base = new THREE.Mesh(new THREE.ConeGeometry(m.r, m.h, 7), rockMat);
    base.position.set(m.x, m.h / 2 - 1.2, m.z);
    base.rotation.y = m.x * 0.3;
    exterior.add(base);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(m.r * 0.56, m.h * 0.56, 7), snowCapMat);
    cap.position.set(m.x, m.h * 0.72 - 1.15, m.z);
    cap.rotation.y = m.x * 0.3;
    exterior.add(cap);
  }

  // Snow-laden evergreen pine forest flanking the valley view (leaving clear sightline to glowing village!)
  const pineGreenMat = new THREE.MeshStandardMaterial({
    color: 0x153629,
    roughness: 0.88,
    emissive: 0x071a14,
    emissiveIntensity: 0.35,
  });
  const pinePositions = [
    [-5.6, -7.2, 1.15],
    [-3.6, -8.5, 1.3],
    [-2.4, -10.2, 1.05],
    [2.5, -8.6, 1.2],
    [4.4, -7.4, 1.1],
    [6.1, -9.2, 1.35],
    [-6.5, -12.2, 1.55],
    [-4.2, -13.4, 1.4],
    [3.8, -12.4, 1.45],
    [6.8, -13.8, 1.5],
    [-2.7, -6.8, 0.88],
    [3.1, -6.9, 0.92],
  ];
  for (const [px, pz, sc] of pinePositions) {
    const tree = new THREE.Group();
    tree.position.set(px, -0.1, pz);
    tree.scale.setScalar(sc);
    for (let t = 0; t < 3; t++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.85 - t * 0.2, 1.35 - t * 0.15, 7),
        pineGreenMat,
      );
      cone.position.y = 0.85 + t * 0.72;
      tree.add(cone);

      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(0.55 - t * 0.13, 0.48, 7),
        snowCapMat,
      );
      cap.position.y = 1.25 + t * 0.72;
      tree.add(cap);
    }
    exterior.add(tree);
  }

  // Distant miniature glowing Alpine Christmas Village in the valley
  const chaletMat = new THREE.MeshStandardMaterial({ color: 0x3b2619, roughness: 0.9 });
  const warmWinMat = new THREE.MeshBasicMaterial({ color: 0xffca66 });
  const villagePositions = [
    [-2.8, -14.8, 0.2],
    [-1.1, -15.4, -0.15],
    [0.6, -14.9, 0.1],
    [2.3, -15.5, -0.25],
    [-0.2, -16.6, 0.05],
  ];
  for (const [vx, vz, ry] of villagePositions) {
    const chalet = new THREE.Group();
    chalet.position.set(vx, 0.35, vz);
    chalet.rotation.y = ry;

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.58, 0.72), chaletMat);
    body.position.y = 0.29;
    chalet.add(body);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.76, 0.46, 4), snowCapMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.78;
    chalet.add(roof);

    for (const wx of [-0.2, 0.2]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), warmWinMat);
      win.position.set(wx, 0.32, 0.37);
      chalet.add(win);
    }
    exterior.add(chalet);
  }

  // Exterior gently falling 3D snow outside the window
  const extSnowCount = 380;
  const extSnowPos = new Float32Array(extSnowCount * 3);
  const extSnowVel = new Float32Array(extSnowCount * 3);
  for (let i = 0; i < extSnowCount; i++) {
    extSnowPos[i * 3] = (Math.random() - 0.5) * 16;
    extSnowPos[i * 3 + 1] = Math.random() * 9.5;
    extSnowPos[i * 3 + 2] = -4.65 - Math.random() * 11;
    extSnowVel[i * 3] = (Math.random() - 0.5) * 0.22;
    extSnowVel[i * 3 + 1] = -(0.55 + Math.random() * 0.75);
    extSnowVel[i * 3 + 2] = (Math.random() - 0.5) * 0.12;
  }
  const extSnowGeo = new THREE.BufferGeometry();
  extSnowGeo.setAttribute("position", new THREE.BufferAttribute(extSnowPos, 3));
  const extSnowPoints = new THREE.Points(
    extSnowGeo,
    new THREE.PointsMaterial({
      map: textures.snowflakeSprite,
      color: 0xeef6ff,
      size: 0.14,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  exterior.add(extSnowPoints);

  // Enchanted Golden Flying Sleigh & Reindeer Silhouette (activated during Red Button surprise!)
  const flyingSleigh = new THREE.Group();
  flyingSleigh.visible = false;
  const sleighGoldMat = new THREE.MeshBasicMaterial({ color: 0xffe296 });

  // Sleigh body + curved runners
  const sleighBody = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.38, 0.42), sleighGoldMat);
  flyingSleigh.add(sleighBody);
  const runner = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.06, 0.36), sleighGoldMat);
  runner.position.y = -0.24;
  flyingSleigh.add(runner);

  // 3 stylized prancing golden reindeer in front
  for (let r = 0; r < 3; r++) {
    const deer = new THREE.Group();
    deer.position.set(1.25 + r * 0.95, 0.06 + (r % 2) * 0.14, 0);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.22, 0.16), sleighGoldMat);
    deer.add(torso);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.14), sleighGoldMat);
    head.position.set(0.24, 0.18, 0);
    deer.add(head);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.glowSprite,
        color: r === 2 ? 0xff4b4b : 0xffe296,
        transparent: true,
        opacity: r === 2 ? 0.95 : 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    glow.position.set(0.35, 0.2, 0);
    glow.scale.set(r === 2 ? 0.65 : 0.5, r === 2 ? 0.65 : 0.5, 1);
    deer.add(glow);
    flyingSleigh.add(deer);
  }
  flyingSleigh.position.set(-14, 5.2, -14.5);
  exterior.add(flyingSleigh);

  // -------------------------------------------------------
  // 6. CORE LIGHTING RIG
  // -------------------------------------------------------
  const ambientLight = new THREE.HemisphereLight(0xffe8c4, 0x2b1a14, 0.72);
  scene.add(ambientLight);

  // Main overhead chandelier light (controlled by Light Switch!)
  const chandelierLight = new THREE.PointLight(0xffcb82, 18, 16, 1.55);
  chandelierLight.position.set(0, 3.02, 0.05);
  chandelierLight.castShadow = true;
  chandelierLight.shadow.mapSize.set(1024, 1024);
  chandelierLight.shadow.bias = -0.0005;
  scene.add(chandelierLight);

  // Subtle warm fill near desk/bed (controlled by Light Switch!)
  const fillLight = new THREE.PointLight(0xffd699, 6.5, 11, 1.6);
  fillLight.position.set(2.4, 2.35, 1.2);
  scene.add(fillLight);

  // Crisp alpine moonlight spilling through the North Observatory Window
  const moonlight = new THREE.DirectionalLight(0x88b8ff, 0.95);
  moonlight.position.set(3.0, 5.5, -10.0);
  moonlight.target.position.set(0, 0.5, 0.5);
  scene.add(moonlight);
  scene.add(moonlight.target);

  return {
    chandelierBulbs,
    chandelierLight,
    ambientLight,
    fillLight,
    moonlight,
    auroraMaterial,
    starfieldMaterial,
    magicDomeMaterial,
    ceilingPanels,
    exteriorSnow: {
      points: extSnowPoints,
      velocities: extSnowVel,
    },
    cocoaSteam,
    flyingSleigh,
    windowInteractables: [glassPane],
  };
}
