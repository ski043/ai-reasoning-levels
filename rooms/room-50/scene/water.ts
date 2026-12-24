import * as THREE from "three";
import { dice } from "./dice";
import { COMMON, REFLECT } from "./glsl";
import type { Uniforms } from "./light";

/** Where the pipes burst: on the left and on the right, both pointing into the room. */
export const JETS: [x: number, y: number, z: number, speed: number][] = [
  [-2.8, 2.6, 0, 1.75],
  [2.8, 2.6, 1.8, 1.6],
  [-2.8, 2.6, 1.85, 1.45],
];

/** All the water that comes into the room, and everything that comes with it. */
export function makeWater(U: Uniforms) {
  const group = new THREE.Group();
  const level = {
    foam: { value: 0 },
    jets: { value: 0 },
    bubbles: { value: 0 },
    snow: { value: 0 },
    shafts: { value: 0 },
    high: { value: 800 },
  };
  const roll = dice(99);

  // ---- the surface
  const sheet = new THREE.PlaneGeometry(6.2, 7.18, 70, 80).rotateX(-Math.PI / 2);
  const surface = new THREE.Mesh(
    sheet,
    new THREE.ShaderMaterial({
      name: "surface",
      uniforms: { ...U, uFoam: level.foam },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
${COMMON}
varying vec3 vPos;
void main() {
  vec3 p = position;
  p.y = uLevel + wave(p.xz);
  vPos = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`,
      fragmentShader: /* glsl */ `
${COMMON}
${REFLECT}
uniform float uFoam;
varying vec3 vPos;
void main() {
  vec3 V = normalize(cameraPosition - vPos);
  vec2 q = vPos.xz;
  float h = wave(q), e = .03;
  vec3 n = vec3(h - wave(q + vec2(e, 0.)), e, h - wave(q + vec2(0., e)));
  // small ripples on top of the waves
  float r0 = texture2D(uCaustics, q * .55 + uTime * .031).r, r1 = texture2D(uCaustics, q * .55 + vec2(.02, 0.) + uTime * .031).r, r2 = texture2D(uCaustics, q * .55 + vec2(0., .02) + uTime * .031).r;
  n.xz += (vec2(r0 - r1, r0 - r2)) * e * (.55 + uFoam * .8);
  n = normalize(n);
  bool below = dot(V, vec3(0., 1., 0.)) < 0.;
  if (below) n = -n;
  float nv = max(dot(n, V), 0.);
  // from underneath, everything beyond a narrow circle is a mirror
  float f = below ? .08 + .92 * smoothstep(.38, .60, 1. - nv * nv) : .02 + .98 * power(1. - nv, 5.);
  vec3 r = reflect(-V, n);
  vec3 c = reflection(vPos, r, .06) * f * (below ? vec3(.35, .72, .80) : vec3(1.));
  if (below) c += uDeep * f * 1.4;
  c += power(max(r0, 0.), 3.) * (uSea * .05 + uTree * .02) * (below ? 1.2 : .5);
  // foam, where it is still coming in
  vec2 swirl = vec2(soft(q * 1.7 + uTime * .3), soft(q * 1.7 - uTime * .26 + 5.)) - .5;
  float lace = texture2D(uCaustics, q * .9 + swirl * .35 + uTime * vec2(.06, -.045)).r * .7 + texture2D(uCaustics, q * 2.3 - swirl * .5 - uTime * vec2(.08, .05)).r * .5;
  float scum = soft(q * 2.3 + swirl * 2. + vec2(uTime * .5, -uTime * .37)) * .5 + clamp(lace, 0., 1.) * .62;
  vec2 edge = vec2(3.1 - abs(q.x), 3.6 - abs(q.y));
  float rim = exp(-min(edge.x, edge.y) * 5.);
  float foam = smoothstep(.72 - .36 * uFoam - .22 * rim * uFoam, .95 - .22 * uFoam, scum) * uFoam;
  vec3 light = uLamps * .20 + uTree * .05 + uSea * .09 + uDeep * .3;
  c = mix(c, vec3(.85, .95, 1.) * light, foam * .8);
  float a = max(below ? f : mix(.10, 1., f), foam * .8);
  gl_FragColor = throughWater(vec4(c, a), vPos);
}`,
    }),
  );
  surface.frustumCulled = false;
  surface.renderOrder = 19;
  group.add(surface);

  // ---- burst pipes
  const jetShape = new THREE.InstancedBufferGeometry();
  const tube = new THREE.CylinderGeometry(1, 1, 1, 12, 30, true);
  jetShape.index = tube.index;
  jetShape.setAttribute("position", tube.getAttribute("position"));
  jetShape.setAttribute("from", new THREE.InstancedBufferAttribute(new Float32Array(JETS.flat()), 4));
  const jets = new THREE.Mesh(
    jetShape,
    new THREE.ShaderMaterial({
      name: "jets",
      uniforms: { ...U, uJets: level.jets },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
${COMMON}
attribute vec4 from;
uniform float uJets;
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vQ;
void main() {
  float t = (.5 - position.y) * .86, a = atan(position.z, position.x), dir = -sign(from.x);
  vec3 p = from.xyz + vec3(dir * from.w * uJets * t, -4.9 * t * t, .12 * sin(uTime * 9. + from.z) * t);
  vec3 along = normalize(vec3(dir * from.w * uJets, -9.8 * t, 0.));
  vec3 side = vec3(0., 0., 1.), up = normalize(cross(side, along));
  float r = (.022 + .17 * t * t + .030 * sin(a * 3. + t * 30. - uTime * 40.) * t + .05 * (soft(vec2(a * 1.2, t * 7. - uTime * 9.)) - .4) * t) * (.4 + .6 * uJets);
  vNormal = side * cos(a) + up * sin(a);
  p += vNormal * r;
  vPos = p; vQ = vec2(a, t);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`,
      fragmentShader: /* glsl */ `
${COMMON}
uniform float uJets;
varying vec3 vPos;
varying vec3 vNormal;
varying vec2 vQ;
void main() {
  if (vPos.y < uLevel || vPos.y < .01) discard;
  float facing = abs(dot(normalize(vNormal), normalize(cameraPosition - vPos)));
  // strands of foam that tear while they fall, clear water in between
  float n = soft(vec2(vQ.x * 3.1, vQ.y * 6. - uTime * 8.)) * .5 + soft(vec2(vQ.x * 7., vQ.y * 13. - uTime * 15.)) * .3 + soft(vec2(vQ.x * 15., vQ.y * 34. - uTime * 31.)) * .2;
  float foam = smoothstep(.42 + .16 * vQ.y, .78, n);
  float a = (.10 + .80 * foam) * smoothstep(.0, .75, facing) * smoothstep(.02, .25, uJets);
  vec3 light = uLamps * .30 + uTree * .040 + uSea * .075 + movers(vPos, vec3(0., 1., 0.)) * .4 + .002;
  gl_FragColor = vec4(throughWater(vec3(.80, .93, 1.) * light * (.35 + 1.1 * foam), vPos), a);
}`,
    }),
  );
  jets.frustumCulled = false;
  jets.renderOrder = 21;
  group.add(jets);

  // ---- points: spray where the jets land, bubbles, snow
  const dots = (count: number, name: string, vertex: string, fragment: string, order: number, additive = true) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("chance", new THREE.BufferAttribute(new Float32Array(count * 4).map(() => roll()), 4));
    const m = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        name,
        uniforms: { ...U, uHigh: level.high, uJets: level.jets, uBubbles: level.bubbles, uSnow: level.snow },
        transparent: true,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        vertexShader: /* glsl */ `
${COMMON}
attribute vec4 chance;
uniform float uHigh, uJets, uBubbles, uSnow;
varying float vA;
varying float vNear;
varying vec3 vPos;
void main() {
  ${vertex}
}`,
        fragmentShader: /* glsl */ `
${COMMON}
varying float vA;
varying float vNear;
varying vec3 vPos;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.;
  float r = length(q);
  if (r > 1.) discard;
  ${fragment}
}`,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = order;
    group.add(m);
    return m;
  };
  const place = /* glsl */ `
  vPos = p;
  vec4 e = viewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * e;
  float px = size * uHigh * projectionMatrix[1][1] * .5 / max(-e.z, .05);
  gl_PointSize = clamp(px, 1.5, 90.);
  vNear = smoothstep(.12, .5, -e.z);
  vA *= min(px / 1.5, 1.);`;

  const spray = dots(
    520,
    "spray",
    /* glsl */ `
  int j = int(chance.w * 3.);
  vec3 from = j == 0 ? vec3(-2.8, 0., 1.75) : j == 1 ? vec3(2.8, 1.8, 1.6) : vec3(-2.8, 1.85, 1.45);
  float t = fract(chance.x + uTime * 1.5) , surf = max(uLevel, 0.);
  float fall = sqrt(max(2.6 - surf, 0.) / 4.9);
  vec3 p = vec3(from.x - sign(from.x) * from.z * uJets * fall, surf, from.y);
  float a = chance.y * 6.283;
  vec2 v = vec2(cos(a), sin(a)) * (.25 + 1.0 * chance.z);
  float size = .008 + .016 * fract(chance.z * 7.);
  if (fract(chance.w * 37.) < .55) {
    // drops that come down next to the jet
    float s = t * fall;
    p = vec3(from.x, 2.6 - 4.9 * s * s, from.y) + vec3(-sign(from.x) * from.z * uJets * s * (.85 + .3 * chance.z), 0., 0.) + vec3(v.x, .4 * v.y, v.y) * s * .30;
    vA = uJets * step(surf, p.y) * step(uLevel, 2.45) * .7;
    size *= .8;
  } else {
    p += vec3(v.x * t * .7, (1.9 * (.4 + chance.z) * t - 3.6 * t * t), v.y * t * .7);
    vA = uJets * (1. - t) * step(surf, p.y) * step(uLevel, 2.45) * .8;
  }
  ${place}`,
    `gl_FragColor = glowThroughWater(vec3(.8, .93, 1.) * (uLamps * .3 + uTree * .06 + uSea * .12) * vA * (1. - r * r), vPos);`,
    22,
  );

  const bubbles = dots(
    420,
    "bubbles",
    /* glsl */ `
  // most of them in columns: from the stove, the diver's helmet, the bed, the floor
  float col = chance.x * 7.;
  vec2 at = col < 1.4 ? vec2(2.12, -.28) : col < 2.3 ? vec2(-2.25, -2.68) : col < 3. ? vec2(-1.75, -.3) : col < 3.6 ? vec2(1.75, .55) : vec2((fract(col * 3.7) - .5) * 5.4, (fract(col * 9.1) - .5) * 6.4);
  float low = col < 1.4 ? .35 : col < 2.3 ? 1.75 : col < 3. ? .7 : .05;
  float wide = col < 3.6 ? .10 : .25, high = max(uLevel - low, .01);
  float speed = .55 + .55 * chance.z;
  float y = mod(chance.y * 4. + uTime * speed, 4.);
  float a = chance.w * 6.283;
  vec3 p = vec3(at.x + cos(a) * wide * (.5 + y * .35) + .035 * sin(uTime * 5. + a * 3. + y * 6.), low + y, at.y + sin(a) * wide * (.5 + y * .35) + .035 * cos(uTime * 4. + a + y * 7.));
  float size = (.007 + .024 * power(fract(chance.w * 11.), 4.)) * (.7 + .15 * y);
  vA = step(fract(chance.y * 13.), uBubbles) * smoothstep(0., .08, high - y) * smoothstep(0., .15, y);
  ${place}`,
    /* glsl */ `
  float ring = smoothstep(.62, .92, r) * smoothstep(1., .92, r);
  float glint = smoothstep(.22, .05, length(q - vec2(-.35, -.42))) + .5 * smoothstep(.3, .1, length(q - vec2(.4, .45)));
  vec3 light = uDeep * 2.2 + uSea * .16 + uTree * .05 + movers(vPos, normalize(cameraPosition - vPos)) * .6;
  gl_FragColor = glowThroughWater(light * (ring * .9 + glint * 1.4 + .05) * vA * vNear, vPos);`,
    23,
  );

  const snow = dots(
    900,
    "snow indoors",
    /* glsl */ `
  vec3 p = vec3((chance.x - .5) * 6., 0., (chance.z - .5) * 7.);
  float top = min(uLevel, 3.7);
  p.y = mod(chance.y * 4. - uTime * (.10 + .10 * chance.w), 4.);
  p.x += .16 * sin(uTime * .5 + chance.w * 40.) + .06 * sin(uTime * 1.7 + chance.y * 30.);
  p.z += .16 * cos(uTime * .4 + chance.x * 30.);
  float size = .010 + .016 * power(fract(chance.w * 9.), 2.);
  vA = uSnow * smoothstep(0., .1, top - p.y) * smoothstep(0., .12, p.y);
  ${place}`,
    `vec3 light = uDeep * 1.6 + uSea * .20 + uTree * .10 + movers(vPos, normalize(cameraPosition - vPos)) * .9;
  gl_FragColor = glowThroughWater(light * 1.5 * vA * vNear * power(1. - r, 1.4), vPos);`,
    23,
  );

  // ---- beams of sea light through the window
  const beams = new THREE.InstancedBufferGeometry();
  const strip = new THREE.PlaneGeometry(1, 1, 1, 12);
  beams.index = strip.index;
  beams.setAttribute("position", strip.getAttribute("position"));
  const N = 22;
  beams.setAttribute(
    "beam",
    new THREE.InstancedBufferAttribute(
      new Float32Array(
        Array.from({ length: N }, () => {
          const a = roll() * Math.PI * 2;
          const r = 1.35 * Math.sqrt(roll());
          return [r * Math.cos(a), 1.9 + r * Math.sin(a), roll(), roll()];
        }).flat(),
      ),
      4,
    ),
  );
  const shafts = new THREE.Mesh(
    beams,
    new THREE.ShaderMaterial({
      name: "beams",
      uniforms: { ...U, uShafts: level.shafts },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
${COMMON}
attribute vec4 beam;
varying vec2 vQ;
varying float vS;
varying vec3 vPos;
void main() {
  vec3 dir = normalize(vec3(-.16 + .10 * sin(uTime * .11 + beam.z * 6.), -.40, 1.));
  float t = position.y + .5;
  vec3 at = vec3(beam.xy, -3.5) + dir * t * 5.2;
  vec3 side = normalize(cross(dir, cameraPosition - at));
  vPos = at + side * position.x * (.16 + .42 * beam.w) * (1. + t * .8);
  vQ = vec2(position.x * 2., t); vS = beam.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`,
      fragmentShader: /* glsl */ `
${COMMON}
uniform float uShafts;
varying vec2 vQ;
varying float vS;
varying vec3 vPos;
void main() {
  float flick = .35 + .65 * power(.5 + .5 * sin(uTime * (.35 + .5 * vS) + vS * 40.), 2.);
  float a = power(1. - abs(vQ.x), 1.6) * smoothstep(0., .1, vQ.y) * power(1. - vQ.y, 1.3) * flick;
  a *= smoothstep(.3, 1.2, distance(vPos, cameraPosition));
  a *= smoothstep(0., .25, vPos.y) * smoothstep(3.1, 2.7, abs(vPos.x));
  gl_FragColor = glowThroughWater(uSea * .055 * a * uShafts, vPos);
}`,
    }),
  );
  shafts.frustumCulled = false;
  shafts.renderOrder = 24;
  group.add(shafts);

  return {
    group,
    level,
    /** Draws only what is there. */
    update(height: number) {
      const wet = U.uLevel.value > -0.05;
      level.high.value = height;
      surface.visible = wet;
      jets.visible = spray.visible = level.jets.value > 0.01;
      bubbles.visible = wet && level.bubbles.value > 0.01;
      snow.visible = wet && level.snow.value > 0.01;
      shafts.visible = level.shafts.value > 0.01;
    },
  };
}

/** A big bubble of air, for guests who would rather not be woken. */
export function makeBubble(U: Uniforms) {
  const wobble = { value: 1 };
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 32),
    new THREE.ShaderMaterial({
      name: "bubble",
      uniforms: { ...U, uWobble: wobble },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
${COMMON}
uniform float uWobble;
varying vec3 vPos;
varying vec3 vNormal;
void main() {
  vec3 p = position;
  float w = sin(p.y * 4. + uTime * 2.6) * .016 + sin(p.x * 5. - uTime * 3.1) * .012 + sin(p.z * 4. + uTime * 1.9) * .012;
  p *= 1. + w * uWobble;
  p.y *= 1. - .05 * uWobble;
  vec4 at = modelMatrix * vec4(p, 1.);
  vPos = at.xyz;
  vNormal = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * at;
}`,
      fragmentShader: /* glsl */ `
${COMMON}
${REFLECT}
varying vec3 vPos;
varying vec3 vNormal;
void main() {
  vec3 V = normalize(cameraPosition - vPos), n = normalize(vNormal);
  float nv = max(dot(n, V), 0.);
  float f = .03 + .97 * power(1. - nv, 3.2);
  vec3 film = .5 + .5 * cos(6.283 * (vec3(.0, .33, .67) + nv * 1.7 + vPos.y * .9 + .1 * sin(uTime + vPos.x * 5.)));
  vec3 c = reflection(vPos, reflect(-V, n), .05) * f * 1.2;
  c += film * f * (uDeep * 1.6 + uSea * .09 + uTree * .04 + movers(vPos, n) * .3);
  // two soft highlights
  vec3 h = normalize(vec3(-.4, .75, .55)), g = normalize(vec3(.5, -.6, .4));
  c += (power(max(dot(n, h), 0.), 60.) * 1.4 + power(max(dot(n, g), 0.), 30.) * .25) * (uSea * .5 + uTree * .3 + uDeep);
  gl_FragColor = throughWater(vec4(c, f * .55), vPos);
}`,
    }),
  );
  mesh.renderOrder = 25;
  mesh.visible = false;
  return { mesh, wobble };
}
