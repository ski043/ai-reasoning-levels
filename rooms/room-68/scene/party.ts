import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Assets } from "./assets";
import { additive } from "./fireworks";
import { type Materials, build, geometryOf } from "./materials";
import { canvasTexture, drawLabel } from "./pictures";
import { random } from "./random";
import { NOISE, at, shared } from "./shared";
import { clamp01, smooth } from "./time";

const G = 9.81;
const UP = new THREE.Vector3(0, 1, 0);

/** Seconds since the world was released. Zero while it is stopped. */
const since = (t: number) => t + 1;

export interface Piece {
  /** Too small to be missed in reflections. */
  small?: boolean;
  object: THREE.Object3D;
  update?: (t: number) => void;
}

function still(mesh: THREE.Object3D): THREE.Object3D {
  mesh.traverse((o) => { o.frustumCulled = false; });
  return mesh;
}

// --- Confetti ---------------------------------------------------------------------

function confetti(): Piece {
  const next = random(5);
  const hanging = 1700;
  const total = 4300;
  const start = new Float32Array(total * 4);
  const traits = new Float32Array(total * 4);
  const tone = new Float32Array(total * 4);
  const palette = [[1.0, 0.68, 0.26, 1], [1.0, 0.68, 0.26, 1], [0.86, 0.78, 0.62, 0], [0.62, 0.05, 0.10, 0], [0.92, 0.42, 0.38, 0], [0.05, 0.30, 0.33, 0.3]];
  for (let i = 0; i < total; i++) {
    const late = i >= hanging;
    const x = (next() - 0.5) * 9.5;
    const z = -4.25 + next() ** 1.25 * 8.0;
    start.set([x, late ? 5.5 : 0.25 + next() * 4.95, z, late ? 0.03 + next() * next() * 9 : -1], i * 4);
    traits.set([next(), 0.48 + next() * 0.5, next() * 6.283, 0.0055 + next() * 0.0065], i * 4);
    tone.set(palette[Math.floor(next() * palette.length)], i * 4);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -0.62, 0, 1, -0.62, 0, 1, 0.62, 0, -1, 0.62, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute("aStart", new THREE.InstancedBufferAttribute(start, 4));
  geometry.setAttribute("aTraits", new THREE.InstancedBufferAttribute(traits, 4));
  geometry.setAttribute("aTone", new THREE.InstancedBufferAttribute(tone, 4));
  geometry.instanceCount = total;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared }, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aStart, aTraits, aTone;
      uniform float uStory; uniform vec3 uBody;
      varying vec3 vN, vWorld; varying vec4 vTone;
      void main() {
        float s = uStory - aStart.w;
        float shown = smoothstep(-.03, .02, s + (aStart.w < -.5 ? 1. : 0.));
        float fall = s * aTraits.y;
        float ground = .008 + aTraits.x * .012;
        float y = max(aStart.y - fall, ground);
        float air = min(s, (aStart.y - ground) / aTraits.y);
        float w = 1.6 + aTraits.x * 2.6;
        vec3 c = vec3(aStart.x + (sin(aTraits.z + air * w) - sin(aTraits.z)) * .16, y, aStart.z + (cos(aTraits.z * 1.7 + air * w * .8) - cos(aTraits.z * 1.7)) * .13);
        // Paper that hangs in the air makes way for whoever walks through it.
        vec3 away = c - uBody; float d = length(away.xz);
        c.xz += normalize(away.xz + 1e-4) * .42 * smoothstep(.85, .12, d) * smoothstep(.02, .3, c.y);
        float flat_ = smoothstep(.10, .0, y - ground);
        float a = aTraits.z * 3. + air * (3. + aTraits.x * 6.), b = aTraits.z * 5. + air * (2. + aTraits.y * 5.);
        vec3 t = normalize(mix(vec3(cos(a), sin(a) * .8, sin(b)), vec3(cos(aTraits.z), 0., sin(aTraits.z)), flat_));
        vec3 n = normalize(mix(vec3(sin(b), cos(a), cos(b) * .9), vec3(0., 1., 0.), flat_));
        t = normalize(t - n * dot(t, n));
        vec3 u = cross(n, t);
        vec3 w3 = c + (t * position.x + u * position.y + n * .25 * (position.x * position.x - .5) * (1. - flat_)) * aTraits.w * shown;
        vN = n; vWorld = w3; vTone = aTone;
        gl_Position = projectionMatrix * viewMatrix * vec4(w3, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLeft, uRight, uFire; uniform float uLamp;
      varying vec3 vN, vWorld; varying vec4 vTone;
      void main() {
        vec3 v = normalize(cameraPosition - vWorld), n = normalize(vN);
        if (dot(n, v) < 0.) n = -n;
        const vec3 L = vec3(-.337, .492, -.803), R = vec3(.406, .419, -.812);
        vec3 lamp = normalize(vec3(0., 4.55, -.4) - vWorld);
        float near = smoothstep(5., -4.5, vWorld.z) * .5 + .1;
        // Thin paper glows a little when lit from behind.
        vec3 light = vec3(1., .62, .33) * uLamp * (.16 + .5 * abs(dot(n, lamp))) + (uLeft * (abs(dot(n, L)) + .15) + uRight * (abs(dot(n, R)) + .15)) * near + uFire * .10 / (1. + dot(vWorld + vec3(4.6, 0., 0.), vWorld + vec3(4.6, 0., 0.)));
        vec3 c = vTone.rgb * light * .62;
        vec3 r = reflect(-v, n);
        float gl = pow(max(dot(r, L), 0.), 26.), gr = pow(max(dot(r, R), 0.), 26.), gc = pow(max(dot(r, lamp), 0.), 26.);
        c += vTone.rgb * vTone.a * (uLeft * gl * 3. + uRight * gr * 3. + vec3(1., .7, .42) * gc * uLamp * 4.);
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  return { small: true, object: still(mesh) };
}

// --- Paper streamers -----------------------------------------------------------------

function ribbonGeometry(count: number, segments: number): THREE.BufferGeometry {
  const position: number[] = [];
  const index: number[] = [];
  for (let r = 0; r < count; r++) {
    const base = position.length / 3;
    for (let i = 0; i <= segments; i++) {
      position.push(i / segments, -1, r, i / segments, 1, r);
      if (i < segments) {
        const k = base + i * 2;
        index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

const RIBBON_FRAGMENT = /* glsl */ `
  uniform vec3 uLeft, uRight; uniform float uLamp;
  varying vec3 vWorld, vTone;
  void main() {
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld))), v = normalize(cameraPosition - vWorld);
    vec3 lamp = normalize(vec3(0., 4.55, -.4) - vWorld);
    float near = smoothstep(5., -4.5, vWorld.z) * .5 + .1;
    vec3 light = vec3(1., .64, .36) * uLamp * (.22 + .55 * abs(dot(n, lamp))) + (uLeft * (abs(dot(n, vec3(-.337, .492, -.803))) + .2) + uRight * (abs(dot(n, vec3(.406, .419, -.812))) + .2)) * near;
    gl_FragColor = vec4(vTone * light * .8, 1.);
  }
`;

function streamers(): Piece {
  // Thrown from different corners; each ribbon follows the path its head took.
  const throws: [THREE.Vector3, THREE.Vector3, number[]][] = [
    [at(-3.6, 3.2, 1.9), new THREE.Vector3(3.6, 2.9, 1.0), [0.88, 0.80, 0.64]],
    [at(3.6, 2.4, 1.8), new THREE.Vector3(-3.3, 3.3, 0.7), [0.72, 0.07, 0.12]],
    [at(-3.4, -0.6, 1.5), new THREE.Vector3(2.7, 3.7, -1.5), [0.95, 0.60, 0.22]],
    [at(3.7, -0.4, 1.6), new THREE.Vector3(-2.7, 3.5, -1.8), [0.06, 0.34, 0.37]],
    [at(-1.4, 3.6, 1.8), new THREE.Vector3(1.0, 4.0, 1.9), [0.93, 0.45, 0.40]],
    [at(2.4, 3.7, 1.7), new THREE.Vector3(-1.6, 4.0, 1.4), [0.88, 0.80, 0.64]],
    [at(1.6, -2.6, 1.4), new THREE.Vector3(-1.8, 3.8, -2.2), [0.95, 0.60, 0.22]],
  ];
  const geometry = ribbonGeometry(throws.length, 190);
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      ...shared,
      uFrom: { value: throws.map((r) => r[0]) },
      uSpeed: { value: throws.map((r) => r[1]) },
      uTone: { value: throws.map((r) => new THREE.Vector3(...r[2])) },
    },
    vertexShader: /* glsl */ `
      uniform float uStory;
      uniform vec3 uFrom[${throws.length}], uSpeed[${throws.length}], uTone[${throws.length}];
      varying vec3 vWorld, vTone;
      vec3 path(int r, float a) {
        float k = 1.5, e = (1. - exp(-k * a)) / k;
        return uFrom[r] + uSpeed[r] * e - vec3(0., 5.2, 0.) * (a - e) / k;
      }
      vec3 curl(int r, float s, float age, float story) {
        float a = age - s * .86;
        vec3 p = path(r, max(a, 0.));
        float wide = .055 * smoothstep(0., .25, a) * (.35 + .65 * s);
        float turn = s * 78. + float(r) * 2. - story * .9;
        p += vec3(cos(turn), sin(turn) * .75, sin(turn * .97 + 1.)) * wide;
        return p;
      }
      void main() {
        int r = int(position.z + .5);
        float s = position.x, story = uStory + 1., age = .80 + story + float(r) * .02;
        vec3 p = curl(r, s, age, story), q = curl(r, s + .004, age, story);
        vec3 t = normalize(q - p + vec3(1e-5));
        vec3 side = normalize(cross(t, vec3(.12, 1., .07)) + vec3(1e-5));
        side = normalize(mix(side, vec3(0., 1., 0.), .55));
        p += side * position.y * .0085;
        float floor_ = .012 + .02 * fract(s * 37.);
        p.y = max(p.y, floor_ + (position.y > 0. ? .006 : 0.));
        vWorld = p; vTone = uTone[r];
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: RIBBON_FRAGMENT,
  });
  return { small: true, object: still(new THREE.Mesh(geometry, material)) };
}

/** The ribbon on the child's stick. It is the reason for the cat. */
function wand(materials: Materials): Piece {
  const hand = at(1.24, 2.10, 1.17);
  const tip = at(1.36, 1.92, 1.46);
  const group = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.40, 8), materials.get("brass"));
  stick.position.copy(hand).lerp(tip, 0.44);
  stick.quaternion.setFromUnitVectors(UP, tip.clone().sub(hand).normalize());
  const ribbon = new THREE.Mesh(ribbonGeometry(1, 170), new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...shared, uTip: { value: tip } },
    vertexShader: /* glsl */ `
      uniform float uStory; uniform vec3 uTip;
      varying vec3 vWorld, vTone;
      vec3 trail(float s) {
        float t = uStory + 1., a = s * 11.5 - t * 6.5 + 2.6;
        float r = .03 + .17 * smoothstep(0., .35, s) * (1. - .35 * s);
        return uTip + vec3(s * .60 + cos(a) * r * .45, .05 * sin(s * 4.) - .28 * s * s + sin(a) * r, .12 * s + cos(a + .8) * r * .8);
      }
      void main() {
        float s = position.x;
        vec3 p = trail(s), t = normalize(trail(s + .005) - p);
        vec3 side = normalize(cross(t, normalize(vec3(.2, .25, 1.))));
        p += side * position.y * .014;
        p.y = max(p.y, .02);
        vWorld = p; vTone = vec3(.85, .06, .11);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: RIBBON_FRAGMENT,
  }));
  group.add(stick, ribbon);
  return { small: true, object: still(group) };
}

// --- Champagne -------------------------------------------------------------------------

const TABLE = at(-2.3, 2.62, 0.78);
const LAYER = 0.124;

function towerSpots(): { p: THREE.Vector3; level: number }[] {
  const spots: { p: THREE.Vector3; level: number }[] = [];
  const s = 0.1005;
  for (let layer = 0; layer < 5; layer++) {
    const n = 5 - layer;
    const middle = ((n - 1) * s) / 2;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n - j; i++) {
        spots.push({
          p: new THREE.Vector3((i + j / 2) * s - middle, layer * LAYER, j * s * 0.8660 - ((n - 1) * s * 0.8660) / 3).add(TABLE),
          level: 4 - layer,
        });
      }
    }
  }
  return spots;
}

function champagne(assets: Assets, materials: Materials): Piece {
  const group = new THREE.Group();
  const spots = towerSpots();
  const extra: { p: THREE.Vector3; tilt: THREE.Euler }[] = [
    // A toast without hands, and two forgotten on the balcony table.
    { p: at(2.478, 2.893, 1.405), tilt: new THREE.Euler(-0.04, 0, -0.24) },
    { p: at(2.602, 2.838, 1.400), tilt: new THREE.Euler(0.04, 0, 0.26) },
    { p: at(-1.98, 6.20, 0.800), tilt: new THREE.Euler() },
    { p: at(-1.80, 6.08, 0.798), tilt: new THREE.Euler(0.03, 0, 0.02) },
  ];
  const count = spots.length + extra.length;
  const glass = new THREE.InstancedMesh(geometryOf(assets, "coupe"), materials.get("glass.coupe"), count);
  const wineGeometry = geometryOf(assets, "coupe_wine").clone();
  const fill = new Float32Array(count * 3);
  const m = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  const begins = [[1, 1, 0, 1], [0.8, 1, 0, 1], [0.38, 1, 0.5, 4.5], [0.0, 1, 3.5, 9.5], [0.0, 0.92, 8, 19]];
  spots.forEach(({ p, level }, i) => {
    m.makeRotationY(i * 1.7).setPosition(p);
    glass.setMatrixAt(i, m);
    const [from, , t0, t1] = begins[level];
    fill.set([from, t0 + (i % 4) * 0.3, t1 + (i % 3) * 0.4], i * 3);
  });
  extra.forEach(({ p, tilt }, i) => {
    glass.setMatrixAt(spots.length + i, m.compose(p, new THREE.Quaternion().setFromEuler(tilt), one));
    fill.set([i < 2 ? 0.75 : 0.55, 0, i < 2 ? 0.0001 : 0], (spots.length + i) * 3);
    if (i >= 2) fill[(spots.length + i) * 3 + 1] = 1e6;
    if (i >= 2) fill[(spots.length + i) * 3 + 2] = 2e6;
  });
  glass.renderOrder = 5;
  wineGeometry.setAttribute("aFill", new THREE.InstancedBufferAttribute(fill, 3));
  const wineMaterial = materials.get("champagne", {
    move: {
      head: "attribute vec3 aFill;",
      // Everything above the current level sinks onto it, following the bowl.
      body: /* glsl */ `
        float full = mix(aFill.x, 1., smoothstep(aFill.y, aFill.z, uStory));
        float top = mix(.0745, .114, full);
        vec3 q = position;
        float r0 = mix(.0190, .0386, smoothstep(.076, .088, q.y)); r0 = q.y > .088 ? mix(.0386, .0470, (q.y - .088) / .026) : r0;
        float r1 = top > .088 ? mix(.0386, .0470, (top - .088) / .026) : mix(.0150, .0386, (top - .0745) / .0135);
        if (q.y > top) { q.xz *= r1 / max(r0, .001); q.y = top; }
        q *= step(.03, full);
        w = place * vec4(q, 1.);
      `,
    },
  });
  const wine = new THREE.InstancedMesh(wineGeometry, wineMaterial, count);
  for (let i = 0; i < count; i++) {
    glass.getMatrixAt(i, m);
    wine.setMatrixAt(i, m);
  }
  wine.renderOrder = 4;
  group.add(glass, wine);

  // The bottle, held up by nobody.
  const mouth = at(-2.285, 2.612, 1.602);
  const lean = at(0.70, -0.27, 0.66).normalize();
  const label = canvasTexture(384, 256, drawLabel);
  const bottle = build(assets, "bottle", (name) => (name === "screen.label" ? materials.picture(label.texture, { rough: 0.6 }) : materials.get(name)));
  bottle.position.copy(mouth);
  bottle.quaternion.setFromUnitVectors(UP, lean);
  group.add(bottle);

  // What leaves it: a thread of champagne, and what spills from bowl to bowl.
  const flow = materials.get("champagne", {
    move: {
      head: `attribute vec2 aFlow; ${NOISE}`,
      body: /* glsl */ `
        // aFlow: how far along the stream, and when it starts to run.
        float t = uStory * 9.;
        float ripple = noise2(vec2(aFlow.x * 9. - t, aFlow.y * 3.)) - .5;
        float open = smoothstep(aFlow.y, aFlow.y + .8, uStory + 1.001);
        w.xyz += n * (ripple * .0014 - .003 * (1. - open));
        w.xz += (noise2(vec2(aFlow.x * 3. - t * .6, 4.)) - .5) * .006 * aFlow.x;
      `,
    },
  });
  const threads: THREE.BufferGeometry[] = [];
  const thread = (points: THREE.Vector3[], r: number, start: number) => {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 26, r, 7);
    const uv = g.attributes.uv;
    const data = new Float32Array(uv.count * 2);
    for (let i = 0; i < uv.count; i++) data.set([uv.getX(i), start], i * 2);
    g.setAttribute("aFlow", new THREE.BufferAttribute(data, 2));
    threads.push(g);
  };
  const top = spots[spots.length - 1].p;
  thread([mouth.clone().addScaledVector(lean, 0.01), mouth.clone().add(new THREE.Vector3(-0.012, -0.020, 0.002)), mouth.clone().lerp(top, 0.4).add(new THREE.Vector3(-0.006, 0.05, 0)), top.clone().add(new THREE.Vector3(-0.004, 0.112, 0))], 0.0036, -0.8);
  const next = random(44);
  for (const { p, level } of spots) {
    if (level === 4) continue;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + Math.PI / 6 + (next() - 0.5) * 0.35;
      const d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const start = level === 0 ? -0.8 : [0, 0.9, 4.4, 9.2][level] + next();
      thread([
        p.clone().addScaledVector(d, 0.044).setY(p.y + 0.121), p.clone().addScaledVector(d, 0.0505).setY(p.y + 0.121),
        p.clone().addScaledVector(d, 0.0530).setY(p.y + 0.075), p.clone().addScaledVector(d, 0.0535).setY(p.y - 0.018),
      ], 0.0009 + next() * 0.0009, start);
    }
  }
  const streams = new THREE.Mesh(mergeGeometries(threads), flow);
  streams.renderOrder = 4;
  group.add(streams);

  // Drops around the top glass and around the toast.
  const drops = 70;
  const traits = new Float32Array(drops * 4);
  const centre = new Float32Array(drops * 3);
  for (let i = 0; i < drops; i++) {
    const toast = i >= 46;
    const c = toast ? at(2.54, 2.865, 1.53) : top.clone().add(new THREE.Vector3(0, 0.112, 0));
    centre.set(c.toArray(), i * 3);
    traits.set([next() * 6.283, 0.25 + next() * 0.5, toast ? next() * 0.30 : next(), 0.0011 + next() ** 2 * 0.0028], i * 4);
  }
  const dropGeometry = new THREE.IcosahedronGeometry(1, 2);
  dropGeometry.setAttribute("aCentre", new THREE.InstancedBufferAttribute(centre, 3));
  dropGeometry.setAttribute("aTraits", new THREE.InstancedBufferAttribute(traits, 4));
  const spray = new THREE.InstancedMesh(dropGeometry, materials.get("champagne", {
    move: {
      head: "attribute vec3 aCentre; attribute vec4 aTraits;",
      body: /* glsl */ `
        bool toast = aCentre.x > 0.;
        float a = toast ? .13 + aTraits.z * .4 + max(uStory + 1., -.02) : fract(aTraits.z + (uStory + 1.) * 1.9) * .30;
        vec3 v = vec3(cos(aTraits.x) * aTraits.y, 1.15 + aTraits.y, sin(aTraits.x) * aTraits.y) * (toast ? 1. : .72);
        vec3 c = aCentre + v * a - vec3(0., 4.9, 0.) * a * a;
        float size = aTraits.w * (toast ? step(.03, c.y) : smoothstep(0., .04, a) * smoothstep(.30, .22, a));
        w = vec4(c + position * size, 1.);
        nw = position;
      `,
    },
  }), drops);
  for (let i = 0; i < drops; i++) spray.setMatrixAt(i, new THREE.Matrix4());
  group.add(spray);
  return { object: still(group), update: (t) => {
    bottle.position.y = mouth.y + Math.sin(Math.max(0, t) * 1.3) * 0.004;
  } };
}

