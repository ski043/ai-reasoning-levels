import * as THREE from "three";

/**
 * Image pipeline: the scene is drawn in linear HDR with multisampling, bright parts bloom,
 * then exposure, AgX tone mapping, a gentle grade, vignette and film grain.
 */

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const DOWN = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uFirst;
varying vec2 vUv;
vec3 tap(vec2 o) {
  vec3 c = min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(60.0));
  return c;
}
float w(vec3 c) { return uFirst > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b))) : 1.0; }
void main() { // 13 taps in five overlapping boxes, weighted against fireflies on the first level
  vec3 a = tap(vec2(-2.0, 2.0)), b = tap(vec2(0.0, 2.0)), c = tap(vec2(2.0, 2.0));
  vec3 d = tap(vec2(-2.0, 0.0)), e = tap(vec2(0.0)), f = tap(vec2(2.0, 0.0));
  vec3 g = tap(vec2(-2.0, -2.0)), h = tap(vec2(0.0, -2.0)), i = tap(vec2(2.0, -2.0));
  vec3 j = tap(vec2(-1.0, 1.0)), k = tap(vec2(1.0, 1.0)), l = tap(vec2(-1.0, -1.0)), m = tap(vec2(1.0, -1.0));
  vec3 q0 = (j + k + l + m) * 0.25, q1 = (a + b + d + e) * 0.25, q2 = (b + c + e + f) * 0.25;
  vec3 q3 = (d + e + g + h) * 0.25, q4 = (e + f + h + i) * 0.25;
  float w0 = 0.5 * w(q0), w1 = 0.125 * w(q1), w2 = 0.125 * w(q2), w3 = 0.125 * w(q3), w4 = 0.125 * w(q4);
  vec3 s = (q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4) / (w0 + w1 + w2 + w3 + w4);
  gl_FragColor = vec4(max(s, vec3(0.0)), 1.0);
}
`;

const UP = /* glsl */ `
uniform sampler2D tMap, tPrev;
uniform vec2 uTexel;
uniform float uMix;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tMap, vUv).rgb * 4.0;
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 1.5707963;
    vec2 o = vec2(cos(a), sin(a));
    s += texture2D(tMap, vUv + o * uTexel).rgb * 2.0;
    s += texture2D(tMap, vUv + vec2(o.x - o.y, o.x + o.y) * uTexel).rgb;
  }
  gl_FragColor = vec4(mix(texture2D(tPrev, vUv).rgb, s / 16.0, uMix), 1.0);
}
`;

const FINAL = /* glsl */ `
${THREE.ShaderChunk.common}
${THREE.ShaderChunk.tonemapping_pars_fragment}
uniform sampler2D tMap, tBloom;
uniform float uExposure, uBloom, uTime, uVignette, uFringe, uFade, uScope, uAspect;
uniform vec3 uTint;
varying vec2 vUv;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

