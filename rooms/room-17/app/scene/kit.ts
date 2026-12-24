import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
export function paint(size: number, draw: (c: CanvasRenderingContext2D, s: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}
export function grain(wood = false) {
  const r = random(45);
  return paint(512, (c, s) => {
    const data = c.createImageData(s, s);
    const lines = Array.from({ length: 512 }, () => r());
    for (let y = 0; y < s; y++)
      for (let x = 0; x < s; x++) {
        const u = (2 * Math.PI * x) / s,
          v = (2 * Math.PI * y) / s;
        const k = x + 8 * Math.sin(v + u * 2) + 2 * Math.cos(3 * v + 4 * u) + 1.5 * Math.sin(v * 2 + u * 11);
        const a = wood
          ? 207 +
            24 * Math.sin(k * 0.34) +
            12 * Math.cos(k * 0.98) +
            36 * (lines[Math.floor(k + 512) % 512] - 0.5) +
            20 * r()
          : 205 + 40 * r() + 6 * Math.sin(x * Math.PI * 0.5) + 5 * Math.sin(y * Math.PI * 0.5);
        const i = (x + y * s) * 4;
        data.data[i] = data.data[i + 1] = data.data[i + 2] = a;
        data.data[i + 3] = 255;
      }
    c.putImageData(data, 0, 0);
  });
}
export function halo() {
  return paint(128, (c, s) => {
    const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [a, b] of [
      [0, 1],
      [0.12, 0.78],
      [0.3, 0.39],
      [0.58, 0.12],
      [1, 0],
    ])
      gradient.addColorStop(a, `rgba(255,255,255,${b})`);
    c.fillStyle = gradient;
    c.fillRect(0, 0, s, s);
  });
}
export function mesh(parent: T.Object3D, geo: T.BufferGeometry, mat: T.Material, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(geo, mat);
  parent.add(m);
  m.position.set(x, y, z);
  return m;
}
export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group();
  parent.add(g);
  g.position.set(x, y, z);
  return g;
}
export function box(
  p: T.Object3D,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0,
) {
  return mesh(p, r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d), m, x, y, z);
}
export function oval(
  p: T.Object3D,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const o = mesh(p, new T.SphereGeometry(1, 32, 20), m, x, y, z);
  o.scale.set(w, h, d);
  return o;
}
export function drum(
  p: T.Object3D,
  m: T.Material,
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
export function tube(p: T.Object3D, m: T.Material, points: number[][], r: number, closed = false) {
  return mesh(
    p,
    new T.TubeGeometry(
      new T.CatmullRomCurve3(
        points.map((a) => new T.Vector3(...a)),
        closed,
      ),
      Math.max(16, points.length * 4),
      r,
      8,
      closed,
    ),
    m,
  );
}
// Batch stationary details with the same finish into a single draw call.
export function batch(root: T.Group) {
  const byMaterial = new Map<T.Material, T.BufferGeometry[]>();
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  root.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const geo: T.BufferGeometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    geo.applyMatrix4(inverse.clone().multiply(o.matrixWorld));
    const list = byMaterial.get(o.material) || [];
    list.push(geo);
    byMaterial.set(o.material, list);
    o.geometry.dispose();
  });
  root.clear();
  byMaterial.forEach((geos, mat) => mesh(root, mergeGeometries(geos), mat));
}
export const plain = (color: string) => new T.MeshBasicMaterial({ color });
export function glow(
  p: T.Object3D,
  map: T.Texture,
  color: string,
  x: number,
  y: number,
  z: number,
  size: number,
  opacity: number,
) {
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map,
      color,
      opacity,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  sprite.position.set(x, y, z);
  sprite.scale.setScalar(size);
  p.add(sprite);
  return sprite;
}
