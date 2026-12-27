/** Falling snow (only ever outside) and the guest's breath in the cold. */
import * as THREE from "three";
import { seeded } from "./noise";

function flakes(count: number, min: THREE.Vector3, max: THREE.Vector3, size: number, seed: number) {
  const rand = seeded(seed);
  const size3 = max.clone().sub(min);
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) data.set([rand(), rand(), rand(), rand()], i * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(data, 4));
  const uniforms = {
    uTime: { value: 0 },
    uMin: { value: min },
    uSize3: { value: size3 },
    uSize: { value: size },
    uScale: { value: 500 },
    uTint: { value: new THREE.Color(0.55, 0.64, 0.9) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; uniform float uTime, uSize, uScale; uniform vec3 uMin, uSize3; varying float vAlpha;
      void main(){
        float speed = 0.35 + aSeed.w * 0.45;
        vec3 p = aSeed.xyz * uSize3;
        p.y = mod(p.y - uTime * speed, uSize3.y);
        p.x = mod(p.x + uTime * 0.14 + sin(uTime * (0.4 + aSeed.w) + aSeed.z * 30.0) * 0.35, uSize3.x);
        p.z += sin(uTime * (0.3 + aSeed.x * 0.7) + aSeed.y * 40.0) * 0.18;
        p += uMin;
        // never inside the room
        float inside = step(-3.92, p.z) * step(abs(p.x), 4.5) * step(p.y, 4.4) * step(-0.3, p.y);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float px = uSize * (0.5 + aSeed.w) * projectionMatrix[1][1] * uScale / -mv.z;
        gl_PointSize = clamp(px, 1.0, 22.0);
        vAlpha = (1.0 - inside) * min(1.0, px * 0.7) * smoothstep(0.15, 0.8, -mv.z) * (px > 14.0 ? 0.55 : 0.9);
        if (inside > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint; varying float vAlpha;
      void main(){
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.2, r) * vAlpha;
        gl_FragColor = vec4(uTint * a, 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    uniforms.uScale.value = (target ? target.height : renderer.domElement.height) / 2;
  };
  return { points, uniforms };
}

export function createSnow() {
  const near = flakes(1800, new THREE.Vector3(-7, -2, -9), new THREE.Vector3(7, 6, -3.9), 0.022, 1);
  const far = flakes(7000, new THREE.Vector3(-45, -20, -55), new THREE.Vector3(45, 22, -8), 0.07, 2);
  const group = new THREE.Group();
  group.add(near.points, far.points);
  return {
    group,
    update(time: number, flash: THREE.Color) {
      for (const f of [near, far]) {
        f.uniforms.uTime.value = time;
        f.uniforms.uTint.value.setRGB(0.34 + flash.r * 0.5, 0.4 + flash.g * 0.5, 0.58 + flash.b * 0.5);
      }
    },
  };
}

/** Little clouds in front of your face while you stand in the cold. */
export function createBreath() {
  const el = document.createElement("canvas");
  el.width = el.height = 64;
  const ctx = el.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,0.8)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(el);
  const group = new THREE.Group();
  const puffs = Array.from({ length: 14 }, () => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map, color: 0xbfd0f0, transparent: true, opacity: 0, depthWrite: false }),
    );
    group.add(sprite);
    return { sprite, age: 9, velocity: new THREE.Vector3() };
  });
  let next = 2;
  let pending = 0;
  let cursor = 0;
  return {
    group,
    update(dt: number, camera: THREE.Camera, cold: boolean) {
      next -= dt;
      if (cold && next <= 0) {
        next = 3.4;
        pending = 0.5;
      }
      if (pending > 0) {
        pending -= dt;
        if (Math.random() < dt * 26) {
          const p = puffs[cursor++ % puffs.length];
          const forward = camera.getWorldDirection(new THREE.Vector3());
          p.age = 0;
          p.sprite.position.copy(camera.position).addScaledVector(forward, 0.55);
          p.sprite.position.y -= 0.24;
          p.velocity.copy(forward).multiplyScalar(0.22);
          p.velocity.y += 0.04 + Math.random() * 0.04;
          p.velocity.x += (Math.random() - 0.5) * 0.06;
        }
      }
      for (const p of puffs) {
        p.age += dt;
        const material = p.sprite.material;
        material.opacity = p.age < 1.8 ? 0.045 * Math.sin((p.age / 1.8) * Math.PI) : 0;
        p.sprite.visible = material.opacity > 0.002;
        if (!p.sprite.visible) continue;
        p.sprite.position.addScaledVector(p.velocity, dt);
        p.velocity.multiplyScalar(1 - dt * 1.3);
        p.sprite.scale.setScalar(0.04 + p.age * 0.12);
      }
    },
  };
}
