// Procedural anatomy of the Year Whale: a humpback-like body lofted from measured profiles,
// with tubercles, throat grooves, mouth line, eye sockets, knobbed pectoral fins, serrated
// fluke and dorsal fin, all merged into one skinned geometry.
//
// Model space: +Z is forward (snout at z = +20), +Y up, +X the whale's left.
import * as THREE from 'three';
import { clamp, lerp, monotone, smooth } from './shared';

export const SNOUT_Z = 20;
export const BODY_LEN = 42;
export const zOfU = (u: number) => SNOUT_Z - u * BODY_LEN;
export const uOfZ = (z: number) => (SNOUT_Z - z) / BODY_LEN;

/** z of the spine reference point (the eye); the flight path carries this point. */
export const ROOT_Z = 9.3;

// Spine stations, head first. Station 0 is the rigid head.
export const SPINE_Z = [9.3, 6.5, 3.5, 0.5, -2.5, -5.5, -8.5, -11.5, -14.5, -17.5, -20, -22];
export const BONE_FLUKE = 12;
export const BONE_FLUKE_L = 13;
export const BONE_FLUKE_R = 14;
export const BONE_FIN_L = 15; // 15..18
export const BONE_FIN_R = 19; // 19..22
export const BONE_COUNT = 23;

export const FIN_LEN = 13;
export const FIN_V = [0, 0.3, 0.6, 0.85];
export const FIN_ROOT = new THREE.Vector3(3.45, -2.35, 6.2);
export const FIN_DIR = new THREE.Vector3(0.68, -0.42, -0.6).normalize();

/** Rest position of every bone. */
export function boneRest(): THREE.Vector3[] {
  const rest: THREE.Vector3[] = [];
  for (const z of SPINE_Z) rest.push(new THREE.Vector3(0, 0, z));
  rest.push(new THREE.Vector3(0, 0, -22.6));
  rest.push(new THREE.Vector3(4.4, 0, -23.6));
  rest.push(new THREE.Vector3(-4.4, 0, -23.6));
  for (const side of [1, -1]) {
    for (const v of FIN_V) {
      const p = new THREE.Vector3().copy(FIN_DIR).multiplyScalar(v * FIN_LEN).add(FIN_ROOT);
      p.x *= side;
      rest.push(p);
    }
  }
  return rest;
}

// ------------------------------------------------------------------ profiles

const U = [0, 0.006, 0.02, 0.05, 0.1, 0.17, 0.25, 0.34, 0.43, 0.52, 0.62, 0.7, 0.8, 0.88, 0.95, 1];
const TOP = monotone(U, [0.02, 0.3, 0.55, 0.86, 1.3, 1.92, 2.62, 3.32, 3.68, 3.55, 2.98, 2.34, 1.55, 1.05, 0.7, 0.42]);
const BOT = monotone(U, [0.02, 0.48, 0.98, 1.62, 2.38, 3.1, 3.66, 4.1, 4.02, 3.52, 2.7, 2.05, 1.34, 0.95, 0.64, 0.4]);
const WID = monotone(U, [0.05, 0.85, 1.55, 2.38, 3.14, 3.68, 4.08, 4.36, 4.24, 3.74, 2.86, 2.06, 1.16, 0.68, 0.48, 0.36]);
const NTOP = monotone(U, [2, 2.2, 2.4, 2.7, 2.7, 2.5, 2.3, 2.15, 2.05, 2, 2, 2, 2, 2, 2, 2]);
const NBOT = monotone(U, [2, 2.2, 2.2, 2.2, 2.2, 2.15, 2.1, 2.05, 2, 2, 2, 2, 2, 2, 2, 2]);

/** Mouth line height as a function of u; upturned at the corner for a gentle smile. */
export const MOUTH = monotone(
  [0, 0.02, 0.07, 0.13, 0.19, 0.235, 0.27, 0.29, 0.31],
  [0.02, 0.2, 0.34, 0.08, -0.6, -1.3, -1.68, -1.62, -1.36],
);

const BELLY_EDGE = monotone([0, 0.2, 0.4, 0.6, 0.8, 1], [1.5, 1.4, 1.14, 0.86, 0.66, 0.9]);

