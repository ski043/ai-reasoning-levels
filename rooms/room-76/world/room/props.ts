// Small moving things: clock hands, the champagne cork with its foam and
// bubbles, the notes that drift out of the gramophone, and the golden seams
// that show where the room comes apart.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Marker } from './assets';
import { paint } from './balloons';
import type { Bodies } from './bodies';
import { BODY_VERTEX_PARS, litMaterial, type Shared } from './shading';
import { canvas } from './textures';

type Disposable = { dispose(): void };

// ------------------------------------------------------------------ clocks
function hand(length: number, width: number, tail: number, spade: boolean): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-width * 0.7, -tail);
  s.lineTo(width * 0.7, -tail);
  s.lineTo(width * 0.45, 0);
  if (spade) {
    s.lineTo(width * 0.4, length * 0.68);
    s.bezierCurveTo(width * 2.6, length * 0.66, width * 2.2, length * 0.84, 0, length);
    s.bezierCurveTo(-width * 2.2, length * 0.84, -width * 2.6, length * 0.66, -width * 0.4, length * 0.68);
  } else {
    s.lineTo(width * 0.14, length);
    s.lineTo(-width * 0.14, length);
  }
  s.lineTo(-width * 0.45, 0);
  const g = new THREE.ShapeGeometry(s, 8);
  g.deleteAttribute('uv');
  return g;
}

export function createClocks(shared: Shared, bodies: Bodies, markers: Marker[]) {
  const disposables: Disposable[] = [];
  const material = litMaterial(shared, { name: 'hands', lm: null, vcolor: true, vpbr: true, envIntensity: 0.9 });
  disposables.push(material);
  const clocks: { h: THREE.Object3D; m: THREE.Object3D; s: THREE.Object3D }[] = [];
  for (const mk of markers.filter((m) => m.name.startsWith('m_clock'))) {
    const R = mk.extras.radius!;
    const face = new THREE.Group();
    face.position.fromArray(mk.pos);
    face.quaternion.fromArray(mk.quat!);
    const step = R * 0.018;
    const make = (g: THREE.BufferGeometry, color: number, z: number) => {
      disposables.push(g);
      const mesh = new THREE.Mesh(paint(g, color, 0.85, 0.28), material);
      mesh.position.z = z;
      face.add(mesh);
      return mesh;
    };
    const h = make(hand(R * 0.55, R * 0.05, R * 0.14, true), 0x0d0f18, -step * 2.6);
    const m = make(hand(R * 0.84, R * 0.038, R * 0.18, true), 0x0d0f18, -step * 1.7);
    const s = make(hand(R * 0.86, R * 0.014, R * 0.26, false), 0x8c1810, -step * 0.9);
    const cap = new THREE.SphereGeometry(R * 0.055, 14, 10);
    cap.deleteAttribute('uv');
    make(cap, 0xe0b561, -step * 1.1).scale.z = 0.6;
    clocks.push({ h, m, s });
    bodies.follow(mk.parent).add(face);
  }
  const set = (hours: number, minutes: number, seconds: number) => {
    const turn = Math.PI * 2;
    for (const c of clocks) {
      c.h.rotation.z = -(((hours % 12) + minutes / 60 + seconds / 3600) / 12) * turn;
      c.m.rotation.z = -((minutes + seconds / 60) / 60) * turn;
      c.s.rotation.z = -(Math.floor(seconds) / 60) * turn;
    }
  };
  set(23, 57, 0);
  return { set, disposables };
}

