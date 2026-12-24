import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import * as art from "./art";

export type P = [number, number, number];
export type Finish = string | T.Material;
export const pi = Math.PI,
  tau = 2 * pi;
export const v = (p: P) => new T.Vector3(...p);
export const vec = (x: number, y: number, z: number): P => [x, y, z];

export function studio(scene: T.Scene) {
  const rand = art.random(123783);
  const root = new T.Group();
  scene.add(root);
  const materials = new Map<string, T.Material>();
  const wood = art.timber(),
    fabric = art.weave();
  const texture = (texture: T.Texture, n = 1, m = n) => {
    const t = texture.clone();
    t.repeat.set(n, m);
    t.needsUpdate = true;
    return t;
  };
  function finish(color: string, map?: T.Texture, shine = 0, double = false) {
    const key = [color, map?.uuid, shine, double].join("/");
    if (!materials.has(key))
      materials.set(
        key,
        new T.MeshPhongMaterial({
          color,
          map: map ?? null,
          shininess: shine || 8,
          specular: new T.Color().setScalar(shine ? 0.32 : 0.023),
          side: double ? T.DoubleSide : T.FrontSide,
        }),
      );
    return materials.get(key)!;
  }
  function basic(color: string, map?: T.Texture) {
    const key = color + "lit" + map?.uuid;
    if (!materials.has(key))
      materials.set(key, new T.MeshBasicMaterial({ color, map: map ?? null, side: T.DoubleSide }));
    return materials.get(key)!;
  }
  const oak = finish("#b47a59", wood),
    walnut = finish("#825038", wood);
  const ebony = finish("#55372d", wood),
    cedar = finish("#f6c58f", wood);
  const brass = finish("#dfa355", undefined, 30),
    gold = finish("#ffce72", undefined, 57);
  const bronze = finish("#91532b", undefined, 22),
    black = finish("#201923", undefined, 18);
  const velvet = finish("#8f1027", fabric),
    wool = finish("#ffedcf", fabric);
  const spruce = finish("#125054", fabric);
  const knit = finish("#ffffff", art.alpineFabric());
  const needle = new T.MeshLambertMaterial({ map: art.fir(), alphaTest: 0.41, side: T.DoubleSide });
  const garden = art.sky();
  const glowPoints: { p: T.Vector3; size: number; color: T.Color; phase: number }[] = [];
  const shadeMap = art.paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#09030af9");
    g.addColorStop(0.45, "#09030abe");
    g.addColorStop(0.78, "#09030a50");
    g.addColorStop(1, "#09030a00");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const shade = new T.MeshBasicMaterial({
    map: shadeMap,
    transparent: true,
    opacity: 0.77,
    depthWrite: false,
  });
  const geometries = new Map<string, T.BufferGeometry>();
  function geometry(key: string, create: () => T.BufferGeometry) {
    if (!geometries.has(key)) geometries.set(key, create());
    return geometries.get(key)!;
  }
  function add<TObj extends T.Object3D>(parent: T.Object3D, o: TObj, p: P) {
    o.position.set(...p);
    parent.add(o);
    return o;
  }
  const group = (parent: T.Object3D, p: P, a = 0) => {
    const g = add(parent, new T.Group(), p);
    g.rotation.y = a;
    return g;
  };
  const mesh = (g: T.Object3D, geo: T.BufferGeometry, m: Finish, p: P) =>
    add(g, new T.Mesh(geo, typeof m === "string" ? finish(m) : m), p);
  const block = (g: T.Object3D, m: Finish, p: P, size: P, round = 0) => {
    const geo = round
      ? geometry(size + "r" + round, () => new RoundedBoxGeometry(...size, 2, round))
      : geometry("box", () => new T.BoxGeometry());
    const o = mesh(g, geo, m, p);
    if (!round) o.scale.set(...size);
    return o;
  };
  const ball = (g: T.Object3D, m: Finish, p: P, r: number | P, n = 16) => {
    const o = mesh(
      g,
      geometry("s" + n, () => new T.SphereGeometry(1, n, Math.max(5, n * 0.625))),
      m,
      p,
    );
    if (typeof r === "number") o.scale.setScalar(r);
    else o.scale.set(...r);
    return o;
  };
  const cylinder = (g: T.Object3D, m: Finish, p: P, r: number, h: number, top = r, n = 24) => {
    const o = mesh(
      g,
      geometry("c" + top / r + "/" + n, () => new T.CylinderGeometry(top / r, 1, 1, n)),
      m,
      p,
    );
    o.scale.set(r, h, r);
    return o;
  };
  const beam = (g: T.Object3D, m: Finish, a: P, b: P, r: number, end = r, n = 8) => {
    const d = v(b).sub(v(a));
    const o = cylinder(g, m, v(a).lerp(v(b), 0.5).toArray(), r, d.length(), end, n);
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return o;
  };
  function tube(g: T.Object3D, m: Finish, path: P[], r: number, n = 24, closed = false) {
    const curve = new T.CatmullRomCurve3(path.map(v), closed);
    return mesh(g, new T.TubeGeometry(curve, n, r, 7, closed), m, [0, 0, 0]);
  }
  function ring(g: T.Object3D, m: Finish, p: P, r: number, thick: number, flat = false, arc = tau) {
    const o = mesh(
      g,
      geometry(
        ["t", r, thick, arc].join("/"),
        () => new T.TorusGeometry(r, thick, 9, Math.max(24, Math.round(64 * r)), arc),
      ),
      m,
      p,
    );
    if (flat) o.rotation.x = pi / 2;
    return o;
  }
  const plane = (g: T.Object3D, m: Finish, p: P, w: number, h: number) => {
    const o = mesh(
      g,
      geometry("plane", () => new T.PlaneGeometry()),
      m,
      p,
    );
    o.scale.set(w, h, 1);
    return o;
  };
  const shadow = (g: T.Object3D, x: number, z: number, w: number, d: number, y = 0.009) => {
    const o = plane(g, shade, [x, y, z], w, d);
    o.rotation.x = -pi / 2;
    return o;
  };
  const point = (p: P, color: string, power: number, distance: number, falloff = 1.8) =>
    add(scene, new T.PointLight(color, power, distance, falloff), p);
  function glow(g: T.Object3D, p: P, size: number, col = "#ffac48", strength = 1, twinkle = false) {
    glowPoints.push({
      p: g.localToWorld(v(p)),
      size,
      color: new T.Color(col).multiplyScalar(strength),
      phase: col === "#ffac44" || col === "#ffb954" ? -2 : twinkle ? rand() * tau : -1,
    });
  }
  function halos() {
    const geo = new T.InstancedBufferGeometry().copy(
      new T.PlaneGeometry() as unknown as T.InstancedBufferGeometry,
    );
    geo.instanceCount = glowPoints.length;
    geo.setAttribute(
      "center",
      new T.InstancedBufferAttribute(new Float32Array(glowPoints.flatMap((x) => x.p.toArray())), 3),
    );
    geo.setAttribute(
      "tint",
      new T.InstancedBufferAttribute(new Float32Array(glowPoints.flatMap((x) => x.color.toArray())), 3),
    );
    geo.setAttribute(
      "param",
      new T.InstancedBufferAttribute(new Float32Array(glowPoints.flatMap((x) => [x.size, x.phase])), 2),
    );
    const mat = new T.ShaderMaterial({
      uniforms: { time: { value: 0 }, light: { value: 1 } },
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
      vertexShader: `attribute vec3 center, tint; attribute vec2 param;
        uniform float time, light; varying vec2 xy; varying vec3 glow;
        void main() {
          xy=uv*2.-1.; glow=tint*(param.y<0.?1.:(.74+.26*sin(time*2.6+param.y)));
          vec4 pos=modelViewMatrix*vec4(center,1.);
          if(param.y < -1.5)glow*=light; pos.z+=.035; pos.xy+=position.xy*param.x;
          gl_Position=projectionMatrix*pos;
        }`,
      fragmentShader: `varying vec2 xy; varying vec3 glow;
        void main(){
          float d=length(xy);
          float k=max(0.,1.-d);
          gl_FragColor=vec4(glow, pow(k,3.)*.47+exp(-12.*d)*.88);
        }`,
    });
    const o = new T.Mesh(geo, mat);
    o.frustumCulled = false;
    o.renderOrder = 3;
    scene.add(o);
    return mat.uniforms;
  }
  function bough(g: T.Object3D, a: P, b: P, width: number, tilt = 0) {
    const direction = v(b).sub(v(a));
    const o = plane(g, needle, v(a).lerp(v(b), 0.5).toArray(), width, direction.length());
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), direction.normalize());
    o.rotateY(tilt);
    return o;
  }
  function garland(g: T.Object3D, path: P[], thick: number, count: number) {
    const curve = new T.CatmullRomCurve3(path.map(v));
    mesh(g, new T.TubeGeometry(curve, count, thick * 0.44, 7), "#0d2b1f", [0, 0, 0]);
    for (let i = 0; i < count; i++) {
      const a = curve.getPointAt(i / count),
        b = curve.getPointAt(Math.min((i + 2) / count, 1));
      for (let j = 0; j < 5; j++) {
        const angle = (j * tau) / 5 + rand() * 0.57;
        const end = b
          .clone()
          .add(new T.Vector3((rand() - 0.5) * thick, Math.sin(angle) * thick, Math.cos(angle) * thick));
        bough(g, a.toArray(), end.toArray(), thick * 1.45, rand() * pi);
      }
      const pt = a
        .clone()
        .add(new T.Vector3(0, (rand() - 0.5) * thick, thick * 0.75))
        .toArray();
      if (i % 3 === 1) ball(g, i % 2 ? gold : finish("#c31021", undefined, 44), pt, thick * 0.37, 10);
      else {
        ball(g, basic("#fff9ac"), pt, 0.013, 7);
        glow(g, pt, 0.26, "#ffbb55", 1, true);
      }
    }
  }

  // Flatten stationary geometry once so the number of draws stays small.
  function batch(target: T.Group) {
    target.updateWorldMatrix(true, true);
    const inverse = target.matrixWorld.clone().invert();
    const groups = new Map<T.Material, T.BufferGeometry[]>();
    target.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      const geo: T.BufferGeometry = o.geometry.clone();
      geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
      const mat = o.material;
      if (!groups.has(mat)) groups.set(mat, []);
      groups.get(mat)!.push(geo);
    });
    target.clear();
    for (const [mat, geos] of groups) {
      const mixed = geos.some((g) => !!g.index) && geos.some((g) => !g.index);
      const geo = mergeGeometries(mixed ? geos.map((g) => (g.index ? g.toNonIndexed() : g)) : geos);
      target.add(new T.Mesh(geo, mat));
    }
  }
  return {
    scene,
    root,
    rand,
    finish,
    basic,
    texture,
    wood,
    fabric,
    oak,
    walnut,
    ebony,
    cedar,
    brass,
    gold,
    bronze,
    black,
    velvet,
    wool,
    spruce,
    knit,
    garden,
    add,
    group,
    mesh,
    block,
    ball,
    cylinder,
    beam,
    tube,
    ring,
    plane,
    shadow,
    point,
    glow,
    halos,
    bough,
    garland,
    batch,
  };
}
export type Studio = ReturnType<typeof studio>;