/** The cork: it left with a bang and has been on its way ever since. */
function cork(assets: Assets, materials: Materials): Piece {
  const object = build(assets, "cork", (name) => materials.get(name));
  const from = at(-1.05, 1.55, 2.42);
  const speed = at(1.5, -1.3, 2.5);
  const land = (speed.y + Math.sqrt(speed.y ** 2 + 2 * G * (from.y - 0.02))) / G;
  return {
    small: true,
    object,
    update: (t) => {
      const s = Math.max(-0.05, since(t));
      if (s < land) {
        object.position.copy(from).addScaledVector(speed, s);
        object.position.y -= (G / 2) * s * s;
        object.rotation.set(0.7 + s * 11, s * 4, 0.9 + s * 7);
      } else {
        // Two small hops, then it rolls and lies still.
        const u = s - land;
        const hop = 0.42;
        const height = u < hop ? 2.1 * u - (G / 2) * u * u : u < hop + 0.18 ? 0.9 * (u - hop) - (G / 2) * (u - hop) ** 2 : 0;
        const roll = 0.45 * (1 - Math.exp(-u * 2.2));
        object.position.set(from.x + speed.x * land + speed.x * roll * 0.7, 0.014 + Math.max(0, height), from.z + speed.z * land + speed.z * roll * 0.7);
        object.rotation.set(Math.PI / 2, land * 4, 0.9 + land * 7 + roll * 22);
      }
    },
  };
}

