/*
 * The things in the room that are made of light: paint that glows once the
 * lamps are off, shafts from the window, dust in the lamplight, and the motes
 * the neighbour leaves behind.
 */
import * as THREE from "three";
import * as tex from "./textures";
import { seeded } from "./textures";
import { GLASS_Z, WINDOW_CENTER, WINDOW_RADIUS } from "./types";

export interface Effects {
  group: THREE.Group;
  /** `glow`: how brightly the painted things shine. `lamps`: lamp level. `dark`: 0..1. */
  update(dt: number, elapsed: number, state: { glow: number; lamps: number; dark: number; tint: THREE.Color }): void;
  /** A swarm of living lights drifts in through the glass. */
  gift(): void;
  setPixelRatio(ratio: number): void;
  dispose(): void;
}

function paint(map: THREE.Texture) {
  return new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    opacity: 0,
    side: THREE.DoubleSide,
  });
}

function ceilingGeometry(inset: number) {
  const across = 64;
  const along = 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= along; j++) {
    for (let i = 0; i <= across; i++) {
      const u = i / across;
      const v = j / along;
      const t = Math.PI - Math.PI * (0.02 + 0.96 * u);
      positions.push((3.6 - inset) * Math.cos(t), 2.6 + (1.6 - inset) * Math.sin(t), -3.7 + v * 7.4);
      uvs.push(u, v);
    }
  }
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < across; i++) {
      const a = j * (across + 1) + i;
      const b = a + across + 1;
      index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}

/** Floating points that move in the vertex shader. */
function motes(
  count: number,
  seed: number,
  vertex: string,
  uniforms: Record<string, THREE.IUniform>,
): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const rnd = seeded(seed);
  const positions = new Float32Array(count * 3);
  const random = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) random[i] = rnd();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aRandom", new THREE.BufferAttribute(random, 4));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uAmount: { value: 0 },
      uScale: { value: 1 },
      ...uniforms,
    },
    vertexShader: /* glsl */ `
      attribute vec4 aRandom;
      uniform float uTime;
      uniform float uScale;
      varying float vAlpha;
      varying vec3 vColor;
      ${vertex}
    `,
    fragmentShader: /* glsl */ `
      uniform float uAmount;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.0, d);
        gl_FragColor = vec4(vColor * a * a, 1.0) * vAlpha * uAmount;
      }
    `,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

