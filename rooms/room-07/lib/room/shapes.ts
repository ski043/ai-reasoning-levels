import * as THREE from "three";

export type Point = [number, number];

/** Turns a (radius, height) outline around the y axis. Creases stay sharp along the outline. */
export function lathe(outline: Point[], segments = 48, crease = 0.6, from = 0, sweep = Math.PI * 2): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const n = outline.length - 1;
  const slope = outline.slice(0, n).map(([r, y], i) => {
    const [r1, y1] = outline[i + 1];
    const l = Math.hypot(r1 - r, y1 - y) || 1;
    return [(y1 - y) / l, -(r1 - r) / l] as Point;
  });
  const blend = (a: Point, b: Point | undefined): Point => {
    if (!b || a[0] * b[0] + a[1] * b[1] < Math.cos(crease)) return a;
    const x = a[0] + b[0];
    const y = a[1] + b[1];
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  let along = 0;
  for (let i = 0; i < n; i++) {
    const length = Math.hypot(outline[i + 1][0] - outline[i][0], outline[i + 1][1] - outline[i][1]);
    const ends: [Point, Point, number][] = [
      [outline[i], blend(slope[i], slope[i - 1]), along],
      [outline[i + 1], blend(slope[i], slope[i + 1]), along + length],
    ];
    along += length;
    const base = position.length / 3;
    for (const [[r, y], [nr, ny], v] of ends) {
      for (let k = 0; k <= segments; k++) {
        const a = from + (sweep * k) / segments;
        position.push(r * Math.cos(a), y, -r * Math.sin(a));
        normal.push(nr * Math.cos(a), ny, -nr * Math.sin(a));
        uv.push(a * Math.max(r, 0.02), v);
      }
    }
    const w = segments + 1;
    for (let k = 0; k < segments; k++) index.push(base + k, base + k + 1, base + w + k + 1, base + k, base + w + k + 1, base + w + k);
  }
  return build(position, normal, uv, index);
}

export function build(position: number[], normal: number[] | null, uv: number[] | null, index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  if (normal) g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  if (uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  if (!normal) g.computeVertexNormals();
  return g;
}

/** Joins geometries that share the same attributes. */
export function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const names = Object.keys(list[0].attributes);
  const out = new THREE.BufferGeometry();
  const count = list.reduce((n, g) => n + g.attributes.position.count, 0);
  for (const name of names) {
    const size = list[0].attributes[name].itemSize;
    const data = new Float32Array(count * size);
    let at = 0;
    for (const g of list) {
      const a = g.attributes[name];
      for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) data[at++] = a.getComponent(i, k);
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  const index: number[] = [];
  let base = 0;
  for (const g of list) {
    const idx = g.index;
    const n = g.attributes.position.count;
    if (idx) for (let i = 0; i < idx.count; i++) index.push(idx.getX(i) + base);
    else for (let i = 0; i < n; i++) index.push(i + base);
    base += n;
  }
  out.setIndex(index);
  return out;
}

/** A pipe along a line of points. `radius` may change on the way (0..1). */
export function pipe(points: THREE.Vector3[], radius: number | ((t: number) => number), sides = 8, closed = false): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const n = points.length;
  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3();
  const side = new THREE.Vector3();
  const v = new THREE.Vector3();
  let along = 0;
  for (let i = 0; i < n; i++) {
    const a = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    tangent.subVectors(b, a).normalize();
    if (i === 0) {
      up.set(0, 1, 0);
      if (Math.abs(tangent.y) > 0.9) up.set(1, 0, 0);
    } else along += points[i].distanceTo(points[i - 1]);
    up.addScaledVector(tangent, -up.dot(tangent)).normalize();
    side.crossVectors(tangent, up);
    const r = typeof radius === "number" ? radius : radius(i / (n - 1));
    for (let k = 0; k <= sides; k++) {
      const q = (k / sides) * Math.PI * 2;
      v.copy(up).multiplyScalar(Math.cos(q)).addScaledVector(side, Math.sin(q));
      normal.push(v.x, v.y, v.z);
      position.push(points[i].x + v.x * r, points[i].y + v.y * r, points[i].z + v.z * r);
      uv.push(along, (k / sides) * r * 6.283);
    }
  }
  const w = sides + 1;
  const rings = closed ? n : n - 1;
  for (let i = 0; i < rings; i++) {
    const j = (i + 1) % n;
    for (let k = 0; k < sides; k++) index.push(i * w + k, j * w + k + 1, j * w + k, i * w + k, i * w + k + 1, j * w + k + 1);
  }
  return build(position, normal, uv, index);
}
