// The hotel's own tower beneath the suite: stepped Art Deco setbacks, piers and
// spandrels in real relief, windows with rooms behind them (interior mapping),
// gilded eagles at the corners and a blade sign. Everything inside the suite's
// footprint stays below y = -0.25.
import * as THREE from 'three';
import { GROUND_Y } from './constants';
import type { LightDot } from './cityLayout';
import { HASH, HAZE, LOG_F, LOG_FPARS, LOG_V, LOG_VPARS, SKY, BURST_LIGHT } from './glsl';
import type { Shared } from './shared';
import { Builder, canvas2d, mulberry32, type V3 } from './util';

const H = { stone: 0, granite: 1, gold: 2, iron: 3, snow: 4, lamp: 5, pine: 6, carpet: 7, verdigris: 8 } as const;
const FOOT = { x0: -5.2, x1: 5.2, z0: -7, z1: 4.2 };

interface Face {
  w: number;
  n: V3;
  /** u runs to the right as seen from outside, d outwards from the facade. */
  p(u: number, y: number, d: number): V3;
}

interface Rect { x0: number; x1: number; z0: number; z1: number }
const grow = (e: number): Rect => ({ x0: FOOT.x0 - e, x1: FOOT.x1 + e, z0: FOOT.z0 - e, z1: FOOT.z1 + e });

function facesFor({ x0, x1, z0, z1 }: Rect): Face[] {
  return [
    { w: x1 - x0, n: [0, 0, -1], p: (u, y, d) => [x1 - u, y, z0 - d] },
    { w: x1 - x0, n: [0, 0, 1], p: (u, y, d) => [x0 + u, y, z1 + d] },
    { w: z1 - z0, n: [1, 0, 0], p: (u, y, d) => [x1 + d, y, z1 - u] },
    { w: z1 - z0, n: [-1, 0, 0], p: (u, y, d) => [x0 - d, y, z0 + u] },
  ];
}

function faceBox(b: Builder, f: Face, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, mat: number, seed = 0) {
  const a = f.p(u0, y0, d0), c = f.p(u1, y1, d1);
  b.box(Math.min(a[0], c[0]), y0, Math.min(a[2], c[2]), Math.max(a[0], c[0]), y1, Math.max(a[2], c[2]), mat, seed);
}

interface Tier { r: Rect; bottom: number; top: number; floors: number; bays: [number, number]; corner: number; pier: number; fine: boolean; detail: boolean }
/** The central shaft under the suite, stepping outwards towards the street. */
const SHAFT: Tier[] = [
  { r: grow(0), bottom: -21.0, top: -0.9, floors: 6, bays: [3, 3], corner: 1.0, pier: 0.62, fine: true, detail: true },
  { r: grow(2), bottom: -61.6, top: -21.6, floors: 12, bays: [4, 4], corner: 1.3, pier: 0.7, fine: false, detail: true },
  { r: grow(5.5), bottom: -142.2, top: -62.2, floors: 24, bays: [6, 6], corner: 1.6, pier: 0.8, fine: false, detail: false },
  { r: grow(13), bottom: GROUND_Y, top: -142.8, floors: 9, bays: [8, 8], corner: 2.2, pier: 1.0, fine: false, detail: false },
];
/** Two slender wings reaching north, so there are walls to look down along. */
const WINGS: Tier[][] = [-1, 1].map((s) => {
  const rect = (a: number, b: number, z0: number, z1: number): Rect => ({ x0: Math.min(s * a, s * b), x1: Math.max(s * a, s * b), z0, z1 });
  return [
    { r: rect(7.0, 10.8, -12.8, -1.0), bottom: -22.0, top: -9.5, floors: 4, bays: [2, 4], corner: 0.55, pier: 0.42, fine: true, detail: true },
    { r: rect(6.6, 12.4, -14.6, 0.6), bottom: -143.0, top: -22.6, floors: 34, bays: [2, 5], corner: 0.75, pier: 0.5, fine: false, detail: true },
  ];
});

