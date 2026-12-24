import * as THREE from "three";

export interface OceanOutsideHandle {
  group: THREE.Group;
  update: (
    time: number,
    dt: number,
    eventTime: number | null,
    eventDuration: number,
    lightsFactor: number
  ) => void;
  dispose: () => void;
}

interface JellyfishRig {
  group: THREE.Group;
  bellMat: THREE.ShaderMaterial;
  tentacles: THREE.Mesh[];
  basePos: THREE.Vector3;
  phase: number;
  speed: number;
  driftRadius: number;
}

interface TentacleRig {
  segments: THREE.Object3D[];
  baseAngle: number;
  phase: number;
  isHero: boolean;
}

function createOrganicRockGeo(radius: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * 1.9 + seed) * 0.16 +
      Math.cos(y * 1.4 - seed * 1.3) * 0.18 +
      Math.sin(z * 2.1 + seed * 0.7) * 0.14;
    const scale = 1 + n;
    pos.setXYZ(i, x * scale, y * scale, z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

function createSculptedFishGeo(): THREE.BufferGeometry {
  // Sleek fusiform fish body via LatheGeometry (aligned along +Z)
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -0.18), // tail tip
    new THREE.Vector2(0.038, -0.15), // tail flare
    new THREE.Vector2(0.012, -0.09), // peduncle
    new THREE.Vector2(0.042, -0.01), // mid-body
    new THREE.Vector2(0.048, 0.06), // shoulder
    new THREE.Vector2(0.028, 0.13), // head
    new THREE.Vector2(0.001, 0.16), // snout
  ];
  const geo = new THREE.LatheGeometry(pts, 10);
  geo.rotateX(Math.PI / 2);
  geo.scale(0.55, 1.0, 1.0); // Laterally compressed like real lanternfish
  return geo;
}

