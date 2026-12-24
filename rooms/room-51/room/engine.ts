import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";
import { ATLASES, loadAssets } from "./assets";
import { RoomAudio } from "./audio";
import { NightPorter } from "./cat";
import { DRAWER_COUNT, Drawers, type DrawerNight } from "./drawers";
import { Bulbs, Dust, Flames, PaperBurst, crystalMaterial, glassMaterial, motes, steam, waterMaterial } from "./effects";
import { furLight, growFur } from "./fur";
import { Reflections, RoomProbe, type LightmapSet, bakedMaterial, probeMaterial, roomLight } from "./light";
import { Lobby } from "./lobby";
import { HERO, PLACES } from "./places";
import { Post } from "./post";
import { Resolution } from "./resolution";
import { Surprise } from "./surprise";
import { Walker, pose } from "./walker";

THREE.Mesh.prototype.raycast = acceleratedRaycast;
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;

export interface RoomEvents {
  onProgress: (share: number) => void;
  onStage: (stage: "arriving" | "inside") => void;
  onHover: (name: string | null, x: number, y: number, night: DrawerNight | null) => void;
  onHit: (name: string, night: DrawerNight | null) => void;
  onLamps: (on: boolean) => void;
  onSurprise: (active: boolean) => void;
  /** The guest walked or looked around for the first time. */
  onMoved: () => void;
  /** The guest walked away from the thing they were looking at. */
  onLeft: () => void;
}

export interface RoomHandle {
  readonly audio: RoomAudio;
  setNights: (nights: DrawerNight[]) => void;
  setChosen: (dates: string[], preview: string | null) => void;
  goTo: (place: string) => void;
  toggleLamps: () => void;
  ringPorter: () => void;
  skip: () => void;
  /** Keeps the middle of the view clear of what covers the picture: `right` and `bottom` in pixels. */
  setCover: (right: number, bottom: number) => void;
  dispose: () => void;
}

const smooth = THREE.MathUtils.smoothstep;
const mix = THREE.MathUtils.lerp;

