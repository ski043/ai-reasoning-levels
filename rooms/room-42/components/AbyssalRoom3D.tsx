"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  createGaugeTexture,
  createGlowSpriteTexture,
  createHullSteelTexture,
  createRugTexture,
  createWoodTexture,
} from "@/lib/textures";
import { abyssalAudio } from "@/lib/audio";

export type CameraPreset = "overview" | "viewport" | "console" | "bed" | "desk";

export interface HoverTarget {
  id: "light-switch" | "red-button" | "booking-ledger";
  label: string;
}

interface AbyssalRoom3DProps {
  lightsOn: boolean;
  onToggleLights: () => void;
  surpriseCount: number;
  surpriseActive: boolean;
  onTriggerSurprise: () => void;
  onSurpriseComplete: () => void;
  onOpenBooking: () => void;
  cameraPreset: CameraPreset;
  presetNonce: number;
  onHoverChange: (target: HoverTarget | null) => void;
}

const PRESET_VIEWS: Record<
  CameraPreset,
  { pos: [number, number, number]; yaw: number; pitch: number }
> = {
  overview: { pos: [0, 1.72, 2.35], yaw: 0, pitch: -0.06 },
  viewport: { pos: [0, 1.68, -0.55], yaw: 0, pitch: 0.02 },
  console: { pos: [0.95, 1.52, -1.1], yaw: -0.45, pitch: -0.18 },
  bed: { pos: [0.2, 1.68, 0.3], yaw: -1.45, pitch: -0.18 },
  desk: { pos: [-0.6, 1.58, 0.15], yaw: 1.38, pitch: -0.2 },
};

