// A compact bounding volume hierarchy over triangles, in typed arrays so that
// every baking thread can share one copy.

export type Bvh = {
  /** minx,miny,minz,maxx,maxy,maxz per node */
  bounds: Float32Array;
  /** per node: [first triangle | left child, triangle count (0 = inner)] */
  nodes: Int32Array;
  /** per triangle in tree order: v0, edge1, edge2 */
  tris: Float32Array;
  /** per triangle in tree order: material index */
  material: Uint16Array;
};

const shared = <T>(Type: new (b: SharedArrayBuffer) => T, length: number, bytes: number): T =>
  new Type(new SharedArrayBuffer(length * bytes));

export function buildBvh(verts: Float32Array, materials: Uint16Array): Bvh {
  const count = materials.length;
  const order = new Int32Array(count).map((_, i) => i);
  const lo = new Float32Array(count * 3);
  const hi = new Float32Array(count * 3);
  const mid = new Float32Array(count * 3);
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 3; k++) {
      const a = verts[t * 9 + k];
      const b = verts[t * 9 + 3 + k];
      const c = verts[t * 9 + 6 + k];
      lo[t * 3 + k] = Math.min(a, b, c);
      hi[t * 3 + k] = Math.max(a, b, c);
      mid[t * 3 + k] = (lo[t * 3 + k] + hi[t * 3 + k]) / 2;
    }
  }
  const bounds: number[] = [];
  const nodes: number[] = [];
  const BINS = 16;

  const boundsOf = (from: number, to: number) => {
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) {
      const t = order[i] * 3;
      for (let k = 0; k < 3; k++) {
        box[k] = Math.min(box[k], lo[t + k]);
        box[3 + k] = Math.max(box[3 + k], hi[t + k]);
      }
    }
    return box;
  };
  const area = (b: number[]) => {
    const x = b[3] - b[0];
    const y = b[4] - b[1];
    const z = b[5] - b[2];
    return x < 0 ? 0 : x * y + y * z + z * x;
  };
  const empty = () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const grow = (into: number[], b: number[]) => {
    for (let k = 0; k < 3; k++) {
      into[k] = Math.min(into[k], b[k]);
      into[3 + k] = Math.max(into[3 + k], b[3 + k]);
    }
  };

  const split = (node: number, from: number, to: number) => {
    const box = boundsOf(from, to);
    for (let k = 0; k < 6; k++) bounds[node * 6 + k] = box[k];
    const n = to - from;
    const leaf = () => {
      nodes[node * 2] = from;
      nodes[node * 2 + 1] = n;
    };
    if (n <= 3) return leaf();
    let bestCost = Infinity;
    let bestAxis = -1;
    let bestEdge = 0;
    let cmin = 0;
    let cscale = 0;
    for (let axis = 0; axis < 3; axis++) {
      let min = Infinity;
      let max = -Infinity;
      for (let i = from; i < to; i++) {
        const c = mid[order[i] * 3 + axis];
        min = Math.min(min, c);
        max = Math.max(max, c);
      }
      if (max - min < 1e-6) continue;
      const scale = BINS / (max - min);
      const boxes = Array.from({ length: BINS }, empty);
      const counts = new Array(BINS).fill(0);
      for (let i = from; i < to; i++) {
        const t = order[i] * 3;
        const bin = Math.min(BINS - 1, Math.floor((mid[t + axis] - min) * scale));
        counts[bin]++;
        grow(boxes[bin], [lo[t], lo[t + 1], lo[t + 2], hi[t], hi[t + 1], hi[t + 2]]);
      }
      const right: number[] = new Array(BINS);
      const acc = empty();
      let c = 0;
      for (let i = BINS - 1; i > 0; i--) {
        grow(acc, boxes[i]);
        c += counts[i];
        right[i] = area(acc) * c;
      }
      const left = empty();
      let lc = 0;
      for (let i = 0; i < BINS - 1; i++) {
        grow(left, boxes[i]);
        lc += counts[i];
        if (lc === 0 || lc === n) continue;
        const cost = area(left) * lc + right[i + 1];
        if (cost < bestCost) {
          bestCost = cost;
          bestAxis = axis;
          bestEdge = i;
          cmin = min;
          cscale = scale;
        }
      }
    }
    let m = from;
    if (bestAxis >= 0) {
      for (let i = from; i < to; i++) {
        const t = order[i];
        const bin = Math.min(BINS - 1, Math.floor((mid[t * 3 + bestAxis] - cmin) * cscale));
        if (bin <= bestEdge) {
          order[i] = order[m];
          order[m] = t;
          m++;
        }
      }
    }
    if (m === from || m === to) {
      if (n <= 8) return leaf();
      m = (from + to) >> 1;
    }
    const child = nodes.length / 2;
    nodes.push(0, 0, 0, 0);
    bounds.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    nodes[node * 2] = child;
    nodes[node * 2 + 1] = 0;
    split(child, from, m);
    split(child + 1, m, to);
  };

  nodes.push(0, 0);
  bounds.push(0, 0, 0, 0, 0, 0);
  split(0, 0, count);

  const out: Bvh = {
    bounds: shared(Float32Array, bounds.length, 4),
    nodes: shared(Int32Array, nodes.length, 4),
    tris: shared(Float32Array, count * 9, 4),
    material: shared(Uint16Array, count, 2),
  };
  out.bounds.set(bounds);
  out.nodes.set(nodes);
  for (let i = 0; i < count; i++) {
    const t = order[i] * 9;
    for (let k = 0; k < 3; k++) {
      out.tris[i * 9 + k] = verts[t + k];
      out.tris[i * 9 + 3 + k] = verts[t + 3 + k] - verts[t + k];
      out.tris[i * 9 + 6 + k] = verts[t + 6 + k] - verts[t + k];
    }
    out.material[i] = materials[order[i]];
  }
  return out;
}

