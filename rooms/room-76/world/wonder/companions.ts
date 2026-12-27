// The whale's small company: lantern-jellies that pulse and glow, one of which drops into
// the room to say hello, and a ribbon of little luminous fish along its flanks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, rng, smooth, monotone } from './shared';
import type { Trajectory } from './trajectory';

const JELLIES = 7;
const FISH = 110;

function jellyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tag = (g: THREE.BufferGeometry, part: number, along: (x: number, y: number, z: number) => number) => {
    const n = g.attributes.position.count;
    const data = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      data[i * 2] = part;
      data[i * 2 + 1] = along(
        g.attributes.position.getX(i),
        g.attributes.position.getY(i),
        g.attributes.position.getZ(i),
      );
    }
    g.setAttribute('aPart', new THREE.BufferAttribute(data, 2));
    g.deleteAttribute('uv');
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  // Bell, radius 0.5, with a scalloped rim at y = 0.
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * (Math.PI / 2);
    profile.push(new THREE.Vector2(Math.max(0.001, Math.sin(a) * 0.5), Math.cos(a) * 0.52));
  }
  profile.push(new THREE.Vector2(0.47, -0.05));
  const bell = new THREE.LatheGeometry(profile, 48);
  const bp = bell.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const y = bp.getY(i);
    const z = bp.getZ(i);
    const low = smooth(0.2, -0.05, y);
    bp.setY(i, y - low * 0.05 * Math.abs(Math.sin(Math.atan2(z, x) * 6)));
  }
  bell.computeVertexNormals();
  tag(bell, 0, (_x, y) => clamp(y / 0.52, 0, 1));
  const core = new THREE.SphereGeometry(0.13, 14, 10).translate(0, 0.17, 0);
  tag(core, 1, () => 0);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const len = k % 2 ? 1.25 : 2.0;
    const ribbon = new THREE.PlaneGeometry(k % 2 ? 0.035 : 0.06, len, 1, 22);
    ribbon.rotateY(-a + Math.PI / 2);
    ribbon.translate(Math.cos(a) * 0.38, -len / 2, Math.sin(a) * 0.38);
    ribbon.computeVertexNormals();
    tag(ribbon, 2, (_x, y) => -y / len);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

function fishGeometry(): THREE.BufferGeometry {
  // A slim body along +Z with a forked tail.
  const body = new THREE.SphereGeometry(0.5, 14, 10);
  body.scale(0.22, 0.34, 1);
  // Teardrop: round at the head, pinched towards the tail.
  const bp = body.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const taper = 1 - 0.7 * smooth(0.1, -0.5, bp.getZ(i));
    bp.setXY(i, bp.getX(i) * taper, bp.getY(i) * taper);
  }
  body.computeVertexNormals();
  const tail = new THREE.BufferGeometry();
  tail.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, -0.42, 0, 0.24, -0.82, 0, 0.02, -0.62, 0, 0, -0.42, 0, -0.02, -0.62, 0, -0.24, -0.82], 3),
  );
  tail.computeVertexNormals();
  const b = body.toNonIndexed();
  b.deleteAttribute('uv');
  const merged = mergeGeometries([b, tail])!;
  body.dispose();
  b.dispose();
  tail.dispose();
  return merged;
}

export interface Companions {
  group: THREE.Group;
  update(time: number, flight: number, d: number, path: Trajectory, alpha: number): void;
  dispose(): void;
}

