// Jellyfish, fish, a siphonophore, a dumbo octopus, and the waiting list.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { NOISE_GLSL, U, WATER_GLSL } from "./shared";
import { labelTexture, seeded } from "./textures";

const rnd = seeded(909);
const range = (a: number, b: number) => a + (b - a) * rnd();

const additive = {
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  transparent: true,
} as const;

// ------------------------------------------------------------------ jellyfish

const bellVertex = /* glsl */ `
  uniform float uPhase;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vLocal;
  void main() {
    vec3 p = position;
    float rim = smoothstep(1.0, -0.15, p.y);
    float beat = 0.5 + 0.5 * sin(uPhase - rim * 1.4);
    p.xz *= 1.0 + 0.1 - 0.3 * beat * rim;
    p.y *= 0.82 + 0.3 * beat;
    p.xz *= 1.0 + 0.035 * sin(atan(p.z, p.x) * 12.0) * rim;
    vLocal = position;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const bellFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  uniform float uGlow;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vLocal;
  ${WATER_GLSL}
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(cameraPosition - vWorld)));
    float edge = pow(1.0 - facing, 2.0);
    float a = atan(vLocal.z, vLocal.x);
    float canals = pow(abs(sin(a * 8.0)), 24.0) * smoothstep(1.0, 0.2, vLocal.y);
    float lace = pow(abs(sin(a * 40.0)), 4.0) * smoothstep(0.25, -0.1, vLocal.y);
    vec3 color = uColor * (0.05 + edge * 0.85 + canals * 0.3 + lace * 0.6);
    gl_FragColor = vec4(color * uStrength * uGlow * (1.0 - waterFog(vWorld, 0.045)), 1.0);
  }`;

const tentacleVertex = /* glsl */ `
  attribute float along;
  attribute float key;
  uniform float uTime;
  uniform float uPhase;
  varying vec3 vWorld;
  varying float vAlong;
  void main() {
    vec3 p = position;
    float beat = 0.5 + 0.5 * sin(uPhase - 1.4);
    p.xz *= mix(1.0, 1.1 - 0.3 * beat, 1.0 - along);
    p.x += sin(along * 7.0 - uTime * 1.7 + key * 30.0) * 0.22 * along;
    p.z += cos(along * 5.0 - uTime * 1.3 + key * 17.0) * 0.22 * along;
    vAlong = along;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const tentacleFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  uniform float uGlow;
  varying vec3 vWorld;
  varying float vAlong;
  ${WATER_GLSL}
  void main() {
    float beads = 0.55 + 0.45 * pow(abs(sin(vAlong * 46.0)), 8.0);
    float fade = (1.0 - vAlong) * 0.75;
    gl_FragColor = vec4(uColor * fade * beads * uStrength * uGlow * (1.0 - waterFog(vWorld, 0.045)), 1.0);
  }`;

function ribbon(angle: number, radius: number, length: number, width: number, key: number, frill = 0) {
  const geometry = new THREE.PlaneGeometry(width, length, 1, 26);
  geometry.translate(0, -length / 2, 0);
  const p = geometry.attributes.position;
  const along = new Float32Array(p.count);
  const keys = new Float32Array(p.count).fill(key);
  for (let i = 0; i < p.count; i++) {
    const a = Math.min(1, Math.max(0, -p.getY(i) / length));
    along[i] = a;
    const x = p.getX(i) * (1 - a * 0.7) + Math.sin(a * 40) * frill * Math.sign(p.getX(i));
    p.setXYZ(
      i,
      Math.cos(angle) * radius - Math.sin(angle) * x,
      p.getY(i),
      Math.sin(angle) * radius + Math.cos(angle) * x,
    );
  }
  geometry.setAttribute("along", new THREE.BufferAttribute(along, 1));
  geometry.setAttribute("key", new THREE.BufferAttribute(keys, 1));
  return geometry;
}

const bellGeometry = new THREE.SphereGeometry(1, 48, 22, 0, Math.PI * 2, 0, Math.PI * 0.56);
let tentacleGeometry: THREE.BufferGeometry | null = null;

