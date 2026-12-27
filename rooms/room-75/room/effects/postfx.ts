/**
 * Glow, then one grading pass for everything that happens "to the eye":
 * the silvering of stopped time, its shockwave, the telescope and the fade.
 */
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

const GRADE = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uFreeze: { value: 0 },
    uFade: { value: 0 },
    uShock: { value: 0 },
    uShockStrength: { value: 0 },
    uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uScope: { value: 0 },
    uAspect: { value: 1.6 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uFreeze, uFade, uShock, uShockStrength, uScope, uAspect;
    uniform vec2 uShockCenter;
    varying vec2 vUv;
    void main() {
      vec2 uv = vUv;
      vec2 wide = vec2(uAspect, 1.0);
      vec2 away = (uv - uShockCenter) * wide;
      float ring = exp(-pow((length(away) - uShock) * 11.0, 2.0)) * uShockStrength;
      uv -= normalize(away + 1e-5) * ring * 0.045 / wide;

      vec2 mid = uv - 0.5;
      float split = 0.004 * dot(mid, mid) + ring * 0.014;
      vec3 col = texture2D(tDiffuse, uv).rgb;
      col.r = texture2D(tDiffuse, uv + mid * split).r;
      col.b = texture2D(tDiffuse, uv - mid * split).b;

      // stopped time: the world turns to silver, only gold and light keep colour
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float warm = smoothstep(0.06, 0.55, col.r - col.b) * smoothstep(0.1, 0.55, lum);
      float bright = smoothstep(0.75, 1.7, lum);
      vec3 silver = lum * vec3(0.68, 0.8, 1.08);
      col = mix(col, mix(silver, col, clamp(warm + bright, 0.0, 1.0)), uFreeze);
      col += ring * vec3(0.4, 0.3, 0.14);

      vec2 fromCentre = (vUv - 0.5) * wide;
      col *= mix(0.58, 1.0, smoothstep(1.2, 0.3, length(fromCentre) * (0.92 + 0.2 * uFreeze)));

      // the telescope: a round field with a brass rim
      float r = length(fromCentre);
      vec3 scoped = col * smoothstep(0.47, 0.435, r)
                  + vec3(0.32, 0.2, 0.06) * smoothstep(0.014, 0.0, abs(r - 0.462));
      col = mix(col, scoped, uScope);

      float grain = fract(sin(dot(vUv * 913.0 + fract(uTime), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      col += grain * 0.011 * (0.25 + sqrt(max(lum, 0.0)));

      gl_FragColor = vec4(max(col, 0.0) * (1.0 - uFade), 1.0);
    }`,
};

export class PostFX {
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    // only the scene itself needs multisampling; the grading pass writes into a plain buffer
    this.composer.renderTarget1.samples = 0;
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.36, 0.5, 1.0);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
  }

  get uniforms() {
    return this.grade.uniforms as unknown as typeof GRADE.uniforms;
  }

  /** Through the long lens the usual glow would swallow everything. */
  setTelescope(on: boolean) {
    this.uniforms.uScope.value = on ? 1 : 0;
    this.bloom.strength = on ? 0.13 : 0.36;
  }

  setSize(width: number, height: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.uniforms.uAspect.value = width / height;
  }

  render() {
    this.composer.render();
  }

  dispose() {
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.bloom.dispose();
    this.composer.dispose();
  }
}
