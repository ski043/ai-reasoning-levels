// Geometry recipes shared by the village, the forest and the sleigh.

import * as THREE from "three";

const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();

/** A transform matrix: position, rotation (radians, XYZ order) and scale. */
export function at(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = sx,
  sz = sx,
): THREE.Matrix4 {
  e.set(rx, ry, rz);
  q.setFromEuler(e);
  return m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)).clone();
}

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const cyl = (rTop: number, rBottom: number, h: number, seg = 8, open = false) =>
  new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open);
export const ball = (r: number, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);

/** A round-topped window or door; uv runs 0..1 over its bounding box. */
export function arch(w: number, h: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h - w / 2);
  s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false);
  s.lineTo(-w / 2, 0);
  const g = new THREE.ShapeGeometry(s, 8);
  const pos = g.getAttribute("position");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + w / 2) / w, pos.getY(i) / h);
  return g;
}

/**
 * A snowy conifer of unit height: star-shaped drooping tiers, snow lying on the
 * boughs and dark undersides. Vertex colours are included.
 */
export function pine(
  tiers: number,
  points: number,
  detail: boolean,
  rand: () => number,
  snowiness = 1,
  /** Underside and trunk, only worth it where they can be seen. */
  full = true,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const green = new THREE.Color(0x1d4034);
  const deep = new THREE.Color(0x0c1f1c);
  const snow = new THREE.Color(0xdfe9f6);
  const bark = new THREE.Color(0x2c1c14);
  const tmp = new THREE.Color();
  type V = { p: [number, number, number]; c: THREE.Color };
  const push = (...vs: V[]) => {
    for (const v of vs) {
      pos.push(...v.p);
      col.push(v.c.r, v.c.g, v.c.b);
    }
  };
  const shade = (base: THREE.Color, toSnow: number) => tmp.copy(base).lerp(snow, toSnow * snowiness).clone();

  const n = points * 2;
  for (let i = 0; i < tiers; i++) {
    const f = tiers === 1 ? 0 : i / (tiers - 1);
    const y = 0.11 + f * 0.69;
    const radius = (0.29 * (1 - f * 0.8) + 0.012) * (0.92 + rand() * 0.16);
    const rise = 0.25 - f * 0.1 + (tiers < 6 ? 0.07 : 0);
    const turn = rand() * Math.PI * 2;
    const apex: V = { p: [0, y + rise, 0], c: shade(green, 0.55) };
    const outer: V[] = [];
    const mid: V[] = [];
    for (let k = 0; k < n; k++) {
      const a = turn + (k / n) * Math.PI * 2;
      const tip = k % 2 === 0;
      const rr = radius * (tip ? 0.88 + rand() * 0.28 : 0.55 + rand() * 0.1);
      const yy = y + (tip ? -0.022 - rand() * 0.02 : rise * 0.2);
      outer.push({ p: [Math.cos(a) * rr, yy, Math.sin(a) * rr], c: tip ? shade(green, 0.35 + rand() * 0.55) : shade(deep, 0.05) });
      if (detail) {
        const mr = rr * 0.55;
        mid.push({
          p: [Math.cos(a) * mr, y + rise * (tip ? 0.42 : 0.4) + rand() * 0.012, Math.sin(a) * mr],
          c: shade(green, tip ? 0.8 + rand() * 0.2 : 0.3),
        });
      }
    }
    const under: V = { p: [0, y + rise * 0.3, 0], c: deep.clone() };
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      if (detail) {
        push(apex, mid[j], mid[k]);
        push(mid[k], mid[j], outer[j]);
        push(mid[k], outer[j], outer[k]);
      } else {
        push(apex, outer[j], outer[k]);
      }
      if (full) push(under, outer[k], outer[j]);
    }
  }
  // trunk
  for (let k = 0; k < (full ? 6 : 0); k++) {
    const a = (k / 6) * Math.PI * 2;
    const b = ((k + 1) / 6) * Math.PI * 2;
    const r = 0.035;
    const p0: V = { p: [Math.cos(a) * r, 0, Math.sin(a) * r], c: bark };
    const p1: V = { p: [Math.cos(b) * r, 0, Math.sin(b) * r], c: bark };
    const p2: V = { p: [Math.cos(b) * r * 0.7, 0.3, Math.sin(b) * r * 0.7], c: bark };
    const p3: V = { p: [Math.cos(a) * r * 0.7, 0.3, Math.sin(a) * r * 0.7], c: bark };
    push(p0, p2, p1);
    push(p0, p3, p2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The thick snow blanket (and the boards under it) of a gabled roof. The ridge
 * runs along x; eaves are at z = ±depth/2 and height `wall`.
 */
export function snowRoof(
  width: number,
  depth: number,
  wall: number,
  rise: number,
  thick: number,
  rand: () => number,
): { snow: THREE.BufferGeometry; boards: THREE.BufferGeometry } {
  const over = 0.38;
  const half = depth / 2 + over;
  const eave = wall - (over * rise) / (depth / 2);
  const ridge = wall + rise;
  const t = thick;
  // [z, y] from the front eave over the ridge to the back eave
  const slope = (z: number) => ridge - (Math.abs(z) / half) * (ridge - eave);
  const top: Array<[number, number]> = [
    [half + 0.02, eave + t * 0.15],
    [half + 0.1, eave + t * 0.7],
    [half - 0.12, slope(half - 0.12) + t * 1.12],
    [half * 0.55, slope(half * 0.55) + t * 0.95],
    [0.3, slope(0.3) + t * 0.98],
    [0, ridge + t * 1.02],
    [-0.3, slope(0.3) + t * 0.98],
    [-half * 0.55, slope(half * 0.55) + t * 0.95],
    [-half + 0.12, slope(half - 0.12) + t * 1.12],
    [-half - 0.1, eave + t * 0.7],
    [-half - 0.02, eave + t * 0.15],
  ];
  const under: Array<[number, number]> = [
    [half, eave - 0.04],
    [0, ridge - 0.04],
    [-half, eave - 0.04],
  ];
  const segs = Math.max(4, Math.round(width / 0.9));
  const x0 = -width / 2 - over * 0.8;
  const x1 = -x0;
  const sp: number[] = [];
  const si: number[] = [];
  const cols = top.length;
  for (let i = 0; i <= segs; i++) {
    const end = i === 0 || i === segs;
    const x = x0 + ((x1 - x0) * i) / segs;
    for (let j = 0; j < cols; j++) {
      const lump = (rand() - 0.5) * t * 0.55 - (end ? t * 0.28 : 0);
      const lip = j === 0 || j === 1 || j === cols - 2 || j === cols - 1;
      sp.push(x, top[j][1] + lump * (lip ? 1.1 : 0.55), top[j][0]);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j + 1 < cols; j++) {
      const a = i * cols + j;
      const b = a + cols;
      si.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // end caps
  for (const [i, sign] of [[0, -1], [segs, 1]] as const) {
    const outline: THREE.Vector2[] = [];
    const ys: number[] = [];
    for (let j = 0; j < cols; j++) {
      outline.push(new THREE.Vector2(sp[(i * cols + j) * 3 + 2], sp[(i * cols + j) * 3 + 1]));
      ys.push((i * cols + j) * 3);
    }
    for (let j = under.length - 1; j >= 0; j--) outline.push(new THREE.Vector2(under[j][0], under[j][1]));
    const x = sp[ys[0]];
    const base = sp.length / 3;
    for (const p of outline) sp.push(x, p.y, p.x);
    for (const f of THREE.ShapeUtils.triangulateShape(outline, [])) {
      const [a, b, c] = f.map((k) => outline[k]);
      // counter-clockwise in (z, y) faces -x
      const ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
      if (ccw === (sign < 0)) si.push(base + f[0], base + f[1], base + f[2]);
      else si.push(base + f[0], base + f[2], base + f[1]);
    }
  }
  const snow = new THREE.BufferGeometry();
  snow.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
  snow.setIndex(si);
  snow.computeVertexNormals();

  const bp: number[] = [];
  const bi: number[] = [];
  for (const x of [x0, x1]) for (const [z, y] of under) bp.push(x, y, z);
  bi.push(0, 1, 3, 3, 1, 4, 1, 2, 4, 4, 2, 5);
  const boards = new THREE.BufferGeometry();
  boards.setAttribute("position", new THREE.Float32BufferAttribute(bp, 3));
  boards.setIndex(bi);
  boards.computeVertexNormals();
  return { snow, boards };
}
