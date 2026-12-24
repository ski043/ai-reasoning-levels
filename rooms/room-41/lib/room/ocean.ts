import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import type { Pack } from "./assets";
import { seaMaterial } from "./materials";
import { makeStars } from "./stars";
import { damp, GLSL_NOISE, GLSL_SEA, GLSL_UNIFORMS, GLSL_WAVES, lerp, seeded, smooth, waveHeight, world } from "./world";

/** How far the tower climbs in the story's own metres. The gauge reads 3,800. */
export const CLIMB = 260;

const bearing = (deg: number, r: number): [number, number] => [Math.sin((deg * Math.PI) / 180) * r, -Math.cos((deg * Math.PI) / 180) * r];

// ------------------------------------------------------------------ the sea bed

function valueNoise(x: number, z: number): number {
  const h = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
}

export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const away = smooth(6, 34, r);
  let y = -3.15 - 4.4 * away;
  y += (valueNoise(x * 0.06 + 3, z * 0.06) - 0.5) * 5 * away;
  y += (valueNoise(x * 0.17, z * 0.17 + 9) - 0.5) * 1.3 * smooth(6, 14, r);
  y += (valueNoise(x * 0.5, z * 0.5) - 0.5) * 0.35;
  y += smooth(48, 100, r) * 9; // far slopes close the valley
  return y;
}

function seaBed(): Mesh {
  const rings = 96, segments = 168;
  const pos: number[] = [], tint: number[] = [], index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const r = 5.2 + 130 * Math.pow(i / rings, 2.1);
    for (let j = 0; j <= segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      pos.push(x, groundHeight(x, z), z);
      const rock = smooth(0.55, 0.8, valueNoise(x * 0.13 + 20, z * 0.13));
      const c = [lerp(0.30, 0.085, rock), lerp(0.27, 0.085, rock), lerp(0.215, 0.09, rock)];
      tint.push(...c.map((v) => Math.round(Math.sqrt(v) * 255)), 255);
    }
  }
  const row = segments + 1;
  for (let i = 0; i < rings; i++) for (let j = 0; j < segments; j++) {
    const a = i * row + j;
    index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("tint", new BufferAttribute(new Uint8Array(tint), 4, true));
  g.setIndex(index);
  g.computeVertexNormals();
  return new Mesh(
    g,
    seaMaterial({
      side: DoubleSide,
      fragment: /* glsl */ `
        // Ripples, grit, and a scatter of glowing life that only shows in the dark.
        vec2 q = vP.xz;
        float bend = noise2(q * .35) * 3.;
        float e = .02, far = smoothstep(34., 9., length(q));
        float r0 = sin(q.x * 5.2 + q.y * 9.4 + bend * 4.), rx = sin((q.x + e) * 5.2 + q.y * 9.4 + bend * 4.), rz = sin(q.x * 5.2 + (q.y + e) * 9.4 + bend * 4.);
        N = normalize(N + vec3(r0 - rx, 0., r0 - rz) * far * .9 + vec3(noise2(q * 7.) - .5, 0., noise2(q * 7. + 9.) - .5) * .35 * far);
        albedo *= .75 + .5 * noise2(q * 3.1);
        vec2 cell = floor(q * 1.5); float id = hash21(cell);
        vec2 at = (cell + .5 + (vec2(hash21(cell + 3.), hash21(cell + 8.)) - .5) * .7) / 1.5;
        float dot_ = smoothstep(.055, .0, length(q - at)) * step(.80, id);
        shine += mix(vec3(.05, .75, .85), vec3(.32, .35, 1.), hash21(cell + 5.)) * dot_ * uBio * (.6 + .4 * sin(uTime * 1.3 + id * 40.)) * 1.4;`,
    }),
  );
}

// ------------------------------------------------------------------ drifting things

