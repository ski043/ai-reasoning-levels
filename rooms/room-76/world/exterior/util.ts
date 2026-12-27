import * as THREE from 'three';

/** Small seeded generator so the city is the same on every visit. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type V3 = [number, number, number];

/**
 * Collects flat shaded pieces into one indexed geometry with a material id and
 * four free floats per vertex.
 */
export class Builder {
  private p: number[] = [];
  private n: number[] = [];
  private m: number[] = [];
  private d: number[] = [];
  private idx: number[] = [];
  private count = 0;

  private push(v: V3, n: V3, mat: number, data: ArrayLike<number>) {
    this.p.push(v[0], v[1], v[2]);
    this.n.push(n[0], n[1], n[2]);
    this.m.push(mat);
    this.d.push(data[0], data[1], data[2], data[3]);
    this.count++;
  }

  /** Corners counter clockwise as seen from the front. */
  quad(a: V3, b: V3, c: V3, e: V3, mat: number, data?: number[][]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = e[0] - a[0], vy = e[1] - a[1], vz = e[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const o = this.count;
    const zero = [0, 0, 0, 0];
    const corners = [a, b, c, e];
    for (let i = 0; i < 4; i++) this.push(corners[i], [nx, ny, nz], mat, data ? data[i] : zero);
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: number, seed = 0, bottom = true) {
    const d = [[seed, 0, 0, 0], [seed, 0, 0, 0], [seed, 0, 0, 0], [seed, 0, 0, 0]];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], mat, d);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], mat, d);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], mat, d);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], mat, d);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], mat, d);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], mat, d);
  }

  /** Box centred at (cx, cz) standing on y0. */
  block(cx: number, y0: number, cz: number, w: number, h: number, d: number, mat: number, seed = 0) {
    this.box(cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2, mat, seed);
  }

  /** Appends any three.js geometry, transformed. */
  add(geom: THREE.BufferGeometry, matrix: THREE.Matrix4, mat: number, seed = 0) {
    const g = geom.index ? geom.toNonIndexed() : geom;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const nm = new THREE.Matrix3().getNormalMatrix(matrix);
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const data = [seed, 0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      this.push([v.x, v.y, v.z], [n.x, n.y, n.z], mat, data);
      this.idx.push(this.count - 1);
    }
    if (g !== geom) g.dispose();
    geom.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.m, 1));
    g.setAttribute('aData', new THREE.Float32BufferAttribute(this.d, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

export function canvas2d(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('2d canvas unavailable');
  return { c, g };
}