/** A glass on its way to the floor. When time runs, it breaks; when time returns, it is whole. */
function accident(assets: Assets, materials: Materials): Piece {
  const group = new THREE.Group();
  const glass = new THREE.Mesh(geometryOf(assets, "coupe"), materials.get("glass.coupe"));
  glass.renderOrder = 5;
  const liquid = new THREE.Mesh(geometryOf(assets, "spill"), materials.get("champagne", { tint: [0.55, 0.30, 0.09], glow: [0.10, 0.05, 0.01] }));
  liquid.renderOrder = 4;
  const from = at(-2.80, 0.50, 0.42);
  const speed = at(0.50, -0.18, -1.0);
  const drop = (y0: number, y1: number, v: number) => (v + Math.sqrt(v * v + 2 * G * (y0 - y1))) / G;
  const hit = drop(from.y, 0.055, speed.y);
  const tilt = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(0.90, -0.40, 0.18).normalize());
  const rim = new THREE.Vector3(0, 0.118, 0).applyQuaternion(tilt);
  const spillFrom = from.clone().add(rim);
  const splash = drop(spillFrom.y, 0.012, speed.y * 0.8);

  // Splinters, each with its own flight.
  const next = random(13);
  const pieces = 46;
  const splinter = new THREE.TetrahedronGeometry(1, 0);
  splinter.scale(1, 0.16, 0.6);
  const shards = new THREE.InstancedMesh(splinter, materials.get("glass.pane", { glass: 0.25 }), pieces);
  shards.renderOrder = 5;
  const flights = Array.from({ length: pieces }, () => {
    const a = next() * Math.PI * 2;
    const v = 0.4 + next() * 1.9;
    return { v: new THREE.Vector3(Math.cos(a) * v + 0.4, 0.5 + next() * 1.7, Math.sin(a) * v), size: 0.004 + next() ** 2 * 0.017, spin: new THREE.Vector3(next() * 20, next() * 20, next() * 20) };
  });
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const scale = new THREE.Vector3();
  group.add(glass, liquid, shards);
  return {
    small: true,
    object: still(group),
    update: (t) => {
      const s = Math.max(-0.03, since(t));
      glass.visible = s < hit;
      glass.position.copy(from).addScaledVector(speed, s);
      glass.position.y -= (G / 2) * s * s;
      glass.quaternion.copy(tilt).multiply(q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), s * 2.2));
      const f = Math.min(s, splash);
      liquid.position.copy(spillFrom).addScaledVector(speed, f * 0.8);
      liquid.position.y -= (G / 2) * f * f;
      const flat = smooth(splash - 0.05, splash + 0.09, s);
      liquid.scale.set(1 + flat * 0.3, 1 - flat * 0.975, 1 + flat * 0.9);
      liquid.position.y = Math.max(liquid.position.y, 0.006);
      liquid.rotation.set(0, -0.3, -0.35 * (1 - flat));
      shards.visible = s >= hit;
      if (shards.visible) {
        const u = s - hit;
        const origin = p.copy(from).addScaledVector(speed, hit).setY(0.03).clone();
        flights.forEach(({ v, size, spin }, i) => {
          const landed = (2 * v.y) / G;
          const air = Math.min(u, landed);
          const slide = 0.10 * (1 - Math.exp(-Math.max(0, u - landed) * 7));
          p.copy(origin).addScaledVector(v, air + slide);
          p.y = Math.max(0.004, 0.012 + v.y * air - (G / 2) * air * air);
          e.set(spin.x * air, spin.y * (air + slide), spin.z * air * (u < landed ? 1 : 0));
          shards.setMatrixAt(i, m.compose(p, q.setFromEuler(e), scale.setScalar(size)));
        });
        shards.instanceMatrix.needsUpdate = true;
      }
    },
  };
}

