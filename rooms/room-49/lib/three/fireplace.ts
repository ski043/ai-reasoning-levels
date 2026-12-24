import * as THREE from "three";
import type { SuiteTextureSet } from "./textures";

export interface FireplaceHandle {
  group: THREE.Group;
  fireLight: THREE.PointLight;
  interactiveMeshes: THREE.Object3D[];
  stoke: () => void;
  update: (elapsed: number, dt: number, miracleIntensity: number) => void;
}

const FLAME_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uStoke;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 pos = position;
    float sway = sin(uTime * 6.5 + pos.y * 5.5 + pos.x * 4.0) * 0.075 * uv.y;
    float flutter = cos(uTime * 11.0 + pos.y * 9.0) * 0.03 * uv.y;
    pos.x += sway + flutter;
    pos.y *= (1.0 + uStoke * 0.32);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FLAME_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uStoke;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec2 uv = vUv;
    float n1 = noise(vec2(uv.x * 5.0, uv.y * 4.0 - uTime * 3.8));
    float n2 = noise(vec2(uv.x * 11.0, uv.y * 9.0 - uTime * 6.4));
    float n = n1 * 0.65 + n2 * 0.35;

    float centerDist = abs(uv.x - 0.5) * 2.0;
    float taper = mix(0.95, 0.05, pow(uv.y, 0.85));
    float shape = smoothstep(taper + 0.12, taper - 0.35, centerDist - (n - 0.48) * 0.45);
    shape *= smoothstep(0.0, 0.15, uv.y) * smoothstep(1.0, 0.55, uv.y);

    vec3 deepOrange = vec3(0.95, 0.22, 0.02);
    vec3 warmAmber = vec3(1.0, 0.58, 0.08);
    vec3 brightCore = vec3(1.0, 0.94, 0.68);

    vec3 col = mix(deepOrange, warmAmber, smoothstep(0.2, 0.65, shape));
    col = mix(col, brightCore, smoothstep(0.68, 0.95, shape) * (1.0 - uv.y * 0.65));
    col *= (1.15 + uStoke * 0.45);

    if (shape < 0.05) discard;
    gl_FragColor = vec4(col, shape * 0.94);
  }
