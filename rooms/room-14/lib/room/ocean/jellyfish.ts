/*
 * Pulse-swimming jellyfish with trailing tentacles, and small comb jellies
 * whose rows of cilia break light into travelling rainbows.
 */
import * as THREE from "three";
import {
  instanced, mesh, oceanMaterial, rng,
  type FrameState, type Part, type Quality, type Shared,
} from "./common";

/* styles: moon jelly, striped compass jelly, deep glass bell, crown jelly (atolla) */
const MOON = 0, COMPASS = 1, GLASS = 2, CROWN = 3;

type Jelly = [
  x: number, y: number, z: number, radius: number,
  r: number, g: number, b: number,
  style: number, tallness: number, tentacles: number,
];

const JELLIES: Jelly[] = [
  [-2.05, 3.05, -8.8, 0.43, 1.0, 0.22, 0.62, MOON, 0.95, 1.0],
  [2.15, 3.55, -12.0, 0.46, 0.1, 0.72, 1.0, GLASS, 1.5, 1.25],
  [1.9, 0.95, -8.4, 0.16, 0.55, 0.3, 1.0, GLASS, 1.35, 1.1],
  [-4.3, 1.6, -13.8, 0.62, 1.0, 0.46, 0.08, COMPASS, 0.82, 0.9],
  [5.3, 4.8, -15.0, 0.82, 0.16, 0.34, 1.0, MOON, 0.7, 0.75],
  [3.1, 4.9, -9.8, 0.27, 0.08, 1.0, 0.7, COMPASS, 1.0, 1.15],
  [-6.8, 5.0, -21, 0.95, 0.5, 0.16, 1.0, GLASS, 1.3, 1.3],
  [8.0, 2.4, -24, 0.75, 1.0, 0.18, 0.45, COMPASS, 0.75, 0.8],
  [0.1, 6.6, -18.5, 0.66, 0.08, 0.85, 1.0, MOON, 0.9, 1.1],
  [-2.9, 0.55, -7.6, 0.1, 0.15, 0.9, 1.0, MOON, 1.1, 0.8],
  [0.55, 3.35, -10.4, 0.25, 1.0, 0.07, 0.05, CROWN, 0.55, 0.55],
  [-3.0, 4.5, -11.2, 0.27, 0.2, 0.45, 1.0, GLASS, 1.6, 1.4],
  [9.5, 7.5, -32, 1.4, 0.2, 0.3, 1.0, MOON, 0.8, 1.0],
  [-12, 6.0, -29, 1.1, 0.05, 0.75, 0.85, COMPASS, 1.0, 1.0],
];

const BELL = /* glsl */ `
  vec3 bell(float a, float v, float c) {
    float th = v*1.80;
    float r = sin(th) * (1.04 - 0.30*c*v*v - 0.05*c);
    float y = cos(th) * (0.68 + 0.24*c) * iForm.y;
    float rim = smoothstep(0.70, 1.0, v);
    float lobes = iForm.x > 2.5 ? 11.0 : (iForm.x > 1.5 ? 4.0 : 8.0);
    r *= 1.0 + 0.040*sin(a*TAU*lobes*2.0)*rim;
    y -= 0.075*abs(sin(a*TAU*lobes))*smoothstep(0.86, 1.0, v);
    y += 0.03*sin(a*TAU*5.0 + uTime*2.0)*rim;
    // tall glass bells taper to a dome; the crown jelly has a deep groove
    if (iForm.x > 1.5 && iForm.x < 2.5) r *= 0.80 + 0.20*smoothstep(0.2, 1.0, v);
    if (iForm.x > 2.5) y += 0.30*exp(-v*v*11.0) - 0.16*exp(-(v-0.55)*(v-0.55)*90.0);
    return vec3(cos(a*TAU)*r, y, sin(a*TAU)*r);
  }
`;

const BASIS = /* glsl */ `
  attribute vec3 iPos;
  attribute vec4 iShape; // radius, contraction, flash, random
  attribute vec3 iColor;
  attribute vec3 iAxis;
  attribute vec3 iDrag;
  attribute vec3 iForm; // style, tallness, tentacle length
  vec3 orient(vec3 p, vec3 up) {
    vec3 side = normalize(cross(up, vec3(0.0, 0.0, 1.0)));
    vec3 fwd = cross(side, up);
    return side*p.x + up*p.y + fwd*p.z;
  }
`;

