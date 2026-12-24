/*
 * Schools of fish: flocking on the CPU, body waves and photophores on the GPU.
 */
import * as THREE from "three";
import {
  Builder, instanced, mesh, oceanMaterial, rng, terrainHeight,
  type FrameState, type Part, type Quality, type Shared,
} from "./common";

interface Species {
  count: number;
  size: number;
  speed: [number, number];
  /** half height of the body from nose (s=0) to tail root (s=1) */
  profile: number[];
  girth: number;
  center: [number, number, number];
  amp: [number, number, number];
  freq: [number, number, number];
  phase: number;
  spread: number;
  back: [number, number, number];
  flank: [number, number, number];
  light: [number, number, number];
  /** spacing of photophores along the belly, 0 = none */
  dots: number;
}

const SPECIES: Species[] = [
  {
    // lanternfish
    count: 72, size: 0.25, speed: [0.35, 0.95], profile: [0.02, 0.095, 0.128, 0.108, 0.058, 0.028], girth: 0.5,
    center: [0.7, 1.35, -12.2], amp: [3.8, 0.9, 2.6], freq: [0.105, 0.19, 0.083], phase: 1.1, spread: 1.35,
    back: [0.012, 0.022, 0.045], flank: [0.11, 0.17, 0.24], light: [0.08, 0.85, 1.0], dots: 9,
  },
  {
    // little glass fish close to the window
    count: 110, size: 0.12, speed: [0.22, 0.72], profile: [0.015, 0.13, 0.19, 0.115, 0.045, 0.026], girth: 0.3,
    center: [-0.4, 1.4, -8.1], amp: [2.6, 1.0, 1.3], freq: [0.14, 0.23, 0.12], phase: 4.0, spread: 1.0,
    back: [0.03, 0.06, 0.09], flank: [0.42, 0.5, 0.58], light: [0.25, 1.0, 0.7], dots: 6,
  },
  {
    // slow red roughies further out
    count: 16, size: 0.55, speed: [0.2, 0.55], profile: [0.04, 0.17, 0.22, 0.17, 0.075, 0.042], girth: 0.45,
    center: [-0.5, 3.1, -18.0], amp: [7.5, 1.0, 3.0], freq: [0.047, 0.11, 0.061], phase: 2.6, spread: 2.6,
    back: [0.07, 0.008, 0.012], flank: [0.30, 0.055, 0.03], light: [1.0, 0.3, 0.12], dots: 4,
  },
  {
    // a second shoal high up, seen from the bed
    count: 70, size: 0.2, speed: [0.35, 0.85], profile: [0.02, 0.09, 0.12, 0.1, 0.05, 0.025], girth: 0.45,
    center: [3.0, 5.0, -18.5], amp: [6.0, 1.4, 3.5], freq: [0.072, 0.13, 0.057], phase: 5.3, spread: 1.6,
    back: [0.015, 0.012, 0.05], flank: [0.12, 0.11, 0.24], light: [0.5, 0.35, 1.0], dots: 8,
  },
];

/*
 * The sea floor under the swimming area, sampled once. Asking the noise for it
 * per fish and per frame made garbage and cost more than the flocking itself.
 */
const CELL = 0.5, GRID_X = -26, GRID_Z = -36, COLS = 105, ROWS = 65;
let floorGrid: Float32Array | null = null;

function bakeFloor(): Float32Array {
  const grid = new Float32Array(COLS * ROWS);
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) grid[j * COLS + i] = terrainHeight(GRID_X + i * CELL, GRID_Z + j * CELL);
  }
  return grid;
}

function floorAt(grid: Float32Array, x: number, z: number): number {
  const fx = Math.min(COLS - 1.001, Math.max(0, (x - GRID_X) / CELL));
  const fz = Math.min(ROWS - 1.001, Math.max(0, (z - GRID_Z) / CELL));
  const i = fx | 0, j = fz | 0, k = j * COLS + i;
  const u = fx - i, v = fz - j;
  const near = grid[k] + (grid[k + 1] - grid[k]) * u;
  const far = grid[k + COLS] + (grid[k + COLS + 1] - grid[k + COLS]) * u;
  return near + (far - near) * v;
}

