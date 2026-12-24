"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  createGlowSpriteTexture,
  createNordicRugTexture,
  createPlaidTexture,
  createStoneTexture,
  createWoodTexture,
} from "@/lib/procedural-textures";
import { roomAudio } from "@/lib/procedural-audio";

export interface Room3DProps {
  onOpenBooking: () => void;
  lightsOn: boolean;
  onToggleLights: () => void;
  surpriseCount: number;
  onTriggerSurprise: () => void;
}

interface CameraPreset {
  id: string;
  label: string;
  pos: [number, number, number];
  yaw: number;
  pitch: number;
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: "overview", label: "Suite Overview", pos: [0.2, 1.65, 2.75], yaw: 0.04, pitch: -0.06 },
  { id: "window", label: "Window View", pos: [-0.2, 1.65, -0.5], yaw: 0.0, pitch: 0.03 },
  { id: "fireplace", label: "Fireplace", pos: [-0.6, 1.55, -0.2], yaw: Math.PI * 0.5, pitch: -0.08 },
  { id: "tree", label: "Christmas Tree", pos: [0.5, 1.55, -0.2], yaw: -Math.PI * 0.35, pitch: -0.06 },
  { id: "button", label: "Red Button", pos: [-0.3, 1.52, -0.35], yaw: 0.0, pitch: -0.32 },
  { id: "switch", label: "Light Switch", pos: [2.1, 1.52, 0.2], yaw: -Math.PI * 0.5, pitch: -0.04 },
];

