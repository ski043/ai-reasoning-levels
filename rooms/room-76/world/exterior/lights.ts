// Every small point of light in the city: street lamps, garlands, rooftop bulbs,
// aircraft beacons and the moving head and tail lights of the traffic.
import * as THREE from 'three';
import { BOULEVARD, CLOCK, GRID, GROUND_Y, gridToWorld, riverHalf, riverZ } from './constants';
import type { CityPlan, LightDot } from './cityLayout';
import { f, LOG_F, LOG_FPARS, LOG_V, LOG_VPARS } from './glsl';
import type { Shared } from './shared';
import { mulberry32 } from './util';

/** Shared sizing: true size in metres, never below about a pixel and a half. */
const POINT_SIZE = /* glsl */ `
uniform vec2 uViewport;
float pointPx(float metres, float dist, out float energy) {
  float px = metres * projectionMatrix[1][1] * uViewport.y * 0.5 / dist;
  float minPx = 1.7 * clamp(uViewport.y / 1080.0, 0.8, 1.6);
  energy = mix(0.42, 1.0, clamp(px / minPx, 0.0, 1.0));
  return clamp(px, minPx, 22.0);
}
`;

const DOT_FRAG = /* glsl */ `
${LOG_FPARS}
varying vec3 vCol;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float a = exp(-dot(q, q) * 3.4);
  gl_FragColor = vec4(vCol * a, 1.0);
  ${LOG_F}
}`;

