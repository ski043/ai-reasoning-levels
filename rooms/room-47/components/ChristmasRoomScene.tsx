"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { roomAudio } from "@/lib/audio";
import {
  createClockFaceTexture,
  createFrostedGlassTexture,
  createGiftWrapTexture,
  createPlaqueTexture,
  createSnowflakeSpriteTexture,
  createStoneHearthTexture,
  createTartanRugTexture,
  createWallPlasterTexture,
  createWinterPaintingTexture,
  createWoodBeamTexture,
  createWoodFloorTexture,
} from "@/lib/textures";

export type CameraPresetId =
  | "overview"
  | "fireplace"
  | "window"
  | "tree"
  | "switch";

interface CameraPreset {
  pos: [number, number, number];
  yaw: number;
  pitch: number;
}

const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  overview: { pos: [0.15, 1.78, 2.95], yaw: 0.14, pitch: -0.05 },
  fireplace: { pos: [-1.15, 1.62, 0.35], yaw: 1.32, pitch: -0.05 },
  window: { pos: [0.0, 1.68, -1.85], yaw: 0.0, pitch: 0.02 },
  tree: { pos: [0.75, 1.55, -0.55], yaw: -0.78, pitch: -0.04 },
  switch: { pos: [-0.4, 1.62, 1.9], yaw: 3.18, pitch: -0.06 },
};

export interface RoomSceneHandle {
  toggleLights: () => void;
  triggerSurprise: () => void;
  goToPreset: (preset: CameraPresetId) => void;
}

interface ChristmasRoomSceneProps {
  lightsOn: boolean;
  onLightsChange: (on: boolean) => void;
  onSurpriseStateChange: (active: boolean, count: number) => void;
  onOpenBooking: () => void;
  onHoverLabelChange: (label: string | null) => void;
  onToast: (message: string) => void;
  sceneRef: React.MutableRefObject<RoomSceneHandle | null>;
}

const SURPRISE_DURATION = 11.5;

