import * as THREE from "three";

import {
  createCrescentMoonTexture,
  createGlowSpriteTexture,
  createSkylineFacadeTexture,
  createTowerClockCanvas,
} from "./textures";

interface FireworkParticle {
  mesh: THREE.Points;
  velocities: Float32Array;
  age: number;
  maxAge: number;
  gravity: number;
}

export interface SkylineController {
  group: THREE.Group;
  skyFlashLight: THREE.PointLight;
  update: (
    dt: number,
    elapsed: number,
    celebrating: boolean,
    celebrationTime: number,
    onBurst?: (intensity: number) => void
  ) => void;
  triggerFinale: (paletteIndex: number) => void;
  updateCountdownText: (line1: string, line2: string, celebrate: boolean) => void;
}

const PALETTES: number[][] = [
  [0xffd66b, 0xfff3c4, 0xff9e44, 0xff5a6e], // Champagne Gold & Ruby
  [0x70d6ff, 0xff70a6, 0xffe66d, 0xffffff], // Sapphire & Rose
  [0x5ef2a8, 0xffd166, 0xc77dff, 0xfff4d2], // Emerald & Amethyst
];

export function createMidnightSkyline(): SkylineController {
  const group = new THREE.Group();

  // 1. Night Sky Dome (gradient shader-like vertex colors)
  const skyGeo = new THREE.SphereGeometry(220, 32, 20);
  const skyColors = new Float32Array(skyGeo.attributes.position.count * 3);
  const posAttr = skyGeo.attributes.position;
  const topCol = new THREE.Color(0x040712);
  const midCol = new THREE.Color(0x0c1730);
  const horizonCol = new THREE.Color(0x1f2847);
  const tmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    const t = THREE.MathUtils.clamp((y + 15) / 140, 0, 1);
    if (t < 0.35) {
      tmp.lerpColors(horizonCol, midCol, t / 0.35);
    } else {
      tmp.lerpColors(midCol, topCol, (t - 0.35) / 0.65);
    }
    skyColors[i * 3] = tmp.r;
    skyColors[i * 3 + 1] = tmp.g;
    skyColors[i * 3 + 2] = tmp.b;
  }
  skyGeo.setAttribute("color", new THREE.BufferAttribute(skyColors, 3));
  const skyMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(skyGeo, skyMat));

  const glowSprite = createGlowSpriteTexture();

  // 2. Twinkling Starfield
  const starCount = 900;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.random() * Math.PI * 0.46; // Upper sky hemisphere
    const r = 175 + Math.random() * 25;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi) + 8;
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const warmth = Math.random();
    const c =
      warmth > 0.65
        ? new THREE.Color(0xffe8b5)
        : warmth > 0.3
          ? new THREE.Color(0xdbe8ff)
          : new THREE.Color(0xffffff);
    starCol[i * 3] = c.r;
    starCol[i * 3 + 1] = c.g;
    starCol[i * 3 + 2] = c.b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({
    size: 2.2,
    map: glowSprite,
    alphaTest: 0.02,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // 3. Luminous Crescent Moon + Soft Lunar Halo
  const moonMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({
      map: createCrescentMoonTexture(),
      transparent: true,
      depthWrite: false,
    })
  );
  moonMesh.position.set(28, 38, -135);
  group.add(moonMesh);

  // 4. Reflective Midnight Harbor Water Plane below the penthouse
  const waterGeo = new THREE.PlaneGeometry(360, 260, 32, 32);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x071326,
    metalness: 0.88,
    roughness: 0.18,
    emissive: 0x061020,
    emissiveIntensity: 0.6,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -34, -120);
  group.add(water);

  // Subtle golden city shimmer strips on the harbor water
  const shimmerGroup = new THREE.Group();
  const shimmerMat = new THREE.MeshBasicMaterial({
    color: 0xffcf77,
    transparent: true,
    opacity: 0.22,
  });
  for (let i = 0; i < 42; i++) {
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(1.2 + Math.random() * 4.5, 0.45),
      shimmerMat
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(
      (Math.random() - 0.5) * 140,
      -33.8,
      -26 - Math.random() * 115
    );
    shimmerGroup.add(strip);
  }
  group.add(shimmerGroup);

  // 5. Art Deco Midnight City Skyline across the harbor
  const facadeTextures = [
    createSkylineFacadeTexture(1),
    createSkylineFacadeTexture(2),
    createSkylineFacadeTexture(3),
    createSkylineFacadeTexture(4),
  ];

  const beaconLights: THREE.Mesh[] = [];
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff4258 });

  const buildingSpecs: Array<{ x: number; z: number; w: number; d: number; h: number; spire?: boolean }> = [
    { x: -62, z: -98, w: 12, d: 12, h: 48, spire: true },
    { x: -48, z: -88, w: 10, d: 10, h: 36 },
    { x: -38, z: -102, w: 14, d: 12, h: 58, spire: true },
    { x: -24, z: -92, w: 10, d: 10, h: 42 },
    { x: -16, z: -108, w: 11, d: 11, h: 52 },
    { x: 16, z: -106, w: 12, d: 12, h: 56, spire: true },
    { x: 28, z: -90, w: 10, d: 10, h: 40 },
    { x: 40, z: -98, w: 15, d: 13, h: 62, spire: true },
    { x: 54, z: -86, w: 11, d: 11, h: 34 },
    { x: 66, z: -100, w: 13, d: 12, h: 49, spire: true },
    // Background distant layer
    { x: -78, z: -128, w: 16, d: 14, h: 54 },
    { x: -52, z: -126, w: 15, d: 14, h: 64 },
    { x: -28, z: -132, w: 14, d: 14, h: 66, spire: true },
    { x: 28, z: -130, w: 15, d: 14, h: 68, spire: true },
    { x: 56, z: -126, w: 16, d: 14, h: 58 },
    { x: 80, z: -125, w: 14, d: 14, h: 46 },
  ];

  buildingSpecs.forEach((b, idx) => {
    const tex = facadeTextures[idx % facadeTextures.length];
    const bMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(0xffd79b),
      emissiveIntensity: 0.72,
      roughness: 0.65,
      metalness: 0.25,
    });
    const baseY = -34;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), bMat);
    mesh.position.set(b.x, baseY + b.h / 2, b.z);
    group.add(mesh);

    // Art Deco stepped crown
    const crownH = 4.5;
    const crown = new THREE.Mesh(
      new THREE.BoxGeometry(b.w * 0.68, crownH, b.d * 0.68),
      bMat
    );
    crown.position.set(b.x, baseY + b.h + crownH / 2, b.z);
    group.add(crown);

    if (b.spire) {
      const spire = new THREE.Mesh(
        new THREE.ConeGeometry(0.9, 11, 6),
        new THREE.MeshStandardMaterial({
          color: 0xd9b36c,
          emissive: 0x6b4c1c,
          metalness: 0.85,
          roughness: 0.25,
        })
      );
      spire.position.set(b.x, baseY + b.h + crownH + 5.5, b.z);
      group.add(spire);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), beaconMat);
      beacon.position.set(b.x, baseY + b.h + crownH + 11.2, b.z);
      group.add(beacon);
      beaconLights.push(beacon);
    }
  });

  // 6. Monumental Central Countdown Clock Tower directly visible from the room & balcony
  const towerGroup = new THREE.Group();
  towerGroup.position.set(0, -34, -96);

  const towerStoneMat = new THREE.MeshStandardMaterial({
    map: facadeTextures[0],
    emissiveMap: facadeTextures[0],
    emissive: new THREE.Color(0xffcf82),
    emissiveIntensity: 0.55,
    roughness: 0.5,
    metalness: 0.35,
  });

  const towerBody = new THREE.Mesh(new THREE.BoxGeometry(13, 52, 13), towerStoneMat);
  towerBody.position.y = 26;
  towerGroup.add(towerBody);

  const towerTier = new THREE.Mesh(new THREE.BoxGeometry(10.2, 12, 10.2), towerStoneMat);
  towerTier.position.y = 58;
  towerGroup.add(towerTier);

  const towerSpire = new THREE.Mesh(
    new THREE.ConeGeometry(2.6, 16, 8),
    new THREE.MeshStandardMaterial({
      color: 0xe6c174,
      emissive: 0x876222,
      emissiveIntensity: 0.8,
      metalness: 0.8,
      roughness: 0.2,
    })
  );
  towerSpire.position.y = 72;
  towerGroup.add(towerSpire);

  // Illuminated New Year's Ball perched on top of the Countdown Tower!
  const nyBallMat = new THREE.MeshStandardMaterial({
    color: 0xfff0b5,
    emissive: 0xffc857,
    emissiveIntensity: 2.2,
    metalness: 0.4,
    roughness: 0.15,
  });
  const nyBall = new THREE.Mesh(new THREE.SphereGeometry(2.1, 20, 20), nyBallMat);
  nyBall.position.y = 79;
  towerGroup.add(nyBall);

  // Giant glowing digital countdown marquee on the tower face
  const towerClock = createTowerClockCanvas();
  const marqueeMat = new THREE.MeshBasicMaterial({ map: towerClock.texture });
  const marquee = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 5.7), marqueeMat);
  marquee.position.set(0, 58, 5.25);
  towerGroup.add(marquee);

  // Sweeping Golden Searchlight Beams from the Countdown Tower (dramatic during Red Button finale!)
  const beamGeo = new THREE.ConeGeometry(5.5, 95, 16, 1, true);
  beamGeo.translate(0, 47.5, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe299,
    transparent: true,
    opacity: 0.06,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beamLeft = new THREE.Mesh(beamGeo, beamMat);
  beamLeft.position.set(-4, 62, 0);
  beamLeft.rotation.z = 0.25;
  towerGroup.add(beamLeft);

  const beamRight = new THREE.Mesh(beamGeo, beamMat);
  beamRight.position.set(4, 62, 0);
  beamRight.rotation.z = -0.25;
  towerGroup.add(beamRight);

  group.add(towerGroup);

  // 7. Gentle Winter Snow Flurries outside the window & balcony
  const snowCount = 340;
  const snowPos = new Float32Array(snowCount * 3);
  const snowVel = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (Math.random() - 0.5) * 26;
    snowPos[i * 3 + 1] = -2 + Math.random() * 14;
    snowPos[i * 3 + 2] = -4.6 - Math.random() * 18;

    snowVel[i * 3] = (Math.random() - 0.5) * 0.25;
    snowVel[i * 3 + 1] = -(0.45 + Math.random() * 0.65);
    snowVel[i * 3 + 2] = (Math.random() - 0.5) * 0.18;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({
    color: 0xeaf2ff,
    map: glowSprite,
    size: 0.14,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  group.add(snowPoints);

  // 8. 3D Fireworks System + Dynamic Sky Flash Light illuminating the balcony & suite
  const fireworksGroup = new THREE.Group();
  group.add(fireworksGroup);

  const skyFlashLight = new THREE.PointLight(0xffd27d, 0, 70, 1.4);
  skyFlashLight.position.set(0, 16, -24);
  group.add(skyFlashLight);

  const activeFireworks: FireworkParticle[] = [];
  let ambientCooldown = 2.6;
  let finaleQueue: Array<{ delay: number; x: number; y: number; z: number; color: number; count: number; speed: number }> = [];

  const spawnBurst = (
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count: number,
    speed: number,
    onBurst?: (intensity: number) => void
  ) => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);

    const baseColor = new THREE.Color(colorHex);
    const accentColor = new THREE.Color(0xfff6dc);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      // Spherical starburst velocity with organic spread
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2 * Math.PI;
      const phi = Math.acos(2 * v - 1);
      const spd = speed * (0.55 + Math.random() * 0.65);

      velocities[i * 3] = Math.sin(phi) * Math.cos(theta) * spd;
      velocities[i * 3 + 1] = Math.cos(phi) * spd + 1.8;
      velocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * spd;

      const c = i % 5 === 0 ? accentColor : baseColor;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 2.3,
      map: glowSprite,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    const pts = new THREE.Points(geo, mat);
    fireworksGroup.add(pts);
    activeFireworks.push({
      mesh: pts,
      velocities,
      age: 0,
      maxAge: 2.5 + Math.random() * 0.8,
      gravity: 4.2,
    });

    // Flash the sky light toward the room!
    skyFlashLight.color.setHex(colorHex);
    skyFlashLight.intensity = Math.max(skyFlashLight.intensity, count > 130 ? 44 : 20);
    onBurst?.(count > 130 ? 0.95 : 0.45);
  };

  const triggerFinale = (paletteIndex: number) => {
    const pal = PALETTES[paletteIndex % PALETTES.length];
    finaleQueue = [];
    // Choreograph 20 dramatic bursts right in the window & balcony sky sightlines!
    for (let i = 0; i < 20; i++) {
      const isGrand = i === 0 || i === 1 || i === 6 || i === 12 || i >= 16;
      const inDoorSightline = i % 2 === 0;
      finaleQueue.push({
        delay: i === 0 ? 0.12 : i === 1 ? 0.35 : 0.55 + i * 0.38,
        x: inDoorSightline ? (Math.random() - 0.5) * 26 : (Math.random() - 0.5) * 58,
        y: inDoorSightline ? 5.5 + Math.random() * 9.5 : 14 + Math.random() * 18,
        z: -38 - Math.random() * 24,
        color: pal[i % pal.length],
        count: isGrand ? 210 : 130,
        speed: isGrand ? 13.5 : 9.5,
      });
    }
  };

  const update = (
    dt: number,
    elapsed: number,
    celebrating: boolean,
    celebrationTime: number,
    onBurst?: (intensity: number) => void
  ) => {
    // Twinkle stars & pulse rooftop aviation beacons
    starMat.opacity = 0.78 + Math.sin(elapsed * 1.4) * 0.12;
    beaconMat.color.setHex(Math.sin(elapsed * 3.2) > 0 ? 0xff4258 : 0x55121c);

    // Searchlight sweeps (bright & triumphant during Red Button finale)
    beamLeft.rotation.z = 0.28 + Math.sin(elapsed * (celebrating ? 2.1 : 0.55)) * 0.34;
    beamRight.rotation.z = -0.28 - Math.sin(elapsed * (celebrating ? 2.1 : 0.55) + 0.7) * 0.34;
    beamMat.opacity = THREE.MathUtils.lerp(
      beamMat.opacity,
      celebrating ? 0.24 : 0.055,
      Math.min(1, dt * 3.5)
    );

    // New Year's ball drop animation during celebration
    const targetBallY = celebrating
      ? THREE.MathUtils.lerp(79, 66, Math.min(1, celebrationTime / 4.0))
      : 79;
    nyBall.position.y = THREE.MathUtils.lerp(nyBall.position.y, targetBallY, Math.min(1, dt * 3));
    nyBallMat.emissiveIntensity = celebrating ? 4.0 + Math.sin(elapsed * 14) * 1.2 : 2.1;

    // Gentle snow fall outside
    const sAttr = snowGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < snowCount; i++) {
      let x = sAttr.getX(i) + (snowVel[i * 3] + Math.sin(elapsed + i) * 0.08) * dt;
      let y = sAttr.getY(i) + snowVel[i * 3 + 1] * dt;
      let z = sAttr.getZ(i) + snowVel[i * 3 + 2] * dt;
      if (y < -2.5) {
        y = 11.5;
        x = (Math.random() - 0.5) * 26;
        z = -4.6 - Math.random() * 18;
      }
      sAttr.setXYZ(i, x, y, z);
    }
    sAttr.needsUpdate = true;

    // Process queued finale bursts
    if (finaleQueue.length > 0) {
      const remaining: typeof finaleQueue = [];
      for (const item of finaleQueue) {
        if (celebrationTime >= item.delay) {
          spawnBurst(item.x, item.y, item.z, item.color, item.count, item.speed, onBurst);
        } else {
          remaining.push(item);
        }
      }
      finaleQueue = remaining;
    }

    // Occasional ambient pre-midnight fireworks in the distance
    if (!celebrating) {
      ambientCooldown -= dt;
      if (ambientCooldown <= 0) {
        ambientCooldown = 4.5 + Math.random() * 4.5;
        const pal = PALETTES[0];
        spawnBurst(
          (Math.random() - 0.5) * 64,
          16 + Math.random() * 18,
          -55 - Math.random() * 25,
          pal[Math.floor(Math.random() * pal.length)],
          80,
          8.5,
          onBurst
        );
      }
    }

    // Update active firework particle clouds
    for (let i = activeFireworks.length - 1; i >= 0; i--) {
      const fw = activeFireworks[i];
      fw.age += dt;
      if (fw.age >= fw.maxAge) {
        fireworksGroup.remove(fw.mesh);
        fw.mesh.geometry.dispose();
        (fw.mesh.material as THREE.Material).dispose();
        activeFireworks.splice(i, 1);
        continue;
      }

      const pAttr = fw.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const drag = Math.pow(0.28, dt);
      for (let p = 0; p < pAttr.count; p++) {
        fw.velocities[p * 3] *= drag;
        fw.velocities[p * 3 + 1] = fw.velocities[p * 3 + 1] * drag - fw.gravity * dt;
        fw.velocities[p * 3 + 2] *= drag;

        pAttr.setXYZ(
          p,
          pAttr.getX(p) + fw.velocities[p * 3] * dt,
          pAttr.getY(p) + fw.velocities[p * 3 + 1] * dt,
          pAttr.getZ(p) + fw.velocities[p * 3 + 2] * dt
        );
      }
      pAttr.needsUpdate = true;

      const lifeT = fw.age / fw.maxAge;
      const mat = fw.mesh.material as THREE.PointsMaterial;
      mat.opacity = Math.max(0, 1 - lifeT * lifeT);
      mat.size = 2.3 * (1 - lifeT * 0.42);
    }

    // Smoothly decay sky flash light
    skyFlashLight.intensity = Math.max(0, skyFlashLight.intensity - dt * 42);
  };

  return {
    group,
    skyFlashLight,
    update,
    triggerFinale,
    updateCountdownText: towerClock.renderText,
  };
}
