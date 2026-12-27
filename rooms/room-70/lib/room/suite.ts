import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { Artwork } from "./canvases";
import { ask, insist } from "./insist";
import { MaterialLibrary, suiteLight, type Lightmaps, type SuiteLight } from "./materials";
import { NightBoard } from "./nightBoard";
import { clearMaterial, glowMaterial, needleMaterial, numberPanes, paneMaterial } from "./suiteEffects";

/** Something that is not screwed down. */
export interface LooseThing {
  name: string;
  object: THREE.Group;
  home: THREE.Vector3;
  heavy: boolean;
}

interface MeshInfo {
  node: string;
  atlas: string;
  mat: string;
  loose?: number;
  pivot?: [number, number, number];
}

const ENV_SIZE = 256;
const ENV_MAX_LOD = Math.log2(ENV_SIZE);
const WARM = "#ffca8a";

/** The hotel room itself: model, baked light, materials and moving parts. */
export class Suite {
  readonly group = new THREE.Group();
  readonly nodes = new Map<string, THREE.Group>();
  readonly loose: LooseThing[] = [];
  readonly board: NightBoard;
  readonly art: Artwork;
  readonly light: SuiteLight;
  /** Glow of the Night Board and of the red button, 0..1+. */
  readonly boardGlow = { value: 1 };
  readonly buttonGlow = { value: 1 };

  private envLit: THREE.WebGLRenderTarget | null = null;
  private envDark: THREE.WebGLRenderTarget | null = null;
  private envOut: THREE.WebGLRenderTarget | null = null;
  private disposables: { dispose(): void }[] = [];
  private lib!: MaterialLibrary;

  private constructor(private renderer: THREE.WebGLRenderer) {
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.light = suiteLight();
    this.art = new Artwork(anisotropy);
    this.board = new NightBoard(anisotropy);
  }

  static async load(opts: { renderer: THREE.WebGLRenderer; base: string; onProgress?(f: number): void }) {
    const suite = new Suite(opts.renderer);
    await suite.init(opts.base, opts.onProgress);
    return suite;
  }

