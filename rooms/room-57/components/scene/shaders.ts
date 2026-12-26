import * as THREE from "three";

/**
 * Custom GLSL animated hearth flame & ember shader for the Art Deco fireplace.
 */
export function createFireplaceShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float val = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          val += amp * noise(p);
          p *= 2.08;
          amp *= 0.5;
        }
        return val;
      }

      void main() {
        vec2 uv = vUv;
        float cx = (uv.x - 0.5) * 2.1;
        float y = uv.y;

        // Rising organic flame tongues
        float sway = sin(uTime * 3.1 + y * 5.0) * 0.09 * y;
        float n = fbm(vec2((uv.x + sway) * 4.5, y * 3.6 - uTime * 2.8));
        float n2 = fbm(vec2((uv.x - sway * 0.7) * 8.0, y * 6.0 - uTime * 4.2));

        // Arch mask tapering upwards
        float widthMask = 1.0 - smoothstep(0.12, 0.92 - y * 0.52, abs(cx + sway));
        float heightMask = smoothstep(0.0, 0.14, y) * (1.0 - smoothstep(0.28, 0.98, y));

        float flame = (n * 0.72 + n2 * 0.38) * widthMask * heightMask * 2.25;
        flame = clamp(flame, 0.0, 1.0);

        vec3 deepRed = vec3(0.75, 0.12, 0.02);
        vec3 warmOrange = vec3(1.0, 0.45, 0.06);
        vec3 goldCore = vec3(1.0, 0.92, 0.58);

        vec3 col = mix(deepRed, warmOrange, smoothstep(0.18, 0.56, flame));
        col = mix(col, goldCore, smoothstep(0.62, 0.92, flame));

        float alpha = smoothstep(0.16, 0.7, flame) * uIntensity;
        gl_FragColor = vec4(col * 1.35, alpha);
      }
    `,
  });
}

/**
 * Custom GLSL shimmering midnight harbor river reflecting city lights & fireworks.
 */
export function createMidnightRiverMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFlashColor: { value: new THREE.Color(0xffd27d) },
      uFlashStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFlashColor;
      uniform float uFlashStrength;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        vec3 baseWater = vec3(0.018, 0.032, 0.065);
        vec3 horizonTint = vec3(0.04, 0.06, 0.12);
        vec3 col = mix(baseWater, horizonTint, clamp(vUv.y, 0.0, 1.0));

        // Vertical shimmer columns reflecting skyline lights
        float wave1 = sin(vWorldPos.x * 0.45 + vWorldPos.z * 0.35 + uTime * 1.4);
        float wave2 = sin(vWorldPos.x * 1.15 - vWorldPos.z * 0.8 + uTime * 2.2);
        float ripple = (wave1 + wave2) * 0.5;

        // City light ribbons
        float band = sin(vWorldPos.x * 0.24 + sin(vWorldPos.x * 0.07) * 2.0);
        float sparkle = smoothstep(0.62, 0.98, sin(vWorldPos.z * 2.4 + ripple * 3.0 + uTime * 1.8));
        float goldReflect = max(0.0, band) * sparkle * 0.55;

        // Moonlit silver path down center
        float moonTrack = exp(-pow((vWorldPos.x - 14.0) * 0.055, 2.0)) * (0.35 + 0.65 * sparkle);

        col += vec3(1.0, 0.78, 0.42) * goldReflect * 0.72;
        col += vec3(0.68, 0.80, 1.0) * moonTrack * 0.24;

        // Firework flash reflection on water
        float flashShimmer = (0.45 + 0.55 * sparkle) * uFlashStrength;
        col += uFlashColor * flashShimmer * 0.42;

        // Distance fade into midnight mist
        float distFade = smoothstep(180.0, 22.0, length(vWorldPos.xz));
        col = mix(vec3(0.025, 0.036, 0.072), col, distFade);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL New Year's Eve celestial sky dome with horizon city-glow & drifting stars.
 */
export function createNightSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uFlashColor: { value: new THREE.Color(0xffd27d) },
      uFlashStrength: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFlashColor;
      uniform float uFlashStrength;
      varying vec3 vDir;

      float hash3(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        float h = clamp(vDir.y, -0.2, 1.0);
        vec3 zenith = vec3(0.014, 0.024, 0.058);
        vec3 midSky = vec3(0.038, 0.062, 0.135);
        vec3 horizon = vec3(0.14, 0.11, 0.16);
        vec3 cityAmber = vec3(0.26, 0.17, 0.12);

        vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.28, max(0.0, h)));
        col = mix(col, zenith, smoothstep(0.24, 0.85, max(0.0, h)));

        // Warm champagne urban glow right along the northern horizon
        float northGlow = max(0.0, -vDir.z) * exp(-abs(h) * 7.5);
        col += cityAmber * northGlow * 0.65;

        // Subtle sweeping aurora / moonlight cloud haze
        float cloud = sin(vDir.x * 5.0 + uTime * 0.05) * sin(vDir.z * 4.0 - uTime * 0.04);
        col += vec3(0.04, 0.055, 0.10) * max(0.0, cloud) * smoothstep(0.05, 0.5, h);

        // Crisp procedural twinkling starfield
        if (h > 0.04) {
          vec3 grid = floor(vDir * 190.0);
          float s = hash3(grid);
          if (s > 0.992) {
            float twinkle = 0.65 + 0.35 * sin(uTime * (2.0 + fract(s * 91.0) * 4.0) + s * 100.0);
            float starAlpha = smoothstep(0.04, 0.22, h) * twinkle;
            vec3 starTint = mix(vec3(1.0, 0.92, 0.78), vec3(0.78, 0.88, 1.0), fract(s * 37.0));
            col += starTint * starAlpha * 1.15;
          }
        }

        // Firework sky bloom
        float bloom = max(0.0, -vDir.z) * exp(-abs(h - 0.18) * 3.8);
        col += uFlashColor * bloom * uFlashStrength * 0.42;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Soft additive searchlight cone material for celebratory NYE city beams.
 */
export function createSearchlightMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float edge = pow(abs(dot(vNormal, vViewDir)), 1.6);
        float verticalFade = smoothstep(0.0, 0.15, vUv.y) * (1.0 - smoothstep(0.25, 1.0, vUv.y));
        float alpha = edge * verticalFade * 0.16;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}
