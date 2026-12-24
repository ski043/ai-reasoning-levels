import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { moonPhase } from "@/lib/moon";
import { RoomAudio } from "./audio";
import { Walker, type Pose } from "./controls";
import { NOISE, WINDOW, GLASS_Z } from "./glsl";
import { poolWater, surface, SURFACES, windowGlass, type RoomUniforms } from "./interior";
import { buildSea, type Sea } from "./sea";
import { causticTexture, chartTexture, letteringTexture, noiseTexture, noticeTexture, terrazzoTexture } from "./textures";

export type Phase = "deep" | "falling" | "low" | "returning";
export type View = "walk" | "desk" | "bed" | "window" | "telescope";
export interface RoomEvents {
  hover(label: string | null, x: number, y: number): void;
  view(view: View): void;
  phase(phase: Phase): void;
  light(on: boolean): void;
  night(date: string): void;
  say(text: string): void;
  lost(): void;
}
export interface Night { date: string; available: boolean }

const DEEP = 60;
const FALL = 14, LOW = 46, APPROACH = 6.2, RISE = 6;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

const POSES: Record<Exclude<View, "walk">, Pose> = {
  desk: { x: 1.55, y: 1.62, z: -0.1, yaw: -Math.PI / 2 - 0.24, pitch: 0.03, fov: 72 },
  bed: { x: -4.55, y: 1.02, z: 0.55, yaw: -Math.PI / 2 + 0.25, pitch: 0.42, fov: 72 },
  window: { x: 0, y: 1.62, z: -4.7, yaw: 0, pitch: 0.06, fov: 66 },
  telescope: { x: -0.95, y: 2.75, z: -5.7, yaw: -0.056, pitch: 0.176, fov: 11 },
};

interface Spot { id: string; label: string | (() => string); object: THREE.Object3D; act(point: THREE.Vector3): void }

