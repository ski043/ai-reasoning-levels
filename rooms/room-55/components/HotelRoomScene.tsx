"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  createArtDecoPaintingTexture,
  createBalconyStoneTexture,
  createBuildingFacadeTexture,
  createClockDisplayTexture,
  createConciergeScreenTexture,
  createDecoWallpaperTexture,
  createGlowSpriteTexture,
  createRugTexture,
  createWoodFloorTexture,
} from "@/lib/procedural-textures";
import { RoomSoundEngine } from "@/lib/sound-engine";

export type CameraPresetId =
  | "overview"
  | "balcony"
  | "window"
  | "redButton"
  | "lightSwitch"
  | "concierge";

export interface SceneCallbacks {
  onHoverChange: (label: string | null) => void;
  onLightsChange: (on: boolean) => void;
  onDoorsChange: (open: boolean) => void;
  onMusicChange: (playing: boolean) => void;
  onCelebrationChange: (celebrating: boolean, count: number) => void;
  onOpenBooking: () => void;
  onToast: (message: string) => void;
  onOutsideChange: (outside: boolean) => void;
}

export interface RoomController {
  toggleLights: () => void;
  toggleDoors: () => void;
  pressRedButton: () => void;
  toggleMusic: () => void;
  toggleMute: () => boolean;
  goToPreset: (preset: CameraPresetId) => void;
}

interface HotelRoomSceneProps {
  callbacks: SceneCallbacks;
  controllerRef: React.MutableRefObject<RoomController | null>;
}

interface InteractableEntry {
  object: THREE.Object3D;
  id: string;
  label: () => string;
  onClick: () => void;
}

interface FireworkRocket {
  active: boolean;
  phase: "rising" | "exploded";
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  targetY: number;
  color1: THREE.Color;
  color2: THREE.Color;
  age: number;
  burstIndex: number;
}

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { pos: [number, number, number]; yaw: number; pitch: number; openDoors?: boolean }
> = {
  overview: { pos: [-0.2, 1.65, 2.35], yaw: 0.04, pitch: -0.04 },
  balcony: { pos: [0.0, 1.65, -5.15], yaw: 0.0, pitch: 0.06, openDoors: true },
  window: { pos: [-0.8, 1.65, -2.55], yaw: 0.12, pitch: 0.05 },
  redButton: { pos: [1.35, 1.55, -1.65], yaw: -0.75, pitch: -0.22 },
  lightSwitch: { pos: [-3.15, 1.55, 2.55], yaw: 1.5, pitch: -0.1 },
  concierge: { pos: [2.2, 1.58, -0.35], yaw: -1.55, pitch: -0.22 },
};