export function createCompanions(): Companions {
  const group = new THREE.Group();
  const rand = rng(99);
  const uniforms = { uTime: { value: 0 }, uAlpha: { value: 1 } };

  const jellyGeo = jellyGeometry();
  const phases = new Float32Array(JELLIES);
  const colours = new Float32Array(JELLIES * 3);
  for (let i = 0; i < JELLIES; i++) {
    phases[i] = rand() * Math.PI * 2;
    const warm = i % 3 !== 1;
    colours.set(warm ? [1.0, 0.52, 0.18] : [0.2, 0.68, 1.0], i * 3);
  }
  jellyGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  jellyGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(colours, 3));
  const jellyMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec2 aPart;
      attribute float aPhase;
      attribute vec3 aTint;
      uniform float uTime;
      varying vec3 vN;
      varying vec3 vWorld;
      varying vec3 vTint;
      varying vec2 vPart;
      void main() {
        vec3 p = position;
        float beat = sin(uTime * 2.3 + aPhase);
        float squeeze = smoothstep(0.0, 1.0, beat * 0.5 + 0.5);
        if (aPart.x < 0.5) {
          float rim = 1.0 - aPart.y;
          p.xz *= 1.0 - 0.24 * squeeze * rim;
          p.y *= 1.0 + 0.14 * squeeze;
        } else if (aPart.x > 1.5) {
          float a = aPart.y;
          p.xz *= 1.0 - 0.24 * squeeze * (1.0 - a) - 0.28 * a;
          p.x += sin(uTime * 1.9 + aPhase - a * 6.0 + position.z * 4.0) * 0.16 * a;
          p.z += cos(uTime * 1.6 + aPhase - a * 5.0 + position.x * 4.0) * 0.16 * a;
        }
        mat4 m = modelMatrix * instanceMatrix;
        vN = normalize(mat3(m) * normal);
        vec4 wp = m * vec4(p, 1.0);
        vWorld = wp.xyz;
        vTint = aTint;
        vPart = aPart;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      uniform float uTime;
      varying vec3 vN;
      varying vec3 vWorld;
      varying vec3 vTint;
      varying vec2 vPart;
      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        float f = 1.0 - abs(dot(normalize(vN), V));
        vec3 col;
        if (vPart.x < 0.5) {
          col = vTint * (0.07 + 1.5 * f * f * f);
          col += vTint * 0.9 * exp(-pow((vPart.y - 0.06) / 0.07, 2.0));
          col += vec3(0.2, 0.3, 0.6) * f * f * 0.4;
        } else if (vPart.x < 1.5) {
          col = mix(vTint, vec3(1.0, 0.95, 0.8), 0.45) * 1.8;
        } else {
          float a = vPart.y;
          col = vTint * (1.0 - a) * (0.55 + 0.45 * sin(a * 22.0 - uTime * 4.0)) * 0.9;
        }
        gl_FragColor = vec4(col * uAlpha, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const jellies = new THREE.InstancedMesh(jellyGeo, jellyMat, JELLIES);

  const fishGeo = fishGeometry();
  const fishSeed = new Float32Array(FISH);
  for (let i = 0; i < FISH; i++) fishSeed[i] = rand();
  fishGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(fishSeed, 1));
  const fishMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      varying float vZ;
      varying float vSeed;
      varying vec3 vN;
      varying vec3 vWorld;
      void main() {
        vec3 p = position;
        float w = smoothstep(0.25, -0.8, p.z);
        p.x += sin(uTime * 9.0 + aSeed * 40.0 + p.z * 4.0) * 0.16 * w;
        mat4 m = modelMatrix * instanceMatrix;
        vN = normalize(mat3(m) * normal);
        // A fish that would swim into the guest's face shrinks away instead.
        p *= smoothstep(3.5, 11.0, distance(cameraPosition, m[3].xyz));
        vec4 wp = m * vec4(p, 1.0);
        vWorld = wp.xyz;
        vZ = position.z;
        vSeed = aSeed;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      uniform float uTime;
      varying float vZ;
      varying float vSeed;
      varying vec3 vN;
      varying vec3 vWorld;
      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        float f = 1.0 - abs(dot(normalize(vN), V));
        vec3 tint = mix(vec3(0.15, 0.75, 1.0), vec3(1.0, 0.68, 0.24), step(0.7, vSeed));
        float flick = 0.75 + 0.25 * sin(uTime * 3.0 + vSeed * 50.0);
        vec3 col = tint * (0.25 + 1.6 * f * f + 2.6 * smoothstep(0.05, 0.4, vZ)) * flick;
        gl_FragColor = vec4(col * uAlpha, 1.0);
      }
    `,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const fish = new THREE.InstancedMesh(fishGeo, fishMat, FISH);
  for (const m of [jellies, fish]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.renderOrder = 15;
    group.add(m);
  }

  // Where each companion keeps station: metres behind the eye, sideways, above.
  const jellySlot = [
    [-6, 11, 3],
    [8, -12, -2],
    [20, 9.5, 5],
    [33, -8, 3],
    [42, 6, -3],
    [14, -9, 8],
  ];
  const fishSlot = Array.from({ length: FISH }, (_, i) => ({
    lag: -4 + (i / FISH) * 44 + rand() * 5,
    angle: rand() * Math.PI * 2,
    radius: 6 + rand() * 3.5,
    spin: (rand() - 0.5) * 1.3,
    size: 0.36 + rand() * 0.34,
    phase: rand() * Math.PI * 2,
    group: Math.floor(rand() * 4),
  }));

  // The visiting jelly: drops into the room after the whale has passed, looks around, leaves.
  const vt = [16.5, 19, 21.2, 23, 25, 26.5, 28];
  const visitX = monotone(vt, [-9, -4.5, -1.4, 0.7, 1.1, -0.2, -2]);
  const visitY = monotone(vt, [17, 9.5, 3.9, 2.45, 2.55, 3.8, 9]);
  const visitZ = monotone(vt, [-6, -4.8, -2.4, -0.6, -0.8, -3.5, -9]);

  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const next = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  const axis = new THREE.Vector3();

  const frame = (d: number, path: Trajectory) => {
    path.position(d, pos);
    path.tangent(d, tan);
    side.crossVectors(Y, tan).normalize();
    up.crossVectors(tan, side);
  };

  /** A point on the fish ribbon: `lag` metres behind the eye, orbiting at radius r. */
  const place = (path: Trajectory, d: number, angle: number, r: number, out: THREE.Vector3) => {
    frame(d, path);
    return out.copy(pos).addScaledVector(side, Math.cos(angle) * r).addScaledVector(up, Math.sin(angle) * r * 0.75);
  };

  return {
    group,
    update(time, flight, d, path, alpha) {
      uniforms.uTime.value = time;
      uniforms.uAlpha.value = alpha;
      for (let i = 0; i < JELLIES; i++) {
        let size = 1.15 + (i % 3) * 0.35;
        axis.set(0, 1, 0);
        if (i < 6) {
          const lag = jellySlot[i][0];
          const sx = jellySlot[i][1];
          const sy = jellySlot[i][2];
          frame(d - lag - 1.5, path);
          pos.addScaledVector(side, sx + Math.sin(time * 0.5 + i * 2.1) * 1.2);
          pos.addScaledVector(up, sy + Math.sin(time * 0.8 + i) * 0.8);
          axis.addScaledVector(tan, 0.55).normalize();
        } else {
          pos.set(visitX(flight), visitY(flight) + Math.sin(time * 2.3 + phases[i] - 1.2) * 0.14, visitZ(flight));
          pos.x += Math.sin(time * 0.6) * 0.25;
          size = 0.52 * smooth(16.5, 18, flight) * (1 - smooth(26.6, 28, flight));
          axis.set(Math.sin(time * 0.7) * 0.18, 1, Math.cos(time * 0.5) * 0.18).normalize();
        }
        q.setFromUnitVectors(Y, axis);
        scale.setScalar(size);
        m.compose(pos, q, scale);
        jellies.setMatrixAt(i, m);
      }
      for (let i = 0; i < FISH; i++) {
        const f = fishSlot[i];
        const a = f.angle + time * f.spin * 0.5 + f.group * 0.4;
        const r = f.radius + Math.sin(time * 0.9 + f.phase) * 1.1;
        const lag = f.lag + Math.sin(time * 0.7 + f.phase) * 2.2;
        place(path, d - lag + 0.7, a + 0.04 * f.spin, r, next);
        place(path, d - lag, a, r, fwd);
        pos.copy(fwd);
        fwd.subVectors(next, fwd).normalize();
        q.setFromUnitVectors(Z, fwd);
        scale.setScalar(f.size * lerp(0.6, 1, smooth(-4, 6, f.lag)));
        m.compose(pos, q, scale);
        fish.setMatrixAt(i, m);
      }
      jellies.instanceMatrix.needsUpdate = true;
      fish.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      jellyGeo.dispose();
      jellyMat.dispose();
      fishGeo.dispose();
      fishMat.dispose();
      jellies.dispose();
      fish.dispose();
    },
  };
}
