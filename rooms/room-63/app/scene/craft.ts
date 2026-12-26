import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const PI = Math.PI;
export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
export function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d", { willReadFrequently: true })!);
  const tex = new T.CanvasTexture(el);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

export const grain = (c: CanvasRenderingContext2D, intensity: number, seed = 90) => {
  const r = random(seed);
  const w = c.canvas.width,
    h = c.canvas.height,
    im = c.getImageData(0, 0, w, h);
  for (let i = 0; i < w * h * 4; i += 4) {
    const v = (r() - 0.5) * intensity;
    for (let j = 0; j < 3; j++) im.data[i + j] += v;
  }
  c.putImageData(im, 0, 0);
};

function woodTexture() {
  const rand = random(723);
  return canvas(1024, 512, (c) => {
    c.fillStyle = "#e0c5a7";
    c.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 3400; i++) {
      let y = rand() * 512;
      const x = rand() * 1140 - 120,
        len = 40 + rand() * 650,
        amp = rand() * 4;
      c.lineWidth = rand() ** 4 * 3 + 0.3;
      c.strokeStyle = rand() < 0.6 ? "#582f1620" : "#fff3d525";
      c.beginPath();
      for (let j = 0; j < len; j += 6) {
        const p = x + j;
        c.lineTo(
          p,
          y + Math.sin(p * 0.012 + y * 0.08) * amp + Math.sin(p * 0.035 + y * 0.04) * amp * 0.3 + rand() * 0.7,
        );
      }
      c.stroke();
    }
    for (let k = 0; k < 9; k++) {
      const x = rand() * 1024,
        y = rand() * 512;
      for (let i = 0; i < 18; i++) {
        c.strokeStyle = "#44190518";
        c.beginPath();
        c.ellipse(x, y, 2 + i * 3 + rand() * 4, 1 + i * 0.54, 0, 0, 2 * PI);
        c.stroke();
      }
    }
    grain(c, 18);
  });
}

type Parent = T.Object3D;
export type Material = T.Material;
export type XYZ = [number, number, number];

export function group(parent: Parent, x = 0, y = 0, z = 0, rot = 0) {
  const g = new T.Group();
  g.position.set(x, y, z);
  g.rotation.y = rot;
  parent.add(g);
  return g;
}
export function mesh(parent: Parent, geo: T.BufferGeometry, mat: Material, x = 0, y = 0, z = 0) {
  const obj = new T.Mesh(geo, mat);
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}
export function box(
  parent: Parent,
  mat: Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0,
) {
  return mesh(
    parent,
    r ? new RoundedBoxGeometry(w, h, d, r < 0.06 ? 1 : 2, r) : new T.BoxGeometry(w, h, d),
    mat,
    x,
    y,
    z,
  );
}
export function orb(
  parent: Parent,
  mat: Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h = w,
  d = w,
  n = 12,
) {
  const small = Math.max(w, h, d) < 0.045;
  const segments = small ? Math.min(n, 7) : n;
  const o = mesh(
    parent,
    new T.SphereGeometry(1, segments, small ? 4 : Math.max(5, Math.floor(segments * 0.63))),
    mat,
    x,
    y,
    z,
  );
  o.scale.set(w, h, d);
  return o;
}
export function cyl(
  parent: Parent,
  mat: Material,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  b = r,
  n = 28,
) {
  return mesh(parent, new T.CylinderGeometry(r, b, h, n), mat, x, y, z);
}
export function rod(parent: Parent, mat: Material, from: XYZ, to: XYZ, r: number, n = 8, r2 = r) {
  const a = new T.Vector3(...from),
    b = new T.Vector3(...to);
  const obj = cyl(parent, mat, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, r2, a.distanceTo(b), r, n);
  obj.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize());
  return obj;
}
export function curve(parent: Parent, mat: Material, coords: XYZ[], r: number, steps = 32, n = 6) {
  return mesh(
    parent,
    new T.TubeGeometry(new T.CatmullRomCurve3(coords.map((p) => new T.Vector3(...p))), steps, r, n, false),
    mat,
  );
}
export function ring(parent: Parent, mat: Material, x: number, y: number, z: number, r: number, thick: number) {
  return mesh(parent, new T.TorusGeometry(r, thick, r < 0.12 ? 5 : 8, r < 0.12 ? 20 : 48), mat, x, y, z);
}
export function plane(parent: Parent, mat: Material, x: number, y: number, z: number, w: number, h: number) {
  return mesh(parent, new T.PlaneGeometry(w, h), mat, x, y, z);
}
export function light(
  parent: Parent,
  color: number,
  x: number,
  y: number,
  z: number,
  power: number,
  reach: number,
  decay = 1.9,
) {
  const l = new T.PointLight(color, power, reach, decay);
  l.position.set(x, y, z);
  parent.add(l);
  return l;
}

