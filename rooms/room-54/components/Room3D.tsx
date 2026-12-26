"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import BookingPanel from "./BookingPanel";
import { SoundEngine } from "@/lib/sound-engine";
import {
  createArtDecoWallTexture,
  createBalconyTileTexture,
  createClockTexture,
  createMarbleTexture,
  createParquetTexture,
  createPlaqueTexture,
  createSkyscraperTexture,
} from "@/lib/procedural-textures";

type InteractiveTag = "light-switch" | "red-button" | "balcony-door" | "booking-desk";

interface Viewpoint {
  id: string;
  label: string;
  pos: [number, number, number];
  yaw: number;
  pitch: number;
}

const VIEWPOINTS: Viewpoint[] = [
  { id: "suite", label: "Suite", pos: [0, 1.65, 2.3], yaw: 0, pitch: -0.04 },
  { id: "balcony", label: "Balcony", pos: [0, 1.65, -4.8], yaw: 0, pitch: 0.04 },
  { id: "fireplace", label: "Fireplace", pos: [-1.4, 1.6, 0.3], yaw: Math.PI / 2, pitch: -0.04 },
  { id: "button", label: "Red button", pos: [-0.8, 1.55, -0.35], yaw: 0.72, pitch: -0.26 },
  { id: "desk", label: "Concierge", pos: [1.6, 1.6, -0.6], yaw: -0.85, pitch: -0.18 },
];

interface FireworkBurst {
  points: THREE.Points;
  velocities: Float32Array;
  age: number;
  maxAge: number;
  light: THREE.PointLight;
}

