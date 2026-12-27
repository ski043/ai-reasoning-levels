// Midnight confetti cannons and small golden sparkles. Confetti and streamers are evaluated
// entirely on the GPU: the CPU writes each piece once, at launch, including when it lands.
import * as THREE from 'three';
import type { Celebration, FrameState, WorldContext } from '../types';
import { Motes } from './motes';
import { rng } from './shared';

const STRIDE = 24;
const GRAVITY = 6.0;
const LIFE = 44;
const PIECES = 4800;
const STREAMERS = 180;

/** Common trajectory: launch with drag, flutter down, stay where it lands. */
const FLIGHT_GLSL = /* glsl */ `
attribute vec4 aOrigin; // xyz, birth
attribute vec4 aVel;    // xyz, landing time
attribute vec4 aSpin;   // tumble axis, tumble speed
attribute vec4 aColor;  // rgb, metalness
attribute vec4 aFlut;   // phase, frequency, amplitude, drag
attribute vec4 aArea;   // z min, z max, ceiling, size
uniform float uTime;
uniform float uLife;
vec3 flightPoint(float tau) {
  float k = aFlut.w;
  float e = (1.0 - exp(-k * tau)) / k;
  vec3 p = aOrigin.xyz + aVel.xyz * e;
  p.y -= ${GRAVITY.toFixed(1)} * (tau - e) / k;
  float fl = smoothstep(0.3, 1.3, tau) * aFlut.z;
  p.x += sin(tau * aFlut.y + aFlut.x) * fl;
  p.z += cos(tau * aFlut.y * 0.83 + aFlut.x * 1.7) * fl;
  p.x = clamp(p.x, -4.93, 4.93);
  p.z = clamp(p.z, aArea.x, aArea.y);
  p.y = clamp(p.y, 0.008 + 0.018 * fract(aFlut.x * 7.31), aArea.z);
  return p;
}
// Paper right in front of the eye fills the frame as one flat wedge, so it dwindles to nothing there.
float lensFade(vec3 at, float gone) {
  return smoothstep(gone, 1.5, distance(at, cameraPosition));
}
`;

const SHADE_GLSL = /* glsl */ `
uniform float uLamps;
uniform vec3 uFlash;
varying vec3 vN;
varying vec3 vWorld;
varying vec4 vColor;
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  vec3 amb = mix(vec3(0.16, 0.12, 0.13), vec3(0.62, 0.48, 0.33), uLamps);
  float key = abs(dot(N, normalize(vec3(-0.5, 0.75, -0.2))));
  vec3 col = vColor.rgb * (amb * (0.6 + 0.7 * key) + uFlash * 0.35);
  vec3 h1 = normalize(V + normalize(vec3(0.2, 1.0, 0.3)));
  vec3 h2 = normalize(V + normalize(vec3(-0.8, 0.35, -0.5)));
  float glint = pow(max(dot(N, h1), 0.0), 36.0) + pow(max(dot(N, h2), 0.0), 36.0);
  col += (vColor.rgb * 0.85 + 0.15) * glint * vColor.a * 2.6 * (0.55 + 0.45 * uLamps);
  gl_FragColor = vec4(col, 1.0);
}
`;

const pieceVertex = /* glsl */ `
${FLIGHT_GLSL}
varying vec3 vN;
varying vec3 vWorld;
varying vec4 vColor;
vec3 rot(vec3 v, vec3 a, float an) {
  return v * cos(an) + cross(a, v) * sin(an) + a * dot(a, v) * (1.0 - cos(an));
}
void main() {
  float age = uTime - aOrigin.w;
  if (age < 0.0 || age > uLife) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float tl = aVel.w;
  float tau = min(age, tl);
  vec3 p = flightPoint(tau);
  float yaw = aFlut.x * 3.7;
  vec3 c = vec3(position.x * aArea.w, position.y * aArea.w * 1.55, 0.0);
  float an = aSpin.w * tau + aFlut.x;
  float land = smoothstep(tl - 0.28, tl + 0.02, age);
  vec3 flatC = vec3(cos(yaw) * c.x - sin(yaw) * c.y, 0.0, sin(yaw) * c.x + cos(yaw) * c.y);
  vec3 corner = mix(rot(c, aSpin.xyz, an), flatC, land);
  vec3 rest = normalize(vec3(sin(aFlut.x * 13.1) * 0.5, 1.0, cos(aFlut.x * 7.7) * 0.5));
  vN = normalize(mix(rot(vec3(0.0, 0.0, 1.0), aSpin.xyz, an), rest, land));
  float fade = 1.0 - smoothstep(uLife - 5.0, uLife, age);
  vec3 wp = p + corner * fade * lensFade(p, 0.45);
  wp.y = max(wp.y, 0.005);
  vWorld = wp;
  vColor = vec4(aColor.rgb, aColor.a * (1.0 - 0.55 * land));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const streamerVertex = /* glsl */ `
