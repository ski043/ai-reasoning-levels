// Cut crystal on the chandelier and strings of fairy lights.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Marker } from './assets';
import type { Bodies } from './bodies';
import { BODY_VERTEX_PARS, type GlassShared, type Shared } from './shading';

// ------------------------------------------------------------------ crystal
export function createCrystals(shared: Shared, env: GlassShared, maxLod: number, bodies: Bodies, marker: Marker) {
  const rings = marker.extras.rings!.map(([r, y]) => ({ r, y }));
  const items: { p: THREE.Vector3; w: number; h: number; a: number }[] = [];
  let s = 1928;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const bead = (p: THREE.Vector3, w = 0.0095, h = w) => items.push({ p, w, h, a: rnd() * 6.283 });
  const at = (r: number, a: number, y: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  /** a sagging string of beads between two points */
  const strand = (a: THREE.Vector3, b: THREE.Vector3, sag: number, gap = 0.03, size = 0.0095) => {
    const n = Math.max(2, Math.round(a.distanceTo(b) / gap));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const p = a.clone().lerp(b, t);
      p.y -= Math.sin(Math.PI * t) * sag;
      bead(p, size * (i % 2 ? 1 : 0.78));
    }
  };
  const [r0, r1, r2] = rings;
  // pendants hanging from every ring
  for (const [ring, n, len] of [[r0, 36, 0.085], [r1, 24, 0.075], [r2, 14, 0.06]] as const) {
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      const l = len * (i % 2 ? 0.72 : 1);
      bead(at(ring.r, a, ring.y - 0.052), 0.008);
      bead(at(ring.r, a, ring.y - 0.072), 0.0095);
      bead(at(ring.r, a, ring.y - 0.085 - l * 0.55), 0.0135, l * 0.55);
      // festoons from one pendant to the next
      const b = ((i + 1.5) / n) * Math.PI * 2;
      strand(at(ring.r, a, ring.y - 0.03), at(ring.r, b, ring.y - 0.03), 0.05, 0.022, 0.0075);
    }
  }
  // cascades from the upper rings down to the lower ones
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    strand(at(r1.r, a, r1.y - 0.02), at(r0.r, a + 0.12, r0.y), 0.09);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.13;
    strand(at(r2.r, a, r2.y - 0.02), at(r1.r, a + 0.1, r1.y), 0.07);
    strand(at(0.04, a, r2.y + 0.2), at(r2.r, a, r2.y), 0.025);
  }
  // the basket underneath
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    strand(at(r0.r, a, r0.y - 0.02), at(0.035, a, 2.58), 0.1, 0.034, 0.0105);
  }
  // the great drop at the very bottom
  bead(new THREE.Vector3(0, 2.47, 0), 0.042, 0.075);
  bead(new THREE.Vector3(0, 2.385, 0), 0.016, 0.022);

  const geo = new THREE.OctahedronGeometry(1, 0);
  const uniforms = {
    uEnvOn: env.envOn, uEnvOff: env.envOff, uEnvMix: shared.uEnvMix, uLamps: shared.uLamps, uFlash: shared.uFlash,
    uTime: shared.uTime, uSkyCol: shared.uSkyCol,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    defines: { MAX_LOD: maxLod.toFixed(1) },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      varying vec3 vN;
      varying float vId;
      void main() {
        mat4 im = instanceMatrix;
        vec3 sc = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz));
        vec4 w = modelMatrix * im * vec4(position, 1.0);
        vW = w.xyz;
        vN = mat3(modelMatrix) * mat3(im) * (normal / (sc * sc));
        vId = float(gl_InstanceID);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform samplerCube uEnvOn;
      uniform samplerCube uEnvOff;
      uniform float uEnvMix;
      uniform float uLamps;
      uniform float uTime;
      uniform vec3 uFlash;
      uniform vec3 uSkyCol;
      varying vec3 vW;
      varying vec3 vN;
      varying float vId;
      vec3 env(vec3 d) { return mix(textureLod(uEnvOff, d, MAX_LOD * 0.1).rgb, textureLod(uEnvOn, d, MAX_LOD * 0.1).rgb, uEnvMix); }
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        vec3 V = normalize(cameraPosition - vW);
        vec3 N = normalize(vN);
        float nv = abs(dot(N, V));
        vec3 R = reflect(-V, N);
        float F = 0.12 + 0.88 * pow(1.0 - nv, 3.0);
        // fire in the crystal: split the refracted ray a little per colour
        vec3 t1 = refract(-V, N, 0.64), t2 = refract(-V, N, 0.67), t3 = refract(-V, N, 0.70);
        vec3 through = vec3(env(t1).r, env(t2).g, env(t3).b);
        vec3 col = env(R) * (F + 0.35) * 1.5 + through * 1.1;
        // facets catch the candle bulbs around them
        float seed = vId * 1.37 + dot(floor(N * 3.0), vec3(7.1, 13.3, 3.9));
        float phase = hash(seed) * 6.283 + dot(V, vec3(17.0, 23.0, 19.0));
        float glint = pow(max(0.0, sin(phase)), 40.0) * step(0.55, hash(seed + 4.2));
        float shimmer = 0.75 + 0.25 * sin(uTime * (1.3 + hash(vId) * 2.0) + vId);
        col += vec3(1.0, 0.78, 0.48) * uLamps * (0.16 * shimmer + glint * 5.0);
        col += (uSkyCol * 0.25 + uFlash * 0.8) * (0.1 + glint * 4.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scale = new THREE.Vector3();
  items.forEach((it, i) => {
    q.setFromAxisAngle(up, it.a);
    m.compose(it.p, q, scale.set(it.w, it.h * 1.25, it.w));
    mesh.setMatrixAt(i, m);
  });
  mesh.frustumCulled = false;
  bodies.follow(marker.parent).add(mesh);
  return { disposables: [geo, mat, mesh] as { dispose(): void }[], count: items.length };
}

