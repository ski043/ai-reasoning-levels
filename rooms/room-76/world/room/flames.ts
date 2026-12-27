// Fire in the hearth (a small raymarched volume), its embers, and every candle.
import * as THREE from 'three';
import type { Marker } from './assets';
import type { Bodies } from './bodies';
import { BODY_VERTEX_PARS, type Shared } from './shading';

const NOISE = /* glsl */ `
  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float vnoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

export interface Flames {
  update(t: number, pixelScale: number): void;
  poke(t: number): void;
}

export function createFlames(shared: Shared, bodies: Bodies, markers: Marker[]): Flames & { group: THREE.Group; disposables: { dispose(): void }[] } {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const poke = { value: -100 };
  const boost = { value: 1 };
  const px = { value: 800 };
  const fireMarker = markers.find((m) => m.name === 'm_fire')!;
  const [fx, , fz] = fireMarker.pos;
  const wall = bodies.follow(fireMarker.parent);

  // ---------------- the volume
  const size = new THREE.Vector3(0.3, 0.6, 0.88);
  const volumeGeo = new THREE.BoxGeometry(size.x, size.y, size.z);
  const volumeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: shared.uTime, uBoost: boost, uSize: { value: size } },
    vertexShader: /* glsl */ `
      varying vec3 vP;
      varying vec3 vEye;
      void main() {
        vP = position;
        vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBoost;
      uniform vec3 uSize;
      varying vec3 vP;
      varying vec3 vEye;
      ${NOISE}
      float density(vec3 p) {
        vec3 q = p / uSize + 0.5;
        float z = (q.z - 0.5) * 2.0, x = (q.x - 0.5) * 2.0;
        // tongues lean and lick as they rise
        vec3 w = vec3(p.x * 9.0 + uTime * 0.4, p.y * 5.0 - uTime * 2.7, p.z * 8.5 + sin(p.y * 11.0 - uTime * 3.0) * 0.35);
        float n = vnoise(w) * 0.66 + vnoise(w * 2.13 + vec3(0.0, -uTime * 1.9, 4.0)) * 0.34;
        float tongues = vnoise(vec3(p.z * 13.0, uTime * 1.1, p.x * 6.0));
        float d = n * 1.9 - q.y * (2.05 - tongues * 0.9) / uBoost - z * z * 0.62 - x * x * 0.38 - 0.16;
        return smoothstep(0.02, 0.5, d) * smoothstep(0.0, 0.1, q.y);
      }
      void main() {
        vec3 rd = normalize(vP - vEye);
        vec3 h = uSize * 0.5;
        vec3 t1 = (sign(rd) * h - vP) / rd;
        float len = max(0.0, min(min(t1.x, t1.y), t1.z));
        float step = len / 22.0;
        float jitter = hash13(vec3(gl_FragCoord.xy, fract(uTime) * 61.0));
        vec3 acc = vec3(0.0);
        for (int i = 0; i < 22; i++) {
          vec3 p = vP + rd * step * (float(i) + jitter);
          float d = density(p);
          if (d <= 0.0) continue;
          vec3 c = mix(vec3(0.55, 0.045, 0.004), vec3(1.0, 0.36, 0.035), smoothstep(0.05, 0.55, d));
          c = mix(c, vec3(1.0, 0.7, 0.26), smoothstep(0.74, 1.15, d));
          acc += c * d * step;
        }
        gl_FragColor = vec4(acc * 21.0, 1.0);
      }
    `,
  });
  const volume = new THREE.Mesh(volumeGeo, volumeMat);
  volume.position.set(fx, 0.41, fz);
  volume.renderOrder = 4;
  wall.add(volume);
  disposables.push(volumeGeo, volumeMat);

  // ---------------- embers
  const N = 170;
  const seeds = new Float32Array(N * 4);
  const kind = new Float32Array(N);
  let s = 77;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) {
    seeds.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    kind[i] = i < 60 ? 0 : 1; // drifting sparks, then the ones a poke throws up
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  emberGeo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  emberGeo.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
  const emberMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: shared.uTime, uPoke: poke, uPx: px },
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      attribute float kind;
      uniform float uTime;
      uniform float uPoke;
      uniform float uPx;
      varying float vHeat;
      void main() {
        vec3 p = vec3((seed.x - 0.5) * 0.2, 0.17 + seed.y * 0.06, (seed.z - 0.5) * 0.62);
        float size = 0.007 + seed.y * 0.006;
        if (kind < 0.5) {
          float life = fract(seed.w + uTime * (0.16 + seed.x * 0.22));
          p.y += life * (0.35 + seed.z * 0.45);
          p.x += sin(uTime * 2.0 + seed.w * 40.0) * 0.03 * life;
          p.z += sin(uTime * 1.6 + seed.x * 31.0) * 0.07 * life;
          vHeat = (1.0 - life) * smoothstep(0.0, 0.1, life) * step(0.35, seed.y);
        } else {
          float age = uTime - uPoke - seed.w * 0.25;
          float span = 1.0 + seed.x * 1.8;
          float a = clamp(age, 0.0, span);
          // out of the hearth and into the room (+x), rising then settling
          p += vec3((0.03 + seed.x * 0.2) * a, (1.0 + seed.y * 1.1) * a - 0.55 * a * a, (seed.z - 0.5) * 0.9 * a);
          p.x += sin(age * 7.0 + seed.w * 20.0) * 0.025 * a;
          p.y = max(p.y, 0.03);
          vHeat = (age > 0.0 && age < span) ? 1.0 - age / span : 0.0;
          size *= 1.25;
        }
        size *= 1.45; // the sprite is drawn as a thin upright streak, see below
        vec4 mv = modelViewMatrix * vec4(p + vec3(${fx.toFixed(3)}, 0.0, ${fz.toFixed(3)}), 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = vHeat > 0.0 ? max(1.0, size * uPx * projectionMatrix[1][1] / -mv.z) : 0.0;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vHeat;
      void main() {
        // rising sparks smear upwards rather than hanging in the air as round dots
        float d = length((gl_PointCoord - 0.5) * vec2(2.8, 1.0)) * 2.0;
        float a = smoothstep(1.0, 0.2, d);
        gl_FragColor = vec4(mix(vec3(1.0, 0.16, 0.01), vec3(1.0, 0.56, 0.14), vHeat) * 5.0 * vHeat * a, 1.0);
      }
    `,
  });
  const embers = new THREE.Points(emberGeo, emberMat);
  embers.frustumCulled = false;
  embers.renderOrder = 5;
  wall.add(embers);
  disposables.push(emberGeo, emberMat);

  // ---------------- candle flames: one instanced draw, each follows its body
  const candles = markers.filter((m) => m.name === 'm_flame');
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const candleGeo = new THREE.InstancedBufferGeometry();
  candleGeo.index = quad.index;
  candleGeo.setAttribute('position', quad.attributes.position);
  candleGeo.setAttribute('uv', quad.attributes.uv);
  candleGeo.instanceCount = candles.length;
  const iPos = new Float32Array(candles.length * 3);
  const iBody = new Float32Array(candles.length);
  const iSeed = new Float32Array(candles.length * 2);
  candles.forEach((m, i) => {
    iPos.set(m.pos, i * 3);
    iBody[i] = bodies.id(m.parent);
    iSeed[i * 2] = rnd();
    iSeed[i * 2 + 1] = m.extras.size ?? 1;
  });
  candleGeo.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
  candleGeo.setAttribute('aBody', new THREE.InstancedBufferAttribute(iBody, 1));
  candleGeo.setAttribute('iSeed', new THREE.InstancedBufferAttribute(iSeed, 2));
  const candleMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uBodies: shared.uBodies, uTime: shared.uTime },
    vertexShader: /* glsl */ `
      ${BODY_VERTEX_PARS}
      attribute vec3 iPos;
      attribute vec2 iSeed;
      uniform float uTime;
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vUv = uv;
        vSeed = iSeed.x;
        vec3 base = (bodyMatrix() * vec4(iPos, 1.0)).xyz;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - base));
        float flick = 1.0 + 0.1 * sin(uTime * 11.0 + iSeed.x * 40.0) + 0.07 * sin(uTime * 23.0 + iSeed.x * 17.0);
        float w = 0.062 * iSeed.y, h = 0.098 * iSeed.y * flick;
        float sway = (sin(uTime * 3.1 + iSeed.x * 9.0) + 0.5 * sin(uTime * 7.7 + iSeed.x * 23.0)) * 0.006 * uv.y * uv.y;
        vec3 p = base + right * (position.x * w + sway) + vec3(0.0, position.y * h - h * 0.14, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vSeed;
      void main() {
        vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
        float y = clamp((p.y - 0.1) / 0.82, 0.0, 1.0);
        float half_ = 0.4 * sqrt(y) * (1.0 - y) * 2.1 + 1e-4;
        float body = smoothstep(1.0, 0.35, abs(p.x) / half_) * step(0.1, p.y) * step(p.y, 0.92);
        float core = smoothstep(1.0, 0.0, length(vec2(p.x * 3.8, (p.y - 0.34) * 3.6)));
        vec3 col = vec3(1.0, 0.42, 0.07) * body * 2.6 + vec3(1.0, 0.82, 0.5) * core * 6.5;
        col += vec3(0.12, 0.22, 1.0) * smoothstep(0.24, 0.1, p.y) * body * 1.4;
        float halo = exp(-dot(vec2(p.x, (p.y - 0.4) * 1.6), vec2(p.x, (p.y - 0.4) * 1.6)) * 4.0);
        col += vec3(1.0, 0.45, 0.1) * halo * 0.16;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const flames = new THREE.Mesh(candleGeo, candleMat);
  flames.frustumCulled = false;
  flames.renderOrder = 6;
  group.add(flames);
  disposables.push(quad, candleGeo, candleMat);

  let last = -100;
  return {
    group,
    disposables,
    update(t, pixelScale) {
      px.value = pixelScale;
      const age = t - last;
      boost.value = 1 + (age >= 0 && age < 3 ? 0.55 * Math.min(1, age * 6) * Math.exp(-age * 1.4) : 0);
    },
    poke(t) {
      last = t;
      poke.value = t;
    },
  };
}
