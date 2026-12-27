/** The winter sky: gradient, stars, moon, drifting cloud and a faint aurora. */
import * as THREE from "three";
import { GLSL_NOISE } from "./noise";

export const MOON_DIR = new THREE.Vector3(-0.42, 0.34, -0.84).normalize();
export const HORIZON = new THREE.Color(0.085, 0.085, 0.165);

export function createSky() {
  const uniforms = {
    uTime: { value: 0 },
    uMoon: { value: MOON_DIR },
    uFlash: { value: new THREE.Color(0, 0, 0) },
    uWonder: { value: 0 }, // rises while the whale is near
    uHorizon: { value: HORIZON },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){
        vDir = position;
        vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uWonder; uniform vec3 uMoon, uFlash, uHorizon;
      varying vec3 vDir;
      ${GLSL_NOISE}
      vec3 starLayer(vec3 d, float scale, float density, float size){
        vec3 p = d * scale;
        vec3 cell = floor(p);
        float h = hash13(cell);
        if (h > density) return vec3(0.0);
        vec3 centre = cell + 0.3 + 0.4 * vec3(hash13(cell + 1.3), hash13(cell + 2.7), hash13(cell + 4.1));
        float dist = length(p - centre);
        float tw = 0.7 + 0.3 * sin(uTime * (1.0 + h * 3000.0 * 0.001) + h * 900.0);
        vec3 tint = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.86, 0.66), hash13(cell + 7.0));
        return tint * smoothstep(size, 0.0, dist) * tw;
      }
      void main(){
        vec3 d = normalize(vDir);
        float up = clamp(d.y, -0.2, 1.0);
        vec3 zenith = vec3(0.004, 0.008, 0.028);
        vec3 mid = vec3(0.016, 0.030, 0.092);
        vec3 col = mix(uHorizon, mid, smoothstep(0.0, 0.22, up));
        col = mix(col, zenith, smoothstep(0.18, 0.8, up));
        // town glow on the horizon
        col += vec3(0.11, 0.052, 0.028) * exp(-max(up, 0.0) * 16.0);

        float clear = smoothstep(0.02, 0.3, up);
        col += starLayer(d, 210.0, 0.05, 0.30) * clear * 1.6;
        col += starLayer(d, 90.0, 0.025, 0.24) * clear * 3.2;
        // the milky way
        float band = exp(-pow(dot(d, normalize(vec3(0.6, 0.5, 0.62))), 2.0) * 22.0);
        col += vec3(0.035, 0.04, 0.075) * band * fbm(d * 9.0) * clear;

        // aurora curtains, brighter when something wonderful is happening
        if (up > 0.04) {
          float x = atan(d.x, -d.z);
          float wave = fbm(vec3(x * 2.2, uTime * 0.025, 1.0));
          float base = 0.20 + 0.16 * wave;
          float curtain = exp(-pow((up - base - 0.09) * 9.0, 2.0)) + 0.6 * exp(-pow((up - base - 0.26) * 6.0, 2.0));
          float rays = fbm(vec3(x * 16.0 + wave * 5.0, uTime * 0.11, up * 2.0));
          vec3 aur = mix(vec3(0.05, 0.55, 0.36), vec3(0.28, 0.14, 0.62), smoothstep(base, base + 0.3, up));
          col += aur * curtain * pow(rays, 2.2) * (0.24 + uWonder * 1.25);
        }

        // moon with craters and halo
        float m = dot(d, uMoon);
        float radius = 0.031;
        float ang = acos(clamp(m, -1.0, 1.0));
        float disc = smoothstep(radius, radius * 0.93, ang);
        vec3 side = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
        vec3 upm = cross(side, uMoon);
        vec2 q = vec2(dot(d, side), dot(d, upm)) / radius;
        float maria = fbm(vec3(q * 2.1, 3.0)) * 0.75 + fbm(vec3(q * 7.0, 1.0)) * 0.25;
        float limb = sqrt(max(0.0, 1.0 - dot(q, q)));
        col = mix(col, vec3(1.45, 1.38, 1.22) * clamp(0.12 + (maria - 0.2) * 1.9, 0.18, 1.1) * (0.55 + 0.45 * limb), disc);
        col += vec3(0.19, 0.21, 0.30) * exp(-ang * 22.0) * (1.0 - disc);
        col += vec3(0.04, 0.05, 0.09) * exp(-ang * 5.0);

        // thin cloud drifting past, lit by moon and town
        if (up > -0.02) {
          vec3 cp = vec3(d.xz / (up + 0.18), 0.0) * 0.9;
          float c = fbm(cp * 1.6 + vec3(uTime * 0.012, uTime * 0.004, 0.0));
          c = smoothstep(0.48, 0.85, c) * smoothstep(-0.02, 0.1, up) * (1.0 - smoothstep(0.45, 0.8, up));
          vec3 lit = mix(vec3(0.05, 0.048, 0.085), vec3(0.3, 0.32, 0.45), exp(-ang * 6.0));
          col = mix(col, lit + uFlash * 0.18, c * 0.72);
        }
        col += uFlash * (0.035 + 0.11 * exp(-max(up, 0.0) * 4.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}
