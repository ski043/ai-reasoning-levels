import * as T from "three";

export type V3 = [number, number, number];
export type RGB = [number, number, number];
export const { sin, cos, pow, abs, min, max, sqrt, PI } = Math;
export const TAU = PI * 2;
export function generator(seed: number) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
export function rgb(n: number): RGB {
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export function scale(c: RGB, k: number): RGB {
  return [c[0] * k, c[1] * k, c[2] * k];
}
export function mix(c: RGB, b: RGB, k: number): RGB {
  return [c[0] * (1 - k) + b[0] * k, c[1] * (1 - k) + b[1] * k, c[2] * (1 - k) + b[2] * k];
}
export function add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function unit(a: V3): V3 {
  return scale(a, 1 / (Math.hypot(...a) || 1));
}
export function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function clamp(v: number) {
  return min(1, max(0, v));
}
export function smooth(a: number, b: number, t: number) {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
}
export const altitude = (deg: number) => Math.tan((deg * PI) / 180);

/** Small scenic objects share a single draw call. The baked-in colours are painter's sRGB. */
export class Painted {
  xyz: number[] = [];
  colors: number[] = [];
  indices: number[] = [];
  tri(a: V3, b: V3, c: V3, f: RGB, g = f, h = f) {
    const j = this.xyz.length / 3;
    this.xyz.push(...a, ...b, ...c);
    this.colors.push(...f, ...g, ...h);
    this.indices.push(j, j + 1, j + 2);
  }
  quad(a: V3, b: V3, c: V3, d: V3, f: RGB, g = f, h = f, i = f) {
    const j = this.xyz.length / 3;
    this.xyz.push(...a, ...b, ...c, ...d);
    this.colors.push(...f, ...g, ...h, ...i);
    this.indices.push(j, j + 1, j + 2, j + 2, j + 3, j);
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: RGB,
    top = scale(c, 1.24),
    side = scale(c, 0.78)
  ) {
    const a = x - w * 0.5,
      b = x + w * 0.5,
      u = y - h * 0.5,
      v = y + h * 0.5,
      l = z - d * 0.5,
      r = z + d * 0.5;
    this.quad([a, u, r], [b, u, r], [b, v, r], [a, v, r], c);
    this.quad([a, u, l], [b, u, l], [b, v, l], [a, v, l], side);
    this.quad([a, u, l], [a, v, l], [a, v, r], [a, u, r], side);
    this.quad([b, u, l], [b, v, l], [b, v, r], [b, u, r], side);
    this.quad([a, v, l], [b, v, l], [b, v, r], [a, v, r], top);
    this.quad([a, u, l], [b, u, l], [b, u, r], [a, u, r], scale(side, 0.64));
  }
  pole(a: V3, b: V3, r: number, c: RGB, endRadius = r, sides = 7, toColor = c) {
    const axis = unit(add(b, scale(a, -1)));
    const along = unit(cross(axis, abs(axis[1]) < 0.99 ? [0, 1, 0] : [0, 0, 1]));
    const across = cross(axis, along);
    const at = (i: number) => add(scale(along, sin((TAU * i) / sides)), scale(across, cos((TAU * i) / sides)));
    for (let j = 0; j < sides; j++) {
      const p = at(j),
        q = at(j + 1);
      const l = 0.8 + 0.19 * (p[0] + q[0]) + 0.09 * (p[1] + q[1]);
      this.quad(
        add(a, scale(p, r)),
        add(a, scale(q, r)),
        add(b, scale(q, endRadius)),
        add(b, scale(p, endRadius)),
        scale(c, l),
        scale(c, l),
        scale(toColor, l),
        scale(toColor, l)
      );
    }
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.xyz, 3));
    g.setAttribute("tint", new T.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    return g;
  }
}

export class Glows {
  p: number[] = [];
  color: number[] = [];
  d: number[] = [];
  add(x: number, y: number, z: number, diameter: number, color: RGB) {
    this.p.push(x, y, z);
    this.color.push(...color);
    this.d.push(diameter);
  }
  build() {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute("tint", new T.Float32BufferAttribute(this.color, 3));
    g.setAttribute("diameter", new T.Float32BufferAttribute(this.d, 1));
    const res = { value: 768 };
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { res },
      vertexShader: `
        attribute vec3 tint;
        attribute float diameter;
        uniform float res;
        varying vec3 vColor;
        void main(){
          vColor=tint;
          vec4 world=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*world;
          gl_PointSize=clamp(diameter*res*.5*projectionMatrix[1][1]/(-world.z),1.,512.);
        }`,
      fragmentShader: `
        varying vec3 vColor;
        void main(){
          vec2 p=gl_PointCoord*2.-1.;
          float r=length(p);
          float power=max(0.,1.-r);
          gl_FragColor=vec4(vColor,power*power*power);
        }`,
    });
    const obj = new T.Points(g, mat);
    const v = new T.Vector2();
    obj.onBeforeRender = (renderer) => {
      res.value = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(v).y;
    };
    return obj;
  }
}
