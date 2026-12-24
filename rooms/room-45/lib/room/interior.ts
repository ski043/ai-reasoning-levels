import * as THREE from "three";
import type { RoomTextures } from "./textures";

export type InteractableId =
  | "light-switch"
  | "red-button"
  | "booking-desk"
  | "window-seat"
  | "porthole";

export interface InteractableMeta {
  id: InteractableId;
  label: string;
  hint: string;
}

export interface RoomInterior {
  group: THREE.Group;
  interactables: THREE.Object3D[];
  update: (
    elapsed: number,
    dt: number,
    lightsOn: boolean,
    surpriseTime: number | null,
    hoveredId: InteractableId | null
  ) => void;
  dispose: () => void;
}

function tagInteractable(
  obj: THREE.Object3D,
  meta: InteractableMeta,
  bucket: THREE.Object3D[]
): void {
  obj.userData.interactable = meta;
  bucket.push(obj);
}

/**
 * Builds an architectural bulkhead wall with an exact circular cutout opening
 * (no z-fighting, true deep bevel reveal for the panoramic oculus and porthole).
 */
function createWallWithCircularOpening(
  width: number,
  height: number,
  holeCenterX: number,
  holeCenterY: number,
  holeRadius: number,
  thickness: number,
  material: THREE.Material
): THREE.Mesh {
  const shape = new THREE.Shape();
  const hw = width / 2;
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, height);
  shape.lineTo(-hw, height);
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(holeCenterX, holeCenterY, holeRadius, 0, Math.PI * 2, false);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 48,
  });

  // Normalize UVs smoothly in meters so wood/steel textures tile cleanly
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (pos.getX(i) + hw) / width, pos.getY(i) / height);
  }
  uv.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}

function createArtDecoSconce(
  brassMat: THREE.Material,
  glassMat: THREE.MeshStandardMaterial
): THREE.Group {
  const g = new THREE.Group();

  const backplate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.11, 0.34, 8),
    brassMat
  );
  backplate.scale.set(1, 1, 0.35);
  g.add(backplate);

  // Fluted milk-glass Art-Deco torch shade
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.052, 0.28, 12),
    glassMat
  );
  shade.position.set(0, 0.04, 0.1);
  g.add(shade);

  // Brass collar bands on shade
  for (const by of [-0.08, 0.04, 0.16]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.068 + (by + 0.08) * 0.14, 0.011, 8, 18),
      brassMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, by, 0.1);
    g.add(ring);
  }

  return g;
}

function createDivingHelmet(brassMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();

  // Corselet breastplate collar
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.32, 0.16, 20),
    brassMat
  );
  collar.position.y = 0.08;
  g.add(collar);

  // Helmet dome
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.23, 24, 18),
    brassMat
  );
  dome.scale.set(1, 1.08, 1);
  dome.position.y = 0.34;
  g.add(dome);

  // Neck ring with rivets
  const neckRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.22, 0.028, 10, 24),
    brassMat
  );
  neckRing.rotation.x = Math.PI / 2;
  neckRing.position.y = 0.16;
  g.add(neckRing);

  // Front & side circular faceports with protective brass cross-grilles
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x227788,
    emissive: 0x0b3a44,
    emissiveIntensity: 0.45,
    roughness: 0.1,
    metalness: 0.1,
    transmission: 0.4,
    transparent: true,
    opacity: 0.85,
  });

  const ports: Array<[number, number, number, number, number]> = [
    [0, 0.34, 0.21, 0, 0.088],
    [-0.19, 0.36, 0.06, -Math.PI / 2.4, 0.062],
    [0.19, 0.36, 0.06, Math.PI / 2.4, 0.062],
  ];
  for (const [px, py, pz, ry, r] of ports) {
    const port = new THREE.Group();
    port.position.set(px, py, pz);
    port.rotation.y = ry;

    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.016, 10, 20), brassMat);
    port.add(rim);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(r * 0.92, 18), glassMat);
    lens.position.z = -0.005;
    port.add(lens);

    // Protective cross bars
    const bar1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, r * 2, 6),
      brassMat
    );
    bar1.position.z = 0.012;
    port.add(bar1);

    const bar2 = bar1.clone();
    bar2.rotation.z = Math.PI / 2;
    port.add(bar2);

    g.add(port);
  }

  return g;
}