function topAt(u: number) {
  // Splash guard around the blowholes and the hump that carries the dorsal fin.
  return TOP(u) + 0.34 * Math.exp(-(((u - 0.205) / 0.022) ** 2)) + 0.3 * Math.exp(-(((u - 0.655) / 0.04) ** 2));
}

/** Undisplaced surface point. theta is measured from the top toward +X. */
export function surfacePoint(u: number, theta: number, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const n = c >= 0 ? NTOP(u) : NBOT(u);
  const h = c >= 0 ? topAt(u) : BOT(u);
  const x = WID(u) * Math.sign(s) * Math.abs(s) ** (2 / n);
  const y = h * Math.sign(c) * Math.abs(c) ** (2 / n);
  return out.set(x, y, zOfU(u));
}

/** theta (left side) of the surface point at height y. */
export function thetaAtY(u: number, y: number): number {
  const n = y >= 0 ? NTOP(u) : NBOT(u);
  const h = y >= 0 ? topAt(u) : BOT(u);
  const c = clamp(Math.abs(y) / h, 0, 0.999) ** (n / 2);
  return Math.acos(y >= 0 ? c : -c);
}

export function surfaceNormal(u: number, theta: number, out: THREE.Vector3): THREE.Vector3 {
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const d = new THREE.Vector3();
  surfacePoint(u, theta + 0.02, a);
  surfacePoint(u, theta - 0.02, b);
  surfacePoint(Math.min(1, u + 0.008), theta, c);
  surfacePoint(Math.max(0, u - 0.008), theta, d);
  a.sub(b);
  c.sub(d);
  return out.crossVectors(a, c).normalize();
}

export const EYE_U = 0.262;
export const EYE_Y = -0.34;
export const EYE_R = 0.82;

export interface EyeAnchor {
  center: THREE.Vector3;
  normal: THREE.Vector3;
}

export function eyeAnchor(side: 1 | -1): EyeAnchor {
  const theta = thetaAtY(EYE_U, EYE_Y);
  const p = surfacePoint(EYE_U, theta, new THREE.Vector3());
  const n = surfaceNormal(EYE_U, theta, new THREE.Vector3());
  // Turn the eye a little forward and down so it can meet a viewer beside the head.
  const look = n.clone().add(new THREE.Vector3(0, -0.06, 0.16)).normalize();
  const center = p.addScaledVector(n, -0.43);
  center.x *= side;
  look.x *= side;
  return { center, normal: look };
}

// ------------------------------------------------------------------ geometry builder

