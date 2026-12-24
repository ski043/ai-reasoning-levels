import * as THREE from "three";
import {
  createBathymetricChartTexture,
  createBrushedBrassTexture,
  createCausticsTexture,
  createCompassFloorTexture,
  createHazardBezelTexture,
  createMahoganyTexture,
  createPlaqueTexture,
  createPressureGaugeTexture,
  createQuiltedVelvetTexture,
  createRivetedHullTexture,
  createWovenRugTexture,
} from "./textures";

export type InteractiveId =
  | "light-switch"
  | "red-button"
  | "booking-telegraph"
  | "hydrophone";

export interface InteractiveTarget {
  id: InteractiveId;
  label: string;
  hint: string;
  hitObject: THREE.Object3D;
  highlightMeshes: THREE.Mesh[];
}

export interface RoomInteriorHandle {
  group: THREE.Group;
  interactives: InteractiveTarget[];
  update: (
    time: number,
    dt: number,
    lightsFactor: number,
    eventTime: number | null,
    eventDuration: number,
    hoveredId: InteractiveId | null,
    soundEnabled: boolean
  ) => void;
  dispose: () => void;
}

export function createRoomInterior(): RoomInteriorHandle {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposables.push(t);
    return t;
  };

  // =========================================================================
  // PROCEDURAL TEXTURES & SHARED PBR MATERIALS
  // =========================================================================
  const mahoganyTex = createMahoganyTexture();
  trackTex(mahoganyTex.map);
  trackTex(mahoganyTex.bumpMap);

  const brassTex = createBrushedBrassTexture();
  trackTex(brassTex.map);
  trackTex(brassTex.bumpMap);

  const hullTex = createRivetedHullTexture();
  trackTex(hullTex.map);
  trackTex(hullTex.bumpMap);

  const floorTex = createCompassFloorTexture();
  trackTex(floorTex.map);
  trackTex(floorTex.bumpMap);

  const velvetTex = createQuiltedVelvetTexture();
  trackTex(velvetTex.map);
  trackTex(velvetTex.bumpMap);

  const rugTex = trackTex(createWovenRugTexture());
  const chartTex = trackTex(createBathymetricChartTexture());
  const hazardTex = trackTex(createHazardBezelTexture());
  const causticsTex = trackTex(createCausticsTexture());
  const suitePlaqueTex = trackTex(
    createPlaqueTexture("SUITE 44", "Bathysphere Conservatory • 3,840 m")
  );
  const switchPlaqueTex = trackTex(
    createPlaqueTexture("CABIN LAMPS", "Toggle Lighting")
  );
  const buttonPlaqueTex = trackTex(
    createPlaqueTexture("SONAR LURE", "Press For Depth Event")
  );
  const telegraphPlaqueTex = trackTex(
    createPlaqueTexture("CONCIERGE", "Book Suite 44")
  );
  const depthGaugeTex = trackTex(
    createPressureGaugeTexture("DEPTH", "METERS", ["0", "1k", "2k", "3k", "4k", "5k"])
  );
  const pressureGaugeTex = trackTex(
    createPressureGaugeTexture("HULL", "ATM", ["0", "100", "200", "300", "400", "500"])
  );

  const mahoganyMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: mahoganyTex.map,
      bumpMap: mahoganyTex.bumpMap,
      bumpScale: 0.015,
      roughness: 0.42,
      metalness: 0.08,
    })
  );

  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: brassTex.map,
      bumpMap: brassTex.bumpMap,
      bumpScale: 0.008,
      color: 0xe3be76,
      roughness: 0.28,
      metalness: 0.86,
    })
  );

  const darkBrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7c5f32,
      roughness: 0.42,
      metalness: 0.8,
    })
  );

  const hullMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: hullTex.map,
      bumpMap: hullTex.bumpMap,
      bumpScale: 0.028,
      roughness: 0.56,
      metalness: 0.45,
    })
  );

  const darkSteelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x101c26,
      roughness: 0.48,
      metalness: 0.65,
    })
  );

  const velvetTealMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: velvetTex.map,
      bumpMap: velvetTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.82,
      metalness: 0.05,
    })
  );

  const velvetSolidMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x12474f,
      roughness: 0.85,
      metalness: 0.04,
    })
  );

  const creamLinenMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xede5d4,
      roughness: 0.88,
      metalness: 0.02,
    })
  );

  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4a2618,
      roughness: 0.52,
      metalness: 0.08,
    })
  );

  // Dynamic emissive materials (modulated by lightsFactor)
  const warmGlassLampMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe4ad,
      emissive: 0xffb347,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0.05,
    })
  );

  const coveStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffd27d,
      emissive: 0xff9f38,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    })
  );

  const alertBeaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4a0c0c,
      emissive: 0xff2218,
      emissiveIntensity: 0.15,
      roughness: 0.25,
    })
  );

  // =========================================================================
  // 1. ARCHITECTURAL SHELL (FLOOR, WALLS, VAULTED CEILING, RIBS)
  // Dimensions: X in [-4.2, 4.2], Z in [-3.6, 4.0], Y in [0, 3.95]
  // =========================================================================
  // Compass-rose walnut parquet floor
  const floorGeo = trackGeo(new THREE.PlaneGeometry(8.6, 7.8));
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: floorTex.map,
      bumpMap: floorTex.bumpMap,
      bumpScale: 0.012,
      roughness: 0.36,
      metalness: 0.12,
    })
  );
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 0.2);
  floor.receiveShadow = true;
  group.add(floor);

  // Art Deco woven rug under the center-west bed & lounge transition
  const rugGeo = trackGeo(new THREE.PlaneGeometry(3.4, 2.5));
  const rugMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: rugTex,
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  const rug = new THREE.Mesh(rugGeo, rugMat);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-0.3, 0.008, -1.25);
  rug.receiveShadow = true;
  group.add(rug);

  // Side walls (West X=-4.2, East X=4.2) & South wall (Z=4.0)
  const sideWallGeo = trackGeo(new THREE.BoxGeometry(0.18, 4.6, 7.8));
  const westWall = new THREE.Mesh(sideWallGeo, hullMat);
  westWall.position.set(-4.29, 2.3, 0.2);
  westWall.receiveShadow = true;
  group.add(westWall);

  const eastWall = new THREE.Mesh(sideWallGeo, hullMat);
  eastWall.position.set(4.29, 2.3, 0.2);
  eastWall.receiveShadow = true;
  group.add(eastWall);

  const southWallGeo = trackGeo(new THREE.BoxGeometry(8.8, 5.6, 0.18));
  const southWall = new THREE.Mesh(southWallGeo, hullMat);
  southWall.position.set(0, 2.8, 4.09);
  southWall.receiveShadow = true;
  group.add(southWall);

  // Mahogany wainscoting along West, East, and South walls (y: 0..1.28)
  const sideWainscotGeo = trackGeo(new THREE.BoxGeometry(0.08, 1.25, 7.6));
  const westWainscot = new THREE.Mesh(sideWainscotGeo, mahoganyMat);
  westWainscot.position.set(-4.17, 0.625, 0.2);
  group.add(westWainscot);

  const eastWainscot = new THREE.Mesh(sideWainscotGeo, mahoganyMat);
  eastWainscot.position.set(4.17, 0.625, 0.2);
  group.add(eastWainscot);

  const southWainscotGeo = trackGeo(new THREE.BoxGeometry(8.4, 1.25, 0.08));
  const southWainscot = new THREE.Mesh(southWainscotGeo, mahoganyMat);
  southWainscot.position.set(0, 0.625, 3.97);
  group.add(southWainscot);

  // Brushed brass chair rails & baseboards
  const sideRailGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.055, 7.65));
  [-4.16, 4.16].forEach((x) => {
    const chairRail = new THREE.Mesh(sideRailGeo, brassMat);
    chairRail.position.set(x, 1.26, 0.2);
    group.add(chairRail);

    const baseboard = new THREE.Mesh(sideRailGeo, darkBrassMat);
    baseboard.position.set(x, 0.05, 0.2);
    group.add(baseboard);
  });

  const southRailGeo = trackGeo(new THREE.BoxGeometry(8.45, 0.055, 0.11));
  const southRail = new THREE.Mesh(southRailGeo, brassMat);
  southRail.position.set(0, 1.26, 3.96);
  group.add(southRail);

  // Vaulted submarine pressure-hull ceiling (curved arch completely sealed over the suite)
  const ceilGeo = trackGeo(
    new THREE.CylinderGeometry(4.38, 4.38, 8.2, 32, 1, true, -Math.PI * 0.42, Math.PI * 0.84)
  );
  ceilGeo.rotateZ(Math.PI / 2);
  ceilGeo.rotateY(Math.PI / 2);
  const ceilMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: hullTex.map,
      bumpMap: hullTex.bumpMap,
      bumpScale: 0.02,
      roughness: 0.55,
      metalness: 0.45,
      side: THREE.BackSide,
    })
  );
  const ceiling = new THREE.Mesh(ceilGeo, ceilMat);
  ceiling.position.set(0, 0.72, 0.2);
  group.add(ceiling);

  // 5 Arched structural steel & brass pressure-hull ribs spanning the suite
  const ribZPositions = [-3.42, -1.65, 0.18, 2.02, 3.82];
  const ribPillarGeo = trackGeo(new THREE.BoxGeometry(0.24, 3.6, 0.26));
  const ribTrimGeo = trackGeo(new THREE.BoxGeometry(0.06, 3.6, 0.3));
  const ribArchGeo = trackGeo(
    new THREE.TorusGeometry(4.24, 0.13, 10, 36, Math.PI * 0.78)
  );
  const ribBrassArchGeo = trackGeo(
    new THREE.TorusGeometry(4.12, 0.038, 8, 36, Math.PI * 0.78)
  );

  for (const rz of ribZPositions) {
    [-4.1, 4.1].forEach((rx) => {
      const pillar = new THREE.Mesh(ribPillarGeo, darkSteelMat);
      pillar.position.set(rx, 1.8, rz);
      group.add(pillar);

      const trim = new THREE.Mesh(ribTrimGeo, brassMat);
      trim.position.set(rx + (rx < 0 ? 0.12 : -0.12), 1.8, rz);
      group.add(trim);
    });

    const arch = new THREE.Mesh(ribArchGeo, darkSteelMat);
    arch.position.set(0, 0.74, rz);
    arch.rotation.z = Math.PI * 0.11;
    group.add(arch);

    const brassArch = new THREE.Mesh(ribBrassArchGeo, brassMat);
    brassArch.position.set(0, 0.74, rz);
    brassArch.rotation.z = Math.PI * 0.11;
    group.add(brassArch);
  }

  // Subtle warm amber upper cove light strips along West & East ribs
  const coveStripGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.05, 7.2));
  [-4.06, 4.06].forEach((x) => {
    const strip = new THREE.Mesh(coveStripGeo, coveStripMat);
    strip.position.set(x, 3.35, 0.2);
    group.add(strip);
  });

  // =========================================================================
  // 2. NORTH WALL & MASSIVE PANORAMIC BATHYSPHERE VIEWPORT (Z = -3.6)
  // Opening spans X: -2.85 .. +2.85, Y: 0.62 .. 3.25
  // =========================================================================
  // Left & Right bulkhead piers framing the viewport (tall enough to seal into vaulted ceiling)
  const pierGeo = trackGeo(new THREE.BoxGeometry(1.52, 5.4, 0.34));
  const leftPier = new THREE.Mesh(pierGeo, hullMat);
  leftPier.position.set(-3.58, 2.7, -3.64);
  group.add(leftPier);

  const rightPier = new THREE.Mesh(pierGeo, hullMat);
  rightPier.position.set(3.58, 2.7, -3.64);
  group.add(rightPier);

  // Lower sill wall & upper header beam sealed cleanly all the way up into the vaulted dome
  const sillWallGeo = trackGeo(new THREE.BoxGeometry(5.88, 0.68, 0.36));
  const sillWall = new THREE.Mesh(sillWallGeo, hullMat);
  sillWall.position.set(0, 0.34, -3.64);
  group.add(sillWall);

  const headerWallGeo = trackGeo(new THREE.BoxGeometry(5.88, 2.25, 0.36));
  const headerWall = new THREE.Mesh(headerWallGeo, hullMat);
  headerWall.position.set(0, 4.38, -3.64);
  group.add(headerWall);

  // Heavy bolted brushed-brass panoramic viewport casing
  const frameDepth = 0.44;
  const frameTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.96, 0.16, frameDepth)),
    brassMat
  );
  frameTop.position.set(0, 3.26, -3.64);
  group.add(frameTop);

  const frameBot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.96, 0.14, frameDepth + 0.08)),
    brassMat
  );
  frameBot.position.set(0, 0.64, -3.6);
  group.add(frameBot);

  const frameSideGeo = trackGeo(new THREE.BoxGeometry(0.16, 2.75, frameDepth));
  [-2.9, 2.9].forEach((fx) => {
    const side = new THREE.Mesh(frameSideGeo, brassMat);
    side.position.set(fx, 1.95, -3.64);
    group.add(side);
  });

  // Curved brass bathysphere mullions dividing the panoramic bay into 3 sweeping sections
  const mullionGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 2.66, 12));
  [-1.08, 1.08].forEach((mx) => {
    const m = new THREE.Mesh(mullionGeo, brassMat);
    m.position.set(mx, 1.95, -3.72);
    group.add(m);
  });
  const hMullionGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 5.75, 10));
  hMullionGeo.rotateZ(Math.PI / 2);
  const hMullion = new THREE.Mesh(hMullionGeo, darkBrassMat);
  hMullion.position.set(0, 2.62, -3.74);
  group.add(hMullion);

  // Decorative brass pressure bolts around the viewport perimeter (32 bolts)
  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.038, 0.042, 0.06, 6));
  boltGeo.rotateX(Math.PI / 2);
  for (let i = 0; i <= 10; i++) {
    const bx = -2.8 + i * 0.56;
    const bTop = new THREE.Mesh(boltGeo, darkBrassMat);
    bTop.position.set(bx, 3.26, -3.41);
    group.add(bTop);

    const bBot = new THREE.Mesh(boltGeo, darkBrassMat);
    bBot.position.set(bx, 0.64, -3.38);
    group.add(bBot);
  }
  for (let i = 1; i <= 4; i++) {
    const by = 0.64 + i * 0.52;
    [-2.9, 2.9].forEach((bx) => {
      const bSide = new THREE.Mesh(boltGeo, darkBrassMat);
      bSide.position.set(bx, by, -3.41);
      group.add(bSide);
    });
  }

  // Thick curved crystal-clear pressure glass with subtle Fresnel reflection shader
  const glassMat = trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uEventFlash: { value: 0 },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uEventFlash;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec2 vUv;
        void main() {
          float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPos))), 3.0);
          // Subtle cyan-glass edge vignette + clean crystal center
          float edge = smoothstep(0.38, 0.5, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)));
          vec3 col = mix(vec3(0.18, 0.65, 0.78), vec3(0.55, 0.96, 1.0), fresnel);
          col += vec3(0.25, 0.95, 1.0) * uEventFlash * 0.35;
          float alpha = 0.045 + fresnel * 0.18 + edge * 0.12 + uEventFlash * 0.08;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.42));
        }
      `,
    })
  );
  const glassPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(5.68, 2.58, 12, 6)),
    glassMat
  );
  glassPlane.position.set(0, 1.95, -3.76);
  group.add(glassPlane);

  // Built-in Plush Teal Velvet Window Seat Bench right beneath the panoramic viewport
  const benchBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.5, 0.44, 0.64)),
    mahoganyMat
  );
  benchBase.position.set(0, 0.22, -3.22);
  group.add(benchBase);

  const benchCushion = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.4, 0.12, 0.6)),
    velvetTealMat
  );
  benchCushion.position.set(0, 0.5, -3.22);
  group.add(benchCushion);

  // Brass throw pillows on window bench
  const throwPillowGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.32, 0.14));
  [-2.2, 2.2].forEach((px) => {
    const pillow = new THREE.Mesh(throwPillowGeo, leatherMat);
    pillow.position.set(px, 0.71, -3.36);
    pillow.rotation.set(-0.22, px < 0 ? 0.35 : -0.35, 0);
    group.add(pillow);
  });

  // =========================================================================
  // 3. OVERHEAD SUBMARINE DOME CHANDELIER & 4 BRASS WALL SCONCES
  // =========================================================================
  const chandelierGroup = new THREE.Group();
  chandelierGroup.position.set(0, 4.45, 0.15);
  group.add(chandelierGroup);

  const chanRod = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.68, 12)),
    brassMat
  );
  chanRod.position.y = 0.34;
  chandelierGroup.add(chanRod);

  const chanRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.68, 0.055, 12, 32)),
    brassMat
  );
  chanRing.rotation.x = Math.PI / 2;
  chandelierGroup.add(chanRing);

  const chanDome = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.56, 22, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5)),
    warmGlassLampMat
  );
  chanDome.position.y = 0.05;
  chandelierGroup.add(chanDome);

  // Red emergency marine alert beacons mounted on upper North corners (pulse during Red Button!)
  const beaconGeo = trackGeo(new THREE.SphereGeometry(0.085, 14, 12));
  [-2.95, 2.95].forEach((bx) => {
    const housing = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 12)),
      darkBrassMat
    );
    housing.rotation.x = Math.PI / 2;
    housing.position.set(bx, 3.45, -3.44);
    group.add(housing);

    const bulb = new THREE.Mesh(beaconGeo, alertBeaconMat);
    bulb.position.set(bx, 3.45, -3.39);
    group.add(bulb);
  });

  // 4 Warm Art Deco Brass Wall Sconces
  const sconceCoords = [
    { x: -4.12, y: 2.28, z: -0.9, rotY: Math.PI / 2 },
    { x: -4.12, y: 2.28, z: 2.35, rotY: Math.PI / 2 },
    { x: 4.12, y: 2.28, z: -0.9, rotY: -Math.PI / 2 },
    { x: 4.12, y: 2.28, z: 2.35, rotY: -Math.PI / 2 },
  ];
  const sconcePlateGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 14));
  sconcePlateGeo.rotateX(Math.PI / 2);
  const sconceShadeGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.085, 0.28, 14));

  for (const sc of sconceCoords) {
    const sg = new THREE.Group();
    sg.position.set(sc.x, sc.y, sc.z);
    sg.rotation.y = sc.rotY;

    const plate = new THREE.Mesh(sconcePlateGeo, brassMat);
    sg.add(plate);

    const arm = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.04, 0.04, 0.18)),
      brassMat
    );
    arm.position.set(0, 0, 0.09);
    sg.add(arm);

    const shade = new THREE.Mesh(sconceShadeGeo, warmGlassLampMat);
    shade.position.set(0, 0.08, 0.17);
    sg.add(shade);

    group.add(sg);
  }

  // =========================================================================
  // 4. WORKING BULKHEAD BRASS PRESSURE & DEPTH GAUGES (Live Needles!)
  // =========================================================================
  const gaugeNeedles: Array<{ needle: THREE.Object3D; baseAngle: number }> = [];

  const addBulkheadGauge = (
    x: number,
    y: number,
    z: number,
    tex: THREE.Texture,
    baseAngle: number
  ) => {
    const gg = new THREE.Group();
    gg.position.set(x, y, z);

    const bezel = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.24, 0.26, 0.09, 24)),
      brassMat
    );
    bezel.rotation.x = Math.PI / 2;
    gg.add(bezel);

    const face = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.21, 24)),
      trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 }))
    );
    face.position.z = 0.048;
    gg.add(face);

    const needlePivot = new THREE.Group();
    needlePivot.position.z = 0.056;
    const needleMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.014, 0.15, 0.008)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x991818, roughness: 0.3 }))
    );
    needleMesh.position.y = 0.055;
    needlePivot.add(needleMesh);
    needlePivot.rotation.z = baseAngle;
    gg.add(needlePivot);

    const cap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 12)),
      darkBrassMat
    );
    cap.rotation.x = Math.PI / 2;
    cap.position.z = 0.06;
    gg.add(cap);

    group.add(gg);
    gaugeNeedles.push({ needle: needlePivot, baseAngle });
  };

  addBulkheadGauge(-3.48, 2.38, -3.45, depthGaugeTex, -1.08);
  addBulkheadGauge(3.48, 2.38, -3.45, pressureGaugeTex, -1.16);

  // =========================================================================
  // 5. INTERACTIVE #1: BRASS MARINE LIGHT SWITCH (North-West Pier)
  // =========================================================================
  const switchGroup = new THREE.Group();
  switchGroup.position.set(-3.48, 1.48, -3.44);
  group.add(switchGroup);

  const switchPlateMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: brassTex.map,
      color: 0xe8c47a,
      roughness: 0.24,
      metalness: 0.88,
      emissive: 0x000000,
    })
  );
  const switchPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.42, 0.045)),
    switchPlateMat
  );
  switchGroup.add(switchPlate);

  // Engraved brass plaque right above the switch
  const switchLabelMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.38, 0.12)),
    trackMat(new THREE.MeshStandardMaterial({ map: switchPlaqueTex, roughness: 0.35, metalness: 0.65 }))
  );
  switchLabelMesh.position.set(0, 0.3, 0.01);
  switchGroup.add(switchLabelMesh);

  // Jewel pilot indicator lamp on top of the switch plate (glows amber ON, cyan OFF)
  const switchPilotMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffd26a,
      emissive: 0xffae2b,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    })
  );
  const switchPilot = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.026, 12, 10)),
    switchPilotMat
  );
  switchPilot.position.set(0, 0.12, 0.028);
  switchGroup.add(switchPilot);

  // Toggle lever pivot (rotates smoothly between UP = ON and DOWN = OFF)
  const switchLeverPivot = new THREE.Group();
  switchLeverPivot.position.set(0, -0.02, 0.025);
  switchGroup.add(switchLeverPivot);

  const leverShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.016, 0.022, 0.15, 10)),
    brassMat
  );
  leverShaft.rotation.x = Math.PI / 2;
  leverShaft.position.z = 0.07;
  switchLeverPivot.add(leverShaft);

  const leverTip = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.03, 12, 10)),
    brassMat
  );
  leverTip.position.z = 0.145;
  switchLeverPivot.add(leverTip);

  // Generous invisible raycast hitbox for effortless clicking
  const switchHitbox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.46, 0.62, 0.24)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  switchHitbox.position.set(0, 0.06, 0.08);
  switchGroup.add(switchHitbox);

  // =========================================================================
  // 6. INTERACTIVE #2: BIG RED BUTTON PEDESTAL CONSOLE (North-East Bay)
  // =========================================================================
  const pedestalGroup = new THREE.Group();
  pedestalGroup.position.set(2.28, 0, -2.28);
  pedestalGroup.rotation.y = -0.58; // Angled invitingly toward center of suite
  group.add(pedestalGroup);

  // Stepped cast-iron & brass base
  const pedBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.32, 0.38, 0.14, 18)),
    darkSteelMat
  );
  pedBase.position.y = 0.07;
  pedestalGroup.add(pedBase);

  const pedTrimRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.31, 0.025, 10, 24)),
    brassMat
  );
  pedTrimRing.rotation.x = Math.PI / 2;
  pedTrimRing.position.y = 0.14;
  pedestalGroup.add(pedTrimRing);

  // Fluted steel column
  const pedCol = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.14, 0.19, 0.84, 16)),
    darkSteelMat
  );
  pedCol.position.y = 0.56;
  pedestalGroup.add(pedCol);

  // Brass mid-collar
  const pedCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.175, 0.175, 0.07, 16)),
    brassMat
  );
  pedCollar.position.y = 0.64;
  pedestalGroup.add(pedCollar);

  // Angled Control Console Head
  const consoleHead = new THREE.Group();
  consoleHead.position.set(0, 1.02, 0);
  consoleHead.rotation.x = 0.32; // Tilted toward the guest!
  pedestalGroup.add(consoleHead);

  const consoleBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.62, 0.18, 0.54)),
    darkSteelMat
  );
  consoleHead.add(consoleBody);

  const consoleBrassRim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.65, 0.035, 0.57)),
    brassMat
  );
  consoleBrassRim.position.y = 0.088;
  consoleHead.add(consoleBrassRim);

  // Hazard-striped circular brass collar housing the Red Button
  const hazardCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.185, 0.21, 0.075, 24)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: hazardTex,
        roughness: 0.38,
        metalness: 0.5,
      })
    )
  );
  hazardCollar.position.set(0, 0.125, 0.02);
  consoleHead.add(hazardCollar);

  // THE GLOSSY DOMED BIG RED BUTTON!
  const redButtonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe61c1c,
      emissive: 0xc90e0e,
      emissiveIntensity: 0.85,
      roughness: 0.16,
      metalness: 0.12,
    })
  );
  const redButtonCap = new THREE.Group();
  redButtonCap.position.set(0, 0.165, 0.02);
  consoleHead.add(redButtonCap);

  const buttonCylinder = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.142, 0.148, 0.065, 24)),
    redButtonMat
  );
  redButtonCap.add(buttonCylinder);

  const buttonDome = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.142, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.45)),
    redButtonMat
  );
  buttonDome.position.y = 0.026;
  redButtonCap.add(buttonDome);

  // Subtle red glow point light emanating from the button
  const redButtonLight = new THREE.PointLight(0xff2a20, 0.9, 2.2, 1.8);
  redButtonLight.position.set(0, 0.32, 0.02);
  consoleHead.add(redButtonLight);

  // Engraved plaque on the front edge of the pedestal console
  const buttonPlaque = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.46, 0.13)),
    trackMat(new THREE.MeshStandardMaterial({ map: buttonPlaqueTex, roughness: 0.35, metalness: 0.6 }))
  );
  buttonPlaque.position.set(0, 0.005, 0.275);
  consoleHead.add(buttonPlaque);

  // Generous invisible hitbox around the Red Button console head
  const redButtonHitbox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.76, 0.48, 0.68)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  redButtonHitbox.position.set(0, 0.16, 0.02);
  consoleHead.add(redButtonHitbox);

  // =========================================================================
  // 7. LUXURY MAHOGANY & QUILTED VELVET PLATFORM BED (West Side)
  // =========================================================================
  const bedGroup = new THREE.Group();
  bedGroup.position.set(-2.78, 0, 0.95);
  group.add(bedGroup);

  // Elevated mahogany platform base
  const bedBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.38, 0.34, 2.08)),
    mahoganyMat
  );
  bedBase.position.set(0, 0.17, 0);
  bedBase.castShadow = true;
  bedBase.receiveShadow = true;
  bedGroup.add(bedBase);

  // Warm amber under-bed cove strip
  const underBedGlow = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.42, 0.035, 2.12)),
    coveStripMat
  );
  underBedGlow.position.set(0, 0.04, 0);
  bedGroup.add(underBedGlow);

  // Fluted mahogany & brass headboard flush against West wall
  const headboard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 1.52, 2.18)),
    mahoganyMat
  );
  headboard.position.set(-1.26, 0.92, 0);
  bedGroup.add(headboard);

  // Vertical brass inlay slats on headboard
  const slatGeo = trackGeo(new THREE.BoxGeometry(0.03, 1.28, 0.03));
  for (let i = -4; i <= 4; i++) {
    const slat = new THREE.Mesh(slatGeo, brassMat);
    slat.position.set(-1.18, 0.92, i * 0.22);
    bedGroup.add(slat);
  }
  const hbTopTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.18, 0.055, 2.22)),
    brassMat
  );
  hbTopTrim.position.set(-1.26, 1.69, 0);
  bedGroup.add(hbTopTrim);

  // Mattress & crisp cream linen sheet
  const mattress = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.18, 0.28, 1.92)),
    creamLinenMat
  );
  mattress.position.set(0.04, 0.48, 0);
  bedGroup.add(mattress);

  // Plush quilted emerald-teal velvet duvet folded neatly across lower 72%
  const duvet = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.62, 0.31, 1.98)),
    velvetTealMat
  );
  duvet.position.set(0.35, 0.495, 0);
  bedGroup.add(duvet);

  // Brass-piped velvet foot throw
  const footThrow = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.46, 0.33, 2.02)),
    leatherMat
  );
  footThrow.position.set(0.86, 0.5, 0);
  bedGroup.add(footThrow);

  // 4 Sculpted plump pillows + central bolster
  const pillowGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.16, 0.72));
  [-0.46, 0.46].forEach((pz) => {
    const pBack = new THREE.Mesh(pillowGeo, creamLinenMat);
    pBack.position.set(-0.92, 0.72, pz);
    pBack.rotation.z = -0.34;
    bedGroup.add(pBack);

    const pFront = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.3, 0.14, 0.58)),
      velvetSolidMat
    );
    pFront.position.set(-0.68, 0.69, pz);
    pFront.rotation.z = -0.22;
    bedGroup.add(pFront);
  });

  // Bedside Mahogany Nightstand + Glowing Bioluminescent Jellyfish Specimen Cylinder Lamp!
  const nightstand = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.56, 0.62, 0.56)),
    mahoganyMat
  );
  nightstand.position.set(-3.72, 0.31, -0.58);
  group.add(nightstand);

  const nsTopTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.58, 0.03, 0.58)),
    brassMat
  );
  nsTopTrim.position.set(-3.72, 0.625, -0.58);
  group.add(nsTopTrim);

  // Illuminated Bioluminescent Specimen Lamp (stays softly glowing even when Cabin Lamps are OFF!)
  const specimenGroup = new THREE.Group();
  specimenGroup.position.set(-3.72, 0.64, -0.58);
  group.add(specimenGroup);

  const specBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 0.06, 18)),
    brassMat
  );
  specBase.position.y = 0.03;
  specimenGroup.add(specBase);

  const specGlass = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 0.42, 18)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3ef0ff,
        emissive: 0x0e6e7d,
        emissiveIntensity: 0.75,
        transparent: true,
        opacity: 0.36,
        roughness: 0.1,
      })
    )
  );
  specGlass.position.y = 0.27;
  specimenGroup.add(specGlass);

  const specCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 18)),
    brassMat
  );
  specCap.position.y = 0.5;
  specimenGroup.add(specCap);

  // Tiny floating glowing specimen orbs inside the cylinder
  const specimenOrbs: Array<{ mesh: THREE.Mesh; phase: number; baseY: number }> = [];
  const orbGeo = trackGeo(new THREE.SphereGeometry(0.026, 10, 8));
  const orbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x62fff5 }));
  for (let i = 0; i < 5; i++) {
    const orb = new THREE.Mesh(orbGeo, orbMat);
    const baseY = 0.14 + i * 0.068;
    orb.position.set(Math.sin(i * 2.1) * 0.045, baseY, Math.cos(i * 2.1) * 0.045);
    specimenGroup.add(orb);
    specimenOrbs.push({ mesh: orb, phase: i * 1.4, baseY });
  }

  const specimenLight = new THREE.PointLight(0x2cf2ff, 1.35, 3.8, 1.6);
  specimenLight.position.set(-3.72, 0.96, -0.58);
  group.add(specimenLight);

  // =========================================================================
  // 8. CAPTAIN'S OBSERVATION DESK & INTERACTIVE #3: CONCIERGE TELEGRAPH (East)
  // =========================================================================
  const deskGroup = new THREE.Group();
  deskGroup.position.set(3.42, 0, 0.75);
  group.add(deskGroup);

  // Mahogany desktop & twin pedestal cabinets
  const deskTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.12, 0.06, 2.25)),
    mahoganyMat
  );
  deskTop.position.set(0, 0.76, 0);
  deskGroup.add(deskTop);

  const deskBrassEdge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.14, 0.02, 2.27)),
    brassMat
  );
  deskBrassEdge.position.set(0, 0.79, 0);
  deskGroup.add(deskBrassEdge);

  [-0.86, 0.86].forEach((dz) => {
    const cab = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.95, 0.74, 0.46)),
      mahoganyMat
    );
    cab.position.set(0.05, 0.37, dz);
    deskGroup.add(cab);
  });

  // Backlit Mariana Trench Bathymetric Chart angled on the desk
  const chartFrame = new THREE.Group();
  chartFrame.position.set(0.24, 1.08, 0.25);
  chartFrame.rotation.y = -Math.PI / 2;
  chartFrame.rotation.x = -0.35;
  deskGroup.add(chartFrame);

  const chartBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.96, 0.68, 0.04)),
    brassMat
  );
  chartFrame.add(chartBack);

  const chartFace = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.88, 0.6)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: chartTex,
        emissiveMap: chartTex,
        emissive: 0x80e8ff,
        emissiveIntensity: 0.65,
        roughness: 0.3,
      })
    )
  );
  chartFace.position.z = 0.024;
  chartFrame.add(chartFace);

  // Sculpted Brass Banker's / Nautilus Desk Lamp
  const deskLampGroup = new THREE.Group();
  deskLampGroup.position.set(0.18, 0.8, 0.92);
  deskGroup.add(deskLampGroup);

  const dlBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.04, 16)),
    brassMat
  );
  deskLampGroup.add(dlBase);
  const dlStem = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.018, 0.022, 0.38, 10)),
    brassMat
  );
  dlStem.position.y = 0.2;
  deskLampGroup.add(dlStem);
  const dlShade = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.09, 0.16, 0.14, 16)),
    warmGlassLampMat
  );
  dlShade.position.set(-0.06, 0.39, 0);
  dlShade.rotation.z = 0.35;
  deskLampGroup.add(dlShade);

  // INTERACTIVE #3: BRASS CONCIERGE TELEGRAPH / BOOKING TERMINAL
  const telegraphGroup = new THREE.Group();
  telegraphGroup.position.set(-0.14, 0.8, -0.68);
  telegraphGroup.rotation.y = -Math.PI / 2 - 0.28;
  deskGroup.add(telegraphGroup);

  const teleBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.36, 0.07, 0.28)),
    darkSteelMat
  );
  teleBase.position.y = 0.035;
  telegraphGroup.add(teleBase);

  const teleDrumMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: brassTex.map,
      color: 0xe6c377,
      roughness: 0.25,
      metalness: 0.85,
      emissive: 0x000000,
    })
  );
  const teleDrum = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 20)),
    teleDrumMat
  );
  teleDrum.rotation.x = Math.PI / 2;
  teleDrum.position.set(0, 0.24, 0);
  telegraphGroup.add(teleDrum);

  const teleStem = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.035, 0.05, 0.16, 12)),
    brassMat
  );
  teleStem.position.set(0, 0.12, 0);
  telegraphGroup.add(teleStem);

  const teleDial = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.118, 20)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4df5e8,
        emissive: 0x20c8c0,
        emissiveIntensity: 1.15,
        roughness: 0.2,
      })
    )
  );
  teleDial.position.set(0, 0.24, 0.053);
  telegraphGroup.add(teleDial);

  const telePlaque = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.34, 0.1)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: telegraphPlaqueTex,
        roughness: 0.35,
        metalness: 0.6,
      })
    )
  );
  telePlaque.position.set(0, 0.04, 0.145);
  telegraphGroup.add(telePlaque);

  const teleHandle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 8)),
    brassMat
  );
  teleHandle.position.set(0.14, 0.33, 0);
  teleHandle.rotation.z = -0.5;
  telegraphGroup.add(teleHandle);

  const telegraphHitbox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.54, 0.54, 0.48)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  telegraphHitbox.position.set(0, 0.24, 0);
  telegraphGroup.add(telegraphHitbox);

  // Tufted Leather Captain's Chair tucked beside the desk
  const chairGroup = new THREE.Group();
  chairGroup.position.set(2.38, 0, 0.85);
  chairGroup.rotation.y = 1.25;
  group.add(chairGroup);

  const chairSeat = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.31, 0.29, 0.1, 18)),
    leatherMat
  );
  chairSeat.position.y = 0.48;
  chairGroup.add(chairSeat);

  const chairBack = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.32, 0.31, 0.44, 18, 1, true, -Math.PI * 0.65, Math.PI * 1.3)),
    leatherMat
  );
  chairBack.material = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4a2618,
      roughness: 0.52,
      side: THREE.DoubleSide,
    })
  );
  chairBack.position.y = 0.72;
  chairBack.rotation.y = Math.PI;
  chairGroup.add(chairBack);

  const chairPost = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.04, 0.05, 0.42, 10)),
    brassMat
  );
  chairPost.position.y = 0.23;
  chairGroup.add(chairPost);

  const chairFoot = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.28, 0.3, 0.04, 16)),
    darkBrassMat
  );
  chairFoot.position.y = 0.02;
  chairGroup.add(chairFoot);

  // =========================================================================
  // 9. VIEWPORT LOUNGE ARMCHAIR, SIDE TABLE & BRASS TELESCOPE
  // =========================================================================
  // Art Deco Scalloped Velvet Lounge Armchair facing the ocean window
  const loungeGroup = new THREE.Group();
  loungeGroup.position.set(-0.62, 0, -1.25);
  loungeGroup.rotation.y = Math.PI + 0.22; // Facing North-West toward the viewport
  group.add(loungeGroup);

  const lSeat = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.44, 0.4, 0.2, 20)),
    velvetSolidMat
  );
  lSeat.position.y = 0.38;
  loungeGroup.add(lSeat);

  const lBack = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.46, 0.44, 0.56, 20, 1, true, -Math.PI * 0.65, Math.PI * 1.3)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x12474f,
        roughness: 0.85,
        side: THREE.DoubleSide,
      })
    )
  );
  lBack.position.y = 0.68;
  lBack.rotation.y = Math.PI;
  loungeGroup.add(lBack);

  // Brass splayed legs
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.02, 0.015, 0.32, 8)),
      brassMat
    );
    leg.position.set(Math.cos(a) * 0.32, 0.16, Math.sin(a) * 0.32);
    loungeGroup.add(leg);
  }

  // Round Brass Cocktail Side Table + Porcelain Teacup
  const sideTableGroup = new THREE.Group();
  sideTableGroup.position.set(0.32, 0, -1.35);
  group.add(sideTableGroup);

  const stTop = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.3, 0.3, 0.035, 22)),
    mahoganyMat
  );
  stTop.position.y = 0.58;
  sideTableGroup.add(stTop);

  const stRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.3, 0.018, 8, 26)),
    brassMat
  );
  stRim.rotation.x = Math.PI / 2;
  stRim.position.y = 0.585;
  sideTableGroup.add(stRim);

  const stStem = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.03, 0.04, 0.56, 12)),
    brassMat
  );
  stStem.position.y = 0.28;
  sideTableGroup.add(stStem);

  const stBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.2, 0.22, 0.04, 18)),
    darkBrassMat
  );
  stBase.position.y = 0.02;
  sideTableGroup.add(stBase);

  // Porcelain teacup
  const cup = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.042, 0.032, 0.06, 14)),
    creamLinenMat
  );
  cup.position.set(-0.06, 0.63, 0.04);
  sideTableGroup.add(cup);

  // Standing Brass Marine Telescope on Mahogany Tripod (left of viewport)
  const scopeGroup = new THREE.Group();
  scopeGroup.position.set(-2.05, 0, -2.42);
  scopeGroup.rotation.y = 0.25;
  group.add(scopeGroup);

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.018, 0.012, 1.32, 8)),
      mahoganyMat
    );
    leg.position.set(Math.cos(a) * 0.22, 0.62, Math.sin(a) * 0.22);
    leg.rotation.z = Math.cos(a) * 0.26;
    leg.rotation.x = -Math.sin(a) * 0.26;
    scopeGroup.add(leg);
  }
  const scopeTube = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.048, 0.072, 0.92, 16)),
    brassMat
  );
  scopeTube.rotation.x = Math.PI / 2 - 0.14;
  scopeTube.position.set(0, 1.3, -0.05);
  scopeGroup.add(scopeTube);

  // =========================================================================
  // 10. INTERACTIVE #4: BRASS HYDROPHONE GRAMOPHONE (East Credenza)
  // =========================================================================
  const credenzaGroup = new THREE.Group();
  credenzaGroup.position.set(3.55, 0, -1.25);
  group.add(credenzaGroup);

  const credBody = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.68, 0.78, 1.15)),
    mahoganyMat
  );
  credBody.position.y = 0.39;
  credenzaGroup.add(credBody);

  const credTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.72, 0.04, 1.2)),
    brassMat
  );
  credTop.position.y = 0.79;
  credenzaGroup.add(credTop);

  const hydroGroup = new THREE.Group();
  hydroGroup.position.set(0, 0.81, 0);
  hydroGroup.rotation.y = -Math.PI / 2;
  credenzaGroup.add(hydroGroup);

  const gramBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.38, 0.14, 0.38)),
    mahoganyMat
  );
  gramBox.position.y = 0.07;
  hydroGroup.add(gramBox);

  const vinylDisc = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.015, 22)),
    darkSteelMat
  );
  vinylDisc.position.y = 0.15;
  hydroGroup.add(vinylDisc);

  const vinylLabel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.048, 0.048, 0.018, 16)),
    brassMat
  );
  vinylLabel.position.y = 0.152;
  hydroGroup.add(vinylLabel);

  const hornMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: brassTex.map,
      color: 0xecc97f,
      roughness: 0.22,
      metalness: 0.88,
      side: THREE.DoubleSide,
      emissive: 0x000000,
    })
  );
  const hornNeck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.025, 0.04, 0.26, 12)),
    hornMat
  );
  hornNeck.position.set(-0.11, 0.25, -0.08);
  hornNeck.rotation.z = -0.35;
  hydroGroup.add(hornNeck);

  const hornBell = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.2, 0.34, 22, 1, true)),
    hornMat
  );
  hornBell.position.set(0.02, 0.42, 0.04);
  hornBell.rotation.x = Math.PI / 2 - 0.35;
  hornBell.rotation.z = -0.25;
  hydroGroup.add(hornBell);

  const hydroHitbox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.56, 0.65, 0.56)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  hydroHitbox.position.set(0, 0.3, 0);
  hydroGroup.add(hydroHitbox);

  // =========================================================================
  // 11. SOUTH AIRLOCK ENTRY DOOR, PLAQUE & DIVING HELMET CURIO SHELVES
  // =========================================================================
  const doorGroup = new THREE.Group();
  doorGroup.position.set(0, 1.38, 3.92);
  group.add(doorGroup);

  const doorRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.12, 0.1, 14, 36)),
    brassMat
  );
  doorGroup.add(doorRing);

  const doorDisc = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.08, 1.08, 0.08, 32)),
    darkSteelMat
  );
  doorDisc.rotation.x = Math.PI / 2;
  doorGroup.add(doorDisc);

  // 6-spoke submarine hatch wheel
  const wheelOuter = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.32, 0.032, 10, 24)),
    brassMat
  );
  wheelOuter.position.z = -0.14;
  doorGroup.add(wheelOuter);

  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.62, 8)),
      brassMat
    );
    spoke.position.z = -0.14;
    spoke.rotation.z = (i * Math.PI) / 3;
    doorGroup.add(spoke);
  }

  // Suite 44 Engraved Brass Plaque above the Airlock Door
  const suitePlaque = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.38, 0.42)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: suitePlaqueTex,
        roughness: 0.32,
        metalness: 0.65,
      })
    )
  );
  suitePlaque.position.set(0, 2.86, 3.92);
  suitePlaque.rotation.y = Math.PI;
  group.add(suitePlaque);

  // Antique Brass Deep-Sea Diving Helmet Display Pedestal (South-East corner)
  const helmetDisplay = new THREE.Group();
  helmetDisplay.position.set(2.55, 0, 3.42);
  group.add(helmetDisplay);

  const hStand = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.58, 1.02, 0.58)),
    mahoganyMat
  );
  hStand.position.y = 0.51;
  helmetDisplay.add(hStand);

  const hCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.22, 0.28, 0.12, 18)),
    darkBrassMat
  );
  hCollar.position.y = 1.08;
  helmetDisplay.add(hCollar);

  const hSphere = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.22, 20, 16)),
    brassMat
  );
  hSphere.position.y = 1.3;
  helmetDisplay.add(hSphere);

  // Helmet circular front porthole grill
  const hPort = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.088, 0.018, 10, 18)),
    darkBrassMat
  );
  hPort.position.set(0, 1.3, -0.21);
  helmetDisplay.add(hPort);

  const hGlass = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.08, 16)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x389bb0,
        roughness: 0.1,
        metalness: 0.5,
      })
    )
  );
  hGlass.position.set(0, 1.3, -0.205);
  hGlass.rotation.y = Math.PI;
  helmetDisplay.add(hGlass);

  // =========================================================================
  // 12. INTERIOR LIGHTING SYSTEM & ANIMATED UNDERWATER CAUSTICS OVERLAY
  // =========================================================================
  // Soft ambient & ocean bounce fill
  const ambientLight = new THREE.HemisphereLight(0x8bc9dc, 0x1b1815, 0.48);
  group.add(ambientLight);

  // Warm cabin ceiling chandelier light
  const mainWarmLight = new THREE.PointLight(0xffcb82, 16, 14, 1.35);
  mainWarmLight.position.set(0, 3.35, 0.15);
  mainWarmLight.castShadow = true;
  mainWarmLight.shadow.mapSize.set(1024, 1024);
  mainWarmLight.shadow.bias = -0.001;
  group.add(mainWarmLight);

  // Bedside & Desk warm accent lights
  const bedWarmLight = new THREE.PointLight(0xffb566, 6.5, 8.5, 1.5);
  bedWarmLight.position.set(-3.1, 2.25, 0.8);
  group.add(bedWarmLight);

  const deskWarmLight = new THREE.PointLight(0xffc278, 7.2, 8.5, 1.5);
  deskWarmLight.position.set(2.85, 2.15, 0.7);
  group.add(deskWarmLight);

  // Cool cyan ocean bounce light entering through the panoramic viewport
  const windowOceanLight = new THREE.PointLight(0x28d6f0, 7.5, 13.5, 1.35);
  windowOceanLight.position.set(0, 2.05, -2.85);
  group.add(windowOceanLight);

  // Red Alert Cabin Beacon Light (only illuminates during Red Button event!)
  const alertLight = new THREE.PointLight(0xff261b, 0, 12, 1.4);
  alertLight.position.set(0, 3.15, -2.2);
  group.add(alertLight);

  // Animated Underwater Caustics Overlay gently shimmering on the floor (dramatic when lights OFF!)
  const causticsMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: causticsTex,
      color: 0x3ef0ff,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const causticsOverlay = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(8.2, 6.4)),
    causticsMat
  );
  causticsOverlay.rotation.x = -Math.PI / 2;
  causticsOverlay.position.set(0, 0.014, -0.35);
  group.add(causticsOverlay);

  // =========================================================================
  // INTERACTIVE TARGET REGISTRY
  // =========================================================================
  const interactives: InteractiveTarget[] = [
    {
      id: "light-switch",
      label: "Brass cabin light switch",
      hint: "Click to toggle cabin lights",
      hitObject: switchHitbox,
      highlightMeshes: [switchPlate],
    },
    {
      id: "red-button",
      label: "Red sonar lure button",
      hint: "Click to trigger deep-sea surprise",
      hitObject: redButtonHitbox,
      highlightMeshes: [buttonCylinder, buttonDome],
    },
    {
      id: "booking-telegraph",
      label: "Concierge room telegraph",
      hint: "Click to view availability & book Suite 44",
      hitObject: telegraphHitbox,
      highlightMeshes: [teleDrum],
    },
    {
      id: "hydrophone",
      label: "Abyssal hydrophone gramophone",
      hint: "Click to toggle ocean soundscape",
      hitObject: hydroHitbox,
      highlightMeshes: [hornBell],
    },
  ];

  // =========================================================================
  // PER-FRAME ANIMATION UPDATE
  // =========================================================================
  let currentLeverAngle = -0.52; // UP = ON
  let currentButtonDepth = 0;

  const update = (
    time: number,
    dt: number,
    lightsFactor: number,
    eventTime: number | null,
    eventDuration: number,
    hoveredId: InteractiveId | null,
    soundEnabled: boolean
  ) => {
    const darkBoost = 1.0 - lightsFactor;
    const isEventActive = eventTime !== null && eventTime <= eventDuration;
    const eventPhase = isEventActive ? eventTime / eventDuration : 0;
    const eventPulse = isEventActive ? Math.sin(eventPhase * Math.PI) : 0;

    // 1) Smooth cabin lighting transition (Warm Sanctuary <-> Abyssal Bioluminescence)
    mainWarmLight.intensity = lightsFactor * 16.5;
    bedWarmLight.intensity = lightsFactor * 6.8;
    deskWarmLight.intensity = lightsFactor * 7.5;
    ambientLight.intensity = 0.24 + lightsFactor * 0.34;
    ambientLight.color.setHex(lightsFactor > 0.5 ? 0x9cd0e0 : 0x38c2e8);

    warmGlassLampMat.emissiveIntensity = 0.04 + lightsFactor * 2.25;
    coveStripMat.emissiveIntensity = 0.06 + lightsFactor * 1.45;

    // Ocean bounce light + floor caustics intensify dramatically when lights are OFF or Leviathan passes!
    windowOceanLight.intensity =
      6.2 + darkBoost * 8.5 + Math.sin(time * 1.7) * 0.8 + eventPulse * 14.0;
    causticsTex.offset.x = (time * 0.032) % 1;
    causticsTex.offset.y = (time * 0.024 + Math.sin(time * 0.4) * 0.04) % 1;
    causticsMat.opacity = 0.08 + darkBoost * 0.28 + eventPulse * 0.22;

    // Glass flash during sonar burst
    glassMat.uniforms.uEventFlash.value =
      isEventActive && eventPhase < 0.22
        ? Math.sin((eventPhase / 0.22) * Math.PI)
        : 0;

    // 2) Animate brass light switch lever & jewel pilot lamp
    const targetLeverAngle = lightsFactor > 0.5 ? -0.55 : 0.55;
    currentLeverAngle += (targetLeverAngle - currentLeverAngle) * Math.min(1, dt * 14);
    switchLeverPivot.rotation.x = currentLeverAngle;

    if (lightsFactor > 0.5) {
      switchPilotMat.color.setHex(0xffd26a);
      switchPilotMat.emissive.setHex(0xffa824);
      switchPilotMat.emissiveIntensity = 2.2;
    } else {
      switchPilotMat.color.setHex(0x4bf8ff);
      switchPilotMat.emissive.setHex(0x16d2e8);
      switchPilotMat.emissiveIntensity = 2.6;
    }

    // 3) Animate Big Red Button depression, pulse glow & marine alert beacons
    const targetDepth = isEventActive ? -0.042 : 0;
    currentButtonDepth += (targetDepth - currentButtonDepth) * Math.min(1, dt * 16);
    redButtonCap.position.y = 0.165 + currentButtonDepth;

    const btnGlow = isEventActive
      ? 1.6 + Math.sin(time * 12) * 0.85
      : hoveredId === "red-button"
        ? 1.55
        : 0.75 + Math.sin(time * 2.5) * 0.2;
    redButtonMat.emissiveIntensity = btnGlow;
    redButtonLight.intensity = 0.65 + btnGlow * 0.55;

    if (isEventActive) {
      const alertWave = Math.max(0, Math.sin(time * 6.5)) * eventPulse;
      alertLight.intensity = alertWave * 11.0;
      alertBeaconMat.emissiveIntensity = 0.4 + alertWave * 3.5;
    } else {
      alertLight.intensity = 0;
      alertBeaconMat.emissiveIntensity = 0.12;
    }

    // 4) Animate bulkhead brass gauge needles (tremble slightly, spike dramatically during event!)
    gaugeNeedles.forEach((g, idx) => {
      const idleJitter = Math.sin(time * (2.4 + idx) + idx) * 0.035;
      const eventSpike = isEventActive
        ? -eventPulse * 0.95 + Math.sin(time * 15 + idx * 2) * 0.14 * eventPulse
        : 0;
      g.needle.rotation.z = g.baseAngle + idleJitter + eventSpike;
    });

    // 5) Floating bioluminescent orbs in bedside specimen cylinder
    for (const o of specimenOrbs) {
      o.mesh.position.y = o.baseY + Math.sin(time * 1.4 + o.phase) * 0.032;
      o.mesh.position.x = Math.sin(time * 0.9 + o.phase) * 0.048;
      o.mesh.position.z = Math.cos(time * 0.85 + o.phase) * 0.048;
    }
    specimenLight.intensity = 1.2 + darkBoost * 1.5 + Math.sin(time * 2.0) * 0.2;

    // 6) Spin hydrophone vinyl disc smoothly when ocean soundscape is playing
    if (soundEnabled) {
      vinylDisc.rotation.y -= dt * 1.4;
    }

    // 7) Crisp hover emissive highlights on interactive brass hardware
    switchPlateMat.emissive.setHex(hoveredId === "light-switch" ? 0x6b4f18 : 0x000000);
    teleDrumMat.emissive.setHex(hoveredId === "booking-telegraph" ? 0x16686e : 0x000000);
    hornMat.emissive.setHex(hoveredId === "hydrophone" ? 0x5c4212 : 0x000000);
  };

  const dispose = () => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return { group, interactives, update, dispose };
}
