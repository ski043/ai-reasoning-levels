// A tiny geometry builder and the one material that draws every building,
// prop and vehicle: moonlight + baked warm light + glowing windows.

import * as THREE from "three";
import {
  GLSL_FOG,
  GLSL_LIGHT,
  GLSL_NOISE,
  GLSL_SKY,
  bakeAt,
  type Uniforms,
  type WarmLight,
} from "./common.ts";

/** What a surface is; decides how the shader paints it. */
export const KIND = { plain: 0, snow: 1, window: 2, stained: 3, clock: 4, glow: 5 } as const;

export type RGB = readonly [number, number, number];
export type Paint = {
  color: number | RGB;
  emit?: RGB;
  kind?: number;
  seed?: number;
};

const tmpColor = new THREE.Color();
const tmpV = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();

function rgbOf(c: number | RGB): RGB {
  if (typeof c !== "number") return c;
  tmpColor.set(c);
  return [tmpColor.r, tmpColor.g, tmpColor.b];
}

export class Builder {
  positions: number[] = [];
  normals: number[] = [];
  albedo: number[] = [];
  emit: number[] = [];
  info: number[] = [];
  indices: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  private vertex(p: THREE.Vector3, n: THREE.Vector3, col: RGB, paint: Paint, u: number, v: number): void {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.albedo.push(col[0], col[1], col[2]);
    const e = paint.emit;
    this.emit.push(e ? e[0] : 0, e ? e[1] : 0, e ? e[2] : 0);
    this.info.push(paint.kind ?? 0, u, v, paint.seed ?? 0);
  }

  /**
   * Append a three.js geometry (it is disposed afterwards). A `color`
   * attribute on the geometry takes precedence over the paint colour.
   */
  add(geo: THREE.BufferGeometry, matrix: THREE.Matrix4, paint: Paint): void {
    const base = this.vertexCount;
    const pos = geo.getAttribute("position");
    const nor = geo.getAttribute("normal");
    const uv = geo.getAttribute("uv");
    const own = geo.getAttribute("color");
    const flat = rgbOf(paint.color);
    normalMatrix.getNormalMatrix(matrix);
    const flip = matrix.determinant() < 0;
    for (let i = 0; i < pos.count; i++) {
      tmpV.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      tmpN.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
      const col: RGB = own ? [own.getX(i), own.getY(i), own.getZ(i)] : flat;
      this.vertex(tmpV, tmpN, col, paint, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    }
    const index = geo.getIndex();
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const a = base + (index ? index.getX(i) : i);
      const b = base + (index ? index.getX(i + 1) : i + 1);
      const c = base + (index ? index.getX(i + 2) : i + 2);
      if (flip) this.indices.push(a, c, b);
      else this.indices.push(a, b, c);
    }
    geo.dispose();
  }

