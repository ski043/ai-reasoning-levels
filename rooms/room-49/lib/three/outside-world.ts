import * as THREE from "three";
import type { SuiteTextureSet } from "./textures";

export interface OutsideWorldHandle {
  group: THREE.Group;
  update: (elapsed: number, dt: number, miracleIntensity: number, miracleProgress: number) => void;
}

const AURORA_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURORA_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uBoost;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec2 uv = vUv;
    float wave1 = sin(uv.x * 7.5 + uTime * 0.45 + noise(vec2(uv.x * 3.0, uTime * 0.18)) * 2.5);
    float wave2 = sin(uv.x * 13.0 - uTime * 0.35 + noise(vec2(uv.x * 5.0, uTime * 0.25)) * 2.0);
    float curtain = smoothstep(-0.3, 0.85, wave1 * 0.6 + wave2 * 0.4);

    // Vertical ribbon profile (brightest in middle-low, fading gracefully upward)
    float vFade = smoothstep(0.0, 0.28, uv.y) * smoothstep(1.0, 0.32, uv.y);
    float streaks = 0.65 + 0.35 * sin(uv.x * 48.0 + uTime * 1.1 + wave1 * 3.0);

    float intensity = curtain * vFade * streaks * (0.48 + uBoost * 0.95);

    vec3 emerald = vec3(0.14, 0.92, 0.64);
    vec3 teal = vec3(0.18, 0.72, 0.95);
    vec3 violet = vec3(0.68, 0.34, 0.98);
    vec3 gold = vec3(1.0, 0.84, 0.42);

    vec3 col = mix(emerald, teal, smoothstep(0.15, 0.6, uv.y));
    col = mix(col, violet, smoothstep(0.55, 0.92, uv.y));
    col = mix(col, gold, uBoost * 0.28 * smoothstep(0.2, 0.6, uv.x));

    // Fade left and right edges cleanly
    float edgeFade = smoothstep(0.0, 0.18, uv.x) * smoothstep(1.0, 0.82, uv.x);
    float alpha = clamp(intensity * edgeFade, 0.0, 0.92);
    gl_FragColor = vec4(col * (1.0 + uBoost * 0.55), alpha);
  }