/* Math.hypot allocates in V8; this is called thousands of times a frame */
const len3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

/** Half height of the body at s (Catmull-Rom through the profile). */
function heightAt(prof: number[], s: number): number {
  const x = s * (prof.length - 1);
  const i = Math.min(prof.length - 2, Math.floor(x));
  const t = x - i;
  const p0 = prof[Math.max(0, i - 1)], p1 = prof[i], p2 = prof[i + 1], p3 = prof[Math.min(prof.length - 1, i + 2)];
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
}

function fishGeometry(spec: Species) {
  const b = new Builder();
  const rings = 10, around = 8;
  const prof = spec.profile;
  for (let i = 0; i <= rings; i++) {
    const s = i / rings;
    const x = 0.5 - s * 0.84;
    const h = heightAt(prof, s), w = h * spec.girth;
    for (let j = 0; j < around; j++) {
      const a = (j / around) * Math.PI * 2;
      const ny = Math.cos(a) / h, nz = Math.sin(a) / w, l = Math.hypot(ny, nz);
      b.vertex(x, Math.cos(a) * h, Math.sin(a) * w, 0.12 * (0.5 - s), ny / l, nz / l, 0, s);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < around; j++) {
      const a = i * around + j, c = i * around + ((j + 1) % around);
      b.tri(a, c, a + around);
      b.tri(c, c + around, a + around);
    }
  }
  const fin = (pts: [number, number, number][]) => {
    const ids = pts.map(([x, y, z]) => b.vertex(x, y, z, 0, 0, 1, 1, 0.5 - x));
    for (let i = 1; i < ids.length - 1; i++) b.tri(ids[0], ids[i], ids[i + 1]);
  };
  const tail = prof[prof.length - 1];
  const tall = Math.max(...prof);
  fin([[-0.32, 0, 0], [-0.36, tail, 0], [-0.52, tall * 1.05, 0], [-0.43, 0, 0]]);
  fin([[-0.32, 0, 0], [-0.43, 0, 0], [-0.52, -tall * 1.05, 0], [-0.36, -tail, 0]]);
  fin([[0.14, tall * 0.9, 0], [-0.06, tall * 1.65, 0], [-0.14, tall * 0.7, 0]]);
  fin([[-0.04, -tall * 0.8, 0], [-0.16, -tall * 1.25, 0], [-0.2, -tall * 0.55, 0]]);
  for (const side of [-1, 1]) {
    fin([
      [0.16, -0.02, side * tall * spec.girth * 0.98],
      [0.0, 0.0, side * (tall * spec.girth + 0.075)],
      [0.03, -0.07, side * (tall * spec.girth + 0.05)],
    ]);
  }
  return b.build();
}

class School {
  readonly mesh: THREE.Mesh;
  private readonly n: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly offs: Float32Array;
  private readonly rnd: Float32Array;
  private readonly excite: Float32Array;
  private readonly flee: Float32Array;
  private readonly drawn: Float32Array;
  private readonly aPos: THREE.InstancedBufferAttribute;
  private readonly aDir: THREE.InstancedBufferAttribute;
  private readonly aAnim: THREE.InstancedBufferAttribute;
  private readonly target = new THREE.Vector3();