  private async init(base: string, onProgress?: (f: number) => void) {
    const pictures = new THREE.ImageLoader();
    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const pending: Promise<unknown>[] = [];
    let done = 0;
    const track = <T>(p: Promise<T>) => {
      pending.push(p.then(() => onProgress?.(++done / Math.max(pending.length, 12))));
      return p;
    };
    const texture = (url: string, srgb: boolean) => {
      const t = new THREE.Texture();
      track(insist(() => pictures.loadAsync(url)).then((picture) => {
        t.image = picture;
        t.needsUpdate = true;
      }));
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.flipY = false;
      return t;
    };

    const meta = track(insist(() => ask(`${base}room.json`).then((r) => r.json()))) as Promise<{ lightmaps: Record<string, number> }>;
    const gltf = track(insist(() => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${base}room.glb`)));
    const scales = (await meta).lightmaps;
    const lightmaps = (atlas: string): Lightmaps => {
      const t = (g: string) => {
        const x = texture(`${base}room_lm_${atlas}_${g}.webp`, true);
        x.generateMipmaps = false;
        x.minFilter = THREE.LinearFilter;
        this.disposables.push(x);
        return x;
      };
      return { lamps: t("lamps"), night: t("night"), fire: t("fire"), scale: new THREE.Vector3(scales[`${atlas}_lamps`], scales[`${atlas}_night`], scales[`${atlas}_fire`]) };
    };
    const atlases: Record<string, Lightmaps> = { A: lightmaps("A"), B: lightmaps("B") };

    const lib = (this.lib = new MaterialLibrary(
      this.light,
      (name, srgb) => {
        const t = texture(`${base}tex/${name}.webp`, srgb);
        t.anisotropy = anisotropy;
        return t;
      },
      this.art.get,
      ENV_MAX_LOD,
    ));
    const frost = texture(`${base}tex/frost.webp`, false);
    const L = this.light;
    const special: Record<string, () => THREE.Material> = {
      glass: () => paneMaterial(L, frost, ENV_MAX_LOD),
      clear_glass: () => clearMaterial(L, new THREE.Vector3(0.9, 0.95, 1), 0.02),
      champagne: () => clearMaterial(L, new THREE.Vector3(1, 0.5, 0.05), 0.5),
      globe_light: () => glowMaterial(WARM, 7, L.uLamps, 0.09, "globe"),
      bulb: () => glowMaterial(WARM, 16, L.uLamps, 0.02),
      shade: () => glowMaterial("#ffc27a", 1.9, L.uLamps, 0.15, "shade"),
      glass_green: () => this.greenShade(),
      night_panes: () => this.panes(),
      ember: () => glowMaterial("#ff5a14", 5, L.uFire, 0, "ember", L.uTime),
      flame: () => glowMaterial("#ffb35a", 22, L.uFire, 0, "flame", L.uTime),
      fairy: () => glowMaterial("#ffc070", 9, L.uFire, 0),
      fir_needles: () => needleMaterial(L),
      signal_red: () => this.redButton(),
    };
    const made = new Map<string, THREE.Material>();

    const root = (await gltf).scene;
    root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const info = mesh.userData as MeshInfo;
      const sway = mesh.name.includes("sway");
      const g = mesh.geometry;
      const lm = g.getAttribute("uv1");
      if (lm) {
        g.setAttribute("lightmapUv", lm);
        g.deleteAttribute("uv1");
      }
      if (special[info.mat]) {
        if (!made.has(info.mat)) {
          const m = special[info.mat]();
          made.set(info.mat, m);
          this.disposables.push(m);
        }
        mesh.material = made.get(info.mat)!;
        if (info.mat === "glass") numberPanes(g);
        if (mesh.material.transparent) mesh.renderOrder = info.mat === "glass" ? 20 : 21;
      } else mesh.material = lib.get(info.mat, lm ? (atlases[info.atlas] ?? null) : null, sway);
      // Quantised meshes carry a scale and offset; bake it into a parent at the real pivot.
      const world = mesh.matrixWorld.clone();
      mesh.removeFromParent();
      let parent = this.group;
      if (info.node) {
        let node = this.nodes.get(info.node);
        if (!node) {
          node = new THREE.Group();
          node.name = info.node;
          node.position.set(...info.pivot!);
          this.nodes.set(info.node, node);
          this.group.add(node);
          if (info.loose) this.loose.push({ name: info.node, object: node, home: node.position.clone(), heavy: info.loose === 2 });
        }
        parent = node;
        world.premultiply(new THREE.Matrix4().makeTranslation(-node.position.x, -node.position.y, -node.position.z));
      }
      world.decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      parent.add(mesh);
      this.disposables.push(g);
    }
    // the mouth of the gramophone glows a little deeper inside; everything static can skip matrix updates
    this.group.traverse((o) => {
      if (o !== this.group && !this.nodes.has(o.name)) o.matrixAutoUpdate = false;
    });
    // they move together until somebody opens the bottle
    this.node("bottle").attach(this.node("cork"));
    for (const k of [0, 1]) this.node(`coupe${k}`).attach(this.node(`wine${k}`));
    await Promise.all(pending);
  }

  node(name: string) {
    const n = this.nodes.get(name);
    if (!n) throw new Error(`The room has no part called "${name}"`);
    return n;
  }

  private standard(m: THREE.MeshStandardMaterial, gloss = 1) {
    this.lib.patch(m, null, { gloss });
    return m;
  }

  private greenShade() {
    const m = this.standard(new THREE.MeshStandardMaterial({ color: "#0c3a26", roughness: 0.08, emissive: "#1f9a5c", side: THREE.DoubleSide }), 1.4);
    m.onBeforeRender = () => { m.emissiveIntensity = 0.55 * this.light.uLamps.value; };
    return m;
  }

  private redButton() {
    const m = this.standard(new THREE.MeshStandardMaterial({ color: "#b30d14", roughness: 0.1, emissive: "#ff0d08" }), 1.3);
    m.onBeforeRender = () => { m.emissiveIntensity = 0.55 * this.buttonGlow.value; };
    // a small bulb behind thick glass: bright in the middle, deep red at the rim
    const suiteCompile = m.onBeforeCompile;
    m.onBeforeCompile = (shader, renderer) => {
      suiteCompile.call(m, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "float bulb = saturate(dot(normal, normalize(vViewPosition)));\ntotalEmissiveRadiance *= 0.12 + 1.1 * pow(bulb, 5.0);",
      );
    };
    m.customProgramCacheKey = () => "suite-button";
    return m;
  }

  private panes() {
    const m = new THREE.MeshBasicMaterial({ map: this.board.texture });
    m.onBeforeRender = () => { m.color.setScalar(1.15 * this.boardGlow.value); };
    return m;
  }

  /** Records what shiny things reflect, once with the lamps on, once with them off. */
  captureReflections(scene: THREE.Scene, hide: THREE.Object3D[]) {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const cube = new THREE.WebGLCubeRenderTarget(ENV_SIZE, { type: THREE.HalfFloatType, generateMipmaps: false });
    const camera = new THREE.CubeCamera(0.05, 900, cube);
    const seen = hide.map((o) => o.visible);
    const lamps = this.light.uLamps.value;
    hide.forEach((o) => (o.visible = false));
    this.light.uEnvIn.value = this.light.uEnvOut.value = null;
    const take = (x: number, y: number, z: number, level: number, old: THREE.WebGLRenderTarget | null) => {
      this.light.uLamps.value = level;
      camera.position.set(x, y, z);
      camera.update(this.renderer, scene);
      old?.dispose();
      return pmrem.fromCubemap(cube.texture);
    };
    this.envOut = take(0, 1.6, -5.3, 1, this.envOut);
    this.light.uEnvOut.value = this.envOut.texture as THREE.CubeTexture;
    this.envDark = take(0, 1.5, -0.2, 0, this.envDark);
    this.envLit = take(0, 1.5, -0.2, 1, this.envLit);
    this.light.uLamps.value = lamps;
    this.applyLamps();
    hide.forEach((o, i) => (o.visible = seen[i]));
    cube.dispose();
    pmrem.dispose();
  }

  /** Picks the reflections that fit the current brightness of the lamps. */
  applyLamps() {
    if (!this.envLit || !this.envDark) return;
    const l = this.light.uLamps.value;
    const lit = l > 0.12;
    this.light.uEnvIn.value = (lit ? this.envLit : this.envDark).texture as THREE.CubeTexture;
    this.light.uEnvInGain.value = lit ? Math.max(l, 0.15) : 1;
  }

  dispose() {
    this.lib.dispose();
    this.art.dispose();
    this.board.dispose();
    for (const d of this.disposables) d.dispose();
    this.envLit?.dispose();
    this.envDark?.dispose();
    this.envOut?.dispose();
  }
}
