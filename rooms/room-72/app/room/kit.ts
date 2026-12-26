import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export type Mat = THREE.Material;

export const std = (color: THREE.ColorRepresentation, roughness = 0.75, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export const glow = (color: THREE.ColorRepresentation, strength = 1) => {
  const m = new THREE.MeshBasicMaterial({ color });
  m.color.multiplyScalar(strength);
  return m;
};

function place<T extends THREE.Object3D>(o: T, parent: THREE.Object3D, x: number, y: number, z: number): T {
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

export function mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: Mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return place(m, parent, x, y, z);
}

export const box = (p: THREE.Object3D, w: number, h: number, d: number, mat: Mat, x = 0, y = 0, z = 0) =>
  mesh(p, new THREE.BoxGeometry(w, h, d), mat, x, y, z);

export const soft = (p: THREE.Object3D, w: number, h: number, d: number, r: number, mat: Mat, x = 0, y = 0, z = 0) =>
  mesh(p, new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), mat, x, y, z);

export const cyl = (p: THREE.Object3D, rt: number, rb: number, h: number, mat: Mat, x = 0, y = 0, z = 0, seg = 20) =>
  mesh(p, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z);

export const ball = (p: THREE.Object3D, r: number, mat: Mat, x = 0, y = 0, z = 0, seg = 20) =>
  mesh(p, new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7)), mat, x, y, z);

export const lathe = (p: THREE.Object3D, profile: [number, number][], mat: Mat, x = 0, y = 0, z = 0, seg = 28) =>
  mesh(p, new THREE.LatheGeometry(profile.map(([a, b]) => new THREE.Vector2(a, b)), seg), mat, x, y, z);

export function group(parent: THREE.Object3D, x = 0, y = 0, z = 0, ry = 0) {
  const g = place(new THREE.Group(), parent, x, y, z);
  g.rotation.y = ry;
  return g;
}

/** A canvas painted by `draw`, as a texture. */
export function painted(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

/** A soft round sprite for particles and halos. */
export const dotTexture = () =>
  painted(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.3, "rgba(255,255,255,.8)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