// --- Balloons ------------------------------------------------------------------------------

function balloons(materials: Materials): Piece {
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 26; i++) {
    const a = (i / 26) * Math.PI;
    const r = Math.sin(a) * (1 - 0.13 * Math.cos(a) * -1 - 0.08 * Math.cos(2 * a));
    profile.push(new THREE.Vector2(Math.max(0, r) * 0.165, -Math.cos(a) * 0.20 - (i < 4 ? (4 - i) * 0.006 : 0)));
  }
  const body = new THREE.LatheGeometry(profile, 32);
  const group = new THREE.Group();
  const next = random(9);
  const looks = [
    materials.get("balloon-gold", { tint: [0.95, 0.66, 0.30], metal: 1, rough: 0.16 }),
    materials.get("balloon-ivory", { tint: [0.80, 0.72, 0.60], rough: 0.16, sheen: [0.25, 0.2, 0.15] }),
    materials.get("balloon-wine", { tint: [0.34, 0.016, 0.040], rough: 0.13, sheen: [0.5, 0.08, 0.1] }),
  ];
  const places: [number, number, number][] = [
    [-3.9, 2.9, 5.00], [-3.45, 3.25, 5.12], [-3.6, 2.5, 5.18], [3.8, 2.7, 5.06], [3.35, 3.1, 5.16], [3.95, 3.2, 4.92], [-1.9, -3.2, 5.12], [2.0, -3.3, 5.10],
    [2.45, -2.9, 5.18], [-3.7, -2.4, 5.14], [-2.0, 3.6, 3.35], [3.2, 1.0, 3.95], [-2.9, -2.6, 3.0],
  ];
  const thread = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.10, 0.075, 0.05) });
  const items = places.map(([x, y, z], i) => {
    const balloon = new THREE.Group();
    const shell = new THREE.Mesh(body, looks[i % 3]);
    const points = Array.from({ length: 9 }, (_, k) => new THREE.Vector3(Math.sin(k * 0.8 + i) * 0.02 * k * 0.4, -0.22 - k * 0.12, Math.cos(k * 0.7 + i) * 0.02 * k * 0.4));
    balloon.add(shell, new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, 0.0013, 4), thread));
    balloon.position.copy(at(x, y, z));
    balloon.rotation.set((next() - 0.5) * 0.3, next() * 6, (next() - 0.5) * 0.3);
    group.add(balloon);
    return { balloon, home: balloon.position.clone(), phase: next() * 6, tilt: balloon.rotation.clone(), rises: z < 4.5 };
  });
  return {
    object: group,
    update: (t) => {
      const s = since(t);
      for (const { balloon, home, phase, tilt, rises } of items) {
        const w = clamp01(s) * s;
        const up = rises ? Math.min(5.12 - home.y, Math.max(0, s) * 0.42) : 0;
        balloon.position.set(home.x + (Math.sin(phase + w * 0.8) - Math.sin(phase)) * 0.09, home.y + up + (Math.sin(phase * 2 + w * 1.1) - Math.sin(phase * 2)) * 0.018, home.z + (Math.cos(phase + w * 0.6) - Math.cos(phase)) * 0.08);
        balloon.rotation.set(tilt.x + (Math.sin(phase + w * 1.2) - Math.sin(phase)) * 0.07, tilt.y, tilt.z + (Math.cos(phase + w) - Math.cos(phase)) * 0.07);
      }
    },
  };
}