function bellGeometry(around: number, rings: number) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array((around + 1) * (rings + 1) * 3);
  const index: number[] = [];
  for (let j = 0; j <= rings; j++) {
    for (let i = 0; i <= around; i++) {
      pos.set([i / around, Math.max(0.001, j / rings), 0], (j * (around + 1) + i) * 3);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * (around + 1) + i, b = a + 1, c = a + around + 1, d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
}

function tentacleGeometry(tentacles: number, segments: number) {
  const pos: number[] = [];
  const kind: number[] = [];
  const index: number[] = [];
  const strand = (a: number, k: number, segs: number) => {
    const start = pos.length / 3;
    for (let j = 0; j <= segs; j++) {
      for (const side of [-1, 1]) {
        pos.push(a, j / segs, side);
        kind.push(k);
      }
    }
    for (let j = 0; j < segs; j++) {
      const q = start + j * 2;
      index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  };
  for (let i = 0; i < tentacles; i++) strand((i + 0.5) / tentacles, 0, segments);
  for (let i = 0; i < 5; i++) strand(i / 5 + 0.07, 1, segments + 10);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aKind", new THREE.Float32BufferAttribute(kind, 1));
  g.setIndex(index);
  return g;
}

export function createJellyfish(shared: Shared, quality: Quality): Part {
  const low = quality === "low";
  const n = JELLIES.length;
  const r = rng(505);

  const home = new Float32Array(n * 3);
  const pos = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const drawn = new Float32Array(n * 3);
  const phase = new Float32Array(n);
  const flash = new Float32Array(n);
  const aPos = new Float32Array(n * 3);
  const aShape = new Float32Array(n * 4);
  const aColor = new Float32Array(n * 3);
  const aAxis = new Float32Array(n * 3);
  const aDrag = new Float32Array(n * 3);
  const aForm = new Float32Array(n * 3);
  JELLIES.forEach(([x, y, z, radius, cr, cg, cb, style, tallness, length], i) => {
    aForm.set([style, tallness, length], i * 3);
    home.set([x, y, z], i * 3);
    pos.set([x, y, z], i * 3);
    drawn.set([x, y, z], i * 3);
    aPos.set([x, y, z], i * 3);
    aShape.set([radius, 0, 0, r()], i * 4);
    aColor.set([cr, cg, cb], i * 3);
    aAxis.set([0, 1, 0], i * 3);
    phase[i] = r();
  });

  const attributes = {
    iPos: [aPos, 3] as [Float32Array, number],
    iShape: [aShape, 4] as [Float32Array, number],
    iColor: [aColor, 3] as [Float32Array, number],
    iAxis: [aAxis, 3] as [Float32Array, number],
    iDrag: [aDrag, 3] as [Float32Array, number],
    iForm: [aForm, 3] as [Float32Array, number],
  };

  const bellMaterial = oceanMaterial(shared, {
    blend: "premultiplied",
    side: THREE.DoubleSide,
    vertex: /* glsl */ `
      ${BASIS}
      ${BELL}
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec2 vFlash;
      varying float vStyle;
      void main() {
        float a = position.x, v = position.y, c = iShape.y;
        vec3 p = bell(a, v, c);
        vec3 da = bell(a + 0.003, v, c) - bell(a - 0.003, v, c);
        vec3 dv = bell(a, v + 0.006, c) - bell(a, max(v - 0.006, 0.0005), c);
        vec3 nl = normalize(cross(da, dv));
        vec3 up = normalize(iAxis);
        vec3 world = iPos + orient(p, up) * iShape.x;
        vWorld = world;
        vNormal = orient(nl, up);
        vUv = vec2(a, v);
        vColor = iColor;
        vFlash = vec2(iShape.z, c);
        vStyle = iForm.x;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragment: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec2 vUv;
      varying vec3 vColor;
      varying vec2 vFlash;
      varying float vStyle;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 view = normalize(cameraPosition - vWorld);
        float a = vUv.x, v = vUv.y;
        float fres = pow(max(1.0 - abs(dot(n, view)), 0.0), 1.8);
        float canal = pow(max(0.5 + 0.5*cos(a*TAU*16.0), 0.0), 12.0) * smoothstep(0.3, 0.92, v);
        // four horseshoe organs glowing through the top of the bell
        float ga = fract(a*4.0) - 0.5;
        vec2 q = vec2(ga*sin(v*1.8)*1.57, v*1.8 - 0.70);
        float ring = abs(length(q*vec2(1.0, 1.15)) - 0.25);
        float organ = smoothstep(0.085, 0.0, ring) * smoothstep(-0.20, 0.0, q.y)
          + 0.35*smoothstep(0.24, 0.02, length(q));
        float margin = smoothstep(0.90, 0.99, v);
        float beads = smoothstep(0.88, 0.95, v) * pow(max(0.5 + 0.5*cos(a*TAU*32.0), 0.0), 24.0);
        float mottled = noise2(vec2(a*64.0, v*13.0));
        float wave = pow(max(0.5 + 0.5*sin(v*9.0 - uTime*2.6 + a*TAU*2.0), 0.0), 8.0);

        float power = mix(0.50, 1.30, uDark) * (1.0 - 0.9*uPresence) + vFlash.x*1.3;
        vec3 glow;
        float opacity = 0.0;
        if (vStyle < 0.5) {
          glow = vColor * (0.035 + 0.48*fres + 0.17*canal + 0.55*organ + 0.34*margin
            + 0.10*wave*v + 0.10*smoothstep(0.55, 0.9, mottled)) * power;
          glow += mix(vColor, vec3(1.0), 0.6) * beads * 1.4 * power;
        } else if (vStyle < 1.5) {
          // compass jelly: brown-gold chevrons pointing to the apex
          float ray = abs(fract(a*16.0) - 0.5);
          float chevron = smoothstep(0.16, 0.02, abs(ray - (v - 0.22)*0.52)) * smoothstep(0.2, 0.34, v) * smoothstep(0.9, 0.7, v);
          float crownDot = smoothstep(0.17, 0.10, v);
          glow = vColor * (0.03 + 0.42*fres + 0.62*chevron + 0.45*crownDot + 0.24*margin + 0.08*mottled) * power;
          glow += mix(vColor, vec3(1.0), 0.6) * beads * power;
        } else if (vStyle < 2.5) {
          // glass bell: meridian ribs carrying pulses of light to a bright heart
          float rib = pow(max(0.5 + 0.5*cos(a*TAU*8.0), 0.0), 40.0) * smoothstep(0.08, 0.3, v);
          float run = pow(max(0.5 + 0.5*sin(v*14.0 - uTime*3.2), 0.0), 6.0);
          float heart = smoothstep(0.55, 0.05, v) * pow(max(dot(n, view)*sign(dot(n, view)), 0.0), 3.0);
          glow = vColor * (0.015 + 0.55*fres + rib*(0.18 + 0.95*run) + 0.30*margin) * power;
          glow += mix(vColor, vec3(1.0, 0.55, 0.3), 0.65) * heart * 0.42 * power;
        } else {
          // crown jelly: blood red, with a ring of blue lamps that spins in alarm
          float ringAt = smoothstep(0.075, 0.02, abs(v - 0.60));
          float lamp = ringAt * pow(max(0.5 + 0.5*cos(a*TAU*18.0), 0.0), 6.0);
          float spin = pow(max(0.5 + 0.5*sin(a*TAU*2.0 - uTime*11.0), 0.0), 6.0);
          float alarm = smoothstep(0.05, 0.4, vFlash.x);
          glow = vColor * (0.05 + 0.45*fres + 0.5*smoothstep(0.5, 0.0, v) + 0.25*canal + 0.2*margin) * power;
          glow += vec3(0.08, 0.45, 1.0) * lamp * (0.35 + 0.5*uDark + alarm*spin*7.0) * (1.0 - 0.9*uPresence);
          opacity = 0.18;
        }
        glow += vColor * vFlash.y * margin * 0.25 * power;
        // warm window light on the near side of the bell
        vec3 L = vec3(0.0, 1.85, -4.2) - vWorld;
        float dist = length(L); L /= dist;
        glow += vec3(1.0, 0.62, 0.35) * uLamp * (0.04 + 0.22*fres) * max(0.3 + 0.7*dot(n*sign(dot(n, view)), L), 0.0)
          * 2.0 / (1.0 + 0.10*dist*dist);
        glow += vec3(0.2, 0.9, 1.0) * tapWave(vWorld) * 0.25;

        float alpha = 0.045 + 0.20*fres + 0.10*organ*step(vStyle, 0.5) + opacity;
        float f = fogAmount(0.70);
        gl_FragColor = vec4(glow * (1.0 - f) + waterColor(-view) * alpha * f, alpha);
      }
    `,
  });

  const tentacleMaterial = oceanMaterial(shared, {
    blend: "add",
    side: THREE.DoubleSide,
    vertex: /* glsl */ `
      attribute float aKind;
      ${BASIS}
      ${BELL}
      varying vec3 vColor;
      varying vec4 vInfo; // s, side, kind, seed
      varying float vDim;

      vec3 strand(float a, float s) {
        float radius = iShape.x, seed = iShape.w, c = iShape.y;
        float h = hash11(a*97.0 + seed*13.0);
        vec3 p; float len;
        if (aKind < 0.5) {
          p = bell(a, 0.985, c);
          len = (2.6 + 3.4*h) * iForm.z;
          // the crown jelly trails one very long feeler
          if (iForm.x > 2.5 && a < 0.05) len *= 4.5;
          p.xz *= mix(1.0, 0.72 + 0.5*h - 0.25*c, smoothstep(0.0, 0.5, s));
          p.y -= s*len;
          float w = uTime*1.5 - s*(6.0 + 3.0*h) + a*40.0 + seed*20.0;
          p.x += sin(w)*0.19*s + sin(uTime*0.6 - s*2.5 + seed*9.0)*0.45*s*s;
          p.z += cos(w*0.8 + 1.7)*0.19*s + cos(uTime*0.45 - s*2.0 + seed*5.0)*0.3*s*s;
        } else {
          p = vec3(cos(a*TAU)*0.10, 0.22, sin(a*TAU)*0.10);
          len = (2.1 + 1.6*h) * (iForm.x > 1.5 ? 0.6 : iForm.z);
          p.y -= s*len;
          float w = uTime*1.1 - s*5.0 + a*11.0 + seed*7.0;
          p.x += sin(w)*0.20*s + cos(a*TAU)*0.28*s;
          p.z += cos(w*0.9)*0.20*s + sin(a*TAU)*0.28*s;
        }
        vec3 up = normalize(iAxis);
        return iPos + orient(p, up)*radius - iDrag*(s*s)*(1.0 + len*0.25);
      }

      void main() {
        float a = position.x, s = position.y, side = position.z;
        vec3 p = strand(a, s);
        vec3 tangent = strand(a, s + 0.03) - strand(a, max(s - 0.03, 0.0));
        vec3 toCam = cameraPosition - p;
        float dist = length(toCam);
        vec3 across = normalize(cross(tangent, toCam));
        float width = aKind < 0.5
          ? iShape.x * 0.020 * (1.0 - 0.7*s)
          : iShape.x * 0.15 * sin(3.14159*min(1.0, s*0.86 + 0.12)) * (0.72 + 0.28*sin(s*34.0 + a*30.0 - uTime*2.0));
        float minWidth = dist * 0.0011;
        vDim = clamp(width / minWidth, 0.0, 1.0);
        p += across * max(width, minWidth) * side;
        vColor = iColor;
        vInfo = vec4(s, side, aKind, hash11(a*51.0 + iShape.w));
        vDim *= mix(0.55, 1.5, uDark) * (1.0 - 0.9*uPresence) + iShape.z*1.8;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragment: /* glsl */ `
      varying vec3 vColor;
      varying vec4 vInfo;
      varying float vDim;
      void main() {
        float s = vInfo.x, side = vInfo.y;
        vec3 col;
        if (vInfo.z < 0.5) {
          float beads = pow(max(0.5 + 0.5*sin(s*46.0 - uTime*2.4 + vInfo.w*40.0), 0.0), 10.0);
          float soft = 1.0 - side*side;
          col = vColor * soft * (0.20*(1.0 - s*0.75) + beads*0.34*(1.0 - s));
          col += vec3(0.4) * beads * soft * (1.0 - s) * uDark * 0.4;
        } else {
          float edge = smoothstep(0.55, 0.95, abs(side)) * (1.0 - smoothstep(0.95, 1.0, abs(side)));
          float spine = exp(-side*side*14.0);
          col = mix(vColor, vec3(1.0), 0.18) * (0.035 + 0.12*edge + 0.11*spine) * (1.0 - s*0.85);
        }
        gl_FragColor = vec4(col * vDim * (1.0 - fogAmount(0.70)), 1.0);
      }
    `,
  });

  const bells = instanced(bellGeometry(low ? 36 : 48, low ? 12 : 15), n, attributes);
  const tentacles = instanced(tentacleGeometry(low ? 14 : 22, low ? 16 : 22), n, attributes);
  // both geometries read the same per-jelly data
  for (const name of Object.keys(attributes)) {
    const attribute = bells.getAttribute(name) as THREE.InstancedBufferAttribute;
    attribute.setUsage(THREE.DynamicDrawUsage);
    tentacles.setAttribute(name, attribute);
  }
  const dynamic = Object.keys(attributes).map((name) => bells.getAttribute(name) as THREE.InstancedBufferAttribute);

  const step = (dt: number, t: number, state: FrameState) => {
    if (dt <= 0) return;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const radius = aShape[i * 4];
      const seed = aShape[i * 4 + 3];
      phase[i] = (phase[i] + dt * (0.52 - radius * 0.2 + seed * 0.08 + flash[i] * 0.5)) % 1;
      const f = phase[i];
      const up = f < 0.3 ? f / 0.3 : 1 - (f - 0.3) / 0.7;
      const contraction = up * up * (3 - 2 * up);
      const thrust = f < 0.3 ? Math.sin((f / 0.3) * Math.PI) : 0;

      // pulse upwards, sink between strokes, drift around home
      const wx = home[j] + Math.sin(t * 0.045 + seed * 20) * (0.5 + radius);
      const wy = home[j + 1] + Math.sin(t * 0.071 + seed * 31) * 0.35;
      const wz = home[j + 2] + Math.cos(t * 0.038 + seed * 11) * 0.5;
      const k = Math.exp(-dt * 1.25);
      vel[j] = vel[j] * k + (wx - pos[j]) * dt * 0.12;
      vel[j + 1] = vel[j + 1] * k + (wy - pos[j + 1]) * dt * 0.12 + thrust * dt * (0.16 + radius * 0.22) - dt * 0.05;
      vel[j + 2] = vel[j + 2] * k + (wz - pos[j + 2]) * dt * 0.12;
      pos[j] += vel[j] * dt;
      pos[j + 1] += vel[j + 1] * dt;
      pos[j + 2] = Math.min(-5.2 - radius, pos[j + 2] + vel[j + 2] * dt);
      flash[i] *= Math.exp(-dt * 1.1);

      const p = state.presence;
      const q = p * p * (3 - 2 * p);
      const sideways = home[j] >= 0 ? 1 : -1;
      const x = pos[j] + sideways * q * (6 + seed * 5);
      const y = pos[j + 1] + q * (home[j + 1] > 2.2 ? 3 + seed * 3 : -1.0);
      const z = pos[j + 2] - q * (5 + seed * 4);

      let dvx = (x - drawn[j]) / dt, dvy = (y - drawn[j + 1]) / dt, dvz = (z - drawn[j + 2]) / dt;
      drawn[j] = x; drawn[j + 1] = y; drawn[j + 2] = z;
      const speed = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);
      if (speed > 1.2) {
        const c = 1.2 / speed;
        dvx *= c; dvy *= c; dvz *= c;
      }
      const lag = 1 - Math.exp(-dt * 1.8);
      aDrag[j] += (dvx * 1.1 - aDrag[j]) * lag;
      aDrag[j + 1] += (dvy * 0.5 - aDrag[j + 1]) * lag;
      aDrag[j + 2] += (dvz * 1.1 - aDrag[j + 2]) * lag;

      const tiltX = Math.sin(t * 0.13 + seed * 9) * 0.3 + aDrag[j] * 1.1;
      const tiltZ = 0.22 + Math.cos(t * 0.11 + seed * 7) * 0.22 + aDrag[j + 2] * 1.1;
      const l = Math.sqrt(tiltX * tiltX + 1 + tiltZ * tiltZ);
      aAxis[j] = tiltX / l; aAxis[j + 1] = 1 / l; aAxis[j + 2] = tiltZ / l;

      aPos[j] = x; aPos[j + 1] = y; aPos[j + 2] = z;
      aShape[i * 4 + 1] = contraction;
      aShape[i * 4 + 2] = flash[i];
    }
    for (let a = 0; a < dynamic.length; a++) dynamic[a].needsUpdate = true;
  };

  const tap = (point: THREE.Vector3) => {
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const dx = pos[j] - point.x, dy = pos[j + 1] - point.y, dz = (pos[j + 2] - point.z) * 0.35;
      const d = Math.hypot(dx, dy, dz);
      if (d > 5.5) continue;
      const w = 1 - d / 5.5;
      flash[i] = Math.min(1.2, 0.3 + w * 1.3);
      vel[j] += (dx / (d + 0.3)) * w * 0.5;
      vel[j + 1] += (dy / (d + 0.3)) * w * 0.35 + w * 0.15;
      vel[j + 2] -= w * 0.45;
      if (phase[i] > 0.3) phase[i] = 0;
    }
  };

  const combs = createCombs(shared, low);

  return {
    objects: [mesh(tentacles, tentacleMaterial, -21), mesh(bells, bellMaterial, -20), ...combs.objects],
    update(dt, elapsed, state) {
      step(dt, elapsed, state);
      combs.update!(dt, elapsed, state);
    },
    tap(point) {
      tap(point);
      combs.tap!(point);
    },
  };
}

/* ---------------------------------------------------------- comb jellies -- */

function createCombs(shared: Shared, low: boolean): Part {
  const homes: [number, number, number, number][] = [
    [-1.65, 2.2, -5.9, 0.09], [1.2, 2.7, -6.3, 0.12], [-2.1, 2.3, -6.9, 0.07],
    [0.5, 0.65, -7.3, 0.08], [2.7, 1.7, -7.7, 0.1], [-0.3, 3.4, -8.4, 0.11],
    [-3.1, 1.0, -9.4, 0.09], [0.9, 2.0, -10.2, 0.075], [3.8, 3.5, -11.5, 0.13], [-1.2, 4.3, -12.5, 0.12],
  ];
  const n = homes.length;
  const aPos = new Float32Array(n * 3);
  const aData = new Float32Array(n * 4);
  const aAxis = new Float32Array(n * 3);
  const flash = new Float32Array(n);
  const kick = new Float32Array(n * 3);
  const r = rng(606);
  homes.forEach(([x, y, z, size], i) => {
    aPos.set([x, y, z], i * 3);
    aData.set([size, r(), 0, 0], i * 4);
    aAxis.set([0, 1, 0], i * 3);
  });
  const geometry = instanced(new THREE.SphereGeometry(1, low ? 18 : 24, low ? 12 : 16), n, {
    iPos: [aPos, 3], iData: [aData, 4], iAxis: [aAxis, 3],
  });
  const attrs = ["iPos", "iData", "iAxis"].map((name) => {
    const a = geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
  });
  const material = oceanMaterial(shared, {
    blend: "premultiplied",
    side: THREE.DoubleSide,
    vertex: /* glsl */ `
      attribute vec3 iPos;
      attribute vec4 iData; // size, random, flash
      attribute vec3 iAxis;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      varying vec2 vData;
      void main() {
        vec3 up = normalize(iAxis);
        vec3 side = normalize(cross(up, vec3(0.0, 0.0, 1.0)));
        vec3 fwd = cross(side, up);
        float t = uTime*1.4 + iData.y*20.0;
        vec3 p = position * vec3(0.78, 1.18, 0.78);
        p.xz *= 1.0 - 0.22*smoothstep(0.2, -1.0, position.y) + 0.05*sin(t + position.y*3.0);
        vec3 nl = normalize(position / vec3(0.78, 1.18, 0.78));
        vec3 world = iPos + (side*p.x + up*p.y + fwd*p.z)*iData.x;
        vWorld = world;
        vNormal = side*nl.x + up*nl.y + fwd*nl.z;
        vLocal = position;
        vData = iData.yz;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragment: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying vec3 vLocal;
      varying vec2 vData;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 view = normalize(cameraPosition - vWorld);
        float fres = pow(max(1.0 - abs(dot(n, view)), 0.0), 2.2);
        float a = atan(vLocal.z, vLocal.x) / TAU + uTime*0.02 + vData.x;
        float rib = floor(a*8.0);
        float across = abs(fract(a*8.0) - 0.5);
        float row = smoothstep(0.16, 0.03, across) * smoothstep(0.97, 0.7, abs(vLocal.y));
        float plates = 0.35 + 0.65*pow(max(0.5 + 0.5*sin(vLocal.y*30.0), 0.0), 2.0);
        float run = pow(max(0.5 + 0.5*sin(vLocal.y*7.0 - uTime*5.5 + rib*0.9 + vData.x*30.0), 0.0), 3.0);
        vec3 hue = 0.5 + 0.5*cos(TAU*(vLocal.y*0.55 - uTime*0.22 + rib*0.06 + vec3(0.0, 0.33, 0.67)));
        float power = mix(0.85, 1.7, uDark) * (1.0 - 0.95*uPresence) + vData.y*2.0;
        vec3 glow = hue*hue * row * plates * (0.18 + 1.7*run) * power;
        glow += vec3(0.10, 0.34, 0.50) * fres * (0.30 + 0.35*uLamp + 0.3*uDark);
        float gut = smoothstep(0.34, 0.0, length(vLocal.xz)) * smoothstep(1.0, 0.2, abs(vLocal.y + 0.1));
        glow += mix(vec3(1.0, 0.45, 0.35), vec3(0.3, 0.7, 1.0), vData.x) * gut * 0.10 * power;
        float alpha = 0.03 + 0.14*fres;
        float f = fogAmount(0.75);
        gl_FragColor = vec4(glow*(1.0 - f) + waterColor(-view)*alpha*f, alpha);
      }
    `,
  });
  return {
    objects: [mesh(geometry, material, -19)],
    update(dt, t, state) {
      const q = state.presence * state.presence * (3 - 2 * state.presence);
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        const home = homes[i];
        const x = home[0], y = home[1], z = home[2], size = home[3];
        const seed = aData[i * 4 + 1];
        const damp = Math.exp(-dt * 0.45);
        kick[j] *= damp; kick[j + 1] *= damp; kick[j + 2] *= damp;
        flash[i] *= Math.exp(-dt * 1.2);
        const side = x >= 0 ? 1 : -1;
        const px = x + Math.sin(t * (0.11 + seed * 0.07) + seed * 30) * 0.55 + kick[j] + side * q * (7 + seed * 6);
        const py = y + Math.sin(t * (0.15 + seed * 0.09) + seed * 17) * 0.34 + kick[j + 1] + q * (y > 2 ? 2.5 : -1.2);
        const pz = z + Math.cos(t * (0.09 + seed * 0.05) + seed * 11) * 0.4 + kick[j + 2] - q * (3 + seed * 4);
        aPos[j] = px; aPos[j + 1] = py; aPos[j + 2] = Math.min(-4.9, pz);
        const ax = Math.sin(t * 0.27 + seed * 40) * 0.6 + kick[j] * 0.8;
        const az = Math.cos(t * 0.21 + seed * 23) * 0.45;
        const l = Math.sqrt(ax * ax + 1 + az * az);
        aAxis[j] = ax / l; aAxis[j + 1] = 1 / l; aAxis[j + 2] = az / l;
        aData[i * 4] = size * (1 - Math.max(0, (q - 0.85) / 0.15));
        aData[i * 4 + 2] = flash[i];
      }
      for (let a = 0; a < attrs.length; a++) attrs[a].needsUpdate = true;
    },
    tap(point) {
      for (let i = 0; i < n; i++) {
        const j = i * 3;
        const dx = aPos[j] - point.x, dy = aPos[j + 1] - point.y, dz = (aPos[j + 2] - point.z) * 0.4;
        const d = Math.hypot(dx, dy, dz);
        if (d > 3.5) continue;
        const w = 1 - d / 3.5;
        flash[i] = Math.min(1, 0.3 + w);
        kick[j] += (dx / (d + 0.2)) * w * 0.8;
        kick[j + 1] += (dy / (d + 0.2)) * w * 0.6;
        kick[j + 2] -= w * 0.6;
      }
    },
  };
}
