import * as THREE from "three";
import {
  createMidnightRiverMaterial,
  createNightSkyMaterial,
  createSearchlightMaterial,
} from "./shaders";
import type { SuiteTextures } from "./textures";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSnowflakeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, "rgba(255,255,255,0.95)");
  g.addColorStop(0.5, "rgba(225,238,255,0.55)");
  g.addColorStop(1, "rgba(225,238,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export interface SkylineRig {
  update: (
    dt: number,
    elapsed: number,
    flashColor: THREE.Color,
    flashStrength: number
  ) => void;
  dispose: () => void;
}

export function buildNewYearsSkyline(
  scene: THREE.Scene,
  textures: SuiteTextures
): SkylineRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  scene.add(root);

  // 1. Starry Night Sky Dome
  const skyGeo = new THREE.SphereGeometry(220, 36, 24);
  const skyMat = createNightSkyMaterial();
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  root.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // 2. Radiant Crescent Moon (true transparent alpha crescent on CanvasTexture — zero dark mask disk!)
  const moonGroup = new THREE.Group();
  moonGroup.position.set(17, 21, -96);

  const mCanvas = document.createElement("canvas");
  mCanvas.width = 256;
  mCanvas.height = 256;
  const mCtx = mCanvas.getContext("2d")!;
  // Draw luminous moon disk
  mCtx.fillStyle = "#fff5d8";
  mCtx.beginPath();
  mCtx.arc(128, 128, 92, 0, Math.PI * 2);
  mCtx.fill();
  // Carve out crescent with true alpha transparency
  mCtx.globalCompositeOperation = "destination-out";
  mCtx.beginPath();
  mCtx.arc(162, 108, 84, 0, Math.PI * 2);
  mCtx.fill();
  mCtx.globalCompositeOperation = "source-over";

  const moonTex = new THREE.CanvasTexture(mCanvas);
  moonTex.colorSpace = THREE.SRGBColorSpace;
  const moonGeo = new THREE.PlaneGeometry(8.6, 8.6);
  const moonMat = new THREE.MeshBasicMaterial({
    map: moonTex,
    transparent: true,
    depthWrite: false,
  });
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonGroup.add(moonMesh);

  // Soft outer moon halo
  const haloCanvas = document.createElement("canvas");
  haloCanvas.width = 128;
  haloCanvas.height = 128;
  const hCtx = haloCanvas.getContext("2d")!;
  const hGrad = hCtx.createRadialGradient(64, 64, 6, 64, 64, 64);
  hGrad.addColorStop(0, "rgba(255, 244, 210, 0.34)");
  hGrad.addColorStop(0.45, "rgba(180, 205, 255, 0.12)");
  hGrad.addColorStop(1, "rgba(180, 205, 255, 0)");
  hCtx.fillStyle = hGrad;
  hCtx.fillRect(0, 0, 128, 128);
  const haloTex = new THREE.CanvasTexture(haloCanvas);
  const haloGeo = new THREE.PlaneGeometry(24, 24);
  const haloMat = new THREE.MeshBasicMaterial({
    map: haloTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.position.z = -0.2;
  moonGroup.add(haloMesh);
  moonGroup.lookAt(0, 1.6, 0);
  root.add(moonGroup);
  disposables.push(moonTex, moonGeo, moonMat, haloTex, haloGeo, haloMat);

  // 3. Shimmering Midnight Harbor River below the hotel
  const riverGeo = new THREE.PlaneGeometry(320, 190);
  const riverMat = createMidnightRiverMaterial();
  const river = new THREE.Mesh(riverGeo, riverMat);
  river.rotation.x = -Math.PI / 2;
  river.position.set(0, -18, -95);
  root.add(river);
  disposables.push(riverGeo, riverMat);

  // Distant harbor promenade warm string-light line along the waterfront
  const waterfrontGeo = new THREE.BoxGeometry(240, 1.2, 6);
  const waterfrontMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f1b,
    roughness: 0.9,
  });
  const waterfront = new THREE.Mesh(waterfrontGeo, waterfrontMat);
  waterfront.position.set(0, -17.4, -36);
  root.add(waterfront);
  disposables.push(waterfrontGeo, waterfrontMat);

  // 4. Sweeping 3D Art Deco & Modern City Skyline
  const rand = mulberry32(20261231);
  const buildingMaterials = textures.buildingWindowsMaps.map((tex) => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x161d2e,
      map: tex,
      emissive: new THREE.Color(0xffdfa6),
      emissiveMap: tex,
      emissiveIntensity: 0.95,
      roughness: 0.65,
      metalness: 0.3,
    });
    disposables.push(mat);
    return mat;
  });

  const roofDarkMat = new THREE.MeshStandardMaterial({
    color: 0x101624,
    roughness: 0.7,
    metalness: 0.35,
  });
  const crownGoldMat = new THREE.MeshBasicMaterial({ color: 0xffd98b });
  const beaconRedMat = new THREE.MeshBasicMaterial({ color: 0xff3b4e });
  const spireMetalMat = new THREE.MeshStandardMaterial({
    color: 0x626b7c,
    roughness: 0.4,
    metalness: 0.8,
  });
  disposables.push(roofDarkMat, crownGoldMat, beaconRedMat, spireMetalMat);

  const beacons: THREE.Mesh[] = [];
  const baseUnitBox = new THREE.BoxGeometry(1, 1, 1);
  const spireGeo = new THREE.CylinderGeometry(0.05, 0.28, 1, 8);
  const beaconGeo = new THREE.SphereGeometry(0.28, 8, 8);
  disposables.push(baseUnitBox, spireGeo, beaconGeo);

  // Build 68 varied towers in 3 depth rows across the northern vista
  const towerSpecs: Array<{
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    stepped: boolean;
    hasSpire: boolean;
    hasGoldCrown: boolean;
  }> = [];

  for (let i = 0; i < 68; i++) {
    const layer = i % 3; // 0 = near waterfront, 1 = mid, 2 = far skyline
    const x = -84 + (i / 67) * 168 + (rand() - 0.5) * 5.5;
    // Leave a dramatic sightline valley around the central iconic clocktower & starry sky
    if (Math.abs(x + 2) < 6.5 && layer === 0) continue;

    const z =
      layer === 0
        ? -44 - rand() * 14
        : layer === 1
        ? -62 - rand() * 18
        : -82 - rand() * 26;
    const w = 3.2 + rand() * 5.6;
    const d = 3.2 + rand() * 5.2;
    // Sculpt a cinematic valley in the center so starry sky, searchlights, moon & fireworks shine cleanly above the skyline!
    const distFromCenter = Math.abs(x);
    const wingRise = Math.min(1, distFromCenter / 26) * 9.5;
    const h = 14.5 + rand() * 11.5 + wingRise + layer * 2.5;
    towerSpecs.push({
      x,
      z,
      w,
      d,
      h,
      stepped: rand() > 0.35,
      hasSpire: h > 23 && rand() > 0.45,
      hasGoldCrown: rand() > 0.55,
    });
  }

  for (let i = 0; i < towerSpecs.length; i++) {
    const t = towerSpecs[i];
    const bMat = buildingMaterials[i % buildingMaterials.length];
    const baseY = -18;

    const body = new THREE.Mesh(baseUnitBox, bMat);
    body.scale.set(t.w, t.h, t.d);
    body.position.set(t.x, baseY + t.h / 2, t.z);
    root.add(body);

    let topY = baseY + t.h;

    if (t.stepped) {
      const stepH = 3.5 + rand() * 6;
      const step = new THREE.Mesh(baseUnitBox, bMat);
      step.scale.set(t.w * 0.66, stepH, t.d * 0.66);
      step.position.set(t.x, topY + stepH / 2, t.z);
      root.add(step);
      topY += stepH;

      const cap = new THREE.Mesh(baseUnitBox, roofDarkMat);
      cap.scale.set(t.w * 0.42, 2.2, t.d * 0.42);
      cap.position.set(t.x, topY + 1.1, t.z);
      root.add(cap);
      topY += 2.2;
    }

    if (t.hasGoldCrown) {
      const crown = new THREE.Mesh(baseUnitBox, crownGoldMat);
      crown.scale.set(t.w * (t.stepped ? 0.68 : 1.02), 0.35, t.d * (t.stepped ? 0.68 : 1.02));
      crown.position.set(t.x, topY - (t.stepped ? 2.1 : 0.3), t.z);
      root.add(crown);
    }

    if (t.hasSpire) {
      const sH = 5 + rand() * 7;
      const spire = new THREE.Mesh(spireGeo, spireMetalMat);
      spire.scale.set(1, sH, 1);
      spire.position.set(t.x, topY + sH / 2, t.z);
      root.add(spire);

      const beacon = new THREE.Mesh(beaconGeo, beaconRedMat);
      beacon.position.set(t.x, topY + sH + 0.18, t.z);
      root.add(beacon);
      beacons.push(beacon);
    }
  }

  // 5. Iconic Central Art Deco Grand Clocktower Spire (focal target of the Brass Telescope!)
  const clockTower = new THREE.Group();
  clockTower.position.set(-2.2, -18, -56);
  const ctShaft = new THREE.Mesh(baseUnitBox, buildingMaterials[0]);
  ctShaft.scale.set(5.6, 22, 5.6);
  ctShaft.position.y = 11;
  clockTower.add(ctShaft);

  const ctBelfry = new THREE.Mesh(baseUnitBox, roofDarkMat);
  ctBelfry.scale.set(4.6, 6.2, 4.6);
  ctBelfry.position.y = 25.1;
  clockTower.add(ctBelfry);

  // Glowing golden clockface facing Suite 57!
  const ctFaceGeo = new THREE.CircleGeometry(1.85, 28);
  const ctFaceMat = new THREE.MeshBasicMaterial({ color: 0xffe6a3 });
  const ctFace = new THREE.Mesh(ctFaceGeo, ctFaceMat);
  ctFace.position.set(0, 25.2, 2.35);
  clockTower.add(ctFace);

  // Clock hands right near midnight (11:59)
  const handMat = new THREE.MeshBasicMaterial({ color: 0x1a1410 });
  const minHandGeo = new THREE.BoxGeometry(0.14, 1.32, 0.05);
  const minHand = new THREE.Mesh(minHandGeo, handMat);
  minHand.position.set(-0.07, 25.8, 2.4);
  minHand.rotation.z = 0.08;
  clockTower.add(minHand);

  const hrHandGeo = new THREE.BoxGeometry(0.2, 0.9, 0.05);
  const hrHand = new THREE.Mesh(hrHandGeo, handMat);
  hrHand.position.set(-0.02, 25.6, 2.41);
  hrHand.rotation.z = 0.03;
  clockTower.add(hrHand);

  // Illuminated pyramid crown + golden needle
  const ctCrownGeo = new THREE.ConeGeometry(3.1, 6.2, 4);
  const ctCrownMat = new THREE.MeshStandardMaterial({
    color: 0x242a3a,
    emissive: 0x8f6b2e,
    emissiveIntensity: 0.55,
    metalness: 0.7,
    roughness: 0.3,
  });
  const ctCrown = new THREE.Mesh(ctCrownGeo, ctCrownMat);
  ctCrown.rotation.y = Math.PI / 4;
  ctCrown.position.y = 31.3;
  clockTower.add(ctCrown);

  const ctNeedle = new THREE.Mesh(spireGeo, crownGoldMat);
  ctNeedle.scale.set(0.75, 5.2, 0.75);
  ctNeedle.position.y = 36.8;
  clockTower.add(ctNeedle);
  root.add(clockTower);
  disposables.push(
    ctFaceGeo,
    ctFaceMat,
    handMat,
    minHandGeo,
    hrHandGeo,
    ctCrownGeo,
    ctCrownMat
  );

  // 6. Celebratory New Year's Eve Sweeping Searchlights
  const searchlights: Array<{ pivot: THREE.Group; phase: number; speed: number }> = [];
  const beamGeo = new THREE.ConeGeometry(6.5, 95, 20, 1, true);
  beamGeo.translate(0, 47.5, 0);
  beamGeo.scale(1, -1, 1); // Point apex at origin, widen upward
  // Flip cone properly: apex at y=0, base at y=95
  const properBeamGeo = new THREE.CylinderGeometry(7.2, 0.4, 98, 20, 1, true);
  properBeamGeo.translate(0, 49, 0);
  disposables.push(beamGeo, properBeamGeo);

  const beamConfigs = [
    { x: -28, z: -58, color: 0xffdf99, phase: 0.0, speed: 0.28 },
    { x: -6, z: -64, color: 0xb8d8ff, phase: 1.7, speed: 0.22 },
    { x: 16, z: -56, color: 0xffdf99, phase: 3.1, speed: 0.26 },
    { x: 34, z: -66, color: 0xd7c4ff, phase: 4.4, speed: 0.2 },
  ];
  for (const cfg of beamConfigs) {
    const pivot = new THREE.Group();
    pivot.position.set(cfg.x, -16, cfg.z);
    const mat = createSearchlightMaterial(cfg.color);
    const mesh = new THREE.Mesh(properBeamGeo, mat);
    pivot.add(mesh);
    root.add(pivot);
    disposables.push(mat);
    searchlights.push({ pivot, phase: cfg.phase, speed: cfg.speed });
  }

  // 7. Gentle 3D Falling Winter Snow outside the window & across the balcony (strictly z < -3.75)
  const snowCount = 520;
  const snowPos = new Float32Array(snowCount * 3);
  const snowSpeeds = new Float32Array(snowCount);
  const snowPhases = new Float32Array(snowCount);
  const randSnow = mulberry32(1231);

  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (randSnow() - 0.5) * 26;
    snowPos[i * 3 + 1] = -2 + randSnow() * 14;
    snowPos[i * 3 + 2] = -3.85 - randSnow() * 18;
    snowSpeeds[i] = 0.55 + randSnow() * 0.75;
    snowPhases[i] = randSnow() * Math.PI * 2;
  }

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
  const snowTex = createSnowflakeTexture();
  const snowMat = new THREE.PointsMaterial({
    size: 0.11,
    map: snowTex,
    color: 0xeaf3ff,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  root.add(snowPoints);
  disposables.push(snowGeo, snowTex, snowMat);

  return {
    update: (dt, elapsed, flashColor, flashStrength) => {
      skyMat.uniforms.uTime.value = elapsed;
      skyMat.uniforms.uFlashColor.value.copy(flashColor);
      skyMat.uniforms.uFlashStrength.value = flashStrength;

      riverMat.uniforms.uTime.value = elapsed;
      riverMat.uniforms.uFlashColor.value.copy(flashColor);
      riverMat.uniforms.uFlashStrength.value = flashStrength;

      // Sweep NYE searchlights
      for (const s of searchlights) {
        s.pivot.rotation.z = Math.sin(elapsed * s.speed + s.phase) * 0.42;
        s.pivot.rotation.x = Math.cos(elapsed * s.speed * 0.7 + s.phase) * 0.16;
      }

      // Gently blink rooftop aviation beacons
      beacons.forEach((b, idx) => {
        b.visible = Math.sin(elapsed * 2.4 + idx * 1.1) > -0.25;
      });

      // Drift winter snow gently down outside the window and onto the balcony
      const posAttr = snowGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < snowCount; i++) {
        const ix = i * 3;
        snowPos[ix] += Math.sin(elapsed * 0.7 + snowPhases[i]) * 0.18 * dt;
        snowPos[ix + 1] -= snowSpeeds[i] * dt;
        if (snowPos[ix + 1] < -2.2) {
          snowPos[ix + 1] = 11.5;
          snowPos[ix] = (Math.random() - 0.5) * 26;
        }
      }
      posAttr.needsUpdate = true;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
