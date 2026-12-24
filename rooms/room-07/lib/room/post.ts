import * as THREE from "three";

/** Covers the whole picture with one flat shape. */
export const QUAD = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const DOWN = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uFirst;
vec3 tap(vec2 o) { return min(texture2D(uFrom, vUv + o * uTexel).rgb, vec3(400.0)); }
float tame(vec3 c) { return 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * uFirst); }
void main() {
  vec3 a = tap(vec2(-2, 2)), b = tap(vec2(0, 2)), c = tap(vec2(2, 2)), d = tap(vec2(-2, 0)), e = tap(vec2(0)), f = tap(vec2(2, 0)), g = tap(vec2(-2, -2)), h = tap(vec2(0, -2)), i = tap(vec2(2, -2));
  vec3 j = tap(vec2(-1, 1)), k = tap(vec2(1, 1)), l = tap(vec2(-1, -1)), m = tap(vec2(1, -1));
  vec3 p = (j + k + l + m) * 0.25, q = (a + b + d + e) * 0.25, r = (b + c + e + f) * 0.25, s = (d + e + g + h) * 0.25, t = (e + f + h + i) * 0.25;
  float wp = tame(p) * 0.5, wq = tame(q) * 0.125, wr = tame(r) * 0.125, ws = tame(s) * 0.125, wt = tame(t) * 0.125;
  gl_FragColor = vec4((p * wp + q * wq + r * wr + s * ws + t * wt) / (wp + wq + wr + ws + wt), 1.0);
}
`;

const UP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uGain;
void main() {
  vec3 s = vec3(0.0);
  s += texture2D(uFrom, vUv + vec2(-1, 1) * uTexel).rgb + texture2D(uFrom, vUv + vec2(1, 1) * uTexel).rgb + texture2D(uFrom, vUv + vec2(-1, -1) * uTexel).rgb + texture2D(uFrom, vUv + vec2(1, -1) * uTexel).rgb;
  s += 2.0 * (texture2D(uFrom, vUv + vec2(0, 1) * uTexel).rgb + texture2D(uFrom, vUv + vec2(0, -1) * uTexel).rgb + texture2D(uFrom, vUv + vec2(1, 0) * uTexel).rgb + texture2D(uFrom, vUv + vec2(-1, 0) * uTexel).rgb);
  s += 4.0 * texture2D(uFrom, vUv).rgb;
  gl_FragColor = vec4(s / 16.0 * uGain, 1.0);
}
`;

const FINISH = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uSize;
uniform float uExposure;
uniform float uBloomMix;
uniform float uClock;
uniform float uFadeIn;
uniform float uPeep;
uniform vec3 uCool;

float grain(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

/** AgX by Troy Sobotka, in the polynomial form of Benjamin Wrensch. */
vec3 agx(vec3 c) {
  const mat3 inset = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
  const mat3 outset = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  const mat3 to2020 = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956);
  const mat3 from2020 = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
  c = inset * (to2020 * c);
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 x2 = c * c, x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232;
  // A little more bite than the neutral look.
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = pow(max(c, 0.0), vec3(1.10));
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l + (c - l) * 1.10;
  c = outset * c;
  c = pow(max(c, 0.0), vec3(2.2));
  return clamp(from2020 * c, 0.0, 1.0);
}

