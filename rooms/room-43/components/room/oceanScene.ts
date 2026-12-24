import * as THREE from "three";
import { createGlowSpriteTexture } from "./textures";

export interface OceanSceneController {
  group: THREE.Group;
  triggerSurprise: () => { variant: number; started: boolean };
  isSurpriseActive: () => boolean;
  update: (time: number, dt: number) => void;
  dispose: () => void;
}

interface JellyfishRig {
  group: THREE.Group;
  bell: THREE.Mesh;
  tentacles: THREE.Mesh[];
  basePos: THREE.Vector3;
  phase: number;
  speed: number;
}

const LEVIATHAN_PALETTES = [
  { body: 0x0c344a, glow: 0x3ef5e8, accent: 0xffcf5c, light: 0x36f2e2 }, // Abyssal Cyan-Gold
  { body: 0x1b1642, glow: 0x9b6bff, accent: 0x45f0df, light: 0x9966ff }, // Royal Hadal Violet
  { body: 0x321c10, glow: 0xff9f43, accent: 0x56f5e6, light: 0xffa040 }, // Hydrothermal Amber
];

export function createOceanScene(onSurpriseComplete?: () => void): OceanSceneController {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const glowSprite = createGlowSpriteTexture();
  disposables.push(glowSprite);

  // 1. Deep ocean abyssal dome backdrop (custom vertical gradient shader)
  const skyGeo = new THREE.SphereGeometry(55, 32, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uTopColor: { value: new THREE.Color(0x042338) },
      uMidColor: { value: new THREE.Color(0x021220) },
      uBotColor: { value: new THREE.Color(0x01070e) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBotColor;
      varying vec3 vWorldPos;
      void main() {
        float h = clamp((vWorldPos.y + 8.0) / 36.0, 0.0, 1.0);
        vec3 col = mix(uBotColor, uMidColor, smoothstep(0.0, 0.45, h));
        col = mix(col, uTopColor, smoothstep(0.45, 1.0, h));
        float wave = sin(vWorldPos.x * 0.14 + uTime * 0.35) * cos(vWorldPos.z * 0.12 - uTime * 0.25);
        col += vec3(0.01, 0.045, 0.065) * max(0.0, wave) * smoothstep(0.25, 0.9, h);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // 2. Volumetric underwater god-rays / caustic shafts
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float beam = sin(vUv.x * 18.0 + uTime * 0.45) * 0.5 + 0.5;
        float beam2 = sin(vUv.x * 11.0 - uTime * 0.28 + 1.4) * 0.5 + 0.5;
        float shimmer = pow(beam * 0.6 + beam2 * 0.4, 2.2);
        float edgeFade = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
        float vertFade = smoothstep(0.0, 0.65, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
        float alpha = shimmer * edgeFade * vertFade * 0.14;
        vec3 col = mix(vec3(0.05, 0.42, 0.58), vec3(0.24, 0.86, 0.92), shimmer);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  disposables.push(rayMat);

  const rayConfigs = [
    { x: -3.5, y: 8.5, z: -15, w: 11, h: 20, rotY: 0.18, rotZ: -0.14 },
    { x: 3.2, y: 9.0, z: -18, w: 13, h: 22, rotY: -0.16, rotZ: 0.12 },
    { x: 0.2, y: 8.0, z: -23, w: 16, h: 22, rotY: 0.04, rotZ: -0.06 },
  ];
  for (const rc of rayConfigs) {
    const geo = new THREE.PlaneGeometry(rc.w, rc.h);
    const mesh = new THREE.Mesh(geo, rayMat);
    mesh.position.set(rc.x, rc.y, rc.z);
    mesh.rotation.set(0, rc.rotY, rc.rotZ);
    group.add(mesh);
    disposables.push(geo);
  }

  // 3. Sculpted volcanic basalt seabed outside the dome
  const seabedGeo = new THREE.PlaneGeometry(60, 44, 48, 36);
  seabedGeo.rotateX(-Math.PI / 2);
  const posAttr = seabedGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const dist = Math.hypot(x * 0.7, z + 16);
    const ridge = Math.sin(x * 0.22) * Math.cos(z * 0.18) * 1.45;
    const fine = Math.sin(x * 0.7 + z * 0.5) * 0.35;
    const bowl = Math.min(4.2, dist * 0.12);
    posAttr.setY(i, -3.4 + ridge + fine + bowl * 0.35);
  }
  seabedGeo.computeVertexNormals();
  const seabedMat = new THREE.MeshStandardMaterial({
    color: 0x0b1c26,
    roughness: 0.92,
    metalness: 0.08,
  });
  const seabed = new THREE.Mesh(seabedGeo, seabedMat);
  seabed.position.set(0, 0, -24);
  group.add(seabed);
  disposables.push(seabedGeo, seabedMat);

  // 4. Hydrothermal vent chimney with warm mineral glow + rising bubble plume
  const ventGroup = new THREE.Group();
  ventGroup.position.set(-4.8, -2.5, -14.5);

  const ventGeo = new THREE.CylinderGeometry(0.42, 1.35, 3.2, 12, 4, true);
  const ventMat = new THREE.MeshStandardMaterial({
    color: 0x172026,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const ventMesh = new THREE.Mesh(ventGeo, ventMat);
  ventMesh.position.y = 1.4;
  ventGroup.add(ventMesh);

  const magmaGeo = new THREE.CircleGeometry(0.42, 16);
  magmaGeo.rotateX(-Math.PI / 2);
  const magmaMat = new THREE.MeshBasicMaterial({ color: 0xff7b29 });
  const magmaMesh = new THREE.Mesh(magmaGeo, magmaMat);
  magmaMesh.position.y = 2.95;
  ventGroup.add(magmaMesh);

  const ventLight = new THREE.PointLight(0xff8433, 8, 16, 1.5);
  ventLight.position.set(0, 3.5, 0);
  ventGroup.add(ventLight);
  group.add(ventGroup);
  disposables.push(ventGeo, ventMat, magmaGeo, magmaMat);

  // Rising hydrothermal bubbles (InstancedMesh)
  const bubbleCount = 55;
  const bubbleGeo = new THREE.SphereGeometry(0.09, 8, 8);
  const bubbleMat = new THREE.MeshStandardMaterial({
    color: 0x9cf4ff,
    emissive: 0x2ca8c2,
    emissiveIntensity: 0.7,
    transparent: true,
    opacity: 0.55,
    roughness: 0.1,
  });
  const bubbles = new THREE.InstancedMesh(bubbleGeo, bubbleMat, bubbleCount);
  const bubbleSeeds = Array.from({ length: bubbleCount }, (_, i) => ({
    offset: (i / bubbleCount) * 14,
    speed: 1.0 + (i % 7) * 0.22,
    sway: 0.25 + (i % 5) * 0.12,
    phase: i * 1.37,
    scale: 0.45 + (i % 6) * 0.18,
  }));
  group.add(bubbles);
  disposables.push(bubbleGeo, bubbleMat);

  // 5. Swaying bioluminescent kelp & glowing coral stalks
  const kelpStalks: Array<{ mesh: THREE.Mesh; phase: number; baseRotZ: number }> = [];
  const kelpGeo = new THREE.ConeGeometry(0.16, 4.6, 6, 8);
  kelpGeo.translate(0, 2.3, 0);
  const kelpMat = new THREE.MeshStandardMaterial({
    color: 0x0b3a3e,
    emissive: 0x16a89a,
    emissiveIntensity: 0.55,
    roughness: 0.65,
  });
  disposables.push(kelpGeo, kelpMat);

  const kelpSpots = [
    [-7.5, -2.8, -11.5], [-6.6, -2.9, -12.4], [-8.2, -2.5, -13.0],
    [5.6, -2.7, -11.8], [6.4, -2.9, -12.8], [4.9, -2.8, -13.6],
    [2.4, -3.1, -16.2], [3.1, -3.0, -17.0],
  ];
  kelpSpots.forEach(([x, y, z], idx) => {
    const m = new THREE.Mesh(kelpGeo, kelpMat);
    m.position.set(x, y, z);
    const sc = 0.75 + (idx % 4) * 0.24;
    m.scale.set(sc, sc * (0.9 + (idx % 3) * 0.2), sc);
    group.add(m);
    kelpStalks.push({ mesh: m, phase: idx * 0.9, baseRotZ: ((idx % 3) - 1) * 0.08 });
  });

  // Glowing coral bulbs on the right ridge
  const coralBulbGeo = new THREE.SphereGeometry(0.24, 12, 12);
  const coralColors = [0x39f0d8, 0xff6b9d, 0x67b8ff, 0xffcf56];
  const coralMats = coralColors.map(
    (c) =>
      new THREE.MeshStandardMaterial({
        color: c,
        emissive: c,
        emissiveIntensity: 1.15,
        roughness: 0.3,
      })
  );
  disposables.push(coralBulbGeo, ...coralMats);

  const coralCoords = [
    [3.8, -2.3, -10.5], [4.4, -2.1, -11.1], [3.2, -2.4, -11.3],
    [-2.4, -2.4, -11.2], [-3.0, -2.2, -11.8], [1.4, -2.6, -13.4],
  ];
  coralCoords.forEach(([x, y, z], i) => {
    const bulb = new THREE.Mesh(coralBulbGeo, coralMats[i % coralMats.length]);
    bulb.position.set(x, y, z);
    bulb.scale.setScalar(0.65 + (i % 3) * 0.28);
    group.add(bulb);
  });

  // 6. Pulsing translucent bioluminescent jellyfish (including one visible through the left porthole!)
  const jellies: JellyfishRig[] = [];
  const bellGeo = new THREE.SphereGeometry(0.45, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const tentacleGeo = new THREE.CylinderGeometry(0.015, 0.006, 1.35, 5);
  tentacleGeo.translate(0, -0.68, 0);
  disposables.push(bellGeo, tentacleGeo);

  const jellySpecs = [
    { pos: new THREE.Vector3(-2.6, 2.5, -10.2), color: 0x52f2ff, speed: 0.55 },
    { pos: new THREE.Vector3(3.1, 3.1, -12.6), color: 0xd07dff, speed: 0.48 },
    { pos: new THREE.Vector3(0.4, 3.8, -15.4), color: 0x5effd6, speed: 0.42 },
    { pos: new THREE.Vector3(-5.2, 1.6, -16.2), color: 0xff85c0, speed: 0.5 },
    // Visible through the left side porthole!
    { pos: new THREE.Vector3(-7.4, 2.1, 0.2), color: 0x52f2ff, speed: 0.52 },
  ];

  jellySpecs.forEach((spec, idx) => {
    const jGroup = new THREE.Group();
    jGroup.position.copy(spec.pos);

    const bellMat = new THREE.MeshStandardMaterial({
      color: spec.color,
      emissive: spec.color,
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.62,
      roughness: 0.15,
      side: THREE.DoubleSide,
    });
    const tentMat = new THREE.MeshBasicMaterial({
      color: spec.color,
      transparent: true,
      opacity: 0.5,
    });
    disposables.push(bellMat, tentMat);

    const bell = new THREE.Mesh(bellGeo, bellMat);
    jGroup.add(bell);

    const tentacles: THREE.Mesh[] = [];
    for (let t = 0; t < 5; t++) {
      const a = (t / 5) * Math.PI * 2;
      const tm = new THREE.Mesh(tentacleGeo, tentMat);
      tm.position.set(Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.2);
      jGroup.add(tm);
      tentacles.push(tm);
    }

    group.add(jGroup);
    jellies.push({
      group: jGroup,
      bell,
      tentacles,
      basePos: spec.pos.clone(),
      phase: idx * 1.4,
      speed: spec.speed,
    });
  });

  // 7. School of glowing abyssal lanternfish (InstancedMesh)
  const fishCount = 44;
  const fishGeo = new THREE.ConeGeometry(0.06, 0.28, 5);
  fishGeo.rotateX(Math.PI / 2);
  const fishMat = new THREE.MeshStandardMaterial({
    color: 0x7df9ff,
    emissive: 0x39e5f0,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });
  const fishMesh = new THREE.InstancedMesh(fishGeo, fishMat, fishCount);
  const fishSeeds = Array.from({ length: fishCount }, (_, i) => ({
    angle: (i / fishCount) * Math.PI * 2,
    radiusX: 5.5 + (i % 7) * 0.85,
    radiusZ: 2.2 + (i % 5) * 0.45,
    yBase: 0.6 + ((i * 19) % 10) * 0.36,
    speed: 0.22 + (i % 4) * 0.04,
    scale: 0.7 + (i % 5) * 0.16,
  }));
  group.add(fishMesh);
  disposables.push(fishGeo, fishMat);

  // 8. Marine snow / drifting bioluminescent plankton
  const snowCount = 260;
  const snowPositions = new Float32Array(snowCount * 3);
  for (let i = 0; i < snowCount; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 32;
    snowPositions[i * 3 + 1] = Math.random() * 14 - 3;
    snowPositions[i * 3 + 2] = -5.5 - Math.random() * 24;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPositions, 3));
  const snowMat = new THREE.PointsMaterial({
    size: 0.16,
    map: glowSprite,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: 0x9cf7ff,
  });
  const marineSnow = new THREE.Points(snowGeo, snowMat);
  group.add(marineSnow);
  disposables.push(snowGeo, snowMat);

  // Ambient cyan ocean fill light radiating into the observation dome
  const oceanGlowLight = new THREE.PointLight(0x16a8c7, 6.5, 22, 1.4);
  oceanGlowLight.position.set(0, 2.8, -7.8);
  group.add(oceanGlowLight);

  // =========================================================================
  // 9. THE RED BUTTON SURPRISE: Expanding Sonar Wave + Abyssal Leviathan
  // =========================================================================
  const sonarGeo = new THREE.RingGeometry(0.85, 1.0, 48);
  const sonarMat = new THREE.MeshBasicMaterial({
    color: 0x56f5e6,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);
  sonarRing.position.set(0, 2.0, -4.6);
  sonarRing.visible = false;
  group.add(sonarRing);
  disposables.push(sonarGeo, sonarMat);

  // Colossal Bioluminescent Manta-Leviathan
  const leviathanGroup = new THREE.Group();
  leviathanGroup.visible = false;

  const levBodyMat = new THREE.MeshStandardMaterial({
    color: LEVIATHAN_PALETTES[0].body,
    emissive: LEVIATHAN_PALETTES[0].glow,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.25,
  });
  const levGlowMat = new THREE.MeshStandardMaterial({
    color: LEVIATHAN_PALETTES[0].glow,
    emissive: LEVIATHAN_PALETTES[0].glow,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  });
  const levAccentMat = new THREE.MeshStandardMaterial({
    color: LEVIATHAN_PALETTES[0].accent,
    emissive: LEVIATHAN_PALETTES[0].accent,
    emissiveIntensity: 2.0,
    roughness: 0.1,
  });
  disposables.push(levBodyMat, levGlowMat, levAccentMat);

  // Sleek central body
  const bodyGeo = new THREE.SphereGeometry(1.0, 24, 16);
  bodyGeo.scale(2.8, 0.55, 1.15);
  const bodyMesh = new THREE.Mesh(bodyGeo, levBodyMat);
  leviathanGroup.add(bodyMesh);
  disposables.push(bodyGeo);

  // Articulated left & right sweeping manta wings
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.bezierCurveTo(0.8, 0.6, 2.6, 3.2, 4.6, 2.5);
  wingShape.bezierCurveTo(5.6, 2.1, 4.4, 0.2, 2.4, -0.9);
  wingShape.bezierCurveTo(1.2, -1.4, 0.2, -0.9, 0, -0.6);
  wingShape.closePath();

  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  wingGeo.rotateX(Math.PI / 2);
  disposables.push(wingGeo);

  const leftWingPivot = new THREE.Group();
  leftWingPivot.position.set(0.3, 0, 0.6);
  const leftWing = new THREE.Mesh(wingGeo, levBodyMat);
  leftWingPivot.add(leftWing);

  // Glowing wing-edge bioluminescent spots
  const spotGeo = new THREE.SphereGeometry(0.14, 10, 10);
  disposables.push(spotGeo);
  for (let s = 0; s < 5; s++) {
    const spot = new THREE.Mesh(spotGeo, s % 2 === 0 ? levGlowMat : levAccentMat);
    spot.position.set(0.7 + s * 0.78, 0.12, 0.6 + s * 0.36);
    leftWingPivot.add(spot);
  }
  leviathanGroup.add(leftWingPivot);

  const rightWingPivot = new THREE.Group();
  rightWingPivot.position.set(0.3, 0, -0.6);
  const rightWing = new THREE.Mesh(wingGeo, levBodyMat);
  rightWing.scale.z = -1;
  rightWingPivot.add(rightWing);
  for (let s = 0; s < 5; s++) {
    const spot = new THREE.Mesh(spotGeo, s % 2 === 0 ? levGlowMat : levAccentMat);
    spot.position.set(0.7 + s * 0.78, 0.12, -(0.6 + s * 0.36));
    rightWingPivot.add(spot);
  }
  leviathanGroup.add(rightWingPivot);

  // Glowing dorsal spine & eyes
  for (let d = 0; d < 6; d++) {
    const node = new THREE.Mesh(spotGeo, levGlowMat);
    node.position.set(1.6 - d * 0.68, 0.44 - d * 0.03, 0);
    node.scale.setScalar(1.1 - d * 0.1);
    leviathanGroup.add(node);
  }
  const eyeGeo = new THREE.SphereGeometry(0.16, 12, 12);
  disposables.push(eyeGeo);
  const eyeL = new THREE.Mesh(eyeGeo, levAccentMat);
  eyeL.position.set(2.35, 0.12, 0.55);
  const eyeR = new THREE.Mesh(eyeGeo, levAccentMat);
  eyeR.position.set(2.35, 0.12, -0.55);
  leviathanGroup.add(eyeL, eyeR);

  // Articulated luminous tail segments
  const tailSegments: THREE.Mesh[] = [];
  const tailGeo = new THREE.CylinderGeometry(0.16, 0.04, 1.35, 8);
  tailGeo.rotateZ(Math.PI / 2);
  disposables.push(tailGeo);
  for (let t = 0; t < 4; t++) {
    const seg = new THREE.Mesh(tailGeo, t === 3 ? levGlowMat : levBodyMat);
    seg.position.set(-2.9 - t * 1.15, 0, 0);
    seg.scale.setScalar(1 - t * 0.16);
    leviathanGroup.add(seg);
    tailSegments.push(seg);
  }

  // Dynamic light carried by the Leviathan that sweeps across the hotel room interior!
  const leviathanLight = new THREE.PointLight(0x36f2e2, 0, 32, 1.3);
  leviathanLight.position.set(0.5, 0.5, 1.5);
  leviathanGroup.add(leviathanLight);

  group.add(leviathanGroup);

  // Surprise state machine (uses wall-clock time so duration is consistent at any FPS)
  let surpriseActive = false;
  let surpriseStartMs = 0;
  const SURPRISE_DURATION = 7.5;
  let variantCounter = 0;
  let currentVariant = 0;

  const dummy = new THREE.Object3D();

  function triggerSurprise() {
    if (surpriseActive) {
      return { variant: currentVariant, started: false };
    }
    currentVariant = variantCounter % LEVIATHAN_PALETTES.length;
    variantCounter++;
    const palette = LEVIATHAN_PALETTES[currentVariant];

    levBodyMat.color.setHex(palette.body);
    levBodyMat.emissive.setHex(palette.glow);
    levGlowMat.color.setHex(palette.glow);
    levGlowMat.emissive.setHex(palette.glow);
    levAccentMat.color.setHex(palette.accent);
    levAccentMat.emissive.setHex(palette.accent);
    leviathanLight.color.setHex(palette.light);
    sonarMat.color.setHex(palette.glow);

    surpriseActive = true;
    surpriseStartMs = performance.now();
    sonarRing.visible = true;
    leviathanGroup.visible = true;
    return { variant: currentVariant, started: true };
  }

  function update(time: number, dt: number) {
    skyMat.uniforms.uTime.value = time;
    rayMat.uniforms.uTime.value = time;

    // Vent glow flicker
    ventLight.intensity = 7.5 + Math.sin(time * 3.1) * 1.4 + Math.cos(time * 5.7) * 0.6;

    // Rising hydrothermal bubbles
    for (let i = 0; i < bubbleCount; i++) {
      const b = bubbleSeeds[i];
      const y = ((time * b.speed + b.offset) % 13.5);
      const bx = -4.8 + Math.sin(time * 1.6 + b.phase) * b.sway * (0.4 + y * 0.14);
      const bz = -14.5 + Math.cos(time * 1.3 + b.phase) * b.sway * (0.4 + y * 0.14);
      dummy.position.set(bx, 0.4 + y, bz);
      const s = b.scale * (1 + y * 0.05);
      dummy.scale.setScalar(s);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      bubbles.setMatrixAt(i, dummy.matrix);
    }
    bubbles.instanceMatrix.needsUpdate = true;

    // Swaying kelp
    for (const k of kelpStalks) {
      k.mesh.rotation.z = k.baseRotZ + Math.sin(time * 1.15 + k.phase) * 0.12;
      k.mesh.rotation.x = Math.cos(time * 0.85 + k.phase) * 0.07;
    }

    // Pulsing jellyfish
    for (const j of jellies) {
      const pulse = Math.sin(time * 2.1 * j.speed + j.phase);
      j.group.position.y = j.basePos.y + Math.sin(time * 0.7 * j.speed + j.phase) * 0.65;
      j.group.position.x = j.basePos.x + Math.cos(time * 0.45 * j.speed + j.phase) * 0.35;
      j.bell.scale.set(1 + pulse * 0.14, 1 - pulse * 0.16, 1 + pulse * 0.14);
      j.tentacles.forEach((t, ti) => {
        t.rotation.z = Math.sin(time * 2.2 + j.phase + ti) * 0.18;
      });
    }

    // School of lanternfish
    for (let i = 0; i < fishCount; i++) {
      const f = fishSeeds[i];
      const a = time * f.speed + f.angle;
      const fx = Math.sin(a) * f.radiusX;
      const fz = -12.8 + Math.cos(a * 2) * f.radiusZ;
      const fy = f.yBase + Math.sin(a * 1.5 + i) * 0.35;

      const nextA = a + 0.05;
      const nx = Math.sin(nextA) * f.radiusX;
      const nz = -12.8 + Math.cos(nextA * 2) * f.radiusZ;

      dummy.position.set(fx, fy, fz);
      dummy.lookAt(nx, fy, nz);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      fishMesh.setMatrixAt(i, dummy.matrix);
    }
    fishMesh.instanceMatrix.needsUpdate = true;

    // Gentle marine snow drift
    marineSnow.position.y = Math.sin(time * 0.2) * 0.4;
    marineSnow.position.x = Math.cos(time * 0.15) * 0.35;

    // Update Red Button Surprise (Sonar Ring + Abyssal Leviathan pass)
    if (surpriseActive) {
      const surpriseElapsed = (performance.now() - surpriseStartMs) / 1000;
      const p = surpriseElapsed / SURPRISE_DURATION;

      // Sonar ring shoots out during first 2.0s
      if (surpriseElapsed < 2.0) {
        const sp = surpriseElapsed / 2.0;
        const scale = 0.7 + sp * 20;
        sonarRing.scale.setScalar(scale);
        sonarRing.position.z = -4.6 - sp * 18;
        sonarMat.opacity = (1 - sp) * 0.75;
      } else {
        sonarRing.visible = false;
      }

      // Leviathan glides majestically across the panoramic dome
      const dir = currentVariant % 2 === 0 ? 1 : -1;
      const lp = Math.max(0, Math.min(1, (surpriseElapsed - 0.45) / (SURPRISE_DURATION - 0.65)));
      const ease = lp < 0.5 ? 2 * lp * lp : 1 - Math.pow(-2 * lp + 2, 2) / 2;

      const lx = dir * (-18 + ease * 36);
      const lz = -11.5 + Math.sin(lp * Math.PI) * 3.4; // Swoops close to the glass at midpoint!
      const ly = 2.0 + Math.sin(lp * Math.PI * 2) * 0.65;

      leviathanGroup.position.set(lx, ly, lz);
      leviathanGroup.rotation.y = dir === 1 ? 0 : Math.PI;
      leviathanGroup.rotation.z = Math.sin(lp * Math.PI * 2) * 0.14;
      leviathanGroup.rotation.x = Math.cos(lp * Math.PI) * 0.12;

      // Graceful undulating wings & tail
      const flap = Math.sin(surpriseElapsed * 2.8);
      leftWingPivot.rotation.x = flap * 0.32;
      rightWingPivot.rotation.x = -flap * 0.32;
      tailSegments.forEach((seg, idx) => {
        seg.position.y = Math.sin(surpriseElapsed * 3.2 - idx * 0.7) * 0.22 * (idx + 1);
      });

      // Dramatic bioluminescent light sweep into the room
      leviathanLight.intensity = Math.sin(lp * Math.PI) * 24;

      if (p >= 1) {
        surpriseActive = false;
        leviathanGroup.visible = false;
        sonarRing.visible = false;
        leviathanLight.intensity = 0;
        onSurpriseComplete?.();
      }
    }
  }

  function dispose() {
    for (const d of disposables) {
      d.dispose();
    }
  }

  return {
    group,
    triggerSurprise,
    isSurpriseActive: () => surpriseActive,
    update,
    dispose,
  };
}
