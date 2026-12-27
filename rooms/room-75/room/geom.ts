/** Geometry helpers: procedural shapes and a batcher that keeps draw calls low. */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type V3 = [number, number, number];

export interface Place {
  p?: V3;
  r?: V3;
  s?: V3 | number;
  q?: THREE.Quaternion;
  /** Give UVs from world position, in metres per texture tile. */
  uv?: number;
}

const tmpMatrix = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();

export function matrixOf({ p = [0, 0, 0], r = [0, 0, 0], s = 1, q }: Place): THREE.Matrix4 {
  const scale = typeof s === "number" ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
  const quat = q ?? tmpQuat.setFromEuler(tmpEuler.set(r[0], r[1], r[2]));
  return tmpMatrix.compose(new THREE.Vector3(...p), quat, scale);
}

/** Planar UVs chosen per face from the normal, so texel density is uniform. */
export function worldUV(geometry: THREE.BufferGeometry, tile: number) {
  const pos = geometry.getAttribute("position");
  const nor = geometry.getAttribute("normal");
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u: number;
    let v: number;
    if (ay >= ax && ay >= az) {
      u = x;
      v = z;
    } else if (ax >= az) {
      u = z;
      v = y;
    } else {
      u = x;
      v = y;
    }
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** Collects static geometry per material and merges it into few meshes. */
export class Batch {
  private buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(material: THREE.Material, geometry: THREE.BufferGeometry, place: Place = {}) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.applyMatrix4(matrixOf(place));
    g.clearGroups();
    for (const name of Object.keys(g.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    }
    if (place.uv) worldUV(g, place.uv);
    else if (!g.getAttribute("uv")) {
      g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.getAttribute("position").count * 2), 2));
    }
    let list = this.buckets.get(material);
    if (!list) this.buckets.set(material, (list = []));
    list.push(g);
    return this;
  }

  build(parent: THREE.Object3D, { cast = true, receive = true } = {}) {
    const meshes: THREE.Mesh[] = [];
    for (const [material, list] of this.buckets) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      meshes.push(mesh);
    }
    this.buckets.clear();
    return meshes;
  }
}

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

export const rbox = (w: number, h: number, d: number, radius: number, segments = 3) =>
  new RoundedBoxGeometry(w, h, d, segments, Math.min(radius, w / 2.01, h / 2.01, d / 2.01));

export const cyl = (top: number, bottom: number, height: number, segments = 24, open = false) =>
  new THREE.CylinderGeometry(top, bottom, height, segments, 1, open);

export const sphere = (r: number, w = 24, h = 16) => new THREE.SphereGeometry(r, w, h);

export const torus = (r: number, tube: number, radial = 8, tubular = 64, arc = Math.PI * 2) =>
  new THREE.TorusGeometry(r, tube, radial, tubular, arc);

/** A turned profile: list of [radius, height] from bottom to top. */
export const lathe = (profile: [number, number][], segments = 32) =>
  new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );

export function extrude(shape: THREE.Shape, depth: number, bevel = 0, curveSegments = 24) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

export const tube = (points: V3[], radius: number, segments = 32, radial = 8, closed = false) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      points.map((p) => new THREE.Vector3(...p)),
      closed,
      "catmullrom",
      0.5,
    ),
    segments,
    radius,
    radial,
    closed,
  );

/** A bar from point a to point b. */
export function rod(a: V3, b: V3, radius: number, segments = 8) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const dir = to.clone().sub(from);
  const g = cyl(radius, radius, dir.length(), segments);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/** A toothed clockwork wheel with spoke cut-outs, lying in the XY plane. */
export function gear(teeth: number, radius: number, depth: number, spokes: number) {
  const root = radius - Math.min(0.09, radius * 0.13);
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  const at = (a: number, r: number) => [Math.cos(a) * r, Math.sin(a) * r] as const;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    if (i === 0) shape.moveTo(...at(a, root));
    else shape.lineTo(...at(a, root));
    shape.lineTo(...at(a + step * 0.14, root));
    shape.lineTo(...at(a + step * 0.3, radius));
    shape.lineTo(...at(a + step * 0.62, radius));
    shape.lineTo(...at(a + step * 0.78, root));
  }
  shape.closePath();

  const rimIn = root * 0.82;
  const hub = Math.max(radius * 0.22, 0.05);
  const spokeHalf = Math.max(radius * 0.055, 0.015);
  for (let s = 0; s < spokes; s++) {
    const a0 = (s / spokes) * Math.PI * 2;
    const a1 = ((s + 1) / spokes) * Math.PI * 2;
    const hole = new THREE.Path();
    const o0 = a0 + Math.asin(spokeHalf / rimIn);
    const o1 = a1 - Math.asin(spokeHalf / rimIn);
    const i0 = a0 + Math.asin(spokeHalf / hub);
    const i1 = a1 - Math.asin(spokeHalf / hub);
    hole.absarc(0, 0, rimIn, o0, o1, false);
    hole.absarc(0, 0, hub, i1, i0, true);
    hole.closePath();
    shape.holes.push(hole);
  }
  const axle = new THREE.Path();
  axle.absarc(0, 0, hub * 0.35, 0, Math.PI * 2, true);
  shape.holes.push(axle);
  return extrude(shape, depth, Math.min(0.008, depth * 0.15), 10);
}

