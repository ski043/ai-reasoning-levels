import * as THREE from "three";

const PASS = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

/** Glow around bright things, then one pass that turns light into picture. */
export class Post {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private main: THREE.WebGLRenderTarget;
  private small: THREE.WebGLRenderTarget[] = [];
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  readonly finish: THREE.ShaderMaterial;
  bloom = true;

  constructor(
    private renderer: THREE.WebGLRenderer,
    samples: number,
    private levels: number,
  ) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    for (let i = 0; i < levels; i++) this.small.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    const flat = { depthTest: false, depthWrite: false, vertexShader: PASS };
    this.down = new THREE.ShaderMaterial({
      ...flat,
      uniforms: { t: { value: null }, texel: { value: new THREE.Vector2() }, first: { value: 0 } },
      fragmentShader: /* glsl */ `
varying vec2 vUv; uniform sampler2D t; uniform vec2 texel; uniform float first;
vec3 s(vec2 o) { vec3 c = texture2D(t, vUv + o * texel).rgb; if (first > .5) { c = min(c, vec3(30.)); float l = max(c.r, max(c.g, c.b)); c *= smoothstep(.45, 1.7, l) / (1. + l * .12); } return c; }
void main() {
  // 13 taps: soft, and steady when the picture moves
  vec3 a = s(vec2(-2., 2.)), b = s(vec2(0., 2.)), c = s(vec2(2., 2.)), d = s(vec2(-2., 0.)), e = s(vec2(0.)), f = s(vec2(2., 0.)), g = s(vec2(-2., -2.)), h = s(vec2(0., -2.)), i = s(vec2(2., -2.));
  vec3 j = s(vec2(-1., 1.)), k = s(vec2(1., 1.)), l = s(vec2(-1., -1.)), m = s(vec2(1., -1.));
  gl_FragColor = vec4(e * .125 + (a + c + g + i) * .03125 + (b + d + f + h) * .0625 + (j + k + l + m) * .125, 1.);
}`,
    });
    this.up = new THREE.ShaderMaterial({
      ...flat,
      uniforms: { t: { value: null }, texel: { value: new THREE.Vector2() }, part: { value: 0.6 } },
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      transparent: true,
      fragmentShader: /* glsl */ `
varying vec2 vUv; uniform sampler2D t; uniform vec2 texel; uniform float part;
void main() {
  vec3 c = texture2D(t, vUv).rgb * 4.;
  c += (texture2D(t, vUv + texel * vec2(1., 0.)).rgb + texture2D(t, vUv - texel * vec2(1., 0.)).rgb + texture2D(t, vUv + texel * vec2(0., 1.)).rgb + texture2D(t, vUv - texel * vec2(0., 1.)).rgb) * 2.;
  c += texture2D(t, vUv + texel).rgb + texture2D(t, vUv - texel).rgb + texture2D(t, vUv + texel * vec2(1., -1.)).rgb + texture2D(t, vUv + texel * vec2(-1., 1.)).rgb;
  gl_FragColor = vec4(c / 16. * part, 1.);
}`,
    });
    this.finish = new THREE.ShaderMaterial({
      ...flat,
      uniforms: {
        t: { value: null },
        glow: { value: null },
        uTime: { value: 0 },
        uExposure: { value: 1 },
        uBloom: { value: 0.055 },
        uUnder: { value: new THREE.Vector4(-1, 0, 0, 0) },
        uRay: { value: new THREE.Matrix4() },
        uAspect: { value: 1 },
        uFade: { value: 0 },
        uFadeColour: { value: new THREE.Vector3(0.002, 0.006, 0.012) },
        uPulse: { value: 0 },
        uGrain: { value: 1 },
      },
      fragmentShader: /* glsl */ `
varying vec2 vUv;
uniform sampler2D t, glow;
uniform float uTime, uExposure, uBloom, uAspect, uFade, uPulse, uGrain;
uniform vec4 uUnder;       // water level minus eye height, how much we are in it, fresh drops on the lens
uniform mat4 uRay;         // from the screen to directions in the room
uniform vec3 uFadeColour;

float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }

// AgX, with a little more contrast and colour than it has by itself
vec3 agx(vec3 c) {
  const mat3 inM = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104);
  const mat3 outM = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
  c = inM * max(c, 0.);
  c = clamp((log2(max(c, 1e-8)) + 12.47393) / 16.5, 0., 1.);
  vec3 x2 = c * c, x4 = x2 * x2;
  c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232;
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = pow(max(c, 0.), vec3(1.28));
  c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.24);
  c = outM * c;
  return clamp(c, 0., 1.);     // already display-encoded
}

float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y); }

/** After we come up, a film of water slides off the lens and leaves beads behind that dry one by one. */
vec2 drops(vec2 uv, float much, out float bead) {
  float film = much * much * much;
  vec2 off = (vec2(soft(vec2(uv.x * 7., uv.y * 1.6 + uTime * 1.3)), soft(vec2(uv.x * 5. + 9., uv.y * 1.3 + uTime * 1.6))) - .5) * vec2(.030, .055) * film;
  bead = 0.;
  for (int i = 0; i < 3; i++) {
    float size = i == 0 ? 6. : i == 1 ? 11. : 19.;
    vec2 g = uv * vec2(uAspect, 1.) * size + float(i) * 3.7;
    if (i == 1) g.y += uTime * (.5 + 1.4 * hash(vec2(floor(g.x), 5.)));
    vec2 cell = floor(g), f = fract(g) - .5;
    float r = (.07 + .25 * hash(cell * 1.7 + 3.)) * smoothstep(0., .35, much - .75 * hash(cell + size));
    if (r < .01) continue;
    vec2 q = f - (vec2(hash(cell + 11.), hash(cell + 23.)) - .5) * (.96 - 2. * r);
    float k = smoothstep(r, r * .35, length(q));
    off -= q / r * k * .045 * (i == 2 ? .5 : 1.);
    bead = max(bead, k);
  }
  return off;
}

void main() {
  vec2 uv = vUv;
  float under = 0., line = 0.;
  if (uUnder.y > 0.) {
    // which part of the lens is below the surface?
    vec3 ray = normalize((uRay * vec4(uv * 2. - 1., 1., 1.)).xyz);
    float edge = uUnder.x - ray.y * .16 + .006 * sin(uv.x * 14. + uTime * 3.) + .004 * sin(uv.x * 31. - uTime * 4.3);
    under = smoothstep(-.002, .002, edge);
    line = exp(-edge * edge / 2.025e-5);
    vec2 wobble = vec2(sin(uv.y * 11. + uTime * 1.6) + .5 * sin(uv.y * 23. - uTime * 2.3), cos(uv.x * 9. + uTime * 1.3) + .5 * cos(uv.x * 19. + uTime * 1.9));
    uv += wobble * .0021 * under;
    uv.y += line * .018;
  }
  float bead = 0.;
  if (uUnder.z > 0.) uv += drops(vUv, uUnder.z, bead) * (1. - under);
  vec3 c = texture2D(t, uv).rgb;
  c = mix(c, texture2D(glow, uv).rgb, uBloom);
  c = c * (1. + line * .7) + line * vec3(.01, .03, .04);
  vec2 v = (vUv - .5) * vec2(mix(1., uAspect, .5), 1.);
  c *= mix(1., smoothstep(1.02, .22, length(v)), .55);
  c *= vec3(1.) + uPulse * vec3(.55, -.35, -.40);
  c = agx(c * uExposure);
  c += (hash(vUv * vec2(1913., 1097.) + fract(uTime) * 7.) - .5) * (.018 * uGrain + .004) * (1. - .5 * dot(c, vec3(.333)));
  c = mix(c, uFadeColour, uFade);
  gl_FragColor = vec4(c, 1.);
}`,
    });
  }

  /** Smoother edges cost time. */
  samples(n: number) {
    if (this.main.samples === n) return;
    this.main.samples = n;
    this.main.dispose();
  }

  resize(w: number, h: number) {
    this.main.setSize(w, h);
    let x = w;
    let y = h;
    for (const s of this.small) {
      x = Math.max(2, Math.floor(x / 2));
      y = Math.max(2, Math.floor(y / 2));
      s.setSize(x, y);
    }
    this.finish.uniforms.uAspect.value = w / h;
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer;
    r.setRenderTarget(this.main);
    r.clear();
    r.render(scene, camera);
    const auto = r.autoClear;
    r.autoClear = false;
    let from: THREE.WebGLRenderTarget = this.main;
    this.small.forEach((to, i) => {
      this.down.uniforms.t.value = from.texture;
      this.down.uniforms.texel.value.set(1 / from.width, 1 / from.height);
      this.down.uniforms.first.value = i ? 0 : 1;
      this.pass(this.down, to);
      from = to;
    });
    for (let i = this.small.length - 1; i > 0; i--) {
      const s = this.small[i];
      this.up.uniforms.t.value = s.texture;
      this.up.uniforms.texel.value.set(1 / s.width, 1 / s.height);
      this.up.uniforms.part.value = 0.85;
      this.pass(this.up, this.small[i - 1]);
    }
    this.finish.uniforms.t.value = this.main.texture;
    this.finish.uniforms.glow.value = this.small[0].texture;
    this.pass(this.finish, null);
    r.autoClear = auto;
  }

  dispose() {
    this.main.dispose();
    this.small.forEach((s) => s.dispose());
    [this.down, this.up, this.finish].forEach((m) => m.dispose());
  }
}