export default function AbyssalRoom3D({
  lightsOn,
  onToggleLights,
  surpriseCount,
  surpriseActive,
  onTriggerSurprise,
  onSurpriseComplete,
  onOpenBooking,
  cameraPreset,
  presetNonce,
  onHoverChange,
}: AbyssalRoom3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Refs to keep latest callbacks/state accessible inside requestAnimationFrame
  const lightsOnRef = useRef(lightsOn);
  lightsOnRef.current = lightsOn;

  const surpriseActiveRef = useRef(surpriseActive);
  surpriseActiveRef.current = surpriseActive;

  const callbacksRef = useRef({
    onToggleLights,
    onTriggerSurprise,
    onSurpriseComplete,
    onOpenBooking,
    onHoverChange,
  });
  callbacksRef.current = {
    onToggleLights,
    onTriggerSurprise,
    onSurpriseComplete,
    onOpenBooking,
    onHoverChange,
  };

  // Camera transition target ref
  const cameraGoalRef = useRef<{
    pos: THREE.Vector3;
    yaw: number;
    pitch: number;
    active: boolean;
  }>({
    pos: new THREE.Vector3(...PRESET_VIEWS.overview.pos),
    yaw: PRESET_VIEWS.overview.yaw,
    pitch: PRESET_VIEWS.overview.pitch,
    active: false,
  });

  // Trigger camera glide when preset changes
  useEffect(() => {
    const view = PRESET_VIEWS[cameraPreset];
    cameraGoalRef.current = {
      pos: new THREE.Vector3(...view.pos),
      yaw: view.yaw,
      pitch: view.pitch,
      active: true,
    };
  }, [cameraPreset, presetNonce]);

  // Trigger Leviathan surprise animation when surpriseCount increments
  const leviathanTimerRef = useRef<number>(-1);
  const leviathanColorIndexRef = useRef<number>(0);

  useEffect(() => {
    if (surpriseCount > 0) {
      leviathanTimerRef.current = 0;
      leviathanColorIndexRef.current = (surpriseCount - 1) % 3;
    }
  }, [surpriseCount]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Renderer
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020b16);
    scene.fog = new THREE.FogExp2(0x031120, 0.036);

    // Camera
    const camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / container.clientHeight,
      0.1,
      60
    );
    camera.position.set(...PRESET_VIEWS.overview.pos);
    let yaw = PRESET_VIEWS.overview.yaw;
    let pitch = PRESET_VIEWS.overview.pitch;

    // Procedural Textures
    const woodTex = createWoodTexture();
    woodTex.repeat.set(3, 3);
    const hullTex = createHullSteelTexture();
    hullTex.repeat.set(2, 2);
    const rugTex = createRugTexture();
    const depthGaugeTex = createGaugeTexture("DEPTH", "3800 M");
    const pressureGaugeTex = createGaugeTexture("PRESSURE", "380 ATM");
    const cyanGlowTex = createGlowSpriteTexture(
      "rgba(90, 245, 255, 1)",
      "rgba(0, 90, 180, 0)"
    );
    const warmGlowTex = createGlowSpriteTexture(
      "rgba(255, 210, 130, 1)",
      "rgba(255, 120, 20, 0)"
    );

    // Shared Materials
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.62,
      metalness: 0.08,
    });
    const darkWalnutMat = new THREE.MeshStandardMaterial({
      color: 0x2d1b10,
      roughness: 0.55,
      metalness: 0.1,
    });
    const hullMat = new THREE.MeshStandardMaterial({
      map: hullTex,
      roughness: 0.48,
      metalness: 0.72,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc99c4a,
      roughness: 0.28,
      metalness: 0.88,
    });
    const velvetNavyMat = new THREE.MeshStandardMaterial({
      color: 0x162a45,
      roughness: 0.88,
      metalness: 0.04,
    });
    const velvetCrimsonMat = new THREE.MeshStandardMaterial({
      color: 0x6b1d2a,
      roughness: 0.85,
      metalness: 0.05,
    });
    const linenMat = new THREE.MeshStandardMaterial({
      color: 0xebe3d3,
      roughness: 0.9,
      metalness: 0.0,
    });

    // Interactive raycast targets
    const interactiveMeshes: THREE.Object3D[] = [];
    const registerInteractive = (
      obj: THREE.Object3D,
      id: HoverTarget["id"],
      label: string
    ) => {
      obj.userData.interactiveId = id;
      obj.userData.interactiveLabel = label;
      interactiveMeshes.push(obj);
    };

    // =========================================================================
    // 1. ROOM ARCHITECTURE (6.8m x 3.8m x 6.8m Bathysphere Suite)
    // =========================================================================
    const roomGroup = new THREE.Group();
    scene.add(roomGroup);

    // Floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 6.8), woodMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    roomGroup.add(floor);

    // Compass-rose Rug
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 3.2),
      new THREE.MeshStandardMaterial({
        map: rugTex,
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.008, 0.1);
    rug.receiveShadow = true;
    roomGroup.add(rug);

    // Ceiling
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 6.8), hullMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 3.8;
    roomGroup.add(ceiling);

    // Side & Back Walls (East, West, South)
    const wallGeo = new THREE.PlaneGeometry(6.8, 3.8);
    const southWall = new THREE.Mesh(wallGeo, hullMat);
    southWall.position.set(0, 1.9, 3.4);
    southWall.rotation.y = Math.PI;
    southWall.receiveShadow = true;
    roomGroup.add(southWall);

    const westWall = new THREE.Mesh(wallGeo, hullMat);
    westWall.position.set(-3.4, 1.9, 0);
    westWall.rotation.y = Math.PI / 2;
    westWall.receiveShadow = true;
    roomGroup.add(westWall);

    const eastWall = new THREE.Mesh(wallGeo, hullMat);
    eastWall.position.set(3.4, 1.9, 0);
    eastWall.rotation.y = -Math.PI / 2;
    eastWall.receiveShadow = true;
    roomGroup.add(eastWall);

    // Warm walnut wainscoting panels along East, West, South walls
    const wainscotH = 1.15;
    const wainscotE = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, wainscotH, 6.7),
      darkWalnutMat
    );
    wainscotE.position.set(3.36, wainscotH / 2, 0);
    roomGroup.add(wainscotE);

    const wainscotW = wainscotE.clone();
    wainscotW.position.set(-3.36, wainscotH / 2, 0);
    roomGroup.add(wainscotW);

    const wainscotS = new THREE.Mesh(
      new THREE.BoxGeometry(6.7, wainscotH, 0.06),
      darkWalnutMat
    );
    wainscotS.position.set(0, wainscotH / 2, 3.36);
    roomGroup.add(wainscotS);

    // Structural Hull Ribs (Brass & Steel arches)
    for (const z of [-3.25, -1.1, 1.1, 3.25]) {
      const ribLeft = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 3.8, 0.18),
        brassMat
      );
      ribLeft.position.set(-3.32, 1.9, z);
      roomGroup.add(ribLeft);

      const ribRight = ribLeft.clone();
      ribRight.position.set(3.32, 1.9, z);
      roomGroup.add(ribRight);

      const ribTop = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 0.16, 0.18),
        brassMat
      );
      ribTop.position.set(0, 3.72, z);
      roomGroup.add(ribTop);
    }

    // North Wall with Circular Panoramic Viewport Cutout (using ExtrudeGeometry)
    const northShape = new THREE.Shape();
    northShape.moveTo(-3.4, 0);
    northShape.lineTo(3.4, 0);
    northShape.lineTo(3.4, 3.8);
    northShape.lineTo(-3.4, 3.8);
    northShape.closePath();

    const viewportHole = new THREE.Path();
    viewportHole.absarc(0, 1.9, 1.28, 0, Math.PI * 2, true);
    northShape.holes.push(viewportHole);

    const northWallGeo = new THREE.ExtrudeGeometry(northShape, {
      depth: 0.24,
      bevelEnabled: false,
      curveSegments: 48,
    });
    const northWall = new THREE.Mesh(northWallGeo, hullMat);
    northWall.position.set(0, 0, -3.52);
    northWall.receiveShadow = true;
    roomGroup.add(northWall);

    // Massive Riveted Brass Viewport Bezel
    const bezel = new THREE.Mesh(
      new THREE.TorusGeometry(1.31, 0.11, 20, 64),
      brassMat
    );
    bezel.position.set(0, 1.9, -3.28);
    roomGroup.add(bezel);

    // Brass bolts around viewport bezel
    const boltGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.06, 6);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const bolt = new THREE.Mesh(boltGeo, brassMat);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(
        Math.cos(a) * 1.31,
        1.9 + Math.sin(a) * 1.31,
        -3.17
      );
      roomGroup.add(bolt);
    }

    // Subtle curved glass pane over viewport
    const glassPane = new THREE.Mesh(
      new THREE.CircleGeometry(1.27, 48),
      new THREE.MeshPhysicalMaterial({
        color: 0x8be4ff,
        transparent: true,
        opacity: 0.1,
        roughness: 0.06,
        metalness: 0.1,
        reflectivity: 0.9,
      })
    );
    glassPane.position.set(0, 1.9, -3.32);
    roomGroup.add(glassPane);

    // =========================================================================
    // 2. FURNITURE & INTERIOR DETAILS
    // =========================================================================

    // --- Overhead Brass Chandelier ---
    const chandelierGroup = new THREE.Group();
    chandelierGroup.position.set(0, 3.25, 0);
    roomGroup.add(chandelierGroup);

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.55, 12),
      brassMat
    );
    stem.position.y = 0.27;
    chandelierGroup.add(stem);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.03, 12, 32),
      brassMat
    );
    ring.rotation.x = Math.PI / 2;
    chandelierGroup.add(ring);

    const bulbMats: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xfff0cc,
        emissive: 0xffb347,
        emissiveIntensity: 2.2,
      });
      bulbMats.push(bulbMat);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 12), bulbMat);
      bulb.position.set(Math.cos(a) * 0.45, -0.04, Math.sin(a) * 0.45);
      chandelierGroup.add(bulb);
    }

    // --- Sunken Platform Bed (East Side) ---
    const bedGroup = new THREE.Group();
    bedGroup.position.set(2.15, 0, 0.35);
    roomGroup.add(bedGroup);

    const bedBase = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.36, 2.3),
      darkWalnutMat
    );
    bedBase.position.y = 0.18;
    bedBase.castShadow = true;
    bedBase.receiveShadow = true;
    bedGroup.add(bedBase);

    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(1.94, 0.28, 2.12),
      linenMat
    );
    mattress.position.y = 0.48;
    mattress.castShadow = true;
    mattress.receiveShadow = true;
    bedGroup.add(mattress);

    const throwBlanket = new THREE.Mesh(
      new THREE.BoxGeometry(1.98, 0.1, 0.85),
      velvetNavyMat
    );
    throwBlanket.position.set(0, 0.6, 0.55);
    bedGroup.add(throwBlanket);

    // Headboard against East wall
    const headboard = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 1.35, 2.25),
      velvetNavyMat
    );
    headboard.position.set(1.05, 0.82, 0);
    bedGroup.add(headboard);

    // Pillows
    for (const pz of [-0.48, 0.48]) {
      const pillow = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.18, 0.72),
        linenMat
      );
      pillow.position.set(0.68, 0.7, pz);
      pillow.rotation.z = 0.18;
      bedGroup.add(pillow);
    }

    // --- Captain's Writing Desk & Concierge Booking Ledger (West Side) ---
    const deskGroup = new THREE.Group();
    deskGroup.position.set(-2.45, 0, -0.35);
    roomGroup.add(deskGroup);

    const deskTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 0.08, 1.8),
      darkWalnutMat
    );
    deskTop.position.y = 0.78;
    deskTop.castShadow = true;
    deskTop.receiveShadow = true;
    deskGroup.add(deskTop);

    for (const dz of [-0.75, 0.75]) {
      const pedestal = new THREE.Mesh(
        new THREE.BoxGeometry(0.82, 0.74, 0.36),
        darkWalnutMat
      );
      pedestal.position.set(0, 0.37, dz);
      pedestal.castShadow = true;
      deskGroup.add(pedestal);
    }

    // Vintage Brass Desk Lamp
    const lampBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.12, 0.05, 16),
      brassMat
    );
    lampBase.position.set(-0.2, 0.84, -0.58);
    deskGroup.add(lampBase);

    const lampPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.38, 10),
      brassMat
    );
    lampPost.position.set(-0.2, 1.03, -0.58);
    deskGroup.add(lampPost);

    const lampShadeMat = new THREE.MeshStandardMaterial({
      color: 0x166844,
      emissive: 0x1c9e63,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });
    const lampShade = new THREE.Mesh(
      new THREE.ConeGeometry(0.16, 0.14, 16),
      lampShadeMat
    );
    lampShade.position.set(-0.2, 1.24, -0.58);
    deskGroup.add(lampShade);

    // Interactive Leather-Bound Concierge Booking Ledger
    const ledgerMat = new THREE.MeshStandardMaterial({
      color: 0x7c1f28,
      emissive: 0x2a080c,
      emissiveIntensity: 0.4,
      roughness: 0.5,
    });
    const ledger = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.06, 0.48),
      ledgerMat
    );
    ledger.position.set(0.08, 0.85, 0.12);
    ledger.rotation.y = 0.14;
    deskGroup.add(ledger);

    const ledgerClasp = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.066, 0.12),
      brassMat
    );
    ledgerClasp.position.set(0.26, 0.85, 0.12);
    ledgerClasp.rotation.y = 0.14;
    deskGroup.add(ledgerClasp);

    registerInteractive(
      ledger,
      "booking-ledger",
      "Open Concierge Booking Ledger"
    );

    // Velvet Lounge Armchair facing the panoramic viewport
    const chairGroup = new THREE.Group();
    chairGroup.position.set(-1.35, 0, -1.65);
    chairGroup.rotation.y = 0.42;
    roomGroup.add(chairGroup);

    const chairSeat = new THREE.Mesh(
      new THREE.BoxGeometry(0.82, 0.26, 0.82),
      velvetCrimsonMat
    );
    chairSeat.position.y = 0.36;
    chairSeat.castShadow = true;
    chairGroup.add(chairSeat);

    const chairBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.82, 0.72, 0.2),
      velvetCrimsonMat
    );
    chairBack.position.set(0, 0.75, 0.32);
    chairBack.castShadow = true;
    chairGroup.add(chairBack);

    // =========================================================================
    // 3. WORKING LIGHT SWITCH (Wall Panel Right of Viewport)
    // =========================================================================
    const switchGroup = new THREE.Group();
    switchGroup.position.set(1.88, 1.56, -3.26);
    roomGroup.add(switchGroup);

    const switchPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.38, 0.04),
      brassMat
    );
    switchGroup.add(switchPlate);

    const switchLeverPivot = new THREE.Group();
    switchLeverPivot.position.set(0, -0.02, 0.03);
    switchGroup.add(switchLeverPivot);

    const switchLever = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.028, 0.14, 12),
      brassMat
    );
    switchLever.rotation.x = Math.PI / 2;
    switchLever.position.z = 0.05;
    switchLeverPivot.add(switchLever);

    const switchIndicatorMat = new THREE.MeshStandardMaterial({
      color: 0xffd27d,
      emissive: 0xffa833,
      emissiveIntensity: 2.2,
    });
    const switchIndicator = new THREE.Mesh(
      new THREE.SphereGeometry(0.026, 12, 12),
      switchIndicatorMat
    );
    switchIndicator.position.set(0, 0.11, 0.03);
    switchGroup.add(switchIndicator);

    registerInteractive(
      switchPlate,
      "light-switch",
      "Toggle Cabin Lights (L)"
    );
    registerInteractive(
      switchLever,
      "light-switch",
      "Toggle Cabin Lights (L)"
    );

    // =========================================================================
    // 4. THE RED BUTTON (Abyssal Beacon Pedestal)
    // =========================================================================
    const consoleGroup = new THREE.Group();
    consoleGroup.position.set(1.62, 0, -2.35);
    consoleGroup.rotation.y = -0.35;
    roomGroup.add(consoleGroup);

    const pedestalCol = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.24, 0.94, 16),
      hullMat
    );
    pedestalCol.position.y = 0.47;
    pedestalCol.castShadow = true;
    consoleGroup.add(pedestalCol);

    const pedestalTop = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.2, 0.1, 16),
      brassMat
    );
    pedestalTop.position.y = 0.97;
    consoleGroup.add(pedestalTop);

    const buttonCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.12, 0.024, 12, 24),
      brassMat
    );
    buttonCollar.rotation.x = Math.PI / 2;
    buttonCollar.position.y = 1.03;
    consoleGroup.add(buttonCollar);

    const redButtonMat = new THREE.MeshStandardMaterial({
      color: 0xd91c1c,
      emissive: 0xff1e1e,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.15,
    });
    const redButtonDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.6),
      redButtonMat
    );
    redButtonDome.position.y = 1.03;
    consoleGroup.add(redButtonDome);

    registerInteractive(
      redButtonDome,
      "red-button",
      "Press Red Button — Summon Abyssal Beacon"
    );
    registerInteractive(
      buttonCollar,
      "red-button",
      "Press Red Button — Summon Abyssal Beacon"
    );

    // Wall-mounted Brass Pressure & Depth Gauges
    const gaugeNeedles: THREE.Mesh[] = [];
    const gaugeSpecs = [
      { x: 1.88, y: 2.25, tex: depthGaugeTex },
      { x: 2.48, y: 2.25, tex: pressureGaugeTex },
    ];
    for (const g of gaugeSpecs) {
      const bezelG = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.03, 12, 28),
        brassMat
      );
      bezelG.position.set(g.x, g.y, -3.26);
      roomGroup.add(bezelG);

      const dial = new THREE.Mesh(
        new THREE.CircleGeometry(0.21, 28),
        new THREE.MeshStandardMaterial({ map: g.tex, roughness: 0.5 })
      );
      dial.position.set(g.x, g.y, -3.27);
      roomGroup.add(dial);

      const needle = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.16, 0.01),
        new THREE.MeshStandardMaterial({ color: 0x991111 })
      );
      needle.position.set(g.x, g.y, -3.24);
      roomGroup.add(needle);
      gaugeNeedles.push(needle);
    }

    // =========================================================================
    // 5. INTERIOR & EXTERIOR LIGHTING
    // =========================================================================
    const ambientLight = new THREE.AmbientLight(0x283850, 0.8);
    scene.add(ambientLight);

    const chandelierLight = new THREE.PointLight(0xffbe6b, 16, 12, 1.5);
    chandelierLight.position.set(0, 3.05, 0);
    chandelierLight.castShadow = true;
    chandelierLight.shadow.mapSize.set(1024, 1024);
    scene.add(chandelierLight);

    const deskLampLight = new THREE.PointLight(0xffe09e, 5.5, 5.5, 1.7);
    deskLampLight.position.set(-2.65, 1.15, -0.92);
    scene.add(deskLampLight);

    const redButtonLight = new THREE.PointLight(0xff2222, 1.6, 2.5, 2);
    redButtonLight.position.set(1.62, 1.25, -2.35);
    scene.add(redButtonLight);

    // Ocean cyan glow streaming IN through the panoramic viewport
    const oceanGlowLight = new THREE.PointLight(0x22d3ee, 6.5, 11, 1.4);
    oceanGlowLight.position.set(0, 1.9, -4.4);
    scene.add(oceanGlowLight);

    // Exterior floodlight beam (intensifies during Red Button surprise)
    const exteriorFloodLight = new THREE.SpotLight(
      0x5ceeff,
      12,
      36,
      Math.PI / 3.5,
      0.65,
      1.1
    );
    exteriorFloodLight.position.set(0, 2.3, -3.7);
    exteriorFloodLight.target.position.set(0, 1.2, -16);
    scene.add(exteriorFloodLight);
    scene.add(exteriorFloodLight.target);

    // =========================================================================
    // 6. EXTERIOR ABYSSAL OCEAN WORLD (View through the Window)
    // =========================================================================
    const oceanGroup = new THREE.Group();
    scene.add(oceanGroup);

    // Ocean floor terrain outside window
    const seabedGeo = new THREE.PlaneGeometry(42, 30, 32, 24);
    const posAttr = seabedGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const bump =
        Math.sin(x * 0.35) * Math.cos(y * 0.25) * 0.85 +
        Math.sin(x * 0.9 + y * 0.6) * 0.25;
      posAttr.setZ(i, bump);
    }
    seabedGeo.computeVertexNormals();
    const seabed = new THREE.Mesh(
      seabedGeo,
      new THREE.MeshStandardMaterial({
        color: 0x071a2b,
        roughness: 0.95,
        metalness: 0.05,
      })
    );
    seabed.rotation.x = -Math.PI / 2;
    seabed.position.set(0, -1.5, -16);
    oceanGroup.add(seabed);

    // Hydrothermal Vent Chimneys with glowing mineral cores
    const ventPositions = [
      [-4.5, -11.5, 2.6],
      [3.8, -13.5, 3.1],
      [-1.4, -18.0, 3.8],
    ];
    for (const [vx, vz, vh] of ventPositions) {
      const chimney = new THREE.Mesh(
        new THREE.ConeGeometry(0.95, vh, 9),
        new THREE.MeshStandardMaterial({ color: 0x0c1b29, roughness: 0.95 })
      );
      chimney.position.set(vx, -1.5 + vh / 2, vz);
      oceanGroup.add(chimney);

      const ventGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: warmGlowTex,
          color: 0xff6b2b,
          transparent: true,
          opacity: 0.7,
          blending: THREE.AdditiveBlending,
        })
      );
      ventGlow.scale.set(1.6, 1.6, 1);
      ventGlow.position.set(vx, -1.4 + vh, vz);
      oceanGroup.add(ventGlow);
    }

    // Bioluminescent Jellyfish
    interface Jellyfish {
      group: THREE.Group;
      baseX: number;
      baseY: number;
      baseZ: number;
      phase: number;
      speed: number;
    }
    const jellyfishes: Jellyfish[] = [];
    const jellyColors = [0x38f9ff, 0x8b5cf6, 0x2dd4bf, 0xf472b6];
    for (let i = 0; i < 10; i++) {
      const jg = new THREE.Group();
      const color = jellyColors[i % jellyColors.length];
      const bell = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 1.8,
          transparent: true,
          opacity: 0.78,
        })
      );
      jg.add(bell);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: cyanGlowTex,
          color,
          transparent: true,
          opacity: 0.5,
          blending: THREE.AdditiveBlending,
        })
      );
      halo.scale.set(0.95, 0.95, 1);
      jg.add(halo);

      const baseX = (Math.random() - 0.5) * 11;
      const baseY = 0.2 + Math.random() * 4.2;
      const baseZ = -5.5 - Math.random() * 12;
      jg.position.set(baseX, baseY, baseZ);
      oceanGroup.add(jg);
      jellyfishes.push({
        group: jg,
        baseX,
        baseY,
        baseZ,
        phase: Math.random() * Math.PI * 2,
        speed: 0.35 + Math.random() * 0.45,
      });
    }

    // Drifting Marine Snow / Bioluminescent Plankton Particles
    const particleCount = 340;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      pPositions[i * 3] = (Math.random() - 0.5) * 18;
      pPositions[i * 3 + 1] = -1 + Math.random() * 7;
      pPositions[i * 3 + 2] = -4.2 - Math.random() * 18;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPositions, 3));
    const marineSnow = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({
        map: cyanGlowTex,
        size: 0.16,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    oceanGroup.add(marineSnow);

    // =========================================================================
    // 7. THE ABYSSAL LEVIATHAN (Red Button Surprise!)
    // =========================================================================
    const leviathanGroup = new THREE.Group();
    leviathanGroup.visible = false;
    oceanGroup.add(leviathanGroup);

    const leviathanBodyMat = new THREE.MeshStandardMaterial({
      color: 0x0b2239,
      emissive: 0x00e5ff,
      emissiveIntensity: 1.4,
      roughness: 0.3,
      metalness: 0.2,
    });

    // Sleek manta-serpent torso
    const lTorso = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 5.2, 16),
      leviathanBodyMat
    );
    lTorso.rotation.z = -Math.PI / 2;
    lTorso.scale.set(0.45, 1, 1.35);
    leviathanGroup.add(lTorso);

    // Undulating left & right wings
    const wingGeo = new THREE.BoxGeometry(2.6, 0.12, 2.8);
    const leftWing = new THREE.Mesh(wingGeo, leviathanBodyMat);
    leftWing.position.set(0.2, 0, 1.8);
    leviathanGroup.add(leftWing);

    const rightWing = new THREE.Mesh(wingGeo, leviathanBodyMat);
    rightWing.position.set(0.2, 0, -1.8);
    leviathanGroup.add(rightWing);

    // Glowing bioluminescent spine nodes
    const spineNodes: THREE.Sprite[] = [];
    for (let i = 0; i < 8; i++) {
      const node = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: cyanGlowTex,
          color: 0x67e8f9,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
        })
      );
      node.position.set(1.8 - i * 0.72, 0.25, 0);
      node.scale.set(1.15 - i * 0.08, 1.15 - i * 0.08, 1);
      leviathanGroup.add(node);
      spineNodes.push(node);
    }

    const leviathanLight = new THREE.PointLight(0x38f9ff, 0, 22, 1.2);
    leviathanGroup.add(leviathanLight);

    // =========================================================================
    // 8. INPUT CONTROLS (Orbit Look, Zoom, WASD Walk, Raycast Click)
    // =========================================================================
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const keysPressed = new Set<string>();

    let isDragging = false;
    let dragDistance = 0;
    let prevX = 0;
    let prevY = 0;
    let lastHoverId: string | null = null;

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const getHitInteractive = (): HoverTarget | null => {
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, false);
      if (hits.length === 0) return null;
      const hit = hits[0].object;
      return {
        id: hit.userData.interactiveId,
        label: hit.userData.interactiveLabel,
      };
    };

    const onPointerDown = (e: PointerEvent) => {
      abyssalAudio.startAmbient();
      isDragging = true;
      dragDistance = 0;
      prevX = e.clientX;
      prevY = e.clientY;
      cameraGoalRef.current.active = false;
      updatePointer(e);
    };

    const onPointerMove = (e: PointerEvent) => {
      updatePointer(e);
      if (isDragging) {
        const dx = e.clientX - prevX;
        const dy = e.clientY - prevY;
        dragDistance += Math.hypot(dx, dy);
        prevX = e.clientX;
        prevY = e.clientY;
        yaw -= dx * 0.0042;
        pitch = Math.max(-0.95, Math.min(0.85, pitch - dy * 0.0038));
      } else {
        const target = getHitInteractive();
        const nextId = target?.id ?? null;
        if (nextId !== lastHoverId) {
          lastHoverId = nextId;
          renderer.domElement.style.cursor = target ? "pointer" : "grab";
          callbacksRef.current.onHoverChange(target);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (isDragging && dragDistance < 6) {
        updatePointer(e);
        const target = getHitInteractive();
        if (target) {
          if (target.id === "light-switch") {
            callbacksRef.current.onToggleLights();
          } else if (target.id === "red-button") {
            callbacksRef.current.onTriggerSurprise();
          } else if (target.id === "booking-ledger") {
            callbacksRef.current.onOpenBooking();
          }
        }
      }
      isDragging = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.fov = Math.max(36, Math.min(78, camera.fov + e.deltaY * 0.025));
      camera.updateProjectionMatrix();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const k = e.key.toLowerCase();
      keysPressed.add(k);
      if (k === "l") {
        abyssalAudio.startAmbient();
        callbacksRef.current.onToggleLights();
      } else if (k === "b") {
        callbacksRef.current.onOpenBooking();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.key.toLowerCase());
    };

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };

    const dom = renderer.domElement;
    dom.style.cursor = "grab";
    dom.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", onResize);

    // =========================================================================
    // 9. ANIMATION LOOP (60fps)
    // =========================================================================
    const clock = new THREE.Clock();
    const forward = new THREE.Vector3();
    const right = new THREE.Vector3();
    let frameId = 0;

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;

      // Smooth camera preset glide
      if (cameraGoalRef.current.active) {
        const g = cameraGoalRef.current;
        camera.position.lerp(g.pos, 1 - Math.exp(-5.5 * dt));
        yaw += (g.yaw - yaw) * (1 - Math.exp(-5.5 * dt));
        pitch += (g.pitch - pitch) * (1 - Math.exp(-5.5 * dt));
        if (
          camera.position.distanceTo(g.pos) < 0.02 &&
          Math.abs(g.yaw - yaw) < 0.01 &&
          Math.abs(g.pitch - pitch) < 0.01
        ) {
          g.active = false;
        }
      }

      // WASD / Arrow movement
      const moveSpeed = 2.4 * dt;
      forward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));

      let moved = false;
      if (keysPressed.has("w") || keysPressed.has("arrowup")) {
        camera.position.addScaledVector(forward, moveSpeed);
        moved = true;
      }
      if (keysPressed.has("s") || keysPressed.has("arrowdown")) {
        camera.position.addScaledVector(forward, -moveSpeed);
        moved = true;
      }
      if (keysPressed.has("d") || keysPressed.has("arrowright")) {
        camera.position.addScaledVector(right, moveSpeed);
        moved = true;
      }
      if (keysPressed.has("a") || keysPressed.has("arrowleft")) {
        camera.position.addScaledVector(right, -moveSpeed);
        moved = true;
      }
      if (moved) {
        cameraGoalRef.current.active = false;
        camera.position.x = Math.max(-2.6, Math.min(2.6, camera.position.x));
        camera.position.z = Math.max(-2.4, Math.min(2.8, camera.position.z));
      }

      // Smooth cabin light transition (Warm Cabin Mode vs. Abyssal Night Mode)
      const isLit = lightsOnRef.current;
      const targetChandelier = isLit ? 16 : 0.0;
      const targetDesk = isLit ? 5.5 : 0.45;
      const targetAmbient = isLit ? 0.85 : 0.22;
      const targetOceanGlow = isLit ? 6.5 : 14.5;

      chandelierLight.intensity +=
        (targetChandelier - chandelierLight.intensity) * Math.min(1, dt * 8);
      deskLampLight.intensity +=
        (targetDesk - deskLampLight.intensity) * Math.min(1, dt * 8);
      ambientLight.intensity +=
        (targetAmbient - ambientLight.intensity) * Math.min(1, dt * 8);
      oceanGlowLight.intensity +=
        (targetOceanGlow - oceanGlowLight.intensity) * Math.min(1, dt * 5);

      for (const bm of bulbMats) {
        bm.emissiveIntensity = isLit ? 2.2 : 0.05;
      }
      switchLeverPivot.rotation.x +=
        ((isLit ? -0.48 : 0.48) - switchLeverPivot.rotation.x) *
        Math.min(1, dt * 14);
      switchIndicatorMat.emissive.setHex(isLit ? 0xffa833 : 0x22d3ee);

      // Red Button pulse & physical depression
      const buttonTargetY = surpriseActiveRef.current ? 0.99 : 1.03;
      redButtonDome.position.y +=
        (buttonTargetY - redButtonDome.position.y) * Math.min(1, dt * 14);
      redButtonMat.emissiveIntensity = surpriseActiveRef.current
        ? 3.2 + Math.sin(elapsed * 14) * 0.8
        : 1.35 + Math.sin(elapsed * 3) * 0.3;

      // Animate jellyfish
      for (const j of jellyfishes) {
        j.group.position.y =
          j.baseY + Math.sin(elapsed * j.speed + j.phase) * 0.55;
        j.group.position.x =
          j.baseX + Math.cos(elapsed * j.speed * 0.5 + j.phase) * 0.7;
        const pulse = 1 + Math.sin(elapsed * 2.6 + j.phase) * 0.1;
        j.group.scale.set(pulse, 1 / pulse, pulse);
      }

      // Drift marine snow gently upward/sideways
      const posArr = pGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < particleCount; i++) {
        posArr[i * 3 + 1] += dt * 0.14;
        if (posArr[i * 3 + 1] > 6) posArr[i * 3 + 1] = -1;
      }
      pGeo.attributes.position.needsUpdate = true;

      // Animate gauges
      const gaugeShake =
        leviathanTimerRef.current >= 0 ? Math.sin(elapsed * 28) * 0.35 : 0;
      gaugeNeedles[0].rotation.z =
        -0.65 + Math.sin(elapsed * 1.4) * 0.04 + gaugeShake;
      gaugeNeedles[1].rotation.z =
        -0.8 + Math.cos(elapsed * 1.9) * 0.05 - gaugeShake;

      // Animate Leviathan Surprise sequence (~9.2 seconds)
      let shakeX = 0;
      let shakeY = 0;
      if (leviathanTimerRef.current >= 0) {
        leviathanTimerRef.current += dt;
        const t = leviathanTimerRef.current;
        const duration = 9.2;
        const progress = Math.min(1, t / duration);

        leviathanGroup.visible = true;
        // Glide majestically from left (-15) to right (+15) across the viewport
        const lx = -15 + progress * 30;
        const ly = 2.0 + Math.sin(progress * Math.PI * 2) * 0.65;
        const lz = -7.8 + Math.sin(progress * Math.PI) * 1.8;
        leviathanGroup.position.set(lx, ly, lz);
        leviathanGroup.rotation.y = Math.sin(progress * Math.PI) * 0.15;

        // Undulate wings
        const flap = Math.sin(elapsed * 4.2) * 0.42;
        leftWing.rotation.x = flap;
        rightWing.rotation.x = -flap;

        // Cycle bioluminescent hue per summon
        const palette = [0x00f0ff, 0xa855f7, 0x34d399];
        const col = palette[leviathanColorIndexRef.current % palette.length];
        leviathanBodyMat.emissive.setHex(col);
        leviathanLight.color.setHex(col);
        leviathanLight.intensity = Math.sin(progress * Math.PI) * 28;
        for (const sn of spineNodes) {
          (sn.material as THREE.SpriteMaterial).color.setHex(col);
        }

        // Sweep exterior floodlight
        exteriorFloodLight.intensity = 12 + Math.sin(progress * Math.PI) * 32;
        exteriorFloodLight.target.position.x = lx * 0.4;

        // Subtle hull rumble micro-shake while passing center
        const rumble = Math.sin(progress * Math.PI) * 0.014;
        shakeX = (Math.random() - 0.5) * rumble;
        shakeY = (Math.random() - 0.5) * rumble;

        if (t >= duration) {
          leviathanTimerRef.current = -1;
          leviathanGroup.visible = false;
          leviathanLight.intensity = 0;
          exteriorFloodLight.intensity = 12;
          exteriorFloodLight.target.position.x = 0;
          callbacksRef.current.onSurpriseComplete();
        }
      }

      // Apply camera orientation + micro-shake
      camera.rotation.order = "YXZ";
      camera.rotation.y = yaw + shakeX;
      camera.rotation.x = pitch + shakeY;

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(frameId);
      dom.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      if (dom.parentElement === container) {
        container.removeChild(dom);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
      }}
    />
  );
}
