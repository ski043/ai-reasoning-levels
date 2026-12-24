// Puts the room, the sea and the guest together and runs the frame loop.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { Sound } from "./audio";
import { Controls } from "./controls";
import { createCreatures } from "./creatures";
import { createHotspots, type HotspotId } from "./hotspots";
import { createMaterials } from "./materials";
import { createOcean, viewportHeight } from "./ocean";
import { createProps } from "./props";
import { ScenePass } from "./scene-pass";
import { U } from "./shared";
import { createSurprise } from "./surprise";

export type NoteId = "rules" | "postcard" | "sketches" | "chart" | "gauge" | "door" | "bonsai" | "cup" | "card";

export type EngineEvents = {
  onProgress: (fraction: number) => void;
  onHover: (hover: { label: string; x: number; y: number } | null) => void;
  onLedger: () => void;
  onNote: (id: NoteId) => void;
  onLamps: (on: boolean) => void;
  onCaption: (text: string | null) => void;
  onSurprise: (active: boolean) => void;
  onCanWave: (value: boolean) => void;
  onSeated: (seated: null | "seat" | "bed" | "telescope") => void;
};

export type RoomState = {
  /** Who has the room tonight, and in what way. */
  tonight: { name: string; held: boolean } | null;
  waiting: number;
};

const finalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAberration: { value: 0 },
    uFade: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAberration;
    uniform float uFade;
    varying vec2 vUv;
    void main() {
      vec2 c = vUv - 0.5;
      vec2 shift = c * dot(c, c) * (0.006 + uAberration * 0.03);
      vec3 color = vec3(
        texture2D(tDiffuse, vUv - shift).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv + shift).b);
      color *= 1.0 - smoothstep(0.2, 0.85, dot(c, c) * 1.6) * 0.62;
      float grain = fract(sin(dot(vUv * 1000.0 + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
      color += (grain - 0.5) * 0.022;
      gl_FragColor = vec4(color * uFade, 1.0);
    }`,
};

export class Engine {
  readonly sound = new Sound();
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(68, 1, 0.05, 200);
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private cube: THREE.WebGLCubeRenderTarget | null = null;
  private scenePass!: ScenePass;
  private final!: ShaderPass;
  private controls: Controls;
  private hotspots = createHotspots();
  private ocean = createOcean();
  private creatures = createCreatures();
  private surprise;
  private props!: ReturnType<typeof createProps>;
  private materials!: ReturnType<typeof createMaterials>;
  private lever!: THREE.Object3D;
  private cap!: THREE.Object3D;
  private lantern!: THREE.Object3D;
  private reflective: THREE.MeshStandardMaterial[] = [];
  private env: { on: THREE.Texture; off: THREE.Texture } | null = null;
  private envIsOn = true;

  private lampsOn = true;
  private lamp = 1;
  private lampFlips = 0;
  private overridden = false;
  private pressedAt = -10;
  private hovered: HotspotId | null = null;
  private pointer = { x: -1, y: -1, inside: false };
  private raycaster = new THREE.Raycaster();
  private clock = new THREE.Timer();
  private frame = 0;
  private running = true;
  private fade = 0;
  private lantWobble = 0;
  private seatedAs: null | "seat" | "bed" | "telescope" = null;
  private ratio = Math.min(window.devicePixelRatio || 1, 1.5);
  /** Lowered for good whenever a resolution has proved too slow. */
  private ceiling = 1.5;
  private slow = { time: 0, frames: 0 };
  private roomState: RoomState = { tonight: null, waiting: 0 };
  private cleanup: (() => void)[] = [];
  /** Frame statistics, for tests. */
  readonly stats = { frames: 0, ms: 16, calls: 0, triangles: 0 };

  constructor(
    private container: HTMLElement,
    private events: EngineEvents,
  ) {
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer = renderer;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.info.autoReset = false;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.setAttribute("aria-label", "Room 12, a 3D room. Drag to look around, W A S D to walk.");
    container.appendChild(renderer.domElement);
    this.camera.rotation.order = "YXZ";

    this.controls = new Controls(renderer.domElement);
    this.controls.onClick = (x, y) => this.click(x, y);
    this.controls.onStep = () => {
      const p = this.controls.position;
      this.sound.step(Math.hypot(p.x - 0.05, p.z - 0.25) < 1.55);
    };
    this.controls.onStandUp = () => {
      this.seatedAs = null;
      this.events.onSeated(null);
    };

    this.surprise = createSurprise(this.sound, {
      caption: events.onCaption,
      canWave: events.onCanWave,
      done: () => {
        this.overridden = false;
        this.events.onSurprise(false);
      },
    });

    const canvas = renderer.domElement;
    const move = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      this.pointer = { x: e.clientX - box.left, y: e.clientY - box.top, inside: e.pointerType !== "touch" };
    };
    const leave = () => (this.pointer.inside = false);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    const lost = (e: Event) => e.preventDefault();
    // the reflections live only on the graphics card, so photograph them again
    const restored = () => {
      if (!this.env || !this.cube) return;
      this.setEnvironment(null);
      // as at load: only room and sea. The glass must not be in its own picture.
      const later = [this.creatures.group, this.surprise.group, this.props.group, this.hotspots.group];
      const shown = later.map((group) => group.visible);
      later.forEach((group) => (group.visible = false));
      const lamp = this.lamp;
      this.env = this.captureEnvironment(this.cube);
      later.forEach((group, i) => (group.visible = shown[i]));
      this.lamp = lamp;
      this.envIsOn = true;
    };
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", restored);
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(container);
    let inView = true;
    const heard = () => this.sound.setActive(inView && !document.hidden);
    const sight = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      heard();
    });
    sight.observe(container);
    document.addEventListener("visibilitychange", heard);
    this.cleanup.push(() => {
      canvas.removeEventListener("webglcontextrestored", restored);
      document.removeEventListener("visibilitychange", heard);
      sight.disconnect();
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("webglcontextlost", lost);
      observer.disconnect();
    });
  }

  async load() {
    const manager = new THREE.LoadingManager();
    const progress = { room: 0, lamps: 0, window: 0 };
    const report = () => this.events.onProgress(progress.room * 0.7 + progress.lamps * 0.15 + progress.window * 0.15);
    const textureLoader = new THREE.TextureLoader(manager);
    const lightmap = async (url: string, key: "lamps" | "window") => {
      const texture = await textureLoader.loadAsync(url);
      texture.flipY = false;
      texture.channel = 1;
      texture.colorSpace = THREE.NoColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      progress[key] = 1;
      report();
      return texture;
    };
    const [gltf, lamps, windowMap] = await Promise.all([
      new GLTFLoader(manager).loadAsync("/room/room.glb", (e) => {
        if (e.lengthComputable) {
          progress.room = e.loaded / e.total;
          report();
        }
      }),
      lightmap("/room/light_lamps.webp", "lamps"),
      lightmap("/room/light_window.webp", "window"),
    ]);
    if (!this.running) return;
    // give the loading screen a chance to paint before the textures are drawn
    await new Promise((resolve) => setTimeout(resolve, 30));

    this.materials = createMaterials(lamps, windowMap);
    let ceiling: THREE.BufferGeometry | null = null;
    const reflective = new Set<THREE.MeshStandardMaterial>();
    gltf.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = (mesh.material as THREE.Material).name;
      const material = this.materials.get(name);
      mesh.material = material;
      if (name === "ceiling") ceiling = mesh.geometry;
      if ((material as THREE.MeshStandardMaterial).isMeshStandardMaterial) reflective.add(material as THREE.MeshStandardMaterial);
    });
    this.reflective = [...reflective];
    this.lever = gltf.scene.getObjectByName("switch_lever")!;
    this.cap = gltf.scene.getObjectByName("button_cap")!;
    this.lantern = gltf.scene.getObjectByName("lantern")!;

    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cube = cube;
    this.props = createProps(cube.texture, ceiling);
    this.scene.add(gltf.scene, this.ocean.group);
    this.env = this.captureEnvironment(cube);
    this.scene.add(this.creatures.group, this.surprise.group, this.props.group, this.hotspots.group);

    this.setupPost();
    this.applyState();
    this.resize();
    await this.warmUp();
    if (!this.running) return;
    this.events.onProgress(1);
    this.tick();
  }

  /**
   * Draws everything once, the hidden things too, so that no shader is compiled
   * and no texture uploaded at the moment she first appears. It draws into the
   * same kind of target as the real frames, which need their own shader variants.
   */
  private async warmUp() {
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    this.renderer.setRenderTarget(this.scenePass.target);
    await this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    this.renderer.setRenderTarget(null);
    if (this.running) this.composer.render();
    hidden.forEach((o) => (o.visible = false));
  }

  /**
   * Photographs the room from its middle, with the lamps on and off, for the
   * reflections in brass, glass and polished wood.
   */
  private captureEnvironment(cube: THREE.WebGLCubeRenderTarget) {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const camera = new THREE.CubeCamera(0.05, 120, cube);
    camera.position.set(0.1, 1.75, 0.35);
    const capture = (lamp: number) => {
      U.lamp.value = lamp;
      this.setEmissive(lamp);
      let target: THREE.WebGLRenderTarget | null = null;
      // twice: the second photograph sees brass that already reflects the first
      for (let bounce = 0; bounce < 2; bounce++) {
        camera.update(this.renderer, this.scene);
        const next = pmrem.fromCubemap(cube.texture);
        this.setEnvironment(next.texture);
        target?.dispose();
        target = next;
      }
      return target!.texture;
    };
    const off = capture(0);
    this.setEnvironment(null);
    const on = capture(1);
    this.setEnvironment(on);
    pmrem.dispose();
    return { on, off };
  }

  private setEnvironment(texture: THREE.Texture | null) {
    for (const material of this.reflective) {
      if (!material.envMap !== !texture) material.needsUpdate = true;
      material.envMap = texture;
    }
    const record = this.props?.record.material as THREE.MeshStandardMaterial | undefined;
    if (record) record.envMap = texture;
    this.props?.cloche.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (material?.isMeshStandardMaterial) material.envMap = texture;
    });
  }

  private setEmissive(level: number) {
    for (const { material, strength } of this.materials.emissive) {
      material.emissiveIntensity = strength * level;
    }
  }

  private setupPost() {
    const size = new THREE.Vector2(1, 1);
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    this.composer = new EffectComposer(this.renderer, target);
    this.scenePass = new ScenePass(this.scene, this.camera);
    this.composer.addPass(this.scenePass);
    this.bloom = new UnrealBloomPass(size, 0.6, 0.55, 0.85);
    // a glow is soft anyway: half resolution costs a quarter and looks the same
    const resizeBloom = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (width, height) => resizeBloom(Math.round(width / 2), Math.round(height / 2));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.final = new ShaderPass(finalShader);
    this.composer.addPass(this.final);
  }

  private resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.ratio = Math.min(this.ratio, this.maxRatio(width, height));
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(width, height);
    this.composer?.setPixelRatio(this.ratio);
    this.composer?.setSize(width, height);
    viewportHeight.value = height * this.ratio * 0.72;
  }

  // ------------------------------------------------------------ interaction

  private rayFrom(x: number, y: number) {
    const box = this.renderer.domElement;
    this.raycaster.setFromCamera(
      new THREE.Vector2((x / box.clientWidth) * 2 - 1, -(y / box.clientHeight) * 2 + 1),
      this.camera,
    );
    return this.raycaster.ray;
  }

  private click(clientX: number, clientY: number) {
    if (!this.env) return;
    this.sound.start();
    const box = this.renderer.domElement.getBoundingClientRect();
    const ray = this.rayFrom(clientX - box.left, clientY - box.top);
    const spot = this.hotspots.pick(ray);
    if (spot) {
      this.activate(spot.id);
      return;
    }
    if (this.seatedAs) {
      this.stand();
      return;
    }
    const point = new THREE.Vector3();
    if (ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), point) && point.distanceTo(ray.origin) < 9) {
      if (Math.abs(point.x) < 3.6 && point.z > -3.2 && point.z < 3.4) this.controls.walkTo(point.x, point.z);
    }
  }

  activate(id: HotspotId) {
    this.sound.start();
    switch (id) {
      case "switch":
        this.setLamps(!this.lampsOn);
        break;
      case "button":
        this.pressButton();
        break;
      case "ledger":
        this.sound.click();
        this.events.onLedger();
        break;
      case "gramophone":
        this.sound.switchClunk();
        this.sound.toggleGramophone();
        this.events.onCaption(this.sound.gramophonePlaying ? "An old waltz, a little flat from the pressure." : "The needle lifts.");
        break;
      case "musicbox":
        this.sound.musicBox();
        this.events.onCaption("The music box plays her song, more or less.");
        break;
      case "bed":
        this.sit("bed");
        break;
      case "seat":
        this.sit("seat");
        break;
      case "telescope":
        this.sit("telescope");
        break;
      case "cup":
        this.sound.click();
        this.events.onNote("cup");
        break;
      default:
        this.sound.click();
        this.events.onNote(id);
    }
  }

  sit(where: "seat" | "bed" | "telescope") {
    if (where === "seat") this.controls.sit(new THREE.Vector3(0.0, 1.32, -2.05), new THREE.Vector3(0, 1.75, -5), 72);
    else if (where === "bed") this.controls.sit(new THREE.Vector3(-2.75, 1.02, -0.6), new THREE.Vector3(-0.4, 2.45, -1.55), 76);
    else this.controls.sit(new THREE.Vector3(-0.35, 1.75, -2.55), new THREE.Vector3(3.2, 1.6, -12), 30);
    this.seatedAs = where;
    this.events.onSeated(where);
    if (where === "telescope") {
      this.events.onCaption(
        this.surprise.active ? "She is not where you left her." : "Far out, past the trench, something is breathing.",
      );
    }
  }

  stand() {
    this.controls.stand();
  }

  setLamps(on: boolean) {
    this.sound.start();
    if (on === this.lampsOn && this.surprise.output.lamps === null) return;
    // flipping the switch during her visit takes the lamps back
    if (this.surprise.active) this.overridden = true;
    this.lampsOn = on;
    this.lampFlips++;
    this.sound.switchClunk();
    this.sound.setLamps(on);
    this.events.onLamps(on);
  }

  toggleLamps() {
    this.setLamps(!this.lampsOn);
  }

  pressButton() {
    this.sound.start();
    this.pressedAt = U.time.value;
    this.sound.cloche();
    if (this.surprise.active) {
      this.events.onCaption("She is already on her way.");
      return false;
    }
    window.setTimeout(() => {
      if (!this.running) return;
      this.sound.button();
      this.overridden = false;
      this.surprise.start();
      this.events.onSurprise(true);
      // give the guest a good view; dragging takes over at any time
      if (this.seatedAs !== "seat" && this.seatedAs !== "bed") {
        if (this.seatedAs) this.controls.stand();
        this.controls.lookAt(new THREE.Vector3(0.12, 1.62, -0.75), new THREE.Vector3(0, 1.86, -3.3), 66, 2.2);
      }
    }, 520);
    return true;
  }

  wave() {
    this.surprise.wave();
  }

  /** While a panel is open the keys belong to it. */
  setInputEnabled(enabled: boolean) {
    this.controls.enabled = enabled;
  }

  setRoomState(state: RoomState) {
    this.roomState = state;
    this.applyState();
  }

  private applyState() {
    if (!this.materials) return;
    const { tonight, waiting } = this.roomState;
    if (tonight) {
      this.materials.drawCard(tonight.held ? "TONIGHT, HELD FOR" : "TONIGHT, RESERVED FOR", tonight.name, "Sleep well.");
    } else this.materials.drawCard("TONIGHT", "The room is free", "It could be yours.");
    this.creatures.setWaiting(waiting);
  }

  // ------------------------------------------------------------------ frame

  private tick = () => {
    if (!this.running) return;
    this.frame = requestAnimationFrame(this.tick);
    this.clock.update();
    const raw = this.clock.getDelta();
    const dt = Math.min(raw, 0.05);
    U.time.value += dt;
    const t = U.time.value;

    // ---- the lamps
    const wanted = this.surprise.output.lamps;
    const forced = wanted !== null && !this.overridden;
    const target = forced ? wanted : this.lampsOn ? 1 : 0;
    this.lamp += (target - this.lamp) * Math.min(1, dt * (target > this.lamp ? 11 : 8));
    U.lamp.value = this.lamp;
    this.setEmissive(this.lamp);
    const envShouldBeOn = this.lamp > 0.5;
    if (this.env && envShouldBeOn !== this.envIsOn) {
      this.envIsOn = envShouldBeOn;
      this.setEnvironment(envShouldBeOn ? this.env.on : this.env.off);
    }

    // ---- the sea, then whatever the button set in motion
    U.glow.value = THREE.MathUtils.lerp(1.3, 0.55, this.lamp);
    const event = this.surprise.update(dt, this.camera.position);
    const active = this.surprise.active;

    const her = active ? THREE.MathUtils.smoothstep(this.surprise.time, 11.5, 16) * (1 - THREE.MathUtils.smoothstep(this.surprise.time, 36, 41)) : 0;
    const song = active ? U.starPulse.value : 0;
    const window_ = THREE.MathUtils.lerp(3.4, 0.8, this.lamp) * (1 - event.darkness * 0.82 * (1 - her * 0.6));
    const beat = song * (0.6 + 0.4 * Math.sin(t * 5.2));
    U.windowTint.value.setRGB(window_ + beat * 0.25 + her * (1 - this.lamp) * 0.1, window_ + beat * 1.3, window_ + beat * 1.1);

    // ---- the guest
    this.controls.update(dt, this.camera);
    if (event.shake > 0.01) {
      const s = event.shake * 0.009;
      this.camera.position.x += Math.sin(t * 31) * Math.sin(t * 13) * s;
      this.camera.position.y += Math.sin(t * 27) * Math.sin(t * 17) * s;
      this.camera.rotation.z += Math.sin(t * 11) * s * 0.25;
    }

    // ---- moving things
    this.ocean.update();
    this.ocean.focus(this.camera.fov);
    // once called, she is no longer where she was
    this.ocean.sleeper.visible = !active || this.surprise.time < 1.5;
    this.creatures.update(dt);
    this.props.update(event.shake);
    this.props.frost.value = event.frost;

    const lever = this.lampsOn ? -0.55 : 0.55;
    this.lever.rotation.x += (lever - this.lever.rotation.x) * Math.min(1, dt * 22);
    this.lantWobble += (event.shake - this.lantWobble) * dt * 0.8;
    this.lantern.rotation.z = Math.sin(t * 0.9) * 0.012 + Math.sin(t * 2.6) * this.lantWobble * 0.16;
    this.lantern.rotation.x = Math.cos(t * 0.7) * 0.008 + Math.cos(t * 2.2) * this.lantWobble * 0.09;

    const since = t - this.pressedAt;
    const lift = THREE.MathUtils.smoothstep(since, 0, 0.35) * (1 - THREE.MathUtils.smoothstep(since, 1.4, 2.2));
    this.props.cloche.position.set(1.92 + lift * 0.02, 0.998 + lift * 0.2, -2.32 - lift * 0.12);
    this.props.cloche.rotation.x = -lift * 0.55;
    const press = THREE.MathUtils.smoothstep(since, 0.42, 0.52) * (1 - THREE.MathUtils.smoothstep(since, 0.75, 1.0));
    this.cap.position.y = 1.012 - press * 0.022;
    if (this.sound.gramophonePlaying) this.props.record.rotation.y -= dt * 8;

    // ---- what is under the pointer
    let hover: ReturnType<typeof this.hotspots.pick> = null;
    if (this.pointer.inside && !this.controls.dragging) hover = this.hotspots.pick(this.rayFrom(this.pointer.x, this.pointer.y));
    this.hovered = hover?.id ?? null;
    this.events.onHover(hover ? { label: hover.label, x: this.pointer.x, y: this.pointer.y } : null);
    this.renderer.domElement.style.cursor = this.controls.dragging ? "grabbing" : hover ? "pointer" : "grab";
    this.hotspots.update(t, this.camera.position, this.hovered, active && this.surprise.time > 2);

    // ---- picture
    // With her filling the window, the dark-adapted glow would wash her out.
    const dark = 1 - this.lamp;
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(1.05 + dark * 0.55, 1.05, her);
    this.bloom.strength = THREE.MathUtils.lerp(0.42 + dark * 0.34, 0.3, her);
    this.bloom.threshold = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0.95, 0.42, dark), 0.8, her);
    this.fade = Math.min(1, this.fade + dt * 0.7);
    this.final.uniforms.uTime.value = t;
    this.final.uniforms.uFade.value = this.fade;
    this.final.uniforms.uAberration.value = event.shake;

    this.renderer.info.reset();
    this.composer.render();

    this.stats.frames++;
    this.stats.ms += (raw * 1000 - this.stats.ms) * 0.05;
    this.stats.calls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
    this.adapt(raw);
  };

  /** Trades sharpness for speed on slower machines. */
  /** Sharp on ordinary screens, but never more than about 3.6 million pixels. */
  private maxRatio(width: number, height: number) {
    return Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(3.6e6 / (width * height)));
  }

  private adapt(dt: number) {
    if (document.hidden || dt > 0.25 || this.stats.frames < 90) return;
    this.slow.time += dt;
    this.slow.frames++;
    if (this.slow.time < 2) return;
    const average = this.slow.time / this.slow.frames;
    this.slow.time = this.slow.frames = 0;
    const { clientWidth, clientHeight } = this.container;
    let ratio = this.ratio;
    if (average > 1 / 55) {
      this.ceiling = Math.max(0.6, ratio - 0.05);
      ratio = Math.max(0.6, ratio - 0.15);
    } else if (average < 1 / 58.5) ratio = Math.min(this.ceiling, this.maxRatio(clientWidth, clientHeight), ratio + 0.05);
    if (Math.abs(ratio - this.ratio) > 0.01) {
      this.ratio = ratio;
      this.resize();
    }
  }

  dispose() {
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.controls.dispose();
    this.sound.dispose();
    this.cleanup.forEach((fn) => fn());
    this.scenePass?.dispose();
    this.bloom?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