`;

export function buildFireplace(textures: SuiteTextureSet): FireplaceHandle {
  const group = new THREE.Group();
  group.name = "HearthFireplace";
  // Positioned against the West wall (X = -4.2), facing +X
  group.position.set(-4.02, 0, -0.25);

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    bumpMap: textures.stoneBump,
    bumpScale: 0.04,
    roughness: 0.92,
    metalness: 0.02,
  });

  const walnutMat = new THREE.MeshStandardMaterial({
    map: textures.walnutMap,
    bumpMap: textures.walnutBump,
    bumpScale: 0.02,
    roughness: 0.46,
    metalness: 0.08,
  });

  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x1b1918,
    roughness: 0.72,
    metalness: 0.65,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xdcb056,
    roughness: 0.26,
    metalness: 0.88,
  });

  // 1. Raised Stone Hearth Slab
  const hearthSlab = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.14, 2.38),
    stoneMat
  );
  hearthSlab.position.set(0.28, 0.07, 0);
  hearthSlab.receiveShadow = true;
  hearthSlab.castShadow = true;
  group.add(hearthSlab);

  // 2. Chimney Breast (flanking stone piers + upper tapering chimney rising into vaulted ceiling)
  for (const sz of [-0.78, 0.78]) {
    const pier = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 1.56, 0.52),
      stoneMat
    );
    pier.position.set(0.14, 0.86, sz);
    pier.castShadow = true;
    pier.receiveShadow = true;
    group.add(pier);
  }

  // Stone lintel & upper chimney stack
  const lintel = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.42, 2.08),
    stoneMat
  );
  lintel.position.set(0.14, 1.44, 0);
  group.add(lintel);

  const upperChimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 2.35, 1.76),
    stoneMat
  );
  upperChimney.position.set(0.08, 2.82, 0);
  upperChimney.receiveShadow = true;
  group.add(upperChimney);

  // Dark soot-lined firebox interior
  const fireboxBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 1.15, 1.12),
    darkIronMat
  );
  fireboxBack.position.set(-0.08, 0.68, 0);
  group.add(fireboxBack);

  // Cast-iron log grate
  for (let i = -2; i <= 2; i++) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.03, 0.03),
      darkIronMat
    );
    bar.position.set(0.18, 0.24, i * 0.16);
    group.add(bar);
  }

  // 3. Split Birch Logs + Glowing Ember Bed
  const logMat = new THREE.MeshStandardMaterial({
    color: 0x3b2619,
    roughness: 0.95,
    emissive: 0x7c2005,
    emissiveIntensity: 0.65,
  });
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0x260902,
    emissive: 0xff4b0a,
    emissiveIntensity: 2.2,
    roughness: 0.9,
  });

  // Sculpted dark coal & pulsing glowing ember mound (instead of a flat disc)
  const charCoalMat = new THREE.MeshStandardMaterial({
    color: 0x1a110e,
    emissive: 0x451103,
    emissiveIntensity: 0.7,
    roughness: 0.95,
  });
  const coalMound = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 12, 8),
    charCoalMat
  );
  coalMound.scale.set(0.85, 0.24, 1.25);
  coalMound.position.set(0.16, 0.16, 0);
  group.add(coalMound);

  for (let c = 0; c < 14; c++) {
    const a = (c / 14) * Math.PI * 2;
    const r = 0.08 + (c % 4) * 0.075;
    const coal = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.055 + (c % 3) * 0.015, 0),
      c % 2 === 0 ? emberMat : charCoalMat
    );
    coal.scale.set(1.0, 0.6, 1.15);
    coal.position.set(
      0.17 + Math.cos(a) * r * 0.75,
      0.18 + (c % 3) * 0.025,
      Math.sin(a) * r * 1.15
    );
    coal.rotation.set(c * 0.7, c * 1.1, c * 0.4);
    group.add(coal);
  }

  const logConfigs: Array<[number, number, number, number, number]> = [
    [0.16, 0.28, -0.06, 0.25, 0.12],
    [0.21, 0.31, 0.08, -0.35, -0.15],
    [0.15, 0.38, 0.01, 0.85, 0.25],
  ];
  for (const [lx, ly, lz, ry, rz] of logConfigs) {
    const log = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.075, 0.68, 8),
      logMat
    );
    log.position.set(lx, ly, lz);
    log.rotation.set(Math.PI / 2, ry, rz);
    group.add(log);
  }

  // 4. Layered Custom GLSL Volumetric-Style Flames
  const flameUniforms = {
    uTime: { value: 0 },
    uStoke: { value: 0 },
  };
  const flameMat = new THREE.ShaderMaterial({
    vertexShader: FLAME_VERTEX,
    fragmentShader: FLAME_FRAGMENT,
    uniforms: flameUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const flameLayers: Array<[number, number, number, number, number]> = [
    [0.2, 0.62, 0.0, 0.64, 0.72],
    [0.18, 0.58, -0.18, 0.46, 0.56],
    [0.22, 0.56, 0.17, 0.44, 0.52],
  ];
  for (const [fx, fy, fz, fw, fh] of flameLayers) {
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh, 6, 10), flameMat);
    p1.position.set(fx, fy, fz);
    p1.rotation.y = Math.PI / 2;
    group.add(p1);

    const p2 = p1.clone();
    p2.rotation.y = Math.PI / 2 + 0.55;
    group.add(p2);
  }

  // Clickable firebox hit volume for stoking the flames!
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 1.0, 1.1),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitBox.position.set(0.24, 0.65, 0);
  hitBox.userData = {
    interactiveId: "fireplace",
    label: "Hearth Fireplace · Click to stoke flames",
  };
  group.add(hitBox);

  // 5. Rising Glowing Ember Sparks
  const sparkCount = 42;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkPhases = new Float32Array(sparkCount);
  for (let i = 0; i < sparkCount; i++) {
    sparkPhases[i] = Math.random();
    sparkPositions[i * 3] = 0.18;
    sparkPositions[i * 3 + 1] = 0.3;
    sparkPositions[i * 3 + 2] = 0;
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPositions, 3));
  const sparkMat = new THREE.PointsMaterial({
    map: textures.glowSpriteMap,
    color: 0xffb347,
    size: 0.085,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  group.add(sparks);

  // Dynamic warm flickering hearth PointLight!
  const fireLight = new THREE.PointLight(0xff8432, 4.2, 9.5, 1.55);
  fireLight.position.set(0.68, 0.72, 0);
  fireLight.castShadow = true;
  fireLight.shadow.mapSize.set(1024, 1024);
  fireLight.shadow.bias = -0.0015;
  group.add(fireLight);

  // 6. Heavy Carved Oak Mantelpiece + Pine Garland + 3 Wool Stockings + Candlesticks
  const mantel = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 0.13, 2.34),
    walnutMat
  );
  mantel.position.set(0.24, 1.66, 0);
  mantel.castShadow = true;
  mantel.receiveShadow = true;
  group.add(mantel);

  // Lush evergreen garland across the mantel
  const pineMat = new THREE.MeshStandardMaterial({
    color: 0x1a4829,
    roughness: 0.85,
  });
  for (let i = 0; i < 16; i++) {
    const t = i / 15;
    const gz = -1.04 + t * 2.08;
    const tuft = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.11, 0),
      pineMat
    );
    tuft.scale.set(0.9, 0.8, 1.35);
    tuft.position.set(0.64, 1.74 + Math.sin(i * 1.4) * 0.02, gz);
    group.add(tuft);
  }
  // Tiny warm garland bulbs
  const tinyBulbMat = new THREE.MeshBasicMaterial({ color: 0xffe296 });
  for (let i = 0; i < 11; i++) {
    const gz = -0.96 + (i / 10) * 1.92;
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 6), tinyBulbMat);
    b.position.set(0.71, 1.72 - Math.abs(Math.sin(i * 1.1)) * 0.05, gz);
    group.add(b);
  }

  // Three Knitted Wool Christmas Stockings hung from brass hooks!
  const stockingColors = [0x8e1922, 0x1d4b31, 0x8e1922];
  const cuffMat = new THREE.MeshStandardMaterial({
    color: 0xf2e7d3,
    roughness: 0.92,
  });
  stockingColors.forEach((col, idx) => {
    const sz = -0.62 + idx * 0.62;
    const stGroup = new THREE.Group();
    stGroup.position.set(0.68, 1.56, sz);
    const woolMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.92 });

    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.072, 0.34, 10),
      woolMat
    );
    leg.position.y = -0.22;
    stGroup.add(leg);

    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.078, 10, 10), woolMat);
    toe.scale.set(1.0, 0.85, 1.45);
    toe.position.set(0.01, -0.38, 0.06);
    stGroup.add(toe);

    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.075, 0.09, 10),
      cuffMat
    );
    cuff.position.y = -0.05;
    stGroup.add(cuff);

    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.006, 6, 12), brassMat);
    hook.position.set(-0.01, 0.01, 0);
    stGroup.add(hook);

    group.add(stGroup);
  });

  // Brass Candlesticks on both ends of the mantel
  const candleFlames: THREE.Mesh[] = [];
  const candleFlameMat = new THREE.MeshBasicMaterial({ color: 0xffd978 });
  const waxMat = new THREE.MeshStandardMaterial({ color: 0xfaf0dc, roughness: 0.5 });

  for (const cz of [-0.88, -0.74, 0.74, 0.88]) {
    const h = Math.abs(cz) > 0.8 ? 0.24 : 0.17;
    const holder = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.055, 0.12, 10),
      brassMat
    );
    holder.position.set(0.42, 1.78, cz);
    group.add(holder);

    const wax = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.019, h, 8),
      waxMat
    );
    wax.position.set(0.42, 1.84 + h / 2, cz);
    group.add(wax);

    const fl = new THREE.Mesh(
      new THREE.ConeGeometry(0.016, 0.05, 6),
      candleFlameMat
    );
    fl.position.set(0.42, 1.86 + h, cz);
    group.add(fl);
    candleFlames.push(fl);
  }

  // 7. WORKING ANIMATED VINTAGE BRASS PENDULUM MANTEL CLOCK!
  const clockGroup = new THREE.Group();
  clockGroup.position.set(0.44, 1.73, 0);

  const clockCase = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.42, 0.32),
    walnutMat
  );
  clockCase.position.y = 0.21;
  clockGroup.add(clockCase);

  const clockDome = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 0.2, 18),
    walnutMat
  );
  clockDome.rotation.z = Math.PI / 2;
  clockDome.position.set(0, 0.41, 0);
  clockGroup.add(clockDome);

  const clockBezel = new THREE.Mesh(
    new THREE.TorusGeometry(0.125, 0.014, 8, 24),
    brassMat
  );
  clockBezel.rotation.y = Math.PI / 2;
  clockBezel.position.set(0.105, 0.35, 0);
  clockGroup.add(clockBezel);

  const clockFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.12, 24),
    new THREE.MeshStandardMaterial({
      map: textures.clockFaceMap,
      roughness: 0.4,
    })
  );
  clockFace.rotation.y = Math.PI / 2;
  clockFace.position.set(0.104, 0.35, 0);
  clockGroup.add(clockFace);

  // Clock hands (hour + minute pivots)
  const handMat = new THREE.MeshBasicMaterial({ color: 0x1b1208 });
  const hourPivot = new THREE.Group();
  hourPivot.position.set(0.112, 0.35, 0);
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.068, 0.012), handMat);
  hourHand.position.y = 0.028;
  hourPivot.add(hourHand);
  clockGroup.add(hourPivot);

  const minPivot = new THREE.Group();
  minPivot.position.set(0.115, 0.35, 0);
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.095, 0.009), handMat);
  minHand.position.y = 0.04;
  minPivot.add(minHand);
  clockGroup.add(minPivot);

  // Swinging brass pendulum visible in lower alcove
  const pendulumPivot = new THREE.Group();
  pendulumPivot.position.set(0.108, 0.22, 0);
  const pendRod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.004, 0.004, 0.14, 6),
    brassMat
  );
  pendRod.position.y = -0.07;
  pendulumPivot.add(pendRod);
  const pendBob = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.012, 14),
    brassMat
  );
  pendBob.rotation.z = Math.PI / 2;
  pendBob.position.y = -0.145;
  pendulumPivot.add(pendBob);
  clockGroup.add(pendulumPivot);

  group.add(clockGroup);

  // 8. Gilded Framed Alpine Oil Painting above the mantelpiece!
  const paintingGroup = new THREE.Group();
  paintingGroup.position.set(0.39, 2.75, 0);
  paintingGroup.rotation.y = Math.PI / 2;

  const pFrame = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.88, 0.06),
    brassMat
  );
  paintingGroup.add(pFrame);

  const pCanvas = new THREE.Mesh(
    new THREE.PlaneGeometry(1.04, 0.74),
    new THREE.MeshStandardMaterial({
      map: textures.paintingMap,
      roughness: 0.55,
    })
  );
  pCanvas.position.z = 0.034;
  paintingGroup.add(pCanvas);

  // Brass picture light bar above painting
  const picBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.42, 8),
    brassMat
  );
  picBar.rotation.z = Math.PI / 2;
  picBar.position.set(0, 0.52, 0.14);
  paintingGroup.add(picBar);

  group.add(paintingGroup);

  let stokeLevel = 0;

  const stoke = () => {
    stokeLevel = 1.0;
  };

  const update = (elapsed: number, dt: number, miracleIntensity: number) => {
    if (stokeLevel > 0) {
      stokeLevel = Math.max(0, stokeLevel - dt * 0.45);
    }

    const totalBoost = Math.min(1.4, stokeLevel + miracleIntensity * 0.65);
    flameUniforms.uTime.value = elapsed;
    flameUniforms.uStoke.value = totalBoost;

    // Organic flickering hearth PointLight
    const flicker =
      Math.sin(elapsed * 8.3) * 0.35 +
      Math.sin(elapsed * 14.7 + 1.3) * 0.22 +
      Math.sin(elapsed * 23.1) * 0.1;
    fireLight.intensity = 4.0 + flicker + totalBoost * 2.4;
    fireLight.position.y = 0.72 + Math.sin(elapsed * 10.2) * 0.04;
    emberMat.emissiveIntensity = 1.9 + Math.sin(elapsed * 3.1) * 0.45 + totalBoost * 1.1;

    // Rising glowing sparks
    const spAttr = sparkGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sparkCount; i++) {
      sparkPhases[i] = (sparkPhases[i] + dt * (0.45 + totalBoost * 0.65 + (i % 5) * 0.08)) % 1;
      const p = sparkPhases[i];
      const sx = 0.22 + Math.sin(elapsed * 4 + i * 2.1) * 0.12 * p;
      const sy = 0.25 + p * (0.95 + totalBoost * 0.35);
      const sz = Math.cos(elapsed * 3.4 + i * 1.7) * 0.28 * (0.4 + p * 0.6);
      spAttr.setXYZ(i, sx, sy, sz);
    }
    spAttr.needsUpdate = true;

    // Gentle candle flame dance
    candleFlames.forEach((fl, i) => {
      fl.scale.y = 0.9 + Math.sin(elapsed * 12 + i * 2.2) * 0.18;
    });

    // Ticking pendulum & hands (during miracle, hands whirl toward midnight XII!)
    pendulumPivot.rotation.x = Math.sin(elapsed * Math.PI * 2) * 0.34;
    if (miracleIntensity > 0.05) {
      minPivot.rotation.x = -elapsed * 5.2;
      hourPivot.rotation.x = -elapsed * 0.8;
    } else {
      // Quietly poised just before midnight on Christmas Eve (11:55 + slow tick)
      const sec = elapsed * 0.02;
      hourPivot.rotation.x = 0.22 - sec * 0.08;
      minPivot.rotation.x = 0.48 - sec;
    }
  };

  return {
    group,
    fireLight,
    interactiveMeshes: [hitBox],
    stoke,
    update,
  };
}
