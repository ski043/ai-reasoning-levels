import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Cat } from "./cat";
import { Controls } from "./controls";
import { Fire, Fireworks, Glass, Glitter, MoonClock, Snow } from "./effects";
import { MaterialLibrary, type LightRig, type MaterialSpec } from "./materials";
import { Sound } from "./sound";
import { Surprise } from "./surprise";
import { at, clamp, damp, GLOBE, seeded, smooth } from "./util";

export interface Night {
  date: string;
  available: boolean;
}
export interface WorldState {
  lamps: boolean;
  outside: boolean;
  scope: boolean;
  resting: boolean;
  awake: boolean;
  music: boolean;
}
export interface WorldEvents {
  onProgress(p: number): void;
  onHover(label: string | null): void;
  onSay(text: string): void;
  onGuestBook(): void;
  onState(s: WorldState): void;
}

interface Hotspot {
  box: THREE.Box3;
  outside: boolean;
  label: () => string;
  act: () => void;
}
interface Floater {
  node: THREE.Object3D;
  home: THREE.Vector3;
  turn: THREE.Euler;
  lift: number;
  drift: THREE.Vector3;
  spin: THREE.Vector3;
  phase: number;
}

const MOON = new THREE.Color(0.62, 0.74, 1.0);
const LAMP_TINT = new THREE.Color(1.0, 0.92, 0.82);

export class World {
  readonly controls: Controls;
  readonly sound = new Sound();
  readonly reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  readonly snow = new Snow();
  readonly glitter = new Glitter();
  readonly fireworks = new Fireworks();
  readonly fire = new Fire();
  readonly glass = new Glass();
  readonly moon = new MoonClock();
  cat!: Cat;

