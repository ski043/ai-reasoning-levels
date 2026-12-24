import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type Parent = T.Object3D;
export type Paint = T.Material | string | number;
export const PI = Math.PI,
  TAU = PI * 2;
export const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
export function rng(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}
export function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, rx = 1, ry = 1) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!);
  const texture = new T.CanvasTexture(el);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.colorSpace = T.SRGBColorSpace;
  texture.repeat.set(rx, ry);
  texture.anisotropy = 4;
  return texture;
}
export const basic = (color: T.ColorRepresentation, map?: T.Texture) =>
  new T.MeshBasicMaterial({ color, ...(map ? { map } : {}) });
export const matte = (color: T.ColorRepresentation, map?: T.Texture) =>
  new T.MeshLambertMaterial({ color, ...(map ? { map } : {}) });

export function group(parent: Parent, x = 0, y = 0, z = 0, ry = 0) {
  const g = new T.Group();
  parent.add(g);
  g.position.set(x, y, z);
  g.rotation.y = ry;
  return g;
}
export function bulb(
  parent: Parent,
  color: T.ColorRepresentation,
  intensity: number,
  range: number,
  x: number,
  y: number,
  z: number,
) {
  const l = new T.PointLight(color, intensity, range);
  parent.add(l);
  l.position.set(x, y, z);
  return l;
}
export function stroke(
  ctx: CanvasRenderingContext2D,
  points: number[][],
  color: string,
  width: number,
  fill = false,
) {
  ctx.beginPath();
  for (const [i, p] of points.entries()) i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]);
  if (fill) {
    ctx.fillStyle = color;
    ctx.fill();
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}
export function radial(shadow = false) {
  return canvas(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    [1, ...(shadow ? [0.96, 0.68, 0.38, 0.13] : [0.54, 0.24, 0.1, 0.028]), 0].forEach((a, i) =>
      g.addColorStop(i / 5, "rgba(255,255,255," + a + ")"),
    );
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}
export class Kit {
  private colors = new Map<string | number, T.Material>();
  private solid = new T.BoxGeometry();
  private circle = new T.SphereGeometry(1, 16, 10);
  private quad = new T.PlaneGeometry();
  private rounds = new Map<string, T.BufferGeometry>();
  private glowMap = radial();
  private aoMap = radial(true);
  gold = new T.MeshPhongMaterial({ color: 0xb97b36, specular: 0xffdfa8, shininess: 31 });
  brass = new T.MeshPhongMaterial({ color: 0x825029, specular: 0xfac07a, shininess: 25 });
  bone = new T.MeshPhongMaterial({ color: 0xffdea0, specular: 0xffebc4, shininess: 52 });
  bright = basic(0xfff3cd);
  paint(m: Paint) {
    if (typeof m === "object") return m;
    if (!this.colors.has(m)) this.colors.set(m, matte(m));
    return this.colors.get(m)!;
  }
  mesh(p: Parent, g: T.BufferGeometry, m: Paint, x = 0, y = 0, z = 0) {
    const o = new T.Mesh(g, this.paint(m));
    p.add(o);
    o.position.set(x, y, z);
    return o;
  }
  box(p: Parent, m: Paint, x: number, y: number, z: number, w: number, h: number, d: number, r = 0) {
    let geo: T.BufferGeometry = this.solid;
    if (r) {
      const id = [w, h, d, r].join(",");
      if (!this.rounds.has(id)) this.rounds.set(id, new RoundedBoxGeometry(w, h, d, 2, r));
      geo = this.rounds.get(id)!;
    }
    const o = this.mesh(p, geo, m, x, y, z);
    if (!r) o.scale.set(w, h, d);
    return o;
  }
  plane(p: Parent, m: Paint, x: number, y: number, z: number, w: number, h: number, rx = 0, ry = 0) {
    const o = this.mesh(p, this.quad, m, x, y, z);
    o.scale.set(w, h, 1);
    o.rotation.set(rx, ry, 0);
    return o;
  }
  ball(p: Parent, m: Paint, x: number, y: number, z: number, r: number, h = r, d = r) {
    const o = this.mesh(p, this.circle, m, x, y, z);
    o.scale.set(r, h, d);
    return o;
  }
  cyl(p: Parent, m: Paint, x: number, y: number, z: number, r: number, h: number, top = r, n = 32) {
    return this.mesh(p, new T.CylinderGeometry(top, r, h, n), m, x, y, z);
  }
  rod(p: Parent, m: Paint, start: T.Vector3, end: T.Vector3, r: number, r2 = r, n = 10) {
    const dir = end.clone().sub(start);
    const o = this.cyl(
      p,
      m,
      (start.x + end.x) / 2,
      (start.y + end.y) / 2,
      (start.z + end.z) / 2,
      r,
      dir.length(),
      r2,
      n,
    );
    o.quaternion.setFromUnitVectors(V(0, 1, 0), dir.normalize());
    return o;
  }
  ring(
    p: Parent,
    m: Paint,
    x: number,
    y: number,
    z: number,
    r: number,
    t: number,
    rx = PI / 2,
    arc = TAU,
    n = 40,
  ) {
    const o = this.mesh(p, new T.TorusGeometry(r, t, 8, n, arc), m, x, y, z);
    o.rotation.x = rx;
    return o;
  }
  tube(p: Parent, m: Paint, pts: T.Vector3[], r: number, n = 32, segments = 8) {
    return this.mesh(p, new T.TubeGeometry(new T.CatmullRomCurve3(pts), n, r, segments), m);
  }
  halo(p: Parent, x: number, y: number, z: number, color: number, w: number, amount = 0.5, h = w) {
    const m = new T.SpriteMaterial({
      color,
      map: this.glowMap,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      opacity: amount,
    });
    const sprite = new T.Sprite(m);
    sprite.position.set(x, y, z);
    sprite.scale.set(w, h, 1);
    p.add(sprite);
    return sprite;
  }
  shadow(p: Parent, x: number, y: number, z: number, w: number, d: number, a = 0.74, rx = -PI / 2) {
    const m = new T.MeshBasicMaterial({
      color: 0x180904,
      map: this.aoMap,
      transparent: true,
      depthWrite: false,
      opacity: a,
    });
    return this.plane(p, m, x, y, z, w, d, rx);
  }
}

// Static ornaments and mouldings share a small set of draw calls. Leave moving parts separate.
export function batch(root: Parent) {
  root.updateWorldMatrix(true, true);
  const local = root.matrixWorld.clone().invert();
  const perPaint = new Map<T.Material, T.Mesh[]>();
  root.traverse((o) => {
    if (
      o instanceof T.Mesh &&
      !(o instanceof T.InstancedMesh) &&
      !Array.isArray(o.material) &&
      !o.material.transparent
    ) {
      if (!perPaint.has(o.material)) perPaint.set(o.material, []);
      perPaint.get(o.material)!.push(o);
    }
  });
  for (const [material, list] of perPaint) {
    if (list.length < 2) continue;
    const parts: T.BufferGeometry[] = [];
    for (const mesh of list) {
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const key of Object.keys(g.attributes))
        if (!["position", "normal", "uv"].includes(key)) g.deleteAttribute(key);
      if (!g.attributes.uv)
        g.setAttribute(
          "uv",
          new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2),
        );
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(local.clone().multiply(mesh.matrixWorld));
      parts.push(g);
    }
    const merged = mergeGeometries(parts);
    if (merged) {
      root.add(new T.Mesh(merged, material));
      for (const mesh of list) mesh.removeFromParent();
    }
    for (const g of parts) g.dispose();
  }
}