export class Room {
  readonly audio = new RoomAudio();
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.05, 900);
  private walker = new Walker(this.camera);
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private grade!: ShaderPass;
  private sea!: Sea;
  private shared: RoomUniforms = {
    uNoise: { value: null }, uCaustic: { value: null }, uTime: { value: 0 },
    uLamp: { value: new THREE.Color() }, uOcean: { value: new THREE.Color() }, uMoon: { value: new THREE.Color() }, uPool: { value: new THREE.Color() },
    uEnvLamp: { value: null }, uEnvOcean: { value: null }, uEnvMoon: { value: null },
    uPoolLevel: { value: -0.09 }, uTerrazzo: { value: null }, uReflect: { value: null }, uReflectM: { value: new THREE.Matrix4() },
  };
  private pool: RoomUniforms = { uDrops: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -100, 0)) }, uStir: { value: 0 } };
  private dropAt = 0;
  private glass!: THREE.ShaderMaterial;
  private water!: THREE.Mesh;
  private stars!: THREE.ShaderMaterial;
  private globe!: THREE.ShaderMaterial;
  private glows: THREE.ShaderMaterial[] = [];
  private lever = new THREE.Group();
  private cap!: THREE.Mesh;
  private capMaterial!: THREE.ShaderMaterial;
  private moons: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; date: string; available: boolean; glow: number }[] = [];
  private spots: Spot[] = [];
  private mirrorTarget = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private mirrorCam = new THREE.PerspectiveCamera();
  private hideInMirror: THREE.Object3D[] = [];
  private ray = new THREE.Raycaster();
  private pointer = new THREE.Vector2(2, 2);
  private pointerPx = { x: 0, y: 0 };
  private drag: { x: number; y: number; moved: number; id: number } | null = null;
  private hovered: Spot | null = null;
  private raf = 0;
  private last = 0;
  private time = 0;
  private lampOn = true;
  private lamp = 0;
  private house = 1;
  private houseWant = 1;
  private charge = 0;
  private flicker = 1;
  private exposure = 1;
  private phase: Phase = "deep";
  private t = 0;
  private press = 0;
  private wet = 0;
  private foam = 0;
  private shake = 0;
  private calm = false;
  private scale = 1;
  private slow = 0;
  private frames = 0;
  private steady = 0;
  private patience = 5;
  private view: View = "walk";
  private intro = true;
  private off: (() => void)[] = [];
  private dead = false;

  constructor(private canvas: HTMLCanvasElement, private on: RoomEvents) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /* ------------------------------------------------------------ loading */

  async load(progress: (p: number) => void) {
    const manager = { done: 0, total: 9 };
    const step = <T,>(p: Promise<T>) => p.then((v) => { progress(++manager.done / manager.total); return v; });
    const images = new THREE.ImageBitmapLoader();
    images.setOptions({ colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const tex = async (file: string, aniso = 4, wrap = false) => {
      const t = new THREE.Texture(await images.loadAsync(`/room/${file}`) as unknown as HTMLImageElement);
      t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
      if (wrap) t.wrapS = THREE.RepeatWrapping;
      t.needsUpdate = true;
      return t;
    };
    const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const [room, seaModels, shellLamp, shellSky, furnLamp, furnSky, moon, light] = await Promise.all([
      step(gltf.loadAsync("/room/room.glb")), step(gltf.loadAsync("/room/sea.glb")),
      step(tex("shell_lamp.jpg")), step(tex("shell_sky.jpg")), step(tex("furn_lamp.jpg")), step(tex("furn_sky.jpg")), step(tex("moon.jpg", 8, true)),
      step(fetch("/room/light.json").then((r) => r.json() as Promise<Record<string, { lamp: number; sky: [number, number, number] }>>)),
      document.fonts.load('40px "Goudy Bookletter 1911"').catch(() => undefined),
    ]);
    if (this.dead) return;
    const s = this.shared;
    s.uNoise.value = noiseTexture(); s.uTerrazzo.value = terrazzoTexture(); s.uCaustic.value = causticTexture(this.renderer);
    const atlas = (lamp: THREE.Texture, sky: THREE.Texture, k: string): RoomUniforms => ({
      uLampMap: { value: lamp }, uSkyMap: { value: sky }, uLampScale: { value: light[k].lamp }, uSkyScale: { value: new THREE.Vector3(...light[k].sky) },
    });
    this.furnish(room.scene, { shell: atlas(shellLamp, shellSky, "shell"), furn: atlas(furnLamp, furnSky, "furn") }, moon);
    this.sea = buildSea(seaModels.scene, { uNoise: s.uNoise, uCaustic: s.uCaustic, uTime: s.uTime }, moon); this.hideInMirror.push(...this.sea.heavy);
    this.scene.add(this.sea.group);
    this.glaze();
    this.paintStars();
    this.fitControls();

    const size = new THREE.Vector2(16, 16);
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(size, 0.28, 0.62, 1.0);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uExposure: { value: 1 }, uTime: s.uTime, uAspect: { value: 1 } },
      vertexShader: "varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }",
      fragmentShader: /* glsl */ `varying vec2 u; uniform sampler2D tDiffuse; uniform float uExposure, uTime, uAspect;
        vec3 film(vec3 c){
          c = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * c;
          c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
          return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * c, 0., 1.);
        }
        void main(){
          vec3 c = texture2D(tDiffuse, u).rgb * uExposure;
          vec2 v = (u - .5) * vec2(mix(1., uAspect, .35), 1.); c *= 1. - .55 * smoothstep(.32, .95, length(v));
          c = film(c * 1.35);
          c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
          float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61., vec2(12.9898, 78.233))) * 43758.5453);
          gl_FragColor = vec4(c + (n - .5) * .02 * (1.1 - dot(c, vec3(.33))), 1.);
        }`,
    }));
    this.composer.addPass(this.grade);

    this.probes();
    this.resize();
    this.listen();
    this.mix(0);
    this.sea.update(0, 0);
    this.camera.position.set(0, 1.62, 4.3);
    await this.renderer.compileAsync(this.scene, this.camera).catch(() => undefined);
    if (this.dead) return;
    progress(1);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private furnish(root: THREE.Group, atlases: Record<string, RoomUniforms>, moonMap: THREE.Texture) {
    root.updateMatrixWorld(true);
    const chart = { texture: chartTexture(), x: -2.45, y: 1.95, w: 1.5, h: 1.05 }, notice = { texture: noticeTexture(), x: 2.75, y: 1.95, w: 0.78, h: 1.05 };
    const cache = new Map<string, THREE.ShaderMaterial>();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = (mesh.material as THREE.Material).name;
      let part: THREE.Object3D = mesh;
      while (part.parent && !["shell", "furn", "glow"].includes(part.name)) part = part.parent;
      if (part.name === "glow") {
        const m = new THREE.ShaderMaterial({
          uniforms: { uLamp: this.shared.uLamp, uOcean: this.shared.uOcean, uMoon: this.shared.uMoon },
          vertexShader: "varying vec3 n, v; void main(){ vec4 w = modelMatrix * vec4(position, 1.); n = normalize(mat3(modelMatrix) * normal); v = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
          fragmentShader: "varying vec3 n, v; uniform vec3 uLamp, uOcean, uMoon; void main(){ float f = abs(dot(normalize(n), normalize(v))); gl_FragColor = vec4(vec3(1., .66, .36) * uLamp * (1.3 + 2.6 * f) + (uOcean * .12 + uMoon * .06) * (.5 + .5 * n.y) + .01, 1.); }",
          side: THREE.DoubleSide,
        });
        mesh.material = m; this.glows.push(m);
        return;
      }
      const key = `${part.name}/${name}`;
      let mat = cache.get(key);
      if (!mat) {
        const def = name === "art_chart" ? { color: "#ffffff", rough: 0.35, map: chart } : name === "art_plan" ? { color: "#ffffff", rough: 0.35, map: notice } : SURFACES[name] ?? { color: "#cccccc" };
        mat = surface(this.shared, atlases[part.name] ?? atlases.furn, def);
        if (name === "poolglow") mat.uniforms.uEmit = this.shared.uPoolEmit = { value: 0 };
        cache.set(key, mat);
      }
      mesh.material = mat;
      if (name === "floor") { this.hideInMirror.push(mesh); mesh.renderOrder = 1; }
    });
    this.scene.add(root);

    // the moon lamp
    this.globe = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: moonMap }, uLamp: this.shared.uLamp, uOcean: this.shared.uOcean, uMoon: this.shared.uMoon, uPool: this.shared.uPool, uPhos: { value: 0 } },
      vertexShader: "varying vec3 n, v; varying vec2 u; void main(){ u = uv; vec4 w = modelMatrix * vec4(position, 1.); n = normalize(mat3(modelMatrix) * normal); v = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `varying vec3 n, v; varying vec2 u; uniform sampler2D uMap; uniform vec3 uLamp, uOcean, uMoon, uPool; uniform float uPhos;
        void main(){ vec3 t = texture2D(uMap, vec2(u.x, 1. - u.y)).rgb; t *= t; float f = max(dot(normalize(n), normalize(v)), 0.);
          vec3 c = t * vec3(1., .85, .64) * uLamp * (1.5 + 1.7 * f);
          c += t * (uOcean * .16 * (.6 + .4 * -n.z) + uMoon * .07 * (.7 - .3 * n.z) + uPool * .1 * max(-n.y, 0.)) + t * uPhos * vec3(.1, .22, .2);
          gl_FragColor = vec4(c, 1.); }`,
    });
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.52, 64, 48), this.globe);
    globe.position.set(0, 3.5, -0.4); globe.rotation.y = 0.4;
    this.scene.add(globe);

    // water in the moon pool
    this.water = new THREE.Mesh(new THREE.CircleGeometry(1.42, 96).rotateX(-Math.PI / 2), poolWater(this.shared, { ...this.pool }));
    this.water.position.set(0, -0.09, -0.4); this.water.renderOrder = 10;
    this.scene.add(this.water); this.hideInMirror.push(this.water);

    // the switch
    const brass = surface(this.shared, null, SURFACES.brass);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.05, 6, 14).rotateZ(Math.PI / 2).translate(-0.032, 0, 0), brass);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 20, 14).translate(-0.066, 0, 0), brass);
    this.lever.add(arm, tip); this.lever.position.set(4.176, 1.42, 2.2);
    this.scene.add(this.lever);

    // the button
    const prof = [[0, 0.062], [0.03, 0.0605], [0.056, 0.054], [0.074, 0.043], [0.083, 0.029], [0.084, 0.018], [0.079, 0.01], [0.074, 0.004], [0.074, -0.02]].map(([x, y]) => new THREE.Vector2(x, y)).reverse();
    this.capMaterial = surface(this.shared, null, { color: "#d4121a", rough: 0.13, spec: 1.3 });
    this.cap = new THREE.Mesh(new THREE.LatheGeometry(prof, 64), this.capMaterial);
    this.cap.position.set(2.2, 1.036, -3.15);
    this.scene.add(this.cap);

    // lettering
    const sign = (tex: THREE.Texture, w: number, h: number, base?: string) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.ShaderMaterial({
        transparent: !base, uniforms: { ...this.shared, uMap: { value: tex }, uBase: { value: new THREE.Color(base ?? "#000") } },
        vertexShader: "varying vec2 u; varying vec3 n; void main(){ u = uv; n = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: `varying vec2 u; varying vec3 n; uniform sampler2D uMap; uniform vec3 uBase, uLamp, uOcean, uMoon; uniform samplerCube uEnvLamp, uEnvOcean, uEnvMoon;
          void main(){ vec4 t = texture2D(uMap, u); vec3 i = textureLod(uEnvLamp, n, 5.).rgb * uLamp + textureLod(uEnvOcean, n, 5.).rgb * uOcean + textureLod(uEnvMoon, n, 5.).rgb * uMoon;
            gl_FragColor = vec4(mix(uBase, t.rgb, ${base ? "t.a" : "1."}) * i * ${base ? "1." : "2.4"}, ${base ? "1." : "t.a"}); }`,
      }));
      m.renderOrder = 2;
      this.scene.add(m);
      return m;
    };
    const plaque = sign(letteringTexture([{ text: "Low Tide", size: 108 }, { text: "PRESS ONCE. THE OCEAN IS PATIENT.", size: 25, gap: 14, spacing: 3 }], 640, 260, "#8c1f28"), 0.27, 0.11, "#f3e8d8");
    plaque.position.set(2.2, 0.83, -2.978); plaque.rotation.x = -0.12;
    const title = sign(letteringTexture([{ text: "The Fortnight", size: 116 }, { text: "a lit moon is a free night", size: 54, gap: 6 }], 1024, 280, "#f0cfae"), 1.05, 0.287);
    title.position.set(4.936, 1.6, -0.2); title.rotation.y = -Math.PI / 2;

    // fourteen porcelain moons, one for each of the coming nights
    const g = new THREE.SphereGeometry(0.074, 32, 24);
    for (let i = 0; i < 14; i++) {
      const a = Math.PI * (0.035 + 0.93 * (i / 13));
      const mat = new THREE.ShaderMaterial({
        uniforms: { ...this.shared, uMap: { value: moonMap }, uPhase: { value: 0 }, uOnM: { value: 0 }, uHover: { value: 0 } },
        vertexShader: "varying vec3 n; varying vec2 u; void main(){ u = uv; n = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: `varying vec3 n; varying vec2 u; uniform sampler2D uMap; uniform float uPhase, uOnM, uHover; uniform vec3 uLamp, uOcean, uMoon; uniform samplerCube uEnvLamp, uEnvOcean, uEnvMoon;
          void main(){ vec3 t = texture2D(uMap, vec2(u.x * .5 + .1, 1. - u.y)).rgb; t *= t; vec3 N = normalize(n), W = vec3(-1., 0., 0.);
            float a = uPhase * 6.28318; vec3 L = vec3(cos(a), 0., sin(a)); float lit = smoothstep(-.06, .12, dot(N, L));
            vec3 i = textureLod(uEnvLamp, W, 5.).rgb * uLamp + textureLod(uEnvOcean, W, 5.).rgb * uOcean + textureLod(uEnvMoon, W, 5.).rgb * uMoon;
            vec3 c = t * i * mix(.22, .9, uOnM); c += t * uOnM * vec3(1., .86, .6) * (lit * 2.1 + .1) * (1. + uHover * .7); c += (1. - uOnM) * uHover * t * .12;
            gl_FragColor = vec4(c, 1.); }`,
      });
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(4.185, 1.25 + 1.13 * Math.sin(a), -0.2 - 1.44 * Math.cos(a)); mesh.scale.x = 0.55;
      this.scene.add(mesh);
      this.moons.push({ mesh, mat, date: "", available: false, glow: 0 });
    }
    this.moons.forEach((m, i) => this.spot(`moon${i}`, () => {
      const d = m.date ? new Date(`${m.date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "";
      return `${d}: ${m.available ? "free" : "taken"}`;
    }, m.mesh, () => { if (m.date) this.on.night(m.date); }));
  }

  private glaze() {
    this.glass = windowGlass(this.shared, { uW: this.sea.uniforms.uW, uSea: this.sea.uniforms.uSea });
    const pane = new THREE.Mesh(new THREE.CircleGeometry(WINDOW.r, 64), this.glass);
    pane.position.set(0, WINDOW.y, GLASS_Z + 0.05); pane.renderOrder = 9;
    this.scene.add(pane);
  }

  /** The vault carries the constellations that swim: Whale, Fishes, Water-bearer, Sea-goat, Dolphin. */
  private paintStars() {
    const S: [number, number, number][][] = [
      [[45.6, 4.1, 2.5], [40.8, 3.2, 3.5], [38.9, 0.3, 4], [34.8, -3, 3], [27.9, -10.3, 3.7], [21, -8.2, 3.6], [17.1, -10.2, 3.4], [10.9, -18, 2], [4.9, -8.8, 3.6], [26, -15.9, 3.5], [40.8, 3.2, 3.5], [44.9, 8.9, 4.7], [39.9, 10.1, 4.3], [37, 8.5, 4.3], [40.8, 3.2, 3.5]],
      [[18.4, 24.6, 4.7], [17.9, 30.1, 4.5], [19.9, 27.3, 4.6], [18.4, 24.6, 4.7], [22.9, 15.3, 3.6], [26.3, 9.2, 4.3], [30.5, 2.8, 3.8], [25.4, 5.5, 4.4], [15.7, 7.9, 4.3], [12.2, 7.6, 4.4], [359.8, 6.9, 4], [355, 5.6, 4.1], [351.9, 6.4, 4.3], [349.3, 3.3, 3.7], [351.7, 1.3, 4.9], [355.5, 1.8, 4.5], [355, 5.6, 4.1]],
      [[311.9, -9.5, 3.8], [322.9, -5.6, 2.9], [331.4, -0.3, 2.9], [335.4, -1.4, 3.8], [337.2, 0, 3.6], [338.8, -0.1, 4], [343.2, -7.6, 3.7], [343.7, -15.8, 3.3], [347.4, -21.2, 3.7]],
      [[304.5, -12.5, 3.6], [305.3, -14.8, 3.1], [311.5, -25.3, 4.1], [312.9, -26.9, 4.1], [321.7, -22.4, 3.8], [326.8, -16.1, 2.8], [325, -16.7, 3.7], [316.5, -17.2, 4.1], [305.3, -14.8, 3.1]],
      [[308.3, 11.3, 4], [309.4, 14.6, 3.6], [309.9, 15.9, 3.8], [311.7, 16.1, 4.3], [310.9, 15.1, 4.4], [309.4, 14.6, 3.6]],
    ];
    const put = (ra: number, dec: number, v: THREE.Vector3) => {
      const r = ((ra + 180) % 360) - 180, along = (r - 1) / 105, across = (dec - 2) / 62;   // roughly centred on the whale's tail
      const th = Math.PI / 2 + across * 2.05;
      return v.set(-4.16 * Math.cos(th), 2.7 + 2.07 * Math.sin(th), 0.2 + along * 8.6);
    };
    const p: number[] = [], s: number[] = [], l: number[] = [], v = new THREE.Vector3(), w = new THREE.Vector3();
    for (const c of S) c.forEach(([ra, dec, mag], i) => {
      put(ra, dec, v); p.push(...v.toArray()); s.push(1.25 - (mag - 2) * 0.22);
      if (i) { put(c[i - 1][0], c[i - 1][1], w); for (let k = 0; k < 6; k++) { const a = w.clone().lerp(v, 0.06 + (k / 6) * 0.88), b = w.clone().lerp(v, 0.06 + ((k + 1) / 6) * 0.88); for (const q of [a, b]) { const y = Math.sqrt(Math.max(0, 1 - (q.x / 4.16) ** 2)); l.push(q.x, 2.7 + 2.07 * y, q.z); } } }
    });
    let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 620; i++) { const th = 0.12 + rnd() * (Math.PI - 0.24); p.push(4.16 * Math.cos(th), 2.7 + 2.07 * Math.sin(th), -4.9 + rnd() * 9.8); s.push(0.14 + 0.36 * rnd() ** 3); }
    this.stars = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: this.shared.uTime, uGlow: { value: 0 }, uPx: { value: 800 } },
      vertexShader: "attribute float aS; uniform float uPx, uTime; varying float vS; void main(){ vS = aS * (.88 + .12 * sin(uTime * .8 + position.x * 40. + position.z * 23.)); vec4 v = viewMatrix * vec4(position, 1.); gl_PointSize = max(2., (.05 + .055 * aS) * uPx * projectionMatrix[1][1] / -v.z); gl_Position = projectionMatrix * v; }",
      fragmentShader: "varying float vS; uniform float uGlow; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = smoothstep(.42, .16, d) + .28 * pow(max(0., 1. - d), 2.2); gl_FragColor = vec4(vec3(.5, 1., .82) * a * vS * uGlow, 1.); }",
    });
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("aS", new THREE.Float32BufferAttribute(s, 1));
    const pts = new THREE.Points(g, this.stars); pts.renderOrder = 8;
    const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(l, 3));
    const lines = new THREE.LineSegments(lg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uGlow: this.stars.uniforms.uGlow }, vertexShader: "void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }", fragmentShader: "uniform float uGlow; void main(){ gl_FragColor = vec4(vec3(.3, .75, .62) * uGlow * .3, 1.); }" }));
    lines.renderOrder = 8;
    this.scene.add(pts, lines);
  }

  /** One reflection probe per light group, blended in the shader like the baked light. */
  private probes() {
    const s = this.shared, pm = new THREE.PMREMGenerator(this.renderer);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.95, 48), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    disc.position.set(0, WINDOW.y, GLASS_Z + 0.06); this.scene.add(disc);
    this.sea.group.visible = false;
    const zero = () => { for (const k of ["uLamp", "uOcean", "uMoon", "uPool"]) (s[k].value as THREE.Color).setRGB(0, 0, 0); };
    const shot = (key: string, sky: number) => {
      zero(); (s[key].value as THREE.Color).setRGB(1, 1, 1);
      (disc.material as THREE.MeshBasicMaterial).color.setScalar(sky);
      return pm.fromScene(this.scene, 0, 0.1, 60, { size: 256, position: new THREE.Vector3(0, 1.75, 0.6) }).texture;
    };
    this.pane(false);
    const maps = [shot("uLamp", 0), shot("uOcean", 1.6), shot("uMoon", 0.3)];
    [s.uEnvLamp.value, s.uEnvOcean.value, s.uEnvMoon.value] = maps;
    this.pane(true);
    this.scene.remove(disc); disc.geometry.dispose();
    this.sea.group.visible = true;
  }
  private pane(v: boolean) { this.scene.traverse((o) => { if ((o as THREE.Mesh).material === this.glass) o.visible = v; }); this.water.visible = v; }

  /* ------------------------------------------------------------ interaction */

  private spot(id: string, label: Spot["label"], object: THREE.Object3D, act: Spot["act"]) { object.userData.spot = id; this.spots.push({ id, label, object, act }); }

  private fitControls() {
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    const zone = (id: string, label: Spot["label"], x: number, y: number, z: number, sx: number, sy: number, sz: number, act: Spot["act"]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), hidden); m.position.set(x, y, z); m.updateMatrixWorld();
      this.scene.add(m); this.spot(id, label, m, act);
    };
    zone("switch", () => (this.lampOn ? "Light off" : "Light on"), 4.12, 1.42, 2.2, 0.2, 0.34, 0.3, () => this.toggleLight());
    zone("button", () => (this.phase === "low" ? "Call the ocean back" : this.phase === "deep" ? "Press it" : "Patience"), 2.2, 1.05, -3.15, 0.34, 0.24, 0.34, () => this.pressButton());
    zone("telescope", "Look through the telescope", -2, 1.2, -3.3, 0.7, 1.3, 0.9, () => this.go("telescope"));
    zone("ledger", "Tide table: book this room", 4.3, 0.95, -0.2, 0.8, 0.5, 1.3, () => this.go("desk"));
    zone("conch", "Hold the shell to your ear", 4.2, 0.92, 0.54, 0.34, 0.34, 0.34, () => { this.audio.shell(); this.on.say("Traffic. Quite a lot of it."); });
    zone("bed", "Lie down", -4.5, 0.75, 0.55, 2.4, 1.3, 1.95, () => this.go("bed"));
    zone("window", "Sit in the window", 0, 1.05, -5.35, 2.3, 1.0, 0.8, () => this.go("window"));
    zone("radio", "Radio", -1.95, 0.87, 4.64, 0.46, 0.3, 0.26, () => { this.on.say(this.audio.toggleRadio() ? "One station. It has always been this song." : "Off."); });
    zone("door", "The corridor", 0, 1.15, 5.15, 1.1, 2.3, 0.3, () => { this.audio.button(); this.on.say("Room service left a note: “Knocked. Nobody could hear it. Water.”"); });
    zone("boots", "Somebody's boots", 1.6, 0.35, 4.55, 0.95, 0.75, 0.4, () => { this.on.say("Lost property. The owner went out for a walk at low tide."); });
  }

  /** Baked objects are one big mesh, so walls are tested as simple planes. */
  private pick(): { spot: Spot | null; floor: THREE.Vector3 | null; pool: THREE.Vector3 | null } {
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.ray.intersectObjects(this.spots.map((s) => s.object), false)[0];
    const { origin: o, direction: d } = this.ray.ray;
    let floor: THREE.Vector3 | null = null, pool: THREE.Vector3 | null = null;
    if (d.y < -0.02) {
      const p = o.clone().addScaledVector(d, -o.y / d.y);
      if (!hit || hit.distance > p.distanceTo(o)) {
        if (Math.hypot(p.x, p.z + 0.4) < 1.45) pool = p;
        else if (Math.abs(p.x) < 4.15 && Math.abs(p.z) < 4.95) floor = p;
      }
    }
    return { spot: hit && !floor && !pool ? this.spots.find((s) => s.object === hit.object)! : null, floor, pool };
  }

  private listen() {
    const c = this.canvas, on = <K extends keyof HTMLElementEventMap>(t: EventTarget, k: K | string, f: (e: never) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.off.push(() => t.removeEventListener(k, f as EventListener, o)); };
    const aim = (e: PointerEvent) => { const r = c.getBoundingClientRect(); this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2); this.pointerPx = { x: e.clientX, y: e.clientY }; };
    on(c, "pointerdown", (e: PointerEvent) => { if (this.intro || e.button > 0) return; aim(e); this.drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId }; try { c.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } });
    on(c, "pointermove", (e: PointerEvent) => {
      aim(e);
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; d.moved += Math.abs(dx) + Math.abs(dy);
      if (d.moved > 5) this.walker.look(dx, dy);
    });
    on(c, "pointerup", (e: PointerEvent) => {
      const d = this.drag; this.drag = null;
      if (!d || d.moved > 5) return;
      aim(e);
      const { spot, floor, pool } = this.pick();
      if (spot) spot.act(new THREE.Vector3());
      else if (pool) this.touch(pool);
      else if (floor) { if (this.walker.seated) this.leave(); else this.walker.walkTo(floor.x, floor.z); }
    });
    on(c, "pointercancel", () => { this.drag = null; });
    on(c, "pointerleave", () => { this.pointer.set(2, 2); });
    on(window, "blur", () => this.walker.release());
    on(window, "resize", () => this.resize());
    on(c, "webglcontextlost", (e: Event) => { e.preventDefault(); cancelAnimationFrame(this.raf); this.on.lost(); });
    const typing = () => { const a = document.activeElement; return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement; };
    on(window, "keydown", (e: KeyboardEvent) => {
      if (this.intro || typing() || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "Escape" && this.walker.seated) { this.leave(); return; }
      if (this.walker.key(e, true) && e.code.startsWith("Arrow")) e.preventDefault();
    });
    on(window, "keyup", (e: KeyboardEvent) => this.walker.key(e, false));
    this.walker.onStep = () => this.audio.step();
    this.walker.onLeave = () => { this.view = "walk"; this.on.view("walk"); };
  }

  private touch(p: THREE.Vector3) {
    const d = (this.pool.uDrops.value as THREE.Vector4[])[this.dropAt++ % 4];
    d.set(p.x, p.z, this.time, 1);
    this.audio.drip();
  }

  /* ------------------------------------------------------------ things guests can do */

  enter() {
    if (!this.intro) return;
    this.intro = false;
    this.audio.start();
    this.walker.yaw = Math.atan2(Math.sin(this.walker.yaw), Math.cos(this.walker.yaw));
    this.walker.flyTo({ x: 0, y: 1.62, z: 3.75, yaw: 0, pitch: 0.0 }, this.calm ? 0.01 : 2, false, () => { this.walker.enabled = true; });
  }

  go(view: View) {
    if (view === "walk") return this.leave();
    this.audio.start();
    if (this.intro) this.enter();
    this.view = view; this.on.view(view);
    this.walker.enabled = true;
    if (view === "desk") this.audio.page();
    this.walker.flyTo(POSES[view], this.calm ? 0.01 : view === "telescope" ? 1.4 : 1.7);
  }

  leave() { this.walker.stand(); }

  toggleLight() {
    this.audio.start();
    this.lampOn = !this.lampOn;
    this.houseWant = 1;
    this.charge = this.lampOn ? this.charge : 1;
    this.audio.switch(this.lampOn);
    this.on.light(this.lampOn);
  }

  pressButton() {
    this.audio.start();
    this.press = 1;
    this.audio.button();
    if (this.phase === "deep") {
      this.set("falling");
      this.houseWant = 0.05;
      this.audio.drain(FALL - 1.5);
      this.sea.callWhale(FALL + 13);
      this.on.say("Somewhere below, a plug is pulled.");
    } else if (this.phase === "low" && this.t > 2) this.comeBack();
  }

  private comeBack() { this.set("returning"); this.audio.surge(APPROACH); this.on.say("Here it comes."); }
  private set(p: Phase) { this.phase = p; this.t = 0; this.on.phase(p); }

  setNights(nights: Night[]) {
    nights.slice(0, 14).forEach((n, i) => { const m = this.moons[i]; m.date = n.date; m.available = n.available; m.mat.uniforms.uPhase.value = moonPhase(n.date); });
  }

  setMuted(m: boolean) { this.audio.setMuted(m); }

  /* ------------------------------------------------------------ every frame */

  private tide(dt: number) {
    const u = this.sea.uniforms;
    this.t += dt;
    let w = u.uW.value as number;
    if (this.phase === "falling") {
      const k = clamp01((this.t - 0.7) / (FALL - 0.7));
      w = 63.5 * (1 - k) ** 2.25 - 3.5;
      this.shake = Math.max(this.shake, 0.22 * smooth(0, 1.5, this.t) * (1 - smooth(FALL * 0.6, FALL, this.t)));
      this.flicker = this.t < 1.6 && Math.sin(this.t * 41) * Math.sin(this.t * 17) > 0.25 ? 0.25 : 1;
      if (this.t > FALL) { this.set("low"); this.audio.playMelody(); this.on.say("Low tide. Back in a minute, probably."); }
    } else if (this.phase === "low") {
      w = -3.5;
      if (this.t > LOW) this.comeBack();
    } else if (this.phase === "returning") {
      if (this.t < APPROACH) {
        const k = this.t / APPROACH;
        this.sea.setFront(-210 + (210 + GLASS_Z + 1.5) * k ** 1.7, 15.5);
        this.shake = Math.max(this.shake, 0.3 * k * k);
        if (this.t + dt >= APPROACH) { this.audio.crash(); this.foam = 1; this.shake = 1.4; this.sea.burst(); this.sea.setFront(null, 0); this.houseWant = 1; w = 5; }
      } else {
        const k = clamp01((this.t - APPROACH) / RISE);
        w = 5 + (DEEP - 5) * k * k;
        if (k >= 1) { this.set("deep"); this.on.say("As if nothing had happened."); }
      }
    } else w = DEEP;
    u.uW.value = w;
  }

  /** Works out how strong each light is right now. */
  private mix(dt: number) {
    const s = this.shared, u = this.sea.uniforms, w = u.uW.value as number;
    const out = 1 - smooth(-0.5, 4.6, w);                     // how much of the window is above the water
    this.house = damp(this.house, this.houseWant, 1.6, dt);
    this.lamp = damp(this.lamp, (this.lampOn ? 1 : 0) * this.house * this.flicker, this.lampOn ? 9 : 14, dt || 1);
    const near = Math.exp(-Math.max(w, 0) / 11);
    const sea = 1 + 1.7 * near;
    u.uSea.value = sea; u.uAir.value = smooth(14, 0, w) ; u.uSpill.value = this.lamp * 1.0;
    (s.uLamp.value as THREE.Color).setRGB(1, 1, 1).multiplyScalar(this.lamp * 1.18);
    (s.uOcean.value as THREE.Color).setRGB(0.05, 0.27, 0.46).multiplyScalar(sea * (1 - out) * 1.25);
    (s.uMoon.value as THREE.Color).setRGB(0.6, 0.75, 1.0).multiplyScalar(out * 0.42);
    const pool = 0.55 + 0.5 * (1 - this.lamp);
    (s.uPool.value as THREE.Color).setRGB(0.05, 0.62, 0.6).multiplyScalar(pool * (1 - 0.72 * out) * this.flicker);
    if (s.uPoolEmit) s.uPoolEmit.value = pool * 0.5;
    this.charge = damp(this.charge, this.lamp > 0.4 ? 0.35 : 0.72, this.lamp > 0.4 ? 0.5 : 0.05, dt);
    this.stars.uniforms.uGlow.value = this.charge * (1 - smooth(0.02, 0.5, this.lamp)) * 0.95 + 0.02;
    this.globe.uniforms.uPhos.value = this.charge * (1 - smooth(0.02, 0.4, this.lamp));
    this.exposure = damp(this.exposure, 1.0 + (0.95 + 0.75 * out) * (1 - this.lamp), 1.4, dt);
    // the pool follows the sea, as it should
    const level = -0.09 - 0.98 * smooth(3.4, -2.6, w);
    s.uPoolLevel.value = level; this.water.position.y = level;
    this.pool.uStir.value = damp(this.pool.uStir.value as number, this.phase === "falling" || (this.phase === "returning" && this.t > APPROACH) ? 1 : 0, 1.5, dt);
    this.wet = this.phase === "low" || (this.phase === "falling" && w < 4.4) ? Math.max(0.22, (this.wet || 1) - dt * 0.028) : damp(this.wet, 0, 3, dt);
    this.foam = Math.max(0, this.foam - dt * 0.36);
    this.glass.uniforms.uWet.value = this.wet; this.glass.uniforms.uFoam.value = this.foam;
    this.audio.setSea(smooth(-2, 9, w));
  }

  private frame = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(raw, 0.05);
    this.time += dt; this.shared.uTime.value = this.time;
    this.renderer.info.reset();

    this.tide(dt); this.mix(dt); this.sea.update(dt, this.time);
    if (this.intro) { const a = this.time * 0.09; this.walker.yaw = this.calm ? 0 : Math.sin(a) * 0.1; this.walker.pitch = 0.035; }
    this.walker.update(dt);
    this.shake = damp(this.shake, 0, 2.6, dt);
    if (this.shake > 0.004 && !this.calm) {
      const k = this.shake * 0.012 * (this.view === "telescope" ? 0.2 : 1), t = this.time;
      this.camera.position.x += Math.sin(t * 31) * k; this.camera.position.y += Math.sin(t * 37 + 1) * k; this.camera.rotation.z += Math.sin(t * 27) * k * 0.4;
    }
    this.camera.updateMatrixWorld();

    this.press = Math.max(0, this.press - dt * 3.2);
    this.cap.position.y = 1.036 - 0.026 * smooth(0, 0.35, this.press);
    this.capMaterial.uniforms.uEmit.value = (this.phase === "deep" || this.phase === "low" ? 0.42 + 0.22 * Math.sin(this.time * 2.1) : 0.06) + this.press * 1.4;
    this.lever.rotation.z = damp(this.lever.rotation.z, this.lampOn ? -0.55 : 0.55, 26, dt);
    const id = this.hovered?.id;
    this.moons.forEach((m, i) => { m.glow = damp(m.glow, m.available ? 1 : 0, 4, dt); m.mat.uniforms.uOnM.value = m.glow; m.mat.uniforms.uHover.value = damp(m.mat.uniforms.uHover.value, id === `moon${i}` ? 1 : 0, 12, dt); });

    this.hover();
    this.mirror();
    this.grade.uniforms.uExposure.value = this.exposure;
    this.composer.render(dt);
    this.adapt(raw);
  };

  private hover() {
    if (this.intro || this.drag?.moved && this.drag.moved > 5) { if (this.hovered) { this.hovered = null; this.on.hover(null, 0, 0); } this.canvas.style.cursor = this.drag ? "grabbing" : "default"; return; }
    const { spot, floor, pool } = this.pointer.x > 1.5 ? { spot: null, floor: null, pool: null } : this.pick();
    const show = spot && !(this.view === "telescope" && spot.id !== "x") ? spot : null;
    this.hovered = show;
    this.on.hover(show ? (typeof show.label === "string" ? show.label : show.label()) : null, this.pointerPx.x, this.pointerPx.y);
    this.canvas.style.cursor = show || pool ? "pointer" : floor && !this.walker.seated ? "pointer" : "grab";
  }

  /** A mirrored view of the room for the polished floor and the pool. */
  private mirror() {
    const c = this.camera, m = this.mirrorCam;
    if (this.view === "telescope" || c.position.y < 0.05) return;
    m.copy(c, false);
    m.matrixAutoUpdate = false;
    const flip = new THREE.Matrix4().makeScale(1, -1, 1);
    // Flip twice: once in the world, once in the camera, so that triangles keep their winding.
    m.matrix.copy(flip).multiply(c.matrixWorld).multiply(flip);
    m.matrixWorld.copy(m.matrix); m.matrixWorldInverse.copy(m.matrix).invert();
    m.projectionMatrix.copy(c.projectionMatrix);
    const tm = this.shared.uReflectM.value as THREE.Matrix4;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // Clip everything below the floor.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.003).applyMatrix4(m.matrixWorldInverse), q = new THREE.Vector4();
    const cp = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), e = m.projectionMatrix.elements;
    q.set((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    cp.multiplyScalar(2 / cp.dot(q));
    e[2] = cp.x; e[6] = cp.y; e[10] = cp.z + 1; e[14] = cp.w;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    this.hideInMirror.forEach((o) => { o.visible = false; });
    this.renderer.setRenderTarget(this.mirrorTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, m);
    this.renderer.setRenderTarget(null);
    this.hideInMirror.forEach((o) => { o.visible = true; });
    this.shared.uReflect.value = this.mirrorTarget.texture;
  }

  /** Trades resolution for a steady frame rate on slower machines, and takes it back after a passing hiccup. */
  private adapt(raw: number) {
    if (raw > 0.25 || document.hidden) return;
    this.frames++;
    this.slow += raw;
    if (this.frames < 50) return;
    const avg = this.slow / this.frames;
    this.frames = 0; this.slow = 0;
    if (avg > 0.0205) {
      // If we only just sharpened the picture, it was too much: wait longer before the next try.
      if (this.steady < 0) this.patience = Math.min(this.patience * 2, 80);
      this.steady = 0;
      if (this.scale > 0.45) { this.scale *= 0.84; this.resize(); }
    } else if (this.scale < 1 && ++this.steady >= this.patience) {
      this.scale = Math.min(1, this.scale / 0.84); this.steady = -4; this.resize();
    }
  }

  private resize() {
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    const cap = Math.min(window.devicePixelRatio || 1, Math.sqrt(3_900_000 / (w * h)));
    const pr = Math.max(0.6, cap * this.scale);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.bloom.setSize((w * pr) / 2, (h * pr) / 2);
    this.mirrorTarget.setSize(Math.round((w * pr) / 2), Math.round((h * pr) / 2));
    this.stars.uniforms.uPx.value = (h * pr) / 2;
    this.grade.uniforms.uAspect.value = w / h;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** For tests and the curious: `window.__room`. */
  debug() {
    return { phase: this.phase, t: this.t, view: this.view, lampOn: this.lampOn, scale: this.scale, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, time: this.time, whale: this.sea?.whaleDistance(), pos: this.walker.pos.toArray(), yaw: this.walker.yaw };
  }
  look(p: Partial<Pose>) { Object.assign(this.walker.pos, { x: p.x ?? this.walker.pos.x, y: p.y ?? this.walker.pos.y, z: p.z ?? this.walker.pos.z }); this.walker.yaw = p.yaw ?? this.walker.yaw; this.walker.pitch = p.pitch ?? this.walker.pitch; }
  skip(seconds: number) { for (let i = 0; i < seconds * 30; i++) { this.time += 1 / 30; this.tide(1 / 30); this.mix(1 / 30); this.sea.update(1 / 30, this.time); } this.shared.uTime.value = this.time; }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.off.forEach((f) => f());
    this.audio.dispose();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach((x) => x.dispose()); });
    this.composer?.dispose(); this.mirrorTarget.dispose(); this.renderer.dispose();
  }
}

void NOISE;
