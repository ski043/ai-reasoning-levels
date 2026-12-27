// The grand clock tower, north-north-west of the suite: Art Deco setbacks in
// floodlit limestone, four illuminated dials with hands, a glowing belfry and a
// copper spire.
import * as THREE from 'three';
import { CLOCK, GROUND_Y } from './constants';
import { HAZE, LOG_F, LOG_FPARS, LOG_V, LOG_VPARS, SKY } from './glsl';
import type { Shared } from './shared';
import { M, stoneMaterial } from './stone';
import { makeClockDial } from './textures';
import { Builder, mulberry32 } from './util';

const FACE_Y = CLOCK.faceY - GROUND_Y;
const R = CLOCK.faceR;
const HW = CLOCK.halfWidth;

const mat4 = (x: number, y: number, z: number, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')),
    new THREE.Vector3(sx, sy, sz),
  );

/** Position and rotation of something mounted on face i (0 = towards the suite). */
function onFace(i: number, u: number, y: number, out: number): [number, number, number, number] {
  const a = (i * Math.PI) / 2;
  const s = Math.sin(a), c = Math.cos(a);
  return [c * u + s * out, y, -s * u + c * out, a];
}

function buildTower(): THREE.BufferGeometry {
  const b = new Builder();
  const rnd = mulberry32(12);
  const plate = (w: number, y: number, h: number, mat: number, snow = true) => {
    b.block(0, y, 0, w, h, w, mat);
    if (snow) b.block(0, y + h, 0, w - 0.3, 0.35, w - 0.3, M.snow);
  };
  /** A thin box standing proud of one face. */
  const panel = (face: number, u: number, y: number, out: number, w: number, h: number, t: number, mat: number, seed = 0) => {
    const [x, , z] = onFace(face, u, y, out);
    const sideways = face % 2 === 1;
    b.box(x - (sideways ? t : w) / 2, y, z - (sideways ? w : t) / 2, x + (sideways ? t : w) / 2, y + h, z + (sideways ? w : t) / 2, mat, seed);
  };
  const arch = (face: number, u: number, y: number, out: number, w: number, h: number, mat: number, seed: number, t = 0.3) => {
    panel(face, u, y, out, w, h - w / 2, t, mat, seed);
    const [x, yy, z, a] = onFace(face, u, y + h - w / 2, out);
    b.add(new THREE.CircleGeometry(w / 2, 18, 0, Math.PI), mat4(x + Math.sin(a) * (t / 2), yy, z + Math.cos(a) * (t / 2), a), mat, seed);
  };

  // podium with colonnade and great entrance
  plate(46, 0, 14, M.stone, true);
  plate(36, 14, 14, M.stone, true);
  for (let f = 0; f < 4; f++) {
    for (let i = -4; i <= 4; i++) {
      if (i === 0) continue;
      panel(f, i * 4.6, 0, 23.6, 1.5, 12.2, 1.4, M.stone);
      arch(f, i * 4.6 - (i > 0 ? 2.3 : -2.3), 1.0, 23.05, 2.4, 9.5, M.window, rnd() + 0.2);
    }
    arch(f, 0, 0, 23.05, 8.0, 12.4, M.glow, 2.0);
    panel(f, 0, 13.0, 23.3, 46, 0.6, 0.5, M.gold);
    for (let i = -3; i <= 3; i++) arch(f, i * 4.6, 16, 18.05, 1.8, 9.0, M.window, rnd() + 0.2);
  }

  // the shaft: corner piers, ribs and tall slit windows
  b.block(0, 28, 0, 21, 152, 21, M.stone);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      b.block(sx * 9.6, 28, sz * 9.6, 4.6, 156, 4.6, M.stone);
      b.block(sx * 10.6, 28, sz * 10.6, 3.2, 62, 3.2, M.stone);
      b.block(sx * 10.6, 90, sz * 10.6, 3.6, 0.8, 3.6, M.snow);
    }
  for (let f = 0; f < 4; f++) {
    for (const u of [-5.4, -1.8, 1.8, 5.4]) panel(f, u - (u > 0 ? -1.8 : 1.8), 28, 10.9, 0.7, 148, 0.8, M.stone);
    panel(f, 0, 28, 10.9, 0.7, 148, 0.8, M.stone);
    for (let y = 34; y < 170; y += 11.5) {
      for (const u of [-5.4, -1.8, 1.8, 5.4]) {
        arch(f, u, y, 10.55, 1.5, 8.2, M.window, rnd());
        panel(f, u, y - 1.2, 10.7, 2.2, 0.5, 0.45, M.gold);
      }
    }
    // gilded sunburst under the dial
    for (let i = -4; i <= 4; i++) {
      const [x, , z, a] = onFace(f, 0, 171, 11.4);
      const g = new THREE.ConeGeometry(0.55, 11 - Math.abs(i) * 1.1, 3).translate(0, (11 - Math.abs(i) * 1.1) / 2, 0);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, 171, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, -i * 0.21, 'YXZ')),
        new THREE.Vector3(1, 1, 0.4),
      );
      b.add(g, m, M.gold);
    }
  }
  plate(24.5, 180, 1.4, M.stone, false);
  plate(27, 181.4, 1.6, M.gold, false);
  plate(29, 183, 1.6, M.stone, true);

  // clock storey
  b.block(0, 184.6, 0, HW * 2, 29.4, HW * 2, M.stone);
  for (let f = 0; f < 4; f++) {
    const [x, , z, a] = onFace(f, 0, FACE_Y, HW + 0.2);
    b.add(new THREE.TorusGeometry(R + 0.35, 0.62, 10, 96), mat4(x, FACE_Y, z, a), M.gold);
    b.add(new THREE.TorusGeometry(R + 1.55, 0.3, 8, 96), mat4(x, FACE_Y, z, a), M.gold);
    for (let i = 0; i < 24; i++) {
      const t = (i / 24) * Math.PI * 2;
      const [px, , pz] = onFace(f, Math.cos(t) * (R + 1.0), 0, HW + 0.25);
      b.add(new THREE.SphereGeometry(0.22, 8, 6), mat4(px, FACE_Y + Math.sin(t) * (R + 1.0), pz), M.glow, i);
    }
    for (const u of [-1, 1]) panel(f, u * 12.1, 185, HW + 0.3, 1.1, 28, 0.6, M.gold);
    panel(f, 0, 212.4, HW + 0.3, 25, 0.7, 0.6, M.gold);
    panel(f, 0, 185.3, HW + 0.3, 25, 0.7, 0.6, M.gold);
    // spandrel fans in the corners of the square frame
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (let k = 0; k < 3; k++) {
          const ang = ((k + 0.5) / 3) * (Math.PI / 2);
          const cx = sx * (11.2 - Math.cos(ang) * 2.1), cy = FACE_Y + sy * (11.2 - Math.sin(ang) * 2.1);
          const [px, , pz] = onFace(f, cx, 0, HW + 0.15);
          b.add(new THREE.SphereGeometry(0.34, 8, 6), mat4(px, cy, pz), M.gold);
        }
  }
  // corner pinnacles with little lanterns
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = sx * 13.3, z = sz * 13.3;
      b.add(new THREE.CylinderGeometry(2.0, 2.3, 36, 8), mat4(x, 202, z), M.stone);
      b.add(new THREE.CylinderGeometry(2.5, 2.5, 1.0, 8), mat4(x, 220.5, z), M.gold);
      b.add(new THREE.CylinderGeometry(1.4, 1.4, 4.4, 8), mat4(x, 223.2, z), M.glow, sx + sz * 3);
      for (let k = 0; k < 8; k++) {
        const t = (k / 8) * Math.PI * 2 + Math.PI / 8;
        b.add(new THREE.BoxGeometry(0.34, 4.6, 0.34), mat4(x + Math.cos(t) * 1.55, 223.2, z + Math.sin(t) * 1.55), M.stone);
      }
      b.add(new THREE.ConeGeometry(2.2, 8, 8), mat4(x, 229.4, z), M.copper);
      b.add(new THREE.SphereGeometry(0.55, 8, 6), mat4(x, 233.8, z), M.gold);
      // gargoyle eagles leaning out above the square
      const g = new THREE.ConeGeometry(0.8, 4.4, 5);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(sx, 0.25, sz).normalize());
      b.add(g, new THREE.Matrix4().compose(new THREE.Vector3(sx * 15.6, 184.5, sz * 15.6), q, new THREE.Vector3(1, 1, 1)), M.steel);
    }
  plate(28.5, 214, 1.4, M.stone, false);
  plate(26, 215.4, 1.4, M.gold, true);

  // belfry: three lit arches a side with the great bell behind the middle one
  b.block(0, 216.8, 0, 17, 16, 17, M.stone);
  for (let f = 0; f < 4; f++) {
    arch(f, 0, 218, 8.6, 4.8, 13, M.glow, 1.3);
    for (const u of [-5.4, 5.4]) arch(f, u, 218, 8.6, 3.0, 11, M.glow, 0.7 + u);
    for (const u of [-7.9, -3.3, 3.3, 7.9]) panel(f, u, 216.8, 9.0, 1.2, 16, 1.0, M.stone);
    const [bx, , bz, a] = onFace(f, 0, 0, 9.0);
    const bell = new THREE.LatheGeometry(
      [[0, 4.3], [0.7, 4.1], [1.0, 3.2], [1.15, 1.6], [1.75, 0.45], [1.95, 0], [1.6, 0]].map((p) => new THREE.Vector2(p[0], p[1])),
      16,
    );
    b.add(bell, mat4(bx, 221.2, bz, a, 0.92, 1, 0.3), M.dark);
    panel(f, 0, 225.4, 9.0, 4.8, 0.5, 0.5, M.dark);
    panel(f, 0, 231.6, 9.0, 18.4, 0.7, 0.8, M.gold);
  }
  plate(20.5, 232.8, 1.6, M.stone, true);

  // stepped crown, copper roof, lantern and spire
  b.add(new THREE.CylinderGeometry(8.6, 9.4, 7, 8), mat4(0, 237.9, 0, Math.PI / 8), M.stone);
  for (let k = 0; k < 8; k++) {
    const t = (k / 8) * Math.PI * 2;
    b.add(new THREE.CircleGeometry(1.5, 16), mat4(Math.sin(t) * 8.45, 238.2, Math.cos(t) * 8.45, t), M.glow, k);
    b.add(new THREE.TorusGeometry(1.6, 0.22, 6, 24), mat4(Math.sin(t) * 8.5, 238.2, Math.cos(t) * 8.5, t), M.gold);
    b.add(new THREE.ConeGeometry(0.8, 6, 4), mat4(Math.sin(t + Math.PI / 8) * 9.6, 244.2, Math.cos(t + Math.PI / 8) * 9.6), M.gold);
  }
  b.add(new THREE.CylinderGeometry(9.3, 9.3, 1.0, 8), mat4(0, 241.9, 0, Math.PI / 8), M.gold);
  b.add(new THREE.CylinderGeometry(2.6, 8.4, 22, 8, 1, true).toNonIndexed(), mat4(0, 253.4, 0, Math.PI / 8), M.copper);
  for (let k = 0; k < 8; k++) {
    const t = (k / 8) * Math.PI * 2;
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(Math.sin(t) * -5.8, 22, Math.cos(t) * -5.8).normalize(),
    );
    b.add(new THREE.BoxGeometry(0.4, 22.8, 0.4), new THREE.Matrix4().compose(new THREE.Vector3(Math.sin(t) * 5.55, 253.4, Math.cos(t) * 5.55), q, new THREE.Vector3(1, 1, 1)), M.gold);
  }
  b.add(new THREE.CylinderGeometry(3.3, 3.3, 0.9, 8), mat4(0, 264.8, 0), M.gold);
  b.add(new THREE.CylinderGeometry(1.7, 1.7, 5.6, 8), mat4(0, 268, 0), M.glow, 4);
  for (let k = 0; k < 8; k++) {
    const t = (k / 8) * Math.PI * 2;
    b.add(new THREE.BoxGeometry(0.34, 5.8, 0.34), mat4(Math.sin(t) * 2.2, 268, Math.cos(t) * 2.2, t), M.gold);
  }
  b.add(new THREE.ConeGeometry(3.0, 7, 8), mat4(0, 274.4, 0), M.copper);
  b.add(new THREE.CylinderGeometry(0.16, 0.5, 14, 6), mat4(0, 284, 0), M.gold);
  b.add(new THREE.SphereGeometry(0.95, 12, 8), mat4(0, 279.4, 0), M.gold);
  return b.build();
}

