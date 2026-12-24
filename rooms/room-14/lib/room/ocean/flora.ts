/*
 * What grows on the floor: anemones, coral fans, sea whips, sea pens, tube
 * worms and glass sponges. All swaying and retracting happens in the vertex shaders.
 */
import * as THREE from "three";
import {
  Builder, instanced, mesh, oceanMaterial, rng,
  type Part, type Quality, type Shared,
} from "./common";
import type { Layout, Plant } from "./layout";

const VERT_HEAD = /* glsl */ `
  attribute vec4 aData;   // kind, s along the part, random, radius
  attribute vec3 aAux;    // root of the part
  attribute vec4 iPos;    // xyz, size
  attribute vec4 iColor;  // rgb, seed
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying vec4 vData;
  varying vec3 vLocal;
  mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
`;

/* finishes a vertex given local position p and normal n */
const VERT_TAIL = /* glsl */ `
  vLocal = p;
  mat2 yaw = turn(iColor.w);
  p.xz = yaw * p.xz;
  n.xz = yaw * n.xz;
  vec3 world = iPos.xyz + p * iPos.w;
  vWorld = world;
  vNormal = n;
  vColor = iColor.rgb;
  vData = aData;
  vec4 mvPosition = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
`;

const FRAG_HEAD = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying vec4 vData;
  varying vec3 vLocal;

  vec3 ambientAndWindow(vec3 p, vec3 n) {
    vec3 light = vec3(0.028, 0.105, 0.185) * (0.45 + 0.55*n.y) * (1.0 - 0.62*uDark);
    vec3 L = vec3(0.0, 1.85, -4.2) - p;
    float dist = length(L); L /= dist;
    float spot = smoothstep(0.62, 0.97, dot(-L, vec3(0.0, -0.3846, -0.9231)));
    light += vec3(1.0, 0.56, 0.24) * uLamp * spot * (0.25 + 0.75*max(dot(n, L), 0.0)) * 3.4 / (1.0 + 0.085*dist*dist);
    return light;
  }
  float glowLevel(float low, float high) {
    return mix(low, high, uDark) * (1.0 - 0.94*uPresence);
  }
  vec3 throughWater(vec3 col, vec3 glow) {
    vec3 dir = normalize(vWorld - cameraPosition);
    col = mix(col, waterColor(dir), fogAmount(0.90));
    return col + glow * (1.0 - fogAmount(0.55));
  }
