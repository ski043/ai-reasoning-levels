/*
 * The window. With the lamps on, the thick glass mirrors the cabin like any
 * window at night; turn them off and it clears, and the ocean is there.
 */
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { GLASS_Z, WINDOW_CENTER, WINDOW_RADIUS } from "./types";

const TAPS = 4;

const vertexShader = /* glsl */ `
uniform mat4 textureMatrix;
varying vec4 vProj;
varying vec2 vPane;
varying vec3 vWorld;
void main() {
  vPane = position.xy;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vProj = textureMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 color;
uniform sampler2D tDiffuse;
uniform float uStrength;
uniform float uRadius;
uniform float uTime;
uniform vec4 uTaps[${TAPS}];   // xy: where, z: age in seconds, w: active
varying vec4 vProj;
varying vec2 vPane;
varying vec3 vWorld;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main() {
  float r = length(vPane) / uRadius;
  vec3 view = normalize(cameraPosition - vWorld);
  float fresnel = pow(1.0 - clamp(abs(view.z), 0.0, 1.0), 3.0);

  vec2 ripple = vec2(0.0);
  float ring = 0.0;
  for (int i = 0; i < ${TAPS}; i++) {
    vec4 tap = uTaps[i];
    if (tap.w < 0.5) continue;
    vec2 d = vPane - tap.xy;
    float len = length(d);
    float front = len - tap.z * 1.5;
    float wave = sin(front * 34.0) * exp(-front * front * 60.0) * exp(-tap.z * 2.2);
    ripple += normalize(d + 1e-5) * wave * 0.012;
    ring += abs(wave) * 0.5;
  }

  vec4 proj = vProj;
  proj.xy += (ripple + (vec2(noise(vPane * 1.7), noise(vPane * 1.7 + 9.0)) - 0.5) * 0.0025) * proj.w;
  vec3 mirrored = texture2DProj(tDiffuse, proj).rgb;

  float strength = uStrength * (0.055 + fresnel * 0.5 + pow(r, 6.0) * 0.07);
  vec3 col = mirrored * strength;

  // The thick pane: a cold rim and a few long, soft sheens.
  col += vec3(0.02, 0.09, 0.11) * pow(r, 14.0) * (0.35 + 0.65 * uStrength);
  float sheen = smoothstep(0.93, 1.0, sin((vPane.x + vPane.y * 0.62) * 1.6 + 1.3)) * smoothstep(0.2, 0.9, r);
  col += vec3(0.018, 0.03, 0.035) * sheen * (0.3 + uStrength);
  col += vec3(0.25, 0.7, 0.75) * ring;
  gl_FragColor = vec4(col * color, 1.0);
}
`;

export interface Glass {
  mesh: Reflector;
  /** 0..1: how strongly the lit room mirrors in the glass. */
  setReflection(strength: number): void;
  tap(point: THREE.Vector3): void;
  update(dt: number, elapsed: number): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export function createGlass(hideFromReflection: () => THREE.Object3D[]): Glass {
  const taps = Array.from({ length: TAPS }, () => new THREE.Vector4());
  const mesh = new Reflector(new THREE.CircleGeometry(WINDOW_RADIUS, 96), {
    textureWidth: 768,
    textureHeight: 480,
    multisample: 0,
    color: 0xffffff,
    shader: {
      name: "WindowGlass",
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        uStrength: { value: 1 },
        uRadius: { value: WINDOW_RADIUS },
        uTime: { value: 0 },
        uTaps: { value: taps },
      },
      vertexShader,
      fragmentShader,
    },
  });
  mesh.position.set(WINDOW_CENTER.x, WINDOW_CENTER.y, GLASS_Z);
  mesh.renderOrder = 10;
  const material = mesh.material as THREE.ShaderMaterial;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.AdditiveBlending;
  // Reflector clones uniforms, so point the clone back at the live array.
  material.uniforms.uTaps.value = taps;

  const render = mesh.onBeforeRender;
  let reflecting = true;
  mesh.onBeforeRender = function (...args) {
    if (!reflecting) return;
    const hidden = hideFromReflection().filter((object) => object.visible);
    for (const object of hidden) object.visible = false;
    render.apply(this, args);
    for (const object of hidden) object.visible = true;
  };

  let next = 0;
  return {
    mesh,
    setReflection(strength) {
      material.uniforms.uStrength.value = strength;
      // Nothing to mirror in the dark: skip the extra render altogether.
      reflecting = strength > 0.03;
    },
    tap(point) {
      taps[next].set(point.x - WINDOW_CENTER.x, point.y - WINDOW_CENTER.y, 0, 1);
      next = (next + 1) % TAPS;
    },
    update(dt, elapsed) {
      material.uniforms.uTime.value = elapsed;
      for (const tap of taps) {
        if (tap.w > 0) {
          tap.z += dt;
          if (tap.z > 2.5) tap.w = 0;
        }
      }
    },
    resize(width, height) {
      mesh.getRenderTarget().setSize(Math.max(2, Math.round(width * 0.5)), Math.max(2, Math.round(height * 0.5)));
    },
    dispose() {
      mesh.geometry.dispose();
      mesh.dispose();
    },
  };
}
