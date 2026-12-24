import * as THREE from "three";
import { v3, type Doc } from "./assets";
import { COMMON, REFLECT } from "./glsl";
import type { Uniforms } from "./light";

const VERTEX = (move = "") => /* glsl */ `
${COMMON}
varying vec3 vPos;
varying vec3 vLocal;
varying vec3 vNormal;
void main() {
  vec3 p = position;
  vLocal = p;
  ${move}
  vec4 w = modelMatrix * vec4(p, 1.);
  vPos = w.xyz;
  vNormal = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const HEAD = /* glsl */ `
${COMMON}
${REFLECT}
varying vec3 vPos;
varying vec3 vLocal;
varying vec3 vNormal;
vec3 ambient() { return uLamps * .10 + uTree * .020 + uSea * .030 + uDeep * step(vPos.y, uLevel) * 1.2; }
`;

/** Opal glass globes on the walls. */
export function globeMaterial(U: Uniforms) {
  return new THREE.ShaderMaterial({
    name: "globe",
    uniforms: U,
    vertexShader: VERTEX(),
    fragmentShader: /* glsl */ `${HEAD}
void main() {
  vec3 V = normalize(cameraPosition - vPos), n = normalize(vNormal);
  float nv = max(dot(n, V), 0.);
  float f = .04 + .96 * power(1. - nv, 5.);
  vec3 c = vec3(1., .70, .40) * uLamps * (1.3 + 4.6 * power(nv, 1.5));
  c += vec3(.80, .78, .74) * ambient() + reflection(vPos, reflect(-V, n), .12) * f;
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`,
  });
}

/** The chandelier: a bell of pearly glass, strings of beads, four frilled arms. */
export function jellyMaterial(U: Uniforms, beads: boolean) {
  return new THREE.ShaderMaterial({
    name: beads ? "jelly beads" : "jelly bell",
    uniforms: U,
    side: THREE.DoubleSide,
    vertexShader: VERTEX("p = jelly(p);"),
    fragmentShader: /* glsl */ `${HEAD}
void main() {
  vec3 V = normalize(cameraPosition - vPos), n = normalize(vNormal);
  float facing = dot(n, V);
  if (facing < 0.) n = -n;
  float nv = abs(facing), a = atan(vLocal.z, vLocal.x);
  float up = clamp(vLocal.y / .30, 0., 1.), down = max(-vLocal.y, 0.);
  float f = .05 + .95 * power(1. - nv, 4.);
  // its own light, once it is awake: waves of blue and rose that run from the crown to the tips
  float run = .5 + .5 * sin(uTime * 3.2 + vLocal.y * 9. + a * 1.);
  vec3 own = mix(vec3(.10, .55, 1.), vec3(1., .30, .62), .5 + .5 * sin(vLocal.y * 7. - uTime * 1.3 + a));
  ${
    beads
      ? /* glsl */ `
  float id = hash(floor(vLocal.xz * 60.) + floor(vLocal.y * 48.));
  float shine = exp(-down * 3.2);
  vec3 c = vec3(1., .69, .38) * uLamps * (.35 + 2.3 * shine * (.55 + .45 * nv)) * (.75 + .5 * id);
  c += uAlive * own * (.5 + 3.4 * power(run, 3.)) * (.6 + .6 * nv);
  c += vec3(.75, .74, .78) * ambient() * 1.2 + reflection(vPos, reflect(-V, n), .08) * (f + .06);`
      : /* glsl */ `
  // four horseshoes shimmer through the crown, as on every moon jelly
  float r = length(vLocal.xz) / .36, shoes = 0.;
  vec2 q = vLocal.xz / .36;
  for (int i = 0; i < 4; i++) {
    float b = float(i) * 1.5708 + .4;
    vec2 m = vec2(cos(b), sin(b)), d = q - m * .34;
    shoes = max(shoes, smoothstep(.075, .02, abs(length(d) - .15)) * smoothstep(-.3, .4, .5 - dot(normalize(d + 1e-4), m)));
  }
  shoes *= step(.02, vLocal.y);
  float veins = power(.5 + .5 * cos(a * 32.), 6.) * smoothstep(.55, .95, r);
  bool inside = facing < 0.;
  // the bulb hangs at the level of the hem, so the glass is brightest there
  float near = exp(-up * 1.9);
  vec3 c = mix(vec3(1., .44, .26), vec3(1., .72, .43), near) * uLamps * (inside ? 3.0 + 2.2 * nv : (.42 + 1.75 * near) * (.62 + .5 * nv));
  c *= 1. - .30 * shoes - .22 * veins;
  c += uLamps * vec3(.95, .62, .80) * .55 * power(1. - nv, 2.);
  c += uAlive * own * (.35 + .9 * near + 1.6 * veins + 1.5 * shoes) * (.55 + .9 * run) * (.8 + .9 * power(1. - nv, 1.5));
  // pearl: the colour depends on where you look from
  vec3 pearl = .5 + .5 * cos(6.283 * (vec3(.0, .33, .67) + nv * 1.3 + up * .4));
  c += (vec3(.62, .60, .66) + .22 * pearl) * ambient() * 1.1 + reflection(vPos, reflect(-V, n), .10) * f * mix(vec3(1.), pearl * 1.5, .35);`
  }
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`,
  });
}

/** Clear glass that you mostly see by what it mirrors. */
export function glassMaterial(U: Uniforms, tint = "vec3(.55, .85, .72)", body = 0.1) {
  return new THREE.ShaderMaterial({
    name: "clear glass",
    uniforms: U,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: VERTEX(),
    fragmentShader: /* glsl */ `${HEAD}
void main() {
  vec3 V = normalize(cameraPosition - vPos), n = normalize(vNormal);
  if (dot(n, V) < 0.) n = -n;
  float nv = max(dot(n, V), 0.), f = .05 + .95 * power(1. - nv, 4.);
  vec3 c = reflection(vPos, reflect(-V, n), .05) * f;
  float a = ${body.toFixed(2)} + .55 * power(1. - nv, 2.5);
  c += ${tint} * ambient() * a;
  gl_FragColor = throughWater(vec4(c, a), vPos);
}`,
  });
}

/** Somebody lives in the diver's helmet. The glass is painted: darkness, and now and then two eyes. */
export function lodger(U: Uniforms, anchor: Doc["anchors"]["visor"]) {
  const uniforms = { ...U, uAwake: { value: 0 }, uBlink: { value: 0 }, uGaze: { value: new THREE.Vector2() } };
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(anchor.r, 40),
    new THREE.ShaderMaterial({
      name: "visor",
      uniforms,
      vertexShader: /* glsl */ `
varying vec3 vPos; varying vec3 vN; varying vec3 vT; varying vec3 vB; varying vec2 vQ;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.);
  vPos = w.xyz; vQ = position.xy;
  vT = normalize(modelMatrix[0].xyz); vB = normalize(modelMatrix[1].xyz); vN = normalize(modelMatrix[2].xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
      fragmentShader: /* glsl */ `
${COMMON}
${REFLECT}
uniform float uAwake;
uniform float uBlink;
uniform vec2 uGaze;
varying vec3 vPos; varying vec3 vN; varying vec3 vT; varying vec3 vB; varying vec2 vQ;
void main() {
  vec3 V = normalize(cameraPosition - vPos);
  // look a hand's breadth into the helmet
  vec3 d = vec3(dot(-V, vT), dot(-V, vB), dot(-V, vN));
  vec2 q = vQ + d.xy / max(-d.z, .2) * .05;
  q.y += .10 * (1. - uAwake);
  vec3 light = uLamps * .16 + uTree * .035 + uSea * .06;
  vec3 c = vec3(.012, .016, .018) * light * 3.;
  // a round brow
  float head = smoothstep(.066, .058, length((q - vec2(0., -.022)) * vec2(.95, 1.)));
  float spots = smoothstep(.55, .75, hash(floor(q * 260.)));
  c = mix(c, vec3(.56, .16, .08) * (1. - .35 * spots) * light * (.55 + 9. * max(q.y + .03, 0.)), head * step(.01, uAwake));
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1. : 1.;
    vec2 e = q - vec2(s * .026, .004);
    float ball = smoothstep(.0175, .0160, length(e));
    float open = 1. - uBlink;
    float lid = smoothstep(.0012, -.0012, abs(e.y) - .0155 * open - .0002);
    vec2 g = e - uGaze * .006;
    float iris = smoothstep(.0128, .0115, length(g));
    float slit = smoothstep(.0012, -.0004, max(abs(g.x) - .0085, abs(g.y) - .0026 - .0012 * cos(g.x * 260.)));
    vec3 eye = mix(vec3(.93, .86, .70), vec3(.92, .55, .10), iris) * (light * 1.6 + .03);
    eye = mix(eye, vec3(.004), slit);
    eye += smoothstep(.0032, .0018, length(e - vec2(.005, .006))) * (light * 2. + .1);
    vec3 skin = vec3(.62, .20, .10) * light;
    c = mix(c, mix(skin, eye, lid), ball * step(.01, uAwake));
  }
  float nv = max(dot(vN, V), 0.), f = .05 + .95 * power(1. - nv, 4.);
  c += reflection(vPos, reflect(-V, vN), .05) * f;
  c += uSea * .05 * smoothstep(.02, .0, abs(vQ.x + vQ.y * .6 + .03)) * .25;
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`,
    }),
  );
  const out = v3(anchor.out);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.makeBasis(v3(anchor.right), v3(anchor.up), out).setPosition(v3(anchor.at).addScaledVector(out, 0.001));
  mesh.matrixWorldNeedsUpdate = true;
  const local = new THREE.Vector3();
  let peek = 0;
  let nextBlink = 2;
  return {
    mesh,
    /** The lodger comes up when somebody stands near, and ducks when the light changes. */
    update(dt: number, time: number, guest: THREE.Vector3, shy: number) {
      const near = guest.distanceTo(v3(anchor.at)) < 2.3 && shy < 0.1;
      peek += ((near ? 1 : 0) - peek) * (1 - Math.exp(-dt * (near ? 1.6 : 7)));
      uniforms.uAwake.value = peek;
      local.copy(guest).applyMatrix4(mesh.matrix.clone().invert());
      uniforms.uGaze.value.set(THREE.MathUtils.clamp(local.x / 1.2, -1, 1), THREE.MathUtils.clamp(local.y / 1.2, -1, 1));
      if (time > nextBlink + 0.16) nextBlink = time + 1.5 + 4 * Math.abs(Math.sin(time * 7.7));
      const b = (time - nextBlink) / 0.16;
      uniforms.uBlink.value = b > 0 && b < 1 ? Math.sin(b * Math.PI) : 0;
    },
    get peeking() {
      return peek > 0.5;
    },
  };
}