/** Art Deco hand pointing up from the pivot, as a flat shape. */
function handShape(kind: number): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  if (kind === 0) {
    s.moveTo(-0.34, -1.9);
    s.lineTo(0.34, -1.9);
    s.lineTo(0.3, 3.9);
    s.lineTo(0.95, 4.7);
    s.lineTo(0, 6.5);
    s.lineTo(-0.95, 4.7);
    s.lineTo(-0.3, 3.9);
  } else if (kind === 1) {
    s.moveTo(-0.26, -2.3);
    s.lineTo(0.26, -2.3);
    s.lineTo(0.2, 6.6);
    s.lineTo(0.55, 7.2);
    s.lineTo(0, 9.35);
    s.lineTo(-0.55, 7.2);
    s.lineTo(-0.2, 6.6);
  } else {
    s.moveTo(-0.09, -2.8);
    s.lineTo(0.09, -2.8);
    s.lineTo(0.05, 9.2);
    s.lineTo(-0.05, 9.2);
  }
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

function buildHands(): THREE.BufferGeometry {
  const pos: number[] = [], info: number[] = [];
  const shapes = [0, 1, 2].map((k) => handShape(k).toNonIndexed());
  const hub = new THREE.CircleGeometry(0.85, 24).toNonIndexed();
  for (let face = 0; face < 4; face++) {
    for (let k = 0; k < 4; k++) {
      const p = (k < 3 ? shapes[k] : hub).getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), 0);
        info.push(k, face);
      }
    }
  }
  shapes.forEach((s) => s.dispose());
  hub.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 2));
  return g;
}