`;

function instanceData(plants: Plant[]) {
  const pos = new Float32Array(plants.length * 4);
  const col = new Float32Array(plants.length * 4);
  plants.forEach((p, i) => {
    pos.set([p.x, p.y, p.z, p.size], i * 4);
    col.set([p.color.r, p.color.g, p.color.b, p.yaw], i * 4);
  });
  return { iPos: [pos, 4] as [Float32Array, number], iColor: [col, 4] as [Float32Array, number] };
}

/* ------------------------------------------------------------- anemones -- */

function anemones(shared: Shared, plants: Plant[], detail: "near" | "far", low: boolean) {
  const b = new Builder();
  const r = rng(21);
  const near = detail === "near";
  const around = near ? 11 : 7;
  b.tube(
    (s, out) => out.set(0, -0.04 + s * 0.22, 0),
    (s) => 0.11 - 0.045 * Math.sin(s * Math.PI * 0.9) + (s > 0.93 ? -0.012 : 0),
    near ? 5 : 2, around, 0,
  );
  const disc = new THREE.CircleGeometry(0.098, around).rotateX(-Math.PI / 2).translate(0, 0.175, 0);
  b.add(disc, null, 0, 1);
  const count = near ? (low ? 18 : 24) : 11;
  const thick = near ? 1 : 1.6;
  const root = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const a = i * 2.39996;
    const rad = 0.02 + 0.07 * Math.sqrt(t);
    root.set(Math.cos(a) * rad, 0.17, Math.sin(a) * rad);
    const tilt = 0.25 + 1.05 * t + (r() - 0.5) * 0.3;
    const len = 0.17 + 0.15 * r() + 0.05 * t;
    const ox = Math.cos(a) * Math.sin(tilt), oy = Math.cos(tilt), oz = Math.sin(a) * Math.sin(tilt);
    const origin = root.clone();
    b.tube(
      (s, out) =>
        out.set(
          origin.x + ox * len * s,
          origin.y + oy * len * s + (t - 0.55) * len * s * s * -0.5 + s * s * 0.05,
          origin.z + oz * len * s,
        ),
      (s) => thick * (0.0135 * (1 - 0.55 * s) + 0.0068 * Math.exp(-Math.pow((s - 0.93) * 9, 2)) - (s > 0.99 ? 0.006 : 0)),
      near ? 4 : 3, 3, 1, r(), origin,
    );
  }
  return mesh(instanced(b.build(), plants.length, instanceData(plants)), anemoneMaterial(shared));
}

function starfish(shared: Shared, plants: Plant[]) {
  const b = new Builder();
  const r = rng(61);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const curl = (r() - 0.5) * 1.1;
    const len = 0.15 + r() * 0.05;
    b.tube(
      (s, out) => {
        const turned = a + curl * s * s;
        out.set(Math.cos(turned) * len * s, 0.034 - 0.024 * s, Math.sin(turned) * len * s);
      },
      (s) => 0.034 * (1 - 0.78 * s) - (s > 0.97 ? 0.006 : 0),
      5, 6, 0, r(),
    );
  }
  return mesh(instanced(b.build(), plants.length, instanceData(plants)), anemoneMaterial(shared));
}

/* anemone bodies and tentacles; starfish are simply all body */
function anemoneMaterial(shared: Shared) {
  return oceanMaterial(shared, {
    vertex: /* glsl */ `
      ${VERT_HEAD}
      void main() {
        vec3 p = position;
        vec3 n = normal;
        float hide = max(uPresence, startle(iPos.xyz, 4.5));
        if (aData.x > 0.5) {
          float s = aData.y;
          float ph = uTime*1.15 + iColor.w*3.0 + aData.z*TAU;
          p.x += sin(ph + s*2.6)*0.055*s*s + sin(uTime*0.55 + iPos.x)*0.045*s*s;
          p.z += cos(ph*0.83 + s*3.1)*0.055*s*s;
          p.y += sin(ph*0.7 + s*2.0)*0.018*s;
          p = mix(p, aAux, hide*0.84);
        } else {
          p.y *= 1.0 - 0.3*hide;
        }
        ${VERT_TAIL}
      }
    `,
    fragment: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(max(1.0 - abs(dot(n, v)), 0.0), 2.0);
        float s = vData.y;
        float kind = vData.x;
        float stripe = 0.7 + 0.3*sin(atan(vLocal.z, vLocal.x)*14.0);
        vec3 albedo = vColor*0.20 + 0.03;
        vec3 glow;
        vec3 col;
        if (kind < 0.5) {
          col = albedo * ambientAndWindow(vWorld, n) * stripe;
          glow = vColor * (0.02 + 0.06*s + 0.22*s*s*s*stripe) * glowLevel(0.35, 1.3);
        } else {
          col = albedo * ambientAndWindow(vWorld, n) * 1.3;
          float pulse = 0.78 + 0.22*sin(uTime*1.7 - s*5.0 + vData.z*9.0);
          float tip = smoothstep(0.78, 0.97, s);
          glow = vColor * (0.05 + 0.20*s*s + 1.5*tip + 0.22*fres) * pulse * glowLevel(0.32, 1.55);
          glow += tip * tip * vec3(0.5) * glowLevel(0.05, 0.6);
        }
        glow += vec3(0.2, 0.9, 1.0) * tapWave(vWorld) * 0.5;
        gl_FragColor = vec4(throughWater(col, glow), 1.0);
      }
    `,
  });
}

/* ---------------------------------------------------------- coral fans -- */