export class Tracer {
  private readonly stack = new Int32Array(128);
  private readonly bvh: Bvh;
  hitT = 0;
  hitTri = -1;

  constructor(bvh: Bvh) {
    this.bvh = bvh;
  }

  /**
   * True if something lies between the origin and `maxT`. With `closest`, the
   * nearest hit is left in hitT / hitTri.
   */
  trace(
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    maxT: number, closest: boolean,
  ): boolean {
    const { bounds, nodes, tris } = this.bvh;
    const stack = this.stack;
    const ix = 1 / (dx || 1e-12);
    const iy = 1 / (dy || 1e-12);
    const iz = 1 / (dz || 1e-12);
    let best = maxT;
    let hit = -1;
    let sp = 0;
    stack[sp++] = 0;
    while (sp > 0) {
      const node = stack[--sp];
      const b = node * 6;
      let t1 = (bounds[b] - ox) * ix;
      let t2 = (bounds[b + 3] - ox) * ix;
      let near = t1 < t2 ? t1 : t2;
      let far = t1 < t2 ? t2 : t1;
      t1 = (bounds[b + 1] - oy) * iy;
      t2 = (bounds[b + 4] - oy) * iy;
      near = Math.max(near, t1 < t2 ? t1 : t2);
      far = Math.min(far, t1 < t2 ? t2 : t1);
      t1 = (bounds[b + 2] - oz) * iz;
      t2 = (bounds[b + 5] - oz) * iz;
      near = Math.max(near, t1 < t2 ? t1 : t2);
      far = Math.min(far, t1 < t2 ? t2 : t1);
      if (far < near || far < 0 || near > best) continue;
      const first = nodes[node * 2];
      const count = nodes[node * 2 + 1];
      if (count === 0) {
        stack[sp++] = first + 1;
        stack[sp++] = first;
        continue;
      }
      for (let i = first; i < first + count; i++) {
        const p = i * 9;
        const e1x = tris[p + 3], e1y = tris[p + 4], e1z = tris[p + 5];
        const e2x = tris[p + 6], e2y = tris[p + 7], e2z = tris[p + 8];
        const px = dy * e2z - dz * e2y;
        const py = dz * e2x - dx * e2z;
        const pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det;
        const tx = ox - tris[p], ty = oy - tris[p + 1], tz = oz - tris[p + 2];
        const u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y;
        const qy = tz * e1x - tx * e1z;
        const qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t <= 1e-4 || t >= best) continue;
        if (!closest) return true;
        best = t;
        hit = i;
      }
    }
    this.hitT = best;
    this.hitTri = hit;
    return hit >= 0;
  }
}
