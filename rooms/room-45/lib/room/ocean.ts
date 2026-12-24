import * as THREE from "three";

export interface OceanWorld {
  group: THREE.Group;
  leviathanLight: THREE.PointLight;
  update: (elapsed: number, dt: number, surpriseTime: number | null) => void;
  dispose: () => void;
}

interface JellyfishRig {
  group: THREE.Group;
  bellMat: THREE.ShaderMaterial;
  tentacles: Array<{
    mesh: THREE.Mesh;
    baseGeo: Float32Array;
    phase: number;
  }>;
  anchor: THREE.Vector3;
  driftRadius: THREE.Vector3;
  speed: number;
  phase: number;
}

interface BubbleState {
  originX: number;
  originZ: number;
  baseY: number;
  y: number;
  maxY: number;
  speed: number;
  size: number;
  phase: number;
}

interface KelpRig {
  mesh: THREE.Mesh;
  basePositions: Float32Array;
  phase: number;
  height: number;
}

function createAbyssalDome(): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
} {
  const geo = new THREE.SphereGeometry(52, 32, 24);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uAlert: { value: 0 },
      uBio: { value: 0 },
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
      varying vec3 vWorldPos;
      uniform float uTime;
      uniform float uAlert;
      uniform float uBio;

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);

        vec3 abyssBottom = vec3(0.004, 0.016, 0.038);
        vec3 midPelagic  = vec3(0.014, 0.088, 0.175);
        vec3 upperWater  = vec3(0.038, 0.215, 0.345);

        vec3 col = mix(abyssBottom, midPelagic, smoothstep(0.18, 0.58, h));
        col = mix(col, upperWater, smoothstep(0.55, 0.96, h));

        // Subtle underwater caustic light curtains high above
        float wave1 = sin(dir.x * 9.0 + uTime * 0.45 + sin(dir.z * 5.0 + uTime * 0.25));
        float wave2 = cos(dir.z * 7.5 - uTime * 0.35 + dir.x * 4.0);
        float curtain = smoothstep(0.35, 1.0, (wave1 * 0.5 + wave2 * 0.5) * 0.5 + 0.5);
        col += vec3(0.03, 0.16, 0.23) * curtain * smoothstep(0.45, 0.92, h) * 0.55;

        // Subtle glowing horizon mist along the trench
        float trenchBand = exp(-pow((dir.y - 0.04) * 5.5, 2.0));
        col += vec3(0.015, 0.11, 0.16) * trenchBand * 0.5;

        // Red Button surprise reactions
        col += vec3(0.28, 0.04, 0.03) * uAlert * (0.35 + 0.65 * trenchBand);
        col += vec3(0.03, 0.24, 0.32) * uBio * (0.4 + 0.6 * curtain);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, material), material };
}

function createVolumetricBeam(
  length: number,
  radius: number,
  colorHex: number
): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const geo = new THREE.ConeGeometry(radius, length, 24, 1, true);
  geo.translate(0, -length / 2, 0);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 0.16 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;

      void main() {
        float edge = pow(abs(dot(vNormalView, vViewDir)), 1.6);
        float verticalFade = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
        float shimmer = 0.86 + 0.14 * sin(vUv.y * 10.0 - uTime * 1.4 + vUv.x * 6.28);
        float alpha = edge * verticalFade * shimmer * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, material), material };
}