function dotsMesh(dots: LightDot[], shared: Shared, name: string) {
  const n = dots.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), misc = new Float32Array(n * 3);
  const rnd = mulberry32(99);
  dots.forEach((d, i) => {
    pos.set([d.x, d.y, d.z], i * 3);
    col.set([d.r, d.g, d.b], i * 3);
    misc.set([d.size, d.twinkle, rnd()], i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMisc', new THREE.BufferAttribute(misc, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uViewport: shared.uViewport },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute vec3 aColor, aMisc;
      uniform float uTime;
      varying vec3 vCol;
      ${POINT_SIZE}
      void main() {
        vec4 mv = viewMatrix * vec4(position, 1.0);
        float dist = -mv.z;
        gl_Position = projectionMatrix * mv;
        float energy;
        gl_PointSize = pointPx(aMisc.x * 1.5, max(dist, 1.0), energy);
        float d = length(position - cameraPosition);
        float scint = 1.0 + aMisc.y * sin(uTime * (1.5 + aMisc.z * 4.0) + aMisc.z * 90.0)
                    + 0.18 * smoothstep(700.0, 2000.0, d) * sin(uTime * 6.0 + aMisc.z * 300.0);
        float haze = exp(-pow(abs(d / 2900.0), 2.0));
        vCol = aColor * scint * energy * haze * 0.92;
        ${LOG_V}
      }`,
    fragmentShader: DOT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(g, mat);
  points.name = name;
  points.frustumCulled = false;
  points.renderOrder = -20;
  return points;
}

function createBeacons(plan: CityPlan, shared: Shared) {
  const n = plan.beacons.length;
  const pos = new Float32Array(n * 3);
  plan.beacons.forEach((b, i) => pos.set(b, i * 3));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uViewport: shared.uViewport },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      uniform float uTime;
      varying vec3 vCol;
      ${POINT_SIZE}
      void main() {
        vec4 mv = viewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float energy;
        float phase = fract(sin(position.x * 12.9 + position.z * 4.1) * 437.5);
        float blink = smoothstep(0.0, 0.08, fract(uTime * 0.55 + phase)) * smoothstep(0.32, 0.18, fract(uTime * 0.55 + phase));
        gl_PointSize = pointPx(1.6, max(-mv.z, 1.0), energy) * (1.0 + blink * 0.8);
        vCol = vec3(1.0, 0.06, 0.03) * (0.35 + blink * 3.6);
        ${LOG_V}
      }`,
    fragmentShader: DOT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(g, mat);
  points.name = 'beacons';
  points.frustumCulled = false;
  points.renderOrder = -19;
  return points;
}

function createTraffic(shared: Shared) {
  const rnd = mulberry32(777);
  const start: number[] = [], dir: number[] = [], info: number[] = [];
  const addLane = (x0: number, z0: number, x1: number, z1: number, spacing: number, lane: number, speed: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / len, dz = (z1 - z0) / len;
    const count = Math.floor(len / spacing);
    for (let i = 0; i < count; i++) {
      if (rnd() < 0.18) continue;
      const phase = i * spacing + rnd() * spacing * 0.6;
      const tint = rnd();
      for (const tail of [0, 1]) {
        // offset to the right of the travel direction
        start.push(x0 - dz * lane, GROUND_Y + 1.2, z0 + dx * lane);
        dir.push(dx, dz, len);
        info.push(phase, speed, tail, tint);
      }
    }
  };
  const hw = (i: number) => (((i % 4) + 4) % 4 === 0 ? GRID.avenue : GRID.street);
  const R = 1050;
  for (let axis = 0; axis < 2; axis++) {
    const o = axis === 0 ? GRID.ox : GRID.oz;
    const p = axis === 0 ? GRID.px : GRID.pz;
    for (let i = -Math.ceil(R / p); i <= Math.ceil(R / p); i++) {
      const c = o + i * p;
      if (Math.abs(c) > R) continue;
      const half = Math.sqrt(R * R - c * c);
      const major = hw(i) === GRID.avenue;
      for (const way of [1, -1]) {
        const off = c;
        const [ax, az] = axis === 0 ? gridToWorld(off, -half * way) : gridToWorld(-half * way, off);
        const [bx, bz] = axis === 0 ? gridToWorld(off, half * way) : gridToWorld(half * way, off);
        addLane(ax, az, bx, bz, major ? 46 : 150, major ? 3.4 : 2.4, (major ? 13 : 8.5) * (0.85 + rnd() * 0.3));
        if (major) addLane(ax, az, bx, bz, 90, 7.2, 10);
      }
    }
  }
  const { ax, az, bx, bz } = BOULEVARD;
  for (const lane of [4, 9]) {
    addLane(ax, az, bx, bz, lane === 4 ? 27 : 40, lane, 14 - lane * 0.3);
    addLane(bx, bz, ax, az, lane === 4 ? 27 : 40, lane, 13 - lane * 0.3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(start, 3));
  g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 3));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uViewport: shared.uViewport },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute vec3 aDir;
      attribute vec4 aInfo;
      uniform float uTime;
      varying vec3 vCol;
      ${POINT_SIZE}
      float riverZ(float x) { return -500.0 - 0.42 * x + 90.0 * sin(x * 0.0042 + 1.2) + 40.0 * sin(x * 0.011 + 0.3); }
      void main() {
        float s = mod(aInfo.x + uTime * aInfo.y, aDir.z);
        vec3 p = position;
        p.x += aDir.x * (s - aInfo.z * 4.5);
        p.z += aDir.y * (s - aInfo.z * 4.5);
        bool water = abs(p.z - riverZ(p.x)) < 62.0;
        vec2 ab = vec2(${f(BOULEVARD.bx - BOULEVARD.ax)}, ${f(BOULEVARD.bz - BOULEVARD.az)});
        vec2 ap = p.xz - vec2(${f(BOULEVARD.ax)}, ${f(BOULEVARD.az)});
        bool onBoulevard = abs(ap.x * ab.y - ap.y * ab.x) / length(ab) < 12.0;
        if (water && onBoulevard) p.y += 8.0;
        bool hidden = (water && !onBoulevard) || length(p.xz - vec2(${f(CLOCK.x)}, ${f(CLOCK.z)})) < ${f(CLOCK.plaza)};
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = hidden ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
        vec3 toCam = normalize(cameraPosition - p);
        float facing = dot(vec2(aDir.x, aDir.y), toCam.xz);
        vec3 head = mix(vec3(1.0, 0.86, 0.60), vec3(0.78, 0.88, 1.0), step(0.6, aInfo.w)) * (0.55 + 2.6 * smoothstep(-0.2, 0.6, facing));
        vec3 tail = vec3(1.0, 0.05, 0.025) * (0.55 + 2.2 * smoothstep(-0.2, 0.6, -facing));
        float d = length(p - cameraPosition);
        float energy;
        gl_PointSize = pointPx(1.9, max(-mv.z, 1.0), energy);
        float ends = smoothstep(0.0, 60.0, s) * smoothstep(aDir.z, aDir.z - 60.0, s);
        vCol = mix(head, tail, aInfo.z) * energy * ends * exp(-pow(abs(d / 2600.0), 2.0));
        ${LOG_V}
      }`,
    fragmentShader: DOT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(g, mat);
  points.name = 'traffic';
  points.frustumCulled = false;
  points.renderOrder = -18;
  return points;
}

export function createCityLights(plan: CityPlan, shared: Shared, extra: LightDot[]): THREE.Object3D[] {
  return [dotsMesh(plan.lights.concat(extra), shared, 'city-lights'), createBeacons(plan, shared), createTraffic(shared)];
}

export { riverHalf, riverZ };
