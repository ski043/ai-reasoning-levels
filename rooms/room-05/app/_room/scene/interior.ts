import * as THREE from "three";
import { NOISE, WINDOW, GLASS_Z } from "./glsl";

/**
 * Every surface in the room uses this one shader. Diffuse light comes from two
 * baked images that hold four separate light groups (lamps, sea, moon, pool);
 * the app mixes them live. Reflections come from probes captured per group.
 */
export interface RoomUniforms {
  [name: string]: THREE.IUniform;
}

const VERT = /* glsl */ `
varying vec3 vP, vN; varying vec2 vUv2;
#ifdef FLOOR
uniform mat4 uReflectM; varying vec4 vR;
#endif
void main(){
  vec4 w = modelMatrix * vec4(position, 1.);
  vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
  #ifdef HAS_UV
  vUv2 = uv;
  #endif
  #ifdef FLOOR
  vR = uReflectM * w;
  #endif
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
${NOISE}
varying vec3 vP, vN; varying vec2 vUv2;
uniform vec3 uColor; uniform float uRough, uMetal, uSheen, uSpec, uEmit;
uniform sampler2D uLampMap, uSkyMap;
uniform vec3 uLamp, uOcean, uMoon, uPool;              // light colours x strength
uniform float uLampScale; uniform vec3 uSkyScale;
uniform samplerCube uEnvLamp, uEnvOcean, uEnvMoon;
uniform float uPoolLevel;
#ifdef MAP
uniform sampler2D uMap;
#endif
#ifdef FLOOR
uniform sampler2D uReflect, uTerrazzo; varying vec4 vR;
#endif
vec2 plane(vec3 p, vec3 n){ vec3 a = abs(n); return a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy; }
vec3 probe(vec3 r, float rough){
  float m = 5. * rough * (2. - rough);
  return textureLod(uEnvLamp, r, m).rgb * uLamp + textureLod(uEnvOcean, r, m).rgb * uOcean + textureLod(uEnvMoon, r, m).rgb * uMoon;
}
void main(){
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vP);
  vec2 q = plane(vP, N);
  vec3 alb = uColor; float rough = uRough, spec = uSpec;
  #if KIND == 1 // hand-polished plaster
    float cl = nz(q * .23).r, fi = nz(q * 1.3 + cl * .3).g;
    alb *= .9 + .16 * cl + .07 * (fi - .5); alb = mix(alb, alb * vec3(1.03, .95, .92), nz(q * .11 + .4).r * .6);
    rough *= .85 + .3 * fi;
  #elif KIND == 2 // terrazzo
    alb = texture2D(uTerrazzo, vP.xz * .62).rgb * (.94 + .1 * nz(vP.xz * .19).r);
  #elif KIND == 3 // velvet
    float pile = nz(q * .9).r * .5 + nz(q * 5.).g * .5;
    alb *= .72 + .5 * pile;
  #elif KIND == 4 // linen
    float w1 = nz(vec2(q.x * 9., q.y * .9)).b, w2 = nz(vec2(q.x * .9, q.y * 9.)).b;
    alb *= .93 + .12 * (w1 * .5 + w2 * .5);
  #elif KIND == 5 // walnut
    vec2 g = abs(N.y) > .7 ? vP.xz * vec2(3.2, .22) : vec2((vP.x + vP.z) * 3.2, vP.y * .24);
    float gr = nz(g + nz(g * .3).r * .22).r, fg = nz(g * vec2(6., 1.4)).g;
    alb *= mix(.55, 1.5, gr) * (.85 + .3 * fg); rough *= .9 + .3 * fg;
  #elif KIND == 6 // pool mosaic
    vec2 t; float r2 = length(vP.xz - vec2(0., -.4));
    if (abs(N.y) > .5) t = vP.xz / .045; else t = vec2(atan(vP.z + .4, vP.x) * 1.45, vP.y) / .045;
    vec2 id = floor(t), f = fract(t); float grout = smoothstep(.0, .09, f.x) * smoothstep(1., .91, f.x) * smoothstep(0., .09, f.y) * smoothstep(1., .91, f.y);
    float h = hash(id + 7.); alb *= .62 + .75 * h; alb = mix(alb, vec3(.42, .72, .68), step(.9, h) * .7);
    alb = mix(vec3(.55, .6, .56), alb, grout); rough = mix(.8, .16, grout);
  #elif KIND == 7 // wool rug
    float r3 = length(vP.xz - vec2(2.4, 2.8)); float wave = r3 * 5.2 + .1 * sin(atan(vP.z - 2.8, vP.x - 2.4) * 9.) * smoothstep(.2, 1., r3);
    float band = smoothstep(.36, .4, abs(fract(wave) - .5));
    alb = mix(alb, vec3(.62, .36, .25), band * .8); alb *= .7 + .55 * nz(vP.xz * 3.1).b;
  #elif KIND == 8 // leaf
    alb *= .7 + .7 * nz(vP.xz * .7 + vP.y).r;
  #elif KIND == 9 // the ledger
    vec2 pg = vec2(vP.z + .18, vP.x - 4.21); float side = abs(pg.x);
    float ln = pg.y / .0165, row = floor(ln);
    float rule = 1. - smoothstep(.0, .12, abs(fract(ln) - .04));
    float margin = 1. - smoothstep(.0006, .0016, abs(side - .055));
    alb = mix(alb, vec3(.42, .55, .66), rule * .35 * step(.02, side)); alb = mix(alb, vec3(.7, .25, .25), margin * .6);
    float wx = pg.x * 160.; float word = step(.32, nz(vec2(floor(wx * .16) * .137 + row * .031, row * .077)).a);
    float ink = smoothstep(.2, .1, abs(fract(ln) - .42 - .16 * sin(wx * 2.7 + row) * sin(wx * 1.13 + row * 3.))) * word;
    float len = .22 + .05 * hash(vec2(row, 3. + step(0., pg.x)));
    ink *= step(.065, side) * step(side, len) * step(abs(pg.y), .15); if (pg.x > 0.) ink *= step(-.02, -pg.y);
    alb = mix(alb, vec3(.05, .07, .14), ink * .85);
  #elif KIND == 10 // glazed ribs
    alb *= .86 + .28 * nz(vec2((vP.x + vP.z) * 1.1, vP.y * .3)).r;
  #endif
  #ifdef MAP
    vec4 mp = texture2D(uMap, MAP_UV);
  #endif
  #ifdef MAP
    alb = mp.rgb;
  #endif

  // ---- light
  vec3 irr;
  vec2 cp = abs(N.y) > .5 ? vP.xz : plane(vP, N) * vec2(1., .8);
  float ca = caustic(cp * .55 + N.xz);
  #ifdef BAKED
    vec3 L = texture2D(uLampMap, vUv2).rgb, S = texture2D(uSkyMap, vUv2).rgb;
    L *= L * uLampScale; S *= S * uSkyScale;
    float shimmer = .72 + 1.1 * ca;
    irr = L * uLamp + S.r * uOcean * shimmer + S.g * uMoon + S.b * uPool * (.35 + 2.6 * ca);
  #else
    irr = probe(N, 1.) + uPool * .06;
  #endif

  // ---- reflections
  float nv = max(dot(N, V), 0.);
  vec3 F0 = mix(vec3(.04), alb, uMetal);
  vec4 c0 = vec4(-1., -.0275, -.572, .022), c1 = vec4(1., .0425, 1.04, -.04), r4 = rough * c0 + c1;
  float a004 = min(r4.x * r4.x, exp2(-9.28 * nv)) * r4.x + r4.y; vec2 ab = vec2(-1.04, 1.04) * a004 + r4.zw;
  vec3 R = reflect(-V, N);
  float occ = clamp(dot(irr, vec3(.33)) * 5. / (dot(probe(N, 1.), vec3(.33)) * 5. + .02), .12, 1.);
  vec3 sp = probe(normalize(mix(R, N, rough * rough * rough)), rough) * (F0 * ab.x + ab.y) * spec * occ;

  vec3 col = alb * irr * (1. - uMetal);
  #if KIND == 3 || KIND == 7
    col += (alb + .012) * irr * pow(1. - nv, 2.5) * uSheen;
  #endif

  #ifdef FLOOR
    vec2 ruv = vR.xy / vR.w + (nz(vP.xz * 2.).rg - .5) * .006;
    float d = clamp(length(cameraPosition - vP) * .12, 0., 1.);
    vec3 rf = (textureLod(uReflect, ruv, 1.2).rgb * 2. + textureLod(uReflect, ruv + vec2(.0, .006), 2.4).rgb + textureLod(uReflect, ruv - vec2(.0, .006), 2.4).rgb) * .25;
    rf = min(rf, vec3(6.));
    float fr = .035 + .6 * pow(1. - nv, 4.);
    col = col * (1. - fr) + rf * fr;
  #else
    col += sp;
  #endif

  #if KIND == 6
    // the water in the pool
    float dep = max(uPoolLevel - vP.y, 0.);
    if (dep > 0.) {
      col += alb * uPool * .5 * ca * exp(-dep * .8);
      col = col * exp(-dep * vec3(1.7, .45, .32)) + uPool * vec3(.012, .03, .035) * dep;
    }
  #endif
  col += uColor * uEmit;
  gl_FragColor = vec4(col, 1.);
}`;