function fanGeometry(seed: number, low: boolean) {
  const r = rng(seed);
  const b = new Builder();
  const bud = new THREE.TetrahedronGeometry(1.25, 0);
  const m = new THREE.Matrix4();
  const maxDepth = low ? 3 : 4;
  const branch = (from: THREE.Vector3, angle: number, lean: number, len: number, rad: number, depth: number) => {
    const to = new THREE.Vector3(
      from.x + Math.sin(angle) * len,
      from.y + Math.cos(angle) * len,
      from.z + lean * len,
    );
    const bend = (r() - 0.5) * len * 0.45;
    const start = from.clone();
    b.tube(
      (s, out) => {
        out.lerpVectors(start, to, s);
        out.x += Math.cos(angle) * Math.sin(s * Math.PI) * bend;
        out.y -= Math.sin(angle) * Math.sin(s * Math.PI) * bend;
      },
      (s) => rad * (1 - 0.32 * s),
      depth >= 2 ? 1 : 2, depth > 0 ? 3 : 5, 0, r(), undefined,
      [from.y, to.y],
    );
    if (depth >= maxDepth) {
      m.makeScale(rad * 2.1, rad * 2.1, rad * 2.1).setPosition(to);
      b.add(bud.clone(), m, 1, to.y, r());
      return;
    }
    const kids = r() < (depth < 2 ? 0.55 : 0.22) ? 3 : 2;
    for (let k = 0; k < kids; k++) {
      const spread = (k / (kids - 1) - 0.5) * (0.95 + r() * 0.5);
      branch(
        to,
        (angle + spread) * 0.93 + (r() - 0.5) * 0.22,
        (r() - 0.5) * 0.3,
        len * (0.68 + r() * 0.2),
        rad * 0.69,
        depth + 1,
      );
    }
  };
  branch(new THREE.Vector3(0, -0.02, 0), 0, 0, 0.3, 0.042, 0);
  bud.dispose();
  return b.build();
}

