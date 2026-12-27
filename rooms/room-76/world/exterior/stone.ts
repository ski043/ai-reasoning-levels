// Floodlit masonry used by the landmarks: limestone, gilding, copper, snow and
// glowing openings, all told apart by a material id.
import * as THREE from 'three';
import { BURST_LIGHT, f, HASH, HAZE, LOG_F, LOG_FPARS, LOG_V, LOG_VPARS, SKY } from './glsl';
import { GROUND_Y } from './constants';
import type { Shared } from './shared';

export const M = { stone: 0, gold: 1, copper: 2, window: 3, snow: 4, dark: 5, glow: 6, steel: 7, pine: 8 } as const;

/**
 * @param ledges heights above the ground from which floodlights wash upwards
 * @param flood strength of that wash
 */
export function stoneMaterial(shared: Shared, ledges: number[], flood: number, chime?: { value: number }) {
  const L = [...ledges, 9999, 9999, 9999, 9999, 9999, 9999].slice(0, 6);
  return new THREE.ShaderMaterial({
    uniforms: {
      uFlash: shared.uFlash,
      uBurstPos: shared.uBurstPos,
      uBurstCol: shared.uBurstCol,
      uTime: shared.uTime,
      uLedges: { value: L },
      uFlood: { value: flood },
      uChime: chime ?? { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${LOG_VPARS}
      attribute float aMat;
      attribute vec4 aData;
      varying vec3 vW, vN, vL;
      varying float vMat, vSeed;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vL = position;
        vN = mat3(modelMatrix) * normal;
        vMat = aMat;
        vSeed = aData.x;
        gl_Position = projectionMatrix * viewMatrix * wp;
        ${LOG_V}
      }`,
    fragmentShader: /* glsl */ `
      ${LOG_FPARS}
      uniform float uLedges[6];
      uniform float uFlood, uChime, uTime;
      varying vec3 vW, vN, vL;
      varying float vMat, vSeed;
      ${HASH}
      ${SKY}
      ${HAZE}
      ${BURST_LIGHT}
      const vec3 KEY = vec3(-0.452, 0.623, 0.638);
      void main() {
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        int m = int(vMat + 0.5);
        vec3 V = normalize(cameraPosition - vW);
        vec3 col;
        float hgt = vW.y - (${f(GROUND_Y)});
        // horizontal coordinate running along whichever wall this is
        float along = abs(vN.x) > abs(vN.z) ? vL.z : vL.x;
        if (m == 3) {
          float flick = 0.9 + 0.1 * sin(uTime * 0.7 + vSeed * 31.0);
          float on = step(0.16, fract(vSeed * 7.31));
          col = mix(vec3(0.012, 0.016, 0.030), vec3(1.0, 0.55, 0.18) * (0.55 + 1.2 * fract(vSeed * 3.7)) * flick, on);
          float fw = fwidth(vL.y * 0.9);
          col *= 1.0 - 0.5 * step(0.84, fract(vL.y * 0.9)) * (1.0 - smoothstep(0.2, 0.6, fw));
        } else if (m == 6) {
          col = vec3(1.0, 0.56, 0.17) * (1.15 + 0.35 * sin(uTime * 1.7 + vSeed) * 0.3 + uChime * 2.2) * (0.55 + 0.6 * fract(vSeed * 5.1));
        } else {
          vec3 alb = vec3(0.37, 0.30, 0.215);
          float rough = 1.0;
          if (m == 1) { alb = vec3(0.66, 0.43, 0.11); rough = 0.25; }
          else if (m == 2) alb = vec3(0.075, 0.250, 0.205);
          else if (m == 4) alb = vec3(0.56, 0.63, 0.78);
          else if (m == 5) alb = vec3(0.085, 0.080, 0.095);
          else if (m == 7) { alb = vec3(0.36, 0.40, 0.48); rough = 0.12; }
          else if (m == 8) alb = vec3(0.020, 0.070, 0.045);
          if (m == 0) {
            // ashlar courses and shallow fluting
            float c = fract(hgt / 1.6);
            float cf = fwidth(hgt / 1.6);
            alb *= 1.0 - 0.10 * step(c, 0.07) * (1.0 - smoothstep(0.2, 0.7, cf));
            float fl = along / 1.35;
            float ff = fwidth(fl);
            alb *= 1.0 + 0.07 * sin(fl * 6.2831) * (1.0 - smoothstep(0.2, 0.55, ff)) * step(abs(n.y), 0.5);
            alb *= 0.93 + 0.14 * hash12(floor(vec2(along / 3.2, hgt / 1.6)));
          }
          vec3 light = vec3(0.070, 0.090, 0.155) + vec3(0.17, 0.21, 0.36) * max(dot(n, KEY), 0.0)
                     + vec3(0.55, 0.26, 0.08) * exp(-max(hgt, 0.0) / 17.0);
          // floodlights standing on every ledge, strongest just above it
          float wash = 0.0;
          for (int i = 0; i < 6; i++) {
            float d = hgt - uLedges[i];
            if (d > -0.4) wash += exp(-max(d, 0.0) / 17.0) * smoothstep(-0.4, 0.6, d);
          }
          float lamps = 0.86 + 0.14 * cos(along * 1.9);
          float vertical = 1.0 - 0.75 * abs(n.y);
          light += vec3(1.0, 0.62, 0.27) * (wash * lamps * 1.25 + 0.20) * vertical * uFlood * (1.0 + uChime * 0.7);
          if (m == 2) light += vec3(0.30, 0.55, 0.45) * uFlood * 0.55;
          col = alb * light;
          if (rough < 0.5) {
            vec3 R = reflect(-V, n);
            col += alb * (skyGradient(R) * 2.4 + vec3(1.0, 0.7, 0.35) * pow(max(dot(R, KEY), 0.0), 24.0) * 1.3
                 + vec3(0.6, 0.7, 1.0) * pow(max(dot(R, MOON_DIR), 0.0), 50.0) * 1.2);
          }
          col += alb * burstLight(vW, n) * 1.7;
        }
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
        ${LOG_F}
      }`,
    side: THREE.DoubleSide,
  });
}