export function createClockTower(shared: Shared) {
  const group = new THREE.Group();
  group.name = 'clock-tower';
  group.position.set(CLOCK.x, GROUND_Y, CLOCK.z);
  group.rotation.y = CLOCK.yaw;

  const chime = { value: 0 };
  const stone = new THREE.Mesh(buildTower(), stoneMaterial(shared, [0, 28.4, 91, 184.6, 216.8, 234.4], 1.0, chime));
  stone.renderOrder = 1;
  stone.frustumCulled = false;
  group.add(stone);

  const dialTex = makeClockDial();
  const dialMat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: dialTex }, uFlash: shared.uFlash, uChime: chime },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      varying vec2 vUv;
      varying vec3 vW;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform sampler2D uMap;
      uniform float uChime;
      varying vec2 vUv;
      varying vec3 vW;
      ${SKY}
      ${HAZE}
      void main() {
        vec3 t = texture2D(uMap, vUv).rgb;
        vec2 q = vUv - 0.5;
        float glow = 0.98 + 0.16 * exp(-dot(q, q) * 9.0) + uChime * 0.30;
        vec3 col = t * glow;
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
  });
  const dialGeo = new THREE.CircleGeometry(R, 96);
  for (let i = 0; i < 4; i++) {
    const [x, y, z, a] = onFace(i, 0, FACE_Y, HW + 0.22);
    const d = new THREE.Mesh(dialGeo, dialMat);
    d.position.set(x, y, z);
    d.rotation.y = a;
    d.renderOrder = 1;
    group.add(d);
  }

  const angles = { value: new THREE.Vector3(0, 0, 0) };
  const handMat = new THREE.ShaderMaterial({
    uniforms: { uAngles: angles, uFlash: shared.uFlash },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute vec2 aInfo;
      uniform vec3 uAngles;
      varying vec3 vW;
      varying float vKind;
      void main() {
        int k = int(aInfo.x + 0.5);
        float a = k == 0 ? uAngles.x : k == 1 ? uAngles.y : k == 2 ? uAngles.z : 0.0;
        float c = cos(a), s = sin(a);
        vec3 p = vec3(c * position.x + s * position.y, -s * position.x + c * position.y, ${HW.toFixed(1)} + 0.55 + aInfo.x * 0.22);
        float fa = aInfo.y * 1.5707963;
        vec3 q = vec3(cos(fa) * p.x + sin(fa) * p.z, p.y + ${FACE_Y.toFixed(1)}, -sin(fa) * p.x + cos(fa) * p.z);
        vec4 wp = modelMatrix * vec4(q, 1.0);
        vW = wp.xyz;
        vKind = aInfo.x;
        gl_Position = projectionMatrix * viewMatrix * wp;
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      varying vec3 vW;
      varying float vKind;
      ${SKY}
      ${HAZE}
      void main() {
        vec3 col = vKind > 2.5 ? vec3(0.55, 0.34, 0.09) : vKind > 1.5 ? vec3(0.24, 0.015, 0.012) : vec3(0.006, 0.006, 0.014);
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
    side: THREE.DoubleSide,
  });
  const hands = new THREE.Mesh(buildHands(), handMat);
  hands.frustumCulled = false;
  hands.renderOrder = 1;
  group.add(hands);

  group.updateMatrixWorld(true);
  const facePosition = new THREE.Vector3(0, FACE_Y, HW + 0.4).applyMatrix4(group.matrixWorld);

  const setClock = (hours: number, minutes: number, seconds: number) => {
    const s = ((seconds % 60) + 60) % 60;
    const m = minutes + s / 60;
    const h = (hours % 12) + m / 60;
    angles.value.set((h / 12) * Math.PI * 2, (m / 60) * Math.PI * 2, (s / 60) * Math.PI * 2);
  };
  setClock(23, 57, 0);

  return {
    group,
    facePosition,
    setClock,
    update(story: number, t: number) {
      // the belfry throbs with each of the midnight strokes
      let c = 0;
      if (story >= 0 && story < 30) c = Math.exp(-((story % 2.0) * 2.2)) * (story < 24 ? 1 : 0.3);
      chime.value = c + (story >= 30 && story < 120 ? 0.18 + 0.08 * Math.sin(t * 2) : 0);
    },
    disposeExtra() {
      dialTex.dispose();
    },
  };
}