interface Vert {
  p: THREE.Vector3;
  /** part, belly, mouth distance, thinness */
  data: [number, number, number, number];
  /** u along body, theta from the belly */
  skin: [number, number];
  uv: [number, number];
  bones: [number, number][];
}

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  data: number[] = [];
  skin: number[] = [];
  uv: number[] = [];
  idx: number[] = [];
  skinIndex: number[] = [];
  skinWeight: number[] = [];
  count = 0;

  push(v: Vert, n: THREE.Vector3): number {
    this.pos.push(v.p.x, v.p.y, v.p.z);
    this.nrm.push(n.x, n.y, n.z);
    this.data.push(...v.data);
    this.skin.push(...v.skin);
    this.uv.push(...v.uv);
    const b = v.bones.filter((e) => e[1] > 1e-4).sort((x, y) => y[1] - x[1]).slice(0, 4);
    let sum = 0;
    for (const e of b) sum += e[1];
    for (let i = 0; i < 4; i++) {
      this.skinIndex.push(b[i] ? b[i][0] : 0);
      this.skinWeight.push(b[i] ? b[i][1] / sum : 0);
    }
    return this.count++;
  }

  /**
   * Adds a (rows x cols) parametric grid with smooth normals. `outward` decides the winding
   * by looking at one probe vertex. Returns the first vertex index.
   */
  grid(
    verts: Vert[][],
    wrap: boolean,
    probe: { r: number; c: number; dir: THREE.Vector3 },
  ): number {
    const R = verts.length;
    const C = verts[0].length;
    const du = new THREE.Vector3();
    const dv = new THREE.Vector3();
    const normals: THREE.Vector3[][] = [];
    for (let r = 0; r < R; r++) {
      const row: THREE.Vector3[] = [];
      for (let c = 0; c < C; c++) {
        let cp = c + 1;
        let cm = c - 1;
        if (wrap) {
          if (cp > C - 1) cp = 1;
          if (cm < 0) cm = C - 2;
        } else {
          cp = Math.min(C - 1, cp);
          cm = Math.max(0, cm);
        }
        const rp = Math.min(R - 1, r + 1);
        const rm = Math.max(0, r - 1);
        du.subVectors(verts[r][cp].p, verts[r][cm].p);
        dv.subVectors(verts[rp][c].p, verts[rm][c].p);
        row.push(new THREE.Vector3().crossVectors(du, dv));
      }
      normals.push(row);
    }
    const flip = normals[probe.r][probe.c].dot(probe.dir) < 0 ? -1 : 1;
    // Degenerate rows (tips) borrow the normal of their neighbour.
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const n = normals[r][c];
        if (n.lengthSq() < 1e-9) n.copy(normals[r > 0 ? r - 1 : r + 1][c]);
        else n.multiplyScalar(flip).normalize();
      }
    }
    const base = this.count;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) this.push(verts[r][c], normals[r][c]);
    for (let r = 0; r < R - 1; r++) {
      for (let c = 0; c < C - 1; c++) {
        const a = base + r * C + c;
        const b = a + C;
        const d = a + 1;
        const e = b + 1;
        if (flip > 0) this.idx.push(a, d, b, b, d, e);
        else this.idx.push(a, b, d, b, e, d);
      }
    }
    return base;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aData', new THREE.Float32BufferAttribute(this.data, 4));
    g.setAttribute('aSkin', new THREE.Float32BufferAttribute(this.skin, 2));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeight, 4));
    g.setIndex(this.idx);
    return g;
  }
}

/** Atlas is 2048 x 2048; rows: body 0..1200, pectoral 1220..1620, fluke 1640..2048 (canvas px). */
export const ATLAS = 2048;
export const ATLAS_BODY_H = 1200;
export const ATLAS_FIN_Y = 1220;
export const ATLAS_FIN_H = 200;
export const ATLAS_FLUKE_Y = 1640;
export const ATLAS_FLUKE_H = 204;
const atlasUv = (px: number, py: number): [number, number] => [px / ATLAS, 1 - py / ATLAS];

function spineWeights(z: number): [number, number][] {
  if (z >= SPINE_Z[0]) return [[0, 1]];
  const last = SPINE_Z.length - 1;
  if (z <= SPINE_Z[last]) return [[last, 1]];
  let i = 0;
  while (z < SPINE_Z[i + 1]) i++;
  const t = (SPINE_Z[i] - z) / (SPINE_Z[i] - SPINE_Z[i + 1]);
  return [
    [i, 1 - t],
    [i + 1, t],
  ];
}

// ------------------------------------------------------------------ body

const tubercles: { c: THREE.Vector3; r: number; h: number; u: number; theta: number }[] = [];
(function placeTubercles() {
  const add = (u: number, theta: number, r: number, h: number) => {
    const c = surfacePoint(u, theta, new THREE.Vector3());
    tubercles.push({ c, r, h, u, theta });
    if (Math.abs(theta) > 0.01 && Math.abs(Math.abs(theta) - Math.PI) > 0.01) {
      tubercles.push({ c: c.clone().setX(-c.x), r, h, u, theta: -theta });
    }
  };
  for (const u of [0.022, 0.048, 0.076, 0.104, 0.132, 0.16]) add(u, 0, 0.25, 0.17);
  for (const u of [0.028, 0.056, 0.086, 0.118, 0.152, 0.188]) add(u, 0.62, 0.23, 0.15);
  for (const u of [0.014, 0.04, 0.07, 0.102, 0.136, 0.17]) add(u, thetaAtY(u, MOUTH(u) + 0.36), 0.2, 0.14);
  for (const u of [0.022, 0.052, 0.084, 0.118, 0.156, 0.196]) add(u, thetaAtY(u, MOUTH(u) - 0.5), 0.25, 0.17);
  add(0.012, Math.PI, 0.4, 0.22);
  add(0.035, Math.PI - 0.3, 0.3, 0.14);
})();

