import * as THREE from "three";
import { v3, type Doc } from "./assets";
import { COMMON } from "./glsl";
import type { Uniforms } from "./light";

const NOISE = /* glsl */ `
float cloud(vec2 p) { return soft(p) * .55 + soft(p * 2.1 + 7.3) * .28 + soft(p * 4.3 + 1.7) * .17; }
`;

/** The stove runs on a small volcano: a bed of lava, and flames as long as the room is dry. */
export function makeFire(U: Uniforms, mouth: Doc["anchors"]["mouth"]) {
  const group = new THREE.Group();
  const right = v3(mouth.right);
  const out = v3(mouth.out);
  const up = new THREE.Vector3(0, 1, 0);
  group.matrixAutoUpdate = false;
  group.matrix.makeBasis(right, up, out).setPosition(v3(mouth.at));

  const bed = new THREE.PlaneGeometry(mouth.w, 0.25, 1, 1).rotateX(-Math.PI / 2).translate(0, 0.016, 0);
  const lava = new THREE.Mesh(
    bed,
    new THREE.ShaderMaterial({
      name: "lava",
      uniforms: U,
      vertexShader: `varying vec2 vQ; varying vec3 vPos; void main() { vQ = position.xz; vec4 w = modelMatrix * vec4(position, 1.); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
${COMMON}
${NOISE}
varying vec2 vQ;
varying vec3 vPos;
void main() {
  vec2 p = vQ * 17. + vec2(uTime * .05, uTime * .13);
  p += (vec2(cloud(p * .7 + uTime * .06), cloud(p * .7 + 9.)) - .5) * 1.6;
  // islands of crust, drifting apart
  vec2 cell = floor(p), f = fract(p);
  float near = 9., next = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y)), h = vec2(hash(cell + o), hash(cell + o + 31.));
    float d = length(o + .5 + .38 * sin(uTime * .3 + 6.283 * h) - f);
    if (d < near) { next = near; near = d; } else if (d < next) next = d;
  }
  float crack = smoothstep(.20, .02, next - near), breath = .8 + .2 * sin(uTime * 1.7 + vQ.x * 14.);
  vec3 c = mix(vec3(.030, .010, .006), vec3(1., .16, .02) * 1.6, crack * breath);
  c += vec3(1., .62, .18) * 5. * power(crack, 4.) * breath;
  gl_FragColor = vec4(throughWater(c * (.4 + luma(uFire) * 1.1), vPos), 1.);
}`,
    }),
  );
  group.add(lava);

  const flames = new THREE.ShaderMaterial({
    name: "flames",
    uniforms: U,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `varying vec2 vQ; varying float vSeed; varying vec3 vPos; void main() { vQ = uv; vSeed = position.z * 40.; vec4 w = modelMatrix * vec4(position, 1.); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
${COMMON}
${NOISE}
varying vec2 vQ;
varying float vSeed;
varying vec3 vPos;
void main() {
  float x = (vQ.x - .5) * 2., y = vQ.y;
  float n = cloud(vec2(x * 2.1 + vSeed, y * 1.9 - uTime * (1.25 + .2 * sin(vSeed))));
  float tongues = .5 + .5 * sin(x * 7. + vSeed * 3. + 1.7 * sin(uTime * .9 + vSeed));
  float f = 1.05 - abs(x) * (.75 + y) - y * (1.55 - .75 * tongues) + (n - .5) * 1.9 * (.25 + y);
  float a = smoothstep(.0, .5, f) * smoothstep(0., .06, y) * smoothstep(1., .82, y);
  vec3 c = mix(vec3(1., .10, .01), vec3(1., .66, .20), smoothstep(.15, .95, f)) * a * (1.1 + 1.6 * smoothstep(.5, 1., f));
  c += vec3(.05, .12, .5) * a * smoothstep(.16, .0, y);
  c *= luma(uFire) * 1.15 * smoothstep(.05, -.12, uLevel - ${v3(mouth.at).y.toFixed(3)});
  gl_FragColor = glowThroughWater(c, vPos);
}`,
  });
  for (const [z, w, h] of [[-0.085, 0.36, 0.29], [-0.035, 0.32, 0.25], [0.02, 0.27, 0.2]]) {
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, h / 2 + 0.015, z), flames);
    sheet.renderOrder = 18;
    group.add(sheet);
  }
  return group;
}
