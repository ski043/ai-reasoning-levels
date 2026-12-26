import * as THREE from "three";
import { NOISE } from "./noise";

const ROOM_TEST = /* glsl */ `
bool indoors(vec3 p){ return abs(p.x) < 4.9 && p.z > -4.45 && p.z < 4.3 && p.y < 5.6 - .5714 * abs(p.x) && p.y > -7.; }`;

/** Snow inside the globe. `storm` whirls it around; phases are accumulated outside so speed changes never make it jump. */
export function makeSnow(count: number) {
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute("seed", new THREE.BufferAttribute(seed, 4));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uFall: { value: 0 }, uSwirl: { value: 0 }, uTime: { value: 0 }, uStorm: { value: 0 }, uScale: { value: 500 }, uFlash: { value: new THREE.Color() } },
    vertexShader: `attribute vec4 seed; uniform float uFall, uSwirl, uTime, uStorm, uScale; varying float vA; varying vec3 vTint; uniform vec3 uFlash; ${ROOM_TEST}
      void main(){ float speed = .6 + seed.w * .8; float r = 52. * sqrt(seed.x), y = fract(seed.y - uFall * speed / 60.) * 60. - 7.; float a = seed.z * 6.2832 + uSwirl * (.35 + .65 * (1. - seed.x)) * (seed.w > .12 ? 1. : -.6);
        float near = step(seed.w, .3); r = mix(r, 14. * sqrt(seed.x), near); y = mix(y, fract(seed.y - uFall * speed / 16.) * 16. - 5., near); vec3 c = mix(vec3(0., 0., -2.), vec3(0., 0., -9.), near);
        vec3 p = vec3(cos(a) * r, y, sin(a) * r) + c; float w = uTime * (.5 + seed.x) + seed.z * 40.; p += vec3(sin(w), sin(w * 1.7) * .3, cos(w * .8)) * (.35 + uStorm * 2.2);
        vec3 q = p - vec3(0., 10., -2.); vec4 mv = viewMatrix * vec4(p, 1.); float d = -mv.z; vA = (length(q) < 53. && !indoors(p)) ? smoothstep(.4, 1.6, d) : 0.;
        float s = .045 + .06 * seed.x * seed.w; gl_PointSize = vA > 0. ? clamp(uScale * s / d, 1.1, 26.) : 0.; vA *= mix(.9, .55, smoothstep(6., 45., d)) * min(1., uScale * s / d / 1.1);
        vTint = vec3(.62, .66, .78) + uFlash * .5 + vec3(.5, .25, .05) * exp(-max(0., p.y + 5.) * .35) * .7; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vA; varying vec3 vTint; void main(){ float r = length(gl_PointCoord - .5) * 2.; float a = smoothstep(1., .25, r) * vA; if (a < .01) discard; gl_FragColor = vec4(vTint, a * .85); }`,
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  points.renderOrder = 6;
  return { points, material };
}

/** Gold glitter that lies unseen in the corners of the room until somebody shakes it. */
export function makeGlitter(count: number) {
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute("seed", new THREE.BufferAttribute(seed, 4));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uAmount: { value: 0 }, uSwirl: { value: 0 }, uScale: { value: 500 }, uFlash: { value: new THREE.Color() } },
    vertexShader: `attribute vec4 seed; uniform float uTime, uAmount, uSwirl, uScale; varying float vA; varying vec3 vC; uniform vec3 uFlash;
      void main(){ float t = uTime * (.12 + .1 * seed.w); float a = seed.x * 6.2832 + uSwirl * .3 * (.5 + seed.w); float r = sqrt(seed.y); vec3 p = vec3(cos(a) * r * 3.9, fract(seed.z - t * .35) * 3.6 + .05, sin(a) * r * 3.2 + .1);
        p += vec3(sin(t * 5. + seed.w * 30.), sin(t * 7. + seed.x * 20.) * .5, cos(t * 6. + seed.y * 30.)) * .22; p.y = min(p.y, 4.7 - .5714 * abs(p.x));
        vec4 mv = viewMatrix * vec4(p, 1.); float tw = pow(abs(sin(uTime * (2. + 4. * seed.x) + seed.y * 50.)), 6.); vA = uAmount * (.15 + tw) * smoothstep(.2, .8, -mv.z);
        vC = mix(vec3(1., .72, .25), vec3(1., .9, .75), seed.x) * .9 + uFlash * 1.2; gl_PointSize = vA > .003 ? clamp(uScale * (.008 + .012 * seed.w) / -mv.z, 1.4, 12.) : 0.; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vA; varying vec3 vC; void main(){ vec2 q = abs(gl_PointCoord - .5) * 2.; float a = smoothstep(1., .1, q.x + q.y) * vA; gl_FragColor = vec4(vC * a * 2., a); }`,
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  points.visible = false;
  return { points, material };
}