export interface SurfaceOptions {
  color: string;
  kind?: number;
  rough?: number;
  metal?: number;
  sheen?: number;
  spec?: number;
  double?: boolean;
  floor?: boolean;
  map?: { texture: THREE.Texture; x: number; y: number; w: number; h: number };
}

export function surface(shared: RoomUniforms, atlas: RoomUniforms | null, o: SurfaceOptions) {
  const uniforms: RoomUniforms = {
    ...shared,
    ...(atlas ?? {}),
    uColor: { value: new THREE.Color(o.color) },
    uRough: { value: o.rough ?? 0.75 },
    uMetal: { value: o.metal ?? 0 },
    uSheen: { value: o.sheen ?? 0 },
    uSpec: { value: o.spec ?? 1 },
    uEmit: { value: 0 },
  };
  const defines: Record<string, string | number> = { KIND: o.kind ?? 0 };
  if (atlas) { defines.BAKED = 1; defines.HAS_UV = 1; }
  if (o.floor) defines.FLOOR = 1;
  if (o.map) {
    // Pictures on the south wall are seen from -Z, so X runs right to left.
    defines.MAP = 1;
    uniforms.uMap = { value: o.map.texture };
    const { x, y, w, h } = o.map;
    defines.MAP_UV = `vec2((${(x + w / 2).toFixed(3)} - vP.x) / ${w.toFixed(3)}, (vP.y - ${(y - h / 2).toFixed(3)}) / ${h.toFixed(3)})`;
  }
  return new THREE.ShaderMaterial({ uniforms, defines, vertexShader: VERT, fragmentShader: FRAG, side: o.double ? THREE.DoubleSide : THREE.FrontSide });
}

