import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as draw from "./drawings";
import { makeBaked, SURFACES, type LightMaps } from "./materials";
import { dust, glowing, opticGlass, panes } from "./optic";
import { PLACES, settle, type Place, type PlaceId } from "./places";
import { Post } from "./post";
import { buildSea, floorHeight, HOTEL, solidMaterial, WRECK } from "./sea";
import { approach, bearingOf, clamp, LAMP_HEIGHT, polar, smoothstep, U } from "./shared";
import { Sound } from "./sound";
import { Visitor } from "./visitor";

export type Hooks = {
  progress(value: number): void;
  ready(): void;
  failed(message: string): void;
  hover(label: string | null, x: number, y: number): void;
  place(place: PlaceId | null): void;
  openBook(): void;
  openLetter(): void;
  caption(text: string | null): void;
  lamp(on: boolean): void;
  visit(active: boolean): void;
  music(on: boolean): void;
  moved(): void;
};

type Hotspot = { label: () => string; at: THREE.Vector3; radius: number; act: () => void; reach?: PlaceId };

const TEXTURES = ["wood", "floor", "paint", "iron", "brass", "leather", "linen", "wool", "rug", "marble", "crust", "seabed", "skin"];
const EYE_HEIGHT = 1.65;
const BLUE = new THREE.Color(0.16, 0.8, 1);
const AMBER = new THREE.Color(1, 0.62, 0.24);

/** The painted boards of the wall: brush strokes run up and down, whatever the model says. */
const BOARDS = "if (vWorld.z > 0. && vWorld.y > .98 && length(vWorld.xz) > 5.1) vMapUv = vNormalMapUv = vec2(vWorld.y, atan(vWorld.x, vWorld.z) * 5.2) / .8;";

/** The whole visit, in seconds after the button goes down. */
const VISIT = { silence: 4.6, answer: 6.6, comes: 8.2, arrives: 25, opens: 26.2, turns: 30.5, leaves: 39, over: 52 };

export class World {
  readonly sound = new Sound();
  #hooks: Hooks;
  #canvas: HTMLCanvasElement;
  #renderer: THREE.WebGLRenderer;
  #scene = new THREE.Scene();
  #camera = new THREE.PerspectiveCamera(56, 1, 0.05, 400);
  #post = new Post();
  #timer = new THREE.Timer();
  #abort = new AbortController();
  #frame = 0;
  #disposed = false;
  #ready = false;

  // guest
  #eye = PLACES.door.eye.clone();
  #yaw = 0;
  #pitch = 0;
  #turn = new THREE.Vector2();
  #keys = new Set<string>();
  #walk: THREE.Vector3 | null = null;
  #stride = 0;
  #flight: { from: THREE.Vector3; via: THREE.Vector3; to: THREE.Vector3; yaw0: number; pitch0: number; yaw1: number; pitch1: number; fov0: number; fov1: number; t: number; length: number; done?: () => void } | null = null;
  #place: PlaceId | null = "door";
  #fov = 56;
  #idleLook = 10;
  #pointer: { x: number; y: number; startX: number; startY: number; time: number; id: number } | null = null;
  #hotspots: Hotspot[] = [];
  #hovered: Hotspot | null = null;
  #calm = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  paused = false;

  // room
  #lampOn = true;
  #lamp = 1;
  #small = 1;
  #sag = 1;
  #spin = 0.16;
  #glowPaint = { value: 0 };
  #optic = new THREE.Group();
  #sea: ReturnType<typeof buildSea> | null = null;
  #visitor: Visitor | null = null;
  #visit: { t: number; start: number; hold: number; end: number; bearing: number; done: Set<string> } | null = null;
  #dust = dust();
  #parts = new Map<string, THREE.Object3D>();
  #rest = new Map<string, { p: THREE.Vector3; q: THREE.Quaternion }>();
  #button = 0;
  #music = false;
  #musicSpeed = 0;
  #nights = draw.nightsPage();
  #vacancy = { value: new THREE.Color(0.9, 0.55, 0.2) };
  #cubes: THREE.WebGLCubeRenderTarget[] = [];

  // picture
  #ratio = 1;
  #slow = 0;
  #fast = 0;
  #size = new THREE.Vector2(1, 1);