void main() {
  vec2 p = vUv - 0.5;
  float wide = uSize.x / uSize.y;
  vec3 c = texture2D(uScene, vUv).rgb;
  vec3 b = texture2D(uBloom, vUv).rgb / 6.0; // six levels were added up
  c = mix(c, b, uBloomMix) * uExposure;
  c *= uCool;
  float edge = length(p * vec2(min(wide, 1.9) / 1.6, 1.0));
  c *= 1.0 - 0.42 * smoothstep(0.34, 0.95, edge);
  c = agx(c);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  if (uPeep > 0.0) {
    // Looking through the telescope.
    float r = length(p * vec2(wide, 1.0));
    float hole = smoothstep(0.462, 0.45, r);
    c = mix(c, c * hole * (1.0 - 0.35 * smoothstep(0.30, 0.45, r)) + vec3(0.010, 0.008, 0.005) * smoothstep(0.50, 0.46, r) * (1.0 - hole), uPeep);
  }
  float g = grain(vUv * uSize + fract(uClock) * 611.0) + grain(vUv * uSize * 1.01 + fract(uClock * 1.7) * 419.0) - 1.0;
  c += g * (0.010 + 0.014 * (1.0 - smoothstep(0.0, 0.5, c.g)));
  gl_FragColor = vec4(c * uFadeIn, 1.0);
}
`;

const LIGHT = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false } as const;

/** What the room is painted on: it holds more light than a screen can show, and its edges are smoothed. */
export function easel(width: number, height: number, samples: number) {
  return new THREE.WebGLRenderTarget(width, height, { ...LIGHT, samples, depthBuffer: true, resolveDepthBuffer: false });
}

/** Draws the scene in high dynamic range, lets bright things glow, and develops the picture. */
export class Post {
  readonly target: THREE.WebGLRenderTarget;
  private readonly chain: THREE.WebGLRenderTarget[] = [];
  private readonly quad: THREE.Mesh;
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly scene = new THREE.Scene();
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  readonly finish: THREE.ShaderMaterial;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly samples: number,
  ) {
    this.target = easel(4, 4, samples);
    for (let i = 0; i < 6; i++) this.chain.push(new THREE.WebGLRenderTarget(2, 2, { ...LIGHT, depthBuffer: false }));
    const make = (fragmentShader: string, own: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) =>
      new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader, uniforms: own, depthTest: false, depthWrite: false, blending });
    this.down = make(DOWN, { uFrom: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = make(UP, { uFrom: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } }, THREE.AdditiveBlending);
    this.up.transparent = true;
    this.finish = make(FINISH, {
      uScene: { value: this.target.texture },
      uBloom: { value: this.chain[0].texture },
      uSize: { value: new THREE.Vector2() },
      uExposure: { value: 1.75 },
      uBloomMix: { value: 0.09 },
      uClock: { value: 0 },
      uFadeIn: { value: 1 },
      uPeep: { value: 0 },
      uCool: { value: new THREE.Color(1, 1, 1) },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.down);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Without smoothed edges a slow machine draws the picture in half the time. */
  get plain() {
    return this.target.samples === 0;
  }
  set plain(v: boolean) {
    if (v === this.plain) return;
    this.target.samples = v ? 0 : this.samples;
    this.target.dispose();
  }

  resize(width: number, height: number) {
    this.target.setSize(width, height);
    let w = width;
    let h = height;
    for (const t of this.chain) {
      w = Math.max(2, Math.round(w / 2));
      h = Math.max(2, Math.round(h / 2));
      t.setSize(w, h);
    }
    (this.finish.uniforms.uSize.value as THREE.Vector2).set(width, height);
  }

  /** Translates the shaders before they are needed. */
  async compile() {
    for (const material of [this.down, this.up, this.finish]) {
      this.quad.material = material;
      await this.renderer.compileAsync(this.scene, this.camera);
    }
  }

  private pass(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.camera);
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const { renderer, chain } = this;
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    let from: THREE.WebGLRenderTarget = this.target;
    chain.forEach((to, i) => {
      this.down.uniforms.uFrom.value = from.texture;
      (this.down.uniforms.uTexel.value as THREE.Vector2).set(1 / from.width, 1 / from.height);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.pass(this.down, to);
      from = to;
    });
    for (let i = chain.length - 1; i > 0; i--) {
      this.up.uniforms.uFrom.value = chain[i].texture;
      (this.up.uniforms.uTexel.value as THREE.Vector2).set(1 / chain[i].width, 1 / chain[i].height);
      this.up.uniforms.uGain.value = 1;
      this.pass(this.up, chain[i - 1]);
    }
    this.finish.uniforms.uBloom.value = chain[0].texture;
    this.pass(this.finish, null);
    renderer.autoClear = clear;
  }

  dispose() {
    this.target.dispose();
    for (const t of this.chain) t.dispose();
    this.down.dispose();
    this.up.dispose();
    this.finish.dispose();
    this.quad.geometry.dispose();
  }
}
