import * as THREE from "three";

export function createAuroraMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.65 },
    },
    vertexShader: `
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float wave = sin(pos.x * 0.25 + uTime * 0.45) * 0.9 + cos(pos.x * 0.14 - uTime * 0.3) * 0.6;
        pos.z += wave * uv.y;
        pos.y += sin(pos.x * 0.18 + uTime * 0.35) * 0.35;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uIntensity;

      void main() {
        float curtain = sin(vUv.x * 16.0 + uTime * 0.8) * 0.5 + 0.5;
        float ribbon = sin(vUv.x * 9.0 - uTime * 0.55 + vUv.y * 2.5) * 0.5 + 0.5;
        float streaks = pow(curtain * 0.65 + ribbon * 0.35, 1.8);

        float verticalFade = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float edgeFade = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);

        vec3 emerald = vec3(0.14, 0.92, 0.66);
        vec3 teal = vec3(0.16, 0.68, 0.95);
        vec3 violet = vec3(0.58, 0.28, 0.92);

        vec3 col = mix(emerald, teal, smoothstep(0.15, 0.6, vUv.y));
        col = mix(col, violet, smoothstep(0.55, 0.95, vUv.y));

        float alpha = streaks * verticalFade * edgeFade * uIntensity * 0.62;
        gl_FragColor = vec4(col * (0.9 + uIntensity * 0.4), alpha);
      }
    `,
  });
}

export function createFireFlameMaterial(phaseOffset = 0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phaseOffset },
    },
    vertexShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uPhase;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float sway = sin(uTime * 5.8 + uPhase + uv.y * 4.5) * 0.055 * uv.y;
        float flutter = cos(uTime * 9.5 + uPhase * 2.1 + uv.y * 7.0) * 0.025 * uv.y;
        pos.x += sway + flutter;
        pos.z += sin(uTime * 4.2 + uPhase) * 0.03 * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uPhase;

      void main() {
        vec2 p = vUv;
        float dx = (p.x - 0.5) * 2.0;
        float taper = mix(0.9, 0.14, pow(p.y, 0.8));
        float wobble = sin(p.y * 9.0 - uTime * 8.5 + uPhase) * 0.14 * p.y;
        float dist = abs(dx + wobble) / max(taper, 0.05);

        float shape = smoothstep(1.0, 0.12, dist) * smoothstep(0.0, 0.14, p.y) * smoothstep(1.0, 0.35, p.y);
        float core = smoothstep(0.55, 0.0, dist) * smoothstep(0.0, 0.2, p.y) * smoothstep(0.75, 0.15, p.y);

        vec3 outerCol = vec3(1.0, 0.28, 0.03);
        vec3 midCol = vec3(1.0, 0.68, 0.12);
        vec3 coreCol = vec3(1.0, 0.96, 0.78);

        vec3 col = mix(outerCol, midCol, smoothstep(0.15, 0.65, shape));
        col = mix(col, coreCol, core);

        gl_FragColor = vec4(col, shape * 0.92);
      }
    `,
  });
}

export function createStarfieldMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uBoost: { value: 0 },
    },
    vertexShader: `
      attribute float aScale;
      attribute float aPhase;
      varying float vTwinkle;
      uniform float uTime;
      uniform float uBoost;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float twinkle = 0.55 + 0.45 * sin(uTime * 2.2 + aPhase);
        vTwinkle = twinkle + uBoost * 0.45;
        gl_PointSize = aScale * (1.0 + uBoost * 0.35) * (240.0 / max(-mvPosition.z, 1.0));
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying float vTwinkle;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float alpha = smoothstep(0.5, 0.04, d) * min(vTwinkle, 1.2);
        vec3 col = mix(vec3(0.82, 0.91, 1.0), vec3(1.0, 0.95, 0.8), smoothstep(0.4, 1.0, vTwinkle));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createMagicDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: {
      uTime: { value: 0 },
      uReveal: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      uniform float uTime;
      uniform float uReveal;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        if (uReveal <= 0.005) discard;
        vec3 skyTop = vec3(0.05, 0.11, 0.28);
        vec3 skyMid = vec3(0.11, 0.24, 0.44);
        vec3 auroraCol = vec3(0.25, 0.88, 0.72);
        vec3 goldGlow = vec3(1.0, 0.84, 0.45);

        vec3 col = mix(skyMid, skyTop, clamp(vUv.y * 1.4, 0.0, 1.0));

        // Swirling aurora glow in conservatory glass
        float swirl = sin(vUv.x * 18.0 + uTime * 1.2 + vUv.y * 6.0) * 0.5 + 0.5;
        col += auroraCol * swirl * 0.28 * smoothstep(0.1, 0.8, vUv.y);

        // Procedural twinkling stars
        vec2 grid = floor(vUv * vec2(48.0, 24.0));
        vec2 f = fract(vUv * vec2(48.0, 24.0)) - 0.5;
        float h = hash(grid);
        if (h > 0.84) {
          float star = smoothstep(0.18, 0.01, length(f));
          float tw = 0.5 + 0.5 * sin(uTime * 4.0 + h * 50.0);
          col += goldGlow * star * (0.6 + tw * 0.8);
        }

        // Glass dome brass ribs shimmer
        float ribX = smoothstep(0.96, 1.0, abs(cos(vUv.x * 3.14159265 * 8.0)));
        col += vec3(0.85, 0.68, 0.35) * ribX * 0.22;

        gl_FragColor = vec4(col, uReveal * 0.92);
      }
    `,
  });
}