// --- The guests --------------------------------------------------------------------------------

const WALTZ_HOME = new THREE.Vector3(-0.35, 0, -1.25);

/** Where the dancers are: round the rug, turning as they go. */
function waltz(t: number, target: THREE.Matrix4): THREE.Matrix4 {
  const s = Math.max(-0.03, since(t));
  const go = s < 2 ? (s * s) / 4 : s - 1; // sets off gently
  const round = 0.30 * go;
  const centre = new THREE.Vector3(0, 0, -0.65);
  const arm = WALTZ_HOME.clone().sub(centre).multiplyScalar(1 + 0.62 * smooth(0, 5, s));
  arm.applyAxisAngle(UP, round);
  target.makeRotationY(0.25 + go * 1.45);
  target.setPosition(centre.x + arm.x, Math.abs(Math.sin(go * 3.24)) * 0.018, centre.z + arm.z);
  return target;
}

function guests(assets: Assets, materials: Materials): Piece {
  const group = new THREE.Group();
  const names = ["ghost_waltz", "ghost_pour", "ghost_toast", "ghost_child", "ghost_chair", "ghost_kiss"];
  const counts = [17000, 8600, 15500, 4800, 7800, 14000];
  const next = random(1899);
  const uWaltz = { value: new THREE.Matrix4() };
  const body: number[] = [];
  const drift: number[] = [];
  const traits: number[] = [];
  const shells: THREE.BufferGeometry[] = [];

  names.forEach((name, figure) => {
    const source = geometryOf(assets, name);
    const position = source.attributes.position;
    const index = source.index!;
    // Pick points evenly over the surface, by area.
    const areas = new Float32Array(index.count / 3);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    let sum = 0;
    for (let i = 0; i < areas.length; i++) {
      a.fromBufferAttribute(position, index.getX(i * 3));
      b.fromBufferAttribute(position, index.getX(i * 3 + 1));
      c.fromBufferAttribute(position, index.getX(i * 3 + 2));
      sum += b.sub(a).cross(c.sub(a)).length();
      areas[i] = sum;
    }
    for (let i = 0; i < counts[figure]; i++) {
      const pick = next() * sum;
      let low = 0;
      let high = areas.length - 1;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (areas[mid] < pick) low = mid + 1;
        else high = mid;
      }
      let u = next();
      let v = next();
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      a.fromBufferAttribute(position, index.getX(low * 3));
      b.fromBufferAttribute(position, index.getX(low * 3 + 1));
      c.fromBufferAttribute(position, index.getX(low * 3 + 2));
      body.push(a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.y + (b.y - a.y) * u + (c.y - a.y) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v);
      // While time stands still each grain floats somewhere near its person.
      const far = next() < 0.3 ? 0.10 : 0.30 + next() * 0.75;
      const y = next() * 2 - 1;
      const phi = next() * Math.PI * 2;
      const flat = Math.sqrt(1 - y * y);
      drift.push(Math.cos(phi) * flat * far, y * far * 0.9, Math.sin(phi) * flat * far);
      traits.push(next(), next(), figure, next());
    }
    const shell = source.clone();
    shell.deleteAttribute("uv");
    shell.deleteAttribute("uv1");
    shell.setAttribute("aFigure", new THREE.BufferAttribute(new Float32Array(position.count).fill(figure), 1));
    shells.push(shell);
  });

  const PLACE = /* glsl */ `
    uniform mat4 uWaltz; uniform float uStory;
    vec3 stand(vec3 p, float figure) {
      if (figure < .5) return (uWaltz * vec4(p, 1.)).xyz;
      float s = max(uStory + 1., 0.), h = p.y * smoothstep(0., 2., s);
      p.x += sin(s * 1.7 + figure * 2.) * .014 * h;
      p.z += sin(s * 1.3 + figure) * .010 * h;
      return p;
    }
  `;
  const dust = new THREE.BufferGeometry();
  dust.setAttribute("position", new THREE.Float32BufferAttribute(body, 3));
  dust.setAttribute("aDrift", new THREE.Float32BufferAttribute(drift, 3));
  dust.setAttribute("aTraits", new THREE.Float32BufferAttribute(traits, 4));
  const points = new THREE.Points(dust, additive(
    /* glsl */ `
      attribute vec3 aDrift; attribute vec4 aTraits;
      uniform float uPixels, uLamp; uniform vec3 uBody, uLeft, uRight;
      varying vec3 vTone;
      ${PLACE}
      ${NOISE}
      void main() {
        float here = smoothstep(-.35 + aTraits.x * .55, .55 + aTraits.x * .8, uStory);
        vec3 p = stand(position, aTraits.z);
        float swirl = (1. - here) * here * 4.;
        vec3 d = aDrift * (1. - here);
        d.xz += vec2(-aDrift.z, aDrift.x) * swirl * .9;
        d.y += swirl * .16;
        p += d;
        // A fine shimmer over the finished shape.
        p += aDrift * .020 * here * sin(uStory * 3. + aTraits.w * 40.);
        p.y = max(p.y, .012);
        vec3 away = p - uBody; float near = length(away.xz);
        p.xz += normalize(away.xz + 1e-4) * .30 * smoothstep(.6, .1, near) * (1. - here);
        vec4 q = viewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * q;
        float size = (.0026 + .0050 * aTraits.w * aTraits.w * aTraits.w) * uPixels / -q.z;
        gl_PointSize = clamp(size, 1.1, 26.);
        // Grains are tiny mirrors: they flash as the visitor moves past them.
        vec3 v = normalize(cameraPosition - p);
        vec3 facet = normalize(vec3(hash11(aTraits.x * 917.) - .5, hash11(aTraits.y * 611.) - .5, hash11(aTraits.w * 373.) - .5));
        float flash = pow(abs(dot(v, facet)), 40.);
        float wink = .55 + .45 * sin(uStory * 9. + aTraits.x * 60.);
        vec3 gold = mix(vec3(1., .40, .07), vec3(1., .66, .26), aTraits.y);
        vec3 air = vec3(1., .62, .30) * uLamp * .5 + (uLeft + uRight) * .45;
        vTone = mix(gold * air * (.05 + 2.4 * flash), gold * (.17 * wink + 5.5 * flash * wink + .05), here);
        vTone *= min(size / 1.1, 1.) * smoothstep(.12, .45, -q.z);
      }`,
    /* glsl */ `
      varying vec3 vTone;
      void main() {
        vec2 q = gl_PointCoord * 2. - 1.; float d = dot(q, q);
        if (d > 1.) discard;
        gl_FragColor = vec4(vTone * (1. - d), 1.);
      }`,
    { uWaltz },
  ));
  points.renderOrder = 8;

  const veil = new THREE.Mesh(mergeGeometries(shells), additive(
    /* glsl */ `
      attribute float aFigure;
      varying vec3 vN, vWorld;
      ${PLACE}
      void main() {
        vWorld = stand(position, aFigure);
        vN = aFigure < .5 ? mat3(uWaltz) * normal : normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
      }`,
    /* glsl */ `
      uniform float uStory;
      varying vec3 vN, vWorld;
      ${NOISE}
      void main() {
        float here = smoothstep(.35, 1.9, uStory);
        if (here < .001) discard;
        vec3 v = normalize(cameraPosition - vWorld);
        float edge = pow(1. - abs(dot(normalize(vN), v)), 2.4);
        float silk = .7 + .6 * noise2(vec2(vWorld.y * 9. - uStory * 1.4, vWorld.x * 7. + vWorld.z * 7.));
        gl_FragColor = vec4(vec3(1., .44, .09) * (edge * .20 + .006) * silk * here, 1.);
      }`,
    { uWaltz },
  ));
  veil.renderOrder = 7;
  group.add(points, veil);

  // What they are wearing stays solid all the time.
  const worn = ["props_waltz", "props_pour", "props_toast", "props_child", "props_chair", "props_kiss"].map((name) => {
    const object = build(assets, name, (material) => materials.get(material));
    group.add(object);
    return object;
  });
  worn[0].matrixAutoUpdate = false;
  return {
    object: still(group),
    update: (t) => {
      waltz(t, uWaltz.value);
      worn[0].matrix.copy(uWaltz.value);
      const s = Math.max(0, since(t));
      const lift = 1.6 * smooth(0, 2, s);
      for (let i = 1; i < worn.length; i++) {
        worn[i].position.set(Math.sin(s * 1.7 + i * 2) * 0.014 * lift, 0, Math.sin(s * 1.3 + i) * 0.010 * lift);
      }
    },
  };
}