export class Jelly {
  group = new THREE.Group();
  phase = rnd() * 10;
  speed = range(1.5, 2.3);
  private uniforms: Record<string, THREE.IUniform>;

  constructor(color: number, size: number, strength = 1) {
    this.uniforms = {
      uColor: { value: new THREE.Color(color) },
      uStrength: { value: strength },
      uPhase: { value: 0 },
      uTime: U.time,
      uGlow: U.glow,
    };
    if (!tentacleGeometry) {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 34; i++) parts.push(ribbon((i / 34) * Math.PI * 2, 0.95, range(1.6, 3.6), 0.022, rnd()));
      for (let i = 0; i < 4; i++) parts.push(ribbon((i / 4) * Math.PI * 2, 0.16, 2.1, 0.22, rnd(), 0.05));
      tentacleGeometry = mergeGeometries(parts)!;
    }
    const bell = new THREE.Mesh(
      bellGeometry,
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: bellVertex, fragmentShader: bellFragment, side: THREE.DoubleSide, ...additive }),
    );
    const heart = new THREE.Group();
    const organ = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(0.55 * strength), ...additive });
    for (let i = 0; i < 4; i++) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 8, 24, Math.PI * 1.5), organ);
      const a = (i / 4) * Math.PI * 2;
      arc.position.set(Math.cos(a) * 0.27, 0.42, Math.sin(a) * 0.27);
      arc.rotation.set(Math.PI / 2, 0, a);
      heart.add(arc);
    }
    const tail = new THREE.Mesh(
      tentacleGeometry,
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: tentacleVertex, fragmentShader: tentacleFragment, side: THREE.DoubleSide, ...additive }),
    );
    tail.frustumCulled = false;
    this.group.add(bell, heart, tail);
    this.group.scale.setScalar(size);
  }

  update(dt: number, strength?: number) {
    this.phase += dt * this.speed;
    this.uniforms.uPhase.value = this.phase;
    if (strength !== undefined) this.uniforms.uStrength.value = strength;
  }
}

function drifters() {
  const spec: [number, number, number, number, number, number][] = [
    // x, y, z, size, colour, strength
    [-3.4, 2.6, -8.5, 0.42, 0x35d8ff, 1],
    [2.7, 3.4, -10.5, 0.62, 0xff52b4, 0.9],
    [6.6, 4.2, -15, 0.9, 0x8a6bff, 0.9],
    [-6.5, 4.8, -16, 1.3, 0xffa04a, 0.75],
    [0.9, 5.4, -13, 0.34, 0x4affc0, 1],
    [-2.2, -0.2, -12, 0.3, 0xff7ad0, 1],
    [8, 5.5, -22, 1.8, 0x3fa8ff, 0.8],
    [1.8, 1.2, -6.4, 0.17, 0x8ffff0, 1],
    [-4.8, 1.0, -7.2, 0.21, 0xc79bff, 1],
    // two that keep the middle of the window company
    [-0.7, 2.5, -8.8, 0.33, 0x7fd8ff, 1],
    [-1.9, 1.1, -9.6, 0.27, 0xffb27a, 1],
  ];
  const group = new THREE.Group();
  const list = spec.map(([x, y, z, size, color, strength]) => {
    const jelly = new Jelly(color, size, strength);
    group.add(jelly.group);
    return { jelly, home: new THREE.Vector3(x, y, z), key: rnd() * 40, lift: 0 };
  });
  return {
    group,
    update(dt: number) {
      const t = U.time.value;
      const flee = U.flee.value;
      for (const d of list) {
        d.jelly.update(dt);
        // each beat pushes the bell upward, then it sinks again
        d.lift += (Math.max(0, Math.cos(d.jelly.phase - 1)) * 0.16 - 0.05) * dt;
        d.lift *= 1 - dt * 0.12;
        const away = 1 + flee * 2.2;
        d.jelly.group.position.set(
          d.home.x * away + Math.sin(t * 0.07 + d.key) * 1.1,
          d.home.y + d.lift * 2 + Math.sin(t * 0.11 + d.key * 2) * 0.35 + flee * 2.5,
          Math.min(d.home.z + Math.cos(t * 0.06 + d.key) * 0.9 - flee * 9, -4.6),
        );
        d.jelly.group.rotation.z = Math.sin(t * 0.2 + d.key) * 0.16;
        d.jelly.group.rotation.x = Math.cos(t * 0.17 + d.key) * 0.12;
      }
    },
  };
}