function buildShell(lights: LightDot[]) {
  const b = new Builder();
  const glass = new Builder();
  const rnd = mulberry32(365);

  const stack = (tiers: Tier[]) => tiers.forEach((t, ti) => {
    const faces = facesFor(t.r);
    const fh = (t.top - t.bottom) / t.floors;
    // solid core behind the glass
    b.box(t.r.x0 + 0.55, t.bottom, t.r.z0 + 0.55, t.r.x1 - 0.55, t.top, t.r.z1 - 0.55, H.granite);
    faces.forEach((f, fi) => {
      const bays = fi < 2 ? t.bays[0] : t.bays[1];
      const bay = (f.w - 2 * t.corner - (bays - 1) * t.pier) / bays;
      // piers
      faceBox(b, f, 0, t.corner, t.bottom, t.top, -0.6, 0, H.stone);
      faceBox(b, f, f.w - t.corner, f.w, t.bottom, t.top, -0.6, 0, H.stone);
      for (let i = 1; i < bays; i++) {
        const u = t.corner + i * bay + (i - 1) * t.pier;
        faceBox(b, f, u, u + t.pier, t.bottom, t.top, -0.6, 0, H.stone);
        // the raised rib and its stepped finial
        faceBox(b, f, u + t.pier * 0.36, u + t.pier * 0.64, t.bottom, t.top - 0.7, 0, 0.13, H.stone);
        faceBox(b, f, u + t.pier * 0.28, u + t.pier * 0.72, t.top - 0.7, t.top - 0.45, 0, 0.18, H.gold);
        faceBox(b, f, u + t.pier * 0.40, u + t.pier * 0.60, t.top - 0.45, t.top - 0.1, 0, 0.14, H.gold);
      }
      for (const c of [t.corner * 0.3, f.w - t.corner * 0.3 - 0.14]) faceBox(b, f, c, c + 0.14, t.bottom, t.top, 0, 0.1, H.stone);

      for (let k = 0; k < t.floors; k++) {
        const fb = t.bottom + k * fh;
        const sill = fb + fh * 0.24;
        const head = fb + fh * 0.90;
        for (let i = 0; i < bays; i++) {
          const u0 = t.corner + i * (bay + t.pier);
          const u1 = u0 + bay;
          faceBox(b, f, u0, u1, fb, sill, -0.6, -0.14, H.granite);
          faceBox(b, f, u0, u1, head, fb + fh, -0.6, -0.14, H.granite);
          const seed = Math.floor(rnd() * 990) + 1;
          const w = u1 - u0, hh = head - sill;
          const data = (uu: number, vv: number) => [uu, vv, w, Math.round(hh * 10) * 1000 + seed];
          glass.quad(f.p(u0, sill, -0.34), f.p(u1, sill, -0.34), f.p(u1, head, -0.34), f.p(u0, head, -0.34), 0, [
            data(0, 0), data(w, 0), data(w, hh), data(0, hh),
          ]);
          if (t.detail) {
            // sill with its cushion of snow
            faceBox(b, f, u0 - 0.04, u1 + 0.04, sill - 0.12, sill, -0.34, 0.02, H.stone);
            faceBox(b, f, u0 + 0.02, u1 - 0.02, sill, sill + 0.06 + rnd() * 0.05, -0.3, 0.0, H.snow);
            // gilded chevrons on the spandrel
            const mu = (u0 + u1) / 2, y = fb + fh * 0.04, s = Math.min(0.9, w * 0.32);
            for (let c = 0; c < 2; c++) {
              const yy = y + c * 0.22;
              b.quad(f.p(mu - s, yy + 0.26, -0.13), f.p(mu, yy, -0.13), f.p(mu, yy + 0.09, -0.13), f.p(mu - s, yy + 0.35, -0.13), H.gold);
              b.quad(f.p(mu, yy, -0.13), f.p(mu + s, yy + 0.26, -0.13), f.p(mu + s, yy + 0.35, -0.13), f.p(mu, yy + 0.09, -0.13), H.gold);
            }
          }
          if (t.fine) {
            // slim bronze frame and glazing bars in real geometry
            const d0 = -0.335, d1 = -0.28, k0 = 0.055;
            faceBox(b, f, u0, u0 + k0, sill, head, d0, d1, H.gold);
            faceBox(b, f, u1 - k0, u1, sill, head, d0, d1, H.gold);
            faceBox(b, f, u0, u1, head - k0, head, d0, d1, H.gold);
            faceBox(b, f, (u0 + u1) / 2 - 0.028, (u0 + u1) / 2 + 0.028, sill, head, d0, d1, H.iron);
            faceBox(b, f, u0, u1, sill + hh * 0.66, sill + hh * 0.66 + 0.05, d0, d1, H.iron);
          }
        }
      }
    });

    // ledge: the roof of the next tier down, with parapet, snow, finials, firs
    if (ti < tiers.length - 1) {
      const lower = tiers[ti + 1];
      const r = lower.r;
      const y = t.bottom;
      b.box(r.x0 - 0.2, lower.top, r.z0 - 0.2, r.x1 + 0.2, y - 0.18, r.z1 + 0.2, H.stone);
      b.box(r.x0, y - 0.18, r.z0, r.x1, y, r.z1, H.snow);
      ledge(r, y, lower.top);
      if (ti < 2) {
        const tz0 = r.z0 + 0.95;
        for (const [x, z] of [[r.x0 + 0.95, tz0], [r.x1 - 0.95, tz0], [r.x1 - 0.95, r.z1 - 0.95]]) fir(x, y, z);
      }
    }
  });

  const fir = (x: number, y: number, z: number) => {
    b.block(x, y, z, 0.6, 0.45, 0.6, H.iron);
    for (let c = 0; c < 4; c++)
      b.add(new THREE.ConeGeometry(0.72 - c * 0.14, 0.85, 10), new THREE.Matrix4().makeTranslation(x, y + 0.75 + c * 0.45, z), H.pine);
    for (let i = 0; i < 34; i++) {
      const tt = i / 34, a = i * 2.39996;
      const rr = 0.66 * (1 - tt) + 0.08;
      const c = i % 6 === 0 ? [2.8, 0.4, 0.2] : i % 7 === 0 ? [0.5, 1.2, 2.8] : [2.6, 1.8, 0.7];
      lights.push({ x: x + Math.cos(a) * rr, y: y + 0.5 + tt * 1.85, z: z + Math.sin(a) * rr, r: c[0], g: c[1], b: c[2], size: 0.07, twinkle: 0.55 });
    }
  };

  const ledge = (r: Rect, y: number, lowerTop: number) => {
    facesFor(r).forEach((f) => {
      faceBox(b, f, -0.2, f.w + 0.2, lowerTop + 0.12, lowerTop + 0.24, 0.2, 0.27, H.gold);
      faceBox(b, f, 0, f.w, y, y + 0.55, -0.28, 0, H.stone);
      faceBox(b, f, -0.05, f.w + 0.05, y + 0.55, y + 0.66, -0.34, 0.05, H.snow);
      for (let u = 0.9; u < f.w - 0.8; u += 1.7) {
        const p = f.p(u, y + 0.82, -0.12);
        lights.push({ x: p[0], y: p[1], z: p[2], r: 2.6, g: 1.7, b: 0.65, size: 0.16, twinkle: 0.25 });
      }
      for (let u = 0; u <= f.w - 0.4; u += 1.1) faceBox(b, f, u + 0.1, u + 0.4, lowerTop - 0.3, lowerTop, 0, 0.18, H.stone);
    });
    for (const cx of [r.x0, r.x1])
      for (const cz of [r.z0, r.z1]) finial(cx, y - 0.2, cz);
  };

  const finial = (cx: number, y: number, cz: number) => {
    b.block(cx, y, cz, 1.0, 1.7, 1.0, H.stone);
    b.block(cx, y + 1.5, cz, 0.72, 0.9, 0.72, H.stone);
    b.block(cx, y + 2.4, cz, 0.45, 0.8, 0.45, H.gold);
    b.add(new THREE.SphereGeometry(0.21, 12, 8), new THREE.Matrix4().makeTranslation(cx, y + 3.38, cz), H.lamp);
    b.block(cx, y + 2.39, cz, 0.8, 0.06, 0.8, H.snow);
  };

  stack(SHAFT);
  for (const wing of WINGS) {
    stack(wing);
    // the wing's summit: snow, a stepped lantern with a copper cap, and firs
    const t = wing[0];
    const r = t.r;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    b.box(r.x0 - 0.15, t.top, r.z0 - 0.15, r.x1 + 0.15, t.top + 0.35, r.z1 + 0.15, H.stone);
    b.box(r.x0, t.top + 0.35, r.z0, r.x1, t.top + 0.42, r.z1, H.snow);
    ledge(r, t.top + 0.42, t.top);
    b.block(cx, t.top + 0.4, cz, 2.0, 1.6, 2.0, H.stone);
    b.block(cx, t.top + 2.0, cz, 1.2, 1.5, 1.2, H.lamp);
    for (const dx of [-1, 0, 1])
      for (const dz of [-1, 0, 1]) if (dx || dz) b.block(cx + dx * 0.66, t.top + 2.0, cz + dz * 0.66, 0.2, 1.6, 0.2, H.gold);
    b.block(cx, t.top + 3.6, cz, 1.7, 0.3, 1.7, H.gold);
    b.add(new THREE.ConeGeometry(1.15, 2.2, 4), new THREE.Matrix4().compose(new THREE.Vector3(cx, t.top + 5.0, cz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4), new THREE.Vector3(1, 1, 1)), H.verdigris);
    b.add(new THREE.CylinderGeometry(0.03, 0.08, 2.4, 6), new THREE.Matrix4().makeTranslation(cx, t.top + 7.2, cz), H.gold);
    for (const z of [r.z0 + 1.7, r.z0 + 3.4, r.z1 - 1.7]) fir(cx, t.top + 0.42, z);
    // garlands of bulbs looping along the wing roof
    for (let i = 0; i <= 60; i++) {
      const u = i / 60;
      const z = r.z0 + u * (r.z1 - r.z0);
      for (const x of [r.x0 + 0.25, r.x1 - 0.25])
        lights.push({ x, y: t.top + 2.0 - Math.abs(Math.sin(u * Math.PI * 5)) * 0.7, z, r: 2.8, g: 1.8, b: 0.6, size: 0.09, twinkle: 0.4 });
    }
  }

  // the great cornice under the balcony, with dentils and brackets
  const top = facesFor(grow(0));
  top.forEach((f) => {
    faceBox(b, f, -0.05, f.w + 0.05, -0.92, -0.70, -0.55, 0.05, H.stone);
    faceBox(b, f, -0.07, f.w + 0.07, -0.72, -0.66, -0.55, 0.08, H.gold);
    faceBox(b, f, -0.10, f.w + 0.10, -0.66, -0.45, -0.55, 0.11, H.stone);
    faceBox(b, f, -0.15, f.w + 0.15, -0.45, -0.27, -0.55, 0.16, H.stone);
    // snow only on the lip that projects beyond the footprint
    for (let u = -0.14; u < f.w + 0.1; u += 0.37) faceBox(b, f, u, u + 0.38, -0.27, -0.235 + rnd() * 0.03, 0.02, 0.13 + rnd() * 0.05, H.snow);
    for (let u = 0.15; u < f.w - 0.15; u += 0.34) faceBox(b, f, u, u + 0.17, -1.06, -0.92, 0.0, 0.12, H.stone);
    for (let u = 0.45; u < f.w; u += (f.w - 0.9) / 4) {
      faceBox(b, f, u - 0.16, u + 0.16, -1.32, -0.92, -0.1, 0.34, H.stone);
      faceBox(b, f, u - 0.12, u + 0.12, -1.66, -1.32, -0.1, 0.22, H.stone);
      faceBox(b, f, u - 0.08, u + 0.08, -2.02, -1.66, -0.1, 0.12, H.gold);
    }
    // warm downlights tucked under the cornice
    for (let u = 1.4; u < f.w - 1; u += 2.2) {
      const p = f.p(u, -1.0, 0.2);
      lights.push({ x: p[0], y: p[1], z: p[2], r: 3.4, g: 2.0, b: 0.7, size: 0.13, twinkle: 0.05 });
    }
  });

  // gilded eagles leaning out over the city from the corners
  // head in profile: a serrated ruff, an open hooked beak and a heavy brow
  const profile = new THREE.Shape();
  const outline: [number, number][] = [
    [-0.36, -0.70], [-0.08, -0.50], [-0.04, -0.68], [0.20, -0.44], [0.27, -0.61], [0.47, -0.36], [0.57, -0.50],
    [0.72, -0.27], [0.96, -0.22], [1.24, -0.31], [1.36, -0.21], [1.06, -0.10], [0.98, -0.02], [1.32, -0.07],
    [1.46, -0.20], [1.50, -0.47], [1.66, -0.28], [1.69, -0.04], [1.56, 0.14], [1.30, 0.23], [1.12, 0.26],
    [1.00, 0.43], [0.70, 0.52], [0.40, 0.52], [0.18, 0.45], [0.10, 0.64], [-0.06, 0.45], [-0.20, 0.60], [-0.36, 0.40],
  ];
  outline.forEach(([x, y], i) => (i ? profile.lineTo(x, y) : profile.moveTo(x, y)));
  profile.closePath();
  const corners: [number, number, number][] = [
    [FOOT.x1, FOOT.z0, -1], [FOOT.x0, FOOT.z0, 1], [FOOT.x1, FOOT.z1, 1], [FOOT.x0, FOOT.z1, -1],
  ];
  for (const [cx, cz] of corners) {
    const sx = Math.sign(cx), sz = cz < 0 ? -1 : 1;
    const yaw = Math.atan2(-sz, sx); // local +x points diagonally outwards
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    // held well out on a stone beam, so it can be admired over the balustrade
    const OUT = 1.05, BIG = 1.35;
    const corner = new THREE.Vector3(cx, -1.72, cz);
    const base = new THREE.Vector3(OUT, 0, 0).applyQuaternion(q).add(corner);
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).multiplyScalar(BIG).applyQuaternion(q).add(base);
    const mtx = (x: number, y: number, z: number, s = 1, rz = 0) =>
      new THREE.Matrix4().compose(at(x, y, z), q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rz)), new THREE.Vector3(s, s, s).multiplyScalar(BIG));
    const along = (out: number, y: number) => new THREE.Matrix4().compose(new THREE.Vector3(out, y, 0).applyQuaternion(q).add(corner), q, new THREE.Vector3(1, 1, 1));
    b.add(new THREE.BoxGeometry(1.5, 0.46, 0.55), along(0.3, -0.46), H.stone);
    b.add(new THREE.BoxGeometry(1.6, 0.09, 0.62), along(0.3, -0.19), H.gold);
    const head = new THREE.ExtrudeGeometry(profile, { depth: 0.26, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.09, bevelSegments: 2 }).translate(0, 0, -0.13);
    b.add(head, mtx(0.12, 0, 0), H.gold);
    for (const side of [-1, 1]) {
      // rows of pointed feathers lying back along the neck
      for (let row = 0; row < 3; row++) {
        for (let k = 0; k < 4 - row; k++) {
          // flat blades, wide at the root and pointed at the tip
          const feather = new THREE.ConeGeometry(0.135, 0.58 - row * 0.07, 4).scale(1, 1, 0.3);
          b.add(feather, mtx(0.10 + row * 0.27 + k * 0.035, -0.30 + k * 0.23 + row * 0.05, side * (0.235 - row * 0.008), 1, Math.PI / 2 + 0.22 - k * 0.09), H.gold);
        }
      }
      // a deep-set eye under a heavy, slanting brow, and the nostril on the cere
      b.add(new THREE.SphereGeometry(0.062, 10, 8), mtx(1.02, 0.17, side * 0.205), H.iron);
      b.add(new THREE.SphereGeometry(0.018, 8, 6), mtx(1.045, 0.185, side * 0.262), H.lamp);
      b.add(new THREE.BoxGeometry(0.56, 0.09, 0.10), mtx(1.00, 0.29, side * 0.235, 1, -0.27), H.gold);
      b.add(new THREE.BoxGeometry(0.34, 0.045, 0.07), mtx(0.93, 0.08, side * 0.225, 1, 0.16), H.gold);
      b.add(new THREE.BoxGeometry(0.075, 0.026, 0.016), mtx(1.45, 0.10, side * 0.228, 1, 0.5), H.iron);
    }
    // a little snow caught on the crown
    b.add(new THREE.SphereGeometry(0.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.55, 0.22, 0.55), mtx(0.52, 0.53, 0), H.snow);
    b.add(new THREE.BoxGeometry(0.7, 1.25, 0.8), mtx(-0.34, -0.1, 0), H.stone);
  }

  // street level: the lit canopy and the red carpet
  const z = SHAFT[3].r.z0;
  b.box(-6, -173.2, z - 7, 6, -172.4, z, H.gold);
  b.box(-6, -172.4, z - 7, 6, -172.2, z, H.snow);
  b.box(-5.6, -173.35, z - 6.6, 5.6, -173.2, z - 0.4, H.lamp);
  b.box(-1.6, GROUND_Y, z - 16, 1.6, GROUND_Y + 0.25, z, H.carpet);
  for (const x of [-5.5, 5.5]) b.box(x - 0.2, GROUND_Y, z - 6.8, x + 0.2, -173.2, z - 6.4, H.gold);
  for (let i = -12; i <= 12; i++) lights.push({ x: i * 0.48, y: -172.7, z: z - 7.15, r: 4, g: 2.8, b: 1.0, size: 0.4, twinkle: 0.5 });
  for (let i = 0; i < 7; i++)
    for (const x of [-2.2, 2.2]) lights.push({ x, y: GROUND_Y + 1.2, z: z - 2 - i * 2.2, r: 3, g: 2.0, b: 0.8, size: 0.45, twinkle: 0.1 });

  return { shell: b.build(), glass: glass.build() };
}

