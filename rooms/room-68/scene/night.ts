import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { additive } from "./fireworks";
import { random } from "./random";
import { NOISE, shared } from "./shared";

const GROUND = -74;
/** The middle of the river, as distance from the tower. */
const river = (x: number) => -212 + 26 * Math.sin(x * 0.0062 + 0.7);
const HALF_RIVER = 42;

export const HAZE = /* glsl */ `
  uniform vec3 uLeft, uRight;
  vec3 airColour(float up) {
    vec3 sky = mix(vec3(.055, .075, .150), vec3(.010, .018, .052), smoothstep(-.02, .45, up));
    sky += vec3(.105, .055, .030) * exp(-max(up, 0.) * 13.);
    return sky + (uLeft + uRight) * .010 * exp(-max(up, 0.) * 3.5);
  }
  vec3 hazed(vec3 colour, vec3 world) {
    vec3 ray = world - cameraPosition;
    float far = length(ray);
    return mix(colour, airColour(ray.y / far), 1. - exp(-pow(far / 980., 1.35)));
  }
`;

function sky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { ...shared },
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        vRay = position;
        gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.);
        // As far away as can be, so that it only fills what is left.
        gl_Position.z = gl_Position.w * .99999;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vRay;
      ${NOISE}
      ${HAZE}
      const vec3 MOON = vec3(-.395, .485, -.780);
      void main() {
        vec3 d = normalize(vRay);
        vec3 c = airColour(d.y);
        // Stars, finer towards the top.
        vec3 a = abs(d);
        vec2 q = a.y > max(a.x, a.z) ? d.xz / a.y : a.x > a.z ? vec2(d.z / a.x, d.y / a.x + 9.) : vec2(d.x / a.z, d.y / a.z + 21.);
        vec2 cell = floor(q * 120.), f = fract(q * 120.) - .5;
        float h = hash21(cell);
        vec2 off = (vec2(hash21(cell + 1.7), hash21(cell + 4.2)) - .5) * .7;
        float star = smoothstep(.10, .0, length(f - off)) * step(.955, h) * smoothstep(.04, .4, d.y);
        c += star * mix(vec3(.6, .75, 1.), vec3(1., .85, .65), hash21(cell + 9.)) * (.35 + 1.4 * fract(h * 71.));
        // The moon, a day or two past full.
        float m = dot(d, MOON);
        vec3 mx = normalize(cross(vec3(0., 1., 0.), MOON)), my = cross(MOON, mx);
        vec2 p = vec2(dot(d, mx), dot(d, my)) / .031;
        float r = length(p);
        if (m > 0. && r < 1.) {
          float nz = sqrt(1. - r * r);
          float seas = fbm(p * 1.7 + 3.), pits = fbm(p * 7. + 11.);
          float lit = smoothstep(-.12, .35, dot(vec3(p, nz), normalize(vec3(.55, .25, .8))));
          c = mix(c, vec3(1.05, .98, .86) * (.52 + .62 * smoothstep(.62, .32, seas) + .22 * (pits - .5)) * lit * 1.5, smoothstep(1., .97, r));
        }
        c += vec3(.30, .32, .38) * exp(-max(r - 1., 0.) * 1.6) * .30 * step(0., m);
        // Thin cloud that catches the colour of the fireworks.
        vec2 cloudAt = d.xz / (d.y + .16) * 1.25;
        float cloud = smoothstep(.48, .86, fbm(cloudAt + fbm(cloudAt * 1.7) * .7)) * smoothstep(.02, .22, d.y);
        vec3 tint = mix(uLeft, uRight, smoothstep(-.35, .35, d.x));
        c = mix(c, c * .9 + vec3(.020, .026, .042) + tint * .030, cloud * .8);
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return mesh;
}