${FLIGHT_GLSL}
varying vec3 vN;
varying vec3 vWorld;
varying vec4 vColor;
void main() {
  float age = uTime - aOrigin.w;
  if (age < 0.0 || age > uLife) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float a = position.x;       // 0 head .. 1 tail
  float across = position.y;  // -1 .. 1
  float tl = aVel.w;
  float local = age - a * 0.42;
  float tau = clamp(local, 0.0, tl);
  vec3 p = flightPoint(tau);
  vec3 q = flightPoint(min(tau + 0.03, tl));
  vec3 T = q - p;
  if (dot(T, T) < 1e-6) T = vec3(cos(aFlut.x), 0.0, sin(aFlut.x));
  T = normalize(T);
  vec3 S = normalize(cross(T, vec3(0.0, 1.0, 0.013)));
  vec3 B = cross(S, T);
  float th = a * 17.0 + aFlut.x + age * 2.2;
  float curl = 0.075 * smoothstep(0.0, 0.12, a);
  vec3 offset = (S * cos(th) + B * sin(th)) * curl;
  vec3 wdir = normalize(cross(T, S * cos(th) + B * sin(th)) + 0.001);
  // Once down, it lies as a loose wavy ribbon.
  float land = smoothstep(tl - 0.15, tl + 0.3, local);
  float yaw = aFlut.x * 3.7;
  vec3 dir = vec3(cos(yaw), 0.0, sin(yaw));
  vec3 perp = vec3(-dir.z, 0.0, dir.x);
  // No two come to rest alike: length, loops and wander all differ.
  float len = 0.4 + 0.45 * fract(aFlut.x * 3.17);
  float wave = sin(a * (7.0 + 11.0 * fract(aFlut.x * 5.3)) + aFlut.x) * (0.025 + 0.045 * fract(aFlut.x * 2.11))
             + sin(a * 4.3 + aFlut.x * 2.7) * 0.07;
  vec3 lying = dir * ((a - 0.5) * len + sin(a * 23.0 + aFlut.x * 1.3) * 0.015) + perp * wave;
  lying.y = 0.012 * (1.0 + sin(a * 34.0 + aFlut.x));
  offset = mix(offset, lying, land);
  wdir = normalize(mix(wdir, perp, land));
  float fade = 1.0 - smoothstep(uLife - 5.0, uLife, age);
  vec3 wp = p + offset;
  // a ribbon goes sooner than a scrap, or its thinning end crosses the view as a hairline
  wp += wdir * across * 0.016 * fade * lensFade(wp, 0.85);
  wp.y = max(wp.y, 0.006);
  vec3 rest = normalize(vec3(sin(a * 9.0 + aFlut.x) * 0.45, 1.0, cos(a * 13.0 + aFlut.x) * 0.45));
  vN = normalize(mix(cross(T, wdir), rest, land));
  vWorld = wp;
  vColor = vec4(aColor.rgb, aColor.a * (1.0 - 0.55 * land));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

/** Linear colour and metalness of the paper and foil. */
const PALETTE: [number, number, number, number][] = [
  [0.95, 0.62, 0.16, 1],
  [0.95, 0.62, 0.16, 1],
  [1.0, 0.76, 0.3, 1],
  [0.66, 0.72, 0.84, 1],
  [0.85, 0.78, 0.6, 0.15],
  [0.012, 0.28, 0.15, 0.45],
  [0.26, 0.014, 0.022, 0.3],
];

interface Pool {
  mesh: THREE.Mesh;
  data: Float32Array;
  buffer: THREE.InstancedInterleavedBuffer;
  capacity: number;
  next: number;
  dirty: boolean;
}

export function createCelebration(_ctx: WorldContext): Celebration {
  const group = new THREE.Group();
  group.name = 'celebration';
  const rand = rng(1931);
  const uniforms = {
    uTime: { value: 0 },
    uLife: { value: LIFE },
    uLamps: { value: 1 },
    uFlash: { value: new THREE.Color(0, 0, 0) },
  };
  const disposables: { dispose(): void }[] = [];

  function createPool(base: THREE.BufferGeometry, capacity: number, vertexShader: string): Pool {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = base.index;
    geometry.setAttribute('position', base.attributes.position);
    const data = new Float32Array(capacity * STRIDE);
    for (let i = 0; i < capacity; i++) data[i * STRIDE + 3] = -1e6;
    const buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE);
    buffer.setUsage(THREE.DynamicDrawUsage);
    ['aOrigin', 'aVel', 'aSpin', 'aColor', 'aFlut', 'aArea'].forEach((name, i) => {
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4));
    });
    geometry.instanceCount = capacity;
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader: SHADE_GLSL,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    disposables.push(geometry, material, base);
    return { mesh, data, buffer, capacity, next: 0, dirty: false };
  }

  const pieces = createPool(new THREE.PlaneGeometry(1, 1), PIECES, pieceVertex);

  const SEG = 36;
  const ribbon = new THREE.BufferGeometry();
  {
    const positions: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= SEG; i++) positions.push(i / SEG, -1, 0, i / SEG, 1, 0);
    for (let i = 0; i < SEG; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    ribbon.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    ribbon.setIndex(index);
  }
  const streamers = createPool(ribbon, STREAMERS, streamerVertex);

  const motes = new Motes(3600);
  group.add(motes.points);

  // Four-pointed glints for sparkles.
  const glintGeo = new THREE.PlaneGeometry(2, 2);
  disposables.push(glintGeo);
  const glints = Array.from({ length: 10 }, () => {
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color() }, uAge: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uAge;
        varying vec2 vUv;
        void main() {
          vUv = position.xy;
          float s = 0.2 * sin(min(uAge * 3.14159, 3.14159)) + 0.04;
          float a = uAge * 0.9;
          vec4 mv = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
          mv.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * s;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uAge;
        varying vec2 vUv;
        void main() {
          vec2 q = vUv;
          float star = exp(-abs(q.x) * 30.0) * exp(-abs(q.y) * 3.5) + exp(-abs(q.y) * 30.0) * exp(-abs(q.x) * 3.5);
          float core = exp(-dot(q, q) * 30.0);
          gl_FragColor = vec4(uColor * (star + core) * (1.0 - uAge) * 4.0, 1.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    disposables.push(material);
    const mesh = new THREE.Mesh(glintGeo, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 21;
    group.add(mesh);
    return { mesh, material, age: 1 };
  });
  let glintNext = 0;

  let time = 0;
  let confettiUntil = 0;
  const colour = new THREE.Color();
  const axis = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const d = new THREE.Vector3();
  const vel = new THREE.Vector3();

  function landingTime(y0: number, vy: number, drag: number, floor: number): number {
    const at = (t: number) => {
      const e = (1 - Math.exp(-drag * t)) / drag;
      return y0 + vy * e - (GRAVITY * (t - e)) / drag;
    };
    let lo = 0;
    let hi = 1;
    while (at(hi) > floor && hi < 40) hi *= 2;
    // Skip the rise so that the bisection finds the way down.
    if (vy > 0) lo = Math.log(1 + (vy * drag) / GRAVITY) / drag;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid) > floor) lo = mid;
      else hi = mid;
    }
    return hi;
  }

  function write(pool: Pool, values: number[]) {
    pool.data.set(values, pool.next * STRIDE);
    pool.next = (pool.next + 1) % pool.capacity;
    pool.dirty = true;
  }

  function launch(pool: Pool, origin: THREE.Vector3, dir: THREE.Vector3, count: number, streamer: boolean) {
    const onBalcony = origin.z < -4.1;
    const zMin = onBalcony ? -6.72 : -3.93;
    const zMax = onBalcony ? -4.25 : 3.93;
    const ceiling = onBalcony ? 40 : Math.max(3.72, origin.y + 0.05);
    for (let i = 0; i < count; i++) {
      const drag = streamer ? 1.9 + rand() * 0.7 : 2.4 + rand() * 1.8;
      // A cone around the barrel direction.
      const a = rand() * Math.PI * 2;
      const spread = Math.pow(rand(), 0.6) * (streamer ? 0.45 : 0.62);
      d.copy(dir)
        .multiplyScalar(Math.cos(spread))
        .addScaledVector(u, Math.cos(a) * Math.sin(spread))
        .addScaledVector(v, Math.sin(a) * Math.sin(spread));
      const speed = streamer ? 7 + rand() * 5 : 5 + rand() * rand() * 4 + rand() * 6;
      vel.copy(d).multiplyScalar(speed);
      const phase = rand() * Math.PI * 2;
      const floor = 0.008 + 0.018 * ((phase * 7.31) % 1);
      const land = landingTime(origin.y, vel.y, drag, floor);
      axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      const c = PALETTE[(rand() * PALETTE.length) | 0];
      write(pool, [
        origin.x + (rand() - 0.5) * 0.12,
        origin.y,
        origin.z + (rand() - 0.5) * 0.12,
        time + rand() * (streamer ? 0.18 : 0.12),
        vel.x,
        vel.y,
        vel.z,
        land,
        axis.x,
        axis.y,
        axis.z,
        4 + rand() * 11,
        c[0],
        c[1],
        c[2],
        c[3],
        phase,
        1.6 + rand() * 3,
        streamer ? 0.03 : 0.04 + rand() * 0.14,
        drag,
        zMin,
        zMax,
        ceiling,
        0.022 + rand() * 0.028,
      ]);
    }
  }

  function burstGlint(position: THREE.Vector3, hex: number) {
    const g = glints[glintNext];
    glintNext = (glintNext + 1) % glints.length;
    g.mesh.position.copy(position);
    g.material.uniforms.uColor.value.setHex(hex);
    g.material.uniforms.uAge.value = 0;
    g.age = 0;
    g.mesh.visible = true;
  }

  function sparkle(position: THREE.Vector3, color = 0xffc765) {
    colour.setHex(color);
    const boost = 3.6 / Math.max(colour.r, colour.g, colour.b, 0.2);
    for (let i = 0; i < 46; i++) {
      const up = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const k = Math.sqrt(1 - up * up);
      const speed = i < 36 ? 0.55 + rand() * 0.9 : 0.12 + rand() * 0.2;
      const white = rand() < 0.25 ? 0.5 : 0;
      motes.emit(
        position.x,
        position.y,
        position.z,
        Math.cos(a) * k * speed,
        up * speed + 0.15,
        Math.sin(a) * k * speed,
        i < 36 ? 0.6 + rand() * 0.7 : 1.4 + rand() * 1.0,
        (colour.r + white) * boost,
        (colour.g + white) * boost,
        (colour.b + white) * boost,
        0.009 + rand() * rand() * 0.026,
        3.2,
        -0.35,
        rand(),
      );
    }
    burstGlint(position, color);
  }

  return {
    group,
    confetti(origin, direction) {
      if (direction) d.copy(direction).normalize();
      else d.set(-origin.x * 0.12, 1, -(origin.z - (origin.z < -4.1 ? -5.5 : 0)) * 0.12).normalize();
      const barrel = d.clone();
      u.set(1, 0, 0).addScaledVector(barrel, -barrel.x).normalize();
      if (u.lengthSq() < 0.5) u.set(0, 0, 1);
      v.crossVectors(barrel, u).normalize();
      launch(pieces, origin, barrel, 420, false);
      launch(streamers, origin, barrel, 16, true);
      sparkle(origin, 0xffd58a);
      confettiUntil = time + LIFE + 1;
    },
    sparkle,
    update(s: FrameState) {
      const dt = s.dt;
      time += dt;
      uniforms.uTime.value = time;
      uniforms.uLamps.value = s.lamps;
      uniforms.uFlash.value.copy(s.flash);
      const alive = time < confettiUntil;
      for (let i = 0; i < 2; i++) {
        const pool = i === 0 ? pieces : streamers;
        pool.mesh.visible = alive;
        if (pool.dirty) {
          pool.buffer.needsUpdate = true;
          pool.dirty = false;
        }
      }
      motes.update(dt);
      for (let i = 0; i < glints.length; i++) {
        const g = glints[i];
        if (!g.mesh.visible) continue;
        g.age += dt / 0.6;
        g.material.uniforms.uAge.value = Math.min(1, g.age);
        if (g.age >= 1) g.mesh.visible = false;
      }
    },
    dispose() {
      disposables.forEach((x) => x.dispose());
      motes.dispose();
      group.removeFromParent();
    },
  };
}