/** Something that hangs: a damped spring for its tilt. */
class Pendulum {
  readonly angle = new THREE.Vector2();
  readonly #speed = new THREE.Vector2();
  readonly #stiffness: number;
  readonly #damping: number;
  constructor(stiffness: number, damping: number) {
    this.#stiffness = stiffness;
    this.#damping = damping;
  }
  push(x: number, y: number) {
    this.#speed.x += x;
    this.#speed.y += y;
  }
  update(dt: number) {
    this.#speed.addScaledVector(this.angle, -this.#stiffness * dt).multiplyScalar(Math.exp(-this.#damping * dt));
    this.angle.addScaledVector(this.#speed, dt);
  }
}

export async function createRoom(canvas: HTMLCanvasElement, events: RoomEvents, options: { arrive: boolean; calm: boolean; signal: AbortSignal }): Promise<RoomHandle> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor("#050302");
  const assets = await loadAssets(events.onProgress);
  if (options.signal.aborted) {
    renderer.dispose();
    throw new DOMException("closed", "AbortError");
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(57, 1, 0.045, 320);
  const reflections = new Reflections(renderer);
  const probes = {
    middle: new RoomProbe(new THREE.Vector3(0, 1.5, 0.2)),
    lamp: new RoomProbe(new THREE.Vector3(0, 2.1, 0.4)),
    desk: new RoomProbe(new THREE.Vector3(-2.75, 1.0, 0.95)),
    tree: new RoomProbe(new THREE.Vector3(-2.95, 2.1, -0.25)),
    bath: new RoomProbe(new THREE.Vector3(2.55, 1.45, -1.9)),
    cradle: new RoomProbe(new THREE.Vector3(1.75, 0.85, 1.3)),
    gift: new RoomProbe(new THREE.Vector3(0, 0.6, -1.1)),
    watch: new RoomProbe(new THREE.Vector3(2.7, 2.4, -2.75)),
  };
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const pickable: THREE.Object3D[] = [];
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // ---------------------------------------------------------------- the model

  const parts = new Map<string, THREE.Object3D>();
  assets.room.updateMatrixWorld(true);
  assets.room.traverse((o) => {
    if (o.name && !parts.has(o.name)) parts.set(o.name, o);
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshStandardMaterial;
    m.envMap = reflections.placeholder;
    for (const map of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) {
      if (!map) continue;
      map.anisotropy = anisotropy;
      textures.add(map);
    }
  });
  const part = (name: string) => {
    const o = parts.get(name);
    if (!o) throw new Error(`The room model has no part "${name}".`);
    return o;
  };
  /** Extras are on the named node; meshes with several materials sit below it. */
  const tag = (o: THREE.Object3D | null, key: string): string | undefined => {
    for (let p = o; p; p = p.parent) if (p.userData[key] !== undefined) return p.userData[key] as string;
    return undefined;
  };
  const meshesOf = (o: THREE.Object3D) => {
    const list: THREE.Mesh[] = [];
    o.traverse((c) => c instanceof THREE.Mesh && list.push(c));
    return list;
  };

  const bakedCache = new Map<string, THREE.MeshStandardMaterial>();
  const baked = (source: THREE.MeshStandardMaterial, atlas: string) => {
    const key = `${source.uuid}/${atlas}`;
    let m = bakedCache.get(key);
    if (!m) {
      m = bakedMaterial(source, assets.light[atlas as (typeof ATLASES)[number]] as LightmapSet);
      bakedCache.set(key, m);
      materials.add(m);
    }
    return m;
  };
  const glass = glassMaterial(reflections);
  const crystal = crystalMaterial(reflections);
  materials.add(glass).add(crystal);
  const glows = new Map<string, THREE.MeshBasicMaterial>();

  const room = new THREE.Group();
  const outside = new THREE.Group();
  scene.add(room, outside);

  // Static things are merged into one mesh per material. The originals stay behind, unseen, to be pointed at.
  const batches = new Map<THREE.Material, { geometry: THREE.BufferGeometry[]; outside: boolean }>();
  const flat = (mesh: THREE.Mesh) => {
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2], ["uv1", 2]] as const) {
      const source = mesh.geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
      const count = mesh.geometry.getAttribute("position").count;
      const data = new Float32Array(count * size);
      if (source) for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) data[i * size + k] = source.getComponent(i, k);
      g.setAttribute(name, new THREE.BufferAttribute(data, size));
    }
    g.setIndex(mesh.geometry.index ? Array.from(mesh.geometry.index.array) : Array.from({ length: mesh.geometry.getAttribute("position").count }, (_, i) => i));
    return g.applyMatrix4(mesh.matrixWorld);
  };
  const movers: THREE.Object3D[] = [];
  for (const node of parts.values()) {
    const role = node.userData.role as string | undefined;
    if (!role || role === "marker" || node.name.startsWith("P_")) continue;
    const atlas = node.userData.atlas as string;
    for (const mesh of meshesOf(node)) {
      if (tag(mesh.parent, "role") && mesh !== node && mesh.userData.role && mesh.userData.role !== role) continue;
      const source = mesh.material as THREE.MeshStandardMaterial;
      if (role === "static") {
        const material = baked(source, atlas);
        const batch = batches.get(material) ?? { geometry: [], outside: atlas === "outside" };
        batch.geometry.push(flat(mesh));
        batches.set(material, batch);
        if (atlas !== "outside") {
          mesh.geometry.computeBoundsTree();
          pickable.push(mesh);
        }
      } else if (source.name === "glass") {
        mesh.material = glass;
        mesh.renderOrder = 3;
      } else if (source.name === "crystal") mesh.material = crystal;
      else if (node.userData.lit === "glow") {
        const m = new THREE.MeshBasicMaterial({ color: source.emissive.getHex() ? source.emissive : source.color });
        mesh.material = m;
        glows.set(node.name, m);
        materials.add(m);
      } else if (node.userData.lit === "bake") mesh.material = baked(source, atlas);
    }
    if (role === "dynamic") movers.push(node);
  }
  for (const [material, batch] of batches) {
    const merged = mergeGeometries(batch.geometry);
    batch.geometry.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, material);
    mesh.matrixAutoUpdate = false;
    (batch.outside ? outside : room).add(mesh);
  }
  for (const node of movers) {
    room.attach(node);
    if (tag(node, "hit") && !node.name.startsWith("D_gift"))
      for (const mesh of meshesOf(node)) {
        mesh.geometry.computeBoundsTree();
        pickable.push(mesh);
      }
  }
  const lit = (name: string, probe: RoomProbe) => {
    const cache = new Map<THREE.Material, THREE.Material>();
    for (const mesh of meshesOf(part(name))) {
      const source = mesh.material as THREE.MeshStandardMaterial;
      if (!(source instanceof THREE.MeshStandardMaterial)) continue;
      const m = cache.get(source) ?? probeMaterial(source, probe);
      cache.set(source, m);
      materials.add(m);
      mesh.material = m;
    }
  };

  // ---------------------------------------------------------------- moving parts

  const chandelier = part("D_chandelier");
  const flameSpots = Array.from({ length: 6 }, (_, i) => part(`M_candle_${i}`).getWorldPosition(new THREE.Vector3()));
  const candles = new Flames(flameSpots.map((p) => chandelier.worldToLocal(p.clone())), 0.3);
  chandelier.add(candles.mesh);
  chandelier.attach(part("D_crystals"));
  const teaLight = new Flames([part("M_flame").getWorldPosition(new THREE.Vector3())], 0.5);
  scene.add(teaLight.mesh);

  const ripple = { value: 0 };
  for (const mesh of meshesOf(part("D_water"))) {
    mesh.material = waterMaterial(mesh.material as THREE.MeshStandardMaterial, probes.bath, ripple);
    mesh.renderOrder = 2;
    materials.add(mesh.material);
  }
  scene.add(steam(part("M_steam").getWorldPosition(new THREE.Vector3())));
  scene.add(motes(170));

  lit("D_tree", probes.tree);
  for (const name of ["D_mouse", "D_mouse_face", "D_mouse_hat"]) lit(name, probes.cradle);
  for (const name of ["D_gift_base", "D_gift_lid"]) lit(name, probes.gift);
  for (const node of movers) if (node.userData.lit === "probe" && !["D_water", "D_tree"].includes(node.name)) for (const m of meshesOf(node)) if ((m.material as THREE.MeshStandardMaterial).isMeshStandardMaterial && !materials.has(m.material as THREE.Material)) lit(node.name, probes.middle);

  // The mouse sleeps between the chandelier and the fire.
  const mouseLight = furLight();
  mouseLight.keyDirection.value.set(-1.95, 2.25, -0.8).normalize();
  mouseLight.rimDirection.value.set(1.47, 0.4, -1.1).normalize();
  const mouseFur = growFur(meshesOf(part("D_mouse"))[0], { shells: 16, length: 0.052, density: 95, light: mouseLight });
  const cradle = part("D_cradle");
  const sleeper = new THREE.Group();
  sleeper.position.copy(cradle.position);
  room.add(sleeper);
  cradle.attach(sleeper);
  for (const name of ["D_mouse", "D_mouse_face", "D_mouse_hat"]) sleeper.attach(part(name));
  if (mouseFur.parent === null) meshesOf(part("D_mouse"))[0].add(mouseFur);

  const bulbs = new Bulbs(part("P_bulb"), assets.info.bulbs, probes.lamp);
  bulbs.materials.forEach((m) => materials.add(m));
  scene.add(bulbs.group);

  const drawerSpots = Array.from({ length: DRAWER_COUNT }, (_, i) => part(`M_drawer_${String(i).padStart(2, "0")}`).getWorldPosition(new THREE.Vector3()));
  const drawers = new Drawers({ drawer: part("P_drawer"), tag: part("P_tag"), seal: part("P_seal") }, drawerSpots, probes.desk);
  drawers.materials.forEach((m) => materials.add(m));
  drawers.group.children.forEach((m) => pickable.push(m));
  scene.add(drawers.group);

  const lobby = new Lobby(assets.lobbyProxy, assets.lobby, assets.lobbyMaps);
  scene.add(lobby.group);

  const porter = new NightPorter({ scene: assets.cat }, furLight());
  scene.add(porter.root);

  const star = part("G_gift_star");
  const gift = { group: new THREE.Group(), lid: part("D_gift_lid"), base: part("D_gift_base"), star };
  gift.group.add(gift.base, gift.lid);
  gift.base.position.set(0, 0, 0);
  scene.add(gift.group, star);
  // A folded paper star with a lamp inside: brightest near the lamp, redder towards the tips, every fold a little different.
  const starGlow = { value: 0 };
  const starShape = star as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  starShape.geometry.computeBoundingSphere();
  starShape.material = new THREE.ShaderMaterial({
    uniforms: { uGlow: starGlow, uSize: { value: starShape.geometry.boundingSphere!.radius } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vPaper;
      varying vec3 vView;
      void main() {
        vPaper = position;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vView = view.xyz;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uGlow, uSize;
      varying vec3 vPaper;
      varying vec3 vView;
      void main() {
        vec3 fold = normalize(cross(dFdx(vPaper), dFdy(vPaper)));
        vec3 seen = normalize(cross(dFdx(vView), dFdy(vView)));
        float reach = smoothstep(0.12, 0.95, length(vPaper) / uSize);
        vec3 paper = mix(vec3(2.6, 1.28, 0.36), vec3(0.92, 0.20, 0.035), reach);
        paper *= 0.62 + 0.38 * abs(dot(fold, normalize(vec3(0.5, 0.7, 0.3))));
        paper *= 0.55 + 0.45 * abs(dot(seen, normalize(vView)));
        gl_FragColor = vec4(paper * uGlow, 1.0);
      }`,
  });

  const paper = new PaperBurst({ count: 620, size: [0.022, 0.075], colours: ["#e8b44c", "#f7e6bd", "#c4201f", "#2f7a4f", "#f0c766"], star: true }, (r) => {
    const a = r() * 6.283;
    const s = 0.6 + r() * 2.6;
    return { from: [(r() - 0.5) * 0.4, 0.4, -1.35 + (r() - 0.5) * 0.4], velocity: [Math.cos(a) * s, 4.4 + r() * 4.6, Math.sin(a) * s + 0.9], delay: r() * 0.35 + (r() < 0.25 ? r() * 1.4 : 0), drag: 1.5 + r() * 0.9, fall: 0.34 + r() * 0.36 };
  });
  const snow = new PaperBurst({ count: 1100, size: [0.008, 0.022], colours: ["#ffffff", "#eaf1ff", "#fff4e2"], star: false }, (r) => ({
    from: [(r() - 0.5) * 7.8, 3.52, -3.1 + r() * 7.2], velocity: [(r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3], delay: r() * 15, drag: 0.6, fall: 0.32 + r() * 0.3,
  }));
  const gust = new PaperBurst({ count: 260, size: [0.008, 0.022], colours: ["#ffffff", "#e6efff"], star: false }, (r) => ({
    from: [(r() - 0.5) * 2.3, 0.9 + r() * 1.7, -3.4], velocity: [(r() - 0.5) * 2.6, (r() - 0.3) * 1.2, 1.2 + r() * 4.2], delay: r() * 1.8, drag: 1.1, fall: 0.3 + r() * 0.35,
  }));
  const dust = new Dust(420);
  scene.add(paper.mesh, snow.mesh, gust.mesh, dust.points);

  // ---------------------------------------------------------------- state

  const audio = new RoomAudio();
  const walker = new Walker();
  walker.onStep = (wood) => audio.step(wood);
  drawers.onSlide = (open, at) => audio.drawer(open, at);
  const swing = new Pendulum(17, 0.55);
  const rocking = new Pendulum(26, 0.75);
  const rockers = new THREE.Vector3(0.574, 0, 0.819);
  const doorSwing = new Pendulum(60, 5);
  let lampsOn = true;
  let lamps = 1;
  let stars = 0;
  let windowOpen = 0;
  let shake = 0;
  let buttonPress = 0;
  let bellPress = 0;
  let focus = 0;
  let panel = 0;
  let panelNow = 0;
  let card = 0;
  let cardNow = 0;
  /** Where the guest stands to look at something, while they do. */
  let visiting: THREE.Vector3 | "arriving" | null = null;
  let time = 0;
  let moved = false;
  let arriving = options.arrive ? 0 : -1;
  const casements = [part("D_casement_L"), part("D_casement_R")];
  const sign = part("D_call_sign");
  const signRest = sign.rotation.x;
  // Glow-in-the-dark enamel, so that the sign can also be read with the lamps out.
  const enamel = meshesOf(sign).map((mesh) => {
    const m = bakedMaterial(mesh.material as THREE.MeshStandardMaterial, assets.light[sign.userData.atlas as (typeof ATLASES)[number]] as LightmapSet);
    m.emissiveMap = m.map;
    m.emissive.set("#fff1d6");
    m.emissiveIntensity = 0;
    materials.add(m);
    return (mesh.material = m);
  });
  const toggle = part("D_switch_toggle");
  const toggleRest = toggle.rotation.x;
  const button = part("D_button");
  const buttonRest = button.position.z;
  const bell = part("D_bell");
  const bellRest = bell.position.y;
  const door = part("D_door");
  const twigs = [part("D_tree"), part("S_tree_decor")];
  const pompom = room.getObjectByName("D_pompom");
  const hands = ["hour", "minute", "second"].map((n) => part(`D_hand_${n}`));
  const setWindow = (open: number) => {
    windowOpen = open;
    casements[0].rotation.y = open * 1.75 * -1;
    casements[1].rotation.y = open * 1.75;
  };

  const surprise = new Surprise({
    audio, walker, lobby, porter, bulbs, dust, stars: paper, snow, gust, scene, gift, setWindow,
    setSign: (turned) => (sign.rotation.x = signRest + turned * Math.PI),
    setStarGlow: (level) => void (starGlow.value = level),
    sway: (s) => {
      swing.push((Math.random() - 0.5) * s * 0.9, s * 0.55);
      ripple.value = Math.max(ripple.value, s * 0.8);
      rocking.push(0, s * 0.25);
    },
    shake: (s) => (shake = Math.max(shake, options.calm ? s * 0.15 : s)),
    onStart: () => events.onSurprise(true),
    onFree: () => events.onSurprise(false),
    onEnd: () => events.onSurprise(false),
  });

  // ---------------------------------------------------------------- light and reflections

  const applyLight = () => {
    const flicker = 1 + Math.sin(time * 9.1) * 0.035 + Math.sin(time * 5.3 + 1.2) * 0.04 + Math.sin(time * 23) * 0.018;
    const soft = 1 + Math.sin(time * 6.1) * 0.012 + Math.sin(time * 14.3) * 0.008;
    const dark = 1 - lamps * mix(0.35, 1, surprise.lampLevel.value);
    roomLight.moon.value.setRGB(mix(1, 0.5, dark), mix(1, 0.84, dark), mix(1, 1.5, dark));
    roomLight.mix.value.set(lamps * soft * surprise.lampLevel.value, flicker * (1 + 1.3 * dark), surprise.windowLevel.value * (1 + 0.02 * Math.sin(time * 1.1)));
    candles.level.value = lamps * (0.45 + 0.55 * surprise.lampLevel.value);
    bulbs.level.value = lamps * mix(0.35, 1, surprise.lampLevel.value) + bulbs.show.value * 0.7 * lamps;
    for (const probe of Object.values(probes)) probe.update();
    probes.cradle.ambient(mouseLight.ambient.value);
    mouseLight.keyColor.value.setRGB(1.5, 1.12, 0.74).multiplyScalar(roomLight.mix.value.x);
    mouseLight.rimColor.value.setRGB(1.5, 0.62, 0.2).multiplyScalar(roomLight.mix.value.y);
    porter.setGlow(Math.min(1, roomLight.mix.value.x));
    glows.get("G_desk_lamp")?.color.setRGB(5 * lamps, 3 * lamps, 1.3 * lamps);
    glows.get("G_lamp")?.color.setRGB(5 * lamps, 3 * lamps, 1.3 * lamps);
    glows.get("G_embers")?.color.setRGB(1.5 * flicker, 0.62 * flicker, 0.16 * flicker);
    for (const m of enamel) m.emissiveIntensity = stars * (surprise.active ? 0.34 : 0.1);
    glows.get("G_stars")?.color.setRGB(0.05 + 0.34 * stars, 0.075 + 0.95 * stars, 0.045 + 0.46 * stars);
  };

  const hiddenForCapture = [porter.root, gift.group, star, outside];
  const visibility = hiddenForCapture.map((o) => o.visible);
  hiddenForCapture.forEach((o) => (o.visible = false));
  setWindow(0);
  applyLight();
  reflections.capture(renderer, scene, 0);
  const probeTarget = new THREE.WebGLCubeRenderTarget(16, { type: THREE.HalfFloatType });
  const probeCamera = new THREE.CubeCamera(0.05, 200, probeTarget);
  // Only baked surfaces and the lobby light the probes; lit things would light themselves.
  const unbaked: THREE.Object3D[] = [bulbs.group, drawers.group, candles.mesh, teaLight.mesh, ...movers.filter((m) => m.userData.lit === "probe")];
  unbaked.forEach((o) => (o.visible = false));
  for (const probe of Object.values(probes)) await probe.capture(renderer, scene, probeCamera, probeTarget);
  unbaked.forEach((o) => (o.visible = true));
  probeTarget.dispose();
  reflections.use(materials, 0);
  applyLight();
  reflections.capture(renderer, scene, 0);
  lamps = 0;
  applyLight();
  reflections.capture(renderer, scene, 1);
  lamps = 1;
  reflections.use(materials, 0);
  applyLight();
  hiddenForCapture.forEach((o, i) => (o.visible = visibility[i]));

  if (options.signal.aborted) {
    renderer.dispose();
    throw new DOMException("closed", "AbortError");
  }

  const post = new Post(renderer, scene, camera);
  const resolution = new Resolution(1.75);
  let width = 1;
  let height = 1;
  const resize = () => {
    const box = canvas.parentElement!.getBoundingClientRect();
    width = Math.max(1, Math.round(box.width));
    height = Math.max(1, Math.round(box.height));
    resolution.screenChanged();
    post.samples = resolution.ratio < 1 ? 2 : 4;
    renderer.setPixelRatio(resolution.ratio);
    renderer.setSize(width, height, false);
    post.composer.setSize(width, height, false);
    camera.aspect = width / height;
  };
  // Changing the size clears the picture, so it has to happen right before the next frame is drawn.
  let resized = false;
  const observer = new ResizeObserver(() => (resized = true));
  observer.observe(canvas.parentElement!);
  resize();

  // Draw everything once now, including what only the surprise shows, so that nothing stutters later.
  {
    const before: [THREE.Object3D, boolean, boolean][] = [];
    for (const o of scene.children) o.traverse((child) => before.push([child, child.visible, child.frustumCulled]));
    before.forEach(([o]) => ((o.visible = true), (o.frustumCulled = false)));
    camera.position.set(0, 1.6, 3);
    camera.lookAt(0, 1.6, -4);
    camera.updateMatrixWorld();
    renderer.setRenderTarget(post.composer.inputBuffer); // programs differ between the screen and the buffer we draw to
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    post.composer.render(0);
    before.forEach(([o, visible, culled]) => ((o.visible = visible), (o.frustumCulled = culled)));
  }
  if (options.signal.aborted) {
    observer.disconnect();
    post.dispose();
    renderer.dispose();
    throw new DOMException("closed", "AbortError");
  }

  // ---------------------------------------------------------------- pointer and keys

  const raycaster = new THREE.Raycaster();
  raycaster.firstHitOnly = true;
  const pointer = new THREE.Vector2();
  let hovered: string | null = null;
  let hoveredNight: DrawerNight | null = null;
  let pointerInside = false;
  let dirtyPointer = false;
  /** After a flight or the show, the pointer only counts again once the guest moves it. Otherwise a label pops up over the view. */
  let pointerAsleep = false;
  let drag: { x: number; y: number; moved: number; id: number } | null = null;
  const pick = (x: number, y: number) => {
    const box = canvas.getBoundingClientRect();
    pointer.set(((x - box.left) / box.width) * 2 - 1, -((y - box.top) / box.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    let best: THREE.Intersection | null = null;
    for (const o of pickable) for (const hit of raycaster.intersectObject(o, false)) if (!best || hit.distance < best.distance) best = hit;
    if (!best) return null;
    return { name: tag(best.object, "hit") ?? null, point: best.point, instance: best.instanceId ?? null, normal: best.face?.normal ?? null };
  };
  let mouse = { x: 0, y: 0 };
  const listeners: [EventTarget, string, (e: never) => void, AddEventListenerOptions?][] = [];
  const on = <E extends Event>(target: EventTarget, type: string, listener: (e: E) => void, opts?: AddEventListenerOptions) => {
    target.addEventListener(type, listener as EventListener, opts);
    listeners.push([target, type, listener as (e: never) => void, opts]);
  };
  const firstMove = () => {
    if (moved || arriving >= 0) return;
    moved = true;
    events.onMoved();
  };
  const setHover = (name: string | null, night: DrawerNight | null = null) => {
    if (name === null && hovered === null) return;
    const other = name !== hovered || night?.date !== hoveredNight?.date;
    hovered = name;
    hoveredNight = night;
    if (other) {
      canvas.style.cursor = drag && drag.moved > 5 ? "grabbing" : name ? "pointer" : "grab";
      if (name) audio.hover();
    }
    events.onHover(name, mouse.x, mouse.y, night);
  };
  const nightAt = (name: string | null, instance: number | null) => (name === "drawers" && instance !== null ? (drawers.night(instance) ?? null) : null);
  on<PointerEvent>(canvas, "pointerdown", (e) => {
    audio.unlock();
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    canvas.focus({ preventScroll: true });
  });
  on<PointerEvent>(canvas, "pointermove", (e) => {
    const box = canvas.getBoundingClientRect();
    mouse = { x: e.clientX - box.left, y: e.clientY - box.top };
    pointerInside = true;
    pointerAsleep = false;
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 5) {
        const speed = (camera.fov * Math.PI) / 180 / height;
        walker.look(dx * speed * 1.15, dy * speed * 1.15);
        setHover(null);
        canvas.style.cursor = "grabbing";
        firstMove();
        return;
      }
    }
    dirtyPointer = true;
  });
  const act = (name: string, instance: number | null) => {
    switch (name) {
      case "switch":
        toggleLamps();
        return;
      case "button":
        ringPorter();
        return;
      case "bell":
        bellPress = 1;
        audio.deskBell();
        break;
      case "chandelier":
        swing.push(0.7, 0.5);
        audio.crystals();
        break;
      case "mouse":
        rocking.push(0, 1.1);
        audio.squeak();
        break;
      case "door":
        doorSwing.push(0.9, 0);
        audio.knock({ x: 0, y: 1.4, z: 4.1 });
        break;
      case "bath":
        ripple.value = 0.7;
        audio.porcelain();
        break;
      case "gift":
        return;
    }
    if (PLACES[name]) {
      walker.flyTo(PLACES[name]);
      focus = 1;
      visiting = "arriving";
    }
    events.onHit(name, nightAt(name, instance)); // the page opens the register, which has its own view of the desk
  };
  on<PointerEvent>(canvas, "pointerup", (e) => {
    audio.unlock(); // a touch only counts as a gesture when the finger lifts
    if (!drag || drag.id !== e.pointerId) return;
    const wasClick = drag.moved <= 5;
    drag = null;
    canvas.style.cursor = "grab";
    if (!wasClick) return;
    if (arriving >= 0) return skip();
    if (!walker.enabled) return;
    const hit = pick(e.clientX, e.clientY);
    if (!hit) return;
    if (hit.name) act(hit.name, hit.instance);
    else if (hit.point.y < 0.12) {
      firstMove();
      focus = 0;
      walker.walkTo(hit.point.x, hit.point.z);
    }
  });
  on<PointerEvent>(canvas, "pointercancel", () => (drag = null));
  on<PointerEvent>(canvas, "pointerleave", () => {
    pointerInside = false;
    if (!drag) setHover(null);
  });
  on<WheelEvent>(
    canvas,
    "wheel",
    (e) => {
      e.preventDefault();
      focus = THREE.MathUtils.clamp(focus - e.deltaY * 0.0016, -0.25, 1.6);
    },
    { passive: false },
  );
  const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && (e.target.closest("input, textarea, select, [role=dialog], [role=menu]") !== null || e.ctrlKey || e.metaKey || e.altKey);
  on<KeyboardEvent>(window, "keydown", (e) => {
    audio.unlock();
    if (typing(e)) return;
    if (arriving >= 0) {
      if (["Escape", "Enter", "Space"].includes(e.code)) skip();
      return;
    }
    if (walker.key(e.code, true)) {
      e.preventDefault();
      firstMove();
      if (walker.enabled) focus = Math.min(focus, 0.2);
    } else if (e.code === "KeyL" && !e.repeat) toggleLamps();
    else if (e.code === "Escape" && surprise.active) surprise.stop();
    else if (e.code === "Enter" && !e.repeat && e.target === canvas && walker.enabled) {
      // Without a mouse: use whatever is in the middle of the picture.
      const box = canvas.getBoundingClientRect();
      const hit = pick(box.left + box.width / 2, box.top + box.height / 2);
      if (hit?.name) act(hit.name, hit.instance);
    }
  });
  on<KeyboardEvent>(window, "keyup", (e) => walker.key(e.code, false));
  on(window, "blur", () => walker.releaseKeys());
  // The graphics driver may drop everything, for example when a laptop wakes up. The room is quickly loaded again.
  on(canvas, "webglcontextlost", (e: Event) => e.preventDefault());
  on(canvas, "webglcontextrestored", () => location.reload());
  on(document, "visibilitychange", () => audio.pause(document.hidden));

  // ---------------------------------------------------------------- actions

  const toggleLamps = () => {
    lampsOn = !lampsOn;
    audio.lightSwitch(lampsOn);
    events.onLamps(lampsOn);
  };
  const ringPorter = () => {
    buttonPress = 1;
    visiting = null;
    if (surprise.start()) {
      firstMove();
      focus = 0;
      setHover(null);
    } else audio.buttonPress();
  };
  const arrivalPath = new THREE.CatmullRomCurve3(
    [[2.7, 4.9, -16.5], [1.5, 3.1, -11], [0.3, 2.0, -6.8], [0, 1.78, -3.7], [0.05, 1.7, -0.4], [0.6, 1.64, 2.4], [0.95, 1.62, 3.72]].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    "centripetal",
  );
  const ARRIVAL = 8.6;
  const hero = Walker.angles(HERO.position, HERO.target);
  const skip = () => {
    if (arriving >= 0) arriving = ARRIVAL;
  };
  const arrive = (dt: number) => {
    arriving += dt;
    const t = Math.min(1, arriving / ARRIVAL);
    const k = smooth(t, 0, 1);
    const p = arrivalPath.getPointAt(k);
    // Look at the little lit window on the way in, then turn around to see what you came through.
    const target = new THREE.Vector3(0, mix(4.6, 1.7, smooth(k, 0, 0.36)), mix(-3.2, 4, smooth(k, 0.45, 0.72)));
    const ahead = Walker.angles(p, target);
    const turn = smooth(t, 0.64, 0.985);
    const eased = turn * turn * (3 - 2 * turn);
    walker.jump(pose(p.x, p.y, p.z, p.x, p.y, p.z - 1));
    const aheadYaw = ahead.yaw < 0 ? ahead.yaw + Math.PI * 2 : ahead.yaw;
    walker.yaw = mix(aheadYaw, hero.yaw, eased);
    walker.pitch = mix(ahead.pitch, hero.pitch, eased);
    setWindow(1 - smooth(t, 0.72, 0.9));
    outside.visible = p.z < -3.3;
    lobby.group.visible = !outside.visible;
    if (t >= 1) {
      arriving = -1;
      outside.visible = false;
      lobby.group.visible = true;
      walker.jump(HERO);
      setWindow(0);
      events.onStage("inside");
    }
  };

  // ---------------------------------------------------------------- the loop

  let frame = 0;
  let last = performance.now();
  let lastSecond = -1;
  let reflectionSet = 0;
  const shakeOffset = new THREE.Vector3();
  const listenFrom = new THREE.Vector3();
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    const raw = (now - last) / 1000;
    last = now;
    const dt = THREE.MathUtils.clamp(raw, 0, 0.05); // the first frame can carry a time from before the start
    time += dt;
    roomLight.time.value = time;

    if (resolution.frame(raw * 1000) || resized) {
      resized = false;
      resize();
    }

    if (arriving >= 0) arrive(dt);
    else walker.update(dt);
    surprise.update(dt, camera.position);
    if (visiting && !walker.flying) {
      if (visiting === "arriving") visiting = walker.position.clone();
      else if (Math.hypot(visiting.x - walker.position.x, visiting.z - walker.position.z) > 0.8) {
        visiting = null;
        focus = Math.min(focus, 0.2);
        events.onLeft();
      }
    }

    const target = lampsOn ? 1 : 0;
    lamps += (target - lamps) * (1 - Math.exp(-dt * (lampsOn ? 9 : 13)));
    if (Math.abs(target - lamps) < 0.002) lamps = target;
    const darkness = 1 - lamps * mix(0.35, 1, surprise.lampLevel.value);
    stars += (darkness - stars) * (1 - Math.exp(-dt * 1.6));
    applyLight();
    const wanted = lamps * surprise.lampLevel.value > 0.42 ? 0 : 1;
    if (wanted !== reflectionSet) {
      reflectionSet = wanted;
      reflections.use(materials, wanted as 0 | 1);
    }

    swing.push(Math.sin(time * 0.7) * 0.0006, Math.cos(time * 0.53) * 0.0006);
    swing.update(dt);
    chandelier.rotation.set(swing.angle.x * 0.32, Math.sin(time * 0.21) * 0.05, swing.angle.y * 0.32);
    candles.wind.value = -swing.angle.y * 0.6 + windowOpen * Math.sin(time * 9) * 0.35;
    rocking.update(dt);
    cradle.quaternion.setFromAxisAngle(rockers, THREE.MathUtils.clamp(rocking.angle.y, -0.2, 0.2) + Math.sin(time * 0.9) * 0.012);
    glass.uniforms.uStrength.value = 0.2 + 0.45 * surprise.windowLevel.value;
    const breath = Math.sin(time * 2.1);
    sleeper.scale.set(1 + breath * 0.006, 1 + breath * 0.021, 1 + breath * 0.008);
    doorSwing.update(dt);
    door.rotation.y = Math.abs(doorSwing.angle.x) * 0.5;
    for (const o of twigs) o.rotation.z = swing.angle.x * 0.09 + Math.sin(time * 0.8) * 0.003;
    if (pompom) pompom.rotation.z = swing.angle.x * 0.9 + rocking.angle.y * 0.3;
    ripple.value *= Math.exp(-dt * 0.9);
    buttonPress = Math.max(0, buttonPress - dt * 2.4);
    button.position.z = buttonRest - Math.sin(Math.min(1, buttonPress * 1.6) * Math.PI * 0.5) * 0.05;
    bellPress = Math.max(0, bellPress - dt * 5);
    bell.position.y = bellRest - Math.sin(bellPress * Math.PI) * 0.018;
    const tilt = lampsOn ? -0.49 : 0.49;
    toggle.rotation.x += (toggleRest + tilt - toggle.rotation.x) * (1 - Math.exp(-dt * 26));
    drawers.update(dt);
    lobby.update(time);

    const clock = new Date();
    const seconds = clock.getSeconds() + clock.getMilliseconds() / 1000;
    const minutes = clock.getMinutes() + seconds / 60;
    const beat = Math.floor(seconds) + (1 - Math.exp(-(seconds % 1) * 28));
    hands[0].rotation.z = -((clock.getHours() % 12) + minutes / 60) * (Math.PI / 6);
    hands[1].rotation.z = -minutes * (Math.PI / 30);
    hands[2].rotation.z = -beat * (Math.PI / 30);
    if (Math.floor(seconds) !== lastSecond) {
      lastSecond = Math.floor(seconds);
      if (!surprise.active) audio.tick({ x: 2.85, y: 2.42, z: -3.1 });
    }

    // Camera
    shake *= Math.exp(-dt * 5.5);
    shakeOffset.set(Math.sin(time * 61) * 0.02, Math.sin(time * 53 + 1) * 0.045, Math.sin(time * 47 + 2) * 0.015).multiplyScalar(shake);
    camera.position.copy(walker.position).add(shakeOffset);
    camera.rotation.set(walker.pitch, walker.yaw, Math.sin(time * 57) * 0.006 * shake, "YXZ");
    const wide = THREE.MathUtils.clamp(2 * Math.atan(Math.tan((88 * Math.PI) / 360) / Math.max(0.5, (width - panelNow) / height)) * (180 / Math.PI), 52, 74);
    const fov = wide * (1 - 0.2 * focus);
    camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 4.5));
    panelNow += (panel - panelNow) * (1 - Math.exp(-dt * 6));
    cardNow += (card - cardNow) * (1 - Math.exp(-dt * 6));
    if (panelNow > 1 || cardNow > 1) camera.setViewOffset(width, height, panelNow / 2, cardNow / 2, width, height);
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    listenFrom.copy(walker.forward);
    audio.listen(camera.position, listenFrom);

    if (walker.flying || !walker.enabled) {
      pointerAsleep = true;
      setHover(null);
    }
    if ((dirtyPointer || walker.moving) && !pointerAsleep && pointerInside && !drag && arriving < 0) {
      dirtyPointer = false;
      const box = canvas.getBoundingClientRect();
      const hit = pick(mouse.x + box.left, mouse.y + box.top);
      const name = hit?.name ?? null;
      setHover(name === "gift" ? null : name, nightAt(name, hit?.instance ?? null));
      if (!name) canvas.style.cursor = "grab";
    }

    post.night = darkness;
    post.composer.render(dt);
  };

  if (arriving >= 0) {
    outside.visible = true;
    events.onStage("arriving");
  } else {
    outside.visible = false;
    walker.jump(HERO);
    events.onStage("inside");
  }
  loop(performance.now());

  const handle: RoomHandle = {
    audio,
    setNights: (nights) => drawers.setNights(nights),
    setChosen: (dates, preview) => drawers.setChosen(dates, preview),
    goTo: (place) => {
      audio.unlock();
      if (!walker.enabled || arriving >= 0) return;
      firstMove();
      focus = place === "hero" ? 0 : 1;
      visiting = place === "hero" ? null : "arriving";
      walker.flyTo(place === "hero" ? HERO : (PLACES[place] ?? HERO));
    },
    toggleLamps: () => {
      audio.unlock();
      toggleLamps();
    },
    ringPorter: () => {
      audio.unlock();
      if (arriving < 0) ringPorter();
    },
    skip,
    setCover: (right, bottom) => {
      panel = right;
      card = bottom;
    },
    dispose: () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const [target, type, listener, opts] of listeners) target.removeEventListener(type, listener as unknown as EventListener, opts);
      audio.dispose();
      drawers.dispose();
      post.dispose();
      reflections.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      renderer.dispose();
    },
  };
  if (process.env.NODE_ENV !== "production" || new URLSearchParams(location.search).has("debug"))
    Object.assign(window, { room: { ...handle, THREE, renderer, scene, camera, walker, surprise, roomLight, pose, pick, act, state: () => ({ ratio: resolution.ratio, lamps, time, hovered }), } });
  return handle;
}