export function createRoomInterior(textures: RoomTextures): RoomInterior {
  const group = new THREE.Group();
  const interactables: THREE.Object3D[] = [];

  // Shared PBR Materials
  const teakMat = new THREE.MeshStandardMaterial({
    map: textures.teakAlbedo,
    bumpMap: textures.teakBump,
    bumpScale: 0.03,
    roughness: 0.46,
    metalness: 0.08,
  });

  const darkWalnutMat = new THREE.MeshStandardMaterial({
    color: 0x3a2113,
    map: textures.teakAlbedo,
    bumpMap: textures.teakBump,
    bumpScale: 0.02,
    roughness: 0.36,
    metalness: 0.1,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    map: textures.brassAlbedo,
    bumpMap: textures.brassBump,
    bumpScale: 0.015,
    roughness: 0.28,
    metalness: 0.88,
  });

  const darkBrassMat = new THREE.MeshStandardMaterial({
    color: 0x8f6b32,
    bumpMap: textures.brassBump,
    bumpScale: 0.018,
    roughness: 0.42,
    metalness: 0.82,
  });

  const steelMat = new THREE.MeshStandardMaterial({
    map: textures.steelAlbedo,
    bumpMap: textures.steelBump,
    bumpScale: 0.03,
    roughness: 0.56,
    metalness: 0.62,
  });

  const crimsonVelvetMat = new THREE.MeshStandardMaterial({
    map: textures.velvetCrimsonAlbedo,
    bumpMap: textures.velvetBump,
    bumpScale: 0.025,
    roughness: 0.86,
    metalness: 0.04,
  });

  const emeraldVelvetMat = new THREE.MeshStandardMaterial({
    map: textures.velvetEmeraldAlbedo,
    bumpMap: textures.velvetBump,
    bumpScale: 0.022,
    roughness: 0.84,
    metalness: 0.05,
  });

  const linenMat = new THREE.MeshStandardMaterial({
    map: textures.linenAlbedo,
    roughness: 0.9,
    metalness: 0.02,
  });

  const floorMat = new THREE.MeshStandardMaterial({
    map: textures.floorAlbedo,
    roughnessMap: textures.floorRoughness,
    roughness: 0.52,
    metalness: 0.28,
  });

  const lampGlassMat = new THREE.MeshStandardMaterial({
    color: 0xfff0d2,
    emissive: 0xffb354,
    emissiveIntensity: 2.1,
    roughness: 0.25,
    metalness: 0.05,
  });

  const domeGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x9ce7f5,
    roughness: 0.06,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 0.85,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // =========================================================================
  // 1. ARCHITECTURAL SHELL — FLOOR, WALLS, VAULTED PRESSURE HULL & WINDOWS
  // =========================================================================

  // Floor with inlaid compass-rose terrazzo medallion
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 8.7), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 0.1);
  floor.receiveShadow = true;
  group.add(floor);

  // Woven Art-Deco wool rug under sleeping & lounge zone
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 4.3),
    new THREE.MeshStandardMaterial({
      map: textures.rugAlbedo,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-1.9, 0.008, -0.15);
  rug.receiveShadow = true;
  group.add(rug);

  // NORTH WALL (Z = -4.2) with monumental 3.76m circular Panoramic Oculus cutout
  const northWall = createWallWithCircularOpening(
    8.5,
    4.0,
    0,
    1.98,
    1.88,
    0.42,
    steelMat
  );
  northWall.position.set(0, 0, -4.62);
  group.add(northWall);

  // Fluted teak wainscot wings flanking the panoramic oculus (with matching brass dado & cornice)
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.98, 2.98, 0.08), teakMat);
    panel.position.set(side * 3.19, 1.49, -4.16);
    panel.receiveShadow = true;
    group.add(panel);

    const dado = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.055, 0.1), brassMat);
    dado.position.set(side * 3.19, 1.12, -4.14);
    group.add(dado);

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.055, 0.1), brassMat);
    cornice.position.set(side * 3.19, 2.96, -4.14);
    group.add(cornice);
  }

  // Monumental Panoramic Oculus Brass Ring, 32 Pressure Bolts & Curved Dome Glass
  const oculusCenter = new THREE.Vector3(0, 1.98, -4.18);
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.96, 0.145, 18, 64),
    brassMat
  );
  outerRing.position.copy(oculusCenter);
  group.add(outerRing);

  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.83, 0.055, 12, 56),
    darkBrassMat
  );
  innerRing.position.set(0, 1.98, -4.32);
  group.add(innerRing);

  // 32 machined hexagonal brass pressure bolts around the oculus ring
  const boltGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.075, 6);
  boltGeo.rotateX(Math.PI / 2);
  const oculusBolts = new THREE.InstancedMesh(boltGeo, brassMat, 32);
  const bDummy = new THREE.Object3D();
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    bDummy.position.set(
      Math.cos(a) * 1.96,
      1.98 + Math.sin(a) * 1.96,
      -4.05
    );
    bDummy.rotation.set(0, 0, a);
    bDummy.updateMatrix();
    oculusBolts.setMatrixAt(i, bDummy.matrix);
  }
  oculusBolts.instanceMatrix.needsUpdate = true;
  group.add(oculusBolts);

  // Gently bowed sapphire-tinted reinforced glass dome
  const oculusGlass = new THREE.Mesh(
    new THREE.SphereGeometry(3.45, 36, 20, 0, Math.PI * 2, 0, 0.58),
    domeGlassMat
  );
  oculusGlass.rotation.x = -Math.PI / 2;
  oculusGlass.position.set(0, 1.98, -1.38);
  group.add(oculusGlass);

  // Vintage Brass Depth & Hull-Load Pressure Gauges on right side of North bulkhead
  const gaugeGroup = new THREE.Group();
  gaugeGroup.position.set(2.58, 2.1, -4.11);
  const gaugeSpecs: Array<[number, THREE.CanvasTexture]> = [
    [0.27, textures.depthGaugeFace],
    [-0.27, textures.pressureGaugeFace],
  ];
  const gaugeNeedles: THREE.Mesh[] = [];
  for (const [gy, faceTex] of gaugeSpecs) {
    const casing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.21, 0.23, 0.09, 24),
      brassMat
    );
    casing.rotation.x = Math.PI / 2;
    casing.position.y = gy;
    gaugeGroup.add(casing);

    const dial = new THREE.Mesh(
      new THREE.CircleGeometry(0.185, 24),
      new THREE.MeshStandardMaterial({
        map: faceTex,
        emissiveMap: faceTex,
        emissive: new THREE.Color(0x9be6f0),
        emissiveIntensity: 0.45,
        roughness: 0.25,
      })
    );
    dial.position.set(0, gy, 0.048);
    gaugeGroup.add(dial);

    // Subtle animated trembling brass indicator pin on top of dial
    const pin = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.12, 0.008),
      new THREE.MeshBasicMaterial({ color: 0xff6b4a })
    );
    pin.position.set(0, gy, 0.054);
    gaugeGroup.add(pin);
    gaugeNeedles.push(pin);
  }
  group.add(gaugeGroup);

  // WEST WALL (X = -4.2) with unobstructed circular Bedside Porthole centered between ribs at Z = -2.72, Y = 2.02
  const westWall = createWallWithCircularOpening(
    8.7,
    3.1,
    2.82, // shape X = +2.82 maps to world Z = 0.1 - 2.82 = -2.72 (cleanly centered between ribs -1.85 and -3.85)
    2.02,
    0.56,
    0.36,
    teakMat
  );
  westWall.rotation.y = Math.PI / 2;
  westWall.position.set(-4.56, 0, 0.1);
  group.add(westWall);

  // Bedside Porthole Brass Bezel, 16 Bolts & Click Target
  const portholeGroup = new THREE.Group();
  portholeGroup.position.set(-4.18, 2.02, -2.72);
  portholeGroup.rotation.y = Math.PI / 2;

  const portholeRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.59, 0.068, 14, 40),
    brassMat
  );
  portholeGroup.add(portholeRing);

  const phBolts = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.05, 6).rotateX(Math.PI / 2),
    brassMat,
    16
  );
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    bDummy.position.set(Math.cos(a) * 0.59, Math.sin(a) * 0.59, 0.05);
    bDummy.rotation.set(0, 0, a);
    bDummy.updateMatrix();
    phBolts.setMatrixAt(i, bDummy.matrix);
  }
  phBolts.instanceMatrix.needsUpdate = true;
  portholeGroup.add(phBolts);

  const portholeGlass = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 32),
    domeGlassMat
  );
  portholeGlass.position.z = -0.04;
  portholeGroup.add(portholeGlass);

  const portholeHit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.66, 0.66, 0.18, 20).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  tagInteractable(
    portholeHit,
    {
      id: "porthole",
      label: "Bedside Porthole",
      hint: "Look out into the western trench",
    },
    interactables
  );
  portholeGroup.add(portholeHit);
  group.add(portholeGroup);

  // EAST WALL (X = +4.2) — Fluted Teak Wainscot + Steel Upper Plating + Brass Trim
  const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.05, 8.7), teakMat);
  eastWall.position.set(4.24, 1.525, 0.1);
  eastWall.receiveShadow = true;
  group.add(eastWall);

  // SOUTH WALL (Z = +4.4) — Back Bulkhead & Pressurized Airlock Suite Door
  const southWall = new THREE.Mesh(new THREE.BoxGeometry(8.5, 4.0, 0.18), teakMat);
  southWall.position.set(0, 2.0, 4.46);
  southWall.receiveShadow = true;
  group.add(southWall);

  // Brass Dado Rail & Cornice Trim along East, West, and South walls
  for (const ry of [0.14, 1.12, 2.96]) {
    const eastRail = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, ry === 0.14 ? 0.28 : 0.055, 8.5),
      ry === 0.14 ? darkWalnutMat : brassMat
    );
    eastRail.position.set(4.15, ry, 0.1);
    group.add(eastRail);

    const westRail = eastRail.clone();
    westRail.position.x = -4.15;
    group.add(westRail);

    const southRail = new THREE.Mesh(
      new THREE.BoxGeometry(8.4, ry === 0.14 ? 0.28 : 0.055, 0.06),
      ry === 0.14 ? darkWalnutMat : brassMat
    );
    southRail.position.set(0, ry, 4.35);
    group.add(southRail);
  }

  // VAULTED PRESSURE-HULL CEILING & 5 MONUMENTAL ARCHED STEEL-AND-BRASS RIBS
  const vaultCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-4.24, 2.92, 0),
    new THREE.Vector3(-3.0, 3.58, 0),
    new THREE.Vector3(0, 3.88, 0),
    new THREE.Vector3(3.0, 3.58, 0),
    new THREE.Vector3(4.24, 2.92, 0),
  ]);

  // Curved vaulted ceiling shell
  const vaultPoints = vaultCurve.getPoints(28);
  const vaultGeo = new THREE.BufferGeometry();
  const vVerts: number[] = [];
  const vUvs: number[] = [];
  const vIdx: number[] = [];
  const zMin = -4.35;
  const zMax = 4.48;
  for (let i = 0; i < vaultPoints.length; i++) {
    const p = vaultPoints[i];
    const u = i / (vaultPoints.length - 1);
    vVerts.push(p.x, p.y, zMin, p.x, p.y, zMax);
    vUvs.push(u * 2, 0, u * 2, 2);
    if (i < vaultPoints.length - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      vIdx.push(a, c, b, b, c, d);
    }
  }
  vaultGeo.setAttribute("position", new THREE.Float32BufferAttribute(vVerts, 3));
  vaultGeo.setAttribute("uv", new THREE.Float32BufferAttribute(vUvs, 2));
  vaultGeo.setIndex(vIdx);
  vaultGeo.computeVertexNormals();
  const ceilingVault = new THREE.Mesh(vaultGeo, steelMat);
  group.add(ceilingVault);

  // Subtle Animated Ocean Caustic Light Layer rippling softly across the upper vault!
  const causticMat = new THREE.MeshBasicMaterial({
    map: textures.causticMap,
    color: 0x4ae3f5,
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const causticVault = new THREE.Mesh(vaultGeo, causticMat);
  causticVault.position.y = -0.025;
  group.add(causticVault);

  // 5 Arched Pressure-Hull Structural Ribs + Vertical Bulkhead Pilasters
  const ribZPositions = [-3.85, -1.85, 0.52, 2.45, 4.22];
  for (const rz of ribZPositions) {
    const ribArch = new THREE.Mesh(
      new THREE.TubeGeometry(vaultCurve, 32, 0.11, 10, false),
      steelMat
    );
    ribArch.position.z = rz;
    group.add(ribArch);

    // Gleaming brass inner flange along the underside of each rib
    const brassArch = new THREE.Mesh(
      new THREE.TubeGeometry(vaultCurve, 32, 0.036, 8, false),
      brassMat
    );
    brassArch.position.set(0, -0.095, rz);
    group.add(brassArch);

    // Vertical wall pilasters supporting the arch on both sides
    for (const side of [-1, 1]) {
      const pilaster = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 2.98, 0.22),
        steelMat
      );
      pilaster.position.set(side * 4.13, 1.49, rz);
      group.add(pilaster);

      const trimStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.035, 2.96, 0.08),
        brassMat
      );
      trimStrip.position.set(side * 4.03, 1.49, rz);
      group.add(trimStrip);
    }
  }

  // CENTRAL ART-DECO CEILING DOME: Warm Halo Chandelier (ON) + Hidden Phosphorescent Star-Chart (OFF)!
  const ceilingMedallion = new THREE.Group();
  ceilingMedallion.position.set(0, 3.81, 0.25);

  const chandelierBrass = new THREE.Mesh(
    new THREE.TorusGeometry(1.18, 0.055, 12, 48),
    brassMat
  );
  chandelierBrass.rotation.x = Math.PI / 2;
  ceilingMedallion.add(chandelierBrass);

  const chandelierHaloMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d8,
    emissive: 0xffba5c,
    emissiveIntensity: 2.3,
    roughness: 0.2,
  });
  const chandelierHalo = new THREE.Mesh(
    new THREE.TorusGeometry(1.06, 0.068, 12, 48),
    chandelierHaloMat
  );
  chandelierHalo.rotation.x = Math.PI / 2;
  chandelierHalo.position.y = -0.03;
  ceilingMedallion.add(chandelierHalo);

  // Hidden Phosphorescent Bathymetric Star-Chart Disc (blooms vividly when cabin lights are OFF!)
  const starChartMat = new THREE.MeshStandardMaterial({
    color: 0x0b1622,
    emissiveMap: textures.starChartEmissive,
    emissive: new THREE.Color(0x5ef8ee),
    emissiveIntensity: 0.08,
    roughness: 0.6,
    metalness: 0.2,
  });
  const starChartDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.04, 48),
    starChartMat
  );
  starChartDisc.rotation.x = Math.PI / 2;
  starChartDisc.position.y = 0.01;
  ceilingMedallion.add(starChartDisc);
  group.add(ceilingMedallion);

  // 4 Wall-Mounted Art-Deco Sconces
  const sconceCoords: Array<[number, number, number, number]> = [
    [-4.06, 2.22, -3.45, Math.PI / 2],
    [-4.06, 2.22, 2.05, Math.PI / 2],
    [4.06, 2.22, -2.55, -Math.PI / 2],
    [4.06, 2.22, 3.15, -Math.PI / 2],
  ];
  for (const [sx, sy, sz, rotY] of sconceCoords) {
    const sconce = createArtDecoSconce(brassMat, lampGlassMat);
    sconce.position.set(sx, sy, sz);
    sconce.rotation.y = rotY;
    group.add(sconce);
  }

  // =========================================================================
  // 2. HERO INTERACTIVE #1: PHYSICAL WORKING BRASS LIGHT SWITCH PANEL
  // Mounted prominently on the East bulkhead pilaster at (3.98, 1.46, 0.52)
  // =========================================================================
  const lightSwitchGroup = new THREE.Group();
  lightSwitchGroup.position.set(4.01, 1.46, 0.52);
  lightSwitchGroup.rotation.y = -Math.PI / 2;

  // Beveled antique brass faceplate
  const lsPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.36, 0.032),
    brassMat
  );
  lightSwitchGroup.add(lsPlate);

  // Recessed dark bronze switch bed
  const lsRecess = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.22, 0.02),
    steelMat
  );
  lsRecess.position.set(0, -0.02, 0.016);
  lightSwitchGroup.add(lsRecess);

  // Engraved "Cabin Lights" mini plaque above
  const lsPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.082),
    new THREE.MeshStandardMaterial({
      map: textures.plaqueLightSwitch,
      roughness: 0.35,
      metalness: 0.5,
    })
  );
  lsPlaque.position.set(0, 0.245, 0.018);
  lightSwitchGroup.add(lsPlaque);

  // Hover highlight brass collar
  const lsHighlightMat = new THREE.MeshBasicMaterial({
    color: 0xffdc85,
    transparent: true,
    opacity: 0,
  });
  const lsHighlight = new THREE.Mesh(
    new THREE.BoxGeometry(0.275, 0.395, 0.016),
    lsHighlightMat
  );
  lsHighlight.position.z = 0.004;
  lightSwitchGroup.add(lsHighlight);

  // Warm amber ON jewel (top) & cool cyan OFF jewel (bottom)
  const jewelOnMat = new THREE.MeshStandardMaterial({
    color: 0xffcf70,
    emissive: 0xffaa33,
    emissiveIntensity: 2.4,
    roughness: 0.15,
  });
  const jewelOffMat = new THREE.MeshStandardMaterial({
    color: 0x3ef0ff,
    emissive: 0x22d8f0,
    emissiveIntensity: 0.15,
    roughness: 0.15,
  });
  const jewelOn = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), jewelOnMat);
  jewelOn.position.set(0, 0.135, 0.022);
  lightSwitchGroup.add(jewelOn);

  const jewelOff = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), jewelOffMat);
  jewelOff.position.set(0, -0.145, 0.022);
  lightSwitchGroup.add(jewelOff);

  // Pivoting Chunky Brass Toggle Lever!
  const togglePivot = new THREE.Group();
  togglePivot.position.set(0, -0.01, 0.026);
  const leverStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.022, 0.11, 12).rotateX(Math.PI / 2),
    brassMat
  );
  leverStem.position.z = 0.055;
  togglePivot.add(leverStem);

  const leverTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.029, 14, 12),
    brassMat
  );
  leverTip.position.z = 0.112;
  togglePivot.add(leverTip);
  togglePivot.rotation.x = -0.52; // starts UP (ON)
  lightSwitchGroup.add(togglePivot);

  // Generous invisible click target around the switch panel
  const lsHit = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.56, 0.24),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  lsHit.position.set(0, 0.04, 0.08);
  tagInteractable(
    lsHit,
    {
      id: "light-switch",
      label: "Cabin Light Switch",
      hint: "Toggle warm amber cabin lights & bioluminescent night mode",
    },
    interactables
  );
  lightSwitchGroup.add(lsHit);
  group.add(lightSwitchGroup);

  // =========================================================================
  // 3. HERO INTERACTIVE #2: THE RED BUTTON PEDESTAL ("DEEP RESONATOR")
  // Positioned heroically beside the panoramic oculus at (2.35, 0, -2.28)
  // =========================================================================
  const redPedestal = new THREE.Group();
  redPedestal.position.set(2.35, 0, -2.28);
  redPedestal.rotation.y = -0.55; // angled gently toward the room center!

  // Stepped octagonal cast-steel & brass pedestal base
  const pedBase1 = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.37, 0.1, 8),
    steelMat
  );
  pedBase1.position.y = 0.05;
  pedBase1.castShadow = true;
  pedBase1.receiveShadow = true;
  redPedestal.add(pedBase1);

  const pedBaseRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.28, 0.07, 16),
    brassMat
  );
  pedBaseRing.position.y = 0.135;
  redPedestal.add(pedBaseRing);

  // Fluted Art-Deco column
  const pedCol = new THREE.Mesh(
    new THREE.CylinderGeometry(0.145, 0.185, 0.72, 12),
    steelMat
  );
  pedCol.position.y = 0.52;
  pedCol.castShadow = true;
  redPedestal.add(pedCol);

  // Decorative brass collar rings along the column
  for (const cy of [0.28, 0.54, 0.84]) {
    const cr = new THREE.Mesh(
      new THREE.TorusGeometry(0.172 - (cy - 0.28) * 0.03, 0.018, 10, 24),
      brassMat
    );
    cr.rotation.x = Math.PI / 2;
    cr.position.y = cy;
    redPedestal.add(cr);
  }

  // Brass conduit pressure pipe running down from pedestal into deck
  const conduitCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.76, -0.14),
    new THREE.Vector3(0, 0.52, -0.26),
    new THREE.Vector3(0, 0.12, -0.26),
    new THREE.Vector3(0, 0.02, -0.2),
  ]);
  redPedestal.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(conduitCurve, 16, 0.022, 8, false),
      darkBrassMat
    )
  );

  // Angled Control Console Crown (tilted slightly toward guest for tactile invitation)
  const crown = new THREE.Group();
  crown.position.set(0, 0.94, 0);
  crown.rotation.x = 0.26;

  const crownHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.21, 0.12, 8),
    darkBrassMat
  );
  crownHousing.castShadow = true;
  crown.add(crownHousing);

  // Engraved "Deep Resonator — Do Not Press" brass plaque cleanly mounted on front bezel
  const rbPlaqueBacking = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.098, 0.016),
    darkBrassMat
  );
  rbPlaqueBacking.position.set(0, -0.015, 0.236);
  rbPlaqueBacking.rotation.x = -0.18;
  crown.add(rbPlaqueBacking);

  const rbPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.285, 0.088),
    new THREE.MeshStandardMaterial({
      map: textures.plaqueRedButton,
      roughness: 0.32,
      metalness: 0.45,
    })
  );
  rbPlaque.position.set(0, -0.015, 0.246);
  rbPlaque.rotation.x = -0.18;
  crown.add(rbPlaque);

  // Protective raised brass guard collar around the red button
  const guardCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.155, 0.165, 0.075, 24, 1, true),
    brassMat
  );
  guardCollar.position.y = 0.085;
  crown.add(guardCollar);

  const guardLip = new THREE.Mesh(
    new THREE.TorusGeometry(0.158, 0.018, 10, 28),
    brassMat
  );
  guardLip.rotation.x = Math.PI / 2;
  guardLip.position.y = 0.122;
  crown.add(guardLip);

  // Hover highlight halo around guard lip
  const rbHighlightMat = new THREE.MeshBasicMaterial({
    color: 0xff6254,
    transparent: true,
    opacity: 0,
  });
  const rbHighlight = new THREE.Mesh(
    new THREE.TorusGeometry(0.185, 0.014, 10, 28),
    rbHighlightMat
  );
  rbHighlight.rotation.x = Math.PI / 2;
  rbHighlight.position.y = 0.125;
  crown.add(rbHighlight);

  // THE LUMINOUS DOMED CRIMSON RED BUTTON CAP (physically presses down!)
  const redButtonMat = new THREE.MeshPhysicalMaterial({
    color: 0xd91424,
    emissive: 0xff1c2e,
    emissiveIntensity: 1.55,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const redButtonCap = new THREE.Group();
  redButtonCap.position.y = 0.095;

  const capBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.122, 0.126, 0.065, 28),
    redButtonMat
  );
  redButtonCap.add(capBase);

  const capDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.122, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.48),
    redButtonMat
  );
  capDome.scale.set(1, 0.55, 1);
  capDome.position.y = 0.031;
  redButtonCap.add(capDome);
  crown.add(redButtonCap);

  redPedestal.add(crown);

  // Generous invisible click target covering the button & upper crown
  const rbHit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.58, 16),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  rbHit.position.y = 1.04;
  tagInteractable(
    rbHit,
    {
      id: "red-button",
      label: "Red Button — Deep Resonator",
      hint: "Press to trigger the abyssal sonar call",
    },
    interactables
  );
  redPedestal.add(rbHit);
  group.add(redPedestal);

  // Subtle crimson point light right over the Red Button cap
  const redButtonLight = new THREE.PointLight(0xff2438, 1.4, 2.8, 1.8);
  redButtonLight.position.set(2.35, 1.24, -2.28);
  group.add(redButtonLight);

  // =========================================================================
  // 4. HERO INTERACTIVE #3: CURVED WINDOW BANQUETTE BENEATH THE OCULUS
  // =========================================================================
  const banquette = new THREE.Group();
  banquette.position.set(0, 0, -3.55);

  // Curved dark teak plinth base
  const benchBase = new THREE.Mesh(
    new THREE.BoxGeometry(3.45, 0.38, 0.92),
    darkWalnutMat
  );
  benchBase.position.y = 0.19;
  benchBase.receiveShadow = true;
  banquette.add(benchBase);

  // Brass cove kickplate trim
  const benchBrass = new THREE.Mesh(
    new THREE.BoxGeometry(3.48, 0.045, 0.94),
    brassMat
  );
  benchBrass.position.y = 0.04;
  banquette.add(benchBrass);

  // Plush tufted crimson-velvet cushion seat
  const benchCushion = new THREE.Mesh(
    new THREE.BoxGeometry(3.42, 0.18, 0.9),
    crimsonVelvetMat
  );
  benchCushion.position.y = 0.47;
  benchCushion.receiveShadow = true;
  banquette.add(benchCushion);

  // Curved brass armrests at ends of banquette
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.86, 16).rotateX(Math.PI / 2),
      crimsonVelvetMat
    );
    arm.position.set(side * 1.66, 0.62, 0);
    banquette.add(arm);

    const armCap = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.015, 8, 20),
      brassMat
    );
    armCap.position.set(side * 1.66, 0.62, 0.43);
    banquette.add(armCap);
  }

  // Sculpted velvet throw pillows on the banquette
  const bPillowPositions: Array<[number, number, number, THREE.Material]> = [
    [-1.25, 0.68, -0.18, emeraldVelvetMat],
    [1.22, 0.68, -0.16, emeraldVelvetMat],
    [-0.78, 0.64, -0.22, linenMat],
  ];
  for (const [px, py, pz, mat] of bPillowPositions) {
    const pillow = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), mat);
    pillow.scale.set(1.25, 0.82, 0.55);
    pillow.position.set(px, py, pz);
    pillow.rotation.set(-0.22, px < 0 ? 0.25 : -0.25, 0);
    banquette.add(pillow);
  }

  const benchHit = new THREE.Mesh(
    new THREE.BoxGeometry(3.6, 0.9, 1.1),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  benchHit.position.y = 0.45;
  tagInteractable(
    benchHit,
    {
      id: "window-seat",
      label: "Panoramic Window Banquette",
      hint: "Sit by the 4-meter abyssal oculus",
    },
    interactables
  );
  banquette.add(benchHit);
  group.add(banquette);

  // =========================================================================
  // 5. ART-DECO SLEEPING ALCOVE (West Side, facing +X with diagonal window view)
  // =========================================================================
  const bedGroup = new THREE.Group();
  bedGroup.position.set(-2.65, 0, 0.05);
  bedGroup.rotation.y = Math.PI / 2;

  // Sculpted Walnut & Brass Sunburst Headboard
  const hbMain = new THREE.Mesh(
    new THREE.BoxGeometry(2.38, 1.48, 0.14),
    darkWalnutMat
  );
  hbMain.position.set(0, 0.82, -1.16);
  hbMain.castShadow = true;
  bedGroup.add(hbMain);

  // Arched Art-Deco crown on headboard
  const crownShape = new THREE.Shape();
  crownShape.absarc(0, 0, 0.86, 0, Math.PI, false);
  crownShape.closePath();
  const hbCrownGeo = new THREE.ExtrudeGeometry(crownShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  hbCrownGeo.translate(0, 0, -0.07);
  const hbCrown = new THREE.Mesh(hbCrownGeo, darkWalnutMat);
  hbCrown.scale.set(1.28, 0.44, 1);
  hbCrown.position.set(0, 1.54, -1.16);
  bedGroup.add(hbCrown);

  // Gleaming brass sunburst rays inlaid across the headboard
  for (let i = -3; i <= 3; i++) {
    const ray = new THREE.Mesh(
      new THREE.BoxGeometry(0.028, 0.82, 0.02),
      brassMat
    );
    ray.position.set(i * 0.24, 1.28, -1.08);
    ray.rotation.z = -i * 0.13;
    bedGroup.add(ray);
  }
  const hbBrassTop = new THREE.Mesh(
    new THREE.BoxGeometry(2.42, 0.045, 0.16),
    brassMat
  );
  hbBrassTop.position.set(0, 1.56, -1.16);
  bedGroup.add(hbBrassTop);

  // Bed platform frame
  const bedFrame = new THREE.Mesh(
    new THREE.BoxGeometry(2.26, 0.34, 2.38),
    darkWalnutMat
  );
  bedFrame.position.set(0, 0.22, 0);
  bedFrame.castShadow = true;
  bedFrame.receiveShadow = true;
  bedGroup.add(bedFrame);

  // Brass corner legs
  for (const [lx, lz] of [
    [-1.02, -1.08],
    [1.02, -1.08],
    [-1.02, 1.08],
    [1.02, 1.08],
  ]) {
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.032, 0.16, 12),
      brassMat
    );
    leg.position.set(lx, 0.08, lz);
    bedGroup.add(leg);
  }

  // Crisp ivory linen mattress
  const mattress = new THREE.Mesh(
    new THREE.BoxGeometry(2.14, 0.26, 2.22),
    linenMat
  );
  mattress.position.set(0, 0.51, 0.02);
  mattress.receiveShadow = true;
  bedGroup.add(mattress);

  // Plush deep-crimson velvet quilted duvet covering lower 2/3 of bed
  const duvet = new THREE.Mesh(
    new THREE.BoxGeometry(2.22, 0.14, 1.56),
    crimsonVelvetMat
  );
  duvet.position.set(0, 0.62, 0.36);
  duvet.castShadow = true;
  duvet.receiveShadow = true;
  bedGroup.add(duvet);

  // Soft folded ivory-linen duvet cuff
  const duvetFold = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 2.22, 14).rotateZ(Math.PI / 2),
    linenMat
  );
  duvetFold.position.set(0, 0.65, -0.4);
  bedGroup.add(duvetFold);

  // Emerald velvet foot-runner throw blanket
  const runner = new THREE.Mesh(
    new THREE.BoxGeometry(2.25, 0.06, 0.48),
    emeraldVelvetMat
  );
  runner.position.set(0, 0.68, 0.88);
  bedGroup.add(runner);

  // 4 Sculpted Luxury Pillows (2 wide ivory linen sleeping pillows + 2 angled emerald velvet cushions)
  for (const side of [-0.54, 0.54]) {
    const backPillow = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.34, 0.24),
      linenMat
    );
    backPillow.position.set(side, 0.82, -0.92);
    backPillow.rotation.x = -0.24;
    backPillow.castShadow = true;
    bedGroup.add(backPillow);

    // Soft rounded top bolster edge along sleeping pillow
    const topEdge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.115, 0.86, 12).rotateZ(Math.PI / 2),
      linenMat
    );
    topEdge.position.set(side, 0.96, -0.96);
    bedGroup.add(topEdge);

    // Angled emerald-velvet square decorative cushion resting cleanly in front
    const accentPillow = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.3, 0.14),
      emeraldVelvetMat
    );
    accentPillow.position.set(side * 0.64, 0.77, -0.66);
    accentPillow.rotation.set(-0.34, side < 0 ? 0.14 : -0.14, 0);
    accentPillow.castShadow = true;
    bedGroup.add(accentPillow);
  }

  // Flanking Art-Deco Nightstands + Glowing Milk-Glass Table Lamps
  for (const side of [-1.52, 1.52]) {
    const ns = new THREE.Group();
    ns.position.set(side, 0, -0.86);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.56, 0.5),
      darkWalnutMat
    );
    body.position.y = 0.32;
    body.castShadow = true;
    ns.add(body);

    const pull = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.025, 0.03),
      brassMat
    );
    pull.position.set(0, 0.42, 0.26);
    ns.add(pull);

    // Table lamp
    const lampBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.095, 0.16, 14),
      brassMat
    );
    lampBase.position.y = 0.68;
    ns.add(lampBase);

    const lampShade = new THREE.Mesh(
      new THREE.SphereGeometry(0.135, 16, 14),
      lampGlassMat
    );
    lampShade.scale.set(1, 0.82, 1);
    lampShade.position.y = 0.84;
    ns.add(lampShade);

    bedGroup.add(ns);
  }
  group.add(bedGroup);

  // =========================================================================
  // 6. HERO INTERACTIVE #4: CAPTAIN'S WRITING DESK & CONCIERGE TELEGRAPH
  // South-East wall at (2.88, 0, 2.08), facing inward (-X)
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(2.96, 0, 2.05);
  deskGroup.rotation.y = -Math.PI / 2;

  // Waterfall Art-Deco Walnut Desk Top & Side Pedestals
  const deskTop = new THREE.Mesh(
    new THREE.BoxGeometry(1.78, 0.075, 0.78),
    darkWalnutMat
  );
  deskTop.position.y = 0.76;
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  deskGroup.add(deskTop);

  // Brass inlay border along front edge
  const deskBrassEdge = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.022, 0.8),
    brassMat
  );
  deskBrassEdge.position.y = 0.74;
  deskGroup.add(deskBrassEdge);

  for (const sx of [-0.66, 0.66]) {
    const pedestal = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.72, 0.72),
      darkWalnutMat
    );
    pedestal.position.set(sx, 0.36, 0);
    pedestal.castShadow = true;
    deskGroup.add(pedestal);

    for (const dy of [0.22, 0.44, 0.62]) {
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.022, 0.03),
        brassMat
      );
      handle.position.set(sx, dy, 0.37);
      deskGroup.add(handle);
    }
  }

  // Glowing Brass Banker's / Observatory Desk Lamp
  const bankLamp = new THREE.Group();
  bankLamp.position.set(-0.58, 0.8, -0.15);
  bankLamp.add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.035, 16), brassMat)
  );
  const arm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.016, 0.38, 10),
    brassMat
  );
  arm.position.set(0, 0.19, 0);
  arm.rotation.z = -0.15;
  bankLamp.add(arm);

  const bankShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.12, 0.14, 16),
    lampGlassMat
  );
  bankShade.position.set(0.04, 0.38, 0.02);
  bankShade.rotation.z = 0.25;
  bankLamp.add(bankShade);
  deskGroup.add(bankLamp);

  // Open Leather-Bound Hotel Guest Ledger + Brass Fountain Pen
  const ledger = new THREE.Group();
  ledger.position.set(0.02, 0.805, 0.1);
  ledger.rotation.y = 0.08;

  const leatherCover = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.018, 0.32),
    crimsonVelvetMat
  );
  ledger.add(leatherCover);

  for (const side of [-1, 1]) {
    const page = new THREE.Mesh(
      new THREE.PlaneGeometry(0.205, 0.285),
      new THREE.MeshStandardMaterial({
        map: textures.ledgerPage,
        roughness: 0.82,
      })
    );
    page.rotation.x = -Math.PI / 2;
    page.position.set(side * 0.108, 0.012, 0);
    ledger.add(page);
  }
  const pen = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.004, 0.19, 8).rotateZ(Math.PI / 2),
    brassMat
  );
  pen.position.set(0.18, 0.018, 0.08);
  pen.rotation.y = 0.48;
  ledger.add(pen);
  deskGroup.add(ledger);

  // Ornate Illuminated Brass Ship's Telegraph / Concierge Reservation Terminal!
  const telegraph = new THREE.Group();
  telegraph.position.set(0.52, 0.8, -0.06);
  telegraph.rotation.y = -0.35;

  const teleBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.12, 0.06, 16),
    brassMat
  );
  teleBase.position.y = 0.03;
  telegraph.add(teleBase);

  const teleStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.036, 0.22, 12),
    brassMat
  );
  teleStem.position.y = 0.15;
  telegraph.add(teleStem);

  const teleHead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.135, 0.135, 0.075, 24).rotateX(Math.PI / 2),
    brassMat
  );
  teleHead.position.y = 0.31;
  telegraph.add(teleHead);

  const teleDialMat = new THREE.MeshStandardMaterial({
    map: textures.telegraphDial,
    emissiveMap: textures.telegraphDial,
    emissive: new THREE.Color(0x6bf7eb),
    emissiveIntensity: 0.9,
    roughness: 0.22,
  });
  const teleDial = new THREE.Mesh(new THREE.CircleGeometry(0.112, 24), teleDialMat);
  teleDial.position.set(0, 0.31, 0.04);
  telegraph.add(teleDial);

  // Telegraph brass handle lever
  const teleHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.01, 0.18, 8),
    brassMat
  );
  teleHandle.position.set(0.15, 0.35, 0);
  teleHandle.rotation.z = -0.45;
  telegraph.add(teleHandle);
  deskGroup.add(telegraph);

  // Curved-Back Emerald Velvet Desk Chair
  const deskChair = new THREE.Group();
  deskChair.position.set(-0.08, 0, 0.78);
  deskChair.rotation.y = Math.PI + 0.25;
  const chairSeat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.26, 0.09, 20),
    emeraldVelvetMat
  );
  chairSeat.position.y = 0.46;
  deskChair.add(chairSeat);

  const chairBackMat = emeraldVelvetMat.clone();
  chairBackMat.side = THREE.DoubleSide;
  const chairBack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.29, 0.29, 0.38, 20, 1, true, -Math.PI * 0.65, Math.PI * 1.3),
    chairBackMat
  );
  chairBack.position.y = 0.68;
  chairBack.rotation.y = Math.PI;
  deskChair.add(chairBack);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.014, 0.44, 8),
      brassMat
    );
    leg.position.set(Math.cos(a) * 0.2, 0.22, Math.sin(a) * 0.2);
    deskChair.add(leg);
  }
  deskGroup.add(deskChair);

  // Click target covering desk surface, ledger & telegraph
  const deskHit = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.75, 0.85),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  deskHit.position.set(0, 0.98, 0);
  tagInteractable(
    deskHit,
    {
      id: "booking-desk",
      label: "Concierge Telegraph & Guest Ledger",
      hint: "Open availability, bookings, holds & waiting list",
    },
    interactables
  );
  deskGroup.add(deskHit);
  group.add(deskGroup);

  // =========================================================================
  // 7. BIOLUMINESCENT SPECIMEN & TEA CABINET (East Wall, X = 3.85, Z = -0.68)
  // =========================================================================
  const cabinet = new THREE.Group();
  cabinet.position.set(3.86, 0, -0.68);
  cabinet.rotation.y = -Math.PI / 2;

  const cabBase = new THREE.Mesh(
    new THREE.BoxGeometry(1.48, 0.9, 0.52),
    darkWalnutMat
  );
  cabBase.position.y = 0.45;
  cabBase.castShadow = true;
  cabinet.add(cabBase);

  // Upper illuminated specimen display frame
  const cabBack = new THREE.Mesh(
    new THREE.BoxGeometry(1.38, 1.25, 0.06),
    steelMat
  );
  cabBack.position.set(0, 1.54, -0.22);
  cabinet.add(cabBack);

  for (const sy of [0.92, 1.52, 2.16]) {
    const shelf = new THREE.Mesh(
      new THREE.BoxGeometry(1.44, 0.045, 0.46),
      darkWalnutMat
    );
    shelf.position.set(0, sy, 0);
    cabinet.add(shelf);

    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 0.018, 0.48),
      brassMat
    );
    trim.position.set(0, sy - 0.02, 0);
    cabinet.add(trim);
  }

  // 5 Glowing Bioluminescent Deep-Sea Specimen Ampoules!
  const ampouleSpecs: Array<[number, number, number]> = [
    [-0.46, 1.74, 0x3ef8ff],
    [-0.22, 1.76, 0x9b7aff],
    [0.02, 1.72, 0x4bffc3],
    [0.26, 1.77, 0xffb84d],
    [0.48, 1.73, 0x4ee8ff],
  ];
  const specimenGlowMats: THREE.MeshStandardMaterial[] = [];
  const ampouleGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdffaff,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.34,
    clearcoat: 1.0,
  });

  for (const [ax, ay, hex] of ampouleSpecs) {
    const jar = new THREE.Group();
    jar.position.set(ax, ay, 0.02);

    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.062, 0.34, 16),
      ampouleGlassMat
    );
    jar.add(cyl);

    for (const cy of [-0.18, 0.18]) {
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.068, 0.032, 16),
        brassMat
      );
      cap.position.y = cy;
      jar.add(cap);
    }

    const floraMat = new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: 1.05,
      roughness: 0.35,
    });
    specimenGlowMats.push(floraMat);

    // Delicate branching bioluminescent sea-anemone / deep-sea coral fronds inside each ampoule
    for (let f = 0; f < 5; f++) {
      const a = (f / 5) * Math.PI * 2 + ax * 4.0;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.14, 0),
        new THREE.Vector3(Math.cos(a) * 0.018, -0.02, Math.sin(a) * 0.018),
        new THREE.Vector3(Math.cos(a) * 0.036, 0.08 + (f % 2) * 0.035, Math.sin(a) * 0.036),
      ]);
      const stem = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 10, 0.0055, 6, false),
        floraMat
      );
      jar.add(stem);

      const polyp = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), floraMat);
      polyp.position.set(
        Math.cos(a) * 0.036,
        0.08 + (f % 2) * 0.035,
        Math.sin(a) * 0.036
      );
      jar.add(polyp);
    }

    cabinet.add(jar);
  }

  // Polished Brass Teapot & Two Porcelain Cups on Lower Counter Shelf
  const tray = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.22, 0.02, 24),
    brassMat
  );
  tray.position.set(-0.22, 0.955, 0.04);
  cabinet.add(tray);

  const teapotBody = new THREE.Mesh(
    new THREE.SphereGeometry(0.095, 16, 12),
    brassMat
  );
  teapotBody.scale.set(1, 0.82, 1);
  teapotBody.position.set(-0.26, 1.04, 0.02);
  cabinet.add(teapotBody);

  const teapotSpout = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.02, 0.12, 8),
    brassMat
  );
  teapotSpout.position.set(-0.15, 1.06, 0.02);
  teapotSpout.rotation.z = -0.82;
  cabinet.add(teapotSpout);

  for (const cx of [-0.08, 0.14]) {
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.026, 0.06, 14),
      linenMat
    );
    cup.position.set(cx, 0.99, 0.08);
    cabinet.add(cup);
  }
  group.add(cabinet);

  // =========================================================================
  // 8. CENTRAL LOUNGE: SHELL-BACK VELVET CHAIR & ROTATING ASTROLABE TABLE
  // =========================================================================
  const lounge = new THREE.Group();
  lounge.position.set(0.35, 0, 1.65);

  // Sculpted Emerald-Velvet Shell-Back Lounge Armchair
  const armchair = new THREE.Group();
  armchair.position.set(-0.78, 0, 0.35);
  armchair.rotation.y = 0.72;

  const acSeat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.38, 0.18, 24),
    emeraldVelvetMat
  );
  acSeat.position.y = 0.42;
  acSeat.castShadow = true;
  armchair.add(acSeat);

  // 5 scalloped shell-back velvet flutes
  for (let i = -2; i <= 2; i++) {
    const angle = i * 0.42;
    const petal = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.115, 0.42 - Math.abs(i) * 0.06, 8, 12),
      emeraldVelvetMat
    );
    petal.position.set(Math.sin(angle) * 0.36, 0.72, -Math.cos(angle) * 0.36);
    petal.rotation.y = -angle;
    petal.rotation.x = -0.14;
    armchair.add(petal);
  }

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.014, 0.35, 10),
      brassMat
    );
    leg.position.set(Math.cos(a) * 0.28, 0.175, Math.sin(a) * 0.28);
    armchair.add(leg);
  }
  lounge.add(armchair);

  // Round Slate & Brass Coffee Table + Gently Rotating Miniature Brass Astrolabe
  const coffeeTable = new THREE.Group();
  coffeeTable.position.set(0.32, 0, -0.05);

  const tableTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.48, 0.045, 32),
    steelMat
  );
  tableTop.position.y = 0.46;
  tableTop.castShadow = true;
  tableTop.receiveShadow = true;
  coffeeTable.add(tableTop);

  const tableRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.48, 0.022, 10, 36),
    brassMat
  );
  tableRim.rotation.x = Math.PI / 2;
  tableRim.position.y = 0.46;
  coffeeTable.add(tableRim);

  const tablePedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.22, 0.44, 16),
    darkBrassMat
  );
  tablePedestal.position.y = 0.22;
  coffeeTable.add(tablePedestal);

  // Animated Brass Abyssal Astrolabe centerpiece
  const astrolabe = new THREE.Group();
  astrolabe.position.set(0, 0.72, 0);
  const astroBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.085, 0.08, 16),
    brassMat
  );
  astroBase.position.y = -0.2;
  astrolabe.add(astroBase);

  const astroRing1 = new THREE.Mesh(
    new THREE.TorusGeometry(0.165, 0.011, 8, 32),
    brassMat
  );
  const astroRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(0.132, 0.009, 8, 28),
    brassMat
  );
  const astroCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.042, 14, 12),
    new THREE.MeshStandardMaterial({
      color: 0x35e0f0,
      emissive: 0x1fc4d6,
      emissiveIntensity: 0.9,
      roughness: 0.15,
      metalness: 0.3,
    })
  );
  astrolabe.add(astroRing1, astroRing2, astroCore);
  coffeeTable.add(astrolabe);
  lounge.add(coffeeTable);
  group.add(lounge);

  // =========================================================================
  // 9. VINTAGE BRASS DIVING HELMET ON MUSEUM PLINTH (North-West Corner)
  // Balances the Red Button Pedestal symmetrically across the panoramic oculus!
  // =========================================================================
  const helmetDisplay = new THREE.Group();
  helmetDisplay.position.set(-2.58, 0, -2.62);
  helmetDisplay.rotation.y = 0.65;

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.36, 0.92, 8),
    darkWalnutMat
  );
  plinth.position.y = 0.46;
  plinth.castShadow = true;
  helmetDisplay.add(plinth);

  const plinthCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 0.35, 0.04, 16),
    brassMat
  );
  plinthCap.position.y = 0.94;
  helmetDisplay.add(plinthCap);

  const helmet = createDivingHelmet(brassMat);
  helmet.position.y = 0.96;
  helmetDisplay.add(helmet);
  group.add(helmetDisplay);

  // =========================================================================
  // 10. SOUTH WALL: PRESSURIZED SUBMARINE AIRLOCK SUITE DOOR ("45") & BLUEPRINT
  // =========================================================================
  const airlock = new THREE.Group();
  airlock.position.set(0, 0, 4.32);
  airlock.rotation.y = Math.PI;

  // Arched submarine pressure bulkhead door frame
  const doorFrame = new THREE.Mesh(
    new THREE.BoxGeometry(1.56, 2.48, 0.16),
    brassMat
  );
  doorFrame.position.y = 1.24;
  airlock.add(doorFrame);

  const doorLeaf = new THREE.Mesh(
    new THREE.BoxGeometry(1.34, 2.3, 0.18),
    steelMat
  );
  doorLeaf.position.set(0, 1.22, 0.03);
  airlock.add(doorLeaf);

  // 6-spoke heavy brass pressure locking wheel
  const wheel = new THREE.Group();
  wheel.position.set(0, 1.26, 0.18);
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.03, 10, 28), brassMat));
  wheel.add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.1, 14).rotateX(Math.PI / 2),
      brassMat
    )
  );
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.64, 8),
      brassMat
    );
    spoke.rotation.z = (i * Math.PI) / 6;
    wheel.add(spoke);
  }
  airlock.add(wheel);

  // Illuminated "Suite 45" brass plaque above door
  const doorPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.92, 0.28),
    new THREE.MeshStandardMaterial({
      map: textures.plaqueDoor45,
      emissiveMap: textures.plaqueDoor45,
      emissive: new THREE.Color(0xffcf7a),
      emissiveIntensity: 0.35,
      roughness: 0.35,
    })
  );
  doorPlaque.position.set(0, 2.74, 0.04);
  airlock.add(doorPlaque);
  group.add(airlock);

  // Framed Bathysphere Blueprint Chart on South-West Wall
  const bpFrame = new THREE.Group();
  bpFrame.position.set(-2.35, 1.88, 4.33);
  bpFrame.rotation.y = Math.PI;
  bpFrame.add(new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.02, 0.05), brassMat));
  const bpCanvas = new THREE.Mesh(
    new THREE.PlaneGeometry(1.24, 0.9),
    new THREE.MeshStandardMaterial({
      map: textures.blueprintChart,
      emissiveMap: textures.blueprintChart,
      emissive: new THREE.Color(0x52c4e0),
      emissiveIntensity: 0.24,
      roughness: 0.4,
    })
  );
  bpCanvas.position.z = 0.03;
  bpFrame.add(bpCanvas);
  group.add(bpFrame);

  // =========================================================================
  // 11. DYNAMIC CABIN & OCEAN LIGHTING RIG
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0xffd7a1, 0x162b3d, 0.65);
  group.add(hemiLight);

  // Main warm Art-Deco ceiling halo key light (sole shadow-caster for silky 60fps!)
  const mainKeyLight = new THREE.PointLight(0xffc070, 22, 16, 1.55);
  mainKeyLight.position.set(0, 3.35, 0.2);
  mainKeyLight.castShadow = true;
  mainKeyLight.shadow.mapSize.set(1024, 1024);
  mainKeyLight.shadow.bias = -0.0012;
  mainKeyLight.shadow.radius = 3;
  group.add(mainKeyLight);

  // Warm West bedside fill
  const bedFillLight = new THREE.PointLight(0xffa74f, 8.5, 9.5, 1.7);
  bedFillLight.position.set(-2.35, 1.9, -0.15);
  group.add(bedFillLight);

  // Warm East desk & sconce fill
  const deskFillLight = new THREE.PointLight(0xffb45c, 9.5, 9.5, 1.7);
  deskFillLight.position.set(2.45, 2.0, 1.45);
  group.add(deskFillLight);

  // Cool luminous Panoramic Ocean Spill Light streaming through the oculus into the suite!
  const windowSpillLight = new THREE.PointLight(0x28cbe0, 7.5, 14, 1.55);
  windowSpillLight.position.set(0, 2.0, -3.15);
  group.add(windowSpillLight);

  // Bioluminescent Specimen Cabinet Accent Light (blooms softly in Night Mode!)
  const specimenLight = new THREE.PointLight(0x3af0df, 1.8, 3.8, 1.8);
  specimenLight.position.set(3.25, 1.68, -0.68);
  group.add(specimenLight);

  // Smoothly interpolated state variables
  let lightFactor = 1.0; // 1 = warm cabin ON, 0 = bioluminescent night OFF
  let buttonPressAmount = 0.0;

  const hemiWarmSky = new THREE.Color(0xffd7a1);
  const hemiNightSky = new THREE.Color(0x1f6e8c);
  const hemiWarmGround = new THREE.Color(0x24160e);
  const hemiNightGround = new THREE.Color(0x061624);

  const windowCalmColor = new THREE.Color(0x28cbe0);
  const windowAlertColor = new THREE.Color(0xff523d);
  const windowBioColor = new THREE.Color(0x4bf8ff);

  const update = (
    elapsed: number,
    dt: number,
    lightsOn: boolean,
    surpriseTime: number | null,
    hoveredId: InteractableId | null
  ) => {
    const safeDt = Math.min(dt, 0.05);

    // 1. Smoothly transition cabin lighting (ON <-> Bioluminescent Night Mode)
    const targetLight = lightsOn ? 1.0 : 0.0;
    lightFactor += (targetLight - lightFactor) * Math.min(1, safeDt * 7.5);

    // Surprise lighting modulation (subtle alert flicker + cyan bioluminescent surge)
    let alertPulse = 0;
    let bioSurge = 0;
    if (surpriseTime !== null) {
      if (surpriseTime < 2.6) {
        alertPulse =
          Math.sin((surpriseTime / 2.6) * Math.PI) *
          (0.55 + 0.45 * Math.sin(surpriseTime * 16));
      }
      if (surpriseTime >= 1.8 && surpriseTime <= 10.6) {
        bioSurge = Math.sin(((surpriseTime - 1.8) / 8.8) * Math.PI);
      }
    }

    const flickerDip = 1.0 - alertPulse * 0.28;
    mainKeyLight.intensity = 22.0 * lightFactor * flickerDip;
    bedFillLight.intensity = 8.5 * lightFactor * flickerDip;
    deskFillLight.intensity = 9.5 * lightFactor * flickerDip;

    // Hemisphere shifts seamlessly between warm cozy amber and dreamy abyssal twilight!
    hemiLight.color.copy(hemiNightSky).lerp(hemiWarmSky, lightFactor);
    hemiLight.groundColor.copy(hemiNightGround).lerp(hemiWarmGround, lightFactor);
    hemiLight.intensity = 0.34 + 0.34 * lightFactor + bioSurge * 0.22;

    // Ocean spill intensifies gracefully in Night Mode and surges with the Leviathan!
    windowSpillLight.color.copy(windowCalmColor);
    if (alertPulse > 0.02) {
      windowSpillLight.color.lerp(windowAlertColor, Math.min(1, alertPulse * 0.85));
    } else if (bioSurge > 0.02) {
      windowSpillLight.color.lerp(windowBioColor, bioSurge * 0.9);
    }
    windowSpillLight.intensity =
      7.2 + (1.0 - lightFactor) * 4.2 + alertPulse * 3.5 + bioSurge * 8.5;

    // Warm sconces, nightstand lamps, desk lamp & chandelier halo
    lampGlassMat.emissiveIntensity = 0.04 + 2.15 * lightFactor * flickerDip;
    chandelierHaloMat.emissiveIntensity = 0.03 + 2.35 * lightFactor * flickerDip;

    // Hidden phosphorescent ceiling star-chart glows magically when Lights OFF!
    starChartMat.emissiveIntensity =
      0.06 + (1.0 - lightFactor) * 1.45 + bioSurge * 0.65;

    // Specimen ampoules bloom into rich glowing jewels in Night Mode!
    const specIntensity = 0.75 + (1.0 - lightFactor) * 1.65 + bioSurge * 0.8;
    for (const m of specimenGlowMats) {
      m.emissiveIntensity = specIntensity;
    }
    specimenLight.intensity = 1.2 + (1.0 - lightFactor) * 3.4 + bioSurge * 1.8;

    // Scroll subtle underwater caustics across the vaulted ceiling
    textures.causticMap.offset.set(
      Math.sin(elapsed * 0.14) * 0.25 + elapsed * 0.022,
      Math.cos(elapsed * 0.11) * 0.25 + elapsed * 0.015
    );
    causticMat.opacity =
      0.09 + (1.0 - lightFactor) * 0.22 + bioSurge * 0.18;

    // 2. Physical Light Switch Lever Animation & Indicator Jewels
    const targetLeverAngle = lightsOn ? -0.52 : 0.52;
    togglePivot.rotation.x +=
      (targetLeverAngle - togglePivot.rotation.x) * Math.min(1, safeDt * 18);
    jewelOnMat.emissiveIntensity = 0.12 + 2.3 * lightFactor;
    jewelOffMat.emissiveIntensity = 0.15 + 2.4 * (1.0 - lightFactor);
    lsHighlightMat.opacity = hoveredId === "light-switch" ? 0.65 : 0;

    // 3. Physical Red Button Cap Animation & Glow
    const targetPress = surpriseTime !== null ? 1.0 : 0.0;
    buttonPressAmount +=
      (targetPress - buttonPressAmount) * Math.min(1, safeDt * 16);
    redButtonCap.position.y = 0.095 - buttonPressAmount * 0.048;

    const btnPulse =
      surpriseTime !== null
        ? 2.2 + 1.1 * Math.sin(elapsed * 12)
        : 1.35 + 0.38 * Math.sin(elapsed * 2.6);
    redButtonMat.emissiveIntensity =
      btnPulse + (hoveredId === "red-button" ? 0.7 : 0);
    redButtonLight.intensity =
      (surpriseTime !== null ? 2.6 : 1.35) +
      0.3 * Math.sin(elapsed * (surpriseTime !== null ? 12 : 2.6));
    rbHighlightMat.opacity = hoveredId === "red-button" ? 0.78 : 0;

    // 4. Subtle animated details: rotating brass astrolabe, telegraph glow, fluttering pressure needles!
    astroRing1.rotation.y = elapsed * 0.32;
    astroRing1.rotation.x = Math.sin(elapsed * 0.24) * 0.45;
    astroRing2.rotation.z = -elapsed * 0.44;
    astroRing2.rotation.y = elapsed * 0.18;

    teleDialMat.emissiveIntensity =
      (hoveredId === "booking-desk" ? 2.4 : 1.15) +
      0.22 * Math.sin(elapsed * 2.2);

    const needleFlutter =
      surpriseTime !== null
        ? Math.sin(elapsed * 28) * 0.24
        : Math.sin(elapsed * 1.4) * 0.025;
    gaugeNeedles[0].rotation.z = -1.1 + needleFlutter;
    gaugeNeedles[1].rotation.z = -0.55 - needleFlutter * 1.2;
  };

  const dispose = () => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  };

  return { group, interactables, update, dispose };
}
