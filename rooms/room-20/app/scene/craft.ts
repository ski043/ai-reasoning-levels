import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const pi = Math.PI,
  tau = pi * 2;
export const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export type Mat = T.Material;
export type Parent = T.Object3D;
export function seed(n: number) {
  return () => ((n = (Math.imul(1664525, n) + 1013904223) | 0) >>> 0) / 4294967296;
}

export function group(p: Parent, x = 0, y = 0, z = 0, ry = 0) {
  const o = new T.Group();
  o.position.set(x, y, z);
  o.rotation.y = ry;
  p.add(o);
  return o;
}
export function mesh<G extends T.BufferGeometry>(p: Parent, geo: G, m: Mat, x = 0, y = 0, z = 0) {
  const o = new T.Mesh(geo, m);
  o.position.set(x, y, z);
  p.add(o);
  return o;
}
export const basic = (color: T.ColorRepresentation) => new T.MeshBasicMaterial({ color });
export const mat = (color: T.ColorRepresentation, roughness = 0.72, metalness = 0, map?: T.Texture) =>
  new T.MeshStandardMaterial({ color, roughness, metalness, map: map || null });
export function box(p: Parent, m: Mat, w: number, h: number, d: number, x = 0, y = 0, z = 0, r = 0, s = 2) {
  return mesh(p, r ? new RoundedBoxGeometry(w, h, d, s, r) : new T.BoxGeometry(w, h, d), m, x, y, z);
}
export function cyl(p: Parent, m: Mat, rt: number, h: number, x = 0, y = 0, z = 0, rb = rt, segments = 48) {
  return mesh(p, new T.CylinderGeometry(rt, rb, h, segments), m, x, y, z);
}
export function ball(p: Parent, m: Mat, w: number, h: number, d: number, x = 0, y = 0, z = 0, s = 32) {
  const o = mesh(p, new T.SphereGeometry(1, s, Math.ceil(s * 0.62)), m, x, y, z);
  o.scale.set(w, h, d);
  return o;
}
export function ring(p: Parent, m: Mat, r: number, t: number, x = 0, y = 0, z = 0) {
  return mesh(p, new T.TorusGeometry(r, t, 8, Math.max(40, Math.floor(r * 55))), m, x, y, z);
}
export function hoop(p: Parent, m: Mat, r: number, t: number, x = 0, y = 0, z = 0) {
  const o = ring(p, m, r, t, x, y, z);
  o.rotation.x = pi / 2;
  return o;
}
export function rod(p: Parent, m: Mat, a: T.Vector3, b: T.Vector3, r: number, rb = r, segments = 12) {
  const c = a.clone().lerp(b, 0.5);
  const o = cyl(p, m, r, a.distanceTo(b), c.x, c.y, c.z, rb, segments);
  o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  return o;
}
export function line(p: Parent, m: Mat, pts: T.Vector3[], r = 0.01, loop = false, n = 0, rad = 6) {
  return mesh(
    p,
    new T.TubeGeometry(new T.CatmullRomCurve3(pts, loop), n || Math.max(12, pts.length * 3), r, rad, loop),
    m,
  );
}
export function lathe(p: Parent, m: Mat, pts: number[][], x = 0, y = 0, z = 0) {
  return mesh(
    p,
    new T.LatheGeometry(
      pts.map(([r, h]) => new T.Vector2(r, h)),
      52,
    ),
    m,
    x,
    y,
    z,
  );
}

// A parametric grid lets fabrics and plants keep continuous UVs over their folds.
export function surface(w: number, h: number, point: (u: number, v: number) => T.Vector3) {
  const g = new T.PlaneGeometry(1, 1, w, h);
  const a = g.getAttribute("position");
  for (let j = 0; j <= h; j++)
    for (let i = 0; i <= w; i++) {
      const p = point(i / w, j / h);
      a.setXYZ(j * (w + 1) + i, p.x, p.y, p.z);
    }
  g.computeVertexNormals();
  return g;
}
export function paint(
  size: number,
  draw: (c: CanvasRenderingContext2D, n: number) => void,
  h = size,
  srgb = true,
) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = h;
  draw(canvas.getContext("2d")!, size);
  const tex = new T.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function gradient(curve: number[]) {
  return paint(128, (c, n) => {
    const g = c.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    curve.forEach((a, i) => g.addColorStop(i / (curve.length - 1), "rgba(255,255,255," + a + ")"));
    c.fillStyle = g;
    c.fillRect(0, 0, n, n);
  });
}

export function shade(
  p: Parent,
  tex: T.Texture,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  opacity = 0.8,
  color = 0x120907,
) {
  const m = new T.MeshBasicMaterial({ color, transparent: true, opacity, map: tex, depthWrite: false });
  const s = mesh(p, new T.PlaneGeometry(w, d), m, x, y, z);
  s.rotation.x = -pi / 2;
  return s;
}
export function glow(
  p: Parent,
  tex: T.Texture,
  x: number,
  y: number,
  z: number,
  size: number,
  color: number,
  intensity: number,
) {
  const m = new T.SpriteMaterial({
    map: tex,
    color,
    opacity: intensity,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const o = new T.Sprite(m);
  o.position.set(x, y, z);
  o.scale.setScalar(size);
  p.add(o);
  return o;
}

// Static objects that share a finish can be drawn in one call.
export function batch(p: Parent) {
  p.updateWorldMatrix(true, true);
  const inverse = p.matrixWorld.clone().invert();
  const sets = new Map<T.Material, T.Mesh[]>();
  p.traverse((o) => {
    if (
      !(o instanceof T.Mesh) ||
      o instanceof T.InstancedMesh ||
      Array.isArray(o.material) ||
      o.material.transparent ||
      o.userData.dynamic
    )
      return;
    if (!sets.has(o.material)) sets.set(o.material, []);
    sets.get(o.material)!.push(o);
  });
  sets.forEach((items, m) => {
    if (items.length < 2) return;
    const geometries = items.map((o) => {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
      return g;
    });
    const result = mergeGeometries(geometries, false);
    if (!result) return;
    mesh(p, result, m);
    geometries.forEach((g) => g.dispose());
    items.forEach((o) => {
      o.removeFromParent();
      o.geometry.dispose();
    });
  });
}
