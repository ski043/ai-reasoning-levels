/*
 * The anglerfish that lurks low on the left: needle teeth, an underbite, and a
 * wandering lure that is the only light on its own face.
 */
import * as THREE from "three";
import {
  Builder, mesh, oceanMaterial, quadInstances, rng,
  type Part, type Shared,
} from "./common";

/* kinds written into aData.x */
const SKIN = 0, JAW = 1, TOOTH = 2, LOWER_TOOTH = 3, FIN = 4, EYE = 5, STALK = 6, ESCA = 7, MOUTH = 8, JAW_MOUTH = 9;

type Keys = [number, number][];

function curve(keys: Keys, t: number): number {
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, v0] = keys[i - 1];
      const [t1, v1] = keys[i];
      let k = (t - t0) / (t1 - t0);
      k = k * k * (3 - 2 * k) * 0.5 + k * 0.5;
      return v0 + (v1 - v0) * k;
    }
  }
  return keys[keys.length - 1][1];
}

const TOP: Keys = [[0, 0.035], [0.07, 0.15], [0.2, 0.275], [0.36, 0.31], [0.55, 0.245], [0.75, 0.12], [0.9, 0.062], [1, 0.05]];
const BOTTOM: Keys = [[0, -0.005], [0.07, -0.03], [0.2, -0.045], [0.3, -0.13], [0.42, -0.27], [0.58, -0.24], [0.75, -0.115], [0.9, -0.058], [1, -0.042]];
const WIDTH: Keys = [[0, 0.055], [0.07, 0.15], [0.2, 0.22], [0.38, 0.235], [0.55, 0.18], [0.75, 0.082], [0.9, 0.035], [1, 0.014]];
const bodyX = (t: number) => 0.4 - 0.92 * t;

/* the lower jaw, from hinge (u=0) to chin (u=1) */
const jawX = (u: number) => 0.0 + 0.49 * u;
const jawRim = (u: number) => -0.135 + 0.115 * u * u;
const jawBottom = (u: number) => curve([[0, -0.24], [0.3, -0.34], [0.65, -0.28], [0.9, -0.16], [1, -0.06]], u);
const jawWidth = (u: number) => curve([[0, 0.21], [0.4, 0.215], [0.75, 0.155], [0.93, 0.08], [1, 0.02]], u);