export function tubercleList() {
  return tubercles;
}

/** Throat groove mask and profile. thetaB is measured from the belly midline. */
export function pleatMask(u: number, thetaB: number): number {
  return smooth(0.012, 0.06, u) * (1 - smooth(0.43, 0.53, u)) * (1 - smooth(1.02, 1.3, Math.abs(thetaB)));
}
export const PLEAT_K = 7.0;
function pleatGroove(thetaB: number) {
  const f = thetaB * PLEAT_K + 0.5;
  const d = f - Math.floor(f) - 0.5;
  return Math.exp(-((d / 0.17) ** 2));
}

function addBody(b: Builder): { rows: number; cols: number; base: number } {
  const ROWS = 230;
  const COLS = 289;
  const eyeSurfL = surfacePoint(EYE_U, thetaAtY(EYE_U, EYE_Y), new THREE.Vector3());
  const eyeSurfR = eyeSurfL.clone().setX(-eyeSurfL.x);
  const blow = surfacePoint(0.205, 0, new THREE.Vector3());

  const n = new THREE.Vector3();
  const verts: Vert[][] = [];
  for (let r = 0; r < ROWS; r++) {
    const s = r / (ROWS - 1);
    const u = 0.32 * s + 0.68 * s * s * (1.5 - 0.5 * s);
    const row: Vert[] = [];
    for (let c = 0; c < COLS; c++) {
      const theta = (c / (COLS - 1)) * Math.PI * 2;
      const thetaB = theta - Math.PI;
      const p = surfacePoint(u, theta, new THREE.Vector3());
      surfaceNormal(Math.max(0.004, u), theta, n);
      let disp = 0;

      for (const t of tubercles) {
        const d2 = p.distanceToSquared(t.c);
        if (d2 < t.r * t.r * 6) disp += t.h * Math.exp(-((d2 / (t.r * t.r)) ** 1.3));
      }

      const mouthD = p.y - MOUTH(Math.min(u, 0.31));
      const mouthW = 1 - smooth(0.284, 0.305, u);
      if (u < 0.31) {
        disp -= 0.16 * Math.exp(-((mouthD / 0.13) ** 2)) * mouthW;
        // Upper lip overhang and a full, rounded lower jaw.
        disp += 0.07 * Math.exp(-(((mouthD - 0.3) / 0.16) ** 2)) * mouthW;
        disp += 0.17 * Math.exp(-(((mouthD + 0.6) / 0.42) ** 2)) * mouthW * smooth(0.01, 0.06, u);
      }

      const pm = pleatMask(u, thetaB) * (u < 0.3 ? smooth(-0.55, -1.0, mouthD) : 1);
      if (pm > 0) disp -= 0.13 * pm * pleatGroove(thetaB);

      for (const e of [eyeSurfL, eyeSurfR]) {
        const d = p.distanceTo(e);
        if (d < 2.2) {
          const dy = (p.y - e.y) / Math.max(d, 0.01);
          const upper = smooth(-0.35, 0.55, dy);
          disp -= 0.2 * Math.exp(-((d / 0.76) ** 4));
          disp += lerp(0.13, 0.27, upper) * Math.exp(-(((d - 1.03) / 0.21) ** 2));
          disp += 0.11 * upper * Math.exp(-(((d - 1.6) / 0.23) ** 2));
          disp -= 0.04 * Math.exp(-(((d - 1.33) / 0.1) ** 2));
        }
      }

      const bd = p.distanceTo(blow);
      if (bd < 1.6) {
        disp += 0.12 * Math.exp(-((bd / 0.7) ** 2));
        disp -= 0.2 * Math.exp(-(((Math.abs(p.x) - 0.2) / 0.08) ** 2)) * Math.exp(-(((p.z - blow.z) / 0.36) ** 2));
      }

      p.addScaledVector(n, disp);

      let belly = 1 - smooth(BELLY_EDGE(u) - 0.3, BELLY_EDGE(u) + 0.22, Math.abs(thetaB));
      if (u < 0.3) belly *= lerp(smooth(0.05, -0.45, mouthD), 1, smooth(0.25, 0.3, u));

      row.push({
        p,
        data: [0, belly, u < 0.31 && mouthW > 0.02 ? mouthD : 9, 0],
        skin: [u, thetaB],
        uv: atlasUv(u * ATLAS, (theta / (Math.PI * 2)) * ATLAS_BODY_H),
        bones: spineWeights(p.z),
      });
    }
    verts.push(row);
  }
  const base = b.grid(verts, true, { r: Math.floor(ROWS / 2), c: 0, dir: new THREE.Vector3(0, 1, 0) });

  // Cap at the tail end (hidden inside the fluke root).
  const centre = b.push(
    {
      p: new THREE.Vector3(0, 0, zOfU(1) - 0.3),
      data: [0, 0, 9, 0],
      skin: [1, 0],
      uv: atlasUv(ATLAS - 1, 1),
      bones: spineWeights(zOfU(1) - 0.3),
    },
    new THREE.Vector3(0, 0, -1),
  );
  const last = base + (ROWS - 1) * COLS;
  for (let c = 0; c < COLS - 1; c++) b.idx.push(centre, last + c, last + c + 1);
  return { rows: ROWS, cols: COLS, base };
}