// ------------------------------------------------------------------ fairy lights
export function createFairyLights(shared: Shared, bodies: Bodies, markers: Marker[]) {
  const group = new THREE.Group();
  const positions: number[] = [];
  const body: number[] = [];
  const phase: number[] = [];
  const wires: THREE.BufferGeometry[] = [];
  let s = 12;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (const mk of markers) {
    if (!mk.extras.points || !mk.name.startsWith('fairy')) continue;
    const b = bodies.id(mk.parent);
    const pts = mk.extras.points.map((p) => new THREE.Vector3().fromArray(p));
    const curve = new THREE.CatmullRomCurve3(pts);
    const length = curve.getLength();
    const n = Math.max(2, Math.round(length / (mk.name === 'fairy_tree' ? 0.13 : 0.115)));
    for (let i = 0; i < n; i++) {
      const p = curve.getPointAt((i + 0.5) / n);
      positions.push(p.x, p.y - 0.016, p.z);
      body.push(b);
      phase.push(rnd());
    }
    const wire = new THREE.TubeGeometry(curve, Math.min(260, pts.length * 3), 0.0025, 3, false);
    wire.deleteAttribute('uv');
    wire.setAttribute('aBody', new THREE.BufferAttribute(new Float32Array(wire.attributes.position.count).fill(b), 1));
    wires.push(wire);
  }

  const wireGeo = mergeGeometries(wires)!;
  const wireMat = new THREE.ShaderMaterial({
    uniforms: { uBodies: shared.uBodies, uLamps: shared.uLamps },
    vertexShader: /* glsl */ `
      ${BODY_VERTEX_PARS}
      void main() { gl_Position = projectionMatrix * viewMatrix * bodyMatrix() * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLamps;
      void main() { gl_FragColor = vec4(vec3(0.02, 0.022, 0.015) * (0.5 + uLamps), 1.0); }
    `,
  });
  const wireMesh = new THREE.Mesh(wireGeo, wireMat);
  wireMesh.frustumCulled = false;
  group.add(wireMesh);

  const ico = new THREE.IcosahedronGeometry(0.0125, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', ico.attributes.position);
  geo.instanceCount = body.length;
  geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('aBody', new THREE.InstancedBufferAttribute(new Float32Array(body), 1));
  geo.setAttribute('iPhase', new THREE.InstancedBufferAttribute(new Float32Array(phase), 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uBodies: shared.uBodies, uTime: shared.uTime },
    vertexShader: /* glsl */ `
      ${BODY_VERTEX_PARS}
      attribute vec3 iPos;
      attribute float iPhase;
      uniform float uTime;
      varying vec3 vC;
      void main() {
        float tw = 0.62 + 0.38 * sin(uTime * (0.8 + iPhase * 2.4) + iPhase * 80.0);
        float blink = pow(max(0.0, sin(uTime * 0.7 + iPhase * 300.0)), 24.0);
        vec3 warm = mix(vec3(1.0, 0.52, 0.16), vec3(1.0, 0.74, 0.42), fract(iPhase * 7.0));
        vC = warm * (4.2 * tw + 5.0 * blink);
        vec3 p = (bodyMatrix() * vec4(iPos + position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      void main() { gl_FragColor = vec4(vC, 1.0); }
    `,
  });
  const bulbs = new THREE.Mesh(geo, mat);
  bulbs.frustumCulled = false;
  group.add(bulbs);
  for (const w of wires) w.dispose();
  return { group, disposables: [wireGeo, wireMat, ico, geo, mat] as { dispose(): void }[] };
}