// ----------------------------------------------------------------- the school

function school() {
  const body = new THREE.SphereGeometry(0.5, 14, 8);
  body.scale(0.34, 0.085, 0.045);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    if (x < 0) p.setZ(i, p.getZ(i) * (1 + x * 3.5));
    if (x < 0) p.setY(i, p.getY(i) * (1 + x * 3.2));
  }
  body.computeVertexNormals();
  const tail = new THREE.BufferGeometry();
  tail.setAttribute("position", new THREE.Float32BufferAttribute([-0.15, 0, 0, -0.23, 0.04, 0, -0.205, 0, 0, -0.15, 0, 0, -0.205, 0, 0, -0.23, -0.04, 0], 3));
  tail.computeVertexNormals();
  tail.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(12), 2));
  const geometry = mergeGeometries([body.toNonIndexed(), tail])!;
  const count = 150;
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { uTime: U.time, uLamp: U.lamp, uGlow: U.glow },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorld;
        varying vec3 vLocal;
        varying vec3 vNormal;
        void main() {
          vec3 p = position;
          float phase = instanceMatrix[3].x * 3.0 + instanceMatrix[3].y * 7.0;
          p.z += sin(p.x * 18.0 + uTime * 11.0 + float(gl_InstanceID)) * 0.028 * smoothstep(0.08, -0.23, p.x);
          vLocal = position;
          vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vWorld = world.xyz;
          vNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uLamp;
        uniform float uGlow;
        varying vec3 vWorld;
        varying vec3 vLocal;
        varying vec3 vNormal;
        ${WATER_GLSL}
        void main() {
          vec3 n = normalize(vNormal);
          if (!gl_FrontFacing) n = -n;
          vec3 v = normalize(cameraPosition - vWorld);
          float rim = pow(1.0 - abs(dot(n, v)), 2.0);
          vec3 color = vec3(0.012, 0.035, 0.055) + vec3(0.05, 0.16, 0.25) * rim;
          color += vec3(0.3, 0.2, 0.11) * uLamp * pow(max(dot(n, vec3(0.0, 0.1, 1.0)), 0.0), 2.0) / (1.0 + distance(vWorld, vec3(0.0, 1.9, -3.4)) * 0.3);
          float line = smoothstep(0.011, 0.0, abs(vLocal.y + 0.006));
          float dots = step(0.55, fract(vLocal.x * 46.0));
          color += vec3(0.1, 0.95, 0.85) * line * dots * uGlow * 1.2;
          float eye = smoothstep(0.012, 0.006, length(vLocal.xy - vec2(0.118, 0.006)));
          color += vec3(0.6, 0.9, 1.0) * eye * 0.5;
          gl_FragColor = vec4(underwater(color, vWorld, 0.05), 1.0);
        }`,
    }),
    count,
  );
  mesh.frustumCulled = false;
  const fish = Array.from({ length: count }, () => ({
    offset: new THREE.Vector3(range(-1, 1), range(-1, 1), range(-1, 1)).normalize().multiplyScalar(Math.pow(rnd(), 0.45)),
    lag: rnd() * 2.4,
    wobble: rnd() * 30,
    size: range(0.75, 1.3),
  }));
  const at = (t: number, out: THREE.Vector3) =>
    out.set(
      8 * Math.sin(t * 0.105) + 1.5 * Math.sin(t * 0.31),
      2.0 + 1.6 * Math.sin(t * 0.17),
      -11.5 + 4.6 * Math.cos(t * 0.21),
    );
  const here = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const forward = new THREE.Vector3(1, 0, 0);
  return {
    mesh,
    update() {
      const flee = U.flee.value;
      for (let i = 0; i < count; i++) {
        const f = fish[i];
        const t = U.time.value - f.lag;
        at(t, here);
        at(t + 0.4, ahead);
        here.x += f.offset.x * 2.1 + Math.sin(t * 1.3 + f.wobble) * 0.13;
        here.y += f.offset.y * 0.85 + Math.sin(t * 1.7 + f.wobble * 2) * 0.1;
        here.z += f.offset.z * 1.2;
        ahead.x += f.offset.x * 2.1;
        ahead.y += f.offset.y * 0.85;
        ahead.z += f.offset.z * 1.2;
        here.x += f.offset.x * flee * 22;
        here.y += (f.offset.y + 0.6) * flee * 9;
        here.z -= flee * 14;
        here.z = Math.min(here.z, -5);
        quaternion.setFromUnitVectors(forward, ahead.sub(here).normalize());
        matrix.compose(here, quaternion, scale.setScalar(f.size));
        mesh.setMatrixAt(i, matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// -------------------------------------------------------------- siphonophore

// Many small animals on one long thread: swimming bells at the front, then
// glowing knots, each trailing a fishing line.
function siphonophore() {
  const count = 160;
  const bells = 9;
  const strands = 46;
  const links = 9;
  const group = new THREE.Group();

  const bead = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 12, 10),
    new THREE.MeshBasicMaterial({ ...additive }),
    count,
  );
  bead.frustumCulled = false;
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) bead.setColorAt(i, color.set(0x000000));

  const lines = (vertices: number) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    const material = new THREE.LineBasicMaterial({ vertexColors: true, ...additive });
    const line = new THREE.LineSegments(geometry, material);
    line.frustumCulled = false;
    return {
      line,
      position: geometry.attributes.position as THREE.BufferAttribute,
      color: geometry.attributes.color as THREE.BufferAttribute,
    };
  };
  const stem = lines((count - 1) * 2);
  const tentacles = lines(strands * links * 2);
  group.add(bead, stem.line, tentacles.line);

  const points = Array.from({ length: count }, () => new THREE.Vector3());
  const matrix = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const along = (i: number, t: number, out: THREE.Vector3) => {
    const u = i * 0.055;
    const head = t * 0.045;
    out.set(
      Math.sin(head * 1.3 - u * 0.36) * 9 + Math.sin(t * 0.5 - u * 2.1) * 0.24,
      4.3 + Math.sin(head * 2.1 - u * 0.62) * 1.4 + Math.cos(t * 0.63 - u * 2.6) * 0.2,
      -13.5 + Math.cos(head * 1.3 - u * 0.36) * 3.5,
    );
  };
  const hue = (i: number) => 0.52 + 0.14 * Math.sin(i * 0.05);

  return {
    mesh: group,
    update() {
      const t = U.time.value;
      const glow = U.glow.value * (1 - U.flee.value);
      for (let i = 0; i < count; i++) {
        along(i, t, points[i]);
        const beat = 0.5 + 0.5 * Math.sin(t * 2.2 - i * 0.21);
        p.copy(points[i]);
        if (i < bells) {
          p.x += (i % 2 ? 0.09 : -0.09) * (1 - i / 14);
          const size = 0.1 * (0.85 + beat * 0.3);
          matrix.compose(p, q, s.set(size, size * 1.35, size));
          color.setHSL(0.52, 0.7, 0.55).multiplyScalar(glow * 0.3);
        } else {
          const knot = i % 4 === 0 ? 0.05 : 0.014 + 0.006 * ((i * 7) % 3);
          p.y += Math.sin(i * 2.4) * 0.03;
          matrix.compose(p, q, s.setScalar(knot * (0.8 + beat * 0.4) * (1 - 0.45 * (i / count))));
          color.setHSL(hue(i), 0.85, 0.55).multiplyScalar(glow * (0.14 + beat * beat * 0.6));
        }
        bead.setMatrixAt(i, matrix);
        bead.setColorAt(i, color);
      }
      for (let i = 0; i < count - 1; i++) {
        color.setHSL(hue(i), 0.8, 0.5).multiplyScalar(glow * 0.22 * (1 - 0.6 * (i / count)));
        for (let e = 0; e < 2; e++) {
          const v = points[i + e];
          stem.position.setXYZ(i * 2 + e, v.x, v.y, v.z);
          stem.color.setXYZ(i * 2 + e, color.r, color.g, color.b);
        }
      }
      for (let k = 0; k < strands; k++) {
        const i = bells + Math.floor((k / strands) * (count - bells - 1));
        const length = 0.45 + 0.75 * Math.abs(Math.sin(k * 7.3));
        let x = points[i].x;
        let y = points[i].y;
        let z = points[i].z;
        for (let j = 0; j < links; j++) {
          const at = (k * links + j) * 2;
          const fade = glow * 0.3 * (1 - j / links);
          tentacles.position.setXYZ(at, x, y, z);
          y -= length / links;
          x += Math.sin(t * 1.1 + k + j * 0.8) * 0.035;
          z += Math.cos(t * 0.8 + k * 2 + j * 0.6) * 0.02;
          tentacles.position.setXYZ(at + 1, x, y, z);
          color.setHSL(hue(i) + 0.05, 0.7, 0.55).multiplyScalar(fade);
          tentacles.color.setXYZ(at, color.r, color.g, color.b);
          tentacles.color.setXYZ(at + 1, color.r, color.g, color.b);
        }
      }
      bead.instanceMatrix.needsUpdate = true;
      bead.instanceColor!.needsUpdate = true;
      stem.position.needsUpdate = stem.color.needsUpdate = true;
      tentacles.position.needsUpdate = tentacles.color.needsUpdate = true;
    },
  };
}

// ------------------------------------------------------------- dumbo octopus

function octopus() {
  const group = new THREE.Group();
  const skin = new THREE.ShaderMaterial({
    uniforms: { uTime: U.time, uLamp: U.lamp, uGlow: U.glow },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      void main() {
        vec3 p = position;
        if (p.y < 0.0) {
          float a = atan(p.z, p.x);
          float d = -p.y;
          p.xz *= 1.0 + d * (0.35 * sin(uTime * 2.2 - d * 3.0) + 0.25 * sin(a * 8.0) * d);
        }
        vLocal = p;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLamp;
      uniform float uGlow;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      ${NOISE_GLSL}
      ${WATER_GLSL}
      void main() {
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        float facing = abs(dot(n, normalize(cameraPosition - vWorld)));
        float web = pow(abs(cos(atan(vLocal.z, vLocal.x) * 4.0)), 20.0) * step(vLocal.y, 0.0);
        float mottle = vnoise(vLocal * 17.0) * 0.6 + vnoise(vLocal * 48.0) * 0.4;
        vec3 color = vec3(0.16, 0.042, 0.035) * (0.4 + 0.6 * max(n.y, 0.0)) * (0.55 + mottle * 0.9);
        color += vec3(0.3, 0.9, 0.85) * step(0.8, vnoise(vLocal * 31.0 + 4.0)) * 0.12 * uGlow;
        color += vec3(0.95, 0.28, 0.2) * pow(1.0 - facing, 2.5) * 0.55 * uGlow;
        color += vec3(1.0, 0.45, 0.35) * web * 0.14;
        color += vec3(0.45, 0.2, 0.08) * uLamp * max(n.z, 0.0) * 0.4;
        gl_FragColor = vec4(underwater(color, vWorld, 0.045), 1.0);
      }`,
  });
  const mantle = new THREE.Mesh(new THREE.SphereGeometry(0.3, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.55), skin);
  mantle.scale.y = 1.15;
  const skirtProfile = [[0.29, -0.04], [0.3, -0.16], [0.36, -0.3], [0.46, -0.42]].map(([r, y]) => new THREE.Vector2(r, y));
  const skirt = new THREE.Mesh(new THREE.LatheGeometry(skirtProfile, 48), skin);
  group.add(mantle, skirt);
  const ears = [-1, 1].map((side) => {
    const pivot = new THREE.Group();
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 12), skin);
    ear.scale.set(1.25, 0.2, 0.8);
    ear.position.x = side * 0.14;
    pivot.add(ear);
    pivot.position.set(side * 0.2, 0.22, 0);
    group.add(pivot);
    return { pivot, side };
  });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), new THREE.MeshBasicMaterial({ color: 0x020608 }));
    eye.position.set(side * 0.13, 0.04, 0.27);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: 0xdffcff }));
    glint.position.set(side * 0.13 + 0.018, 0.062, 0.318);
    group.add(eye, glint);
  }
  return {
    group,
    update() {
      const t = U.time.value;
      // every so often it comes right up to the glass to look in
      const visit = Math.pow(Math.max(0, Math.sin(t * 0.085 + 0.4)), 3);
      const flee = U.flee.value;
      group.position.set(
        THREE.MathUtils.lerp(-4.6 + Math.sin(t * 0.11) * 2, -0.62 + Math.sin(t * 0.4) * 0.12, visit) - flee * 9,
        THREE.MathUtils.lerp(0.9 + Math.sin(t * 0.23) * 0.8, 1.45 + Math.sin(t * 1.1) * 0.08, visit),
        Math.min(THREE.MathUtils.lerp(-10, -4.35, visit) - flee * 8, -4.2),
      );
      group.rotation.y = Math.sin(t * 0.19) * 0.6 * (1 - visit) + 0.15 * visit;
      group.rotation.z = Math.sin(t * 0.7) * 0.08;
      group.scale.setScalar(0.8);
      for (const { pivot, side } of ears) pivot.rotation.z = side * (0.15 + Math.sin(t * 3.4) * 0.45);
    },
  };
}