  /** Flat triangle, counter-clockwise seen from its front. */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, paint: Paint): void {
    const base = this.vertexCount;
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    const col = rgbOf(paint.color);
    this.vertex(a, n, col, paint, 0, 0);
    this.vertex(b, n, col, paint, 1, 0);
    this.vertex(c, n, col, paint, 0.5, 1);
    this.indices.push(base, base + 1, base + 2);
  }

  /** Flat quad: bottom-left, bottom-right, top-right, top-left. */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, paint: Paint): void {
    const base = this.vertexCount;
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
    const col = rgbOf(paint.color);
    this.vertex(a, n, col, paint, 0, 0);
    this.vertex(b, n, col, paint, 1, 0);
    this.vertex(c, n, col, paint, 1, 1);
    this.vertex(d, n, col, paint, 0, 1);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Bake the warm lights into the vertices and make the geometry. */
  finish(lights: readonly WarmLight[]): THREE.BufferGeometry {
    const n = this.vertexCount;
    const light = new Float32Array(n * 3);
    const out: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      bakeAt(
        out,
        lights,
        this.positions[i * 3],
        this.positions[i * 3 + 1],
        this.positions[i * 3 + 2],
        this.normals[i * 3],
        this.normals[i * 3 + 1],
        this.normals[i * 3 + 2],
      );
      light.set(out, i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute("aAlbedo", new THREE.Float32BufferAttribute(this.albedo, 3));
    g.setAttribute("aEmit", new THREE.Float32BufferAttribute(this.emit, 3));
    g.setAttribute("aInfo", new THREE.Float32BufferAttribute(this.info, 4));
    g.setAttribute("aLight", new THREE.BufferAttribute(light, 3));
    g.setIndex(this.indices);
    g.computeBoundingSphere();
    return g;
  }
}

const vertexShader = /* glsl */ `
attribute vec3 aAlbedo;
attribute vec3 aEmit;
attribute vec3 aLight;
attribute vec4 aInfo;
varying vec3 vW;
varying vec3 vN;
varying vec3 vAlbedo;
varying vec3 vEmit;
varying vec3 vLight;
varying vec4 vInfo;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vAlbedo = aAlbedo;
  vEmit = aEmit;
  vLight = aLight;
  vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform vec3 uMoonDir;
uniform vec3 uKeyDir;
varying vec3 vW;
varying vec3 vN;
varying vec3 vAlbedo;
varying vec3 vEmit;
varying vec3 vLight;
varying vec4 vInfo;
${GLSL_NOISE}
${GLSL_SKY}
${GLSL_FOG}
${GLSL_LIGHT}

// A lit cottage window: glow, a lamp somewhere inside, curtains, glazing bars.
vec3 windowGlow(vec2 uv, float seed){
  vec2 fw = fwidth(uv) * 0.8 + 1e-4;
  float h1 = hash11(seed*91.7 + 1.0), h2 = hash11(seed*13.1 + 5.0), h3 = hash11(seed*7.7 + 2.0);
  vec3 warm = mix(vec3(1.45,0.46,0.07), vec3(2.05,0.98,0.24), h1);
  float lamp = exp(-length((uv - vec2(0.3 + 0.4*h2, 0.36))*vec2(1.7,2.0))*2.2);
  vec3 c = warm*(0.42 + 1.0*lamp + 0.16*(1.0 - uv.y));
  float side = min(uv.x, 1.0 - uv.x);
  float drape = 0.11 + 0.17*smoothstep(0.15, 1.0, uv.y);
  float cur = 1.0 - smoothstep(drape - fw.x, drape + fw.x, side);
  vec3 curCol = h3 < 0.55 ? vec3(0.72,0.13,0.07) : vec3(0.42,0.46,0.14);
  c = mix(c, c*curCol, cur*0.85);
  // a little candle arch on some sills
  if (h3 > 0.7) {
    for (int i = 0; i < 3; i++) {
      vec2 q = (uv - vec2(0.3 + 0.2*float(i), 0.17 + (i == 1 ? 0.07 : 0.0)))*vec2(1.0, 0.7);
      c += vec3(3.0,1.7,0.6)*exp(-dot(q,q)*1400.0);
    }
  }
  float bars = max(1.0 - smoothstep(0.035 - fw.x, 0.035 + fw.x, abs(uv.x - 0.5)),
                   1.0 - smoothstep(0.028 - fw.y, 0.028 + fw.y, abs(uv.y - 0.58)));
  float frame = max(1.0 - smoothstep(0.075 - fw.x, 0.075 + fw.x, side),
                    1.0 - smoothstep(0.06 - fw.y, 0.06 + fw.y, min(uv.y, 1.0 - uv.y)));
  vec3 sharp = mix(c, vec3(0.055,0.024,0.012), max(bars, frame));
  float far = smoothstep(0.10, 0.34, max(fw.x, fw.y));
  vec3 res = mix(sharp, warm*0.68, far);
  float flick = 0.95 + 0.05*sin(uTime*(2.0 + 3.0*h1) + seed*40.0)*sin(uTime*5.3 + seed*11.0);
  // a few rooms are asleep
  if (h2 > 0.86) return vec3(0.010,0.022,0.050) + vec3(0.02,0.035,0.07)*uv.y;
  return res*flick;
}

vec3 stainedGlass(vec2 uv, float seed){
  vec2 g = uv*vec2(3.0, 7.0);
  vec2 cell = floor(g);
  float h = hash21(cell + seed*31.0);
  vec3 c = h < 0.3 ? vec3(2.4,0.28,0.12) : h < 0.55 ? vec3(2.6,1.35,0.22) : h < 0.72 ? vec3(0.25,1.15,0.55) : h < 0.86 ? vec3(0.28,0.55,2.0) : vec3(2.6,1.9,0.9);
  vec2 f = abs(fract(g) - 0.5);
  float lead = smoothstep(0.40, 0.48, max(f.x, f.y));
  c = mix(c, vec3(0.04,0.02,0.02), lead);
  float far = smoothstep(0.08, 0.3, max(fwidth(uv.x)*3.0, fwidth(uv.y)*3.0));
  return mix(c, vec3(1.9,0.85,0.32), far*0.7)*(0.62 + 0.1*sin(uTime*1.7 + seed*9.0));
}

float segment(vec2 p, vec2 a, vec2 b){
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba*clamp(dot(pa,ba)/dot(ba,ba), 0.0, 1.0));
}

// The church clock creeps towards midnight: it is Christmas Eve.
vec3 clockFace(vec2 uv){
  vec2 p = uv*2.0 - 1.0;
  float r = length(p);
  float aa = fwidth(r) + 1e-4;
  vec3 face = vec3(1.25,0.98,0.52)*(1.0 - 0.30*r*r);
  float a = atan(p.x, p.y);
  float tick = smoothstep(0.10, 0.04, abs(fract(a/6.2831853*12.0 + 0.5) - 0.5)) * step(0.70, r) * step(r, 0.86);
  float minute = 55.0 + min(uTime/60.0, 5.0);
  float ma = minute/60.0*6.2831853;
  float ha = (11.0 + minute/60.0)/12.0*6.2831853;
  float hands = min(segment(p, vec2(0), vec2(sin(ma), cos(ma))*0.72) - 0.035,
                    segment(p, vec2(0), vec2(sin(ha), cos(ha))*0.48) - 0.060);
  float ink = max(tick, 1.0 - smoothstep(0.0, aa*1.2, hands));
  ink = max(ink, smoothstep(0.88 - aa, 0.88 + aa, r));
  vec3 rim = vec3(0.12,0.07,0.03);
  return mix(face, rim, ink);
}

void main(){
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 toEye = normalize(cameraPosition - vW);
  int kind = int(vInfo.x + 0.5);
  vec3 alb = vAlbedo;
  if (kind == 1) alb *= (0.90 + 0.10*noise2(vW.xz*1.7 + vW.y*1.3)) * (0.84 + 0.30*noise2(vec2(vW.x*0.75 + vW.z*0.3, vW.z*1.5 + vW.y*0.8)));
  if (kind == 0) alb *= 0.86 + 0.28*noise2(vec2((vW.x + vW.z)*1.1, vW.y*5.0));

  vec3 col = alb*(moonLight(n) + vLight);
  // cold light from the moon behind, catching edges and snow crests
  float edge = pow(1.0 - clamp(dot(n, toEye), 0.0, 1.0), 3.0);
  float back = clamp(dot(n, uMoonDir)*0.6 + 0.4, 0.0, 1.0);
  col += vec3(0.060,0.105,0.215) * edge * back * (kind == 1 ? 1.0 : 0.3);

  float pierce = 0.0;
  if (kind == 2) { col = windowGlow(vInfo.yz, vInfo.w); pierce = 0.55; }
  else if (kind == 3) { col = stainedGlass(vInfo.yz, vInfo.w); pierce = 0.55; }
  else if (kind == 4) { col = clockFace(vInfo.yz); pierce = 0.6; }

  vec3 fogged = applyFog(col, vW);
  col = mix(fogged, col, pierce);
  col += vEmit * (1.0 - 0.45*fogFactor(length(cameraPosition - vW)));
  gl_FragColor = vec4(col, 1.0);
}
`;

export function solidMaterial(u: Uniforms, side: THREE.Side = THREE.FrontSide): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: u.uTime, uMoonDir: u.uMoonDir, uKeyDir: u.uKeyDir },
    vertexShader,
    fragmentShader,
    side,
  });
}