void main() {
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  vec3 col;
  if (uFringe > 0.001) {
    vec2 o = c * r2 * uFringe;
    col = vec3(texture2D(tMap, vUv + o).r, texture2D(tMap, vUv).g, texture2D(tMap, vUv - o).b);
  } else col = texture2D(tMap, vUv).rgb;
  col = max(col, vec3(0.0));
  col = mix(col, texture2D(tBloom, vUv).rgb, uBloom);
  col *= uExposure * uTint;
  col *= mix(1.0, smoothstep(0.95, 0.12, r2 * 1.35), uVignette);

  // telescope: a round field of view with a soft blue rim
  if (uScope > 0.0) {
    float d = length(c * vec2(uAspect, 1.0));
    float field = smoothstep(0.462, 0.45, d);
    vec3 rim = vec3(0.10, 0.16, 0.35) * smoothstep(0.40, 0.46, d) * field * 0.4;
    col = mix(col, (col + rim) * field * (1.0 - 0.45 * smoothstep(0.25, 0.46, d)), uScope);
  }

  col = AgXToneMapping(col);
  // AgX is deliberately flat; give it back some contrast and warmth
  col = clamp(col, 0.0, 1.0);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, 1.16);
  col = pow(max(col, 0.0), vec3(1.10, 1.11, 1.12)) * vec3(1.05, 1.045, 1.035);
  col = sRGBTransferOETF(vec4(clamp(col, 0.0, 1.0), 1.0)).rgb;
  float n = hash(gl_FragCoord.xy + fract(uTime) * vec2(431.0, 917.0)) - 0.5;
  col += n * (0.022 * (1.0 - l) + 0.006);
  gl_FragColor = vec4(col * uFade, 1.0);
}
`;

const LEVELS = 6;

export class PostPipeline {
  exposure = 1;
  bloom = 0.055;
  vignette = 0.5;
  fringe = 0;
  fade = 0;
  scope = 0;
  readonly tint = new THREE.Color(1, 1, 1);

  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private hdr: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private mDown: THREE.ShaderMaterial;
  private mUp: THREE.ShaderMaterial;
  private mFinal: THREE.ShaderMaterial;

  constructor(private renderer: THREE.WebGLRenderer, samples: number) {
    const type = THREE.HalfFloatType;
    this.hdr = new THREE.WebGLRenderTarget(4, 4, { type, samples, depthBuffer: true });
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false }));
      this.up.push(new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false }));
    }
    const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.mDown = make(DOWN, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.mUp = make(UP, { tMap: { value: null }, tPrev: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 0.6 } });
    this.mFinal = make(FINAL, {
      tMap: { value: null }, tBloom: { value: null }, uExposure: { value: 1 }, uBloom: { value: 0 }, uTime: { value: 0 }, uVignette: { value: 0 },
      uFringe: { value: 0 }, uFade: { value: 0 }, uScope: { value: 0 }, uAspect: { value: 1 }, uTint: { value: this.tint }, toneMappingExposure: { value: 1 },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mDown);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  get target() {
    return this.hdr;
  }

  /** Size of the HDR image in real pixels. The canvas itself may be larger. */
  setSize(w: number, h: number) {
    this.hdr.setSize(w, h);
    let x = w, y = h;
    for (let i = 0; i < LEVELS; i++) {
      x = Math.max(2, Math.ceil(x / 2));
      y = Math.max(2, Math.ceil(y / 2));
      this.down[i].setSize(x, y);
      this.up[i].setSize(x, y);
    }
    this.mFinal.uniforms.uAspect.value = w / h;
  }

  setSamples(samples: number) {
    if (this.hdr.samples === samples) return;
    this.hdr.dispose();
    this.hdr.samples = samples;
  }

  private pass(m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  /** Turns the HDR image into the picture on screen. */
  present(time: number) {
    let src: THREE.WebGLRenderTarget = this.hdr;
    for (let i = 0; i < LEVELS; i++) {
      const u = this.mDown.uniforms;
      u.tMap.value = src.texture;
      u.uTexel.value.set(1 / src.width, 1 / src.height);
      u.uFirst.value = i === 0 ? 1 : 0;
      this.pass(this.mDown, this.down[i]);
      src = this.down[i];
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      const u = this.mUp.uniforms;
      u.tMap.value = src.texture;
      u.tPrev.value = this.down[i].texture;
      u.uTexel.value.set(1 / src.width, 1 / src.height);
      u.uMix.value = 0.62;
      this.pass(this.mUp, this.up[i]);
      src = this.up[i];
    }
    const f = this.mFinal.uniforms;
    f.tMap.value = this.hdr.texture;
    f.tBloom.value = src.texture;
    f.uExposure.value = this.exposure;
    f.uBloom.value = this.bloom;
    f.uVignette.value = this.vignette;
    f.uFringe.value = this.fringe;
    f.uFade.value = this.fade;
    f.uScope.value = this.scope;
    f.uTime.value = time % 61;
    this.pass(this.mFinal, null);
  }

  dispose() {
    this.hdr.dispose();
    for (const t of [...this.down, ...this.up]) t.dispose();
    for (const m of [this.mDown, this.mUp, this.mFinal]) m.dispose();
    this.quad.geometry.dispose();
  }
}
