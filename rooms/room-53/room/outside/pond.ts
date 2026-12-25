// The frozen pond: black-blue ice holding the moon and the lamps, and a few
// skaters going round.

import * as THREE from "three";
import {
  Bin,
  GLSL_FOG,
  GLSL_LIGHT,
  GLSL_NOISE,
  GLSL_SKY,
  POND,
  rng,
  type Uniforms,
} from "./common.ts";
import { GLSL_AURORA } from "./sky.ts";
import { at, ball, box, cyl } from "./shapes.ts";
import { Builder } from "./solid.ts";
import type { Glow } from "./particles.ts";

const LAMPS = 8;

/** Where the little lanterns around the pond stand. */
export function pondLanterns(): Array<{ x: number; y: number; z: number }> {
  // Placed so that their reflections run down the ice towards the window.
  const at = (a: number) => ({
    x: POND.x + Math.cos(a) * POND.rx * 1.12,
    y: POND.y + 1.25,
    z: POND.z - Math.sin(a) * POND.rz * 1.12,
  });
  return [0.25, 0.75, 1.3, 1.9, 2.4, 2.9, 3.5, 5.9].map(at);
}

export function createPond(u: Uniforms, bin: Bin, glows: readonly Glow[]): THREE.Mesh {
  // the lamps brightest as seen from the pond are the ones mirrored in the ice
  const near = glows
    .filter((g) => g.core === 0 && g.size < 2.5 && g.y > POND.y + 0.5)
    .map((g) => ({ g, d: Math.hypot(g.x - POND.x, g.z - POND.z) - (g.z < POND.z ? 8 : 0) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, LAMPS)
    .map((e) => e.g);
  const lampPos = Array.from({ length: LAMPS }, (_, i) => {
    const g = near[i];
    return new THREE.Vector3(g?.x ?? 0, g?.y ?? -100, g?.z ?? -100);
  });
  const lampCol = Array.from({ length: LAMPS }, (_, i) => new THREE.Vector3(...(near[i]?.color ?? [0, 0, 0])));

  const geo = bin.add(new THREE.CircleGeometry(1, 64));
  geo.rotateX(-Math.PI / 2);
  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: u.uTime,
        uMoonDir: u.uMoonDir,
        uKeyDir: u.uKeyDir,
        uLampPos: { value: lampPos },
        uLampCol: { value: lampCol },
        uCentre: { value: new THREE.Vector4(POND.x, POND.z, POND.rx, POND.rz) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main(){
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vW = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uMoonDir;
        uniform vec3 uKeyDir;
        uniform vec3 uLampPos[${LAMPS}];
        uniform vec3 uLampCol[${LAMPS}];
        uniform vec4 uCentre;
        varying vec3 vW;
        ${GLSL_NOISE}
        ${GLSL_SKY}
        ${GLSL_FOG}
        ${GLSL_LIGHT}
        ${GLSL_AURORA}
        void main(){
          vec2 p = vW.xz;
          vec3 v = normalize(vW - cameraPosition);
          vec2 q = (p - uCentre.xy) / uCentre.zw;
          float edge = length(q) + (fbm2(p*0.35) - 0.5)*0.42;
          if (edge > 1.16) discard;

          // ice is never quite flat: the reflections stretch towards the viewer
          float rip = noise2(p*vec2(0.9, 2.3)) - 0.5;
          float rip2 = noise2(p*vec2(0.35, 0.9) + 9.0) - 0.5;
          vec3 n = normalize(vec3((noise2(p*1.7 + 3.0) - 0.5)*0.006, 1.0, rip*0.040 + rip2*0.028));
          vec3 r = reflect(v, n);
          r.y = max(r.y, 0.002);
          r = normalize(r);

          vec3 refl = skyGradient(r) + aurora(r, uTime)*0.9;
          float ang = acos(clamp(dot(r, uMoonDir), -1.0, 1.0));
          refl += vec3(1.1,1.15,1.3) * (smoothstep(0.040, 0.020, ang) + 0.16*exp(-ang*ang*150.0));
          vec3 mirrored = vec3(0.0);
          for (int i = 0; i < ${LAMPS}; i++) {
            vec3 L = normalize(uLampPos[i] - vW);
            float side = L.x*r.z - L.z*r.x;
            float up = L.y - r.y;
            mirrored += uLampCol[i] * exp(-side*side*22000.0 - up*up*700.0) * 3.0;
          }
          float fres = 0.34 + 0.66*pow(1.0 - clamp(-v.y, 0.0, 1.0), 5.0);

          vec3 ice = vec3(0.006,0.020,0.040) + vec3(0.012,0.028,0.045)*fbm2(p*0.22);
          vec3 col = ice + refl*fres*1.15 + mirrored*(0.55 + 0.45*fres);

          // skate tracks and powder blown across the ice
          float ring = abs(fract(length((p - uCentre.xy)*vec2(1.0, 0.82))*0.37 + noise2(p*0.16)*2.2) - 0.5);
          col += vec3(0.025,0.045,0.075) * smoothstep(0.035, 0.0, ring) * step(0.45, noise2(p*0.3 + 5.0));
          float powder = smoothstep(0.60, 0.82, fbm2(p*vec2(0.16, 0.42) + 3.0));
          vec3 snow = vec3(0.74,0.80,0.90) * moonLight(vec3(0.0,1.0,0.0)) * 1.05;
          col = mix(col, snow, powder*0.34);
          col = mix(col, snow, smoothstep(0.90, 1.08, edge));
          gl_FragColor = vec4(applyFog(col, vW), 1.0);
        }
      `,
    }),
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(POND.x, POND.y, POND.z);
  mesh.scale.set(POND.rx * 1.3, 1, POND.rz * 1.3);
  return mesh;
}

/** Skaters circle the ice; the motion happens entirely in the vertex shader. */
export function createSkaters(u: Uniforms, bin: Bin): THREE.Mesh {
  const rand = rng(31);
  const b = new Builder();
  const orbits: number[] = [];
  const coats = [0xa3201a, 0x1d5b8a, 0xc08a26, 0x1f6a46, 0x8a2f6b];
  for (let k = 0; k < 5; k++) {
    const from = b.vertexCount;
    const s = k === 3 ? 0.72 : 1;
    const coat = coats[k];
    // built facing +x, leaning into the glide
    b.add(cyl(0.19 * s, 0.3 * s, 0.8 * s, 7), at(0.05 * s, 1.0 * s, 0, 0, 0, -0.18), { color: coat });
    b.add(ball(0.17 * s, 7, 5), at(0.18 * s, 1.56 * s, 0), { color: 0xd9a27c });
    b.add(new THREE.ConeGeometry(0.18 * s, 0.3 * s, 6), at(0.2 * s, 1.8 * s, 0, 0, 0, 0.2), { color: coats[(k + 2) % 5] });
    b.add(box(0.5 * s, 0.09 * s, 0.1 * s), at(-0.18 * s, 1.34 * s, 0.05, 0, 0, -0.15), { color: coats[(k + 1) % 5] });
    b.add(box(0.13 * s, 0.7 * s, 0.13 * s), at(0.12 * s, 0.36 * s, 0.1, 0, 0, 0.2), { color: 0x16120f });
    b.add(box(0.13 * s, 0.7 * s, 0.13 * s), at(-0.18 * s, 0.4 * s, -0.1, 0, 0, -0.5), { color: 0x16120f });
    for (const side of [-1, 1]) {
      b.add(box(0.11 * s, 0.55 * s, 0.11 * s), at(0.02, 1.05 * s, side * 0.33 * s, side * -0.7, 0, 0), { color: coat });
    }
    const orbit = [2.5 + rand() * 6, 3 + rand() * 7, (0.14 + rand() * 0.14) * (k % 2 ? -1 : 1), rand() * 6.28];
    for (let v = from; v < b.vertexCount; v++) orbits.push(...orbit);
  }
  const geo = bin.add(b.finish([{ x: 0, y: 3, z: 0, r: 0.9, g: 0.55, b: 0.25, size: 20, reach: 40 }]));
  geo.setAttribute("aOrbit", new THREE.Float32BufferAttribute(orbits, 4));
  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: {
        uTime: u.uTime,
        uMoonDir: u.uMoonDir,
        uKeyDir: u.uKeyDir,
        uCentre: { value: new THREE.Vector3(POND.x, POND.y, POND.z) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aAlbedo;
        attribute vec3 aLight;
        attribute vec4 aOrbit;
        uniform float uTime;
        uniform vec3 uCentre;
        varying vec3 vW;
        varying vec3 vN;
        varying vec3 vColor;
        void main(){
          float a = uTime*aOrbit.z + aOrbit.w;
          vec2 at = vec2(cos(a)*aOrbit.x, sin(a)*aOrbit.y);
          vec2 dir = normalize(vec2(-sin(a)*aOrbit.x, cos(a)*aOrbit.y) * sign(aOrbit.z));
          float lean = sin(uTime*2.6 + aOrbit.w*3.0)*0.1;
          vec3 p = position;
          p.z += lean*p.y;
          mat2 turn = mat2(dir.x, dir.y, -dir.y, dir.x);
          p.xz = turn * p.xz;
          vec3 nn = normal;
          nn.xz = turn * nn.xz;
          vec3 wp = uCentre + vec3(at.x, 0.0, at.y) + p;
          vW = wp;
          vN = nn;
          vColor = aAlbedo;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uMoonDir;
        uniform vec3 uKeyDir;
        varying vec3 vW;
        varying vec3 vN;
        varying vec3 vColor;
        ${GLSL_SKY}
        ${GLSL_FOG}
        ${GLSL_LIGHT}
        void main(){
          vec3 col = vColor*(moonLight(normalize(vN)) + vec3(0.35,0.2,0.09));
          gl_FragColor = vec4(applyFog(col, vW), 1.0);
        }
      `,
    }),
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
