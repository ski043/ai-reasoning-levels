import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Material = T.Material;
export type Parent = T.Object3D;
export const TAU = Math.PI * 2;
export const vec = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
export function randomSequence(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function group(parent: Parent, x = 0, y = 0, z = 0) {
  const g = new T.Group();
  parent.add(g);
  g.position.set(x, y, z);
  return g;
}

export function mesh<G extends T.BufferGeometry, M extends Material>(
  p: Parent,
  geometry: G,
  material: M,
  x = 0,
  y = 0,
  z = 0,
) {
  const m = new T.Mesh(geometry, material);
  p.add(m);
  m.position.set(x, y, z);
  return m;
}

export const basic = (color: T.ColorRepresentation) => new T.MeshBasicMaterial({ color, toneMapped: false });
export const surface = (
  color: T.ColorRepresentation,
  roughness = 0.6,
  metalness = 0,
  map: T.Texture | null = null,
) => new T.MeshStandardMaterial({ color, roughness, metalness, map });

export function box(
  p: Parent,
  m: Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0,
  segments = 2,
) {
  return mesh(p, r ? new RoundedBoxGeometry(w, h, d, segments, r) : new T.BoxGeometry(w, h, d), m, x, y, z);
}
export function cylinder(
  p: Parent,
  m: Material,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  b = r,
  segments = 48,
) {
  return mesh(p, new T.CylinderGeometry(r, b, h, segments), m, x, y, z);
}
export function ball(
  p: Parent,
  m: Material,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry = rx,
  rz = rx,
  n = 24,
) {
  const o = mesh(p, new T.SphereGeometry(1, n, Math.floor(n * 0.67)), m, x, y, z);
  o.scale.set(rx, ry, rz);
  return o;
}
export function torus(
  p: Parent,
  m: Material,
  x: number,
  y: number,
  z: number,
  r: number,
  th: number,
  horizontal = false,
) {
  const o = mesh(p, new T.TorusGeometry(r, th, 10, 64), m, x, y, z);
  if (horizontal) o.rotation.x = -Math.PI / 2;
  return o;
}
export function tube(
  p: Parent,
  m: Material,
  points: T.Vector3[],
  r: number,
  closed = false,
  n = 24,
  sides = 8,
) {
  return mesh(p, new T.TubeGeometry(new T.CatmullRomCurve3(points, closed), n, r, sides, closed), m);
}
export function canvasMap(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function softDisc() {
  return canvasMap(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [r, a] of [
      [0, 1],
      [0.13, 0.81],
      [0.28, 0.51],
      [0.56, 0.2],
      [0.8, 0.055],
      [1, 0],
    ])
      g.addColorStop(r, `rgba(255,255,255,${a})`);
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}
export function glow(
  p: Parent,
  map: T.Texture,
  color: number,
  x: number,
  y: number,
  z: number,
  size: number,
  opacity = 0.45,
) {
  const s = new T.Sprite(
    new T.SpriteMaterial({
      map,
      color,
      opacity,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }),
  );
  p.add(s);
  s.position.set(x, y, z);
  s.scale.setScalar(size);
  return s;
}

// Batch stationary objects sharing a finish, keeping animated parts separate.
export function batch(root: Parent) {
  root.updateWorldMatrix(true, true);
  const local = new T.Matrix4().copy(root.matrixWorld).invert();
  const sets = new Map<T.Material, T.Mesh[]>();
  root.traverse((o) => {
    if (!(o instanceof T.Mesh) || Array.isArray(o.material) || o.material.transparent) return;
    if (!sets.has(o.material)) sets.set(o.material, []);
    sets.get(o.material)!.push(o);
  });
  for (const [mat, parts] of sets) {
    if (parts.length < 2) continue;
    const geos = parts.map((o) => {
      const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      geo.applyMatrix4(new T.Matrix4().multiplyMatrices(local, o.matrixWorld));
      o.removeFromParent();
      o.geometry.dispose();
      return geo;
    });
    const geo = mergeGeometries(geos);
    mesh(root, geo, mat);
    geos.forEach((g) => g.dispose());
  }
}