/** Marine snow: slow flecks when the tower rests, streaks when it moves. Also bubbles. */
class Drift {
  readonly mesh: Mesh;
  readonly uniforms = { uStream: { value: 0 }, uSpeed: { value: 0 }, uShow: { value: 1 } };
  constructor(count: number, kind: "snow" | "bubble") {
    const g = new InstancedBufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const rnd = seeded(kind === "snow" ? 12 : 34);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = rnd();
    g.setAttribute("seed", new InstancedBufferAttribute(seed, 4));
    g.instanceCount = count;
    const bubble = kind === "bubble";
    const m = new ShaderMaterial({
      uniforms: { ...world, ...this.uniforms },
      vertexShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_NOISE}${GLSL_WAVES}${GLSL_SEA}
        attribute vec4 seed; uniform float uStream, uSpeed, uShow; varying vec2 vQ; varying vec3 vC; varying float vSpark;
        void main() {
          ${bubble
            ? /* glsl */ `
          float a = seed.x * 6.2831853, r = 5.6 + seed.y * seed.y * 5.;
          vec3 c = vec3(sin(a) * r, 0., cos(a) * r);
          float rise = uTime * (1.4 + seed.z * 1.6) - uStream;
          c.y = mod(seed.w * 24. + rise, 24.) - 9.;
          c.xz += vec2(sin(uTime * 3. + seed.x * 40.), cos(uTime * 2.6 + seed.y * 40.)) * .10;
          float size = .008 + .026 * seed.z * seed.z;`
            : /* glsl */ `
          vec3 box = vec3(46., 26., 46.);
          vec3 c = seed.xyz * box + vec3(uTime * .10, -uTime * .07 - uStream, uTime * .06) + .5 * sin(uTime * .3 + seed.yzx * 30.);
          c = mod(c, box) - box * .5 + vec3(0., 2., 0.);
          float size = .006 + .016 * seed.w * seed.w;`}
          vec3 v = cameraPosition - c; float dist = length(v); v /= dist;
          float streak = abs(uSpeed) * ${bubble ? ".0012" : ".075"};
          vec3 up = vec3(0., 1., 0.), right = normalize(cross(up, v));
          vec3 vertical = mix(cross(v, right), up, clamp(streak * 9., 0., 1.));
          size *= 1. + dist * .035;
          vec3 P = c + right * position.x * size + vertical * position.y * (size + streak);
          vQ = position.xy;
          float outside = smoothstep(5.35, 5.7, length(c.xz)) * step(c.y, uLevel - .1);
          vec3 light = seaLight(c, v) * .55;
          vSpark = 0.;
          ${bubble ? "" : /* glsl */ `
          // One fleck in six is alive, and flashes when it is dark.
          float alive = step(.84, fract(seed.x * 57.));
          vSpark = alive * uBio * pow(max(sin(uTime * (.5 + seed.y) + seed.z * 60.), 0.), 14.) * 3.2;`}
          vC = (light * ${bubble ? "1.6 + uWaterTop * 1.5" : "1."} + vec3(.10, .62, .95) * vSpark) * exp(-dist * uDensity * 1.1) * outside * uShow / (1. + streak * 1.4);
          gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.);
        }`,
      fragmentShader: /* glsl */ `varying vec2 vQ; varying vec3 vC; varying float vSpark;
        void main() { float r = length(vQ); float a = ${bubble ? "smoothstep(1., .7, r) * (.10 + .5 * r * r * r + .5 * smoothstep(.1, 1., vQ.y)) + 1.2 * smoothstep(.30, .0, length(vQ - vec2(-.3, .45)))" : "exp(-r * r * 3.2) - .04"}; if (a <= 0.) discard; gl_FragColor = vec4(vC * a, 1.); }`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }
}

/** Jellyfish: some round the tower, and a bloom of them half way up. */
function jellies(): Mesh {
  const pos: number[] = [], index: number[] = [];
  // kind (0 bell, 1 tentacle, 2 arm), along, around
  const rings = 14, around = 28;
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= around; j++) pos.push(0, i / rings, j / around);
  for (let i = 0; i < rings; i++) for (let j = 0; j < around; j++) {
    const a = i * (around + 1) + j;
    index.push(a, a + 1, a + around + 1, a + 1, a + around + 2, a + around + 1);
  }
  const ribbon = (kind: number, spot: number, segments: number) => {
    const base = pos.length / 3;
    for (let i = 0; i <= segments; i++) for (const s of [-1, 1]) pos.push(kind + s * 0.1, i / segments, spot);
    for (let i = 0; i < segments; i++) {
      const a = base + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };
  for (let i = 0; i < 14; i++) ribbon(1, i / 14, 16);
  for (let i = 0; i < 4; i++) ribbon(2, i / 4, 12);
  const g = new InstancedBufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(index);
  const rnd = seeded(77);
  const spots: number[] = [], traits: number[] = [];
  const near: [number, number, number, number][] = [[-22, 8.4, 2.6, 0.55], [9, 10.5, 4.6, 0.8], [31, 8.2, 0.9, 0.42], [52, 11, 3.4, 0.7], [-48, 10.4, 3.8, 0.62], [-72, 9, 1.8, 0.5], [74, 9.4, 2.4, 0.56]];
  for (const [deg, r, y, s] of near) {
    const [x, z] = bearing(deg, r);
    spots.push(x, y, z, s);
    traits.push(rnd(), rnd());
  }
  for (let i = 0; i < 20; i++) {
    const [x, z] = bearing(-110 + rnd() * 220, 14 + rnd() * 24);
    spots.push(x, -1 + rnd() * 13, z, 0.45 + rnd() * 0.75);
    traits.push(rnd(), rnd());
  }
  for (let i = 0; i < 90; i++) {
    const [x, z] = bearing(-125 + rnd() * 250, 7.4 + rnd() * rnd() * 26);
    spots.push(x, 62 + rnd() * 62, z, 0.4 + rnd() * 0.9);
    traits.push(rnd(), rnd());
  }
  g.setAttribute("spot", new InstancedBufferAttribute(new Float32Array(spots), 4));
  g.setAttribute("trait", new InstancedBufferAttribute(new Float32Array(traits), 2));
  g.instanceCount = traits.length / 2;
  const m = new ShaderMaterial({
    uniforms: { ...world, uRise: riseUniform },
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_NOISE}${GLSL_WAVES}${GLSL_SEA}
      attribute vec4 spot; attribute vec2 trait; uniform float uRise;
      varying vec3 vN, vP, vHue; varying vec3 vK; varying float vFade;
      void main() {
        float phase = trait.x * 6.28, beat = uTime * (1.15 + trait.y * .5) + phase;
        float squeeze = .5 + .5 * sin(beat), lag = .5 + .5 * sin(beat - 1.1);
        float kind = floor(position.x + .5), side = (position.x - kind) * 10., u = position.y, a = position.z * 6.2831853;
        vec3 p, n;
        if (kind < .5) {
          float th = u * (1.62 + .16 * squeeze);
          float flare = 1. - .24 * squeeze * u * u;
          float scallop = 1. + .035 * cos(a * 8.) * u * u * u;
          p = vec3(cos(a) * sin(th) * flare * scallop, cos(th) * (.78 + .14 * squeeze), sin(a) * sin(th) * flare * scallop);
          n = normalize(vec3(cos(a) * sin(th), cos(th) + .15, sin(a) * sin(th)));
        } else {
          float arm = step(1.5, kind);
          float len = mix(3.6 + trait.y * 1.6, 1.7, arm), root = mix(.90 - .2 * squeeze, .16, arm);
          float y = -u * len + mix(-.02, .1, arm);
          float sway = u * u;
          vec2 dir = vec2(cos(a), sin(a));
          vec2 off = dir * root * (1. - u * .45) + sway * .34 * vec2(sin(beat * .5 - u * 5. + a * 2.), cos(beat * .43 - u * 4.3 + a * 3.));
          off += dir * lag * .10 * (1. - u);
          float w = mix(.012, .13 * (1. - u * .8) * (1. + .5 * sin(u * 34. + beat)), arm);
          p = vec3(off.x, y, off.y) + vec3(-dir.y, 0., dir.x) * side * w;
          n = vec3(dir.x, 0., dir.y);
        }
        vec3 lean = vec3(sin(uTime * .11 + phase) * .28, 0., cos(uTime * .09 + phase * 2.) * .22);
        p.xz += lean.xz * p.y * .6;
        vec3 at = spot.xyz + vec3(sin(uTime * .07 + phase) * .9, sin(uTime * .13 + phase * 3.) * .7 + .10 * squeeze, cos(uTime * .06 + phase) * .9);
        at.y -= uRise;
        // Keep a respectful distance from the glass.
        float r = length(at.xz); at.xz *= max(r, 7.1) / r;
        vP = at + p * spot.w; vN = n; vK = vec3(kind, u, a);
        vHue = trait.y < .55 ? mix(vec3(.10, .62, 1.), vec3(.12, 1., .82), trait.x) : mix(vec3(.85, .22, 1.), vec3(1., .42, .55), trait.x);
        float dist = distance(vP, cameraPosition);
        vFade = exp(-dist * uDensity * 1.05) * step(vP.y, uLevel - .5);
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
      }`,
    fragmentShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_NOISE}${GLSL_WAVES}${GLSL_SEA}
      varying vec3 vN, vP, vHue, vK; varying float vFade;
      void main() {
        vec3 V = normalize(cameraPosition - vP), N = normalize(vN);
        float ndv = abs(dot(N, V)), rim = pow(max(1. - ndv, 0.), 2.2);
        float a;
        if (vK.x < .5) {
          float ribs = pow(.5 + .5 * cos(vK.z * 16.), 8.) * smoothstep(.15, .9, vK.y);
          float organ = exp(-pow((vK.y - .33) * 7., 2.)) * (.6 + .4 * cos(vK.z * 4.));
          a = rim * .85 + ribs * .22 + organ * .42 + smoothstep(.93, 1., vK.y) * .7 + .035;
        } else a = (vK.x < 1.5 ? .34 : .30) * (1. - vK.y * .85);
        vec3 lit = seaLight(vP, V) * .07;
        vec3 own = vHue * (.055 + uBio * 1.15) * (1. + .5 * sin(uTime * 1.4 - vK.y * 7.));
        gl_FragColor = vec4((lit * mix(vec3(1.), vHue, .5) + own) * a * vFade, 1.);
      }`,
  });
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return mesh;
}

const riseUniform = { value: 0 };

/** Shoals that wheel round the tower. All motion happens in the vertex shader. */
function shoal(fish: BufferGeometry, count: number, seed: number, kind: "lantern" | "silver"): Mesh {
  const g = new InstancedBufferGeometry();
  for (const name of ["position", "normal", "tint"]) g.setAttribute(name, fish.getAttribute(name));
  g.setIndex(fish.getIndex());
  const rnd = seeded(seed);
  const a = new Float32Array(count * 4), b = new Float32Array(count * 2);
  const silver = kind === "silver";
  for (let i = 0; i < count; i++) {
    const spread = Math.pow(rnd(), 0.6) * (rnd() < 0.5 ? -1 : 1);
    a[i * 4] = rnd() * (silver ? Math.PI * 2 : 2.6);
    a[i * 4 + 1] = (silver ? 11.5 : 10) + spread * (silver ? 4 : 1.7);
    a[i * 4 + 2] = silver ? 150 + rnd() * 46 : 1.6 + (rnd() - 0.5) * 2.4;
    a[i * 4 + 3] = 0.85 + rnd() * 0.3;
    b[i * 2] = rnd();
    b[i * 2 + 1] = silver ? 1.5 + rnd() * 0.8 : 0.9 + rnd() * 0.5;
  }
  g.setAttribute("orbit", new InstancedBufferAttribute(a, 4));
  g.setAttribute("own", new InstancedBufferAttribute(b, 2));
  g.instanceCount = count;
  const m = seaMaterial({
    side: DoubleSide,
    uniforms: { uRise: riseUniform },
    glow: 1.6,
    vertexPars: "attribute vec4 orbit; attribute vec2 own; uniform float uRise;",
    vertex: /* glsl */ `
      float speed = ${silver ? ".34" : ".085"} * orbit.w;
      float ang = orbit.x - uTime * speed;
      float weave = sin(uTime * .5 + orbit.x * 3. + own.x * 6.);
      float R = orbit.y + weave * .7;
      vec3 c = vec3(sin(ang) * R, orbit.z + sin(uTime * .35 + orbit.x * 2.) * .9 + own.x * .3 - uRise, -cos(ang) * R);
      vec3 fwd = normalize(vec3(-cos(ang), cos(uTime * .35 + orbit.x * 2.) * .15, -sin(ang)));
      vec3 rgt = normalize(cross(vec3(0., 1., 0.), fwd)), upv = cross(fwd, rgt);
      float tail = smoothstep(.02, -.09, p.z);
      p.x += sin(uTime * 9. * orbit.w + own.x * 40. - p.z * 20.) * .022 * (.25 + tail);
      p *= own.y * ${silver ? "1.9" : "1.35"};
      p = c + rgt * p.x + upv * p.y + fwd * p.z;
      n = rgt * n.x + upv * n.y + fwd * n.z;
      ${silver ? "vTint.rgb = mix(vTint.rgb, vec3(.42, .55, .62), .7); vTint.a *= .15;" : ""}`,
  });
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

// ------------------------------------------------------------------ Agnes

/** The whale. She comes for the light, and she has to breathe, so she goes up when the tower does. */
class Whale {
  readonly group = new Group();
  private readonly swim = { value: 0 };
  private readonly bend = { value: 1 };
  private wait = 9;
  private along = -1;
  private readonly from = new Vector3();
  private readonly ahead = new Vector3();
  private side = 1;
  onCall: (() => void) | null = null;
  private called = false;

  constructor(parts: { name: string; geometry: BufferGeometry }[]) {
    const material = (gloss: number) =>
      seaMaterial({
        uniforms: { uSwim: this.swim, uBend: this.bend },
        vertexPars: "uniform float uSwim, uBend; varying vec3 vBody;",
        vertex: /* glsl */ `
          vBody = p;
          float flex = smoothstep(3.5, -6.5, p.z); flex *= flex;
          float k = uSwim + p.z * .42;
          p.y += sin(k) * flex * 1.15 * uBend;
          n = normalize(n - vec3(0., 0., cos(k) * flex * .42 * uBend) * n.y);`,
        fragment: /* glsl */ `
          vec3 V = normalize(cameraPosition - vP);
          vec3 q = vBody * 2.2;
          float fine = noise3(q * 5.) - .5;
          N = normalize(N + (vec3(noise3(q * 9.), noise3(q * 9. + 7.), noise3(q * 9. + 13.)) - .5) * .22);
          albedo *= (1. + fine * .5) * 1.8;
          // Near the air, the surface throws moving nets of light over her back.
          float net = smoothstep(95., 10., uLevel - vP.y) * step(vP.y, uLevel);
          if (net > 0.) {
            vec2 c = vP.xz * .9 + vP.y * .35;
            float a = 1. - abs(noise2(c + uTime * .5) * 2. - 1.), b = 1. - abs(noise2(c * 1.7 - uTime * .42) * 2. - 1.);
            shine += albedo * uWaterTop * pow(a * b, 3.) * net * 9. * max(N.y * .6 + .5, 0.);
          }
          vec3 H = seaLight(vP + N * .5, reflect(-V, N));
          shine += H * ${gloss.toFixed(2)} * pow(1. - clamp(dot(N, V), 0., 1.), 3.);`,
      });
    for (const p of parts) {
      const eye = p.name.startsWith("whale_eye");
      const m = material(eye ? 0.9 : 0.09);
      m.fragmentShader = m.fragmentShader.replace("varying vec4 vTint;", "varying vec4 vTint; varying vec3 vBody;");
      if (eye) m.fragmentShader = m.fragmentShader.replace("vec3 shine = vec3(0.);", "vec3 shine = vec3(0.); { vec3 V = normalize(cameraPosition - vP); vec3 r = reflect(-V, N); shine += (uLamp * vec3(1., .7, .4) * 2.2 + uWaterTop * 3.) * pow(max(dot(r, normalize(vec3(0., 2.6, 0.) - vP)), 0.), 60.); }");
      const mesh = new Mesh(p.geometry, m);
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.group.visible = false;
  }

  hurry() {
    this.wait = Math.min(this.wait, 3.5);
  }

  /** On her way past the windows, sunk by so many metres now and a little later. */
  private pass(sunk: number, sinking: number) {
    const g = this.group;
    const place = (u: number, out: Vector3) => {
      const a = this.side * lerp(-165, 150, u) * (Math.PI / 180);
      const near = Math.exp(-Math.pow((u - 0.5) * 3.4, 2));
      const r = lerp(30, 9.6, near);
      return out.set(Math.sin(a) * r, 2.4 + 1.6 * Math.sin(u * 5) + (1 - near) * 3.4, -Math.cos(a) * r);
    };
    place(this.along, this.from).y -= sunk;
    place(this.along + 0.02, this.ahead).y -= sinking;
    g.visible = true;
    g.position.copy(this.from);
    g.up.set(0, 1, 0);
    g.lookAt(this.ahead);
    // She rolls a little to look in.
    g.rotateZ(this.side * 0.26 * Math.exp(-Math.pow((this.along - 0.5) * 6, 2)));
  }

  /** t: seconds into the voyage, or -1 when the tower rests. */
  update(dt: number, t: number, rise: number, lamp: number): { breathing: boolean } {
    const g = this.group;
    let effort = 1;
    if (t < 0) {
      if (this.along < 0) {
        g.visible = false;
        this.wait -= dt * (0.35 + 0.65 * lamp);
        if (this.wait <= 0) {
          this.along = 0;
          this.side = -this.side;
          this.called = false;
        }
      } else {
        this.along += dt / 42;
        this.pass(0, 0);
        if (!this.called && this.along > 0.33) {
          this.called = true;
          this.onCall?.();
        }
        if (this.along >= 1) {
          this.along = -1;
          this.wait = 34 + 26 * Math.random();
        }
      }
    } else if (t < 5.2 && this.along >= 0) {
      // The button was pressed while she was at the glass. She turns down into the dark, to come up again beside the tower.
      const down = (at: number) => 40 * Math.pow(smooth(0, 5.4, at), 1.5);
      this.along += dt / 30;
      this.pass(down(t), down(t + 0.6));
      effort = 1.7;
    } else if (t < 23) {
      // Up beside the windows, head first, keeping an eye on the guest, then ahead of the tower to the air.
      const u = smooth(5.2, 10.6, t), v = smooth(16.8, 22.4, t);
      const a = (-20 + 34 * smooth(8, 18, t)) * (Math.PI / 180);
      const r = lerp(19, 9.9, u) + v * 7;
      g.visible = t > 5;
      g.position.set(Math.sin(a) * r, lerp(-36, -1.7, u) + Math.sin(t * 0.9) * 0.6 + 1.1 * smooth(11, 16, t) + v * v * 36, -Math.cos(a) * r);
      const pitch = lerp(1.32, 0.98, u);
      this.ahead.set(Math.cos(a) * Math.cos(pitch), Math.sin(pitch), Math.sin(a) * Math.cos(pitch)).multiplyScalar(4).add(g.position);
      // Her side to the glass: that is where the eye is.
      g.up.set(-Math.cos(a) - 0.35 * Math.sin(a), 0.2, -Math.sin(a) + 0.35 * Math.cos(a));
      g.lookAt(this.ahead);
      effort = 1.7;
      this.along = -1;
      this.wait = 24;
    } else if (rise > CLIMB - 12) {
      // Resting at the surface off to the right, breathing, then diving with her flukes in the air.
      const s = t - 27, dive = smooth(26, 34, s);
      const [x, z] = bearing(16 + s * 0.3, 19.5 + s * 0.2);
      g.visible = s > -1;
      const y = waveHeight(x, z) - 0.5 + 0.22 * Math.sin(s * 0.5);
      g.position.set(x, y - dive * 7.5, z);
      const yaw = 1.15, pitch = -dive * 1.05;
      this.ahead.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch) * 0.4).add(g.position);
      g.up.set(0, 1, 0);
      g.lookAt(this.ahead);
      effort = 0.55;
    } else g.visible = false;
    this.bend.value = damp(this.bend.value, effort, 1.5, dt);
    this.swim.value += dt * (0.9 + 0.55 * effort);
    return { breathing: rise > CLIMB - 12 && t > 27 };
  }
}

/** A breath: a burst of mist leaning on the wind. */
class Breath {
  readonly mesh: Mesh;
  private readonly age = { value: 99 };
  private readonly at = { value: new Vector3() };
  constructor() {
    const n = 90;
    const g = new InstancedBufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const rnd = seeded(5), seed = new Float32Array(n * 3);
    for (let i = 0; i < seed.length; i++) seed[i] = rnd();
    g.setAttribute("seed", new InstancedBufferAttribute(seed, 3));
    g.instanceCount = n;
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: { ...world, uAge: this.age, uAt: this.at },
      vertexShader: /* glsl */ `uniform float uAge; uniform vec3 uAt; attribute vec3 seed; varying vec2 vQ; varying float vA;
        void main() {
          float t = max(uAge - seed.x * .7, 0.); vQ = position.xy;
          vec3 c = uAt + vec3((seed.y - .5) * 1.5 * t + t * t * .28, (6.2 + seed.z * 2.6) * t * exp(-t * .75) + .2, (seed.z - .5) * 1.4 * t);
          float s = .16 + t * .75; vA = smoothstep(0., .12, t) * exp(-t * 1.05) * .20;
          vec4 v = viewMatrix * vec4(c, 1.); v.xy += position.xy * s; gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `${GLSL_UNIFORMS} varying vec2 vQ; varying float vA; void main() { float r = dot(vQ, vQ); float a = (exp(-r * 3.) - .05) * vA; if (a <= .001) discard; vec3 c = mix(vec3(.12, .20, .32), vec3(1., .66, .42), smoothstep(.45, 1., uDawn)); gl_FragColor = vec4(c, a); }`,
      transparent: true,
      depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;
  }
  start(at: Vector3) {
    this.at.value.copy(at);
    this.age.value = 0;
  }
  update(dt: number) {
    this.age.value += dt;
    this.mesh.visible = this.age.value < 7;
  }
}