function anglerGeometry() {
  const b = new Builder();
  const r = rng(1212);
  const around = 30;

  const loft = (
    rings: number,
    ring: (t: number, a: number, out: THREE.Vector3) => number,
    sOf: (t: number) => number,
  ) => {
    const start = b.count;
    const p = new THREE.Vector3(), pa = new THREE.Vector3(), pb = new THREE.Vector3(), pc = new THREE.Vector3(), pd = new THREE.Vector3();
    for (let i = 0; i <= rings; i++) {
      const t = i / rings;
      for (let j = 0; j < around; j++) {
        const a = (j / around) * Math.PI * 2;
        const kind = ring(t, a, p);
        ring(Math.min(1, t + 0.01), a, pa);
        ring(Math.max(0, t - 0.01), a, pb);
        ring(t, a + 0.08, pc);
        ring(t, a - 0.08, pd);
        const n = pc.sub(pd).cross(pa.sub(pb)).normalize();
        b.vertex(p.x, p.y, p.z, n.x, n.y, n.z, kind, sOf(t), r());
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < around; j++) {
        const q = start + i * around + j;
        const q1 = start + i * around + ((j + 1) % around);
        b.tri(q, q1, q + around);
        b.tri(q1, q1 + around, q + around);
      }
    }
  };

  // head and body
  loft(
    40,
    (t, a, out) => {
      const top = curve(TOP, t), bottom = curve(BOTTOM, t);
      const mid = (top + bottom) / 2, half = (top - bottom) / 2;
      const c = Math.cos(a), s = Math.sin(a);
      // a knobbly, sagging outline
      const lump = 1 + 0.045 * Math.sin(a * 5 + t * 23) * Math.sin(t * 31 + a * 2);
      out.set(bodyX(t), mid + half * s * lump, curve(WIDTH, t) * Math.sign(c) * Math.pow(Math.abs(c), 0.85) * lump);
      return t < 0.27 && s < -0.55 ? MOUTH : SKIN;
    },
    (t) => t,
  );

  // lower jaw: a deep scoop below, a dark floor above
  loft(
    22,
    (u, a, out) => {
      const c = Math.cos(a), s = Math.sin(a);
      const rim = jawRim(u);
      const depth = s < 0 ? (rim - jawBottom(u)) * Math.pow(-s, 0.8) : 0.05 * s;
      out.set(jawX(u), rim - depth, jawWidth(u) * c);
      return s > 0.12 ? JAW_MOUTH : JAW;
    },
    (u) => u,
  );

  // needle teeth
  const tooth = (base: THREE.Vector3, dir: THREE.Vector3, len: number, kind: number) => {
    const d = dir.clone().normalize();
    const origin = base.clone();
    const hook = (r() - 0.5) * 0.5;
    b.tube(
      (s, out) => {
        out.copy(origin).addScaledVector(d, len * s);
        out.x -= len * s * s * (0.3 + hook);
      },
      (s) => (0.0032 + len * 0.06) * Math.pow(1 - s, 1.2) + 0.0005,
      5, 5, kind, r(),
    );
  };
  const v = new THREE.Vector3(), d = new THREE.Vector3();
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const t = 0.008 + i * 0.033 + r() * 0.018;
      v.set(bodyX(t), curve(BOTTOM, t) + 0.015, side * curve(WIDTH, t) * 0.82);
      d.set(0.12 + (r() - 0.5) * 0.3, -1, side * (0.05 + r() * 0.3));
      tooth(v, d, (0.028 + 0.1 * r() * r()) * (1 - i * 0.04), TOOTH);
    }
    for (let i = 0; i < 8; i++) {
      const u = 0.36 + i * 0.08 + r() * 0.04;
      v.set(jawX(u), jawRim(u) - 0.01, side * jawWidth(u) * 0.93);
      d.set(0.1 + (r() - 0.5) * 0.3, 1, side * (0.08 + r() * 0.3));
      // a few of them are enormous
      tooth(v, d, (i % 3 === 1 ? 0.15 + 0.04 * r() : 0.035 + 0.06 * r()) * (0.6 + u * 0.45), LOWER_TOOTH);
    }
  }
  for (let i = -2; i <= 2; i++) {
    v.set(0.485 - Math.abs(i) * 0.008, -0.028, i * 0.019);
    d.set(0.2, 1, i * 0.14);
    tooth(v, d, Math.abs(i) === 1 ? 0.175 : 0.06 + 0.02 * r(), LOWER_TOOTH);
    v.set(0.39 - Math.abs(i) * 0.005, 0.004, i * 0.02 + 0.008);
    d.set(0.25, -1, i * 0.1);
    tooth(v, d, i % 2 ? 0.095 : 0.04, TOOTH);
  }

  // eyes, set high and small
  for (const side of [-1, 1]) {
    b.add(new THREE.SphereGeometry(0.037, 14, 10).translate(0.22, 0.15, side * 0.208), null, EYE, 0, 0, new THREE.Vector3(0.22, 0.15, side * 0.208));
  }

  // fins: ragged membranes stretched between rays
  const fan = (root: THREE.Vector3, dirA: THREE.Vector3, dirB: THREE.Vector3, len: number, rays: number) => {
    const tips: THREE.Vector3[] = [];
    for (let i = 0; i <= rays * 2; i++) {
      const k = i / (rays * 2);
      const dir = dirA.clone().lerp(dirB, k).normalize();
      const l = len * (i % 2 ? 0.68 : 0.92 + r() * 0.25) * (0.8 + 0.2 * Math.sin(k * Math.PI));
      tips.push(root.clone().addScaledVector(dir, l));
    }
    const normal = dirA.clone().cross(dirB).normalize();
    const hub = b.vertex(root.x, root.y, root.z, normal.x, normal.y, normal.z, FIN, 0, 0);
    const mids = tips.map((tip, i) => {
      const m = root.clone().lerp(tip, 0.55);
      return b.vertex(m.x, m.y, m.z, normal.x, normal.y, normal.z, FIN, 0.55, i / (rays * 2));
    });
    const ends = tips.map((tip, i) => b.vertex(tip.x, tip.y, tip.z, normal.x, normal.y, normal.z, FIN, 1, i / (rays * 2)));
    for (let i = 0; i < tips.length - 1; i++) {
      b.tri(hub, mids[i], mids[i + 1]);
      b.tri(mids[i], ends[i], mids[i + 1]);
      b.tri(mids[i + 1], ends[i], ends[i + 1]);
    }
    for (let i = 0; i <= rays * 2; i += 2) {
      const tip = tips[i];
      b.tube((s, out) => out.lerpVectors(root, tip, s), (s) => 0.0065 * (1 - s) + 0.0012, 3, 4, FIN, i / (rays * 2));
    }
  };
  fan(new THREE.Vector3(-0.5, 0.002, 0), new THREE.Vector3(-0.75, 0.75, 0), new THREE.Vector3(-0.75, -0.75, 0), 0.27, 5);
  for (const side of [-1, 1]) {
    fan(
      new THREE.Vector3(-0.02, -0.13, side * 0.21),
      new THREE.Vector3(-0.6, 0.35, side * 0.7),
      new THREE.Vector3(-0.35, -0.75, side * 0.55),
      0.2, 4,
    );
  }
  fan(new THREE.Vector3(-0.2, 0.19, 0), new THREE.Vector3(-0.2, 1, 0), new THREE.Vector3(-1, 0.25, 0), 0.19, 3);
  fan(new THREE.Vector3(-0.24, -0.18, 0), new THREE.Vector3(-0.5, -0.9, 0), new THREE.Vector3(-1, -0.2, 0), 0.15, 2);

  // fleshy tags under the chin
  for (let i = 0; i < 9; i++) {
    const u = 0.25 + r() * 0.65;
    const side = (r() - 0.5) * 1.4;
    const root = new THREE.Vector3(jawX(u), jawBottom(u) * 0.95, jawWidth(u) * side * 0.6);
    const len = 0.025 + r() * 0.06;
    b.tube(
      (s, out) => out.set(root.x - s * s * len * 0.4, root.y - s * len, root.z),
      (s) => 0.005 * (1 - s) + 0.001,
      3, 4, JAW, r(),
    );
  }

  // the rod and its lantern
  const lure = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0.17, 0.27, 0),
    new THREE.Vector3(0.2, 0.62, 0),
    new THREE.Vector3(0.62, 0.66, 0),
    new THREE.Vector3(0.71, 0.33, 0),
  );
  b.tube((s, out) => lure.getPoint(s, out), (s) => 0.0125 * (1 - s) + 0.0045, 30, 6, STALK);
  const tipPoint = lure.getPoint(1);
  b.add(new THREE.SphereGeometry(0.034, 16, 12).scale(0.85, 1.15, 0.85).translate(tipPoint.x, tipPoint.y - 0.022, tipPoint.z), null, ESCA, 1);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.tube(
      (s, out) =>
        out.set(
          tipPoint.x + Math.cos(a) * (0.02 + 0.035 * s) - s * s * 0.03,
          tipPoint.y - 0.04 - s * (0.05 + 0.02 * (i % 3)),
          tipPoint.z + Math.sin(a) * (0.02 + 0.035 * s),
        ),
      (s) => 0.0035 * (1 - s) + 0.0008,
      4, 3, STALK, 0.9, undefined, [1, 1],
    );
  }
  return { geometry: b.build(), tip: new THREE.Vector3(tipPoint.x, tipPoint.y - 0.022, tipPoint.z) };
}

