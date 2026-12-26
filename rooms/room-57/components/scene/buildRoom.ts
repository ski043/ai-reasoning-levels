import * as THREE from "three";
import { createFireplaceShaderMaterial } from "./shaders";
import type { SuiteTextures } from "./textures";
import type { InteractiveKind } from "./types";

export interface ObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface InteractiveMeta {
  kind: InteractiveKind;
  label: string;
  hint: string;
}

export interface RoomRig {
  interactiveRoots: THREE.Object3D[];
  obstacles: ObstacleBox[];
  leftDoorPivot: THREE.Group;
  rightDoorPivot: THREE.Group;
  switchLevers: THREE.Object3D[];
  switchPilotMats: THREE.MeshStandardMaterial[];
  redButtonCap: THREE.Mesh;
  redButtonBaseY: number;
  redButtonGlowMat: THREE.MeshStandardMaterial;
  redButtonLight: THREE.PointLight;
  vinylPlatter: THREE.Group;
  champagneCork: THREE.Mesh;
  champagneNozzlePos: THREE.Vector3;
  // Lighting rig controlled by the Light Switch + Midnight Finale
  chandelierLight: THREE.PointLight;
  roomFillLight: THREE.PointLight;
  bedSconceLight: THREE.PointLight;
  deskLampLight: THREE.PointLight;
  fireplaceLight: THREE.PointLight;
  moonKeyLight: THREE.DirectionalLight;
  ambientLight: THREE.HemisphereLight;
  chandelierGlobeMat: THREE.MeshStandardMaterial;
  sconceGlobeMat: THREE.MeshStandardMaterial;
  deskShadeMat: THREE.MeshStandardMaterial;
  ceilingStarMat: THREE.MeshStandardMaterial;
  fireplaceShader: THREE.ShaderMaterial;
  update: (
    dt: number,
    elapsed: number,
    state: {
      lightsOn: boolean;
      doorsOpen: boolean;
      musicPlaying: boolean;
      redButtonDepressed: number;
      midnightShimmer: number;
      corkPopProgress: number;
    }
  ) => void;
  dispose: () => void;
}

function tagInteractive(obj: THREE.Object3D, meta: InteractiveMeta): void {
  obj.userData.interactive = meta;
  obj.traverse((child) => {
    child.userData.interactive = meta;
  });
}