// ------------------------------------------------------------- the waiting list

/** One small lantern jellyfish waits outside for every guest on the waiting list. */
function waitingList() {
  const group = new THREE.Group();
  let queue: { jelly: Jelly; label: THREE.Sprite }[] = [];
  const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"} in line`;
  return {
    group,
    set(count: number) {
      const shown = Math.min(count, 7);
      while (queue.length > shown) {
        const last = queue.pop()!;
        group.remove(last.jelly.group, last.label);
        last.label.material.map?.dispose();
        last.label.material.dispose();
      }
      while (queue.length < shown) {
        const jelly = new Jelly(0xffc25a, 0.085, 1.5);
        const label = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: labelTexture(ordinal(queue.length + 1)), transparent: true, depthWrite: false, opacity: 0.8 }),
        );
        label.scale.set(0.36, 0.09, 1);
        group.add(jelly.group, label);
        queue.push({ jelly, label });
      }
    },
    update(dt: number) {
      const t = U.time.value;
      const flee = U.flee.value;
      queue.forEach(({ jelly, label }, i) => {
        jelly.update(dt);
        jelly.group.position.set(
          0.92 - i * 0.29 + Math.sin(t * 0.5 + i) * 0.05 + flee * 6,
          1.42 + Math.sin(t * 0.8 + i * 1.7) * 0.09 + i * 0.075,
          -4.05 - i * 0.2 - flee * 5,
        );
        label.position.copy(jelly.group.position).add(new THREE.Vector3(0, 0.155, 0));
        label.visible = flee < 0.5;
      });
    },
  };
}

export function createCreatures() {
  const group = new THREE.Group();
  const jellies = drifters();
  const fish = school();
  const chain = siphonophore();
  const dumbo = octopus();
  const waiting = waitingList();
  group.add(jellies.group, fish.mesh, chain.mesh, dumbo.group, waiting.group);
  return {
    group,
    setWaiting: waiting.set,
    update(dt: number) {
      jellies.update(dt);
      fish.update();
      chain.update();
      dumbo.update();
      waiting.update(dt);
    },
  };
}