function createJellyfish(
  bellColor: number,
  rimColor: number,
  scale: number,
  anchor: THREE.Vector3,
  driftRadius: THREE.Vector3,
  speed: number,
  phase: number
): JellyfishRig {
  const group = new THREE.Group();
  group.scale.setScalar(scale);

  // Smooth sculpted umbrella bell using LatheGeometry
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const angle = t * Math.PI * 0.62;
    const r = Math.sin(angle) * (0.48 + 0.08 * Math.sin(t * Math.PI * 3));
    const y = Math.cos(angle) * 0.42;
    pts.push(new THREE.Vector2(Math.max(0.002, r), y));
  }
  const bellGeo = new THREE.LatheGeometry(pts, 24);
  const bellMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
      uCoreColor: { value: new THREE.Color(bellColor) },
      uRimColor: { value: new THREE.Color(rimColor) },
      uBoost: { value: 1.0 },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uPhase;
      varying vec3 vNormalV;
      varying vec3 vViewV;
      varying float vHeight;

      void main() {
        vec3 pos = position;
        float pulse = sin(uTime * 2.1 + uPhase);
        float rimFactor = smoothstep(0.32, -0.15, pos.y);
        pos.xz *= 1.0 + pulse * 0.16 * rimFactor;
        pos.y += pulse * 0.04 * (1.0 - rimFactor);

        vHeight = clamp((pos.y + 0.15) / 0.6, 0.0, 1.0);
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewV = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform float uBoost;
      varying vec3 vNormalV;
      varying vec3 vViewV;
      varying float vHeight;

      void main() {
        float fresnel = pow(1.0 - abs(dot(vNormalV, vViewV)), 2.0);
        vec3 col = mix(uCoreColor, uRimColor, fresnel * 0.85);
        float alpha = (0.28 + fresnel * 0.68) * (0.55 + 0.45 * vHeight) * uBoost;
        gl_FragColor = vec4(col * (0.8 + 0.55 * fresnel) * uBoost, clamp(alpha, 0.0, 0.95));
      }
    `,
  });
  const bellMesh = new THREE.Mesh(bellGeo, bellMat);
  group.add(bellMesh);

  // Glowing inner gonad core
  const coreMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 12, 10),
    new THREE.MeshBasicMaterial({
      color: rimColor,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  coreMesh.position.y = 0.14;
  group.add(coreMesh);

  // 6 flowing ribbon tentacles
  const tentacles: JellyfishRig["tentacles"] = [];
  const tentacleMat = new THREE.MeshBasicMaterial({
    color: rimColor,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const radial = 0.12 + (i % 2) * 0.14;
    const len = 1.15 + (i % 3) * 0.35;
    const tGeo = new THREE.PlaneGeometry(0.032, len, 1, 12);
    tGeo.translate(0, -len / 2, 0);
    const tMesh = new THREE.Mesh(tGeo, tentacleMat);
    tMesh.position.set(Math.cos(a) * radial, 0.02, Math.sin(a) * radial);
    tMesh.rotation.y = a;
    group.add(tMesh);

    const posAttr = tGeo.attributes.position as THREE.BufferAttribute;
    tentacles.push({
      mesh: tMesh,
      baseGeo: new Float32Array(posAttr.array),
      phase: phase + i * 0.95,
    });
  }

  return {
    group,
    bellMat,
    tentacles,
    anchor,
    driftRadius,
    speed,
    phase,
  };
}

function createMantaRay(): {
  group: THREE.Group;
  wingGeo: THREE.BufferGeometry;
  baseWingPos: Float32Array;
} {
  const group = new THREE.Group();

  // Diamond-shaped sculpted manta body & pectoral wings
  const wingGeo = new THREE.PlaneGeometry(4.4, 2.2, 24, 10);
  wingGeo.rotateX(-Math.PI / 2);
  const pos = wingGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i); // -2.2 .. +2.2
    const z = pos.getZ(i); // -1.1 .. +1.1 (nose at -Z, tail at +Z)
    const nx = Math.abs(x) / 2.2;
    const nz = z / 1.1;

    // Taper wing chord sharply toward wingtips
    const maxChord = Math.max(0.06, 1.0 - Math.pow(nx, 0.9));
    const sweptZ = z * maxChord + nx * 0.55;
    const thickness = Math.exp(-(nx * nx * 5.0 + nz * nz * 2.5)) * 0.24;

    pos.setZ(i, sweptZ);
    pos.setY(i, thickness);
  }
  wingGeo.computeVertexNormals();
  const baseWingPos = new Float32Array(pos.array);

  const mantaMat = new THREE.MeshStandardMaterial({
    color: 0x0b2a42,
    emissive: 0x0f5e7a,
    emissiveIntensity: 0.42,
    roughness: 0.38,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  const wingMesh = new THREE.Mesh(wingGeo, mantaMat);
  group.add(wingMesh);

  // Graceful trailing whip tail
  const tailGeo = new THREE.ConeGeometry(0.045, 2.2, 8);
  tailGeo.rotateX(Math.PI / 2);
  tailGeo.translate(0, 0.02, 2.0);
  group.add(new THREE.Mesh(tailGeo, mantaMat));

  // Subtle glowing bioluminescent dorsal edge markings
  const markMat = new THREE.MeshBasicMaterial({
    color: 0x62e8f5,
    transparent: true,
    opacity: 0.65,
  });
  for (const side of [-1, 1]) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), markMat);
    dot.position.set(side * 0.35, 0.12, -0.45);
    group.add(dot);
  }

  return { group, wingGeo, baseWingPos };
}

function createLanternfishGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.18, 0);
  shape.quadraticCurveTo(0.08, 0.065, -0.08, 0.022);
  shape.lineTo(-0.18, 0.075);
  shape.lineTo(-0.14, 0);
  shape.lineTo(-0.18, -0.075);
  shape.lineTo(-0.08, -0.022);
  shape.quadraticCurveTo(0.08, -0.065, 0.18, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  geo.center();
  // Orient nose along +Z for easy lookAt alignment
  geo.rotateY(-Math.PI / 2);
  return geo;
}

interface LeviathanRig {
  root: THREE.Group;
  segments: THREE.Group[];
  leftFin: THREE.Group;
  rightFin: THREE.Group;
  fluke: THREE.Group;
  dorsalRibbon: THREE.Mesh;
  bioMats: THREE.MeshBasicMaterial[];
}

/**
 * Sculpted 16-meter articulated Bioluminescent Abyssal Whale-Leviathan.
 * Emerges from the deep canyon when the guest presses the Red Button!
 */
function createLeviathan(
  skinTex: THREE.Texture,
  emissiveTex: THREE.Texture
): LeviathanRig {
  const root = new THREE.Group();
  root.visible = false;

  const bodyMat = new THREE.MeshStandardMaterial({
    map: skinTex,
    emissiveMap: emissiveTex,
    emissive: new THREE.Color(0x6cf4ff),
    emissiveIntensity: 1.05,
    roughness: 0.42,
    metalness: 0.14,
  });

  const bellyMat = new THREE.MeshStandardMaterial({
    color: 0x0d364d,
    emissive: 0x1aa4c4,
    emissiveIntensity: 0.52,
    roughness: 0.48,
    metalness: 0.1,
  });

  const cyanGlowMat = new THREE.MeshBasicMaterial({
    color: 0x5ef7ff,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const goldGlowMat = new THREE.MeshBasicMaterial({
    color: 0xffd275,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const finMat = new THREE.MeshStandardMaterial({
    color: 0x0a2e45,
    emissiveMap: emissiveTex,
    emissive: new THREE.Color(0x36dcff),
    emissiveIntensity: 0.85,
    roughness: 0.34,
    metalness: 0.12,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
  });

  // 13 sleek hydrodynamically tapered whale-leviathan segments (noble brow -> long sinuous tail)
  const radii = [
    [0.62, 0.54, 1.55],
    [1.04, 0.9, 1.58],
    [1.24, 1.06, 1.5],
    [1.2, 1.02, 1.44],
    [1.06, 0.92, 1.38],
    [0.9, 0.78, 1.3],
    [0.74, 0.65, 1.26],
    [0.58, 0.52, 1.22],
    [0.44, 0.4, 1.18],
    [0.33, 0.31, 1.12],
    [0.24, 0.23, 1.06],
    [0.16, 0.15, 1.0],
    [0.11, 0.11, 0.9],
  ];

  const segments: THREE.Group[] = [];
  const sphereGeo = new THREE.SphereGeometry(1, 22, 16);
  const photophoreGeo = new THREE.SphereGeometry(0.052, 8, 8);

  for (let i = 0; i < radii.length; i++) {
    const seg = new THREE.Group();
    const [rx, ry, rz] = radii[i];
    const body = new THREE.Mesh(sphereGeo, bodyMat);
    body.scale.set(rx, ry, rz);
    seg.add(body);

    // Sculpted ventral throat pleats along belly
    if (i < 9) {
      const belly = new THREE.Mesh(sphereGeo, bellyMat);
      belly.scale.set(rx * 0.76, ry * 0.38, rz * 0.88);
      belly.position.y = -ry * 0.54;
      seg.add(belly);
    }

    // Delicate luminous constellation photophores along flanks & dorsal crest
    if (i >= 1 && i <= 11) {
      for (const side of [-1, 1]) {
        const node = new THREE.Mesh(
          photophoreGeo,
          i % 3 === 0 ? goldGlowMat : cyanGlowMat
        );
        node.position.set(side * rx * 0.96, ry * 0.12, 0);
        seg.add(node);

        if (i <= 7) {
          const lowerNode = new THREE.Mesh(photophoreGeo, cyanGlowMat);
          lowerNode.scale.setScalar(0.6);
          lowerNode.position.set(side * rx * 0.86, -ry * 0.24, 0.25);
          seg.add(lowerNode);
        }
      }

      const crest = new THREE.Mesh(photophoreGeo, goldGlowMat);
      crest.scale.set(0.45, 1.5, 2.4);
      crest.position.set(0, ry * 0.98, 0);
      seg.add(crest);
    }

    // Noble ancient recessed amber-gold eyes & luminous crown whiskers on head segment
    if (i === 0) {
      for (const side of [-1, 1]) {
        // Subtle brow ridge
        const brow = new THREE.Mesh(sphereGeo, bodyMat);
        brow.scale.set(0.24, 0.11, 0.42);
        brow.position.set(side * 0.46, 0.19, 0.15);
        seg.add(brow);

        // Recessed luminous deep-sea golden eye (no cartoon white sclera!)
        const eyeCore = new THREE.Mesh(
          new THREE.SphereGeometry(0.088, 14, 12),
          new THREE.MeshStandardMaterial({
            color: 0xffb845,
            emissive: 0xffaa2b,
            emissiveIntensity: 2.2,
            roughness: 0.12,
          })
        );
        eyeCore.scale.set(0.65, 0.72, 1.15);
        eyeCore.position.set(side * 0.56, 0.06, 0.26);
        seg.add(eyeCore);

        const eyeSlit = new THREE.Mesh(
          new THREE.SphereGeometry(0.048, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0x05101a })
        );
        eyeSlit.scale.set(0.55, 0.85, 0.55);
        eyeSlit.position.set(side * 0.605, 0.06, 0.28);
        seg.add(eyeSlit);

        // Swept bioluminescent sensory filaments streaming back from brow
        const whiskerCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.38, -0.06, 0.98),
          new THREE.Vector3(side * 0.95, -0.18, 0.15),
          new THREE.Vector3(side * 1.4, -0.04, -1.35),
          new THREE.Vector3(side * 1.18, 0.25, -2.9),
        ]);
        const whiskerGeo = new THREE.TubeGeometry(whiskerCurve, 20, 0.022, 6, false);
        seg.add(new THREE.Mesh(whiskerGeo, cyanGlowMat));
      }
    }

    root.add(seg);
    segments.push(seg);
  }

  // Sweeping graceful wing-like pectoral fins attached to segment 2
  const buildFin = (side: number): THREE.Group => {
    const finGroup = new THREE.Group();
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.55);
    shape.quadraticCurveTo(1.6, 0.45, 3.6, -0.95);
    shape.quadraticCurveTo(2.4, -1.35, 0.8, -0.65);
    shape.lineTo(0, -0.55);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    geo.rotateX(Math.PI / 2);
    if (side < 0) {
      geo.scale(-1, 1, 1);
    }
    const mesh = new THREE.Mesh(geo, finMat);
    finGroup.add(mesh);

    // Glowing leading-edge vein along fin
    const vein = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.01, 3.5, 8),
      cyanGlowMat
    );
    vein.rotation.z = side * -1.32;
    vein.rotation.y = side * -0.35;
    vein.position.set(side * 1.65, 0.02, -0.22);
    finGroup.add(vein);

    finGroup.position.set(side * 1.05, -0.15, 0.1);
    return finGroup;
  };

  const leftFin = buildFin(-1);
  const rightFin = buildFin(1);
  segments[2].add(leftFin);
  segments[2].add(rightFin);

  // Broad graceful horizontal tail fluke attached to final segment
  const fluke = new THREE.Group();
  const flukeShape = new THREE.Shape();
  flukeShape.moveTo(0, 0.3);
  flukeShape.quadraticCurveTo(1.2, 0.1, 2.35, -0.85);
  flukeShape.quadraticCurveTo(1.1, -0.65, 0, -0.22);
  flukeShape.quadraticCurveTo(-1.1, -0.65, -2.35, -0.85);
  flukeShape.quadraticCurveTo(-1.2, 0.1, 0, 0.3);

  const flukeGeo = new THREE.ExtrudeGeometry(flukeShape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  flukeGeo.rotateX(Math.PI / 2);
  fluke.add(new THREE.Mesh(flukeGeo, finMat));
  segments[segments.length - 1].add(fluke);

  // Flowing dorsal veil fin
  const dorsalGeo = new THREE.PlaneGeometry(0.05, 5.2, 1, 14);
  dorsalGeo.rotateZ(Math.PI / 2);
  dorsalGeo.rotateY(Math.PI / 2);
  const dorsalRibbon = new THREE.Mesh(
    dorsalGeo,
    new THREE.MeshBasicMaterial({
      color: 0x4ae8ff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  dorsalRibbon.position.set(0, 1.35, -0.6);
  segments[3].add(dorsalRibbon);

  return {
    root,
    segments,
    leftFin,
    rightFin,
    fluke,
    dorsalRibbon,
    bioMats: [cyanGlowMat, goldGlowMat],
  };
}

export function createOceanWorld(
  leviathanSkin: THREE.Texture,
  leviathanEmissive: THREE.Texture
): OceanWorld {
  const group = new THREE.Group();

  // 1. Deep Abyssal Backdrop Dome
  const dome = createAbyssalDome();
  group.add(dome.mesh);

  // 2. Sculpted Volcanic Basalt Trench & Hydrothermal Vents
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x071522,
    roughness: 0.94,
    metalness: 0.06,
  });
  const ventGlowMat = new THREE.MeshStandardMaterial({
    color: 0x162430,
    emissive: 0xff6a2a,
    emissiveIntensity: 1.45,
    roughness: 0.72,
  });

  // Trench floor plane outside the suite
  const seabedGeo = new THREE.PlaneGeometry(76, 56, 36, 28);
  seabedGeo.rotateX(-Math.PI / 2);
  const sbPos = seabedGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sbPos.count; i++) {
    const x = sbPos.getX(i);
    const z = sbPos.getZ(i);
    // Deep canyon trough straight ahead, raised dramatic cliffs on flanks
    const canyonWall = Math.pow(Math.abs(x) / 20, 1.7) * 5.2;
    const ripple =
      Math.sin(x * 0.32 + z * 0.21) * 0.85 +
      Math.cos(x * 0.65 - z * 0.45) * 0.42;
    sbPos.setY(i, -4.6 + canyonWall + ripple);
  }
  seabedGeo.computeVertexNormals();
  const seabed = new THREE.Mesh(seabedGeo, rockMat);
  seabed.position.set(-4, 0, -24);
  group.add(seabed);

  // Sculpted basalt spires framing both the panoramic oculus and the West porthole
  const spireSpecs: Array<[number, number, number, number, number]> = [
    [-7.8, -2.0, -9.8, 2.2, 7.6],
    [8.2, -2.2, -10.4, 2.4, 8.2],
    [-11.5, -1.6, -16.8, 3.4, 11.4],
    [12.2, -1.8, -17.5, 3.6, 12.2],
    [-2.8, -3.4, -14.2, 1.9, 4.8],
    [4.4, -3.6, -15.6, 2.1, 5.2],
    // Outside West bedside porthole (-X)
    [-9.4, -1.8, -3.2, 1.8, 6.2],
    [-11.2, -2.2, 1.4, 2.3, 7.4],
  ];
  for (const [x, y, z, r, h] of spireSpecs) {
    const spireGeo = new THREE.ConeGeometry(r, h, 7, 3);
    const sp = spireGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const vx = sp.getX(i);
      const vy = sp.getY(i);
      const vz = sp.getZ(i);
      const jitter = 0.82 + 0.34 * Math.sin(vx * 3.1 + vy * 1.9 + vz * 2.7);
      sp.setX(i, vx * jitter);
      sp.setZ(i, vz * jitter);
    }
    spireGeo.computeVertexNormals();
    const spire = new THREE.Mesh(spireGeo, rockMat);
    spire.position.set(x, y, z);
    group.add(spire);
  }

  // 4 Sculpted Volcanic Hydrothermal Chimneys (jagged basalt vents + recessed magma core)
  const ventCoords: Array<[number, number, number]> = [
    [-3.4, -2.8, -9.2],
    [2.9, -3.0, -10.4],
    [-0.6, -3.4, -13.2],
    [-8.2, -2.4, -2.7], // visible through West bedside porthole!
  ];
  const ventLight = new THREE.PointLight(0xff7738, 5.5, 16, 1.7);
  ventLight.position.set(-0.5, -1.8, -10.5);
  group.add(ventLight);

  for (const [vx, vy, vz] of ventCoords) {
    const chimGeo = new THREE.CylinderGeometry(0.32, 0.85, 2.5, 9, 4);
    const cp = chimGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cp.count; i++) {
      const cx = cp.getX(i);
      const cy = cp.getY(i);
      const cz = cp.getZ(i);
      const jag = 0.82 + 0.34 * Math.sin(cx * 5.2 + cy * 3.1 + cz * 4.7);
      cp.setX(i, cx * jag);
      cp.setZ(i, cz * jag);
    }
    chimGeo.computeVertexNormals();
    const chimney = new THREE.Mesh(chimGeo, rockMat);
    chimney.position.set(vx, vy, vz);
    group.add(chimney);

    // Recessed glowing volcanic mineral fissure inside the crater mouth
    const fissure = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.2, 0),
      ventGlowMat
    );
    fissure.scale.set(1.1, 0.45, 1.1);
    fissure.position.set(vx, vy + 1.16, vz);
    group.add(fissure);
  }

  // 3. Instanced Rising Hydrothermal Bubbles (130 bubbles, 1 draw call)
  const bubbleCount = 130;
  const bubbleGeo = new THREE.SphereGeometry(1, 8, 6);
  const bubbleMat = new THREE.MeshBasicMaterial({
    color: 0x9ceeff,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const bubbleMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, bubbleCount);
  const bubbles: BubbleState[] = [];
  for (let i = 0; i < bubbleCount; i++) {
    const [vx, vy, vz] = ventCoords[i % ventCoords.length];
    const maxY = vy + 7.5 + (i % 7) * 0.7;
    bubbles.push({
      originX: vx + (Math.random() - 0.5) * 0.45,
      originZ: vz + (Math.random() - 0.5) * 0.45,
      baseY: vy + 1.2,
      y: vy + 1.2 + Math.random() * (maxY - vy - 1.2),
      maxY,
      speed: 0.65 + Math.random() * 1.1,
      size: 0.032 + Math.random() * 0.055,
      phase: Math.random() * Math.PI * 2,
    });
  }
  group.add(bubbleMesh);

  // 4. Exterior Hull Volumetric Searchlight Shafts
  const beamLeft = createVolumetricBeam(19, 3.8, 0x3ecae0);
  beamLeft.mesh.position.set(-4.2, 5.4, -5.2);
  beamLeft.mesh.rotation.set(0.55, 0, -0.28);
  group.add(beamLeft.mesh);

  const beamRight = createVolumetricBeam(19, 3.8, 0x3ecae0);
  beamRight.mesh.position.set(4.2, 5.4, -5.2);
  beamRight.mesh.rotation.set(0.55, 0, 0.28);
  group.add(beamRight.mesh);

  // 5. Swaying Deep-Sea Kelp / Abyssal Fronds
  const kelpRigs: KelpRig[] = [];
  const kelpMat = new THREE.MeshStandardMaterial({
    color: 0x0d3b46,
    emissive: 0x1893a6,
    emissiveIntensity: 0.45,
    roughness: 0.6,
    side: THREE.DoubleSide,
  });
  const kelpSpots: Array<[number, number, number, number]> = [
    [-4.6, -2.5, -7.8, 4.2],
    [-3.9, -2.6, -8.3, 3.6],
    [4.5, -2.5, -8.1, 4.4],
    [3.8, -2.7, -8.6, 3.5],
    [-2.0, -2.9, -8.8, 3.2],
    [1.8, -2.9, -9.0, 3.1],
    [-7.4, -2.1, -2.5, 3.7],
    [-7.9, -2.2, -1.4, 3.2],
  ];
  for (let i = 0; i < kelpSpots.length; i++) {
    const [kx, ky, kz, kh] = kelpSpots[i];
    const kGeo = new THREE.PlaneGeometry(0.32, kh, 1, 14);
    kGeo.translate(0, kh / 2, 0);
    const kp = kGeo.attributes.position as THREE.BufferAttribute;
    // Taper width near tip
    for (let v = 0; v < kp.count; v++) {
      const hFrac = kp.getY(v) / kh;
      kp.setX(v, kp.getX(v) * (1.0 - hFrac * 0.68));
    }
    const mesh = new THREE.Mesh(kGeo, kelpMat);
    mesh.position.set(kx, ky, kz);
    mesh.rotation.y = i * 0.7;
    group.add(mesh);
    kelpRigs.push({
      mesh,
      basePositions: new Float32Array(kp.array),
      phase: i * 1.15,
      height: kh,
    });
  }

  // 6. Bioluminescent Marine Snow & Plankton Particle Field (680 particles)
  const particleCount = 680;
  const pPositions = new Float32Array(particleCount * 3);
  const pSeeds = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    // Concentrate particles across both North panoramic view (-Z) and West porthole (-X)
    if (i < 520) {
      pPositions[i * 3] = (Math.random() - 0.5) * 24;
      pPositions[i * 3 + 1] = -2.2 + Math.random() * 9.5;
      pPositions[i * 3 + 2] = -5.2 - Math.random() * 19;
    } else {
      pPositions[i * 3] = -5.2 - Math.random() * 12;
      pPositions[i * 3 + 1] = -1.5 + Math.random() * 7.5;
      pPositions[i * 3 + 2] = -5.5 + Math.random() * 8.5;
    }
    pSeeds[i * 3] = Math.random() * Math.PI * 2;
    pSeeds[i * 3 + 1] = 0.4 + Math.random() * 1.3;
    pSeeds[i * 3 + 2] = Math.random();
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(pPositions, 3));
  pGeo.setAttribute("aSeed", new THREE.BufferAttribute(pSeeds, 3));

  const planktonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSurge: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      uniform float uSurge;
      uniform float uPixelRatio;
      varying float vTwinkle;
      varying float vHue;

      void main() {
        vec3 p = position;
        float t = uTime * (0.42 + uSurge * 1.1) + aSeed.x;
        p.x += sin(t * aSeed.y) * (0.45 + uSurge * 1.35);
        p.y += cos(t * 0.7 * aSeed.y) * 0.35 + mod(uTime * (0.14 + uSurge * 0.75) + aSeed.x, 4.5) - 2.25;
        p.z += sin(t * 0.55 + aSeed.z * 6.28) * (0.35 + uSurge * 0.9);

        vTwinkle = 0.45 + 0.55 * sin(uTime * (2.0 + uSurge * 4.5) + aSeed.x * 3.0);
        vHue = aSeed.z;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float size = (22.0 + aSeed.y * 20.0 + uSurge * 28.0) * uPixelRatio;
        gl_PointSize = clamp(size / max(1.0, -mvPos.z), 1.5, 16.0);
      }
    `,
    fragmentShader: `
      uniform float uSurge;
      varying float vTwinkle;
      varying float vHue;

      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        if (d > 0.5) discard;
        float glow = pow(1.0 - d * 2.0, 2.1);

        vec3 calmCol = mix(vec3(0.32, 0.85, 0.96), vec3(0.66, 0.95, 1.0), vHue);
        vec3 surgeCol = mix(vec3(0.24, 0.98, 1.0), vec3(1.0, 0.82, 0.44), step(0.62, vHue));
        vec3 col = mix(calmCol, surgeCol, uSurge);
        float alpha = glow * vTwinkle * (0.58 + uSurge * 0.42);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const planktonPoints = new THREE.Points(pGeo, planktonMat);
  group.add(planktonPoints);

  // 7. Five Pulsing Bioluminescent Jellyfish (3 panoramic, 2 bedside porthole)
  const jellyfish: JellyfishRig[] = [
    createJellyfish(
      0x1fa6cc,
      0x68f6ff,
      1.05,
      new THREE.Vector3(-2.3, 2.3, -8.2),
      new THREE.Vector3(1.4, 0.65, 1.1),
      0.28,
      0.2
    ),
    createJellyfish(
      0x6e4cc9,
      0xd09cff,
      0.85,
      new THREE.Vector3(2.4, 2.8, -9.8),
      new THREE.Vector3(1.6, 0.7, 1.2),
      0.24,
      2.1
    ),
    createJellyfish(
      0x17b09d,
      0x7effdf,
      0.72,
      new THREE.Vector3(0.4, 1.6, -12.6),
      new THREE.Vector3(2.1, 0.8, 1.4),
      0.21,
      4.0
    ),
    // Outside West bedside porthole
    createJellyfish(
      0x2299d4,
      0x7ceeff,
      0.82,
      new THREE.Vector3(-7.4, 2.25, -2.0),
      new THREE.Vector3(0.9, 0.5, 1.3),
      0.27,
      1.2
    ),
    createJellyfish(
      0x7b46b8,
      0xe0a2ff,
      0.66,
      new THREE.Vector3(-9.2, 2.8, -0.8),
      new THREE.Vector3(1.1, 0.55, 1.4),
      0.23,
      3.5
    ),
  ];
  for (const j of jellyfish) {
    group.add(j.group);
  }

  // 8. School of 36 Shimmering Lanternfish (InstancedMesh)
  const fishCount = 36;
  const fishGeo = createLanternfishGeometry();
  const fishMat = new THREE.MeshStandardMaterial({
    color: 0x5dcce8,
    emissive: 0x2ca8cc,
    emissiveIntensity: 0.75,
    roughness: 0.25,
    metalness: 0.6,
  });
  const fishMesh = new THREE.InstancedMesh(fishGeo, fishMat, fishCount);
  const fishOffsets = Array.from({ length: fishCount }, (_, i) => ({
    offsetT: (i / fishCount) * 0.95,
    spreadX: ((i * 73) % 19 - 9) * 0.14,
    spreadY: ((i * 41) % 13 - 6) * 0.12,
    spreadZ: ((i * 29) % 11 - 5) * 0.15,
    scale: 0.75 + ((i * 17) % 10) * 0.06,
  }));
  group.add(fishMesh);

  // 9. Gliding Abyssal Manta Ray
  const manta = createMantaRay();
  group.add(manta.group);

  // 10. Expanding Acoustic Sonar Pulse Ring (Red Button Stage 1)
  const sonarGeo = new THREE.RingGeometry(0.75, 1.0, 48);
  const sonarMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(0x52f2ff) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uOpacity;
      uniform vec3 uColor;
      void main() {
        float ring = smoothstep(0.0, 0.5, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
        gl_FragColor = vec4(uColor, ring * uOpacity);
      }
    `,
  });
  const sonarMesh = new THREE.Mesh(sonarGeo, sonarMat);
  sonarMesh.position.set(0, 1.95, -4.6);
  sonarMesh.visible = false;
  group.add(sonarMesh);

  // Second trailing sonar ring
  const sonarMesh2 = new THREE.Mesh(sonarGeo, sonarMat.clone());
  sonarMesh2.position.set(0, 1.95, -4.6);
  sonarMesh2.visible = false;
  group.add(sonarMesh2);

  // 11. THE LEVIATHAN & its dynamic cyan-gold bioluminescent light!
  const leviathan = createLeviathan(leviathanSkin, leviathanEmissive);
  group.add(leviathan.root);

  const leviathanLight = new THREE.PointLight(0x4bf4ff, 0, 26, 1.5);
  leviathanLight.position.set(0, 2.2, -7.5);
  group.add(leviathanLight);

  // Ocean ambient underwater fill light so outside ridges & creatures gleam
  const oceanFill = new THREE.DirectionalLight(0x3ba8cc, 1.25);
  oceanFill.position.set(2, 14, -4);
  group.add(oceanFill);

  // Smooth grand 3D spline path framing the entire sweeping Leviathan silhouette through the oculus
  const leviathanPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-24, 0.5, -21),
    new THREE.Vector3(-13, 1.5, -13.5),
    new THREE.Vector3(-4.8, 2.2, -9.2),
    new THREE.Vector3(0.4, 2.05, -8.7), // frames full majestic head, wings & constellation flanks!
    new THREE.Vector3(6.2, 2.35, -9.6),
    new THREE.Vector3(14.5, 3.1, -14.5),
    new THREE.Vector3(25, 3.8, -22),
  ]);

  const dummy = new THREE.Object3D();
  const tmpPos = new THREE.Vector3();
  const tmpNext = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const baseBeamColor = new THREE.Color(0x3ecae0);
  const alertBeamColor = new THREE.Color(0xff4c3b);
  const bioBeamColor = new THREE.Color(0x4efaff);
  const workColor = new THREE.Color();

  const update = (elapsed: number, dt: number, surpriseTime: number | null) => {
    const safeDt = Math.min(dt, 0.05);

    // Surprise choreography intensities (total duration = 11.0s)
    let alertIntensity = 0;
    let bioIntensity = 0;
    let planktonSurge = 0;

    if (surpriseTime !== null) {
      // Stage 1: Red-amber sonar alert (0.0s -> 2.8s)
      if (surpriseTime < 2.8) {
        alertIntensity =
          Math.sin((surpriseTime / 2.8) * Math.PI) *
          (0.65 + 0.35 * Math.sin(surpriseTime * 14));
      }
      // Stage 2 & 3: Bioluminescent surge + Leviathan passage (1.6s -> 10.6s)
      if (surpriseTime >= 1.5 && surpriseTime <= 10.8) {
        const u = (surpriseTime - 1.5) / 9.3;
        bioIntensity = Math.sin(u * Math.PI);
        planktonSurge = Math.pow(bioIntensity, 0.75);
      }

      // Sonar ring 1 (0.18s -> 2.8s)
      if (surpriseTime >= 0.18 && surpriseTime <= 2.9) {
        const p = (surpriseTime - 0.18) / 2.72;
        sonarMesh.visible = true;
        sonarMesh.position.z = -4.6 - p * 18.0;
        const s = 1.0 + p * 14.0;
        sonarMesh.scale.set(s, s, 1);
        sonarMat.uniforms.uOpacity.value = (1.0 - p) * 0.85;
      } else {
        sonarMesh.visible = false;
      }

      // Sonar ring 2 (1.55s -> 3.9s)
      const mat2 = sonarMesh2.material as THREE.ShaderMaterial;
      if (surpriseTime >= 1.55 && surpriseTime <= 3.95) {
        const p = (surpriseTime - 1.55) / 2.4;
        sonarMesh2.visible = true;
        sonarMesh2.position.z = -4.6 - p * 15.0;
        const s = 1.0 + p * 12.0;
        sonarMesh2.scale.set(s, s, 1);
        mat2.uniforms.uOpacity.value = (1.0 - p) * 0.55;
      } else {
        sonarMesh2.visible = false;
      }

      // Animate THE LEVIATHAN along its grand sweeping path (2.0s -> 10.4s)
      if (surpriseTime >= 1.9 && surpriseTime <= 10.5) {
        leviathan.root.visible = true;
        const u = (surpriseTime - 1.9) / 8.6;
        // Ease slightly so it lingers majestically right in front of the panoramic dome
        const eased = u + 0.055 * Math.sin(u * Math.PI * 2);
        const headT = THREE.MathUtils.clamp(eased, 0.02, 0.98);

        for (let s = 0; s < leviathan.segments.length; s++) {
          const segT = THREE.MathUtils.clamp(headT - s * 0.022, 0.001, 0.999);
          const aheadT = THREE.MathUtils.clamp(segT + 0.012, 0.002, 1.0);
          leviathanPath.getPointAt(segT, tmpPos);
          leviathanPath.getPointAt(aheadT, tmpNext);

          // Organic sinusoidal deep-sea swimming undulation
          const undulate = Math.sin(elapsed * 3.1 - s * 0.58) * (0.12 + s * 0.03);
          const verticalBob = Math.cos(elapsed * 2.1 - s * 0.45) * 0.14;
          tmpPos.y += verticalBob;
          tmpPos.z += undulate;

          const seg = leviathan.segments[s];
          seg.position.copy(tmpPos);
          seg.lookAt(tmpNext.x, tmpNext.y + verticalBob, tmpNext.z + undulate);
        }

        // Majestic pectoral wing flap & tail fluke undulation
        const wingFlap = Math.sin(elapsed * 2.2) * 0.34;
        leviathan.leftFin.rotation.z = wingFlap;
        leviathan.rightFin.rotation.z = -wingFlap;
        leviathan.fluke.rotation.x = Math.sin(elapsed * 3.1 - 3.6) * 0.28;

        // Sync dynamic cyan-gold point light to the Leviathan's torso so it lights the cabin!
        leviathanLight.position.copy(leviathan.segments[2].position);
        leviathanLight.position.z += 2.2;
        leviathanLight.intensity = 14.0 * Math.sin(u * Math.PI);
      } else {
        leviathan.root.visible = false;
        leviathanLight.intensity = 0;
      }
    } else {
      sonarMesh.visible = false;
      sonarMesh2.visible = false;
      leviathan.root.visible = false;
      leviathanLight.intensity = 0;
    }

    // Update ocean sky dome shader
    dome.material.uniforms.uTime.value = elapsed;
    dome.material.uniforms.uAlert.value = alertIntensity;
    dome.material.uniforms.uBio.value = bioIntensity;

    // Update hull volumetric searchlights
    workColor.copy(baseBeamColor);
    if (alertIntensity > 0.01) {
      workColor.lerp(alertBeamColor, Math.min(1, alertIntensity * 1.1));
    } else if (bioIntensity > 0.01) {
      workColor.lerp(bioBeamColor, bioIntensity * 0.85);
    }
    const beamOpacity = 0.14 + alertIntensity * 0.12 + bioIntensity * 0.11;
    beamLeft.material.uniforms.uColor.value.copy(workColor);
    beamRight.material.uniforms.uColor.value.copy(workColor);
    beamLeft.material.uniforms.uOpacity.value = beamOpacity;
    beamRight.material.uniforms.uOpacity.value = beamOpacity;
    beamLeft.material.uniforms.uTime.value = elapsed;
    beamRight.material.uniforms.uTime.value = elapsed;
    beamLeft.mesh.rotation.z = -0.28 + Math.sin(elapsed * 0.24) * 0.08;
    beamRight.mesh.rotation.z = 0.28 - Math.sin(elapsed * 0.24 + 0.8) * 0.08;

    // Update hydrothermal vent glow & rising bubbles
    ventGlowMat.emissiveIntensity =
      1.25 + 0.35 * Math.sin(elapsed * 2.3) + bioIntensity * 1.2;
    ventLight.intensity = 5.2 + 1.2 * Math.sin(elapsed * 2.3) + alertIntensity * 4.0;

    const bubbleBoost = 1.0 + planktonSurge * 2.2;
    for (let i = 0; i < bubbleCount; i++) {
      const b = bubbles[i];
      b.y += b.speed * bubbleBoost * safeDt;
      if (b.y > b.maxY) {
        b.y = b.baseY;
      }
      const wobble = (b.y - b.baseY) * 0.12;
      dummy.position.set(
        b.originX + Math.sin(elapsed * 2.4 + b.phase) * wobble,
        b.y,
        b.originZ + Math.cos(elapsed * 2.0 + b.phase) * wobble
      );
      const scalePulse = b.size * (0.9 + 0.2 * Math.sin(elapsed * 4 + b.phase));
      dummy.scale.setScalar(scalePulse);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      bubbleMesh.setMatrixAt(i, dummy.matrix);
    }
    bubbleMesh.instanceMatrix.needsUpdate = true;

    // Update swaying kelp fronds
    for (const k of kelpRigs) {
      const pos = k.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const base = k.basePositions;
      for (let v = 0; v < pos.count; v++) {
        const by = base[v * 3 + 1];
        const frac = by / k.height;
        const sway =
          Math.sin(elapsed * 1.35 + k.phase + frac * 2.8) * 0.36 * frac * frac;
        pos.setX(v, base[v * 3] + sway);
        pos.setZ(v, base[v * 3 + 2] + sway * 0.45);
      }
      pos.needsUpdate = true;
    }

    // Update plankton / marine snow shader
    planktonMat.uniforms.uTime.value = elapsed;
    planktonMat.uniforms.uSurge.value = planktonSurge;

    // Update pulsing jellyfish
    for (const j of jellyfish) {
      const t = elapsed * j.speed + j.phase;
      j.group.position.set(
        j.anchor.x + Math.sin(t) * j.driftRadius.x,
        j.anchor.y +
          Math.sin(t * 1.7) * j.driftRadius.y +
          Math.sin(elapsed * 2.1 + j.phase) * 0.06,
        j.anchor.z + Math.cos(t * 0.85) * j.driftRadius.z
      );
      j.group.rotation.z = Math.cos(t) * 0.14;
      j.group.rotation.x = Math.sin(t * 0.7) * 0.08;
      j.bellMat.uniforms.uTime.value = elapsed;
      j.bellMat.uniforms.uBoost.value = 1.0 + bioIntensity * 0.65;

      for (const tent of j.tentacles) {
        const attr = tent.mesh.geometry.attributes.position as THREE.BufferAttribute;
        const base = tent.baseGeo;
        for (let v = 0; v < attr.count; v++) {
          const by = base[v * 3 + 1];
          const depth = Math.abs(by);
          const wave =
            Math.sin(elapsed * 2.8 + tent.phase - depth * 3.8) * 0.11 * depth;
          attr.setX(v, base[v * 3] + wave);
          attr.setZ(v, base[v * 3 + 2] + wave * 0.6);
        }
        attr.needsUpdate = true;
      }
    }

    // Update schooling lanternfish along graceful 3D ribbon path
    const fishSpeed = 0.24 + planktonSurge * 0.18;
    for (let i = 0; i < fishCount; i++) {
      const f = fishOffsets[i];
      const t = elapsed * fishSpeed + f.offsetT * Math.PI * 2;
      const tNext = t + 0.05;

      const x = Math.sin(t) * 6.8 + f.spreadX;
      const y = 1.75 + Math.sin(t * 2.0) * 1.05 + f.spreadY;
      const z = -10.8 + Math.cos(t) * 2.6 + f.spreadZ;

      const nx = Math.sin(tNext) * 6.8 + f.spreadX;
      const ny = 1.75 + Math.sin(tNext * 2.0) * 1.05 + f.spreadY;
      const nz = -10.8 + Math.cos(tNext) * 2.6 + f.spreadZ;

      dummy.position.set(x, y, z);
      tmpDir.set(nx, ny, nz);
      dummy.lookAt(tmpDir);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      fishMesh.setMatrixAt(i, dummy.matrix);
    }
    fishMesh.instanceMatrix.needsUpdate = true;

    // Update gliding manta ray
    const mt = elapsed * 0.14;
    const mx = Math.cos(mt) * 10.5;
    const my = 4.2 + Math.sin(mt * 2.0) * 0.9;
    const mz = -16.5 + Math.sin(mt) * 4.2;
    const mxN = Math.cos(mt + 0.04) * 10.5;
    const myN = 4.2 + Math.sin((mt + 0.04) * 2.0) * 0.9;
    const mzN = -16.5 + Math.sin(mt + 0.04) * 4.2;
    manta.group.position.set(mx, my, mz);
    manta.group.lookAt(mxN, myN, mzN);
    // Rotate 180° around Y since nose points to -Z in local space
    manta.group.rotateY(Math.PI);

    const wPos = manta.wingGeo.attributes.position as THREE.BufferAttribute;
    const wBase = manta.baseWingPos;
    for (let i = 0; i < wPos.count; i++) {
      const bx = wBase[i * 3];
      const by = wBase[i * 3 + 1];
      const dist = Math.abs(bx) / 2.2;
      const flap = Math.sin(elapsed * 2.2 - dist * 2.1) * 0.62 * dist * dist;
      wPos.setY(i, by + flap);
    }
    wPos.needsUpdate = true;
  };

  const dispose = () => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  };

  return { group, leviathanLight, update, dispose };
}
