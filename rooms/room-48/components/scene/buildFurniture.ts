import * as THREE from "three";
import { createFireFlameMaterial } from "./shaders";
import type { ProceduralTextures } from "./textures";

export interface FurnitureHandles {
  fireLight: THREE.PointLight;
  flameMaterials: THREE.ShaderMaterial[];
  emberMaterial: THREE.MeshStandardMaterial;
  fireSparks: { points: THREE.Points; velocities: Float32Array };
  clockHourHand: THREE.Object3D;
  clockMinuteHand: THREE.Object3D;
  clockPendulum: THREE.Object3D;
  treeFairyMaterials: THREE.MeshStandardMaterial[];
  treeStarMaterial: THREE.MeshStandardMaterial;
  treeStarLight: THREE.PointLight;
  trainPivot: THREE.Group;
  trainSteamSprites: THREE.Sprite[];
  bedLampLights: THREE.PointLight[];
  bedLampShadeMaterials: THREE.MeshStandardMaterial[];
  deskLampLight: THREE.PointLight;
  lightSwitchLever: THREE.Group;
  lightSwitchJewelMat: THREE.MeshStandardMaterial;
  redButtonCap: THREE.Mesh;
  redButtonCapMat: THREE.MeshStandardMaterial;
  redButtonRingMat: THREE.MeshStandardMaterial;
  redButtonBaseY: number;
  indoorMagicSnow: { points: THREE.Points; velocities: Float32Array };
  floatingLanterns: Array<{ group: THREE.Group; basePos: THREE.Vector3; phase: number }>;
  interactables: THREE.Object3D[];
}

