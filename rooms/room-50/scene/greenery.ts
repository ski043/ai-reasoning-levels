import * as THREE from "three";
import { v3, type Assets } from "./assets";
import { COMMON, REFLECT } from "./glsl";
import type { Uniforms } from "./light";

/** Fir twigs, glass balls and fairy lights: a few shapes, drawn thousands of times. */
export function makeGreenery(assets: Assets, U: Uniforms, share: number) {
  const { doc, bin } = assets;
  const group = new THREE.Group();
  const swap = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);

  // ---- twigs
  const material = new THREE.ShaderMaterial({
    name: "needles",
    uniforms: U,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
${COMMON}
attribute float kind;
attribute vec4 light;
attribute vec4 light2;          // sea, fire, how far out on the branch, chance
uniform float uSway;
varying vec3 vPos;
varying vec3 vLit;
varying vec3 vTint;
varying float vEdge;
uniform float uLightScale;
void main() {
  vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.);
  vec3 n = normalize(mat3(instanceMatrix) * normal);
  float hold = uSway * (.4 + .6 * light2.z);
  float t = position.z / .17;
  p.x += hold * (.055 * sin(uTime * .9 + p.y * 1.7) + .02 * sin(uTime * 2.1 + p.z * 5.) + t * .02 * sin(uTime * 3.1 + light2.w * 40.));
  p.z += hold * .045 * cos(uTime * .7 + p.y * 1.3);
  vPos = p.xyz;
  vec3 a = light.rgb * light.rgb;
  float tree = light.a * light.a, sea = light2.x * light2.x, fire = light2.y * light2.y;
  vec3 l = (a * uLamps + tree * uTree + sea * uSea + fire * uFire) * uLightScale;
  float up = .72 + .42 * n.y;
  vLit = l * up * (.45 + .75 * light2.z);
  float wood = step(kind, -.5), tip = max(kind, 0.);
  vec3 green = mix(vec3(.020, .062, .034), vec3(.045, .105, .040), light2.w);
  green = mix(green * .75, green * 1.7 + vec3(.012, .02, .012), tip * .55 + t * .35);
  vTint = mix(green, vec3(.060, .034, .018), wood);
  vEdge = tip;
  gl_Position = projectionMatrix * viewMatrix * p;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
varying vec3 vPos;
varying vec3 vLit;
varying vec3 vTint;
varying float vEdge;
void main() {
  vec3 l = vLit;
  if (uLevel > 0.) {
    float deep = uLevel + wave(vPos.xz) - vPos.y;
    if (deep > 0.) l = l * exp(-deep * uAbsorb * .7) + uDeep * .6 + caustic(vPos) * (uSea * .12 + uDeep * 1.5) * exp(-deep * .2);
  }
  l += movers(vPos, normalize(cameraPosition - vPos)) * .8;
  vec3 c = vTint * l * 1.35 + l * .012 * vEdge;
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`,
  });
  const shapes = Object.fromEntries(
    Object.entries(doc.twigShapes).map(([name, s]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(bin, s.position, s.count * 3), 3));
      g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(bin, s.normal, s.count * 3), 3));
      g.setAttribute("kind", new THREE.BufferAttribute(new Float32Array(bin, s.kind, s.count), 1));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, s.index[0], s.index[1]), 1));
      return [name, g];
    }),
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const at = new THREE.Vector3();
  const size = new THREE.Vector3();
  const twigs: { mesh: THREE.InstancedMesh; full: number }[] = [];
  for (const [where, t] of Object.entries(doc.twigs)) {
    // the garlands run along both walls: two halves, so that the one behind you is not drawn
    const rows = new Float32Array(bin, t.place, t.count * 8);
    const light = new Uint8Array(bin, t.light, t.count * 8);
    for (const side of where === "garland" ? [-1, 1] : [0]) {
      const pick: number[] = [];
      for (let i = 0; i < t.count; i++) if (!side || Math.sign(rows[i * 8]) === side) pick.push(i);
      const g = shapes[where === "tree" ? "full" : "light"].clone();
      const mesh = new THREE.InstancedMesh(g, material, pick.length);
      const l = new Uint8Array(pick.length * 8);
      pick.forEach((i, k) => {
        const r = rows.subarray(i * 8, i * 8 + 8);
        m.compose(at.set(r[0], r[1], r[2]), q.set(r[4], r[5], r[6], r[7]), size.setScalar(r[3])).premultiply(swap);
        mesh.setMatrixAt(k, m);
        l.set(light.subarray(i * 8, i * 8 + 8), k * 8);
      });
      const both = new THREE.InstancedInterleavedBuffer(l, 8);
      g.setAttribute("light", new THREE.InterleavedBufferAttribute(both, 4, 0, true));
      g.setAttribute("light2", new THREE.InterleavedBufferAttribute(both, 4, 4, true));
      mesh.computeBoundingSphere();
      mesh.count = Math.round(pick.length * share);
      mesh.name = "needles";
      group.add(mesh);
      twigs.push({ mesh, full: pick.length });
    }
  }

  // ---- glass balls
  const b = doc.balls;
  const place = new Float32Array(bin, b.place, b.count * 5);
  const colours = b.colours.map((c) => new THREE.Color(c));
  const ball = new THREE.SphereGeometry(1, 28, 18);
  const balls = new THREE.InstancedMesh(
    ball,
    new THREE.ShaderMaterial({
      name: "glass balls",
      uniforms: U,
      vertexShader: /* glsl */ `
${COMMON}
attribute vec4 light;
attribute vec4 light2;
attribute vec3 tint;
uniform float uLightScale;
uniform float uSway;
varying vec3 vPos; varying vec3 vNormal; varying vec3 vLit; varying vec3 vTint;
void main() {
  vec4 p = instanceMatrix * vec4(position, 1.);
  vec2 q = p.xz - vec2(2.15, -2.38);
  float hold = smoothstep(1.25, .85, length(q)) * smoothstep(.35, 2.6, p.y) * uSway;
  p.x += hold * .055 * sin(uTime * .9 + p.y * 1.7) + hold * .02 * sin(uTime * 2.1 + p.z * 5.);
  p.z += hold * .045 * cos(uTime * .7 + p.y * 1.3);
  vPos = p.xyz; vNormal = normal; vTint = tint;
  vLit = (light.rgb * light.rgb * uLamps + light.a * light.a * uTree + light2.x * light2.x * uSea + light2.y * light2.y * uFire) * uLightScale;
  gl_Position = projectionMatrix * viewMatrix * p;
}`,
      fragmentShader: /* glsl */ `
${COMMON}
${REFLECT}
varying vec3 vPos; varying vec3 vNormal; varying vec3 vLit; varying vec3 vTint;
void main() {
  vec3 V = normalize(cameraPosition - vPos), n = normalize(vNormal);
  float nv = max(dot(n, V), 0.), f = .06 + .94 * power(1. - nv, 5.);
  vec3 r = reflection(vPos, reflect(-V, n), .10);
  // mercury glass: a coloured mirror under a clear coat
  vec3 c = vTint * vLit * .35 + r * mix(vTint * 1.5, vec3(1.), f) * .85;
  c += movers(vPos, n) * vTint;
  if (uLevel > 0. && vPos.y < uLevel) c += vTint * (uDeep * .5 + caustic(vPos) * uDeep);
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`,
    }),
    b.count,
  );
  const tint = new Float32Array(b.count * 3);
  for (let i = 0; i < b.count; i++) {
    const [x, y, z, r, c] = place.subarray(i * 5, i * 5 + 5);
    balls.setMatrixAt(i, m.makeScale(r, r, r).setPosition(v3([x, y, z])));
    colours[c].toArray(tint, i * 3);
  }
  ball.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 3));
  const both = new THREE.InstancedInterleavedBuffer(new Uint8Array(bin, b.light, b.count * 8), 8);
  ball.setAttribute("light", new THREE.InterleavedBufferAttribute(both, 4, 0, true));
  ball.setAttribute("light2", new THREE.InterleavedBufferAttribute(both, 4, 4, true));
  balls.computeBoundingSphere();
  group.add(balls);

  // ---- fairy lights: a small bulb and a soft glow around it
  const bulbs = doc.bulbs;
  const spots = new Float32Array(bulbs.length * 4);
  bulbs.forEach((s, i) => {
    v3(s).toArray(spots, i * 4);
    spots[i * 4 + 3] = s[3];
  });
  const lightLevel = { value: 1 };
  const colourShift = { value: 0 };
  const head = /* glsl */ `
${COMMON}
attribute vec4 spot;
uniform float uBulbs;
uniform float uMagic;
uniform float uSway;
varying vec3 vGlow;
varying vec3 vPos;
vec3 bulb(out vec3 at) {
  at = spot.xyz;
  vec2 q = at.xz - vec2(2.15, -2.38);
  float hold = smoothstep(1.25, .85, length(q)) * smoothstep(.35, 2.6, at.y) * uSway;
  at.x += hold * .055 * sin(uTime * .9 + at.y * 1.7) + hold * .02 * sin(uTime * 2.1 + at.z * 5.);
  at.z += hold * .045 * cos(uTime * .7 + at.y * 1.3);
  float id = hash(spot.xz * 7.1 + spot.y);
  float breathe = .80 + .20 * sin(uTime * (.8 + id * 1.4) + id * 30.);
  float drop = step(.985, fract(id * 7. + uTime * (.03 + id * .02)));
  vec3 warm = vec3(1., .52, .17);
  vec3 cold = .5 + .5 * cos(6.283 * (vec3(.0, .33, .60) + id + uTime * .15));
  return mix(warm, cold, uMagic) * breathe * (1. - drop * .7) * uBulbs;
}`;
  const shared = { ...U, uBulbs: lightLevel, uMagic: colourShift };
  const bulbShape = new THREE.InstancedBufferGeometry();
  const small = new THREE.SphereGeometry(0.0088, 8, 6);
  bulbShape.index = small.index;
  bulbShape.setAttribute("position", small.getAttribute("position"));
  bulbShape.setAttribute("spot", new THREE.InstancedBufferAttribute(spots, 4));
  const bulbMesh = new THREE.Mesh(
    bulbShape,
    new THREE.ShaderMaterial({
      name: "bulbs",
      uniforms: shared,
      vertexShader: `${head}
void main() { vec3 at; vGlow = bulb(at); vPos = at + position; gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.); }`,
      fragmentShader: `${COMMON} varying vec3 vGlow; varying vec3 vPos;
void main() { gl_FragColor = vec4(throughWater(vGlow * 11. + .04, vPos), 1.); }`,
    }),
  );
  const haloShape = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2);
  haloShape.index = quad.index;
  haloShape.setAttribute("position", quad.getAttribute("position"));
  haloShape.setAttribute("spot", bulbShape.getAttribute("spot"));
  const halos = new THREE.Mesh(
    haloShape,
    new THREE.ShaderMaterial({
      name: "halos",
      uniforms: shared,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `${head}
varying vec2 vQ;
void main() {
  vec3 at; vGlow = bulb(at); vPos = at; vQ = position.xy;
  vec4 e = viewMatrix * vec4(at, 1.);
  e.xyz += normalize(-e.xyz) * .03;
  e.xy += position.xy * (.062 + .010 * -e.z);
  gl_Position = projectionMatrix * e;
}`,
      fragmentShader: `${COMMON} varying vec3 vGlow; varying vec3 vPos; varying vec2 vQ;
void main() {
  float r = length(vQ);
  if (r > 1.) discard;
  float g = power(1. - r, 3.) * .22 + power(1. - r, 9.) * .5;
  gl_FragColor = glowThroughWater(vGlow * g, vPos);
}`,
    }),
  );
  for (const o of [bulbMesh, halos]) {
    o.frustumCulled = false;
    group.add(o);
  }
  halos.renderOrder = 20;

  return {
    group,
    bulbs: lightLevel,
    magic: colourShift,
    /** Draws only some of the twigs, for computers that need it. */
    thin(part: number) {
      for (const t of twigs) t.mesh.count = Math.round(t.full * part);
    },
  };
}
