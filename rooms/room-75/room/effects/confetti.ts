/** Foil confetti, flung across the room and, sometimes, held mid-air. */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { sky } from "../exterior/shared";
import { mulberry32, pick, range } from "../util/random";

const PIECES = 620;

export interface Confetti {
  /** Fire the poppers as of world time `start`. */
  pop(start: number): void;
  clear(): void;
}

export function buildConfetti(ctx: BuildContext, lampLevel: () => number): Confetti {
  const rand = mulberry32(404);
  const lamp = { value: 1 };

  const make = (seedOffset: number) => {
    const quad = new THREE.PlaneGeometry(0.036, 0.056);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute("position", quad.getAttribute("position"));
    const origin = new Float32Array(PIECES * 3);
    const velocity = new Float32Array(PIECES * 3);
    const color = new Float32Array(PIECES * 3);
    const spin = new Float32Array(PIECES * 4);
    const palette = [0xffd27a, 0xffd27a, 0xf4f0e4, 0xd8303c, 0x2fae83, 0x4a78e0, 0xc065e8].map((c) => new THREE.Color(c));
    // four poppers in the corners, angled up into the room
    const poppers: [number, number, number][] = [
      [-3.9, 0.9, -3.3],
      [3.9, 0.9, -3.3],
      [-3.4, 1.0, 3.3],
      [3.5, 1.0, 3.2],
    ];
    for (let i = 0; i < PIECES; i++) {
      const p = poppers[(i + seedOffset) % poppers.length];
      origin.set(p, i * 3);
      const aim = new THREE.Vector3(-p[0] * range(rand, 0.3, 1.2), range(rand, 2.6, 6.2), -p[2] * range(rand, 0.2, 1.2));
      aim.x += range(rand, -1.6, 1.6);
      aim.z += range(rand, -1.6, 1.6);
      velocity.set([aim.x * 1.5, aim.y * 1.35, aim.z * 1.5], i * 3);
      const c = pick(rand, palette);
      color.set([c.r, c.g, c.b], i * 3);
      const axis = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      spin.set([axis.x, axis.y, axis.z, range(rand, 3, 13)], i * 4);
    }
    g.setAttribute("aOrigin", new THREE.InstancedBufferAttribute(origin, 3));
    g.setAttribute("aVelocity", new THREE.InstancedBufferAttribute(velocity, 3));
    g.setAttribute("aColor", new THREE.InstancedBufferAttribute(color, 3));
    g.setAttribute("aSpin", new THREE.InstancedBufferAttribute(spin, 4));
    g.instanceCount = PIECES;

    const start = { value: -100 };
    const mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { uTime: sky.time, uStart: start, uFlash: sky.flash, uLamp: lamp },
        vertexShader: /* glsl */ `
          attribute vec3 aOrigin, aVelocity, aColor;
          attribute vec4 aSpin;
          uniform float uTime, uStart;
          varying vec3 vColor, vNormalW, vWorld;
          mat3 turn(vec3 a, float t) {
            float c = cos(t), s = sin(t);
            return mat3(c) + (1.0 - c) * outerProduct(a, a) + s * mat3(0.0, a.z, -a.y, -a.z, 0.0, a.x, a.y, -a.x, 0.0);
          }
          void main() {
            float t = uTime - uStart;
            float k = 2.7;
            float reach = (1.0 - exp(-k * max(t, 0.0))) / k;
            vec3 p = aOrigin + aVelocity * reach;
            float sink = 0.45 + fract(aSpin.w * 7.3) * 0.3;
            p.y -= sink * (max(t, 0.0) - reach);
            float loose = min(max(t, 0.0), 1.0);
            p.x += sin(t * 4.3 + aSpin.w * 3.0) * 0.05 * loose;
            p.z += cos(t * 3.7 + aSpin.w * 5.0) * 0.05 * loose;
            p.x = clamp(p.x, -4.9, 4.9);
            p.z = clamp(p.z, -4.1, 4.1);
            p.y = min(p.y, 4.6);
            float floorY = 0.014 + fract(aSpin.w * 31.0) * 0.012;
            mat3 m = turn(aSpin.xyz, aSpin.w * t);
            if (p.y <= floorY) {
              // lying where it landed
              p.y = floorY;
              m = mat3(1, 0, 0, 0, 0, 1, 0, -1, 0) * turn(vec3(0, 0, 1), aSpin.w * 5.0);
            }
            vec3 local = m * position;
            vec3 world = p + local;
            vNormalW = normalize(m * vec3(0, 0, 1));
            vWorld = world;
            vColor = aColor;
            gl_Position = t < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(world, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uFlash;
          uniform float uLamp;
          varying vec3 vColor, vNormalW, vWorld;
          void main() {
            vec3 n = normalize(vNormalW);
            vec3 v = normalize(cameraPosition - vWorld);
            if (dot(n, v) < 0.0) n = -n;
            vec3 key = normalize(vec3(0.0, 3.8, 0.0) - vWorld);
            float diffuse = 0.35 + 0.65 * abs(dot(n, key));
            float glint = pow(max(dot(reflect(-key, n), v), 0.0), 24.0);
            float room = 0.14 + 0.86 * uLamp;
            vec3 col = vColor * diffuse * room * 0.85 + vec3(1.0, 0.85, 0.55) * glint * room * 2.4 + vColor * uFlash * 0.7;
            gl_FragColor = vec4(col, 1.0);
          }`,
      }),
    );
    mesh.frustumCulled = false;
    mesh.visible = false;
    ctx.scene.add(mesh);
    return { mesh, start };
  };

  const volleys = [make(0), make(1)];
  let index = 0;
  ctx.updaters.push(() => {
    lamp.value = lampLevel();
  });

  return {
    pop(at) {
      const v = volleys[index++ % volleys.length];
      v.start.value = at;
      v.mesh.visible = true;
    },
    clear() {
      for (const v of volleys) {
        v.mesh.visible = false;
        v.start.value = -100;
      }
    },
  };
}