export default function ChristmasRoomScene({
  lightsOn,
  onLightsChange,
  onSurpriseStateChange,
  onOpenBooking,
  onHoverLabelChange,
  onToast,
  sceneRef,
}: ChristmasRoomSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const lightsOnRef = useRef(lightsOn);
  lightsOnRef.current = lightsOn;

  const callbacksRef = useRef({
    onLightsChange,
    onSurpriseStateChange,
    onOpenBooking,
    onHoverLabelChange,
    onToast,
  });
  callbacksRef.current = {
    onLightsChange,
    onSurpriseStateChange,
    onOpenBooking,
    onHoverLabelChange,
    onToast,
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    container.appendChild(renderer.domElement);

    // Scene & Camera
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#070e1d");
    scene.fog = new THREE.FogExp2("#0a1428", 0.018);

    const camera = new THREE.PerspectiveCamera(
      60,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.08,
      90
    );

    const camPos = new THREE.Vector3(...CAMERA_PRESETS.overview.pos);
    let camYaw = CAMERA_PRESETS.overview.yaw;
    let camPitch = CAMERA_PRESETS.overview.pitch;
    let targetPreset: {
      pos: THREE.Vector3;
      yaw: number;
      pitch: number;
    } | null = null;

    camera.position.copy(camPos);

    // Procedural Textures
    const texturesToDispose: THREE.Texture[] = [];
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      texturesToDispose.push(t);
      return t;
    };

    const woodFloorTex = trackTex(createWoodFloorTexture());
    const woodBeamTex = trackTex(createWoodBeamTexture());
    const plasterTex = trackTex(createWallPlasterTexture());
    const rugTex = trackTex(createTartanRugTexture());
    const stoneTex = trackTex(createStoneHearthTexture());
    const paintingTex = trackTex(createWinterPaintingTexture());
    const giftRedTex = trackTex(createGiftWrapTexture("#a61b26", "#d9a94e"));
    const giftGreenTex = trackTex(createGiftWrapTexture("#175935", "#e2c275"));
    const giftBlueTex = trackTex(createGiftWrapTexture("#1c3f6e", "#dce7f5"));
    const plaquePressTex = trackTex(createPlaqueTexture("PRESS ME", "#c79a3b", "#2a1205"));
    const plaqueSuiteTex = trackTex(createPlaqueTexture("SUITE 47", "#c79a3b", "#261607"));
    const plaqueLedgerTex = trackTex(createPlaqueTexture("BOOKINGS", "#4a2511", "#f3d896"));
    const clockFaceTex = trackTex(createClockFaceTexture());
    const snowSpriteTex = trackTex(createSnowflakeSpriteTexture());
    const frostTex = trackTex(createFrostedGlassTexture());

    // Reusable Materials
    const darkWoodMat = new THREE.MeshStandardMaterial({
      map: woodBeamTex,
      roughness: 0.65,
      metalness: 0.05,
    });
    const warmWoodMat = new THREE.MeshStandardMaterial({
      color: "#6b3f22",
      roughness: 0.58,
      metalness: 0.06,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: "#d9b057",
      roughness: 0.28,
      metalness: 0.85,
    });
    const crimsonVelvetMat = new THREE.MeshStandardMaterial({
      color: "#801520",
      roughness: 0.85,
      metalness: 0.04,
    });
    const pineMat = new THREE.MeshStandardMaterial({
      color: "#15472b",
      roughness: 0.82,
      metalness: 0.02,
    });
    const snowMat = new THREE.MeshStandardMaterial({
      color: "#e9f2fc",
      roughness: 0.9,
      metalness: 0.02,
    });
    const creamFabricMat = new THREE.MeshStandardMaterial({
      color: "#ede4d3",
      roughness: 0.88,
    });

    // Interactive Registry
    interface InteractiveTarget {
      mesh: THREE.Object3D;
      id: string;
      label: string;
      onClick: () => void;
    }
    const interactives: InteractiveTarget[] = [];
    const registerInteractive = (
      mesh: THREE.Object3D,
      id: string,
      label: string,
      onClick: () => void
    ) => {
      mesh.userData.interactiveId = id;
      interactives.push({ mesh, id, label, onClick });
    };

    // =========================================================================
    // 1. ROOM ARCHITECTURE (9m x 9m x 4.2m)
    // =========================================================================
    const roomGroup = new THREE.Group();
    scene.add(roomGroup);

    // Floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 9),
      new THREE.MeshStandardMaterial({
        map: woodFloorTex,
        roughness: 0.55,
        metalness: 0.05,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    roomGroup.add(floor);

    // Ceiling
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 9),
      new THREE.MeshStandardMaterial({ color: "#3b2414", roughness: 0.8 })
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 4.2;
    roomGroup.add(ceiling);

    // Exposed timber ceiling beams
    for (let z = -3.6; z <= 3.6; z += 1.8) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.22, 0.22), darkWoodMat);
      beam.position.set(0, 4.09, z);
      roomGroup.add(beam);
    }

    const wallMat = new THREE.MeshStandardMaterial({
      map: plasterTex,
      roughness: 0.88,
      metalness: 0.02,
    });

    // West, East, South walls
    const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.2, 9), wallMat);
    westWall.position.set(-4.59, 2.1, 0);
    westWall.receiveShadow = true;
    roomGroup.add(westWall);

    const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.2, 9), wallMat);
    eastWall.position.set(4.59, 2.1, 0);
    eastWall.receiveShadow = true;
    roomGroup.add(eastWall);

    const southWall = new THREE.Mesh(new THREE.BoxGeometry(9, 4.2, 0.18), wallMat);
    southWall.position.set(0, 2.1, 4.59);
    southWall.receiveShadow = true;
    roomGroup.add(southWall);

    // North wall framed around the grand panoramic window (X: -2.4 to 2.4, Y: 0.72 to 3.65)
    const northLeft = new THREE.Mesh(new THREE.BoxGeometry(2.1, 4.2, 0.22), wallMat);
    northLeft.position.set(-3.45, 2.1, -4.59);
    roomGroup.add(northLeft);

    const northRight = new THREE.Mesh(new THREE.BoxGeometry(2.1, 4.2, 0.22), wallMat);
    northRight.position.set(3.45, 2.1, -4.59);
    roomGroup.add(northRight);

    const northBottom = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.72, 0.22), wallMat);
    northBottom.position.set(0, 0.36, -4.59);
    roomGroup.add(northBottom);

    const northTop = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.55, 0.22), wallMat);
    northTop.position.set(0, 3.925, -4.59);
    roomGroup.add(northTop);

    // Wainscoting along walls
    const wainscotWest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 9), darkWoodMat);
    wainscotWest.position.set(-4.48, 0.525, 0);
    roomGroup.add(wainscotWest);

    const wainscotEast = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 9), darkWoodMat);
    wainscotEast.position.set(4.48, 0.525, 0);
    roomGroup.add(wainscotEast);

    const wainscotSouth = new THREE.Mesh(new THREE.BoxGeometry(9, 1.05, 0.06), darkWoodMat);
    wainscotSouth.position.set(0, 0.525, 4.48);
    roomGroup.add(wainscotSouth);

    // Tartan Rug
    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.025, 3.0),
      new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.92 })
    );
    rug.position.set(-0.4, 0.013, -0.3);
    rug.receiveShadow = true;
    roomGroup.add(rug);

    // =========================================================================
    // 2. PANORAMIC WINDOW & EXTERIOR WINTER WONDERLAND (NORTH)
    // =========================================================================
    const windowGroup = new THREE.Group();
    scene.add(windowGroup);

    // Window frame & timber mullions
    const sill = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.1, 0.42), darkWoodMat);
    sill.position.set(0, 0.72, -4.52);
    windowGroup.add(sill);

    const topFrame = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.12, 0.28), darkWoodMat);
    topFrame.position.set(0, 3.65, -4.55);
    windowGroup.add(topFrame);

    for (const mx of [-2.4, -0.8, 0.8, 2.4]) {
      const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.95, 0.18), darkWoodMat);
      mullionV.position.set(mx, 2.18, -4.56);
      windowGroup.add(mullionV);
    }
    const mullionH = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.08, 0.16), darkWoodMat);
    mullionH.position.set(0, 2.38, -4.56);
    windowGroup.add(mullionH);

    // Subtle frosted glass pane
    const glassPane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.78, 2.92),
      new THREE.MeshStandardMaterial({
        map: frostTex,
        transparent: true,
        opacity: 0.55,
        roughness: 0.18,
        metalness: 0.1,
        depthWrite: false,
      })
    );
    glassPane.position.set(0, 2.18, -4.56);
    windowGroup.add(glassPane);

    // Velvet Curtains flanking the window
    for (const side of [-1, 1]) {
      const curtain = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.28, 3.3, 12),
        crimsonVelvetMat
      );
      curtain.scale.set(1.2, 1, 0.65);
      curtain.position.set(side * 2.58, 2.12, -4.35);
      windowGroup.add(curtain);
    }
    const curtainRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 5.7, 10),
      brassMat
    );
    curtainRod.rotation.z = Math.PI / 2;
    curtainRod.position.set(0, 3.78, -4.35);
    windowGroup.add(curtainRod);

    // Window seat bench + cushions + steaming hot cocoa + brass telescope
    const windowBench = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.48, 0.68), darkWoodMat);
    windowBench.position.set(0, 0.24, -4.16);
    windowBench.receiveShadow = true;
    windowGroup.add(windowBench);

    const benchCushion = new THREE.Mesh(
      new THREE.BoxGeometry(4.35, 0.12, 0.62),
      crimsonVelvetMat
    );
    benchCushion.position.set(0, 0.54, -4.16);
    windowGroup.add(benchCushion);

    // Steaming hot cocoa mug on the window sill
    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.055, 0.12, 14),
      new THREE.MeshStandardMaterial({ color: "#b3242b", roughness: 0.35 })
    );
    mug.position.set(-1.1, 0.83, -4.42);
    windowGroup.add(mug);

    const cocoaTop = new THREE.Mesh(
      new THREE.CircleGeometry(0.054, 12),
      new THREE.MeshStandardMaterial({ color: "#3d1e0d", roughness: 0.4 })
    );
    cocoaTop.rotation.x = -Math.PI / 2;
    cocoaTop.position.set(-1.1, 0.885, -4.42);
    windowGroup.add(cocoaTop);

    // Cocoa steam particles
    const steamSpheres: THREE.Mesh[] = [];
    const steamMat = new THREE.MeshBasicMaterial({
      color: "#ffffff",
      transparent: true,
      opacity: 0.28,
    });
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.025 + i * 0.005, 8, 8), steamMat.clone());
      s.position.set(-1.1, 0.94 + i * 0.06, -4.42);
      s.userData.phase = i * 0.9;
      windowGroup.add(s);
      steamSpheres.push(s);
    }

    // Brass Telescope on tripod by the window
    const scopeGroup = new THREE.Group();
    scopeGroup.position.set(-1.85, 0, -3.35);
    const tripodHub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.08, 10), brassMat);
    tripodHub.position.y = 1.25;
    scopeGroup.add(tripodHub);
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2 + 0.3;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.012, 1.32, 8), darkWoodMat);
      leg.position.set(Math.cos(angle) * 0.22, 0.62, Math.sin(angle) * 0.22);
      leg.rotation.z = Math.cos(angle) * 0.32;
      leg.rotation.x = -Math.sin(angle) * 0.32;
      scopeGroup.add(leg);
    }
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 0.95, 16), brassMat);
    scopeTube.position.set(0, 1.38, -0.08);
    scopeTube.rotation.x = Math.PI / 2 - 0.22;
    scopeTube.rotation.z = -0.18;
    scopeGroup.add(scopeTube);
    windowGroup.add(scopeGroup);

    // Exterior 3D Snowy Alpine Diorama
    const exteriorGroup = new THREE.Group();
    scene.add(exteriorGroup);

    // Snowy hills
    const hill1 = new THREE.Mesh(new THREE.SphereGeometry(14, 24, 16), snowMat);
    hill1.scale.set(1.8, 0.28, 1.0);
    hill1.position.set(-4, -3.4, -14);
    exteriorGroup.add(hill1);

    const hill2 = new THREE.Mesh(new THREE.SphereGeometry(18, 24, 16), snowMat);
    hill2.scale.set(1.9, 0.38, 1.0);
    hill2.position.set(8, -4.6, -24);
    exteriorGroup.add(hill2);

    // Distant jagged alpine mountains
    const mtnMat = new THREE.MeshStandardMaterial({ color: "#2b4263", roughness: 0.9 });
    const peakData = [
      [-14, 3.2, -34, 9, 12],
      [-3, 4.6, -38, 11, 15],
      [10, 3.8, -35, 10, 13],
      [21, 2.8, -32, 9, 11],
    ];
    for (const [px, py, pz, r, h] of peakData) {
      const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), mtnMat);
      peak.position.set(px, py, pz);
      exteriorGroup.add(peak);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.48, h * 0.46, 5), snowMat);
      cap.position.set(px, py + h * 0.28, pz);
      exteriorGroup.add(cap);
    }

    // Exterior pine trees
    const addExteriorPine = (x: number, y: number, z: number, scale: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry((0.9 - i * 0.22) * scale, 1.3 * scale, 7),
          pineMat
        );
        cone.position.y = (0.7 + i * 0.7) * scale;
        g.add(cone);
        const snowCap = new THREE.Mesh(
          new THREE.ConeGeometry((0.68 - i * 0.16) * scale, 0.5 * scale, 7),
          snowMat
        );
        snowCap.position.y = (1.12 + i * 0.7) * scale;
        g.add(snowCap);
      }
      exteriorGroup.add(g);
    };
    const pineSpots: [number, number, number, number][] = [
      [-5.2, -0.4, -8.5, 1.4],
      [-3.1, -0.2, -10.5, 1.15],
      [3.8, -0.3, -9.0, 1.35],
      [6.0, -0.5, -11.5, 1.5],
      [-1.4, -0.6, -13.5, 0.95],
      [1.8, -0.5, -14.2, 1.0],
      [-6.8, -0.5, -15.5, 1.6],
      [7.4, -0.4, -16.0, 1.4],
    ];
    for (const [x, y, z, s] of pineSpots) addExteriorPine(x, y, z, s);

    // Miniature glowing alpine village cottages in the valley
    const cottageWindowMat = new THREE.MeshBasicMaterial({ color: "#ffcf6e" });
    const addCottage = (x: number, y: number, z: number, scale: number, rotY: number) => {
      const c = new THREE.Group();
      c.position.set(x, y, z);
      c.rotation.y = rotY;
      c.scale.setScalar(scale);

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.9, 1.1),
        new THREE.MeshStandardMaterial({ color: "#4e3322", roughness: 0.9 })
      );
      body.position.y = 0.45;
      c.add(body);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.75, 4), snowMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = 1.25;
      c.add(roof);

      const win1 = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), cottageWindowMat);
      win1.position.set(-0.3, 0.5, 0.56);
      c.add(win1);

      const win2 = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), cottageWindowMat);
      win2.position.set(0.3, 0.5, 0.56);
      c.add(win2);

      exteriorGroup.add(c);
    };
    addCottage(-2.4, 0.35, -16.5, 1.05, 0.25);
    addCottage(0.2, 0.42, -18.5, 1.15, -0.15);
    addCottage(2.8, 0.38, -16.0, 1.0, -0.35);

    // Luminous Moon
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(1.3, 20, 20),
      new THREE.MeshBasicMaterial({ color: "#fff5d6" })
    );
    moon.position.set(6.5, 10.5, -34);
    exteriorGroup.add(moon);

    // Starfield outside
    const starPositions = new Float32Array(260 * 3);
    for (let i = 0; i < 260; i++) {
      starPositions[i * 3] = (Math.random() - 0.5) * 60;
      starPositions[i * 3 + 1] = 2 + Math.random() * 24;
      starPositions[i * 3 + 2] = -22 - Math.random() * 24;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: "#e8f3ff",
        size: 0.22,
        transparent: true,
        opacity: 0.85,
      })
    );
    exteriorGroup.add(stars);

    // Undulating Aurora Borealis Ribbon
    const auroraGeo = new THREE.PlaneGeometry(34, 6.5, 36, 4);
    const auroraBaseY = new Float32Array(auroraGeo.attributes.position.count);
    for (let i = 0; i < auroraGeo.attributes.position.count; i++) {
      auroraBaseY[i] = auroraGeo.attributes.position.getY(i);
    }
    const auroraMat = new THREE.MeshBasicMaterial({
      color: "#2de2b8",
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const auroraMesh = new THREE.Mesh(auroraGeo, auroraMat);
    auroraMesh.position.set(0, 8.8, -28);
    auroraMesh.rotation.x = 0.22;
    exteriorGroup.add(auroraMesh);

    // Exterior Falling Snow
    const extSnowCount = 340;
    const extSnowPos = new Float32Array(extSnowCount * 3);
    for (let i = 0; i < extSnowCount; i++) {
      extSnowPos[i * 3] = (Math.random() - 0.5) * 18;
      extSnowPos[i * 3 + 1] = Math.random() * 10 - 0.5;
      extSnowPos[i * 3 + 2] = -5.2 - Math.random() * 14;
    }
    const extSnowGeo = new THREE.BufferGeometry();
    extSnowGeo.setAttribute("position", new THREE.BufferAttribute(extSnowPos, 3));
    const extSnow = new THREE.Points(
      extSnowGeo,
      new THREE.PointsMaterial({
        map: snowSpriteTex,
        size: 0.16,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );
    exteriorGroup.add(extSnow);

    // Santa's Sleigh & Reindeer (flies past the window during the Red Button surprise!)
    const sleighGroup = new THREE.Group();
    const sleighBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.36, 0.48),
      new THREE.MeshBasicMaterial({ color: "#b51f29" })
    );
    sleighGroup.add(sleighBody);
    const sleighTrim = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 0.08, 0.52),
      new THREE.MeshBasicMaterial({ color: "#ffd36b" })
    );
    sleighTrim.position.y = -0.18;
    sleighGroup.add(sleighTrim);
    // Reindeer team + glowing red Rudolph nose
    for (let i = 0; i < 4; i++) {
      const deer = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.22, 0.18),
        new THREE.MeshBasicMaterial({ color: "#6b4423" })
      );
      deer.position.set(1.15 + i * 0.65, 0.06 + Math.sin(i) * 0.05, 0);
      sleighGroup.add(deer);
    }
    const rudolphNose = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 10, 10),
      new THREE.MeshBasicMaterial({ color: "#ff2a2a" })
    );
    rudolphNose.position.set(3.38, 0.14, 0);
    sleighGroup.add(rudolphNose);
    sleighGroup.visible = false;
    sleighGroup.position.set(-16, 4.6, -15);
    exteriorGroup.add(sleighGroup);

    // =========================================================================
    // 3. STONE FIREPLACE, MANTEL, CLOCK, STOCKINGS & THE RED BUTTON (WEST WALL)
    // =========================================================================
    const hearthGroup = new THREE.Group();
    hearthGroup.position.set(-4.15, 0, -0.45);
    scene.add(hearthGroup);

    const stoneMat = new THREE.MeshStandardMaterial({
      map: stoneTex,
      roughness: 0.9,
      metalness: 0.04,
    });

    // Chimney breast
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.85, 4.2, 2.35), stoneMat);
    chimney.position.set(0, 2.1, 0);
    chimney.receiveShadow = true;
    hearthGroup.add(chimney);

    // Hearth slab
    const hearthSlab = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.14, 2.65), stoneMat);
    hearthSlab.position.set(0.22, 0.07, 0);
    hearthSlab.receiveShadow = true;
    hearthGroup.add(hearthSlab);

    // Dark firebox recess
    const fireboxBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 1.05, 1.32),
      new THREE.MeshStandardMaterial({ color: "#120c08", roughness: 1 })
    );
    fireboxBack.position.set(0.36, 0.66, 0);
    hearthGroup.add(fireboxBack);

    // Firewood logs
    const logMat = new THREE.MeshStandardMaterial({ color: "#3b2212", roughness: 0.95 });
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.85, 8), logMat);
      log.rotation.x = Math.PI / 2 + (i - 1) * 0.18;
      log.rotation.z = (i - 1) * 0.15;
      log.position.set(0.45, 0.24 + (i === 1 ? 0.09 : 0), (i - 1) * 0.14);
      hearthGroup.add(log);
    }

    // Animated Flames
    const flameMeshes: THREE.Mesh[] = [];
    const flameColors = ["#ff5500", "#ff9900", "#ffd54f", "#ff6d00", "#ffbb33"];
    for (let i = 0; i < 5; i++) {
      const fMat = new THREE.MeshBasicMaterial({
        color: flameColors[i],
        transparent: true,
        opacity: 0.88,
      });
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.11 + (i % 2) * 0.04, 0.42 + (i % 3) * 0.12, 7),
        fMat
      );
      flame.position.set(0.48, 0.45, (i - 2) * 0.16);
      flame.userData.baseColor = new THREE.Color(flameColors[i]);
      flame.userData.phase = i * 1.3;
      hearthGroup.add(flame);
      flameMeshes.push(flame);
    }

    // Clickable fireplace hitbox to stoke logs
    let stokeBoost = 0;
    const fireHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 1.0, 1.3),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    fireHitbox.position.set(0.5, 0.65, 0);
    hearthGroup.add(fireHitbox);
    registerInteractive(fireHitbox, "fireplace", "Stoke the Fireplace", () => {
      roomAudio.startAmbience();
      roomAudio.playStokeFire();
      stokeBoost = 1.0;
      callbacksRef.current.onToast("You stoke the birch logs — warm embers crackle!");
    });

    // Oak Mantel Shelf
    const mantel = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.12, 2.6), darkWoodMat);
    mantel.position.set(0.48, 1.62, 0);
    mantel.castShadow = true;
    hearthGroup.add(mantel);

    // Pine Garland on mantel
    for (let z = -1.1; z <= 1.1; z += 0.22) {
      const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), pineMat);
      tuft.position.set(0.68, 1.68, z);
      hearthGroup.add(tuft);
    }

    // 3 Christmas Stockings hanging from mantel
    const stockingColors = ["#a61c24", "#1b5c37", "#a61c24"];
    for (let i = 0; i < 3; i++) {
      const sg = new THREE.Group();
      sg.position.set(0.75, 1.38, -0.78 + i * 0.34);
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.34, 0.14),
        new THREE.MeshStandardMaterial({ color: stockingColors[i], roughness: 0.9 })
      );
      sg.add(leg);
      const toe = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.13, 0.22),
        new THREE.MeshStandardMaterial({ color: stockingColors[i], roughness: 0.9 })
      );
      toe.position.set(0, -0.15, 0.06);
      sg.add(toe);
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.16), creamFabricMat);
      cuff.position.set(0, 0.16, 0);
      sg.add(cuff);
      hearthGroup.add(sg);
    }

    // Working Mantel Clock
    const clockGroup = new THREE.Group();
    clockGroup.position.set(0.5, 1.94, -0.68);
    const clockBody = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.48, 0.38), darkWoodMat);
    clockGroup.add(clockBody);
    const clockDial = new THREE.Mesh(
      new THREE.CircleGeometry(0.14, 24),
      new THREE.MeshStandardMaterial({ map: clockFaceTex, roughness: 0.4 })
    );
    clockDial.rotation.y = Math.PI / 2;
    clockDial.position.set(0.115, 0.03, 0);
    clockGroup.add(clockDial);

    const hourHand = new THREE.Mesh(
      new THREE.BoxGeometry(0.01, 0.075, 0.012),
      new THREE.MeshBasicMaterial({ color: "#1c1208" })
    );
    hourHand.geometry.translate(0, 0.03, 0);
    hourHand.position.set(0.122, 0.03, 0);
    clockGroup.add(hourHand);

    const minuteHand = new THREE.Mesh(
      new THREE.BoxGeometry(0.01, 0.105, 0.008),
      new THREE.MeshBasicMaterial({ color: "#1c1208" })
    );
    minuteHand.geometry.translate(0, 0.045, 0);
    minuteHand.position.set(0.126, 0.03, 0);
    clockGroup.add(minuteHand);
    hearthGroup.add(clockGroup);

    // Glowing Candles on Mantel
    const candleFlames: THREE.Mesh[] = [];
    for (const [cz, ch] of [
      [0.85, 0.24],
      [1.02, 0.17],
    ]) {
      const candle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.048, ch, 12),
        creamFabricMat
      );
      candle.position.set(0.54, 1.68 + ch / 2, cz);
      hearthGroup.add(candle);

      const cFlame = new THREE.Mesh(
        new THREE.ConeGeometry(0.018, 0.06, 8),
        new THREE.MeshBasicMaterial({ color: "#ffd86b" })
      );
      cFlame.position.set(0.54, 1.68 + ch + 0.035, cz);
      hearthGroup.add(cFlame);
      candleFlames.push(cFlame);
    }

    // === THE RED BUTTON (on a brass-and-mahogany pedestal on the mantel!) ===
    const buttonGroup = new THREE.Group();
    buttonGroup.position.set(0.56, 1.68, 0.22);
    hearthGroup.add(buttonGroup);

    const btnPedestal = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.14, 0.32),
      warmWoodMat
    );
    btnPedestal.position.y = 0.07;
    buttonGroup.add(btnPedestal);

    const btnBezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.115, 0.05, 24),
      brassMat
    );
    btnBezel.position.y = 0.16;
    buttonGroup.add(btnBezel);

    const redButtonMat = new THREE.MeshStandardMaterial({
      color: "#d91620",
      emissive: "#a80d15",
      emissiveIntensity: 0.65,
      roughness: 0.22,
      metalness: 0.12,
    });
    const redButtonCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.088, 0.075, 24),
      redButtonMat
    );
    redButtonCap.position.y = 0.205;
    buttonGroup.add(redButtonCap);

    const btnPlaque = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.085),
      new THREE.MeshStandardMaterial({ map: plaquePressTex, roughness: 0.35, metalness: 0.6 })
    );
    btnPlaque.rotation.y = Math.PI / 2;
    btnPlaque.position.set(0.145, 0.07, 0);
    buttonGroup.add(btnPlaque);

    const btnGlowLight = new THREE.PointLight("#ff2b36", 0.55, 1.8);
    btnGlowLight.position.set(0.12, 0.32, 0);
    buttonGroup.add(btnGlowLight);

    // Surprise state
    let surpriseTimer = 0;
    let surpriseActive = false;
    let surpriseCount = 0;
    let buttonPressAnim = 0;

    const triggerSurprise = () => {
      roomAudio.startAmbience();
      roomAudio.playRedButtonSurprise();
      surpriseActive = true;
      surpriseTimer = SURPRISE_DURATION;
      buttonPressAnim = 1.0;
      surpriseCount += 1;
      callbacksRef.current.onSurpriseStateChange(true, surpriseCount);
      callbacksRef.current.onToast(
        "The Christmas Express awakens! Look at the tree, the gift box, and out the window!"
      );
    };

    registerInteractive(
      redButtonCap,
      "red-button",
      "Press the Red Button",
      triggerSurprise
    );
    registerInteractive(
      btnPedestal,
      "red-button-base",
      "Press the Red Button",
      triggerSurprise
    );

    // Wingback Armchair near the fireplace
    const chairGroup = new THREE.Group();
    chairGroup.position.set(-1.65, 0, 1.35);
    chairGroup.rotation.y = 2.45;
    const chairMat = new THREE.MeshStandardMaterial({ color: "#154a34", roughness: 0.85 });
    const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.35, 0.8), chairMat);
    chairSeat.position.y = 0.32;
    chairSeat.castShadow = true;
    chairGroup.add(chairSeat);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, 0.2), chairMat);
    chairBack.position.set(0, 0.82, -0.32);
    chairBack.castShadow = true;
    chairGroup.add(chairBack);
    for (const sx of [-0.38, 0.38]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.75), chairMat);
      arm.position.set(sx, 0.56, -0.02);
      chairGroup.add(arm);
    }
    scene.add(chairGroup);

    // =========================================================================
    // 4. GRAND CHRISTMAS TREE, EXPRESS TRAIN & POP-UP SURPRISE GIFT (NE CORNER)
    // =========================================================================
    const treeGroup = new THREE.Group();
    treeGroup.position.set(2.85, 0, -2.85);
    scene.add(treeGroup);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 0.65, 10), darkWoodMat);
    trunk.position.y = 0.32;
    treeGroup.add(trunk);

    const treeTiers: [number, number, number][] = [
      [1.15, 1.2, 1.05],
      [0.92, 1.1, 1.72],
      [0.68, 0.95, 2.3],
      [0.42, 0.75, 2.8],
    ];
    for (const [r, h, y] of treeTiers) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 10), pineMat);
      cone.position.y = y;
      cone.castShadow = true;
      treeGroup.add(cone);
    }

    // Tree Topper Star
    const treeStarMat = new THREE.MeshStandardMaterial({
      color: "#ffd966",
      emissive: "#ffb700",
      emissiveIntensity: 1.2,
      roughness: 0.2,
      metalness: 0.7,
    });
    const treeStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), treeStarMat);
    treeStar.position.y = 3.28;
    treeGroup.add(treeStar);

    // Ornaments & Twinkling Fairy Lights on Tree
    const fairyLightMeshes: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; baseColor: THREE.Color; phase: number }[] = [];
    const bulbPalette = ["#ff3b3b", "#ffd24d", "#45e3ff", "#ff8c2b", "#64f08e"];
    const baublePalette = ["#c9182b", "#e3b341", "#dce8f5"];

    for (let i = 0; i < 42; i++) {
      const t = i / 42;
      const y = 0.68 + t * 2.32;
      const maxR = (1 - t * 0.78) * 1.04;
      const angle = i * 2.39996; // golden angle spiral

      if (i % 3 === 0) {
        const bauble = new THREE.Mesh(
          new THREE.SphereGeometry(0.065, 10, 10),
          new THREE.MeshStandardMaterial({
            color: baublePalette[i % baublePalette.length],
            roughness: 0.2,
            metalness: 0.85,
          })
        );
        bauble.position.set(Math.cos(angle) * maxR, y, Math.sin(angle) * maxR);
        treeGroup.add(bauble);
      }

      const bCol = new THREE.Color(bulbPalette[i % bulbPalette.length]);
      const bMat = new THREE.MeshStandardMaterial({
        color: bCol,
        emissive: bCol,
        emissiveIntensity: 1.1,
        roughness: 0.2,
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), bMat);
      bulb.position.set(
        Math.cos(angle + 0.4) * (maxR + 0.03),
        y + 0.04,
        Math.sin(angle + 0.4) * (maxR + 0.03)
      );
      treeGroup.add(bulb);
      fairyLightMeshes.push({ mesh: bulb, mat: bMat, baseColor: bCol, phase: i * 0.45 });
    }

    // Brass Circular Railway Track around the tree
    const trackRadius = 1.18;
    for (const rOffset of [-0.045, 0.045]) {
      const rail = new THREE.Mesh(
        new THREE.TorusGeometry(trackRadius + rOffset, 0.01, 6, 48),
        brassMat
      );
      rail.rotation.x = Math.PI / 2;
      rail.position.y = 0.018;
      treeGroup.add(rail);
    }

    // Miniature Christmas Express Steam Train
    const trainPivot = new THREE.Group();
    treeGroup.add(trainPivot);

    const loco = new THREE.Group();
    loco.position.set(trackRadius, 0.02, 0);
    const boiler = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: "#b81d24", roughness: 0.35, metalness: 0.3 })
    );
    boiler.rotation.x = Math.PI / 2;
    boiler.position.set(0, 0.1, 0.04);
    loco.add(boiler);
    const cab = new THREE.Mesh(
      new THREE.BoxGeometry(0.15, 0.19, 0.14),
      new THREE.MeshStandardMaterial({ color: "#154f30", roughness: 0.45 })
    );
    cab.position.set(0, 0.14, -0.11);
    loco.add(cab);
    const smokestack = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.02, 0.09, 10), brassMat);
    smokestack.position.set(0, 0.18, 0.13);
    loco.add(smokestack);
    const headlight = new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 8, 8),
      new THREE.MeshBasicMaterial({ color: "#fff0a6" })
    );
    headlight.position.set(0, 0.11, 0.19);
    loco.add(headlight);
    trainPivot.add(loco);

    // Passenger Car trailing behind locomotive
    const coach = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.16, 0.28),
      new THREE.MeshStandardMaterial({ color: "#8c1620", roughness: 0.4 })
    );
    coach.position.set(
      Math.cos(-0.36) * trackRadius,
      0.11,
      Math.sin(-0.36) * trackRadius
    );
    coach.rotation.y = 0.36;
    trainPivot.add(coach);

    // Train Steam Puffs
    const trainPuffs: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.032, 8, 8),
        new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0 })
      );
      puff.userData.age = i * 0.14;
      treeGroup.add(puff);
      trainPuffs.push(puff);
    }

    // Wrapped Gifts under/around tree
    const addGift = (x: number, z: number, w: number, h: number, d: number, tex: THREE.Texture) => {
      const g = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65 })
      );
      g.position.set(x, h / 2, z);
      g.rotation.y = x * 1.4;
      g.castShadow = true;
      scene.add(g);
    };
    addGift(3.65, -2.05, 0.38, 0.32, 0.38, giftGreenTex);
    addGift(2.15, -3.55, 0.44, 0.28, 0.34, giftBlueTex);
    addGift(3.45, -3.55, 0.32, 0.36, 0.32, giftRedTex);

    // === THE GRAND POP-UP SURPRISE GIFT BOX (opens on Red Button press!) ===
    const surpriseGiftGroup = new THREE.Group();
    surpriseGiftGroup.position.set(1.5, 0, -2.05);
    surpriseGiftGroup.rotation.y = -0.45;
    scene.add(surpriseGiftGroup);

    const giftBoxBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.46, 0.56),
      new THREE.MeshStandardMaterial({ map: giftRedTex, roughness: 0.5 })
    );
    giftBoxBase.position.y = 0.23;
    giftBoxBase.castShadow = true;
    surpriseGiftGroup.add(giftBoxBase);

    // Hinged Lid
    const giftLidPivot = new THREE.Group();
    giftLidPivot.position.set(0, 0.46, -0.28);
    surpriseGiftGroup.add(giftLidPivot);

    const giftLid = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 0.1, 0.6),
      new THREE.MeshStandardMaterial({ map: giftRedTex, roughness: 0.5 })
    );
    giftLid.position.set(0, 0.05, 0.28);
    giftLidPivot.add(giftLid);

    const giftBow = new THREE.Mesh(new THREE.TorusKnotGeometry(0.08, 0.025, 32, 6), brassMat);
    giftBow.position.set(0, 0.14, 0.28);
    giftLidPivot.add(giftBow);

    // Levitating Clockwork Golden Star & Orbiting Carousel inside the Gift Box!
    const magicCarousel = new THREE.Group();
    magicCarousel.position.set(0, 0.3, 0);
    magicCarousel.visible = false;
    surpriseGiftGroup.add(magicCarousel);

    const magicStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshStandardMaterial({
        color: "#ffe47a",
        emissive: "#ffae00",
        emissiveIntensity: 1.8,
        roughness: 0.15,
        metalness: 0.85,
      })
    );
    magicCarousel.add(magicStar);

    const magicRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.022, 8, 32),
      new THREE.MeshBasicMaterial({ color: "#ffd86b" })
    );
    magicRing.rotation.x = Math.PI / 2.6;
    magicCarousel.add(magicRing);

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.075, 0),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? "#fff0a6" : "#42f5c8" })
      );
      orb.position.set(Math.cos(a) * 0.46, Math.sin(a * 2) * 0.1, Math.sin(a) * 0.46);
      magicCarousel.add(orb);
    }

    const magicGiftLight = new THREE.PointLight("#ffd259", 0, 5.5);
    magicGiftLight.position.set(0, 0.8, 0);
    surpriseGiftGroup.add(magicGiftLight);

    // =========================================================================
    // 5. FOUR-POSTER BED, NIGHTSTANDS & PAINTING (EAST WALL)
    // =========================================================================
    const bedGroup = new THREE.Group();
    bedGroup.position.set(2.95, 0, 1.35);
    scene.add(bedGroup);

    // Mattress & frame
    const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.36, 1.95), darkWoodMat);
    bedFrame.position.y = 0.32;
    bedFrame.castShadow = true;
    bedGroup.add(bedFrame);

    const mattress = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.32, 1.82), creamFabricMat);
    mattress.position.y = 0.62;
    mattress.receiveShadow = true;
    bedGroup.add(mattress);

    // Festive crimson throw blanket
    const throwBlanket = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.34, 1.86),
      crimsonVelvetMat
    );
    throwBlanket.position.set(-0.62, 0.63, 0);
    bedGroup.add(throwBlanket);

    // Pillows
    for (const pz of [-0.46, 0.46]) {
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 0.72), creamFabricMat);
      pillow.position.set(0.82, 0.85, pz);
      pillow.rotation.z = 0.15;
      bedGroup.add(pillow);
    }

    // 4 Canopy Posts + Headboard
    const headboard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 1.95), darkWoodMat);
    headboard.position.set(1.18, 0.95, 0);
    bedGroup.add(headboard);

    for (const px of [-1.15, 1.15]) {
      for (const pz of [-0.94, 0.94]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.35, 10), darkWoodMat);
        post.position.set(px, 1.18, pz);
        bedGroup.add(post);
      }
    }

    // Framed Winter Oil Painting above the bed
    const paintingFrame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.12, 1.56), brassMat);
    paintingFrame.position.set(4.44, 2.35, 1.35);
    scene.add(paintingFrame);

    const paintingCanvas = new THREE.Mesh(
      new THREE.PlaneGeometry(1.42, 0.98),
      new THREE.MeshStandardMaterial({ map: paintingTex, roughness: 0.45 })
    );
    paintingCanvas.rotation.y = -Math.PI / 2;
    paintingCanvas.position.set(4.395, 2.35, 1.35);
    scene.add(paintingCanvas);

    // Bedside Nightstands + Amber Lamps (controlled by Light Switch)
    const lampShadeMats: THREE.MeshStandardMaterial[] = [];
    for (const nz of [0.05, 2.65]) {
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.62, 0.55), darkWoodMat);
      stand.position.set(4.05, 0.31, nz);
      scene.add(stand);

      const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.24, 10), brassMat);
      lampBase.position.set(4.05, 0.74, nz);
      scene.add(lampBase);

      const shadeMat = new THREE.MeshStandardMaterial({
        color: "#f5deb3",
        emissive: "#ffaa44",
        emissiveIntensity: 0.9,
        roughness: 0.6,
      });
      lampShadeMats.push(shadeMat);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 0.22, 14), shadeMat);
      shade.position.set(4.05, 0.96, nz);
      scene.add(shade);
    }

    // =========================================================================
    // 6. OAK DOOR, WORKING LIGHT SWITCH, CONCIERGE DESK & BOOKSHELF (SOUTH)
    // =========================================================================
    // Oak Door
    const doorGroup = new THREE.Group();
    doorGroup.position.set(-2.15, 0, 4.46);
    scene.add(doorGroup);

    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.45, 0.09), darkWoodMat);
    doorPanel.position.y = 1.225;
    doorGroup.add(doorPanel);

    const doorKnob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), brassMat);
    doorKnob.position.set(0.45, 1.08, -0.08);
    doorGroup.add(doorKnob);

    const wreath = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.065, 8, 18), pineMat);
    wreath.position.set(0, 1.72, -0.07);
    doorGroup.add(wreath);

    const wreathBow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.06), crimsonVelvetMat);
    wreathBow.position.set(0, 1.48, -0.09);
    doorGroup.add(wreathBow);

    const suitePlaque = new THREE.Mesh(
      new THREE.PlaneGeometry(0.32, 0.12),
      new THREE.MeshStandardMaterial({ map: plaqueSuiteTex, roughness: 0.35, metalness: 0.6 })
    );
    suitePlaque.rotation.y = Math.PI;
    suitePlaque.position.set(0, 2.12, -0.06);
    doorGroup.add(suitePlaque);

    // === THE WORKING BRASS LIGHT SWITCH (beside the door on South Wall) ===
    const switchGroup = new THREE.Group();
    switchGroup.position.set(-1.12, 1.42, 4.45);
    scene.add(switchGroup);

    const switchPlate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.03), brassMat);
    switchGroup.add(switchPlate);

    const switchLeverPivot = new THREE.Group();
    switchLeverPivot.position.set(0, 0, -0.015);
    switchGroup.add(switchLeverPivot);

    const switchLever = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.09, 10), brassMat);
    switchLever.rotation.x = Math.PI / 2;
    switchLever.position.z = -0.045;
    switchLeverPivot.add(switchLever);

    const switchIndicatorMat = new THREE.MeshBasicMaterial({ color: "#ffd86b" });
    const switchIndicator = new THREE.Mesh(
      new THREE.SphereGeometry(0.014, 8, 8),
      switchIndicatorMat
    );
    switchIndicator.position.set(0, 0.075, -0.02);
    switchGroup.add(switchIndicator);

    const switchHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.42, 0.22),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    switchHitbox.position.z = -0.05;
    switchGroup.add(switchHitbox);

    const toggleLights = () => {
      const next = !lightsOnRef.current;
      lightsOnRef.current = next;
      roomAudio.startAmbience();
      roomAudio.playLightSwitch(next);
      callbacksRef.current.onLightsChange(next);
      callbacksRef.current.onToast(
        next
          ? "Chandelier & bedside lamps switched ON"
          : "Lights OFF — enjoy the fireplace, fairy lights & northern lights"
      );
    };

    registerInteractive(
      switchHitbox,
      "light-switch",
      "Flip Brass Light Switch",
      toggleLights
    );

    // === CONCIERGE WRITING DESK & GUEST LEDGER (opens Booking Drawer!) ===
    const deskGroup = new THREE.Group();
    deskGroup.position.set(0.85, 0, 3.85);
    scene.add(deskGroup);

    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 0.78), warmWoodMat);
    deskTop.position.y = 0.78;
    deskTop.castShadow = true;
    deskGroup.add(deskTop);

    for (const dx of [-0.66, 0.66]) {
      for (const dz of [-0.3, 0.3]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.76, 0.08), darkWoodMat);
        leg.position.set(dx, 0.38, dz);
        deskGroup.add(leg);
      }
    }

    // Open Leather-Bound Guest Ledger
    const ledger = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.04, 0.32),
      new THREE.MeshStandardMaterial({ map: plaqueLedgerTex, roughness: 0.65 })
    );
    ledger.position.set(-0.15, 0.84, 0);
    ledger.rotation.y = 0.12;
    deskGroup.add(ledger);

    // Brass Concierge Service Bell
    const bell = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      brassMat
    );
    bell.position.set(0.35, 0.82, -0.05);
    deskGroup.add(bell);

    // Banker's Lamp on Desk
    const bankerStand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.07, 0.36, 10), brassMat);
    bankerStand.position.set(-0.56, 0.99, 0.18);
    deskGroup.add(bankerStand);
    const bankerShadeMat = new THREE.MeshStandardMaterial({
      color: "#1b7a46",
      emissive: "#23a85f",
      emissiveIntensity: 0.65,
      roughness: 0.25,
    });
    const bankerShade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.14), bankerShadeMat);
    bankerShade.position.set(-0.56, 1.18, 0.18);
    deskGroup.add(bankerShade);

    const deskHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.7, 0.8),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    deskHitbox.position.set(0, 1.0, 0);
    deskGroup.add(deskHitbox);
    registerInteractive(
      deskHitbox,
      "concierge-desk",
      "Open Booking Ledger & Concierge",
      () => {
        roomAudio.startAmbience();
        roomAudio.playDeskBell();
        callbacksRef.current.onOpenBooking();
      }
    );

    // Bookshelf + Clickable Music Box (SW corner)
    const shelfGroup = new THREE.Group();
    shelfGroup.position.set(-3.85, 0, 3.7);
    shelfGroup.rotation.y = 0.35;
    scene.add(shelfGroup);

    const shelfBody = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.9, 0.38), darkWoodMat);
    shelfBody.position.y = 0.95;
    shelfGroup.add(shelfBody);

    const bookColors = ["#7d1924", "#1b4d33", "#1e3a5f", "#8a5a19", "#522546"];
    for (let row = 0; row < 3; row++) {
      for (let b = 0; b < 7; b++) {
        const bh = 0.22 + ((row * 7 + b) % 3) * 0.04;
        const book = new THREE.Mesh(
          new THREE.BoxGeometry(0.11, bh, 0.24),
          new THREE.MeshStandardMaterial({
            color: bookColors[(row + b) % bookColors.length],
            roughness: 0.75,
          })
        );
        book.position.set(-0.38 + b * 0.125, 0.35 + row * 0.45 + bh / 2, -0.09);
        shelfGroup.add(book);
      }
    }

    // Brass Music Box on top of bookshelf
    const musicBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.22), brassMat);
    musicBox.position.set(0, 1.98, 0);
    shelfGroup.add(musicBox);
    registerInteractive(
      musicBox,
      "music-box",
      "Toggle Holiday Music Box",
      () => {
        roomAudio.startAmbience();
        const playing = roomAudio.toggleMusicBox();
        callbacksRef.current.onToast(
          playing ? "Music box chimes softly..." : "Music box paused"
        );
      }
    );

    // =========================================================================
    // 7. CEILING CHANDELIER & LIGHTING RIG
    // =========================================================================
    const chandelierGroup = new THREE.Group();
    chandelierGroup.position.set(0, 3.45, 0);
    scene.add(chandelierGroup);

    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.75, 8), brassMat);
    chain.position.y = 0.38;
    chandelierGroup.add(chain);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.032, 8, 28), brassMat);
    ring.rotation.x = Math.PI / 2;
    chandelierGroup.add(ring);

    const chandelierBulbMats: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bMat = new THREE.MeshStandardMaterial({
        color: "#fff2cc",
        emissive: "#ffbe55",
        emissiveIntensity: 1.8,
      });
      chandelierBulbMats.push(bMat);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), bMat);
      bulb.position.set(Math.cos(a) * 0.65, 0.1, Math.sin(a) * 0.65);
      chandelierGroup.add(bulb);
    }

    // Main Lights
    const ambientLight = new THREE.AmbientLight("#38496b", 0.55);
    scene.add(ambientLight);

    const mainChandelierLight = new THREE.PointLight("#ffdfa8", 6.5, 18, 1.15);
    mainChandelierLight.position.set(0, 3.25, 0);
    mainChandelierLight.castShadow = true;
    mainChandelierLight.shadow.mapSize.set(1024, 1024);
    mainChandelierLight.shadow.bias = -0.001;
    scene.add(mainChandelierLight);

    const bedsideLight = new THREE.PointLight("#ffc278", 2.8, 8.5, 1.3);
    bedsideLight.position.set(3.5, 1.5, 1.35);
    scene.add(bedsideLight);

    const fireLight = new THREE.PointLight("#ff7b29", 2.4, 9.5, 1.5);
    fireLight.position.set(-3.2, 0.85, -0.45);
    scene.add(fireLight);

    const treeLight = new THREE.PointLight("#ffd37a", 1.1, 6.5, 1.6);
    treeLight.position.set(2.5, 1.8, -2.5);
    scene.add(treeLight);

    const windowMoonLight = new THREE.DirectionalLight("#7aa9e8", 0.65);
    windowMoonLight.position.set(2, 5, -10);
    scene.add(windowMoonLight);

    // =========================================================================
    // 8. INDOOR MAGICAL SNOWGLOBE PARTICLES (during Red Button surprise!)
    // =========================================================================
    const indoorSnowCount = 260;
    const indoorSnowPos = new Float32Array(indoorSnowCount * 3);
    const indoorSnowVel = new Float32Array(indoorSnowCount);
    for (let i = 0; i < indoorSnowCount; i++) {
      indoorSnowPos[i * 3] = (Math.random() - 0.5) * 8.2;
      indoorSnowPos[i * 3 + 1] = 0.2 + Math.random() * 3.8;
      indoorSnowPos[i * 3 + 2] = (Math.random() - 0.5) * 8.2;
      indoorSnowVel[i] = 0.35 + Math.random() * 0.45;
    }
    const indoorSnowGeo = new THREE.BufferGeometry();
    indoorSnowGeo.setAttribute("position", new THREE.BufferAttribute(indoorSnowPos, 3));
    const indoorSnowMat = new THREE.PointsMaterial({
      map: snowSpriteTex,
      color: "#fff5d6",
      size: 0.13,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const indoorSnow = new THREE.Points(indoorSnowGeo, indoorSnowMat);
    scene.add(indoorSnow);

    // Expose imperative controls to parent HUD
    sceneRef.current = {
      toggleLights,
      triggerSurprise,
      goToPreset: (presetId: CameraPresetId) => {
        const p = CAMERA_PRESETS[presetId];
        targetPreset = {
          pos: new THREE.Vector3(...p.pos),
          yaw: p.yaw,
          pitch: p.pitch,
        };
      },
    };

    // =========================================================================
    // 9. INPUT HANDLING (Smooth Drag-to-Look, WASD/Arrows Walk, Raycast Click)
    // =========================================================================
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      keys.add(k);
      if (k === "l") {
        toggleLights();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    let isDragging = false;
    let dragDistance = 0;
    let lastX = 0;
    let lastY = 0;
    const pointerNdc = new THREE.Vector2(-2, -2);
    const raycaster = new THREE.Raycaster();
    let currentHovered: InteractiveTarget | null = null;

    const updatePointerNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickInteractive = (): InteractiveTarget | null => {
      raycaster.setFromCamera(pointerNdc, camera);
      const meshes = interactives.map((i) => i.mesh);
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length === 0) return null;
      const hitObj = hits[0].object;
      return interactives.find((i) => i.mesh === hitObj) || null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      isDragging = true;
      dragDistance = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      targetPreset = null;
      updatePointerNdc(e.clientX, e.clientY);
      roomAudio.startAmbience();
    };

    const onPointerMove = (e: PointerEvent) => {
      updatePointerNdc(e.clientX, e.clientY);
      if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        dragDistance += Math.hypot(dx, dy);

        camYaw -= dx * 0.0042;
        camPitch = THREE.MathUtils.clamp(camPitch - dy * 0.0038, -0.78, 0.72);
      } else {
        const hovered = pickInteractive();
        if (hovered !== currentHovered) {
          currentHovered = hovered;
          renderer.domElement.style.cursor = hovered ? "pointer" : "grab";
          callbacksRef.current.onHoverLabelChange(hovered ? hovered.label : null);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      updatePointerNdc(e.clientX, e.clientY);
      if (dragDistance < 6) {
        const hit = pickInteractive();
        if (hit) {
          hit.onClick();
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetPreset = null;
      const forward = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
      camPos.addScaledVector(forward, -e.deltaY * 0.0022);
      camPos.x = THREE.MathUtils.clamp(camPos.x, -3.35, 3.35);
      camPos.z = THREE.MathUtils.clamp(camPos.z, -3.3, 3.45);
    };

    const dom = renderer.domElement;
    dom.style.cursor = "grab";
    dom.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("wheel", onWheel, { passive: false });

    // Resize handling
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // =========================================================================
    // 10. ANIMATION LOOP (Smooth 60fps)
    // =========================================================================
    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let lightLerp = lightsOnRef.current ? 1 : 0;
    let trainAngle = 0;
    let lidOpenAmount = 0;

    const euler = new THREE.Euler(0, 0, 0, "YXZ");

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      // Smooth preset glide
      if (targetPreset) {
        camPos.lerp(targetPreset.pos, Math.min(1, dt * 4.5));
        // Shortest angular interpolation for yaw
        let diffYaw = targetPreset.yaw - camYaw;
        while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
        while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
        camYaw += diffYaw * Math.min(1, dt * 4.5);
        camPitch += (targetPreset.pitch - camPitch) * Math.min(1, dt * 4.5);

        if (
          camPos.distanceTo(targetPreset.pos) < 0.02 &&
          Math.abs(diffYaw) < 0.015
        ) {
          targetPreset = null;
        }
      }

      // Keyboard walking (WASD / Arrow keys)
      const moveSpeed = 2.6 * dt;
      const fwd = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
      const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
      let moved = false;
      if (keys.has("w") || keys.has("arrowup")) {
        camPos.addScaledVector(fwd, moveSpeed);
        moved = true;
      }
      if (keys.has("s") || keys.has("arrowdown")) {
        camPos.addScaledVector(fwd, -moveSpeed);
        moved = true;
      }
      if (keys.has("a") || keys.has("arrowleft")) {
        camPos.addScaledVector(right, -moveSpeed);
        moved = true;
      }
      if (keys.has("d") || keys.has("arrowright")) {
        camPos.addScaledVector(right, moveSpeed);
        moved = true;
      }
      if (moved) {
        targetPreset = null;
        camPos.x = THREE.MathUtils.clamp(camPos.x, -3.35, 3.35);
        camPos.z = THREE.MathUtils.clamp(camPos.z, -3.3, 3.45);
      }

      camera.position.copy(camPos);
      euler.set(camPitch, camYaw, 0, "YXZ");
      camera.quaternion.setFromEuler(euler);

      // Smooth Light Switch transition
      const targetLight = lightsOnRef.current ? 1 : 0;
      lightLerp += (targetLight - lightLerp) * Math.min(1, dt * 8);

      mainChandelierLight.intensity = 6.5 * lightLerp;
      bedsideLight.intensity = 2.8 * lightLerp;
      ambientLight.intensity = 0.2 + 0.65 * lightLerp;
      chandelierBulbMats.forEach((m) => {
        m.emissiveIntensity = 0.05 + 1.85 * lightLerp;
      });
      lampShadeMats.forEach((m) => {
        m.emissiveIntensity = 0.04 + 0.88 * lightLerp;
      });
      switchLeverPivot.rotation.x = THREE.MathUtils.lerp(0.45, -0.45, lightLerp);
      switchIndicatorMat.color.set(lightsOnRef.current ? "#ffd86b" : "#554422");

      // Fireplace flicker + stoke boost + surprise magic colors
      stokeBoost = Math.max(0, stokeBoost - dt * 0.65);
      const flicker =
        0.85 +
        Math.sin(elapsed * 13.7) * 0.1 +
        Math.sin(elapsed * 23.1) * 0.06 +
        stokeBoost * 0.65;
      fireLight.intensity = (2.15 + (surpriseActive ? 0.6 : 0)) * flicker;
      fireLight.color.set(surpriseActive ? "#ffaa44" : "#ff7b29");

      flameMeshes.forEach((fm, idx) => {
        const p = fm.userData.phase as number;
        fm.scale.y = 0.78 + Math.sin(elapsed * 11 + p) * 0.24 + stokeBoost * 0.45;
        fm.scale.x = 0.9 + Math.cos(elapsed * 9 + p) * 0.14;
        const mat = fm.material as THREE.MeshBasicMaterial;
        if (surpriseActive && idx % 2 === 1) {
          mat.color.set("#36f5b2");
        } else {
          mat.color.copy(fm.userData.baseColor as THREE.Color);
        }
      });

      // Candles flicker
      candleFlames.forEach((cf, idx) => {
        cf.scale.y = 0.9 + Math.sin(elapsed * 10 + idx * 2) * 0.15;
      });

      // Mantel Clock real-time hands
      const nowDate = new Date();
      const mins = nowDate.getMinutes() + nowDate.getSeconds() / 60;
      const hrs = (nowDate.getHours() % 12) + mins / 60;
      minuteHand.rotation.x = (mins / 60) * Math.PI * 2;
      hourHand.rotation.x = (hrs / 12) * Math.PI * 2;

      // Hot Cocoa Steam
      for (const s of steamSpheres) {
        const phase = (elapsed * 0.55 + (s.userData.phase as number)) % 1;
        s.position.y = 0.92 + phase * 0.45;
        s.position.x = -1.1 + Math.sin(elapsed * 2 + phase * 6) * 0.028;
        const m = s.material as THREE.MeshBasicMaterial;
        m.opacity = Math.sin(phase * Math.PI) * 0.26;
      }

      // Exterior Snowfall
      const extArr = extSnowGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < extSnowCount; i++) {
        extArr[i * 3 + 1] -= dt * (0.65 + (i % 5) * 0.12);
        extArr[i * 3] += Math.sin(elapsed * 0.8 + i) * dt * 0.18;
        if (extArr[i * 3 + 1] < -1.0) {
          extArr[i * 3 + 1] = 9.2;
          extArr[i * 3] = (Math.random() - 0.5) * 18;
        }
      }
      extSnowGeo.attributes.position.needsUpdate = true;

      // Undulating Aurora Borealis
      const aPos = auroraGeo.attributes.position;
      for (let i = 0; i < aPos.count; i++) {
        const x = aPos.getX(i);
        const wave = Math.sin(x * 0.22 + elapsed * 0.55) * 0.95;
        aPos.setY(i, auroraBaseY[i] + wave);
      }
      aPos.needsUpdate = true;
      auroraMat.opacity = 0.18 + Math.sin(elapsed * 0.45) * 0.07 + (lightsOnRef.current ? 0 : 0.1);

      // Red Button press animation & pulsing glow
      if (buttonPressAnim > 0) {
        buttonPressAnim = Math.max(0, buttonPressAnim - dt * 3.8);
      }
      redButtonCap.position.y = 0.205 - Math.sin(buttonPressAnim * Math.PI) * 0.038;
      redButtonMat.emissiveIntensity =
        0.55 + Math.sin(elapsed * 3.2) * 0.2 + (surpriseActive ? 0.5 : 0);

      // Christmas Tree fairy lights
      fairyLightMeshes.forEach((f, idx) => {
        if (surpriseActive) {
          const wave = Math.sin(elapsed * 9 - idx * 0.45);
          f.mat.emissiveIntensity = 0.5 + Math.max(0, wave) * 2.2;
        } else {
          f.mat.emissiveIntensity = 0.75 + Math.sin(elapsed * 2.6 + f.phase) * 0.45;
        }
      });
      treeStar.rotation.y += dt * (surpriseActive ? 2.8 : 0.5);

      // === RED BUTTON SURPRISE SHOW ===
      if (surpriseActive) {
        surpriseTimer -= dt;
        const progress = 1 - Math.max(0, surpriseTimer) / SURPRISE_DURATION;

        // 1. Express Train chugs around the tree + steam puffs!
        trainAngle += dt * 1.65;
        trainPivot.rotation.y = trainAngle;

        for (let i = 0; i < trainPuffs.length; i++) {
          const puff = trainPuffs[i];
          const age = (elapsed * 1.5 + i * 0.18) % 1;
          const stackAngle = -trainAngle + 0.11;
          puff.position.set(
            Math.cos(stackAngle) * trackRadius,
            0.24 + age * 0.65,
            Math.sin(stackAngle) * trackRadius
          );
          puff.scale.setScalar(0.6 + age * 1.8);
          (puff.material as THREE.MeshBasicMaterial).opacity =
            Math.sin(age * Math.PI) * 0.6;
        }

        // 2. Pop-up Gift Box lid opens & levitating golden carousel rises & spins!
        lidOpenAmount = Math.min(1, lidOpenAmount + dt * 3.2);
        magicCarousel.visible = true;
        magicCarousel.position.y = 0.35 + lidOpenAmount * 0.92 + Math.sin(elapsed * 3.5) * 0.06;
        magicCarousel.rotation.y += dt * 2.2;
        magicStar.rotation.x += dt * 1.5;
        magicGiftLight.intensity = 2.4 * lidOpenAmount;

        // 3. Indoor swirling golden snowglobe particles
        indoorSnowMat.opacity = Math.min(0.88, indoorSnowMat.opacity + dt * 1.6);

        // 4. Santa's Sleigh streaks across the night sky outside the window!
        sleighGroup.visible = true;
        const sx = THREE.MathUtils.lerp(-14, 15, progress);
        const sy = 4.2 + Math.sin(progress * Math.PI) * 2.1;
        sleighGroup.position.set(sx, sy, -15);
        sleighGroup.rotation.z = Math.cos(progress * Math.PI) * 0.16;

        if (surpriseTimer <= 0) {
          surpriseActive = false;
          sleighGroup.visible = false;
          callbacksRef.current.onSurpriseStateChange(false, surpriseCount);
        }
      } else {
        // Gracefully wind down
        lidOpenAmount = Math.max(0, lidOpenAmount - dt * 1.8);
        if (lidOpenAmount <= 0.01) {
          magicCarousel.visible = false;
          magicGiftLight.intensity = 0;
        } else {
          magicCarousel.position.y = 0.35 + lidOpenAmount * 0.92;
          magicCarousel.rotation.y += dt * 1.2;
          magicGiftLight.intensity = 2.4 * lidOpenAmount;
        }
        indoorSnowMat.opacity = Math.max(0, indoorSnowMat.opacity - dt * 0.9);
        trainPuffs.forEach((p) => {
          (p.material as THREE.MeshBasicMaterial).opacity = 0;
        });
      }

      giftLidPivot.rotation.x = -lidOpenAmount * 1.95;

      // Update indoor snowglobe snow whenever visible
      if (indoorSnowMat.opacity > 0.01) {
        const arr = indoorSnowGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < indoorSnowCount; i++) {
          arr[i * 3 + 1] -= indoorSnowVel[i] * dt;
          arr[i * 3] += Math.cos(elapsed * 1.3 + i) * dt * 0.25;
          arr[i * 3 + 2] += Math.sin(elapsed * 1.1 + i) * dt * 0.25;
          if (arr[i * 3 + 1] < 0.1) {
            arr[i * 3 + 1] = 3.95;
            arr[i * 3] = (Math.random() - 0.5) * 8.0;
            arr[i * 3 + 2] = (Math.random() - 0.5) * 8.0;
          }
        }
        indoorSnowGeo.attributes.position.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      dom.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("wheel", onWheel);
      texturesToDispose.forEach((t) => t.dispose());
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
      sceneRef.current = null;
    };
  }, [sceneRef]);

  return (
    <div
      ref={mountRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        overflow: "hidden",
      }}
    />
  );
}