export function createAngler(shared: Shared): Part {
  const { geometry, tip } = anglerGeometry();
  const own = {
    uJaw: { value: 0.24 },
    uLure: { value: new THREE.Vector3() },
    uLurePos: { value: new THREE.Vector3() },
    uGlow: { value: 1 },
  };

  const material = oceanMaterial(shared, {
    side: THREE.DoubleSide,
    uniforms: own,
    vertex: /* glsl */ `
      attribute vec4 aData;
      attribute vec3 aAux;
      uniform float uJaw;
      uniform vec3 uLure;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      varying vec4 vData;
      varying vec3 vAux;
      flat varying float vKind;
      void main() {
        float kind = floor(aData.x + 0.5);
        vKind = kind;
        vec3 p = position;
        vec3 n = normal;
        if (kind == ${JAW}.0 || kind == ${LOWER_TOOTH}.0 || kind == ${JAW_MOUTH}.0) {
          vec2 hinge = vec2(0.02, -0.13);
          float c = cos(uJaw), s = sin(uJaw);
          mat2 m = mat2(c, -s, s, c);
          p.xy = hinge + m*(p.xy - hinge);
          n.xy = m*n.xy;
        }
        if (kind == ${STALK}.0 || kind == ${ESCA}.0) p += uLure * aData.y*aData.y;
        // lazy tail beat
        float back = max(0.05 - p.x, 0.0);
        p.z += sin(uTime*1.5 + p.x*4.5) * 0.16 * back*back;
        if (kind == ${FIN}.0) p.z += sin(uTime*2.2 + p.y*14.0 + p.x*9.0) * 0.018 * aData.y;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        vNormal = mat3(modelMatrix) * n;
        vLocal = position;
        vData = aData;
        vAux = aAux;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragment: /* glsl */ `
      uniform vec3 uLurePos;
      uniform float uGlow;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      varying vec4 vData;
      varying vec3 vAux;
      flat varying float vKind;
      void main() {
        float kind = vKind;
        vec3 v = normalize(cameraPosition - vWorld);
        vec3 n = normalize(vNormal);
        if (dot(n, v) < 0.0) n = -n;
        vec3 q = vLocal*26.0;
        float wart = noise3(q), fine = noise3(vLocal*75.0);
        vec3 bump = vec3(noise3(q + 17.0), noise3(q + 41.0), noise3(q + 73.0)) - 0.5;

        vec3 albedo; float gloss = 0.0; vec3 glow = vec3(0.0);
        vec3 lureColor = vec3(0.28, 1.0, 0.82);
        if (kind == ${SKIN}.0 || kind == ${JAW}.0) {
          n = normalize(n + bump*0.9);
          albedo = mix(vec3(0.040, 0.022, 0.034), vec3(0.100, 0.055, 0.068), smoothstep(0.35, 0.75, wart)) * (0.7 + 0.6*fine);
          gloss = 0.55;
          // a dotted sense line runs from the brow to the tail
          float line = vLocal.y - 0.045 - 0.075*sin(vLocal.x*6.0 + 0.4);
          float pore = smoothstep(0.020, 0.006, length(vec2((fract(vLocal.x*19.0) - 0.5)/19.0, line)));
          glow += vec3(0.15, 0.75, 0.70) * pore * step(vLocal.x, 0.2) * (0.06 + 0.55*uDark) * (1.0 - uPresence);
          float spot = smoothstep(0.80, 0.90, noise3(vLocal*38.0 + 5.0)) * step(vLocal.x, 0.1) * smoothstep(0.08, -0.05, vLocal.y);
          glow += vec3(0.1, 0.7, 0.9) * spot * 0.8 * uDark * (1.0 - uPresence);
        } else if (kind == ${TOOTH}.0 || kind == ${LOWER_TOOTH}.0) {
          albedo = vec3(0.55, 0.60, 0.52);
          gloss = 1.0;
          glow += lureColor * 0.05 * uGlow;
        } else if (kind == ${FIN}.0) {
          albedo = vec3(0.09, 0.045, 0.06) * (0.7 + 0.6*noise2(vec2(vData.z*60.0, vData.y*4.0)));
          glow += vec3(0.05, 0.16, 0.24) * smoothstep(0.75, 1.0, vData.y) * 0.10;
        } else if (kind == ${EYE}.0) {
          // a pale ring around a wide black pupil, and one wet glint
          albedo = vec3(0.01);
          vec3 en = normalize(vLocal - vAux);
          float side = sign(vAux.z);
          float off = length(en - normalize(vec3(0.45, 0.05, side)));
          glow += vec3(0.55, 1.0, 0.80) * smoothstep(0.32, 0.40, off) * smoothstep(0.56, 0.46, off) * (0.16 + 0.20*uDark) * (1.0 - uPresence);
          glow += vec3(1.0) * smoothstep(0.20, 0.08, length(en - normalize(vec3(0.6, 0.4, side)))) * 0.8 * (1.0 - uPresence);
          gloss = 1.6;
        } else if (kind == ${STALK}.0) {
          albedo = vec3(0.12, 0.07, 0.07);
          glow += lureColor * pow(max(vData.y, 0.0), 6.0) * 0.55 * uGlow;
        } else if (kind == ${ESCA}.0) {
          albedo = vec3(0.3);
          float facing = max(dot(n, v), 0.0);
          glow += mix(lureColor, vec3(0.9, 1.0, 0.95), facing*facing) * (0.8 + 1.6*facing) * uGlow;
        } else {
          albedo = vec3(0.09, 0.008, 0.014) * (0.6 + 0.8*wart);
          gloss = 0.3;
        }

        vec3 light = vec3(0.025, 0.095, 0.17) * (0.35 + 0.65*max(n.y, 0.0)) * (1.0 - 0.6*uDark);
        vec3 W = vec3(0.0, 1.85, -4.2) - vWorld;
        float wd = length(W); W /= wd;
        light += vec3(1.0, 0.6, 0.3) * uLamp * max(dot(n, W), 0.0) * 1.15 / (1.0 + 0.09*wd*wd);
        // its own lantern
        vec3 L = uLurePos - vWorld;
        float d = length(L); L /= d;
        float reach = uGlow / (1.0 + d*d*6.5);
        float diffuse = max(dot(n, L)*0.85 + 0.15, 0.0);
        light += lureColor * diffuse * reach * 4.6;
        vec3 col = albedo * light;
        col += lureColor * pow(max(dot(n, normalize(L + v)), 0.0), 26.0) * gloss * reach * 0.75;
        float rim = pow(max(1.0 - max(dot(n, v), 0.0), 0.0), 3.0);
        col += vec3(0.008, 0.056, 0.105) * rim * (1.0 - 0.5*uDark) * (1.0 - 0.6*uPresence);
        col += vec3(0.2, 0.9, 1.0) * tapWave(vWorld) * 0.04;
        col = mix(col, waterColor(-v), fogAmount(0.80));
        col += glow * (1.0 - fogAmount(0.55));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const fish = mesh(geometry, material);
  fish.scale.setScalar(1.3);

  const halo = mesh(
    quadInstances(1, {}),
    oceanMaterial(shared, {
      blend: "add",
      uniforms: own,
      vertex: /* glsl */ `
        uniform vec3 uLurePos;
        varying vec2 vUv;
        void main() {
          vec4 mvPosition = viewMatrix * vec4(uLurePos, 1.0);
          mvPosition.xy += position.xy * 0.75;
          mvPosition.z += 0.05;
          gl_Position = projectionMatrix * mvPosition;
          vUv = position.xy*2.0;
          #include <fog_vertex>
        }
      `,
      fragment: /* glsl */ `
        uniform float uGlow;
        varying vec2 vUv;
        void main() {
          float r2 = dot(vUv, vUv);
          float a = (exp(-r2*30.0)*0.45 + exp(-r2*5.0)*(0.05 + 0.03*uDark)) * max(1.0 - r2, 0.0);
          gl_FragColor = vec4(vec3(0.22, 1.0, 0.78) * a * uGlow * (1.0 - fogAmount(0.55)), 1.0);
        }
      `,
    }),
    -16,
  );

  const home = new THREE.Vector3(-2.25, 0.3, -8.5);
  let startled = 0;
  let glow = 1;

  return {
    objects: [fish, halo],
    update(dt, t, state) {
      startled *= Math.exp(-dt * 0.9);
      const p = state.presence;
      const q = p * p * (3 - 2 * p);
      fish.position.set(
        home.x + Math.sin(t * 0.085) * 0.35 - q * 6.5 - startled * 0.25,
        home.y + Math.sin(t * 0.43) * 0.07 + Math.sin(t * 0.17) * 0.1 - q * 1.4,
        home.z + Math.sin(t * 0.061 + 1) * 0.3 - q * 4.0,
      );
      fish.rotation.set(
        0,
        -0.62 + Math.sin(t * 0.12) * 0.22 + q * 3.3,
        0.06 + Math.sin(t * 0.31) * 0.05 + startled * 0.15,
        "YZX",
      );
      const yawn = Math.pow(Math.max(0, Math.sin(t * 0.37 + 2.0)), 6);
      own.uJaw.value = 0.24 + Math.sin(t * 1.3) * 0.03 + yawn * 0.28 + startled * 0.34;
      own.uLure.value.set(
        Math.sin(t * 0.71) * 0.075 + Math.sin(t * 1.93) * 0.028,
        Math.sin(t * 1.13) * 0.055 + Math.sin(t * 2.7) * 0.012,
        Math.sin(t * 0.83) * 0.13,
      );
      const flicker = 0.9 + 0.1 * Math.sin(t * 7.3) * Math.sin(t * 3.1);
      const wanted = (0.75 + 0.8 * state.dark) * flicker * (1 - Math.min(1, p * 1.6)) * (startled > 0.45 ? 0.08 : 1);
      glow += (wanted - glow) * (1 - Math.exp(-dt * 9));
      own.uGlow.value = glow;
      fish.updateMatrix();
      const lurePos = own.uLurePos.value;
      lurePos.copy(tip).add(own.uLure.value).applyMatrix4(fish.matrix);
    },
    tap(point) {
      if (fish.position.distanceTo(point) < 6) startled = 1;
    },
  };
}