// ------------------------------------------------------------------ fins

/** NACA-like half thickness, maximum about 1 near 30 % chord. */
function airfoil(c: number) {
  return Math.max(0, (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4) / 0.1);
}

/** Chord samples around the closed section: lower side LE->TE, then upper side TE->LE. */
function loopSamples(half: number): { c: number; side: -1 | 1 }[] {
  const out: { c: number; side: -1 | 1 }[] = [];
  for (let i = 0; i <= half; i++) out.push({ c: (1 - Math.cos((Math.PI * i) / half)) / 2, side: -1 });
  for (let i = half; i >= 0; i--) out.push({ c: (1 - Math.cos((Math.PI * i) / half)) / 2, side: 1 });
  return out;
}

export function finAxes() {
  const S = FIN_DIR.clone();
  const C = new THREE.Vector3(0, 0, 1).addScaledVector(S, -S.z).normalize();
  const T = new THREE.Vector3().crossVectors(C, S).normalize();
  return { S, C, T };
}

/** Planform of the pectoral fin: leading and trailing edge offsets along the chord axis. */
export function finEdges(v: number): [number, number] {
  const full = 3.35 * (1 - 0.4 * v) * lerp(0.72, 1, smooth(0, 0.14, v));
  const tip = v > 0.8 ? Math.sqrt(Math.max(0, 1 - ((v - 0.8) / 0.2) ** 2)) : 1;
  const mid = 1.45 - 0.45 * v - 1.75 * v * v - full * 0.5;
  // The humpback's scalloped leading edge.
  const knob = Math.max(0, Math.sin(v * 37 + 0.6)) ** 2 * smooth(0.14, 0.3, v) * (1 - smooth(0.93, 1, v));
  const le = mid + full * 0.5 * tip + 0.22 * knob;
  const te = mid - full * 0.5 * tip + 0.05 * Math.sin(v * 23) * smooth(0.2, 0.4, v) * tip;
  return [le, te];
}

