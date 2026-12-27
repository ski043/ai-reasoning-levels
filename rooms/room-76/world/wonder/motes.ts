// Pooled GPU particles. The CPU only writes a particle once, at birth; drag, gravity, drifting
// and fading are all evaluated in the vertex shader. No per-frame allocations.
import * as THREE from 'three';

const STRIDE = 16;

const vertex = /* glsl */ `
attribute vec4 aStart;  // xyz, birth time
attribute vec4 aVel;    // xyz, life
attribute vec4 aColor;  // rgb, size in metres
attribute vec4 aMisc;   // drag, gravity, phase, rests on the room floor
uniform float uTime;
uniform float uViewH;
varying vec3 vColor;
varying float vStar;
void main() {
  float age = uTime - aStart.w;
  float life = aVel.w;
  if (age < 0.0 || age >= life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  float k = max(aMisc.x, 0.02);
  float e = (1.0 - exp(-k * age)) / k;
  vec3 p = aStart.xyz + aVel.xyz * e;
  p.y -= aMisc.y * (age - e) / k;
  float ph = aMisc.z;
  float w = smoothstep(0.0, 2.5, age);
  p.x += sin(uTime * 0.9 + ph * 37.0) * 0.22 * w;
  p.z += cos(uTime * 0.7 + ph * 61.0) * 0.22 * w;
  p.y += sin(uTime * 1.3 + ph * 23.0) * 0.08 * w;
  if (aMisc.w > 0.5 && abs(p.x) < 5.0 && p.z > -6.8 && p.z < 4.0) p.y = max(p.y, 0.012 + 0.02 * ph);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float t = age / life;
  float size = aColor.w * (1.0 - 0.45 * t);
  float px = size * projectionMatrix[1][1] * uViewH * 0.5 / max(-mv.z, 0.05);
  float a = smoothstep(0.0, 0.06, age) * (1.0 - smoothstep(0.55, 1.0, t));
  // Close to the eye a mote stays a small spark instead of a big disc.
  float big = min(px, 46.0);
  if (px < 1.8) a *= max(px / 1.8, 0.35);
  float tw = 0.68 + 0.32 * sin(uTime * (2.5 + ph * 6.0) + ph * 90.0);
  vColor = aColor.rgb * a * tw;
  vStar = step(0.93, fract(ph * 17.0)) * step(9.0, big);
  gl_PointSize = max(big, 1.8) * (1.0 + 0.9 * vStar);
  gl_Position = projectionMatrix * mv;
}
`;

const fragment = /* glsl */ `
varying vec3 vColor;
varying float vStar;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  q *= 1.0 + 0.9 * vStar;
  float r2 = dot(q, q);
  float m = exp(-r2 * 7.0) + 0.16 * exp(-r2 * 2.2);
  // A few motes glint as four-pointed stars.
  m += vStar * 0.55 * (exp(-abs(q.x) * 26.0) * exp(-abs(q.y) * 2.6) + exp(-abs(q.y) * 26.0) * exp(-abs(q.x) * 2.6));
  if (m < 0.012) discard;
  gl_FragColor = vec4(vColor * m, 1.0);
}
`;

export class Motes {
  readonly points: THREE.Points;
  private readonly data: Float32Array;
  private readonly buffer: THREE.InterleavedBuffer;
  private readonly material: THREE.ShaderMaterial;
  private next = 0;
  private dirtyFrom = -1;
  private dirtyTo = -1;
  private readonly range = { start: 0, count: 0 };
  private time = 0;
  private deadline = 0;
  private readonly size = new THREE.Vector2();

  constructor(private readonly capacity: number) {
    this.data = new Float32Array(capacity * STRIDE);
    for (let i = 0; i < capacity; i++) this.data[i * STRIDE + 3] = -1e6;
    this.buffer = new THREE.InterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(this.buffer, 3, 0));
    ['aStart', 'aVel', 'aColor', 'aMisc'].forEach((name, i) => {
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4));
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uViewH: { value: 900 } },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    this.points.visible = false;
    this.points.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      this.material.uniforms.uViewH.value = target ? target.height : renderer.getDrawingBufferSize(this.size).y;
    };
  }

  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    r: number,
    g: number,
    b: number,
    size: number,
    drag: number,
    gravity: number,
    phase: number,
    rests = 0,
    delay = 0,
  ): void {
    const i = this.next;
    this.next = (i + 1) % this.capacity;
    const d = this.data;
    let o = i * STRIDE;
    d[o++] = x;
    d[o++] = y;
    d[o++] = z;
    d[o++] = this.time + delay;
    d[o++] = vx;
    d[o++] = vy;
    d[o++] = vz;
    d[o++] = life;
    d[o++] = r;
    d[o++] = g;
    d[o++] = b;
    d[o++] = size;
    d[o++] = drag;
    d[o++] = gravity;
    d[o++] = phase;
    d[o] = rests;
    if (this.dirtyFrom < 0) {
      this.dirtyFrom = i;
      this.dirtyTo = i + 1;
    } else {
      this.dirtyFrom = Math.min(this.dirtyFrom, i);
      this.dirtyTo = Math.max(this.dirtyTo, i + 1);
    }
    this.deadline = Math.max(this.deadline, this.time + delay + life);
  }

  /** Advance the clock and upload what was emitted since the last call. */
  update(dt: number): void {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    this.flush();
    this.points.visible = this.time < this.deadline;
  }

  private flush() {
    if (this.dirtyFrom < 0) return;
    let from = this.dirtyFrom * STRIDE;
    let to = this.dirtyTo * STRIDE;
    // three empties updateRanges once it has uploaded; until then keep widening our one range.
    if (this.buffer.updateRanges.length > 0) {
      from = Math.min(from, this.range.start);
      to = Math.max(to, this.range.start + this.range.count);
      this.buffer.clearUpdateRanges();
    }
    this.range.start = from;
    this.range.count = to - from;
    this.buffer.updateRanges.push(this.range);
    this.buffer.needsUpdate = true;
    this.dirtyFrom = -1;
  }

  get alive(): boolean {
    return this.time < this.deadline;
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i++) this.data[i * STRIDE + 3] = -1e6;
    this.dirtyFrom = 0;
    this.dirtyTo = this.capacity;
    this.deadline = 0;
    this.points.visible = false;
    this.flush();
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