export default function Room3D({
  onOpenBooking,
  lightsOn,
  onToggleLights,
  surpriseCount,
  onTriggerSurprise,
}: Room3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<string>("overview");
  const [surpriseBanner, setSurpriseBanner] = useState<boolean>(false);

  const lightsOnRef = useRef(lightsOn);
  const onToggleLightsRef = useRef(onToggleLights);
  const onTriggerSurpriseRef = useRef(onTriggerSurprise);
  const onOpenBookingRef = useRef(onOpenBooking);

  // Camera transition target ref
  const cameraTargetRef = useRef<{
    pos: THREE.Vector3;
    yaw: number;
    pitch: number;
    lerp: number;
  } | null>(null);

  // Surprise state ref
  const surpriseEndRef = useRef<number>(0);
  const buttonPressAnimRef = useRef<number>(0);

  useEffect(() => {
    lightsOnRef.current = lightsOn;
  }, [lightsOn]);

  useEffect(() => {
    onToggleLightsRef.current = onToggleLights;
  }, [onToggleLights]);

  useEffect(() => {
    onTriggerSurpriseRef.current = onTriggerSurprise;
  }, [onTriggerSurprise]);

  useEffect(() => {
    onOpenBookingRef.current = onOpenBooking;
  }, [onOpenBooking]);

  useEffect(() => {
    if (surpriseCount > 0) {
      surpriseEndRef.current = performance.now() + 12000;
      buttonPressAnimRef.current = 1;
      setSurpriseBanner(true);
      const timer = window.setTimeout(() => {
        if (performance.now() >= surpriseEndRef.current - 200) {
          setSurpriseBanner(false);
        }
      }, 12000);
      return () => clearTimeout(timer);
    }
  }, [surpriseCount]);

  const jumpToPreset = (preset: CameraPreset) => {
    setActivePreset(preset.id);
    cameraTargetRef.current = {
      pos: new THREE.Vector3(...preset.pos),
      yaw: preset.yaw,
      pitch: preset.pitch,
      lerp: 0,
    };
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Scene & Renderer
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#070d1a");
    scene.fog = new THREE.FogExp2("#091122", 0.022);

    const camera = new THREE.PerspectiveCamera(
      60,
      container.clientWidth / container.clientHeight,
      0.1,
      120
    );
    camera.position.set(0.2, 1.65, 2.75);
    camera.rotation.order = "YXZ";

    let yaw = 0.04;
    let pitch = -0.06;
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    // Procedural Textures
    const floorWoodTex = createWoodTexture("#5c3a21", "#2e1a0d", 8);
    floorWoodTex.repeat.set(3, 3);
    const wallWoodTex = createWoodTexture("#6e472b", "#3a2212", 7);
    wallWoodTex.repeat.set(2, 2);
    const darkWoodTex = createWoodTexture("#3d2515", "#1c0f07", 5);
    const stoneTex = createStoneTexture();
    stoneTex.repeat.set(1.5, 2);
    const rugTex = createNordicRugTexture();
    const plaidTex = createPlaidTexture();
    const glowTex = createGlowSpriteTexture();

    // Materials
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorWoodTex,
      roughness: 0.72,
      metalness: 0.05,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallWoodTex,
      roughness: 0.82,
      metalness: 0.02,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      map: darkWoodTex,
      roughness: 0.65,
      metalness: 0.08,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      map: stoneTex,
      roughness: 0.92,
      metalness: 0.04,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: "#d4a64a",
      roughness: 0.3,
      metalness: 0.85,
    });
    const snowMat = new THREE.MeshStandardMaterial({
      color: "#e9f2ff",
      roughness: 0.88,
      metalness: 0.02,
    });

    // Interactive objects registry
    const interactiveMeshes: THREE.Object3D[] = [];
    const registerInteractive = (
      obj: THREE.Object3D,
      action: "light-switch" | "red-button" | "booking-ledger",
      label: string
    ) => {
      obj.userData.action = action;
      obj.userData.label = label;
      interactiveMeshes.push(obj);
    };

    // --- ROOM ARCHITECTURE (8m wide x 7m deep x 3.8m tall) ---
    const W = 8;
    const D = 7;
    const H = 3.8;

    // Floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Ceiling
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, D), darkWoodMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = H;
    scene.add(ceiling);

    // Exposed ceiling beams
    for (let z = -2.4; z <= 2.4; z += 1.6) {
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(W, 0.22, 0.24),
        darkWoodMat
      );
      beam.position.set(0, H - 0.11, z);
      beam.castShadow = true;
      scene.add(beam);
    }

    // South, East, West Walls
    const southWall = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.18), wallMat);
    southWall.position.set(0, H / 2, D / 2);
    southWall.receiveShadow = true;
    scene.add(southWall);

    const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, H, D), wallMat);
    eastWall.position.set(W / 2, H / 2, 0);
    eastWall.receiveShadow = true;
    scene.add(eastWall);

    const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, H, D), wallMat);
    westWall.position.set(-W / 2, H / 2, 0);
    westWall.receiveShadow = true;
    scene.add(westWall);

    // North Wall with Panoramic Window Opening (center x=0, width=3.8, y=0.95..3.05)
    const winW = 3.8;
    const winBottom = 0.95;
    const winTop = 3.05;
    const sideW = (W - winW) / 2;

    const northLeft = new THREE.Mesh(
      new THREE.BoxGeometry(sideW, H, 0.22),
      wallMat
    );
    northLeft.position.set(-W / 2 + sideW / 2, H / 2, -D / 2);
    northLeft.receiveShadow = true;
    scene.add(northLeft);

    const northRight = new THREE.Mesh(
      new THREE.BoxGeometry(sideW, H, 0.22),
      wallMat
    );
    northRight.position.set(W / 2 - sideW / 2, H / 2, -D / 2);
    northRight.receiveShadow = true;
    scene.add(northRight);

    const northBottom = new THREE.Mesh(
      new THREE.BoxGeometry(winW, winBottom, 0.22),
      wallMat
    );
    northBottom.position.set(0, winBottom / 2, -D / 2);
    northBottom.receiveShadow = true;
    scene.add(northBottom);

    const northTop = new THREE.Mesh(
      new THREE.BoxGeometry(winW, H - winTop, 0.22),
      wallMat
    );
    northTop.position.set(0, winTop + (H - winTop) / 2, -D / 2);
    scene.add(northTop);

    // Window Frame & Mullions
    const sill = new THREE.Mesh(
      new THREE.BoxGeometry(winW + 0.26, 0.1, 0.36),
      darkWoodMat
    );
    sill.position.set(0, winBottom, -D / 2 + 0.05);
    scene.add(sill);

    const topTrim = new THREE.Mesh(
      new THREE.BoxGeometry(winW + 0.26, 0.12, 0.3),
      darkWoodMat
    );
    topTrim.position.set(0, winTop, -D / 2 + 0.02);
    scene.add(topTrim);

    for (const mx of [-1.9, -0.63, 0.63, 1.9]) {
      const mullion = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, winTop - winBottom, 0.24),
        darkWoodMat
      );
      mullion.position.set(mx, (winBottom + winTop) / 2, -D / 2);
      scene.add(mullion);
    }
    const hMullion = new THREE.Mesh(
      new THREE.BoxGeometry(winW, 0.06, 0.2),
      darkWoodMat
    );
    hMullion.position.set(0, 2.15, -D / 2);
    scene.add(hMullion);

    // Subtle frosted window glass
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: "#b7d8ff",
      transparent: true,
      opacity: 0.1,
      roughness: 0.08,
      metalness: 0.1,
    });
    const windowGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(winW, winTop - winBottom),
      glassMat
    );
    windowGlass.position.set(0, (winBottom + winTop) / 2, -D / 2 - 0.02);
    scene.add(windowGlass);

    // --- OUTSIDE WINTER WONDERLAND (VISIBLE THROUGH WINDOW) ---
    const outsideGround = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 50),
      snowMat
    );
    outsideGround.rotation.x = -Math.PI / 2;
    outsideGround.position.set(0, -0.4, -26);
    scene.add(outsideGround);

    // Snow-capped Alpine Mountain Peaks
    const mountainMat = new THREE.MeshStandardMaterial({
      color: "#223352",
      roughness: 0.9,
    });
    const peakConfigs: Array<[number, number, number, number]> = [
      [-14, -28, 12, 13],
      [-4, -34, 15, 16],
      [6, -30, 13, 14],
      [15, -26, 11, 12],
      [0, -22, 8, 7],
    ];
    for (const [mx, mz, mr, mh] of peakConfigs) {
      const mtn = new THREE.Mesh(new THREE.ConeGeometry(mr, mh, 6), mountainMat);
      mtn.position.set(mx, mh / 2 - 0.5, mz);
      scene.add(mtn);

      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(mr * 0.42, mh * 0.42, 6),
        snowMat
      );
      cap.position.set(mx, mh * 0.79 - 0.5, mz);
      scene.add(cap);
    }

    // Outside Frosted Pine Trees
    const pineMat = new THREE.MeshStandardMaterial({
      color: "#143528",
      roughness: 0.9,
    });
    const outTreePositions: Array<[number, number, number]> = [
      [-6.5, -8.5, 1.1],
      [-4.2, -10.5, 1.3],
      [-2.1, -9.2, 0.95],
      [1.8, -11.0, 1.25],
      [4.5, -8.8, 1.15],
      [6.8, -10.2, 1.35],
      [-0.5, -13.5, 1.4],
      [3.1, -14.2, 1.2],
    ];
    for (const [tx, tz, sc] of outTreePositions) {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12 * sc, 0.16 * sc, 0.9 * sc, 6),
        darkWoodMat
      );
      trunk.position.y = 0.45 * sc;
      g.add(trunk);
      for (let tier = 0; tier < 3; tier++) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry((1.05 - tier * 0.24) * sc, 1.4 * sc, 7),
          pineMat
        );
        cone.position.y = (1.2 + tier * 0.75) * sc;
        g.add(cone);
        const snowCap = new THREE.Mesh(
          new THREE.ConeGeometry((0.75 - tier * 0.18) * sc, 0.45 * sc, 7),
          snowMat
        );
        snowCap.position.y = (1.68 + tier * 0.75) * sc;
        g.add(snowCap);
      }
      g.position.set(tx, -0.4, tz);
      scene.add(g);
    }

    // Glowing Full Moon
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 24, 24),
      new THREE.MeshBasicMaterial({ color: "#fff7db" })
    );
    moon.position.set(-5.5, 11.5, -36);
    scene.add(moon);

    const moonLight = new THREE.DirectionalLight("#8fb8ff", 0.75);
    moonLight.position.set(-5.5, 11.5, -30);
    scene.add(moonLight);

    // Starfield outside
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 65;
      starPos[i * 3 + 1] = 3 + Math.random() * 22;
      starPos[i * 3 + 2] = -24 - Math.random() * 24;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: "#eef5ff",
        size: 0.22,
        map: glowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    scene.add(stars);

    // Shimmering Aurora Borealis Ribbons
    const auroraMat1 = new THREE.MeshBasicMaterial({
      color: "#22e3a8",
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const auroraMat2 = new THREE.MeshBasicMaterial({
      color: "#9b5cff",
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const aurora1 = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 5, 24, 1),
      auroraMat1
    );
    aurora1.position.set(0, 10.5, -32);
    scene.add(aurora1);

    const aurora2 = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 4.2, 24, 1),
      auroraMat2
    );
    aurora2.position.set(3, 12.2, -34);
    scene.add(aurora2);

    // Falling 3D Outdoor Snow
    const snowCount = 450;
    const snowPositions = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      snowPositions[i * 3] = (Math.random() - 0.5) * 20;
      snowPositions[i * 3 + 1] = Math.random() * 12;
      snowPositions[i * 3 + 2] = -4.2 - Math.random() * 14;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(snowPositions, 3)
    );
    const snowPoints = new THREE.Points(
      snowGeo,
      new THREE.PointsMaterial({
        color: "#ffffff",
        size: 0.16,
        map: glowTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    scene.add(snowPoints);

    // --- NORDIC RUG ---
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 2.5),
      new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.95 })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(-0.2, 0.008, -0.35);
    rug.receiveShadow = true;
    scene.add(rug);

    // --- STONE FIREPLACE (WEST WALL) ---
    const fpGroup = new THREE.Group();
    fpGroup.position.set(-W / 2 + 0.45, 0, -0.3);

    const chimney = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, H, 2.1),
      stoneMat
    );
    chimney.position.set(0, H / 2, 0);
    chimney.castShadow = true;
    chimney.receiveShadow = true;
    fpGroup.add(chimney);

    const firebox = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.95, 1.15),
      new THREE.MeshStandardMaterial({ color: "#120c08", roughness: 1 })
    );
    firebox.position.set(0.24, 0.52, 0);
    fpGroup.add(firebox);

    const hearthSlab = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.12, 2.35),
      stoneMat
    );
    hearthSlab.position.set(0.12, 0.06, 0);
    fpGroup.add(hearthSlab);

    const mantel = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 0.14, 2.35),
      darkWoodMat
    );
    mantel.position.set(0.08, 1.38, 0);
    mantel.castShadow = true;
    fpGroup.add(mantel);

    // Logs & Embers
    for (const lz of [-0.16, 0.16]) {
      const log = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.09, 0.72, 8),
        darkWoodMat
      );
      log.rotation.x = Math.PI / 2;
      log.position.set(0.28, 0.22, lz);
      fpGroup.add(log);
    }

    // Animated 3D Flames
    const flameMat1 = new THREE.MeshBasicMaterial({
      color: "#ff7a1a",
      transparent: true,
      opacity: 0.92,
    });
    const flameMat2 = new THREE.MeshBasicMaterial({
      color: "#ffd15c",
      transparent: true,
      opacity: 0.9,
    });
    const flames: THREE.Mesh[] = [];
    for (let i = 0; i < 5; i++) {
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.11 + (i % 2) * 0.04, 0.42 + (i % 3) * 0.12, 6),
        i % 2 === 0 ? flameMat1 : flameMat2
      );
      flame.position.set(0.28, 0.42, (i - 2) * 0.16);
      fpGroup.add(flame);
      flames.push(flame);
    }

    // Pine Garland & Hanging Stockings on Mantel
    const garland = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.07, 2.2, 8),
      pineMat
    );
    garland.rotation.x = Math.PI / 2;
    garland.position.set(0.56, 1.48, 0);
    fpGroup.add(garland);

    const stockingColors = ["#b5222a", "#1f613f", "#b5222a"];
    stockingColors.forEach((col, i) => {
      const sock = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.28, 0.14),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.85 })
      );
      sock.position.set(0.58, 1.18, (i - 1) * 0.55);
      fpGroup.add(sock);

      const cuff = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.07, 0.16),
        snowMat
      );
      cuff.position.set(0.58, 1.32, (i - 1) * 0.55);
      fpGroup.add(cuff);
    });

    // Flickering Firelight
    const fireLight = new THREE.PointLight("#ff7c2b", 3.4, 9, 1.7);
    fireLight.position.set(0.8, 0.65, 0);
    fireLight.castShadow = true;
    fpGroup.add(fireLight);

    scene.add(fpGroup);

    // --- GRAND CHRISTMAS TREE (NORTH-EAST CORNER) ---
    const treeGroup = new THREE.Group();
    treeGroup.position.set(2.4, 0, -2.0);

    const treeTrunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.18, 0.55, 8),
      darkWoodMat
    );
    treeTrunk.position.y = 0.27;
    treeGroup.add(treeTrunk);

    const tierCount = 5;
    for (let t = 0; t < tierCount; t++) {
      const radius = 1.05 - t * 0.18;
      const height = 0.82 - t * 0.06;
      const bough = new THREE.Mesh(
        new THREE.ConeGeometry(radius, height, 10),
        pineMat
      );
      bough.position.y = 0.72 + t * 0.48;
      bough.castShadow = true;
      treeGroup.add(bough);
    }

    // Glowing Star Topper
    const starTopper = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.17, 0),
      new THREE.MeshStandardMaterial({
        color: "#ffe169",
        emissive: "#ffb703",
        emissiveIntensity: 1.8,
        roughness: 0.2,
      })
    );
    starTopper.position.y = 3.08;
    treeGroup.add(starTopper);

    // Ornaments & Twinkling Fairy Lights
    const fairyLights: Array<{
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
      phase: number;
    }> = [];
    const ornamentPalette = ["#d62828", "#f4c430", "#2a9d8f", "#f8f9fa"];
    for (let i = 0; i < 34; i++) {
      const frac = i / 34;
      const y = 0.58 + frac * 2.25;
      const r = (1.0 - frac * 0.82) * 0.92;
      const ang = i * 2.39996;
      const isLight = i % 2 === 0;
      const col = ornamentPalette[i % ornamentPalette.length];
      const mat = new THREE.MeshStandardMaterial({
        color: isLight ? "#fff2b2" : col,
        emissive: isLight ? "#ffb703" : "#000000",
        emissiveIntensity: isLight ? 1.4 : 0,
        roughness: 0.25,
        metalness: isLight ? 0.1 : 0.75,
      });
      const orb = new THREE.Mesh(
        new THREE.SphereGeometry(isLight ? 0.036 : 0.058, 10, 10),
        mat
      );
      orb.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
      treeGroup.add(orb);
      if (isLight) {
        fairyLights.push({ mesh: orb, mat, phase: i * 0.55 });
      }
    }

    const treeLight = new THREE.PointLight("#ffcf6e", 1.8, 6.5, 1.8);
    treeLight.position.set(0, 1.8, 0.3);
    treeGroup.add(treeLight);

    // Wrapped Gifts under the tree
    const giftSpecs: Array<[number, number, number, number, number, string]> = [
      [-0.45, 0.16, 0.55, 0.34, 0.32, "#b5222a"],
      [0.48, 0.13, 0.48, 0.28, 0.26, "#1f613f"],
      [0.05, 0.12, 0.72, 0.36, 0.24, "#d4a64a"],
      [-0.65, 0.14, -0.15, 0.28, 0.28, "#2b5876"],
    ];
    for (const [gx, gy, gz, gw, gh, gcol] of giftSpecs) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(gw, gh, gw * 0.9),
        new THREE.MeshStandardMaterial({ color: gcol, roughness: 0.6 })
      );
      box.position.set(gx, gy, gz);
      box.rotation.y = gx * 1.3;
      box.castShadow = true;
      treeGroup.add(box);
    }

    // Circular Brass Toy Train Track around the Tree (for the Red Button Surprise!)
    const trackRadius = 1.25;
    const track = new THREE.Mesh(
      new THREE.TorusGeometry(trackRadius, 0.02, 8, 48),
      brassMat
    );
    track.rotation.x = Math.PI / 2;
    track.position.y = 0.025;
    treeGroup.add(track);

    // Miniature Christmas Toy Train
    const trainPivot = new THREE.Group();
    const trainGroup = new THREE.Group();
    trainGroup.position.set(trackRadius, 0.08, 0);

    const locoBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.14, 0.28),
      new THREE.MeshStandardMaterial({ color: "#b5222a", roughness: 0.35, metalness: 0.4 })
    );
    trainGroup.add(locoBody);

    const smokestack = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.032, 0.11, 8),
      brassMat
    );
    smokestack.position.set(0, 0.11, -0.08);
    trainGroup.add(smokestack);

    const headlight = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 8, 8),
      new THREE.MeshStandardMaterial({
        color: "#fff8c9",
        emissive: "#ffe169",
        emissiveIntensity: 2.2,
      })
    );
    headlight.position.set(0, 0.01, -0.15);
    trainGroup.add(headlight);

    const carriage = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.12, 0.24),
      new THREE.MeshStandardMaterial({
        color: "#1f613f",
        emissive: "#ffb703",
        emissiveIntensity: 0.35,
        roughness: 0.4,
      })
    );
    carriage.position.set(0, -0.01, 0.3);
    trainGroup.add(carriage);

    trainPivot.add(trainGroup);
    treeGroup.add(trainPivot);

    scene.add(treeGroup);

    // --- COZY FOUR-POSTER BED (SOUTH-WEST) ---
    const bedGroup = new THREE.Group();
    bedGroup.position.set(-1.7, 0, 1.75);

    const bedFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.38, 2.35),
      darkWoodMat
    );
    bedFrame.position.y = 0.22;
    bedFrame.castShadow = true;
    bedGroup.add(bedFrame);

    const headboard = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 1.25, 0.12),
      darkWoodMat
    );
    headboard.position.set(0, 0.85, 1.15);
    bedGroup.add(headboard);

    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(1.98, 0.28, 2.2),
      new THREE.MeshStandardMaterial({ color: "#f3ead8", roughness: 0.9 })
    );
    mattress.position.y = 0.52;
    bedGroup.add(mattress);

    const duvet = new THREE.Mesh(
      new THREE.BoxGeometry(2.04, 0.22, 1.65),
      new THREE.MeshStandardMaterial({ color: "#721822", roughness: 0.88 })
    );
    duvet.position.set(0, 0.58, -0.24);
    bedGroup.add(duvet);

    const throwBlanket = new THREE.Mesh(
      new THREE.BoxGeometry(2.08, 0.08, 0.62),
      new THREE.MeshStandardMaterial({ map: plaidTex, roughness: 0.9 })
    );
    throwBlanket.position.set(0, 0.71, -0.72);
    bedGroup.add(throwBlanket);

    for (const px of [-0.52, 0.52]) {
      const pillow = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.18, 0.42),
        new THREE.MeshStandardMaterial({ color: "#efe6d5", roughness: 0.92 })
      );
      pillow.position.set(px, 0.74, 0.82);
      bedGroup.add(pillow);
    }

    scene.add(bedGroup);

    // --- ANTIQUE WRITING DESK & CONCIERGE LEDGER (EAST WALL) ---
    const deskGroup = new THREE.Group();
    deskGroup.position.set(3.2, 0, 1.35);

    const deskTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.08, 1.55),
      darkWoodMat
    );
    deskTop.position.y = 0.78;
    deskTop.castShadow = true;
    deskGroup.add(deskTop);

    for (const [lx, lz] of [
      [-0.36, -0.68],
      [0.36, -0.68],
      [-0.36, 0.68],
      [0.36, 0.68],
    ]) {
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.76, 0.07),
        darkWoodMat
      );
      leg.position.set(lx, 0.38, lz);
      deskGroup.add(leg);
    }

    // Interactive Leather Concierge Ledger
    const ledger = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.05, 0.52),
      new THREE.MeshStandardMaterial({
        color: "#6b1d24",
        roughness: 0.55,
      })
    );
    ledger.position.set(-0.04, 0.845, 0);
    registerInteractive(
      ledger,
      "booking-ledger",
      "Concierge Ledger — Open Booking & Availability"
    );
    deskGroup.add(ledger);

    const brassBell = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      brassMat
    );
    brassBell.position.set(0.08, 0.82, -0.45);
    registerInteractive(
      brassBell,
      "booking-ledger",
      "Concierge Bell — Open Booking & Availability"
    );
    deskGroup.add(brassBell);

    scene.add(deskGroup);

    // --- WORKING BRASS WALL LIGHT SWITCH (EAST WALL) ---
    const switchGroup = new THREE.Group();
    switchGroup.position.set(W / 2 - 0.11, 1.42, 0.15);

    const switchPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.22, 0.14),
      brassMat
    );
    registerInteractive(
      switchPlate,
      "light-switch",
      "Brass Light Switch — Toggle Room Lights (L)"
    );
    switchGroup.add(switchPlate);

    const switchLever = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.05, 0.03),
      brassMat
    );
    switchLever.position.set(-0.035, 0, 0);
    registerInteractive(
      switchLever,
      "light-switch",
      "Brass Light Switch — Toggle Room Lights (L)"
    );
    switchGroup.add(switchLever);

    const switchLedMat = new THREE.MeshStandardMaterial({
      color: "#ffb703",
      emissive: "#ffb703",
      emissiveIntensity: 1.8,
    });
    const switchLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 8, 8),
      switchLedMat
    );
    switchLed.position.set(-0.025, 0.07, 0);
    switchGroup.add(switchLed);

    scene.add(switchGroup);

    // --- THE RED BUTTON PEDESTAL (NEAR WINDOW & HEARTH) ---
    const pedestalGroup = new THREE.Group();
    pedestalGroup.position.set(-0.3, 0, -1.65);

    const pedBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 0.12, 16),
      darkWoodMat
    );
    pedBase.position.y = 0.06;
    pedestalGroup.add(pedBase);

    const pedColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.14, 0.82, 16),
      darkWoodMat
    );
    pedColumn.position.y = 0.52;
    pedColumn.castShadow = true;
    pedestalGroup.add(pedColumn);

    const pedCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.16, 0.09, 16),
      brassMat
    );
    pedCollar.position.y = 0.96;
    pedestalGroup.add(pedCollar);

    const redButtonMat = new THREE.MeshStandardMaterial({
      color: "#e6192e",
      emissive: "#b80d1e",
      emissiveIntensity: 0.9,
      roughness: 0.22,
      metalness: 0.15,
    });
    const redButtonDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.65),
      redButtonMat
    );
    redButtonDome.position.y = 1.0;
    registerInteractive(
      redButtonDome,
      "red-button",
      "The Red Button — Press for a Christmas Surprise (R)"
    );
    pedestalGroup.add(redButtonDome);

    const redButtonGlow = new THREE.PointLight("#ff2a3c", 0.7, 2.2, 2);
    redButtonGlow.position.set(0, 1.18, 0);
    pedestalGroup.add(redButtonGlow);

    scene.add(pedestalGroup);

    // --- CHANDELIER & MAIN ROOM LIGHTING (CONTROLLED BY LIGHT SWITCH) ---
    const chandelier = new THREE.Group();
    chandelier.position.set(0, H - 0.55, 0);

    const chain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.55, 8),
      brassMat
    );
    chain.position.y = 0.28;
    chandelier.add(chain);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.03, 10, 28),
      brassMat
    );
    ring.rotation.x = Math.PI / 2;
    chandelier.add(ring);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: "#fff6d6",
      emissive: "#ffcf6e",
      emissiveIntensity: 2.0,
    });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 10, 10),
        bulbMat
      );
      bulb.position.set(Math.cos(a) * 0.58, 0.08, Math.sin(a) * 0.58);
      chandelier.add(bulb);
    }
    scene.add(chandelier);

    const mainLight = new THREE.PointLight("#ffdfb0", 14, 15, 1.6);
    mainLight.position.set(0, H - 0.72, 0);
    mainLight.castShadow = true;
    scene.add(mainLight);

    const ambientLight = new THREE.AmbientLight("#6b7fa8", 0.55);
    scene.add(ambientLight);

    // --- INDOOR MAGIC STARDUST (FOR RED BUTTON SURPRISE) ---
    const dustCount = 220;
    const dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 6.8;
      dustPositions[i * 3 + 1] = 0.4 + Math.random() * 3.0;
      dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 5.8;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      color: "#ffe484",
      size: 0.14,
      map: glowTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const magicDust = new THREE.Points(dustGeo, dustMat);
    scene.add(magicDust);

    // --- INPUT HANDLING (DRAG LOOK + WASD + CLICK INTERACT) ---
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let isDragging = false;
    let dragDistance = 0;
    let lastX = 0;
    let lastY = 0;
    const keys = new Set<string>();

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      roomAudio.startFireplace();
      isDragging = true;
      dragDistance = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      cameraTargetRef.current = null;
    };

    const onPointerMove = (e: PointerEvent) => {
      updatePointer(e);
      if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        dragDistance += Math.abs(dx) + Math.abs(dy);
        lastX = e.clientX;
        lastY = e.clientY;
        yaw -= dx * 0.0042;
        pitch = Math.max(-1.05, Math.min(0.95, pitch - dy * 0.0038));
        camera.rotation.y = yaw;
        camera.rotation.x = pitch;
        return;
      }

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, false);
      if (hits.length > 0) {
        const label = hits[0].object.userData.label as string;
        setHoveredLabel(label);
        renderer.domElement.style.cursor = "pointer";
      } else {
        setHoveredLabel(null);
        renderer.domElement.style.cursor = "grab";
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      if (dragDistance < 6) {
        updatePointer(e);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(interactiveMeshes, false);
        if (hits.length > 0) {
          const action = hits[0].object.userData.action as string;
          if (action === "light-switch") {
            onToggleLightsRef.current();
          } else if (action === "red-button") {
            onTriggerSurpriseRef.current();
          } else if (action === "booking-ledger") {
            onOpenBookingRef.current();
          }
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement &&
        ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      keys.add(k);
      if (k === "l") {
        roomAudio.startFireplace();
        onToggleLightsRef.current();
      } else if (k === "r") {
        roomAudio.startFireplace();
        onTriggerSurpriseRef.current();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.key.toLowerCase());
    };

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", onResize);

    // --- ANIMATION LOOP ---
    let animId = 0;
    let prevTime = performance.now();
    let trainAngle = 0;

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min((now - prevTime) / 1000, 0.05);
      prevTime = now;
      const t = now * 0.001;

      const surpriseActive = now < surpriseEndRef.current;

      // Smooth camera preset transition
      if (cameraTargetRef.current) {
        const tgt = cameraTargetRef.current;
        camera.position.lerp(tgt.pos, 0.09);
        yaw += (tgt.yaw - yaw) * 0.09;
        pitch += (tgt.pitch - pitch) * 0.09;
        camera.rotation.y = yaw;
        camera.rotation.x = pitch;
        if (
          camera.position.distanceTo(tgt.pos) < 0.03 &&
          Math.abs(tgt.yaw - yaw) < 0.015
        ) {
          cameraTargetRef.current = null;
        }
      }

      // WASD / Arrow movement
      const moveSpeed = 2.6 * dt;
      const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      let moved = false;
      if (keys.has("w") || keys.has("arrowup")) {
        camera.position.addScaledVector(forward, moveSpeed);
        moved = true;
      }
      if (keys.has("s") || keys.has("arrowdown")) {
        camera.position.addScaledVector(forward, -moveSpeed);
        moved = true;
      }
      if (keys.has("d") || keys.has("arrowright")) {
        camera.position.addScaledVector(right, moveSpeed);
        moved = true;
      }
      if (keys.has("a") || keys.has("arrowleft")) {
        camera.position.addScaledVector(right, -moveSpeed);
        moved = true;
      }
      if (moved) {
        cameraTargetRef.current = null;
        camera.position.x = Math.max(-3.1, Math.min(3.1, camera.position.x));
        camera.position.z = Math.max(-2.6, Math.min(2.9, camera.position.z));
      }

      // Light switch smooth state
      const targetMain = lightsOnRef.current ? 14 : 0;
      const targetAmbient = lightsOnRef.current ? 0.55 : 0.14;
      mainLight.intensity += (targetMain - mainLight.intensity) * 0.16;
      ambientLight.intensity += (targetAmbient - ambientLight.intensity) * 0.16;
      bulbMat.emissiveIntensity = lightsOnRef.current ? 2.0 : 0.05;
      switchLever.rotation.z = lightsOnRef.current ? 0.42 : -0.42;
      switchLedMat.emissiveIntensity = lightsOnRef.current ? 0.4 : 2.2;

      // Red button physical press animation
      if (buttonPressAnimRef.current > 0) {
        buttonPressAnimRef.current = Math.max(
          0,
          buttonPressAnimRef.current - dt * 2.8
        );
      }
      redButtonDome.position.y = 1.0 - buttonPressAnimRef.current * 0.045;
      redButtonMat.emissiveIntensity = surpriseActive
        ? 1.8 + Math.sin(t * 10) * 0.5
        : 0.75 + Math.sin(t * 2.5) * 0.2;

      // Fireplace flicker
      fireLight.intensity =
        3.1 + Math.sin(t * 11) * 0.35 + Math.cos(t * 17) * 0.25;
      flames.forEach((fl, idx) => {
        fl.scale.y = 0.85 + Math.sin(t * 12 + idx * 1.7) * 0.26;
        fl.scale.x = 0.9 + Math.cos(t * 9 + idx) * 0.12;
      });

      // Tree fairy lights (festive wave during surprise)
      fairyLights.forEach((fl, idx) => {
        if (surpriseActive) {
          fl.mat.emissiveIntensity =
            1.6 + Math.sin(t * 10 - idx * 0.6) * 1.2;
        } else {
          fl.mat.emissiveIntensity =
            1.1 + Math.sin(t * 2.4 + fl.phase) * 0.55;
        }
      });

      // Toy train motion during surprise
      if (surpriseActive) {
        trainAngle += dt * 1.65;
        trainPivot.rotation.y = trainAngle;
      }

      // Indoor magic stardust during surprise
      const targetDust = surpriseActive ? 0.92 : 0;
      dustMat.opacity += (targetDust - dustMat.opacity) * 0.06;
      if (dustMat.opacity > 0.01) {
        const dp = dustGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < dustCount; i++) {
          let y = dp.getY(i) - dt * 0.28;
          const x = dp.getX(i) + Math.sin(t * 1.5 + i) * dt * 0.18;
          if (y < 0.2) y = 3.4;
          dp.setXY(i, x, y);
        }
        dp.needsUpdate = true;
      }

      // Outdoor falling snow
      const sp = snowGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < snowCount; i++) {
        let y = sp.getY(i) - dt * 0.95;
        let x = sp.getX(i) + Math.sin(t + i * 0.3) * dt * 0.22;
        if (y < -0.4) {
          y = 11.5;
          x = (Math.random() - 0.5) * 20;
        }
        sp.setXY(i, x, y);
      }
      sp.needsUpdate = true;

      // Shimmering Aurora Borealis
      auroraMat1.opacity =
        (surpriseActive ? 0.52 : 0.22) + Math.sin(t * 0.9) * 0.06;
      auroraMat2.opacity =
        (surpriseActive ? 0.42 : 0.14) + Math.cos(t * 1.1) * 0.05;
      aurora1.position.x = Math.sin(t * 0.25) * 2.2;
      aurora2.position.x = Math.cos(t * 0.2) * 2.5;

      renderer.render(scene, camera);
    };

    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="room-canvas-wrap">
      <div ref={containerRef} className="room-canvas" />

      {hoveredLabel && (
        <div className="hover-tooltip" role="status">
          {hoveredLabel}
        </div>
      )}

      {surpriseBanner && (
        <div className="surprise-banner" role="status">
          Merry Christmas from Suite 46 — The Midnight Express &amp; Aurora Show!
        </div>
      )}

      <div className="camera-bar" aria-label="Camera views">
        {CAMERA_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`camera-pill ${activePreset === preset.id ? "active" : ""}`}
            onClick={() => jumpToPreset(preset)}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
}