// --- Curtains and fire --------------------------------------------------------------------------

function sheers(open: { value: number }[]): Piece {
  const group = new THREE.Group();
  [-1, 1].forEach((side, which) => {
    for (const hand of [-1, 1]) {
      const plane = new THREE.PlaneGeometry(1, 1, 46, 54);
      const material = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, transparent: true, depthWrite: false,
        uniforms: { ...shared, uOpen: open[which], uHand: { value: hand }, uAt: { value: new THREE.Vector3(side * 3.75, 2.68, -4.40) } },
        vertexShader: /* glsl */ `
          uniform float uStory, uOpen, uHand; uniform vec3 uAt, uBody;
          varying vec3 vWorld; varying vec2 vAt;
          void main() {
            float u = position.x + .5, v = .5 - position.y;
            float t = uStory + 1.;
            float wind = uOpen * (1. + .28 * sin(t * 1.15 + uHand) + .16 * sin(t * 2.3)) + .03;
            float lift = pow(v, 1.25) * wind;
            float roll = sin(v * 4.6 - t * 2.4 + u * 1.7 + uHand * 1.3);
            vec3 p = uAt;
            // Gathered at the sides, wide where the wind takes it.
            float wide = mix(.34, .66, smoothstep(.1, .8, v * uOpen + .1));
            p.x += uHand * (.74 - u * wide) - uHand * .22 * lift * u;
            p.y -= 2.66 * v - .85 * lift * lift * (.75 + .25 * roll);
            p.z += lift * (1.02 + .20 * roll) * (.55 + .45 * u) + sin(u * 44.) * .020 * (1. - .5 * lift);
            vec3 away = p - uBody; float d = length(away.xz);
            p.xz += normalize(away.xz + 1e-4) * .35 * smoothstep(.7, .1, d) * v;
            p.y = max(p.y, .015);
            vWorld = p; vAt = vec2(u, v);
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLeft, uRight; uniform float uLamp;
          varying vec3 vWorld; varying vec2 vAt;
          void main() {
            vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld))), v = normalize(cameraPosition - vWorld);
            float face = abs(dot(n, v));
            vec3 lamp = normalize(vec3(0., 4.55, -.4) - vWorld);
            vec3 light = vec3(1., .66, .40) * uLamp * (.16 + .30 * abs(dot(n, lamp))) + uLeft * (.10 + .42 * abs(dot(n, vec3(-.337, .492, -.803)))) + uRight * (.10 + .42 * abs(dot(n, vec3(.406, .419, -.812))));
            float hem = smoothstep(.975, .985, vAt.y);
            float alpha = mix(.86, .30, pow(face, .7)) + hem * .3;
            gl_FragColor = vec4(vec3(.88, .85, .80) * light, alpha * .9);
          }`,
      });
      const mesh = new THREE.Mesh(plane, material);
      mesh.renderOrder = 6;
      group.add(mesh);
    }
  });
  return { object: still(group) };
}

