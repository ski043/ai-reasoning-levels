// The whale's skin: deep midnight blue that lets an inner nebula show through, pale belly,
// moon and city light, fresnel rim, constellations and gold lines that ripple when it sings.
import * as THREE from 'three';
import { LIGHT_GLSL, NOISE_GLSL, type LightUniforms } from './shared';

export interface SkinUniforms extends LightUniforms {
  uPattern: { value: THREE.Texture };
  uTime: { value: number };
  /** Song envelope 0..1. */
  uSong: { value: number };
  /** Position of the song ripple along the body (0 snout .. 1 tail). */
  uRipple: { value: number };
  uAlpha: { value: number };
  /** Extra brightness of markings, used so a distant whale stays readable. */
  uGlow: { value: number };
  uHaze: { value: THREE.Color };
}

const vertex = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec4 aData;
attribute vec2 aSkin;
uniform float uSong;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vRest;
varying vec3 vRestRay;
varying vec4 vData;
varying vec2 vSkin;
varying vec2 vUv;
void main() {
  vec3 objectNormal = normal;
  vec3 transformed = position;
  // The throat swells softly while it sings.
  if (aData.x < 0.5) {
    float pleat = smoothstep(0.02, 0.1, aSkin.x) * (1.0 - smoothstep(0.34, 0.52, aSkin.x))
      * (1.0 - smoothstep(0.6, 1.3, abs(aSkin.y)));
    // Always outward, so the depth-only fade pass (without the swell) never hides it.
    transformed += normal * pleat * (uSong * 0.3 + 0.04 + 0.04 * sin(uTime * 1.3));
  }
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * objectNormal);
  vRest = position;
  // View ray expressed in rest space, for the parallax of what glows inside.
  mat3 sk = mat3(skinMatrix);
  vRestRay = normalize(transpose(sk) * (wp.xyz - cameraPosition));
  vData = aData;
  vSkin = aSkin;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const fragment = /* glsl */ `
uniform sampler2D uPattern;
uniform float uTime;
uniform float uSong;
uniform float uRipple;
uniform float uAlpha;
uniform float uGlow;
uniform vec3 uHaze;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vRest;
varying vec3 vRestRay;
varying vec4 vData;
varying vec2 vSkin;
varying vec2 vUv;
${NOISE_GLSL}
${LIGHT_GLSL}
void main() {
  vec3 N = normalize(vN);
  vec3 toEye = cameraPosition - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / dist;
  float part = floor(vData.x + 0.5);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float along = (20.0 - vRest.z) / 42.0;

  float mottle = wFbm(vRest * 0.5);
  float grain = wNoise(vRest * 4.5);
  float belly = smoothstep(0.3, 0.72, vData.y + (wNoise(vRest * 1.6) - 0.5) * 0.45);

  vec3 back = mix(vec3(0.006, 0.013, 0.045), vec3(0.016, 0.042, 0.11), smoothstep(0.32, 0.78, mottle));
  vec3 pale = vec3(0.08, 0.135, 0.27) * (0.65 + 0.7 * mottle);
  vec3 albedo = mix(back, pale, belly) * (0.9 + 0.2 * grain);
  // Pale scars and freckles, like an old whale that has carried many years.
  float freckle = smoothstep(0.78, 0.9, wNoise(vRest * 2.6 + 4.0)) * smoothstep(0.45, 0.65, mottle);
  albedo += vec3(0.05, 0.08, 0.13) * freckle;
  // Up close, at the railing: pores and long wrinkles, faded out before they could shimmer.
  float close = 1.0 - smoothstep(7.0, 30.0, dist);
  float pore = 0.0;
  if (close > 0.0) {
    pore = wNoise(vRest * 11.0) - 0.5;
    float wrinkle = wNoise(vec3(vRest.xy * 7.0, vRest.z * 0.9)) - 0.5;
    albedo *= 1.0 + close * (pore * 0.55 + wrinkle * 0.5);
  }

  // Throat grooves.
  float groove = 0.0;
  float ridge = 0.0;
  if (part < 0.5) {
    float u = vSkin.x;
    float tb = vSkin.y;
    float pleat = smoothstep(0.012, 0.06, u) * (1.0 - smoothstep(0.43, 0.53, u))
      * (1.0 - smoothstep(1.02, 1.3, abs(tb)));
    if (u < 0.3 && vData.z < 8.0) pleat *= 1.0 - smoothstep(-1.0, -0.55, vData.z);
    float f = abs(fract(tb * 7.0 + 0.5) - 0.5);
    float fw = fwidth(tb * 7.0);
    groove = (1.0 - smoothstep(0.035, 0.15 + fw, f)) * pleat;
    ridge = smoothstep(0.3, 0.5, f) * pleat;
  }
  albedo *= 1.0 - 0.78 * groove;
  albedo *= 1.0 + 0.45 * ridge;

  float crease = 0.0;
  float lip = 0.0;
  if (part < 0.5 && vData.z < 4.0) {
    float d = vData.z;
    float fw = fwidth(d);
    float w = 1.0 - smoothstep(0.27, 0.3, vSkin.x);
    crease = (1.0 - smoothstep(0.035, 0.11 + fw, abs(d))) * w;
    lip = exp(-pow((d - 0.19) / 0.09, 2.0)) * w;
  }

  vec3 col = albedo * nightLight(N) * 1.35;
  // The underside glows faintly of its own, so it never turns into a flat shadow overhead.
  float under = smoothstep(0.15, -0.75, N.y);
  col += mix(vec3(0.002, 0.012, 0.048), vec3(0.014, 0.006, 0.04), mottle) * (0.35 + 0.65 * belly) * under * (0.6 + 0.4 * ndv) * (1.0 - 0.8 * groove);

  // Wet moonlit sheen.
  vec3 H = normalize(uMoonDir + V);
  float nh = max(dot(N, H), 0.0);
  col += uMoonCol * (pow(nh, 70.0) * 0.14 + pow(nh, 9.0) * 0.022) * (0.5 + grain) * (1.0 + close * pore * 1.6);

  // Fresnel rim: cold from the moon, warm where it faces the city.
  float fres = pow(1.0 - ndv, 3.4);
  float moonSide = clamp(dot(N, uMoonDir) * 0.55 + 0.55, 0.0, 1.0);
  vec3 rim = mix(vec3(0.035, 0.16, 0.6), vec3(0.3, 0.68, 1.5), moonSide);
  rim = mix(rim, vec3(0.62, 0.3, 0.2), smoothstep(-0.25, -0.95, N.y) * 0.7);
  col += rim * fres * (0.85 + 0.6 * uSong);
  col += uFlash * fres * 0.6;

  // Thin edges of fins and fluke let light through.
  float thin = vData.w * vData.w;
  col += vec3(0.008, 0.04, 0.14) * thin * (0.7 + uSong);

  // Inside: a slow nebula and small stars at depth, seen through the skin.
  vec3 ray = normalize(vRestRay);
  vec3 q = vRest + ray * 1.6;
  float neb = wFbm(q * 0.3 + vec3(0.0, 0.0, uTime * 0.07));
  float hue = wNoise(q * 0.16 + vec3(3.0, uTime * 0.05, 1.0));
  vec3 nebCol = mix(vec3(0.02, 0.09, 0.5), vec3(0.0, 0.42, 0.55), smoothstep(0.35, 0.62, hue));
  nebCol = mix(nebCol, vec3(0.17, 0.06, 0.55), smoothstep(0.62, 0.8, hue));
  float core = smoothstep(0.46, 0.82, neb);
  col += nebCol * core * ndv * ndv * (0.13 + 0.55 * uSong);

  // A warm golden heart in the chest: the old year it is carrying.
  vec3 hd = (vRest - vec3(0.0, -1.6, 4.5)) * vec3(0.28, 0.3, 0.17);
  float heart = exp(-dot(hd, hd));
  float beat = 0.75 + 0.25 * sin(uTime * 2.1);
  col += vec3(1.0, 0.62, 0.2) * heart * ndv * (0.11 * beat + 0.42 * uSong);

  vec3 sq = (vRest + ray * 0.9) * 2.1;
  vec3 cell = floor(sq);
  float h = wHash(cell);
  if (h > 0.958) {
    vec3 c = cell + 0.5 + (vec3(wHash(cell + 1.0), wHash(cell + 2.0), wHash(cell + 3.0)) - 0.5) * 0.5;
    float tw = 0.45 + 0.55 * sin(uTime * (1.4 + 3.0 * wHash(cell + 5.0)) + h * 90.0);
    col += vec3(0.45, 0.7, 1.0) * (1.0 - smoothstep(0.0, 0.2, length(sq - c))) * tw * 1.1 * ndv;
  }

  // A finer dust of stars that only shows itself to someone very close.
  if (close > 0.0) {
    vec3 dq = (vRest + ray * 0.35) * 7.0;
    vec3 dc = floor(dq);
    float dh = wHash(dc + 17.0);
    if (dh > 0.955) {
      float dtw = 0.5 + 0.5 * sin(uTime * (1.0 + 2.0 * wHash(dc + 9.0)) + dh * 120.0);
      col += vec3(0.6, 0.8, 1.0) * (1.0 - smoothstep(0.05, 0.3, length(dq - dc - 0.5))) * dtw * close * ndv * 0.8;
    }
  }

  // Constellations and gold lines.
  vec3 pat = texture2D(uPattern, vUv, -0.35).rgb;
  float far = uGlow * (1.0 + clamp((dist - 24.0) / 55.0, 0.0, 1.4));
  float ripple = exp(-pow((along - uRipple) / 0.085, 2.0));
  float sheen = 0.72 + 0.9 * pow(nh, 6.0) + 0.22 * sin(along * 17.0 - uTime * 1.4) + 0.35 * fres;
  vec3 gold = vec3(1.0, 0.64, 0.24);
  col = mix(col, gold * 0.2, pat.r * 0.6);
  col += gold * pat.r * sheen * (0.72 + 1.9 * ripple + 0.45 * uSong) * far;
  float tw = 0.72 + 0.28 * sin(uTime * 2.3 + pat.b * 43.0);
  float s = pat.g * pat.g;
  col += mix(vec3(0.55, 0.82, 1.0), vec3(1.0, 0.86, 0.6), step(0.72, pat.b)) * s * (3.4 * tw + 3.5 * ripple + 1.2 * uSong) * far;

  // Light welling up from the throat grooves as it sings.
  vec3 throat = mix(vec3(1.0, 0.56, 0.2), vec3(0.12, 0.62, 1.0), smoothstep(0.12, 0.46, along));
  float flow = 0.7 + 0.3 * sin(along * 34.0 - uTime * 2.2 + vSkin.y * 9.0);
  col += throat * groove * (0.11 * flow + uSong * (0.34 + 1.2 * ripple)) * (0.55 + 0.75 * ndv);

  col *= 1.0 - 0.72 * crease;
  col += rim * lip * 0.09;

  float haze = 1.0 - exp(-max(dist - 55.0, 0.0) * 0.0017);
  col = mix(col, uHaze, haze * 0.62);

  gl_FragColor = vec4(col, uAlpha);
}
`;

export function createSkinMaterial(uniforms: SkinUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader: vertex,
    fragmentShader: fragment,
  });
}

/** Depth-only pass drawn before the skin while it fades, so the body stays a single layer. */
export function createSkinDepthMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    colorWrite: false,
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      void main() {
        vec3 transformed = position;
        #include <skinbase_vertex>
        #include <skinning_vertex>
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(transformed, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `void main() { gl_FragColor = vec4(0.0); }`,
  });
}