export default function Room3D() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);

  const [bookingOpen, setBookingOpen] = useState(false);
  const [lightsOn, setLightsOn] = useState(true);
  const [doorOpen, setDoorOpen] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [muted, setMuted] = useState(false);
  const [onBalcony, setOnBalcony] = useState(false);
  const [hoverLabel, setHoverLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Refs for imperative actions from HUD buttons into the Three.js loop
  const actionsRef = useRef<{
    toggleLights: () => void;
    toggleDoor: () => void;
    pressRedButton: () => void;
    goToViewpoint: (vp: Viewpoint) => void;
  } | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const sound = new SoundEngine();
    soundRef.current = sound;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Scene & Camera
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#050814");
    scene.fog = new THREE.FogExp2("#070c1c", 0.011);

    const camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / container.clientHeight,
      0.1,
      220
    );
    camera.position.set(0, 1.65, 2.3);
    camera.rotation.order = "YXZ";

    // Camera state
    let yaw = 0;
    let pitch = -0.04;
    let targetPos: THREE.Vector3 | null = null;
    let targetYaw: number | null = null;
    let targetPitch: number | null = null;

    // Textures
    const parquetTex = createParquetTexture();
    const wallTex = createArtDecoWallTexture();
    const marbleTex = createMarbleTexture();
    const balconyTex = createBalconyTileTexture();
    const clockCtrl = createClockTexture();

    // Shared materials
    const brassMat = new THREE.MeshStandardMaterial({
      color: "#d4af5f",
      metalness: 0.85,
      roughness: 0.24,
    });
    const darkWalnutMat = new THREE.MeshStandardMaterial({
      color: "#331f14",
      roughness: 0.55,
      metalness: 0.05,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      roughness: 0.78,
      metalness: 0.08,
    });
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: "#121826",
      roughness: 0.85,
    });
    const marbleMat = new THREE.MeshStandardMaterial({
      map: marbleTex,
      roughness: 0.25,
      metalness: 0.05,
    });
    const velvetEmeraldMat = new THREE.MeshStandardMaterial({
      color: "#0e4d3c",
      roughness: 0.9,
      metalness: 0.05,
    });
    const velvetBurgundyMat = new THREE.MeshStandardMaterial({
      color: "#5b1628",
      roughness: 0.88,
      metalness: 0.05,
    });
    const creamLinenMat = new THREE.MeshStandardMaterial({
      color: "#efe6d8",
      roughness: 0.92,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: "#a8cfff",
      transparent: true,
      opacity: 0.16,
      roughness: 0.08,
      metalness: 0.1,
      transmission: 0.2,
    });

    // Interactive registry
    const interactiveMeshes: THREE.Object3D[] = [];
    const registerInteractive = (obj: THREE.Object3D, tag: InteractiveTag, label: string) => {
      obj.userData.interactiveTag = tag;
      obj.userData.interactiveLabel = label;
      interactiveMeshes.push(obj);
    };

    // =====================
    // 1. ROOM ARCHITECTURE
    // =====================
    // Suite dimensions: x in [-4.5, 4.5], z in [-3.5, 3.5], y in [0, 3.6]
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 7),
      new THREE.MeshStandardMaterial({ map: parquetTex, roughness: 0.42, metalness: 0.08 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(9, 7), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 3.6;
    scene.add(ceiling);

    // Left wall (x = -4.5)
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.6, 7), wallMat);
    leftWall.position.set(-4.58, 1.8, 0);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    // Right wall (x = 4.5)
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.6, 7), wallMat);
    rightWall.position.set(4.58, 1.8, 0);
    rightWall.receiveShadow = true;
    scene.add(rightWall);

    // Front wall behind camera (z = 3.5)
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(9.3, 3.6, 0.16), wallMat);
    frontWall.position.set(0, 1.8, 3.58);
    scene.add(frontWall);

    // Brass crown molding & baseboards
    const trimLong = new THREE.BoxGeometry(9, 0.08, 0.08);
    const trimSide = new THREE.BoxGeometry(0.08, 0.08, 7);
    for (const y of [0.06, 3.54]) {
      const tFront = new THREE.Mesh(trimLong, brassMat);
      tFront.position.set(0, y, 3.48);
      scene.add(tFront);
      const tLeft = new THREE.Mesh(trimSide, brassMat);
      tLeft.position.set(-4.48, y, 0);
      scene.add(tLeft);
      const tRight = new THREE.Mesh(trimSide, brassMat);
      tRight.position.set(4.48, y, 0);
      scene.add(tRight);
    }

    // Back wall (z = -3.5) — Panoramic Window + Sliding Glass Balcony Door
    // Left & right structural pillars
    for (const x of [-4.45, -1.5, 1.5, 4.45]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.6, 0.24), wallMat);
      pillar.position.set(x, 1.8, -3.5);
      scene.add(pillar);
    }
    // Top header above window/door
    const header = new THREE.Mesh(new THREE.BoxGeometry(9.1, 0.45, 0.24), wallMat);
    header.position.set(0, 3.38, -3.5);
    scene.add(header);
    // Low sills under left & right panoramic windows
    for (const x of [-2.98, 2.98]) {
      const sill = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.36, 0.24), wallMat);
      sill.position.set(x, 0.18, -3.5);
      scene.add(sill);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 2.85), glassMat);
      pane.position.set(x, 1.78, -3.5);
      scene.add(pane);
    }

    // Sliding Glass Balcony Door (x in [-1.38, 1.38], y in [0, 3.15])
    const doorGroup = new THREE.Group();
    doorGroup.position.set(0, 0, -3.5);
    scene.add(doorGroup);

    const doorPanelLeft = new THREE.Group();
    const doorPanelRight = new THREE.Group();
    const buildDoorPanel = (side: -1 | 1) => {
      const g = new THREE.Group();
      const frameTop = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.08, 0.08), brassMat);
      frameTop.position.set(side * 0.69, 3.12, 0);
      g.add(frameTop);
      const frameBot = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.08, 0.08), brassMat);
      frameBot.position.set(side * 0.69, 0.04, 0);
      g.add(frameBot);
      const frameInner = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.15, 0.08), brassMat);
      frameInner.position.set(side * 0.04, 1.58, 0);
      g.add(frameInner);
      const frameOuter = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.15, 0.08), brassMat);
      frameOuter.position.set(side * 1.34, 1.58, 0);
      g.add(frameOuter);

      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.26, 3.0, 0.02), glassMat);
      glass.position.set(side * 0.69, 1.58, 0);
      registerInteractive(glass, "balcony-door", "Slide balcony door");
      g.add(glass);

      // Door handle
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 12), brassMat);
      handle.position.set(side * 0.14, 1.25, 0.07);
      registerInteractive(handle, "balcony-door", "Slide balcony door");
      g.add(handle);
      return g;
    };
    doorPanelLeft.add(buildDoorPanel(-1));
    doorPanelRight.add(buildDoorPanel(1));
    doorGroup.add(doorPanelLeft, doorPanelRight);

    // =====================
    // 2. WALKABLE BALCONY
    // =====================
    const balconyFloor = new THREE.Mesh(
      new THREE.BoxGeometry(9.2, 0.18, 2.8),
      new THREE.MeshStandardMaterial({ map: balconyTex, roughness: 0.72 })
    );
    balconyFloor.position.set(0, -0.09, -4.9);
    balconyFloor.receiveShadow = true;
    scene.add(balconyFloor);

    // Balustrade railing (front z = -6.22, left x = -4.5, right x = 4.5)
    const railMat = new THREE.MeshStandardMaterial({
      color: "#1b202b",
      metalness: 0.75,
      roughness: 0.35,
    });
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(9.1, 0.07, 0.1), brassMat);
    topRail.position.set(0, 1.05, -6.22);
    scene.add(topRail);

    for (let x = -4.4; x <= 4.41; x += 0.4) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.04, 8), railMat);
      post.position.set(x, 0.52, -6.22);
      scene.add(post);
    }
    for (const side of [-4.5, 4.5]) {
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 2.75), brassMat);
      sideRail.position.set(side, 1.05, -4.88);
      scene.add(sideRail);
      for (let z = -3.7; z >= -6.1; z -= 0.4) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.04, 8), railMat);
        post.position.set(side, 0.52, z);
        scene.add(post);
      }
    }

    // Balcony corner globe lanterns
    for (const x of [-4.35, 4.35]) {
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 1.2, 12), railMat);
      stand.position.set(x, 0.6, -6.15);
      scene.add(stand);
      const globe = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 16, 16),
        new THREE.MeshBasicMaterial({ color: "#ffe3a8" })
      );
      globe.position.set(x, 1.28, -6.15);
      scene.add(globe);
    }

    // Balcony bistro table & champagne flutes
    const bistroTable = new THREE.Group();
    bistroTable.position.set(-2.6, 0, -5.0);
    const bBase = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.22, 0.72, 14), railMat);
    bBase.position.y = 0.36;
    const bTop = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 20), marbleMat);
    bTop.position.y = 0.73;
    bistroTable.add(bBase, bTop);
    for (const fx of [-0.14, 0.14]) {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.025, 0.16, 8), glassMat);
      stem.position.set(fx, 0.83, 0);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.014, 0.14, 10), glassMat);
      cup.position.set(fx, 0.94, 0);
      bistroTable.add(stem, cup);
    }
    scene.add(bistroTable);

    // Brass Telescope on balcony right
    const telescope = new THREE.Group();
    telescope.position.set(2.8, 0, -5.4);
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.012, 1.25, 8), darkWalnutMat);
      const ang = (i * Math.PI * 2) / 3;
      leg.position.set(Math.cos(ang) * 0.22, 0.58, Math.sin(ang) * 0.22);
      leg.rotation.z = Math.cos(ang) * 0.24;
      leg.rotation.x = -Math.sin(ang) * 0.24;
      telescope.add(leg);
    }
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.04, 0.95, 16), brassMat);
    tube.position.set(0, 1.28, -0.1);
    tube.rotation.x = Math.PI / 2 - 0.28;
    telescope.add(tube);
    scene.add(telescope);

    // Overhead balcony string fairy lights
    for (let i = 0; i < 13; i++) {
      const t = i / 12;
      const lx = -4.2 + t * 8.4;
      const ly = 3.1 - Math.sin(t * Math.PI) * 0.35;
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.04, 8, 8),
        new THREE.MeshBasicMaterial({ color: "#ffd98a" })
      );
      bulb.position.set(lx, ly, -5.85);
      scene.add(bulb);
    }

    // =====================
    // 3. OUTSIDE SKYLINE & NIGHT SKY
    // =====================
    // Starfield
    const starCount = 700;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.45;
      const r = 95 + Math.random() * 40;
      starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      starPos[i * 3 + 1] = Math.cos(phi) * r + 5;
      starPos[i * 3 + 2] = -Math.abs(Math.sin(phi) * Math.sin(theta) * r) - 10;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: "#dbeafe", size: 0.45, transparent: true, opacity: 0.85 })
    );
    scene.add(stars);

    // Crescent Moon
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(3.2, 24, 24),
      new THREE.MeshBasicMaterial({ color: "#fff6d6" })
    );
    moon.position.set(28, 38, -95);
    scene.add(moon);

    // City Skyline (38 skyscrapers)
    const skyTexCache = [
      createSkyscraperTexture(1),
      createSkyscraperTexture(2),
      createSkyscraperTexture(3),
      createSkyscraperTexture(4),
    ];
    for (let i = 0; i < 38; i++) {
      const w = 3.2 + (i % 5) * 1.1;
      const d = 3.2 + (i % 4) * 0.9;
      const h = 14 + ((i * 19) % 36);
      const x = -65 + i * 3.6 + ((i % 3) - 1) * 1.4;
      const z = -34 - (i % 5) * 9.5;
      const tex = skyTexCache[i % skyTexCache.length];
      const bMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color("#ffdca8"),
        emissiveIntensity: 0.65,
        roughness: 0.8,
      });
      const bldg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bMat);
      bldg.position.set(x, h / 2 - 22, z);
      scene.add(bldg);

      // Rooftop red/gold aviation beacon on taller towers
      if (h > 34) {
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 8, 8),
          new THREE.MeshBasicMaterial({ color: "#ff4d6d" })
        );
        beacon.position.set(x, h - 21.7, z);
        scene.add(beacon);
      }
    }

    // Shimmering River below
    const river = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 45),
      new THREE.MeshStandardMaterial({
        color: "#091326",
        roughness: 0.15,
        metalness: 0.85,
      })
    );
    river.rotation.x = -Math.PI / 2;
    river.position.set(0, -21, -24);
    scene.add(river);

    // =====================
    // 4. INTERIOR FURNISHINGS
    // =====================
    // Plush circular rug
    const rug = new THREE.Mesh(
      new THREE.CylinderGeometry(2.1, 2.1, 0.02, 48),
      velvetBurgundyMat
    );
    rug.position.set(-0.6, 0.01, 0.1);
    rug.receiveShadow = true;
    scene.add(rug);

    // Grand King Bed (right side, x = 2.6, z = 1.2)
    const bedGroup = new THREE.Group();
    bedGroup.position.set(2.55, 0, 1.35);
    const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.42, 2.2), darkWalnutMat);
    bedFrame.position.y = 0.21;
    bedFrame.castShadow = true;
    bedFrame.receiveShadow = true;
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.28, 2.08), creamLinenMat);
    mattress.position.y = 0.54;
    const duvet = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.16, 1.48), velvetEmeraldMat);
    duvet.position.set(0, 0.65, -0.26);
    const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.45, 0.16), velvetBurgundyMat);
    headboard.position.set(0, 0.92, 1.06);
    const headboardTrim = new THREE.Mesh(new THREE.BoxGeometry(2.56, 0.06, 0.18), brassMat);
    headboardTrim.position.set(0, 1.66, 1.06);
    for (const px of [-0.55, 0.55]) {
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.2, 0.44), creamLinenMat);
      pillow.position.set(px, 0.76, 0.72);
      pillow.rotation.x = 0.18;
      bedGroup.add(pillow);
    }
    bedGroup.add(bedFrame, mattress, duvet, headboard, headboardTrim);
    scene.add(bedGroup);

    // Bedside table + warm lamp
    const nightstand = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.58, 0.52), darkWalnutMat);
    nightstand.position.set(1.05, 0.29, 2.15);
    scene.add(nightstand);
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.26, 12), brassMat);
    lampBase.position.set(1.05, 0.71, 2.15);
    const lampShade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.18, 0.22, 16),
      new THREE.MeshStandardMaterial({
        color: "#fff1d0",
        emissive: "#ffb347",
        emissiveIntensity: 0.9,
      })
    );
    lampShade.position.set(1.05, 0.92, 2.15);
    scene.add(lampBase, lampShade);

    // Art Deco Fireplace (left wall, x = -4.25, z = 0.2)
    const fpGroup = new THREE.Group();
    fpGroup.position.set(-4.22, 0, 0.2);
    const fpSurround = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.35, 1.9), marbleMat);
    fpSurround.position.y = 0.675;
    const fpMantel = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.1, 2.1), marbleMat);
    fpMantel.position.y = 1.38;
    const fpCavity = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.85, 1.25),
      new THREE.MeshStandardMaterial({ color: "#0b0908", roughness: 0.95 })
    );
    fpCavity.position.set(0.14, 0.48, 0);
    // Glowing embers
    const emberMat = new THREE.MeshBasicMaterial({ color: "#ff6b1a" });
    const emberLog = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.85, 10), emberMat);
    emberLog.rotation.x = Math.PI / 2;
    emberLog.position.set(0.18, 0.18, 0);
    fpGroup.add(fpSurround, fpMantel, fpCavity, emberLog);
    scene.add(fpGroup);

    // Live NYE Countdown Clock above Fireplace
    const clockFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.74, 1.78), brassMat);
    clockFrame.position.set(-4.44, 2.3, 0.2);
    scene.add(clockFrame);
    const clockScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(1.66, 0.62),
      new THREE.MeshBasicMaterial({ map: clockCtrl.texture })
    );
    clockScreen.rotation.y = Math.PI / 2;
    clockScreen.position.set(-4.37, 2.3, 0.2);
    scene.add(clockScreen);

    // Velvet Lounge Armchair (facing fireplace/window)
    const chairGroup = new THREE.Group();
    chairGroup.position.set(-2.35, 0, 0.85);
    chairGroup.rotation.y = 2.4;
    const cSeat = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.34, 0.82), velvetEmeraldMat);
    cSeat.position.y = 0.28;
    const cBack = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.68, 0.2), velvetEmeraldMat);
    cBack.position.set(0, 0.68, -0.34);
    for (const ax of [-0.38, 0.38]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.8), velvetEmeraldMat);
      arm.position.set(ax, 0.48, 0);
      chairGroup.add(arm);
    }
    chairGroup.add(cSeat, cBack);
    scene.add(chairGroup);

    // Champagne Bar Console (front-left, x = -2.6, z = 2.85)
    const barGroup = new THREE.Group();
    barGroup.position.set(-2.6, 0, 2.85);
    const barBody = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.86, 0.56), darkWalnutMat);
    barBody.position.y = 0.43;
    const barTop = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.06, 0.62), marbleMat);
    barTop.position.y = 0.89;
    const iceBucket = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.1, 0.24, 16),
      new THREE.MeshStandardMaterial({ color: "#e5e7eb", metalness: 0.9, roughness: 0.15 })
    );
    iceBucket.position.set(-0.35, 1.04, 0);
    const bottle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.045, 0.34, 12),
      new THREE.MeshStandardMaterial({ color: "#14532d", roughness: 0.15, metalness: 0.2 })
    );
    bottle.position.set(-0.35, 1.18, 0);
    bottle.rotation.z = 0.18;
    // Spinning vinyl turntable
    const turntableBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.34), darkWalnutMat);
    turntableBase.position.set(0.32, 0.96, 0);
    const vinylRecord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.012, 24),
      new THREE.MeshStandardMaterial({ color: "#111111", roughness: 0.2 })
    );
    vinylRecord.position.set(0.32, 1.01, 0);
    barGroup.add(barBody, barTop, iceBucket, bottle, turntableBase, vinylRecord);
    scene.add(barGroup);

    // Concierge Writing Desk & Booking Tablet (right-back, x = 3.1, z = -1.65)
    const deskGroup = new THREE.Group();
    deskGroup.position.set(3.15, 0, -1.75);
    deskGroup.rotation.y = -0.35;
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.07, 0.68), darkWalnutMat);
    deskTop.position.y = 0.76;
    for (const [lx, lz] of [
      [-0.58, -0.26],
      [0.58, -0.26],
      [-0.58, 0.26],
      [0.58, 0.26],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.74, 10), brassMat);
      leg.position.set(lx, 0.37, lz);
      deskGroup.add(leg);
    }
    const tabletStand = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.04), brassMat);
    tabletStand.position.set(0, 0.95, -0.05);
    tabletStand.rotation.x = -0.28;
    const tabletScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.26),
      new THREE.MeshBasicMaterial({
        map: createPlaqueTexture("CONCIERGE", "Click to Book Suite 54"),
      })
    );
    tabletScreen.position.set(0, 0.955, -0.025);
    tabletScreen.rotation.x = -0.28;
    registerInteractive(tabletStand, "booking-desk", "Open Suite 54 Concierge & Booking");
    registerInteractive(tabletScreen, "booking-desk", "Open Suite 54 Concierge & Booking");
    deskGroup.add(deskTop, tabletStand, tabletScreen);
    scene.add(deskGroup);

    // =====================
    // 5. WORKING LIGHT SWITCH
    // =====================
    const switchGroup = new THREE.Group();
    switchGroup.position.set(-1.95, 1.38, -3.38);
    const switchPlate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.025), brassMat);
    const switchLever = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.07, 0.06), brassMat);
    switchLever.position.set(0, 0.01, 0.03);
    switchLever.rotation.x = -0.35;
    const switchLed = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 8, 8),
      new THREE.MeshBasicMaterial({ color: "#4ade80" })
    );
    switchLed.position.set(0, -0.065, 0.018);
    registerInteractive(switchPlate, "light-switch", "Toggle room lights");
    registerInteractive(switchLever, "light-switch", "Toggle room lights");
    switchGroup.add(switchPlate, switchLever, switchLed);
    scene.add(switchGroup);

    // =====================
    // 6. THE RED BUTTON (MIDNIGHT SURPRISE)
    // =====================
    const buttonGroup = new THREE.Group();
    buttonGroup.position.set(-1.65, 0, -1.45);
    buttonGroup.rotation.y = 0.55;
    const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.08, 24), brassMat);
    pedBase.position.y = 0.04;
    const pedCol = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.92, 20), darkWalnutMat);
    pedCol.position.y = 0.5;
    const pedTop = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.08, 24), brassMat);
    pedTop.position.y = 0.98;
    const buttonCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.05, 24), brassMat);
    buttonCollar.position.y = 1.04;

    const redButtonMat = new THREE.MeshStandardMaterial({
      color: "#dc2626",
      emissive: "#ef4444",
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.1,
    });
    const redButtonDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.65),
      redButtonMat
    );
    redButtonDome.position.y = 1.05;
    registerInteractive(redButtonDome, "red-button", "Press the Red Button");
    registerInteractive(buttonCollar, "red-button", "Press the Red Button");

    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.11),
      new THREE.MeshBasicMaterial({ map: createPlaqueTexture("MIDNIGHT", "PRESS") })
    );
    plaque.position.set(0, 0.78, 0.135);
    buttonGroup.add(pedBase, pedCol, pedTop, buttonCollar, redButtonDome, plaque);
    scene.add(buttonGroup);

    // =====================
    // 7. CHANDELIER & LIGHTING
    // =====================
    const chandelierGroup = new THREE.Group();
    chandelierGroup.position.set(0, 3.55, -0.2);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.65, 8), brassMat);
    rod.position.y = -0.32;
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.028, 12, 36), brassMat);
    ring1.rotation.x = Math.PI / 2;
    ring1.position.y = -0.68;
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.022, 12, 28), brassMat);
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = -0.9;
    chandelierGroup.add(rod, ring1, ring2);

    const crystalBulbMat = new THREE.MeshBasicMaterial({ color: "#ffe7b3" });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), crystalBulbMat);
      bulb.position.set(Math.cos(a) * 0.58, -0.63, Math.sin(a) * 0.58);
      chandelierGroup.add(bulb);
    }
    scene.add(chandelierGroup);

    // Lights
    const ambientLight = new THREE.AmbientLight("#8aa4d6", 0.35);
    scene.add(ambientLight);

    const mainChandelierLight = new THREE.PointLight("#ffd699", 22, 16, 1.5);
    mainChandelierLight.position.set(0, 2.7, -0.2);
    mainChandelierLight.castShadow = true;
    mainChandelierLight.shadow.mapSize.set(1024, 1024);
    scene.add(mainChandelierLight);

    const fillLight = new THREE.PointLight("#ffca80", 7, 12, 1.6);
    fillLight.position.set(2.2, 2.3, 1.2);
    scene.add(fillLight);

    const fireplaceLight = new THREE.PointLight("#ff7b29", 6.5, 7, 1.7);
    fireplaceLight.position.set(-3.7, 0.65, 0.2);
    scene.add(fireplaceLight);

    const bedsideLight = new THREE.PointLight("#ffc278", 3.5, 5, 1.8);
    bedsideLight.position.set(1.05, 1.15, 2.15);
    scene.add(bedsideLight);

    const balconyLight = new THREE.PointLight("#ffd9a0", 5, 9, 1.6);
    balconyLight.position.set(0, 2.6, -5.0);
    scene.add(balconyLight);

    // =====================
    // 8. RED BUTTON SURPRISE PROPS (DISCO BALL, CONFETTI, FIREWORKS)
    // =====================
    const discoBallGroup = new THREE.Group();
    discoBallGroup.position.set(0, 4.4, -0.2); // hidden above ceiling until triggered
    const discoSphere = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.32, 2),
      new THREE.MeshStandardMaterial({
        color: "#ffe49e",
        metalness: 0.98,
        roughness: 0.08,
        flatShading: true,
        emissive: "#b8860b",
        emissiveIntensity: 0.35,
      })
    );
    discoBallGroup.add(discoSphere);
    const discoLightA = new THREE.PointLight("#ffd166", 0, 14, 1.4);
    const discoLightB = new THREE.PointLight("#f472b6", 0, 14, 1.4);
    const discoLightC = new THREE.PointLight("#38bdf8", 0, 14, 1.4);
    discoBallGroup.add(discoLightA, discoLightB, discoLightC);
    scene.add(discoBallGroup);

    // Confetti particle system inside room
    const confettiCount = 320;
    const confettiPos = new Float32Array(confettiCount * 3);
    const confettiColors = new Float32Array(confettiCount * 3);
    const confettiVel = new Float32Array(confettiCount * 3);
    const palette = [
      new THREE.Color("#ffd166"),
      new THREE.Color("#f43f5e"),
      new THREE.Color("#38bdf8"),
      new THREE.Color("#a855f7"),
      new THREE.Color("#fef08a"),
    ];
    for (let i = 0; i < confettiCount; i++) {
      confettiPos[i * 3] = (Math.random() - 0.5) * 7.5;
      confettiPos[i * 3 + 1] = 3.6 + Math.random() * 2.5;
      confettiPos[i * 3 + 2] = (Math.random() - 0.5) * 6.0;
      confettiVel[i * 3] = (Math.random() - 0.5) * 0.4;
      confettiVel[i * 3 + 1] = -0.6 - Math.random() * 0.9;
      confettiVel[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
      const c = palette[i % palette.length];
      confettiColors[i * 3] = c.r;
      confettiColors[i * 3 + 1] = c.g;
      confettiColors[i * 3 + 2] = c.b;
    }
    const confettiGeo = new THREE.BufferGeometry();
    confettiGeo.setAttribute("position", new THREE.BufferAttribute(confettiPos, 3));
    confettiGeo.setAttribute("color", new THREE.BufferAttribute(confettiColors, 3));
    const confettiMat = new THREE.PointsMaterial({
      size: 0.085,
      vertexColors: true,
      transparent: true,
      opacity: 0,
    });
    const confettiPoints = new THREE.Points(confettiGeo, confettiMat);
    scene.add(confettiPoints);

    // Fireworks manager
    const fireworks: FireworkBurst[] = [];
    const spawnFirework = (x: number, y: number, z: number) => {
      const count = 90;
      const positions = new Float32Array(count * 3);
      const velocities = new Float32Array(count * 3);
      const color = palette[Math.floor(Math.random() * palette.length)];
      for (let i = 0; i < count; i++) {
        positions[i * 3] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 3.5 + Math.random() * 5.5;
        velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
        velocities[i * 3 + 1] = Math.cos(phi) * speed;
        velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        color,
        size: 0.42,
        transparent: true,
        opacity: 1,
      });
      const points = new THREE.Points(geo, mat);
      scene.add(points);

      const light = new THREE.PointLight(color, 18, 55, 1.4);
      light.position.set(x, y, z);
      scene.add(light);

      fireworks.push({ points, velocities, age: 0, maxAge: 2.3, light });
    };

    // =====================
    // 9. INTERACTION & STATE
    // =====================
    let isLightsOn = true;
    let isDoorOpen = false;
    let doorProgress = 0;
    let celebrationRemaining = 0;
    let nextCelebrationFw = 0;
    let ambientFwTimer = 3.5;
    let countdownSecondsLeft = 90; // starts at 23:58:30
    let lastClockTick = performance.now();

    const toggleLights = () => {
      isLightsOn = !isLightsOn;
      setLightsOn(isLightsOn);
      sound.playLightSwitch(isLightsOn);
      switchLever.rotation.x = isLightsOn ? -0.35 : 0.35;
      (switchLed.material as THREE.MeshBasicMaterial).color.set(
        isLightsOn ? "#4ade80" : "#f59e0b"
      );
      crystalBulbMat.color.set(isLightsOn ? "#ffe7b3" : "#3a352d");
      showToast(isLightsOn ? "Room lights on" : "Stargazing mode — lights dimmed");
    };

    const toggleDoor = () => {
      isDoorOpen = !isDoorOpen;
      setDoorOpen(isDoorOpen);
      sound.playDoorSlide();
      showToast(isDoorOpen ? "Balcony doors open — step outside" : "Balcony doors closed");
    };

    const pressRedButton = () => {
      sound.playMidnightCelebration();
      celebrationRemaining = 12.0;
      nextCelebrationFw = 0.1;
      setCelebrating(true);
      redButtonDome.position.y = 1.02;
      // Reset confetti positions to ceiling
      const posAttr = confettiGeo.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < confettiCount; i++) {
        posAttr.setXYZ(
          i,
          (Math.random() - 0.5) * 7.5,
          3.4 + Math.random() * 1.8,
          (Math.random() - 0.5) * 6.0
        );
      }
      posAttr.needsUpdate = true;
      showToast("Happy New Year! Midnight celebration triggered");
    };

    const goToViewpoint = (vp: Viewpoint) => {
      sound.unlock();
      if (vp.id === "balcony" && !isDoorOpen) {
        isDoorOpen = true;
        setDoorOpen(true);
        sound.playDoorSlide();
      }
      targetPos = new THREE.Vector3(...vp.pos);
      targetYaw = vp.yaw;
      targetPitch = vp.pitch;
    };

    actionsRef.current = {
      toggleLights,
      toggleDoor,
      pressRedButton,
      goToViewpoint,
    };

    // =====================
    // 10. INPUT HANDLERS
    // =====================
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement &&
        ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)
      ) {
        return;
      }
      keys.add(e.code);
      if (e.code === "KeyL") toggleLights();
      if (e.code === "KeyB") setBookingOpen((prev) => !prev);
      if (e.code === "KeyO") toggleDoor();
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);

    let isDragging = false;
    let dragMoved = false;
    let lastMouseX = 0;
    let lastMouseY = 0;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      sound.unlock();
      isDragging = true;
      dragMoved = false;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      updatePointer(e);
      if (isDragging) {
        const dx = e.clientX - lastMouseX;
        const dy = e.clientY - lastMouseY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
          dragMoved = true;
          targetPos = null;
          targetYaw = null;
          targetPitch = null;
        }
        yaw -= dx * 0.0042;
        pitch = Math.max(-1.05, Math.min(1.05, pitch - dy * 0.0042));
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        return;
      }

      // Hover raycast
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, false);
      if (hits.length > 0 && hits[0].distance < 8.5) {
        const label = hits[0].object.userData.interactiveLabel as string;
        setHoverLabel(label);
        renderer.domElement.style.cursor = "pointer";
      } else {
        setHoverLabel(null);
        renderer.domElement.style.cursor = "grab";
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      if (!dragMoved) {
        updatePointer(e);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(interactiveMeshes, false);
        if (hits.length > 0 && hits[0].distance < 8.5) {
          const tag = hits[0].object.userData.interactiveTag as InteractiveTag;
          if (tag === "light-switch") toggleLights();
          else if (tag === "red-button") pressRedButton();
          else if (tag === "balcony-door") toggleDoor();
          else if (tag === "booking-desk") setBookingOpen(true);
        }
      }
    };

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", onResize);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    // =====================
    // 11. ANIMATION LOOP
    // =====================
    let rafId = 0;
    let prevTime = performance.now();
    let lastOutdoorState = false;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - prevTime) / 1000);
      prevTime = now;

      // Smooth viewpoint glide
      if (targetPos && targetYaw !== null && targetPitch !== null) {
        camera.position.lerp(targetPos, Math.min(1, dt * 5.5));
        yaw += (targetYaw - yaw) * Math.min(1, dt * 5.5);
        pitch += (targetPitch - pitch) * Math.min(1, dt * 5.5);
        if (camera.position.distanceTo(targetPos) < 0.03) {
          targetPos = null;
          targetYaw = null;
          targetPitch = null;
        }
      }

      // Keyboard walking
      const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const move = new THREE.Vector3();
      if (keys.has("KeyW") || keys.has("ArrowUp")) move.add(forward);
      if (keys.has("KeyS") || keys.has("ArrowDown")) move.sub(forward);
      if (keys.has("KeyD") || keys.has("ArrowRight")) move.add(right);
      if (keys.has("KeyA") || keys.has("ArrowLeft")) move.sub(right);

      if (move.lengthSq() > 0) {
        targetPos = null;
        targetYaw = null;
        targetPitch = null;
        move.normalize().multiplyScalar(dt * 3.1);
        const nextX = Math.max(-4.05, Math.min(4.05, camera.position.x + move.x));
        let nextZ = camera.position.z + move.z;

        // Auto-open balcony door when walking right up to the doorway
        if (
          Math.abs(nextX) < 1.25 &&
          nextZ < -2.6 &&
          nextZ > -4.2 &&
          !isDoorOpen
        ) {
          isDoorOpen = true;
          setDoorOpen(true);
          sound.playDoorSlide();
        }

        // Collision: can only cross z = -3.15 through the open doorway (|x| < 1.2)
        const minZ = isDoorOpen && Math.abs(nextX) < 1.2 ? -5.8 : -3.05;
        if (camera.position.z < -3.5) {
          // Already on balcony
          nextZ = Math.max(-5.8, Math.min(3.05, nextZ));
          if (nextZ > -3.6 && Math.abs(nextX) >= 1.2) {
            nextZ = -3.6;
          }
        } else {
          nextZ = Math.max(minZ, Math.min(3.05, nextZ));
        }

        camera.position.x = nextX;
        camera.position.z = nextZ;
      }

      camera.rotation.y = yaw;
      camera.rotation.x = pitch;

      // Balcony audio & badge transition
      const currentlyOutdoor = camera.position.z < -3.5;
      if (currentlyOutdoor !== lastOutdoorState) {
        lastOutdoorState = currentlyOutdoor;
        setOnBalcony(currentlyOutdoor);
        sound.setOutdoor(currentlyOutdoor);
      }

      // Animate sliding balcony door
      const targetDoor = isDoorOpen ? 1 : 0;
      doorProgress += (targetDoor - doorProgress) * Math.min(1, dt * 6);
      doorPanelLeft.position.x = -doorProgress * 1.28;
      doorPanelRight.position.x = doorProgress * 1.28;

      // Animate main lighting transition
      const targetMainIntensity = isLightsOn ? 22 : 0.4;
      const targetFillIntensity = isLightsOn ? 7 : 0.3;
      const targetAmbIntensity = isLightsOn ? 0.38 : 0.14;
      mainChandelierLight.intensity +=
        (targetMainIntensity - mainChandelierLight.intensity) * Math.min(1, dt * 8);
      fillLight.intensity +=
        (targetFillIntensity - fillLight.intensity) * Math.min(1, dt * 8);
      ambientLight.intensity +=
        (targetAmbIntensity - ambientLight.intensity) * Math.min(1, dt * 8);

      // Flicker fireplace
      fireplaceLight.intensity = 5.8 + Math.sin(now * 0.013) * 0.9 + Math.cos(now * 0.029) * 0.5;

      // Spin vinyl record gently
      vinylRecord.rotation.y += dt * 1.6;

      // Update NYE Countdown Clock every second
      if (now - lastClockTick >= 1000) {
        lastClockTick = now;
        if (celebrationRemaining > 0) {
          clockCtrl.update("00:00:00", "HAPPY NEW YEAR · SUITE 54", true);
        } else {
          countdownSecondsLeft = countdownSecondsLeft > 1 ? countdownSecondsLeft - 1 : 90;
          const totalSec = 24 * 3600 - countdownSecondsLeft;
          const hh = String(Math.floor(totalSec / 3600)).padStart(2, "0");
          const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
          const ss = String(totalSec % 60).padStart(2, "0");
          clockCtrl.update(`${hh}:${mm}:${ss}`, "New Year's Eve · Suite 54", false);
        }
      }

      // Red button celebration animation
      if (celebrationRemaining > 0) {
        celebrationRemaining = Math.max(0, celebrationRemaining - dt);
        discoBallGroup.position.y += (2.45 - discoBallGroup.position.y) * Math.min(1, dt * 3.5);
        discoBallGroup.rotation.y += dt * 2.2;
        discoLightA.intensity = 16;
        discoLightB.intensity = 14;
        discoLightC.intensity = 14;
        discoLightA.position.set(Math.cos(now * 0.004) * 1.4, -0.3, Math.sin(now * 0.004) * 1.4);
        discoLightB.position.set(Math.cos(now * 0.005 + 2) * 1.6, -0.5, Math.sin(now * 0.005 + 2) * 1.6);
        discoLightC.position.set(Math.cos(now * 0.006 + 4) * 1.5, -0.2, Math.sin(now * 0.006 + 4) * 1.5);

        confettiMat.opacity = Math.min(0.95, confettiMat.opacity + dt * 2);
        const posAttr = confettiGeo.getAttribute("position") as THREE.BufferAttribute;
        for (let i = 0; i < confettiCount; i++) {
          let cx = posAttr.getX(i) + confettiVel[i * 3] * dt + Math.sin(now * 0.003 + i) * 0.004;
          let cy = posAttr.getY(i) + confettiVel[i * 3 + 1] * dt;
          let cz = posAttr.getZ(i) + confettiVel[i * 3 + 2] * dt;
          if (cy < 0.05) {
            cy = 3.5;
            cx = (Math.random() - 0.5) * 7.5;
            cz = (Math.random() - 0.5) * 6.0;
          }
          posAttr.setXYZ(i, cx, cy, cz);
        }
        posAttr.needsUpdate = true;

        nextCelebrationFw -= dt;
        if (nextCelebrationFw <= 0) {
          nextCelebrationFw = 0.75 + Math.random() * 0.45;
          spawnFirework(
            (Math.random() - 0.5) * 28,
            7 + Math.random() * 14,
            -22 - Math.random() * 18
          );
        }

        if (celebrationRemaining === 0) {
          setCelebrating(false);
          redButtonDome.position.y = 1.05;
        }
      } else {
        discoBallGroup.position.y += (4.4 - discoBallGroup.position.y) * Math.min(1, dt * 2.5);
        discoLightA.intensity *= 0.92;
        discoLightB.intensity *= 0.92;
        discoLightC.intensity *= 0.92;
        confettiMat.opacity = Math.max(0, confettiMat.opacity - dt * 0.8);

        // Occasional distant ambient NYE fireworks outside
        ambientFwTimer -= dt;
        if (ambientFwTimer <= 0) {
          ambientFwTimer = 4.5 + Math.random() * 4.5;
          spawnFirework(
            (Math.random() - 0.5) * 44,
            10 + Math.random() * 16,
            -38 - Math.random() * 24
          );
        }
      }

      // Pulse red button glow gently when ready
      redButtonMat.emissiveIntensity =
        celebrationRemaining > 0 ? 1.8 : 0.75 + Math.sin(now * 0.005) * 0.3;

      // Update active fireworks
      for (let i = fireworks.length - 1; i >= 0; i--) {
        const fw = fireworks[i];
        fw.age += dt;
        const life = 1 - fw.age / fw.maxAge;
        if (life <= 0) {
          scene.remove(fw.points);
          scene.remove(fw.light);
          fw.points.geometry.dispose();
          (fw.points.material as THREE.Material).dispose();
          fireworks.splice(i, 1);
          continue;
        }
        const pos = fw.points.geometry.getAttribute("position") as THREE.BufferAttribute;
        for (let p = 0; p < pos.count; p++) {
          fw.velocities[p * 3 + 1] -= 3.2 * dt; // gravity
          pos.setXYZ(
            p,
            pos.getX(p) + fw.velocities[p * 3] * dt,
            pos.getY(p) + fw.velocities[p * 3 + 1] * dt,
            pos.getZ(p) + fw.velocities[p * 3 + 2] * dt
          );
        }
        pos.needsUpdate = true;
        (fw.points.material as THREE.PointsMaterial).opacity = life;
        fw.light.intensity = life * 18;
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      sound.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundRef.current?.setMuted(next);
  };

  return (
    <div
      style={{
        position: "relative",
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        background: "#050814",
        userSelect: "none",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* 3D Canvas Container */}
      <div ref={mountRef} style={{ width: "100%", height: "100%" }} />

      {/* Top-left Suite Title */}
      <div
        style={{
          position: "fixed",
          top: "18px",
          left: "20px",
          zIndex: 20,
          background: "rgba(10, 15, 28, 0.72)",
          backdropFilter: "blur(8px)",
          border: "1px solid rgba(212, 175, 95, 0.35)",
          borderRadius: "12px",
          padding: "10px 16px",
          color: "#f2eadc",
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            fontFamily: "Georgia, serif",
            fontSize: "17px",
            fontWeight: 600,
            color: "#f5d78e",
          }}
        >
          Suite 54 · The Midnight Observatory
        </div>
        <div style={{ fontSize: "12px", color: "#b8c0d4", marginTop: "2px" }}>
          {onBalcony
            ? "Penthouse Balcony · Open Night Sky"
            : "Drag to look · WASD to walk · Click objects to interact"}
        </div>
      </div>

      {/* Top-right Action Controls */}
      <div
        style={{
          position: "fixed",
          top: "18px",
          right: "20px",
          zIndex: 20,
          display: "flex",
          gap: "8px",
          flexWrap: "wrap",
          justifyContent: "flex-end",
        }}
      >
        <button
          type="button"
          onClick={() => actionsRef.current?.toggleLights()}
          style={{
            background: lightsOn
              ? "rgba(212, 175, 95, 0.22)"
              : "rgba(10, 15, 28, 0.75)",
            color: "#f5d78e",
            border: "1px solid rgba(212, 175, 95, 0.4)",
            borderRadius: "10px",
            padding: "8px 13px",
            fontSize: "13px",
            cursor: "pointer",
            backdropFilter: "blur(8px)",
          }}
        >
          Lights: {lightsOn ? "On" : "Dim"}
        </button>

        <button
          type="button"
          onClick={() => actionsRef.current?.toggleDoor()}
          style={{
            background: doorOpen
              ? "rgba(56, 189, 248, 0.2)"
              : "rgba(10, 15, 28, 0.75)",
            color: "#e2e8f0",
            border: "1px solid rgba(255, 255, 255, 0.22)",
            borderRadius: "10px",
            padding: "8px 13px",
            fontSize: "13px",
            cursor: "pointer",
            backdropFilter: "blur(8px)",
          }}
        >
          Balcony: {doorOpen ? "Open" : "Closed"}
        </button>

        <button
          type="button"
          onClick={() => actionsRef.current?.pressRedButton()}
          style={{
            background: celebrating
              ? "rgba(239, 68, 68, 0.45)"
              : "rgba(220, 38, 38, 0.28)",
            color: "#fecaca",
            border: "1px solid rgba(248, 113, 113, 0.55)",
            borderRadius: "10px",
            padding: "8px 13px",
            fontSize: "13px",
            fontWeight: 600,
            cursor: "pointer",
            backdropFilter: "blur(8px)",
          }}
        >
          {celebrating ? "Celebrating!" : "Red button"}
        </button>

        <button
          type="button"
          onClick={toggleMute}
          style={{
            background: "rgba(10, 15, 28, 0.75)",
            color: "#cbd5e1",
            border: "1px solid rgba(255, 255, 255, 0.2)",
            borderRadius: "10px",
            padding: "8px 12px",
            fontSize: "13px",
            cursor: "pointer",
            backdropFilter: "blur(8px)",
          }}
        >
          {muted ? "Sound off" : "Sound on"}
        </button>

        <button
          type="button"
          onClick={() => setBookingOpen(true)}
          style={{
            background: "#d4af5f",
            color: "#111622",
            border: "none",
            borderRadius: "10px",
            padding: "8px 16px",
            fontSize: "13px",
            fontWeight: 700,
            cursor: "pointer",
            boxShadow: "0 4px 16px rgba(212, 175, 95, 0.35)",
          }}
        >
          Book this suite
        </button>
      </div>

      {/* Hover Tooltip */}
      {hoverLabel && !bookingOpen && (
        <div
          style={{
            position: "fixed",
            bottom: "82px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 20,
            background: "rgba(10, 15, 28, 0.85)",
            border: "1px solid rgba(212, 175, 95, 0.55)",
            color: "#f5d78e",
            padding: "7px 14px",
            borderRadius: "999px",
            fontSize: "13px",
            pointerEvents: "none",
          }}
        >
          Click: {hoverLabel}
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          style={{
            position: "fixed",
            top: "82px",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 30,
            background: "rgba(15, 23, 42, 0.9)",
            border: "1px solid rgba(212, 175, 95, 0.45)",
            color: "#fef3c7",
            padding: "8px 16px",
            borderRadius: "999px",
            fontSize: "13px",
            pointerEvents: "none",
          }}
        >
          {toast}
        </div>
      )}

      {/* Bottom Viewpoint Navigation Bar */}
      <div
        style={{
          position: "fixed",
          bottom: "20px",
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 20,
          display: "flex",
          gap: "6px",
          background: "rgba(10, 15, 28, 0.78)",
          backdropFilter: "blur(8px)",
          border: "1px solid rgba(255, 255, 255, 0.16)",
          borderRadius: "999px",
          padding: "6px 8px",
        }}
      >
        {VIEWPOINTS.map((vp) => (
          <button
            key={vp.id}
            type="button"
            onClick={() => actionsRef.current?.goToViewpoint(vp)}
            style={{
              background: "transparent",
              color: "#e2e8f0",
              border: "none",
              borderRadius: "999px",
              padding: "6px 13px",
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            {vp.label}
          </button>
        ))}
      </div>

      {/* Booking Concierge Drawer */}
      <BookingPanel open={bookingOpen} onClose={() => setBookingOpen(false)} />
    </div>
  );
}
