import * as THREE from "three";
import type { SuiteTextureSet } from "./textures";

export interface ArchitectureHandle {
  group: THREE.Group;
  ceilingConstellationMats: THREE.MeshStandardMaterial[];
  windowLightSpillMesh: THREE.Mesh;
}

export function buildRoomArchitecture(
  textures: SuiteTextureSet
): ArchitectureHandle {
  const group = new THREE.Group();
  group.name = "RoomArchitecture";

  const W = 8.4; // X: -4.2 .. +4.2
  const D = 8.4; // Z: -4.2 .. +4.2
  const wallH = 3.2;
  const ridgeH = 4.65;
  const halfW = W / 2;
  const halfD = D / 2;

  const floorMat = new THREE.MeshStandardMaterial({
    map: textures.herringboneMap,
    bumpMap: textures.herringboneBump,
    bumpScale: 0.018,
    roughness: 0.42,
    metalness: 0.06,
  });

  const walnutMat = new THREE.MeshStandardMaterial({
    map: textures.walnutMap,
    bumpMap: textures.walnutBump,
    bumpScale: 0.02,
    roughness: 0.48,
    metalness: 0.08,
  });

  const plasterMat = new THREE.MeshStandardMaterial({
    map: textures.plasterMap,
    bumpMap: textures.plasterBump,
    bumpScale: 0.015,
    roughness: 0.88,
    metalness: 0.02,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd9ad52,
    roughness: 0.28,
    metalness: 0.86,
  });

  // 1. Herringbone Oak Floor (main room + bay window alcove floor)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  const bayFloor = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.05), floorMat);
  bayFloor.rotation.x = -Math.PI / 2;
  bayFloor.position.set(0, 0.001, -halfD - 0.5);
  bayFloor.receiveShadow = true;
  group.add(bayFloor);

  // Subtle moonlight pool on the floor near the bay window
  const spillMat = new THREE.MeshBasicMaterial({
    map: textures.glowSpriteMap,
    color: 0x89b7ff,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const windowLightSpillMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 3.6),
    spillMat
  );
  windowLightSpillMesh.rotation.x = -Math.PI / 2;
  windowLightSpillMesh.position.set(0, 0.006, -2.55);
  group.add(windowLightSpillMesh);

  // 2. Side Walls (West X=-4.2, East X=+4.2) & South Wall (Z=+4.2)
  const addWainscotedWall = (
    length: number,
    posX: number,
    posZ: number,
    rotY: number
  ) => {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(posX, 0, posZ);
    wallGroup.rotation.y = rotY;

    // Upper plaster wall
    const upper = new THREE.Mesh(
      new THREE.BoxGeometry(length, wallH - 1.15, 0.14),
      plasterMat
    );
    upper.position.set(0, 1.15 + (wallH - 1.15) / 2, -0.07);
    upper.receiveShadow = true;
    wallGroup.add(upper);

    // Lower walnut wainscoting panel
    const wainscot = new THREE.Mesh(
      new THREE.BoxGeometry(length, 1.15, 0.16),
      walnutMat
    );
    wainscot.position.set(0, 0.575, -0.06);
    wainscot.receiveShadow = true;
    wallGroup.add(wainscot);

    // Chair rail & baseboard trim
    const chairRail = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.07, 0.06),
      walnutMat
    );
    chairRail.position.set(0, 1.16, 0.03);
    wallGroup.add(chairRail);

    const baseboard = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.14, 0.05),
      walnutMat
    );
    baseboard.position.set(0, 0.07, 0.025);
    wallGroup.add(baseboard);

    // Recessed decorative wainscot molding frames
    const panels = Math.max(2, Math.floor(length / 1.1));
    const pw = (length - 0.4) / panels;
    for (let i = 0; i < panels; i++) {
      const px = -length / 2 + 0.2 + pw * (i + 0.5);
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(pw - 0.18, 0.72, 0.025),
        walnutMat
      );
      frame.position.set(px, 0.62, 0.025);
      wallGroup.add(frame);
    }

    group.add(wallGroup);
  };

  // West wall (facing +X)
  addWainscotedWall(D, -halfW, 0, Math.PI / 2);
  // East wall (facing -X)
  addWainscotedWall(D, halfW, 0, -Math.PI / 2);
  // South wall (facing -Z)
  addWainscotedWall(W, 0, halfD, Math.PI);

  // South Gable Triangle (above wallH up to ridgeH)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-halfW, 0);
  gableShape.lineTo(halfW, 0);
  gableShape.lineTo(0, ridgeH - wallH);
  gableShape.closePath();

  const southGable = new THREE.Mesh(
    new THREE.ExtrudeGeometry(gableShape, { depth: 0.14, bevelEnabled: false }),
    plasterMat
  );
  southGable.position.set(0, wallH, halfD);
  southGable.receiveShadow = true;
  group.add(southGable);

  // 3. NORTH WALL (Z = -4.2) WITH GRAND ARCHED PANORAMIC BAY WINDOW (X = -2.2 .. +2.2)
  // Left & right solid wall piers beside the bay window opening
  const pierW = (W - 4.4) / 2; // 2.0m each
  addWainscotedWall(pierW, -halfW + pierW / 2, -halfD, 0);
  addWainscotedWall(pierW, halfW - pierW / 2, -halfD, 0);

  // North Gable Wall with arched cutout above the bay window
  const northUpperShape = new THREE.Shape();
  northUpperShape.moveTo(-halfW, wallH);
  northUpperShape.lineTo(-2.2, wallH);
  // Arched opening top curving up to Y = 3.63 at X = 0
  northUpperShape.quadraticCurveTo(0, 4.05, 2.2, wallH);
  northUpperShape.lineTo(halfW, wallH);
  northUpperShape.lineTo(0, ridgeH);
  northUpperShape.closePath();

  const northGable = new THREE.Mesh(
    new THREE.ExtrudeGeometry(northUpperShape, {
      depth: 0.16,
      bevelEnabled: false,
    }),
    plasterMat
  );
  northGable.position.set(0, 0, -halfD - 0.16);
  group.add(northGable);

  // Carved walnut arch trim framing the bay window opening
  const archCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-2.22, wallH - 0.02, -halfD - 0.04),
    new THREE.Vector3(0, 4.02, -halfD - 0.04),
    new THREE.Vector3(2.22, wallH - 0.02, -halfD - 0.04)
  );
  const archTrim = new THREE.Mesh(
    new THREE.TubeGeometry(archCurve, 32, 0.085, 8, false),
    walnutMat
  );
  group.add(archTrim);

  // Vertical jamb pillars for the bay opening
  for (const sx of [-2.22, 2.22]) {
    const pillar = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, wallH, 0.22),
      walnutMat
    );
    pillar.position.set(sx, wallH / 2, -halfD - 0.05);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    group.add(pillar);
  }

  // Bay window alcove side walls & soffit ceiling (Z: -4.2 to -5.05)
  const bayDepth = 0.88;
  const bayZ = -halfD - bayDepth; // -5.08
  for (const sx of [-2.22, 2.22]) {
    const cheek = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, wallH + 0.15, bayDepth),
      walnutMat
    );
    cheek.position.set(sx, (wallH + 0.15) / 2, -halfD - bayDepth / 2);
    group.add(cheek);
  }

  // Bay alcove arched ceiling roof
  const bayCeiling = new THREE.Mesh(
    new THREE.BoxGeometry(4.6, 0.14, bayDepth + 0.2),
    walnutMat
  );
  bayCeiling.position.set(0, 3.66, -halfD - bayDepth / 2);
  group.add(bayCeiling);

  // Lower bay wall below window sill (Y = 0 .. 0.68)
  const bayLower = new THREE.Mesh(
    new THREE.BoxGeometry(4.56, 0.68, 0.14),
    walnutMat
  );
  bayLower.position.set(0, 0.34, bayZ);
  group.add(bayLower);

  // Deep walnut windowsill
  const sill = new THREE.Mesh(
    new THREE.BoxGeometry(4.56, 0.07, 0.26),
    walnutMat
  );
  sill.position.set(0, 0.7, bayZ + 0.08);
  group.add(sill);

  // Cushioned Window Seat inside the bay alcove!
  const seatBase = new THREE.Mesh(
    new THREE.BoxGeometry(4.28, 0.52, 0.78),
    walnutMat
  );
  seatBase.position.set(0, 0.26, -halfD - 0.44);
  seatBase.receiveShadow = true;
  group.add(seatBase);

  const velvetCrimsonMat = new THREE.MeshStandardMaterial({
    color: 0x7c1822,
    roughness: 0.78,
    metalness: 0.05,
  });
  const velvetForestMat = new THREE.MeshStandardMaterial({
    color: 0x1a4430,
    roughness: 0.8,
    metalness: 0.05,
  });
  const velvetGoldMat = new THREE.MeshStandardMaterial({
    color: 0xc99640,
    roughness: 0.65,
    metalness: 0.15,
  });

  const cushion = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 0.12, 0.74),
    velvetCrimsonMat
  );
  cushion.position.set(0, 0.58, -halfD - 0.43);
  cushion.receiveShadow = true;
  group.add(cushion);

  // Cozy pillows tucked into corners of the window seat
  const addWindowPillow = (
    x: number,
    y: number,
    z: number,
    rotY: number,
    rotZ: number,
    mat: THREE.Material
  ) => {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), mat);
    p.scale.set(1.15, 0.85, 0.5);
    p.position.set(x, y, z);
    p.rotation.set(0, rotY, rotZ);
    p.castShadow = true;
    group.add(p);
  };
  addWindowPillow(-1.82, 0.82, -halfD - 0.52, 0.45, -0.15, velvetForestMat);
  addWindowPillow(-1.45, 0.77, -halfD - 0.62, 0.15, 0.1, velvetGoldMat);
  addWindowPillow(1.82, 0.82, -halfD - 0.52, -0.45, 0.15, velvetForestMat);
  addWindowPillow(1.42, 0.76, -halfD - 0.62, -0.2, -0.1, velvetCrimsonMat);

  // Window Mullions & Arched Transom Bars (framing the outside Alpine view cleanly!)
  const mullionMat = new THREE.MeshStandardMaterial({
    color: 0x2f1c10,
    roughness: 0.45,
    metalness: 0.15,
  });

  // Two vertical main mullions dividing into 3 panoramic panes
  for (const mx of [-0.75, 0.75]) {
    const vBar = new THREE.Mesh(
      new THREE.BoxGeometry(0.065, 2.95, 0.08),
      mullionMat
    );
    vBar.position.set(mx, 2.15, bayZ);
    group.add(vBar);
  }
  // Horizontal transom bar at Y = 2.65
  const hTransom = new THREE.Mesh(
    new THREE.BoxGeometry(4.42, 0.065, 0.08),
    mullionMat
  );
  hTransom.position.set(0, 2.65, bayZ);
  group.add(hTransom);

  // Fine leaded muntin crossbars in upper arched section
  const hThin = new THREE.Mesh(
    new THREE.BoxGeometry(4.42, 0.032, 0.05),
    mullionMat
  );
  hThin.position.set(0, 1.65, bayZ);
  group.add(hThin);

  // Subtle corner-frosted glass panes (crystal clear in the center so the Alps shine!)
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcf0ff,
    transparent: true,
    opacity: 0.14,
    roughness: 0.08,
    metalness: 0.05,
    reflectivity: 0.45,
    depthWrite: false,
  });
  const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.96), glassMat);
  glassPane.position.set(0, 2.18, bayZ + 0.02);
  group.add(glassPane);

  // Corner frost overlay layer
  const frostMat = new THREE.MeshBasicMaterial({
    color: 0xe6f4ff,
    alphaMap: textures.frostAlphaMap,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const frostOverlay = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.96), frostMat);
  frostOverlay.position.set(0, 2.18, bayZ + 0.035);
  group.add(frostOverlay);

  // Velvet Curtain Drapes framing left & right of the bay window with golden tie-backs
  for (const side of [-1, 1]) {
    const drapeGroup = new THREE.Group();
    drapeGroup.position.set(side * 2.12, 0, -halfD + 0.08);
    for (let f = 0; f < 4; f++) {
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.115, 3.18, 10),
        velvetCrimsonMat
      );
      cyl.position.set(-side * f * 0.085, 1.62, Math.sin(f * 1.4) * 0.03);
      cyl.castShadow = true;
      drapeGroup.add(cyl);
    }
    // Golden tassel tieback ring
    const tie = new THREE.Mesh(
      new THREE.TorusGeometry(0.16, 0.025, 8, 18),
      brassMat
    );
    tie.rotation.x = Math.PI / 2;
    tie.position.set(-side * 0.1, 1.25, 0.04);
    drapeGroup.add(tie);
    group.add(drapeGroup);
  }

  // Brass curtain rod across bay arch base
  const rod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 4.9, 12),
    brassMat
  );
  rod.rotation.z = Math.PI / 2;
  rod.position.set(0, 3.24, -halfD + 0.12);
  group.add(rod);
  for (const sx of [-2.48, 2.48]) {
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), brassMat);
    finial.position.set(sx, 3.24, -halfD + 0.12);
    group.add(finial);
  }

  // 4. VAULTED TIMBER-AND-PLASTER CEILING WITH HIDDEN GLOW-IN-THE-DARK STAR CONSTELLATIONS!
  const slopeDx = halfW;
  const slopeDy = ridgeH - wallH; // 1.45
  const slopeLen = Math.hypot(slopeDx, slopeDy) + 0.12;
  const slopeAngle = Math.atan2(slopeDy, slopeDx);

  const ceilingConstellationMats: THREE.MeshStandardMaterial[] = [];

  for (const side of [-1, 1]) {
    const cMat = new THREE.MeshStandardMaterial({
      map: textures.plasterMap,
      color: 0xd9cbb7,
      roughness: 0.9,
      metalness: 0.02,
      emissive: new THREE.Color(0xffd27a),
      emissiveMap: textures.constellationEmissiveMap,
      emissiveIntensity: 0.03,
      side: THREE.DoubleSide,
    });
    ceilingConstellationMats.push(cMat);

    const panel = new THREE.Mesh(new THREE.PlaneGeometry(slopeLen, D + 0.2), cMat);
    panel.position.set(side * (halfW / 2), (wallH + ridgeH) / 2, 0);
    panel.rotation.order = "ZYX";
    panel.rotation.set(Math.PI / 2, 0, -side * slopeAngle);
    group.add(panel);
  }

  // Heavy Central Ridge Beam
  const ridgeBeam = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.28, D + 0.2),
    walnutMat
  );
  ridgeBeam.position.set(0, ridgeH - 0.1, 0);
  group.add(ridgeBeam);

  // Exposed A-Frame Timber Trusses + Horizontal Collar Ties + Carved Corbels
  const trussZs = [-3.6, -1.2, 1.2, 3.6];
  for (const tz of trussZs) {
    // Left & right rafters
    for (const side of [-1, 1]) {
      const rafter = new THREE.Mesh(
        new THREE.BoxGeometry(slopeLen, 0.18, 0.18),
        walnutMat
      );
      rafter.position.set(side * (halfW / 2), (wallH + ridgeH) / 2 - 0.08, tz);
      rafter.rotation.z = -side * slopeAngle;
      group.add(rafter);

      // Wall corbel bracket
      const corbel = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.36, 0.16),
        walnutMat
      );
      corbel.position.set(side * (halfW - 0.11), wallH - 0.18, tz);
      group.add(corbel);
    }

    // Horizontal timber collar beam spanning near the top
    const collar = new THREE.Mesh(
      new THREE.BoxGeometry(4.3, 0.16, 0.16),
      walnutMat
    );
    collar.position.set(0, 3.85, tz);
    group.add(collar);

    // King post from collar up to ridge
    const kingPost = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.72, 0.14),
      walnutMat
    );
    kingPost.position.set(0, 4.22, tz);
    group.add(kingPost);
  }

  // Warm fairy-light garland draped along the North arch & collar beam!
  const beamBulbGeo = new THREE.SphereGeometry(0.022, 8, 8);
  const beamBulbMat = new THREE.MeshBasicMaterial({ color: 0xffdf99 });
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const bx = -2.1 + t * 4.2;
    const sag = Math.sin(t * Math.PI) * 0.24;
    const bulb = new THREE.Mesh(beamBulbGeo, beamBulbMat);
    bulb.position.set(bx, 3.75 - sag, -3.52);
    group.add(bulb);
  }

  // 5. GRAND PANELED OAK ENTRANCE DOOR ON SOUTH WALL (X = -1.65, Z = +4.12)
  const doorGroup = new THREE.Group();
  doorGroup.position.set(-1.65, 0, halfD - 0.06);

  const doorFrame = new THREE.Mesh(
    new THREE.BoxGeometry(1.24, 2.34, 0.12),
    walnutMat
  );
  doorFrame.position.set(0, 1.17, 0);
  doorGroup.add(doorFrame);

  const doorSlab = new THREE.Mesh(
    new THREE.BoxGeometry(1.06, 2.22, 0.08),
    new THREE.MeshStandardMaterial({
      map: textures.walnutMap,
      color: 0x6f4426,
      roughness: 0.45,
      metalness: 0.06,
    })
  );
  doorSlab.position.set(0, 1.11, -0.04);
  doorGroup.add(doorSlab);

  // Brass kickplate & handle
  const kickplate = new THREE.Mesh(
    new THREE.BoxGeometry(1.02, 0.22, 0.015),
    brassMat
  );
  kickplate.position.set(0, 0.13, -0.085);
  doorGroup.add(kickplate);

  const handlePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.22, 0.018),
    brassMat
  );
  handlePlate.position.set(0.39, 1.05, -0.086);
  doorGroup.add(handlePlate);

  const lever = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.028, 0.06),
    brassMat
  );
  lever.position.set(0.34, 1.07, -0.115);
  doorGroup.add(lever);

  // Suite 49 brass plaque on door
  const doorPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.38, 0.14),
    new THREE.MeshStandardMaterial({
      map: textures.suitePlaqueMap,
      roughness: 0.35,
      metalness: 0.65,
    })
  );
  doorPlaque.rotation.y = Math.PI;
  doorPlaque.position.set(0, 1.92, -0.088);
  doorGroup.add(doorPlaque);

  // Festive Christmas Pine Wreath on the inside of the door
  const wreathMat = new THREE.MeshStandardMaterial({
    color: 0x1a4a2b,
    roughness: 0.85,
  });
  const wreath = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.065, 10, 22),
    wreathMat
  );
  wreath.position.set(0, 1.5, -0.11);
  doorGroup.add(wreath);

  // Red holly berries & velvet bow on wreath
  const berryMat = new THREE.MeshStandardMaterial({
    color: 0xc21b26,
    roughness: 0.35,
    emissive: 0x3a0508,
  });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const berry = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), berryMat);
    berry.position.set(Math.cos(a) * 0.24, 1.5 + Math.sin(a) * 0.24, -0.16);
    doorGroup.add(berry);
  }
  // Sculpted satin crimson bow at the bottom of the door wreath
  const bowGroup = new THREE.Group();
  bowGroup.position.set(0, 1.25, -0.188);
  const bowKnot = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), berryMat);
  bowGroup.add(bowKnot);
  for (const side of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.019, 8, 16), berryMat);
    loop.scale.set(1.25, 0.72, 0.55);
    loop.position.set(side * 0.068, 0.015, 0);
    loop.rotation.z = side * 0.25;
    bowGroup.add(loop);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.14, 0.012), berryMat);
    tail.position.set(side * 0.042, -0.075, -0.005);
    tail.rotation.z = -side * 0.26;
    bowGroup.add(tail);
  }
  doorGroup.add(bowGroup);

  // Recessed classic molded door panels
  const panelTrimMat = new THREE.MeshStandardMaterial({
    map: textures.walnutMap,
    color: 0x4b2c17,
    roughness: 0.5,
  });
  for (const py of [0.68, 1.56]) {
    const inset = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.68, 0.016),
      panelTrimMat
    );
    inset.position.set(0, py, -0.082);
    doorGroup.add(inset);
  }

  group.add(doorGroup);

  return {
    group,
    ceilingConstellationMats,
    windowLightSpillMesh,
  };
}