function reflections() {
  const faces = Array.from({ length: 6 }, (_, i) => {
    const cnv = document.createElement("canvas");
    cnv.width = cnv.height = 128;
    const c = cnv.getContext("2d", { willReadFrequently: true })!;
    const grad = c.createLinearGradient(0, 0, 0, 128);
    ["#321907", "#b97533", "#ffe19b", "#fff5c0", "#8a551f", "#2d1509", "#a1652c", "#4b2413"].forEach((col, j) =>
      grad.addColorStop(j / 7, col),
    );
    c.fillStyle = grad;
    c.fillRect(0, 0, 128, 128);
    for (const xx of [8, 20, 72, 96]) {
      c.fillStyle = i === 5 ? "#aecaff" : "#fffadc";
      c.globalAlpha = xx > 50 ? 0.92 : 0.48;
      c.fillRect(xx, 22, xx === 72 ? 16 : 5, 50);
    }
    return cnv;
  });
  const t = new T.CubeTexture(faces);
  t.colorSpace = T.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export class Craft {
  rnd = random(6356);
  wood = woodTexture();
  env = reflections();
  mats = new Map<number, T.MeshPhongMaterial>();
  woods = new Map<number, T.MeshPhongMaterial>();
  solid(color: number) {
    if (!this.mats.has(color))
      this.mats.set(color, new T.MeshPhongMaterial({ color, shininess: 14, specular: 0x101010 }));
    return this.mats.get(color)!;
  }
  timber(color: number) {
    if (!this.woods.has(color))
      this.woods.set(color, new T.MeshPhongMaterial({ color, map: this.wood, shininess: 24, specular: 0x1d1610 }));
    return this.woods.get(color)!;
  }
  brass = new T.MeshPhongMaterial({
    color: 0xc98938,
    envMap: this.env,
    reflectivity: 0.65,
    combine: T.MixOperation,
    shininess: 40,
    specular: 0xffcd88,
  });
  black = this.solid(0x171411);
  dark = this.timber(0x583628);
  oak = this.timber(0x9c6440);
  walnut = this.timber(0x754028);
  lamp = new T.MeshBasicMaterial({ color: 0xffedb6 });
  warm = new T.MeshBasicMaterial({ color: 0xffb356 });
  shadowMap = canvas(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#10040aea");
    g.addColorStop(0.45, "#100409c4");
    g.addColorStop(0.8, "#14050840");
    g.addColorStop(1, "#16040900");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  shadowMat = new T.MeshBasicMaterial({
    map: this.shadowMap,
    transparent: true,
    depthWrite: false,
    userData: { batch: true },
  });
  shadow(p: Parent, x: number, y: number, z: number, w: number, d: number) {
    const o = plane(p, this.shadowMat, x, y, z, w, d);
    o.rotation.x = -PI / 2;
    return o;
  }
  private lights: { p: Parent; x: number; y: number; z: number; size: number; tint: number }[] = [];
  glow(p: Parent, x: number, y: number, z: number, size: number, tint = 0xffaf49) {
    this.lights.push({ p, x, y, z, size, tint });
  }
  buildGlows(scene: T.Scene) {
    const positions: number[] = [],
      colors: number[] = [],
      sizes: number[] = [];
    for (const { p, x, y, z, size, tint } of this.lights) {
      positions.push(...p.localToWorld(new T.Vector3(x, y, z)).toArray());
      colors.push(...new T.Color(tint).toArray());
      sizes.push(size);
    }
    this.lights.length = 0;
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute("tint", new T.Float32BufferAttribute(colors, 3));
    geo.setAttribute("size", new T.Float32BufferAttribute(sizes, 1));
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { resolution: { value: 900 }, dim: { value: 1 } },
      vertexShader: `attribute vec3 tint; attribute float size; uniform float resolution;
       varying vec3 hue;
       void main(){
         vec4 v=modelViewMatrix*vec4(position,1.);
         v.xyz-=normalize(v.xyz)*min(size*.17,.15);
         gl_Position=projectionMatrix*v;
         gl_PointSize=clamp(size*resolution/(-v.z),2.,360.);
         hue=tint;
       }`,
      fragmentShader: `varying vec3 hue; uniform float dim;
       void main(){
         float d=length(gl_PointCoord-.5)*2.;
         float a=pow(max(0.,1.-d),3.);
         gl_FragColor=vec4(pow(hue,vec3(.58)),a*dim*.7);
       }`,
    });
    const pts = new T.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    scene.add(pts);
    return mat.uniforms;
  }
}

// Bake local transforms once for the many small static parts of the interior.
export function batch(root: T.Group) {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert(),
    sets = new Map<T.Material, T.Mesh[]>();
  root.traverse((obj) => {
    if (
      !(obj instanceof T.Mesh) ||
      obj instanceof T.InstancedMesh ||
      Array.isArray(obj.material) ||
      (obj.material.transparent && !obj.material.userData.batch) ||
      obj.userData.mobile
    )
      return;
    const set = sets.get(obj.material) ?? [];
    set.push(obj);
    sets.set(obj.material, set);
  });
  for (const [mat, objs] of sets) {
    if (objs.length < 2) continue;
    const geos = objs.map((obj) => {
      const geo = obj.geometry.clone();
      if (!geo.index) geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, i) => i));
      for (const key in geo.attributes)
        if (!["position", "normal", "uv", "color"].includes(key)) geo.deleteAttribute(key);
      geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, obj.matrixWorld));
      return geo;
    });
    if (
      geos.every(
        (g) => g.attributes.normal && g.attributes.uv && !!g.attributes.color === !!geos[0].attributes.color,
      )
    ) {
      const merged = mergeGeometries(geos);
      if (merged) {
        for (const o of objs) {
          o.removeFromParent();
          o.geometry.dispose();
        }
        mesh(root, merged, mat);
      }
    }
    for (const g of geos) g.dispose();
  }
}