  constructor(shared: Shared, private readonly spec: Species, count: number, seed: number) {
    const n = (this.n = count);
    const r = rng(seed);
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.offs = new Float32Array(n * 3);
    this.rnd = new Float32Array(n * 4);
    this.excite = new Float32Array(n);
    this.flee = new Float32Array(n * 2);
    this.drawn = new Float32Array(n * 3);
    this.leader(0);
    for (let i = 0; i < n; i++) {
      let x, y, z;
      do {
        x = r() * 2 - 1; y = r() * 2 - 1; z = r() * 2 - 1;
      } while (x * x + y * y + z * z > 1);
      this.offs.set([x * spec.spread * 1.5, y * spec.spread * 0.6, z * spec.spread], i * 3);
      this.pos.set(
        [this.target.x + this.offs[i * 3], this.target.y + this.offs[i * 3 + 1], this.target.z + this.offs[i * 3 + 2]],
        i * 3,
      );
      this.vel.set([spec.speed[0], 0, 0], i * 3);
      this.rnd.set([r(), r(), r(), r()], i * 4);
    }
    const pos = new Float32Array(n * 3);
    const dir = new Float32Array(n * 3);
    const anim = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      dir[i * 3] = 1;
      anim.set([r() * 6.28, spec.size * (0.75 + 0.5 * r()), 0, r()], i * 4);
    }
    const material = oceanMaterial(shared, {
      side: THREE.DoubleSide,
      uniforms: {
        uBack: { value: new THREE.Color(...spec.back) },
        uFlank: { value: new THREE.Color(...spec.flank) },
        uPhoto: { value: new THREE.Color(...spec.light) },
        uDots: { value: spec.dots },
        uEye: { value: heightAt(spec.profile, 0.17) * 0.28 },
      },
      vertex: /* glsl */ `
        attribute vec4 aData;
        attribute vec3 iPos;
        attribute vec3 iDir;
        attribute vec4 iAnim; // tail phase, length, excitement, random
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying vec3 vLocal;
        varying vec4 vData;
        varying float vExcite;
        void main() {
          vec3 f = normalize(iDir);
          vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.0)));
          vec3 u = cross(r, f);
          vec3 p = position;
          float s = clamp(0.5 - p.x, 0.0, 1.0);
          float amp = 0.014 + 0.15*s*s;
          float w = sin(iAnim.x - s*4.8);
          p.z += w*amp;
          float slope = cos(iAnim.x - s*4.8)*4.8*amp - w*0.30*s;
          vec3 n = normalize(normal + vec3(-slope, 0.0, 0.0)*normal.z);
          vec3 world = iPos + (f*p.x + u*p.y + r*p.z) * iAnim.y;
          vWorld = world;
          vNormal = f*n.x + u*n.y + r*n.z;
          vLocal = position;
          vData = vec4(aData.x, aData.y, iAnim.w, iAnim.y);
          vExcite = iAnim.z;
          vec4 mvPosition = viewMatrix * vec4(world, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        uniform vec3 uBack;
        uniform vec3 uFlank;
        uniform vec3 uPhoto;
        uniform float uDots;
        uniform float uEye;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying vec3 vLocal;
        varying vec4 vData;
        varying float vExcite;
        void main() {
          vec3 n = normalize(vNormal);
          vec3 v = normalize(cameraPosition - vWorld);
          if (!gl_FrontFacing) n = -n;
          float kind = vData.x;
          float belly = smoothstep(0.07, -0.05, vLocal.y);
          float scales = 0.82 + 0.36*noise2(vec2(vLocal.x*46.0, vLocal.y*70.0));
          vec3 albedo = mix(uBack, uFlank, belly) * scales;
          // light from the water above and from our own window
          vec3 light = vec3(0.11, 0.36, 0.58) * (0.45 + 0.55*n.y) * (1.0 - 0.62*uDark);
          vec3 L = vec3(0.0, 1.85, -4.2) - vWorld;
          float dist = length(L); L /= dist;
          float near = uLamp * 3.0 / (1.0 + 0.09*dist*dist);
          light += vec3(1.0, 0.66, 0.38) * near * max(dot(n, L), 0.0);
          vec3 col = albedo * light;
          // mirror scales flash as a fish turns
          vec3 h = normalize(L + v);
          float spec = pow(max(dot(n, h), 0.0), 18.0);
          col += uFlank * vec3(1.0, 0.82, 0.62) * spec * near * 2.6;
          // the flank mirrors the lighter water above
          float mirror = smoothstep(0.02, -0.01, vLocal.y) * smoothstep(-0.11, -0.03, vLocal.y);
          col += uFlank * vec3(0.10, 0.34, 0.52) * mirror * (1.0 - 0.7*uDark) * (kind < 0.5 ? 1.0 : 0.0);
          float fres = pow(max(1.0 - abs(dot(n, v)), 0.0), 2.5);
          col += mix(vec3(0.02, 0.10, 0.17), uPhoto*0.12, uDark) * fres * (1.0 - 0.5*uPresence);
          float power = mix(0.35, 2.6, uDark) * (1.0 - uPresence) + vExcite*1.2;
          vec3 glow = vec3(0.0);
          if (kind < 0.5) {
            // rows of photophores along the belly and a fine lateral line
            float s = 0.5 - vLocal.x;
            float d = length(vec2((fract(s*uDots*1.3) - 0.5)*0.77, (vLocal.y + 0.045)*uDots*1.2));
            float dots = smoothstep(0.36, 0.12, d) * step(0.1, s) * step(s, 0.8);
            // each fish burns at its own strength, and blinks now and then
            float own = 0.25 + 0.95*vData.z*vData.z;
            own *= 0.55 + 0.45*smoothstep(-0.2, 0.4, sin(uTime*(0.5 + vData.z) + vData.z*47.0));
            glow = uPhoto * dots*1.15 * power * own * (0.8 + 0.2*sin(uTime*2.3 + vData.z*30.0 - s*8.0));
            // their own light spills along the flank, so the shape still reads
            glow += (uPhoto*0.030 + vec3(0.002, 0.012, 0.022)) * (0.35 + belly + 2.0*fres) * uDark * (1.0 - uPresence);
            // a large dark eye with a bright iris and a single glint
            float e = length(vec2(vLocal.x - 0.355, vLocal.y - uEye));
            if (e < 0.046 && kind < 0.5) {
              float iris = smoothstep(0.020, 0.030, e) * smoothstep(0.046, 0.036, e);
              col = vec3(0.003, 0.005, 0.009) + uFlank*light*iris*1.2;
              glow = uPhoto * iris * 0.16 * power
                + vec3(0.8, 0.9, 1.0) * smoothstep(0.012, 0.004, length(vec2(vLocal.x - 0.366, vLocal.y - uEye - 0.012))) * 0.5;
            }
          } else {
            col = uBack * light * 1.6 + uFlank * light * 0.10;
            glow = uPhoto * (0.022 * power + 0.045 * uDark * (1.0 - uPresence));
          }
          glow += uPhoto * tapWave(vWorld) * 0.6;
          vec3 dir = -v;
          col = mix(col, waterColor(dir), fogAmount(0.90));
          col += glow * (1.0 - fogAmount(0.55));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const geometry = instanced(fishGeometry(spec), n, { iPos: [pos, 3], iDir: [dir, 3], iAnim: [anim, 4] });
    this.aPos = geometry.getAttribute("iPos") as THREE.InstancedBufferAttribute;
    this.aDir = geometry.getAttribute("iDir") as THREE.InstancedBufferAttribute;
    this.aAnim = geometry.getAttribute("iAnim") as THREE.InstancedBufferAttribute;
    this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aDir.setUsage(THREE.DynamicDrawUsage);
    this.aAnim.setUsage(THREE.DynamicDrawUsage);
    this.mesh = mesh(geometry, material);
    // settle into a natural formation before the first frame
    const still: FrameState = { dark: 0, lamp: 1, presence: 0 };
    for (let i = 0; i < 160; i++) this.step(0.05, -8 + i * 0.05, still);
  }

  private leader(t: number) {
    const { center, amp, freq, phase } = this.spec;
    this.target.set(
      center[0] + amp[0] * Math.sin(t * freq[0] + phase) + amp[0] * 0.22 * Math.sin(t * freq[0] * 2.9),
      center[1] + amp[1] * Math.sin(t * freq[1] + phase * 2.0),
      center[2] + amp[2] * Math.sin(t * freq[2] + phase * 0.7),
    );
  }

  tap(point: THREE.Vector3) {
    const { pos, vel, excite, n } = this;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const dx = pos[j] - point.x, dy = pos[j + 1] - point.y, dz = (pos[j + 2] - point.z) * 0.4;
      const d = Math.hypot(dx, dy, dz);
      if (d > 3.8) continue;
      const w = 1 - d / 3.8;
      const inv = 1 / (d + 0.15);
      const push = (1.4 + 3.4 * w) * (0.7 + 0.6 * this.rnd[i * 4]);
      vel[j] += dx * inv * push;
      vel[j + 1] += dy * inv * push * 0.7;
      vel[j + 2] += (dz * inv - 0.55) * push * 0.8;
      excite[i] = Math.min(1, 0.35 + w);
    }
  }

  step(dt: number, t: number, state: FrameState) {
    const { pos, vel, offs, rnd, excite, flee, drawn, n, spec } = this;
    if (dt <= 0) return;
    const ground = (floorGrid ??= bakeFloor());
    this.leader(t);
    const tx = this.target.x, ty = this.target.y, tz = this.target.z;
    const sep = spec.size * 2.3, sep2 = sep * sep;
    const see = spec.size * 7, see2 = see * see;
    const cr = Math.cos(t * 0.21), sr = Math.sin(t * 0.21);
    const posA = this.aPos.array as Float32Array;
    const dirA = this.aDir.array as Float32Array;
    const animA = this.aAnim.array as Float32Array;
    const turn = 1 - Math.exp(-dt * 7);

    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const px = pos[j], py = pos[j + 1], pz = pos[j + 2];
      let ox = offs[j], oz = offs[j + 2];
      const rx = ox * cr - oz * sr;
      oz = ox * sr * 0.6 + oz * cr;
      ox = rx;
      let ax = (tx + ox - px) * 0.55;
      let ay = (ty + offs[j + 1] - py) * 0.7;
      let az = (tz + oz - pz) * 0.55;
      const al = len3(ax, ay, az);
      if (al > 1.1) {
        const k = 1.1 / al;
        ax *= k; ay *= k; az *= k;
      }
      let avx = 0, avy = 0, avz = 0, m = 0;
      for (let o = 0; o < n; o++) {
        if (o === i) continue;
        const q = o * 3;
        const dx = px - pos[q], dy = py - pos[q + 1], dz = pz - pos[q + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > see2) continue;
        avx += vel[q]; avy += vel[q + 1]; avz += vel[q + 2];
        m++;
        if (d2 < sep2) {
          const k = (1 - d2 / sep2) * 2.6 / (Math.sqrt(d2) + 0.03);
          ax += dx * k * sep; ay += dy * k * sep; az += dz * k * sep;
        }
      }
      if (m > 0) {
        const k = 1.25 / m;
        ax += (avx * k - vel[j] * 1.25);
        ay += (avy * k - vel[j + 1] * 1.25);
        az += (avz * k - vel[j + 2] * 1.25);
      }
      // wander, stay off the glass and off the sand
      ax += Math.sin(t * 1.3 + rnd[i * 4] * 40) * 0.25;
      ay += Math.sin(t * 1.7 + rnd[i * 4 + 1] * 40) * 0.14 - vel[j + 1] * 0.5;
      if (pz > -5.9) az -= (pz + 5.9) * 7;
      const floor = floorAt(ground, px, pz) + 0.55;
      if (py < floor) ay += (floor - py) * 4;

      let vx = vel[j] + ax * dt, vy = vel[j + 1] + ay * dt, vz = vel[j + 2] + az * dt;
      const e = excite[i];
      const max = spec.speed[1] * (1 + e * 3.5), min = spec.speed[0];
      const v = len3(vx, vy, vz) || 1e-4;
      if (v > max) {
        const k = 1 + (max / v - 1) * Math.min(1, dt * (e > 0.05 ? 3 : 8));
        vx *= k; vy *= k; vz *= k;
      } else if (v < min) {
        const k = min / v;
        vx *= k; vy *= k; vz *= k;
      }
      vel[j] = vx; vel[j + 1] = vy; vel[j + 2] = vz;
      pos[j] = px + vx * dt;
      pos[j + 1] = py + vy * dt;
      pos[j + 2] = Math.min(-5.0, pz + vz * dt);
      excite[i] = e * Math.exp(-dt * 0.9);

      // something colossal: bolt sideways and away, staggered, then hide
      if (state.presence < 0.01) {
        flee[i * 2] = pos[j] >= 0 ? 1 : -1;
        flee[i * 2 + 1] = pos[j + 1] >= 2.0 ? 1 : -0.35;
      }
      const raw = Math.min(1, Math.max(0, state.presence * 1.4 - rnd[i * 4 + 2] * 0.4));
      const f = raw * raw * (3 - 2 * raw);
      const x = pos[j] + flee[i * 2] * f * (11 + 8 * rnd[i * 4 + 1]);
      const y = Math.max(floor - 0.4, pos[j + 1] + flee[i * 2 + 1] * f * (3 + 4 * rnd[i * 4 + 3]));
      const z = pos[j + 2] - f * (5 + 6 * rnd[i * 4]);

      // heading follows what is actually seen to move
      let hx = x - drawn[j], hy = y - drawn[j + 1], hz = z - drawn[j + 2];
      const hl = len3(hx, hy, hz);
      drawn[j] = x; drawn[j + 1] = y; drawn[j + 2] = z;
      const speed = Math.min(6, hl / dt);
      if (hl > 1e-5 && hl < 2.5) {
        hx /= hl; hy /= hl; hz /= hl;
        let dx = dirA[j] + (hx - dirA[j]) * turn;
        let dy = dirA[j + 1] + (Math.max(-0.55, Math.min(0.55, hy)) - dirA[j + 1]) * turn;
        let dz = dirA[j + 2] + (hz - dirA[j + 2]) * turn;
        const l = len3(dx, dy, dz) || 1;
        dx /= l; dy /= l; dz /= l;
        dirA[j] = dx; dirA[j + 1] = dy; dirA[j + 2] = dz;
      }
      posA[j] = x; posA[j + 1] = y; posA[j + 2] = z;
      const k = i * 4;
      const phase = animA[k] + dt * (3.5 + Math.min(26, (speed / spec.size) * 3.6));
      animA[k] = phase % (Math.PI * 2);
      const size = spec.size * (0.75 + 0.5 * animA[k + 3]);
      const hidden = Math.min(1, Math.max(0, (f - 0.82) / 0.18));
      animA[k + 1] = size * (1 - hidden);
      animA[k + 2] = e;
    }
    this.aPos.needsUpdate = true;
    this.aDir.needsUpdate = true;
    this.aAnim.needsUpdate = true;
  }
}

export function createFish(shared: Shared, quality: Quality): Part {
  const k = quality === "low" ? 0.55 : 1;
  const schools = SPECIES.map((s, i) => new School(shared, s, Math.round(s.count * k), 101 + i * 17));
  return {
    objects: schools.map((s) => s.mesh),
    update(dt, elapsed, state) {
      for (let i = 0; i < schools.length; i++) schools[i].step(dt, elapsed, state);
    },
    tap(point) {
      for (const s of schools) s.tap(point);
    },
  };
}