`;

export function buildOutsideWorld(textures: SuiteTextureSet): OutsideWorldHandle {
  const group = new THREE.Group();
  group.name = "OutsideAlpineWorld";

  // 1. Midnight Alpine Sky Backdrop Dome (curved hemisphere outside -Z)
  const skyGeo = new THREE.SphereGeometry(88, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uBoost: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uBoost;
      varying vec3 vPos;
      void main() {
        float h = clamp(vPos.y * 1.4 + 0.18, 0.0, 1.0);
        vec3 horizon = vec3(0.08, 0.14, 0.26);
        vec3 mid = vec3(0.04, 0.07, 0.17);
        vec3 zenith = vec3(0.015, 0.025, 0.08);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.45, h));
        col = mix(col, zenith, smoothstep(0.4, 1.0, h));
        col += vec3(0.02, 0.06, 0.07) * uBoost * smoothstep(0.1, 0.65, h);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);

  // 2. Twinkling Starfield outside the Northern sky
  const starCount = 340;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  let seed = 2026;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < starCount; i++) {
    const theta = -Math.PI * 0.85 + rand() * Math.PI * 0.7; // concentrated in -Z hemisphere
    const phi = 0.08 + rand() * 0.78;
    const r = 74 + rand() * 8;
    starPositions[i * 3] = Math.cos(theta) * Math.cos(phi) * r;
    starPositions[i * 3 + 1] = Math.sin(phi) * r + 2;
    starPositions[i * 3 + 2] = -Math.abs(Math.sin(theta) * Math.cos(phi) * r) - 10;

    const warm = rand() > 0.4;
    starColors[i * 3] = warm ? 1.0 : 0.78;
    starColors[i * 3 + 1] = warm ? 0.94 : 0.88;
    starColors[i * 3 + 2] = warm ? 0.8 : 1.0;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute("color", new THREE.BufferAttribute(starColors, 3));
  const starMat = new THREE.PointsMaterial({
    size: 0.55,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // 3. Luminous Winter Moon + Halo (perched high in the upper-right sky above the peaks)
  const moonGroup = new THREE.Group();
  moonGroup.position.set(14, 21.5, -66);
  const moonMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2.5, 24, 24),
    new THREE.MeshBasicMaterial({ color: 0xfff6dc })
  );
  moonGroup.add(moonMesh);

  const moonHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: textures.glowSpriteMap,
      color: 0xdbe9ff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  moonHalo.scale.set(18, 18, 1);
  moonGroup.add(moonHalo);
  group.add(moonGroup);

  // 4. Custom GLSL Aurora Borealis Curtains drifting gracefully ABOVE the Alpine peaks!
  const auroraUniforms = {
    uTime: { value: 0 },
    uBoost: { value: 0 },
  };
  const auroraMat = new THREE.ShaderMaterial({
    vertexShader: AURORA_VERTEX,
    fragmentShader: AURORA_FRAGMENT,
    uniforms: auroraUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const auroraCurveGeo = new THREE.PlaneGeometry(66, 17, 36, 8);
  const aPos = auroraCurveGeo.attributes.position;
  for (let i = 0; i < aPos.count; i++) {
    const x = aPos.getX(i);
    aPos.setZ(i, x * x * 0.008);
  }
  auroraCurveGeo.computeVertexNormals();
  const auroraMesh = new THREE.Mesh(auroraCurveGeo, auroraMat);
  auroraMesh.position.set(-2, 19.5, -58);
  group.add(auroraMesh);

  const auroraMesh2 = new THREE.Mesh(auroraCurveGeo, auroraMat);
  auroraMesh2.position.set(6, 23.5, -63);
  auroraMesh2.scale.set(0.85, 0.72, 1);
  auroraMesh2.rotation.y = -0.15;
  group.add(auroraMesh2);

  // 5. Snowy Alpine Terrain & Sculpted Moonlit Mountain Peaks (framed lower so Aurora & Sleigh soar clearly above!)
  const snowGroundMat = new THREE.MeshStandardMaterial({
    color: 0xc2d5ec,
    roughness: 0.88,
    metalness: 0.02,
    emissive: 0x162238,
    emissiveIntensity: 0.55,
  });
  const snowSlope = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 85, 24, 24),
    snowGroundMat
  );
  snowSlope.rotation.x = -Math.PI / 2 + 0.04;
  snowSlope.position.set(0, -3.6, -45);
  group.add(snowSlope);

  const rockPeakMat = new THREE.MeshStandardMaterial({
    color: 0x354868,
    roughness: 0.92,
    emissive: 0x0e182a,
    emissiveIntensity: 0.55,
  });
  const snowCapMat = new THREE.MeshStandardMaterial({
    color: 0xdce8f8,
    roughness: 0.8,
    emissive: 0x223656,
    emissiveIntensity: 0.45,
  });

  // Craggy faceted Alpine ridge peaks framed cleanly across the horizon
  const peaks: Array<[number, number, number, number, number]> = [
    [-34, -56, 20, 20, 0.3],
    [-16, -62, 22, 22, -0.4],
    [1, -68, 25, 22.5, 0.15],
    [18, -60, 21, 20.5, 0.5],
    [35, -54, 19, 19, -0.25],
    [-25, -45, 13, 13.5, 0.65],
    [22, -46, 14, 14, -0.55],
  ];
  for (const [px, pz, rad, height, rotY] of peaks) {
    const peakGroup = new THREE.Group();
    peakGroup.position.set(px, -4.6, pz);
    peakGroup.rotation.y = rotY;

    const baseGeo = new THREE.ConeGeometry(rad, height, 7, 3);
    const bp = baseGeo.attributes.position;
    for (let k = 0; k < bp.count; k++) {
      const y = bp.getY(k);
      if (y < height * 0.45 && y > -height * 0.45) {
        const jitter = 1 + Math.sin(k * 4.7 + px) * 0.11;
        bp.setX(k, bp.getX(k) * jitter);
        bp.setZ(k, bp.getZ(k) * jitter);
      }
    }
    baseGeo.computeVertexNormals();
    const baseCone = new THREE.Mesh(baseGeo, rockPeakMat);
    baseCone.position.y = height / 2;
    peakGroup.add(baseCone);

    const capCone = new THREE.Mesh(
      new THREE.ConeGeometry(rad * 0.44, height * 0.44, 7),
      snowCapMat
    );
    capCone.position.y = height * 0.785;
    peakGroup.add(capCone);
    group.add(peakGroup);
  }

  // 6. Snow-Dusted 3D Spruce Pine Forest flanking the clear Alpine Village Vista (InstancedMesh!)
  const pinePositions: Array<[number, number, number, number]> = [
    // Hero framing evergreens on left & right edges (leaving a wide unobstructed view of the glowing village & viaduct!)
    [-6.2, -1.9, -9.0, 1.25],
    [6.1, -1.9, -9.4, 1.3],
    [-4.6, -2.2, -12.6, 1.05],
    [4.7, -2.2, -13.0, 1.1],
    [-8.5, -2.3, -14.5, 1.4],
    [8.8, -2.2, -14.8, 1.38],
  ];
  for (let i = 0; i < 52; i++) {
    const px = (rand() - 0.5) * 52;
    const pz = -13.5 - rand() * 28;
    // Keep the central village + viaduct vista wide and unobstructed!
    if (Math.abs(px) < 5.6 && pz > -34) continue;
    const py = -2.3 - (Math.abs(pz) - 10) * 0.04;
    const sc = 0.7 + rand() * 0.85;
    pinePositions.push([px, py, pz, sc]);
  }

  const count = pinePositions.length;
  const trunkInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.12, 0.2, 1.5, 6),
    new THREE.MeshStandardMaterial({ color: 0x2c1b12, roughness: 0.95 }),
    count
  );
  const tier1Inst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1.38, 2.2, 8),
    new THREE.MeshStandardMaterial({
      color: 0x153125,
      roughness: 0.9,
      emissive: 0x071312,
    }),
    count
  );
  const tier2Inst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(1.06, 2.0, 8),
    new THREE.MeshStandardMaterial({
      color: 0x1a3b2d,
      roughness: 0.9,
      emissive: 0x091716,
    }),
    count
  );
  const tier3Inst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.72, 1.65, 8),
    new THREE.MeshStandardMaterial({
      color: 0x204736,
      roughness: 0.88,
      emissive: 0x0b1c18,
    }),
    count
  );
  const snowTierInst = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.46, 0.95, 8),
    snowCapMat,
    count
  );

  const dummy = new THREE.Object3D();
  pinePositions.forEach(([x, y, z, s], i) => {
    dummy.position.set(x, y + 0.75 * s, z);
    dummy.scale.setScalar(s);
    dummy.rotation.y = (i * 1.7) % (Math.PI * 2);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 2.1 * s, z);
    dummy.updateMatrix();
    tier1Inst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 3.25 * s, z);
    dummy.updateMatrix();
    tier2Inst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 4.25 * s, z);
    dummy.updateMatrix();
    tier3Inst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, y + 4.88 * s, z);
    dummy.updateMatrix();
    snowTierInst.setMatrixAt(i, dummy.matrix);
  });
  group.add(trunkInst, tier1Inst, tier2Inst, tier3Inst, snowTierInst);

  // 7. Distant Cozy Glowing Alpine Village & Illuminated Stone Viaduct + Valley Train!
  const villageGroup = new THREE.Group();
  villageGroup.position.set(0, -2.5, -29);

  const chaletWoodMat = new THREE.MeshStandardMaterial({
    color: 0x3b271c,
    roughness: 0.9,
  });
  const warmWindowMat = new THREE.MeshBasicMaterial({ color: 0xffca63 });

  const chalets: Array<[number, number, number, number]> = [
    [-4.8, 0.4, -2.2, 1.0],
    [-2.4, 0.1, 0.6, 0.85],
    [0.2, 0.2, -1.5, 1.15],
    [2.7, 0.15, 0.8, 0.9],
    [5.1, 0.45, -1.8, 1.05],
    [-0.9, 0.65, -4.5, 0.8],
    [3.6, 0.6, -4.2, 0.88],
  ];

  for (const [cx, cy, cz, sc] of chalets) {
    const ch = new THREE.Group();
    ch.position.set(cx, cy, cz);
    ch.scale.setScalar(sc);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.3, 0.85, 1.0),
      chaletWoodMat
    );
    body.position.y = 0.42;
    ch.add(body);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(1.08, 0.62, 4),
      snowCapMat
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 1.12;
    ch.add(roof);

    // Warm golden glowing windows
    for (const wx of [-0.32, 0.32]) {
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(0.24, 0.26),
        warmWindowMat
      );
      win.position.set(wx, 0.45, 0.51);
      ch.add(win);
    }
    villageGroup.add(ch);
  }

  // Tiny village church steeple
  const church = new THREE.Group();
  church.position.set(-1.3, 0.4, -2.8);
  const spireBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 1.7, 0.75),
    new THREE.MeshStandardMaterial({ color: 0xb9c6d6, roughness: 0.9 })
  );
  spireBase.position.y = 0.85;
  church.add(spireBase);
  const spireTop = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 1.4, 4),
    new THREE.MeshStandardMaterial({ color: 0x3b4858, roughness: 0.8 })
  );
  spireTop.rotation.y = Math.PI / 4;
  spireTop.position.y = 2.4;
  church.add(spireTop);
  const churchWin = new THREE.Mesh(
    new THREE.PlaneGeometry(0.22, 0.45),
    warmWindowMat
  );
  churchWin.position.set(0, 0.95, 0.39);
  church.add(churchWin);
  villageGroup.add(church);

  // Stone Viaduct Bridge + Tiny Glowing Valley Express Train!
  const viaductMat = new THREE.MeshStandardMaterial({
    color: 0x627085,
    roughness: 0.92,
  });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(24, 0.28, 0.7), viaductMat);
  deck.position.set(0, 1.65, 3.8);
  villageGroup.add(deck);
  for (let px = -10; px <= 10; px += 4) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.2, 0.72), viaductMat);
    pier.position.set(px, 0.55, 3.8);
    villageGroup.add(pier);
  }

  const valleyTrain = new THREE.Group();
  valleyTrain.position.set(-10, 1.92, 3.8);
  const vLoco = new THREE.Mesh(
    new THREE.BoxGeometry(0.72, 0.34, 0.28),
    new THREE.MeshBasicMaterial({ color: 0xffe49c })
  );
  valleyTrain.add(vLoco);
  for (let c = 1; c <= 4; c++) {
    const car = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.28, 0.24),
      warmWindowMat
    );
    car.position.x = -c * 0.8;
    valleyTrain.add(car);
  }
  villageGroup.add(valleyTrain);
  group.add(villageGroup);

  // 8. Continuous 3D Falling Outdoor Snow outside the bay window!
  const snowCount = 520;
  const snowPos = new Float32Array(snowCount * 3);
  const snowSpeeds = new Float32Array(snowCount);
  const snowDrifts = new Float32Array(snowCount);

  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (rand() - 0.5) * 18;
    snowPos[i * 3 + 1] = -2 + rand() * 14;
    snowPos[i * 3 + 2] = -5.4 - rand() * 15;
    snowSpeeds[i] = 0.7 + rand() * 1.1;
    snowDrifts[i] = rand() * Math.PI * 2;
  }

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({
    map: textures.snowflakeMap,
    color: 0xeef6ff,
    size: 0.16,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  group.add(snowPoints);

  // 9. SURPRISE: Golden Santa Sleigh & Reindeer + Stardust Trail (flies across sky during Red Button miracle!)
  const sleighGroup = new THREE.Group();
  sleighGroup.visible = false;
  const goldenGlowMat = new THREE.MeshBasicMaterial({ color: 0xffdf7a });
  const rubyGlowMat = new THREE.MeshBasicMaterial({ color: 0xff4b4b });

  // Sleigh body
  const sleighBody = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 0.55, 0.7),
    goldenGlowMat
  );
  sleighGroup.add(sleighBody);
  const sleighRunnerL = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 0.08, 0.08),
    goldenGlowMat
  );
  sleighRunnerL.position.set(0, -0.35, 0.3);
  sleighGroup.add(sleighRunnerL);
  const sleighRunnerR = sleighRunnerL.clone();
  sleighRunnerR.position.z = -0.3;
  sleighGroup.add(sleighRunnerR);

  // Santa silhouette + sack
  const santa = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), rubyGlowMat);
  santa.position.set(0.15, 0.48, 0);
  sleighGroup.add(santa);

  // 4 pairs of tiny bounding golden reindeer ahead of sleigh
  const reindeerMeshes: THREE.Mesh[] = [];
  for (let r = 0; r < 4; r++) {
    const deer = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.14, 0.45, 4, 8),
      goldenGlowMat
    );
    deer.rotation.z = Math.PI / 2;
    deer.position.set(1.9 + r * 1.05, 0.12, 0);
    sleighGroup.add(deer);
    reindeerMeshes.push(deer);
  }
  // Rudolph's glowing red nose on the lead reindeer!
  const rudolphNose = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 8, 8),
    rubyGlowMat
  );
  rudolphNose.position.set(5.4, 0.18, 0);
  sleighGroup.add(rudolphNose);

  // Shimmering stardust trail sprites behind sleigh
  const trailSprites: THREE.Sprite[] = [];
  for (let t = 0; t < 10; t++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.glowSpriteMap,
        color: t % 2 === 0 ? 0xffe694 : 0x9ef7ff,
        transparent: true,
        opacity: (1 - t / 10) * 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const sc = 1.6 - t * 0.11;
    sp.scale.set(sc, sc, 1);
    sp.position.set(-1.2 - t * 0.95, -t * 0.06, 0);
    sleighGroup.add(sp);
    trailSprites.push(sp);
  }
  group.add(sleighGroup);

  const update = (
    elapsed: number,
    dt: number,
    miracleIntensity: number,
    miracleProgress: number
  ) => {
    auroraUniforms.uTime.value = elapsed;
    auroraUniforms.uBoost.value = miracleIntensity;
    skyMat.uniforms.uBoost.value = miracleIntensity;

    // Gentle star twinkle
    starMat.opacity = 0.78 + Math.sin(elapsed * 2.1) * 0.14;

    // Valley express train slowly gliding across the stone viaduct
    const trainX = ((elapsed * 0.95) % 26) - 13;
    valleyTrain.position.x = trainX;

    // Continuous 3D outdoor snowfall
    const posAttr = snowGeo.attributes.position as THREE.BufferAttribute;
    const speedMult = 1 + miracleIntensity * 0.55;
    for (let i = 0; i < snowCount; i++) {
      let x = posAttr.getX(i);
      let y = posAttr.getY(i);
      const drift = snowDrifts[i];
      y -= snowSpeeds[i] * speedMult * dt;
      x += Math.sin(elapsed * 0.9 + drift) * 0.35 * dt;
      if (y < -2.2) {
        y = 11.5;
        x = ((i * 73) % 18) - 9;
      }
      posAttr.setXY(i, x, y);
    }
    posAttr.needsUpdate = true;

    // Santa's golden sleigh sweeps across the dark starry sky ABOVE the snowy peaks!
    if (miracleProgress > 0.05 && miracleProgress < 0.92) {
      sleighGroup.visible = true;
      const p = (miracleProgress - 0.05) / 0.87; // 0 -> 1
      const sx = -20 + p * 40;
      const sy = 7.4 + Math.sin(p * Math.PI) * 3.8;
      const sz = -27 - Math.sin(p * Math.PI) * 3.0;
      sleighGroup.position.set(sx, sy, sz);
      sleighGroup.rotation.z = Math.cos(p * Math.PI) * 0.22;
      sleighGroup.rotation.y = -0.1;

      for (let r = 0; r < reindeerMeshes.length; r++) {
        reindeerMeshes[r].position.y =
          0.12 + Math.sin(elapsed * 11 + r * 0.9) * 0.22;
      }
      for (let t = 0; t < trailSprites.length; t++) {
        trailSprites[t].position.y =
          Math.sin(elapsed * 7 - t * 0.6) * 0.22 - t * 0.05;
      }
    } else {
      sleighGroup.visible = false;
    }
  };

  return { group, update };
}
