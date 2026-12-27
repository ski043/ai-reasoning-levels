import * as THREE from "three";
import { pointsMaterial } from "./outside";
import { seeded } from "./textures";

const rand = seeded(424242);

/* ---------------------------------------------------------------- the fire */

export function createFire(at: THREE.Vector3) {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 }, uStill: { value: 0 } };
  const material = (seed: number) =>
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uSeed: { value: seed } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime, uSeed, uStill; varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
        void main() {
          float t = uTime * 1.7;
          vec2 p = vec2(vUv.x * 3.0 + uSeed, vUv.y * 2.4 - t);
          float n = noise(p) * 0.6 + noise(p * 2.3 - vec2(0.0, t)) * 0.4;
          float x = (vUv.x - 0.5) * 2.0 + (noise(vec2(vUv.y * 3.0 - t * 1.4, uSeed)) - 0.5) * 0.7 * vUv.y;
          float shape = (1.0 - smoothstep(0.15, 0.85, abs(x) + vUv.y * 0.55)) * (1.0 - vUv.y);
          float flame = smoothstep(0.12, 0.75, shape * (0.35 + n * 1.5)) * smoothstep(0.0, 0.08, vUv.y);
          vec3 warm = mix(vec3(0.85, 0.10, 0.01), vec3(1.0, 0.52, 0.09), smoothstep(0.2, 0.75, flame));
          warm = mix(warm, vec3(1.0, 0.85, 0.5), smoothstep(0.75, 1.0, flame) * (1.0 - vUv.y));
          vec3 cold = mix(vec3(0.02, 0.2, 0.55), vec3(0.3, 0.9, 1.0), flame);
          gl_FragColor = vec4(mix(warm, cold, uStill) * flame * 0.95, flame);
        }`,
    });
  for (let i = 0; i < 6; i++) {
    const w = 0.3 + rand() * 0.22;
    const h = 0.4 + rand() * 0.3;
    const flame = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), material(i * 7.31));
    flame.position.set(at.x + (i % 3) * 0.045 - 0.04, at.y - 0.06, at.z + (i - 2.5) * 0.105);
    flame.rotation.y = Math.PI / 2 + (rand() - 0.5) * 0.7;
    group.add(flame);
  }
  const count = 70;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const life = new Float32Array(count);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("size", new THREE.BufferAttribute(sizes, 1));
  const emberMat = pointsMaterial();
  const embers = new THREE.Points(geo, emberMat);
  embers.frustumCulled = false;
  group.add(embers);
  const reset = (i: number) => {
    positions.set([at.x + rand() * 0.1 - 0.02, at.y + rand() * 0.1, at.z + (rand() - 0.5) * 0.6], i * 3);
    life[i] = rand();
  };
  for (let i = 0; i < count; i++) reset(i);
  return {
    group,
    uniforms,
    emberMat,
    update(dt: number) {
      uniforms.uTime.value += dt;
      for (let i = 0; i < count; i++) {
        life[i] -= dt * 0.8;
        if (life[i] <= 0) reset(i);
        positions[i * 3] += Math.sin(life[i] * 17 + i) * dt * 0.06;
        positions[i * 3 + 1] += dt * (0.25 + (i % 5) * 0.06);
        positions[i * 3 + 2] += Math.cos(life[i] * 13 + i) * dt * 0.09;
        const glow = Math.max(0, life[i]);
        colors.set([3 * glow, 1.1 * glow * glow, 0.2 * glow * glow], i * 3);
        sizes[i] = 0.012;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      geo.attributes.size.needsUpdate = true;
    },
  };
}

/* ---------------------------------------------------------------- fireworks */

interface Spark {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  r: number; g: number; b: number;
  life: number; max: number;
  drag: number; gravity: number; size: number;
  trail: number; twinkle: boolean;
}

interface Rocket {
  from: THREE.Vector3; to: THREE.Vector3; t: number; duration: number;
  kind: Burst; color: THREE.Color;
}

export type Burst = "peony" | "ring" | "willow" | "heart" | "crackle" | "year";

const PALETTE = [0xff5a7a, 0xffc24a, 0x6ad9ff, 0x9dff7a, 0xd98cff, 0xfff0d0, 0xff8a3a];

function textPoints(text: string): [number, number][] {
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 70;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.font = "bold 66px Didot, 'Bodoni 72', Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 120, 37);
  const data = g.getImageData(0, 0, 240, 70).data;
  const out: [number, number][] = [];
  for (let y = 0; y < 70; y += 3) {
    for (let x = 0; x < 240; x += 3) {
      if (data[(y * 240 + x) * 4 + 3] > 128) out.push([(x - 120) / 120, (35 - y) / 120]);
    }
  }
  return out;
}

export function createFireworks(yearText: string, onBang: (at: THREE.Vector3, kind: Burst) => void, onLaunch: (at: THREE.Vector3) => void) {
  const MAX = 14000;
  const sparks: Spark[] = [];
  const rockets: Rocket[] = [];
  const positions = new Float32Array(MAX * 3);
  const colors = new Float32Array(MAX * 3);
  const sizes = new Float32Array(MAX);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("size", new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  const material = pointsMaterial();
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  const flash = new THREE.Color(0, 0, 0);
  const year = textPoints(yearText);
  let clock = 0;

  const add = (s: Spark) => {
    if (sparks.length < MAX) sparks.push(s);
  };

  function explode(at: THREE.Vector3, kind: Burst, color: THREE.Color) {
    const second = new THREE.Color(PALETTE[Math.floor(rand() * PALETTE.length)]);
    const spark = (vx: number, vy: number, vz: number, over: Partial<Spark> = {}) =>
      add({
        x: at.x, y: at.y, z: at.z, vx, vy, vz,
        r: color.r, g: color.g, b: color.b,
        life: 0, max: 1.8 + rand() * 0.8, drag: 1.25, gravity: 2.2, size: 0.42, trail: 0, twinkle: false,
        ...over,
      });
    const sphere = (): [number, number, number] => {
      const u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      return [s * Math.cos(a), u, s * Math.sin(a)];
    };
    if (kind === "peony" || kind === "crackle") {
      for (let i = 0; i < 260; i++) {
        const [x, y, z] = sphere();
        const speed = i % 3 === 0 ? 6.5 : 12 + rand();
        const c = i % 3 === 0 ? second : color;
        spark(x * speed, y * speed, z * speed, {
          r: c.r, g: c.g, b: c.b, trail: kind === "peony" && i % 3 ? 0.06 : 0, twinkle: kind === "crackle",
        });
      }
    } else if (kind === "willow") {
      for (let i = 0; i < 150; i++) {
        const [x, y, z] = sphere();
        const speed = 8 + rand() * 2;
        spark(x * speed, y * speed + 1.5, z * speed, { r: 1, g: 0.72, b: 0.32, max: 3.6 + rand(), drag: 1.1, gravity: 2.6, trail: 0.035, size: 0.34 });
      }
    } else if (kind === "ring") {
      const tilt = rand() * 1.2 - 0.6;
      for (let i = 0; i < 90; i++) {
        const a = (i / 90) * Math.PI * 2;
        spark(Math.cos(a) * 11, Math.sin(a) * 11 * Math.cos(tilt), Math.sin(a) * 11 * Math.sin(tilt), { drag: 1.2, gravity: 1.4, size: 0.55 });
        if (i % 3 === 0) spark(Math.cos(a) * 4.5, Math.sin(a) * 4.5, 0, { r: second.r, g: second.g, b: second.b, gravity: 1.4 });
      }
    } else if (kind === "heart") {
      for (let i = 0; i < 120; i++) {
        const t = (i / 120) * Math.PI * 2;
        const x = 16 * Math.sin(t) ** 3;
        const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        spark(x * 0.72, y * 0.72, 0, { r: 1, g: 0.18, b: 0.36, drag: 1.3, gravity: 0.7, max: 2.4, size: 0.55 });
      }
    } else {
      // the new year, written in light, facing the tower
      const toTower = Math.atan2(-at.x, -at.z);
      const cos = Math.cos(toTower), sin = Math.sin(toTower);
      for (const [px, py] of year) {
        const vx = px * 30, vy = py * 30;
        spark(vx * cos, vy, -vx * sin, { r: 1, g: 0.78, b: 0.34, drag: 1.5, gravity: 0.35, max: 4.2 + rand() * 0.5, size: 0.62, twinkle: true });
      }
    }
    flash.r += color.r * 0.5;
    flash.g += color.g * 0.5;
    flash.b += color.b * 0.5;
    onBang(at, kind);
  }

  return {
    points,
    material,
    flash,
    /** A burst that is simply there, already opening: used when time is about to stop. */
    bloom(to: THREE.Vector3, kind: Burst) {
      explode(to, kind, new THREE.Color(PALETTE[Math.floor(rand() * PALETTE.length)]));
    },
    launch(to: THREE.Vector3, kind: Burst, delay = 0) {
      const from = new THREE.Vector3(to.x * 0.9, GROUND_Y + 2, to.z * 0.9);
      rockets.push({ from, to, t: -delay, duration: 1.3 + rand() * 0.4, kind, color: new THREE.Color(PALETTE[Math.floor(rand() * PALETTE.length)]) });
    },
    /** `speed` 0 leaves every spark hanging where it is. */
    update(dt: number, speed: number) {
      const step = dt * speed;
      clock += step;
      for (let i = rockets.length - 1; i >= 0; i--) {
        const k = rockets[i];
        const before = k.t;
        k.t += step;
        if (before <= 0 && k.t > 0) onLaunch(k.from);
        if (k.t <= 0) continue;
        const u = Math.min(1, k.t / k.duration);
        const e = 1 - (1 - u) * (1 - u);
        const p = k.from.clone().lerp(k.to, e);
        if (step > 0) {
          add({ x: p.x, y: p.y, z: p.z, vx: (rand() - 0.5), vy: -1, vz: (rand() - 0.5), r: 1, g: 0.7, b: 0.35, life: 0, max: 0.5, drag: 1, gravity: 1, size: 0.25, trail: 0, twinkle: false });
        }
        if (u >= 1) {
          rockets.splice(i, 1);
          explode(k.to, k.kind, k.color);
        }
      }
      let n = 0;
      let kept = 0;
      for (let i = 0; i < sparks.length; i++) {
        const s = sparks[i];
        s.life += step;
        if (s.life >= s.max) continue;
        const drag = Math.exp(-s.drag * step);
        s.vx *= drag;
        s.vy = s.vy * drag - s.gravity * step;
        s.vz *= drag;
        s.x += s.vx * step;
        s.y += s.vy * step;
        s.z += s.vz * step;
        sparks[kept++] = s;
        const age = s.life / s.max;
        let glow = (1 - age * age) * 2.4;
        if (s.twinkle && age > 0.45) glow *= Math.sin(clock * 40 + i * 1.7) > 0 ? 1.4 : 0.15;
        positions[n * 3] = s.x;
        positions[n * 3 + 1] = s.y;
        positions[n * 3 + 2] = s.z;
        colors[n * 3] = s.r * glow;
        colors[n * 3 + 1] = s.g * glow;
        colors[n * 3 + 2] = s.b * glow;
        sizes[n] = s.size;
        n++;
        if (s.trail && step > 0 && rand() < s.trail * 6 * Math.min(1, step * 60)) {
          add({ ...s, vx: s.vx * 0.1, vy: s.vy * 0.1, vz: s.vz * 0.1, life: 0, max: 0.55, size: s.size * 0.55, trail: 0, gravity: 0.6 });
        }
      }
      // the loop above also visited the trail sparks it added, so this only drops the dead
      sparks.length = kept;
      geo.setDrawRange(0, n);
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      geo.attributes.size.needsUpdate = true;
      flash.multiplyScalar(Math.exp(-3 * step));
    },
  };
}
const GROUND_Y = -22;

/* ---------------------------------------------------------------- confetti */

export function createConfetti(count = 900) {
  const geo = new THREE.PlaneGeometry(0.028, 0.05);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: true }), count);
  mesh.frustumCulled = false;
  const pieces = Array.from({ length: count }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), a: new THREE.Euler(), s: new THREE.Vector3(), age: 99, floor: 0.02 }));
  const colors = [0xffd36a, 0xffd36a, 0xfff2d0, 0xc0392b, 0x2aa59a, 0xd8d8e8];
  const c = new THREE.Color();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {
    mesh.setColorAt(i, c.setHex(colors[i % colors.length]).multiplyScalar(0.8));
    mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
  }
  let next = 0;
  let alive = 0;
  return {
    mesh,
    burst(from: THREE.Vector3, n: number, spread: number, lift: number) {
      for (let i = 0; i < n; i++) {
        const piece = pieces[next];
        next = (next + 1) % count;
        piece.p.set(from.x + (rand() - 0.5) * spread, from.y + (rand() - 0.5) * 0.3, from.z + (rand() - 0.5) * spread);
        piece.v.set((rand() - 0.5) * 2.4, lift * rand(), (rand() - 0.5) * 2.4);
        piece.a.set(rand() * 6, rand() * 6, rand() * 6);
        piece.s.set((rand() - 0.5) * 9, (rand() - 0.5) * 9, (rand() - 0.5) * 9);
        piece.age = 0;
        piece.floor = 0.016 + rand() * 0.01;
      }
      alive = 40;
    },
    update(dt: number, speed: number) {
      if (alive <= 0 || speed === 0) return;
      const step = dt * speed;
      alive -= step;
      for (let i = 0; i < count; i++) {
        const piece = pieces[i];
        if (piece.age > 39) continue;
        piece.age += step;
        if (piece.p.y > piece.floor) {
          piece.v.y -= 3 * step;
          piece.v.multiplyScalar(Math.exp(-1.9 * step));
          piece.p.addScaledVector(piece.v, step);
          piece.p.x += Math.sin(piece.age * 3 + i) * step * 0.14;
          piece.a.x += piece.s.x * step;
          piece.a.y += piece.s.y * step;
          piece.a.z += piece.s.z * step;
        } else {
          piece.p.y = piece.floor;
          piece.a.set(-Math.PI / 2, 0, piece.a.z);
        }
        const size = piece.age > 36 ? Math.max(0, (39 - piece.age) / 3) : 1;
        m.compose(piece.p, q.setFromEuler(piece.a), new THREE.Vector3(size, size, size));
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/* ---------------------------------------------------------------- champagne that forgets to fall */

export function createDroplets(count = 130) {
  const mesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xffd47a, emissive: 0x6a4a10, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.85, envMapIntensity: 2 }),
    count,
  );
  mesh.frustumCulled = false;
  mesh.visible = false;
  const seeds = Array.from({ length: count }, (_, i) => ({ t: i / count, r: 0.006 + rand() * rand() * 0.028, a: rand() * 6.28, w: rand() }));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  return {
    mesh,
    /** `amount` grows from 0 to 1 as the ribbon of champagne unwinds from the bottle. */
    update(time: number, amount: number, from: THREE.Vector3) {
      mesh.visible = amount > 0.001;
      if (!mesh.visible) return;
      for (let i = 0; i < count; i++) {
        const d = seeds[i];
        const u = d.t * amount;
        const angle = u * 11 + time * 0.35 + d.a * 0.05;
        const radius = u * 1.5 + 0.02;
        p.set(
          from.x + Math.cos(angle) * radius + Math.sin(time + d.a) * 0.03 + u * 1.5,
          from.y + u * 1.7 + Math.sin(time * 1.3 + d.a) * 0.05,
          from.z + Math.sin(angle) * radius * 0.8 - u * 0.4,
        );
        const wobble = 1 + Math.sin(time * 5 + d.a * 3) * 0.14;
        const size = d.r * Math.min(1, amount * 3);
        s.set(size * wobble, size / wobble, size);
        mesh.setMatrixAt(i, m.compose(p, q, s));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