/** Walls with lit windows, and snow on whatever faces up. */
function cityMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec4 aTraits; // random, lit share, storey height, warmth
      varying vec3 vWorld, vNormalW, vLocal;
      varying vec4 vTraits;
      void main() {
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.);
        vWorld = w.xyz;
        mat3 m = mat3(instanceMatrix);
        vec3 size = vec3(length(m[0]), length(m[1]), length(m[2]));
        vNormalW = normalize(mat3(modelMatrix) * m * (normal / (size * size)));
        vLocal = (position + vec3(.5, 0., .5)) * size;
        vTraits = aTraits;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vNormalW, vLocal;
      varying vec4 vTraits;
      ${NOISE}
      ${HAZE}
      void main() {
        vec3 n = normalize(vNormalW);
        float l = max(dot(n, vec3(-.337, .492, -.803)), 0.), r = max(dot(n, vec3(.406, .419, -.812)), 0.);
        // Bursts stand between us and the far bank too, so light both sides a little.
        vec3 light = vec3(.050, .068, .125) * (.65 + .35 * n.y) + uLeft * (l * .5 + .12) + uRight * (r * .5 + .12);
        float seed = vTraits.x;
        vec3 colour;
        if (n.y > .35) {
          colour = vec3(.62, .70, .86) * light * 1.1;
        } else {
          vec3 wall = mix(vec3(.13, .105, .10), vec3(.10, .115, .145), hash11(seed * 17.)) * (.7 + .6 * hash11(seed * 5.));
          vec2 at = vec2(abs(n.x) > abs(n.z) ? vLocal.z : vLocal.x, vLocal.y);
          vec2 size = vec2(2.5 + 1.1 * hash11(seed * 3.), vTraits.z);
          vec2 q = at / size, cell = floor(q), f = fract(q);
          vec2 soft = fwidth(q);
          float blur = smoothstep(.25, .9, max(soft.x, soft.y));
          float pane = smoothstep(.20 - soft.x, .20 + soft.x, f.x) * smoothstep(.80 + soft.x, .80 - soft.x, f.x)
                     * smoothstep(.22 - soft.y, .22 + soft.y, f.y) * smoothstep(.80 + soft.y, .80 - soft.y, f.y);
          float h = hash21(cell + seed * 113. + n.xz * 7.);
          float lit = step(1. - vTraits.y, h) * step(2., vLocal.y);
          vec3 warm = mix(vec3(1., .52, .20), vec3(1., .74, .42), hash21(cell * 1.3 + seed)) * (.45 + 1.1 * fract(h * 37.));
          warm = mix(warm, vec3(.62, .76, 1.) * .7, step(.93, fract(h * 91.)));
          vec3 window = warm * lit + vec3(.010, .014, .024) * (1. - lit);
          colour = mix(mix(wall * light * 1.6, window, pane), wall * light * 1.4 + vec3(1., .60, .27) * vTraits.y * .30, blur);
          // Street light washes up the lowest floors.
          colour += vec3(1., .55, .22) * .16 * exp(-vLocal.y * .13) * wall * 6.;
        }
        gl_FragColor = vec4(hazed(colour, vWorld), 1.);
      }`,
  });
}

function city(): THREE.Object3D {
  const next = random(1888);
  const blocks: { x: number; y: number; z: number; w: number; h: number; d: number; turn: number; lit: number; storey: number }[] = [];
  const roofs: typeof blocks = [];
  const put = (x: number, z: number, w: number, h: number, d: number, lit = 0.34, turn = 0, y = GROUND, storey = 3.4) =>
    blocks.push({ x, y, z, w, h, d, turn, lit, storey });

  // The old town at our feet: steep roofs in crooked rows.
  for (let row = 0; row < 7; row++) {
    for (let col = -17; col <= 17; col++) {
      const x = col * 17 + next() * 5 + (row % 2) * 8;
      const z = -34 - row * 21 - next() * 5;
      if (z < river(x) + HALF_RIVER + 9) continue;
      if (Math.abs(x + 20 - z * 0.12) < 6) continue; // one street leads down to the river
      const w = 11 + next() * 4;
      const d = 12 + next() * 5;
      const h = 13 + next() * 11;
      const turn = (next() - 0.5) * 0.24;
      put(x, z, w, h, d, 0.30, turn);
      roofs.push({ x, y: GROUND + h, z, w: w * 1.06, h: 5 + next() * 4, d: d * 1.04, turn, lit: 0, storey: 3 });
      if (next() > 0.5) put(x + (next() - 0.5) * 5, z + (next() - 0.5) * 6, 1.3, h + 7.5 + next() * 2, 1.3, 0, turn);
    }
  }
  // The new town across the water: stepped towers.
  for (let row = 0; row < 11; row++) {
    for (let col = -26; col <= 26; col++) {
      const x = col * 25 + (next() - 0.5) * 9;
      const z = river(x) - HALF_RIVER - 22 - row * 30 - next() * 10;
      const w = 15 + next() * 9;
      const d = 15 + next() * 9;
      // Two clusters of height, with a dip where the dial's centre looks through.
      const crowd = Math.exp(-(((x + 165) / 120) ** 2)) * 1.0 + Math.exp(-(((x - 150) / 100) ** 2)) * 0.95 + 0.20;
      const h = (22 + next() * 34 + crowd * (30 + next() ** 2 * 95)) * (row < 2 ? 0.62 : 1);
      const lit = 0.20 + next() * 0.32;
      put(x, z, w, h * 0.72, d, lit);
      if (h > 55) {
        put(x, z, w * 0.74, h * 0.90, d * 0.74, lit);
        put(x, z, w * 0.46, h, d * 0.46, lit + 0.1);
        if (next() > 0.35) put(x, z, 1.1, h + 9 + next() * 16, 1.1, 0);
      } else if (next() > 0.6) {
        roofs.push({ x, y: GROUND + h * 0.72, z, w: w * 1.04, h: 5, d: d * 1.04, turn: 0, lit: 0, storey: 3 });
      }
    }
  }
  // The hotel below us, with everybody else's rooms.
  put(0, 0.35, 14.4, -3.0 - GROUND, 9.9, 0.52, 0, GROUND, 4.4);
  put(-26, 3, 38, 46, 16, 0.5, 0, GROUND, 4.2);
  put(26, 3, 38, 46, 16, 0.5, 0, GROUND, 4.2);
  roofs.push({ x: -26, y: GROUND + 46, z: 3, w: 39, h: 6, d: 17, turn: 0, lit: 0, storey: 3 }, { x: 26, y: GROUND + 46, z: 3, w: 39, h: 6, d: 17, turn: 0, lit: 0, storey: 3 });
  // The cathedral, right of the dial's middle.
  const cx = 66;
  const cz = -118;
  put(cx, cz - 14, 15, 30, 44, 0.16, 0, GROUND, 9);
  roofs.push({ x: cx, y: GROUND + 30, z: cz - 14, w: 16, h: 12, d: 45, turn: 0, lit: 0, storey: 3 });
  put(cx, cz + 12, 10, 62, 10, 0.10, 0, GROUND, 9);
  for (const s of [-1, 1]) put(cx + s * 4.2, cz + 7.8, 1.6, 68, 1.6, 0);
  // Two bridges.
  for (const [bx, wide] of [[-62, 9], [118, 11]] as const) {
    const z = river(bx);
    put(bx, z, wide, 9.5, HALF_RIVER * 2 + 14, 0);
    for (const s of [-1, 1]) put(bx, z + s * 22, wide + 3, 17, 5, 0);
  }

  const material = cityMaterial();
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  // A gable: a box whose top edge has been pinched together.
  const gable = box.clone();
  const p = gable.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.5) p.setX(i, 0);
  gable.computeVertexNormals();
  const lay = (list: typeof blocks, geometry: THREE.BufferGeometry) => {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    const traits = new Float32Array(list.length * 4);
    const m = new THREE.Matrix4();
    list.forEach((b, i) => {
      m.makeRotationY(b.turn).scale(new THREE.Vector3(b.w, b.h, b.d)).setPosition(b.x, b.y, b.z);
      mesh.setMatrixAt(i, m);
      traits.set([next(), b.lit, b.storey, next()], i * 4);
    });
    geometry.setAttribute("aTraits", new THREE.InstancedBufferAttribute(traits, 4));
    mesh.frustumCulled = false;
    return mesh;
  };
  const group = new THREE.Group();
  group.add(lay(blocks, box), lay(roofs, gable));

  // Pointed roofs: cathedral spire and a few towers.
  const cones: THREE.BufferGeometry[] = [];
  const spire = (x: number, y: number, z: number, r: number, h: number) =>
    cones.push(new THREE.ConeGeometry(r, h, 8).translate(x, y + h / 2, z));
  spire(cx, GROUND + 62, cz + 12, 6.4, 44);
  for (const s of [-1, 1]) spire(cx + s * 4.2, GROUND + 68, cz + 7.8, 1.3, 9);
  const merged = mergeGeometries(cones);
  const spires = new THREE.InstancedMesh(merged, material, 1);
  spires.setMatrixAt(0, new THREE.Matrix4());
  merged.setAttribute("aTraits", new THREE.InstancedBufferAttribute(new Float32Array([0.4, 0, 9, 0.5]), 4));
  spires.frustumCulled = false;
  group.add(spires);
  return group;
}

function ground(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform float uStory;
      varying vec3 vWorld;
      ${NOISE}
      ${HAZE}
      void main() {
        float mid = -212. + 26. * sin(vWorld.x * .0062 + .7);
        float off = abs(vWorld.z - mid);
        vec3 toEye = normalize(cameraPosition - vWorld);
        vec3 bank = vec3(.50, .58, .74) * (vec3(.055, .075, .135) + (uLeft + uRight) * .20) * (.75 + .5 * noise2(vWorld.xz * .12));
        // Lamplight pooling in the streets.
        vec2 street = vWorld.xz / vec2(17., 21.);
        float pools = exp(-pow(length(fract(street) - .5) * 3.4, 2.)) * hash21(floor(street));
        bank += vec3(1., .54, .22) * (.05 + .55 * pools);
        // Black water with long, wavering reflections.
        float t = uStory * .8;
        float wave = noise2(vec2(vWorld.x * .5, vWorld.z * .16 + t * .6)) - .5;
        float x = vWorld.x + wave * 5.;
        float streak = pow(noise2(vec2(x * .33, 3.)), 3.) * 1.5 + pow(noise2(vec2(x * .95, 8.)), 6.) * 3.2;
        float ripple = .45 + .55 * noise2(vec2(vWorld.x * .30, vWorld.z * .75 + t));
        vec3 lights = mix(vec3(1., .50, .18), vec3(1., .72, .42), noise2(vec2(x * .7, 1.)));
        vec3 water = airColour(.12) * .55 + lights * streak * ripple * .20 * smoothstep(-42., 30., -(vWorld.z - mid) + 6.);
        float glade = exp(-abs(vWorld.x + 48. + wave * 26.) * .045), glade2 = exp(-abs(vWorld.x - 52. + wave * 26.) * .040);
        water += (uLeft * glade + uRight * glade2) * ripple * .34;
        float ice = smoothstep(.55, .62, noise2(vWorld.xz * .09) + .22 * noise2(vWorld.xz * .5)) * smoothstep(20., 41., off);
        water = mix(water, bank * .8, ice);
        vec3 c = mix(water, bank, smoothstep(41.4, 42.6, off));
        c = mix(c, vec3(.30, .26, .24) * .20, smoothstep(1.2, .4, abs(off - 43.)));
        gl_FragColor = vec4(hazed(c, vWorld), 1.);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2600, 1500).rotateX(-Math.PI / 2).translate(0, GROUND, -640), material);
  mesh.frustumCulled = false;
  return mesh;
}

/** Street lamps, bridge lamps, and the big wheel by the water. */
function lamps(): THREE.Object3D {
  const next = random(404);
  const spots: number[] = [];
  const tones: number[] = [];
  const wheel: number[] = [];
  const put = (x: number, y: number, z: number, size: number, r: number, g: number, b: number, turns = 0) => {
    spots.push(x, y, z);
    tones.push(r, g, b, size);
    wheel.push(turns);
  };
  for (let x = -420; x <= 420; x += 11) {
    for (const s of [-1, 1]) put(x, GROUND + 5.5, river(x) + s * (HALF_RIVER + 2.5), 1.0, 1, 0.62, 0.28);
  }
  for (const bx of [-62, 118]) {
    for (let k = -4; k <= 4; k++) for (const s of [-1, 1]) put(bx + s * 5, GROUND + 14.5, river(bx) + k * 10.5, 0.95, 1, 0.70, 0.38);
  }
  for (let i = 0; i < 90; i++) put(-20 + 0.12 * (-30 - i * 1.5) + (i % 2 ? 4 : -4), GROUND + 5, -30 - i * 1.5, 0.75, 1, 0.58, 0.25);
  // Red lights on the tallest masts.
  for (let i = 0; i < 26; i++) put(-300 + next() * 600, GROUND + 95 + next() * 50, -330 - next() * 200, 1.0, 1, 0.08, 0.05);
  // Rim, spokes and cabins, given as angle, radius and a marker.
  for (let i = 0; i < 72; i++) put((i / 72) * Math.PI * 2, 34, 0, i % 3 ? 0.75 : 1.25, i % 6 < 3 ? 1 : 0.35, i % 6 < 3 ? 0.42 : 0.70, i % 6 < 3 ? 0.20 : 1, 1);
  for (let i = 0; i < 12; i++) for (let k = 1; k < 9; k++) put((i / 12) * Math.PI * 2, k * 3.8, 0, 0.55, 1, 0.75, 0.45, 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
  geometry.setAttribute("aTone", new THREE.Float32BufferAttribute(tones, 4));
  geometry.setAttribute("aWheel", new THREE.Float32BufferAttribute(wheel, 1));
  const points = new THREE.Points(geometry, additive(
    /* glsl */ `
      attribute vec4 aTone; attribute float aWheel;
      uniform float uStory, uPixels;
      varying vec3 vTone;
      void main() {
        vec3 w = position;
        if (aWheel > .5) {
          float a = position.x + (uStory + 1.) * .16;
          w = vec3(-128., ${(GROUND + 40).toFixed(1)}, -150.) + vec3(cos(a) * position.y * .93, sin(a) * position.y, cos(a) * position.y * .36);
        }
        vec4 p = viewMatrix * vec4(w, 1.);
        gl_Position = projectionMatrix * p;
        float size = aTone.w * 3.4 * uPixels / -p.z;
        gl_PointSize = clamp(size, 1.5, 40.);
        vTone = aTone.rgb * min(size / 1.5, 1.) * 1.5 * exp(p.z / 900.);
      }`,
    /* glsl */ `
      varying vec3 vTone;
      void main() {
        vec2 q = gl_PointCoord * 2. - 1.; float d = dot(q, q);
        if (d > 1.) discard;
        gl_FragColor = vec4(vTone * (exp(-d * 9.) * 1.6 + .16 * (1. - d) * (1. - d)), 1.);
      }`,
  ));
  points.frustumCulled = false;
  return points;
}

/** Snowflakes that stopped falling. Close ones are real six-pointed crystals. */
function snowfall(): THREE.Points {
  const next = random(77);
  const count = 5200;
  const position = new Float32Array(count * 3);
  const traits = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const near = i < 1500;
    position[i * 3] = (next() - 0.5) * (near ? 13 : 44);
    position[i * 3 + 1] = next() * 13;
    position[i * 3 + 2] = near ? -5.15 - next() * 3.2 : -5.6 - next() * 30;
    traits.set([next(), 0.55 + next() * 0.5, near ? 0.010 + next() * 0.014 : 0.020 + next() * 0.026, next() * 6.28], i * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("aTraits", new THREE.BufferAttribute(traits, 4));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { ...shared }, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aTraits;
      uniform float uStory, uPixels, uLamp;
      uniform vec3 uBody, uLeft, uRight;
      varying vec4 vTone; varying float vTurn, vSharp;
      void main() {
        float s = uStory + 1.;
        vec3 w = position;
        w.y = mod(position.y - s * aTraits.y, 13.) - 3.5;
        float sway = s * (.7 + aTraits.x) + aTraits.w;
        w.x += (sin(sway) - sin(aTraits.w)) * .22 + s * .06;
        w.z += (cos(sway * .8) - cos(aTraits.w)) * .10;
        // Flakes hang in the air, so a visitor pushes them aside.
        vec3 away = w - uBody; float d = length(away.xz);
        w.xz += normalize(away.xz + 1e-4) * .30 * smoothstep(.75, .1, d);
        vec4 p = viewMatrix * vec4(w, 1.);
        gl_Position = projectionMatrix * p;
        float size = aTraits.z * 2. * uPixels / -p.z;
        gl_PointSize = clamp(size, 1.2, 90.);
        vSharp = smoothstep(9., 20., size);
        float fade = min(size / 1.2, 1.) * smoothstep(.18, .5, -p.z);
        // Nothing falls through the balcony floor.
        fade *= (abs(w.x) < 5.9 && w.z > -7.4) ? smoothstep(-.02, .10, w.y) : 1.;
        float window = exp(-max(-w.z - 5., 0.) * .55) * uLamp;
        vTone = vec4(vec3(.20, .26, .40) + (uLeft + uRight) * .33 + vec3(1., .60, .30) * window * .35, fade);
        vTurn = aTraits.w + s * (aTraits.x - .5) * 2.;
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vTone; varying float vTurn, vSharp;
      void main() {
        vec2 q = gl_PointCoord * 2. - 1.;
        float r = length(q);
        if (r > 1.) discard;
        float soft = pow(1. - r, 1.6);
        float a = atan(q.y, q.x) + vTurn;
        float k = abs(mod(a + .5236, 1.0472) - .5236);
        vec2 arm = r * vec2(cos(k), sin(k));
        float w = fwidth(r) * 1.2;
        float shape = 1. - smoothstep(.035, .035 + w, arm.y);
        for (int i = 0; i < 3; i++) {
          float b = .34 + float(i) * .22;
          vec2 e = arm - vec2(b, 0.);
          float along = clamp(dot(e, vec2(.5, .866)), 0., .26 - float(i) * .055);
          shape = max(shape, 1. - smoothstep(.028, .028 + w, length(e - vec2(.5, .866) * along)));
        }
        shape = max(shape, 1. - smoothstep(.13, .13 + w, r)) * step(r, .97);
        gl_FragColor = vec4(vTone.rgb * mix(1., 1.5, vSharp), vTone.a * mix(soft, shape * .9 + soft * .12, vSharp));
      }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

export function buildNight() {
  const far = new THREE.Group();
  far.add(sky(), ground(), city(), lamps());
  return { far, snow: snowfall() };
}