function fans(shared: Shared, plants: Plant[], seed: number, low: boolean) {
  const material = oceanMaterial(shared, {
    vertex: /* glsl */ `
      ${VERT_HEAD}
      void main() {
        vec3 p = position;
        vec3 n = normal;
        float h = max(p.y, 0.0);
        float ph = uTime*0.75 + iPos.x*0.9 + iPos.z*0.6;
        p.z += (sin(ph + p.x*2.0) * 0.07 + sin(ph*2.3 + p.y*5.0)*0.018) * h*h;
        p.x += sin(ph*0.8) * 0.035 * h*h;
        ${VERT_TAIL}
      }
    `,
    fragment: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(max(1.0 - abs(dot(n, v)), 0.0), 2.0);
        float s = clamp(vData.y, 0.0, 1.0);
        float hide = max(uPresence, startle(vWorld, 4.5));
        vec3 col = (vColor*0.22 + 0.025) * ambientAndWindow(vWorld, n);
        float travel = pow(max(0.5 + 0.5*sin(uTime*1.4 - s*9.0 + vData.z*2.0 + vWorld.x), 0.0), 6.0);
        float bud = step(0.5, vData.x);
        float polyp = smoothstep(0.62, 0.9, noise3(vWorld*38.0));
        vec3 glow = vColor * (0.012 + 0.09*s*s + 0.08*travel + 0.14*fres*s + 0.25*polyp*s) * glowLevel(0.4, 1.7);
        glow += bud * mix(vColor, vec3(1.0), 0.22) * (0.8 + 0.4*sin(uTime*2.0 + vData.z*40.0)) * glowLevel(0.30, 1.9);
        glow *= 1.0 - 0.8*hide;
        glow += vec3(0.2, 0.9, 1.0) * tapWave(vWorld) * 0.6;
        gl_FragColor = vec4(throughWater(col, glow), 1.0);
      }
    `,
  });
  return mesh(instanced(fanGeometry(seed, low), plants.length, instanceData(plants)), material);
}

/* ----------------------------------------------------------- sea whips -- */

function whips(shared: Shared, plants: Plant[], low: boolean) {
  const b = new Builder();
  b.tube(
    (s, out) => out.set(0, s, 0),
    (s) => 1 - 0.6 * s,
    low ? 7 : 9, 4, 0,
  );
  const bulb = new THREE.IcosahedronGeometry(1, 0);
  b.add(bulb, null, 1, 1);
  const r = rng(31);
  const pos = new Float32Array(plants.length * 4);
  const col = new Float32Array(plants.length * 4);
  plants.forEach((p, i) => {
    pos.set([p.x, p.y - 0.03, p.z, p.size], i * 4);
    col.set([p.color.r, p.color.g, p.color.b, p.yaw], i * 4);
  });
  const shape = new Float32Array(plants.length * 2);
  plants.forEach((p, i) => shape.set([0.0048 + 0.0058 * r() + p.size * 0.0032, r()], i * 2));
  const material = oceanMaterial(shared, {
    vertex: /* glsl */ `
      ${VERT_HEAD}
      attribute vec2 iShape; // thickness, variation
      void main() {
        float s = aData.y;
        float len = iPos.w;
        float radius = iShape.x;
        vec3 n = normal;
        vec3 p;
        if (aData.x > 0.5) {
          // not every stem carries a bud, and a bud is a slender thing
          p = position * radius * (0.85 + iShape.y*0.6) * step(0.4, iShape.y) * smoothstep(0.38, 0.7, len);
          p.y = p.y*3.4 + len;
        } else {
          p = vec3(position.x*radius, s*len, position.z*radius);
        }
        float ph = uTime*0.72 + iPos.x*0.45 + iPos.z*0.3 + iShape.y*1.9;
        float reach = len * s*s;
        p.x += (sin(ph - s*2.3)*0.16 + sin(ph*2.3 - s*5.5)*0.035 + 0.05) * reach;
        p.z += cos(ph*0.83 - s*2.9) * 0.12 * reach;
        // each stem of a tuft leans its own way
        p.xz += vec2(cos(iShape.y*41.0), sin(iShape.y*41.0)) * 0.20 * reach;
        p.y -= 0.07 * reach;
        float flinch = startle(iPos.xyz, 5.0);
        p.x += sin(iShape.y*20.0) * flinch * 0.25 * reach;
        p.y *= 1.0 - 0.16*flinch - 0.34*uPresence;
        vLocal = p;
        vec3 world = iPos.xyz + p;
        vWorld = world;
        vNormal = n;
        vColor = iColor.rgb;
        vData = vec4(aData.x, s, iShape.y, len);
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragment: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(max(1.0 - abs(dot(n, v)), 0.0), 1.6);
        float s = vData.y;
        vec3 col = (vColor*0.16 + 0.03) * ambientAndWindow(vWorld, n) * 1.4;
        col += vec3(0.002, 0.014, 0.024) * fres * (1.0 - 0.6*uDark);
        vec3 glow;
        float pulse = 0.7 + 0.3*sin(uTime*1.25 + vData.z*30.0);
        if (vData.x > 0.5) {
          // only some tips are lit at any moment
          float lit = 0.25 + 0.75*smoothstep(0.25, 0.7, vData.z);
          glow = mix(vColor, vec3(1.0), 0.10) * pulse * lit * glowLevel(0.40, 1.9);
        } else {
          float run = pow(max(0.5 + 0.5*sin(s*vData.w*9.0 - uTime*2.1 + vData.z*20.0), 0.0), 14.0);
          glow = vColor * (s*s*s*0.34 + run*0.30*s + fres*s*0.06) * glowLevel(0.22, 1.35);
        }
        glow += vec3(0.2, 0.9, 1.0) * tapWave(vWorld) * 0.5;
        gl_FragColor = vec4(throughWater(col, glow), 1.0);
      }
    `,
  });
  return mesh(
    instanced(b.build(), plants.length, { iPos: [pos, 4], iColor: [col, 4], iShape: [shape, 2] }),
    material,
  );
}

/* ------------------------------------------------------------- sea pens -- */

/** A quill of the sea: one stalk, two rows of curved leaflets full of polyps. */
function pens(shared: Shared, plants: Plant[]) {
  const b = new Builder();
  b.tube(
    (s, out) => out.set(0, -0.04 + s * 1.04, 0),
    (s) => 0.028 * (1 - 0.8 * s) + 0.003,
    7, 4, 0,
  );
  const PAIRS = 11;
  for (let k = 0; k < PAIRS; k++) {
    const t = k / (PAIRS - 1);
    const y = 0.3 + 0.67 * t;
    const len = 0.07 + 0.25 * Math.pow(Math.sin(Math.PI * (0.16 + 0.8 * t)), 0.9);
    for (const side of [-1, 1]) {
      const start = b.count;
      const lift = side > 0 ? 0 : 0.028;
      for (let j = 0; j <= 2; j++) {
        const u = j / 2;
        const x = side * len * u;
        const yy = y + lift + len * (0.8 * u - 0.3 * u * u);
        const w = 0.02 * (1 - 0.82 * u);
        for (const edge of [-1, 1]) {
          b.vertex(x, yy + edge * w, len * u * u * 0.22, 0, 0, 1, 1, y + lift, side, u, 0, y + lift, 0);
        }
      }
      for (let j = 0; j < 2; j++) {
        const q = start + j * 2;
        b.tri(q, q + 2, q + 1);
        b.tri(q + 1, q + 2, q + 3);
      }
    }
  }
  const material = oceanMaterial(shared, {
    side: THREE.DoubleSide,
    vertex: /* glsl */ `
      ${VERT_HEAD}
      void main() {
        vec3 p = position;
        vec3 n = normal;
        float hide = max(uPresence, startle(iPos.xyz, 4.5));
        float s = aData.x > 0.5 ? aData.y : p.y;
        if (aData.x > 0.5) {
          float u = aData.w;
          // startled, the leaflets fold up along the stalk
          p = mix(p, vec3(aAux.x, aAux.y + u*0.09, aAux.z), hide*0.82);
          p.z += sin(uTime*1.6 - s*7.0 + u*2.0 + iColor.w*3.0)*0.04*u;
          p.y += sin(uTime*1.3 - s*9.0 + u*3.0)*0.012*u;
        }
        p.y *= 1.0 - 0.28*hide;
        float ph = uTime*0.62 + iPos.x*0.5 + iPos.z*0.4;
        p.x += (sin(ph - s*1.8)*0.11 + 0.06)*s*s;
        p.z += cos(ph*0.8 - s*2.2)*0.07*s*s;
        ${VERT_TAIL}
      }
    `,
    fragment: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        float s = vData.y;
        float u = vData.w;
        vec3 col = (vColor*0.30 + 0.03) * ambientAndWindow(vWorld, n) * 1.25;
        float wave = pow(max(0.5 + 0.5*sin(uTime*1.8 - s*8.0 + vWorld.x*2.0), 0.0), 6.0);
        vec3 glow;
        if (vData.x < 0.5) {
          glow = vColor * (0.04 + 0.22*s*s + 0.30*wave) * glowLevel(0.22, 1.2);
        } else {
          float polyp = smoothstep(0.34, 0.08, abs(fract(u*3.5) - 0.5)) * step(0.14, u);
          glow = vColor * (0.05 + 0.10*u + 0.40*wave*u + polyp*(0.30 + 0.45*wave)) * glowLevel(0.26, 1.35);
          glow += vec3(0.35) * polyp * wave * glowLevel(0.05, 0.6);
        }
        glow += vec3(0.2, 0.9, 1.0) * tapWave(vWorld) * 0.45;
        gl_FragColor = vec4(throughWater(col, glow), 1.0);
      }
    `,
  });
  return mesh(instanced(b.build(), plants.length, instanceData(plants)), material);
}