export function createOceanOutside(): OceanOutsideHandle {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // =========================================================================
  // 1. VOLUMETRIC ABYSSAL OCEAN BACKDROP DOME (Custom GLSL Shader)
  // =========================================================================
  const oceanBackdropMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uEventGlow: { value: 0 },
        uDarkBoost: { value: 0 },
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
        uniform float uEventGlow;
        uniform float uDarkBoost;
        varying vec3 vWorldPos;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        void main() {
          vec3 dir = normalize(vWorldPos - vec3(0.0, 1.6, -3.5));
          float elev = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);

          vec3 trenchColor = vec3(0.006, 0.022, 0.048);
          vec3 midOcean = vec3(0.016, 0.092, 0.172);
          vec3 upperPelagic = vec3(0.048, 0.265, 0.38);

          vec3 col = mix(trenchColor, midOcean, smoothstep(0.16, 0.56, elev));
          col = mix(col, upperPelagic, smoothstep(0.54, 0.96, elev));

          // Descending volumetric underwater sunbeams / god rays
          float rayAngle = atan(dir.x, -dir.z);
          float ray1 = sin(rayAngle * 7.0 + uTime * 0.22 + dir.y * 2.5) * 0.5 + 0.5;
          float ray2 = sin(rayAngle * 13.0 - uTime * 0.16 + dir.y * 4.0) * 0.5 + 0.5;
          float rays = pow(ray1 * 0.65 + ray2 * 0.35, 3.0) * smoothstep(0.32, 0.92, elev);
          col += vec3(0.075, 0.38, 0.50) * rays * (0.52 + uDarkBoost * 0.35);

          // Distant bioluminescent abyssal mist
          float n = noise(vec2(rayAngle * 3.5 + uTime * 0.04, dir.y * 4.5 - uTime * 0.03));
          float n2 = noise(vec2(rayAngle * 7.0 - uTime * 0.05, dir.y * 8.0 + uTime * 0.04));
          float mist = smoothstep(0.45, 0.85, n * 0.65 + n2 * 0.35);
          col += vec3(0.04, 0.28, 0.38) * mist * (0.28 + uDarkBoost * 0.35 + uEventGlow * 0.95);

          // Bioluminescent trench flare during Red Button sonar event
          vec3 eventTint = mix(vec3(0.05, 0.66, 0.8), vec3(0.42, 0.15, 0.72), sin(uTime * 1.4 + elev * 4.0) * 0.5 + 0.5);
          col += eventTint * uEventGlow * 0.36 * smoothstep(0.1, 0.78, elev);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );

  const domeGeo = trackGeo(new THREE.SphereGeometry(46, 40, 28));
  const oceanDome = new THREE.Mesh(domeGeo, oceanBackdropMat);
  oceanDome.position.set(0, 1.5, -12);
  group.add(oceanDome);

  const oceanDirLight = new THREE.DirectionalLight(0x4dd6f0, 1.35);
  oceanDirLight.position.set(4, 18, -14);
  group.add(oceanDirLight);

  const trenchGlowLight = new THREE.PointLight(0x16d6cc, 8, 28, 1.5);
  trenchGlowLight.position.set(0, -1.5, -11);
  group.add(trenchGlowLight);

  const eventWaterLight = new THREE.PointLight(0x30f5ff, 0, 34, 1.3);
  eventWaterLight.position.set(0, 1.8, -9);
  group.add(eventWaterLight);

  // =========================================================================
  // 2. ORGANIC VOLCANIC ABYSSAL TRENCH CLIFFS & HYDROTHERMAL CHIMNEYS
  // =========================================================================
  const basaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0e1f2b,
      roughness: 0.92,
      metalness: 0.08,
      flatShading: true,
    })
  );

  const seabedGeo = trackGeo(new THREE.PlaneGeometry(50, 40, 38, 30));
  seabedGeo.rotateX(-Math.PI / 2);
  const posAttr = seabedGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const ridge = Math.sin(x * 0.25) * 1.05 + Math.cos(z * 0.28) * 0.85;
    const trenchDrop = z < -10 ? (z + 10) * 0.35 : 0;
    const roughness =
      (Math.sin(x * 1.3 + z * 0.9) * 0.5 + Math.cos(x * 0.7 - z * 1.4) * 0.5) * 0.55;
    posAttr.setY(i, -2.5 + ridge + trenchDrop + roughness);
  }
  seabedGeo.computeVertexNormals();
  const seabed = new THREE.Mesh(seabedGeo, basaltMat);
  seabed.position.set(0, 0, -19);
  group.add(seabed);

  // Organic craggy volcanic rock formations & trench cliff walls (no sharp cones!)
  const rockSpecs = [
    { x: -7.8, y: -0.6, z: -11.5, sx: 2.3, sy: 4.8, sz: 2.1, seed: 1.1 },
    { x: 8.2, y: -0.8, z: -12.8, sx: 2.5, sy: 5.2, sz: 2.2, seed: 2.4 },
    { x: -5.4, y: -1.4, z: -18.5, sx: 3.1, sy: 5.6, sz: 2.6, seed: 3.7 },
    { x: 5.9, y: -1.5, z: -19.5, sx: 3.2, sy: 5.9, sz: 2.8, seed: 4.5 },
    { x: -3.2, y: -1.8, z: -8.2, sx: 1.1, sy: 1.7, sz: 1.0, seed: 5.2 },
    { x: 3.4, y: -1.75, z: -8.6, sx: 1.2, sy: 1.85, sz: 1.05, seed: 6.8 },
    { x: 0.2, y: -2.4, z: -15.2, sx: 1.9, sy: 2.4, sz: 1.6, seed: 7.9 },
  ];
  for (const r of rockSpecs) {
    const geo = trackGeo(createOrganicRockGeo(1.0, r.seed));
    const mesh = new THREE.Mesh(geo, basaltMat);
    mesh.scale.set(r.sx, r.sy, r.sz);
    mesh.position.set(r.x, r.y, r.z);
    mesh.rotation.y = r.seed;
    group.add(mesh);
  }

  // Subtle glowing hydrothermal mineral vents nestled atop volcanic chimneys
  const ventGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x32d6d0,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const ventPositions = [
    new THREE.Vector3(-3.2, -0.35, -8.2),
    new THREE.Vector3(3.4, -0.15, -8.6),
    new THREE.Vector3(0.2, -0.45, -15.2),
  ];
  const ventHaloGeo = trackGeo(new THREE.SphereGeometry(0.28, 12, 10));
  for (const vp of ventPositions) {
    const halo = new THREE.Mesh(ventHaloGeo, ventGlowMat);
    halo.scale.set(1.1, 0.55, 1.1);
    halo.position.copy(vp);
    group.add(halo);
  }

  // Bioluminescent abyssal sea anemones clinging to the volcanic shelves
  const anemoneGeo = trackGeo(new THREE.SphereGeometry(0.085, 10, 8));
  const anemoneColors = [0x38f8ea, 0xff77c8, 0x7b8dff, 0xffb84d];
  const anemoneMats = anemoneColors.map((c) =>
    trackMat(new THREE.MeshBasicMaterial({ color: c }))
  );
  const anemoneMeshes: Array<{ mesh: THREE.Mesh; phase: number; baseScale: number }> = [];
  for (let i = 0; i < 26; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (2.0 + Math.random() * 4.2);
    const z = -6.8 - Math.random() * 6.5;
    const y = -1.75 + Math.random() * 1.1;
    const m = new THREE.Mesh(anemoneGeo, anemoneMats[i % anemoneMats.length]);
    const sc = 0.5 + Math.random() * 0.95;
    m.scale.setScalar(sc);
    m.position.set(x, y, z);
    group.add(m);
    anemoneMeshes.push({ mesh: m, phase: Math.random() * Math.PI * 2, baseScale: sc });
  }

  // Tapered organic swaying abyssal kelp fronds
  const kelpGeo = trackGeo(new THREE.PlaneGeometry(0.32, 4.1, 4, 16));
  const kPos = kelpGeo.attributes.position;
  for (let i = 0; i < kPos.count; i++) {
    const x = kPos.getX(i);
    const y = kPos.getY(i);
    const t = (y + 2.05) / 4.1; // 0 at base .. 1 at tip
    const taper = Math.sin(Math.pow(t, 0.7) * Math.PI) * 1.15 + (1 - t) * 0.2;
    kPos.setX(i, x * taper);
  }
  kelpGeo.translate(0, 2.05, 0);
  kelpGeo.computeVertexNormals();

  const kelpMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          float sway = pow(uv.y, 1.5);
          p.x += sin(uTime * 1.1 + position.y * 1.35 + modelMatrix[3].x) * 0.34 * sway;
          p.z += cos(uTime * 0.85 + position.y * 1.1 + modelMatrix[3].z) * 0.22 * sway;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        void main() {
          vec3 base = vec3(0.02, 0.11, 0.14);
          vec3 mid = vec3(0.05, 0.34, 0.38);
          vec3 tip = vec3(0.14, 0.68, 0.68);
          vec3 col = mix(base, mid, smoothstep(0.0, 0.6, vUv.y));
          col = mix(col, tip, smoothstep(0.55, 1.0, vUv.y));
          float vein = smoothstep(0.12, 0.0, abs(vUv.x - 0.5));
          col += vec3(0.12, 0.72, 0.75) * vein * vUv.y * 0.4;
          gl_FragColor = vec4(col, 0.92);
        }
      `,
    })
  );

  const kelpCoords = [
    [-4.3, -2.5, -7.2],
    [-3.7, -2.6, -7.6],
    [-3.3, -2.7, -6.9],
    [3.5, -2.6, -7.1],
    [4.1, -2.5, -7.7],
    [4.6, -2.5, -7.3],
    [-5.3, -2.4, -9.8],
    [5.2, -2.4, -10.2],
  ];
  for (const [kx, ky, kz] of kelpCoords) {
    const frond = new THREE.Mesh(kelpGeo, kelpMat);
    frond.position.set(kx, ky, kz);
    frond.rotation.y = kx * 0.55;
    frond.scale.setScalar(0.85 + Math.abs(Math.sin(kx * 3.1)) * 0.5);
    group.add(frond);
  }

  // =========================================================================
  // 3. SIX PULSING BIOLUMINESCENT JELLYFISH
  // =========================================================================
  const jellyBellGeo = trackGeo(
    new THREE.SphereGeometry(0.38, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)
  );
  const jellyTentacleGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.003, 1.25, 6, 8));
  jellyTentacleGeo.translate(0, -0.625, 0);

  const jellySpecs = [
    { pos: new THREE.Vector3(-2.3, 2.2, -8.2), c1: 0x35f6ff, c2: 0x7a5cff, scale: 1.05 },
    { pos: new THREE.Vector3(2.1, 2.6, -9.5), c1: 0xff7ae0, c2: 0x45e8ff, scale: 0.92 },
    { pos: new THREE.Vector3(-0.4, 3.0, -11.6), c1: 0x4dffcc, c2: 0x2684ff, scale: 1.22 },
    { pos: new THREE.Vector3(3.5, 1.4, -8.8), c1: 0xffbe5c, c2: 0xff5ca8, scale: 0.78 },
    { pos: new THREE.Vector3(-3.7, 1.6, -11.0), c1: 0x52f0ff, c2: 0x9b66ff, scale: 0.88 },
    { pos: new THREE.Vector3(0.9, 1.35, -13.4), c1: 0x61ffea, c2: 0x3b7bff, scale: 1.12 },
  ];

  const jellyfishList: JellyfishRig[] = [];

  jellySpecs.forEach((spec, idx) => {
    const jGroup = new THREE.Group();
    jGroup.position.copy(spec.pos);
    jGroup.scale.setScalar(spec.scale);

    const bellMat = trackMat(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: idx * 1.3 },
          uColorA: { value: new THREE.Color(spec.c1) },
          uColorB: { value: new THREE.Color(spec.c2) },
          uBoost: { value: 1.0 },
        },
        vertexShader: `
          uniform float uTime;
          uniform float uPhase;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          varying float vHeight;
          void main() {
            vHeight = position.y;
            vec3 p = position;
            float pulse = sin(uTime * 2.1 + uPhase);
            float rimFactor = smoothstep(0.38, -0.05, p.y);
            p.xz *= 1.0 + pulse * 0.16 * rimFactor;
            p.y *= 1.0 - pulse * 0.08;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vViewPos = -mv.xyz;
            vNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uColorA;
          uniform vec3 uColorB;
          uniform float uBoost;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          varying float vHeight;
          void main() {
            float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPos))), 2.1);
            vec3 col = mix(uColorB, uColorA, smoothstep(-0.05, 0.35, vHeight));
            float alpha = (0.22 + fresnel * 0.72) * uBoost;
            gl_FragColor = vec4(col * (0.9 + fresnel * 1.3) * uBoost, clamp(alpha, 0.0, 0.95));
          }
        `,
      })
    );

    const bell = new THREE.Mesh(jellyBellGeo, bellMat);
    jGroup.add(bell);

    const coreMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: spec.c1,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const coreGeo = trackGeo(new THREE.SphereGeometry(0.12, 10, 8));
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = 0.12;
    jGroup.add(core);

    const tentMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: spec.c2,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const tentacles: THREE.Mesh[] = [];
    for (let t = 0; t < 6; t++) {
      const a = (t / 6) * Math.PI * 2;
      const tent = new THREE.Mesh(jellyTentacleGeo, tentMat);
      tent.position.set(Math.cos(a) * 0.16, 0.02, Math.sin(a) * 0.16);
      jGroup.add(tent);
      tentacles.push(tent);
    }

    group.add(jGroup);
    jellyfishList.push({
      group: jGroup,
      bellMat,
      tentacles,
      basePos: spec.pos.clone(),
      phase: idx * 1.3,
      speed: 0.32 + idx * 0.06,
      driftRadius: 0.75 + (idx % 3) * 0.45,
    });
  });

  // =========================================================================
  // 4. GRACEFUL GIANT MANTA RAY (Vertex-Flapping Custom Shader)
  // =========================================================================
  const mantaGroup = new THREE.Group();
  const mantaMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormal;
        void main() {
          vUv = uv;
          vec3 p = position;
          float wingSpan = abs(p.x);
          float flap = sin(uTime * 2.3 - wingSpan * 1.45 - p.z * 0.55);
          p.y += flap * pow(wingSpan, 1.35) * 0.24;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        void main() {
          float wingDist = length(vUv - vec2(0.5, 0.5));
          vec3 dorsal = vec3(0.05, 0.18, 0.28);
          vec3 pattern = vec3(0.24, 0.78, 0.88);
          float spots = smoothstep(0.62, 0.78, sin(vUv.x * 26.0) * cos(vUv.y * 18.0));
          vec3 col = mix(dorsal, pattern, spots * 0.38 + smoothstep(0.32, 0.5, wingDist) * 0.28);
          float rim = 0.65 + 0.35 * abs(vNormal.y);
          gl_FragColor = vec4(col * rim, 1.0);
        }
      `,
    })
  );

  const mantaShape = new THREE.Shape();
  mantaShape.moveTo(0, 1.15);
  mantaShape.quadraticCurveTo(0.45, 0.85, 2.15, -0.05);
  mantaShape.quadraticCurveTo(0.85, -0.55, 0.22, -1.05);
  mantaShape.lineTo(0, -2.55);
  mantaShape.lineTo(-0.22, -1.05);
  mantaShape.quadraticCurveTo(-0.85, -0.55, -2.15, -0.05);
  mantaShape.quadraticCurveTo(-0.45, 0.85, 0, 1.15);

  const mantaGeo = trackGeo(new THREE.ShapeGeometry(mantaShape, 18));
  mantaGeo.rotateX(-Math.PI / 2);
  mantaGroup.add(new THREE.Mesh(mantaGeo, mantaMat));
  group.add(mantaGroup);

  // =========================================================================
  // 5. SCHOOL OF 45 SLEEK BIOLUMINESCENT LANTERNFISH (InstancedMesh)
  // =========================================================================
  const fishCount = 45;
  const fishGeo = trackGeo(createSculptedFishGeo());
  const fishMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x62ecff,
      emissive: 0x168ea8,
      emissiveIntensity: 0.78,
      metalness: 0.65,
      roughness: 0.22,
    })
  );
  const fishSchool = new THREE.InstancedMesh(fishGeo, fishMat, fishCount);
  group.add(fishSchool);

  const fishOffsets = Array.from({ length: fishCount }, () => ({
    offset: new THREE.Vector3(
      (Math.random() - 0.5) * 3.8,
      (Math.random() - 0.5) * 1.4,
      (Math.random() - 0.5) * 2.2
    ),
    phase: Math.random() * Math.PI * 2,
    scale: 0.65 + Math.random() * 0.75,
  }));
  const dummy = new THREE.Object3D();

  // =========================================================================
  // 6. RISING VENT BUBBLES & 600 BIOLUMINESCENT PLANKTON PARTICLES
  // =========================================================================
  const bubbleCount = 90;
  const bubbleGeo = trackGeo(new THREE.SphereGeometry(0.042, 8, 6));
  const bubbleMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x9cf7ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const bubblesInstanced = new THREE.InstancedMesh(bubbleGeo, bubbleMat, bubbleCount);
  group.add(bubblesInstanced);

  const bubbleMeta = Array.from({ length: bubbleCount }, (_, i) => {
    const vent = ventPositions[i % ventPositions.length];
    return {
      origin: vent.clone(),
      yOffset: Math.random() * 9,
      speed: 0.65 + Math.random() * 0.9,
      wobble: Math.random() * Math.PI * 2,
      scale: 0.35 + Math.random() * 1.1,
    };
  });

  const planktonCount = 600;
  const planktonPositions = new Float32Array(planktonCount * 3);
  const planktonSeeds = new Float32Array(planktonCount * 3);
  for (let i = 0; i < planktonCount; i++) {
    planktonPositions[i * 3] = (Math.random() - 0.5) * 26;
    planktonPositions[i * 3 + 1] = -3 + Math.random() * 13;
    planktonPositions[i * 3 + 2] = -4.6 - Math.random() * 20;

    planktonSeeds[i * 3] = Math.random() * Math.PI * 2;
    planktonSeeds[i * 3 + 1] = 0.5 + Math.random() * 1.5;
    planktonSeeds[i * 3 + 2] = Math.random();
  }
  const planktonGeo = trackGeo(new THREE.BufferGeometry());
  planktonGeo.setAttribute("position", new THREE.BufferAttribute(planktonPositions, 3));
  planktonGeo.setAttribute("aSeed", new THREE.BufferAttribute(planktonSeeds, 3));

  const planktonMat = trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uEventGlow: { value: 0 },
        uDarkBoost: { value: 0 },
      },
      vertexShader: `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uEventGlow;
        varying float vColorMix;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          float t = uTime * (0.28 + uEventGlow * 1.1) + aSeed.x;
          p.x += sin(t * aSeed.y) * (0.45 + uEventGlow * 1.3);
          p.y += mod(uTime * 0.14 * aSeed.y + aSeed.x, 12.0) - 6.0;
          p.z += cos(t * 0.7 * aSeed.y) * (0.35 + uEventGlow * 0.9);
          vColorMix = aSeed.z;
          vAlpha = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 2.2 + aSeed.x * 5.0));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (18.0 + uEventGlow * 28.0) * aSeed.y / max(1.0, -mv.z);
        }
      `,
      fragmentShader: `
        uniform float uEventGlow;
        uniform float uDarkBoost;
        varying float vColorMix;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float glow = pow(1.0 - d * 2.0, 2.0);
          vec3 c1 = vec3(0.28, 0.92, 1.0);
          vec3 c2 = vec3(0.75, 0.45, 1.0);
          vec3 c3 = vec3(1.0, 0.82, 0.36);
          vec3 col = mix(c1, mix(c2, c3, step(0.66, vColorMix)), smoothstep(0.3, 0.8, vColorMix));
          float intensity = 0.45 + uDarkBoost * 0.55 + uEventGlow * 1.2;
          gl_FragColor = vec4(col * intensity, glow * vAlpha);
        }
      `,
    })
  );
  group.add(new THREE.Points(planktonGeo, planktonMat));

  // =========================================================================
  // 7. THE RED BUTTON SURPRISE: SONAR RING + COLOSSAL ABYSSAL LEVIATHAN
  // Carefully positioned strictly outside the viewport glass (z <= -5.2)!
  // =========================================================================
  const sonarGeo = trackGeo(new THREE.TorusGeometry(1.4, 0.09, 14, 64));
  const sonarMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x45fff3,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);
  sonarRing.position.set(0, 1.85, -4.6);
  group.add(sonarRing);

  const sonarRing2 = new THREE.Mesh(sonarGeo, sonarMat.clone());
  trackMat(sonarRing2.material);
  sonarRing2.position.set(0, 1.85, -4.6);
  group.add(sonarRing2);

  const leviathanGroup = new THREE.Group();
  leviathanGroup.position.set(0, -18, -22);
  leviathanGroup.visible = false;
  group.add(leviathanGroup);

  const leviSkinMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 1 },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vPos;
        varying vec3 vViewPos;
        void main() {
          vPos = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPulse;
        varying vec3 vNormal;
        varying vec3 vPos;
        varying vec3 vViewPos;
        void main() {
          vec3 N = normalize(vNormal);
          vec3 V = normalize(vViewPos);
          float fresnel = pow(1.0 - abs(dot(N, V)), 2.2);

          vec3 baseSkin = vec3(0.03, 0.055, 0.13);
          float wave1 = sin(vPos.z * 3.8 - uTime * 5.2 + sin(vPos.x * 2.5)) * 0.5 + 0.5;
          float wave2 = sin(vPos.y * 5.0 + uTime * 3.6 - vPos.z * 2.2) * 0.5 + 0.5;
          float spots = smoothstep(0.62, 0.92, wave1 * 0.65 + wave2 * 0.35);

          vec3 cyanBio = vec3(0.12, 0.96, 1.0);
          vec3 violetBio = vec3(0.66, 0.24, 1.0);
          vec3 goldBio = vec3(1.0, 0.78, 0.25);

          vec3 bioColor = mix(cyanBio, violetBio, sin(uTime * 1.8 + vPos.z) * 0.5 + 0.5);
          bioColor = mix(bioColor, goldBio, smoothstep(0.75, 0.98, wave2));

          vec3 col = baseSkin + bioColor * (spots * 1.4 + fresnel * 1.15) * uPulse;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );

  // Colossal streamlined mantle / head (positioned behind eyes, facing +Z toward window)
  const mantleGeo = trackGeo(new THREE.SphereGeometry(1.75, 28, 22));
  mantleGeo.scale(1.18, 0.96, 2.25);
  const mantleMesh = new THREE.Mesh(mantleGeo, leviSkinMat);
  mantleMesh.position.set(0, 0.45, -1.9);
  leviathanGroup.add(mantleMesh);

  // Swept dorsal crown fins
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.quadraticCurveTo(1.9, 0.95, 3.1, -0.8);
  finShape.quadraticCurveTo(1.3, -1.45, 0, -2.3);
  finShape.closePath();
  const finGeo = trackGeo(new THREE.ShapeGeometry(finShape, 12));
  finGeo.rotateX(-Math.PI / 2);

  const rightFin = new THREE.Mesh(finGeo, leviSkinMat);
  rightFin.position.set(1.05, 0.7, -2.9);
  rightFin.rotation.z = -0.18;
  leviathanGroup.add(rightFin);

  const leftFin = new THREE.Mesh(finGeo, leviSkinMat);
  leftFin.scale.x = -1;
  leftFin.position.set(-1.05, 0.7, -2.9);
  leftFin.rotation.z = 0.18;
  leviathanGroup.add(leftFin);

  // Two colossal luminous golden-amber intelligent eyes peering directly into Suite 44!
  const eyeGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd562 }));
  const eyeRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff8c2b,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
    })
  );
  const pupilMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x05080f }));
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.46, 20, 16));
  const eyeHaloGeo = trackGeo(new THREE.SphereGeometry(0.56, 16, 14));
  const pupilGeo = trackGeo(new THREE.SphereGeometry(0.21, 12, 10));
  pupilGeo.scale(0.36, 1.38, 0.6);

  [-1.12, 1.12].forEach((ex) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(ex, 0.55, 0.85);
    eyeGroup.add(new THREE.Mesh(eyeGeo, eyeGlowMat));
    eyeGroup.add(new THREE.Mesh(eyeHaloGeo, eyeRingMat));

    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(ex * 0.06, 0, 0.37);
    eyeGroup.add(pupil);

    leviathanGroup.add(eyeGroup);
  });

  // 8 Smoothly-jointed radial tentacles curving gracefully downward & sideways (NEVER piercing glass!)
  const tentacleRigs: TentacleRig[] = [];
  const segCount = 8;
  const segLen = 0.58;
  const segGeoCache: THREE.CylinderGeometry[] = [];
  const jointGeoCache: THREE.SphereGeometry[] = [];

  for (let s = 0; s < segCount; s++) {
    const rTop = 0.25 * (1 - s / (segCount + 1));
    const rBot = 0.25 * (1 - (s + 1) / (segCount + 1));
    const g = trackGeo(new THREE.CylinderGeometry(rBot, rTop, segLen, 12));
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, segLen * 0.5);
    segGeoCache.push(g);
    jointGeoCache.push(trackGeo(new THREE.SphereGeometry(rTop * 1.01, 10, 8)));
  }

  const nodeGeo = trackGeo(new THREE.SphereGeometry(0.065, 8, 6));
  const nodeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x62fff6 }));

  for (let t = 0; t < 8; t++) {
    const angle = (t / 8) * Math.PI * 2;
    const isHero = t === 0 || t === 4;
    const root = new THREE.Group();
    // Place tentacles radiating outward around the lower crown, aimed outward & downward
    root.position.set(Math.cos(angle) * 1.15, Math.sin(angle) * 0.72 - 0.15, 0.95);
    root.rotation.y = Math.cos(angle) * 0.75;
    root.rotation.x = 0.38 - Math.sin(angle) * 0.35;
    leviathanGroup.add(root);

    const segments: THREE.Object3D[] = [];
    let parent: THREE.Object3D = root;

    for (let s = 0; s < segCount; s++) {
      const pivot = new THREE.Group();
      if (s > 0) {
        pivot.position.set(0, 0, segLen * 0.94);
      }
      pivot.add(new THREE.Mesh(jointGeoCache[s], leviSkinMat));
      pivot.add(new THREE.Mesh(segGeoCache[s], leviSkinMat));

      if (s % 2 === 1) {
        const node = new THREE.Mesh(nodeGeo, nodeMat);
        node.position.set(0, -0.13 * (1 - s / segCount), segLen * 0.5);
        pivot.add(node);
      }

      parent.add(pivot);
      segments.push(pivot);
      parent = pivot;
    }

    tentacleRigs.push({
      segments,
      baseAngle: angle,
      phase: t * 0.85,
      isHero,
    });
  }

  const leviLight = new THREE.PointLight(0x3af5ff, 0, 26, 1.35);
  leviLight.position.set(0, 0.5, 2.2);
  leviathanGroup.add(leviLight);

  // =========================================================================
  // ANIMATION LOOP
  // =========================================================================
  const update = (
    time: number,
    _dt: number,
    eventTime: number | null,
    eventDuration: number,
    lightsFactor: number
  ) => {
    const darkBoost = 1.0 - lightsFactor;
    const eventGlow =
      eventTime !== null
        ? Math.sin(Math.min(1, Math.max(0, eventTime / eventDuration)) * Math.PI)
        : 0;

    oceanBackdropMat.uniforms.uTime.value = time;
    oceanBackdropMat.uniforms.uEventGlow.value = eventGlow;
    oceanBackdropMat.uniforms.uDarkBoost.value = darkBoost;

    kelpMat.uniforms.uTime.value = time;
    planktonMat.uniforms.uTime.value = time;
    planktonMat.uniforms.uEventGlow.value = eventGlow;
    planktonMat.uniforms.uDarkBoost.value = darkBoost;

    trenchGlowLight.intensity = 7 + Math.sin(time * 1.3) * 1.5 + darkBoost * 5 + eventGlow * 14;
    eventWaterLight.intensity = eventGlow * 24;

    for (const a of anemoneMeshes) {
      const pulse = 1 + Math.sin(time * 2.2 + a.phase) * 0.16 + eventGlow * 0.35;
      a.mesh.scale.setScalar(a.baseScale * pulse);
    }

    for (const j of jellyfishList) {
      j.bellMat.uniforms.uTime.value = time;
      j.bellMat.uniforms.uBoost.value = 0.85 + darkBoost * 0.55 + eventGlow * 0.45;
      const t = time * j.speed + j.phase;
      j.group.position.x = j.basePos.x + Math.sin(t * 0.8) * j.driftRadius;
      j.group.position.y = j.basePos.y + Math.sin(t * 1.45) * 0.52;
      j.group.position.z = j.basePos.z + Math.cos(t * 0.65) * 0.6;
      j.group.rotation.z = Math.sin(t * 0.9) * 0.18;
      j.group.rotation.x = Math.cos(t * 0.7) * 0.12;

      j.tentacles.forEach((tent, idx) => {
        tent.rotation.x = Math.sin(time * 2.0 + j.phase + idx) * 0.24;
        tent.rotation.z = Math.cos(time * 1.6 + j.phase + idx * 0.7) * 0.2;
      });
    }

    mantaMat.uniforms.uTime.value = time;
    const mAngle = time * 0.18;
    const mx = Math.sin(mAngle) * 13.5;
    const mz = -15.0 + Math.cos(mAngle * 2) * 3.8;
    const my = 3.8 + Math.sin(mAngle * 1.5) * 1.3;
    mantaGroup.position.set(mx, my, mz);
    mantaGroup.lookAt(
      Math.sin(mAngle + 0.05) * 13.5,
      3.8 + Math.sin((mAngle + 0.05) * 1.5) * 1.3,
      -15.0 + Math.cos((mAngle + 0.05) * 2) * 3.8
    );
    mantaGroup.rotation.z += Math.sin(mAngle) * 0.18;

    const schoolT = time * 0.36;
    const leaderX = Math.sin(schoolT) * 7.8;
    const leaderY = 1.45 + Math.sin(schoolT * 1.7) * 1.05;
    const leaderZ = -10.2 + Math.cos(schoolT * 0.85) * 2.8;
    const nextLX = Math.sin(schoolT + 0.08) * 7.8;
    const nextLY = 1.45 + Math.sin((schoolT + 0.08) * 1.7) * 1.05;
    const nextLZ = -10.2 + Math.cos((schoolT + 0.08) * 0.85) * 2.8;

    for (let i = 0; i < fishCount; i++) {
      const f = fishOffsets[i];
      dummy.position.set(
        leaderX + f.offset.x + Math.sin(time * 2.2 + f.phase) * 0.25,
        leaderY + f.offset.y + Math.cos(time * 1.9 + f.phase) * 0.18,
        leaderZ + f.offset.z
      );
      dummy.lookAt(
        nextLX + f.offset.x,
        nextLY + f.offset.y,
        nextLZ + f.offset.z
      );
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      fishSchool.setMatrixAt(i, dummy.matrix);
    }
    fishSchool.instanceMatrix.needsUpdate = true;

    const bubbleSpeedMult = 1 + eventGlow * 2.4;
    for (let i = 0; i < bubbleCount; i++) {
      const b = bubbleMeta[i];
      const yCycle = (b.yOffset + time * b.speed * bubbleSpeedMult) % 9.5;
      dummy.position.set(
        b.origin.x + Math.sin(time * 2.4 + b.wobble + yCycle) * 0.28,
        b.origin.y + yCycle,
        b.origin.z + Math.cos(time * 1.9 + b.wobble) * 0.22
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(b.scale * (0.5 + yCycle * 0.09));
      dummy.updateMatrix();
      bubblesInstanced.setMatrixAt(i, dummy.matrix);
    }
    bubblesInstanced.instanceMatrix.needsUpdate = true;

    // RED BUTTON SURPRISE ANIMATION
    if (eventTime !== null && eventTime <= eventDuration) {
      const p = eventTime / eventDuration;

      if (p < 0.34) {
        const sp = p / 0.34;
        sonarRing.visible = true;
        sonarRing.scale.setScalar(0.5 + sp * 9.5);
        sonarRing.position.z = -4.6 - sp * 19;
        sonarMat.opacity = Math.sin(sp * Math.PI) * 0.9;
      } else {
        sonarRing.visible = false;
        sonarMat.opacity = 0;
      }

      if (p > 0.06 && p < 0.4) {
        const sp2 = (p - 0.06) / 0.34;
        sonarRing2.visible = true;
        sonarRing2.scale.setScalar(0.4 + sp2 * 8.0);
        sonarRing2.position.z = -4.6 - sp2 * 16;
        (sonarRing2.material as THREE.MeshBasicMaterial).opacity =
          Math.sin(sp2 * Math.PI) * 0.65;
      } else {
        sonarRing2.visible = false;
        (sonarRing2.material as THREE.MeshBasicMaterial).opacity = 0;
      }

      if (p >= 0.1) {
        leviathanGroup.visible = true;
        const lp = (p - 0.1) / 0.9;

        let ly: number;
        let lz: number;
        let lx: number;
        let yaw: number;
        let pitch: number;

        if (lp < 0.32) {
          const t = lp / 0.32;
          const ease = 1 - Math.pow(1 - t, 3);
          ly = -10.5 + ease * 12.25;
          lz = -22.0 + ease * 9.6; // Arrives at z = -12.4 (dramatic & strictly outside glass!)
          lx = -2.0 + ease * 2.0;
          yaw = 0.22 * (1 - ease);
          pitch = -0.3 * (1 - ease);
        } else if (lp < 0.68) {
          const t = (lp - 0.32) / 0.36;
          lx = Math.sin(t * Math.PI * 1.25) * 1.45;
          ly = 1.75 + Math.sin(t * Math.PI * 2.0) * 0.38;
          lz = -12.4 + Math.sin(t * Math.PI) * 1.5; // Closest z = -10.9 -> tentacle tips stay at z <= -5.8!
          yaw = -lx * 0.14;
          pitch = Math.sin(t * Math.PI) * 0.06;
        } else {
          const t = (lp - 0.68) / 0.32;
          const ease = t * t * (3 - 2 * t);
          lx = 0.4 + ease * 7.8;
          ly = 1.75 - ease * 11.5;
          lz = -12.4 - ease * 14.0;
          yaw = -0.15 - ease * 1.1;
          pitch = ease * 0.52;
        }

        leviathanGroup.position.set(lx, ly, lz);
        leviathanGroup.rotation.set(pitch, yaw, Math.sin(time * 1.2) * 0.07);

        leviSkinMat.uniforms.uTime.value = time;
        leviSkinMat.uniforms.uPulse.value = 0.85 + Math.sin(lp * Math.PI) * 1.05;
        leviLight.intensity = Math.sin(lp * Math.PI) * 34;

        for (const rig of tentacleRigs) {
          rig.segments.forEach((seg, sIdx) => {
            const waveSpeed = rig.isHero ? 3.0 : 2.2;
            const amp = rig.isHero ? 0.22 : 0.16;
            const sweepPhase = time * waveSpeed + rig.phase - sIdx * 0.45;
            // Splay outward smoothly as segments extend
            const curlOut = sIdx * 0.06;
            seg.rotation.y =
              Math.cos(rig.baseAngle) * curlOut +
              Math.sin(sweepPhase) * amp * (1 + sIdx * 0.05);
            seg.rotation.x =
              0.08 + Math.cos(sweepPhase * 0.85) * amp * 0.7;
          });
        }
      } else {
        leviathanGroup.visible = false;
        leviLight.intensity = 0;
      }
    } else {
      sonarRing.visible = false;
      sonarRing2.visible = false;
      leviathanGroup.visible = false;
      leviLight.intensity = 0;
    }
  };

  const dispose = () => {
    for (const d of disposables) {
      d.dispose();
    }
  };

  return { group, update, dispose };
}
