import * as THREE from "three";
import { shared } from "./shared";

/** Small things on this layer are left out of the floor's mirror image and the reflections. */
export const DIRECT_ONLY = 1;

export function directOnly(object: THREE.Object3D): void {
  object.traverse((o) => o.layers.set(DIRECT_ONLY));
}

const FULLSCREEN = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }
`;

const DOWN = /* glsl */ `
  uniform sampler2D tInput; uniform vec2 uTexel; uniform float uFirst;
  varying vec2 vUv;
  vec3 tap(vec2 o) {
    vec3 c = min(texture2D(tInput, vUv + o * uTexel).rgb, vec3(40.));
    return c;
  }
  vec3 calm(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b)) * uFirst); }
  void main() {
    vec3 c = calm(tap(vec2(0.))) * 4.;
    c += calm(tap(vec2(-1., -1.))) + calm(tap(vec2(1., -1.))) + calm(tap(vec2(-1., 1.))) + calm(tap(vec2(1., 1.)));
    gl_FragColor = vec4(c / 8., 1.);
  }
`;

const UP = /* glsl */ `
  uniform sampler2D tInput, tFine; uniform vec2 uTexel; uniform float uMix;
  varying vec2 vUv;
  void main() {
    vec3 c = vec3(0.);
    c += texture2D(tInput, vUv + vec2(-1., 0.) * uTexel).rgb + texture2D(tInput, vUv + vec2(1., 0.) * uTexel).rgb;
    c += texture2D(tInput, vUv + vec2(0., -1.) * uTexel).rgb + texture2D(tInput, vUv + vec2(0., 1.) * uTexel).rgb;
    c *= 2.;
    c += texture2D(tInput, vUv + vec2(-1., -1.) * uTexel).rgb + texture2D(tInput, vUv + vec2(1., -1.) * uTexel).rgb;
    c += texture2D(tInput, vUv + vec2(-1., 1.) * uTexel).rgb + texture2D(tInput, vUv + vec2(1., 1.) * uTexel).rgb;
    c += texture2D(tInput, vUv).rgb * 4.;
    gl_FragColor = vec4(mix(texture2D(tFine, vUv).rgb, c / 16., uMix), 1.);
  }
`;

const FINISH = /* glsl */ `
  uniform sampler2D tScene, tBloom;
  uniform float uExposure, uBloom, uTime, uRush, uLens, uIris, uAspect, uFade;
  varying vec2 vUv;
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

  // AgX: keeps bright coloured light from turning into flat colour.
  vec3 agx(vec3 c) {
    const mat3 into = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104);
    const mat3 back = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
    c = into * max(c, 0.);
    c = clamp((log2(max(c, 1e-6)) + 12.47393) / (4.026069 + 12.47393), 0., 1.);
    vec3 x2 = c * c, x4 = x2 * x2;
    c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232;
    // A little richer than the neutral look.
    c = pow(max(c, 0.), vec3(1.38));
    c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.24);
    c = back * c;
    return clamp(c, 0., 1.);
  }

  void main() {
    vec2 uv = vUv, p = uv - .5;
    float r2 = dot(p * vec2(uAspect, 1.), p * vec2(uAspect, 1.));
    vec3 c;
    if (uRush > .001) {
      // While time runs backwards the edges of the picture smear.
      c = vec3(0.);
      for (int i = 0; i < 8; i++) {
        float k = (float(i) + hash(gl_FragCoord.xy + uTime)) / 8.;
        vec3 s = vec3(1.02, 1., .98) * k;
        vec2 o = p * r2 * uRush * .55;
        c += vec3(texture2D(tScene, uv - o * s.r).r, texture2D(tScene, uv - o * s.g).g, texture2D(tScene, uv - o * s.b).b);
      }
      c /= 8.;
    } else {
      c = texture2D(tScene, uv).rgb;
    }
    c = mix(c, texture2D(tBloom, uv).rgb, uBloom);
    c *= uExposure * (1. - .42 * smoothstep(.12, 1.1, r2));
    if (uLens > .001) {
      float ring = length(p * vec2(uAspect, 1.));
      float open = .46 * uIris;
      c *= mix(1., smoothstep(open + .002, open - .008, ring), uLens);
      c += vec3(.25, .15, .06) * smoothstep(.012, 0., abs(ring - open - .006)) * uLens * uIris * .25;
    }
    c = agx(c);
    c += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - .5) * .018;
    gl_FragColor = vec4(c * uFade, 1.);
  }
