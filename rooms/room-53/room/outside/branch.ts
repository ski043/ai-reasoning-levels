// Just beyond the glass: a snow-laden pine bough reaching in from the left, and
// a few icicles hanging from the eave above the window.

import * as THREE from "three";
import { Bin, GLSL_LIGHT, GLSL_NOISE, rng, type Uniforms } from "./common.ts";

const BARK = 0;
const NEEDLE = 1;
const SNOW = 2;
const ICE = 3;

export function createBranch(u: Uniforms, bin: Bin): THREE.Mesh {
  const rand = rng(1224);
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const info: number[] = []; // kind, sway weight
  const color = new THREE.Color();
  const swayOf = (x: number) => Math.min(1, Math.max(0, (x + 3.3) / 2.4));

  const vert = (p: THREE.Vector3, n: THREE.Vector3, hex: number, kind: number, k = 1) => {
    color.set(hex).multiplyScalar(k);
    pos.push(p.x, p.y, p.z);
    nor.push(n.x, n.y, n.z);
    col.push(color.r, color.g, color.b);
    info.push(kind, kind === ICE ? 0 : swayOf(p.x));
  };
  const addGeo = (geo: THREE.BufferGeometry, hex: number, kind: number) => {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    const p = flat.getAttribute("position");
    const n = flat.getAttribute("normal");
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) vert(a.fromBufferAttribute(p, i), b.fromBufferAttribute(n, i), hex, kind);
    if (flat !== geo) flat.dispose();
    geo.dispose();
  };

  const limb = (curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, segs: number) => {
    const g = new THREE.TubeGeometry(curve, segs, 1, 6);
    const p = g.getAttribute("position");
    const v = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      curve.getPointAt(i / segs, c);
      const r = r0 + (r1 - r0) * (i / segs);
      for (let j = 0; j <= 6; j++) {
        const k = i * 7 + j;
        v.fromBufferAttribute(p, k).sub(c).multiplyScalar(r).add(c);
        p.setXYZ(k, v.x, v.y, v.z);
      }
    }
    addGeo(g, 0x3b281b, BARK);
  };

  // needles bristle out around a twig, fewer on top where the snow sits
  const needles = (curve: THREE.Curve<THREE.Vector3>, count: number, length: number) => {
    const p = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const a = new THREE.Vector3();
    const c = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const side = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const t = Math.min(1, (i + rand()) / count);
      curve.getPointAt(t, p);
      curve.getTangentAt(t, tan);
      a.set(0, 0, 1).cross(tan).normalize();
      c.crossVectors(tan, a).normalize();
      const roll = rand() * Math.PI * 2;
      dir.set(0, 0, 0).addScaledVector(a, Math.cos(roll)).addScaledVector(c, Math.sin(roll));
      if (dir.y > 0.3) dir.y *= 0.4;
      dir.multiplyScalar(0.85).addScaledVector(tan, 0.55 + rand() * 0.35);
      dir.y -= 0.18;
      dir.normalize();
      const len = length * (0.7 + rand() * 0.6) * (1 - 0.3 * t * t);
      side.set(0.15, 0.1, 1).cross(dir).normalize().multiplyScalar(0.0068);
      n.crossVectors(side, dir).normalize();
      if (n.z < 0) n.negate();
      const tint = 0.75 + rand() * 0.6;
      const hue = rand() < 0.2 ? 0x3f6b45 : 0x244c39;
      vert(p.clone().add(side), n, hue, NEEDLE, tint * 0.7);
      vert(p.clone().sub(side), n, hue, NEEDLE, tint * 0.7);
      vert(p.clone().addScaledVector(dir, len), n, hue, NEEDLE, tint * 1.35);
    }
  };

  const clump = (at: THREE.Vector3, rx: number, ry: number, rz: number, tilt: number) => {
    const g = new THREE.SphereGeometry(1, 10, 6);
    const p = g.getAttribute("position");
    const v = new THREE.Vector3();
    const k = rand() * 10;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const lump = 1 + 0.22 * Math.sin(v.x * 4.1 + k) * Math.sin(v.z * 4.7 + k * 2) + 0.12 * Math.sin(v.x * 9 + v.z * 7 + k);
      v.multiplyScalar(lump);
      if (v.y < 0) v.y *= 0.4;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    g.scale(rx, ry, rz);
    g.rotateZ(tilt);
    g.translate(at.x, at.y, at.z);
    addGeo(g, 0xe9f0fb, SNOW);
  };

  const icicle = (x: number, y: number, z: number, len: number, r: number) => {
    const g = new THREE.ConeGeometry(r, len, 7, 3);
    g.rotateX(Math.PI);
    g.translate(x, y - len / 2, z);
    addGeo(g, 0xbcdcff, ICE);
  };

  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const bough = (points: THREE.Vector3[], thick: number, twigs: number, reach: number) => {
    const main = new THREE.CatmullRomCurve3(points);
    limb(main, thick, 0.008, 28);
    needles(main, Math.round(main.getLength() * 190), 0.115);
    for (let i = 0; i < twigs; i++) {
      const t = 0.12 + (i / twigs) * 0.82 + rand() * 0.04;
      const p = main.getPointAt(Math.min(t, 0.96));
      const tan = main.getTangentAt(Math.min(t, 0.96));
      const sgn = i % 2 ? 1 : -1;
      const len = reach * (1 - t * 0.55) * (0.8 + rand() * 0.45);
      const mid = p
        .clone()
        .addScaledVector(tan, len * 0.55)
        .add(V(0, sgn > 0 ? len * 0.2 : -len * 0.34, (rand() - 0.35) * len * 0.5));
      const end = mid
        .clone()
        .addScaledVector(tan, len * 0.55)
        .add(V(0, sgn > 0 ? -len * 0.04 : -len * 0.3, (rand() - 0.4) * len * 0.3));
      const twig = new THREE.QuadraticBezierCurve3(p, mid, end);
      limb(twig, 0.017, 0.004, 8);
      needles(twig, Math.round(twig.getLength() * 250), 0.095);
      if (rand() < 0.8) {
        const at = twig.getPointAt(0.45 + rand() * 0.25);
        const angle = Math.atan2(end.y - p.y, end.x - p.x);
        clump(at.add(V(0, 0.028, 0)), len * 0.32, 0.032 + rand() * 0.02, 0.06, angle * 0.7);
      }
    }
    for (let t = 0.14; t < 0.9; t += 0.15) {
      const p = main.getPointAt(t);
      const tan = main.getTangentAt(t);
      clump(p.add(V(0, 0.038, 0)), 0.12 + rand() * 0.07, 0.04 + rand() * 0.025, 0.075, Math.atan2(tan.y, tan.x));
    }
    clump(main.getPointAt(0.985).add(V(0, 0.018, 0)), 0.05, 0.028, 0.04, -0.2);
  };

  bough([V(-3.3, 3.12, -5.0), V(-2.4, 2.86, -4.65), V(-1.72, 2.56, -4.5), V(-1.02, 2.43, -4.38)], 0.06, 11, 0.55);
  bough([V(-2.55, 2.92, -4.72), V(-2.05, 3.0, -4.6), V(-1.55, 2.9, -4.55), V(-1.15, 2.95, -4.6)], 0.028, 5, 0.34);
  bough([V(-3.4, 1.9, -5.4), V(-2.75, 1.62, -5.1), V(-2.2, 1.36, -4.95), V(-1.78, 1.33, -4.85)], 0.045, 7, 0.44);

  // two cones
  for (const [x, y, z] of [[-1.66, 2.43, -4.44], [-1.55, 2.4, -4.5]] as const) {
    const profile: THREE.Vector2[] = [];
    for (let i = 0; i <= 12; i++) {
      const f = i / 12;
      profile.push(new THREE.Vector2(Math.sin(f * Math.PI * 0.92 + 0.12) * 0.042 * (i % 2 ? 1 : 0.68), -0.15 * f));
    }
    const g = new THREE.LatheGeometry(profile.reverse(), 9);
    g.computeVertexNormals();
    g.rotateZ((x + 1.6) * 2);
    g.translate(x, y, z);
    addGeo(g, 0x6b4426, BARK);
  }

  // icicles along the eave, leaving the moon's corner clear
  for (const [x, len] of [
    [-1.62, 0.2], [-1.52, 0.34], [-1.43, 0.15], [-1.3, 0.23], [-0.62, 0.11], [-0.52, 0.17], [-0.44, 0.09],
    [0.18, 0.1], [1.34, 0.12], [1.43, 0.24], [1.52, 0.37], [1.6, 0.18], [1.71, 0.28],
  ] as const) {
    icicle(x, 2.575 + (rand() - 0.5) * 0.03, -3.74, len, 0.008 + len * 0.036);
  }
  // the eave board (hidden by the wall from almost everywhere) and the soft,
  // sagging ridge of snow along its edge
  const board = new THREE.PlaneGeometry(4.4, 0.7);
  board.translate(0, 2.945, -3.86);
  addGeo(board, 0x241710, BARK);
  for (let x = -1.8; x <= 1.85; x += 0.2) {
    clump(V(x + (rand() - 0.5) * 0.05, 2.588 + rand() * 0.015, -3.81), 0.14 + rand() * 0.06, 0.026 + rand() * 0.026, 0.07, (rand() - 0.5) * 0.16);
  }

  const geo = bin.add(new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("aColor", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("aInfo", new THREE.Float32BufferAttribute(info, 2));

  const mat = bin.add(
    new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uMoonDir: u.uMoonDir, uKeyDir: u.uKeyDir },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute vec2 aInfo;
        uniform float uTime;
        varying vec3 vW;
        varying vec3 vN;
        varying vec3 vColor;
        varying float vKind;
        void main(){
          vec3 p = position;
          float w = aInfo.y*aInfo.y;
          p.y += (sin(uTime*0.9) * 0.010 + sin(uTime*2.3 + p.x*2.0)*0.003) * w;
          p.z += sin(uTime*0.7 + 1.0)*0.006*w;
          vW = p;
          vN = normal;
          vColor = aColor;
          vKind = aInfo.x;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uMoonDir;
        uniform vec3 uKeyDir;
        varying vec3 vW;
        varying vec3 vN;
        varying vec3 vColor;
        varying float vKind;
        ${GLSL_NOISE}
        ${GLSL_LIGHT}
        void main(){
          int kind = int(vKind + 0.5);
          vec3 n = normalize(vN);
          vec3 v = normalize(cameraPosition - vW);
          if (kind == ${NEEDLE} && !gl_FrontFacing) n = -n;
          // candle light spilling out of the window
          vec3 toRoom = vec3(0.0, 1.55, -3.1) - vW;
          float d = length(toRoom);
          vec3 warm = vec3(0.85,0.46,0.20) * max(dot(n, toRoom/d)*0.75 + 0.25, 0.0) / (1.0 + d*d*0.34);
          float edge = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.0);
          vec3 col;
          if (kind == ${ICE}) {
            float ribs = noise2(vec2(vW.x*140.0, vW.y*30.0));
            col = vec3(0.045,0.095,0.19) + vec3(0.35,0.55,0.90)*edge*(0.6 + 0.6*ribs) + warm*edge*0.9;
            col += vec3(1.2,1.4,1.7)*pow(max(dot(reflect(-v, n), normalize(vec3(-0.4,0.5,0.6))), 0.0), 30.0);
          } else {
            col = vColor*(moonLight(n)*1.1 + warm*(kind == ${SNOW} ? 0.55 : 1.0));
            float back = clamp(dot(n, uMoonDir)*0.5 + 0.6, 0.0, 1.0);
            col += vec3(0.10,0.18,0.34)*edge*back*(kind == ${SNOW} ? 1.1 : 0.22);
            if (kind == ${SNOW}) {
              col += vec3(0.020,0.032,0.060);
              vec3 g = floor(vW*130.0);
              float h = hash31(g);
              if (h > 0.96) col += vec3(0.9,1.0,1.3)*pow(max(sin(h*900.0 + dot(v, vec3(61.0,43.0,29.0))), 0.0), 20.0);
            }
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
