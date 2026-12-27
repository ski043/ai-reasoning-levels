/**
 * Sparks on the GPU: each particle's whole flight is a formula of its start
 * position, velocity and age, so thousands cost almost nothing per frame.
 * Used for the fireworks, for the whale's stardust and for confetti-like dust.
 */
import * as THREE from "three";
import { canvas, SERIF_FONT } from "./textures";

const MAX = 42000;

export interface Spark {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  colour: THREE.Color;
  life: number;
  size: number;
  drag?: number;
  gravity?: number;
  delay?: number;
  twinkle?: number;
}

export interface Burst {
  position: THREE.Vector3;
  colour: THREE.Color;
  strength: number;
}

const PALETTE = [
  new THREE.Color(1.0, 0.72, 0.28),
  new THREE.Color(1.0, 0.25, 0.22),
  new THREE.Color(0.3, 0.75, 1.0),
  new THREE.Color(0.45, 1.0, 0.55),
  new THREE.Color(0.85, 0.4, 1.0),
  new THREE.Color(1.0, 0.92, 0.82),
  new THREE.Color(1.0, 0.42, 0.66),
];

export type Shell = "peony" | "willow" | "ring" | "chrysanthemum" | "crackle";

export function createFireworks(events: { onLaunch: (from: THREE.Vector3) => void; onBurst: (b: Burst, shell: Shell | "text") => void }) {
  const geometry = new THREE.BufferGeometry();
  const attr = (name: string, size: number) => {
    const a = new THREE.BufferAttribute(new Float32Array(MAX * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  };
  const position = attr("position", 3);
  const velocity = attr("aVel", 3);
  const colour = attr("aColor", 3);
  const timing = attr("aTiming", 4); // birth, life, size, twinkle
  const physics = attr("aPhysics", 2); // drag, gravity
  for (let i = 0; i < MAX; i++) timing.setXY(i, -1000, 0);

  const uniforms = { uTime: { value: 0 }, uScale: { value: 500 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aVel, aColor; attribute vec4 aTiming; attribute vec2 aPhysics;
      uniform float uTime, uScale; varying vec3 vColor;
      void main(){
        float t = uTime - aTiming.x;
        float life = aTiming.y;
        if (t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        float k = max(aPhysics.x, 0.05);
        float e = (1.0 - exp(-k * t)) / k;
        vec3 p = position + aVel * e;
        p.y -= aPhysics.y * (t - e) / k;
        vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float age = t / life;
        // w: 1 twinkles, 2 holds its light (sky lettering), 3 both
        float hold = step(1.5, aTiming.w);
        float fade = mix(pow(1.0 - age, 1.4), 1.0 - smoothstep(0.55, 1.0, age), hold) * smoothstep(0.0, 0.03, t);
        float tw = 1.0;
        if (mod(aTiming.w, 2.0) > 0.5 && age > 0.35) tw = step(0.5, fract(sin(floor(uTime * 16.0) * 12.9898 + position.x + aVel.x * 78.233) * 43758.5453)) * 2.0;
        float px = aTiming.z * projectionMatrix[1][1] * uScale / -mv.z;
        gl_PointSize = clamp(px * (1.0 - age * mix(0.4, 0.15, hold)), 1.6, 40.0);
        vColor = aColor * fade * tw * clamp(px * 0.6, 0.35, 1.0) * 3.2;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main(){
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float core = smoothstep(0.55, 0.0, r);
        float glow = max(0.0, 1.0 - r);
        gl_FragColor = vec4(vColor * (core + glow * glow * 0.45), 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    uniforms.uScale.value = (target ? target.height : renderer.domElement.height) / 2;
  };

  let cursor = 0;
  let now = 0;
  let dirtyFrom = MAX;
  let dirtyTo = 0;

  const emit = (s: Spark) => {
    const i = cursor;
    cursor = (cursor + 1) % MAX;
    position.setXYZ(i, s.position.x, s.position.y, s.position.z);
    velocity.setXYZ(i, s.velocity.x, s.velocity.y, s.velocity.z);
    colour.setXYZ(i, s.colour.r, s.colour.g, s.colour.b);
    timing.setXYZW(i, now + (s.delay ?? 0), s.life, s.size, s.twinkle ?? 0);
    physics.setXY(i, s.drag ?? 1.2, s.gravity ?? 3);
    dirtyFrom = Math.min(dirtyFrom, i);
    dirtyTo = Math.max(dirtyTo, i + 1);
  };

  const randomDirection = () => {
    const z = Math.random() * 2 - 1;
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z);
  };

  /** Scheduled future events (rocket arrivals, secondary crackles). */
  const pending: { at: number; run: () => void }[] = [];

  const burst = (at: THREE.Vector3, shell: Shell, tint?: THREE.Color, scale = 1) => {
    const main = tint ?? PALETTE[Math.floor(Math.random() * PALETTE.length)];
    const second = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    events.onBurst({ position: at, colour: main, strength: scale }, shell);
    // bright heart of the explosion
    emit({ position: at, velocity: new THREE.Vector3(), colour: main.clone().multiplyScalar(1.4), life: 0.28, size: 5 * scale, gravity: 0 });
    if (shell === "ring") {
      const axis = randomDirection();
      const u = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 1, 0)).normalize();
      const v = new THREE.Vector3().crossVectors(axis, u);
      for (let i = 0; i < 110; i++) {
        const a = (i / 110) * Math.PI * 2;
        const dir = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
        emit({ position: at, velocity: dir.multiplyScalar(17 * scale), colour: main, life: 1.9, size: 0.42 * scale, drag: 1.7 });
      }
      for (let i = 0; i < 60; i++) {
        emit({ position: at, velocity: randomDirection().multiplyScalar(6 * scale), colour: second, life: 1.5, size: 0.3 * scale, drag: 1.7 });
      }
      return;
    }
    const willow = shell === "willow";
    const count = shell === "crackle" ? 150 : willow ? 150 : 240;
    const trail = willow ? 7 : shell === "chrysanthemum" ? 5 : 2;
    const gold = new THREE.Color(1.0, 0.66, 0.26);
    for (let i = 0; i < count; i++) {
      const dir = randomDirection();
      const speed = (willow ? 13 : 17) * scale * (0.82 + Math.random() * 0.24);
      const inner = i % 4 === 0 && !willow;
      const vel = dir.multiplyScalar(inner ? speed * 0.55 : speed);
      const life = willow ? 3.6 + Math.random() * 1.4 : 1.6 + Math.random() * 0.8;
      for (let k = 0; k < trail; k++) {
        emit({
          position: at,
          velocity: vel,
          colour: willow ? gold : inner ? second : main,
          life: life * (1 - k * 0.05),
          size: (willow ? 0.34 : 0.45) * scale * (1 - (k / trail) * 0.65),
          drag: willow ? 1.15 : 1.5,
          gravity: willow ? 4.2 : 2.6,
          delay: k * (willow ? 0.09 : 0.035),
          twinkle: shell === "crackle" || (willow && k === 0) ? 1 : 0,
        });
      }
    }
  };

  const launch = (from: THREE.Vector3, to: THREE.Vector3, shell: Shell, tint?: THREE.Color, scale = 1) => {
    const flight = 1.35 + Math.random() * 0.4;
    const gold = new THREE.Color(1.0, 0.72, 0.4);
    // the rising trail is a chain of short sparks, born along the way
    for (let i = 0; i < 46; i++) {
      const t = i / 46;
      const eased = 1 - (1 - t) * (1 - t);
      const p = new THREE.Vector3().lerpVectors(from, to, eased);
      p.x += Math.sin(t * 24) * 0.08;
      emit({
        position: p,
        velocity: new THREE.Vector3((Math.random() - 0.5) * 0.6, -0.8 - Math.random(), (Math.random() - 0.5) * 0.6),
        colour: gold,
        life: 0.55,
        size: 0.3 * scale * (0.4 + t),
        drag: 1,
        gravity: 1,
        delay: t * flight,
      });
    }
    events.onLaunch(from);
    pending.push({ at: now + flight, run: () => burst(to, shell, tint, scale) });
  };

  /** Spell something in the sky. */
  const write = (text: string, centre: THREE.Vector3, width: number, tint: THREE.Color) => {
    const [el, ctx] = canvas(240, 80);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 240, 80);
    ctx.fillStyle = "#fff";
    ctx.font = `700 76px ${SERIF_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 120, 44, 232);
    const data = ctx.getImageData(0, 0, 240, 80).data;
    const k = 2.6;
    events.onBurst({ position: centre, colour: tint, strength: 1.4 }, "text");
    for (let y = 0; y < 80; y += 2) {
      for (let x = (y / 2) % 2; x < 240; x += 2) {
        if (data[(y * 240 + x) * 4] < 128) continue;
        const target = new THREE.Vector3(((x - 120) / 232) * width, ((40 - y) / 232) * width, (Math.random() - 0.5) * 0.4);
        emit({
          position: centre,
          velocity: target.multiplyScalar(k),
          colour: tint,
          life: 6.6 + Math.random() * 1.2,
          size: 0.6,
          drag: k,
          gravity: 0.35,
          twinkle: Math.random() < 0.12 ? 3 : 2,
        });
      }
    }
  };

  return {
    points,
    emit,
    burst,
    launch,
    write,
    update(time: number) {
      now = time;
      uniforms.uTime.value = time;
      for (let i = pending.length - 1; i >= 0; i--) {
        if (pending[i].at <= time) {
          const [p] = pending.splice(i, 1);
          p.run();
        }
      }
      if (dirtyTo > dirtyFrom) {
        for (const a of [position, velocity, colour, timing, physics]) {
          a.clearUpdateRanges();
          a.addUpdateRange(dirtyFrom * a.itemSize, (dirtyTo - dirtyFrom) * a.itemSize);
          a.needsUpdate = true;
        }
        dirtyFrom = MAX;
        dirtyTo = 0;
      }
    },
  };
}

export type Fireworks = ReturnType<typeof createFireworks>;
