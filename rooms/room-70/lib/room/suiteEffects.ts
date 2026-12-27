import * as THREE from "three";
import type { SuiteLight } from "./materials";

/** Materials of the suite that glow or that one can look through. */

const PANE_VERT = /* glsl */ `
attribute float aPane;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vPane;
void main() {
  vUv = uv;
  vPane = aPane;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

/** Window panes: a faint mirror image of the room, and ice ferns that grow in from the edges. */
/** Gives every pane of a window its own random number: panes are the groups of triangles that share corners. */
export function numberPanes(geometry: THREE.BufferGeometry) {
  const index = geometry.getIndex()!;
  const pane = Array.from({ length: geometry.getAttribute("position").count }, (_, i) => i);
  const first = (i: number): number => (pane[i] === i ? i : (pane[i] = first(pane[i])));
  for (let i = 0; i < index.count; i += 3) {
    const a = first(index.getX(i));
    pane[first(index.getX(i + 1))] = a;
    pane[first(index.getX(i + 2))] = a;
  }
  const chance = (i: number) => (Math.sin(first(i) * 41.3 + 7) * 43758.5453) % 1;
  geometry.setAttribute("aPane", new THREE.Float32BufferAttribute(pane.map((_, i) => Math.abs(chance(i))), 1));
}

export function paneMaterial(light: SuiteLight, frost: THREE.Texture, maxLod: number) {
  return new THREE.ShaderMaterial({
    uniforms: { ...light, tFrost: { value: frost } },
    vertexShader: PANE_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D tFrost;
      uniform samplerCube uEnvIn, uEnvOut;
      uniform float uLamps, uNight, uFire, uEnvInGain, uEnvOutGain;
      uniform vec3 uFlash;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vPane;
      void main() {
        vec3 v = normalize(vWorld - cameraPosition);
        vec3 n = normalize(vNormalW);
        bool fromRoom = cameraPosition.z > vWorld.z;
        if (dot(n, v) > 0.0) n = -n;
        float f = 0.04 + 0.96 * pow(1.0 - max(dot(-v, n), 0.0), 5.0);
        // every pane has its own turn of the same ice picture
        float h = vPane;
        vec2 uv = vUv;
        if (h > 0.5) uv.x = 1.0 - uv.x;
        uv.y = pow(uv.y, 0.85 + 0.5 * fract(h * 7.0));
        float ice = texture2D(tFrost, uv).r;
        vec3 r = reflect(v, n + (fract(h * 13.0) - 0.5) * 0.012);
        vec3 mirror;
        if (fromRoom) {
          vec3 a = max((vec3(3.6, 3.3, 3.4) - vWorld) / r, (vec3(-3.6, 0.0, -3.4) - vWorld) / r);
          vec3 p = vWorld + r * max(min(min(a.x, a.y), a.z), 0.0) - vec3(0.0, 1.5, 0.0);
          mirror = textureLod(uEnvIn, p, 0.6).rgb * uEnvInGain;
        } else mirror = textureLod(uEnvOut, r, 0.6).rgb * uEnvOutGain;
        vec3 iceLight = vec3(0.030, 0.042, 0.068) * uNight + vec3(0.115, 0.082, 0.05) * uLamps + vec3(0.012, 0.006, 0.002) * uFire + uFlash * 0.35;
        float cover = clamp(ice * 0.85, 0.0, 0.92);
        vec3 c = mirror * f * (1.0 - cover) + iceLight * cover * 1.7;
        gl_FragColor = vec4(c, cover * 0.72 + 0.02);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    defines: { SUITE_MAX_LOD: maxLod.toFixed(1) },
    transparent: true,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Drinking glasses and their contents: reflection plus a little tint. */
export function clearMaterial(light: SuiteLight, tint: THREE.Vector3, body: number) {
  return new THREE.ShaderMaterial({
    uniforms: { ...light, uTint: { value: tint }, uBody: { value: body } },
    vertexShader: PANE_VERT,
    fragmentShader: /* glsl */ `
      uniform samplerCube uEnvIn;
      uniform float uEnvInGain, uLamps, uNight, uBody;
      uniform vec3 uTint, uFlash;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      void main() {
        vec3 v = normalize(vWorld - cameraPosition);
        vec3 n = normalize(vNormalW);
        if (dot(n, v) > 0.0) n = -n;
        float f = 0.06 + 0.94 * pow(1.0 - max(dot(-v, n), 0.0), 2.4);
        vec3 c = textureLod(uEnvIn, reflect(v, n), 0.8).rgb * uEnvInGain * f;
        c += textureLod(uEnvIn, refract(v, n, 0.8), 1.8).rgb * uEnvInGain * uTint * uBody;
        c += uTint * uBody * (0.10 * uLamps + 0.02 * uNight + uFlash);
        gl_FragColor = vec4(c, clamp(f * 0.35 + uBody * 0.7, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Plain glowing surface; `level` is shared with whatever switches it. */
export function glowMaterial(color: THREE.ColorRepresentation, strength: number, level: { value: number }, off = 0.02, shape: "flat" | "globe" | "shade" | "ember" | "flame" = "flat", time?: { value: number }) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uLevel: level, uOff: { value: off }, uTime: time ?? { value: 0 } },
    defines: { [`SHAPE_${shape.toUpperCase()}`]: "" },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      varying vec3 vWorld;
      uniform float uTime;
      void main() {
        vec3 p = position;
        vUv = uv;
        vec4 w = modelMatrix * vec4(p, 1.0);
        #ifdef SHAPE_FLAME
          float up = clamp(uv.y / 0.06, 0.0, 1.0);
          w.x += up * up * 0.004 * (sin(uTime * 7.0 + w.x * 90.0) + 0.6 * sin(uTime * 13.0 + w.z * 70.0));
          w.y += up * 0.004 * sin(uTime * 9.0 + w.x * 50.0);
        #endif
        vWorld = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength, uLevel, uOff, uTime;
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      varying vec3 vWorld;
      float n21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(n21(i), n21(i + vec2(1, 0)), f.x), mix(n21(i + vec2(0, 1)), n21(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float k = 1.0;
        float face = abs(dot(normalize(vN), normalize(vV)));
        #ifdef SHAPE_GLOBE
          k = 0.45 + 0.65 * face * face; // frosted glass is brightest where one looks at the bulb
        #endif
        #ifdef SHAPE_SHADE
          k = (0.55 + 0.45 * face) * (0.65 + 0.7 * exp(-pow((fract(vWorld.y * 1.0 + 0.09) - 0.02) * 6.0, 2.0)));
        #endif
        vec3 c = uColor;
        #ifdef SHAPE_EMBER
          vec2 q = vUv * vec2(5.0, 4.0);
          float e = noise(q + vec2(0.0, uTime * 0.05)) * 0.6 + noise(q * 2.7 - vec2(uTime * 0.11, 0.0)) * 0.4;
          float lick = noise(vec2(vUv.x * 7.0, vUv.y * 2.4 - uTime * 1.3)) * noise(vec2(vUv.x * 3.0 + 4.0, vUv.y * 1.5 - uTime * 0.9));
          k = smoothstep(0.25, 0.85, e) * smoothstep(1.0, 0.15, vUv.y) * 1.5 + smoothstep(0.18, 0.6, lick) * smoothstep(1.05, 0.2, vUv.y) * 1.8;
          c = mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.62, 0.22), clamp(k * 0.6, 0.0, 1.0));
        #endif
        vec3 rest = c * uOff;
        #if defined(SHAPE_GLOBE) || defined(SHAPE_SHADE)
          // switched off: cream cloth and milk glass in the light from the windows
          vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
          float window = 0.5 + 0.5 * dot(n, normalize(vec3(0.4, 1.4, -3.6) - vWorld));
          rest = uOff * (1.0 - min(uLevel, 1.0)) * mix(vec3(1.0, 0.74, 0.5) * 0.35, vec3(0.86, 0.92, 1.0), window * window);
          #ifdef SHAPE_GLOBE
            rest += uOff * (1.0 - min(uLevel, 1.0)) * 0.6 * pow(1.0 - face, 3.0);
          #endif
        #endif
        gl_FragColor = vec4(c * (uStrength * uLevel * k) + rest, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: shape === "shade" || shape === "flat" ? THREE.DoubleSide : THREE.FrontSide,
  });
}

/** Little potted firs on the balcony. UV.x runs along each needle, UV.y up the tree. */
export function needleMaterial(light: SuiteLight) {
  return new THREE.ShaderMaterial({
    uniforms: { ...light },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vShade;
      uniform float uTime, uWind;
      void main() {
        vUv = uv;
        vec4 w = modelMatrix * vec4(position, 1.0);
        w.x += (w.y - 0.3) * uWind * 0.08 * sin(uTime * 6.0 + w.y * 3.0);
        vShade = 0.6 + 0.4 * fract(sin(dot(floor(position.xz * 300.0), vec2(12.9, 78.2))) * 437.5);
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying float vShade;
      uniform float uNight, uLamps, uFire;
      uniform vec3 uFlash;
      void main() {
        float tip = smoothstep(0.55, 1.0, vUv.x) * smoothstep(0.1, 0.9, vShade);
        vec3 albedo = mix(vec3(0.012, 0.045, 0.028), vec3(0.75, 0.8, 0.86), tip * 0.75);
        float inside = 0.25 + 0.75 * vUv.x;
        vec3 lit = vec3(0.10, 0.14, 0.23) * uNight + vec3(0.30, 0.20, 0.11) * uLamps * 0.35 + vec3(0.55, 0.27, 0.09) * uFire * 0.6 + uFlash;
        gl_FragColor = vec4(albedo * lit * inside * vShade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.DoubleSide,
  });
}