export function buildRoomFurniture(
  scene: THREE.Scene,
  textures: ProceduralTextures,
): FurnitureHandles {
  const interactables: THREE.Object3D[] = [];

  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0x432514,
    roughness: 0.46,
    metalness: 0.08,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x2c170c,
    roughness: 0.56,
    metalness: 0.06,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xdcb35e,
    roughness: 0.25,
    metalness: 0.88,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({
    color: 0x8b1a23,
    roughness: 0.78,
    metalness: 0.04,
  });
  const evergreenVelvetMat = new THREE.MeshStandardMaterial({
    color: 0x16422f,
    roughness: 0.84,
    metalness: 0.04,
  });
  const creamWoolMat = new THREE.MeshStandardMaterial({
    color: 0xf4ead8,
    roughness: 0.88,
    metalness: 0.02,
  });

  // =========================================================================
  // 1. CRACKLING RIVER-STONE FIREPLACE (WEST WALL, X = -4.2, Z = 0)
  // =========================================================================
  const fpGroup = new THREE.Group();
  fpGroup.position.set(-4.2, 0, 0);
  scene.add(fpGroup);

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    bumpMap: textures.stoneBump,
    bumpScale: 0.035,
    roughness: 0.88,
    metalness: 0.02,
  });

  // Hearth slab
  const hearth = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 2.55), stoneMat);
  hearth.position.set(0.47, 0.07, 0);
  hearth.receiveShadow = true;
  hearth.castShadow = true;
  fpGroup.add(hearth);

  // Left & right chimney stone piers around firebox
  const leftPier = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.22, 0.56), stoneMat);
  leftPier.position.set(0.34, 0.75, -0.84);
  leftPier.castShadow = true;
  fpGroup.add(leftPier);

  const rightPier = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.22, 0.56), stoneMat);
  rightPier.position.set(0.34, 0.75, 0.84);
  rightPier.castShadow = true;
  fpGroup.add(rightPier);

  // Dark soot firebox interior back wall
  const fireBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 1.22, 1.18),
    new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 0.96 }),
  );
  fireBack.position.set(0.08, 0.75, 0);
  fpGroup.add(fireBack);

  // Upper chimney breast rising to ceiling
  const upperChimney = new THREE.Mesh(new THREE.BoxGeometry(0.66, 2.86, 2.15), stoneMat);
  upperChimney.position.set(0.33, 1.36 + 1.43, 0);
  upperChimney.castShadow = true;
  upperChimney.receiveShadow = true;
  fpGroup.add(upperChimney);

  // Heavy carved walnut mantel shelf
  const mantel = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.13, 2.52), walnutMat);
  mantel.position.set(0.42, 1.38, 0);
  mantel.castShadow = true;
  mantel.receiveShadow = true;
  fpGroup.add(mantel);

  // Cast-iron firebox grate & sculpted glowing coal nuggets
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1d1c1b, roughness: 0.75, metalness: 0.65 });
  const grateBar1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.035, 0.86), ironMat);
  grateBar1.position.set(0.36, 0.16, 0);
  fpGroup.add(grateBar1);
  for (const az of [-0.34, 0.34]) {
    const andiron = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.24, 8), brassMat);
    andiron.position.set(0.54, 0.24, az);
    fpGroup.add(andiron);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), brassMat);
    finial.position.set(0.54, 0.37, az);
    fpGroup.add(finial);
  }

  const emberMaterial = new THREE.MeshStandardMaterial({
    color: 0x240b03,
    emissive: 0xff4500,
    emissiveIntensity: 2.1,
    roughness: 0.92,
  });
  const charBed = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.38, 0.05, 14),
    new THREE.MeshStandardMaterial({ color: 0x19120e, roughness: 0.96 }),
  );
  charBed.position.set(0.35, 0.16, 0);
  charBed.scale.set(0.7, 1, 1.35);
  fpGroup.add(charBed);

  for (let c = 0; c < 14; c++) {
    const ang = (c / 14) * Math.PI * 2;
    const rad = 0.07 + (c % 3) * 0.09;
    const coal = new THREE.Mesh(new THREE.DodecahedronGeometry(0.045 + (c % 3) * 0.014, 0), emberMaterial);
    coal.position.set(0.35 + Math.cos(ang) * rad * 0.55, 0.19 + (c % 2) * 0.02, Math.sin(ang) * rad * 1.35);
    coal.rotation.set(c, c * 0.7, 0);
    fpGroup.add(coal);
  }

  const barkMat = new THREE.MeshStandardMaterial({ color: 0x2f1c10, roughness: 0.95 });
  const logConfigs = [
    { pos: [0.35, 0.25, -0.14], rot: [0.35, 0.2, 1.48] },
    { pos: [0.38, 0.26, 0.14], rot: [-0.32, -0.15, 1.52] },
    { pos: [0.33, 0.34, 0.0], rot: [0.05, 0.1, 1.57] },
  ];
  for (const lc of logConfigs) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.72, 10), barkMat);
    log.position.set(lc.pos[0], lc.pos[1], lc.pos[2]);
    log.rotation.set(lc.rot[0], lc.rot[1], lc.rot[2]);
    fpGroup.add(log);
  }

  // Layered custom-shader flickering flames
  const flameMaterials: THREE.ShaderMaterial[] = [];
  const flamePlacements = [
    { x: 0.36, y: 0.56, z: 0.0, w: 0.48, h: 0.68, ry: Math.PI / 2, phase: 0.0 },
    { x: 0.38, y: 0.52, z: -0.16, w: 0.36, h: 0.54, ry: Math.PI / 2 + 0.4, phase: 1.7 },
    { x: 0.38, y: 0.52, z: 0.16, w: 0.36, h: 0.56, ry: Math.PI / 2 - 0.38, phase: 3.1 },
    { x: 0.4, y: 0.48, z: 0.02, w: 0.38, h: 0.5, ry: Math.PI / 2 + 0.85, phase: 4.6 },
  ];
  for (const fl of flamePlacements) {
    const mat = createFireFlameMaterial(fl.phase);
    flameMaterials.push(mat);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(fl.w, fl.h, 6, 12), mat);
    mesh.position.set(fl.x, fl.y, fl.z);
    mesh.rotation.y = fl.ry;
    fpGroup.add(mesh);
  }

  // Rising glowing sparks inside hearth
  const sparkCount = 26;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkVel = new Float32Array(sparkCount * 3);
  for (let i = 0; i < sparkCount; i++) {
    sparkPos[i * 3] = -3.86 + (Math.random() - 0.5) * 0.2;
    sparkPos[i * 3 + 1] = 0.25 + Math.random() * 0.9;
    sparkPos[i * 3 + 2] = (Math.random() - 0.5) * 0.65;
    sparkVel[i * 3] = (Math.random() - 0.5) * 0.1;
    sparkVel[i * 3 + 1] = 0.45 + Math.random() * 0.6;
    sparkVel[i * 3 + 2] = (Math.random() - 0.5) * 0.14;
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
  const sparkPoints = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({
      map: textures.glowSprite,
      color: 0xffa638,
      size: 0.065,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  scene.add(sparkPoints);

  // Warm flickering fire PointLight
  const fireLight = new THREE.PointLight(0xff7d29, 14, 11, 1.65);
  fireLight.position.set(-3.35, 0.72, 0);
  fireLight.castShadow = true;
  fireLight.shadow.mapSize.set(512, 512);
  scene.add(fireLight);

  // Lush evergreen pine garland with tiny warm fairy lights & red holly berries on mantel
  const garlandMat = new THREE.MeshStandardMaterial({ color: 0x134228, roughness: 0.86 });
  const berryMat = new THREE.MeshStandardMaterial({ color: 0xc91a26, roughness: 0.28, metalness: 0.1 });
  const mantelBulbMat = new THREE.MeshBasicMaterial({ color: 0xffda82 });
  for (let g = 0; g < 18; g++) {
    const f = g / 17;
    const gz = -1.16 + f * 2.32;
    const swag = Math.sin(f * Math.PI * 3) * 0.035;
    const bough = new THREE.Mesh(new THREE.DodecahedronGeometry(0.068, 0), garlandMat);
    bough.scale.set(0.85, 0.75, 1.35);
    bough.rotation.set(g * 0.6, g * 0.9, g * 0.3);
    bough.position.set(0.83, 1.44 + swag, gz);
    fpGroup.add(bough);

    if (g % 2 === 0) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 6), mantelBulbMat);
      bulb.position.set(0.89, 1.45 + swag, gz);
      fpGroup.add(bulb);
    } else {
      const berry = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 6), berryMat);
      berry.position.set(0.89, 1.43 + swag, gz);
      fpGroup.add(berry);
    }
  }

  const stockingColors = [0x9b1b26, 0x184b34, 0x9b1b26];
  const stockingZs = [-0.62, 0.0, 0.62];
  stockingZs.forEach((sz, idx) => {
    const st = new THREE.Group();
    st.position.set(0.86, 1.16, sz);
    const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.17), creamWoolMat);
    cuff.position.y = 0.14;
    st.add(cuff);
    const sockMat = new THREE.MeshStandardMaterial({ color: stockingColors[idx], roughness: 0.9 });
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.24, 0.14), sockMat);
    leg.position.y = -0.02;
    st.add(leg);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.11, 0.21), sockMat);
    foot.position.set(0, -0.14, 0.05);
    st.add(foot);
    fpGroup.add(st);
  });

  // Antique Brass Pendulum Mantel Clock (with real animated hands!)
  const clockGroup = new THREE.Group();
  clockGroup.position.set(0.68, 1.45, 0);
  fpGroup.add(clockGroup);

  const clockCase = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 0.26), darkWoodMat);
  clockCase.position.y = 0.17;
  clockGroup.add(clockCase);

  const clockTop = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.18, 16), darkWoodMat);
  clockTop.rotation.z = Math.PI / 2;
  clockTop.position.y = 0.33;
  clockGroup.add(clockTop);

  const clockFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.105, 24),
    new THREE.MeshStandardMaterial({ map: textures.clockFaceMap, roughness: 0.3 }),
  );
  clockFace.rotation.y = Math.PI / 2;
  clockFace.position.set(0.093, 0.26, 0);
  clockGroup.add(clockFace);

  const clockHourHand = new THREE.Group();
  clockHourHand.position.set(0.097, 0.26, 0);
  const hourMesh = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.052, 0.012), darkWoodMat);
  hourMesh.position.y = 0.024;
  clockHourHand.add(hourMesh);
  clockGroup.add(clockHourHand);

  const clockMinuteHand = new THREE.Group();
  clockMinuteHand.position.set(0.099, 0.26, 0);
  const minMesh = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.076, 0.008), darkWoodMat);
  minMesh.position.y = 0.036;
  clockMinuteHand.add(minMesh);
  clockGroup.add(clockMinuteHand);

  const clockPendulum = new THREE.Group();
  clockPendulum.position.set(0.095, 0.14, 0);
  const pendBob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), brassMat);
  pendBob.position.y = -0.07;
  clockPendulum.add(pendBob);
  clockGroup.add(clockPendulum);

  // Brass candlesticks on mantel
  for (const cz of [-0.95, 0.95]) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.2, 12), brassMat);
    base.position.set(0.68, 1.55, cz);
    fpGroup.add(base);
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 10), creamWoolMat);
    candle.position.set(0.68, 1.72, cz);
    fpGroup.add(candle);
    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffd27a }),
    );
    tip.scale.set(0.7, 1.6, 0.7);
    tip.position.set(0.68, 1.81, cz);
    fpGroup.add(tip);
  }

  // Framed Alpine Winter Oil Painting above mantel
  const paintingFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.06, 1.46), brassMat);
  paintingFrame.position.set(0.69, 2.58, 0);
  fpGroup.add(paintingFrame);

  const paintingCanvas = new THREE.Mesh(
    new THREE.PlaneGeometry(1.32, 0.92),
    new THREE.MeshStandardMaterial({ map: textures.paintingMap, roughness: 0.42 }),
  );
  paintingCanvas.rotation.y = Math.PI / 2;
  paintingCanvas.position.set(0.735, 2.58, 0);
  fpGroup.add(paintingCanvas);

  // =========================================================================
  // 2. GRAND CHRISTMAS TREE & CLOCKWORK STEAM TRAIN (NW CORNER)
  // =========================================================================
  const treeCenter = new THREE.Vector3(-2.68, 0, -2.58);
  const treeGroup = new THREE.Group();
  treeGroup.position.copy(treeCenter);
  scene.add(treeGroup);

  // Crimson velvet tree skirt
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.02, 0.024, 28), crimsonMat);
  skirt.position.y = 0.012;
  skirt.receiveShadow = true;
  treeGroup.add(skirt);

  // Trunk
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.65, 10), darkWoodMat);
  trunk.position.y = 0.32;
  treeGroup.add(trunk);

  // 7 lush multi-faceted evergreen tiers with subtle snowy bough tips
  const pineTierMat = new THREE.MeshStandardMaterial({ color: 0x134229, roughness: 0.84 });
  const snowTipMat = new THREE.MeshStandardMaterial({ color: 0xd9e9f5, roughness: 0.78 });
  const tiers = [
    { y: 0.76, r: 0.98, h: 0.74 },
    { y: 1.18, r: 0.86, h: 0.7 },
    { y: 1.56, r: 0.74, h: 0.64 },
    { y: 1.9, r: 0.61, h: 0.58 },
    { y: 2.21, r: 0.48, h: 0.52 },
    { y: 2.49, r: 0.34, h: 0.45 },
    { y: 2.74, r: 0.21, h: 0.38 },
  ];
  tiers.forEach((t, idx) => {
    // Primary sculpted tier
    const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 9), pineTierMat);
    cone.position.y = t.y;
    cone.rotation.y = idx * 0.42;
    cone.castShadow = true;
    cone.receiveShadow = true;
    cone.userData = { interactable: "tree", label: "Grand Christmas Tree & Clockwork Train" };
    treeGroup.add(cone);
    if (idx === 1) interactables.push(cone);

    // Secondary offset bough cluster for rich silhouette
    const sub = new THREE.Mesh(new THREE.ConeGeometry(t.r * 0.94, t.h * 0.85, 8), pineTierMat);
    sub.position.y = t.y - 0.04;
    sub.rotation.y = idx * 0.42 + 0.35;
    treeGroup.add(sub);

    // Subtle snow dusting along upper rim
    const frost = new THREE.Mesh(new THREE.ConeGeometry(t.r * 0.52, t.h * 0.3, 9), snowTipMat);
    frost.position.y = t.y + t.h * 0.24;
    frost.rotation.y = idx * 0.42;
    treeGroup.add(frost);
  });

  // Spiraling gold tinsel garland
  const tinselPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 54; i++) {
    const f = i / 54;
    const angle = f * Math.PI * 10;
    const y = 0.58 + f * 2.2;
    const radius = (1.0 - f * 0.82) * 0.96;
    tinselPts.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
  }
  const tinselTube = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tinselPts), 70, 0.014, 6, false),
    brassMat,
  );
  treeGroup.add(tinselTube);

  // Glossy metallic glass ornaments (ruby, gold, sapphire, silver)
  const ornamentPalette = [0xc9202d, 0xebc261, 0x205295, 0xd8e2ed];
  const ornamentMats = ornamentPalette.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.14, metalness: 0.85 }),
  );
  const ornGeo = new THREE.SphereGeometry(0.052, 12, 12);
  for (let i = 0; i < 34; i++) {
    const f = (i + 0.5) / 34;
    const y = 0.56 + f * 2.15;
    const rad = (1.0 - f * 0.82) * 0.92;
    const ang = i * 2.39996; // Golden angle distribution!
    const orn = new THREE.Mesh(ornGeo, ornamentMats[i % ornamentMats.length]);
    orn.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    treeGroup.add(orn);
  }

  // Twinkling fairy light bulbs (4 color groups animated in controller!)
  const treeFairyMaterials: THREE.MeshStandardMaterial[] = [];
  for (let g = 0; g < 4; g++) {
    treeFairyMaterials.push(
      new THREE.MeshStandardMaterial({
        color: 0xfff2cc,
        emissive: 0xffc45c,
        emissiveIntensity: 2.2,
        roughness: 0.2,
      }),
    );
  }
  const bulbGeo = new THREE.SphereGeometry(0.025, 8, 8);
  for (let i = 0; i < 48; i++) {
    const f = (i + 0.3) / 48;
    const y = 0.52 + f * 2.22;
    const rad = (1.0 - f * 0.82) * 0.96;
    const ang = i * 1.9 + 0.7;
    const b = new THREE.Mesh(bulbGeo, treeFairyMaterials[i % treeFairyMaterials.length]);
    b.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    treeGroup.add(b);
  }

  // Radiant glowing crystal-brass Star Topper
  const treeStarMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff2b2,
    emissive: 0xffcf54,
    emissiveIntensity: 2.8,
    roughness: 0.15,
    metalness: 0.5,
  });
  const starTopper = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), treeStarMaterial);
  starTopper.position.y = 3.04;
  starTopper.scale.set(1.0, 1.35, 0.48);
  treeGroup.add(starTopper);

  const starCross = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), treeStarMaterial);
  starCross.position.y = 3.04;
  starCross.rotation.z = Math.PI / 4;
  starCross.scale.set(1.0, 1.0, 0.42);
  treeGroup.add(starCross);

  const treeStarLight = new THREE.PointLight(0xffcf6e, 5.5, 6.5, 1.8);
  treeStarLight.position.set(treeCenter.x, 3.04, treeCenter.z);
  scene.add(treeStarLight);

  // Wrapped Christmas presents nestled under the tree
  const giftSpecs = [
    { x: 0.45, z: 0.48, w: 0.32, h: 0.24, d: 0.28, ry: 0.3 },
    { x: -0.32, z: 0.58, w: 0.28, h: 0.3, d: 0.26, ry: -0.4 },
    { x: 0.58, z: -0.18, w: 0.36, h: 0.2, d: 0.26, ry: 0.8 },
    { x: 0.14, z: 0.68, w: 0.22, h: 0.18, d: 0.22, ry: 0.15 },
    { x: -0.58, z: 0.24, w: 0.3, h: 0.22, d: 0.3, ry: 0.6 },
    { x: 0.42, z: 0.22, w: 0.2, h: 0.26, d: 0.2, ry: -0.25 },
  ];
  giftSpecs.forEach((g, idx) => {
    const gg = new THREE.Group();
    gg.position.set(g.x, g.h / 2 + 0.02, g.z);
    gg.rotation.y = g.ry;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(g.w, g.h, g.d),
      new THREE.MeshStandardMaterial({
        map: textures.giftMaps[idx % textures.giftMaps.length],
        roughness: 0.45,
      }),
    );
    box.castShadow = true;
    gg.add(box);

    // Crossed gold satin ribbon
    const rib1 = new THREE.Mesh(new THREE.BoxGeometry(g.w + 0.012, g.h + 0.012, 0.036), brassMat);
    const rib2 = new THREE.Mesh(new THREE.BoxGeometry(0.036, g.h + 0.012, g.d + 0.012), brassMat);
    gg.add(rib1, rib2);

    const bowKnot = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), brassMat);
    bowKnot.position.y = g.h / 2 + 0.02;
    gg.add(bowKnot);

    treeGroup.add(gg);
  });

  // Circular Clockwork Steam Train Track & Miniature Train around tree base!
  const trackRadius = 1.14;
  const trackOuter = new THREE.Mesh(new THREE.TorusGeometry(trackRadius + 0.04, 0.012, 6, 48), brassMat);
  trackOuter.rotation.x = Math.PI / 2;
  trackOuter.position.y = 0.025;
  treeGroup.add(trackOuter);

  const trackInner = new THREE.Mesh(new THREE.TorusGeometry(trackRadius - 0.04, 0.012, 6, 48), brassMat);
  trackInner.rotation.x = Math.PI / 2;
  trackInner.position.y = 0.025;
  treeGroup.add(trackInner);

  // Wooden railroad sleepers
  const sleeperGeo = new THREE.BoxGeometry(0.14, 0.012, 0.03);
  for (let s = 0; s < 32; s++) {
    const a = (s / 32) * Math.PI * 2;
    const sl = new THREE.Mesh(sleeperGeo, darkWoodMat);
    sl.position.set(Math.cos(a) * trackRadius, 0.012, Math.sin(a) * trackRadius);
    sl.rotation.y = -a;
    treeGroup.add(sl);
  }

  const trainPivot = new THREE.Group();
  treeGroup.add(trainPivot);

  // Miniature forest-green & brass steam locomotive + 2 glowing red carriages
  const buildCar = (arcOffset: number, isEngine: boolean) => {
    const holder = new THREE.Group();
    holder.rotation.y = arcOffset;

    const car = new THREE.Group();
    car.position.set(trackRadius, 0.04, 0);
    holder.add(car);

    if (isEngine) {
      const boiler = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.22, 12),
        evergreenVelvetMat,
      );
      boiler.rotation.x = Math.PI / 2;
      boiler.position.set(0, 0.075, 0.04);
      car.add(boiler);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.12), crimsonMat);
      cab.position.set(0, 0.1, -0.09);
      car.add(cab);

      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.016, 0.085, 10), brassMat);
      stack.position.set(0, 0.14, 0.1);
      car.add(stack);

      const headlamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xffe596 }),
      );
      headlamp.position.set(0, 0.08, 0.155);
      car.add(headlamp);
    } else {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.22), crimsonMat);
      body.position.set(0, 0.09, 0);
      car.add(body);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.024, 0.24), brassMat);
      roof.position.set(0, 0.158, 0);
      car.add(roof);

      const glowWin = new THREE.Mesh(
        new THREE.BoxGeometry(0.116, 0.046, 0.14),
        new THREE.MeshBasicMaterial({ color: 0xffd57a }),
      );
      glowWin.position.set(0, 0.095, 0);
      car.add(glowWin);
    }

    trainPivot.add(holder);
  };

  buildCar(0, true);
  buildCar(-0.27, false);
  buildCar(-0.52, false);

  // Tiny puffing steam sprites for the train
  const trainSteamSprites: THREE.Sprite[] = [];
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.glowSprite,
        color: 0xffffff,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    sp.scale.set(0.1, 0.1, 1);
    scene.add(sp);
    trainSteamSprites.push(sp);
  }

  // =========================================================================
  // 3. FOUR-POSTER WALNUT CANOPY BED & NIGHTSTANDS (EAST WALL)
  // =========================================================================
  const bedGroup = new THREE.Group();
  bedGroup.position.set(2.92, 0, -0.35);
  scene.add(bedGroup);

  // Bed frame base
  const bedBase = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.34, 2.08), walnutMat);
  bedBase.position.y = 0.22;
  bedBase.castShadow = true;
  bedBase.receiveShadow = true;
  bedGroup.add(bedBase);

  // Carved headboard against East wall
  const headboard = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.48, 2.1), walnutMat);
  headboard.position.set(1.08, 0.88, 0);
  headboard.castShadow = true;
  bedGroup.add(headboard);

  // Four turned posts + brass finials
  const postCoords = [
    [-1.08, -0.98],
    [-1.08, 0.98],
    [1.08, -0.98],
    [1.08, 0.98],
  ];
  for (const [px, pz] of postCoords) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 2.52, 12), walnutMat);
    post.position.set(px, 1.26, pz);
    post.castShadow = true;
    bedGroup.add(post);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 10), brassMat);
    finial.position.set(px, 2.56, pz);
    bedGroup.add(finial);
  }

  // Canopy top rails & draped warm sheer canopy valance
  const railLong1 = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.07, 0.07), walnutMat);
  railLong1.position.set(0, 2.48, -0.98);
  const railLong2 = railLong1.clone();
  railLong2.position.z = 0.98;
  const railShort1 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 2.02), walnutMat);
  railShort1.position.set(-1.08, 2.48, 0);
  const railShort2 = railShort1.clone();
  railShort2.position.x = 1.08;
  bedGroup.add(railLong1, railLong2, railShort1, railShort2);

  const canopyTop = new THREE.Mesh(
    new THREE.PlaneGeometry(2.14, 1.94),
    new THREE.MeshStandardMaterial({
      color: 0xf7eee0,
      roughness: 0.9,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  canopyTop.rotation.x = Math.PI / 2;
  canopyTop.position.y = 2.49;
  bedGroup.add(canopyTop);

  // Plush quilted cream duvet
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.34, 1.94), creamWoolMat);
  mattress.position.y = 0.56;
  mattress.castShadow = true;
  mattress.receiveShadow = true;
  bedGroup.add(mattress);

  // Folded tartan plaid Christmas throw across foot of bed
  const plaidThrow = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.37, 1.98),
    new THREE.MeshStandardMaterial({ map: textures.plaidMap, roughness: 0.9 }),
  );
  plaidThrow.position.set(-0.68, 0.565, 0);
  bedGroup.add(plaidThrow);

  // 4 plump pillows
  for (const pz of [-0.46, 0.46]) {
    const pBack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.74), creamWoolMat);
    pBack.position.set(0.8, 0.84, pz);
    pBack.rotation.z = 0.22;
    bedGroup.add(pBack);

    const pFront = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.52), crimsonMat);
    pFront.position.set(0.56, 0.82, pz * 0.82);
    pFront.rotation.z = 0.32;
    bedGroup.add(pFront);
  }

  // Suite 48 crest above headboard on East wall
  const bedCrest = new THREE.Mesh(
    new THREE.PlaneGeometry(0.72, 0.27),
    new THREE.MeshStandardMaterial({ map: textures.plaqueRoom48Map, metalness: 0.6, roughness: 0.3 }),
  );
  bedCrest.rotation.y = -Math.PI / 2;
  bedCrest.position.set(1.22, 2.02, 0);
  bedGroup.add(bedCrest);

  // Flanking Walnut Nightstands + Brass Bedside Reading Lamps
  const bedLampLights: THREE.PointLight[] = [];
  const bedLampShadeMaterials: THREE.MeshStandardMaterial[] = [];

  for (const nz of [-1.52, 1.52]) {
    const ns = new THREE.Group();
    ns.position.set(0.84, 0, nz);
    bedGroup.add(ns);

    const table = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.62, 0.54), walnutMat);
    table.position.y = 0.31;
    table.castShadow = true;
    ns.add(table);

    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), brassMat);
    knob.position.set(-0.27, 0.44, 0);
    ns.add(knob);

    // Brass bedside lamp
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.065, 0.32, 12), brassMat);
    stem.position.y = 0.78;
    ns.add(stem);

    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0xfff0d4,
      emissive: 0xffb85c,
      emissiveIntensity: 1.4,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    bedLampShadeMaterials.push(shadeMat);
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 0.2, 16, 1, true), shadeMat);
    shade.position.y = 0.98;
    ns.add(shade);

    const lampLight = new THREE.PointLight(0xffbe66, 3.2, 4.5, 1.8);
    lampLight.position.set(bedGroup.position.x + 0.75, 1.0, bedGroup.position.z + nz);
    scene.add(lampLight);
    bedLampLights.push(lampLight);
  }

  // Vintage crimson rotary hotel telephone on south nightstand
  const phone = new THREE.Group();
  phone.position.set(bedGroup.position.x + 0.78, 0.65, bedGroup.position.z + 1.65);
  const phoneBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.14), crimsonMat);
  phone.add(phoneBody);
  const handset = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.19, 10), crimsonMat);
  handset.rotation.x = Math.PI / 2;
  handset.position.y = 0.055;
  phone.add(handset);
  scene.add(phone);

  // =========================================================================
  // 4. WINGBACK EVERGREEN VELVET ARMCHAIR & FOOTSTOOL (FACING HEARTH)
  // =========================================================================
  const chairGroup = new THREE.Group();
  chairGroup.position.set(-1.62, 0, 1.62);
  chairGroup.rotation.y = -2.35; // Angled warmly toward fireplace & tree
  scene.add(chairGroup);

  const cSeat = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.22, 0.82), evergreenVelvetMat);
  cSeat.position.y = 0.42;
  cSeat.castShadow = true;
  chairGroup.add(cSeat);

  const cBack = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.78, 0.18), evergreenVelvetMat);
  cBack.position.set(0, 0.84, -0.34);
  cBack.rotation.x = -0.1;
  cBack.castShadow = true;
  chairGroup.add(cBack);

  for (const ax of [-0.36, 0.36]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.28, 0.82), evergreenVelvetMat);
    arm.position.set(ax, 0.62, 0);
    chairGroup.add(arm);
  }
  for (const [lx, lz] of [
    [-0.34, -0.34],
    [0.34, -0.34],
    [-0.34, 0.34],
    [0.34, 0.34],
  ]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.022, 0.32, 8), walnutMat);
    leg.position.set(lx, 0.16, lz);
    chairGroup.add(leg);
  }
  const cPillow = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.12), creamWoolMat);
  cPillow.position.set(0, 0.68, -0.18);
  cPillow.rotation.x = -0.22;
  chairGroup.add(cPillow);

  // =========================================================================
  // 5. CONCIERGE WRITING DESK & ILLUMINATED GUEST LEDGER (SE CORNER)
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(2.55, 0, 2.95);
  deskGroup.rotation.y = Math.PI; // Faces inward toward room
  scene.add(deskGroup);

  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.08, 0.78), walnutMat);
  deskTop.position.y = 0.76;
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  deskGroup.add(deskTop);

  const leftDrawer = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.72, 0.68), walnutMat);
  leftDrawer.position.set(-0.54, 0.36, 0);
  deskGroup.add(leftDrawer);

  const rightDrawer = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.72, 0.68), walnutMat);
  rightDrawer.position.set(0.54, 0.36, 0);
  deskGroup.add(rightDrawer);

  // Brass banker's lamp with emerald glass shade
  const bLampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.04, 14), brassMat);
  bLampBase.position.set(-0.52, 0.82, -0.14);
  deskGroup.add(bLampBase);
  const bLampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.34, 10), brassMat);
  bLampStem.position.set(-0.52, 0.99, -0.14);
  deskGroup.add(bLampStem);
  const bLampShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.24, 12, 1, false, 0, Math.PI),
    new THREE.MeshStandardMaterial({
      color: 0x1a7545,
      emissive: 0x1e8f52,
      emissiveIntensity: 0.95,
      roughness: 0.2,
    }),
  );
  bLampShade.rotation.z = Math.PI / 2;
  bLampShade.position.set(-0.52, 1.15, -0.1);
  deskGroup.add(bLampShade);

  const deskLampLight = new THREE.PointLight(0xffd88a, 3.6, 4.2, 1.8);
  deskLampLight.position.set(deskGroup.position.x + 0.52, 1.08, deskGroup.position.z + 0.05);
  scene.add(deskLampLight);

  // Open Illuminated Hotel Guest Ledger (CLICKABLE -> Opens real Booking Panel!)
  const ledgerCover = new THREE.Mesh(
    new THREE.BoxGeometry(0.58, 0.032, 0.4),
    crimsonMat,
  );
  ledgerCover.position.set(0.05, 0.816, 0.06);
  ledgerCover.rotation.y = 0.08;
  ledgerCover.userData = { interactable: "booking", label: "Hotel Guest Ledger — Book or Manage Stay" };
  deskGroup.add(ledgerCover);
  interactables.push(ledgerCover);

  const ledgerPages = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.022, 0.36),
    new THREE.MeshStandardMaterial({
      map: textures.ledgerMap,
      roughness: 0.72,
      emissive: 0x4a3518,
      emissiveIntensity: 0.22,
    }),
  );
  ledgerPages.position.set(0.05, 0.838, 0.06);
  ledgerPages.rotation.y = 0.08;
  ledgerPages.userData = { interactable: "booking", label: "Hotel Guest Ledger — Book or Manage Stay" };
  deskGroup.add(ledgerPages);
  interactables.push(ledgerPages);

  // Miniature brass globe & quill on desk
  const globeStand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 0.14, 12), brassMat);
  globeStand.position.set(0.54, 0.87, -0.14);
  deskGroup.add(globeStand);
  const globeSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0x2a566b, roughness: 0.35, metalness: 0.3 }),
  );
  globeSphere.position.set(0.54, 1.02, -0.14);
  deskGroup.add(globeSphere);

  // =========================================================================
  // 6. THE RED BUTTON PEDESTAL (UNMISTAKABLE CENTERPIECE AT X = -0.25, Z = -0.35)
  // =========================================================================
  const pedGroup = new THREE.Group();
  pedGroup.position.set(-0.25, 0, -0.35);
  scene.add(pedGroup);

  const pedFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.12, 8), darkWoodMat);
  pedFoot.position.y = 0.06;
  pedFoot.castShadow = true;
  pedGroup.add(pedFoot);

  const pedColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.72, 8), walnutMat);
  pedColumn.position.y = 0.48;
  pedColumn.castShadow = true;
  pedGroup.add(pedColumn);

  const pedBrassRing = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.08, 16), brassMat);
  pedBrassRing.position.y = 0.87;
  pedGroup.add(pedBrassRing);

  const pedTop = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.25, 0.07, 16), darkWoodMat);
  pedTop.position.y = 0.94;
  pedTop.castShadow = true;
  pedGroup.add(pedTop);

  // Brass housing collar & glowing ring around the Red Button
  const redButtonRingMat = new THREE.MeshStandardMaterial({
    color: 0xe6be63,
    emissive: 0xc97b18,
    emissiveIntensity: 0.45,
    roughness: 0.22,
    metalness: 0.88,
  });
  const btnCollar = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.024, 12, 28), redButtonRingMat);
  btnCollar.rotation.x = Math.PI / 2;
  btnCollar.position.y = 0.985;
  btnCollar.userData = { interactable: "red-button", label: "Red Button — Press for Christmas Magic!" };
  pedGroup.add(btnCollar);
  interactables.push(btnCollar);

  // THE GLOSSY RUBY RED DOME BUTTON!
  const redButtonCapMat = new THREE.MeshStandardMaterial({
    color: 0xd91624,
    emissive: 0xaa0b16,
    emissiveIntensity: 0.65,
    roughness: 0.14,
    metalness: 0.18,
  });
  const redButtonBaseY = 1.005;
  const redButtonCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58),
    redButtonCapMat,
  );
  redButtonCap.position.y = redButtonBaseY;
  redButtonCap.castShadow = true;
  redButtonCap.userData = { interactable: "red-button", label: "Red Button — Press for Christmas Magic!" };
  pedGroup.add(redButtonCap);
  interactables.push(redButtonCap);

  // Front angled engraved brass plaque on pedestal
  const pedPlaque = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.12, 0.016),
    new THREE.MeshStandardMaterial({
      map: textures.plaqueRedButtonMap,
      roughness: 0.3,
      metalness: 0.65,
    }),
  );
  pedPlaque.position.set(0, 0.72, 0.2);
  pedPlaque.rotation.x = -0.18;
  pedPlaque.userData = { interactable: "red-button", label: "Red Button — Press for Christmas Magic!" };
  pedGroup.add(pedPlaque);
  interactables.push(pedPlaque);

  // =========================================================================
  // 7. VINTAGE BRASS WALL LIGHT SWITCH (WEST WALL, X = -4.14, Z = 2.15, Y = 1.38)
  // =========================================================================
  const switchGroup = new THREE.Group();
  switchGroup.position.set(-4.15, 1.38, 2.15);
  switchGroup.rotation.y = Math.PI / 2;
  scene.add(switchGroup);

  const switchPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.36, 0.028), brassMat);
  switchPlate.userData = { interactable: "light-switch", label: "Brass Light Switch — Toggle Room Lights" };
  switchGroup.add(switchPlate);
  interactables.push(switchPlate);

  // Engraved "Lights" mini header
  const switchLabel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.19, 0.075),
    new THREE.MeshStandardMaterial({
      map: textures.plaqueLightSwitchMap,
      roughness: 0.35,
      metalness: 0.6,
    }),
  );
  switchLabel.position.set(0, 0.115, 0.016);
  switchLabel.userData = { interactable: "light-switch", label: "Brass Light Switch — Toggle Room Lights" };
  switchGroup.add(switchLabel);
  interactables.push(switchLabel);

  // Glowing amber indicator jewel
  const lightSwitchJewelMat = new THREE.MeshStandardMaterial({
    color: 0xffd275,
    emissive: 0xffaa2b,
    emissiveIntensity: 2.0,
    roughness: 0.2,
  });
  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), lightSwitchJewelMat);
  jewel.position.set(0, -0.115, 0.018);
  switchGroup.add(jewel);

  // Animated toggle lever pivot
  const lightSwitchLever = new THREE.Group();
  lightSwitchLever.position.set(0, -0.01, 0.02);
  lightSwitchLever.rotation.x = -0.52; // UP = ON
  switchGroup.add(lightSwitchLever);

  const leverShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.095, 10), brassMat);
  leverShaft.rotation.x = Math.PI / 2;
  leverShaft.position.z = 0.045;
  leverShaft.userData = { interactable: "light-switch", label: "Brass Light Switch — Toggle Room Lights" };
  lightSwitchLever.add(leverShaft);
  interactables.push(leverShaft);

  const leverTip = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 10), brassMat);
  leverTip.position.z = 0.092;
  leverTip.userData = { interactable: "light-switch", label: "Brass Light Switch — Toggle Room Lights" };
  lightSwitchLever.add(leverTip);
  interactables.push(leverTip);

  // =========================================================================
  // 8. INDOOR MAGIC SNOW & FLOATING LUMINOUS LANTERNS (RED BUTTON SURPRISE!)
  // =========================================================================
  const magicSnowCount = 260;
  const mPos = new Float32Array(magicSnowCount * 3);
  const mVel = new Float32Array(magicSnowCount * 3);
  for (let i = 0; i < magicSnowCount; i++) {
    mPos[i * 3] = (Math.random() - 0.5) * 7.4;
    mPos[i * 3 + 1] = 0.2 + Math.random() * 4.2;
    mPos[i * 3 + 2] = (Math.random() - 0.5) * 7.4;
    mVel[i * 3] = (Math.random() - 0.5) * 0.25;
    mVel[i * 3 + 1] = -(0.35 + Math.random() * 0.45);
    mVel[i * 3 + 2] = (Math.random() - 0.5) * 0.25;
  }
  const mGeo = new THREE.BufferGeometry();
  mGeo.setAttribute("position", new THREE.BufferAttribute(mPos, 3));
  const indoorSnowPoints = new THREE.Points(
    mGeo,
    new THREE.PointsMaterial({
      map: textures.glowSprite,
      color: 0xffe8a8,
      size: 0.14,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  scene.add(indoorSnowPoints);

  // 12 miniature golden filigree Christmas lanterns rising gently in the upper room during the surprise
  const floatingLanterns: Array<{ group: THREE.Group; basePos: THREE.Vector3; phase: number }> = [];
  const lanternCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffd26e,
    transparent: true,
    opacity: 0.0,
  });
  for (let i = 0; i < 12; i++) {
    const lg = new THREE.Group();
    const angle = (i / 12) * Math.PI * 2;
    const rad = 1.45 + (i % 3) * 0.65;
    const basePos = new THREE.Vector3(
      Math.cos(angle) * rad,
      1.75 + (i % 3) * 0.45,
      Math.sin(angle) * rad,
    );
    lg.position.copy(basePos);
    lg.visible = false;

    const orb = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.095, 8), lanternCoreMat.clone());
    lg.add(orb);

    const capTop = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.032, 8), brassMat);
    capTop.position.y = 0.062;
    lg.add(capTop);

    const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.024, 0.02, 8), brassMat);
    capBot.position.y = -0.056;
    lg.add(capBot);

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.glowSprite,
        color: i % 2 === 0 ? 0xffcb66 : 0x7ef5d4,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.scale.set(0.42, 0.42, 1);
    lg.add(halo);

    scene.add(lg);
    floatingLanterns.push({ group: lg, basePos, phase: i * 0.9 });
  }

  return {
    fireLight,
    flameMaterials,
    emberMaterial,
    fireSparks: { points: sparkPoints, velocities: sparkVel },
    clockHourHand,
    clockMinuteHand,
    clockPendulum,
    treeFairyMaterials,
    treeStarMaterial,
    treeStarLight,
    trainPivot,
    trainSteamSprites,
    bedLampLights,
    bedLampShadeMaterials,
    deskLampLight,
    lightSwitchLever,
    lightSwitchJewelMat,
    redButtonCap,
    redButtonCapMat,
    redButtonRingMat,
    redButtonBaseY,
    indoorMagicSnow: { points: indoorSnowPoints, velocities: mVel },
    floatingLanterns,
    interactables,
  };
}