/** Material by the name it was given in Blender. */
export const SURFACES: Record<string, SurfaceOptions> = {
  plaster: { color: "#dd9c88", kind: 1, rough: 0.62, spec: 0.8 },
  vault: { color: "#e6b3a0", kind: 1, rough: 0.7, spec: 0.7 },
  niche: { color: "#8a3838", kind: 1, rough: 0.55 },
  floor: { color: "#e6d8c6", kind: 2, floor: true, rough: 0.2 },
  tile: { color: "#1d7480", kind: 6, rough: 0.2 },
  rib: { color: "#b8604f", kind: 10, rough: 0.34 },
  trim: { color: "#efdfca", rough: 0.4 },
  velvet: { color: "#671523", kind: 3, rough: 0.9, sheen: 3.2, spec: 0.4 },
  linen: { color: "#efe6da", kind: 4, rough: 0.9, spec: 0.5 },
  throw: { color: "#c4852c", kind: 3, rough: 0.9, sheen: 1.2, spec: 0.4 },
  walnut: { color: "#5a3420", kind: 5, rough: 0.38 },
  brass: { color: "#d8a653", metal: 1, rough: 0.24 },
  bronze: { color: "#4a362b", metal: 0.7, rough: 0.4 },
  tilegold: { color: "#e0a83f", metal: 0.6, rough: 0.3, kind: 6 },
  rug: { color: "#9c3f38", kind: 7, rough: 1, sheen: 1.6, spec: 0 },
  leaf: { color: "#3f6b45", kind: 8, rough: 0.45, double: true },
  pot: { color: "#efdfca", rough: 0.5 },
  paper: { color: "#f4ead6", rough: 0.9 },
  ledger: { color: "#f4ead6", kind: 9, rough: 0.9, spec: 0.4 },
  ink: { color: "#22181a", rough: 0.3 },
  cream: { color: "#f3e8d8", rough: 0.28 },
  boot: { color: "#e0a51f", rough: 0.2 },
  shellpink: { color: "#f0b9a4", rough: 0.3, double: true },
  pearl: { color: "#f4ece4", rough: 0.22, spec: 1.6 },
  poolglow: { color: "#d8a653", metal: 1, rough: 0.3 },
};