function shellMaterial(shared: Shared) {
  return new THREE.ShaderMaterial({
    uniforms: { uFlash: shared.uFlash, uBurstPos: shared.uBurstPos, uBurstCol: shared.uBurstCol, uTime: shared.uTime, uNoise: shared.uNoise },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute float aMat;
      varying vec3 vW, vN;
      varying float vMat;
      void main() {
        vW = position;
        vN = normal;
        vMat = aMat;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform sampler2D uNoise;
      uniform float uTime;
      varying vec3 vW, vN;
      varying float vMat;
      ${HASH}
      ${SKY}
      ${HAZE}
      ${BURST_LIGHT}
      const vec3 KEY = vec3(-0.452, 0.623, 0.638);
      float up(float y, float ledge, float reach) { float d = y - ledge; return d > -0.3 ? exp(-max(d, 0.0) / reach) : 0.0; }
      void main() {
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        int m = int(vMat + 0.5);
        vec3 V = normalize(cameraPosition - vW);
        float along = abs(n.x) > 0.5 ? vW.z : vW.x;
        vec2 suv = abs(n.y) > 0.5 ? vW.xz : vec2(along, vW.y);
        vec4 nz = texture2D(uNoise, suv / 5.3);
        vec4 nf = texture2D(uNoise, suv / 0.9);
        vec3 alb = vec3(0.34, 0.275, 0.20);
        float spec = 0.0;
        if (m == 0) {
          // limestone blocks with fine joints and grain
          vec2 bc = vec2(along / 1.15, vW.y / 0.52);
          bc.x += 0.5 * mod(floor(bc.y), 2.0);
          vec2 fw = fwidth(bc);
          vec2 j = smoothstep(vec2(0.0), fw * 1.2 + vec2(0.008, 0.016), min(fract(bc), 1.0 - fract(bc)));
          float joint = mix(j.x * j.y, 0.93, smoothstep(0.15, 0.5, max(fw.x, fw.y)));
          alb *= (0.62 + 0.38 * joint) * (0.86 + 0.28 * hash12(floor(bc))) * (0.86 + 0.28 * nz.r) * (0.93 + 0.14 * nf.b);
        } else if (m == 1) {
          alb = vec3(0.060, 0.070, 0.085) * (0.8 + 0.5 * nz.g);
          spec = 0.18;
        } else if (m == 2) {
          alb = vec3(0.62, 0.40, 0.11) * (0.85 + 0.3 * nz.g);
          spec = 1.0;
        } else if (m == 3) {
          alb = vec3(0.030, 0.028, 0.030);
          spec = 0.4;
        } else if (m == 4) {
          alb = vec3(0.60, 0.68, 0.84) * (0.86 + 0.24 * nz.r);
        } else if (m == 6) {
          alb = vec3(0.018, 0.072, 0.040) * (0.6 + 0.9 * nf.b);
        } else if (m == 7) {
          alb = vec3(0.30, 0.012, 0.012);
        } else if (m == 8) {
          alb = vec3(0.070, 0.240, 0.195) * (0.8 + 0.4 * nz.g);
          spec = 0.25;
        }
        vec3 col;
        if (m == 5) {
          // a globe of amber glass: bright core, softer towards its rim
          float core = abs(dot(n, normalize(cameraPosition - vW)));
          col = vec3(1.0, 0.55, 0.17) * (0.55 + 1.15 * core * core);
        } else {
          vec3 light = vec3(0.060, 0.080, 0.145) + vec3(0.16, 0.20, 0.35) * max(dot(n, KEY), 0.0)
                     + vec3(0.14, 0.18, 0.30) * max(dot(n, MOON_DIR), 0.0);
          light += vec3(0.20, 0.095, 0.035) * max(-n.y * 0.5 + 0.5, 0.0);
          light += vec3(0.50, 0.24, 0.08) * exp(-max(vW.y - (-180.0), 0.0) / 22.0);
          // floodlights on each ledge and a warm row beneath the cornice
          float wash = up(vW.y, -21.0, 6.5) + up(vW.y, -61.6, 11.0) + up(vW.y, -142.2, 16.0);
          if (abs(vW.x) > 6.3 && vW.y < -8.0) wash += up(vW.y, -22.0, 5.0);
          float pools = 0.72 + 0.28 * cos(along * 2.05);
          light += vec3(1.0, 0.60, 0.25) * wash * pools * (1.0 - 0.7 * abs(n.y)) * 1.15;
          if (vW.y < -0.9) light += vec3(1.0, 0.64, 0.30) * exp((vW.y + 0.9) / 3.0) * (0.55 + 0.45 * cos(along * 2.85)) * 0.85;
          col = alb * light;
          if (spec > 0.0) {
            vec3 R = reflect(-V, n);
            vec3 env = skyGradient(R) * 2.2 + vec3(0.35, 0.18, 0.06) * max(-R.y, 0.0) + vec3(1.0, 0.70, 0.34) * pow(max(dot(R, KEY), 0.0), 18.0) * 0.9
                     + vec3(1.0, 0.66, 0.30) * pow(max(dot(R, vec3(0.0, -0.8, -0.6)), 0.0), 4.0) * 0.55;
            col += alb * env * spec * 1.6 + vec3(0.7, 0.8, 1.0) * pow(max(dot(R, MOON_DIR), 0.0), 80.0) * spec * 0.6;
          }
          if (m == 4) col += vec3(0.6, 0.75, 1.0) * step(0.985, nf.a) * 0.25 * (0.5 + 0.5 * sin(uTime * 3.0 + nf.r * 40.0)) * (1.0 - smoothstep(4.0, 16.0, distance(vW, cameraPosition)));
          col += alb * burstLight(vW, n) * 1.6;
        }
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
    side: THREE.DoubleSide,
  });
}

function glassMaterial(shared: Shared) {
  return new THREE.ShaderMaterial({
    uniforms: { uFlash: shared.uFlash, uTime: shared.uTime, uBurstCol: shared.uBurstCol },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute vec4 aData;
      varying vec3 vW, vN;
      varying vec4 vWin;
      void main() {
        vW = position;
        vN = normal;
        vWin = aData;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform float uTime;
      uniform vec3 uBurstCol[4];
      varying vec3 vW, vN;
      varying vec4 vWin;
      ${HASH}
      ${SKY}
      ${HAZE}

      vec3 room(vec3 o, vec3 d, float w, float h, float seed, float lit) {
        vec3 lo = vec3(-0.45, -0.75, 0.0), hi = vec3(w + 0.45, h + 0.3, 4.4);
        vec3 t3 = (mix(lo, hi, step(vec3(0.0), d)) - o) / d;
        float t = min(min(t3.x, t3.y), t3.z);
        vec3 p = o + d * t;
        float kind = hash11(seed * 1.73);
        vec3 wall = kind < 0.35 ? vec3(0.62, 0.45, 0.27) : kind < 0.55 ? vec3(0.09, 0.27, 0.19)
                  : kind < 0.72 ? vec3(0.40, 0.09, 0.07) : kind < 0.88 ? vec3(0.66, 0.60, 0.48) : vec3(0.11, 0.17, 0.34);
        vec3 lampAt = vec3(w * (0.18 + 0.64 * hash11(seed * 3.1)), 0.95, 3.6);
        vec3 alb;
        if (t == t3.y && d.y < 0.0) {
          alb = vec3(0.17, 0.085, 0.040) * (0.8 + 0.4 * step(0.5, fract(p.x * 2.2 + floor(p.z * 1.3) * 0.5)));
          if (abs(p.x - w * 0.5) < w * 0.36 && abs(p.z - 2.3) < 1.3) alb = vec3(0.20, 0.05, 0.045);
        } else if (t == t3.y) {
          alb = vec3(0.70, 0.62, 0.48);
        } else {
          alb = wall;
          if (t == t3.z) {
            // a picture and a headboard or sideboard against the back wall
            vec2 q = vec2(p.x - w * 0.5, p.y - 1.45);
            if (abs(q.x) < 0.5 && abs(q.y) < 0.34) alb = abs(q.x) < 0.43 && abs(q.y) < 0.27 ? vec3(0.08, 0.14, 0.24) + 0.25 * vec3(0.8, 0.5, 0.2) * step(q.y, -0.02 + 0.08 * sin(q.x * 9.0)) : vec3(0.75, 0.52, 0.16);
            if (p.y < 0.35 && abs(p.x - w * 0.5) < w * 0.33) alb = vec3(0.14, 0.06, 0.03);
          } else {
            alb *= 0.82 + 0.18 * step(0.5, fract(p.z * 2.4));
          }
          if (p.y < -0.6) alb = vec3(0.10, 0.055, 0.03);
        }
        float d2 = dot(p - lampAt, p - lampAt);
        vec3 light = vec3(1.0, 0.66, 0.34) * (2.5 / (1.0 + d2 * 0.45)) + vec3(0.28, 0.19, 0.11);
        vec3 col = alb * light * lit;
        // the lamp shade itself, seen against the back of the room
        float tl = (lampAt.z - o.z) / d.z;
        if (tl < t) {
          vec3 q = o + d * tl - lampAt;
          float halfW = 0.17 - q.y * 0.32;
          if (abs(q.y) < 0.18 && abs(q.x) < halfW) col = vec3(1.0, 0.62, 0.24) * 2.6 * lit + vec3(0.02);
          if (q.y < -0.18 && q.y > -0.55 && abs(q.x) < 0.03) col = vec3(0.10, 0.06, 0.02) * lit;
          if (q.y < -0.55 && q.y > -1.7 && abs(q.x) < 0.42) col = vec3(0.045, 0.022, 0.014) * (0.3 + lit);
        }
        // here and there, people watching for midnight with a glass in hand
        if (hash11(seed * 5.9) > 0.80 && lit > 0.3) {
          float tp = (0.75 - o.z) / d.z;
          if (tp < t) {
            vec3 q = o + d * tp;
            float sway = 0.035 * sin(uTime * 0.7 + seed);
            float m = 0.0;
            for (int i = 0; i < 2; i++) {
              float cx = w * 0.5 + (i == 0 ? -0.27 : 0.24) + sway * (i == 0 ? 1.0 : -0.6) + (hash11(seed * 7.0) - 0.5) * w * 0.3;
              float tall = i == 0 ? 1.06 : 0.92;
              vec2 r = vec2(q.x - cx, q.y - tall);
              m = max(m, step(length(r / vec2(0.115, 0.14)), 1.0));
              m = max(m, step(abs(r.x), 0.235 - 0.11 * smoothstep(-0.34, -0.2, r.y) - 0.04 * smoothstep(-0.6, -1.1, r.y)) * step(r.y, -0.17));
            }
            col = mix(col, vec3(0.012, 0.007, 0.006), m);
          }
        }
        return col;
      }

      void main() {
        vec3 N = normalize(vN);
        vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N));
        vec3 V = normalize(vW - cameraPosition);
        float w = vWin.z;
        float h = floor(vWin.w / 1000.0) / 10.0;
        float seed = mod(vWin.w, 1000.0);
        vec3 o = vec3(vWin.x, vWin.y, 0.0);
        vec3 d = vec3(dot(V, T), V.y, max(-dot(V, N), 0.04));
        float r = hash11(seed * 0.771);
        float lit = r < 0.58 ? 0.75 + 0.5 * hash11(seed * 4.4) : r < 0.68 ? 0.22 : 0.0;
        vec3 col = lit > 0.0 ? room(o, d, w, h, seed, lit) : vec3(0.004, 0.007, 0.016);

        // curtains hanging just inside the glass
        float tc = 0.16 / d.z;
        vec3 c = o + d * tc;
        float open = 0.035 + 0.22 * hash11(seed * 2.9);
        float drape = max(step(c.x, w * open * (0.7 + 0.3 * smoothstep(0.0, 0.9, c.y / h))), step(w * (1.0 - open * (0.7 + 0.3 * smoothstep(0.0, 0.9, c.y / h))), c.x));
        drape = max(drape, step(h - 0.22, c.y));
        if (drape > 0.5 && c.y < h) {
          float fold = 0.55 + 0.45 * sin(c.x * 26.0 + sin(c.x * 11.0) * 2.0);
          vec3 cloth = hash11(seed * 8.1) < 0.5 ? vec3(0.22, 0.030, 0.038) : hash11(seed * 9.3) < 0.5 ? vec3(0.035, 0.12, 0.09) : vec3(0.42, 0.30, 0.16);
          col = cloth * fold * (0.10 + 0.85 * lit * (0.6 + 0.4 * c.y / h));
        }
        // glass: sky in the reflection, the moon, the odd burst of fireworks
        vec3 R = reflect(V, N);
        float fres = 0.04 + 0.96 * pow(1.0 - max(-dot(V, N), 0.0), 4.0);
        col = col * (1.0 - fres) + skyGradient(R) * (0.25 + fres);
        col += (uBurstCol[0] + uBurstCol[1] * 0.6) * 0.035 * (0.4 + fres * 2.0);
        col += vec3(0.5, 0.6, 0.85) * pow(max(dot(R, MOON_DIR), 0.0), 40.0) * 0.25;
        // frost creeping in from the corners
        vec2 q = vec2(min(vWin.x, w - vWin.x), vWin.y);
        float frost = smoothstep(0.62, 0.0, length(q * vec2(1.0, 1.7))) * (0.5 + 0.5 * hash12(floor(vWin.xy * 60.0)));
        col = mix(col, vec3(0.085, 0.110, 0.180) + col * 0.3, frost * 0.5 * (1.0 - smoothstep(20.0, 60.0, distance(vW, cameraPosition))));
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
  });
}

/** Vertical marquee lettering. Red: letters, green: bulbs, blue: chase order. */
function signTexture() {
  const W = 256, Ht = 1536;
  const { c, g } = canvas2d(W, Ht);
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, Ht);
  g.strokeStyle = '#f00';
  g.fillStyle = '#f00';
  g.lineWidth = 7;
  g.strokeRect(34, 34, W - 68, Ht - 68);
  g.lineWidth = 3;
  g.strokeRect(48, 48, W - 96, Ht - 96);
  g.font = 'bold 176px "Didot", "Bodoni 72", "Playfair Display", Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 8;
  'HOTEL'.split('').forEach((ch, i) => {
    const y = 262 + i * 232;
    g.strokeText(ch, W / 2, y);
    g.fillText(ch, W / 2, y);
  });
  for (const y of [112, Ht - 112]) {
    for (let k = -3; k <= 3; k++) {
      g.save();
      g.translate(W / 2, y + (y < 200 ? 28 : -28));
      g.rotate((k * 0.38) + (y < 200 ? 0 : Math.PI));
      g.fillRect(-3, -62, 6, 44);
      g.restore();
    }
  }
  const bulbs: [number, number][] = [];
  for (let x = 18; x <= W - 18; x += 44) bulbs.push([x, 16]);
  for (let y = 60; y <= Ht - 60; y += 44) bulbs.push([W - 16, y]);
  for (let x = W - 18; x >= 18; x -= 44) bulbs.push([x, Ht - 16]);
  for (let y = Ht - 60; y >= 60; y -= 44) bulbs.push([16, y]);
  bulbs.forEach(([x, y], i) => {
    g.fillStyle = `rgb(0,255,${(i % 4) * 64})`;
    g.beginPath();
    g.arc(x, y, 10, 0, Math.PI * 2);
    g.fill();
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

function createSign(shared: Shared, shellMat: THREE.Material) {
  const group = new THREE.Group();
  const tex = signTexture();
  // built in the x/y plane, then turned to stand out northwards from the east wing
  const wall = 0;
  const x0 = 2.3, x1 = 4.1, y0 = -31, y1 = -11.5, z = 0;
  const b = new Builder();
  b.box(x0 - 0.12, y0 - 0.15, z - 0.2, x1 + 0.12, y1 + 0.15, z + 0.2, H.iron);
  b.box(x0 - 0.2, y1 + 0.15, z - 0.28, x1 + 0.2, y1 + 0.45, z + 0.28, H.gold);
  b.box(x0 - 0.2, y1 + 0.45, z - 0.26, x1 + 0.2, y1 + 0.55, z + 0.26, H.snow);
  b.add(new THREE.SphereGeometry(0.42, 16, 12), new THREE.Matrix4().makeTranslation((x0 + x1) / 2, y1 + 1.0, z), H.lamp);
  for (const y of [y0 + 1.5, (y0 + y1) / 2, y1 - 1.5]) b.box(wall - 0.1, y - 0.09, z - 0.09, x0, y + 0.09, z + 0.09, H.gold);
  const local = b.build();
  // the frame uses the facade shader, which works in world space
  local.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(8.9, 0, -12.8));
  const frame = new THREE.Mesh(local, shellMat);
  const panels = new THREE.Group();
  panels.position.set(8.9, 0, -12.8);
  panels.rotation.y = Math.PI / 2;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: tex }, uTime: shared.uTime, uFlash: shared.uFlash },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      varying vec2 vUv; varying vec3 vW;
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
      uniform float uTime;
      varying vec2 vUv; varying vec3 vW;
      ${SKY}
      ${HAZE}
      void main() {
        vec3 t = texture2D(uMap, vUv).rgb;
        vec3 col = vec3(0.006, 0.030, 0.022);
        float breathe = 0.92 + 0.08 * sin(uTime * 1.3);
        col = mix(col, vec3(1.0, 0.62, 0.20) * 2.5 * breathe, smoothstep(0.1, 0.8, t.r));
        float chase = 0.5 + 0.5 * cos((t.b * 1.333 - floor(uTime * 6.0) * 0.25) * 6.2831);
        col = mix(col, vec3(1.0, 0.80, 0.46) * (0.45 + 3.6 * smoothstep(0.55, 1.0, chase)), smoothstep(0.35, 0.8, t.g));
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
  });
  const face = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(face, mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z + side * 0.215);
    if (side < 0) m.rotation.y = Math.PI;
    panels.add(m);
  }
  group.add(panels, frame);
  group.traverse((o) => {
    o.renderOrder = 1;
  });
  return { group, texture: tex };
}

export function createHotel(shared: Shared, lights: LightDot[]) {
  const { shell, glass } = buildShell(lights);
  const shellMat = shellMaterial(shared);
  const a = new THREE.Mesh(shell, shellMat);
  a.name = 'hotel-shell';
  const b = new THREE.Mesh(glass, glassMaterial(shared));
  b.name = 'hotel-windows';
  a.renderOrder = b.renderOrder = 1;
  a.frustumCulled = b.frustumCulled = false;
  const sign = createSign(shared, shellMat);
  return { objects: [a, b, sign.group] as THREE.Object3D[], textures: [sign.texture] };
}
