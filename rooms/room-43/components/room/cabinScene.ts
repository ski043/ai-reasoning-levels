import * as THREE from "three";
import {
  createBrushedBrassTexture,
  createDepthChartTexture,
  createGaugeTexture,
  createRivetedHullTexture,
  createRugTexture,
  createStarMapTexture,
  createWalnutTexture,
} from "./textures";

export type InteractiveTargetId = "light-switch" | "red-button" | "booking-desk";

export interface CabinSceneController {
  group: THREE.Group;
  interactiveMeshes: THREE.Object3D[];
  setLightsOn: (on: boolean) => void;
  setRedButtonPressed: (pressed: boolean) => void;
  setHovered: (target: InteractiveTargetId | null) => void;
  update: (time: number, dt: number) => void;
  dispose: () => void;
}

export function createCabinScene(): CabinSceneController {
  const group = new THREE.Group();
  const interactiveMeshes: THREE.Object3D[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  // Procedural PBR textures
  const walnut = createWalnutTexture();
  const hull = createRivetedHullTexture();
  const brassTex = createBrushedBrassTexture();
  const rugTex = createRugTexture();
  const depthChartTex = createDepthChartTexture();
  const starMapTex = createStarMapTexture();
  const gaugeDepth = createGaugeTexture("DEPTH", "3812m", 0.55);
  const gaugePress = createGaugeTexture("PRESS", "382 ATM", 0.95);
  const gaugeTemp = createGaugeTexture("TEMP", "2.1°C", -1.9);

  disposables.push(
    walnut.map,
    walnut.bumpMap,
    hull.map,
    hull.bumpMap,
    brassTex,
    rugTex,
    depthChartTex,
    starMapTex,
    gaugeDepth,
    gaugePress,
    gaugeTemp
  );

  // Shared materials
  const brassMat = new THREE.MeshStandardMaterial({
    map: brassTex,
    color: 0xdab464,
    metalness: 0.82,
    roughness: 0.28,
  });
  const darkBrassMat = new THREE.MeshStandardMaterial({
    map: brassTex,
    color: 0x8e6b2e,
    metalness: 0.78,
    roughness: 0.38,
  });
  const hullMat = new THREE.MeshStandardMaterial({
    map: hull.map,
    bumpMap: hull.bumpMap,
    bumpScale: 0.04,
    roughness: 0.62,
    metalness: 0.45,
    side: THREE.DoubleSide,
  });
  const walnutMat = new THREE.MeshStandardMaterial({
    map: walnut.map,
    bumpMap: walnut.bumpMap,
    bumpScale: 0.03,
    roughness: 0.42,
    metalness: 0.06,
  });
  const velvetMat = new THREE.MeshStandardMaterial({
    color: 0x162847,
    roughness: 0.88,
    metalness: 0.04,
  });
  const creamLinenMat = new THREE.MeshStandardMaterial({
    color: 0xeae1cf,
    roughness: 0.85,
  });
  const glassDomeMat = new THREE.MeshPhysicalMaterial({
    color: 0x7ce8ff,
    transparent: true,
    opacity: 0.11,
    roughness: 0.06,
    metalness: 0.05,
    reflectivity: 0.9,
    side: THREE.DoubleSide,
  });
  disposables.push(brassMat, darkBrassMat, hullMat, walnutMat, velvetMat, creamLinenMat, glassDomeMat);

  function tagInteractive(obj: THREE.Object3D, id: InteractiveTargetId) {
    obj.userData.interactive = id;
    obj.traverse((child) => {
      child.userData.interactive = id;
    });
    interactiveMeshes.push(obj);
  }

  // =========================================================================
  // 1. FLOOR & ART DECO COMPASS RUG
  // =========================================================================
  const floorGeo = new THREE.CircleGeometry(5.1, 48);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, walnutMat);
  floor.receiveShadow = true;
  group.add(floor);
  disposables.push(floorGeo);

  const rugGeo = new THREE.CircleGeometry(2.35, 48);
  rugGeo.rotateX(-Math.PI / 2);
  const rugMat = new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.92 });
  const rug = new THREE.Mesh(rugGeo, rugMat);
  rug.position.set(0, 0.012, 0.25);
  group.add(rug);
  disposables.push(rugGeo, rugMat);

  // Subtle bioluminescent floor trim ring (glows softly when lights are off!)
  const floorGlowGeo = new THREE.RingGeometry(4.78, 4.86, 64);
  floorGlowGeo.rotateX(-Math.PI / 2);
  const floorGlowMat = new THREE.MeshBasicMaterial({
    color: 0x3ef0e4,
    transparent: true,
    opacity: 0.15,
  });
  const floorGlow = new THREE.Mesh(floorGlowGeo, floorGlowMat);
  floorGlow.position.y = 0.015;
  group.add(floorGlow);
  disposables.push(floorGlowGeo, floorGlowMat);

  // =========================================================================
  // 2. CURVED BATHYSPHERE HULL WALLS + PANORAMIC DOME WINDOW OPENING
  // =========================================================================
  // Build the curved cylindrical hull with an opening in the front (-Z) for the giant panoramic dome
  // and a small opening on the left (-X) for the side porthole.
  // In Three.js CylinderGeometry, angle 0 is +Z, PI is -Z, -PI/2 is -X, PI/2 is +X.
  // We place a wide arc covering the back and sides, leaving the front dome window open!
  const wallArcStart = -Math.PI * 0.8; // overlaps cleanly behind front bulkhead
  const wallArcLength = Math.PI * 1.6;
  const hullWallGeo = new THREE.CylinderGeometry(5.05, 5.05, 4.4, 48, 1, true, wallArcStart, wallArcLength);
  const hullWall = new THREE.Mesh(hullWallGeo, hullMat);
  hullWall.position.y = 2.2;
  group.add(hullWall);
  disposables.push(hullWallGeo);

  // Front hull bulkhead surrounding the circular panoramic observation dome (at z = -4.2)
  const frontBulkheadShape = new THREE.Shape();
  frontBulkheadShape.moveTo(-5.6, -0.2);
  frontBulkheadShape.lineTo(5.6, -0.2);
  frontBulkheadShape.lineTo(5.6, 4.8);
  frontBulkheadShape.lineTo(-5.6, 4.8);
  frontBulkheadShape.closePath();

  const domeHole = new THREE.Path();
  domeHole.absarc(0, 1.98, 2.3, 0, Math.PI * 2, true);
  frontBulkheadShape.holes.push(domeHole);

  const bulkheadGeo = new THREE.ExtrudeGeometry(frontBulkheadShape, {
    depth: 0.32,
    bevelEnabled: false,
  });
  const bulkhead = new THREE.Mesh(bulkheadGeo, hullMat);
  bulkhead.position.set(0, 0, -4.35);
  group.add(bulkhead);
  disposables.push(bulkheadGeo);

  // Monumental riveted brass Panoramic Dome Frame
  const domeFrameGeo = new THREE.TorusGeometry(2.32, 0.15, 16, 64);
  const domeFrame = new THREE.Mesh(domeFrameGeo, brassMat);
  domeFrame.position.set(0, 1.98, -4.02);
  group.add(domeFrame);
  disposables.push(domeFrameGeo);

  // Brass bolts around the panoramic dome bezel
  const boltGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8);
  boltGeo.rotateX(Math.PI / 2);
  disposables.push(boltGeo);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const bolt = new THREE.Mesh(boltGeo, darkBrassMat);
    bolt.position.set(Math.cos(a) * 2.32, 1.98 + Math.sin(a) * 2.32, -3.88);
    group.add(bolt);
  }

  // Curved hemispherical glass dome bulging out into the ocean
  const domeGlassGeo = new THREE.SphereGeometry(2.3, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.42);
  domeGlassGeo.rotateX(-Math.PI / 2);
  const domeGlass = new THREE.Mesh(domeGlassGeo, glassDomeMat);
  domeGlass.position.set(0, 1.98, -4.25);
  group.add(domeGlass);
  disposables.push(domeGlassGeo);

  // Vaulted ceiling + hidden phosphorescent abyssal star-chart mural
  const ceilingGeo = new THREE.SphereGeometry(5.12, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.34);
  const ceiling = new THREE.Mesh(ceilingGeo, hullMat);
  ceiling.position.y = 1.68;
  group.add(ceiling);
  disposables.push(ceilingGeo);

  const starDiscGeo = new THREE.CircleGeometry(3.2, 48);
  starDiscGeo.rotateX(Math.PI / 2);
  const starDiscMat = new THREE.MeshBasicMaterial({
    map: starMapTex,
    transparent: true,
    opacity: 0.08,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const starDisc = new THREE.Mesh(starDiscGeo, starDiscMat);
  starDisc.position.set(0, 4.12, 0.2);
  group.add(starDisc);
  disposables.push(starDiscGeo, starDiscMat);

  // 5 Structural Arched Brass Hull Ribs
  const ribGeo = new THREE.TorusGeometry(4.92, 0.085, 10, 40, Math.PI);
  disposables.push(ribGeo);
  for (let i = 0; i < 5; i++) {
    const angle = -0.85 + i * 0.42;
    const rib = new THREE.Mesh(ribGeo, darkBrassMat);
    rib.position.set(0, 0.1, 0);
    rib.rotation.y = angle;
    group.add(rib);
  }

  // Left-side recessed Brass Porthole (decorative second window with ocean glow)
  const portholeGroup = new THREE.Group();
  portholeGroup.position.set(-4.88, 2.05, 0.2);
  portholeGroup.rotation.y = Math.PI / 2;

  const portRingGeo = new THREE.TorusGeometry(0.68, 0.1, 14, 36);
  const portRing = new THREE.Mesh(portRingGeo, brassMat);
  portholeGroup.add(portRing);

  const portBackGeo = new THREE.CircleGeometry(0.64, 32);
  const portBackMat = new THREE.MeshBasicMaterial({ color: 0x09354d });
  const portBack = new THREE.Mesh(portBackGeo, portBackMat);
  portBack.position.z = -0.06;
  portholeGroup.add(portBack);

  const portGlow = new THREE.PointLight(0x1db8d6, 1.8, 5.5);
  portGlow.position.set(0, 0, 0.4);
  portholeGroup.add(portGlow);

  group.add(portholeGroup);
  disposables.push(portRingGeo, portBackGeo, portBackMat);

  // =========================================================================
  // 3. LUXURY CIRCULAR VELVET BED (Back-Left Quadrant)
  // =========================================================================
  const bedGroup = new THREE.Group();
  bedGroup.position.set(-2.35, 0, 1.85);
  bedGroup.rotation.y = 0.58;

  const bedBaseGeo = new THREE.CylinderGeometry(1.55, 1.62, 0.36, 36);
  const bedBase = new THREE.Mesh(bedBaseGeo, walnutMat);
  bedBase.position.y = 0.18;
  bedGroup.add(bedBase);

  const brassTrimGeo = new THREE.TorusGeometry(1.56, 0.035, 10, 48);
  brassTrimGeo.rotateX(Math.PI / 2);
  const brassTrim = new THREE.Mesh(brassTrimGeo, brassMat);
  brassTrim.position.y = 0.36;
  bedGroup.add(brassTrim);

  const mattressGeo = new THREE.CylinderGeometry(1.48, 1.48, 0.28, 36);
  const mattress = new THREE.Mesh(mattressGeo, creamLinenMat);
  mattress.position.y = 0.48;
  bedGroup.add(mattress);

  // Velvet throw blanket across lower half of the bed
  const throwGeo = new THREE.CylinderGeometry(1.5, 1.5, 0.16, 32, 1, false, -Math.PI * 0.45, Math.PI * 0.9);
  const throwMesh = new THREE.Mesh(throwGeo, velvetMat);
  throwMesh.position.y = 0.56;
  bedGroup.add(throwMesh);

  // Pillows
  const pillowGeo = new THREE.BoxGeometry(0.62, 0.18, 0.4);
  const pillow1 = new THREE.Mesh(pillowGeo, creamLinenMat);
  pillow1.position.set(-0.36, 0.68, -0.78);
  pillow1.rotation.set(0.24, 0.18, 0);
  const pillow2 = new THREE.Mesh(pillowGeo, creamLinenMat);
  pillow2.position.set(0.36, 0.68, -0.78);
  pillow2.rotation.set(0.24, -0.18, 0);
  bedGroup.add(pillow1, pillow2);

  // Curved Art Deco Brass & Velvet Headboard
  const headGeo = new THREE.CylinderGeometry(1.58, 1.58, 1.15, 24, 1, true, Math.PI * 0.72, Math.PI * 0.56);
  const headboard = new THREE.Mesh(headGeo, velvetMat);
  headboard.position.y = 0.95;
  bedGroup.add(headboard);

  const headArchGeo = new THREE.TorusGeometry(1.58, 0.045, 10, 32, Math.PI * 0.56);
  headArchGeo.rotateX(Math.PI / 2);
  headArchGeo.rotateY(Math.PI * 0.22);
  const headArch = new THREE.Mesh(headArchGeo, brassMat);
  headArch.position.y = 1.52;
  bedGroup.add(headArch);

  group.add(bedGroup);
  disposables.push(bedBaseGeo, brassTrimGeo, mattressGeo, throwGeo, pillowGeo, headGeo, headArchGeo);

  // =========================================================================
  // 4. ART DECO CONCIERGE DESK & BOOKING TELEGRAPH (Right-Back Quadrant)
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(2.65, 0, 1.55);
  deskGroup.rotation.y = -0.62;

  const deskTopGeo = new THREE.BoxGeometry(1.75, 0.1, 0.85);
  const deskTop = new THREE.Mesh(deskTopGeo, walnutMat);
  deskTop.position.y = 0.78;
  deskGroup.add(deskTop);

  const deskLegGeo = new THREE.CylinderGeometry(0.045, 0.035, 0.76, 12);
  for (const [lx, lz] of [[-0.76, -0.32], [0.76, -0.32], [-0.76, 0.32], [0.76, 0.32]]) {
    const leg = new THREE.Mesh(deskLegGeo, brassMat);
    leg.position.set(lx, 0.38, lz);
    deskGroup.add(leg);
  }

  // Illuminated Bathymetric Depth Chart on Desk (clickable to open Booking Panel!)
  const chartFrameGeo = new THREE.BoxGeometry(0.86, 0.06, 0.56);
  const chartFrame = new THREE.Mesh(chartFrameGeo, brassMat);
  chartFrame.position.set(-0.25, 0.85, 0);
  deskGroup.add(chartFrame);

  const chartScreenGeo = new THREE.PlaneGeometry(0.78, 0.48);
  chartScreenGeo.rotateX(-Math.PI / 2);
  const chartScreenMat = new THREE.MeshStandardMaterial({
    map: depthChartTex,
    emissive: 0x3ad8e8,
    emissiveMap: depthChartTex,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  const chartScreen = new THREE.Mesh(chartScreenGeo, chartScreenMat);
  chartScreen.position.set(-0.25, 0.885, 0);
  deskGroup.add(chartScreen);

  // Brass Concierge Telegraph Bell / Booking Terminal beside the chart
  const termBaseGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.08, 20);
  const termBase = new THREE.Mesh(termBaseGeo, brassMat);
  termBase.position.set(0.5, 0.86, 0.04);
  const termDomeGeo = new THREE.SphereGeometry(0.15, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const termDome = new THREE.Mesh(termDomeGeo, brassMat);
  termDome.position.set(0.5, 0.89, 0.04);
  deskGroup.add(termBase, termDome);

  // Velvet desk chair
  const chairSeatGeo = new THREE.CylinderGeometry(0.32, 0.3, 0.1, 20);
  const chairSeat = new THREE.Mesh(chairSeatGeo, velvetMat);
  chairSeat.position.set(0, 0.46, 0.72);
  const chairStemGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.44, 10);
  const chairStem = new THREE.Mesh(chairStemGeo, brassMat);
  chairStem.position.set(0, 0.22, 0.72);
  const chairFootGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.04, 16);
  const chairFoot = new THREE.Mesh(chairFootGeo, brassMat);
  chairFoot.position.set(0, 0.02, 0.72);
  deskGroup.add(chairSeat, chairStem, chairFoot);

  tagInteractive(deskGroup, "booking-desk");
  group.add(deskGroup);
  disposables.push(
    deskTopGeo,
    deskLegGeo,
    chartFrameGeo,
    chartScreenGeo,
    chartScreenMat,
    termBaseGeo,
    termDomeGeo,
    chairSeatGeo,
    chairStemGeo,
    chairFootGeo
  );

  // =========================================================================
  // 5. OBSERVATION CONTROL CONSOLE + THE RED BUTTON (Front Center by the Dome)
  // =========================================================================
  const consoleGroup = new THREE.Group();
  consoleGroup.position.set(0, 0, -2.85);

  const pedGeo = new THREE.CylinderGeometry(0.52, 0.64, 0.86, 24);
  const ped = new THREE.Mesh(pedGeo, walnutMat);
  ped.position.y = 0.43;
  consoleGroup.add(ped);

  const pedCollarGeo = new THREE.TorusGeometry(0.54, 0.045, 12, 32);
  pedCollarGeo.rotateX(Math.PI / 2);
  const pedCollar = new THREE.Mesh(pedCollarGeo, brassMat);
  pedCollar.position.y = 0.86;
  consoleGroup.add(pedCollar);

  // Angled brass instrument deck
  const deckGeo = new THREE.BoxGeometry(1.48, 0.14, 0.66);
  const deck = new THREE.Mesh(deckGeo, darkBrassMat);
  deck.position.set(0, 0.93, 0.02);
  deck.rotation.x = 0.28;
  consoleGroup.add(deck);

  // 3 Illuminated Vintage Analog Gauges
  const gaugeGeo = new THREE.CircleGeometry(0.14, 24);
  const gaugeBezelGeo = new THREE.TorusGeometry(0.145, 0.018, 10, 24);
  const gaugeConfigs = [
    { x: -0.48, tex: gaugeDepth },
    { x: 0.48, tex: gaugePress },
    { x: -0.22, tex: gaugeTemp, zOff: -0.14, scale: 0.72 },
  ];
  gaugeConfigs.forEach((gc) => {
    const gMat = new THREE.MeshStandardMaterial({
      map: gc.tex,
      emissive: 0xffe0a3,
      emissiveMap: gc.tex,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
    disposables.push(gMat);

    const dial = new THREE.Mesh(gaugeGeo, gMat);
    dial.position.set(gc.x, 1.02 + (gc.zOff ? 0.04 : 0), 0.06 + (gc.zOff ?? 0));
    dial.rotation.x = -Math.PI / 2 + 0.28;
    if (gc.scale) dial.scale.setScalar(gc.scale);
    consoleGroup.add(dial);

    const bezel = new THREE.Mesh(gaugeBezelGeo, brassMat);
    bezel.position.copy(dial.position);
    bezel.rotation.copy(dial.rotation);
    if (gc.scale) bezel.scale.setScalar(gc.scale);
    consoleGroup.add(bezel);
  });

  // THE RED BUTTON — Centered prominently on the console!
  const redButtonGroup = new THREE.Group();
  redButtonGroup.position.set(0.06, 1.01, 0.07);
  redButtonGroup.rotation.x = 0.28;

  const btnCollarGeo = new THREE.CylinderGeometry(0.16, 0.19, 0.07, 24);
  const btnCollar = new THREE.Mesh(btnCollarGeo, brassMat);
  btnCollar.position.y = 0.02;
  redButtonGroup.add(btnCollar);

  const btnCapGeo = new THREE.CylinderGeometry(0.125, 0.135, 0.09, 24);
  const redBtnMat = new THREE.MeshStandardMaterial({
    color: 0xd91c1c,
    emissive: 0xff2222,
    emissiveIntensity: 1.0,
    roughness: 0.18,
    metalness: 0.12,
  });
  const redButtonCap = new THREE.Mesh(btnCapGeo, redBtnMat);
  redButtonCap.position.y = 0.085;
  redButtonGroup.add(redButtonCap);

  const redBtnLight = new THREE.PointLight(0xff2b2b, 1.5, 3.2);
  redBtnLight.position.set(0, 0.26, 0);
  redButtonGroup.add(redBtnLight);

  tagInteractive(redButtonGroup, "red-button");
  consoleGroup.add(redButtonGroup);
  group.add(consoleGroup);
  disposables.push(pedGeo, pedCollarGeo, deckGeo, gaugeGeo, gaugeBezelGeo, btnCollarGeo, btnCapGeo, redBtnMat);

  // =========================================================================
  // 6. WORKING BRASS LIGHT SWITCH (Prominent on Front-Right Bulkhead Wall)
  // =========================================================================
  const switchGroup = new THREE.Group();
  // Placed right beside the observation dome on the right bulkhead so it's immediately visible!
  switchGroup.position.set(3.05, 1.65, -3.98);

  const plateGeo = new THREE.BoxGeometry(0.28, 0.42, 0.05);
  const plate = new THREE.Mesh(plateGeo, brassMat);
  switchGroup.add(plate);

  // Small glowing indicator jewel above toggle
  const jewelGeo = new THREE.SphereGeometry(0.032, 12, 12);
  const jewelMat = new THREE.MeshStandardMaterial({
    color: 0xffc857,
    emissive: 0xffb830,
    emissiveIntensity: 1.6,
  });
  const jewel = new THREE.Mesh(jewelGeo, jewelMat);
  jewel.position.set(0, 0.12, 0.035);
  switchGroup.add(jewel);

  // Articulated brass toggle lever
  const leverPivot = new THREE.Group();
  leverPivot.position.set(0, -0.04, 0.03);
  const leverStemGeo = new THREE.CylinderGeometry(0.022, 0.028, 0.16, 12);
  leverStemGeo.rotateX(Math.PI / 2);
  leverStemGeo.translate(0, 0, 0.08);
  const leverStem = new THREE.Mesh(leverStemGeo, darkBrassMat);
  const leverKnobGeo = new THREE.SphereGeometry(0.042, 12, 12);
  const leverKnob = new THREE.Mesh(leverKnobGeo, brassMat);
  leverKnob.position.set(0, 0, 0.16);
  leverPivot.add(leverStem, leverKnob);
  switchGroup.add(leverPivot);

  tagInteractive(switchGroup, "light-switch");
  group.add(switchGroup);
  disposables.push(plateGeo, jewelGeo, jewelMat, leverStemGeo, leverKnobGeo);

  // =========================================================================
  // 7. ART DECO BRASS WALL SCONCES & OVERHEAD CHANDELIER (Controlled by Switch)
  // =========================================================================
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a8,
    emissive: 0xffb648,
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });
  disposables.push(bulbMat);

  const sconceBackGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.06, 16);
  sconceBackGeo.rotateX(Math.PI / 2);
  const sconceGlobeGeo = new THREE.SphereGeometry(0.14, 16, 14);
  disposables.push(sconceBackGeo, sconceGlobeGeo);

  const sconceLights: THREE.PointLight[] = [];
  const sconceSpots: Array<[number, number, number]> = [
    [-3.1, 2.55, -3.95],
    [3.1, 2.55, -3.95],
    [-3.7, 2.55, 2.4],
    [3.7, 2.55, 2.4],
  ];

  sconceSpots.forEach(([sx, sy, sz]) => {
    const sGroup = new THREE.Group();
    sGroup.position.set(sx, sy, sz);
    const back = new THREE.Mesh(sconceBackGeo, brassMat);
    const globe = new THREE.Mesh(sconceGlobeGeo, bulbMat);
    globe.position.set(0, 0.12, sz < 0 ? 0.14 : -0.14);
    sGroup.add(back, globe);
    group.add(sGroup);

    const light = new THREE.PointLight(0xffb454, 6.2, 11, 1.5);
    light.position.set(sx * 0.88, sy, sz * 0.88);
    group.add(light);
    sconceLights.push(light);
  });

  // Overhead Art Deco Brass Ring Chandelier
  const chandRingGeo = new THREE.TorusGeometry(0.95, 0.04, 12, 40);
  chandRingGeo.rotateX(Math.PI / 2);
  const chandRing = new THREE.Mesh(chandRingGeo, brassMat);
  chandRing.position.set(0, 3.65, 0.35);
  group.add(chandRing);
  disposables.push(chandRingGeo);

  const mainOverheadLight = new THREE.PointLight(0xffcc80, 9.0, 16, 1.4);
  mainOverheadLight.position.set(0, 3.5, 0.35);
  group.add(mainOverheadLight);

  const warmHemi = new THREE.HemisphereLight(0xffe1b0, 0x1a2838, 0.85);
  group.add(warmHemi);

  // =========================================================================
  // STATE & SMOOTH ANIMATIONS
  // =========================================================================
  let lightsOn = true;
  let lightFactor = 1.0;
  let redButtonPressed = false;
  let hoveredTarget: InteractiveTargetId | null = null;

  function setLightsOn(on: boolean) {
    lightsOn = on;
  }

  function setRedButtonPressed(pressed: boolean) {
    redButtonPressed = pressed;
  }

  function setHovered(target: InteractiveTargetId | null) {
    hoveredTarget = target;
  }

  function update(time: number, dt: number) {
    // Smoothly interpolate cabin lights when switch flips
    const targetFactor = lightsOn ? 1.0 : 0.0;
    lightFactor += (targetFactor - lightFactor) * Math.min(1, dt * 7.5);

    mainOverheadLight.intensity = 13.5 * lightFactor;
    warmHemi.intensity = 0.25 + 0.95 * lightFactor;
    for (const sl of sconceLights) {
      sl.intensity = 8.0 * lightFactor;
    }
    bulbMat.emissiveIntensity = 0.04 + 2.2 * lightFactor;

    // Hidden phosphorescent ceiling star-chart & floor guide ring glow brighter in Abyssal Mode!
    starDiscMat.opacity = 0.04 + (1 - lightFactor) * 0.62;
    floorGlowMat.opacity = 0.1 + (1 - lightFactor) * 0.55;

    // Light switch lever angle & jewel color
    const targetLeverX = lightsOn ? -0.52 : 0.52;
    leverPivot.rotation.x += (targetLeverX - leverPivot.rotation.x) * Math.min(1, dt * 14);
    jewelMat.emissive.setHex(lightsOn ? 0xffb830 : 0x3ef0e4);
    jewelMat.color.setHex(lightsOn ? 0xffd070 : 0x52f5e8);
    jewelMat.emissiveIntensity = hoveredTarget === "light-switch" ? 2.6 : 1.5;

    // Red button depression & enticing pulse
    const targetBtnY = redButtonPressed ? 0.042 : 0.088;
    redButtonCap.position.y += (targetBtnY - redButtonCap.position.y) * Math.min(1, dt * 15);
    const btnPulse = 0.85 + Math.sin(time * 3.4) * 0.35;
    const hoverBoost = hoveredTarget === "red-button" ? 0.8 : 0;
    redBtnMat.emissiveIntensity = redButtonPressed ? 2.4 : btnPulse + hoverBoost;
    redBtnLight.intensity = redButtonPressed ? 3.2 : 1.3 + Math.sin(time * 3.4) * 0.45 + hoverBoost;

    // Booking desk chart hover glow
    chartScreenMat.emissiveIntensity = hoveredTarget === "booking-desk" ? 1.55 : 0.9;
  }

  function dispose() {
    for (const d of disposables) {
      d.dispose();
    }
  }

  return {
    group,
    interactiveMeshes,
    setLightsOn,
    setRedButtonPressed,
    setHovered,
    update,
    dispose,
  };
}
