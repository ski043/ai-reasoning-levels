import {
  BufferAttribute,
  BufferGeometry,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Scene,
  type WebGLRenderer,
} from "three";

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
const LEVELS = 6;

function pass(fragmentShader: string, uniforms: Record<string, { value: unknown }>): ShaderMaterial {
  return new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
}

/** Scene in linear HDR, a wide gentle bloom, then film: exposure, tone curve, vignette, grain. */
export class Post {
  readonly look = { exposure: { value: 1 }, haze: { value: 0 }, blink: { value: 0 }, scope: { value: 0 }, warmth: { value: 0 } };
  private readonly scene: WebGLRenderTarget;
  private readonly down: WebGLRenderTarget[] = [];
  private readonly up: WebGLRenderTarget[] = [];
  private readonly quad: Mesh;
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly shrink = pass(
    /* glsl */ `varying vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uFirst;
      vec3 s(vec2 o) { vec3 c = texture2D(uSrc, vUv + o * uTexel).rgb; return uFirst > .5 ? min(c, vec3(24.)) / (1. + max(c.r, max(c.g, c.b)) * .12) : c; }
      void main() {
        vec3 c = s(vec2(0.)) * .125 + (s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1))) * .125
          + (s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, -2)) + s(vec2(0, 2))) * .0625 + (s(vec2(-2, -2)) + s(vec2(2, -2)) + s(vec2(-2, 2)) + s(vec2(2, 2))) * .03125;
        // One broken pixel must not spread through the glow.
        if (!(c.r + c.g + c.b < 1e6)) c = vec3(0.);
        gl_FragColor = vec4(max(c, 0.), 1.);
      }`,
    { uSrc: { value: null }, uTexel: { value: new Vector2() }, uFirst: { value: 0 } },
  );
  private readonly grow = pass(
    /* glsl */ `varying vec2 vUv; uniform sampler2D uSrc, uBase; uniform vec2 uTexel; uniform float uMix;
      void main() {
        vec3 c = vec3(0.);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(uSrc, vUv + vec2(x, y) * uTexel).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.) / 16.;
        gl_FragColor = vec4(mix(texture2D(uBase, vUv).rgb, c, uMix), 1.);
      }`,
    { uSrc: { value: null }, uBase: { value: null }, uTexel: { value: new Vector2() }, uMix: { value: 0.62 } },
  );
  private readonly film = pass(
    /* glsl */ `varying vec2 vUv; uniform sampler2D uScene, uBloom; uniform vec2 uSize; uniform float uTime, exposure, haze, blink, scope, warmth;
      // ACES fit by Stephen Hill (RRT + ODT).
      const mat3 IN = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777);
      const mat3 OUT = mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602);
      vec3 film(vec3 v) { v = IN * v; vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .4329510) + .238081; return clamp(OUT * (a / b), 0., 1.); }
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main() {
        vec2 q = vUv - .5; float r2 = dot(q * vec2(1., uSize.y / uSize.x) * 1.15, q * vec2(1., uSize.y / uSize.x) * 1.15);
        vec2 split = q * r2 * .004;
        vec3 c = vec3(texture2D(uScene, vUv - split).r, texture2D(uScene, vUv).g, texture2D(uScene, vUv + split).b);
        vec3 b = texture2D(uBloom, vUv).rgb;
        c = c + b * (.16 + haze * .35);
        c *= exposure * (1. - blink);
        c *= 1. - smoothstep(.10, .62, r2) * .55;
        c = film(c * .92);
        // A breath of colour separation: cool shadows, warm lights.
        float l = dot(c, vec3(.2126, .7152, .0722));
        c = mix(c, c * vec3(.94, 1.01, 1.07), (1. - smoothstep(0., .35, l)) * .6);
        c = pow(c, vec3(1. / 2.2));
        if (scope > .001) {
          vec2 s = q * vec2(uSize.x / uSize.y, 1.); float d = length(s);
          float rim = smoothstep(.462, .452, d);
          c = mix(c, c * rim * (1. - smoothstep(.25, .46, d) * .55), scope);
        }
        c += (hash(gl_FragCoord.xy + fract(uTime) * 311.) - .5) * (.022 + .012 * (1. - l));
        gl_FragColor = vec4(c, 1.);
      }`,
    { uScene: { value: null }, uBloom: { value: null }, uSize: { value: new Vector2(1, 1) }, uTime: { value: 0 }, ...this.look },
  );

  constructor(private readonly renderer: WebGLRenderer, samples: number) {
    const options = { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false } as const;
    this.scene = new WebGLRenderTarget(1, 1, { ...options, depthBuffer: true, samples });
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(new WebGLRenderTarget(1, 1, options));
      if (i < LEVELS - 1) this.up.push(new WebGLRenderTarget(1, 1, options));
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new Mesh(g, this.film);
    this.quad.frustumCulled = false;
  }

  setSize(width: number, height: number) {
    this.scene.setSize(width, height);
    let w = width, h = height;
    for (let i = 0; i < LEVELS; i++) {
      w = Math.max(2, w >> 1);
      h = Math.max(2, h >> 1);
      this.down[i].setSize(w, h);
      this.up[i]?.setSize(w, h);
    }
    (this.film.uniforms.uSize.value as Vector2).set(width, height);
  }

  private draw(material: ShaderMaterial, target: WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.camera);
  }

  render(scene: Scene, camera: Camera, time: number) {
    const { renderer, shrink, grow, film } = this;
    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);
    let source = this.scene;
    this.down.forEach((target, i) => {
      shrink.uniforms.uSrc.value = source.texture;
      shrink.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      shrink.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.draw(shrink, target);
      source = target;
    });
    for (let i = LEVELS - 2; i >= 0; i--) {
      grow.uniforms.uSrc.value = source.texture;
      grow.uniforms.uBase.value = this.down[i].texture;
      grow.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      this.draw(grow, this.up[i]);
      source = this.up[i];
    }
    film.uniforms.uScene.value = this.scene.texture;
    film.uniforms.uBloom.value = source.texture;
    film.uniforms.uTime.value = time;
    this.draw(film, null);
  }

  dispose() {
    for (const t of [this.scene, ...this.down, ...this.up]) t.dispose();
    for (const m of [this.shrink, this.grow, this.film]) m.dispose();
    this.quad.geometry.dispose();
  }
}
