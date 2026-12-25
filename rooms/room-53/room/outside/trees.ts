// Snowy pines: a few detailed ones near the house, groves around the village and
// a forest on the far hills. All instanced.

import * as THREE from "three";
import {
  Bin,
  GLSL_FOG,
  GLSL_LIGHT,
  GLSL_SKY,
  LANE,
  POND,
  bakeAt,
  noise2,
  polar,
  rng,
  type Uniforms,
  type WarmLight,
} from "./common.ts";
import { pine } from "./shapes.ts";
import { heightAt, type Caster } from "./terrain.ts";

type Tree = { x: number; z: number; h: number; wide: number; turn: number; tint: number };

const vertexShader = /* glsl */ `
attribute vec3 aWarm;
uniform float uTime;
varying vec3 vW;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWarm;
void main(){
  mat4 m = modelMatrix * instanceMatrix;
  vec4 wp = m * vec4(position, 1.0);
  // a breath of wind in the tops
  float sway = position.y*position.y*0.05;
  wp.x += sin(uTime*0.7 + wp.x*0.3 + wp.z*0.17)*sway;
  vW = wp.xyz;
  vN = normalize(mat3(m) * normal);
  vColor = color * instanceColor;
  vWarm = aWarm * (0.55 + 0.45*position.y);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uMoonDir;
uniform vec3 uKeyDir;
varying vec3 vW;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWarm;
${GLSL_SKY}
${GLSL_FOG}
${GLSL_LIGHT}
void main(){
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  // snow lies flat on the boughs, so it catches the sky like the ground does
  n = normalize(n + vec3(0.0, 1.3*smoothstep(0.12, 0.55, vColor.r), 0.0));
  vec3 v = normalize(cameraPosition - vW);
  vec3 col = vColor*(moonLight(n) + vWarm*(0.45 + 0.55*max(dot(n, v), 0.0)));
  float edge = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.0);
  col += vec3(0.055,0.105,0.21) * edge * clamp(dot(n, uMoonDir) + 0.6, 0.0, 1.0) * (0.25 + vColor.b);
  gl_FragColor = vec4(applyFog(col, vW), 1.0);
}
`;

function instanced(
  bin: Bin,
  material: THREE.Material,
  geo: THREE.BufferGeometry,
  trees: readonly Tree[],
  lights: readonly WarmLight[],
): THREE.InstancedMesh {
  bin.add(geo);
  const mesh = bin.add(new THREE.InstancedMesh(geo, material, trees.length));
  const warm = new Float32Array(trees.length * 3);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const out: [number, number, number] = [0, 0, 0];
  const c = new THREE.Color();
  trees.forEach((t, i) => {
    const y = heightAt(t.x, t.z) - 0.15;
    q.setFromAxisAngle(up, t.turn);
    m.compose(new THREE.Vector3(t.x, y, t.z), q, new THREE.Vector3(t.h * t.wide, t.h, t.h * t.wide));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setRGB(t.tint, t.tint, t.tint * 1.04));
    bakeAt(out, lights, t.x, y + t.h * 0.3, t.z + t.h * 0.2, 0, 0.3, 0.95);
    warm.set([out[0] * 0.24, out[1] * 0.24, out[2] * 0.24], i * 3);
  });
  geo.setAttribute("aWarm", new THREE.InstancedBufferAttribute(warm, 3));
  mesh.frustumCulled = false;
  return mesh;
}

export function createForest(
  u: Uniforms,
  bin: Bin,
  lights: readonly WarmLight[],
  taken: ReadonlyArray<{ x: number; z: number; r: number }>,
): { meshes: THREE.InstancedMesh[]; casters: Caster[] } {
  const rand = rng(99);
  const material = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uMoonDir: u.uMoonDir, uKeyDir: u.uKeyDir },
      vertexColors: true,
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide,
    }),
  );
  const tree = (x: number, z: number, h: number): Tree => ({
    x,
    z,
    h,
    wide: 0.82 + rand() * 0.34,
    turn: rand() * 6.3,
    tint: 0.8 + rand() * 0.35,
  });
  const at = (az: number, r: number, h: number) => tree(...polar(az, r), h);

  // hand-placed pines that frame the view and give it depth
  const near: Tree[] = [
    at(-17.5, 25, 9.4),
    at(-22, 31, 7.2),
    at(15.6, 31, 8.4),
    at(20, 26, 6.2),
    at(-31, 17, 8.2),
    at(30, 19, 9.0),
    at(-47, 27, 10.5),
    at(44, 33, 9.0),
    at(23, 15, 5.2),
    at(-13, 15, 3.0),
    at(-62, 20, 9.5),
    at(61, 23, 9.0),
    at(-41, 13, 7.0),
    at(43, 12, 6.4),
  ];

  const clearOf = (x: number, z: number, margin: number) => {
    if (Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz) < 1.4) return false;
    for (const t of taken) if (Math.hypot(x - t.x, z - t.z) < t.r + margin) return false;
    for (let s = 0; s + 1 < LANE.length; s++) {
      const [ax, az] = LANE[s];
      const [bx, bz] = LANE[s + 1];
      const k = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      if (Math.hypot(x - ax - (bx - ax) * k, z - az - (bz - az) * k) < 3.6) return false;
    }
    return true;
  };

  const mid: Tree[] = [];
  for (let tries = 0; tries < 6000 && mid.length < 165; tries++) {
    const az = (rand() * 2 - 1) * 82;
    const r = 24 + Math.pow(rand(), 0.8) * 114;
    const [x, z] = polar(az, r);
    if (z > -10) continue;
    // keep the middle of the view open up to the square
    if (az > -10.5 && az < 11 && r < 66) continue;
    if (az > -12 && az < -5 && r < 96) continue;
    if (noise2(x * 0.07 + 4, z * 0.07) < 0.47) continue;
    if (!clearOf(x, z, 1.2)) continue;
    mid.push(tree(x, z, 3.4 + rand() * 3.6));
  }
  // a small wood behind the church
  for (let k = 0; k < 26; k++) mid.push(at(-25 + rand() * 17, 111 + rand() * 30, 4.5 + rand() * 4));

  const far: Tree[] = [];
  for (let tries = 0; tries < 9000 && far.length < 395; tries++) {
    const x = (rand() * 2 - 1) * 260;
    const z = -(120 + rand() * 98);
    if (z > -138 && Math.abs(x) < 70) continue;
    if (z < -141 && z > -160) continue; // the river under the viaduct
    if (noise2(x * 0.045, z * 0.06 + 7) < 0.5) continue;
    far.push(tree(x, z, 3.2 + rand() * 3.2));
  }
  // woods closing in the far sides of the valley
  for (let k = 0; k < 80; k++) {
    const side = k % 2 ? 1 : -1;
    const [x, z] = polar(side * (40 + rand() * 45), 60 + rand() * 80);
    if (clearOf(x, z, 1)) far.push(tree(x, z, 4 + rand() * 4));
  }

  const meshes = [
    instanced(bin, material, pine(9, 9, true, rng(5)), near, lights),
    instanced(bin, material, pine(6, 6, false, rng(6), 1, false), mid, lights),
    instanced(bin, material, pine(3, 4, false, rng(7), 1, false), far, lights),
  ];
  const casters: Caster[] = near
    .concat(mid)
    .map((t) => ({ kind: "cone", x: t.x, z: t.z, r: 0.24 * t.h * t.wide, h: t.h }));
  return { meshes, casters };
}