function addPectoral(b: Builder, side: 1 | -1) {
  const SPAN = 96;
  const loop = loopSamples(22);
  const { S, C, T } = finAxes();
  const boneBase = side > 0 ? BONE_FIN_L : BONE_FIN_R;
  const rootSpine = spineWeights(FIN_ROOT.z);
  const verts: Vert[][] = [];
  for (let r = 0; r <= SPAN; r++) {
    const s = r / SPAN;
    const v = s < 0.8 ? s * 1.08 : 0.864 + (1 - ((1 - s) / 0.2) ** 1.7) * 0.136;
    const [le, te] = finEdges(v);
    const thick = 0.82 * (1 - 0.72 * v) * (v > 0.85 ? Math.sqrt(Math.max(0, 1 - ((v - 0.85) / 0.15) ** 2)) : 1);
    const row: Vert[] = [];
    for (const l of loop) {
      const chordPos = lerp(le, te, l.c);
      const half = (thick / 2) * airfoil(l.c) + 0.004;
      const bend = -0.55 * Math.sin(Math.PI * v) + 0.5 * v * v * v;
      const p = new THREE.Vector3()
        .copy(FIN_ROOT)
        .addScaledVector(S, v * FIN_LEN)
        .addScaledVector(C, chordPos)
        .addScaledVector(T, l.side * half + bend * 0.6);
      // Bone weights along the span, with the root held by the spine.
      let k = 0;
      while (k < FIN_V.length - 1 && v > FIN_V[k + 1]) k++;
      const bones: [number, number][] = [];
      const rootW = 1 - smooth(0.0, 0.16, v);
      if (k >= FIN_V.length - 1) bones.push([boneBase + k, 1 - rootW]);
      else {
        const t = smooth(0, 1, (v - FIN_V[k]) / (FIN_V[k + 1] - FIN_V[k]));
        bones.push([boneBase + k, (1 - t) * (1 - rootW)], [boneBase + k + 1, t * (1 - rootW)]);
      }
      for (const [bi, w] of rootSpine) bones.push([bi, w * rootW]);
      p.x *= side;
      const py = ATLAS_FIN_Y + (l.side < 0 ? 0 : ATLAS_FIN_H) + l.c * (ATLAS_FIN_H - 2) + 1;
      row.push({
        p,
        data: [1, l.side < 0 ? 1 : smooth(0.55, 0.95, v), 9, 1 - clamp((thick * airfoil(l.c)) / 0.7, 0, 1)],
        skin: [v, l.c],
        uv: atlasUv(v * (ATLAS - 4) + 2, py),
        bones,
      });
    }
    verts.push(row);
  }
  // Probe a point on the lower surface at mid span: its normal must point away from T.
  const dir = T.clone().negate();
  dir.x *= side;
  b.grid(verts, true, { r: Math.floor(SPAN / 2), c: 11, dir });
}

// ------------------------------------------------------------------ fluke

export const FLUKE_HALF = 6.7;

export function flukeEdges(s: number): [number, number] {
  const a = Math.abs(s);
  const le = -20.5 - 4.5 * a ** 1.75;
  const chord = 0.12 + 3.85 * (1 - a ** 1.65);
  const notch = 0.85 * Math.exp(-((s / 0.07) ** 2));
  const serr = 0.13 * Math.max(0, Math.sin(a * 47)) * (1 - smooth(0.88, 1, a)) * smooth(0.05, 0.14, a);
  return [le, le - chord + notch - serr];
}

function addFluke(b: Builder) {
  const SPAN = 120;
  const loop = loopSamples(20);
  const verts: Vert[][] = [];
  for (let r = 0; r <= SPAN; r++) {
    const raw = (r / SPAN) * 2 - 1;
    const s = Math.sign(raw) * (1 - (1 - Math.abs(raw)) ** 1.35);
    const a = Math.abs(s);
    const [le, te] = flukeEdges(s);
    const thick = 0.62 * Math.max(0, 1 - a ** 0.75) * (1 - 0.35 * smooth(0.0, 0.3, a)) + 0.05 * (1 - a * a);
    const row: Vert[] = [];
    for (const l of loop) {
      const z = lerp(le, te, l.c);
      const half = (thick / 2) * airfoil(l.c) + 0.004;
      const x = s * FLUKE_HALF;
      const y = l.side * half + 0.6 * a ** 3 - 0.12 * Math.sin(Math.PI * a);
      const p = new THREE.Vector3(x, y, z);
      const tipW = smooth(0.9, 5.2, Math.abs(x));
      const bodyW = smooth(-22.6, -20.9, z) * (1 - smooth(0.6, 1.8, Math.abs(x)));
      const bones: [number, number][] = [
        [BONE_FLUKE, (1 - tipW) * (1 - bodyW)],
        [x >= 0 ? BONE_FLUKE_L : BONE_FLUKE_R, tipW * (1 - bodyW)],
      ];
      for (const [bi, w] of spineWeights(z)) bones.push([bi, w * bodyW]);
      const py = ATLAS_FLUKE_Y + (l.side < 0 ? 0 : ATLAS_FLUKE_H) + l.c * (ATLAS_FLUKE_H - 2) + 1;
      row.push({
        p,
        data: [2, l.side < 0 ? 0.55 : 0.05, 9, 1 - clamp((thick * airfoil(l.c)) / 0.45, 0, 1)],
        skin: [s, l.c],
        uv: atlasUv(((s + 1) / 2) * (ATLAS - 4) + 2, py),
        bones,
      });
    }
    verts.push(row);
  }
  b.grid(verts, true, { r: Math.floor(SPAN * 0.3), c: 10, dir: new THREE.Vector3(0, -1, 0) });
}