const BURSTS = 9;
const SPARKS = 190;

/** The villagers' own fireworks, inside the dome. */
export class VillageFireworks {
  points: THREE.Points;
  private material: THREE.ShaderMaterial;
  private bursts = Array.from({ length: BURSTS }, () => ({ start: -99, lift: 1, colour: new THREE.Color(), at: new THREE.Vector3(), popped: true }));
  private next = 0;
  private slot = 0;
  onPop: (at: THREE.Vector3) => void = () => {};
  onLaunch: (at: THREE.Vector3) => void = () => {};

  constructor() {
    const n = BURSTS * SPARKS;
    const dir = new Float32Array(n * 4);
    const id = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const z = Math.random() * 2 - 1, a = Math.random() * 6.283, s = Math.sqrt(1 - z * z);
      dir.set([Math.cos(a) * s, z, Math.sin(a) * s, Math.random()], i * 4);
      id[i] = Math.floor(i / SPARKS);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("dir", new THREE.BufferAttribute(dir, 4));
    g.setAttribute("burst", new THREE.BufferAttribute(id, 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uAge: { value: new Float32Array(BURSTS).fill(99) }, uLift: { value: new Float32Array(BURSTS).fill(1) }, uAt: { value: this.bursts.map((b) => b.at) }, uCol: { value: this.bursts.map((b) => b.colour) }, uScale: { value: 500 }, uTime: { value: 0 } },
      vertexShader: `attribute vec4 dir; attribute float burst; uniform float uAge[${BURSTS}], uLift[${BURSTS}], uScale, uTime; uniform vec3 uAt[${BURSTS}], uCol[${BURSTS}]; varying vec4 vC;
        void main(){ int b = int(burst + .5); float t = uAge[b], L = uLift[b]; vec3 at = uAt[b], p; float a = 0., s = .16;
          if (t < L) { float k = t / L - dir.w * .12; float e = 1. - (1. - k) * (1. - k); p = vec3(at.x, mix(-6., at.y, e), at.z) + dir.xyz * .12 * dir.w; a = (dir.w < .25 && k > 0.) ? .9 * (1. - dir.w * 3.) : 0.; s = .13; vC = vec4(1., .75, .4, a); }
          else { t -= L; float q = (1. - exp(-t * 2.6)) * (7.2 + 1.6 * dir.w); p = at + dir.xyz * q; p.y -= t * t * 1.15; float life = 1.5 + dir.w * 1.1; a = pow(max(0., 1. - t / life), 1.4) * (.6 + .4 * sin(uTime * 30. + dir.w * 90.)); vec3 c = mix(vec3(1.4), uCol[b], smoothstep(0., .25, t)); c = mix(c, vec3(1., .55, .2), smoothstep(.9, 2., t) * .6); vC = vec4(c * 2.2, a); }
          if (uAge[b] > L + 2.8 || length(p - vec3(0., 10., -2.)) > 53.5) a = 0.; vC.a = a; vec4 mv = viewMatrix * vec4(p, 1.); gl_PointSize = a > .01 ? clamp(uScale * s / -mv.z, 1.6, 12.) : 0.; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec4 vC; void main(){ float r = length(gl_PointCoord - .5) * 2.; float a = smoothstep(1., .0, r); gl_FragColor = vec4(vC.rgb * a * vC.a, a * vC.a); }`,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    this.points.visible = false;
  }

  /** Runs the show while `on`; adds the light of each burst to `flash`. */
  update(time: number, on: boolean, flash: THREE.Color, scale: number) {
    if (on && time > this.next) {
      const b = this.bursts[this.slot];
      this.slot = (this.slot + 1) % BURSTS;
      b.start = time;
      b.lift = 0.75 + Math.random() * 0.4;
      b.popped = false;
      b.at.set((Math.random() - 0.5) * 38, 9 + Math.random() * 16, -17 - Math.random() * 22);
      b.colour.setHSL(Math.random() < 0.35 ? 0.11 : Math.random(), 0.95, 0.58);
      this.onLaunch(b.at);
      this.next = time + 0.28 + Math.random() * 0.62;
    }
    let alive = false;
    const u = this.material.uniforms;
    this.bursts.forEach((b, i) => {
      const age = time - b.start;
      u.uAge.value[i] = age;
      u.uLift.value[i] = b.lift;
      if (age < b.lift + 2.9) alive = true;
      const t = age - b.lift;
      if (t > 0 && !b.popped) {
        b.popped = true;
        this.onPop(b.at);
      }
      if (t > 0 && t < 1.6) flash.add(new THREE.Color().copy(b.colour).multiplyScalar(0.75 * Math.exp(-t * 4) + 0.12 * Math.max(0, 1 - t / 1.6)));
    });
    u.uTime.value = time;
    u.uScale.value = scale;
    this.points.visible = alive;
  }
}

/** A billboard flame. */
export function makeFlame(width: number, height: number, wild: number) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uLean: { value: 0 }, uOn: { value: 1 }, uSize: { value: new THREE.Vector2(width, height) } },
    vertexShader: `uniform vec2 uSize; uniform float uLean; varying vec2 vUv; void main(){ vUv = uv; vec4 c = modelMatrix * vec4(0., 0., 0., 1.); vec3 f = normalize(vec3(cameraPosition.x - c.x, 0., cameraPosition.z - c.z)), r = vec3(f.z, 0., -f.x); vec3 p = c.xyz + r * (position.x * uSize.x) + vec3(0., (position.y + .5) * uSize.y, 0.); p.x += uLean * uv.y * uv.y * uSize.y; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
    fragmentShader: `${NOISE} uniform float uTime, uOn; varying vec2 vUv; void main(){ vec2 p = vUv; p.x = (p.x - .5) * 2.; float n = fbm2(vec2(p.x * 2.4, p.y * 2.2 - uTime * 1.9)) - .5; p.x += n * ${wild.toFixed(2)} * (.25 + p.y); float w = pow(max(0., 1. - p.y), .7) * smoothstep(0., .22, p.y + .05) * ${wild > 0.5 ? ".85" : ".55"}; float d = abs(p.x) / max(w, .001); float a = smoothstep(1., .25, d + n * ${wild.toFixed(2)} * p.y); a *= smoothstep(1., .55, p.y + n * ${wild.toFixed(2)} * .6); vec3 c = mix(vec3(1.9, .42, .05), vec3(2.6, 1.7, .6), smoothstep(.9, .1, d) * (1. - p.y * .7)); c += vec3(.0, .05, .35) * smoothstep(.16, .0, p.y); gl_FragColor = vec4(c * a * uOn, a); }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return { mesh, material };
}