export function createEffects(): Effects {
  const group = new THREE.Group();

  /* Glow-in-the-dark paint. */
  const stars = new THREE.Mesh(ceilingGeometry(0.025), paint(tex.starMap()));
  const warning = new THREE.Mesh(
    new THREE.PlaneGeometry(1.25, 0.78),
    paint(tex.glowWriting(["you turned", "the lamps off.", "good.", "now she can", "see you too."])),
  );
  warning.position.set(-2.72, 2.05, -3.975);
  const hint = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.62), paint(tex.glowWriting(["knock gently.", "they like it."])));
  hint.position.set(2.7, 2.0, -3.975);
  group.add(stars, warning, hint);

  /* Shafts of water-light from the window. */
  const shaftGeometry = new THREE.CylinderGeometry(WINDOW_RADIUS * 0.97, WINDOW_RADIUS * 1.55, 5.2, 72, 1, true);
  shaftGeometry.translate(0, -2.6, 0);
  shaftGeometry.rotateX(-Math.PI / 2); // runs from the window towards +z
  const shafts = new THREE.Mesh(
    shaftGeometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uAmount: { value: 0 }, uTint: { value: new THREE.Color(0.1, 0.4, 0.75) } },
      vertexShader: /* glsl */ `
        varying vec3 vLocal;
        varying vec3 vNormalW;
        varying vec3 vWorld;
        void main() {
          vLocal = position;
          vec3 p = position;
          p.y -= p.z * p.z * 0.035; // the light falls towards the floor
          vec4 world = modelMatrix * vec4(p, 1.0);
          vWorld = world.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uAmount;
        uniform vec3 uTint;
        varying vec3 vLocal;
        varying vec3 vNormalW;
        varying vec3 vWorld;
        void main() {
          float angle = atan(vLocal.y, vLocal.x);
          float streak = 0.5 + 0.5 * sin(angle * 11.0 + uTime * 0.23 + sin(angle * 4.0 - uTime * 0.17) * 2.0);
          streak *= 0.6 + 0.4 * sin(angle * 29.0 - uTime * 0.41);
          float fade = smoothstep(5.2, 0.4, vLocal.z) * smoothstep(0.0, 0.5, vLocal.z);
          float facing = abs(dot(normalize(cameraPosition - vWorld), vNormalW));
          float floorFade = smoothstep(0.02, 0.7, vWorld.y);
          float near = smoothstep(0.2, 1.4, distance(cameraPosition, vWorld));
          gl_FragColor = vec4(uTint * streak * streak * fade * facing * facing * floorFade * near * uAmount, 1.0);
        }
      `,
    }),
  );
  shafts.position.set(WINDOW_CENTER.x, WINDOW_CENTER.y, GLASS_Z + 0.4);
  shafts.frustumCulled = false;
  group.add(shafts);

  /* Dust turning slowly in the lamplight. */
  const dust = motes(
    420,
    3,
    /* glsl */ `
    void main() {
      vec3 p = vec3((aRandom.x - 0.5) * 6.4, aRandom.y * 3.4 + 0.1, (aRandom.z - 0.5) * 7.0);
      p.x += sin(uTime * 0.07 + aRandom.w * 40.0) * 0.35;
      p.y += sin(uTime * 0.05 + aRandom.x * 30.0) * 0.25;
      p.z += cos(uTime * 0.06 + aRandom.y * 20.0) * 0.3;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_PointSize = (1.2 + aRandom.w * 2.2) * uScale * 2.4 / -mv.z;
      vAlpha = (0.25 + 0.75 * sin(uTime * 0.4 + aRandom.z * 50.0) * sin(uTime * 0.4 + aRandom.z * 50.0)) * smoothstep(0.25, 0.9, -mv.z);
      vColor = vec3(1.0, 0.72, 0.42) * 0.55;
      gl_Position = projectionMatrix * mv;
    }
  `,
    {},
  );
  group.add(dust);

  /* The gift. */
  const gift = motes(
    520,
    11,
    /* glsl */ `
    uniform float uAge;
    void main() {
      float delay = aRandom.w * 3.5;
      float t = max(uAge - delay, 0.0);
      float travel = 1.0 - exp(-t * 0.32);
      float a = aRandom.x * 6.2831;
      float r = sqrt(aRandom.y) * 1.45;
      vec3 start = vec3(cos(a) * r, ${WINDOW_CENTER.y.toFixed(2)} + sin(a) * r, ${GLASS_Z.toFixed(2)});
      vec3 rest = vec3((aRandom.z - 0.5) * 5.8, 0.35 + fract(aRandom.x * 7.31) * 3.0, -2.6 + fract(aRandom.y * 13.7) * 6.0);
      vec3 p = mix(start, rest, travel);
      float swirl = (1.0 - travel) * 1.4;
      p.x += sin(t * 1.3 + aRandom.z * 30.0) * (0.16 + swirl * 0.4);
      p.y += sin(t * 0.9 + aRandom.x * 30.0) * 0.14 + cos(t * 1.1 + a) * swirl * 0.3 - max(uAge - 30.0, 0.0) * 0.02 * aRandom.y;
      p.z += cos(t * 1.1 + aRandom.y * 30.0) * 0.15;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float twinkle = 0.6 + 0.4 * sin(uTime * (2.0 + aRandom.z * 3.0) + aRandom.x * 40.0);
      gl_PointSize = (4.0 + pow(aRandom.z, 4.0) * 16.0) * uScale * 3.0 / -mv.z;
      vAlpha = step(0.001, t) * twinkle * smoothstep(0.0, 0.6, t) * smoothstep(62.0, 34.0, uAge + aRandom.y * 8.0) * smoothstep(0.2, 0.7, -mv.z);
      vColor = mix(vec3(0.25, 1.0, 0.85), vec3(1.0, 0.78, 0.35), step(0.72, aRandom.y)) * 2.2;
      gl_Position = projectionMatrix * mv;
    }
  `,
    { uAge: { value: 0 } },
  );
  gift.visible = false;
  group.add(gift);

  let giftAge = -1;
  let shown = 0;

  return {
    group,
    update(dt, elapsed, state) {
      // Phosphorescent paint charges under light and glows brightest just after.
      shown += (state.glow - shown) * (1 - Math.exp(-dt * (state.glow > shown ? 0.7 : 6)));
      (stars.material as THREE.MeshBasicMaterial).opacity = shown * (0.85 + Math.sin(elapsed * 0.7) * 0.08);
      (warning.material as THREE.MeshBasicMaterial).opacity = shown * 0.9;
      (hint.material as THREE.MeshBasicMaterial).opacity = shown * 0.75;
      stars.visible = warning.visible = hint.visible = shown > 0.004;

      const shaft = shafts.material as THREE.ShaderMaterial;
      shaft.uniforms.uTime.value = elapsed;
      shaft.uniforms.uAmount.value = 0.012 + state.dark * 0.085;
      shaft.uniforms.uTint.value.copy(state.tint);

      dust.material.uniforms.uTime.value = elapsed;
      dust.material.uniforms.uAmount.value = state.lamps * 0.8 + 0.08;

      if (giftAge >= 0) {
        giftAge += dt;
        gift.material.uniforms.uTime.value = elapsed;
        gift.material.uniforms.uAge.value = giftAge;
        gift.material.uniforms.uAmount.value = 1;
        if (giftAge > 66) {
          giftAge = -1;
          gift.visible = false;
        }
      }
    },
    gift() {
      giftAge = 0;
      gift.visible = true;
    },
    setPixelRatio(ratio) {
      dust.material.uniforms.uScale.value = ratio;
      gift.material.uniforms.uScale.value = ratio;
    },
    dispose() {
      group.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
          object.geometry.dispose();
          const material = object.material as THREE.MeshBasicMaterial;
          material.map?.dispose();
          material.dispose();
        }
      });
    },
  };
}