function fire(): Piece {
  const group = new THREE.Group();
  const flames = additive(
    /* glsl */ `
      varying vec2 vAt; varying float vSeed;
      void main() {
        vAt = uv; vSeed = modelMatrix[3].z * 9.;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.);
      }`,
    /* glsl */ `
      uniform float uStory; uniform vec3 uFire;
      varying vec2 vAt; varying float vSeed;
      ${NOISE}
      void main() {
        float t = uStory * 1.5;
        vec2 p = vec2(vAt.x * 2. - 1., vAt.y);
        float n = fbm(vec2(p.x * 2.6 + vSeed, p.y * 2.2 - t * 1.7)), m = fbm(vec2(p.x * 5. - vSeed, p.y * 4.4 - t * 2.7));
        p.x += (n - .5) * .75 * p.y;
        float tongues = .52 + .42 * noise2(vec2(p.x * 3.2 + vSeed * 2., t * .55 + vSeed));
        float body = 1. - smoothstep(0., 1., p.y / tongues + pow(abs(p.x) * 1.12, 2.2));
        float f = clamp(body * 1.55 + (m - .56) * 1.4 * smoothstep(.02, .5, p.y), 0., 1.);
        f *= smoothstep(1., .72, abs(p.x)) * smoothstep(0., .05, vAt.y) * smoothstep(1., .85, vAt.y);
        vec3 c = mix(vec3(.75, .10, .012), vec3(1., .42, .07), smoothstep(.12, .5, f));
        c = mix(c, vec3(1., .78, .34), smoothstep(.5, .95, f));
        gl_FragColor = vec4(c * pow(f, 1.35) * 1.9, 1.);
      }`,
  );
  for (const [x, z, w, h, turn] of [[-4.70, 0.02, 0.74, 0.56, 1.571], [-4.76, -0.10, 0.60, 0.50, 1.25], [-4.66, 0.12, 0.56, 0.46, 1.9]]) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), flames);
    mesh.position.set(x, 0.14 + h / 2, z);
    mesh.rotation.y = turn;
    mesh.renderOrder = 7;
    group.add(mesh);
  }
  // Candles: three on one side of the mantel, two on the other.
  const tips: number[] = [];
  const seeds: number[] = [];
  for (const [y, tall] of [[-0.98, 0.30], [-0.80, 0.20], [-0.88, 0.13], [0.98, 0.26], [0.82, 0.16]]) {
    tips.push(-4.43, 1.275 + 0.082 + tall, -y);
    seeds.push(y * 13);
  }
  const candles = new THREE.InstancedBufferGeometry();
  candles.setAttribute("position", new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  candles.setIndex([0, 1, 2, 0, 2, 3]);
  candles.setAttribute("aTip", new THREE.InstancedBufferAttribute(new Float32Array(tips), 3));
  candles.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
  candles.instanceCount = 5;
  const wicks = new THREE.Mesh(candles, additive(
    /* glsl */ `
      attribute vec3 aTip; attribute float aSeed;
      uniform float uStory; varying vec2 vAt;
      void main() {
        vAt = vec2(position.x, position.y);
        float t = uStory * 5. + aSeed;
        vec3 right = vec3(viewMatrix[0][0], 0., viewMatrix[2][0]);
        vec3 p = aTip + vec3(0., position.y * .075 * (1. + .10 * sin(t * 1.7)) - .012, 0.) + right * (position.x * .022 + sin(t) * .006 * position.y * position.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    /* glsl */ `
      varying vec2 vAt;
      void main() {
        float w = max(.62 * sqrt(max(vAt.y, 0.)) * (1. - vAt.y) * 2.1, .002);
        float f = smoothstep(w, w * .25, abs(vAt.x)) * smoothstep(1., .9, vAt.y);
        vec3 c = mix(vec3(1., .36, .06), vec3(1., .82, .46), smoothstep(.75, .2, vAt.y) * f);
        c = mix(vec3(.15, .25, .9) * .5, c, smoothstep(.02, .22, vAt.y));
        gl_FragColor = vec4(c * f * 2.6, 1.);
      }`,
  ));
  wicks.renderOrder = 7;
  group.add(wicks);
  return { object: still(group) };
}

export function buildParty(assets: Assets, materials: Materials, doors: { value: number }[]): Piece[] {
  return [
    confetti(), streamers(), wand(materials), champagne(assets, materials), cork(assets, materials), accident(assets, materials),
    balloons(materials), guests(assets, materials), sheers(doors), fire(),
  ];
}