/** The surface of the moon pool: ripples, and the room upside down. */
export function poolWater(shared: RoomUniforms, extra: RoomUniforms) {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { ...shared, ...extra },
    vertexShader: /* glsl */ `uniform mat4 uReflectM; varying vec4 vR; varying vec3 vP;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vR = uReflectM * vec4(w.x, 0., w.z, 1.); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `${NOISE}
      uniform sampler2D uReflect; uniform vec3 uPool, uOcean, uMoon; uniform vec4 uDrops[4]; uniform float uStir; varying vec4 vR; varying vec3 vP;
      float h(vec2 p){
        float v = (nz(p * .33 + uTime * vec2(.012, .017)).r + nz(p * .41 - uTime * vec2(.016, .011)).r) * .055 * (1. + uStir * 5.);
        v += nz(p * 1.1 + uTime * .03).g * .006;
        for (int i = 0; i < 4; i++) { float a = uTime - uDrops[i].z, r = length(p - uDrops[i].xy); float w = r - a * .62; v += uDrops[i].w * .02 * sin(w * 30.) * exp(-w * w * 26.) * exp(-a * .75) * step(0., a); }
        return v;
      }
      void main(){
        vec2 p = vP.xz; float e = .012, h0 = h(p);
        vec3 N = normalize(vec3(h0 - h(p + vec2(e, 0.)), e * 1.6, h0 - h(p + vec2(0., e))));
        vec3 V = normalize(cameraPosition - vP); float nv = max(dot(N, V), 0.);
        float fr = .025 + .975 * pow(1. - nv, 5.);
        vec3 rf = min(textureLod(uReflect, vR.xy / vR.w + N.xz * .085, .6).rgb, vec3(8.));
        vec3 body = uPool * vec3(.02, .05, .055) + uOcean * .004;
        float edge = smoothstep(1.3, 1.42, length(p - vec2(0., -.4)));
        float al = clamp(fr + .16 + edge * .1, 0., 1.);
        gl_FragColor = vec4((rf * fr + body * .16 + rf * .035) / al, al);
      }`,
  });
}

/** Window glass: a sheen, the drops the sea leaves behind, and foam when it returns. */
export function windowGlass(shared: RoomUniforms, sea: RoomUniforms) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { ...shared, ...sea, uWet: { value: 0 }, uFoam: { value: 0 } },
    vertexShader: "varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */ `${NOISE}
      uniform samplerCube uEnvLamp; uniform vec3 uLamp, uMoon; uniform float uW, uWet, uFoam, uSea; varying vec3 vP;
      vec3 drops(vec2 p, float sc, float sp){
        p *= sc; float col = floor(p.x); p.y += uTime * sp * (.3 + hash(vec2(col, 1.))) ; vec2 id = floor(p), f = fract(p) - .5;
        float r = hash(id); f.x += (hash(id + 3.) - .5) * .5; f.y *= .7; float d = length(f) / (.08 + .2 * r * r);
        return vec3(f * step(d, 1.), smoothstep(1., .75, d) * step(.45, r));
      }
      void main(){
        vec3 V = normalize(cameraPosition - vP), R = reflect(-V, vec3(0., 0., 1.));
        float fr = .02 + .6 * pow(1. - max(V.z, 0.), 5.);
        vec3 col = textureLod(uEnvLamp, R, 1.).rgb * uLamp * fr * .7; float al = 0.;
        vec2 p = vP.xy;
        vec3 d = drops(p, 13., .07) + drops(p + 3.7, 29., .02);
        float wet = uWet * smoothstep(uW - .1, uW + .3, vP.y);
        col += wet * d.z * (vec3(.5, .62, .85) * smoothstep(-.05, .3, d.y) * .1 * (uMoon.b * .12 + .05) + .001);
        // the waterline
        float wl = abs(p.y - uW - .02 * sin(p.x * 5. + uTime * 6.) - .03 * (nz(vec2(p.x * .4, uTime * .2)).r - .5));
        float line = smoothstep(.07, .0, wl) * step(uW, 6.);
        col += line * vec3(.35, .5, .55) * .6; al += line * .35;
        float f = nz(p * .35 + vec2(uTime * .3, uTime * .9)).r * .6 + nz(p * 1.7 + vec2(-uTime * .4, uTime * 1.3)).g * .4;
        float foam = smoothstep(1. - uFoam * 1.15, 1.25 - uFoam * 1.15, f + .25) * smoothstep(0., .12, uFoam);
        col = mix(col, mix(vec3(.012, .07, .09), vec3(.5, .6, .66), smoothstep(.3, .75, f)) * (.45 + .55 * uFoam), foam); al = max(al, foam);
        gl_FragColor = vec4(col, al);
      }`,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

export { WINDOW, GLASS_Z };
