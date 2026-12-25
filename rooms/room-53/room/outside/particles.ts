// GPU-animated points: lamp halos and fairy lights, falling snow, chimney smoke.

import * as THREE from "three";
import { Bin, GLSL_FOG, GLSL_NOISE, GLSL_SKY, rng, type Uniforms } from "./common.ts";

export type Glow = {
  x: number;
  y: number;
  z: number;
  color: readonly [number, number, number];
  /** World-space diameter of the halo in metres. */
  size: number;
  /** 1 = a crisp bulb with a small halo, 0 = a soft halo only. */
  core: number;
  twinkle?: number;
};

const viewport = new THREE.Vector4();

/** Point sizes depend on how tall the target being drawn is. */
export function trackViewport(obj: THREE.Object3D, u: Uniforms): void {
  obj.onBeforeRender = (renderer: THREE.WebGLRenderer) => {
    u.uViewH.value = renderer.getCurrentViewport(viewport).w;
  };
}

/** GLSL: pixel diameter of a world-space size at view depth `-mv.z`. */
export const GLSL_POINT_PX = /* glsl */ `
float pointPx(float size, float depth){ return size * projectionMatrix[1][1] * uViewH * 0.5 / max(depth, 0.05); }
`;

export function createGlows(u: Uniforms, bin: Bin, glows: readonly Glow[]): THREE.Points {
  const n = glows.length;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const par = new Float32Array(n * 4);
  const rand = rng(77);
  glows.forEach((g, i) => {
    pos.set([g.x, g.y, g.z], i * 3);
    col.set(g.color, i * 3);
    par.set([g.size, g.core, g.twinkle ?? 0, rand() * 100], i * 4);
  });
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("aPar", new THREE.BufferAttribute(par, 4));
  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uViewH: u.uViewH },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute vec4 aPar;
        uniform float uTime;
        uniform float uViewH;
        varying vec3 vColor;
        varying float vCore;
        ${GLSL_POINT_PX}
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // float the halo just in front of its lamp
          float depth = -mv.z;
          mv.xyz *= 1.0 - min(0.45, depth*0.2) / max(depth, 1.0);
          float t = uTime*(1.3 + fract(aPar.w)*2.2) + aPar.w*6.0;
          float tw = 1.0 - aPar.z*(0.5 + 0.5*sin(t)*sin(t*0.57 + 1.3));
          float px = pointPx(aPar.x, -mv.z);
          float minPx = aPar.y > 0.5 ? 3.2 : 2.0;
          float dim = min(1.0, px/minPx);
          vColor = aColor * tw * pow(dim, 1.2);
          vCore = aPar.y;
          gl_PointSize = max(px, minPx);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vCore;
        void main(){
          vec2 p = gl_PointCoord*2.0 - 1.0;
          float r2 = dot(p, p);
          if (r2 > 1.0) discard;
          float halo = exp(-r2*4.5) - 0.011;
          vec3 col;
          if (vCore > 0.5) {
            float core = smoothstep(0.17, 0.035, r2);
            col = vColor * (core*3.0 + halo*0.5) + vec3(dot(vColor, vec3(0.3)))*core*0.2;
          } else {
            col = vColor * halo * (0.75 + 0.6*exp(-r2*26.0));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  trackViewport(points, u);
  return points;
}

/** Falling snow in three depths, all behind the window glass. */
export function createSnow(u: Uniforms, bin: Bin): THREE.Points {
  const layers = [
    // count, x half-width, z near, z far, flake size
    [620, 9, -3.75, -10, 0.028],
    [2300, 30, -10, -32, 0.052],
    [1900, 90, -32, -105, 0.12],
  ];
  const total = layers.reduce((s, l) => s + l[0], 0);
  const pos = new Float32Array(total * 3);
  const par = new Float32Array(total * 4);
  const rand = rng(2412);
  let i = 0;
  for (const [count, half, near, far, size] of layers) {
    for (let k = 0; k < count; k++, i++) {
      pos.set([(rand() * 2 - 1) * half, rand() * 19, near + (far - near) * rand()], i * 3);
      par.set([0.34 + rand() * 0.36, size * (0.55 + rand() * rand() * 1.3), rand() * 6.283, 0.15 + rand() * 0.5], i * 4);
    }
  }
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aPar", new THREE.BufferAttribute(par, 4));
  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uViewH: u.uViewH },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 aPar;
        uniform float uTime;
        uniform float uViewH;
        varying vec4 vColor;
        varying float vSoft;
        ${GLSL_POINT_PX}
        void main(){
          vec3 p = position;
          p.y = -7.0 + mod(position.y - uTime*aPar.x, 19.0);
          float gust = sin(uTime*0.11) + 0.5*sin(uTime*0.27 + 2.0);
          p.x += sin(uTime*0.55 + aPar.z + p.y*0.45)*aPar.w + gust*(p.y*0.07);
          p.z += cos(uTime*0.43 + aPar.z*1.7)*aPar.w*0.6;
          p.z = min(p.z, -3.72);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float px = pointPx(aPar.y, -mv.z);
          float dim = min(1.0, px/1.7);
          // flakes by the glass catch the warm light of the room
          vec3 c = mix(vec3(0.42,0.52,0.74), vec3(0.95,0.76,0.56), smoothstep(-8.5, -3.8, p.z));
          float dist = length(mv.xyz);
          vColor = vec4(c, 0.90*dim*dim*(1.0 - 0.72*smoothstep(14.0, 85.0, dist)));
          vSoft = smoothstep(5.0, 20.0, px);
          gl_PointSize = clamp(px, 1.7, 48.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        varying float vSoft;
        void main(){
          vec2 p = gl_PointCoord*2.0 - 1.0;
          float r = length(p);
          float a = smoothstep(1.0, mix(0.25, 0.05, vSoft), r) * mix(1.0, 0.72, vSoft);
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor.rgb, vColor.a*a);
        }
      `,
    }),
  );
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;
  trackViewport(points, u);
  return points;
}

/** Fragment shared by chimney smoke and the engine's steam. */
export const PUFF_FRAGMENT = /* glsl */ `
  uniform vec3 uMoonDir;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSeed;
  ${GLSL_NOISE}
  void main(){
    vec2 p = gl_PointCoord*2.0 - 1.0;
    float r = length(p);
    float n = noise2(p*2.3 + vSeed*31.0)*0.65 + noise2(p*5.0 + vSeed*17.0)*0.35;
    float a = smoothstep(1.0, 0.15, r + (n - 0.5)*0.75) * vAlpha;
    if (a < 0.004) discard;
    // moonlit on top, shaded below
    float top = clamp(0.5 - p.y*0.6 + (n - 0.5), 0.0, 1.0);
    gl_FragColor = vec4(vColor*(0.62 + 0.75*top), a);
  }
`;

export function createSmoke(u: Uniforms, bin: Bin, chimneys: readonly THREE.Vector3[]): THREE.Points {
  const per = 22;
  const n = chimneys.length * per;
  const pos = new Float32Array(n * 3);
  const par = new Float32Array(n * 2);
  const rand = rng(8);
  chimneys.forEach((c, i) => {
    const offset = rand();
    for (let k = 0; k < per; k++) {
      pos.set([c.x, c.y, c.z], (i * per + k) * 3);
      par.set([offset + k / per, rand()], (i * per + k) * 2);
    }
  });
  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aPar", new THREE.BufferAttribute(par, 2));
  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uViewH: u.uViewH, uMoonDir: u.uMoonDir },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec2 aPar;
        uniform float uTime;
        uniform float uViewH;
        uniform vec3 uMoonDir;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSeed;
        ${GLSL_POINT_PX}
        ${GLSL_SKY}
        ${GLSL_FOG}
        void main(){
          float age = fract(uTime/9.0 + aPar.x);
          vec3 p = position;
          float wind = 1.0 + 0.35*sin(uTime*0.13 + position.x*0.1);
          p.x += age*age*4.6*wind + sin(age*7.0 + position.z + uTime*0.4)*0.35*age + (aPar.y - 0.5)*age*0.8;
          p.y += age*5.2 - age*age*1.0;
          p.z += (aPar.y - 0.5)*age*1.4;
          vec4 world = vec4(p, 1.0);
          vec4 mv = viewMatrix * world;
          vec3 c = mix(vec3(0.20,0.13,0.11), vec3(0.105,0.150,0.260), smoothstep(0.0, 0.3, age));
          vColor = applyFog(c, p);
          vAlpha = smoothstep(0.0, 0.07, age) * pow(1.0 - age, 1.6) * 0.62;
          vSeed = aPar.y + floor(uTime/9.0 + aPar.x)*0.137;
          gl_PointSize = clamp(pointPx(0.55 + age*2.5, -mv.z), 1.0, 400.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: PUFF_FRAGMENT,
    }),
  );
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 2;
  trackViewport(points, u);
  return points;
}