function createPlaqueTexture(text: string, sub?: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 256, 96);
  grad.addColorStop(0, "#d7ae62");
  grad.addColorStop(0.5, "#f0d38c");
  grad.addColorStop(1, "#b4883e");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = "#4d3512";
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 244, 84);
  ctx.fillStyle = "#261808";
  ctx.textAlign = "center";
  ctx.font = sub ? "bold 30px Georgia, serif" : "bold 46px Georgia, serif";
  ctx.fillText(text, 128, sub ? 48 : 64);
  if (sub) {
    ctx.font = "italic 17px Georgia, serif";
    ctx.fillText(sub, 128, 76);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildSuite57Room(
  scene: THREE.Scene,
  textures: SuiteTextures
): RoomRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const interactiveRoots: THREE.Object3D[] = [];
  const obstacles: ObstacleBox[] = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- Shared Art Deco Material Palette ---
  const brassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd8b164,
      metalness: 0.86,
      roughness: 0.24,
    })
  );
  const darkBronzeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x26211d,
      metalness: 0.72,
      roughness: 0.42,
    })
  );
  const walnutMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.walnutMap,
      color: 0x8e6546,
      roughness: 0.42,
      metalness: 0.08,
    })
  );
  const wallpaperMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.wallpaperMap,
      roughness: 0.82,
      metalness: 0.08,
    })
  );
  const ceilingPlasterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161c2c,
      roughness: 0.88,
      metalness: 0.05,
    })
  );
  const ceilingStarMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.ceilingStarsMap,
      emissive: new THREE.Color(0xffd98a),
      emissiveMap: textures.ceilingStarsMap,
      emissiveIntensity: 0.14,
      roughness: 0.75,
    })
  );
  const burgundyVelvetMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x6b1d2b,
      roughness: 0.92,
      metalness: 0.04,
    })
  );
  const emeraldVelvetMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x16443a,
      roughness: 0.88,
      metalness: 0.06,
    })
  );
  const ivoryLinenMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xeee6d6,
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  const marbleDarkMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.marbleDarkMap,
      roughness: 0.22,
      metalness: 0.12,
    })
  );
  const marbleCreamMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.marbleCreamMap,
      roughness: 0.2,
      metalness: 0.08,
    })
  );
  const glassPaneMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xcbe2ff,
      transparent: true,
      opacity: 0.16,
      roughness: 0.06,
      metalness: 0.1,
      reflectivity: 0.9,
      depthWrite: false,
    })
  );
  const crystalGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf4f8ff,
      transparent: true,
      opacity: 0.42,
      roughness: 0.05,
      metalness: 0.1,
    })
  );
  const stoneFacadeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x4b4c57,
      roughness: 0.84,
      metalness: 0.06,
    })
  );
  const snowTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe6effa,
      roughness: 0.72,
      metalness: 0.05,
    })
  );
  const chandelierGlobeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfff3d8,
      emissive: new THREE.Color(0xffc978),
      emissiveIntensity: 1.9,
      roughness: 0.25,
    })
  );
  const sconceGlobeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfff0cf,
      emissive: new THREE.Color(0xffbe66),
      emissiveIntensity: 1.5,
      roughness: 0.3,
    })
  );
  const deskShadeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x16734e,
      emissive: new THREE.Color(0x28b878),
      emissiveIntensity: 0.9,
      roughness: 0.25,
    })
  );
  const lanternGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffe4aa,
      emissive: new THREE.Color(0xffb452),
      emissiveIntensity: 1.8,
      roughness: 0.25,
    })
  );
  const curtainMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x141d32,
      roughness: 0.92,
      metalness: 0.05,
    })
  );

  const root = new THREE.Group();
  scene.add(root);

  const addBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    castShadow = false,
    receiveShadow = true
  ): THREE.Mesh => {
    const geo = track(new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    return mesh;
  };

  // =========================================================================
  // 1. FLOOR, COFFERED CONSTELLATION CEILING & ART DECO WALLS
  // =========================================================================
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.parquetMap,
      bumpMap: textures.parquetBump,
      bumpScale: 0.015,
      roughness: 0.36,
      metalness: 0.08,
    })
  );
  const floorGeo = track(new THREE.PlaneGeometry(9.2, 7.8));
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 0.3);
  floor.receiveShadow = true;
  root.add(floor);

  // Plush midnight-and-gold Art Deco Rug
  const rugMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.rugMap,
      roughness: 0.95,
      metalness: 0.02,
    })
  );
  const rug = addBox(root, 4.1, 0.018, 3.25, rugMat, -1.2, 0.009, -0.35, false, true);
  rug.receiveShadow = true;

  // Coffered Ceiling with Recessed Celestial Star Panel
  // Perimeter ceiling beams (height 3.6m)
  addBox(root, 9.4, 0.16, 1.45, ceilingPlasterMat, 0, 3.62, -2.95, false, false);
  addBox(root, 9.4, 0.16, 1.45, ceilingPlasterMat, 0, 3.62, 3.55, false, false);
  addBox(root, 1.65, 0.16, 5.1, ceilingPlasterMat, -3.85, 3.62, 0.3, false, false);
  addBox(root, 1.65, 0.16, 5.1, ceilingPlasterMat, 3.85, 3.62, 0.3, false, false);

  // Recessed celestial star panel (y = 3.74m)
  const starPanelGeo = track(new THREE.PlaneGeometry(6.2, 5.2));
  const starPanel = new THREE.Mesh(starPanelGeo, ceilingStarMat);
  starPanel.rotation.x = Math.PI / 2;
  starPanel.position.set(0, 3.74, 0.3);
  root.add(starPanel);

  // Brass cove molding framing the recessed star panel
  addBox(root, 6.1, 0.04, 0.05, brassMat, 0, 3.54, -2.23, false, false);
  addBox(root, 6.1, 0.04, 0.05, brassMat, 0, 3.54, 2.83, false, false);
  addBox(root, 0.05, 0.04, 5.1, brassMat, -3.03, 3.54, 0.3, false, false);
  addBox(root, 0.05, 0.04, 5.1, brassMat, 3.03, 3.54, 0.3, false, false);

  // Solid East, West, and South walls with walnut lower wainscoting + brass rail
  const buildPaneledWall = (
    w: number,
    x: number,
    z: number,
    rotY: number
  ) => {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(x, 0, z);
    wallGroup.rotation.y = rotY;
    root.add(wallGroup);

    // Upper Art Deco wallpaper
    addBox(wallGroup, w, 2.55, 0.14, wallpaperMat, 0, 2.38, 0, false, true);
    // Lower dark walnut wainscoting
    addBox(wallGroup, w, 1.1, 0.18, walnutMat, 0, 0.55, 0.02, false, true);
    // Brass chair rail + crown molding + baseboard
    addBox(wallGroup, w, 0.045, 0.22, brassMat, 0, 1.11, 0.03, false, false);
    addBox(wallGroup, w, 0.08, 0.22, brassMat, 0, 3.54, 0.03, false, false);
    addBox(wallGroup, w, 0.14, 0.21, darkBronzeMat, 0, 0.07, 0.03, false, true);

    // Raised fluted wainscot frames
    const panels = Math.max(2, Math.floor(w / 1.4));
    const step = w / panels;
    for (let i = 0; i < panels; i++) {
      const px = -w / 2 + step * (i + 0.5);
      addBox(wallGroup, step - 0.24, 0.72, 0.03, brassMat, px, 0.6, 0.11, false, false);
      addBox(wallGroup, step - 0.3, 0.66, 0.04, walnutMat, px, 0.6, 0.115, false, true);
    }
  };

  buildPaneledWall(7.8, -4.6, 0.3, Math.PI / 2); // West wall
  buildPaneledWall(7.8, 4.6, 0.3, -Math.PI / 2); // East wall
  buildPaneledWall(9.2, 0, 4.2, Math.PI); // South wall

  // =========================================================================
  // 2. GRAND NORTH PANORAMIC ARCHED WINDOW WALL & DOUBLE FRENCH BALCONY DOORS
  // =========================================================================
  const northZ = -3.6;

  // Solid structural piers dividing the triple-bay window wall:
  // Outer left (-4.6..-4.15), Mid left (-1.55..-1.12), Mid right (+1.12..+1.55), Outer right (+4.15..+4.6)
  for (const [px, pw] of [
    [-4.38, 0.45],
    [-1.335, 0.43],
    [1.335, 0.43],
    [4.38, 0.45],
  ] as const) {
    addBox(root, pw, 3.6, 0.28, walnutMat, px, 1.8, northZ, true, true);
    addBox(root, pw + 0.04, 0.05, 0.32, brassMat, px, 1.11, northZ, false, false);
    // Exterior stone cladding on piers
    addBox(root, pw + 0.04, 3.7, 0.12, stoneFacadeMat, px, 1.8, northZ - 0.16, false, true);
  }

  // Upper transom header beam across the entire North wall + clean continuous brass crown molding
  addBox(root, 9.2, 0.46, 0.3, walnutMat, 0, 3.38, northZ, false, true);
  addBox(root, 9.3, 0.5, 0.14, stoneFacadeMat, 0, 3.4, northZ - 0.16, false, true);
  addBox(root, 9.2, 0.05, 0.34, brassMat, 0, 3.14, northZ, false, false);
  addBox(root, 9.2, 0.06, 0.34, brassMat, 0, 3.53, northZ, false, false);

  // Side panoramic window bays (Left: x = -4.15..-1.55, Right: x = 1.55..4.15)
  for (const bayCenterX of [-2.85, 2.85]) {
    const bayW = 2.6;
    // Low marble window sill
    addBox(root, bayW, 0.38, 0.34, walnutMat, bayCenterX, 0.19, northZ, false, true);
    addBox(root, bayW + 0.06, 0.05, 0.42, marbleCreamMat, bayCenterX, 0.4, northZ + 0.03, false, true);
    // Crystal-clear glass pane
    const paneGeo = track(new THREE.PlaneGeometry(bayW - 0.04, 2.72));
    const pane = new THREE.Mesh(paneGeo, glassPaneMat);
    pane.position.set(bayCenterX, 1.78, northZ);
    root.add(pane);

    // Delicate Art Deco brass mullions & sunburst transom arch
    addBox(root, 0.035, 2.72, 0.05, brassMat, bayCenterX - 0.65, 1.78, northZ, false, false);
    addBox(root, 0.035, 2.72, 0.05, brassMat, bayCenterX + 0.65, 1.78, northZ, false, false);
    addBox(root, bayW, 0.035, 0.05, brassMat, bayCenterX, 2.48, northZ, false, false);
    addBox(root, bayW, 0.035, 0.05, brassMat, bayCenterX, 1.25, northZ, false, false);

    // Arched brass Art Deco half-ring in upper transom
    const archGeo = track(new THREE.TorusGeometry(0.65, 0.022, 8, 24, Math.PI));
    const arch = new THREE.Mesh(archGeo, brassMat);
    arch.position.set(bayCenterX, 2.48, northZ);
    root.add(arch);
  }

  // Draped Midnight Velvet Curtains framing the outer panoramic edges
  const curtainGeo = track(new THREE.CylinderGeometry(0.18, 0.24, 3.16, 12));
  for (const cx of [-4.12, 4.12]) {
    for (let f = 0; f < 3; f++) {
      const fold = new THREE.Mesh(curtainGeo, curtainMat);
      fold.position.set(
        cx + (cx < 0 ? f * 0.14 : -f * 0.14),
        1.58,
        northZ + 0.24
      );
      root.add(fold);
    }
  }

  // Center Bay: Operable Double French Balcony Doors (x = -1.12..+1.12)
  // Raised brass threshold sill
  addBox(root, 2.28, 0.035, 0.34, brassMat, 0, 0.015, northZ, false, true);

  const buildFrenchDoorLeaf = (side: "left" | "right"): THREE.Group => {
    const pivot = new THREE.Group();
    const hingeX = side === "left" ? -1.11 : 1.11;
    const dir = side === "left" ? 1 : -1;
    pivot.position.set(hingeX, 0.02, northZ);
    root.add(pivot);

    const leafW = 1.1;
    const leafH = 3.08;
    const cx = dir * (leafW / 2);

    // Outer brass-trimmed dark walnut stiles & rails
    addBox(pivot, 0.09, leafH, 0.075, darkBronzeMat, dir * 0.045, leafH / 2, 0, true, true);
    addBox(pivot, 0.09, leafH, 0.075, darkBronzeMat, dir * (leafW - 0.045), leafH / 2, 0, true, true);
    addBox(pivot, leafW, 0.24, 0.075, darkBronzeMat, cx, 0.12, 0, true, true);
    addBox(pivot, leafW, 0.11, 0.075, darkBronzeMat, cx, leafH - 0.055, 0, true, true);

    // Horizontal brass muntin bars
    for (const my of [0.85, 1.55, 2.25]) {
      addBox(pivot, leafW - 0.14, 0.026, 0.04, brassMat, cx, my, 0, false, false);
    }
    // Vertical center brass muntin
    addBox(pivot, 0.026, leafH - 0.3, 0.04, brassMat, cx, leafH / 2 + 0.05, 0, false, false);

    // Clear glass pane
    const dGlassGeo = track(new THREE.PlaneGeometry(leafW - 0.14, leafH - 0.32));
    const dGlass = new THREE.Mesh(dGlassGeo, glassPaneMat);
    dGlass.position.set(cx, leafH / 2 + 0.06, 0);
    pivot.add(dGlass);

    // Brass French lever handles (inside & outside)
    const handleX = dir * (leafW - 0.11);
    for (const hz of [0.065, -0.065]) {
      addBox(pivot, 0.04, 0.18, 0.02, brassMat, handleX, 1.05, hz * 0.65, false, false);
      addBox(pivot, 0.13, 0.024, 0.024, brassMat, handleX - dir * 0.05, 1.05, hz, false, false);
    }

    // Generous transparent click hitbox covering the glass so clicking anywhere on the door works effortlessly
    const hitGeo = track(new THREE.BoxGeometry(leafW, leafH, 0.14));
    const hitMat = track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.set(cx, leafH / 2, 0);
    pivot.add(hitMesh);

    tagInteractive(pivot, {
      kind: "balconyDoors",
      label: "Balcony French doors",
      hint: "Click to open or close the balcony doors",
    });
    interactiveRoots.push(pivot);
    return pivot;
  };

  const leftDoorPivot = buildFrenchDoorLeaf("left");
  const rightDoorPivot = buildFrenchDoorLeaf("right");

  // =========================================================================
  // 3. PRIVATE CANTILEVERED STONE BALCONY & NEIGHBORING HOTEL FACADE WINGS
  // =========================================================================
  const balconyMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.balconyStoneMap,
      bumpMap: textures.balconyStoneBump,
      bumpScale: 0.02,
      roughness: 0.72,
      metalness: 0.05,
    })
  );
  // Balcony deck slab
  addBox(root, 9.0, 0.24, 2.8, balconyMat, 0, -0.16, -5.0, false, true);
  // Under-balcony cornice stone molding
  addBox(root, 9.3, 0.32, 2.95, stoneFacadeMat, 0, -0.42, -5.05, false, false);

  // Stone balustrade low curb + snow dusting
  addBox(root, 8.9, 0.22, 0.24, stoneFacadeMat, 0, 0.07, -6.26, true, true);
  addBox(root, 0.24, 0.22, 2.75, stoneFacadeMat, -4.34, 0.07, -4.96, true, true);
  addBox(root, 0.24, 0.22, 2.75, stoneFacadeMat, 4.34, 0.07, -4.96, true, true);

  // Corner & intermediate carved stone balustrade piers with snow caps
  for (const px of [-4.34, -1.65, 1.65, 4.34]) {
    addBox(root, 0.34, 1.08, 0.34, stoneFacadeMat, px, 0.5, -6.26, true, true);
    addBox(root, 0.4, 0.07, 0.4, stoneFacadeMat, px, 1.07, -6.26, false, true);
    addBox(root, 0.36, 0.04, 0.36, snowTrimMat, px, 1.12, -6.26, false, true);
  }

  // Wrought-iron Art Deco geometric railings (front + sides)
  addBox(root, 8.75, 0.055, 0.07, darkBronzeMat, 0, 1.02, -6.26, false, false);
  addBox(root, 8.75, 0.03, 0.04, brassMat, 0, 0.94, -6.26, false, false);
  addBox(root, 8.75, 0.035, 0.05, darkBronzeMat, 0, 0.22, -6.26, false, false);
  // Subtle frost line along top rail
  addBox(root, 8.4, 0.015, 0.04, snowTrimMat, 0, 1.055, -6.26, false, false);

  for (let bx = -4.05; bx <= 4.06; bx += 0.22) {
    if (Math.abs(bx + 1.65) < 0.22 || Math.abs(bx - 1.65) < 0.22) continue;
    addBox(root, 0.022, 0.82, 0.022, darkBronzeMat, bx, 0.61, -6.26, false, false);
  }
  // Art Deco brass diamond medallions along the balcony railing
  const diamondGeo = track(new THREE.OctahedronGeometry(0.11, 0));
  for (const dx of [-3.0, -0.82, 0.0, 0.82, 3.0]) {
    const d = new THREE.Mesh(diamondGeo, brassMat);
    d.scale.set(1, 1.2, 0.25);
    d.position.set(dx, 0.62, -6.26);
    root.add(d);
  }
  // Side wrought-iron railings
  for (const sx of [-4.34, 4.34]) {
    addBox(root, 0.06, 0.055, 2.65, darkBronzeMat, sx, 1.02, -4.96, false, false);
    for (let bz = -6.0; bz <= -3.9; bz += 0.24) {
      addBox(root, 0.022, 0.82, 0.022, darkBronzeMat, sx, 0.61, bz, false, false);
    }
  }

  // Two warm glowing Bronze Balcony Wall Lanterns flanking the French doors
  for (const lx of [-1.42, 1.42]) {
    const lg = new THREE.Group();
    lg.position.set(lx, 2.15, northZ - 0.26);
    root.add(lg);
    addBox(lg, 0.14, 0.22, 0.06, darkBronzeMat, 0, 0, 0.04, false, false);
    addBox(lg, 0.05, 0.05, 0.18, darkBronzeMat, 0, 0.02, -0.06, false, false);
    const housingGeo = track(new THREE.CylinderGeometry(0.1, 0.08, 0.28, 6));
    const housing = new THREE.Mesh(housingGeo, lanternGlassMat);
    housing.position.set(0, -0.1, -0.14);
    lg.add(housing);
    const capGeo = track(new THREE.ConeGeometry(0.14, 0.11, 6));
    const cap = new THREE.Mesh(capGeo, darkBronzeMat);
    cap.position.set(0, 0.09, -0.14);
    lg.add(cap);
  }
  const balconyLanternLight = new THREE.PointLight(0xffb866, 3.6, 9, 1.6);
  balconyLanternLight.position.set(0, 2.2, -4.6);
  root.add(balconyLanternLight);

  // Balcony Bistro Table (with two champagne coupes & glowing candle) + two wrought-iron chairs
  const bistroGroup = new THREE.Group();
  bistroGroup.position.set(2.35, -0.04, -5.05);
  root.add(bistroGroup);

  const bTableTopGeo = track(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 24));
  const bTableTop = new THREE.Mesh(bTableTopGeo, marbleCreamMat);
  bTableTop.position.y = 0.74;
  bistroGroup.add(bTableTop);
  const bTableRimGeo = track(new THREE.TorusGeometry(0.42, 0.015, 8, 28));
  const bTableRim = new THREE.Mesh(bTableRimGeo, brassMat);
  bTableRim.rotation.x = Math.PI / 2;
  bTableRim.position.y = 0.74;
  bistroGroup.add(bTableRim);

  const bLegGeo = track(new THREE.CylinderGeometry(0.035, 0.055, 0.72, 10));
  const bLeg = new THREE.Mesh(bLegGeo, darkBronzeMat);
  bLeg.position.y = 0.36;
  bistroGroup.add(bLeg);
  const bFootGeo = track(new THREE.CylinderGeometry(0.24, 0.28, 0.04, 16));
  const bFoot = new THREE.Mesh(bFootGeo, darkBronzeMat);
  bFoot.position.y = 0.02;
  bistroGroup.add(bFoot);

  // Candle hurricane lantern on bistro table
  const candleGlassGeo = track(new THREE.CylinderGeometry(0.055, 0.045, 0.16, 12));
  const candleGlass = new THREE.Mesh(candleGlassGeo, lanternGlassMat);
  candleGlass.position.set(0, 0.84, 0);
  bistroGroup.add(candleGlass);

  // Helper to build a crystal champagne coupe
  const addChampagneCoupe = (parent: THREE.Object3D, x: number, y: number, z: number) => {
    const cg = new THREE.Group();
    cg.position.set(x, y, z);
    parent.add(cg);
    const foot = new THREE.Mesh(track(new THREE.CylinderGeometry(0.035, 0.04, 0.008, 14)), crystalGlassMat);
    const stem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.006, 0.006, 0.095, 8)), crystalGlassMat);
    stem.position.y = 0.05;
    const bowl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.052, 0.018, 0.055, 16)), crystalGlassMat);
    bowl.position.y = 0.125;
    const liquid = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.044, 0.018, 0.028, 14)),
      track(new THREE.MeshStandardMaterial({ color: 0xf5d68a, emissive: 0x6b511e, emissiveIntensity: 0.35, roughness: 0.15 }))
    );
    liquid.position.y = 0.118;
    cg.add(foot, stem, bowl, liquid);
  };
  addChampagneCoupe(bistroGroup, -0.18, 0.76, 0.08);
  addChampagneCoupe(bistroGroup, 0.16, 0.76, -0.1);

  // Two wrought-iron balcony bistro chairs
  for (const [cx, cz, ry] of [
    [-0.65, -0.12, 1.35],
    [0.65, 0.15, -1.75],
  ] as const) {
    const ch = new THREE.Group();
    ch.position.set(cx, 0, cz);
    ch.rotation.y = ry;
    bistroGroup.add(ch);
    const seat = new THREE.Mesh(track(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 16)), darkBronzeMat);
    seat.position.y = 0.45;
    ch.add(seat);
    for (const [lx, lz] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) {
      addBox(ch, 0.022, 0.45, 0.022, darkBronzeMat, lx, 0.225, lz, false, false);
    }
    const backRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.19, 0.015, 8, 20)), darkBronzeMat);
    backRing.position.set(0, 0.72, -0.18);
    ch.add(backRing);
    addBox(ch, 0.022, 0.36, 0.022, darkBronzeMat, -0.16, 0.62, -0.18, false, false);
    addBox(ch, 0.022, 0.36, 0.022, darkBronzeMat, 0.16, 0.62, -0.18, false, false);
  }
  obstacles.push({ minX: 1.5, maxX: 3.3, minZ: -5.65, maxZ: -4.45 });

  // Neighboring Grand Hotel Facade Wings (Rooms 56 & 58 flanking Suite 57!)
  const neighborWinMat = track(
    new THREE.MeshBasicMaterial({ color: 0xffd28a })
  );
  for (const side of [-1, 1]) {
    addBox(root, 12, 24, 1.2, stoneFacadeMat, side * 10.6, 2, northZ - 0.1, false, false);
    // Warm lit neighboring hotel room windows
    for (const wy of [-3.5, 1.8, 6.8]) {
      for (const wxOffset of [2.8, 6.4]) {
        addBox(
          root,
          1.45,
          2.2,
          0.08,
          neighborWinMat,
          side * (4.8 + wxOffset),
          wy,
          northZ - 0.72,
          false,
          false
        );
      }
    }
  }

  // =========================================================================
  // 4. WORKING TACTILE BRASS LIGHT SWITCHES (2 synchronized wall plates!)
  // =========================================================================
  const switchLevers: THREE.Object3D[] = [];
  const switchPilotMats: THREE.MeshStandardMaterial[] = [];

  const buildLightSwitch = (x: number, y: number, z: number, rotY: number) => {
    const swGroup = new THREE.Group();
    swGroup.position.set(x, y, z);
    swGroup.rotation.y = rotY;
    root.add(swGroup);

    // Beveled antique brass wall plate
    addBox(swGroup, 0.13, 0.21, 0.016, brassMat, 0, 0, 0.008, false, false);
    addBox(swGroup, 0.105, 0.185, 0.02, darkBronzeMat, 0, 0, 0.011, false, false);
    addBox(swGroup, 0.09, 0.17, 0.022, brassMat, 0, 0, 0.013, false, false);

    // Tiny glowing jewel pilot indicator above the lever
    const pilotMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffd27a,
        emissive: new THREE.Color(0xffb84a),
        emissiveIntensity: 1.8,
        roughness: 0.2,
      })
    );
    switchPilotMats.push(pilotMat);
    const pilot = new THREE.Mesh(track(new THREE.SphereGeometry(0.011, 10, 10)), pilotMat);
    pilot.position.set(0, 0.056, 0.025);
    swGroup.add(pilot);

    // Physical brass toggle lever pivot
    const leverPivot = new THREE.Group();
    leverPivot.position.set(0, -0.01, 0.024);
    swGroup.add(leverPivot);

    const batGeo = track(new THREE.CylinderGeometry(0.009, 0.005, 0.055, 10));
    batGeo.rotateX(Math.PI / 2);
    const bat = new THREE.Mesh(batGeo, brassMat);
    bat.position.z = 0.024;
    leverPivot.add(bat);
    const tip = new THREE.Mesh(track(new THREE.SphereGeometry(0.011, 10, 10)), brassMat);
    tip.position.z = 0.052;
    leverPivot.add(tip);
    switchLevers.push(leverPivot);

    // Generous transparent click hitbox so clicking the light switch feels effortless
    const hit = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.32, 0.36, 0.18)),
      track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))
    );
    hit.position.z = 0.05;
    swGroup.add(hit);

    tagInteractive(swGroup, {
      kind: "lightSwitch",
      label: "Light switch",
      hint: "Click (or press L) to switch between Warm Gala & Midnight Stargazer",
    });
    interactiveRoots.push(swGroup);
  };

  // Primary switch prominently mounted on the North window pier (visible immediately on entry!)
  buildLightSwitch(-1.34, 1.38, northZ + 0.14, 0);
  // Secondary synchronized switch by the Suite 57 entrance door
  buildLightSwitch(0.68, 1.38, 4.11, Math.PI);

  // =========================================================================
  // 5. THE RED BUTTON — WALNUT & BRASS MIDNIGHT PEDESTAL
  // =========================================================================
  const pedGroup = new THREE.Group();
  pedGroup.position.set(1.52, 0, -2.18);
  pedGroup.rotation.y = -0.32;
  root.add(pedGroup);

  // Stepped Art Deco walnut & brass column pedestal
  addBox(pedGroup, 0.44, 0.07, 0.44, darkBronzeMat, 0, 0.035, 0, true, true);
  addBox(pedGroup, 0.36, 0.05, 0.36, brassMat, 0, 0.095, 0, false, true);
  addBox(pedGroup, 0.28, 0.78, 0.28, walnutMat, 0, 0.51, 0, true, true);
  // Vertical brass fluting strips on all 4 corners
  for (const [fx, fz] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) {
    addBox(pedGroup, 0.025, 0.76, 0.025, brassMat, fx, 0.51, fz, false, false);
  }
  addBox(pedGroup, 0.38, 0.06, 0.38, marbleDarkMat, 0, 0.93, 0, true, true);
  addBox(pedGroup, 0.4, 0.025, 0.4, brassMat, 0, 0.905, 0, false, false);

  // Engraved brass plaque reading "MIDNIGHT"
  const midnightPlaqueTex = track(createPlaqueTexture("Midnight", "Press when ready"));
  const plaqueMesh = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.24, 0.09)),
    track(new THREE.MeshStandardMaterial({ map: midnightPlaqueTex, metalness: 0.65, roughness: 0.3 }))
  );
  plaqueMesh.position.set(0, 0.72, 0.145);
  pedGroup.add(plaqueMesh);

  // Beveled brass bezel collar housing the glowing candy-red domed button
  const collar = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.115, 0.135, 0.055, 24)),
    brassMat
  );
  collar.position.y = 0.985;
  pedGroup.add(collar);

  const redButtonGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xb80618,
      emissive: new THREE.Color(0xc80018),
      emissiveIntensity: 0.58,
      roughness: 0.12,
      metalness: 0.1,
    })
  );
  const redButtonBaseY = 1.035;
  const redButtonCap = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.092, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.55)),
    redButtonGlowMat
  );
  redButtonCap.scale.set(1, 0.78, 1);
  redButtonCap.position.y = redButtonBaseY;
  pedGroup.add(redButtonCap);

  // Subtle ruby uplight making the red button glow irresistibly even in Stargazer mode
  const redButtonLight = new THREE.PointLight(0xff1e36, 0.9, 2.6, 2.0);
  redButtonLight.position.set(1.52, 1.24, -2.18);
  root.add(redButtonLight);

  // Generous transparent hitbox on top of the pedestal
  const rbHit = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.52, 0.62, 0.52)),
    track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))
  );
  rbHit.position.y = 0.98;
  pedGroup.add(rbHit);

  tagInteractive(pedGroup, {
    kind: "redButton",
    label: "Red button",
    hint: "Press for the Midnight surprise (repeatable)",
  });
  interactiveRoots.push(pedGroup);
  obstacles.push({ minX: 1.18, maxX: 1.86, minZ: -2.52, maxZ: -1.84 });

  // =========================================================================
  // 6. ART DECO MARBLE FIREPLACE & LIVE NEW YEAR'S EVE COUNTDOWN CLOCK
  // =========================================================================
  const fpGroup = new THREE.Group();
  fpGroup.position.set(-4.48, 0, -0.65);
  fpGroup.rotation.y = Math.PI / 2;
  root.add(fpGroup);

  // Stepped Nero Marquina marble mantel & hearth
  addBox(fpGroup, 1.95, 0.08, 0.62, marbleDarkMat, 0, 0.04, 0.25, false, true);
  addBox(fpGroup, 0.36, 1.32, 0.42, marbleDarkMat, -0.74, 0.7, 0.16, true, true);
  addBox(fpGroup, 0.36, 1.32, 0.42, marbleDarkMat, 0.74, 0.7, 0.16, true, true);
  addBox(fpGroup, 1.86, 0.32, 0.44, marbleDarkMat, 0, 1.24, 0.16, true, true);
  addBox(fpGroup, 2.02, 0.07, 0.52, marbleCreamMat, 0, 1.43, 0.19, true, true);
  // Brass firebox arch trim
  addBox(fpGroup, 1.16, 0.05, 0.06, brassMat, 0, 1.07, 0.38, false, false);
  addBox(fpGroup, 0.05, 1.04, 0.06, brassMat, -0.56, 0.56, 0.38, false, false);
  addBox(fpGroup, 0.05, 1.04, 0.06, brassMat, 0.56, 0.56, 0.38, false, false);
  // Dark soot firebox interior
  addBox(fpGroup, 1.12, 1.02, 0.32, track(new THREE.MeshStandardMaterial({ color: 0x0b0a0c, roughness: 0.95 })), 0, 0.55, 0.02, false, false);

  // Charred firewood logs & glowing ember bed
  const logMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x261710,
      emissive: new THREE.Color(0xb83408),
      emissiveIntensity: 0.55,
      roughness: 0.9,
    })
  );
  const logGeo = track(new THREE.CylinderGeometry(0.06, 0.07, 0.68, 10));
  const log1 = new THREE.Mesh(logGeo, logMat);
  log1.rotation.z = Math.PI / 2 - 0.14;
  log1.position.set(-0.04, 0.16, 0.18);
  fpGroup.add(log1);
  const log2 = new THREE.Mesh(logGeo, logMat);
  log2.rotation.z = Math.PI / 2 + 0.18;
  log2.rotation.y = 0.35;
  log2.position.set(0.05, 0.21, 0.16);
  fpGroup.add(log2);

  // Custom GLSL animated fireplace flames (layered crossed planes for volumetric fullness)
  const fireplaceShader = track(createFireplaceShaderMaterial());
  const flameGeo = track(new THREE.PlaneGeometry(0.88, 0.78));
  const flameA = new THREE.Mesh(flameGeo, fireplaceShader);
  flameA.position.set(0, 0.48, 0.22);
  fpGroup.add(flameA);
  const flameB = new THREE.Mesh(flameGeo, fireplaceShader);
  flameB.position.set(0, 0.48, 0.17);
  flameB.rotation.y = 0.25;
  fpGroup.add(flameB);

  const fireplaceLight = new THREE.PointLight(0xff7728, 4.4, 8.5, 1.7);
  fireplaceLight.position.set(-3.75, 0.68, -0.65);
  root.add(fireplaceLight);

  // Antique Brass New Year's Eve Countdown Clock above the mantel
  const clockGroup = new THREE.Group();
  clockGroup.position.set(0, 2.08, 0.12);
  fpGroup.add(clockGroup);
  addBox(clockGroup, 1.26, 0.6, 0.1, brassMat, 0, 0, 0, false, false);
  addBox(clockGroup, 1.18, 0.52, 0.11, darkBronzeMat, 0, 0, 0.01, false, false);
  const clockFace = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.12, 0.48)),
    track(
      new THREE.MeshBasicMaterial({
        map: textures.clockTexture,
      })
    )
  );
  clockFace.position.z = 0.072;
  clockGroup.add(clockFace);

  // Brass candlesticks on the fireplace mantel
  for (const cx of [-0.78, 0.78]) {
    const stick = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.055, 0.26, 12)), brassMat);
    stick.position.set(cx, 1.6, 0.2);
    fpGroup.add(stick);
    const candle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 10)), ivoryLinenMat);
    candle.position.set(cx, 1.79, 0.2);
    fpGroup.add(candle);
    const wickGlow = new THREE.Mesh(track(new THREE.SphereGeometry(0.018, 8, 8)), lanternGlassMat);
    wickGlow.position.set(cx, 1.88, 0.2);
    fpGroup.add(wickGlow);
  }
  obstacles.push({ minX: -4.6, maxX: -3.82, minZ: -1.68, maxZ: 0.38 });

  // =========================================================================
  // 7. LOUNGE SEATING: BURGUNDY VELVET SOFA, ARMCHAIR & MARBLE COFFEE TABLE
  // =========================================================================
  const sofaGroup = new THREE.Group();
  sofaGroup.position.set(-1.32, 0, 0.92);
  sofaGroup.rotation.y = Math.PI + 0.22; // Faces North-West toward skyline & fireplace
  root.add(sofaGroup);

  // Brass base plinth & legs
  addBox(sofaGroup, 1.98, 0.08, 0.84, brassMat, 0, 0.13, 0, true, true);
  for (const [lx, lz] of [[-0.9, -0.35], [0.9, -0.35], [-0.9, 0.35], [0.9, 0.35]]) {
    const leg = new THREE.Mesh(track(new THREE.CylinderGeometry(0.025, 0.018, 0.12, 10)), brassMat);
    leg.position.set(lx, 0.06, lz);
    sofaGroup.add(leg);
  }
  // Plush tufted seat cushions
  addBox(sofaGroup, 1.82, 0.22, 0.78, burgundyVelvetMat, 0, 0.28, 0.04, true, true);
  // Scalloped Art Deco channel-tufted backrest with plush rounded upholstered tops
  for (let c = 0; c < 7; c++) {
    const cx = -0.78 + c * 0.26;
    const ch = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.135, 0.14, 0.5, 14)),
      burgundyVelvetMat
    );
    ch.position.set(cx, 0.55, -0.3);
    ch.castShadow = true;
    sofaGroup.add(ch);

    const cap = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.135, 14, 10)),
      burgundyVelvetMat
    );
    cap.scale.set(1, 0.65, 1);
    cap.position.set(cx, 0.8, -0.3);
    sofaGroup.add(cap);
  }
  // Curved armrests with plush rounded bolster tops
  for (const ax of [-0.94, 0.94]) {
    addBox(sofaGroup, 0.2, 0.4, 0.82, burgundyVelvetMat, ax, 0.42, 0, true, true);
    const bolster = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.1, 0.1, 0.82, 12)),
      burgundyVelvetMat
    );
    bolster.rotation.x = Math.PI / 2;
    bolster.position.set(ax, 0.62, 0);
    sofaGroup.add(bolster);
  }
  // Velvet gold & emerald throw pillows
  const pillowGeo = track(new THREE.BoxGeometry(0.32, 0.3, 0.12));
  const p1 = new THREE.Mesh(pillowGeo, emeraldVelvetMat);
  p1.position.set(-0.68, 0.52, -0.12);
  p1.rotation.set(-0.2, 0.32, 0.12);
  sofaGroup.add(p1);
  const p2 = new THREE.Mesh(pillowGeo, ivoryLinenMat);
  p2.position.set(0.68, 0.52, -0.12);
  p2.rotation.set(-0.2, -0.28, -0.1);
  sofaGroup.add(p2);
  obstacles.push({ minX: -2.38, maxX: -0.24, minZ: 0.35, maxZ: 1.5 });

  // Round Calacatta Marble & Brass Coffee Table
  const ctGroup = new THREE.Group();
  ctGroup.position.set(-2.0, 0, -0.52);
  root.add(ctGroup);
  const ctTop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.56, 0.56, 0.045, 28)), marbleCreamMat);
  ctTop.position.y = 0.44;
  ctTop.castShadow = true;
  ctTop.receiveShadow = true;
  ctGroup.add(ctTop);
  const ctRim = new THREE.Mesh(track(new THREE.TorusGeometry(0.565, 0.018, 8, 32)), brassMat);
  ctRim.rotation.x = Math.PI / 2;
  ctRim.position.y = 0.44;
  ctGroup.add(ctRim);
  const ctBaseRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.42, 0.016, 8, 28)), brassMat);
  ctBaseRing.rotation.x = Math.PI / 2;
  ctBaseRing.position.y = 0.08;
  ctGroup.add(ctBaseRing);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const leg = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.016, 0.42, 8)), brassMat);
    leg.position.set(Math.cos(a) * 0.42, 0.22, Math.sin(a) * 0.42);
    ctGroup.add(leg);
  }
  // Coffee table art book & two champagne glasses
  addBox(ctGroup, 0.28, 0.032, 0.21, emeraldVelvetMat, -0.14, 0.48, 0.06, false, true);
  addChampagneCoupe(ctGroup, 0.18, 0.465, -0.06);
  obstacles.push({ minX: -2.62, maxX: -1.38, minZ: -1.14, maxZ: 0.1 });

  // =========================================================================
  // 8. ANTIQUE BRASS CHAMPAGNE TROLLEY (interactive bottle pops cork!)
  // =========================================================================
  const trolleyGroup = new THREE.Group();
  trolleyGroup.position.set(2.85, 0, -2.35);
  trolleyGroup.rotation.y = -0.45;
  root.add(trolleyGroup);

  // Two walnut & brass shelves
  addBox(trolleyGroup, 0.86, 0.035, 0.48, walnutMat, 0, 0.78, 0, true, true);
  addBox(trolleyGroup, 0.86, 0.035, 0.48, walnutMat, 0, 0.26, 0, true, true);
  // Brass frame posts & push handle
  for (const [tx, tz] of [[-0.41, -0.22], [0.41, -0.22], [-0.41, 0.22], [0.41, 0.22]]) {
    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.014, 0.014, 0.82, 8)), brassMat);
    post.position.set(tx, 0.45, tz);
    trolleyGroup.add(post);
  }
  // Brass wheels
  const wheelGeo = track(new THREE.TorusGeometry(0.07, 0.015, 8, 18));
  for (const [wx, wz] of [[-0.41, -0.22], [0.41, -0.22], [-0.41, 0.22], [0.41, 0.22]]) {
    const w = new THREE.Mesh(wheelGeo, brassMat);
    w.position.set(wx, 0.085, wz);
    trolleyGroup.add(w);
  }

  // Silver Ice Bucket + Chilled New Year's Eve Champagne Bottle
  const silverMat = track(
    new THREE.MeshStandardMaterial({ color: 0xe6eaf0, metalness: 0.92, roughness: 0.16 })
  );
  const bucket = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.115, 0.085, 0.22, 18)),
    silverMat
  );
  bucket.position.set(-0.18, 0.91, 0);
  trolleyGroup.add(bucket);

  // Dark emerald glass champagne bottle with gold foil neck
  const bottleMat = track(
    new THREE.MeshStandardMaterial({ color: 0x0f3b22, roughness: 0.14, metalness: 0.22 })
  );
  const bottleGroup = new THREE.Group();
  bottleGroup.position.set(-0.18, 0.94, 0);
  bottleGroup.rotation.z = 0.14;
  trolleyGroup.add(bottleGroup);

  const bBody = new THREE.Mesh(track(new THREE.CylinderGeometry(0.045, 0.048, 0.22, 14)), bottleMat);
  bBody.position.y = 0.1;
  bottleGroup.add(bBody);
  const bNeck = new THREE.Mesh(track(new THREE.CylinderGeometry(0.017, 0.042, 0.14, 14)), brassMat);
  bNeck.position.y = 0.26;
  bottleGroup.add(bNeck);

  // 3D Champagne Cork (shoots upward when popped!)
  const corkMat = track(new THREE.MeshStandardMaterial({ color: 0xc2935b, roughness: 0.85 }));
  const champagneCork = new THREE.Mesh(track(new THREE.CylinderGeometry(0.019, 0.015, 0.042, 10)), corkMat);
  champagneCork.position.set(0, 0.34, 0);
  bottleGroup.add(champagneCork);

  // Two crystal coupes ready on the trolley
  addChampagneCoupe(trolleyGroup, 0.14, 0.8, 0.08);
  addChampagneCoupe(trolleyGroup, 0.28, 0.8, -0.08);

  // Compute world-space nozzle origin for effervescent foam spray
  trolleyGroup.updateMatrixWorld(true);
  const champagneNozzlePos = new THREE.Vector3(0, 0.34, 0);
  bottleGroup.localToWorld(champagneNozzlePos);

  tagInteractive(trolleyGroup, {
    kind: "champagne",
    label: "Chilled champagne",
    hint: "Click to pop the New Year's Eve champagne",
  });
  interactiveRoots.push(trolleyGroup);
  obstacles.push({ minX: 2.3, maxX: 3.4, minZ: -2.85, maxZ: -1.85 });

  // =========================================================================
  // 9. GRAND ART DECO CANOPY KING BED (East Wall)
  // =========================================================================
  const bedGroup = new THREE.Group();
  bedGroup.position.set(3.42, 0, 0.82);
  root.add(bedGroup);

  // Walnut bed platform & tall fluted Art Deco headboard against East wall
  addBox(bedGroup, 2.2, 0.32, 2.15, walnutMat, 0, 0.18, 0, true, true);
  addBox(bedGroup, 0.18, 1.85, 2.32, walnutMat, 1.04, 0.94, 0, true, true);
  addBox(bedGroup, 0.06, 1.88, 2.36, brassMat, 0.97, 0.96, 0, false, false);

  // Slender brass four-poster canopy frame
  for (const [px, pz] of [[-1.06, -1.06], [1.06, -1.06], [-1.06, 1.06], [1.06, 1.06]]) {
    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.024, 0.028, 2.68, 12)), brassMat);
    post.position.set(px, 1.34, pz);
    bedGroup.add(post);
  }
  addBox(bedGroup, 2.16, 0.04, 0.04, brassMat, 0, 2.68, -1.06, false, false);
  addBox(bedGroup, 2.16, 0.04, 0.04, brassMat, 0, 2.68, 1.06, false, false);
  addBox(bedGroup, 0.04, 0.04, 2.16, brassMat, -1.06, 2.68, 0, false, false);
  addBox(bedGroup, 0.04, 0.04, 2.16, brassMat, 1.06, 2.68, 0, false, false);

  // Plush mattress, crisp ivory linen duvet & emerald velvet runner throw
  addBox(bedGroup, 2.04, 0.3, 1.98, ivoryLinenMat, -0.02, 0.48, 0, true, true);
  addBox(bedGroup, 0.72, 0.32, 2.02, emeraldVelvetMat, -0.66, 0.485, 0, false, true);
  addBox(bedGroup, 0.12, 0.325, 2.04, brassMat, -0.28, 0.485, 0, false, false);

  // Four stacked pillows against the headboard
  for (const pz of [-0.46, 0.46]) {
    const backP = addBox(bedGroup, 0.24, 0.34, 0.74, ivoryLinenMat, 0.74, 0.78, pz, true, true);
    backP.rotation.z = 0.22;
    const frontP = addBox(bedGroup, 0.2, 0.26, 0.56, burgundyVelvetMat, 0.54, 0.74, pz, true, true);
    frontP.rotation.z = 0.28;
  }

  // Two walnut nightstands + warm Art Deco wall sconces flanking the bed
  for (const nz of [-1.42, 1.42]) {
    addBox(bedGroup, 0.52, 0.58, 0.52, walnutMat, 0.82, 0.29, nz, true, true);
    addBox(bedGroup, 0.54, 0.035, 0.54, marbleCreamMat, 0.82, 0.59, nz, false, true);
    // Brass sconce on East wall above nightstand
    addBox(bedGroup, 0.04, 0.26, 0.1, brassMat, 1.09, 1.62, nz, false, false);
    const globe = new THREE.Mesh(track(new THREE.SphereGeometry(0.085, 14, 12)), sconceGlobeMat);
    globe.position.set(0.98, 1.72, nz);
    bedGroup.add(globe);
  }
  const bedSconceLight = new THREE.PointLight(0xffb966, 2.8, 7.5, 1.6);
  bedSconceLight.position.set(3.8, 1.85, 0.82);
  root.add(bedSconceLight);

  obstacles.push({ minX: 2.25, maxX: 4.55, minZ: -0.92, maxZ: 2.58 });

  // =========================================================================
  // 10. BRASS OBSERVATORY TELESCOPE (by the West panoramic window!)
  // =========================================================================
  const teleGroup = new THREE.Group();
  teleGroup.position.set(-3.02, 0, -2.55);
  root.add(teleGroup);

  // Mahogany tripod legs with brass ferrules
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.3;
    const leg = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.012, 1.38, 8)), walnutMat);
    leg.position.set(Math.cos(a) * 0.24, 0.65, Math.sin(a) * 0.24);
    leg.rotation.z = -Math.cos(a) * 0.34;
    leg.rotation.x = Math.sin(a) * 0.34;
    teleGroup.add(leg);
  }
  // Brass alt-azimuth mount + optical tube aimed North-Up at the skyline & clocktower
  const mount = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.065, 0.14, 14)), brassMat);
  mount.position.y = 1.32;
  teleGroup.add(mount);

  const tubePivot = new THREE.Group();
  tubePivot.position.set(0, 1.42, 0);
  tubePivot.rotation.set(0.24, 0.05, 0);
  teleGroup.add(tubePivot);

  const mainTube = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.058, 0.044, 0.92, 18)),
    brassMat
  );
  mainTube.rotation.x = Math.PI / 2;
  tubePivot.add(mainTube);

  const dewShield = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.068, 0.062, 0.18, 18)),
    brassMat
  );
  dewShield.rotation.x = Math.PI / 2;
  dewShield.position.z = -0.5;
  tubePivot.add(dewShield);

  const eyepiece = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.02, 0.026, 0.18, 12)),
    darkBronzeMat
  );
  eyepiece.rotation.x = Math.PI / 2;
  eyepiece.position.z = 0.52;
  tubePivot.add(eyepiece);

  const teleHit = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.7, 1.65, 0.8)),
    track(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))
  );
  teleHit.position.y = 0.85;
  teleGroup.add(teleHit);

  tagInteractive(teleGroup, {
    kind: "telescope",
    label: "Brass telescope",
    hint: "Click to peer at the midnight skyline & clocktower",
  });
  interactiveRoots.push(teleGroup);
  obstacles.push({ minX: -3.45, maxX: -2.58, minZ: -2.98, maxZ: -2.12 });

  // =========================================================================
  // 11. CONCIERGE WRITING DESK & LEATHER RESERVATIONS LEDGER (opens Booking UI!)
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(-4.02, 0, 2.38);
  deskGroup.rotation.y = Math.PI / 2;
  root.add(deskGroup);

  addBox(deskGroup, 1.5, 0.06, 0.72, walnutMat, 0, 0.76, 0, true, true);
  addBox(deskGroup, 1.52, 0.025, 0.74, brassMat, 0, 0.725, 0, false, false);
  // Two drawer pedestals
  addBox(deskGroup, 0.36, 0.72, 0.64, walnutMat, -0.54, 0.36, 0, true, true);
  addBox(deskGroup, 0.36, 0.72, 0.64, walnutMat, 0.54, 0.36, 0, true, true);
  for (const dx of [-0.54, 0.54]) {
    for (const dy of [0.22, 0.42, 0.6]) {
      addBox(deskGroup, 0.14, 0.02, 0.03, brassMat, dx, dy, 0.33, false, false);
    }
  }

  // Green-glass & brass Art Deco Banker's Desk Lamp
  const lampBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.1, 0.035, 16)), brassMat);
  lampBase.position.set(-0.46, 0.81, -0.14);
  deskGroup.add(lampBase);
  const lampStem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.012, 0.014, 0.34, 10)), brassMat);
  lampStem.position.set(-0.46, 0.98, -0.14);
  deskGroup.add(lampStem);
  const lampShade = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.06, 0.08, 0.24, 14, 1, false, 0, Math.PI)),
    deskShadeMat
  );
  lampShade.rotation.z = Math.PI / 2;
  lampShade.position.set(-0.46, 1.15, -0.06);
  deskGroup.add(lampShade);

  const deskLampLight = new THREE.PointLight(0xffd28c, 2.2, 4.5, 1.8);
  deskLampLight.position.set(-3.82, 1.24, 2.75);
  root.add(deskLampLight);

  // Leather-bound Suite 57 Concierge Reservations Ledger + Brass Plaque
  const ledgerMat = track(
    new THREE.MeshStandardMaterial({ color: 0x5c1824, roughness: 0.58, metalness: 0.1 })
  );
  addBox(deskGroup, 0.38, 0.038, 0.28, ledgerMat, 0.08, 0.81, 0.06, true, true);
  const ledgerPlaqueTex = track(createPlaqueTexture("Book Suite", "Reservations"));
  const ledgerLabel = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.28, 0.11)),
    track(new THREE.MeshStandardMaterial({ map: ledgerPlaqueTex, metalness: 0.55, roughness: 0.35 }))
  );
  ledgerLabel.rotation.x = -Math.PI / 2;
  ledgerLabel.position.set(0.08, 0.831, 0.06);
  deskGroup.add(ledgerLabel);

  // Velvet desk chair tucked slightly out
  const dChair = new THREE.Group();
  dChair.position.set(0.06, 0, 0.58);
  dChair.rotation.y = Math.PI - 0.18;
  deskGroup.add(dChair);
  addBox(dChair, 0.48, 0.08, 0.46, emeraldVelvetMat, 0, 0.46, 0, true, true);
  addBox(dChair, 0.48, 0.42, 0.08, emeraldVelvetMat, 0, 0.71, -0.2, true, true);
  for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) {
    addBox(dChair, 0.03, 0.44, 0.03, brassMat, lx, 0.22, lz, false, false);
  }

  tagInteractive(deskGroup, {
    kind: "concierge",
    label: "Concierge reservations ledger",
    hint: "Click to check availability, hold, book, or manage a stay",
  });
  interactiveRoots.push(deskGroup);
  obstacles.push({ minX: -4.58, maxX: -3.15, minZ: 1.56, maxZ: 3.18 });

  // =========================================================================
  // 12. WALNUT CREDENZA, SPINNING VINYL TURNTABLE & FRAMED STAR CHART (South Wall)
  // =========================================================================
  const credGroup = new THREE.Group();
  credGroup.position.set(-1.65, 0, 3.74);
  root.add(credGroup);

  addBox(credGroup, 1.85, 0.74, 0.52, walnutMat, 0, 0.42, 0, true, true);
  addBox(credGroup, 1.88, 0.04, 0.54, brassMat, 0, 0.8, 0, false, false);
  for (const lx of [-0.82, 0.82]) {
    addBox(credGroup, 0.04, 0.1, 0.44, brassMat, lx, 0.05, 0, false, false);
  }

  // Spinning Vinyl Turntable
  const ttGroup = new THREE.Group();
  ttGroup.position.set(-0.34, 0.84, 0);
  credGroup.add(ttGroup);
  addBox(ttGroup, 0.52, 0.07, 0.4, darkBronzeMat, 0, 0.035, 0, true, true);

  const vinylPlatter = new THREE.Group();
  vinylPlatter.position.set(-0.04, 0.078, 0);
  ttGroup.add(vinylPlatter);
  const record = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.165, 0.165, 0.008, 32)),
    track(
      new THREE.MeshStandardMaterial({
        map: textures.vinylMap,
        roughness: 0.22,
        metalness: 0.35,
      })
    )
  );
  vinylPlatter.add(record);

  // Brass tonearm
  const tonearm = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.005, 0.005, 0.24, 8)),
    brassMat
  );
  tonearm.rotation.z = Math.PI / 2;
  tonearm.rotation.y = 0.52;
  tonearm.position.set(0.14, 0.105, -0.05);
  ttGroup.add(tonearm);

  // Warm glowing vacuum-tube amplifier next to the turntable
  addBox(credGroup, 0.42, 0.12, 0.32, darkBronzeMat, 0.42, 0.88, 0, true, true);
  for (const tx of [0.3, 0.42, 0.54]) {
    const tube = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.018, 0.018, 0.075, 10)),
      lanternGlassMat
    );
    tube.position.set(tx, 0.98, 0.04);
    credGroup.add(tube);
  }

  tagInteractive(ttGroup, {
    kind: "turntable",
    label: "Midnight Jazz turntable",
    hint: "Click to pause or resume the Suite 57 vinyl soundtrack",
  });
  interactiveRoots.push(ttGroup);

  // Framed Celestial Star Chart Artwork hung above the credenza
  const artGroup = new THREE.Group();
  artGroup.position.set(-1.65, 2.18, 4.1);
  artGroup.rotation.y = Math.PI;
  root.add(artGroup);
  addBox(artGroup, 1.14, 1.38, 0.06, brassMat, 0, 0, 0, false, false);
  const artCanvas = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.04, 1.28)),
    track(
      new THREE.MeshStandardMaterial({
        map: textures.starChartMap,
        roughness: 0.45,
        metalness: 0.1,
      })
    )
  );
  artCanvas.position.z = 0.035;
  artGroup.add(artCanvas);

  obstacles.push({ minX: -2.65, maxX: -0.65, minZ: 3.35, maxZ: 4.15 });

  // =========================================================================
  // 13. SUITE 57 ENTRANCE DOOR (South-East Wall)
  // =========================================================================
  const entryGroup = new THREE.Group();
  entryGroup.position.set(1.65, 0, 4.12);
  entryGroup.rotation.y = Math.PI;
  root.add(entryGroup);
  addBox(entryGroup, 1.16, 2.48, 0.12, brassMat, 0, 1.24, 0, false, true);
  addBox(entryGroup, 1.04, 2.4, 0.14, walnutMat, 0, 1.2, 0.02, false, true);
  // Brass "57" suite plaque
  const doorPlaqueTex = track(createPlaqueTexture("57", "Observatory"));
  const doorPlaque = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.24, 0.11)),
    track(new THREE.MeshStandardMaterial({ map: doorPlaqueTex, metalness: 0.72, roughness: 0.25 }))
  );
  doorPlaque.position.set(0, 1.72, 0.095);
  entryGroup.add(doorPlaque);
  addBox(entryGroup, 0.14, 0.026, 0.06, brassMat, 0.36, 1.05, 0.11, false, false);

  // =========================================================================
  // 14. SCULPTURAL ART DECO BRASS & FROSTED-GLOBE CHANDELIER
  // =========================================================================
  const chandGroup = new THREE.Group();
  chandGroup.position.set(-0.15, 2.95, -0.35);
  root.add(chandGroup);

  const downRod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.022, 0.85, 12)), brassMat);
  downRod.position.y = 0.42;
  chandGroup.add(downRod);

  // Two concentric tiered brass Deco rings with 10 frosted glowing globes
  for (const [radius, yOff, count] of [
    [0.72, 0.0, 6],
    [0.42, -0.22, 4],
  ] as const) {
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(radius, 0.022, 10, 36)), brassMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = yOff;
    chandGroup.add(ring);

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const gx = Math.cos(a) * radius;
      const gz = Math.sin(a) * radius;
      const spoke = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, radius, 6)), brassMat);
      spoke.rotation.z = Math.PI / 2;
      spoke.rotation.y = -a;
      spoke.position.set(gx * 0.5, yOff, gz * 0.5);
      chandGroup.add(spoke);

      const globe = new THREE.Mesh(track(new THREE.SphereGeometry(0.092, 14, 12)), chandelierGlobeMat);
      globe.position.set(gx, yOff + 0.05, gz);
      chandGroup.add(globe);
    }
  }

  // =========================================================================
  // 15. MASTER LIGHTING RIG (Toggled by the Light Switch!)
  // =========================================================================
  // Soft atmospheric bounce (subtle sapphire sky / warm wood floor)
  const ambientLight = new THREE.HemisphereLight(0x88a8dd, 0x3b2618, 0.58);
  root.add(ambientLight);

  // Primary warm chandelier key light (casts crisp soft shadows!)
  const chandelierLight = new THREE.PointLight(0xffcf88, 22, 18, 1.55);
  chandelierLight.position.set(-0.15, 2.72, -0.35);
  chandelierLight.castShadow = true;
  chandelierLight.shadow.mapSize.set(1024, 1024);
  chandelierLight.shadow.bias = -0.0015;
  root.add(chandelierLight);

  // Soft warm fill light in back of the suite
  const roomFillLight = new THREE.PointLight(0xffc77e, 8.5, 14, 1.6);
  roomFillLight.position.set(-0.8, 2.55, 2.45);
  root.add(roomFillLight);

  // Cool sapphire moonlight & skyline glow streaming through the panoramic North windows
  const moonKeyLight = new THREE.DirectionalLight(0x8cb8ff, 1.15);
  moonKeyLight.position.set(12, 14, -22);
  moonKeyLight.target.position.set(0, 0.4, 0.5);
  moonKeyLight.castShadow = true;
  moonKeyLight.shadow.mapSize.set(1024, 1024);
  moonKeyLight.shadow.camera.near = 2;
  moonKeyLight.shadow.camera.far = 42;
  moonKeyLight.shadow.camera.left = -8;
  moonKeyLight.shadow.camera.right = 8;
  moonKeyLight.shadow.camera.top = 7;
  moonKeyLight.shadow.camera.bottom = -4;
  moonKeyLight.shadow.bias = -0.001;
  root.add(moonKeyLight);
  root.add(moonKeyLight.target);

  // Smooth animated states
  let lightMix = 1.0; // 1 = Warm Gala ON, 0 = Midnight Stargazer OFF
  let doorAngle = 0.0; // 0 = closed, 1.75 rad (~100 deg) = swung wide outward onto balcony

  return {
    interactiveRoots,
    obstacles,
    leftDoorPivot,
    rightDoorPivot,
    switchLevers,
    switchPilotMats,
    redButtonCap,
    redButtonBaseY,
    redButtonGlowMat,
    redButtonLight,
    vinylPlatter,
    champagneCork,
    champagneNozzlePos,
    chandelierLight,
    roomFillLight,
    bedSconceLight,
    deskLampLight,
    fireplaceLight,
    moonKeyLight,
    ambientLight,
    chandelierGlobeMat,
    sconceGlobeMat,
    deskShadeMat,
    ceilingStarMat,
    fireplaceShader,
    update: (dt, elapsed, state) => {
      // Smooth warm tungsten dimming when toggling the light switch
      const targetLight = state.lightsOn ? 1 : 0;
      lightMix += (targetLight - lightMix) * Math.min(1, dt * 8.5);

      const shimmer = 1 + state.midnightShimmer * 0.35 * Math.sin(elapsed * 20);
      chandelierLight.intensity = 22 * lightMix * shimmer;
      roomFillLight.intensity = 8.5 * lightMix;
      bedSconceLight.intensity = 2.8 * lightMix;
      deskLampLight.intensity = 0.65 + 1.85 * lightMix; // Concierge lamp keeps a soft ember glow in dark mode
      ambientLight.intensity = 0.24 + 0.36 * lightMix;
      moonKeyLight.intensity = 1.65 - 0.55 * lightMix; // Moonlight feels stronger when room lights go out

      chandelierGlobeMat.emissiveIntensity = 0.04 + 1.9 * lightMix * shimmer;
      sconceGlobeMat.emissiveIntensity = 0.04 + 1.5 * lightMix;
      deskShadeMat.emissiveIntensity = 0.32 + 0.65 * lightMix;

      // Luminescent constellation ceiling reveals itself magically when lights are OFF!
      ceilingStarMat.emissiveIntensity = 0.1 + (1 - lightMix) * 1.15;

      // Flip both mechanical brass light switch levers & pilot jewels
      const leverAngle = state.lightsOn ? -0.46 : 0.46;
      for (const lever of switchLevers) {
        lever.rotation.x += (leverAngle - lever.rotation.x) * Math.min(1, dt * 18);
      }
      for (const pm of switchPilotMats) {
        pm.emissive.setHex(state.lightsOn ? 0xffbf58 : 0xff3b52);
        pm.emissiveIntensity = state.lightsOn ? 1.8 : 1.15 + Math.sin(elapsed * 3) * 0.25;
      }

      // Smoothly swing French balcony doors outward onto the balcony
      const targetDoor = state.doorsOpen ? 1.78 : 0;
      doorAngle += (targetDoor - doorAngle) * Math.min(1, dt * 4.5);
      // Left door pivots counter-clockwise outward (-Z), right door clockwise outward (-Z)
      leftDoorPivot.rotation.y = doorAngle;
      rightDoorPivot.rotation.y = -doorAngle;

      // Animate fireplace shader & warm organic hearth flicker
      fireplaceShader.uniforms.uTime.value = elapsed;
      const flicker =
        1 +
        Math.sin(elapsed * 7.3) * 0.09 +
        Math.sin(elapsed * 13.7) * 0.06 +
        Math.cos(elapsed * 19.1) * 0.04;
      fireplaceLight.intensity = (4.0 + (1 - lightMix) * 2.2) * flicker;

      // Spin vinyl record when music is playing
      if (state.musicPlaying) {
        vinylPlatter.rotation.y -= dt * 1.85;
      }

      // Tactile Red Button depression + inviting rhythmic crimson pulse
      redButtonCap.position.y =
        redButtonBaseY - state.redButtonDepressed * 0.028;
      const pulse = 0.52 + 0.24 * Math.sin(elapsed * 3.4);
      redButtonGlowMat.emissiveIntensity =
        pulse + state.midnightShimmer * 0.75;
      redButtonLight.intensity =
        (0.75 + (1 - lightMix) * 0.85) * pulse + state.midnightShimmer * 1.4;

      // Champagne cork pop parabolic animation
      if (state.corkPopProgress > 0 && state.corkPopProgress < 1) {
        const t = state.corkPopProgress;
        champagneCork.position.set(
          t * 0.22,
          0.34 + t * 1.55 - t * t * 1.45,
          t * 0.14
        );
        champagneCork.rotation.x = t * 10;
        champagneCork.visible = t < 0.92;
      } else {
        champagneCork.position.set(0, 0.34, 0);
        champagneCork.rotation.set(0, 0, 0);
        champagneCork.visible = true;
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
