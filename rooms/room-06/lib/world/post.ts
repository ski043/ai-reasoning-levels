import * as THREE from "three";

const VERT = /* glsl */ `out vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;

function pass(fragment: string, uniforms: Record<string, THREE.IUniform>, blending?: THREE.Blending) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: `in vec3 position; ${VERT}`,
    fragmentShader: `precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o; ${fragment}`,
    uniforms,
    depthTest: false,
    depthWrite: false,
    blending: blending ?? THREE.NoBlending,
  });
}

const LEVELS = 6;

/** Scene to HDR with MSAA, a wide soft bloom, then exposure, film curve, grain and vignette. */
export class Post {
  readonly uniforms = {
    exposure: { value: 1 },
    bloom: { value: 0.09 },
    /** 1 while looking through the telescope. */
    scope: { value: 0 },
    /** Everything goes black: 0 none, 1 all. */
    fade: { value: 1 },
    time: { value: 0 },
    aspect: { value: 1 },
  };
  #scene: THREE.WebGLRenderTarget;
  #levels: THREE.WebGLRenderTarget[] = [];
  #quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)));
  #camera = new THREE.Camera();
  #down = pass(
    `uniform sampler2D t; uniform vec2 px; uniform float first;
     vec3 s(vec2 d) { vec3 c = texture(t, vUv + d * px).rgb; if (first > .5) { c = min(c, vec3(60.)); c /= 1. + max(c.r, max(c.g, c.b)) * .05; } return c; }
     void main() { vec3 c = s(vec2(0.)) * .125;
       c += (s(vec2(-1.,-1.)) + s(vec2(1.,-1.)) + s(vec2(-1.,1.)) + s(vec2(1.,1.))) * .125;
       c += (s(vec2(-2.,0.)) + s(vec2(2.,0.)) + s(vec2(0.,-2.)) + s(vec2(0.,2.))) * .0625;
       c += (s(vec2(-2.,-2.)) + s(vec2(2.,-2.)) + s(vec2(-2.,2.)) + s(vec2(2.,2.))) * .03125;
       o = vec4(max(c, vec3(0.)), 1.); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } },
  );
  #up = pass(
    `uniform sampler2D t; uniform vec2 px; uniform float k;
     void main() { vec3 c = texture(t, vUv).rgb * 4.;
       c += (texture(t, vUv + vec2(-1.,0.)*px).rgb + texture(t, vUv + vec2(1.,0.)*px).rgb + texture(t, vUv + vec2(0.,-1.)*px).rgb + texture(t, vUv + vec2(0.,1.)*px).rgb) * 2.;
       c += texture(t, vUv - px).rgb + texture(t, vUv + px).rgb + texture(t, vUv + vec2(-1.,1.)*px).rgb + texture(t, vUv + vec2(1.,-1.)*px).rgb;
       o = vec4(c / 16. * k, 1.); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } },
    THREE.AdditiveBlending,
  );
  #final = pass(
    `uniform sampler2D scene, glow; uniform float exposure, bloom, scope, fade, time, aspect;
     float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
     vec3 film(vec3 x) {   // AgX, after Troy Sobotka, polynomial fit
       const mat3 a = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104);
       const mat3 b = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
       x = a * max(x, vec3(1e-10)); x = clamp((log2(x) + 12.47393) / 16.5, 0., 1.);
       vec3 x2 = x * x, x4 = x2 * x2;
       x = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + .4298 * x2 + .1191 * x - .00232;
       float l = dot(x, vec3(.2126, .7152, .0722)); x = pow(max(x, vec3(0.)), vec3(1.16)); x = l + (x - l) * 1.28;
       return clamp(b * x, 0., 1.);
     }
     void main() {
       vec2 q = (vUv - .5) * vec2(aspect, 1.); float r = length(q);
       vec3 c = texture(scene, vUv).rgb;
       if (scope > .001) {
         vec2 off = q * r * r * .012 * scope; c.r = mix(c.r, texture(scene, vUv + off).r, scope); c.b = mix(c.b, texture(scene, vUv - off).b, scope); }
       c += texture(glow, vUv).rgb * bloom;
       if (scope > .001) {
         float m = smoothstep(.462, .452, r); c = mix(c, c * m * (1. - .55 * smoothstep(.25, .46, r)) + vec3(.10, .065, .025) * smoothstep(.012, .0, abs(r - .462)) * .25, scope);
       }
       c *= exposure * (1. - .34 * smoothstep(.35, 1.05, r)) * (1. - fade);
       c = film(c);
       c += (h(vUv * 917. + fract(time) * 7.) - .5) * .018;
       o = vec4(c, 1.);
     }`,
    { scene: { value: null }, glow: { value: null }, ...this.uniforms },
  );

  constructor() {
    this.#quad.frustumCulled = false;
    this.#scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    for (let i = 0; i < LEVELS; i++) this.#levels.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
  }

  setSize(width: number, height: number) {
    this.#scene.setSize(width, height);
    this.#levels.forEach((level, i) => level.setSize(Math.max(2, width >> (i + 1)), Math.max(2, height >> (i + 1))));
    this.uniforms.aspect.value = width / height;
  }

  #draw(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget | null) {
    this.#quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.#quad, this.#camera);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    renderer.setRenderTarget(this.#scene);
    renderer.clear();
    renderer.render(scene, camera);
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    let from = this.#scene;
    this.#levels.forEach((to, i) => {
      this.#down.uniforms.t.value = from.texture;
      this.#down.uniforms.px.value.set(1 / from.width, 1 / from.height);
      this.#down.uniforms.first.value = i === 0 ? 1 : 0;
      this.#draw(renderer, this.#down, to);
      from = to;
    });
    for (let i = LEVELS - 1; i > 0; i--) {
      const small = this.#levels[i];
      this.#up.uniforms.t.value = small.texture;
      this.#up.uniforms.px.value.set(1 / small.width, 1 / small.height);
      this.#up.uniforms.k.value = 0.9;
      this.#draw(renderer, this.#up, this.#levels[i - 1]);
    }
    this.#final.uniforms.scene.value = this.#scene.texture;
    this.#final.uniforms.glow.value = this.#levels[0].texture;
    this.#draw(renderer, this.#final, null);
    renderer.autoClear = auto;
  }

  dispose() {
    this.#scene.dispose();
    this.#levels.forEach((level) => level.dispose());
    [this.#down, this.#up, this.#final].forEach((m) => m.dispose());
    this.#quad.geometry.dispose();
  }
}