`;

const LEVELS = 6;
/** Pixels to start with, and pixels at most. In between, the frame rate decides. */
const FIRST_BUDGET = 2.4e6;
const LAST_BUDGET = 5e6;
const SMALLEST = 0.55;

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly mirror = { value: null as THREE.Texture | null };
  readonly look = { exposure: 1, rush: 0, lens: 0, iris: 1, fade: 1 };
  private readonly picture: THREE.WebGLRenderTarget;
  private readonly floor: THREE.WebGLRenderTarget;
  private readonly down: THREE.WebGLRenderTarget[] = [];
  private readonly up: THREE.WebGLRenderTarget[] = [];
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly stage = new THREE.Scene();
  private readonly passes;
  private readonly below = new THREE.PerspectiveCamera();
  private readonly room: Reflections;
  private readonly nightAir: Reflections;
  private width = 1;
  private height = 1;
  private scale = 0;
  private most = 1;
  /** Whether there is time for a true mirror image in the floor. */
  private polished = true;
  private slow = 0;
  private quick = 0;

  constructor(canvas: HTMLCanvasElement, private readonly scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", stencil: false });
    this.gl.autoClear = true;
    this.gl.setClearColor(0x000000, 1);
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.info.autoReset = false;
    const kind = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    this.picture = new THREE.WebGLRenderTarget(4, 4, { ...kind, samples: window.devicePixelRatio > 1.4 ? 2 : 4 });
    this.floor = new THREE.WebGLRenderTarget(4, 4, { ...kind, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.mirror.value = this.floor.texture;
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(new THREE.WebGLRenderTarget(4, 4, { ...kind, depthBuffer: false }));
      this.up.push(new THREE.WebGLRenderTarget(4, 4, { ...kind, depthBuffer: false }));
    }
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.passes = {
      down: pass(DOWN, { tInput: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }),
      up: pass(UP, { tInput: { value: null }, tFine: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 0.6 } }),
      finish: pass(FINISH, {
        tScene: { value: this.picture.texture }, tBloom: { value: this.up[0].texture }, uExposure: { value: 1 }, uBloom: { value: 0.11 }, uTime: { value: 0 },
        uRush: { value: 0 }, uLens: { value: 0 }, uIris: { value: 1 }, uAspect: { value: 1 }, uFade: { value: 1 },
      }),
    };
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(triangle, this.passes.finish);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
    this.below.matrixAutoUpdate = false;
    this.below.matrixWorldAutoUpdate = false;
    this.room = new Reflections(new THREE.Vector3(0, 2, 0), 128, shared.tRoom);
    this.nightAir = new Reflections(new THREE.Vector3(0, 2.4, -6.0), 64, shared.tNightAir);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const area = this.width * this.height;
    const sharp = Math.min(window.devicePixelRatio || 1, 2);
    this.most = Math.max(SMALLEST, Math.min(sharp, Math.sqrt(LAST_BUDGET / area)));
    this.scale = this.scale ? Math.min(this.scale, this.most) : Math.min(this.most, Math.sqrt(FIRST_BUDGET / area));
    this.gl.setPixelRatio(this.scale);
    this.gl.setSize(this.width, this.height, false);
    const w = this.gl.domElement.width;
    const h = this.gl.domElement.height;
    this.picture.setSize(w, h);
    this.floor.setSize(Math.max(1, Math.round(w * 0.4)), Math.max(1, Math.round(h * 0.4)));
    for (let i = 0; i < LEVELS; i++) {
      const x = Math.max(1, w >> (i + 1));
      const y = Math.max(1, h >> (i + 1));
      this.down[i].setSize(x, y);
      this.up[i].setSize(x, y);
    }
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** Keeps the frame rate up by giving away resolution, and takes it back when there is time. */
  pace(seconds: number): void {
    if (seconds > 0.25) return;
    this.slow = seconds > 1 / 48 ? this.slow + 1 : Math.max(0, this.slow - 2);
    this.quick = seconds < 1 / 57 ? this.quick + 1 : 0;
    if (this.slow > 24) {
      this.slow = 0;
      this.quick = -900;
      if (this.scale > Math.max(0.8, SMALLEST) || (!this.polished && this.scale > SMALLEST)) {
        this.scale = Math.max(SMALLEST, this.scale * 0.84);
        this.resize(this.width, this.height);
      } else {
        this.polished = false;
      }
    } else if (this.quick > 500 && this.scale < this.most) {
      this.scale = Math.min(this.most, this.scale * 1.12);
      this.quick = 0;
      this.resize(this.width, this.height);
    }
  }

  get pixelScale(): number {
    return this.scale;
  }

  /** Renews what shiny things reflect: everything at once, or one side per frame. */
  reflect(all: boolean): void {
    const hidden = this.mirror.value;
    this.mirror.value = null;
    if (all) {
      for (let i = 0; i < 6; i++) this.room.next(this.gl, this.scene);
      for (let i = 0; i < 6; i++) this.nightAir.next(this.gl, this.scene);
    } else if (this.camera.position.z < -4.9) {
      this.nightAir.next(this.gl, this.scene);
    } else {
      this.room.next(this.gl, this.scene);
    }
    this.mirror.value = hidden;
  }

  render(now: number): void {
    const { gl, scene, camera, passes, look } = this;
    gl.info.reset();
    camera.updateMatrixWorld();
    this.renderFloor();
    shared.uView.value.set(this.picture.width, this.picture.height);
    shared.uPixels.value = (this.picture.height / 2) * camera.projectionMatrix.elements[5];
    camera.layers.enable(DIRECT_ONLY);
    gl.setRenderTarget(this.picture);
    gl.render(scene, camera);

    let source: THREE.Texture = this.picture.texture;
    let w = this.picture.width;
    let h = this.picture.height;
    for (let i = 0; i < LEVELS; i++) {
      passes.down.uniforms.tInput.value = source;
      passes.down.uniforms.uTexel.value.set(1 / w, 1 / h);
      passes.down.uniforms.uFirst.value = i === 0 ? 0.03 : 0;
      this.draw(passes.down, this.down[i]);
      source = this.down[i].texture;
      w = this.down[i].width;
      h = this.down[i].height;
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      passes.up.uniforms.tInput.value = source;
      passes.up.uniforms.tFine.value = this.down[i].texture;
      passes.up.uniforms.uTexel.value.set(1 / this.down[i + 1].width, 1 / this.down[i + 1].height);
      passes.up.uniforms.uMix.value = 0.66;
      this.draw(passes.up, this.up[i]);
      source = this.up[i].texture;
    }
    const f = passes.finish.uniforms;
    f.uExposure.value = look.exposure;
    f.uRush.value = look.rush;
    f.uLens.value = look.lens;
    f.uIris.value = look.iris;
    f.uFade.value = look.fade;
    f.uTime.value = now % 61;
    f.uAspect.value = this.width / this.height;
    this.draw(passes.finish, null);
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.gl.setRenderTarget(target);
    this.gl.render(this.stage, this.flat);
  }

  /** The room as seen from under the floor, for the polish on the parquet. */
  private renderFloor(): void {
    const { below, camera, gl, scene } = this;
    shared.uPolish.value = this.polished ? 1 : 0;
    if (!this.polished) return;
    // Mirror the camera, and flip the picture so that triangles keep their front side.
    below.matrixWorld.copy(camera.matrixWorld).premultiply(FLOOR).multiply(FLIP);
    below.matrixWorldInverse.copy(below.matrixWorld).invert();
    below.projectionMatrix.copy(camera.projectionMatrix);
    below.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    shared.uView.value.set(this.floor.width, this.floor.height);
    shared.uPixels.value = (this.floor.height / 2) * camera.projectionMatrix.elements[5];
    const keep = this.mirror.value;
    this.mirror.value = null;
    gl.setRenderTarget(this.floor);
    gl.render(scene, below);
    this.mirror.value = keep;
  }

  compile(): Promise<unknown> {
    return this.gl.compileAsync(this.scene, this.camera);
  }

  dispose(): void {
    for (const target of [this.picture, this.floor, ...this.down, ...this.up]) target.dispose();
    this.room.dispose();
    this.nightAir.dispose();
    this.gl.dispose();
  }
}

const FLOOR = new THREE.Matrix4().makeScale(1, -1, 1);
const FLIP = new THREE.Matrix4().makeScale(-1, 1, 1);

/** Six small pictures of the surroundings. One is drawn while the other is read. */
class Reflections {
  private readonly pair: THREE.WebGLCubeRenderTarget[];
  private readonly cameras: THREE.CubeCamera[];
  private writing = 0;
  private face = 0;

  constructor(place: THREE.Vector3, size: number, private readonly target: { value: THREE.CubeTexture | null }) {
    this.pair = [0, 1].map(() => new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    }));
    this.cameras = this.pair.map((cube) => {
      const camera = new THREE.CubeCamera(0.05, 2500, cube);
      camera.position.copy(place);
      camera.coordinateSystem = THREE.WebGLCoordinateSystem;
      camera.updateCoordinateSystem();
      camera.updateMatrixWorld(true);
      return camera;
    });
    target.value = this.pair[1].texture;
  }

  next(gl: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const cube = this.pair[this.writing];
    const last = this.face === 5;
    cube.texture.generateMipmaps = last;
    const { width } = cube;
    shared.uView.value.set(width, width);
    shared.uPixels.value = width / 2;
    gl.setRenderTarget(cube, this.face);
    gl.render(scene, this.cameras[this.writing].children[this.face] as THREE.PerspectiveCamera);
    this.face = (this.face + 1) % 6;
    if (last) {
      this.target.value = cube.texture;
      this.writing = 1 - this.writing;
    }
  }

  dispose(): void {
    for (const cube of this.pair) cube.dispose();
  }
}
