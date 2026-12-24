import * as THREE from "three";
import { BlendFunction, BloomEffect, Effect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";

/** The last touch: a little contrast and warmth, and fine grain that also hides banding in the dark corners. */
class GradeEffect extends Effect {
  constructor() {
    super(
      "Grade",
      /* glsl */ `
        uniform float fade;
        uniform float night;
        float grainAt(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
          vec3 c = inputColor.rgb;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, 1.13);
          c = mix(c, c * c * (3.0 - 2.0 * c), 0.30);
          c *= mix(vec3(0.985, 0.995, 1.02), vec3(1.012, 1.0, 0.982), smoothstep(0.0, 0.6, l));
          // With the lamps out, the shadows turn to moonlight while the fire and the window stay warm.
          c *= mix(vec3(1.0), vec3(0.90, 0.98, 1.10), night * (1.0 - smoothstep(0.16, 0.6, l)));
          vec2 seed = gl_FragCoord.xy + 61.0 * fract(floor(time * 24.0) * vec2(0.7548, 0.5698));
          float grain = grainAt(seed) + grainAt(seed + 17.3) - 1.0;
          c += grain * (0.003 + 0.0035 * (1.0 - l));
          outputColor = vec4(clamp(c, 0.0, 1.0) * fade, inputColor.a);
        }
      `,
      { blendFunction: BlendFunction.NORMAL, uniforms: new Map([["fade", new THREE.Uniform(1)], ["night", new THREE.Uniform(0)]]) },
    );
  }
}

export class Post {
  readonly composer: EffectComposer;
  readonly #grade = new GradeEffect();
  readonly #bloom: BloomEffect;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 4 });
    this.composer.addPass(new RenderPass(scene, camera));
    this.#bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.95, luminanceSmoothing: 0.35, intensity: 0.85, radius: 0.72, levels: 7 });
    this.composer.addPass(new EffectPass(camera, this.#bloom, new ToneMappingEffect({ mode: ToneMappingMode.AGX }), this.#grade, new VignetteEffect({ offset: 0.28, darkness: 0.52 })));
  }

  set fade(value: number) {
    this.#grade.uniforms.get("fade")!.value = value;
  }

  set night(value: number) {
    this.#grade.uniforms.get("night")!.value = value;
  }

  set samples(value: number) {
    this.composer.multisampling = value;
  }

  dispose() {
    this.composer.dispose();
  }
}