/**
 * What can be seen through the porthole in the lift door: the cabin, or the shaft when the lift is away.
 * There is no geometry behind the glass. The shader follows each ray into a box and works out what it would hit.
 */
export function makeShaft(U: Uniforms) {
  const car = { value: 0 };
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.137, 40).rotateY(Math.PI),
    new THREE.ShaderMaterial({
      name: "shaft",
      uniforms: { ...U, uCar: car },
      vertexShader: VERTEX(),
      fragmentShader: /* glsl */ `${HEAD}
uniform float uCar;   // metres between the cabin and us
const vec3 WARM = vec3(1., .66, .34);
void main() {
  vec3 d = normalize(vPos - cameraPosition), p = vPos;
  float back = 5.05, side = .66;
  float tx = (sign(d.x) * side - p.x) / (abs(d.x) < 1e-4 ? 1e-4 : d.x), tz = (back - p.z) / max(d.z, 1e-3), t = min(tx, tz);
  float low = uCar, high = uCar + 2.3;
  bool home = p.y > low && p.y < high;
  vec3 c;
  // the floor and the ceiling of the cabin, from inside or from outside
  float ty = d.y > 0. ? ((home ? high : low) - p.y) / d.y : ((home ? low : high) - p.y) / min(d.y, -1e-4);
  bool flat_ = ty > 0. && ty < t && (home || (d.y > 0. ? p.y < low : p.y > high));
  if (flat_) t = ty;
  vec3 h = p + d * t;
  float u = tx < tz ? h.z : h.x;
  bool inside = home || (flat_ == false && h.y > low && h.y < high);
  if (inside) {
    float y = h.y - low;
    float grain = soft(vec2(u * 34., y * 3.)) * .5 + soft(vec2(u * 90., y * 7.)) * .5;
    float panel = abs(fract(u * 1.9 + .5) - .5), edge = smoothstep(.03, .05, panel) * smoothstep(.0, .02, abs(y - 1.02)) * smoothstep(.0, .02, abs(y - .2));
    c = mix(vec3(.05, .018, .007), vec3(.24, .095, .035), grain) * (.35 + .65 * edge);
    if (y > 1.06) c = mix(vec3(.080, .010, .012), vec3(.115, .018, .014), grain) * (.7 + .3 * step(.5, fract(u * 9.)));      // striped silk above the panels
    float rail = smoothstep(.022, .012, abs(y - .94));
    c = mix(c, vec3(.75, .47, .17) * (.35 + .9 * smoothstep(.02, -.012, abs(y - .947) - .004)), rail);
    if (flat_) c = d.y < 0. ? vec3(.16, .02, .025) : vec3(2.6, 1.9, 1.1);
    float lit = .55 + 1.5 / (1. + 1.6 * dot(h - vec3(0., high - .15, 4.35), h - vec3(0., high - .15, 4.35)));
    c *= WARM * lit * 1.9;
    // a small lamp on the back wall, where a mirror would only show the guest how tired they are
    vec2 q = vec2(h.x, y - 1.86);
    float wall = step(tz, tx) * (flat_ ? 0. : 1.);
    c += WARM * wall * (.55 * exp(-dot(q, q) * 26.) + 5. * smoothstep(.052, .040, length(q * vec2(1., .8))));
    c = mix(c, vec3(.55, .33, .12), wall * smoothstep(.012, .006, abs(q.x)) * step(q.y, -.04) * step(-.17, q.y));
  } else {
    // steel, bolts and a lamp every few metres
    float beam = smoothstep(.09, .07, abs(mod(h.y, 1.3) - .65)), rib = smoothstep(.06, .045, abs(abs(u - (tx < tz ? 4.3 : 0.)) - .42));
    float bolt = beam * smoothstep(.022, .014, length(vec2(mod(u, .16) - .08, mod(h.y, 1.3) - .65)));
    c = vec3(.030, .040, .040) * (.6 + .5 * soft(vec2(u * 6., h.y * 2.))) * (1. + .9 * max(beam, rib) + 1.6 * bolt);
    float far = mod(h.y - .5, 3.9) - 1.95;
    c *= .25 + 5.5 * vec3(1., .62, .30) / (1. + 7. * far * far + 5. * (h.x - .45) * (h.x - .45));
    // what the cabin throws down the shaft
    float gap = h.y < low ? low - h.y : h.y - high;
    c += c * WARM * 26. * exp(-gap * 1.5);
    if (flat_) c = vec3(.02, .022, .022) + WARM * 1.2 * smoothstep(.16, .1, length(h.xz - vec2(0., 4.35)));
    // two ropes, which only move when the lift does
    float tr = (4.35 - p.z) / max(d.z, 1e-3);
    if (tr < t) {
      vec3 r = p + d * tr;
      float rope = smoothstep(.013, .009, abs(abs(r.x) - .055));
      c = mix(c, vec3(.075, .066, .052) * (.5 + .7 * step(.5, fract((r.y - uCar) * 9. + r.x * 22.))) * (1. + 20. * exp(-max(low - r.y, 0.) * 1.5)), r.y < low ? 0. : rope);
    }
  }
  vec3 n = vec3(0., 0., -1.);
  float f = .04 + .96 * power(1. - max(dot(n, -d), 0.), 5.);
  c = c * (1. - f) + reflection(vPos, reflect(d, n), .04) * f;
  c *= .55 + .45 * smoothstep(.137, .11, length(vLocal.xy));
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`,
    }),
  );
  mesh.position.set(0, 1.66, 3.628);
  return { mesh, car };
}
