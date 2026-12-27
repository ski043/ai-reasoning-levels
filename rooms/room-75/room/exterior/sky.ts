/** Night sky: gradient, stars, moon, drifting cloud and the far mountains. */
import * as THREE from "three";
import type { BuildContext } from "../context";
import { HASH, moonUniform, sky } from "./shared";

export function buildSky(ctx: BuildContext) {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1200, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uFlash: sky.flash, uTime: sky.time, uMoon: moonUniform },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFlash, uMoon;
        uniform float uTime;
        varying vec3 vDir;
        ${HASH}
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.07 + 17.0; a *= 0.5; }
          return v;
        }
        // sampled round a circle, so the range closes on itself without a seam
        float ridge(float az, float scale, float base, float amp) {
          return base + amp * (fbm(vec2(cos(az), sin(az)) * scale + scale * 7.3) - 0.42);
        }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 zenith = vec3(0.004, 0.007, 0.024);
          vec3 mid = vec3(0.012, 0.030, 0.080);
          vec3 low = vec3(0.055, 0.065, 0.135);
          vec3 col = mix(low, mid, smoothstep(0.0, 0.22, h));
          col = mix(col, zenith, smoothstep(0.2, 0.75, h));
          // the town's own glow along the horizon, strongest to the north
          float north = 0.65 + 0.35 * max(-d.z, 0.0);
          col += vec3(0.20, 0.078, 0.028) * exp(-max(h, 0.0) * 13.0) * north;
          col += vec3(0.06, 0.012, 0.05) * exp(-max(h - 0.05, 0.0) * 7.0);

          // stars
          vec2 sp = vec2(atan(d.z, d.x) * 190.0, asin(clamp(h, -1.0, 1.0)) * 190.0);
          vec2 cell = floor(sp);
          float r = hash21(cell);
          if (r > 0.965 && h > 0.02) {
            vec2 off = vec2(hash21(cell + 7.1), hash21(cell + 3.7)) - 0.5;
            float dist = length(fract(sp) - 0.5 - off * 0.6);
            float mag = (r - 0.965) / 0.035;
            float twinkle = 0.75 + 0.25 * sin(uTime * (1.5 + mag * 3.0) + r * 90.0);
            col += vec3(0.75, 0.82, 1.0) * smoothstep(0.16 + mag * 0.12, 0.0, dist) * mag * mag * 2.2 * twinkle
                   * smoothstep(0.02, 0.2, h);
          }

          // moon
          float c = dot(d, uMoon);
          float ang = acos(clamp(c, -1.0, 1.0));
          float disc = smoothstep(0.0305, 0.0285, ang);
          if (disc > 0.0) {
            vec3 right = normalize(cross(uMoon, vec3(0, 1, 0)));
            vec3 up = cross(right, uMoon);
            vec2 m = vec2(dot(d, right), dot(d, up)) / 0.03;
            float seas = smoothstep(0.42, 0.68, fbm(m * 2.1 + 4.0));
            float craters = fbm(m * 7.0);
            float limb = sqrt(max(1.0 - dot(m, m) * 0.6, 0.0));
            vec3 face = mix(vec3(1.0, 0.96, 0.86), vec3(0.55, 0.57, 0.62), seas) * (0.78 + craters * 0.42) * limb;
            col = mix(col, face * 1.55, disc);
          }
          col += vec3(0.30, 0.36, 0.55) * (exp(-ang * 17.0) * 0.55 + exp(-ang * 4.0) * 0.09);

          // thin cloud, silvered near the moon, lit by the fireworks
          vec2 cp = d.xz / (h + 0.18) * 1.3 + vec2(uTime * 0.004, 0.0);
          float cloud = smoothstep(0.5, 0.86, fbm(cp + fbm(cp * 2.0) * 0.6)) * smoothstep(0.02, 0.16, h) * (1.0 - smoothstep(0.5, 0.8, h));
          vec3 cloudCol = vec3(0.020, 0.028, 0.055) + vec3(0.22, 0.25, 0.36) * exp(-ang * 5.0) + uFlash * 0.16;
          col = mix(col, cloudCol, cloud * 0.75);
          col += uFlash * (0.022 + 0.05 * exp(-abs(h - 0.12) * 6.0));

          // mountains: two ranges with snow catching the moon
          float az = atan(d.x, -d.z);
          float far = ridge(az, 3.2, 0.074, 0.15);
          float near = ridge(az + 2.0, 5.5, 0.034, 0.085);
          if (h < far) {
            float depth = far - h;
            float cap = smoothstep(0.026, 0.0, depth + (vnoise(vec2(d.x * 90.0 - d.z * 70.0, h * 260.0)) - 0.5) * 0.02);
            vec3 rock = vec3(0.012, 0.018, 0.042) + uFlash * 0.012;
            col = mix(rock, vec3(0.09, 0.12, 0.2) + uFlash * 0.07, cap);
            col += vec3(0.1, 0.04, 0.016) * exp(-max(h, 0.0) * 28.0);
          }
          if (h < near) {
            col = vec3(0.008, 0.012, 0.028) + uFlash * 0.008;
            col += vec3(0.09, 0.036, 0.014) * exp(-max(h, 0.0) * 40.0);
            // scattered farmhouse lights on the slopes
            vec2 lp = vec2(az * 520.0, h * 900.0);
            float l = hash21(floor(lp));
            if (l > 0.985 && h > 0.0) col += vec3(1.0, 0.62, 0.25) * smoothstep(0.35, 0.0, length(fract(lp) - 0.5));
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  ctx.scene.add(dome);
  ctx.updaters.push(({ camera }) => {
    dome.position.copy(camera.position);
  });
}