// ------------------------------------------------------------------ champagne
export function createChampagne(shared: Shared, bodies: Bodies, markers: Marker[], home: THREE.Group) {
  const disposables: Disposable[] = [];
  const corkMarker = markers.find((m) => m.name === 'm_cork')!;
  const bottle = bodies.follow(corkMarker.parent);
  const material = litMaterial(shared, { name: 'cork', lm: null, vcolor: true, vpbr: true });

  // cork and its wire cage, standing on the neck
  const V = (x: number, y: number) => new THREE.Vector2(x, y);
  const body = new THREE.LatheGeometry([V(0, -0.012), V(0.0105, -0.012), V(0.0105, 0.012), V(0.0165, 0.018), V(0.0172, 0.032), V(0.0125, 0.04), V(0, 0.042)], 24);
  body.deleteAttribute('uv');
  const cap = new THREE.CylinderGeometry(0.0145, 0.0145, 0.004, 24).translate(0, 0.043, 0);
  cap.deleteAttribute('uv');
  const parts = [paint(body, 0xb98f5c, 0, 0.8), paint(cap, 0xe0b561, 1, 0.3)];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.012, 0.046, Math.sin(a) * 0.012),
      new THREE.Vector3(Math.cos(a) * 0.0195, 0.026, Math.sin(a) * 0.0195),
      new THREE.Vector3(Math.cos(a) * 0.0155, -0.004, Math.sin(a) * 0.0155),
    ]);
    const w = new THREE.TubeGeometry(curve, 8, 0.0011, 4);
    w.deleteAttribute('uv');
    parts.push(paint(w, 0xd8d8dc, 1, 0.25));
  }
  const corkGeo = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  const cork = new THREE.Mesh(corkGeo, material);
  disposables.push(corkGeo, material);

  const restPos = new THREE.Vector3().fromArray(corkMarker.pos);
  const restQuat = new THREE.Quaternion().fromArray(corkMarker.quat ?? [0, 0, 0, 1]);
  const seat = () => {
    bottle.add(cork);
    cork.position.copy(restPos);
    cork.quaternion.copy(restQuat);
  };
  seat();

  // ---------------- foam burst
  const N = 320;
  const seeds = new Float32Array(N * 4);
  let s = 41;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < N * 4; i++) seeds[i] = rnd();
  const foamGeo = new THREE.BufferGeometry();
  foamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  foamGeo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  const start = { value: -100 };
  const origin = { value: new THREE.Vector3() };
  const dir = { value: new THREE.Vector3(0, 1, 0) };
  const px = { value: 800 };
  const foamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: shared.uTime, uStart: start, uOrigin: origin, uDir: dir, uPx: px, uLamps: shared.uLamps },
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float uTime;
      uniform float uStart;
      uniform vec3 uOrigin;
      uniform vec3 uDir;
      uniform float uPx;
      varying float vA;
      void main() {
        float age = uTime - uStart - seed.w * 0.9;
        float span = 0.55 + seed.x * 0.7;
        vec3 spread = vec3(seed.x - 0.5, seed.y - 0.5, seed.z - 0.5);
        vec3 v = uDir * (0.35 + seed.y * 1.5 * (1.0 - seed.w)) + spread * 0.55;
        float a = clamp(age, 0.0, span);
        vec3 p = uOrigin + v * a - vec3(0.0, 2.6 * a * a, 0.0);
        p.y = max(p.y, 0.012);
        vA = (age > 0.0 && age < span) ? 1.0 - age / span : 0.0;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = vA > 0.0 ? (0.006 + seed.z * seed.z * 0.022) * (0.6 + (1.0 - vA)) * uPx * projectionMatrix[1][1] / -mv.z : 0.0;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLamps;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.35, d) * min(1.0, vA * 1.8) * 0.85;
        gl_FragColor = vec4(vec3(0.95, 0.88, 0.7) * (0.28 + 0.6 * uLamps), a);
      }
    `,
  });
  const foam = new THREE.Points(foamGeo, foamMat);
  foam.frustumCulled = false;
  foam.renderOrder = 7;
  home.add(foam);
  disposables.push(foamGeo, foamMat);

  // ---------------- bubbles rising in the two glasses
  const glasses = markers.filter((m) => m.name === 'm_glass');
  const PER = 26;
  const bPos = new Float32Array(glasses.length * PER * 3);
  const bBody = new Float32Array(glasses.length * PER);
  const bSeed = new Float32Array(glasses.length * PER * 2);
  glasses.forEach((g, k) => {
    for (let i = 0; i < PER; i++) {
      const n = k * PER + i;
      const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.028;
      bPos.set([g.pos[0] + Math.cos(a) * r, g.pos[1] - 0.012, g.pos[2] + Math.sin(a) * r], n * 3);
      bBody[n] = bodies.id(g.parent);
      bSeed.set([rnd(), rnd()], n * 2);
    }
  });
  const bubbleGeo = new THREE.BufferGeometry();
  bubbleGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
  bubbleGeo.setAttribute('aBody', new THREE.BufferAttribute(bBody, 1));
  bubbleGeo.setAttribute('seed', new THREE.BufferAttribute(bSeed, 2));
  const fizz = { value: 0.45 };
  const bubbleMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uBodies: shared.uBodies, uTime: shared.uTime, uPx: px, uFizz: fizz },
    vertexShader: /* glsl */ `
      ${BODY_VERTEX_PARS}
      attribute vec2 seed;
      uniform float uTime;
      uniform float uPx;
      uniform float uFizz;
      varying float vA;
      void main() {
        float life = fract(seed.x + uTime * (0.35 + seed.y * 0.55));
        vec3 p = position + vec3(sin(uTime * 3.0 + seed.y * 30.0) * 0.002, life * 0.026 * (0.7 + uFizz), 0.0);
        vec4 mv = viewMatrix * bodyMatrix() * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        vA = uFizz * smoothstep(0.0, 0.2, life) * smoothstep(1.0, 0.8, life);
        gl_PointSize = max(1.0, 0.0032 * uPx * projectionMatrix[1][1] / -mv.z);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vec3(1.0, 0.82, 0.45) * smoothstep(1.0, 0.3, d) * vA * 1.3, 1.0);
      }
    `,
  });
  const bubbles = new THREE.Points(bubbleGeo, bubbleMat);
  bubbles.frustumCulled = false;
  bubbles.renderOrder = 7;
  home.add(bubbles);
  disposables.push(bubbleGeo, bubbleMat);

  let flying = -1;
  const velocity = new THREE.Vector3();
  const spin = new THREE.Vector3();
  let now = 0;
  let splash = -100;

  return {
    disposables,
    pop() {
      if (flying >= 0) return;
      flying = 0;
      const m = bottle.matrix;
      origin.value.copy(restPos).applyMatrix4(m);
      dir.value.set(0, 1, 0).applyQuaternion(restQuat).transformDirection(m);
      start.value = now;
      splash = now;
      home.add(cork);
      cork.position.copy(origin.value);
      velocity.copy(dir.value).multiplyScalar(4.4);
      velocity.x += 0.5;
      velocity.z += 0.45;
      spin.set(9, 4, 13);
    },
    update(t: number, dt: number, pixelScale: number) {
      now = t;
      px.value = pixelScale;
      const age = t - splash;
      fizz.value = 0.45 + (age < 20 ? 0.55 * Math.exp(-age * 0.12) : 0);
      if (flying < 0) return;
      flying += dt;
      if (flying > 14) {
        flying = -1;
        seat();
        return;
      }
      velocity.y -= 7.5 * dt;
      cork.position.addScaledVector(velocity, dt);
      if (cork.position.y < 0.035) {
        cork.position.y = 0.035;
        velocity.y = Math.abs(velocity.y) > 0.5 ? -velocity.y * 0.42 : 0;
        velocity.x *= 0.72;
        velocity.z *= 0.72;
        spin.multiplyScalar(0.6);
        if (velocity.y === 0) cork.rotation.set(0, cork.rotation.y, Math.PI / 2);
      }
      // stay inside the walls
      if (Math.abs(cork.position.x) > 4.8) velocity.x *= -0.5;
      if (Math.abs(cork.position.z) > 3.8) velocity.z *= -0.5;
      if (cork.position.y > 0.036) {
        cork.rotation.x += spin.x * dt;
        cork.rotation.y += spin.y * dt;
        cork.rotation.z += spin.z * dt;
      }
    },
  };
}

// ------------------------------------------------------------------ music notes
export function createNotes(shared: Shared, bodies: Bodies, markers: Marker[]) {
  const horn = markers.find((m) => m.name === 'm_horn')!;
  const [c, g] = canvas(384, 128);
  g.clearRect(0, 0, 384, 128);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '100px "Apple Symbols", "Segoe UI Symbol", serif';
  ['\u266A', '\u266B', '\u2669'].forEach((ch, i) => g.fillText(ch, 64 + i * 128, 68));
  const map = new THREE.CanvasTexture(c);
  const N = 14;
  const seed = new Float32Array(N);
  for (let i = 0; i < N; i++) seed[i] = i / N;
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('uv', quad.attributes.uv);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1));
  geo.instanceCount = N;
  const on = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uMap: { value: map }, uTime: shared.uTime, uOn: on, uOrigin: { value: new THREE.Vector3().fromArray(horn.pos) } },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      uniform vec3 uOrigin;
      varying vec2 vUv;
      varying float vA;
      void main() {
        float life = fract(aSeed + uTime * 0.11);
        float h = fract(sin(aSeed * 91.7) * 437.5);
        vec3 p = (modelMatrix * vec4(uOrigin, 1.0)).xyz;
        // out of the horn towards the room, then up
        p += vec3(sin(life * 5.0 + h * 6.0) * 0.14 + (h - 0.5) * 0.5 * life, life * life * 1.25 + life * 0.12, -life * 0.75 - 0.05);
        vA = smoothstep(0.0, 0.12, life) * smoothstep(1.0, 0.55, life);
        vUv = vec2((floor(h * 2.99) + uv.x) / 3.0, uv.y);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float r = sin(uTime * 1.7 + h * 20.0) * 0.3;
        mv.xy += mat2(cos(r), sin(r), -sin(r), cos(r)) * position.xy * (0.085 + 0.05 * h);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOn;
      varying vec2 vUv;
      varying float vA;
      void main() {
        float a = texture2D(uMap, vUv).a * vA * uOn;
        gl_FragColor = vec4(vec3(2.6, 1.7, 0.6) * a, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  bodies.follow(horn.parent).add(mesh);
  return {
    disposables: [map, quad, geo, mat] as Disposable[],
    set(level: number) {
      on.value = level;
      mesh.visible = level > 0.01;
    },
  };
}

// ------------------------------------------------------------------ seams
export function createSeams(shared: Shared, bodies: Bodies) {
  const parts: THREE.BufferGeometry[] = [];
  const T = 0.024;
  const edge = (name: string, a: [number, number, number], b: [number, number, number]) => {
    const g = new THREE.BoxGeometry(Math.abs(b[0] - a[0]) + T, Math.abs(b[1] - a[1]) + T, Math.abs(b[2] - a[2]) + T);
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g.setAttribute('aBody', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(bodies.id(name)), 1));
    parts.push(g);
  };
  const rect = (name: string, y: number, x: number, z0: number, z1: number) => {
    edge(name, [-x, y, z0], [x, y, z0]);
    edge(name, [-x, y, z1], [x, y, z1]);
    edge(name, [-x, y, z0], [-x, y, z1]);
    edge(name, [x, y, z0], [x, y, z1]);
  };
  rect('static', 0.008, 5.02, -4.2, 4.02);
  rect('ceiling', 3.9, 5.2, -4.2, 4.2);
  for (const [name, x] of [['wall_w', -5.1], ['wall_e', 5.1]] as const) {
    edge(name, [x, 0, -4], [x, 0, 4]);
    edge(name, [x, 3.9, -4], [x, 3.9, 4]);
    edge(name, [x, 0, -4], [x, 3.9, -4]);
    edge(name, [x, 0, 4], [x, 3.9, 4]);
  }
  edge('wall_s', [-5.2, 0, 4.1], [5.2, 0, 4.1]);
  edge('wall_s', [-5.2, 3.9, 4.1], [5.2, 3.9, 4.1]);
  edge('wall_s', [-5.2, 0, 4.1], [-5.2, 3.9, 4.1]);
  edge('wall_s', [5.2, 0, 4.1], [5.2, 3.9, 4.1]);
  for (const [name, k] of [['wall_nw', -1], ['wall_ne', 1]] as const) {
    edge(name, [k * 5.2, 0, -4.1], [k * 1.22, 0, -4.1]);
    edge(name, [k * 5.2, 3.9, -4.1], [0, 3.9, -4.1]);
    edge(name, [k * 5.2, 0, -4.1], [k * 5.2, 3.9, -4.1]);
    edge(name, [0, 3.32, -4.1], [0, 3.9, -4.1]);
  }
  const geo = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  const glow = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: { uBodies: shared.uBodies, uTime: shared.uTime, uGlow: glow },
    vertexShader: /* glsl */ `
      ${BODY_VERTEX_PARS}
      varying vec3 vP;
      void main() {
        vP = position;
        gl_Position = projectionMatrix * viewMatrix * bodyMatrix() * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGlow;
      varying vec3 vP;
      void main() {
        float run = pow(0.5 + 0.5 * sin((vP.x + vP.y * 1.3 + vP.z) * 2.2 - uTime * 2.4), 6.0);
        gl_FragColor = vec4(vec3(1.0, 0.62, 0.2) * uGlow * (3.2 + run * 5.0), 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return {
    mesh,
    disposables: [geo, mat] as Disposable[],
    set(unwrap: number) {
      const k = Math.min(1, unwrap / 0.12);
      glow.value = k * k * (3 - 2 * k);
      mesh.visible = unwrap > 0.001;
    },
  };
}