/** Roman numeral built from serifed strokes, centred on the origin. */
export function romanNumeral(text: string, height: number, depth: number) {
  const thick = height * 0.12;
  const thin = height * 0.065;
  const widths: Record<string, number> = { I: 0.2, V: 0.58, X: 0.58 };
  const gap = 0.07;
  const total = [...text].reduce((w, ch) => w + widths[ch], 0) + gap * (text.length - 1);
  const parts: THREE.BufferGeometry[] = [];
  let x = (-total / 2) * height;

  const stroke = (x0: number, y0: number, x1: number, y1: number, w: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const g = box(w, len, depth);
    g.rotateZ(-Math.atan2(x1 - x0, y1 - y0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
    parts.push(g);
  };
  const serif = (cx: number, cy: number, w: number) => {
    const g = box(w, thin * 0.8, depth);
    g.translate(cx, cy, 0);
    parts.push(g);
  };

  for (const ch of text) {
    const w = widths[ch] * height;
    const top = height / 2;
    const bot = -height / 2;
    const mid = x + w / 2;
    if (ch === "I") {
      stroke(mid, bot, mid, top, thick);
      serif(mid, top, thick * 2);
      serif(mid, bot, thick * 2);
    } else if (ch === "V") {
      stroke(x + w * 0.12, top, mid, bot, thick);
      stroke(x + w * 0.88, top, mid, bot, thin);
      serif(x + w * 0.12, top, w * 0.34);
      serif(x + w * 0.88, top, w * 0.3);
    } else if (ch === "X") {
      stroke(x + w * 0.15, top, x + w * 0.85, bot, thick);
      stroke(x + w * 0.85, top, x + w * 0.15, bot, thin);
      for (const sy of [top, bot]) {
        serif(x + w * 0.15, sy, w * 0.3);
        serif(x + w * 0.85, sy, w * 0.3);
      }
    }
    x += w + gap * height;
  }
  const merged = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  return merged;
}

/**
 * A soft cushion: a rounded box whose faces swell in the middle and whose
 * surface is gently rumpled.
 */
export function cushion(w: number, h: number, d: number, puff = 0.25, rumple = 0.008) {
  const g = new THREE.BoxGeometry(w, h, d, 20, 8, 20);
  const pos = g.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = (v.x / w) * 2;
    const ny = (v.y / h) * 2;
    const nz = (v.z / d) * 2;
    // pinch the thickness toward the edges, like a stuffed cover
    const edgeX = 1 - Math.pow(Math.abs(nx), 4);
    const edgeZ = 1 - Math.pow(Math.abs(nz), 4);
    const belly = Math.sqrt(Math.max(0, edgeX * edgeZ));
    v.y *= 1 - puff * 2 + puff * 2.6 * belly;
    v.x *= 1 - Math.pow(Math.abs(ny), 2) * 0.05 - Math.pow(Math.abs(nz), 6) * 0.05;
    v.z *= 1 - Math.pow(Math.abs(ny), 2) * 0.05 - Math.pow(Math.abs(nx), 6) * 0.05;
    v.y += Math.sin(v.x * 23 + v.z * 7) * Math.sin(v.z * 19 - v.x * 11) * rumple;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Adds parts of one piece of furniture in its own coordinates (front = +Z),
 * then stands the piece at `at`, turned by `yaw`.
 */
export function compound(batch: Batch, at: V3, yaw = 0) {
  const world = new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(1, 1, 1),
  );
  return (material: THREE.Material, geometry: THREE.BufferGeometry, place: Place = {}) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.applyMatrix4(matrixOf(place));
    g.applyMatrix4(world);
    batch.add(material, g, { uv: place.uv });
    g.dispose();
  };
}