  /** What the surprise may bend; everything eases back to these defaults. */
  readonly mood = { village: 1, fairy: 1, storm: 0, float: 0, roll: 0, pitch: 0, purr: 0, backdrop: 0.30, clock: -5, gold: 0 };
  lampsOn = true;
  doors = 0;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.05, 1200);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private outer = new THREE.Group();
  private room!: LightRig;
  private village!: LightRig;
  private lib!: MaterialLibrary;
  private backdrop!: THREE.ShaderMaterial;
  private envs: THREE.Texture[] = [];
  private nodes = new Map<string, THREE.Object3D>();
  private floaters: Floater[] = [];
  private hotspots: Hotspot[] = [];
  private keys: THREE.Mesh[] = [];
  private keyDates!: (nights: Night[]) => void;
  private skaters: THREE.Object3D[] = [];
  private surprise!: Surprise;
  private lampLevel = 1;
  private doorLevel = 0;
  private fireBoost = 0;
  private globeShake = 0;
  private cork: { mesh: THREE.Mesh; v: THREE.Vector3; life: number } | null = null;
  private popped = false;
  private hover: Hotspot | null = null;
  private pointer: THREE.Vector2 | null = null;
  private buttonAt = 0;
  private time = 0;
  private last = 0;
  private raf = 0;
  private slow = 0;
  private quality = 2;
  private state = "";
  private dead = false;
  private entered = false;
  private resize: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement, private events: WorldEvents) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.info.autoReset = false;
    this.scene.background = new THREE.Color(0x03050a);
    this.controls = new Controls(this.camera, canvas);
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.65, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(canvas);
    this.fit();
  }

  private fit() {
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    const dpr = Math.min(devicePixelRatio || 1, [0.75, 1, 1.5][this.quality]);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * dpr) / 2, (h * dpr) / 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // --------------------------------------------------------------- loading

  async load() {
    const manager = new THREE.LoadingManager();
    manager.onProgress = (_u, n, total) => this.events.onProgress(Math.min(0.95, n / Math.max(total, 30)));
    const settled = new Promise<void>((ok, bad) => {
      manager.onLoad = () => ok();
      manager.onError = (u) => bad(new Error(`Could not load ${u}`));
    });
    const gltf = new GLTFLoader(manager), tex = new THREE.TextureLoader(manager);
    const baked = (n: string) => {
      const t = tex.load(`/room/${n}.webp`);
      t.flipY = false; t.channel = 1; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
      return { value: t };
    };
    const tint = (n: number) => Array.from({ length: n }, () => ({ value: new THREE.Color(1, 1, 1) }));
    this.room = { maps: ["room_A", "room_B", "room_C"].map(baked), tints: tint(3), peaks: [1.2, 3, 3], env: { value: 1 } };
    this.village = { maps: ["village_A", "village_B"].map(baked), tints: tint(2), peaks: [1, 4], env: { value: 0.35 } };
    const sky = tex.load("/room/backdrop.webp");
    sky.colorSpace = THREE.SRGBColorSpace; sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter; sky.wrapS = THREE.RepeatWrapping;

    const specs = (await fetch("/room/materials.json").then((r) => r.json())) as Record<string, MaterialSpec>;
    this.lib = new MaterialLibrary(specs, tex, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    const [room, village, cat, paw] = await Promise.all(["room", "village", "cat", "paw"].map((n) => gltf.loadAsync(`/room/${n}.glb`)));
    if (this.dead) return;
    this.dress(room.scene, this.room, "room");
    this.dress(village.scene, this.village, "village");
    this.scene.add(room.scene, village.scene);
    this.cat = new Cat(cat, paw);
    await settled;
    if (this.dead) return;

    this.backdrop = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { map: { value: sky }, uL: { value: 1 }, uFlash: { value: new THREE.Color() } },
      vertexShader: "varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
      fragmentShader: /* glsl */ `uniform sampler2D map; uniform float uL; uniform vec3 uFlash; varying vec3 vD;
        void main(){ vec3 d = normalize(vD); vec2 uv = vec2(.5 + atan(d.x, -d.z) / 6.2831853, .5 + asin(clamp(d.y, -1., 1.)) / 3.14159265);
          vec3 c = texture2D(map, uv).rgb; float l = dot(c, vec3(.33));
          c = mix(c * vec3(.42,.52,.80) * .55, c * 1.5, smoothstep(.10, .45, l)); c = c / (1. + c * .55);   // night between the lights
          c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233))) * 43758.5453) - .5) / 400.;
          gl_FragColor = vec4(max(c, 0.) * uL + uFlash * .012, 1.); }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), this.backdrop);
    dome.renderOrder = -1;
    // Everything beyond the glass turns about the globe when the globe is tipped.
    const inner = new THREE.Group();
    inner.position.copy(GLOBE.center).negate();
    inner.add(dome, this.moon.object, this.cat.object);
    this.outer.position.copy(GLOBE.center);
    this.outer.add(inner);
    this.scene.add(this.outer, this.glass.object, this.snow.object, this.glitter.object, this.fireworks.object, this.fire.object);

    this.furnish();
    this.surprise = new Surprise(this);
    this.controls.onStep = (s) => this.sound.step(s);
    this.controls.onDoor = () => this.openDoors(true);
    this.controls.onHover = (p) => (this.pointer = p);
    this.controls.onClick = (p) => this.click(p);
    this.tick(0.016);
    await this.renderer.compileAsync(this.scene, this.camera);
    this.captureReflections();
    this.events.onProgress(1);
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.dead) return;
      this.raf = requestAnimationFrame(loop);
      const dt = (now - this.last) / 1000;
      this.last = now;
      this.adapt(dt);
      this.tick(Math.min(dt, 0.05));
      this.composer.render();
    };
    this.raf = requestAnimationFrame(loop);
  }

  private dress(root: THREE.Object3D, rig: LightRig, key: string) {
    const meshes: THREE.Mesh[] = [];
    root.children.forEach((o) => this.nodes.set(o.name, o));
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const m of meshes) {
      const name = (m.material as THREE.Material).name;
      m.material = this.lib.get(name, rig, key);
      if (name === "glass" || name === "champagne") m.renderOrder = 3;
    }
    for (const k of ["skaters_a", "skaters_b"]) if (key === "village" && this.nodes.has(k)) this.skaters.push(this.nodes.get(k)!);
  }

  /** Small things that are easier to make here than in Blender, and everything one can touch. */
  private furnish() {
    // engraved plate over the red button
    const plate = document.createElement("canvas");
    plate.width = 512; plate.height = 300;
    const g = plate.getContext("2d")!;
    const gr = g.createLinearGradient(0, 0, 512, 300);
    gr.addColorStop(0, "#c99b52"); gr.addColorStop(0.5, "#e8c583"); gr.addColorStop(1, "#b98a45");
    g.fillStyle = gr; g.fillRect(0, 0, 512, 300);
    g.strokeStyle = "#6b4a1e"; g.lineWidth = 5; g.strokeRect(16, 16, 480, 268);
    g.fillStyle = "#3b260c"; g.textAlign = "center"; g.font = "600 40px Georgia, serif";
    g.fillText("PLEASE DO NOT", 256, 92); g.font = "italic 700 74px Georgia, serif"; g.fillText("wake", 256, 168);
    g.font = "600 40px Georgia, serif"; g.fillText("THE MOUNTAIN", 256, 232);
    const pt = new THREE.CanvasTexture(plate);
    pt.colorSpace = THREE.SRGBColorSpace; pt.anisotropy = 8;
    const label = (map: THREE.Texture, w: number, h: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, color: 0x9a8f80, transparent: true }));
      this.scene.add(m);
      return m;
    };
    label(pt, 0.32, 0.1875).position.copy(at(2.86, 2.9655, 1.49));

    // two weeks of room keys
    const metal = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.85, 0.58, 0.25), roughness: 0.28, metalness: 1, emissive: 0x3a2208 });
    const parts = [new THREE.TorusGeometry(0.021, 0.0045, 8, 20), new THREE.CylinderGeometry(0.0045, 0.0045, 0.075, 8), new THREE.BoxGeometry(0.020, 0.008, 0.005), new THREE.BoxGeometry(0.014, 0.008, 0.005)];
    parts[0].translate(0, -0.021, 0); parts[1].translate(0, -0.078, 0); parts[2].translate(0.011, -0.108, 0); parts[3].translate(0.008, -0.094, 0);
    const key = mergeGeometries(parts)!;
    const board = document.createElement("canvas");
    board.width = 1400; board.height = 700;
    const bt = new THREE.CanvasTexture(board);
    bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = 8;
    const tags = label(bt, 1.26, 0.63);
    tags.rotation.y = Math.PI / 2;
    tags.position.copy(at(-3.4525, 1.25, 1.62));
    for (let i = 0; i < 14; i++) {
      const k = new THREE.Mesh(key, metal);
      k.position.copy(at(-3.415, 1.25 - 0.54 + (i % 7) * 0.18, 1.798 - Math.floor(i / 7) * 0.29));
      k.rotation.y = Math.PI / 2;
      this.scene.add(k);
      this.keys.push(k);
    }
    this.keyDates = (nights) => {
      const b = board.getContext("2d")!;
      b.clearRect(0, 0, 1400, 700);
      b.textAlign = "center";
      nights.slice(0, 14).forEach((n, i) => {
        const d = new Date(`${n.date}T00:00:00Z`), x = 100 + (i % 7) * 200, y = 90 + Math.floor(i / 7) * 322;
        b.fillStyle = "#efe0bd"; b.beginPath(); b.roundRect(x - 62, y - 48, 124, 58, 10); b.fill();
        b.fillStyle = "#4a2f17"; b.font = "600 38px Georgia, serif";
        b.fillText(`${d.toLocaleDateString("en", { weekday: "short", timeZone: "UTC" })} ${d.getUTCDate()}`, x, y - 6, 118);
        this.keys[i].visible = n.available;
      });
      bt.needsUpdate = true;
    };

    // keep two balloons and their strings clear of the red button
    for (const n of ["m_balloon4", "m_balloon5"]) this.nodes.get(n)!.position.add(new THREE.Vector3(0.15, 0, 0.62));

    // things that will lose their footing
    const r = seeded(41);
    for (const [name, node] of this.nodes) {
      if (!name.startsWith("m_")) continue;
      const heavy = /armchair|sidetable|chair|telescope/.test(name), pair = name === "m_record" ? "m_gramophone" : name;
      const twin = this.floaters.find((f) => f.node.name === pair);
      this.floaters.push({
        node, home: node.position.clone(), turn: node.rotation.clone(),
        lift: twin?.lift ?? (name.includes("balloon") ? -0.25 : heavy ? 0.35 + r() * 0.2 : 0.45 + r() * 0.75),
        drift: twin?.drift ?? new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(heavy ? 0.35 : 0.9),
        spin: twin?.spin ?? new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(heavy ? 1 : 4.2),
        phase: twin?.phase ?? r() * 6,
      });
    }

    const spot = (x: number, y: number, z: number, w: number, d: number, h: number, label: string | (() => string), act: () => void, outside = false) =>
      this.hotspots.push({
        box: new THREE.Box3(at(x - w / 2, y + d / 2, z - h / 2), at(x + w / 2, y - d / 2, z + h / 2)),
        label: typeof label === "string" ? () => label : label, act, outside,
      });
    spot(-0.1, 2.95, 1.22, 0.24, 0.16, 0.30, () => (this.lampsOn ? "Light switch: off" : "Light switch: on"), () => this.toggleLamps());
    spot(2.86, 2.93, 1.31, 0.42, 0.18, 0.58, () => (this.surprise.running ? "Too late. It is awake." : "The red button"), () => this.pressButton());
    spot(-3.12, 1.25, 0.86, 0.6, 0.62, 0.2, "Open the guest book", () => this.openBook());
    spot(-3.45, 1.25, 1.62, 0.16, 1.34, 0.66, "Room keys: a missing key is a taken night", () => this.openBook());
    spot(-3.12, 0.80, 0.84, 0.2, 0.18, 0.16, "Ring the bell", () => { this.sound.bell(); this.openBook(500); });
    spot(0.95, -1.13, 0.85, 0.5, 0.5, 0.6, () => (this.sound.playing ? "Gramophone: lift the needle" : "Gramophone: play"), () => this.toggleMusic());
    spot(1.35, 3.12, 1.1, 1.7, 0.22, 2.2, () => (this.doors > 0.5 ? "Close the doors" : "Open the balcony doors"), () => this.openDoors(this.doors < 0.5));
    spot(1.35, 3.12, 1.1, 1.7, 0.22, 2.2, () => (this.doors > 0.5 ? "Close the doors" : "Go back inside"), () => (this.doors > 0.5 ? this.openDoors(false) : this.go("room")), true);
    spot(2.74, 0.22, 1.44, 0.2, 0.2, 0.22, "Shake the little snow globe", () => this.shakeGlobe());
    spot(2.72, 0.45, 1.40, 0.16, 0.24, 0.14, "A china cat, fast asleep", () => this.events.onSay("It is warm. Somebody has only just put it down. Or it has only just lain down."));
    spot(2.80, 0.2, 2.02, 0.14, 1.26, 0.9, "“The Mountain, Asleep”, oil on canvas", () => this.events.onSay("“The Mountain, Asleep.” The painter is said to have worked very, very quietly."));
    spot(3.0, 0.2, 0.5, 0.6, 1.1, 0.8, "Stoke the fire", () => { this.fireBoost = 1; for (let i = 0; i < 5; i++) setTimeout(() => this.sound.step(false), i * 90); });
    spot(-0.26, 1.46, 0.95, 0.34, 0.34, 0.5, () => (this.popped ? "Pour another glass" : "Pop the champagne"), () => this.pop());
    spot(-1.35, -1.9, 0.62, 1.8, 2.0, 0.6, "Lie down for a moment", () => this.rest());
    spot(2.4, -2.95, 1.05, 0.95, 0.14, 2.1, "Leave?", () => { this.sound.rattle(0.05); this.events.onSay("The corridor is dark and it is nearly midnight. Better to stay."); });
    spot(-1.25, 4.35, 1.2, 0.6, 1.0, 0.8, "Look through the telescope", () => this.scope(), true);
  }

  /** Photographs the room from its middle, once per switch position, for shiny things to reflect. */
  private captureReflections() {
    const pm = new THREE.PMREMGenerator(this.renderer);
    const hidden = [this.fire.object, this.glitter.object];
    hidden.forEach((o) => (o.visible = false));
    for (const on of [0, 1]) {
      this.lampLevel = on;
      this.light(1);
      const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      const cube = new THREE.CubeCamera(0.05, 900, rt);
      cube.position.copy(at(0.35, 0.3, 1.75));
      cube.update(this.renderer, this.scene);
      this.envs[on] = pm.fromCubemap(rt.texture).texture;
      rt.dispose();
    }
    hidden.forEach((o) => (o.visible = true));
    pm.dispose();
    this.scene.environment = this.envs[1];
  }

  // -------------------------------------------------------------- actions

  enter() {
    this.entered = true;
    this.controls.enabled = true;
    this.sound.start();
  }
  setEnabled(on: boolean) {
    this.controls.enabled = on && this.entered;
    if (!on) { this.controls.stop(); this.pointer = null; }
  }
  setNights(nights: Night[]) {
    this.keyDates?.(nights);
  }

  private openBook(delay = 0) {
    this.controls.stop();
    this.controls.takePose({ pos: at(-2.45, 1.22, 1.42), yaw: Math.PI / 2, pitch: -0.55, fov: 58 });
    setTimeout(() => { if (!this.dead) { this.sound.page(); this.events.onGuestBook(); } }, 450 + delay);
  }
  closeBook() {
    if (this.controls.posed) {
      if (!this.controls.outside) this.controls.pos.set(-1.75, 1.0);
      this.controls.leavePose();
    }
  }
  /** Used by the buttons at the bottom of the screen. */
  go(place: "room" | "balcony" | "desk") {
    if (place === "desk") {
      if (this.controls.outside) this.controls.pos.set(-1.75, 1.0);
      return this.openBook();
    }
    this.controls.leavePose();
    this.openDoors(true);
    if (place === "balcony") {
      this.controls.walkTo(0.9, 4.35);
      this.controls.lookAt(-0.02, 0.10, 1.2);
    } else {
      this.controls.walkTo(0.75, 0.6);
      this.controls.lookAt(Math.PI * 0.9, -0.05, 1.2);
    }
  }
  toggleLamps(on = !this.lampsOn) {
    this.lampsOn = on;
    this.sound.click(on);
  }
  toggleMusic() {
    this.sound.playing = !this.sound.playing;
    if (!this.sound.playing) this.sound.scratch();
    else this.sound.click();
  }
  openDoors(open: boolean) {
    if (open === this.doors > 0.5) return;
    this.doors = open ? 1 : 0;
    this.sound.door();
  }
  pressButton() {
    this.buttonAt = this.time;
    this.sound.press();
    this.surprise.start();
  }
  private shakeGlobe() {
    if (this.surprise.running) return;
    this.globeShake = 1;
    this.sound.rattle(0.12);
    setTimeout(() => { this.sound.rumble(1.6, 0.4); this.sound.rattle(0.1); }, 650);
    setTimeout(() => this.events.onSay("Curious. The whole room moved."), 2300);
  }
  private pop() {
    if (!this.popped) {
      this.popped = true;
      this.sound.pop();
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.010, 0.03, 10), new THREE.MeshStandardMaterial({ color: 0xc79a62, roughness: 0.9, emissive: 0x3a2712 }));
      mesh.position.copy(at(-0.21, 1.45, 1.10));
      this.scene.add(mesh);
      this.cork = { mesh, v: new THREE.Vector3(1.3, 4.6, 0.6), life: 4 };
      this.mood.gold = 0.35;
      this.events.onSay("To the smallest hour of the year.");
    } else {
      this.sound.bell(0.05);
      this.events.onSay("Clink.");
    }
  }
  private rest() {
    this.controls.takePose({ pos: at(-1.33, -2.28, 1.12), yaw: -0.16, pitch: 0.10, fov: 66 });
    this.sound.step(true);
  }
  private scope() {
    this.controls.takePose({ pos: at(-1.32, 4.72, 1.75), yaw: -0.135, pitch: 0.075, fov: 13 });
    this.sound.click();
  }
  leavePose() {
    this.controls.leavePose();
  }
  say(text: string) {
    this.events.onSay(text);
  }

  private pick(p: THREE.Vector2) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(p, this.camera);
    let best: Hotspot | null = null, far = 5.5;
    const hit = new THREE.Vector3();
    for (const h of this.hotspots) {
      if (h.outside !== this.controls.outside || !ray.ray.intersectBox(h.box, hit)) continue;
      const d = hit.distanceTo(ray.ray.origin);
      if (d < far) { far = d; best = h; }
    }
    return { best, ray: ray.ray };
  }
  private click(p: THREE.Vector2) {
    if (this.controls.posed) return this.controls.leavePose();
    const { best, ray } = this.pick(p);
    // Open doors are something to walk through, not to click on.
    if (best) return best.act();
    const f = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (f && f.distanceTo(ray.origin) < 9) {
      const y = -f.z, out = y > 3.2;
      if (Math.abs(f.x) > 3.4 || y > 5 || y < -3) return;
      if (out !== this.controls.outside) this.openDoors(true);
      this.controls.walkTo(f.x, y);
    }
  }

  // ---------------------------------------------------------------- frame

  private light(dt: number) {
    const f = this.fireworks.flash, m = this.mood, t = this.time;
    const flicker = 1 + 0.07 * Math.sin(t * 11.3) * Math.sin(t * 7.1) + 0.05 * Math.sin(t * 23.7) + this.fireBoost * 0.5;
    const L = this.lib.level;
    this.room.tints[0].value.copy(MOON).multiplyScalar(1.25).add(new THREE.Color(f.r * 2.2, f.g * 2.2, f.b * 2.2));
    this.room.tints[1].value.setRGB(1, 0.96, 0.9).multiplyScalar((0.35 + 0.65 * m.fairy) * flicker * (1.5 + m.gold));
    this.room.tints[2].value.copy(LAMP_TINT).multiplyScalar(this.lampLevel * 1.15);
    this.village.tints[0].value.copy(MOON).multiplyScalar(0.60).add(new THREE.Color(f.r * 0.9, f.g * 0.9, f.b * 0.9));
    this.village.tints[1].value.setRGB(1.0, 0.9, 0.78).multiplyScalar(3.4 * (0.06 + 0.94 * m.village));
    this.room.env.value = 0.9;
    L.bulb.value = m.fairy; L.window.value = L.lampglow.value = L.treelight.value = m.village;
    L.lampbulb.value = this.lampLevel; L.shade.value = this.lampLevel;
    L.flame.value = 1;
    this.lib.time.value = t;
    this.backdrop.uniforms.uL.value = m.backdrop;
    this.backdrop.uniforms.uFlash.value.copy(f);
    this.glass.u.uFlash.value.copy(f);
    this.fire.update(dt, 1 + this.fireBoost * 0.7);
  }

  private tick(dt: number) {
    this.time += dt;
    const t = this.time, c = this.controls, m = this.mood;
    this.surprise.update(dt);
    this.lampLevel = damp(this.lampLevel, this.lampsOn ? 1 : 0, 16, dt);
    if (this.envs[1]) this.scene.environment = this.envs[this.lampLevel > 0.5 ? 1 : 0];
    this.fireBoost = damp(this.fireBoost, 0, 0.7, dt);
    if (!this.surprise.running) m.gold = damp(m.gold, 0, 0.5, dt);
    this.globeShake = Math.max(0, this.globeShake - dt / 2.2);
    const jolt = this.globeShake > 0 ? Math.sin((1 - this.globeShake) * Math.PI) * smooth(1, 0.7, this.globeShake) : 0;
    this.doorLevel = damp(this.doorLevel, this.doors, 4.5, dt);
    c.doorsOpen = this.doorLevel;
    const swing = this.doorLevel * 1.72 + m.float * Math.sin(t * 3.1) * 0.12;
    this.nodes.get("door_l")!.rotation.y = swing;
    this.nodes.get("door_r")!.rotation.y = -swing;
    this.nodes.get("i_lever")!.rotation.x = damp(this.nodes.get("i_lever")!.rotation.x, this.lampsOn ? 0.5 : -0.5, 22, dt);
    const down = Math.exp(-(t - this.buttonAt) * 5) * (this.buttonAt ? 1 : 0);
    this.nodes.get("i_button")!.position.z = this.buttonHome(-0.018 * down);

    // motion of the globe
    const still = this.reduced ? 0.2 : 1, roll = m.roll * still, pitch = m.pitch * still;
    this.outer.rotation.set(pitch * 0.9, 0, -roll * 1.25);
    c.roll = roll * 0.34 + jolt * Math.sin(t * 13) * 0.05 * still;
    const a = (m.float * 0.02 + jolt * 0.03 + this.surprise.jolt * 0.075) * still;
    c.shake.set(Math.sin(t * 31) * a, Math.sin(t * 37 + 1) * a, Math.sin(t * 29 + 2) * a);
    c.update(dt);

    const lift = Math.max(m.float, jolt * 0.10);
    for (const f of this.floaters) {
      const q = lift * (0.85 + 0.15 * Math.sin(t * 1.3 + f.phase));
      f.node.position.set(
        f.home.x + f.drift.x * q + Math.sin(t * 0.9 + f.phase) * 0.10 * q + roll * lift * 0.5,
        f.home.y + f.lift * q + Math.sin(t * 1.1 + f.phase * 2) * 0.06 * q,
        f.home.z + f.drift.z * q + Math.cos(t * 0.8 + f.phase) * 0.10 * q,
      );
      if (f.node.name.includes("balloon")) { f.node.position.x += Math.sin(t * 0.5 + f.phase) * 0.018; f.node.position.y += Math.sin(t * 0.7 + f.phase) * 0.010; }
      f.node.rotation.set(f.turn.x + f.spin.x * q, f.turn.y + f.spin.y * q * 0.8, f.turn.z + f.spin.z * q);
      if (f.node.name === "m_record" && this.sound.playing) f.node.rotateY(-t * 3.4 * this.sound.tempo);
    }
    this.keys.forEach((k, i) => (k.rotation.z = Math.sin(t * 5 + i) * (m.float * 0.7 + jolt * 0.4) + roll * m.float));
    this.skaters.forEach((s, i) => (s.rotation.y = t * (i ? -0.34 : 0.22) * (1 + m.storm * 4)));
    if (this.cork) {
      const k = this.cork;
      k.life -= dt; k.v.y -= 9.8 * dt;
      k.mesh.position.addScaledVector(k.v, dt); k.mesh.rotation.x += dt * 14;
      const top = 2.5 + (3.5 - Math.abs(k.mesh.position.x)) * 0.48;
      if (k.mesh.position.y > top) { k.v.y = -Math.abs(k.v.y) * 0.5; k.mesh.position.y = top; }
      if (k.mesh.position.y < 0.015) { k.v.set(k.v.x * 0.5, Math.abs(k.v.y) * 0.35, k.v.z * 0.5); k.mesh.position.y = 0.015; }
      if (k.life < 0) this.cork = null;
    }

    // light, weather and the giants
    this.fireworks.update(dt, this.canvas.clientHeight * this.renderer.getPixelRatio() * 0.5);
    this.light(dt);
    const px = this.canvas.clientHeight * this.renderer.getPixelRatio() * 0.5 * (70 / this.camera.fov);
    this.snow.update(dt, Math.max(m.storm, jolt * 0.35), px, this.fireworks.flash);
    this.glitter.update(dt, clamp(Math.max(m.float, m.gold)), px);
    this.moon.set(m.clock);
    this.cat.u.uFlash.value.copy(this.fireworks.flash).multiplyScalar(0.8);
    this.cat.update(dt, t);
    const outside = c.outside ? 1 : this.doorLevel * 0.35;
    this.sound.ambience(outside, m.storm, m.purr, c.outside ? 0.25 : 1);

    // pointer
    const target = this.pointer && c.enabled && !c.posed && !c.dragging ? this.pick(this.pointer).best : null;
    if (target !== this.hover || target) {
      this.hover = target;
      this.events.onHover(target ? target.label() : null);
    }
    this.canvas.style.cursor = c.dragging ? "grabbing" : target ? "pointer" : "grab";

    const s: WorldState = {
      lamps: this.lampsOn, outside: c.outside, scope: !!c.posed && c.posed.fov === 13, resting: !!c.posed && c.posed.fov === 66,
      awake: this.surprise.running, music: this.sound.playing,
    };
    const key = JSON.stringify(s);
    if (key !== this.state) { this.state = key; this.events.onState(s); }
  }

  private buttonZ: number | null = null;
  private buttonHome(d: number) {
    const b = this.nodes.get("i_button")!;
    this.buttonZ ??= b.position.z;
    return this.buttonZ + d;
  }

  /** Steps resolution down on slow machines. */
  private adapt(dt: number) {
    if (dt > 0.25 || document.hidden) return;
    this.slow = dt > 1 / 40 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow > 2.5 && this.quality > 0) {
      this.quality--;
      this.slow = -2;
      this.bloom.enabled = this.quality > 0;
      this.fit();
    }
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.resize.disconnect();
    this.controls.dispose();
    this.sound.dispose();
    this.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.lib?.dispose();
    this.envs.forEach((e) => e.dispose());
    this.composer.dispose();
    this.renderer.dispose();
  }
}