/** Slow soft puffs: chimney smoke, bath steam, breath. */
export function makePuffs(sources: THREE.Vector3[], perSource: number, size: number, rise: number, opacity: number, tint: THREE.ColorRepresentation) {
  const n = sources.length * perSource;
  const from = new Float32Array(n * 3), seed = new Float32Array(n * 2);
  sources.forEach((s, k) => { for (let i = 0; i < perSource; i++) { from.set([s.x, s.y, s.z], (k * perSource + i) * 3); seed.set([(i + Math.random() * 0.5) / perSource, Math.random()], (k * perSource + i) * 2); } });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(from, 3));
  g.setAttribute("seed", new THREE.BufferAttribute(seed, 2));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uScale: { value: 500 }, uTint: { value: new THREE.Color(tint) } },
    vertexShader: `attribute vec2 seed; uniform float uTime, uScale; varying float vA, vS; void main(){ float t = fract(seed.x + uTime * .09); vec3 p = position + vec3(sin(t * 5. + seed.y * 20.) * .25 * t + t * t * .5, t, cos(t * 4. + seed.y * 30.) * .2 * t) * ${rise.toFixed(2)}; vec4 mv = viewMatrix * vec4(p, 1.); vA = smoothstep(0., .15, t) * (1. - t) * (1. - t) * smoothstep(.3, 1.2, -mv.z); vS = seed.y; gl_PointSize = min(400., uScale * ${size.toFixed(2)} * (.35 + t) / -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `${NOISE} uniform vec3 uTint; varying float vA, vS; void main(){ vec2 p = gl_PointCoord - .5; float a = smoothstep(.5, .0, length(p)) * (.45 + .55 * vnoise(gl_PointCoord * 4. + vS * 40.)); gl_FragColor = vec4(uTint, a * vA * ${opacity.toFixed(2)}); }`,
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  points.renderOrder = 6;
  return { points, material };
}
