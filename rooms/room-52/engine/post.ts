// The last step: the room is drawn in linear light into a multisampled HDR
// buffer, then gets a soft bloom, AgX tone mapping (as in Blender), a vignette
// and a little grain.

import * as THREE from "three";

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DOWN_FRAGMENT = /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uFirst;
varying vec2 vUv;
vec3 tap(float x, float y) { return texture(uSource, vUv + vec2(x, y) * uTexel).rgb; }
vec3 weigh(vec3 c) { return c / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * uFirst); }
void main() {
  vec3 a = tap(-2.0, 2.0), b = tap(0.0, 2.0), c = tap(2.0, 2.0);
  vec3 d = tap(-2.0, 0.0), e = tap(0.0, 0.0), f = tap(2.0, 0.0);
  vec3 g = tap(-2.0, -2.0), h = tap(0.0, -2.0), i = tap(2.0, -2.0);
  vec3 j = tap(-1.0, 1.0), k = tap(1.0, 1.0), l = tap(-1.0, -1.0), m = tap(1.0, -1.0);
  vec3 sum = weigh((j + k + l + m) * 0.25) * 0.5
           + weigh((a + b + d + e) * 0.25) * 0.125 + weigh((b + c + e + f) * 0.25) * 0.125
           + weigh((d + e + g + h) * 0.25) * 0.125 + weigh((e + f + h + i) * 0.25) * 0.125;
  if (uFirst > 0.0) sum = sum / max(1.0 - dot(sum, vec3(0.2126, 0.7152, 0.0722)) * uFirst, 0.05);
  gl_FragColor = vec4(max(sum, 0.0), 1.0);
}
`;

const UP_FRAGMENT = /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uWeight;
varying vec2 vUv;
vec3 tap(float x, float y) { return texture(uSource, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 sum = tap(0.0, 0.0) * 4.0
    + (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0)) * 2.0
    + tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
  gl_FragColor = vec4(sum / 16.0 * uWeight, 1.0);
}
`;

const MIPS = 6;

const FINAL_FRAGMENT = /* glsl */ `
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uTime;
uniform float uFlash;
varying vec2 vUv;

vec3 contrast(vec3 x) {
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 agx(vec3 color) {
  const mat3 toRec2020 = mat3(
    0.6274, 0.0691, 0.0164,
    0.3293, 0.9195, 0.0880,
    0.0433, 0.0113, 0.8956);
  const mat3 fromRec2020 = mat3(
    1.6605, -0.1246, -0.0182,
    -0.5876, 1.1329, -0.1006,
    -0.0728, -0.0083, 1.1187);
  const mat3 inset = mat3(
    0.856627153315983, 0.137318972929847, 0.11189821299995,
    0.0951212405381588, 0.761241990602591, 0.0767994186031903,
    0.0482516061458583, 0.101439036467562, 0.811302368396859);
  const mat3 outset = mat3(
    1.1271005818144368, -0.1413297634984383, -0.14132976349843826,
    -0.11060664309660323, 1.157823702216272, -0.11060664309660294,
    -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  color = inset * (toRec2020 * color);
  color = clamp((log2(max(color, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
  color = outset * contrast(color);
  color = pow(max(color, 0.0), vec3(2.2));
  return clamp(fromRec2020 * color, 0.0, 1.0);
}

void main() {
  vec3 hdr = texture(uScene, vUv).rgb;
  vec3 bloom = texture(uBloom, vUv).rgb / ${MIPS}.0;
  hdr = mix(hdr, bloom, uBloomStrength) * uExposure;
  vec3 c = agx(hdr);
  // a touch more colour and depth, like Blender's "medium high contrast"
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, 1.14), 0.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.12);
  vec2 q = vUv - 0.5;
  c *= 1.0 - smoothstep(0.35, 1.0, dot(q, q) * 1.9) * 0.55;
  c = mix(c, vec3(1.0, 0.95, 0.85), uFlash);
  c = mix(c * 12.92, pow(c, vec3(1.0 / 2.4)) * 1.055 - 0.055, step(0.0031308, c));
  float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453);
  c += (grain - 0.5) / 160.0;
  gl_FragColor = vec4(c, 1.0);
}
`;

export class Post {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private target: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private downMaterial: THREE.ShaderMaterial;
  private upMaterial: THREE.ShaderMaterial;
  private finalMaterial: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer, samples: number) {
    this.renderer = renderer;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(geometry);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples });
    const small = () =>
      new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
    for (let i = 0; i < MIPS; i++) {
      this.down.push(small());
      this.up.push(small());
    }
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERTEX,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
        ...extra,
      });
    this.downMaterial = pass(DOWN_FRAGMENT, { uSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.upMaterial = pass(UP_FRAGMENT, { uSource: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } }, {
      blending: THREE.AdditiveBlending,
      transparent: true,
    });
    this.finalMaterial = pass(FINAL_FRAGMENT, {
      uScene: { value: this.target.texture },
      uBloom: { value: null },
      uExposure: { value: 1 },
      uBloomStrength: { value: 0.09 },
      uTime: { value: 0 },
      uFlash: { value: 0 },
    });
  }

  setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    let w = width;
    let h = height;
    for (let i = 0; i < MIPS; i++) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      this.down[i].setSize(w, h);
      this.up[i].setSize(w, h);
    }
  }

  setSamples(samples: number): void {
    if (this.target.samples === samples) return;
    this.target.samples = samples;
    this.target.dispose();
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, exposure: number, time: number, flash: number): void {
    const renderer = this.renderer;
    renderer.setRenderTarget(this.target);
    renderer.autoClear = true;
    renderer.render(scene, camera);

    const down = this.downMaterial.uniforms;
    let source: THREE.WebGLRenderTarget = this.target;
    for (let i = 0; i < MIPS; i++) {
      down.uSource.value = source.texture;
      down.uTexel.value.set(1 / source.width, 1 / source.height);
      down.uFirst.value = i === 0 ? 0.25 : 0;
      this.draw(this.downMaterial, this.down[i]);
      source = this.down[i];
    }
    // walk back up, adding each level to the next larger one
    const up = this.upMaterial.uniforms;
    renderer.autoClear = false;
    for (let i = MIPS - 2; i >= 0; i--) {
      const smaller = i === MIPS - 2 ? this.down[MIPS - 1] : this.up[i + 1];
      this.renderer.setRenderTarget(this.up[i]);
      this.renderer.clear();
      up.uSource.value = smaller.texture;
      up.uTexel.value.set(1 / smaller.width, 1 / smaller.height);
      up.uWeight.value = 1;
      this.draw(this.upMaterial, this.up[i]);
      up.uSource.value = this.down[i].texture;
      up.uTexel.value.set(1 / this.down[i].width, 1 / this.down[i].height);
      this.draw(this.upMaterial, this.up[i]);
    }
    renderer.autoClear = true;

    const f = this.finalMaterial.uniforms;
    f.uBloom.value = this.up[0].texture;
    f.uExposure.value = exposure;
    f.uTime.value = time;
    f.uFlash.value = flash;
    this.draw(this.finalMaterial, null);
  }
}