export default function HotelRoomScene({
  callbacks,
  controllerRef,
}: HotelRoomSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const callbacksRef = useRef<SceneCallbacks>(callbacks);
  callbacksRef.current = callbacks;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const sound = new RoomSoundEngine();

    // Scene & Renderer
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050816);
    scene.fog = new THREE.FogExp2(0x070d1f, 0.0085);

    const camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.08,
      260
    );
    camera.rotation.order = "YXZ";

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Procedural Textures
    const woodTex = createWoodFloorTexture();
    const wallpaperTex = createDecoWallpaperTexture();
    const rugTex = createRugTexture();
    const stoneTex = createBalconyStoneTexture();
    const paintingTex = createArtDecoPaintingTexture();
    const glowTex = createGlowSpriteTexture();
    const clockDisplay = createClockDisplayTexture();
    const conciergeTex = createConciergeScreenTexture();

    // Shared Materials
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4af5f,
      metalness: 0.86,
      roughness: 0.24,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0x2c1b12,
      roughness: 0.52,
      metalness: 0.08,
    });
    const velvetNavyMat = new THREE.MeshStandardMaterial({
      color: 0x15223d,
      roughness: 0.88,
      metalness: 0.04,
    });
    const velvetBurgundyMat = new THREE.MeshStandardMaterial({
      color: 0x5c1828,
      roughness: 0.86,
      metalness: 0.05,
    });
    const creamLinenMat = new THREE.MeshStandardMaterial({
      color: 0xebe4d8,
      roughness: 0.85,
      metalness: 0.0,
    });
    const darkMarbleMat = new THREE.MeshStandardMaterial({
      color: 0x191d28,
      roughness: 0.22,
      metalness: 0.12,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x9ec5e8,
      transparent: true,
      opacity: 0.18,
      roughness: 0.06,
      metalness: 0.1,
      reflectivity: 0.9,
      depthWrite: false,
    });
    const wroughtIronMat = new THREE.MeshStandardMaterial({
      color: 0x161922,
      metalness: 0.72,
      roughness: 0.42,
    });

    // State
    let lightsOn = true;
    let doorsOpen = false;
    let doorProgress = 0; // 0 = closed, 1 = open
    let celebrationTimer = 0;
    let celebrationCount = 0;
    let redButtonPressAnim = 0;
    let wasOutside = false;

    const interactables: InteractableEntry[] = [];
    const registerInteractable = (
      object: THREE.Object3D,
      id: string,
      label: () => string,
      onClick: () => void
    ) => {
      object.traverse((child) => {
        child.userData.interactableId = id;
      });
      interactables.push({ object, id, label, onClick });
    };

    // ==================== ARCHITECTURE ====================
    // Floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(9.2, 7.6),
      new THREE.MeshStandardMaterial({
        map: woodTex,
        roughness: 0.42,
        metalness: 0.08,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Ceiling
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(9.2, 7.6),
      new THREE.MeshStandardMaterial({
        color: 0x0c1222,
        roughness: 0.85,
      })
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 3.6;
    scene.add(ceiling);

    // Ceiling Brass Crown Molding
    const crownGroup = new THREE.Group();
    const crownNS = new THREE.BoxGeometry(9.15, 0.08, 0.08);
    const crownEW = new THREE.BoxGeometry(0.08, 0.08, 7.55);
    for (const z of [-3.76, 3.76]) {
      const m = new THREE.Mesh(crownNS, brassMat);
      m.position.set(0, 3.55, z);
      crownGroup.add(m);
    }
    for (const x of [-4.56, 4.56]) {
      const m = new THREE.Mesh(crownEW, brassMat);
      m.position.set(x, 3.55, 0);
      crownGroup.add(m);
    }
    scene.add(crownGroup);

    const wallMat = new THREE.MeshStandardMaterial({
      map: wallpaperTex,
      roughness: 0.72,
      metalness: 0.06,
    });

    // West, East, South Walls
    const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.6, 7.6), wallMat);
    westWall.position.set(-4.6, 1.8, 0);
    westWall.receiveShadow = true;
    scene.add(westWall);

    const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.6, 7.6), wallMat);
    eastWall.position.set(4.6, 1.8, 0);
    eastWall.receiveShadow = true;
    scene.add(eastWall);

    const southWall = new THREE.Mesh(new THREE.BoxGeometry(9.38, 3.6, 0.18), wallMat);
    southWall.position.set(0, 1.8, 3.8);
    southWall.receiveShadow = true;
    scene.add(southWall);

    // Baseboards
    const baseMat = darkWoodMat;
    const baseW = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 7.56), baseMat);
    baseW.position.set(-4.49, 0.08, 0);
    scene.add(baseW);
    const baseE = baseW.clone();
    baseE.position.x = 4.49;
    scene.add(baseE);
    const baseS = new THREE.Mesh(new THREE.BoxGeometry(9.16, 0.16, 0.06), baseMat);
    baseS.position.set(0, 0.08, 3.69);
    scene.add(baseS);

    // North Window & Balcony Wall (Z = -3.8)
    // Header beam above windows & doors
    const northHeader = new THREE.Mesh(
      new THREE.BoxGeometry(9.38, 0.56, 0.22),
      wallMat
    );
    northHeader.position.set(0, 3.32, -3.8);
    scene.add(northHeader);

    // Low sills under left & right panoramic windows
    const leftSill = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.36, 0.24), darkMarbleMat);
    leftSill.position.set(-2.9, 0.18, -3.8);
    scene.add(leftSill);

    const rightSill = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.36, 0.24), darkMarbleMat);
    rightSill.position.set(2.9, 0.18, -3.8);
    scene.add(rightSill);

    // Structural pillars flanking the balcony doorway & outer corners
    const pillarGeo = new THREE.BoxGeometry(0.26, 3.6, 0.26);
    for (const px of [-4.52, -1.18, 1.18, 4.52]) {
      const pillar = new THREE.Mesh(pillarGeo, wallMat);
      pillar.position.set(px, 1.8, -3.8);
      scene.add(pillar);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.28, 3.5, 0.04), brassMat);
      trim.position.set(px, 1.75, -3.66);
      scene.add(trim);
    }

    // Panoramic Window Panes & Brass Mullions
    const leftWindow = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 2.7), glassMat);
    leftWindow.position.set(-2.85, 1.7, -3.8);
    scene.add(leftWindow);
    const rightWindow = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 2.7), glassMat);
    rightWindow.position.set(2.85, 1.7, -3.8);
    scene.add(rightWindow);

    // Vertical & horizontal brass mullions on windows
    for (const wx of [-2.85, 2.85]) {
      const vMullion = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.72, 0.05), brassMat);
      vMullion.position.set(wx, 1.7, -3.8);
      scene.add(vMullion);
      const hMullion = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.04, 0.05), brassMat);
      hMullion.position.set(wx, 2.45, -3.8);
      scene.add(hMullion);
    }

    // Velvet Drapes framing windows
    const curtainGeo = new THREE.CylinderGeometry(0.18, 0.24, 3.25, 12);
    for (const cx of [-4.22, -1.42, 1.42, 4.22]) {
      const curtain = new THREE.Mesh(curtainGeo, velvetBurgundyMat);
      curtain.scale.set(1.2, 1, 0.65);
      curtain.position.set(cx, 1.72, -3.55);
      scene.add(curtain);
    }

    // Double French Balcony Doors (Interactive!)
    const leftDoorPivot = new THREE.Group();
    leftDoorPivot.position.set(-1.05, 0, -3.8);
    scene.add(leftDoorPivot);

    const rightDoorPivot = new THREE.Group();
    rightDoorPivot.position.set(1.05, 0, -3.8);
    scene.add(rightDoorPivot);

    const buildFrenchDoorLeaf = (side: -1 | 1): THREE.Group => {
      const leaf = new THREE.Group();
      const offsetX = side === -1 ? 0.52 : -0.52;
      // Brass outer frame
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.09, 0.07), brassMat);
      topBar.position.set(offsetX, 2.98, 0);
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.22, 0.07), brassMat);
      botBar.position.set(offsetX, 0.11, 0);
      const leftBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.02, 0.07), brassMat);
      leftBar.position.set(offsetX - 0.48, 1.51, 0);
      const rightBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.02, 0.07), brassMat);
      rightBar.position.set(offsetX + 0.48, 1.51, 0);
      const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.04, 0.06), brassMat);
      midBar.position.set(offsetX, 1.55, 0);

      const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 2.74), glassMat);
      pane.position.set(offsetX, 1.58, 0);

      // Door handle
      const handleX = side === -1 ? 0.92 : -0.92;
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, 0.22, 10),
        brassMat
      );
      handle.position.set(handleX, 1.15, 0.07);
      const handleOut = handle.clone();
      handleOut.position.z = -0.07;

      leaf.add(topBar, botBar, leftBar, rightBar, midBar, pane, handle, handleOut);
      return leaf;
    };

    const leftLeaf = buildFrenchDoorLeaf(-1);
    const rightLeaf = buildFrenchDoorLeaf(1);
    leftDoorPivot.add(leftLeaf);
    rightDoorPivot.add(rightLeaf);

    const toggleDoors = () => {
      doorsOpen = !doorsOpen;
      sound.playDoorToggle(doorsOpen);
      callbacksRef.current.onDoorsChange(doorsOpen);
      callbacksRef.current.onToast(
        doorsOpen
          ? "Balcony doors opened — step outside into the midnight air"
          : "Balcony doors closed"
      );
    };

    registerInteractable(
      leftDoorPivot,
      "balcony-door-left",
      () => (doorsOpen ? "Balcony Doors — Close" : "Balcony Doors — Open & Step Outside"),
      toggleDoors
    );
    registerInteractable(
      rightDoorPivot,
      "balcony-door-right",
      () => (doorsOpen ? "Balcony Doors — Close" : "Balcony Doors — Open & Step Outside"),
      toggleDoors
    );

    // ==================== BALCONY (Z = -3.8 to -6.4) ====================
    const balconyFloor = new THREE.Mesh(
      new THREE.BoxGeometry(9.4, 0.24, 2.75),
      new THREE.MeshStandardMaterial({
        map: stoneTex,
        roughness: 0.78,
        metalness: 0.05,
      })
    );
    balconyFloor.position.set(0, -0.13, -5.18);
    balconyFloor.receiveShadow = true;
    scene.add(balconyFloor);

    // Balcony Railing & Balusters
    const railTopN = new THREE.Mesh(new THREE.BoxGeometry(9.35, 0.07, 0.09), brassMat);
    railTopN.position.set(0, 1.06, -6.45);
    scene.add(railTopN);

    const railBotN = new THREE.Mesh(new THREE.BoxGeometry(9.35, 0.05, 0.07), wroughtIronMat);
    railBotN.position.set(0, 0.14, -6.45);
    scene.add(railBotN);

    const railTopW = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 2.7), brassMat);
    railTopW.position.set(-4.63, 1.06, -5.1);
    scene.add(railTopW);
    const railTopE = railTopW.clone();
    railTopE.position.x = 4.63;
    scene.add(railTopE);

    const balusterGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.94, 8);
    for (let bx = -4.5; bx <= 4.55; bx += 0.34) {
      const b = new THREE.Mesh(balusterGeo, wroughtIronMat);
      b.position.set(bx, 0.58, -6.45);
      scene.add(b);
    }
    for (let bz = -6.2; bz <= -4.0; bz += 0.36) {
      const bw = new THREE.Mesh(balusterGeo, wroughtIronMat);
      bw.position.set(-4.63, 0.58, bz);
      scene.add(bw);
      const be = bw.clone();
      be.position.x = 4.63;
      scene.add(be);
    }

    // Balcony Bistro Table & 2 Chairs (West side of balcony)
    const bistroGroup = new THREE.Group();
    bistroGroup.position.set(-2.55, 0, -5.25);
    const bistroTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.04, 20),
      darkMarbleMat
    );
    bistroTop.position.y = 0.76;
    const bistroStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.05, 0.74, 12),
      brassMat
    );
    bistroStem.position.y = 0.37;
    const bistroBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.3, 0.04, 16),
      wroughtIronMat
    );
    bistroBase.position.y = 0.02;
    bistroGroup.add(bistroTop, bistroStem, bistroBase);

    for (const cx of [-0.72, 0.72]) {
      const chair = new THREE.Group();
      chair.position.set(cx, 0, 0.08);
      chair.rotation.y = cx < 0 ? 0.55 : -0.55;
      const seat = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.04, 14),
        wroughtIronMat
      );
      seat.position.y = 0.46;
      const back = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.42, 0.035),
        wroughtIronMat
      );
      back.position.set(0, 0.7, -0.2);
      for (const [lx, lz] of [
        [-0.16, -0.16],
        [0.16, -0.16],
        [-0.16, 0.16],
        [0.16, 0.16],
      ]) {
        const leg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.014, 0.014, 0.46, 6),
          wroughtIronMat
        );
        leg.position.set(lx, 0.23, lz);
        chair.add(leg);
      }
      chair.add(seat, back);
      bistroGroup.add(chair);
    }
    scene.add(bistroGroup);

    // Balcony Corner Lanterns
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xffd58a,
      emissive: 0xffaa44,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    for (const lx of [-4.4, 4.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.12), brassMat);
      post.position.set(lx, 1.18, -6.42);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), lanternMat);
      bulb.position.set(lx, 1.32, -6.42);
      scene.add(post, bulb);
    }
    const balconyLight = new THREE.PointLight(0xffb86c, 2.6, 9, 1.6);
    balconyLight.position.set(0, 2.8, -5.0);
    scene.add(balconyLight);

    // Warm Fairy Lights along Balcony Header
    const fairyMat = new THREE.MeshBasicMaterial({ color: 0xffe29a });
    const fairyGeo = new THREE.SphereGeometry(0.025, 8, 8);
    for (let fx = -4.2; fx <= 4.25; fx += 0.42) {
      const bulb = new THREE.Mesh(fairyGeo, fairyMat);
      const sag = Math.sin(((fx + 4.2) / 8.4) * Math.PI * 3) * 0.09;
      bulb.position.set(fx, 3.04 - Math.abs(sag), -3.96);
      scene.add(bulb);
    }

    // ==================== FURNITURE & INTERACTABLES ====================

    // 1. Art Deco Rug
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 3.1),
      new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.92 })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0.35, 0.008, 0.15);
    rug.receiveShadow = true;
    scene.add(rug);

    // 2. King Canopy Bed (West Wall)
    const bedGroup = new THREE.Group();
    bedGroup.position.set(-3.15, 0, 0.55);

    const bedFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 0.32, 2.15),
      darkWoodMat
    );
    bedFrame.position.y = 0.22;
    bedFrame.castShadow = true;
    bedFrame.receiveShadow = true;

    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(2.22, 0.28, 2.02),
      creamLinenMat
    );
    mattress.position.y = 0.48;
    mattress.castShadow = true;
    mattress.receiveShadow = true;

    const throwBlanket = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.3, 2.06),
      velvetBurgundyMat
    );
    throwBlanket.position.set(0.66, 0.48, 0);

    const headboard = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 1.48, 2.26),
      velvetNavyMat
    );
    headboard.position.set(-1.18, 0.95, 0);
    const headboardBrass = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.06, 2.3),
      brassMat
    );
    headboardBrass.position.set(-1.18, 1.7, 0);

    // 4 Brass Canopy Posts
    const postGeo = new THREE.CylinderGeometry(0.025, 0.025, 2.45, 10);
    for (const [px, pz] of [
      [-1.16, -1.06],
      [-1.16, 1.06],
      [1.14, -1.06],
      [1.14, 1.06],
    ]) {
      const p = new THREE.Mesh(postGeo, brassMat);
      p.position.set(px, 1.24, pz);
      bedGroup.add(p);
    }

    // Pillows
    const pillowGeo = new THREE.BoxGeometry(0.45, 0.16, 0.72);
    for (const pz of [-0.48, 0.48]) {
      const pil = new THREE.Mesh(pillowGeo, creamLinenMat);
      pil.position.set(-0.82, 0.68, pz);
      pil.rotation.z = -0.18;
      bedGroup.add(pil);
    }

    bedGroup.add(bedFrame, mattress, throwBlanket, headboard, headboardBrass);
    scene.add(bedGroup);

    // Nightstands & Warm Bedside Lamps
    const lampShadeMat = new THREE.MeshStandardMaterial({
      color: 0xffe4b3,
      emissive: 0xffb35c,
      emissiveIntensity: 1.4,
      roughness: 0.4,
    });
    const bedsideLights: THREE.PointLight[] = [];

    for (const nz of [-0.95, 2.05]) {
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.56, 0.55),
        darkWoodMat
      );
      stand.position.set(-4.15, 0.28, nz);
      stand.castShadow = true;
      scene.add(stand);

      const lampBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.1, 0.26, 12),
        brassMat
      );
      lampBase.position.set(-4.15, 0.69, nz);
      scene.add(lampBase);

      const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.18, 0.22, 16),
        lampShadeMat
      );
      shade.position.set(-4.15, 0.9, nz);
      scene.add(shade);

      const light = new THREE.PointLight(0xffb86b, 2.2, 5.5, 1.8);
      light.position.set(-3.95, 1.0, nz);
      scene.add(light);
      bedsideLights.push(light);
    }

    // 3. THE LIGHT SWITCH (West Wall, easy to spot near bedside/entry)
    const switchGroup = new THREE.Group();
    switchGroup.position.set(-4.5, 1.38, 2.72);
    switchGroup.rotation.y = Math.PI / 2;

    const switchPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.22, 0.02),
      brassMat
    );
    const switchLeverPivot = new THREE.Group();
    switchLeverPivot.position.set(0, 0, 0.015);
    const switchLever = new THREE.Mesh(
      new THREE.BoxGeometry(0.028, 0.075, 0.045),
      brassMat
    );
    switchLever.position.set(0, 0, 0.02);
    switchLeverPivot.add(switchLever);
    switchLeverPivot.rotation.x = -0.35; // Up = ON

    // Subtle pilot indicator LED so switch is always discoverable even in the dark
    const switchPilotMat = new THREE.MeshBasicMaterial({ color: 0xffe082 });
    const switchPilot = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 10, 10),
      switchPilotMat
    );
    switchPilot.position.set(0, 0.075, 0.015);

    const switchHaloLight = new THREE.PointLight(0xffd27d, 0.35, 1.4, 2);
    switchHaloLight.position.set(0, 0, 0.12);

    switchGroup.add(switchPlate, switchLeverPivot, switchPilot, switchHaloLight);
    scene.add(switchGroup);

    // 4. Art Deco Lounge Sofa & Champagne Coffee Table
    const sofaGroup = new THREE.Group();
    sofaGroup.position.set(1.6, 0, 1.35);
    sofaGroup.rotation.y = -0.42;

    const sofaSeat = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.36, 0.88),
      velvetNavyMat
    );
    sofaSeat.position.y = 0.28;
    sofaSeat.castShadow = true;
    sofaSeat.receiveShadow = true;

    const sofaBack = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.56, 0.22),
      velvetNavyMat
    );
    sofaBack.position.set(0, 0.64, 0.34);

    const sofaArmL = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.44, 0.88),
      velvetNavyMat
    );
    sofaArmL.position.set(-0.96, 0.5, 0);
    const sofaArmR = sofaArmL.clone();
    sofaArmR.position.x = 0.96;

    const sofaTrim = new THREE.Mesh(
      new THREE.BoxGeometry(2.14, 0.05, 0.9),
      brassMat
    );
    sofaTrim.position.y = 0.1;

    sofaGroup.add(sofaSeat, sofaBack, sofaArmL, sofaArmR, sofaTrim);
    scene.add(sofaGroup);

    // Coffee Table + Champagne Bucket & Two Flutes
    const tableGroup = new THREE.Group();
    tableGroup.position.set(0.45, 0, -0.05);

    const tableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.68, 0.05, 28),
      darkMarbleMat
    );
    tableTop.position.y = 0.44;
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;

    const tableRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.018, 10, 32),
      brassMat
    );
    tableRim.rotation.x = Math.PI / 2;
    tableRim.position.y = 0.44;

    const tableBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.36, 0.42, 16),
      brassMat
    );
    tableBase.position.y = 0.21;

    // Silver Ice Bucket + Champagne Bottle
    const bucketMat = new THREE.MeshStandardMaterial({
      color: 0xdce4ee,
      metalness: 0.92,
      roughness: 0.16,
    });
    const bucket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.1, 0.24, 18),
      bucketMat
    );
    bucket.position.set(-0.08, 0.58, -0.04);

    const bottleGroup = new THREE.Group();
    bottleGroup.position.set(-0.08, 0.72, -0.04);
    bottleGroup.rotation.z = 0.18;
    const bottleBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.048, 0.26, 14),
      new THREE.MeshStandardMaterial({
        color: 0x11351c,
        roughness: 0.15,
        metalness: 0.2,
      })
    );
    const bottleNeck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.042, 0.14, 14),
      brassMat
    );
    bottleNeck.position.y = 0.18;
    bottleGroup.add(bottleBody, bottleNeck);

    // Two Champagne Flutes
    const fluteGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xfff3c4,
      transparent: true,
      opacity: 0.55,
      roughness: 0.08,
      metalness: 0.1,
    });
    for (const [fx, fz] of [
      [0.2, 0.12],
      [0.28, -0.1],
    ]) {
      const fluteStem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.008, 0.12, 8),
        fluteGlassMat
      );
      fluteStem.position.set(fx, 0.53, fz);
      const fluteBowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.018, 0.14, 12),
        fluteGlassMat
      );
      fluteBowl.position.set(fx, 0.65, fz);
      tableGroup.add(fluteStem, fluteBowl);
    }

    tableGroup.add(tableTop, tableRim, tableBase, bucket, bottleGroup);
    scene.add(tableGroup);

    registerInteractable(
      tableGroup,
      "champagne",
      () => "Champagne Bucket — Clink Glasses",
      () => {
        sound.playToastClink();
        callbacksRef.current.onToast("Cheers to the New Year from Suite 55!");
      }
    );

    // 5. THE RED BUTTON PEDESTAL (North-East Window Showcase)
    const pedestalGroup = new THREE.Group();
    pedestalGroup.position.set(2.35, 0, -2.55);

    const pedBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.36, 0.08, 20),
      brassMat
    );
    pedBase.position.y = 0.04;

    const pedColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.24, 0.94, 20),
      darkMarbleMat
    );
    pedColumn.position.y = 0.55;
    pedColumn.castShadow = true;

    const pedTopRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.24, 0.07, 24),
      brassMat
    );
    pedTopRing.position.y = 1.04;

    const pedVelvet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.03, 24),
      velvetBurgundyMat
    );
    pedVelvet.position.y = 1.085;

    const buttonCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 0.05, 24),
      brassMat
    );
    buttonCollar.position.y = 1.11;

    const redButtonMat = new THREE.MeshStandardMaterial({
      color: 0xe61c2e,
      emissive: 0xc90f22,
      emissiveIntensity: 0.95,
      roughness: 0.18,
      metalness: 0.12,
    });
    const redButtonDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62),
      redButtonMat
    );
    redButtonDome.position.y = 1.12;

    const redButtonGlow = new THREE.PointLight(0xff2942, 1.4, 3.2, 2);
    redButtonGlow.position.set(0, 1.32, 0);

    pedestalGroup.add(
      pedBase,
      pedColumn,
      pedTopRing,
      pedVelvet,
      buttonCollar,
      redButtonDome,
      redButtonGlow
    );
    scene.add(pedestalGroup);

    // 6. Concierge Writing Desk & Booking Terminal (East Wall)
    const deskGroup = new THREE.Group();
    deskGroup.position.set(3.9, 0, -0.45);

    const deskTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.06, 1.85),
      darkWoodMat
    );
    deskTop.position.y = 0.76;
    deskTop.castShadow = true;
    deskTop.receiveShadow = true;

    for (const [dx, dz] of [
      [-0.36, -0.82],
      [0.36, -0.82],
      [-0.36, 0.82],
      [0.36, 0.82],
    ]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.02, 0.74, 10),
        brassMat
      );
      leg.position.set(dx, 0.37, dz);
      deskGroup.add(leg);
    }

    // Concierge Booking Tablet Stand
    const tabletStand = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.24, 0.42),
      brassMat
    );
    tabletStand.position.set(0.06, 0.92, 0);
    tabletStand.rotation.z = 0.32;

    const tabletScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.38, 0.22),
      new THREE.MeshBasicMaterial({ map: conciergeTex })
    );
    tabletScreen.position.set(0.026, 0.925, 0);
    tabletScreen.rotation.y = -Math.PI / 2;
    tabletScreen.rotation.order = "YXZ";
    tabletScreen.rotation.x = -0.32;

    // Desk Banker's Lamp
    const deskLampBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.09, 0.32, 12),
      brassMat
    );
    deskLampBase.position.set(0.15, 0.94, -0.62);
    const deskLampShade = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.08, 0.26),
      new THREE.MeshStandardMaterial({
        color: 0x1e6b48,
        emissive: 0x145236,
        emissiveIntensity: 0.9,
        roughness: 0.2,
      })
    );
    deskLampShade.position.set(0.09, 1.12, -0.62);

    deskGroup.add(deskTop, tabletStand, tabletScreen, deskLampBase, deskLampShade);
    scene.add(deskGroup);

    registerInteractable(
      deskGroup,
      "concierge-desk",
      () => "Concierge Ledger — Check Availability & Book Suite 55",
      () => {
        sound.playUiChime();
        callbacksRef.current.onOpenBooking();
      }
    );

    // Framed Art Deco Painting above the Desk
    const paintingFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 1.18, 1.54),
      brassMat
    );
    paintingFrame.position.set(4.48, 2.02, -0.45);
    const paintingCanvas = new THREE.Mesh(
      new THREE.PlaneGeometry(1.44, 1.08),
      new THREE.MeshStandardMaterial({ map: paintingTex, roughness: 0.45 })
    );
    paintingCanvas.position.set(4.44, 2.02, -0.45);
    paintingCanvas.rotation.y = -Math.PI / 2;
    scene.add(paintingFrame, paintingCanvas);

    // 7. Vintage Vinyl Turntable Credenza (South-East Wall)
    const vinylGroup = new THREE.Group();
    vinylGroup.position.set(3.95, 0, 1.85);

    const credenza = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.72, 1.15),
      darkWoodMat
    );
    credenza.position.y = 0.36;
    const turntableBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.1, 0.54),
      darkWoodMat
    );
    turntableBox.position.y = 0.77;
    const vinylDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.015, 24),
      new THREE.MeshStandardMaterial({
        color: 0x0e0f14,
        roughness: 0.25,
        metalness: 0.45,
      })
    );
    vinylDisc.position.set(0, 0.83, -0.02);
    const vinylLabel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.018, 16),
      new THREE.MeshStandardMaterial({ color: 0xc93042, roughness: 0.5 })
    );
    vinylLabel.position.set(0, 0.832, -0.02);

    const tonearm = new THREE.Mesh(
      new THREE.BoxGeometry(0.015, 0.015, 0.22),
      brassMat
    );
    tonearm.position.set(-0.14, 0.85, 0.12);
    tonearm.rotation.y = 0.4;

    vinylGroup.add(credenza, turntableBox, vinylDisc, vinylLabel, tonearm);
    scene.add(vinylGroup);

    const toggleMusic = () => {
      const playing = sound.toggleMusic();
      callbacksRef.current.onMusicChange(playing);
      callbacksRef.current.onToast(
        playing ? "Midnight vinyl record playing" : "Vinyl record paused"
      );
    };

    registerInteractable(
      vinylGroup,
      "vinyl-player",
      () =>
        sound.isMusicEnabled()
          ? "Vinyl Turntable — Pause Midnight Jazz"
          : "Vinyl Turntable — Play Midnight Jazz",
      toggleMusic
    );

    // 8. South Wall Fireplace & Midnight Countdown Clock
    const hearthGroup = new THREE.Group();
    hearthGroup.position.set(0, 0, 3.55);

    const mantelSurround = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.38, 0.38),
      darkMarbleMat
    );
    mantelSurround.position.y = 0.69;

    const mantelShelf = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 0.09, 0.46),
      brassMat
    );
    mantelShelf.position.y = 1.42;

    const firebox = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.78, 0.28),
      new THREE.MeshBasicMaterial({ color: 0x090608 })
    );
    firebox.position.set(0, 0.46, -0.08);

    const emberMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a });
    const embers: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const ember = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.11 + (i % 3) * 0.03, 0),
        emberMat
      );
      ember.position.set(-0.38 + i * 0.15, 0.22 + (i % 2) * 0.06, -0.14);
      hearthGroup.add(ember);
      embers.push(ember);
    }

    const fireLight = new THREE.PointLight(0xff6b2b, 2.8, 7.5, 1.8);
    fireLight.position.set(0, 0.55, -0.45);

    // Midnight Countdown Clock on the Mantel
    const clockFrame = new THREE.Mesh(
      new THREE.BoxGeometry(1.36, 0.54, 0.1),
      brassMat
    );
    clockFrame.position.set(0, 1.86, -0.05);
    const clockFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.26, 0.44),
      new THREE.MeshBasicMaterial({ map: clockDisplay.texture })
    );
    clockFace.position.set(0, 1.86, -0.105);
    clockFace.rotation.y = Math.PI;

    hearthGroup.add(mantelSurround, mantelShelf, firebox, fireLight, clockFrame, clockFace);
    scene.add(hearthGroup);

    // Suite 55 Entrance Door (South-West)
    const entryDoor = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 2.35, 0.08),
      darkWoodMat
    );
    entryDoor.position.set(-3.0, 1.18, 3.68);
    const entryFrame = new THREE.Mesh(
      new THREE.BoxGeometry(1.26, 2.42, 0.05),
      brassMat
    );
    entryFrame.position.set(-3.0, 1.21, 3.7);
    scene.add(entryDoor, entryFrame);

    // 9. Art Deco Tiered Chandelier
    const chandelierGroup = new THREE.Group();
    chandelierGroup.position.set(0, 3.05, 0);

    const chanRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.55, 10),
      brassMat
    );
    chanRod.position.y = 0.28;

    const chanRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.028, 12, 32),
      brassMat
    );
    chanRingOuter.rotation.x = Math.PI / 2;

    const chanRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.024, 12, 24),
      brassMat
    );
    chanRingInner.rotation.x = Math.PI / 2;
    chanRingInner.position.y = -0.16;

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff0cc,
      emissive: 0xffc66e,
      emissiveIntensity: 2.0,
      roughness: 0.2,
    });
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI * 2) / 8;
      const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.16, 10), bulbMat);
      bulb.position.set(Math.cos(ang) * 0.75, -0.05, Math.sin(ang) * 0.75);
      chandelierGroup.add(bulb);
    }

    chandelierGroup.add(chanRod, chanRingOuter, chanRingInner);
    scene.add(chandelierGroup);

    // ==================== LIGHTING ====================
    const ambientLight = new THREE.AmbientLight(0x4c6699, 0.65);
    scene.add(ambientLight);

    const moonlight = new THREE.DirectionalLight(0x88b2ff, 0.85);
    moonlight.position.set(-12, 18, -30);
    scene.add(moonlight);

    const mainChandelierLight = new THREE.PointLight(0xffcf87, 16, 16, 1.5);
    mainChandelierLight.position.set(0, 2.7, 0);
    mainChandelierLight.castShadow = true;
    mainChandelierLight.shadow.mapSize.set(1024, 1024);
    mainChandelierLight.shadow.bias = -0.002;
    scene.add(mainChandelierLight);

    const warmFillLight = new THREE.PointLight(0xffb969, 4.5, 11, 1.6);
    warmFillLight.position.set(2.4, 2.4, -0.4);
    scene.add(warmFillLight);

    const skyFlashLight = new THREE.PointLight(0xffd27d, 0, 95, 1.3);
    skyFlashLight.position.set(0, 14, -22);
    scene.add(skyFlashLight);

    const toggleLights = () => {
      lightsOn = !lightsOn;
      sound.playLightSwitch(lightsOn);
      callbacksRef.current.onLightsChange(lightsOn);
      callbacksRef.current.onToast(
        lightsOn
          ? "Suite lights switched on"
          : "Suite lights dimmed — moonlight & skyline glow"
      );
    };

    registerInteractable(
      switchGroup,
      "light-switch",
      () => (lightsOn ? "Brass Light Switch — Turn Lights Off" : "Brass Light Switch — Turn Lights On"),
      toggleLights
    );

    // ==================== EXTERIOR: SKYLINE, STARS, MOON, HARBOR, SNOW ====================
    // Starfield
    const starCount = 650;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.45;
      const r = 110 + Math.random() * 60;
      starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      starPos[i * 3 + 1] = Math.cos(phi) * r * 0.7 + 12;
      starPos[i * 3 + 2] = -Math.abs(Math.sin(phi) * Math.sin(theta) * r) - 25;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xe8f1ff,
        size: 0.75,
        map: glowTex,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    scene.add(stars);

    // Luminous Moon
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff3d1 })
    );
    moon.position.set(-22, 26, -85);
    scene.add(moon);

    const moonHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xb7d4ff,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    moonHalo.position.copy(moon.position);
    moonHalo.scale.set(18, 18, 1);
    scene.add(moonHalo);

    // Dark Reflective Harbor Water far below
    const harbor = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 140),
      new THREE.MeshStandardMaterial({
        color: 0x060d1c,
        roughness: 0.22,
        metalness: 0.65,
      })
    );
    harbor.rotation.x = -Math.PI / 2;
    harbor.position.set(0, -24, -65);
    scene.add(harbor);

    // Procedural Midnight City Skyline (42 Skyscrapers)
    const facadeTextures = [1, 2, 3, 4, 5, 6].map((seed) =>
      createBuildingFacadeTexture(seed)
    );
    const beacons: THREE.Mesh[] = [];
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b4e });

    let bSeed = 42;
    const bRand = () => {
      bSeed = (bSeed * 1664525 + 1013904223) % 4294967296;
      return bSeed / 4294967296;
    };

    for (let i = 0; i < 44; i++) {
      const tier = i % 3;
      const bx = -72 + (i / 43) * 144 + (bRand() - 0.5) * 4;
      const bz = -28 - tier * 18 - bRand() * 14;
      const bw = 3.2 + bRand() * 4.4;
      const bd = 3.2 + bRand() * 4.4;
      const bh = 22 + bRand() * (tier === 1 ? 34 : 26);

      const facadeTex = facadeTextures[i % facadeTextures.length];
      const bMat = new THREE.MeshStandardMaterial({
        map: facadeTex,
        emissiveMap: facadeTex,
        emissive: new THREE.Color(0xffe1b0),
        emissiveIntensity: 0.85,
        roughness: 0.5,
      });

      const building = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), bMat);
      building.position.set(bx, -24 + bh / 2, bz);
      scene.add(building);

      // Art Deco Spire on taller buildings
      if (bh > 38) {
        const spire = new THREE.Mesh(
          new THREE.ConeGeometry(0.45, 5.5, 6),
          brassMat
        );
        spire.position.set(bx, -24 + bh + 2.75, bz);
        scene.add(spire);

        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), beaconMat);
        beacon.position.set(bx, -24 + bh + 5.6, bz);
        scene.add(beacon);
        beacons.push(beacon);
      }
    }

    // Falling Winter Snow (Outside Z < -3.95)
    const snowCount = 650;
    const snowPositions = new Float32Array(snowCount * 3);
    const snowSpeeds = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      snowPositions[i * 3] = (Math.random() - 0.5) * 28;
      snowPositions[i * 3 + 1] = Math.random() * 16 - 2;
      snowPositions[i * 3 + 2] = -4.0 - Math.random() * 24;
      snowSpeeds[i] = 0.55 + Math.random() * 0.85;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPositions, 3));
    const snowPoints = new THREE.Points(
      snowGeo,
      new THREE.PointsMaterial({
        color: 0xe6f2ff,
        size: 0.14,
        map: glowTex,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    scene.add(snowPoints);

    // ==================== 3D FIREWORKS & INDOOR CONFETTI ====================
    const MAX_BURSTS = 10;
    const PARTICLES_PER_BURST = 96;
    const TOTAL_FW_PARTICLES = MAX_BURSTS * PARTICLES_PER_BURST;

    const fwPositions = new Float32Array(TOTAL_FW_PARTICLES * 3);
    const fwColors = new Float32Array(TOTAL_FW_PARTICLES * 3);
    const fwVelocities = new Float32Array(TOTAL_FW_PARTICLES * 3);
    const fwLives = new Float32Array(TOTAL_FW_PARTICLES);
    const fwMaxLives = new Float32Array(TOTAL_FW_PARTICLES);

    // Hide initially far below
    for (let i = 0; i < TOTAL_FW_PARTICLES; i++) {
      fwPositions[i * 3 + 1] = -999;
      fwLives[i] = 0;
      fwMaxLives[i] = 1;
    }

    const fwGeo = new THREE.BufferGeometry();
    fwGeo.setAttribute("position", new THREE.BufferAttribute(fwPositions, 3));
    fwGeo.setAttribute("color", new THREE.BufferAttribute(fwColors, 3));
    const fwPoints = new THREE.Points(
      fwGeo,
      new THREE.PointsMaterial({
        size: 1.15,
        map: glowTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    fwPoints.frustumCulled = false;
    scene.add(fwPoints);

    let nextBurstSlot = 0;
    const rockets: FireworkRocket[] = [];
    const fireworkPalettes: Array<[number, number]> = [
      [0xffd66b, 0xff6e40], // Gold & Amber
      [0xff3d6e, 0xffd1e0], // Ruby & Rose
      [0x4df0ff, 0x99b8ff], // Electric Cyan & Ice
      [0x5cff9d, 0xffe67a], // Emerald & Champagne
      [0xc77dff, 0xffd66b], // Royal Violet & Gold
    ];

    const spawnFireworkRocket = (loud: boolean, paletteOffset = 0) => {
      const [c1, c2] =
        fireworkPalettes[
          (Math.floor(Math.random() * fireworkPalettes.length) + paletteOffset) %
            fireworkPalettes.length
        ];
      const startX = (Math.random() - 0.5) * 38;
      const startZ = -26 - Math.random() * 24;
      const targetY = 10 + Math.random() * 14;
      rockets.push({
        active: true,
        phase: "rising",
        pos: new THREE.Vector3(startX, -6, startZ),
        vel: new THREE.Vector3((Math.random() - 0.5) * 2.5, 22 + Math.random() * 8, 0),
        targetY,
        color1: new THREE.Color(c1),
        color2: new THREE.Color(c2),
        age: 0,
        burstIndex: nextBurstSlot++ % MAX_BURSTS,
      });
      if (loud) {
        sound.playFireworkLaunch();
      }
    };

    const explodeRocket = (rocket: FireworkRocket, loud: boolean) => {
      rocket.phase = "exploded";
      rocket.active = false;

      const baseIdx = rocket.burstIndex * PARTICLES_PER_BURST;
      const ringStyle = Math.random() < 0.3;

      for (let i = 0; i < PARTICLES_PER_BURST; i++) {
        const idx = baseIdx + i;
        fwPositions[idx * 3] = rocket.pos.x;
        fwPositions[idx * 3 + 1] = rocket.pos.y;
        fwPositions[idx * 3 + 2] = rocket.pos.z;

        let vx: number;
        let vy: number;
        let vz: number;
        if (ringStyle) {
          const ang = (i / PARTICLES_PER_BURST) * Math.PI * 2;
          const speed = 7.5 + Math.random() * 2.2;
          vx = Math.cos(ang) * speed;
          vy = Math.sin(ang) * speed;
          vz = (Math.random() - 0.5) * 2.2;
        } else {
          const u = Math.random();
          const v = Math.random();
          const theta = u * Math.PI * 2;
          const phi = Math.acos(2 * v - 1);
          const speed = 4.5 + Math.random() * 7.5;
          vx = Math.sin(phi) * Math.cos(theta) * speed;
          vy = Math.cos(phi) * speed;
          vz = Math.sin(phi) * Math.sin(theta) * speed;
        }

        fwVelocities[idx * 3] = vx;
        fwVelocities[idx * 3 + 1] = vy;
        fwVelocities[idx * 3 + 2] = vz;

        const c = i % 3 === 0 ? rocket.color2 : rocket.color1;
        fwColors[idx * 3] = c.r;
        fwColors[idx * 3 + 1] = c.g;
        fwColors[idx * 3 + 2] = c.b;

        const life = 1.6 + Math.random() * 1.1;
        fwLives[idx] = life;
        fwMaxLives[idx] = life;
      }

      skyFlashLight.color.copy(rocket.color1);
      skyFlashLight.intensity = loud ? 22 : 6;
      if (loud) {
        sound.playFireworkBurst(0.85 + Math.random() * 0.2);
      }
    };

    // Indoor Golden Confetti System (triggered by the Red Button!)
    const CONFETTI_COUNT = 280;
    const confPositions = new Float32Array(CONFETTI_COUNT * 3);
    const confColors = new Float32Array(CONFETTI_COUNT * 3);
    const confVels = new Float32Array(CONFETTI_COUNT * 3);
    const confLives = new Float32Array(CONFETTI_COUNT);

    const confPalette = [
      new THREE.Color(0xffd76a),
      new THREE.Color(0xff5277),
      new THREE.Color(0xfff4cc),
      new THREE.Color(0x70e4ff),
    ];
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      confPositions[i * 3 + 1] = -99;
      const c = confPalette[i % confPalette.length];
      confColors[i * 3] = c.r;
      confColors[i * 3 + 1] = c.g;
      confColors[i * 3 + 2] = c.b;
    }
    const confGeo = new THREE.BufferGeometry();
    confGeo.setAttribute("position", new THREE.BufferAttribute(confPositions, 3));
    confGeo.setAttribute("color", new THREE.BufferAttribute(confColors, 3));
    const confettiPoints = new THREE.Points(
      confGeo,
      new THREE.PointsMaterial({
        size: 0.085,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
      })
    );
    confettiPoints.frustumCulled = false;
    scene.add(confettiPoints);

    const triggerIndoorConfetti = () => {
      for (let i = 0; i < CONFETTI_COUNT; i++) {
        confPositions[i * 3] = (Math.random() - 0.5) * 7.6;
        confPositions[i * 3 + 1] = 2.6 + Math.random() * 1.1;
        confPositions[i * 3 + 2] = (Math.random() - 0.5) * 6.2;
        confVels[i * 3] = (Math.random() - 0.5) * 0.9;
        confVels[i * 3 + 1] = -0.35 - Math.random() * 0.55;
        confVels[i * 3 + 2] = (Math.random() - 0.5) * 0.9;
        confLives[i] = 5.5 + Math.random() * 3.5;
      }
    };

    const scheduledTimeouts: number[] = [];

    const pressRedButton = () => {
      sound.ensureStarted();
      celebrationCount++;
      celebrationTimer = 9.5;
      redButtonPressAnim = 1.0;

      sound.playRedButtonPress();
      const popTimer = window.setTimeout(() => sound.playChampagnePop(), 950);
      scheduledTimeouts.push(popTimer);

      triggerIndoorConfetti();
      callbacksRef.current.onCelebrationChange(true, celebrationCount);
      callbacksRef.current.onToast(
        celebrationCount === 1
          ? "Midnight! Happy New Year from Suite 55!"
          : `Encore Midnight Finale #${celebrationCount}!`
      );

      // Choreographed 12-rocket fireworks wave
      for (let w = 0; w < 12; w++) {
        const delay = 350 + w * 580 + Math.random() * 180;
        const t = window.setTimeout(() => {
          spawnFireworkRocket(true, celebrationCount);
        }, delay);
        scheduledTimeouts.push(t);
      }
    };

    registerInteractable(
      pedestalGroup,
      "red-button",
      () =>
        celebrationTimer > 0
          ? "The Red Button — Press Again for Another Finale!"
          : "The Red Button — Press for Midnight Surprise",
      pressRedButton
    );

    // ==================== CAMERA & MOVEMENT CONTROLS ====================
    const camPos = new THREE.Vector3(...CAMERA_PRESETS.overview.pos);
    let yaw = CAMERA_PRESETS.overview.yaw;
    let pitch = CAMERA_PRESETS.overview.pitch;
    let targetYaw = yaw;
    let targetPitch = pitch;

    let glideActive = false;
    const glideTargetPos = new THREE.Vector3();
    let glideTargetYaw = 0;
    let glideTargetPitch = 0;

    const goToPreset = (presetId: CameraPresetId) => {
      const p = CAMERA_PRESETS[presetId];
      if (p.openDoors && !doorsOpen) {
        doorsOpen = true;
        sound.playDoorToggle(true);
        callbacksRef.current.onDoorsChange(true);
      }
      hoveredEntry = null;
      renderer.domElement.style.cursor = "grab";
      callbacksRef.current.onHoverChange(null);
      glideActive = true;
      glideTargetPos.set(...p.pos);
      glideTargetYaw = p.yaw;
      glideTargetPitch = p.pitch;
    };

    controllerRef.current = {
      toggleLights,
      toggleDoors,
      pressRedButton,
      toggleMusic,
      toggleMute: () => sound.toggleMute(),
      goToPreset,
    };

    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const k = e.key.toLowerCase();
      keys.add(k);
      if (
        k === "w" ||
        k === "a" ||
        k === "s" ||
        k === "d" ||
        k === "arrowup" ||
        k === "arrowdown" ||
        k === "arrowleft" ||
        k === "arrowright"
      ) {
        glideActive = false;
      }
      if (k === "l") toggleLights();
      if (k === "b") toggleDoors();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    // Mouse Look & Raycast Clicking
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let isDragging = false;
    let dragDistance = 0;
    let lastMouseX = 0;
    let lastMouseY = 0;
    let hoveredEntry: InteractableEntry | null = null;

    const findInteractableAt = (clientX: number, clientY: number): InteractableEntry | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const roots = interactables.map((entry) => entry.object);
      const hits = raycaster.intersectObjects(roots, true);
      if (hits.length === 0) return null;

      const hitId = hits[0].object.userData.interactableId as string | undefined;
      if (!hitId) return null;
      return interactables.find((entry) => entry.id === hitId) ?? null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      sound.ensureStarted();
      isDragging = true;
      dragDistance = 0;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isDragging) {
        const dx = e.clientX - lastMouseX;
        const dy = e.clientY - lastMouseY;
        dragDistance += Math.abs(dx) + Math.abs(dy);
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;

        if (dragDistance > 3) {
          glideActive = false;
          targetYaw -= dx * 0.0042;
          targetPitch = Math.max(-1.05, Math.min(1.05, targetPitch - dy * 0.0038));
        }
      } else {
        const found = findInteractableAt(e.clientX, e.clientY);
        if (found !== hoveredEntry) {
          hoveredEntry = found;
          renderer.domElement.style.cursor = found ? "pointer" : "grab";
          callbacksRef.current.onHoverChange(found ? found.label() : null);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      if (dragDistance <= 6) {
        const hit = findInteractableAt(e.clientX, e.clientY);
        if (hit) {
          hit.onClick();
          callbacksRef.current.onHoverChange(hit.label());
        }
      }
    };

    renderer.domElement.style.cursor = "grab";
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    // Resize Observer
    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    // ==================== ANIMATION LOOP ====================
    const clock = new THREE.Clock();
    let elapsedTotal = 0;
    let ambientFireworkCooldown = 4.5;
    let rafId = 0;
    const countdownStartSeconds = 118; // 23:58:02 ticking toward midnight

    const clampPlayerPosition = (pos: THREE.Vector3) => {
      // X bounds inside room or balcony
      pos.x = Math.max(-4.1, Math.min(4.1, pos.x));

      // Z bounds: can step out onto balcony through the open double doorway (|x| < 0.92)
      const inDoorwayX = Math.abs(pos.x) < 0.92;
      const doorsPassable = doorProgress > 0.55;

      if (pos.z < -3.45 && pos.z > -4.15) {
        if (!inDoorwayX || !doorsPassable) {
          // Push back to whichever side the player is currently on
          if (camPos.z >= -3.8) {
            pos.z = Math.max(pos.z, -3.45);
          } else {
            pos.z = Math.min(pos.z, -4.15);
          }
        }
      }

      // South wall & outer balcony railing
      pos.z = Math.min(3.25, Math.max(-6.0, pos.z));

      // Keep out of bed footprint
      if (pos.x < -1.85 && pos.z > -0.65 && pos.z < 1.8) {
        pos.x = -1.85;
      }
      // Keep out of desk footprint
      if (pos.x > 3.25 && pos.z > -1.45 && pos.z < 0.55) {
        pos.x = 3.25;
      }
    };

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      elapsedTotal += dt;

      // 1. Camera glide or WASD movement
      if (glideActive) {
        camPos.lerp(glideTargetPos, 1 - Math.exp(-5.5 * dt));
        // Shortest-angle yaw lerp
        const dyaw = Math.atan2(
          Math.sin(glideTargetYaw - targetYaw),
          Math.cos(glideTargetYaw - targetYaw)
        );
        targetYaw += dyaw * (1 - Math.exp(-6.5 * dt));
        targetPitch += (glideTargetPitch - targetPitch) * (1 - Math.exp(-6.5 * dt));
        if (camPos.distanceTo(glideTargetPos) < 0.03 && Math.abs(dyaw) < 0.02) {
          glideActive = false;
        }
      } else {
        const moveSpeed = 3.1 * dt;
        const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
        const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
        const nextPos = camPos.clone();

        if (keys.has("w") || keys.has("arrowup")) nextPos.addScaledVector(forward, moveSpeed);
        if (keys.has("s") || keys.has("arrowdown")) nextPos.addScaledVector(forward, -moveSpeed);
        if (keys.has("a") || keys.has("arrowleft")) nextPos.addScaledVector(right, -moveSpeed);
        if (keys.has("d") || keys.has("arrowright")) nextPos.addScaledVector(right, moveSpeed);

        clampPlayerPosition(nextPos);
        camPos.copy(nextPos);
      }

      yaw += (targetYaw - yaw) * (1 - Math.exp(-14 * dt));
      pitch += (targetPitch - pitch) * (1 - Math.exp(-14 * dt));

      camera.position.copy(camPos);
      camera.rotation.y = yaw;
      camera.rotation.x = pitch;

      // Track indoor vs balcony for wind audio & HUD badge
      const isOutside = camPos.z < -3.85;
      if (isOutside !== wasOutside) {
        wasOutside = isOutside;
        callbacksRef.current.onOutsideChange(isOutside);
      }
      sound.setOutsideFactor(isOutside ? 1.0 : doorsOpen ? 0.45 : 0.0);

      // 2. Smooth French Doors swing
      const targetDoor = doorsOpen ? 1 : 0;
      doorProgress += (targetDoor - doorProgress) * (1 - Math.exp(-6.5 * dt));
      leftDoorPivot.rotation.y = -doorProgress * 1.48;
      rightDoorPivot.rotation.y = doorProgress * 1.48;

      // 3. Smooth Light Switch & Interior Lighting
      const targetLeverAngle = lightsOn ? -0.35 : 0.35;
      switchLeverPivot.rotation.x +=
        (targetLeverAngle - switchLeverPivot.rotation.x) * (1 - Math.exp(-16 * dt));

      const celebrating = celebrationTimer > 0;
      const celebBoost = celebrating ? 1 + Math.sin(elapsedTotal * 12) * 0.25 : 1;
      const targetMainIntensity = (lightsOn ? 16 : 0) * celebBoost;
      mainChandelierLight.intensity +=
        (targetMainIntensity - mainChandelierLight.intensity) * (1 - Math.exp(-8 * dt));
      warmFillLight.intensity +=
        ((lightsOn ? 4.5 : 0) - warmFillLight.intensity) * (1 - Math.exp(-8 * dt));
      ambientLight.intensity +=
        ((lightsOn ? 0.68 : 0.24) - ambientLight.intensity) * (1 - Math.exp(-6 * dt));

      bulbMat.emissiveIntensity = lightsOn ? 2.0 * celebBoost : 0.05;
      lampShadeMat.emissiveIntensity = lightsOn ? 1.4 : 0.08;
      for (const bl of bedsideLights) {
        bl.intensity += ((lightsOn ? 2.2 : 0.15) - bl.intensity) * (1 - Math.exp(-8 * dt));
      }

      // 4. Fireplace Flicker
      fireLight.intensity =
        2.6 + Math.sin(elapsedTotal * 11) * 0.35 + Math.cos(elapsedTotal * 19) * 0.25;
      embers.forEach((em, idx) => {
        const s = 0.92 + Math.sin(elapsedTotal * 7 + idx * 1.7) * 0.12;
        em.scale.setScalar(s);
      });

      // 5. Spinning Vinyl Record
      if (sound.isMusicEnabled()) {
        vinylDisc.rotation.y -= dt * 1.8;
        vinylLabel.rotation.y -= dt * 1.8;
      }

      // 6. Red Button Pulse & Press Depression
      if (redButtonPressAnim > 0) {
        redButtonPressAnim = Math.max(0, redButtonPressAnim - dt * 2.2);
      }
      const pressDepth = Math.sin(redButtonPressAnim * Math.PI) * 0.038;
      redButtonDome.position.y = 1.12 - pressDepth;
      redButtonMat.emissiveIntensity =
        0.85 + Math.sin(elapsedTotal * 3.5) * 0.3 + (celebrating ? 0.8 : 0);
      redButtonGlow.intensity = 1.2 + Math.sin(elapsedTotal * 3.5) * 0.4;

      // 7. Midnight Countdown Clock Display
      if (celebrationTimer > 0) {
        celebrationTimer = Math.max(0, celebrationTimer - dt);
        clockDisplay.update("00:00:00", "HAPPY NEW YEAR!", true);
        if (celebrationTimer === 0) {
          callbacksRef.current.onCelebrationChange(false, celebrationCount);
        }
      } else {
        const remaining = Math.max(
          1,
          countdownStartSeconds - (Math.floor(elapsedTotal) % countdownStartSeconds)
        );
        const mins = Math.floor((60 * 60 - remaining) / 60);
        const secs = (60 * 60 - remaining) % 60;
        const mm = String(mins).padStart(2, "0");
        const ss = String(secs).padStart(2, "0");
        clockDisplay.update(`23:${mm}:${ss}`, "Suite 55 · New Year's Eve", false);
      }

      // 8. Rooftop Beacons Blink
      const beaconOn = Math.sin(elapsedTotal * 3.2) > 0.25;
      beaconMat.color.setHex(beaconOn ? 0xff3b4e : 0x3b0b12);

      // 9. Falling Winter Snow
      const sArr = snowGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < snowCount; i++) {
        sArr[i * 3 + 1] -= snowSpeeds[i] * dt;
        sArr[i * 3] += Math.sin(elapsedTotal * 0.9 + i) * 0.22 * dt;
        if (sArr[i * 3 + 1] < -2) {
          sArr[i * 3 + 1] = 14;
          sArr[i * 3] = (Math.random() - 0.5) * 28;
        }
      }
      snowGeo.attributes.position.needsUpdate = true;

      // 10. Ambient Distant Fireworks
      ambientFireworkCooldown -= dt;
      if (ambientFireworkCooldown <= 0 && !celebrating) {
        ambientFireworkCooldown = 5.5 + Math.random() * 5.0;
        spawnFireworkRocket(false, 0);
      }

      // Update Rising Rockets
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.pos.addScaledVector(r.vel, dt);
        r.vel.y -= 6.5 * dt;
        if (r.pos.y >= r.targetY || r.vel.y <= 0.5) {
          explodeRocket(r, celebrating);
          rockets.splice(i, 1);
        }
      }

      // Update Firework Burst Particles
      let fwDirty = false;
      for (let i = 0; i < TOTAL_FW_PARTICLES; i++) {
        if (fwLives[i] > 0) {
          fwDirty = true;
          fwLives[i] -= dt;
          if (fwLives[i] <= 0) {
            fwPositions[i * 3 + 1] = -999;
          } else {
            fwPositions[i * 3] += fwVelocities[i * 3] * dt;
            fwPositions[i * 3 + 1] += fwVelocities[i * 3 + 1] * dt;
            fwPositions[i * 3 + 2] += fwVelocities[i * 3 + 2] * dt;
            fwVelocities[i * 3] *= 0.985;
            fwVelocities[i * 3 + 1] = fwVelocities[i * 3 + 1] * 0.985 - 3.6 * dt;
            fwVelocities[i * 3 + 2] *= 0.985;
          }
        }
      }
      if (fwDirty) {
        fwGeo.attributes.position.needsUpdate = true;
        fwGeo.attributes.color.needsUpdate = true;
      }
      skyFlashLight.intensity *= Math.exp(-5.5 * dt);

      // Update Indoor Confetti
      let confDirty = false;
      for (let i = 0; i < CONFETTI_COUNT; i++) {
        if (confLives[i] > 0) {
          confDirty = true;
          confLives[i] -= dt;
          if (confLives[i] <= 0 || confPositions[i * 3 + 1] <= 0.03) {
            confLives[i] = 0;
            confPositions[i * 3 + 1] = -99;
          } else {
            confPositions[i * 3] +=
              (confVels[i * 3] + Math.sin(elapsedTotal * 4 + i) * 0.35) * dt;
            confPositions[i * 3 + 1] += confVels[i * 3 + 1] * dt;
            confPositions[i * 3 + 2] +=
              (confVels[i * 3 + 2] + Math.cos(elapsedTotal * 3.5 + i) * 0.35) * dt;
          }
        }
      }
      if (confDirty) {
        confGeo.attributes.position.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      scheduledTimeouts.forEach((t) => clearTimeout(t));
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      sound.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
  }, [controllerRef]);

  return (
    <div
      ref={containerRef}
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        background: "#050816",
      }}
    />
  );
}