// ------------------------------------------------------------------ surface and sky

function surface(): Mesh {
  const rings = 130, segments = 144;
  const pos: number[] = [], index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const r = 5.19 * Math.pow(1500 / 5.19, Math.pow(i / rings, 1.25));
    for (let j = 0; j <= segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      pos.push(Math.sin(a) * r, 0, Math.cos(a) * r);
    }
  }
  const row = segments + 1;
  for (let i = 0; i < rings; i++) for (let j = 0; j < segments; j++) {
    const a = i * row + j;
    index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(index);
  const m = new ShaderMaterial({
    side: DoubleSide,
    uniforms: world,
    vertexShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_WAVES}
      varying vec3 vP;
      void main() {
        vec3 p = position; float r = length(p.xz);
        p.y = mix(waveHeight(p.xz), uLevel, smoothstep(120., 420., r));
        vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_NOISE}${GLSL_WAVES}${GLSL_SEA}
      varying vec3 vP;
      float chop(vec2 q) { return noise2(q * .9 + uTime * .55) * .5 + noise2(q * 2.3 - uTime * vec2(.9, .4)) * .24 + noise2(q * 5.7 + uTime * vec2(-.8, 1.3)) * .10; }
      void main() {
        vec2 q = vP.xz; float r = length(q);
        vec3 v = vP - cameraPosition; float dist = length(v); vec3 d = v / dist;
        float e = .06 + dist * .004;
        float swell = smoothstep(420., 90., r);
        float h = waveHeight(q);
        vec2 slope = vec2(waveHeight(q + vec2(e, 0.)) - h, waveHeight(q + vec2(0., e)) - h) / e * swell;
        float c0 = chop(q); float detail = .55 * exp(-dist * .010) + .10;
        slope += vec2(chop(q + vec2(e, 0.)) - c0, chop(q + vec2(0., e)) - c0) / e * detail * .32;
        vec3 N = normalize(vec3(-slope.x, 1., -slope.y));
        vec3 c;
        if (d.y < 0. || cameraPosition.y > uLevel + .6) {
          float cosV = max(dot(-d, N), .02);
          float F = .02 + .98 * pow(max(1. - cosV, 0.), 5.);
          vec3 R = reflect(d, N); R.y = abs(R.y) + .015;
          vec3 body = vec3(.0025, .013, .020) + uWaterMid * .20 + uWaterTop * .10 * smoothstep(-.4, .7, h - uLevel);
          float sunHit = pow(max(dot(normalize(R), uSunDir), 0.), 260.);
          c = mix(body, skyBase(normalize(R)), F) + vec3(1., .55, .24) * sunHit * 5.5 * smoothstep(.45, 1., uDawn);
          float ring = smoothstep(9.5, 5.2, r) * (.55 + .45 * sin(uTime * .9 + r));
          float lace = smoothstep(.52, .80, noise2(q * 2.2 + uTime * .25) * .6 + noise2(q * 6.1 - uTime * .4) * .4 + ring * .32 + uFoam * .5 * smoothstep(34., 6., r));
          float crest = smoothstep(.36, .62, h - uLevel) * smoothstep(.5, .75, noise2(q * 1.3 + 4.)) * swell;
          vec3 foamLight = skyBase(vec3(0., .5, 0.)) * 3. + vec3(.9, .5, .3) * uDawn * uDawn * .55 + uLamp * vec3(1., .6, .3) * .55 / (1. + .03 * r * r);
          c = mix(c, foamLight * .75, clamp(lace * (.25 + ring) + crest * .5, 0., .9));
          
        } else {
          // From below: the sky squeezed into a bright round window, the deep mirrored round it.
          vec3 n = -N; vec3 T = refract(d, n, 1.333);
          float cosI = max(dot(-d, n), 0.);
          if (dot(T, T) < .01) c = waterColor(reflect(d, n)) * 1.1;
          else { float F = clamp(pow(max(1. - cosI, 0.), 4.) * 2., 0., 1.); c = mix(skyBase(normalize(T)) * 1.5 + uWaterTop * .9 + vec3(1., .7, .45) * pow(max(dot(normalize(T), uSunDir), 0.), 40.) * uDawn, waterColor(reflect(d, n)), F); }
          c += uWaterTop * pow(chop(q * 1.7), 3.) * 6.;
        }
        gl_FragColor = vec4(throughSea(c, vP), 1.);
      }`,
  });
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

function backdrop(): Mesh {
  const m = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: world,
    vertexShader: /* glsl */ `varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position * 900., 1.); }`,
    fragmentShader: /* glsl */ `${GLSL_UNIFORMS}${GLSL_NOISE}${GLSL_WAVES}${GLSL_SEA}
      varying vec3 vD;
      vec3 sky(vec3 d) {
        vec3 c = skyBase(d);
        // A pale river of stars, on the same course as on the dome.
        float az = atan(d.x, -d.z), alt = asin(clamp(d.y, -1., 1.));
        float band = exp(-pow((alt - radians(34. + 26. * sin(az + 1.2217))) * 3.6, 2.));
        float dust = fbm2(vec2(az * 3., alt * 5.)) ;
        c += vec3(.060, .074, .115) * band * smoothstep(.22, .75, dust) * (1. - smoothstep(.3, .85, uDawn)) * smoothstep(.02, .3, d.y);
        // Long thin clouds low in the east take the first light.
        vec2 q = vec2(az * 2.4, d.y * 17.) + vec2(uTime * .003, 0.);
        float cloud = smoothstep(.48, .78, fbm2(q + fbm2(q * 1.7) * .6)) * smoothstep(.015, .07, d.y) * smoothstep(.52, .16, d.y);
        float toward = pow(max(dot(normalize(d.xz), normalize(uSunDir.xz)) * .5 + .5, 0.), 3.);
        vec3 lit = mix(vec3(.035, .05, .09), mix(vec3(.55, .16, .15), vec3(1.5, .62, .25), smoothstep(.55, 1., uDawn)), toward) * (.18 + uDawn * .95);
        c = mix(c, lit, cloud * .72);
        float disc = dot(d, uSunDir);
        c += vec3(9., 4.6, 1.7) * smoothstep(.99955, .99985, disc) * smoothstep(.42, .62, uDawn);
        return c;
      }
      void main() {
        vec3 d = normalize(vD);
        float under = smoothstep(-.012, .012, submergence(cameraPosition, d, glassExit(cameraPosition, d)));
        vec3 c = vec3(0.);
        if (under > 0.) c += under * (waterColor(d) + shafts(d) + beamScatter(cameraPosition, d, 1e4, uDensity * .55, 1.) * .95);
        if (under < 1.) c += (1. - under) * (sky(vec3(d.x, max(d.y, .002), d.z)) + beamScatter(cameraPosition, d, 1e4, .012, .4) * .10);
        // The line where water meets the glass.
        if (uLevel < 60.) { float s = submergence(cameraPosition, d, glassExit(cameraPosition, d)); c += skyBase(vec3(0., .3, -1.)) * exp(-abs(s) * 60.) * .9; }
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const mesh = new Mesh(new SphereGeometry(1, 48, 32), m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

// ------------------------------------------------------------------ all of it

export class Ocean {
  readonly group = new Group();
  private readonly bottom = new Group();
  private readonly snow = new Drift(5200, "snow");
  private readonly bubbles = new Drift(420, "bubble");
  private readonly whale: Whale;
  private readonly breath = new Breath();
  private readonly surface = surface();
  private readonly stars = makeStars();
  private readonly silver: Mesh;
  private readonly lantern: Mesh;
  private readonly jellies = jellies();
  private readonly angler: Object3D | null = null;
  private readonly ray: Object3D | null = null;
  private readonly rayFlap = { value: 0 };
  private nextBreath = 0;
  private anglerNear = 0;
  onBreath: (() => void) | null = null;

  constructor(pack: Pack) {
    const part = (name: string) => pack.parts.find((p) => p.name === name);
    this.bottom.add(seaBed());
    const paint = seaMaterial({ side: DoubleSide });
    const lights = seaMaterial({ side: DoubleSide, steady: true, glow: 2.4 });
    const put = (name: string, deg: number, r: number, turn: number, material = paint, scale = 1, lift = 0) => {
      const p = part(name);
      if (!p) return;
      const mesh = new Mesh(p.geometry, material);
      const [x, z] = bearing(deg, r);
      mesh.position.set(x, groundHeight(x, z) + lift, z);
      mesh.rotation.y = (turn * Math.PI) / 180;
      mesh.scale.setScalar(scale);
      this.bottom.add(mesh);
      return mesh;
    };
    put("whalefall", 14, 19, 62, paint, 1, 0.1);
    put("wreck", -31, 33, 24, paint, 1, -0.6);
    put("wreck_light", -31, 33, 24, lights, 1, -0.6);
    put("hotel", 47, 74, -47, lights, 1, 1);
    this.scatter(pack, paint);

    const gallery = part("gallery");
    if (gallery) {
      const mesh = new Mesh(gallery.geometry, seaMaterial({ side: DoubleSide }));
      mesh.renderOrder = 1;
      this.group.add(mesh);
    }

    const fish = part("fish_lantern");
    const empty = new BufferGeometry();
    this.lantern = fish ? shoal(fish.geometry, 130, 21, "lantern") : new Mesh(empty);
    this.silver = fish ? shoal(fish.geometry, 1100, 22, "silver") : new Mesh(empty);
    this.group.add(this.lantern, this.silver);

    const angler = part("fish_angler");
    if (angler) {
      this.angler = new Mesh(angler.geometry, seaMaterial({ side: DoubleSide, glow: 3.2 }));
      this.group.add(this.angler);
    }
    const ray = part("fish_ray");
    if (ray) {
      this.ray = new Mesh(ray.geometry, seaMaterial({
        side: DoubleSide,
        uniforms: { uFlap: this.rayFlap },
        vertexPars: "uniform float uFlap;",
        vertex: "float wing = abs(p.x); p.y += sin(uFlap - wing * 1.5 + p.z * .8) * wing * wing * .42;",
      }));
      this.group.add(this.ray);
    }
    this.whale = new Whale(pack.parts.filter((p) => p.name === "whale_body" || p.name.startsWith("whale_eye")));
    this.group.add(this.bottom, this.whale.group, this.breath.mesh, this.surface, backdrop(), this.stars, this.snow.mesh, this.bubbles.mesh, this.jellies);
    this.group.traverse((o) => {
      if (o instanceof Mesh && o.renderOrder === 0) o.renderOrder = 1;
    });
  }

  /** The desk bell. Agnes knows it. */
  call() {
    this.whale.hurry();
  }

  set onCall(call: () => void) {
    this.whale.onCall = call;
  }

  setPixelRatio(ratio: number) {
    (this.stars.material as ShaderMaterial).uniforms.uPixel.value = ratio;
  }

  private scatter(pack: Pack, material: ShaderMaterial) {
    const rnd = seeded(41);
    const kinds: [name: string, count: number, min: number, max: number, scale: [number, number], sink: number][] = [
      ["reef_rock_a", 26, 9, 60, [0.8, 2.6], 0.25],
      ["reef_rock_b", 24, 8.5, 60, [0.7, 2.4], 0.25],
      ["reef_rock_c", 18, 9, 55, [0.8, 2.2], 0.2],
      ["reef_mat", 34, 7.4, 30, [0.8, 2], 0.02],
      ["reef_sponge", 16, 8, 28, [0.8, 1.7], 0.05],
      ["reef_seapen", 46, 7.6, 32, [0.8, 1.8], 0.03],
      ["reef_coral", 24, 8, 30, [0.8, 1.7], 0.04],
      ["reef_anemone", 26, 7.4, 22, [0.8, 1.8], 0.02],
      ["reef_tubeworms", 12, 0, 0, [0.8, 1.5], 0.05],
      ["reef_chimney", 5, 0, 0, [0.7, 1.35], 0.2],
    ];
    const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), at = new Vector3(), size = new Vector3();
    const [vx, vz] = bearing(-62, 21); // the vents
    const patches = Array.from({ length: 9 }, () => bearing(-120 + rnd() * 240, 9 + rnd() * 13));
    for (const [name, count, min, max, [s0, s1], sink] of kinds) {
      const p = pack.parts.find((x) => x.name === name);
      if (!p) continue;
      const mesh = new InstancedMesh(p.geometry, seaMaterial({ side: DoubleSide, instanced: true, glow: name === "reef_chimney" ? 2.2 : 1.25, steady: name === "reef_chimney" }), count);
      for (let i = 0; i < count; i++) {
        let x: number, z: number;
        for (let tries = 0; ; tries++) {
          if (max === 0) {
            x = vx + (rnd() - 0.5) * (name === "reef_chimney" ? 9 : 12);
            z = vz + (rnd() - 0.5) * (name === "reef_chimney" ? 9 : 12);
          } else if (max < 40 && rnd() < 0.72) {
            const c = patches[Math.floor(rnd() * patches.length)];
            x = c[0] + (rnd() + rnd() - 1) * 4.2;
            z = c[1] + (rnd() + rnd() - 1) * 4.2;
          } else [x, z] = bearing(-130 + rnd() * 260, min + (max - min) * Math.pow(rnd(), 1.4));
          if (Math.hypot(x, z) > 7.2 || tries > 20) break;
        }
        const s = lerp(s0, s1, rnd() * rnd());
        at.set(x, groundHeight(x, z) - sink * s, z);
        q.setFromAxisAngle(up, rnd() * 6.28);
        m.compose(at, q, size.setScalar(s));
        mesh.setMatrixAt(i, m);
      }
      mesh.frustumCulled = false;
      this.bottom.add(mesh);
    }
  }

  /** `t` is the time into the voyage, or -1 at rest. */
  update(dt: number, state: { t: number; rise: number; speed: number; bubbles: number }) {
    const { t, rise, speed } = state;
    riseUniform.value = rise;
    this.bottom.position.y = -rise;
    this.bottom.visible = rise < 75;
    this.jellies.visible = rise < 150;
    this.lantern.visible = rise < 40;
    this.silver.visible = rise > 105 && rise < 235;
    this.surface.visible = world.uLevel.value < 90;
    this.stars.visible = world.uLevel.value < 12;
    this.snow.uniforms.uStream.value = (this.snow.uniforms.uStream.value + speed * dt) % 26000;
    this.snow.uniforms.uSpeed.value = speed;
    this.snow.mesh.visible = world.uLevel.value > 1.5;
    this.bubbles.uniforms.uStream.value = (this.bubbles.uniforms.uStream.value + speed * dt) % 24000;
    this.bubbles.uniforms.uSpeed.value = speed;
    this.bubbles.uniforms.uShow.value = state.bubbles;
    this.bubbles.mesh.visible = state.bubbles > 0.01 && world.uLevel.value > 1.5;

    const { breathing } = this.whale.update(dt, t, rise, world.uLamp.value.r);
    this.nextBreath -= dt;
    if (breathing && this.nextBreath <= 0 && t < 53) {
      this.nextBreath = 8.5;
      const head = new Vector3(0.4, 1.2, 5.6).applyMatrix4(this.whale.group.matrixWorld);
      head.y = Math.max(head.y, waveHeight(head.x, head.z) + 0.1);
      this.breath.start(head);
      this.onBreath?.();
    }
    if (!breathing) this.nextBreath = 1.2;
    this.breath.update(dt);

    const time = world.uTime.value;
    if (this.angler) {
      // In the dark something with its own lamp comes to look at yours.
      this.anglerNear = damp(this.anglerNear, world.uBio.value > 0.6 && rise < 3 ? 1 : 0, 0.22, dt);
      const a = this.anglerNear;
      this.angler.visible = a > 0.02;
      const deg = lerp(70, 24 + 9 * Math.sin(time * 0.07), a), [x, z] = bearing(deg, lerp(17, 6.95, a));
      this.angler.position.set(x, 1.55 + 0.25 * Math.sin(time * 0.4) - (1 - a) * 3, z);
      this.angler.lookAt(lerp(-6, 0, a), 1.6, lerp(-4, 0, a));
    }
    if (this.ray) {
      this.ray.visible = rise < 60;
      const a = -time * 0.11 + 2, r = 13 + 2.5 * Math.sin(time * 0.05);
      this.ray.position.set(Math.sin(a) * r, 4.4 + 1.8 * Math.sin(time * 0.13) - rise, -Math.cos(a) * r);
      this.ray.lookAt(Math.sin(a - 0.12) * r, 4.4 + 1.8 * Math.sin(time * 0.13 + 0.1) - rise, -Math.cos(a - 0.12) * r);
      this.ray.rotateZ(0.25);
      this.rayFlap.value += dt * 1.5;
    }
  }

  /** Everything visible at once, so no shader has to be compiled in the middle of the ascent. */
  showAll(): () => void {
    const hidden: Object3D[] = [];
    this.group.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    return () => hidden.forEach((o) => (o.visible = false));
  }
}
