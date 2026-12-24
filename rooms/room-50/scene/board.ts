import * as THREE from "three";
import { v3, type Doc } from "./assets";
import { COMMON, REFLECT } from "./glsl";
import type { Uniforms } from "./light";
import type { Night } from "./prints";

/** Thirty-five little portholes. Behind the ones that are lit, a night is still free. */
export function makeBoardLights(U: Uniforms, board: Doc["anchors"]["board"]) {
  const g = new THREE.InstancedBufferGeometry();
  const disc = new THREE.CircleGeometry(0.0305, 24);
  g.index = disc.index;
  g.setAttribute("position", disc.getAttribute("position"));
  const out = v3(board.out);
  g.setAttribute("spot", new THREE.InstancedBufferAttribute(new Float32Array(board.cells.flatMap((c) => v3(c).addScaledVector(out, -0.002).toArray())), 3));
  const state = new THREE.InstancedBufferAttribute(new Float32Array(35 * 2), 2);
  g.setAttribute("state", state);
  const uniforms = { ...U, uRight: { value: v3(board.right) }, uUp: { value: v3(board.up) } };
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      name: "night lights",
      uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
attribute vec3 spot;
attribute vec2 state;
uniform vec3 uRight, uUp;
varying vec2 vQ;
varying vec2 vState;
varying vec3 vPos;
varying float vId;
void main() {
  vQ = position.xy / .0305; vState = state; vId = float(gl_InstanceID);
  vPos = spot + uRight * position.x + uUp * position.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.);
}`,
      fragmentShader: /* glsl */ `
${COMMON}
${REFLECT}
uniform vec3 uRight, uUp;
varying vec2 vQ;
varying vec2 vState;            // how much light is on, and whether the guest has chosen this night
varying vec3 vPos;
varying float vId;
void main() {
  float r = length(vQ), lit = vState.x;
  lit *= .93 + .07 * sin(uTime * (1. + fract(vId * .37)) + vId);
  vec3 c = vec3(1., .57, .19) * lit * (.85 + 2.2 * exp(-dot(vQ - vec2(0., .25), vQ - vec2(0., .25)) * 2.2));
  // a tiny window with a cross in it
  float bar = min(abs(vQ.x), abs(vQ.y));
  c *= mix(.30, 1., smoothstep(.04, .10, bar));
  c += vec3(.020, .034, .042) * (luma(uLamps) + luma(uTree) * .3 + .15) * (1. - lit);
  c = mix(c, vec3(1., .10, .05) * 2.4 * (.7 + .5 * exp(-r * r * 2.)), vState.y);
  c *= 1. - .5 * smoothstep(.75, 1., r);
  vec3 V = normalize(cameraPosition - vPos), n = normalize(cross(uRight, uUp));
  if (dot(n, V) < 0.) n = -n;
  c += reflection(vPos, reflect(-V, n), .1) * (.05 + .9 * power(1. - max(dot(n, V), 0.), 5.));
  gl_FragColor = vec4(throughWater(c, vPos), 1.);
}`,
    }),
  );
  mesh.frustumCulled = false;
  const want = new Float32Array(35 * 2);
  return {
    mesh,
    show(nights: Night[], chosen: Set<string>) {
      for (let i = 0; i < 35; i++) {
        const n = nights[i];
        want[i * 2] = n?.state === "free" ? 1 : n?.state === "held" ? 0.22 : 0;
        want[i * 2 + 1] = n && chosen.has(n.date) ? 1 : 0;
      }
    },
    update(dt: number) {
      const a = state.array as Float32Array;
      const k = 1 - Math.exp(-7 * dt);
      for (let i = 0; i < a.length; i++) a[i] += (want[i] - a[i]) * k;
      state.needsUpdate = true;
    },
  };
}