/* ----------------------------------------------------------- tube worms -- */

function worms(shared: Shared, plants: Plant[], low: boolean) {
  const b = new Builder();
  const r = rng(41);
  const tubes = low ? 8 : 11;
  const blades = low ? 9 : 12;
  const tip = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  for (let i = 0; i < tubes; i++) {
    const a = i * 2.39996;
    const rad = 0.035 + 0.2 * Math.sqrt(i / tubes);
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
    const h = 0.34 + 0.62 * r() * (1 - (i / tubes) * 0.45);
    const lx = bx * (0.35 + r() * 0.5), lz = bz * (0.35 + r() * 0.5);
    const path = (s: number, out: THREE.Vector3) =>
      out.set(bx + lx * s + Math.sin(s * 4 + i) * 0.022, -0.05 + h * s, bz + lz * s + Math.cos(s * 3 + i) * 0.018);
    b.tube(path, (s) => 0.024 + 0.003 * Math.sin(s * 30) + (s > 0.97 ? 0.005 : 0), 9, 5, 0, r());
    path(1, tip);
    path(0.9, axis);
    axis.subVectors(tip, axis).normalize();
    e1.crossVectors(axis, new THREE.Vector3(0, 0, 1)).normalize();
    e2.crossVectors(axis, e1);
    const rootTip = tip.clone();
    for (let k = 0; k < blades; k++) {
      const ba = (k / blades) * Math.PI * 2 + r() * 0.3;
      const out = e1.clone().multiplyScalar(Math.cos(ba)).addScaledVector(e2, Math.sin(ba));
      const side = new THREE.Vector3().crossVectors(axis, out);
      const len = 0.1 + 0.08 * r();
      const spread = 0.04 + 0.07 * r();
      const start = b.count;
      const rand = r();
      const ax = axis.clone();
      for (let j = 0; j <= 4; j++) {
        const s = j / 4;
        const w = 0.0150 * Math.sin(Math.PI * (0.12 + 0.88 * s)) + 0.001;
        const px = rootTip.x + ax.x * len * s + out.x * spread * Math.sin(s * 2.2);
        const py = rootTip.y + ax.y * len * s + out.y * spread * Math.sin(s * 2.2) - 0.025 * s * s * s;
        const pz = rootTip.z + ax.z * len * s + out.z * spread * Math.sin(s * 2.2);
        for (const side2 of [-1, 1]) {
          b.vertex(
            px + side.x * w * side2, py + side.y * w * side2, pz + side.z * w * side2,
            out.x, out.y, out.z, 1, s, rand, side2,
            rootTip.x, rootTip.y - 0.05, rootTip.z,
          );
        }
      }
      for (let j = 0; j < 4; j++) {
        const q = start + j * 2;
        b.tri(q, q + 1, q + 2);
        b.tri(q + 1, q + 3, q + 2);
      }
    }
  }
  const material = oceanMaterial(shared, {
    side: THREE.DoubleSide,
    vertex: /* glsl */ `
      ${VERT_HEAD}
      void main() {
        vec3 p = position;
        vec3 n = normal;
        float hide = max(uPresence, startle(iPos.xyz, 4.8));
        if (aData.x > 0.5) {
          float s = aData.y;
          float ph = uTime*1.6 + aData.z*TAU + iPos.x*3.0;
          p.x += sin(ph)*0.016*s + sin(uTime*0.6 + iPos.z)*0.03*s;
          p.z += cos(ph*0.8)*0.016*s;
          p = mix(p, aAux, smoothstep(0.0, 1.0, hide));
        }
        ${VERT_TAIL}
      }
    `,
    fragment: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        float s = vData.y;
        vec3 col; vec3 glow;
        if (vData.x < 0.5) {
          float ring = 0.75 + 0.25*sin(s*58.0);
          col = mix(vec3(0.09, 0.085, 0.085), vec3(0.38, 0.34, 0.30), s) * ring * ambientAndWindow(vWorld, n);
          glow = vec3(1.0, 0.32, 0.18) * smoothstep(0.62, 1.0, s) * 0.10 * glowLevel(0.3, 1.4);
        } else {
          col = vec3(0.34, 0.045, 0.03) * ambientAndWindow(vWorld, n) * 1.5;
          glow = mix(vec3(1.0, 0.05, 0.07), vec3(1.0, 0.45, 0.2), s*s)
            * (0.06 + 0.45*s*s + 1.0*smoothstep(0.82, 1.0, s)) * glowLevel(0.20, 1.15)
            * (0.85 + 0.15*sin(uTime*2.2 + vData.z*25.0));
        }
        gl_FragColor = vec4(throughWater(col, glow), 1.0);
      }
    `,
  });
  return mesh(instanced(b.build(), plants.length, instanceData(plants)), material);
}

/* -------------------------------------------------------- glass sponges -- */

function sponges(shared: Shared, plants: Plant[]) {
  const points: THREE.Vector2[] = [];
  for (let i = 0; i <= 9; i++) {
    const s = i / 9;
    points.push(new THREE.Vector2(0.035 + 0.13 * Math.pow(Math.sin(s * 2.25), 1.4) + 0.035 * s * s * s, s * 0.62));
  }
  const b = new Builder();
  const vase = new THREE.LatheGeometry(points, 11);
  const p = vase.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const s = p.getY(i) / 0.62;
    b.vertex(
      p.getX(i), p.getY(i), p.getZ(i),
      vase.attributes.normal.getX(i), vase.attributes.normal.getY(i), vase.attributes.normal.getZ(i),
      0, s,
    );
  }
  const index = vase.index!;
  for (let i = 0; i < index.count; i += 3) b.tri(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  vase.dispose();
  const top = points[points.length - 1];
  b.add(new THREE.TorusGeometry(top.x, 0.009, 4, 11).rotateX(Math.PI / 2).translate(0, top.y, 0), null, 1, 1);
  b.add(new THREE.IcosahedronGeometry(0.045, 0).translate(0, 0.17, 0), null, 2, 0.3);
  const material = oceanMaterial(shared, {
    side: THREE.DoubleSide,
    blend: "premultiplied",
    vertex: /* glsl */ `
      ${VERT_HEAD}
      void main() {
        vec3 p = position;
        vec3 n = normal;
        float ph = uTime*0.8 + iPos.x;
        // no two alike: some tall and crooked, some squat
        p.y *= 0.85 + 0.75*fract(iColor.w*3.7);
        p.x += sin(ph)*0.045*p.y*p.y + sin(iColor.w*7.0)*0.34*p.y*p.y;
        p.z += cos(ph*0.7)*0.03*p.y*p.y;
        ${VERT_TAIL}
        vLocal = position; // the weave follows the body
      }
    `,
    fragment: /* glsl */ `
      ${FRAG_HEAD}
      void main() {
        vec3 n = normalize(vNormal);
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(max(1.0 - abs(dot(n, v)), 0.0), 1.5);
        float s = vData.y;
        float hide = max(uPresence, startle(vWorld, 4.5));
        float around = atan(vLocal.z, vLocal.x) / TAU;
        float l1 = abs(fract(around*17.0 + s*9.0) - 0.5);
        float l2 = abs(fract(around*17.0 - s*9.0) - 0.5);
        float lattice = max(smoothstep(0.36, 0.48, l1), smoothstep(0.36, 0.48, l2));
        vec3 lit = ambientAndWindow(vWorld, n);
        vec3 col = vec3(0.34, 0.38, 0.40) * lit * (0.18 + 0.36*lattice + 0.6*fres);
        vec3 glow = vColor * (0.035 + 0.11*lattice*(1.0-s*0.6) + 0.30*fres + 0.10*(1.0-s)*(1.0-s)) * glowLevel(0.25, 1.25);
        float alpha = 0.16 + 0.18*lattice + 0.30*fres;
        if (vData.x > 1.5) { glow = mix(vColor, vec3(1.0), 0.35) * glowLevel(0.5, 2.4) * (0.85 + 0.15*sin(uTime*1.9 + vWorld.x*7.0)); alpha = 0.6; }
        else if (vData.x > 0.5) { glow = vColor * glowLevel(0.18, 1.1); alpha = 0.7; }
        glow *= 1.0 - 0.8*hide;
        float f = fogAmount(0.90);
        vec3 water = waterColor(-v);
        vec3 body = mix(col, water*alpha, f) + glow * (1.0 - fogAmount(0.55));
        gl_FragColor = vec4(body, alpha);
      }
    `,
  });
  return mesh(instanced(b.build(), plants.length, instanceData(plants)), material, -36);
}

export function createFlora(shared: Shared, layout: Layout, quality: Quality): Part {
  const low = quality === "low";
  return {
    objects: [
      anemones(shared, layout.anemones.filter((a) => a.z > -16), "near", low),
      anemones(shared, layout.anemones.filter((a) => a.z <= -16), "far", low),
      fans(shared, layout.fans[0], 5, low),
      fans(shared, layout.fans[1], 12, low),
      whips(shared, layout.whips, low),
      pens(shared, layout.pens),
      worms(shared, layout.worms, low),
      sponges(shared, layout.sponges),
      starfish(shared, layout.starfish),
    ],
  };
}