// ------------------------------------------------------------------ dorsal

function addDorsal(b: Builder) {
  const H = 20;
  const loop = loopSamples(14);
  const verts: Vert[][] = [];
  for (let r = 0; r <= H; r++) {
    const h = r / H;
    const le = -6.4 - 2.9 * h ** 0.9;
    const te = -9.9 + 0.55 * Math.sin(h * Math.PI) - 0.15 * h;
    const trail = Math.min(le, te);
    const thick = 0.55 * (1 - h) + 0.03;
    const row: Vert[] = [];
    for (const l of loop) {
      const z = lerp(le, trail, l.c);
      const u = uOfZ(z);
      const y = topAt(u) - 0.3 + h * 1.85;
      const p = new THREE.Vector3(l.side * ((thick / 2) * airfoil(l.c) + 0.004), y, z);
      row.push({
        p,
        data: [3, 0, 9, smooth(0.2, 1, h)],
        skin: [u, Math.PI],
        uv: atlasUv(u * ATLAS, 2),
        bones: spineWeights(z),
      });
    }
    verts.push(row);
  }
  b.grid(verts, true, { r: 8, c: 7, dir: new THREE.Vector3(-1, 0, 0) });
}

// ------------------------------------------------------------------ assembly

export interface WhaleGeometry {
  geometry: THREE.BufferGeometry;
  /** Vertex indices used as stardust emitters and hanging points. */
  emitters: { fluke: number[]; finTips: number[]; back: number[] };
  anchors: { watch: number[]; lanterns: number[] };
}

export function buildWhaleGeometry(): WhaleGeometry {
  const b = new Builder();
  const body = addBody(b);
  const finStartL = b.count;
  addPectoral(b, 1);
  const finStartR = b.count;
  addPectoral(b, -1);
  const flukeStart = b.count;
  addFluke(b);
  const flukeEnd = b.count;
  addDorsal(b);
  const geometry = b.geometry();

  const emitters = { fluke: [] as number[], finTips: [] as number[], back: [] as number[] };
  for (let i = flukeStart; i < flukeEnd; i++) {
    if (b.skin[i * 2 + 1] > 0.9) emitters.fluke.push(i);
  }
  for (const [from, to] of [
    [finStartL, finStartR],
    [finStartR, flukeStart],
  ]) {
    for (let i = from; i < to; i++) {
      if (b.skin[i * 2] > 0.45 && b.skin[i * 2 + 1] > 0.92) emitters.finTips.push(i);
    }
  }
  const bodyVert = (u: number, thetaB: number) => {
    let best = 0;
    let bd = 1e9;
    const theta = thetaB + Math.PI;
    const c = Math.round((theta / (Math.PI * 2)) * (body.cols - 1));
    for (let r = 0; r < body.rows; r++) {
      const i = body.base + r * body.cols + c;
      const d = Math.abs(b.skin[i * 2] - u);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  };
  for (let u = 0.3; u < 0.97; u += 0.012) {
    for (const t of [-Math.PI + 0.05, -2.6, 2.6, -2, 2]) emitters.back.push(bodyVert(u, t));
  }
  const anchors = {
    watch: [bodyVert(0.335, 0.42), bodyVert(0.335, -0.42)],
    lanterns: [bodyVert(0.56, 0.95), bodyVert(0.56, -0.95), bodyVert(0.74, 0.55), bodyVert(0.74, -0.55)],
  };
  return { geometry, emitters, anchors };
}