  constructor(canvas: HTMLCanvasElement, hooks: Hooks) {
    this.#canvas = canvas;
    this.#hooks = hooks;
    this.#renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false, depth: false });
    this.#renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the last pass writes sRGB itself
    this.#renderer.toneMapping = THREE.NoToneMapping;
    this.#ratio = Math.min(devicePixelRatio || 1, 1.75);
    this.#aim(PLACES.door);
    this.#listen();
    this.#resize();
    this.#load().catch((error) => {
      if (this.#disposed) return;
      console.error(error);
      hooks.failed("The room could not be loaded.");
    });
  }

  // --- Loading --------------------------------------------------------------------

  async #load() {
    let done = 0;
    const total = TEXTURES.length * 2 + 4 + 5;
    const step = <T>(p: Promise<T>) => p.then((v) => { if (!this.#disposed) this.#hooks.progress(++done / total); return v; });
    const loader = new THREE.TextureLoader(), glb = new GLTFLoader();
    const load = (name: string, srgb: boolean, mips = true) => step(loader.loadAsync(`/room/${name}.webp`).then((t) => {
      t.flipY = false;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (!mips) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
      return t;
    }));
    const textures: Record<string, THREE.Texture> = {};
    const [lens, lamps, ocean, dome, room, moving, wreck, hotel] = await Promise.all([
      load("light_lens", false, false), load("light_lamps", false, false), load("light_ocean", false, false), load("tex/dome", false),
      ...["room", "moving", "wreck", "hotel"].map((n) => step(glb.loadAsync(`/room/${n}.glb`).then((g) => g.scene))),
      step(draw.loadFonts()),
      ...TEXTURES.flatMap((n) => [load(`tex/${n}`, true).then((t) => (textures[n] = t)), load(`tex/${n}_n`, false).then((t) => (textures[`${n}_n`] = t))]),
    ]) as [THREE.Texture, THREE.Texture, THREE.Texture, THREE.Texture, THREE.Group, THREE.Group, THREE.Group, THREE.Group];
    if (this.#disposed) return;

    const maps: LightMaps = { lens, lamps, ocean };
    this.#furnish(room, moving, maps, dome, textures);
    this.#sea = buildSea(textures);
    this.#scene.add(this.#sea.group, this.#dust);
    this.#settleOnFloor(wreck, WRECK.bearing, WRECK.distance, -0.7, (52 * Math.PI) / 180, new THREE.Euler(0.13, 0, 0.045), textures);
    this.#settleOnFloor(hotel, HOTEL.bearing, HOTEL.distance, 0.6, -1.0, new THREE.Euler(), textures);
    this.#takeReflections(textures);
    this.#furnishHotspots();
    this.#resize();

    // Compile everything, including her, before the curtain goes up.
    this.#visitor!.group.visible = true;
    await this.#renderer.compileAsync(this.#scene, this.#camera);
    if (this.#disposed) return;
    this.#draw();
    this.#visitor!.group.visible = false;
    this.#ready = true;
    this.#timer.connect(document);
    this.#timer.reset();
    this.#hooks.ready();
    const loop = (time: number) => { this.#frame = requestAnimationFrame(loop); this.#tick(time); };
    this.#frame = requestAnimationFrame(loop);
  }

  #furnish(room: THREE.Group, moving: THREE.Group, maps: LightMaps, dome: THREE.Texture, textures: Record<string, THREE.Texture>) {
    const bake = makeBaked(maps), cache = new Map<string, THREE.Material>();
    const drawn = (map: THREE.Texture, rough: number, env = 0.4) => bake(new THREE.MeshStandardMaterial({ map, roughness: rough, envMapIntensity: env }));
    const turned = (map: THREE.Texture) => { map.center.set(0.5, 0.5); map.rotation = Math.PI; map.flipY = false; return map; };
    const plain = (map: THREE.Texture) => { map.flipY = false; return map; };
    const special: Record<string, () => THREE.Material> = {
      glow: () => glowing(5.5, "small"),
      ember: () => glowing(3.2, "always"),
      glass: () => new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.3, roughness: 0.04, metalness: 0, envMapIntensity: 1.6, depthWrite: false }),
      red: () => bake(new THREE.MeshStandardMaterial({ color: 0xc01408, roughness: 0.24, envMapIntensity: 1 }), {
        emissive: "totalEmissiveRadiance += vec3(1., .05, .02) * (.10 + .12 * uDark + uAlarm * 2.2);", pars: "uniform float uAlarm;", uniforms: { uAlarm: this.#alarm },
      }),
      dome: () => bake(new THREE.MeshStandardMaterial({ map: dome, roughness: 0.82, envMapIntensity: 0.12 }), {
        pars: "uniform float uPaint; vec3 sky;",
        // Laid out by distance along the curve, so that stars near the rim stay round.
        map: "float up = 1.5707963 - asin(clamp((vWorld.y - 4.84) / 2.45, 0., 1.)); vec2 way = normalize(vWorld.xz) * (.4153 * up - .0393 * up * up * up); sky = texture2D(map, .5 + vec2(-way.x, way.y)).rgb; diffuseColor.rgb = vec3(.018, .040, .095) * (.45 + 1.1 * sky.r); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.46, .50, .40), sky.g * .75); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.20, .27, .30), sky.b * .6);",
        emissive: "totalEmissiveRadiance += (vec3(.42, 1., .66) * sky.g * (1.25 + .25 * sin(uTime * .8 + vWorld.x * 9. + vWorld.z * 7.)) + vec3(.22, .62, .55) * sky.b * .55) * uPaint;",
        uniforms: { uPaint: this.#glowPaint },
      }),
      chart: () => drawn(plain(draw.chart((x, y) => floorHeight(x * 60, y * 60) * 0.14 + 0.9)), 0.8),
      page: () => drawn(plain(draw.logPage()), 0.9, 0.1),
      record: () => drawn(plain(draw.record()), 0.42, 1),
      dial_clock: () => drawn(turned(draw.dial("clock")), 0.5),
      dial_depth: () => drawn(turned(draw.dial("depth")), 0.5),
      dial_gauge: () => drawn(turned(draw.dial("gauge")), 0.5),
      corridor: () => new THREE.MeshBasicMaterial({ map: turned(draw.corridor()), color: new THREE.Color(1.6, 1.6, 1.6) }),
    };
    const make = (name: string): THREE.Material => {
      const known = cache.get(name);
      if (known) return known;
      const s = SURFACES[name];
      let m: THREE.Material;
      if (special[name]) m = special[name]();
      else {
        const pick = (t: THREE.Texture | undefined) => { if (!t) return null; const c = t.clone(); c.repeat.setScalar(1 / (s?.repeat ?? 1)); return c; };
        m = bake(new THREE.MeshStandardMaterial({
          vertexColors: true, color: s?.color ?? 0xffffff, roughness: s?.rough ?? 0.7, metalness: s?.metal ?? 0, envMapIntensity: s?.env ?? 0.5, side: s?.side ?? THREE.FrontSide,
          map: s?.map ? pick(textures[s.map]) : null, normalMap: s?.bump ? pick(textures[`${s.bumps ?? s.map}_n`]) : null, normalScale: new THREE.Vector2(s?.bump ?? 0, -(s?.bump ?? 0)),
        }), name === "paint" ? { vertex: BOARDS } : undefined);
      }
      m.name = name;
      cache.set(name, m);
      return m;
    };
    const dress = (root: THREE.Object3D) => root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = make((mesh.material as THREE.Material).name.split(".")[0]);
      mesh.matrixAutoUpdate = root === moving;
      if ((mesh.material as THREE.Material).transparent) mesh.renderOrder = 15;
    });
    dress(room);
    moving.updateMatrixWorld(true);
    dress(moving);
    for (const o of [...moving.children]) {
      this.#parts.set(o.name, o);
      this.#rest.set(o.name, { p: o.position.clone(), q: o.quaternion.clone() });
    }
    const part = (n: string) => this.#parts.get(n) as THREE.Mesh;
    (part("log_page_r").material as THREE.Material) = drawn(plain(this.#nights.texture), 0.9, 0.1);
    this.#nights.texture.needsUpdate = true;
    part("lens_mantle").material = glowing(16, "lamp");
    // The frame turns with the lens, so no baked light fits it.
    const frame = part("lens_frame").material as THREE.MeshStandardMaterial;
    part("lens_frame").material = bake(new THREE.MeshStandardMaterial({ map: frame.map, normalMap: frame.normalMap, normalScale: frame.normalScale, vertexColors: true, metalness: frame.metalness, roughness: frame.roughness, envMapIntensity: frame.envMapIntensity }), { loose: true });
    part("vacancy").material = new THREE.ShaderMaterial({ uniforms: { c: this.#vacancy, on: U.small }, vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }", fragmentShader: "uniform vec3 c; void main() { gl_FragColor = vec4(c * 3.4, 1.); }" });
    const blades = part("switch_blades");
    blades.attach(part("switch_handle"));
    this.#optic.position.y = LAMP_HEIGHT;
    for (const n of ["lens_glass", "lens_frame", "lens_mantle"]) { const o = part(n); o.position.set(0, 0, 0); this.#optic.add(o); }
    this.#scene.add(room, moving, this.#optic);
    this.#label();
  }

  #alarm = { value: 0 };

  /** Engraved words, laid just above the metal. */
  #label() {
    const plate = (t: THREE.Texture, w: number, h: number, m: THREE.Matrix4, tone = 1) => {
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { map: { value: t }, lamp: U.lamp, small: U.small, tone: { value: tone } },
        vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: "uniform sampler2D map; uniform float lamp, small, tone; varying vec2 vUv; void main() { vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb * (.03 + tone * (.35 * small + .25 * lamp)), c.a * .92); }",
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
      mesh.applyMatrix4(m);
      mesh.renderOrder = 5;
      this.#scene.add(mesh);
    };
    const T = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
    // Blender's z-up space, then the same ladder of transforms as in room.py.
    const Z = new THREE.Matrix4().makeRotationX(-Math.PI / 2), rot = (axis: "X" | "Z", a: number) => (axis === "X" ? new THREE.Matrix4().makeRotationX(a) : new THREE.Matrix4().makeRotationZ(a));
    const facing = (r: number, deg: number, turn = 0) => { const a = (deg * Math.PI) / 180; return Z.clone().multiply(T(r * Math.cos(a), r * Math.sin(a), 0)).multiply(rot("Z", ((deg + 90 + turn) * Math.PI) / 180)); };
    plate(draw.lettering([{ text: "TO THE HOTEL", size: 60, y: 66, spacing: 10 }], 640, 128, "#ecd9a8", "#0c2a22"), 0.5, 0.1, facing(5.2, -90).multiply(T(0, 0.028, 2.32)).multiply(rot("X", -Math.PI / 2)).multiply(rot("Z", Math.PI)));
    const marble = (y: number, text: string) => plate(draw.lettering([{ text, size: 58, y: 48, spacing: 6 }], 192, 96, "#23262b"), 0.1, 0.05, T(0.138, y, 0.6195), 1.2);
    marble(1.265, "LIT"); marble(0.975, "OUT");
    const console = facing(4.3, 8, 6).multiply(T(0, 0.02, 0.97)).multiply(rot("X", (-32 * Math.PI) / 180));
    plate(draw.lettering([{ text: "FOG SIGNAL", size: 60, y: 60, spacing: 10 }], 640, 120, "#ecd9a8"), 0.32, 0.06, console.clone().multiply(T(0, -0.108, 0.0812)).multiply(rot("Z", Math.PI)));
    plate(draw.lettering([{ text: "not to be sounded for sport", size: 44, y: 44, italic: true, spacing: 1 }], 640, 88, "#d8c79a"), 0.32, 0.044, console.clone().multiply(T(0, 0.132, 0.0812)).multiply(rot("Z", Math.PI)));
  }

  #settleOnFloor(root: THREE.Group, bearing: number, distance: number, sink: number, turn: number, lean: THREE.Euler, textures: Record<string, THREE.Texture>) {
    const p = polar(distance, bearing), plate = solidMaterial({ map: textures.crust, bump: textures.crust_n, tile: 0.3, side: THREE.DoubleSide }), lit = solidMaterial({ glow: 4 });
    lit.uniforms.uLife = { value: 1.6 };
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry, n = g.attributes.position.count, glow = (mesh.material as THREE.Material).name.startsWith("glow");
      const c = g.attributes.color, tint = new Float32Array(n * 3), shine = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const rgb = [c.getX(i), c.getY(i), c.getZ(i)].map(Math.sqrt); (glow ? shine : tint).set(rgb, i * 3); }
      g.setAttribute("color", new THREE.BufferAttribute(tint, 3));
      g.setAttribute("aGlow", new THREE.BufferAttribute(shine, 3));
      g.setAttribute("aSway", new THREE.BufferAttribute(new Float32Array(n), 1));
      mesh.material = glow ? lit : plate;
    });
    const hold = new THREE.Group();
    root.rotation.copy(lean);
    hold.add(root);
    hold.rotation.y = turn;
    hold.position.set(p.x, floorHeight(p.x, p.z) + sink, p.z);
    this.#scene.add(hold);
  }

  /** Photographs the finished room twice, lit and dark, for everything that mirrors it. */
  #takeReflections(textures: Record<string, THREE.Texture>) {
    const shoot = (size: number) => { const t = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.#cubes.push(t); return t; };
    const lit = shoot(384), dark = shoot(256);
    const at = new THREE.Vector3(0, 2.0, 1.9);
    U.camera.value.copy(at);
    const take = (target: THREE.WebGLCubeRenderTarget) => { const c = new THREE.CubeCamera(0.1, 200, target); c.position.copy(at); this.#scene.add(c); c.update(this.#renderer, this.#scene); this.#scene.remove(c); };
    this.#optic.visible = false;
    U.lamp.value = 1; U.small.value = 1; U.dark.value = 0;
    take(lit);
    U.lamp.value = 0; U.small.value = 0.02; U.dark.value = 1; U.life.value = 1;
    take(dark);
    U.lamp.value = 1; U.small.value = 1; U.dark.value = 0;
    this.#optic.visible = true;
    // Rough surfaces need a blurred version. The lamp itself belongs in it.
    const mantle = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 6.2, 3.4) }));
    mantle.position.y = LAMP_HEIGHT;
    this.#scene.add(mantle);
    const again = shoot(256);
    take(again);
    this.#scene.remove(mantle);
    const pmrem = new THREE.PMREMGenerator(this.#renderer);
    this.#scene.environment = pmrem.fromCubemap(again.texture).texture;
    pmrem.dispose();
    const cubes = { lit: lit.texture, dark: dark.texture };
    (this.#parts.get("lens_glass") as THREE.Mesh).material = opticGlass(cubes);
    this.#parts.get("lens_glass")!.renderOrder = 22;
    this.#scene.add(panes(cubes));
    this.#visitor = new Visitor(textures, lit.texture);
    this.#scene.add(this.#visitor.group);
  }

  // --- What can be touched -----------------------------------------------------------

  #furnishHotspots() {
    const spot = (name: string) => new THREE.Vector3().setFromMatrixPosition(this.#parts.get(name)!.matrixWorld);
    this.#hotspots = [
      { label: () => (this.#lampOn ? "Put out the lamp" : "Light the lamp"), at: new THREE.Vector3(0, 1.12, 0.66), radius: 0.3, act: () => this.toggleLamp() },
      { label: () => (this.#visit ? "She is on her way" : "Sound the fog signal"), at: spot("red_button"), radius: 0.2, act: () => this.soundHorn() },
      { label: () => "Open the book: stay here", at: polar(4.3, 150, 0.86), radius: 0.36, act: () => this.openBook() },
      { label: () => "Lie down", at: polar(3.9, 50, 0.62), radius: 0.85, act: () => this.goTo("bed") },
      { label: () => "Look through the telescope", at: polar(3.95, 100, 1.45), radius: 0.4, act: () => this.goTo("telescope") },
      { label: () => (this.#music ? "Stop the record" : "Play the record"), at: polar(4.32, 178, 0.95), radius: 0.42, act: () => this.toggleMusic() },
      { label: () => "Sit by the stove", at: polar(3.35, 205, 0.6), radius: 0.48, act: () => this.goTo("chair") },
      { label: () => "Study the chart", at: polar(5.12, -57, 1.95), radius: 0.5, act: () => this.goTo("chart") },
      { label: () => "A letter in a bottle", at: polar(4.62, 153.4, 0.93), radius: 0.16, act: () => this.#hooks.openLetter() },
      { label: () => "The corridor to the other rooms", at: polar(5.1, -90, 1.2), radius: 0.62, act: () => { this.sound.press(); this.#hooks.caption("The wheel turns. Then it turns back. You are not ready to leave."); } },
    ];
  }

  #pick(x: number, y: number) {
    const box = this.#canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, -((y - box.top) / box.height) * 2 + 1), this.#camera);
    if (this.#place === "telescope") return { spot: null, ray: ray.ray };
    let best: Hotspot | null = null, near = Infinity;
    const sphere = new THREE.Sphere(), hit = new THREE.Vector3();
    // The pedestal hides what is behind it.
    const wall = ray.ray.intersectSphere(sphere.set(new THREE.Vector3(0, 0.9, 0), 0.5), hit) ? hit.distanceTo(ray.ray.origin) : Infinity;
    for (const spot of this.#hotspots) {
      if (sphere.set(spot.at, spot.radius).containsPoint(ray.ray.origin)) continue;
      if (!ray.ray.intersectSphere(sphere, hit)) continue;
      const away = hit.distanceTo(ray.ray.origin);
      // Where two overlap, the one pointed at more squarely wins: the bottle, not the book beside it.
      const d = away + 0.8 * (ray.ray.distanceToPoint(spot.at) / spot.radius);
      if (d < near && away < wall + 0.25) { near = d; best = spot; }
    }
    return { spot: best, ray: ray.ray };
  }

  // --- What the guest can do ------------------------------------------------------------

  toggleLamp(on = !this.#lampOn) {
    if (!this.#ready) return;
    this.sound.wake();
    this.#lampOn = on;
    this.sound.switch(on);
    this.#hooks.lamp(on);
  }

  toggleMusic(on = !this.#music) {
    if (!this.#ready) return;
    this.sound.wake();
    this.#music = on;
    this.sound.gramophone(on);
    this.#hooks.music(on);
  }

  openBook() {
    if (!this.#ready) return;
    this.sound.wake();
    this.goTo("desk", () => this.#hooks.openBook());
  }

  soundHorn() {
    if (!this.#ready) return;
    this.sound.wake();
    if (this.#visit) return;
    const button = new THREE.Vector3().setFromMatrixPosition(this.#parts.get("red_button")!.matrixWorld);
    if (this.#eye.distanceTo(button) < 1.7 && this.#fov > 40) this.#press();
    else this.goTo("horn", () => this.#press());
  }

  #press() {
    if (this.#visit) return;
    // She comes to the window the guest is looking out of.
    const look = this.#gaze(), flat = new THREE.Vector2(look.x, look.z).normalize(), p = new THREE.Vector2(this.#eye.x, this.#eye.z);
    const b = p.dot(flat), reach = -b + Math.sqrt(Math.max(0, b * b - p.lengthSq() + 27));
    let deg = (Math.atan2(-(p.y + flat.y * reach), p.x + flat.x * reach) * 180) / Math.PI;
    deg = ((deg % 360) + 360) % 360;
    if (deg > 200 && deg < 340) deg = deg < 270 ? 200 : 340;
    // Between the bars, and not behind the pipes of the fog signal.
    const gaps = Array.from({ length: 11 }, (_, i) => -20 + i * 22).filter((g) => Math.abs(g - 8) > 12);
    const apart = (g: number) => Math.abs(((deg - g + 540) % 360) - 180);
    const gap = polar(5.2, gaps.reduce((best, g) => (apart(g) < apart(best) ? g : best)));
    // From the guest's eye through that gap, out to where hers will be.
    const out = new THREE.Vector2(gap.x, gap.z).sub(p).normalize(), c = p.dot(out), far = -c + Math.sqrt(Math.max(0, c * c - p.lengthSq() + 8.4 * 8.4));
    const bearing = Math.atan2(-(p.y + out.y * far), p.x + out.x * far), plan = this.#visitor!.plan(bearing);
    this.#visit = { t: 0, ...plan, bearing, done: new Set() };
    this.sound.press();
    this.#hooks.visit(true);
  }

  setNights(nights: draw.Night[] | null) {
    this.#nights.draw(nights);
    const tonight = nights?.[0];
    if (tonight) this.#vacancy.value.set(...(tonight.available ? [0.12, 1, 0.34] : [1, 0.12, 0.05]) as [number, number, number]);
  }

  goTo(id: PlaceId, done?: () => void) {
    if (!this.#ready) return;
    const place = PLACES[id], to = place.eye.clone(), from = this.#eye.clone();
    const { yaw, pitch } = this.#angles(place);
    // Walk round the lamp, not through it.
    const via = from.clone().lerp(to, 0.5), r = Math.hypot(via.x, via.z);
    if (r < 2.1 && from.distanceTo(to) > 1.5) {
      const side = r > 0.05 ? new THREE.Vector3(via.x / r, 0, via.z / r) : new THREE.Vector3(to.z - from.z, 0, from.x - to.x).normalize();
      via.addScaledVector(side, (2.4 - r) * 1.6);
    }
    let turn = yaw - this.#yaw;
    turn = ((((turn + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
    const length = clamp(0.7 + from.distanceTo(to) * 0.22 + Math.abs(turn) * 0.18, 0.7, 2.4);
    this.#flight = { from, via, to, yaw0: this.#yaw, pitch0: this.#pitch, yaw1: this.#yaw + turn, pitch1: pitch, fov0: this.#fov, fov1: place.fov ?? 56, t: 0, length, done };
    this.#walk = null;
    this.#place = id;
    this.#hooks.place(id);
  }

  /** Gets up from the bed, the chair or the telescope. */
  standUp() {
    if (!this.#place || !PLACES[this.#place].still) return;
    const p = this.#eye.clone().setY(EYE_HEIGHT);
    if (this.#place === "bed") p.copy(polar(2.6, 62, EYE_HEIGHT));
    if (this.#place === "telescope") p.copy(polar(3.1, 96, EYE_HEIGHT));
    if (this.#place === "desk") p.copy(polar(2.85, 150, EYE_HEIGHT));
    if (this.#place === "chair") p.copy(polar(2.6, 212, EYE_HEIGHT));
    const look = this.#gaze().setY(0).normalize().multiplyScalar(3).add(p).setY(EYE_HEIGHT);
    const { yaw } = this.#angles({ eye: p, look });
    let turn = yaw - this.#yaw;
    turn = ((((turn + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
    this.#flight = { from: this.#eye.clone(), via: this.#eye.clone().lerp(p, 0.5), to: p, yaw0: this.#yaw, pitch0: this.#pitch, yaw1: this.#yaw + turn, pitch1: 0, fov0: this.#fov, fov1: 56, t: 0, length: 0.9 };
    this.#place = null;
    this.#hooks.place(null);
  }

  #angles(place: Place) {
    const d = place.look.clone().sub(place.eye).normalize();
    return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(clamp(d.y, -1, 1)) };
  }
  #aim(place: Place) {
    const a = this.#angles(place);
    this.#yaw = a.yaw;
    this.#pitch = a.pitch;
  }
  #gaze() {
    const c = Math.cos(this.#pitch);
    return new THREE.Vector3(-Math.sin(this.#yaw) * c, Math.sin(this.#pitch), -Math.cos(this.#yaw) * c);
  }

  // --- Mouse and keys -----------------------------------------------------------------

  #listen() {
    const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K, fn: (e: HTMLElementEventMap[K]) => void) =>
      target.addEventListener(type, fn as EventListener, { signal: this.#abort.signal, passive: false });
    on(this.#canvas, "pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      this.sound.wake();
      this.#canvas.focus({ preventScroll: true });
      this.#pointer = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, time: performance.now(), id: e.pointerId };
      this.#canvas.setPointerCapture(e.pointerId);
      this.#hooks.moved();
    });
    on(this.#canvas, "pointermove", (e) => {
      const p = this.#pointer;
      if (p && p.id === e.pointerId) {
        const k = (0.0034 * this.#fov) / 60, dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (Math.hypot(p.x - p.startX, p.y - p.startY) > 4) { this.#turn.x += dx * k; this.#turn.y += dy * k; this.#idleLook = 0; this.#hover(null, 0, 0); }
        return;
      }
      if (e.pointerType === "mouse" && this.#ready && !this.#flight) this.#hover(this.#pick(e.clientX, e.clientY).spot, e.clientX, e.clientY);
    });
    const up = (e: PointerEvent) => {
      const p = this.#pointer;
      this.#pointer = null;
      if (!p || !this.#ready || e.type === "pointercancel") return;
      if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 6 || performance.now() - p.time > 600) return;
      const { spot, ray } = this.#pick(e.clientX, e.clientY);
      if (spot) { spot.act(); this.#hover(null, 0, 0); return; }
      if (this.#place && PLACES[this.#place].still) { this.standUp(); return; }
      const t = -ray.origin.y / ray.direction.y;
      if (ray.direction.y < -0.05 && t < 12) {
        const q = ray.origin.clone().addScaledVector(ray.direction, t);
        if (Math.hypot(q.x, q.z) < 5) { settle(q); this.#walk = q; }
      }
    };
    on(this.#canvas, "pointerup", up);
    on(this.#canvas, "pointercancel", up);
    on(this.#canvas, "pointerleave", () => this.#hover(null, 0, 0));
    on(this.#canvas, "contextmenu", (e) => e.preventDefault());
    on(window, "keydown", (e) => {
      if (this.paused || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      const code = e.code;
      if (/^(Key[WASDQE]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(code)) {
        if (code.startsWith("Arrow")) e.preventDefault();
        this.#keys.add(code);
        this.sound.wake();
        this.#hooks.moved();
        if (!code.startsWith("Shift") && this.#place && PLACES[this.#place].still && !this.#flight) this.standUp();
      }
      if (code === "Escape") this.standUp();
      if (code === "KeyL" && !e.repeat) this.toggleLamp();
    });
    on(window, "keyup", (e) => this.#keys.delete(e.code));
    window.addEventListener("blur", () => this.#keys.clear(), { signal: this.#abort.signal });
    window.addEventListener("resize", () => this.#resize(), { signal: this.#abort.signal });
    this.#canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.#hooks.failed("The picture was lost. Reload the page to bring it back."); }, { signal: this.#abort.signal });
  }

  #hover(spot: Hotspot | null, x: number, y: number) {
    if (spot === this.#hovered && !spot) return;
    this.#hovered = spot;
    this.#canvas.style.cursor = spot ? "pointer" : "grab";
    this.#hooks.hover(spot?.label() ?? null, x, y);
  }

  /** Leaves everything the guest had pressed. Used when a panel opens over the room. */
  release() { this.#keys.clear(); this.#walk = null; this.#pointer = null; this.#hover(null, 0, 0); }

  // --- Every frame ----------------------------------------------------------------------

  #tick(now: number) {
    this.#timer.update(now);
    const dt = Math.min(this.#timer.getDelta(), 0.1);
    U.time.value += dt;
    this.#moveGuest(dt);
    const shake = this.#playVisit(dt);
    this.#light(dt);
    this.#animate(dt);
    this.sound.update(dt, U.lamp.value);

    const c = this.#camera;
    c.position.copy(this.#eye);
    if (!this.#calm && shake > 0) {
      const t = U.time.value * 34;
      c.position.x += (Math.sin(t * 1.1) + Math.sin(t * 1.93)) * 0.004 * shake;
      c.position.y += (Math.sin(t * 1.31 + 1) + Math.sin(t * 2.2)) * 0.004 * shake;
    }
    c.rotation.set(this.#pitch, this.#yaw, 0, "YXZ");
    if (this.#place === "bed" && !this.#calm) c.position.y += Math.sin(U.time.value * 0.9) * 0.004;
    const aspect = this.#size.x / this.#size.y, fov = aspect < 1 ? 2 * Math.atan(Math.tan((this.#fov * Math.PI) / 360) / Math.max(aspect, 0.62)) * (180 / Math.PI) : this.#fov;
    if (Math.abs(c.fov - fov) > 0.01) { c.fov = fov; c.updateProjectionMatrix(); this.#sizePoints(); }
    U.camera.value.copy(c.position);
    this.#draw();
    this.#keepSmooth(dt);
  }

  #draw() {
    this.#post.uniforms.time.value = U.time.value % 1;
    this.#post.render(this.#renderer, this.#scene, this.#camera);
  }

  #moveGuest(dt: number) {
    this.#idleLook += dt;
    const f = this.#flight;
    if (f) {
      f.t = Math.min(1, f.t + dt / f.length);
      const k = f.t * f.t * f.t * (f.t * (f.t * 6 - 15) + 10), a = f.from.clone().lerp(f.via, k), b = f.via.clone().lerp(f.to, k);
      this.#eye.copy(a.lerp(b, k));
      this.#yaw = f.yaw0 + (f.yaw1 - f.yaw0) * k;
      this.#pitch = f.pitch0 + (f.pitch1 - f.pitch0) * k;
      this.#fov = f.fov0 + (f.fov1 - f.fov0) * (f.fov1 < f.fov0 ? smoothstep(0.7, 1, f.t) : smoothstep(0, 0.4, f.t));
      this.#turn.set(0, 0);
      if (f.t >= 1) { this.#flight = null; f.done?.(); }
      this.#scope(this.#place === "telescope" ? smoothstep(0.72, 0.98, f.t) : f.fov0 < 30 ? 1 - smoothstep(0, 0.3, f.t) : 0);
      return;
    }
    // Turning keeps a little momentum.
    const take = 1 - Math.exp(-dt * 22);
    this.#yaw += this.#turn.x * take;
    this.#pitch = clamp(this.#pitch + this.#turn.y * take, -1.35, 1.45);
    this.#turn.multiplyScalar(1 - take);
    const key = (...k: string[]) => (k.some((x) => this.#keys.has(x)) ? 1 : 0);
    this.#yaw += (key("ArrowLeft", "KeyQ") - key("ArrowRight", "KeyE")) * dt * 1.7;
    if (this.#place && PLACES[this.#place].still) {
      if (this.#place === "telescope") {
        const home = this.#angles(PLACES.telescope);
        this.#yaw = clamp(this.#yaw, home.yaw - 0.34, home.yaw + 0.34);
        this.#pitch = clamp(this.#pitch, home.pitch - 0.14, home.pitch + 0.2);
      }
      return;
    }
    const ahead = key("KeyW", "ArrowUp") - key("KeyS", "ArrowDown"), aside = key("KeyD") - key("KeyA");
    const step = new THREE.Vector3();
    if (ahead || aside) {
      this.#walk = null;
      step.set(-Math.sin(this.#yaw) * ahead + Math.cos(this.#yaw) * aside, 0, -Math.cos(this.#yaw) * ahead - Math.sin(this.#yaw) * aside).normalize();
    } else if (this.#walk) {
      step.copy(this.#walk).sub(this.#eye).setY(0);
      if (step.length() < 0.06) { this.#walk = null; step.set(0, 0, 0); } else step.normalize();
    }
    this.#pace = approach(this.#pace, step.lengthSq() ? (this.#keys.has("ShiftLeft") || this.#keys.has("ShiftRight") ? 3.6 : 2.1) : 0, 9, dt);
    if (step.lengthSq()) this.#heading.copy(step);
    if (this.#pace > 0.03) {
      if (this.#place) { this.#place = null; this.#hooks.place(null); }
      const before = this.#eye.clone();
      let left = this.#pace * dt;
      while (left > 0) { const d = Math.min(left, 0.12); this.#eye.addScaledVector(this.#heading, d); settle(this.#eye); left -= d; }
      const went = Math.hypot(this.#eye.x - before.x, this.#eye.z - before.z);
      if (this.#walk && went < this.#pace * dt * 0.15) this.#walk = null;
      const was = Math.floor(this.#stride);
      this.#stride += went / 0.72;
      if (Math.floor(this.#stride) !== was) this.sound.step(clamp(this.#pace / 2.1, 0.5, 1.3));
    }
    const bob = this.#calm ? 0 : Math.abs(Math.sin(this.#stride * Math.PI)) * 0.022 * Math.min(1, this.#pace / 2);
    this.#eye.y = approach(this.#eye.y, EYE_HEIGHT + bob, 12, dt);
  }
  #pace = 0;
  #heading = new THREE.Vector3();

  #scope(k: number) { this.#post.uniforms.scope.value = k; U.clear.value = k; }

  /** Runs the visit and returns how much the floor trembles. */
  #playVisit(dt: number) {
    const v = this.#visit, her = this.#visitor!;
    U.shock.value.y = Math.max(0, U.shock.value.y - dt * 0.42);
    U.shock.value.x += dt * 24;
    if (!v) return 0;
    v.t += dt;
    const t = v.t, once = (name: string, at: number, fn: () => void) => { if (t >= at && !v.done.has(name)) { v.done.add(name); fn(); } };
    const side = () => { const d = her.eye.clone().sub(this.#eye).normalize(), right = new THREE.Vector3(Math.cos(this.#yaw), 0, -Math.sin(this.#yaw)); return clamp(d.dot(right) * 1.2, -1, 1); };
    once("horn", 0.18, () => this.sound.horn());
    once("ring", 0.3, () => U.shock.value.set(0, 1));
    once("ring2", 2.8, () => U.shock.value.set(0, 1.25));
    once("quiet", VISIT.silence + 0.6, () => this.#hooks.caption("The small lights outside go out, one after another."));
    once("answer", VISIT.answer, () => { her.eye.copy(polar(70, 100)); this.sound.answer(0, 0.4 * (Math.random() < 0.5 ? -1 : 1)); });
    once("answer2", VISIT.answer + 0.8, () => this.#hooks.caption("A long way off, something answers. The same two notes."));
    once("comes", VISIT.comes, () => { her.group.visible = true; her.lids = 0; her.pupil = 0.95; });
    once("hush", VISIT.comes + 5.5, () => { this.#hooks.caption(null); this.sound.passing(15, 0.9); });
    once("purr", VISIT.arrives - 0.5, () => this.sound.purr(VISIT.leaves - VISIT.arrives + 2));
    once("sing", VISIT.turns + 1.2, () => this.sound.answer(1, side()));
    once("caption", VISIT.turns + 1, () => this.#hooks.caption("She shines the way the lamp shines. She thinks it is one of her own."));
    once("hush2", VISIT.turns + 7, () => this.#hooks.caption(null));
    once("goes", VISIT.leaves, () => this.sound.passing(11, 0.8));
    once("last", VISIT.leaves + 8.5, () => this.sound.answer(0.15, side()));
    once("button", VISIT.over - 0.8, () => this.sound.release());

    if (t > VISIT.comes) {
      if (t < VISIT.arrives) { const k = (t - VISIT.comes) / (VISIT.arrives - VISIT.comes); her.head = v.start + (v.hold - v.start) * (1 - Math.pow(1 - k, 2.1)); }
      else if (t < VISIT.leaves) her.head = v.hold + 0.12 * Math.sin((t - VISIT.arrives) * 0.5);
      else her.head = Math.min(v.end + 60, v.hold + 1.35 * Math.pow(t - VISIT.leaves, 2));
      const look = U.camera.value;
      let lids = smoothstep(VISIT.opens, VISIT.opens + 1.7, t);
      for (const [at, long] of [[VISIT.turns - 1.2, 0.28], [VISIT.leaves - 4.2, 0.9]]) lids *= 1 - Math.max(0, 1 - Math.abs(t - at) / long);
      lids *= 1 - 0.75 * smoothstep(VISIT.leaves - 1.2, VISIT.leaves + 0.6, t);
      her.lids = lids;
      const glare = U.lamp.value * (0.4 + 0.6 * Math.pow(Math.max(0, Math.cos((bearingOf(her.eye) - U.beam.value) * 4)), 8));
      her.dilate(t < VISIT.opens + 1 ? 0.95 : clamp(0.62 - glare * 0.6, 0.08, 1), dt);
      const beat = smoothstep(VISIT.turns, VISIT.turns + 2.5, t) * (1 - smoothstep(VISIT.leaves + 3, VISIT.leaves + 7, t));
      U.visitorColor.value.lerpColors(BLUE, AMBER, beat);
      her.setPulse(t * (2.2 - beat * 1.0));
      her.shine = smoothstep(VISIT.comes, VISIT.comes + 3, t) * (0.75 + beat * 0.55 * (0.5 + 0.5 * Math.sin(t * 2.1)));
      const close = smoothstep(26, 9, her.eye.length());
      U.visitor.value.w = close * her.shine * 0.62;
      her.update(dt, t, look);
      this.#watch(her.eye, t, dt);
    }
    if (t >= VISIT.over) {
      this.#visit = null;
      her.group.visible = false;
      U.visitor.value.w = 0;
      this.#hooks.visit(false);
      return 0;
    }
    return (1 - smoothstep(3.6, 4.4, t)) * smoothstep(0.2, 0.4, t) + 0.35 * smoothstep(VISIT.comes + 5, VISIT.arrives - 4, t) * (1 - smoothstep(VISIT.arrives - 3, VISIT.arrives, t)) * 0.8;
  }

  /** Turns the guest's head gently towards her, unless they are looking for themselves. */
  #watch(eye: THREE.Vector3, t: number, dt: number) {
    if (this.paused || this.#flight || this.#idleLook < 2.2 || this.#place === "telescope" || t > VISIT.leaves + 1) return;
    const d = eye.clone().sub(this.#eye);
    let want = Math.atan2(-d.x, -d.z) - this.#yaw;
    want = ((((want + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
    const strength = smoothstep(VISIT.arrives - 7, VISIT.arrives - 1, t) * 1.5;
    this.#yaw += clamp(want * strength, -0.9, 0.9) * dt;
    this.#pitch += (Math.atan2(d.y, Math.hypot(d.x, d.z)) - this.#pitch) * strength * 0.6 * dt;
  }

  #light(dt: number) {
    const t = this.#visit?.t ?? 0, seen = !!this.#visit;
    const horn = seen ? smoothstep(0.2, 0.5, t) * (1 - smoothstep(3.6, 4.4, t)) : 0;
    const near = seen ? smoothstep(VISIT.comes, VISIT.comes + 6, t) * (1 - smoothstep(VISIT.leaves + 2, VISIT.leaves + 8, t)) : 0;
    this.#sag = 1 - horn * (0.22 + 0.2 * Math.random()) - near * 0.52;
    // A lamp this size takes a moment to warm up, and to let go.
    this.#lamp = approach(this.#lamp, this.#lampOn ? 1 : 0, this.#lampOn ? 2.4 : 4.5, dt);
    this.#small = approach(this.#small, this.#lampOn ? 1 : 0.012, 9, dt);
    const flicker = this.#lampOn && this.#lamp < 0.9 ? 0.86 + 0.14 * Math.sin(U.time.value * 47) * Math.sin(U.time.value * 31) : 1;
    U.lamp.value = this.#lamp * this.#sag * flicker;
    U.small.value = this.#small * (0.25 + 0.75 * this.#sag);
    U.dark.value = approach(U.dark.value, this.#lampOn ? 0 : 1, this.#lampOn ? 2.2 : 0.75, dt);
    this.#glowPaint.value = Math.pow(U.dark.value, 1.4) * 1.15;
    const hush = seen ? smoothstep(VISIT.silence, VISIT.silence + 1.8, t) * (1 - smoothstep(VISIT.leaves + 7, VISIT.over, t)) : 0;
    U.life.value = (0.3 + 0.7 * U.dark.value) * (1 - 0.97 * hush);
    this.#spin = approach(this.#spin, near > 0.3 ? 0.05 : 0.16, 0.8, dt);
    U.beam.value = (U.beam.value + this.#spin * dt * (0.1 + 0.9 * Math.min(1, this.#lamp * 1.4))) % (Math.PI * 2);
    this.#optic.rotation.y = U.beam.value;
    this.#post.uniforms.exposure.value = 1.02 + 1.15 * U.dark.value + near * 0.5 * (1 - U.dark.value);
    this.#post.uniforms.fade.value = Math.max(0, this.#post.uniforms.fade.value - dt / 1.6);
    const down = seen && t < VISIT.over - 0.8;
    this.#button = approach(this.#button, down ? 1 : 0, down ? 30 : 14, dt);
    this.#alarm.value = this.#button * (0.65 + 0.35 * Math.sin(U.time.value * 3));
  }

  #animate(dt: number) {
    const part = (n: string) => this.#parts.get(n)!, rest = (n: string) => this.#rest.get(n)!, time = U.time.value;
    this.#lever = approach(this.#lever, this.#lampOn ? 0 : 2.15, 13, dt);
    part("switch_blades").quaternion.copy(rest("switch_blades").q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.#lever));
    const b = part("red_button"), axis = new THREE.Vector3(0, 1, 0).applyQuaternion(rest("red_button").q);
    b.position.copy(rest("red_button").p).addScaledVector(axis, -0.024 * this.#button);
    const run = Math.min(1, this.#lamp * 1.4) * dt * (this.#spin / 0.16);
    for (const [n, w] of [["gear_a", 0.5], ["gear_b", -0.38], ["gear_c", 0.82], ["gear_d", 1.1]] as const) part(n).rotateY(w * run);
    this.#musicSpeed = approach(this.#musicSpeed, this.#music ? 1 : 0, 2.2, dt);
    part("record").rotateY(-this.#musicSpeed * dt * 7.5);
    const now = new Date(), minutes = now.getMinutes() + now.getSeconds() / 60, hours = (now.getHours() % 12) + minutes / 60;
    this.#point("clock_minute", (minutes / 60) * Math.PI * 2, 0.038);
    this.#point("clock_hour", (hours / 12) * Math.PI * 2, 0.024);
    const horn = this.#visit && this.#visit.t < 4 ? smoothstep(0, 3.6, this.#visit.t) : 0;
    this.#air = approach(this.#air, horn, horn ? 6 : 0.12, dt);
    this.#point("gauge_needle", (-135 + 2.7 * (86 - 62 * this.#air + Math.sin(time * 9) * 0.25)) * (Math.PI / 180), 0.028);
  }

  /** Turns a hand clockwise from twelve. Its middle lies `reach` metres from the pin it turns on. */
  #point(name: string, angle: number, reach: number) {
    const hand = this.#parts.get(name) as THREE.Mesh, { p, q } = this.#rest.get(name)!;
    let axis = this.#axes.get(name);
    if (!axis) {
      hand.geometry.computeBoundingBox();
      const size = hand.geometry.boundingBox!.getSize(new THREE.Vector3()), thin = Math.min(size.x, size.y, size.z);
      axis = new THREE.Vector3(+(size.x === thin), +(size.y === thin), +(size.z === thin)).applyQuaternion(q);
      if (axis.x * p.x + axis.z * p.z > 0) axis.negate(); // towards the middle of the room
      this.#axes.set(name, axis);
    }
    const turn = new THREE.Quaternion().setFromAxisAngle(axis, -angle), up = new THREE.Vector3(0, reach, 0);
    hand.quaternion.copy(turn).multiply(q);
    hand.position.copy(p).add(up).add(up.applyQuaternion(turn)); // in the model the hands hang down from the pin
  }
  #axes = new Map<string, THREE.Vector3>();
  #lever = 0;
  #air = 0;

  // --- Picture size ---------------------------------------------------------------------

  #resize() {
    const w = Math.max(1, this.#canvas.clientWidth), h = Math.max(1, this.#canvas.clientHeight);
    this.#size.set(w, h);
    this.#renderer.setPixelRatio(this.#ratio);
    this.#renderer.setSize(w, h, false);
    const px = this.#renderer.getDrawingBufferSize(new THREE.Vector2());
    this.#post.setSize(px.x, px.y);
    this.#camera.aspect = w / h;
    this.#camera.updateProjectionMatrix();
    this.#sizePoints();
  }
  #sizePoints() {
    const px = (this.#size.y * this.#ratio) / (2 * Math.tan((this.#camera.fov * Math.PI) / 360));
    this.#sea?.setPixels(px);
    ((this.#dust.material as THREE.ShaderMaterial).uniforms.uPixels as { value: number }).value = px;
  }

  /** Fewer pixels when the machine cannot keep up, more when it can. */
  #keepSmooth(dt: number) {
    if (document.hidden || dt >= 0.1) return;
    this.#slow = dt > 1 / 48 ? this.#slow + dt : Math.max(0, this.#slow - dt * 0.5);
    this.#fast = dt < 1 / 57 ? this.#fast + dt : 0;
    const top = Math.min(devicePixelRatio || 1, 1.75);
    if (this.#slow > 0.9 && this.#ratio > 0.6) { this.#ratio = Math.max(0.6, this.#ratio * 0.84); this.#slow = 0; this.#fast = -20; this.#resize(); }
    else if (this.#fast > 12 && this.#ratio < top) { this.#ratio = Math.min(top, this.#ratio * 1.1); this.#fast = 0; this.#resize(); }
  }

  dispose() {
    this.#disposed = true;
    cancelAnimationFrame(this.#frame);
    this.#abort.abort();
    this.#timer.dispose();
    this.sound.close();
    this.#scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); for (const x of [m.material].flat()) x?.dispose?.(); });
    this.#cubes.forEach((c) => c.dispose());
    this.#post.dispose();
    this.#renderer.dispose();
  }
}
